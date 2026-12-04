import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {impressions} from '../src/impressions.js'
import {playVideo} from '../src/impression-video.js'
import {reviewerKey} from '../src/reviewer.js'
import {Fake} from './helpers/cashu.mjs'
import {dbFixture,exchange} from './helpers/campaign-ledger.mjs'
import {lockedDeposit} from '../src/market-pay.js'
import {activateWalletLimit} from '../src/campaign-pay.js'
test('private testimonial queue, playback and one-time credit honor personal Nostr and legacy requester sessions',async t=>{
 const bytes=fs.readFileSync(new URL('./fixtures/first-impression.mp4',import.meta.url)),w=new Fake(),{db,d}=await dbFixture(w),store=new Map()
 t.after(()=>d.close())
 const bucket={put:async(k,body,m)=>store.set(k,{v:new Uint8Array(await new Response(body).arrayBuffer()),...m}),delete:async k=>store.delete(k),head:async k=>({size:store.get(k).v.length,httpMetadata:store.get(k).httpMetadata}),get:async(k,{range:r})=>({body:store.get(k).v.slice(r.offset,r.offset+r.length)})}
 const npub='npub1yxd53jkacz02yxfskkcmuwpscnfgzxx4mfpem6fs96a0jze8dfasgx3ylt',env={DB:db,WALLET_KEY:'f3'.repeat(32),CAMPAIGN_ENABLED:'1',CARACAS_REVIEWER_NPUB:npub,IMPRESSION_VIDEOS:bucket},o={create:true,unitSats:1925,now:()=>w.now,walletFactory:()=>w,fetcher:exchange(w.now)}
 await activateWalletLimit(env,o);d.exec('INSERT INTO impression_price VALUES(1,1925,1)')
 await lockedDeposit(env,'leo-impressions-v1',9625,o);w.quotes.get('q1').state='PAID';await lockedDeposit(env,'leo-impressions-v1',9625,o)
 const assigned=reviewerKey(npub),other='1'.repeat(64),expiry=Date.now()+120000
 d.exec("INSERT INTO workers(id,token_hash,created) VALUES('legacy','legacy',1),('admin','admin',1),('third','third',1)")
 const login=(table,user,key,until=expiry)=>d.prepare(`INSERT OR REPLACE INTO ${table}(worker,pubkey,until_ms,deadline) VALUES(?,?,?,0)`).run(user,key,until)
 login('nostr_login','b',assigned)
 login('reviewer_login','legacy',assigned)
 const call=(id,path,data,headers={})=>impressions(new Request('https://test/api/impressions/'+path,{method:data?'POST':'GET',body:data,headers:data?{'content-length':String(data.length),...headers}:headers}),env,{id,json:x=>x,fail:(n,m)=>{throw Error(n+' '+m)},body:r=>r.json()})
 const decide=(worker,id,state='accepted')=>call(worker,'review',JSON.stringify({id,state}))
 assert.deepEqual(await call('b','approved'),{approved:[]})
 await assert.rejects(call('b','approved','{}'),/405/)
 await assert.rejects(call('a','submit',Buffer.alloc(150)),/415/);assert.equal(store.size,0)
 await assert.rejects(call('b','submit',bytes),/403/)
 await call('a','submit',bytes)
 const q=await call('b','review');assert.equal(q.queue.length,1)
 const [{id:ref,at,canReview}]=q.queue
 assert.equal(canReview,true);assert.ok(Number.isInteger(at));assert.deepEqual(Object.keys(q.queue[0]).sort(),['answer','at','canReview','id'])
 assert.deepEqual((await call('legacy','review')).queue,q.queue)
 assert.deepEqual((await call(null,'')).queue,[]);assert.deepEqual((await call('a','')).queue,[])
 for(const id of [null,'a'])await assert.rejects(call(id,'approved'),/401/)
 assert.ok(!('approved' in await call('b','')))
 await assert.rejects(call(null,'review'),/401/);await assert.rejects(decide('a',ref),/401/)
 await assert.rejects(call(null,'video?id='+ref),/404/);await assert.rejects(call('a','video?id='+ref),/404/)
 // Switching accounts in a previously trusted browser immediately drops its old campaign access.
 login('nostr_login','legacy',other)
 await assert.rejects(call('legacy','review'),/403/)
 env.WORLD_MAP_REVIEWER_NPUB='npub1qqqqqq0u2gj96tdfvqymdqn739k4s0h9rzdwyegfmalv28j7a5ssh5ntu2'
 login('map_reviewer_login','admin',reviewerKey(env.WORLD_MAP_REVIEWER_NPUB))
 for(const blocked of ['legacy','admin']){
  assert.deepEqual((await call(blocked,'')).queue,[])
  await assert.rejects(call(blocked,'video?id='+ref),/404/)
  await assert.rejects(call(blocked,'approved'),/403/)
  await assert.rejects(decide(blocked,ref),/403/)
 }
 login('nostr_login','b',assigned,1);await assert.rejects(call('b','review'),/401/);await assert.rejects(call('b','approved'),/401/);login('nostr_login','b',assigned)
 const v=await call('b','video?id='+ref);assert.deepEqual(Buffer.from(await v.arrayBuffer()),bytes);assert.match(v.headers.get('cache-control'),/private.*no-store/)
 // A saved copy is named for the day it was sent and its id, with the extension of its real type, never just "video".
 const saved='testimonial-'+new Date(at).toISOString().slice(0,10)+'-'+ref.slice(0,8)+'.mp4'
 assert.equal(v.headers.get('content-disposition'),`inline; filename="${saved}"`)
 assert.equal((await call('b','video?id='+ref+'&download=1')).headers.get('content-disposition'),`attachment; filename="${saved}"`)
 const r=await call('b','video?id='+ref,null,{range:'bytes=0-31'});assert.equal(r.status,206);assert.equal((await r.arrayBuffer()).byteLength,32)
 await assert.rejects(decide('b','no-such-video'),/404/);await assert.rejects(decide('b',ref,'pending'),/400/)
 login('nostr_login','a',assigned);assert.equal((await call('a','review')).queue[0].canReview,false)
 await assert.rejects(decide('a',ref),/403/)
 await assert.rejects(decide('a',ref,'declined'),/403/)
 d.exec("DELETE FROM nostr_login WHERE worker='a'")
 // Two taps (also covers a response lost after commit) yield one credit.
 const results=await Promise.all([decide('b',ref),decide('b',ref)])
 for(const result of results){assert.deepEqual(result.queue,[]);assert.equal(result.remaining,4)}
 assert.equal((await call('a','')).mine,'accepted')
 await assert.rejects(decide('b',ref,'declined'),/409/)
 assert.deepEqual({...d.prepare("SELECT worker,mission,amount,state FROM submissions WHERE id=?").get('impression:'+ref)},
  {worker:'a',mission:'leo:impressions',amount:1925,state:'accepted'})
 await call('third','submit',bytes)
 const next=(await call('b','review')).queue[0].id
 await decide('b',next,'declined');await decide('b',next,'declined');await assert.rejects(decide('b',next),/409/)
 assert.equal((await call('third','')).mine,'declined')
 assert.equal((await call(null,'')).remaining,4)
 assert.equal(d.prepare("SELECT count(*) n FROM submissions WHERE mission='leo:impressions'").get().n,1)
 await assert.rejects(call('third','video?id='+ref),/404/)
 // Read-only DB makes any accidental credit or decision write in history or replay fail.
 d.exec("INSERT INTO worker_profiles(worker,handle,show_name,updated) VALUES('a','PrivateName',0,1); DELETE FROM nostr_login WHERE worker='legacy'; PRAGMA query_only=ON")
 const history=await call('b','approved')
 assert.equal(history.approved.length,1)
 const [record]=history.approved,{reviewed}=d.prepare('SELECT reviewed FROM submissions WHERE id=?').get('impression:'+ref)
 assert.deepEqual(record,{id:ref,submittedAt:at,creditedAt:reviewed,creditedSats:1925,workerHandle:null,workerAlias:record.workerAlias})
 assert.match(record.workerAlias,/^[0-9A-F]{8}$/)
 assert.deepEqual(await call('legacy','approved'),history)
 const replay=await call('legacy','video?id='+ref,null,{range:'bytes=0-31'})
 assert.equal(replay.status,206);assert.deepEqual(Buffer.from(await replay.arrayBuffer()),bytes.subarray(0,32))
 assert.deepEqual(await call('b','approved'),history)
})

test('approved videos use the matched historical earnings, respect handle visibility and keep unmatched videos playable',async t=>{
 const w=new Fake(),{db,d}=await dbFixture(w);t.after(()=>d.close())
 const npub='npub1yxd53jkacz02yxfskkcmuwpscnfgzxx4mfpem6fs96a0jze8dfasgx3ylt'
 const env={DB:db,CARACAS_REVIEWER_NPUB:npub,WALLET_KEY:'f3'.repeat(32),CAMPAIGN_ENABLED:'1'}
 const opts={create:true,unitSats:1925,now:()=>w.now,walletFactory:()=>w,fetcher:exchange(w.now)}
 await activateWalletLimit(env,opts);d.exec('INSERT INTO impression_price VALUES(1,1925,1)')
 await lockedDeposit(env,'leo-impressions-v1',9625,opts);w.quotes.get('q1').state='PAID';await lockedDeposit(env,'leo-impressions-v1',9625,opts)
 d.prepare("INSERT INTO nostr_login(worker,pubkey,until_ms,deadline) VALUES('b',?,?,0)").run(reviewerKey(npub),Date.now()+120000)
 const add=(id,worker,answer,at,state)=>{
  d.prepare('INSERT INTO workers(id,token_hash,created) VALUES(?,?,1)').run(worker,worker)
  d.prepare('INSERT INTO impression_answers(id,worker,answer,at) VALUES(?,?,?,?)').run(id,worker,answer,at)
  if(state!=='pending')d.prepare('UPDATE impression_answers SET state=? WHERE id=?').run(state,id)
 }
 add('video1','private-worker-1','video:v1',3000,'accepted')
 add('video2','private-worker-2','video:v1',1000,'accepted')
 add('legacy','private-worker-3','Written feedback.',4000,'accepted')
 add('waiting','private-worker-4','video:v1',5000,'pending')
 add('rejected','private-worker-5','video:v1',6000,'declined')
 d.exec(`INSERT INTO worker_profiles(worker,handle,show_name,updated) VALUES('private-worker-1','PrivateName',0,1),('private-worker-2','PublicName',1,1);
  UPDATE submissions SET reviewed=4000 WHERE id='impression:video1';
  UPDATE submissions SET reviewed=6000 WHERE id='impression:video2';
  UPDATE impression_price SET unit=3333`)
 const call=path=>impressions(new Request('https://test/api/impressions/'+path),env,
  {id:'b',json:x=>x,fail:(n,m)=>{throw Error(n+' '+m)}})
 const history=async()=>(await call('approved')).approved
 const rows=await history()
 assert.deepEqual(rows.map(r=>[r.id,r.submittedAt,r.creditedAt,r.workerHandle,r.creditedSats]),
  [['video2',1000,6000,'PublicName',1925],['video1',3000,4000,null,1925]])
 assert.match(rows[0].workerAlias,/^[A-F0-9]{8}$/)
 assert.notEqual(rows[0].workerAlias,rows[1].workerAlias)
 assert.doesNotMatch(JSON.stringify(rows),/private-worker|PrivateName/)
 d.exec("UPDATE worker_profiles SET show_name=0 WHERE handle='PublicName'")
 const [hidden]=await history()
 assert.equal(hidden.workerHandle,null);assert.equal(hidden.workerAlias,rows[0].workerAlias)
 const bytes=fs.readFileSync(new URL('./fixtures/first-impression.mp4',import.meta.url))
 env.IMPRESSION_VIDEOS={head:async key=>key==='video2'?{size:bytes.length,httpMetadata:{contentType:'video/mp4'}}:null,get:async()=>({body:bytes})}
 // Model damaged historical associations only within this throwaway fixture.
 // Roll back each case, including any change to the guard normally preventing it.
 for(const damage of [
  "UPDATE submissions SET id='missing' WHERE id='impression:video2'",
  "DROP TRIGGER immutable_reward; UPDATE submissions SET worker='private-worker-1' WHERE id='impression:video2'",
  "DROP TRIGGER immutable_reward; UPDATE submissions SET mission='place' WHERE id='impression:video2'",
  "DROP TRIGGER terminal_reward; UPDATE submissions SET state='pending' WHERE id='impression:video2'",
 ]){
  d.exec('SAVEPOINT damage;'+damage)
  try{
   const all=await history()
   assert.deepEqual(all.map(r=>r.id),['video1','video2'])
   assert.deepEqual(all[1],{id:'video2',submittedAt:1000,creditedAt:null,creditedSats:null,workerHandle:null,workerAlias:null})
   const replay=await call('video?id='+all[1].id)
   assert.equal(replay.status,200);assert.deepEqual(Buffer.from(await replay.arrayBuffer()),bytes)
  }finally{d.exec('ROLLBACK TO damage; RELEASE damage')}
 }
})

test('a saved testimonial keeps the extension of its real video type, and its name cannot break the header',async()=>{
 const get=(type,name,query='')=>playVideo(new Request('https://test/api/impressions/video?id=x'+query),{head:async()=>({size:4,httpMetadata:{contentType:type}}),get:async()=>({body:new Uint8Array(4)})},'x',name)
 for(const [type,ext] of [['video/mp4','mp4'],['video/quicktime','mov'],['video/webm','webm'],['video/3gpp','3gp'],['video/3gpp2','3g2']]){
  const r=await get(type,'testimonial-2026-12-03-ab12cd34','&download=1')
  assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),type)
  assert.equal(r.headers.get('content-disposition'),`attachment; filename="testimonial-2026-12-03-ab12cd34.${ext}"`)
 }
 assert.equal((await get('video/mp4','../a"b\\c;d')).headers.get('content-disposition'),'inline; filename="..abcd.mp4"')
 assert.equal((await get('video/mp4','"/')).headers.get('content-disposition'),'inline; filename="video.mp4"')
 assert.equal((await get('video/webm')).headers.get('content-disposition'),'inline; filename="video.webm"')
})
