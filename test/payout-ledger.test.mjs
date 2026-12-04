import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
function withDb(){const d=new DatabaseSync(':memory:');for(const f of fs.readdirSync(new URL('../migrations',import.meta.url)).filter(x=>x.endsWith('.sql')).sort()) d.exec(fs.readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));return d}
test('funding cannot increase mission budgets without 1000 in proofs; payout holds, fees and change reconcile',()=>{
 const d=withDb();const q=s=>d.prepare(s).get();const n=(s,...a)=>d.prepare(s).run(...a)
 d.exec("INSERT INTO wallet_funding VALUES('f',1,'open',1000,'test','test','t',100,NULL,1,1);UPDATE wallet_funding SET status='minting',outputs_enc='test';INSERT INTO wallet_keysets VALUES('k','sat',0,'{}',1)")
 assert.throws(()=>d.exec("UPDATE wallet_funding SET status='funded'"),/funding mismatch/)
 const amounts=[512,256,128,64,16,8,8,4,2,2];assert.equal(amounts.reduce((a,b)=>a+b,0),1000)
 const proof=(id,amt,origin)=>n("INSERT INTO wallet_proofs(y,keyset,amount,enc,origin) VALUES(?,'k',?,'test',?)",String(id).padStart(66,'0'),amt,origin)
 amounts.forEach((a,i)=>proof(i,a,'f'));d.exec("UPDATE wallet_funding SET status='funded'")
 assert.equal(q('SELECT sum(budget) n FROM missions').n,820);assert.equal(q('SELECT fees FROM wallet_pool').fees,180)
 assert.throws(()=>d.exec("UPDATE wallet_funding SET status='funded'"));d.exec("INSERT INTO workers(id,token_hash,created) VALUES('a','test',0),('b','t2',0);INSERT INTO submissions(id,worker,mission,amount,stamp,body,hash) VALUES('s','a','place',10,1,'{}','h');UPDATE submissions SET state='accepted'")
 const pay=(id,user,amount,total)=>n("INSERT INTO wallet_payouts VALUES(?,?,?,?,1,?,NULL,?,?,?,'test','test',100,'new',1,1)",id,user,amount,total,total-amount,id,id,id)
 assert.throws(()=>pay('bad','b',10,16));assert.throws(()=>pay('bad','a',11,16))
 pay('p','a',10,16);assert.throws(()=>pay('q','a',10,16));assert.throws(()=>d.exec("UPDATE wallet_payouts SET state='reserved' WHERE id='p'"))
 n("UPDATE wallet_proofs SET state='reserved',payout='p' WHERE y=?",String(4).padStart(66,'0'));d.exec("UPDATE wallet_payouts SET state='reserved',updated=2 WHERE id='p';UPDATE wallet_payouts SET state='pending',updated=3 WHERE id='p'")
 assert.equal(q("SELECT sats FROM wallet_available WHERE worker='a'").sats,0)
 // Mint returns 4 sats change: 16 inputs minus 10 reward minus 4 change = 2 sats in actual fees.
 proof(100,4,'p'); d.exec("UPDATE wallet_payouts SET state='paid',change=4,updated=4 WHERE id='p'")
 assert.equal(q('SELECT fees FROM wallet_pool').fees,178);assert.equal(q("SELECT SUM(amount) n FROM wallet_proofs WHERE state='unspent'").n,988)
 assert.throws(()=>d.exec("UPDATE wallet_payouts SET state='paid' WHERE id='p'"))
 assert.throws(()=>pay('replay','a',10,16));assert.equal(q('SELECT sats FROM lifetime_committed').sats,16)
})
