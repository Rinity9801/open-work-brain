import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
test('Rewards and fees share one lifetime limit, retry and refill do not reset it',()=>{
 const d=new DatabaseSync(':memory:');for(const file of ['0001','0002'])d.exec(readFileSync(new URL('../migrations/'+file+'.sql',import.meta.url),'utf8'))
 d.exec("INSERT INTO workers VALUES ('w','test',0);UPDATE missions SET budget=10000")
 const submit=(id,m='place',n=10)=>d.prepare("INSERT INTO submissions(id,worker,mission,amount,stamp,body,hash) VALUES(?,'w',?,?,0,'{}',?)").run(id,m,n,id)
 const fee=(id,n)=>d.prepare('INSERT INTO network_fee_reserves VALUES(?,?)').run(id,n)
 assert.throws(()=>submit('x','book',20),/locked/);assert.throws(()=>submit('x','place',1),/cap/)
 submit('a');d.exec("UPDATE submissions SET state='declined' WHERE id='a'");assert.equal(d.prepare('SELECT sats FROM lifetime_committed').get().sats,0)
 submit('b');d.exec("UPDATE submissions SET state='accepted' WHERE id='b'")
 fee('first',9990);assert.throws(()=>fee('first',0));assert.throws(()=>fee('second',1),/cap/)
 d.exec('UPDATE missions SET budget=budget+5000');assert.throws(()=>submit('c'),/cap/)
 assert.throws(()=>d.exec("UPDATE submissions SET state='declined' WHERE id='b'"));assert.throws(()=>d.exec('DELETE FROM network_fee_reserves'));assert.equal(d.prepare('SELECT sats FROM lifetime_committed').get().sats,10000)
})
