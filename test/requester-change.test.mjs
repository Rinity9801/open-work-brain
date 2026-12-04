import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import {OutputData,createBlindSignature,createDLEQProof,pointFromHex,hasValidDleq,createNewMintKeys,serializeMintKeys} from '@cashu/cashu-ts'
import {Fake} from './helpers/cashu.mjs'
import {yOf} from '../src/funding.js'
import {requesterDeposit} from '../src/market-pay.js'
import {requesterDenoms,checkRequesterChange,normalizeRequesterProofs} from '../src/requester-change.js'

const n=x=>Number(x.toString()), hex=x=>Buffer.from(x).toString('hex'),sum=a=>a.reduce((r,x)=>r+x,0)
test('plans exact rewards ranging through the Forge invoice maximum without exceeding a request limit',()=>{
 for(const amount of [1,13,8192,10000,12345,16384,25000,2000000,8000000,8192000,8192001,8388608,9999999,10000000]){
  const a=requesterDenoms(amount,1000)
  assert.equal(sum(a),amount);assert.ok(a.length<=1000);assert.ok(a.every(x=>Number.isInteger(Math.log2(x))))
  if(amount<=8192000&&Math.floor(amount/8192)+13<=1000)assert.ok(a.every(v=>v<=8192))
 }
 assert.deepEqual(requesterDenoms(13,1000),[1,4,8])
 assert.deepEqual(requesterDenoms(10000,1000),[16,256,512,1024,8192])
 assert.ok(requesterDenoms(10000000,1000).some(v=>v>8192))
 assert.throws(()=>requesterDenoms(15,2),/capacity/)
})
function walletFixture(limit=2,realTables=false){
 const w=new Fake(),d=new DatabaseSync(':memory:'),task=crypto.randomUUID(),spent=new Set(),signed=new Map()
 if(realTables){
  for(const file of fs.readdirSync(new URL('../migrations/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())d.exec(fs.readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'))
 }else{
 d.exec(`CREATE TABLE market_deposits(task TEXT PRIMARY KEY,state TEXT,amount INTEGER);
 CREATE TABLE wallet_proofs(amount INTEGER,origin TEXT);
 CREATE TABLE wallet_keysets(id TEXT PRIMARY KEY,unit TEXT,input_fee_ppk INTEGER,keys TEXT,added INTEGER);`)
 d.exec(fs.readFileSync(new URL('../migrations/0035.sql',import.meta.url),'utf8'))
 d.prepare("INSERT INTO market_deposits VALUES(?,'minting',131072)").run(task)
 }
 const db={prepare(sql){const p=d.prepare(sql);const b=(...args)=>({bind:b,first:async()=>p.get(...args),run:()=>p.run(...args)});return b()},
  async batch(stmts){d.exec('BEGIN');try{for(const stmt of stmts)stmt.run();d.exec('COMMIT')}catch(e){d.exec('ROLLBACK');throw e}}}
 const env={WALLET_KEY:'ba'.repeat(32),DB:db}
 const info=w.getMintInfo();w.getMintInfo=()=>({...info,maxArrayLength:limit})
 function sign(o){const B=pointFromHex(o.B_),priv=w.ks.privKeys[n(o.amount)],s=createBlindSignature(B,priv,o.id),dl=createDLEQProof(B,priv)
  return {id:o.id,amount:o.amount,C_:s.C_.toHex(true),dleq:{e:hex(dl.e),s:hex(dl.s)}}}
 const mintProof=value=>{const o=OutputData.createSingleRandomData(value,w.k.id);return o.toProof(sign(o.blindedMessage),w.k)}
 w.checkProofsStates=async ps=>ps.map(p=>({Y:yOf(p),state:spent.has(yOf(p))?'SPENT':'UNSPENT'}))
 w.mint.restore=async({outputs})=>{const found=outputs.filter(b=>signed.has(b.B_)||w.saved.has(b.B_));return {outputs:found,signatures:found.map(o=>signed.get(o.B_)??w.saved.get(o.B_))}}
 let swaps=0,drop=false,bad=false,partial=false
 w.mint.swap=async({inputs:[p],outputs})=>{
  assert.ok(outputs.length<=limit);assert.equal(sum(outputs.map(x=>n(x.amount))),n(p.amount))
  assert.equal(p.dleq,undefined);const y=yOf(p)
  if(spent.has(y))throw Error('already spent')
  spent.add(y);swaps++
  const signatures=outputs.map(b=>{const s=sign(b);signed.set(b.B_,s);return s})
  if(bad){for(const s of signatures)delete s.dleq}
  if(partial){signed.delete(outputs.at(-1).B_);throw Error('interrupted')}
  if(drop){drop=false;throw Error('interrupted')}
  return {signatures}
 }
 return {w,d,env,task,spent,mintProof,drop:()=>{drop=true},bad:()=>{bad=true},partial:()=>{partial=true},swaps:()=>swaps}
}
test('fee-bearing oversized inputs are refused before a new invoice, directly usable inputs are allowed',()=>{
 const {w}=walletFixture();w.k.toMintKeyset=()=>({unit:'sat',input_fee_ppk:1})
 assert.throws(()=>checkRequesterChange(32768,w),/exchange fee/);assert.equal(w.n,0)
 assert.deepEqual(checkRequesterChange(8192,w),[8192])
})
test('lost swap response resumes the same journal, preserves every sat and verifies each replacement',async()=>{
 const {w,d,env,task,spent,mintProof,drop,swaps}=walletFixture()
 const originals=[mintProof(32768),mintProof(1)],go=()=>normalizeRequesterProofs(env,task,w,originals)
 drop();assert.equal(await go(),null);assert.equal(swaps(),1)
 const row=d.prepare('SELECT * FROM market_note_changes').get()
 assert.match(row.outputs_enc,/^ow1:/);assert.equal(row.proofs_enc,null)
 const ready=await go();assert.equal(swaps(),3);assert.equal(ready.length,5);assert.equal(sum(ready.map(p=>n(p.amount))),32769)
 assert.ok(ready.every(p=>n(p.amount)<=8192&&hasValidDleq(p,w.k,{require:true})&&!spent.has(yOf(p))))
 const again=await go();assert.deepEqual(again.map(yOf),ready.map(yOf));assert.equal(swaps(),3)
 assert.equal(d.prepare('SELECT count(*) n FROM market_note_changes WHERE proofs_enc LIKE ?').get('ow1:%').n,3)
 assert.throws(()=>d.exec('DELETE FROM market_note_changes'),/retained/)
 assert.throws(()=>d.exec("UPDATE market_note_changes SET outputs_enc='different'"),/immutable/)
})
test('incomplete recovered signatures and unsigned substitutions never complete a journal',async()=>{
 for(const mode of ['bad','partial']){
  const f=walletFixture(),p=[f.mintProof(16384)],go=()=>normalizeRequesterProofs(f.env,f.task,f.w,p)
  f[mode]()
  if(mode==='partial'){assert.equal(await go(),null);await assert.rejects(go(),/Partial/)}
  else await assert.rejects(go(),/proof/)
  assert.equal(f.d.prepare('SELECT count(*) n FROM market_note_changes WHERE proofs_enc IS NOT NULL').get().n,0)
  assert.equal(f.swaps(),1)
 }
})

test('overlapping polls use the same plan and each input is exchanged only once',async()=>{
 const f=walletFixture(),originals=[f.mintProof(16384)],go=()=>normalizeRequesterProofs(f.env,f.task,f.w,originals)
 const polls=await Promise.all([go(),go(),go()]),settled=await go();assert.equal(f.swaps(),1)
 for(const r of polls.filter(Boolean))assert.deepEqual(r.map(yOf),settled.map(yOf))
 assert.equal(sum(settled.map(p=>n(p.amount))),16384)
 assert.equal(f.d.prepare('SELECT count(*) n FROM market_note_changes').get().n,1)
})

test('complete Forge-maximum prepaid checkout with one invoice and one recoverable zero-fee note exchange',{skip:!process.env.OPENWORK_MAX_CHECKOUT_TEST},async()=>{
 const amount=10000000,{w,d,env,task,swaps,drop}=walletFixture(1000,true)
 w.ks=createNewMintKeys(24,undefined,{versionByte:0,unit:'sat'})
 const id=w.ks.keysetId,keys=serializeMintKeys(w.ks.pubKeys)
 w.k={id,keys,toMintKeyset:()=>({id,unit:'sat',input_fee_ppk:0}),toMintKeys:()=>({id,keys})}
 d.prepare("INSERT INTO workers(id,token_hash,created) VALUES('worker','test',0)").run()
 d.prepare("INSERT INTO market_tasks(id,owner,title,details,reward,created,request_key) VALUES(?,'worker','Test','Offline large job',?,0,?)").run(task,amount,task)
 d.exec("INSERT INTO network_fee_reserves VALUES('full',10000)")
 const go=(create=false)=>requesterDeposit(env,task,amount,{create,walletFactory:()=>w,now:()=>w.now})
 assert.equal((await go(true)).status,'unpaid');w.quotes.get('q1').state='PAID';drop()
 assert.equal((await go()).status,'confirming');assert.equal(d.prepare('SELECT state FROM market_tasks').get().state,'draft')
 assert.equal((await go()).status,'funded');assert.equal((await go()).status,'funded')
 assert.equal(d.prepare('SELECT state FROM market_tasks').get().state,'published')
 assert.deepEqual({...d.prepare('SELECT sum(amount) total,max(amount) largest FROM wallet_proofs').get()},{total:amount,largest:8192})
 assert.equal(d.prepare('SELECT sats FROM lifetime_committed').get().sats,10000)
 assert.equal(d.prepare('SELECT COUNT(*) n FROM wallet_payouts').get().n,0)
 assert.equal(w.n,1);assert.equal(w.issues,1);assert.equal(swaps(),1)
})

test('database disallows direct import of an oversized note from a requester deposit',()=>{
 const f=walletFixture()
 assert.throws(()=>f.d.prepare('INSERT INTO wallet_proofs VALUES(?,?)').run(16384,'market:'+f.task),/withdrawal denomination/)
 assert.doesNotThrow(()=>f.d.prepare('INSERT INTO wallet_proofs VALUES(?,?)').run(8192,'market:'+f.task))
})
