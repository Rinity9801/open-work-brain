import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {impressions} from '../src/impressions.js'
import {reviewerKey} from '../src/reviewer.js'
import {Fake} from './helpers/cashu.mjs'
import {dbFixture,exchange} from './helpers/campaign-ledger.mjs'
import {lockedDeposit} from '../src/market-pay.js'
import {activateWalletLimit} from '../src/campaign-pay.js'
test('private video submission, reviewer playback and credit',async()=>{
 const bytes=fs.readFileSync(new URL('./fixtures/first-impression.mp4',import.meta.url)),w=new Fake(),{db,d}=await dbFixture(w),store=new Map()
 const bucket={put:async(k,body,m)=>store.set(k,{v:new Uint8Array(await new Response(body).arrayBuffer()),...m}),delete:async k=>store.delete(k),head:async k=>({size:store.get(k).v.length,httpMetadata:store.get(k).httpMetadata}),get:async(k,{range:r})=>({body:store.get(k).v.slice(r.offset,r.offset+r.length)})}
 const npub='npub1yxd53jkacz02yxfskkcmuwpscnfgzxx4mfpem6fs96a0jze8dfasgx3ylt',env={DB:db,WALLET_KEY:'f3'.repeat(32),CAMPAIGN_ENABLED:'1',CARACAS_REVIEWER_NPUB:npub,IMPRESSION_VIDEOS:bucket},o={create:true,unitSats:1925,now:()=>w.now,walletFactory:()=>w,fetcher:exchange(w.now)}
 await activateWalletLimit(env,o);d.exec('INSERT INTO impression_price VALUES(1,1925,1)')
 await lockedDeposit(env,'leo-impressions-v1',9625,o);w.quotes.get('q1').state='PAID';await lockedDeposit(env,'leo-impressions-v1',9625,o)
 d.prepare('INSERT INTO reviewer_login(worker,pubkey,until_ms,deadline) VALUES(?,?,?,0)').run('b',reviewerKey(npub),Date.now()+30000)
 const call=(id,path,data,headers={})=>impressions(new Request('https://test/api/impressions/'+path,{method:data?'POST':'GET',body:data,headers:data?{'content-length':String(data.length),...headers}:headers}),env,{id,json:x=>x,fail:(n,m)=>{throw Error(n+' '+m)},body:r=>r.json()})
 await assert.rejects(call('a','submit',Buffer.alloc(150)),/415/);assert.equal(store.size,0)
 await call('a','submit',bytes);const q=await call('b','');assert.equal(q.queue.length,1);const ref=q.queue[0].id
 await assert.rejects(call(null,'video?id='+ref),/404/);const v=await call('b','video?id='+ref);assert.deepEqual(Buffer.from(await v.arrayBuffer()),bytes)
 const r=await call('b','video?id='+ref,null,{range:'bytes=0-31'});assert.equal(r.status,206);assert.equal((await r.arrayBuffer()).byteLength,32)
 await call('b','review',JSON.stringify({id:ref,state:'accepted'}));assert.equal((await call('a','')).mine,'accepted')
})
