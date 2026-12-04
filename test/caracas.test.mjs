import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {caracas,cleanCaracas} from '../src/caracas.js'
import {createHash} from 'node:crypto'
import {league} from '../src/league.js'
const board=async(env,id)=>(await league(new Request('https://local.test/api/league'),env,{id,json:o=>Response.json(o),fail:(status,m)=>{throw Object.assign(Error(m),{status})}})).json()
const bytes=fs.readFileSync(new URL('./posters.test.mjs',import.meta.url),'utf8').match(/const jpeg='([^']+)'/)[1]
function frame(i){let a=Buffer.from(bytes,'base64');a[a.indexOf(Buffer.from([255,219]))+5]+=i;return a.toString('base64')}
function setup(){
 const raw=new DatabaseSync(':memory:');for(const file of fs.readdirSync(new URL('../migrations/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())raw.exec(fs.readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'))
 const db={prepare(sql){const p=raw.prepare(sql);function bind(...args){const a=args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return {bind,first:async k=>{const r=p.get(...a);return k?r?.[k]:r},run:async()=>({meta:{changes:p.run(...a).changes}}),all:async()=>({results:p.all(...a)})}}return bind()},async batch(s){raw.exec('BEGIN');try{for(const i of s)await i.run();raw.exec('COMMIT')}catch(e){raw.exec('ROLLBACK');throw e}}}
 const key='f'.repeat(64),hash=x=>createHash('sha256').update(x).digest('hex'),env={DB:db,CARACAS_OWNER_HASH:hash(key),DEMO_ENTRY_HASH:hash('e'.repeat(64)),DEMO_FUND_HASH:hash('a'.repeat(64)),CAMPAIGN_ENABLED:'1'}
 for(const u of ['leo','worker','other'])raw.prepare('INSERT INTO workers(id,token_hash,created) VALUES(?,?,1)').run(u,u)
 const fail=(status,msg)=>{throw Object.assign(Error(msg),{status})}
 async function send(op,actor,x,vision='pass'){const req=new Request('https://local.test/api/caracas'+(op?'/'+op:''),{method:x?'POST':'GET',headers:{origin:'https://local.test','x-ow-work-enabled':'yes'}})
 try{return await caracas(req,env,{id:actor,hash,fail,json:(o,s)=>Response.json(o,{status:s??200}),body:async()=>x},{judge:async()=>({status:vision,reason:'Test',model:'stub'})})}catch(e){if(!e.status)throw e;return Response.json({error:e.message},{status:e.status})}}
 function fund(){const now=Date.now();raw.exec("INSERT INTO wallet_funding VALUES('f',1,'open',1000,'t','t','t',100,NULL,1,1);UPDATE wallet_funding SET status='minting',outputs_enc='test';INSERT INTO wallet_keysets VALUES('k','sat',0,'{}',1)")
 function proofs(amount,origin){for(let a=1;a<=amount;a*=2)if(a&amount)raw.prepare("INSERT INTO wallet_proofs(y,keyset,amount,enc,origin) VALUES(?,'k',?,'test',?)").run(crypto.randomUUID().replaceAll('-','').padEnd(66,'0'),a,origin)}
 proofs(1000,'f');raw.exec("UPDATE wallet_funding SET status='funded'")
 raw.prepare('INSERT INTO wallet_limits VALUES(1,?,5000000,5000000,?,?,2000000)').run(now,now,now)
 raw.prepare('INSERT INTO bundle_price VALUES(1,?,?,?,5000000,5000000,2000,120000)').run(now,now,now)
 raw.prepare("INSERT INTO bundle_deposits VALUES('venue-caracas-60-v1',120000,'open','test','invoice','hash',100,NULL,?)").run(now)
 raw.exec("UPDATE bundle_deposits SET state='minting',outputs_enc='test'")
 proofs(100000,'bundle:posters');proofs(2000,'bundle:demo');proofs(18000,'bundle:fees');raw.exec("UPDATE bundle_deposits SET state='funded';UPDATE caracas_job SET locked=1")

 }
 return {send,fund,raw,key,env}
}
test('Caracas campaign requires funding, venue, visual pass and requester review for every $1 credit; no public location or proofs',async()=>{
 const {send,fund,raw,key,env}=setup()
 assert.equal((await send('claim','worker',{})).status,409)
 assert.equal((await send('owner','leo',{key})).status,200);assert.equal((await send('owner','other',{key})).status,409)
 assert.equal((await send('areas','other',{city:'caracas',areas:[]})).status,403)
 assert.equal((await send('areas','leo',{areas:[{lat:11,lng:-67,radius:250}]})).status,422)
 fund();assert.equal((await send('claim','leo',{})).status,403);await send('claim','worker',{})
 const photo={permitted:true,aiConsent:true,jpeg:frame(0),takenAt:Date.now(),lat:10.49,lng:-66.89,accuracy:8}
 assert.equal((await send('placement','worker',{...photo,aiConsent:false})).status,400)
 assert.equal((await send('placement','worker',{...photo,lat:22})).status,422)
 const r=await send('placement','worker',photo);assert.equal(r.status,201);const {id}=await r.json()
 assert.equal((await send('placement','worker',photo)).status,200)
 assert.equal((await send('placement','worker',{...photo,jpeg:frame(1)})).status,422)
 assert.equal((await send('proof/'+id,'other')).status,404);assert.equal((await send('proof/'+id,'leo')).status,200)
 assert.equal((await send('review','other',{id,decision:'accept'})).status,403)
 await send('claim','other',{});const uncertain=await (await send('placement','other',{...photo,takenAt:Date.now(),lat:10.4915,jpeg:frame(2)},'review')).json()
 assert.equal((await send('review','leo',{id:uncertain.id,decision:'accept'})).status,409)
 await send('review','leo',{id:uncertain.id,decision:'reject'});assert.equal((await send('proof/'+uncertain.id,'worker')).status,404)
 for(let i=0;i<2;i++)assert.equal((await send('review','leo',{id,decision:'accept'})).status,200)
 const worker=await (await send('','worker')).json();assert.equal(worker.approved,1);assert.equal(worker.mine.find(x=>x.id===id).earnedSats,2000)
 assert.equal((await send('dashboard',null)).status,403);assert.equal((await send('dashboard','worker')).status,403)
 const {posters}=await(await send('dashboard','leo')).json();assert.equal(posters.length,1);assert.deepEqual([posters[0].lat,posters[0].lng,posters[0].status],[10.5,-66.9,'credited']);assert.ok(!('worker' in posters[0]))
 const pub=await (await send('',null)).json();assert.deepEqual(pub.mine,[]);assert.deepEqual(pub.reviews,[]);assert(!JSON.stringify(pub).includes('-66.89'))
 assert.equal(raw.prepare('SELECT count(*) n FROM campaign_credit').get().n,1);assert.equal(raw.prepare("SELECT amount FROM submissions WHERE worker='worker' AND state='accepted'").get().amount,2000)
 const lg=await board(env,'worker');assert.equal(lg.me.xp,10);assert.deepEqual(lg.rows.map(r=>[r.name,r.xp]),[['You',10]])
})
test('Passing proofs auto-credit once, while unclear and rejected photos stay uncredited',async()=>{
 const {send,fund,raw,key,env}=setup();
 env.CARACAS_AUTO_APPROVE='1';env.LIVE_PAYMENTS='on';
 await send('owner','leo',{key});fund();await send('claim','worker',{});
 const photo={aiConsent:true,jpeg:frame(0),takenAt:Date.now(),lat:10.49,lng:-66.89,accuracy:5};
 const r=await send('placement','worker',photo);
 assert.equal(r.status,201);
 const {id}=await r.json();
 assert.equal((await send('placement','worker',photo)).status,200);
 for(const [i,verdict] of [[1,'review'],[2,'reject']]){
  assert.equal((await send('placement','worker',{...photo,lat:10.49+i*.002,jpeg:frame(i)},verdict)).status,201);
 }
 assert.equal((await send('review','leo',{id,decision:'accept'})).status,200);
 await cleanCaracas(env);
 const worker=await (await send('','worker')).json();
 assert.equal(worker.approved,1);
 assert.deepEqual(worker.mine.map(r=>r.status).sort(),['approved','rejected','review']);
 assert.equal(worker.mine.find(row=>row.id===id).earnedSats,2000);
 assert.equal(raw.prepare('SELECT count(*) AS n FROM campaign_credit').get().n,1);
 assert.equal(raw.prepare('SELECT approval_source AS source FROM caracas_captures WHERE id=?').get(id).source,'automatic');
 assert.equal((await send('dashboard','worker')).status,403);
 const detail=await (await send('dashboard?filter=review','leo')).json();
 assert.equal(detail.summary.claimed,1);
 assert.equal(detail.summary.funded,50);
 assert.equal(detail.summary.submitted,3);
 assert.equal(detail.summary.creditedSats,2000);
 assert.equal(detail.summary.withdrawnSats,0);
 assert.equal(detail.summary.autoApprove,true);
 assert.equal(detail.activity.total,1);
 assert.equal(detail.activity.rows[0].status,'review');
 assert.equal(detail.activity.rows[0].hasPhoto,true);
 assert.ok(!('worker' in detail.activity.rows[0]));
 assert.ok(!('lat' in detail.activity.rows[0]));
 assert.equal((await send('dashboard?filter=unknown','leo')).status,400);
});

test('Auto-approval recovers passed proofs after credit failure and honors the payout pause',async()=>{
 const {send,fund,raw,env}=setup();
 env.CARACAS_AUTO_APPROVE='1';env.LIVE_PAYMENTS='off';
 fund();await send('claim','worker',{});
 const photo={aiConsent:true,jpeg:frame(0),takenAt:Date.now(),lat:10.49,lng:-66.89,accuracy:5};
 const {id}=await(await send('placement','worker',photo)).json();
 const state=()=>raw.prepare('SELECT state FROM caracas_captures WHERE id=?').get(id).state;
 assert.equal(state(),'pass');
 await cleanCaracas(env);
 assert.equal(state(),'pass');
 env.LIVE_PAYMENTS='on';
 raw.exec("CREATE TRIGGER test_credit_failure BEFORE INSERT ON campaign_credit BEGIN SELECT RAISE(ABORT,'test failure'); END;");
 await cleanCaracas(env);
 assert.equal(state(),'pass');
 assert.equal(raw.prepare('SELECT count(*) AS n FROM campaign_credit').get().n,0);
 raw.exec('DROP TRIGGER test_credit_failure');
 await cleanCaracas(env);await cleanCaracas(env);
 assert.equal(state(),'approved');
 assert.equal(raw.prepare('SELECT count(*) AS n FROM campaign_credit').get().n,1);
});

test('An unfunded venue never accepts photos or offers practice',async()=>{
 const {send,raw}=setup()
 const pin={lat:37.8,lng:-122.4};raw.prepare('INSERT INTO caracas_demo_venue VALUES(1,?,?,60)').run(pin.lat,pin.lng)
 const x={...pin,aiConsent:true,permitted:true,takenAt:Date.now(),accuracy:7,jpeg:frame(3)}
 for(const change of [{lat:10.49,lng:-66.89},{accuracy:70},{takenAt:Date.now()-601000}])assert.equal((await send('demo','worker',{...x,...change})).status,422)
 for(const path of ['demo','placement'])assert.equal((await send(path,'worker',x)).status,409)
 assert.equal((await send('claim','worker',{venuePosition:x,takenAt:x.takenAt})).status,409)
 assert.equal(raw.prepare('SELECT count(*) n FROM caracas_captures').get().n,0);assert.equal(raw.prepare('SELECT count(*) n FROM campaign_credit').get().n,0)
})
test('One eligible demo phone earns once and can recover its receipt without using any Caracas placement',async()=>{
 const {send,raw,fund,env}=setup(),pin={lat:37.8,lng:-122.4}
 raw.prepare('INSERT INTO caracas_demo_venue VALUES(1,?,?,60)').run(pin.lat,pin.lng)
 assert.equal((await send('demo-entry','worker',{key:'e'.repeat(64)})).status,410)
 const x={...pin,aiConsent:true,permitted:true,takenAt:Date.now(),accuracy:5,jpeg:frame(7)}
 assert.equal((await send('demo','worker',x)).status,409);fund()
 assert.equal((await send('demo','other',x)).status,409)
 const reserve=await send('claim','worker',{venuePosition:{...pin,accuracy:5},takenAt:x.takenAt})
 assert.equal((await reserve.json()).paid,true)
 assert.equal((await (await send('demo','worker',x,'reject')).json()).credited,false)
 const inconclusive=await (await send('demo','worker',x,'review')).json();assert.equal(inconclusive.credited,false);assert.equal(inconclusive.rewardMode,'eligible')
 assert.equal((await (await send('demo','worker',x)).json()).earnedSats,2000)
 assert.equal((await (await send('demo','worker',x)).json()).replayed,true)
 assert.equal((await send('demo','worker',{...x,jpeg:frame(8)})).status,409)
 const s=await (await send('demo-status','worker')).json();assert(s.minePaid);assert(s.credited)
 assert.equal(raw.prepare('SELECT count(*) n FROM caracas_captures').get().n,0)
 assert.equal(raw.prepare('SELECT count(*) n FROM campaign_credit').get().n,0)
 assert.equal(raw.prepare('SELECT count(*) n FROM demo_credit').get().n,1)
 const lg=await board(env,'worker');assert.equal(lg.me.xp,10);assert.equal(lg.rows.length,1)
})

test('One shared invite admits exactly 50 workers, including concurrent final claims and retries',async()=>{
 const {raw,fund,send}=setup();fund()
 const count=async()=> (await (await send('',null)).json()).seatsRemaining
 assert.equal(await count(),50);assert.equal(await count(),50)
 for(let n=0;n<55;n++)raw.prepare('INSERT INTO workers(id,token_hash,created) VALUES(?,?,1)').run('s'+n,'t'+n)
 const result=await Promise.all(Array.from({length:55},(_,i)=>send('claim','s'+i,{})))
 assert.equal(result.filter(r=>r.ok).length,50);assert.equal(result.filter(r=>r.status===409).length,5)
 const winner=result.findIndex(r=>r.ok);assert.equal((await send('claim','s'+winner,{})).status,200);assert.equal(await count(),0)
 assert.equal((await send('claim','worker',{})).status,409)
 assert.equal(raw.prepare('SELECT count(*) n FROM campaign_credit').get().n,0)
})

test('Five Caracas posters per worker, safe under concurrent submissions; rejection frees a place',async()=>{
 const {raw,send,key,fund}=setup();fund();await send('owner','leo',{key});await send('claim','worker',{})
 const images=Array.from({length:8},(_,i)=>({permitted:true,aiConsent:true,jpeg:frame(i),takenAt:Date.now(),lat:10.49+i*.002,lng:-66.89,accuracy:4}))
 for(let n=0;n<4;n++)assert.equal((await send('placement','worker',images[n])).status,201)
 const race=await Promise.all([send('placement','worker',images[4]),send('placement','worker',images[5])])
 assert.deepEqual(race.map(r=>r.status).sort(),[201,409])
 let d=await (await send('','worker')).json();assert.equal(d.myPlacementsUsed,5);assert.equal(d.placementsRemaining,45)
 assert.equal((await send('placement','worker',images[0])).status,200)
 assert.equal((await send('review','leo',{id:d.mine[0].id,decision:'reject'})).status,200)
 assert.equal((await send('placement','worker',images[6])).status,201)
 assert.equal((await send('placement','worker',images[7])).status,409)
 assert.equal(raw.prepare('SELECT count(*) n FROM campaign_credit').get().n,0)
})
test('Published nationwide job accepts mainland and island locations, and rejects foreign proof',async()=>{
 const {send,fund}=setup();fund();await send('claim','worker',{})
 const summary=await(await send('','worker')).json();assert.equal(summary.city,'venezuela')
 for(const [i,[lat,lng,status]] of [[10.64,-71.62,201],[8.59,-71.15,201],[10.96,-63.85,201],[4.71,-74.07,422],[10.65,-61.52,422]].entries()){
 const x={aiConsent:true,takenAt:Date.now(),lat,lng,accuracy:8,jpeg:frame(i)}
 assert.equal((await send('placement','worker',x)).status,status)
 }
})

test('The 150-poster target only opens prepaid placements and keeps 50 participant seats',async()=>{
 const {send,fund,raw}=setup()
 const read=async()=> (await send('',null)).json()
 const draft=await read();assert.deepEqual([draft.count,draft.fundedCount,draft.placementsRemaining],[150,0,0])
 fund()
 let s=await read();assert.deepEqual([s.count,s.fundedCount,s.placementsRemaining,s.seatsRemaining,s.perWorkerLimit],[150,50,50,50,5])
 for(let n=0;n<10;n++){
  const w='participant'+n
  raw.prepare('INSERT INTO workers(id,token_hash,created) VALUES(?,?,1)').run(w,w)
  await send('claim',w,{})
  for(let i=0;i<5;i++) raw.prepare("INSERT INTO caracas_captures(id,worker,state,taken,uploaded,digest,ai_consent) VALUES(?,?,'approved',1,1,?,1)").run(w+i,w,w+i)
 }
 s=await read();assert.deepEqual([s.approved,s.state,s.placementsRemaining],[50,'awaiting_funding',0])
 assert.equal((await send('claim','other',{})).status,409)
})

test('One public venue reservation at a time, with expiry and no Venezuela seat consumed',async()=>{
 const {send,fund,raw}=setup();fund()
 const pin={lat:37.8,lng:-122.4,accuracy:5},x={venuePosition:pin,takenAt:Date.now()}
 raw.prepare('INSERT INTO caracas_demo_venue VALUES(1,?,?,60)').run(pin.lat,pin.lng)
 assert.equal((await send('claim','worker',{...x,venuePosition:{...pin,lat:0}})).status,422)
 const actors=['worker','other'],race=await Promise.all(actors.map(w=>send('claim',w,x)))
 assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
 const i=race.findIndex(r=>r.ok),first=actors[i],next=actors[1-i],seat=await race[i].json()
 assert(seat.paid && seat.holdUntil>Date.now())
 assert.equal((await (await send('',first)).json()).myVenueHoldUntil,seat.holdUntil)
 assert.equal((await (await send('',next)).json()).myVenueHoldUntil,null)
 assert.equal((await (await send('demo-status',next)).json()).available,false)
 raw.prepare('UPDATE caracas_demo_seat SET created=?').run(Date.now()-16*60*1000)
 assert.equal((await send('claim',next,x)).status,200)
 const photo={...pin,takenAt:x.takenAt,aiConsent:true,jpeg:frame(3)}
 assert.equal((await send('placement',first,photo)).status,409)
 assert.equal((await (await send('placement',next,photo)).json()).earnedSats,2000)
 assert.equal((await (await send('demo-status',next)).json()).available,false)
 assert.equal((await send('claim',first,x)).status,409)
 assert.equal(raw.prepare('SELECT count(*) n FROM caracas_members').get().n,0)
 assert.equal(raw.prepare('SELECT count(*) n FROM campaign_credit').get().n,0)
})

test('Nostr reviewer claim requires an assigned key, valid signature and unused session challenge',async()=>{
 const {send,env,key}=setup(),{schnorr}=await import('@noble/curves/secp256k1.js'),{bech32}=await import('@scure/base')
 const sk=schnorr.utils.randomSecretKey(),pk=schnorr.getPublicKey(sk);env.CARACAS_REVIEWER_NPUB=bech32.encode('npub',bech32.toWords(pk))
 assert.equal((await send('owner','other',{key})).status,403)
 const e=await (await send('reviewer-challenge','leo',{})).json();e.pubkey=Buffer.from(pk).toString('hex')
 e.id=createHash('sha256').update(JSON.stringify([0,e.pubkey,e.created_at,e.kind,e.tags,e.content])).digest('hex')
 e.sig=Buffer.from(schnorr.sign(Buffer.from(e.id,'hex'),sk)).toString('hex')
 assert.equal((await send('reviewer-login','other',{event:e})).status,403)
 assert.equal((await send('reviewer-login','leo',{event:{...e,sig:'0'.repeat(128)}})).status,403)
 assert.equal((await send('reviewer-login','leo',{event:e})).status,200)
 assert.equal((await send('reviewer-login','leo',{event:e})).status,403)
 assert.equal((await send('dashboard','leo')).status,200)
 assert.equal((await send('room-checkout','leo',{})).status,403)
})
test('gallery counts every approval and exposes only opted-in, featured thumbnails until sharing ends',async()=>{
 const {send,fund,key}=setup();await send('owner','leo',{key});fund();await send('claim','worker',{})
 const gallery=async()=>await(await send('gallery',null)).json();assert.deepEqual(await gallery(),{approved:0,photos:[]})
 for(const share of [false,true]){
 const shot={aiConsent:true,shareThumbnail:share,jpeg:frame(share?1:0),takenAt:Date.now(),lat:share?10.492:10.49,lng:-66.89,accuracy:5}
 const {id}=await(await send('placement','worker',shot)).json()
 assert.equal((await send('feature','leo',{id})).status,409)
 await send('review','leo',{id,decision:'accept'});assert.equal((await gallery()).photos.length,0)
 assert.equal((await send('feature','worker',{id})).status,403)
 assert.equal((await send('feature','leo',{id})).status,share?200:409)
 if(share){const data=await gallery();assert.equal(data.approved,2);const [publicId]=data.photos;assert(publicId&&publicId!==id)
 const jpg=await(await send('gallery/'+publicId,null)).arrayBuffer();const {decode}=await import('fast-png');const im=decode(new Uint8Array(jpg));assert.deepEqual([im.width,im.height],[160,120])
 assert.equal((await send('proof/'+id,null)).status,404);await send('hide-photo','worker',{id});assert.equal((await send('gallery/'+publicId,null)).status,404);assert.deepEqual(await gallery(),{approved:2,photos:[]})}
 }
})
