// Keep a requester's principal out of the wallet until it consists of spendable-sized notes.
// This code has no melt or fee-pool access. Input and output sums of every swap must match.
import {OutputData,hasValidDleq} from '@cashu/cashu-ts'
import {seal,unseal,yOf} from './funding.js'

const NOTE=8192, PACKET=10000, packet=[16,256,512,1024,8192]
const num=x=>Number(x?.toString())
const must=(x,msg)=>{if(!x)throw Error(msg)}
function arrayLimit(w){
 const limit=typeof w==='number'?w:w.getMintInfo().maxArrayLength
 must(Number.isSafeInteger(limit)&&limit>0,'Mint output capacity unavailable')
 // A smaller local batch fits in one encrypted D1 row, regardless of what larger arrays a mint accepts.
 return Math.min(limit,1000)
}
const binary=n=>{
 const out=[]
 for(let value=1;n;n=Math.floor(n/2),value*=2)if(n%2)out.push(value)
 return out
}
// Collapse only as many 8,192-sat notes as needed to fit one request. When a
// single larger note can cover the excess, choose the smallest such denomination.
function packed(n,limit,strict=false){
 const small=binary(n%NOTE),large=[]
 let units=Math.floor(n/NOTE),slots=limit-small.length
 const biggest=strict?n/(2*NOTE):Infinity
 while(units>slots){
  must(slots>0,'Mint output capacity is too small for this invoice.')
  const needed=2**Math.ceil(Math.log2(units-slots+1))
  const block=Math.min(needed,2**Math.floor(Math.log2(units)),biggest)
  must(block>=2,'Mint output capacity is too small for this invoice.')
  large.push(block*NOTE);units-=block;slots--
 }
 return small.concat(Array(units).fill(NOTE),large)
}
export function requesterDenoms(amount,w){
 must(Number.isSafeInteger(amount)&&amount>0,'Invalid requester reward')
 const limit=arrayLimit(w),full=Math.floor(amount/PACKET),tail=binary(amount%PACKET)
 if(full*packet.length+tail.length<=limit)return Array.from({length:full},()=>packet).flat().concat(tail)
 const direct=packed(amount,limit)
 // Seed one full maximum withdrawal where it costs no additional exchanges.
 if(full&&limit>packet.length&&binary(amount-PACKET).length<=limit-packet.length){
  const mixture=packet.concat(packed(amount-PACKET,limit-packet.length))
  if(mixture.filter(x=>x>NOTE).length<=direct.filter(x=>x>NOTE).length)return mixture
 }
 return direct
}
function fees(key){return num(key.toMintKeyset().input_fee_ppk??0)}
function supports(k,values){
 const keys=k.toMintKeys()
 return keys.id===k.id&&k.toMintKeyset().unit==='sat'&&values.every(n=>Object.hasOwn(keys.keys,String(n)))
}
export function checkRequesterChange(amount,w){
 const plan=requesterDenoms(amount,w),k=w.getKeyset()
 must(supports(k,plan),'Mint cannot issue the denominations for this reward.')
 if(plan.some(n=>n>NOTE)){
  must(arrayLimit(w)>=2&&fees(k)===0,'Mint cannot prepare this reward without an exchange fee.')
  // Confirm the keyset also offers every smaller power needed to break down these notes.
  for(let n=NOTE;n<Math.max(...plan);n*=2)must(supports(k,[n]),'Mint cannot divide the notes for this reward.')
 }
 return plan
}
function fromSignatures(w,outputs,sigs){
 must(Array.isArray(sigs)&&sigs.length===outputs.length,'Incomplete requester note exchange')
 return outputs.map((o,i)=>{
  const s=sigs[i],b=o.blindedMessage
  must(s&&s.id===b.id&&num(s.amount)===num(b.amount),'Requester note exchange denomination mismatch')
  const k=w.getKeyset(s.id),p=o.toProof(s,k)
  must(hasValidDleq(p,k,{require:true}),'Invalid requester note exchange proof')
  return p
 })
}
async function restore(w,outputs){
 const r=await w.mint.restore({outputs:outputs.map(o=>o.blindedMessage)})
 must(Array.isArray(r?.outputs)&&Array.isArray(r.signatures)&&r.outputs.length===r.signatures.length,'Invalid requester note recovery')
 if(!r.outputs.length)return null
 const m=new Map(r.outputs.map((v,i)=>[v.B_,r.signatures[i]]))
 must(m.size===outputs.length&&r.outputs.length===outputs.length,'Partial requester note recovery')
 return fromSignatures(w,outputs,outputs.map(o=>m.get(o.blindedMessage.B_)))
}
const plain=p=>({id:p.id,amount:num(p.amount),secret:p.secret,C:p.C})
async function changeOne(env,task,w,proof){
 const y=yOf(proof),amount=num(proof.amount),db=env.DB,label='market:change:'+task+':'+y+':'+amount
 const read=()=>db.prepare('SELECT * FROM market_note_changes WHERE input_y=?').bind(y).first()
 let row=await read()
 if(!row){
  const key=w.getKeyset(),denoms=packed(amount,arrayLimit(w),true)
  must(denoms.length>=2&&denoms.every(n=>n<amount)&&supports(key,denoms),'Unable to divide requester note')
  must(fees(w.getKeyset(proof.id))===0&&(!denoms.some(n=>n>NOTE)||fees(key)===0),'Requester note exchange requires a fee')
  const saved=denoms.map(n=>OutputData.serialize(OutputData.createSingleRandomData(n,key.id)))
  const keys=key.toMintKeys(),fee=fees(key)
  await db.batch([
   db.prepare('INSERT OR IGNORE INTO wallet_keysets(id,unit,input_fee_ppk,keys,added) VALUES(?,?,?,?,?)').bind(key.id,'sat',fee,JSON.stringify(keys.keys),Date.now()),
   db.prepare('INSERT INTO market_note_changes(task,input_y,amount,outputs_enc) VALUES(?,?,?,?) ON CONFLICT(input_y) DO NOTHING').bind(task,y,amount,await seal(env,label+':outputs',saved))
  ])
  row=await read()
 }
 must(row?.task===task&&row.amount===amount,'Requester note exchange mismatch')
 if(row.proofs_enc)return unseal(env,label+':proofs',row.proofs_enc)
 const outputs=(await unseal(env,label+':outputs',row.outputs_enc)).map(x=>OutputData.deserialize(x))
 must(outputs.length>=2&&outputs.every(o=>num(o.blindedMessage.amount)<amount)&&outputs.reduce((s,o)=>s+num(o.blindedMessage.amount),0)===amount,'Requester note exchange value mismatch')
 let result=await restore(w,outputs)
 if(!result){
  const state=await w.checkProofsStates([proof])
  must(state.length===1&&state[0].Y===y,'Requester note state mismatch')
  if(state[0].state!=='UNSPENT')return null
  must(fees(w.getKeyset(proof.id))===0,'Requester note exchange requires a fee')
  let response
  try{response=await w.mint.swap({inputs:[plain(proof)],outputs:outputs.map(o=>o.blindedMessage)})}catch{return null}
  result=fromSignatures(w,outputs,response?.signatures)
 }
 // These exact signed outputs are recoverable even if the process stopped before this write.
 const saved=result.map(p=>({...plain(p),dleq:p.dleq}))
 await db.prepare('UPDATE market_note_changes SET proofs_enc=? WHERE input_y=? AND proofs_enc IS NULL').bind(await seal(env,label+':proofs',saved),y).run()
 return saved
}
// Original mint signatures must already have been verified by the caller. Some of the initial
// notes may now be spent by a journaled exchange. Verify UNSPENT on the final set before credit.
export async function normalizeRequesterProofs(env,task,w,proofs){
 if(proofs.every(p=>num(p.amount)<=NOTE))return proofs
 const ready=[],queue=proofs.slice(),sum=proofs.reduce((s,p)=>s+num(p.amount),0)
 for(let i=0;i<queue.length;i++){
  const p=queue[i]
  if(num(p.amount)<=NOTE){ready.push(p);continue}
  const replacements=await changeOne(env,task,w,p)
  if(!replacements)return null
  queue.push(...replacements)
 }
 must(ready.reduce((s,p)=>s+num(p.amount),0)===sum&&new Set(ready.map(p=>p.secret)).size===ready.length,'Requester change did not preserve the reward')
 return ready
}
