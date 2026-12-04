// One requester invoice per task. This path cannot create an operator top-up or pay an invoice.
import {Wallet, OutputData, getPubKeyFromPrivKey, hasValidDleq} from '@cashu/cashu-ts'
import {forgeMint} from './forge-transport.js'
import {checkRequesterChange,normalizeRequesterProofs} from './requester-change.js'
import {parseInvoice} from './forge.js'
import {seal,unseal,proofSeal,yOf} from './funding.js'

const encoder=new TextEncoder()
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')
const numeric=v=>Number(v?.toString())
const must=(condition,message)=>{if(!condition)throw new Error(message)}
async function keysForTask(secret,id){
 must(/^[0-9a-f]{64}$/i.test(secret||''),'Missing wallet key')
 const raw=Uint8Array.from(secret.match(/../g),x=>parseInt(x,16))
 const key=await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign'])
 const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode('open-work-brain:requester:nut20:v1:'+id)))
 return {privkey:hex(bytes),pubkey:hex(getPubKeyFromPrivKey(bytes))}
}
// Apply the connected mint’s advertised NUT-04 range only to a new invoice.
// A settled or payable quote is still eligible for recovery if the mint changes its limits later.
function checkRequesterMethod(w,amount){
 const {disabled,params}=w.getMintInfo().isSupported(4);
 const method=params.find(m=>m.method==='bolt11'&&m.unit==='sat');
 const refuse=(status,message)=>{throw Object.assign(Error(message),{status})};
 if(disabled||!method)refuse(503,'Lightning invoices are temporarily unavailable. Your task is saved.');
 if(method.max_amount!=null&&amount>numeric(method.max_amount))refuse(422,'Your Lightning provider currently accepts invoices up to '+numeric(method.max_amount)+' sats.');
 if(method.min_amount!=null&&amount<numeric(method.min_amount))refuse(422,'Your Lightning provider currently requires at least '+numeric(method.min_amount)+' sats.');
}
function checkQuote(q,amount,lock,created,savedExpiry){
 must(typeof q?.quote==='string'&&q.quote.length>0&&q.quote.length<1024&&q.unit==='sat'&&numeric(q.amount)===amount&&q.pubkey===lock.pubkey,'Requester quote mismatch')
 const invoice=parseInvoice(q.request,created,Math.max(amount,10000))
 const boltExpiry=Math.floor(invoice.expiresAt/1000)
 // Forge can omit expiry on lookup. The immutable signed invoice still expires;
 // use the saved earlier cutoff and never extend it on a missing hint.
 const cutoff=q.expiry??savedExpiry??boltExpiry
 must(invoice.sats===amount&&Number.isSafeInteger(cutoff)&&cutoff>0,'Requester invoice mismatch')
 return {invoice:invoice.invoice,hash:invoice.paymentHash,expiry:Math.min(boltExpiry,cutoff)}
}
async function recover(w,outputs){
 const r=await w.mint.restore({outputs:outputs.map(o=>o.blindedMessage)})
 must(r.outputs.length===outputs.length&&r.signatures.length===outputs.length,'Incomplete requester mint recovery')
 const m=new Map(r.outputs.map((x,i)=>[x.B_,r.signatures[i]]))
 return outputs.map(o=>{
  const sig=m.get(o.blindedMessage.B_)
  must(sig&&sig.id===o.blindedMessage.id&&numeric(sig.amount)===numeric(o.blindedMessage.amount),'Requester blind signature mismatch')
  return o.toProof(sig,w.getKeyset(sig.id))
 })
}

// The caller authorizes the poster (or is a scheduled job) and reads id/reward from the task row.
// create=false never creates an invoice, even when there is no stored quote. Never return a quote id.
export async function requesterDeposit(env,id,amount,{create=false,walletFactory=()=>new Wallet(forgeMint(),{unit:'sat'}),now=Date.now}={}){
 must(/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)&&Number.isSafeInteger(amount)&&amount>0,'Invalid requester deposit')
 return lockedDeposit(env,id,amount,{create,walletFactory,now})
}

// Only fixed product IDs select their separate journals. No request controls table or SQL names.
export async function lockedDeposit(env,id,amount,{create,walletFactory=()=>new Wallet(forgeMint(),{unit:'sat'}),now=Date.now,unitSats}={}){
 const bundle=id==='venue-caracas-60-v1'
 const tester=id==='private-venue-ten-v1'
 const impression=id==='leo-impressions-v1'
 const extra250=id==='venezuela-next-100',extra=extra250||id==='venezuela-final-100';
 const room=id==='room-posters-25-v1',split=room||bundle||extra||impression||tester,groupsFor=(impression||tester)?((amount,u)=>{must(Number.isSafeInteger(u)&&u>0&&amount===(tester?10:5)*u,'Wrong testimonial funding');const one=[];for(let n=u,d=1;n;n=Math.floor(n/2),d*=2)if(n%2)one.push([d,tester?'tester:rewards':'impression:rewards']);return Array.from({length:tester?10:5},()=>one).flat()}):extra?((amount,u)=>{must(amount===100*u,'Wrong top-up');return [...campaignDenoms(50*u,u),...campaignDenoms(50*u,u)].map(n=>[n,extra250?'extra250:posters':'final:posters'])}):room?roomOutputs:bundleOutputs
 const table=tester?'tester_deposit':impression?'impression_deposit':extra250?'poster_250':extra?'poster_topup':room?'room_deposits':bundle?'bundle_deposits':'market_deposits'
 const db=env.DB,origin=(room?'room:':bundle?'bundle:':'market:')+id,qLabel=origin+':quote:'+amount,oLabel=origin+':outputs:'+amount
 const read=()=>db.prepare(`SELECT * FROM ${table} WHERE task=?`).bind(id).first()
 let row=await read()
 if(row)must(row.amount===amount,'Task reward differs from its invoice')
 if(row?.state==='funded')return {status:'funded'}
 if(!row&&!create)return {status:'unpaid'}
 const w=walletFactory();await w.loadMint()
 const lock=await keysForTask(env.WALLET_KEY,id)
 if(!row){
  if(!split){
   checkRequesterMethod(w,amount)
   try{checkRequesterChange(amount,w)}catch{throw Object.assign(Error('Lightning invoices are temporarily unavailable. Your task is saved.'),{status:503})}
  }
  const created=now(),q=await w.createLockedMintQuote(amount,lock.pubkey)
  const i=checkQuote(q,amount,lock,created)
  must(q.state==='UNPAID'&&i.expiry*1000>created+30000,'Invalid new requester quote')
  // A concurrent creator may win. Only the committed invoice can ever be returned.
  const save=db.prepare(`INSERT INTO ${table}(task,amount,state,quote_enc,invoice,payment_hash,expiry,outputs_enc,created) VALUES(?,?,'open',?,?,?,?,NULL,?) ON CONFLICT(task) DO NOTHING`)
   .bind(id,amount,await seal(env,qLabel,q.quote),i.invoice,i.hash,i.expiry,created)
  await save.run()
  row=await read()
 }
 must(row?.amount===amount,'Requester deposit missing')
 if(row.state==='funded')return {status:'funded'}
 const quoteId=await unseal(env,qLabel,row.quote_enc)
 const q=await w.checkMintQuoteBolt11(quoteId),i=checkQuote(q,amount,lock,row.created,row.expiry)
 must(q.quote===quoteId&&row.invoice===i.invoice&&row.payment_hash===i.hash&&row.expiry===i.expiry,'Stored requester invoice mismatch')
 if(q.state==='UNPAID'){
  must(row.state==='open','Requester quote regressed')
  return now()>=row.expiry*1000?{status:'expired',expiry:row.expiry}:{status:'unpaid',invoice:row.invoice,expiry:row.expiry}
 }
 if(q.state==='PENDING')return {status:'confirming'}
 must(q.state==='PAID'||q.state==='ISSUED','Unrecognized requester quote state')
 if(row.state==='open'){
  if(q.state!=='PAID'){row=await read();must(row.state!=='open','Requester quote issued without saved outputs')}
  else{
   const k=w.getKeyset(),meta=k.toMintKeyset(),keys=k.toMintKeys()
   must(meta.unit==='sat'&&keys?.id===k.id,'Invalid requester keyset')
   // Mix change for repeated small withdrawals. A single binary split of the entire
   // campaign would strand most funds in notes too large for the early workers.
   const coins=split?groupsFor(amount,unitSats).map(([n])=>OutputData.createSingleRandomData(n,k.id)):checkRequesterChange(amount,w).map(n=>OutputData.createSingleRandomData(n,k.id))
   const outputs=coins.map(o=>OutputData.serialize(o))
   await db.batch([
    db.prepare('INSERT OR IGNORE INTO wallet_keysets(id,unit,input_fee_ppk,keys,added) VALUES(?,?,?,?,?)').bind(k.id,'sat',numeric(meta.input_fee_ppk||0),JSON.stringify(keys.keys),now()),
    db.prepare(`UPDATE ${table} SET state='minting',outputs_enc=? WHERE task=? AND state='open'`).bind(await seal(env,oLabel,outputs),id)
   ])
   row=await read()
  }
 }
 if(row.state==='funded')return {status:'funded'}
 must(row.state==='minting','Unrecognized requester deposit state')
 const outputs=(await unseal(env,oLabel,row.outputs_enc)).map(x=>OutputData.deserialize(x))
 let proofs
 if(q.state==='ISSUED')proofs=await recover(w,outputs)
 else{
  const prep=await w.prepareMint('bolt11',amount,q,{privkey:lock.privkey},{type:'custom',data:outputs})
  // Even if the response is lost, no later call can choose other outputs or a different invoice.
  try{proofs=await w.completeMint(prep)}catch(error){
   // The mint may already have committed on another concurrent poll, or before a response was lost.
   if((await read())?.state==='funded')return {status:'funded'}
   let latest;try{latest=await w.checkMintQuoteBolt11(quoteId)}catch{throw error}
   if(latest.quote===quoteId&&latest.pubkey===lock.pubkey&&latest.request?.toLowerCase()===row.invoice&&['ISSUED','PENDING'].includes(latest.state))return {status:'confirming'}
   throw error
  }
 }
 const expected=new Map(outputs.map(o=>[new TextDecoder().decode(o.secret),o.blindedMessage]))
 must(proofs.length===expected.size&&proofs.length===outputs.length,'Incorrect number of requester proofs')
 for(const p of proofs){
  const o=expected.get(p.secret)
  must(o&&o.id===p.id&&numeric(o.amount)===numeric(p.amount)&&hasValidDleq(p,w.getKeyset(p.id),{require:true}),'Invalid requester proof')
  expected.delete(p.secret)
 }
 must(expected.size===0&&proofs.reduce((s,p)=>s+numeric(p.amount),0)===amount,'Requester proof total mismatch')
 if(!split){
  proofs=await normalizeRequesterProofs(env,id,w,proofs)
  if(!proofs)return {status:'confirming'}
  must(proofs.reduce((s,p)=>s+numeric(p.amount),0)===amount,'Requester change total mismatch')
 }
 const ys=proofs.map(yOf),states=await w.checkProofsStates(proofs)
 must(new Set(ys).size===ys.length&&states.length===ys.length&&new Set(states.filter(s=>s.state==='UNSPENT'&&ys.includes(s.Y)).map(s=>s.Y)).size===ys.length,'Requester proof not confirmed spendable')
 const labels=new Map()
 if(split){
  const groups=groupsFor(amount,unitSats)
  must(groups.length===outputs.length,'Incomplete combined funding allocations')
  outputs.forEach((o,i)=>{must(numeric(o.blindedMessage.amount)===groups[i][0],'Unexpected combined funding allocation')
   labels.set(new TextDecoder().decode(o.secret),groups[i][1])})
 }
 const records=await Promise.all(proofs.map(async(p,j)=>[ys[j],p.id,numeric(p.amount),await proofSeal(env,ys[j],p),split?labels.get(p.secret):origin]))
 const writes=[]
 for(let j=0;j<records.length;j+=15){
  const chunk=records.slice(j,j+15)
  writes.push(db.prepare('INSERT INTO wallet_proofs(y,keyset,amount,enc,origin) VALUES '+chunk.map(()=>'(?,?,?,?,?)').join(',')).bind(...chunk.flat()))
 }
 writes.push(db.prepare(`UPDATE ${table} SET state='funded' WHERE task=? AND state='minting'`).bind(id))
 try{await db.batch(writes)}catch(e){if((await read())?.state!=='funded')throw e}
 must((await read())?.state==='funded','Requester funding incomplete')
 return {status:'funded'}
}

// Each placement is represented in useful denominations, including its low bits, so
// repeated small payouts do not strand the last workers behind a large bearer note.
// Forge advertises max_array_length = 1000. Even the conservative price floor fits.
export function campaignDenoms(amount,unit){
 must(Number.isSafeInteger(unit)&&unit>0&&unit<=100000&&amount===unit*50,'Invalid campaign payout units')
 const one=[];for(let n=unit,d=1;n;d*=2,n=Math.floor(n/2))if(n%2)one.push(d)
 return Array.from({length:50},()=>one).flat()
}

export function bundleOutputs(total,unit){
 const fee=total-51*unit
 must(Number.isSafeInteger(fee)&&fee>0,'Invalid combined funding amount')
 const binary=n=>{const a=[];for(let d=1;n;d*=2,n=Math.floor(n/2))if(n%2)a.push(d);return a}
 const small=[];let left=fee
 for(let d=1;d<=32;d*=2){for(let i=0;i<4&&left>=d;i++){small.push(d);left-=d}}
 const groups=[...campaignDenoms(50*unit,unit).map(n=>[n,'bundle:posters']),...binary(unit).map(n=>[n,'bundle:demo']),
 ...[...small,...binary(left)].map(n=>[n,'bundle:fees'])]
 must(groups.length<=1000&&groups.reduce((s,[n])=>s+n,0)===total,'Combined funding outputs unavailable')
 return groups
}

function roomOutputs(total,unit){
 must(Number.isSafeInteger(unit)&&unit>0&&unit<=100000&&total===25*unit+1600,'Invalid room funding');
 const groups=[];for(let i=0;i<25;i++){for(let n=unit,d=1;n;d*=2,n=Math.floor(n/2))if(n%2)groups.push([d,'room:rewards']);for(const d of [1,1,2,4,8,16,32])groups.push([d,'room:fees'])}
 return groups
}
