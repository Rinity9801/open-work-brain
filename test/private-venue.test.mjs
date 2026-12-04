import test from 'node:test'
import {assertVenueCount} from './helpers/venue-approvals.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {Fake} from './helpers/cashu.mjs'
import {dbFixture,exchange} from './helpers/campaign-ledger.mjs'
import {activateWalletLimit} from '../src/campaign-pay.js'
import {caracas} from '../src/caracas.js'
import {privateVenue,testerFunding} from '../src/private-venue.js'
test('one private prepayment, multiple phones and exactly ten shared venue credits',async()=>{
 const w=new Fake(),{d,db}=await dbFixture(w),env={DB:db,WALLET_KEY:'f3'.repeat(32),CAMPAIGN_ENABLED:'1'},o={walletFactory:()=>w,now:()=>w.now,fetcher:exchange(w.now)}
 const key='aa'.repeat(32),hash=x=>createHash('sha256').update(x).digest('hex')
 await activateWalletLimit(env,o);d.prepare('INSERT INTO tester_price VALUES(1,1925,1,?,NULL)').run(hash(key))
 d.exec('INSERT INTO caracas_demo_venue VALUES(1,37.8,-122.4,60)')
 const call=(op,id,x)=>privateVenue(new Request('https://test/api/private-venue/'+op,{method:x?'POST':'GET'}),env,{id,body:()=>x,hash,fail:(c,m)=>{throw Error(c+' '+m)},json:x=>x},async()=>({status:'pass'}))
 await assert.rejects(call('bind','b',{key:'00'.repeat(32)}),/403/);await call('bind','a',{key});await assert.rejects(call('bind','b',{key}),/403/)
 assert.equal((await call('status','a')).funded,false);assert.equal((await testerFunding(env,o)).invoice,(await testerFunding(env,o)).invoice);w.quotes.get('q1').state='PAID';assert.equal((await testerFunding(env,o)).status,'funded')
 const jpg=fs.readFileSync(new URL('./posters.test.mjs',import.meta.url),'utf8').match(/const jpeg='([^']+)'/)[1]
 const shot=i=>{const a=Buffer.from(jpg,'base64');a[a.indexOf(Buffer.from([255,219]))+5]+=i;return {lat:37.8,lng:-122.4,accuracy:5,takenAt:Date.now()-10000+i,aiConsent:true,jpeg:a.toString('base64')}}
 await assert.rejects(call('photo','a',{...shot(0),lat:0}),/422/)
 const job=(op,x,id='b')=>caracas(new Request('https://test/api/caracas/'+op,{method:'POST',headers:{origin:'https://test','x-ow-work-enabled':'yes'}}),env,{id,body:()=>x,hash,fail:(c,m)=>{throw Error(c+' '+m)},json:x=>x},{judge:async()=>({status:'pass'})})
 await assert.rejects(job('claim',{venuePosition:{...shot(0),lat:0},takenAt:Date.now()}),/422/);await assert.rejects(job('demo',{...shot(0),lat:0}),/422/);
 const members=d.prepare('SELECT count(*) n FROM caracas_members').get().n
 assert.equal((await job('claim',{venuePosition:shot(0),takenAt:Date.now()})).privateTest,true)
 await assertVenueCount(db,0)
 for(let i=0;i<10;i++){assert.equal((await (i%2?call('photo','a',shot(i)):job('demo',shot(i)))).earnedSats,1925);if(i===0)await assert.rejects(call('photo','a',shot(0)),/409/)}
 await assertVenueCount(db,10)
 assert.equal(d.prepare('SELECT count(*) n FROM caracas_members').get().n,members);assert.equal(d.prepare('SELECT count(*) n FROM campaign_credit').get().n,0);assert.equal(d.prepare('SELECT count(*) n FROM caracas_demo_winner').get().n,0);
 assert.equal(d.prepare("SELECT count(DISTINCT worker) AS n FROM submissions WHERE mission='tester:venue-ten'").get().n,2);await assert.rejects(job('demo',shot(12)),/409/);
 assert.equal((await call('status','a')).remaining,0);await assert.rejects(call('photo','a',shot(11)),/409/);assert.equal(d.prepare("SELECT sum(amount) AS n FROM submissions WHERE state='accepted' AND mission='tester:venue-ten'").get().n,19250)
})
