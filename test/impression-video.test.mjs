import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {impressions} from '../src/impressions.js'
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
 await assert.rejects(call('a','submit',Buffer.alloc(150)),/415/);assert.equal(store.size,0)
 await assert.rejects(call('b','submit',bytes),/403/)
 await call('a','submit',bytes)
 const q=await call('b','review');assert.equal(q.queue.length,1)
 const [{id:ref,at,canReview}]=q.queue
 assert.equal(canReview,true);assert.ok(Number.isInteger(at));assert.deepEqual(Object.keys(q.queue[0]).sort(),['answer','at','canReview','id'])
 assert.deepEqual((await call('legacy','review')).queue,q.queue)
 assert.deepEqual((await call(null,'')).queue,[]);assert.deepEqual((await call('a','')).queue,[])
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
  await assert.rejects(decide(blocked,ref),/403/)
 }
 login('nostr_login','b',assigned,1);await assert.rejects(call('b','review'),/401/);login('nostr_login','b',assigned)
 const v=await call('b','video?id='+ref);assert.deepEqual(Buffer.from(await v.arrayBuffer()),bytes);assert.match(v.headers.get('cache-control'),/private.*no-store/)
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
})
