import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import {Fake,invoice} from './helpers/cashu.mjs'
import {requesterDeposit} from '../src/market-pay.js'
import {unseal} from '../src/funding.js'
function suite(amount=13){
 const d=new DatabaseSync(':memory:')
 for(const f of fs.readdirSync(new URL('../migrations/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())d.exec(fs.readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'))
 const db={prepare(sql){const s=d.prepare(sql);const b=(...v)=>({bind:b,first:async()=>s.get(...v),run:()=>s.run(...v)});return b()},async batch(items){d.exec('BEGIN');try{const result=[];for(const i of items)result.push(i.run());d.exec('COMMIT');return result}catch(e){d.exec('ROLLBACK');throw e}}}
 const w=new Fake(),env={DB:db,WALLET_KEY:'a1'.repeat(32)},id=crypto.randomUUID()
 d.prepare('INSERT INTO workers(id,token_hash,created) VALUES(?,?,?)').run('owner','test1',w.now)
 d.prepare('INSERT INTO market_tasks(id,owner,title,details,reward,created,request_key) VALUES(?,?,?,?,?,?,?)').run(id,'owner','Test','Test request',amount,w.now,crypto.randomUUID())
 const go=(create=false)=>requesterDeposit(env,id,amount,{create,walletFactory:()=>w,now:()=>w.now})
 const published=()=>d.prepare("SELECT count(*) n FROM market_tasks WHERE state='published'").get().n
 return {d,w,env,id,go,published,amount}
}
test('private requester checkout reuses one invoice, publishes only against verified issuer proofs, credits once',async()=>{
 const {d,w,go,published,amount}=suite();assert.deepEqual(await go(),{status:'unpaid'});assert.equal(w.n,0)
 const [a,b]=await Promise.all([go(true),go(true)]);assert.equal(a.invoice,b.invoice);assert.equal(a.status,'unpaid');assert.equal(published(),0)
 const q=[...w.quotes.values()].find(x=>x.request===a.invoice);q.state='PAID';assert.deepEqual(await go(),{status:'funded'});assert.equal(published(),1);assert.equal(w.issues,1)
 assert.deepEqual(await go(true),{status:'funded'});assert.equal(w.issues,1)
 assert.equal(d.prepare('SELECT sats FROM lifetime_committed').get().sats,0);assert.equal(d.prepare('SELECT count(*) n FROM wallet_payouts').get().n,0);
 const p=d.prepare('SELECT sum(amount) total, min(enc) cipher FROM wallet_proofs').get();assert.equal(p.total,amount);assert.match(p.cipher,/^v1\./)
})
test('a lost issuance response restores only the same encrypted outputs and can finish after invoice expiry',async()=>{
 const {d,w,env,id,go,published,amount}=suite();await go(true);w.quotes.get('q1').state='PAID';w.drop=true
 assert.deepEqual(await go(),{status:'confirming'});assert.equal(published(),0)
 const row=d.prepare('SELECT * FROM market_deposits').get();assert.equal(row.state,'minting');assert.match(row.outputs_enc,/^ow1:/);assert.equal((await unseal(env,'market:'+id+':outputs:'+amount,row.outputs_enc)).length,3)
 w.now+=7200000;assert.equal((await go()).status,'funded');assert.equal(w.issues,1);assert.equal(published(),1)
})
test('wrong encoded reward or changed quote cannot publish',async()=>{
 const {d,w,go,published}=suite();w.badEncoded=true;await assert.rejects(go(true),/invoice mismatch/);assert.equal(d.prepare('SELECT count(*) n FROM market_deposits').get().n,0)
 w.badEncoded=false;await go(true);for(const override of [{pubkey:'bad'},{quote:'other'},{request:invoice(13,w.now,44)},{amount:12},{unit:'usd'}]){
 w.override=override;await assert.rejects(go());assert.equal(published(),0)}
})
test('missing DLEQ and spent proofs hold the task; expired UNPAID quotes are not published or replaced',async()=>{
 const {w,go,published}=suite();await go(true);w.now+=7200000;assert.equal((await go(true)).status,'expired');assert.equal(w.n,1)
 w.quotes.get('q1').state='PAID';w.noDleq=true;await assert.rejects(go(),/Invalid requester proof/);assert.equal(published(),0)
 w.spent=true;await assert.rejects(go(),/spendable/);assert.equal(published(),0)
})

test('two concurrent settlement polls import a single set of proofs and publish only once',async()=>{
 const {w,go,d,published,amount}=suite();await go(true);w.quotes.get('q1').state='PAID'
 const both=await Promise.all([go(),go()]);assert.ok(both.every(x=>['funded','confirming'].includes(x.status)));assert.ok(both.some(x=>x.status==='funded'))
 assert.equal(w.issues,1);assert.equal(published(),1);assert.equal(d.prepare('SELECT sum(amount) n FROM wallet_proofs').get().n,amount)
})
test('a saved large draft can get one invoice, settle and publish at a full operator cap',async()=>{
 const {d,w,go,published,amount}=suite(24567);d.exec("INSERT INTO network_fee_reserves(payment,sats) VALUES('cap-test',10000)")
 const a=await go(true);assert.equal(a.status,'unpaid');assert.deepEqual(await go(true),a);assert.equal(published(),0);
 w.quotes.get('q1').state='PAID';assert.deepEqual(await go(),{status:'funded'});assert.deepEqual(await go(true),{status:'funded'});
 assert.equal(published(),1);assert.equal(d.prepare('SELECT sum(amount) n FROM wallet_proofs').get().n,amount);
 assert.equal(d.prepare('SELECT sats FROM lifetime_committed').get().sats,10000);
 assert.equal(d.prepare('SELECT count(*) n FROM wallet_payouts').get().n,0);
})
test('provider limits are checked before creating a quote and cannot strand an existing invoice',async()=>{
 const {d,w,go,published}=suite();
 w.getMintInfo=()=>({isSupported:()=>({disabled:false,params:[{method:'bolt11',unit:'sat',max_amount:12}]})});
 await assert.rejects(go(true),e=>e.status===422&&e.message.includes('12 sats'));assert.equal(w.n,0);assert.equal(published(),0);
 w.getMintInfo=Fake.prototype.getMintInfo;await go(true);w.quotes.get('q1').state='PAID';
 w.getMintInfo=()=>({isSupported:()=>({disabled:true,params:[]}),maxArrayLength:1000});assert.deepEqual(await go(),{status:'funded'});assert.equal(published(),1);
})
test('live Forge may omit expiry on status lookup; invoice and saved expiry stay bound',async()=>{
 const {w,go,published}=suite();const original=await go(true);w.override={expiry:null};
 assert.deepEqual(await go(),original);assert.equal(published(),0);
})
