import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Fake} from './helpers/cashu.mjs'
import {dbFixture,exchange} from './helpers/campaign-ledger.mjs'
import {activateWalletLimit} from '../src/campaign-pay.js'
import {lockedDeposit} from '../src/market-pay.js'
import {chunkUpload,pruneImpressionUploads,partBytes,largeVideoLimit} from '../src/impression-chunks.js'

const clip=readFileSync(new URL('./fixtures/first-impression.mp4',import.meta.url))
const fail=(status,msg)=>{throw Object.assign(Error(msg),{status})},is=s=>e=>e.status===s
async function fixture(options){
 const w=new Fake(),{db,d}=await dbFixture(w,options),store=new Map(),trace=[]
 const env={DB:db,WALLET_KEY:'ff'.repeat(32),CAMPAIGN_ENABLED:'1',IMPRESSION_VIDEOS:{
  async put(k,v,m){if(store.has(k)&&m.onlyIf?.has('If-None-Match'))return null
   const bytes=new Uint8Array(await new Response(v).arrayBuffer()),o={key:k,size:bytes.length,bytes,...m};store.set(k,o);return o},
  async get(k){const o=store.get(k);return o?{...o,body:new Response(o.bytes).body}:null},
  async head(k){return store.get(k)||null},
  async list({prefix}){return {truncated:false,objects:[...store.values()].filter(o=>o.key.startsWith(prefix))}},
  async delete(keys){for(const k of [keys].flat())store.delete(k)}
 }}
 const o={create:true,unitSats:1925,now:()=>w.now,walletFactory:()=>w,fetcher:exchange(w.now)}
 await activateWalletLimit(env,o);d.exec('INSERT INTO impression_price VALUES(1,1925,1)')
 await lockedDeposit(env,'leo-impressions-v1',9625,o);w.quotes.get('q1').state='PAID';await lockedDeposit(env,'leo-impressions-v1',9625,o)
 const call=(op,arg,id='a',reviewer=false)=>{
  const part=op==='upload-part',q=part?'?uploadId='+arg.uploadId+'&part='+arg.i:''
  const req=new Request('https://example.test/api/impressions/'+op+q,{method:'POST',body:part?arg.data:JSON.stringify(arg),headers:part?arg.headers||{}:{'content-type':'application/json'}})
  return chunkUpload(op,req,env,{id,reviewer,fail,body:r=>r.json(),track:async(...v)=>trace.push(v)})
 }
 const count=()=>d.prepare('SELECT count(*) AS n FROM impression_answers').get().n
 return {call,d,env,store,count,trace}
}
test('resumable parts are private, exact and immutable; only a validated complete upload consumes one spot',async()=>{
 const {call,env,store,count,trace}=await fixture(),uploadKey=crypto.randomUUID(),start={bytes:clip.length,uploadKey}
 const u=await call('upload-start',start),x={uploadId:u.uploadId},part={...x,i:1,data:clip}
 assert.equal(u.chunkBytes,partBytes);assert.deepEqual(await call('upload-start',start),u)
 await assert.rejects(call('upload-finish',x),is(409));await assert.rejects(call('upload-part',part,'b'),is(404));await assert.rejects(call('upload-part',part,null),is(401));await assert.rejects(call('upload-part',part,'b',true),is(403))
 await assert.rejects(call('upload-part',{...part,i:2}),is(400));await assert.rejects(call('upload-part',{...part,data:clip.subarray(1)}),is(400));await assert.rejects(call('upload-part',{...part,headers:{'content-length':'100'}}),is(400))
 assert.deepEqual(await call('upload-part',part),{ok:true});assert.deepEqual(await call('upload-part',part),{ok:true})
 await assert.rejects(call('upload-part',{...part,data:Buffer.alloc(clip.length)}),is(409))
 assert.equal(count(),0);await assert.rejects(call('upload-finish',x,'b'),is(404));await call('upload-finish',x);assert.equal(count(),1)
 assert.deepEqual(Buffer.from(store.get(x.uploadId).bytes),clip);await call('upload-finish',x);await pruneImpressionUploads(env)
 assert.equal(store.size,1);assert(store.has(x.uploadId));assert.equal(await call('upload-finish',x),null)
 assert.equal(count(),1);assert(trace.some(t=>t[0]==='received'));await assert.rejects(call('upload-start',start),is(409))
})
test('expiry, replacement and cancellation leave no media or answers; size and capacity are enforced',async()=>{
 const {call,env,d,store,count}=await fixture()
 assert.equal(largeVideoLimit,900_000_000)
 await assert.rejects(call('upload-start',{bytes:900_000_001}),{status:413,message:'Choose a video up to 900 MB.'})
 const s=await call('upload-start',{bytes:900_000_000,uploadKey:crypto.randomUUID()});assert(s.uploadId)
 assert.equal(s.chunkBytes,16*1024*1024);assert.equal(Math.ceil(900_000_000/s.chunkBytes),54)
 await assert.rejects(call('upload-part',{uploadId:s.uploadId,i:55,data:clip}),is(400))
 const u=await call('upload-start',{bytes:clip.length,uploadKey:crypto.randomUUID()});assert.notEqual(s.uploadId,u.uploadId)
 await assert.rejects(call('upload-part',{uploadId:s.uploadId,i:1,data:clip}),is(410))
 await call('upload-part',{uploadId:u.uploadId,i:1,data:clip});assert.equal(store.size,1)
 assert.deepEqual(await call('upload-cancel',u),{ok:true});assert.deepEqual(await call('upload-cancel',u),{ok:true});await pruneImpressionUploads(env);assert.equal(store.size,0)
 const v=await call('upload-start',{bytes:clip.length});await call('upload-part',{uploadId:v.uploadId,i:1,data:clip})
 d.prepare('UPDATE impression_uploads SET expires=1 WHERE id=?').run(v.uploadId)
 await assert.rejects(call('upload-finish',v),is(410));await pruneImpressionUploads(env)
 assert.equal(count(),0);assert.equal(store.size,0);assert.equal(d.prepare('SELECT count(*) n FROM impression_uploads').get().n,0)
 for(let i=0;i<4;i++)await call('upload-start',{bytes:clip.length,uploadKey:crypto.randomUUID()})
 await assert.rejects(call('upload-start',{bytes:clip.length,uploadKey:crypto.randomUUID()}),is(429))
})
test('invalid assembled video is rejected and its parts are deleted; no answer or payout',async()=>{
 const {call,env,count,store,trace}=await fixture(),data=Buffer.alloc(1024),u=await call('upload-start',{bytes:data.length})
 await call('upload-part',{uploadId:u.uploadId,i:1,data});await assert.rejects(call('upload-finish',u),is(415))
 assert.equal(count(),0);assert(trace.some(t=>t[1]==='unsupported_format'));await pruneImpressionUploads(env);assert.equal(store.size,0)
})
test('out-of-order pieces reconstruct identical media and preserve the existing five-answer guard',async()=>{
 const {call,count,store,env,d}=await fixture()
 const data=Buffer.alloc(partBytes+8192)
 clip.copy(data);data.writeUInt32BE(data.length-clip.length,clip.length);data.write('free',clip.length+4)
 const a=await call('upload-start',{bytes:data.length},'a')
 const p=(i,data)=>({uploadId:a.uploadId,i,data})
 await call('upload-part',p(2,data.subarray(partBytes)));assert.equal(count(),0)
 await assert.rejects(call('upload-finish',a),is(409));await call('upload-part',p(1,data.subarray(0,partBytes)));assert.equal(count(),0)
 await call('upload-finish',a);assert.deepEqual(Buffer.from(store.get(a.uploadId).bytes),data)
 const b=await call('upload-start',{bytes:clip.length},'b')
 await call('upload-part',{uploadId:b.uploadId,i:1,data:clip},'b')
 for(let n=0;n<4;n++){const w='fixture-'+n;d.prepare('INSERT INTO workers(id,token_hash,created) VALUES(?,?,1)').run(w,w)
  d.prepare("INSERT INTO impression_answers(id,worker,answer,at) VALUES(?,?,'video:v1',1)").run(w,w)}
 await assert.rejects(call('upload-finish',b,'b'),is(409));assert.equal(count(),5)
 assert.equal(d.prepare('SELECT count(*) n FROM impression_answers WHERE worker=?').get('b').n,0)
 await pruneImpressionUploads(env);assert.equal(store.size,1);assert(store.has(a.uploadId))
})

test('0040 preserves staged parts, leases, indexes and the ability to resume a pre-migration upload',async()=>{
 const {call,d,store,count}=await fixture({through:'0039.sql'})
 const start={bytes:clip.length,uploadKey:crypto.randomUUID()}
 const old=await call('upload-start',{bytes:32}),active=await call('upload-start',start)
 const finishing=await call('upload-start',{bytes:536870912},'b')
 await call('upload-part',{uploadId:active.uploadId,i:1,data:clip})
 d.prepare("UPDATE impression_uploads SET state='finishing',lease='existing-lease',lease_until=777 WHERE id=?").run(finishing.uploadId)
 const rows=()=>d.prepare('SELECT * FROM impression_uploads ORDER BY id').all()
 const schema=()=>d.prepare("SELECT type,name,sql FROM sqlite_schema WHERE name!='impression_uploads' ORDER BY type,name").all()
 const before=rows(),otherSchema=schema()
 assert.deepEqual(before.map(r=>r.state).sort(),['discard','finishing','open'])
 const resize=n=>d.prepare('UPDATE impression_uploads SET bytes=? WHERE id=?').run(n,old.uploadId)
 assert.throws(()=>resize(536870913),/CHECK constraint/)
 const migration=readFileSync(new URL('../migrations/0040.sql',import.meta.url),'utf8')
 d.exec('BEGIN');try{d.exec(migration);d.exec('COMMIT')}catch(e){d.exec('ROLLBACK');throw e}
 assert.deepEqual(rows(),before);assert.deepEqual(schema(),otherSchema)
 assert.deepEqual(d.prepare('PRAGMA foreign_key_check').all(),[])
 assert.equal(d.prepare('PRAGMA foreign_keys').get().foreign_keys,1)
 assert.throws(()=>d.prepare("UPDATE impression_uploads SET state='open' WHERE id=?").run(old.uploadId),/UNIQUE constraint/)
 resize(900_000_000);assert.throws(()=>resize(900_000_001),/CHECK constraint/);assert.throws(()=>resize(31),/CHECK constraint/)
 assert.deepEqual(await call('upload-start',start),active)
 assert.equal(count(),0);await call('upload-finish',active)
 assert.equal(count(),1);assert.deepEqual(Buffer.from(store.get(active.uploadId).bytes),clip)
})
