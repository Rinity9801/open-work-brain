import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import worker from '../src/worker.js'
import {pruneImpressionEvents,testimonialTracking} from '../src/impression-tracking.js'
import {dbFixture,exchange} from './helpers/campaign-ledger.mjs'
import {Fake} from './helpers/cashu.mjs'
import {lockedDeposit} from '../src/market-pay.js'
import {activateWalletLimit} from '../src/campaign-pay.js'
import {reviewerKey} from '../src/reviewer.js'

const origin='https://test.invalid',npub='npub1yxd53jkacz02yxfskkcmuwpscnfgzxx4mfpem6fs96a0jze8dfasgx3ylt'
function client(env){
 const call=(route,{method='GET',headers={},body}={})=>worker.fetch(new Request(origin+route,{method,headers:{origin,...headers},body}),env)
 const event=(payload,headers)=>call('/api/impressions/events',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(payload)})
 const upload=(attempt,cookie,bytes,more={})=>call('/api/impressions/submit',{method:'POST',headers:{cookie,'x-openwork-attempt':attempt,'content-length':String(bytes.length),...more},body:bytes})
 return {call,event,upload}
}

test('anonymous collection is bounded, deduplicated, and cannot declare a receipt or supply private fields',async()=>{
 const {db,d}=await dbFixture(new Fake()),env={DB:db},c=client(env),attempt=randomUUID()
 const good={attempt,event:'record_tapped'}
 assert.equal((await c.call('/api/impressions/events')).status,405)
 assert.equal((await c.event(good,{origin:'https://other.invalid'})).status,403)
 assert.equal((await c.event(good,{'content-type':'text/plain'})).status,415)
 assert.equal((await c.event({...good,filename:'x'.repeat(300)})).status,413)
 for(const invalid of [
  {...good,attempt:attempt.slice(0,14)+'6'+attempt.slice(15)},{...good,event:'received'},{...good,event:'toString'},
  {...good,worker:'a'},{...good,reason:'network'},{...good,reason:null},{...good,event:'validation_failed'},
  {...good,event:'upload_failed',reason:'server raw text'},{...good,event:'upload_failed',reason:'storage'}
 ])assert.equal((await c.event(invalid)).status,400,JSON.stringify(invalid))
 assert.equal((await c.event(good)).status,204)
 assert.equal((await c.event({...good,attempt:attempt.toUpperCase()})).status,204)
 assert.equal((await c.event({...good,event:'picker_cancelled'})).status,204)
 assert.equal((await c.event({...good,event:'validation_failed',reason:'empty_file'})).status,204)
 const report=await testimonialTracking(db)
 assert.equal(report.windowDays,7)
 assert.equal(report.counts.record_tapped,1)
 assert.equal(report.counts.picker_cancelled,1)
 assert.equal(report.counts.received,0)
 assert.equal(report.lastSeen.record_tapped%60000,0)
 assert.equal(report.lastSeen.received,null)
 assert.deepEqual(report.failures,[{stage:'validation_failed',reason:'empty_file',count:1}])
 assert.ok(!JSON.stringify(report).includes(attempt))
 assert.equal((await c.call('/api/admin/jobs?job=first-impressions')).status,401)
 assert.deepEqual(d.prepare("SELECT name FROM pragma_table_info('impression_events')").all().map(v=>v.name),['attempt','event','reason','server','at'])
 for(let i=0;i<240;i++)await c.event({attempt:randomUUID(),event:'record_tapped'})
 assert.equal(d.prepare('SELECT COUNT(*) AS n FROM impression_events').get().n,240)
 d.prepare('UPDATE impression_events SET at=0 WHERE attempt=?').run(attempt)
 assert.equal((await testimonialTracking(db)).counts.picker_cancelled,0)
 await pruneImpressionEvents(db)
 assert.equal(d.prepare('SELECT COUNT(*) AS n FROM impression_events WHERE attempt=?').get(attempt).n,0)
 d.close()
})

test('authoritative upload outcomes win regardless of arrival order, queue timestamps include older video receipts, and telemetry fails open',async()=>{
 const w=new Fake(),{db,d}=await dbFixture(w),bytes=readFileSync(new URL('./fixtures/first-impression.mp4',import.meta.url)),objects=new Set()
 const bucket={put:async(k,stream)=>{await new Response(stream).arrayBuffer();objects.add(k)},delete:async k=>objects.delete(k)}
 const env={DB:db,WALLET_KEY:'f3'.repeat(32),IMPRESSION_VIDEOS:bucket,WORLD_MAP_REVIEWER_NPUB:npub,CARACAS_REVIEWER_NPUB:npub,CAMPAIGN_ENABLED:'1'}
 const o={create:true,unitSats:1925,now:()=>w.now,walletFactory:()=>w,fetcher:exchange(w.now)}
 await activateWalletLimit(env,o);d.exec('INSERT INTO impression_price VALUES(1,1925,1)')
 await lockedDeposit(env,'leo-impressions-v1',9625,o);w.quotes.get('q1').state='PAID';await lockedDeposit(env,'leo-impressions-v1',9625,o)
 const c=client(env)
 const session=async()=>(await c.call('/api/session',{method:'POST'})).headers.get('set-cookie').split(';')[0]
 const cookie=await session(),admin=await session(),nonce=admin.slice('ow_session='.length),adminId=d.prepare('SELECT id FROM workers WHERE token_hash=?').get(createHash('sha256').update(nonce).digest('hex')).id
 d.prepare('INSERT INTO nostr_login(worker,pubkey,until_ms,deadline) VALUES(?,?,?,0)').run(adminId,reviewerKey(npub),Date.now()+600000)
 d.prepare('INSERT INTO reviewer_login(worker,pubkey,until_ms,deadline) VALUES(?,?,?,0)').run(adminId,reviewerKey(npub),Date.now()+600000)
 const dashboard=async()=>(await(await c.call('/api/admin/jobs?job=first-impressions',{headers:{cookie:admin}})).json()).testimonialTracking
 const headers={'content-type':'application/octet-stream'},bad=randomUUID(),good=randomUUID(),storage=randomUUID(),dbError=randomUUID()
 // Use opposite ordering at each boundary. Both paths must produce one terminal result.
 assert.equal((await c.event({attempt:bad,event:'upload_failed',reason:'rejected'})).status,204)
 assert.equal((await c.upload(bad,cookie,Buffer.alloc(80),headers)).status,415)
 await c.event({attempt:bad,event:'upload_failed',reason:'network'})
 await c.event({attempt:good,event:'upload_started'})
 await c.event({attempt:good,event:'upload_failed',reason:'timeout'})
 assert.equal((await c.upload(randomUUID(),'',bytes)).status,401)
 assert.equal((await c.upload(randomUUID(),admin,bytes)).status,403)
 assert.equal((await c.upload(randomUUID(),cookie,Buffer.alloc(5))).status,413)
 assert.equal((await c.upload(randomUUID(),cookie,bytes,{'x-openwork-video-bytes':String(bytes.length+1)})).status,400)
 env.DB={...db,prepare(sql){if(sql.startsWith('SELECT 1 FROM impression_deposit'))throw Error('private diagnostic');return db.prepare(sql)}}
 assert.equal((await c.upload(randomUUID(),cookie,bytes)).status,503)
 env.DB=db
 env.IMPRESSION_VIDEOS={put:async()=>{throw Error('private diagnostic')}}
 assert.equal((await c.upload(storage,cookie,bytes)).status,503)
 env.IMPRESSION_VIDEOS=bucket
 d.exec("CREATE TRIGGER fake_save_outage BEFORE INSERT ON impression_answers BEGIN SELECT RAISE(ABORT,'private diagnostic'); END")
 assert.equal((await c.upload(dbError,cookie,bytes)).status,503)
 d.exec('DROP TRIGGER fake_save_outage')
 assert.equal((await dashboard()).counts.received,0)
 assert.equal((await dashboard()).pending,0)
 assert.equal((await c.upload(good,cookie,bytes)).status,200)
 await c.event({attempt:good,event:'upload_failed',reason:'network'})
 assert.equal((await c.upload(randomUUID(),cookie,bytes)).status,409)
 // The queue predates tracking. Count current pending videos of any age, but never old or text receipts in the weekly total.
 d.prepare("INSERT INTO impression_answers(id,worker,answer,at) VALUES('historical','a','video:v1',1),('text','b','Old text answer',?)").run(Date.now())
 const report=await dashboard(),confirmed=d.prepare("SELECT id,at FROM impression_answers WHERE at>1 AND answer='video:v1'").get()
 assert.equal(report.pending,2)
 assert.equal(report.counts.received,1)
 assert.equal(report.lastSeen.received,Math.floor(confirmed.at/60000)*60000)
 assert.equal(report.counts.upload_started,10)
 assert.equal(report.counts.upload_failed,9)
 assert.deepEqual(report.failures.map(x=>x.reason).sort(),['availability','file_size','incomplete','no_spot','reviewer','save','session','storage','unsupported_format'])
 assert.ok(report.failures.every(x=>x.count===1&&x.stage==='upload_failed'))
 assert.ok(![good,bad,adminId,nonce,confirmed.id,'private diagnostic'].some(x=>JSON.stringify(report).includes(x)))
 d.prepare("UPDATE impression_answers SET state='declined' WHERE id=?").run(confirmed.id)
 assert.equal((await dashboard()).pending,1)
 assert.equal((await dashboard()).counts.received,1)
 d.exec('DROP TABLE impression_events')
 const nice=(await c.upload(randomUUID(),await session(),bytes))
 assert.equal(nice.status,200)
 assert.equal((await nice.json()).mine,'pending')
 assert.equal(await dashboard(),null)
 d.close()
})

test('admin distinguishes time and reason for failed, recovered, cancelled and unconfirmed attempts without sharing identifiers',async()=>{
 const {db,d}=await dbFixture(new Fake()),env={DB:db},c=client(env)
 const [lost,chosen,transfer,denied,cancelled,immediate,ok]=Array.from({length:7},()=>randomUUID())
 const emit=(id,event,reason)=>c.event({attempt:id,event,...(reason?{reason}:{})})
 for(const [id,event,reason] of [[lost,'record_tapped'],[chosen,'video_selected'],[transfer,'upload_started'],[denied,'validation_failed','picker_denied'],[cancelled,'choose_tapped'],[cancelled,'picker_cancelled'],[ok,'upload_failed','offline'],[ok,'upload_failed','unknown']])assert.equal((await emit(id,event,reason)).status,204)
 d.prepare("INSERT INTO impression_events VALUES(?,'received','',1,?)").run(ok,Date.now())
 d.prepare("UPDATE impression_events SET at=at-3600000").run()
 await emit(immediate,'choose_tapped')
 const r=await testimonialTracking(db)
 assert.deepEqual(r.diagnostics.unconfirmed,{picker:1,selected:1,transfer:1})
 assert.ok(r.diagnostics.recent.some(x=>x.reason==='picker_denied'&&x.recovered===0&&x.at>0))
 assert.ok(['offline','unknown'].every(reason=>r.diagnostics.recent.some(x=>x.reason===reason&&x.recovered===1)))
 assert.ok(![lost,chosen,transfer,denied,ok].some(id=>JSON.stringify(r).includes(id)))
 d.close()
})
