import test from 'node:test'
import assert from 'node:assert/strict'
import front from '../front/entry.js'
const token='0'.repeat(64), origin='https://brain.openwork.works'
async function hit(path,opts,env={}){return front.fetch(new Request(origin+path,opts),{BRAIN:{fetch:r=>new Response(r.headers.get('cookie')+' / '+r.headers.get('x-ow-pilot'))},PILOT_TOKEN:token,...env})}
test('paid work stays closed, authorized pilot reaches same backend, token removed',async()=>{
 assert.equal((await hit('/api/submit')).status,503)
 assert.equal((await hit('/pilot',{method:'POST',body:token,headers:{origin:'https://other.example','content-length':64}})).status,403)
 const r=await hit('/pilot',{method:'POST',body:token,headers:{origin,'content-length':64}})
 assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/HttpOnly/)
 assert.equal(await (await hit('/',{headers:{cookie:'__Host-ow_pilot='+token+'; ow_session=test'}})).text(),'ow_session=test / null')
 assert.equal((await hit('/',{headers:{cookie:'__Host-ow_pilot='+token}},{PILOT_TOKEN:''})).status,200)
})
test('invite permits its same-origin sign-in POST and script',async()=>{
 const r=await hit('/pilot');assert.match(r.headers.get('content-security-policy'),/connect-src 'self'/)
 assert.match(await r.text(),/pilot-entry\.js/)
})

test('fresh visitor gets landing and single-player and cannot inject the paid-work flag',async()=>{
 const origin='https://brain.openwork.works',env={BRAIN:{fetch:r=>Response.json([new URL(r.url).pathname,r.headers.get('x-ow-work-enabled')])}};
 for(const [path,dest] of [['/','/market'],['/league','/'],['/api/market','/api/market']])assert.deepEqual(await(await front.fetch(new Request(origin+path,{headers:{'x-ow-work-enabled':'yes'}}),env)).json(),[dest,'no'])
 assert.equal((await hit('/single-player')).headers.get('location'),'/league');assert.equal((await hit('/api/submit',{method:'POST'},{OPEN_FOR_WORK:'yes'})).status,410);
 assert.equal((await hit('/api/wallet/fund',{method:'POST'},{OPEN_FOR_WORK:'yes'})).status,404);
 assert.equal((await hit('/api/review/queue',{},{OPEN_FOR_WORK:'yes'})).status,404);
})
