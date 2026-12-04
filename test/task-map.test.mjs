import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import worker from '../src/worker.js'

function bind(db){return{prepare(sql){const stmt=db.prepare(sql);const b=(...vars)=>({bind:b,first:async k=>{const row=stmt.get(...vars);return k?(row?.[k]??null):row||null},all:async()=>({results:stmt.all(...vars)}),run:async()=>({meta:{changes:stmt.run(...vars).changes}})});return b()}}}

test('task map is reviewer-only and returns rounded, anonymous Venezuelan locations',async()=>{
 const db=new DatabaseSync(':memory:')
 for(const f of fs.readdirSync(new URL('../migrations',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())db.exec(fs.readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'))
 db.exec("INSERT INTO workers(id,token_hash,created) VALUES('w1','h1',1),('w2','h2',1),('w3','h3',1),('w4','h4',1); UPDATE missions SET budget=1000 WHERE id IN ('place','book')")
 // Submissions start pending at the mission's reward, then a reviewer decides.
 const submit=db.prepare("INSERT INTO submissions(id,worker,mission,amount,stamp,body,hash) SELECT ?,?,id,reward,?,?,? FROM missions WHERE id=?")
 submit.run('s1','w1',1,JSON.stringify({position:{lat:10.4806123,lng:-66.9036789,accuracy:9}}),'a','place')
 submit.run('s2','w2',2,JSON.stringify({position:{lat:10.65,lng:-71.61,accuracy:9}}),'b','place')
 submit.run('s3','w3',3,JSON.stringify({position:{lat:1,lng:1,accuracy:9}}),'c','place')   // outside Venezuela
 db.exec("UPDATE submissions SET state='accepted',reviewed=5 WHERE id IN ('s1','s3')")
 const env={DB:bind(db),REVIEW_TOKEN:'test-only'}
 const call=auth=>worker.fetch(new Request('https://test.invalid/api/review/task-map',{headers:{authorization:auth||''}}),env)

 assert.equal((await call()).status,403)
 assert.equal((await call('Bearer wrong')).status,403)
 const res=await call('Bearer test-only')
 assert.equal(res.status,200)
 const out=await res.json()
 assert.deepEqual(out,{points:[[10.481,-66.904,'approved'],[10.65,-71.61,'pending']],counts:{approved:1,pending:1,rejected:0}})
 assert.ok(!JSON.stringify(out).match(/\bw[1-4]\b/))
})
