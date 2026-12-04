import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {campaignDashboard} from '../src/caracas-admin.js'

// More than the old 180-row private summary limit; no real photos or payments.
test('campaign photo inbox pages every completion privately, prioritizes pending decisions and retains the record after image expiry',async()=>{
 const sql=new DatabaseSync(':memory:')
 try{
  for(const f of readdirSync(new URL('../migrations/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'))
  const db={prepare(q){const p=sql.prepare(q);function bind(...args){return {bind,first:async k=>p.get(...args)?.[k],all:async()=>({results:p.all(...args)})}}return bind()}}
  const now=Date.now(),add=sql.prepare('INSERT INTO caracas_captures(id,worker,state,taken,uploaded,checked,tries,jpeg,digest,ai_consent) VALUES(?,?,?,?,?,?,?,?,?,1)')
  for(let i=0;i<187;i++){
   const id='proof-'+i
   sql.prepare('INSERT INTO workers(id,token_hash,created) VALUES(?,?,1)').run(id,id);sql.prepare('INSERT INTO caracas_members VALUES(?,1)').run(id)
   const state=i<183?'approved':['review','checking','pass','rejected'][i-183]
   add.run(id,id,state,i,now-i,state==='checking'?now:1,state==='review'?3:1,i===0?null:new Uint8Array([1,2]),id)
  }
  const open=(filter,page=1)=>campaignDashboard(db,new URLSearchParams({filter,page}),{funded:250},(status,m)=>{throw Object.assign(Error(m),{status})})
  const queue=(await open('inbox')).activity
  assert.equal(queue.filter,'pending');assert.equal(queue.total,3);assert.deepEqual(queue.rows.map(r=>r.status),['review','pass','checking'])
  assert.deepEqual(queue.rows.map(r=>r.retryState),['exhausted',null,'wait'])
  const all=[]
  for(let page=1;page<=7;page++)all.push(...(await open('approved',page)).activity.rows)
  assert.equal(all.length,183);assert.equal(new Set(all.map(r=>r.id)).size,183)
  assert.equal(all[0].hasPhoto,false);assert.equal(all.at(-1).hasPhoto,true)
  assert.ok(all.every(r=>r.status==='approved'&&!('worker' in r)&&!('jpeg' in r)&&!('lat' in r)))
  sql.exec("UPDATE caracas_captures SET state='rejected' WHERE state IN ('review','checking','pass')")
  assert.equal((await open('inbox')).activity.filter,'approved')
  assert.equal((await open('pending',2)).activity.page,1)
 }finally{sql.close()}
})
