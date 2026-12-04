import {forgeMint} from './forge-transport.js'
// One fixed, NUT-20 locked funding quote. All mutations go through D1 transitions.
import { Wallet, OutputData, hashToCurve } from '@cashu/cashu-ts'
import {bech32} from '@scure/base'
import {bootstrapQuote,quoteLock} from './quote-lock.js'
const te=new TextEncoder()
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')
const bytes=h=>Uint8Array.from(h.match(/../g),x=>parseInt(x,16))
const db64=b=>btoa(Array.from(b,x=>String.fromCharCode(x)).join(''))
const b64d=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0))
async function aes(env){return crypto.subtle.importKey('raw',bytes(env.WALLET_KEY),'AES-GCM',false,['encrypt','decrypt'])}
export async function seal(env,label,value){const iv=crypto.getRandomValues(new Uint8Array(12));return 'ow1:'+db64(iv)+':'+db64(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:te.encode(label)},await aes(env),te.encode(JSON.stringify(value)))))}
export async function unseal(env,label,s){const [v,i,c]=s.split(':');if(v!=='ow1')throw Error('Unknown wallet encryption');return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:b64d(i),additionalData:te.encode(label)},await aes(env),b64d(c))))}
export async function proofSeal(env,y,p){const iv=crypto.getRandomValues(new Uint8Array(12)),amount=Number(p.amount.toString());
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:te.encode('proof:'+y+':'+amount+':'+p.id)},await aes(env),te.encode(JSON.stringify({s:p.secret,C:p.C})))
 const all=new Uint8Array(12+ct.byteLength);all.set(iv);all.set(new Uint8Array(ct),12);return 'v1.'+db64(all)
}
export function invoiceHash(invoice){const {words}=bech32.decode(invoice.toLowerCase(),8192);let hash;for(let i=7;i<words.length-104;){const tag=words[i++],n=words[i++]*32+words[i++];if(n<0||i+n>words.length-104)throw Error('Invoice');if(tag===1){if(hash||n!==52)throw Error('Payment hash');hash=hex(bech32.fromWords(words.slice(i,i+n)))}i+=n}if(!hash||hash.length!==64)throw Error('Payment hash');return hash}
export const yOf=p=>hashToCurve(te.encode(p.secret)).toHex(true)
const num=x=>Number(x.toString())
const id='forge-launch-1000-v1'
export async function funding(req,env,{fail,json}){
 if(req.method!=='POST'||!env.REVIEW_TOKEN||req.headers.get('authorization')!=='Bearer '+env.REVIEW_TOKEN)fail(403,'Private funding.')
 const db=env.DB,now=Date.now(),fund=()=>db.prepare('SELECT * FROM wallet_funding WHERE id=?').bind(id).first()
 let row=await fund()
 if(row?.status==='funded')return json({status:'funded',amount:1000})
 const w=new Wallet(forgeMint(),{unit:'sat'});await w.loadMint()
 const quote=await bootstrapQuote(env,w)
 if(!row){await db.prepare("INSERT OR IGNORE INTO wallet_funding VALUES(?,1,'open',1000,?,?,?,?,NULL,?,?)").bind(id,await seal(env,'quote:'+id,quote.quote),quote.request,invoiceHash(quote.request),quote.expiry,now,now).run();row=await fund()}
 if(!row||row.invoice!==quote.request)throw Error('Funding identity')
 if(new URL(req.url).pathname.endsWith('/fund')||quote.state==='UNPAID')return json({status:quote.state,amount:1000,invoice:quote.request,expiry:quote.expiry})
 if(!['PAID','ISSUED'].includes(quote.state))throw Error('Quote state')
 if(row.status==='open'){
  if(quote.state!=='PAID')throw Error('Untracked issuance')
  const k=w.getKeyset(),denoms=[...Array(24).fill(32),...Array(12).fill(16),8,8,8,4,4,4,2,2]
  const outputs=denoms.map(v=>OutputData.createSingleRandomData(v,k.id)).map(o=>OutputData.serialize(o))
  const kinfo=k.toMintKeyset(), keys=k.toMintKeys()
  await db.batch([db.prepare('INSERT OR IGNORE INTO wallet_keysets VALUES(?,?,?,?,?)').bind(k.id,'sat',num(kinfo.input_fee_ppk||0),JSON.stringify(keys.keys),now),db.prepare("UPDATE wallet_funding SET status='minting',outputs_enc=?,updated=? WHERE id=? AND status='open'").bind(await seal(env,'outputs:'+id,outputs),now,id)])
  row=await fund()
 }
 if(row.status==='funded')return json({status:'funded',amount:1000})
 if(row.status!=='minting')throw Error('Funding state')
 const outputs=(await unseal(env,'outputs:'+id,row.outputs_enc)).map(s=>OutputData.deserialize(s))
 let proofs
 if(quote.state==='ISSUED'){
  const result=await w.mint.restore({outputs:outputs.map(o=>o.blindedMessage)})
  const got=new Map(result.outputs.map((o,i)=>[o.B_,result.signatures[i]]))
  if(got.size!==outputs.length)throw Error('Incomplete signature recovery')
  proofs=outputs.map(o=>{const s=got.get(o.blindedMessage.B_);if(!s||s.id!==o.blindedMessage.id||num(s.amount)!==num(o.blindedMessage.amount))throw Error('Unexpected signature');return o.toProof(s,w.getKeyset(s.id))})
 }else{
  const lock=await quoteLock(env.WALLET_KEY)
  const preview=await w.prepareMint('bolt11',1000,quote,{privkey:lock.privkey},{type:'custom',data:outputs})
  proofs=await w.completeMint(preview)
 }
 const ys=proofs.map(yOf);if(new Set(ys).size!==outputs.length||proofs.reduce((s,p)=>s+num(p.amount),0)!==1000)throw Error('Funding amount mismatch')
 const checked=await w.checkProofsStates(proofs)
 if(checked.length!==ys.length||new Set(checked.filter(s=>s.state==='UNSPENT').map(s=>s.Y)).size!==ys.length||!checked.every(s=>ys.includes(s.Y)))throw Error('Could not confirm unspent funds')
 const stmts=await Promise.all(proofs.map(async(p,i)=>db.prepare("INSERT INTO wallet_proofs(y,keyset,amount,enc,origin) VALUES(?,?,?,?,?)").bind(ys[i],p.id,num(p.amount),await proofSeal(env,ys[i],p),id)))
 stmts.push(db.prepare("UPDATE wallet_funding SET status='funded',updated=? WHERE id=? AND status='minting'").bind(Date.now(),id))
 await db.batch(stmts)
 return json({status:'funded',amount:1000,proofs:ys.length})
}
