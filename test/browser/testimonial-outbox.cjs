// Real browser session storage and fetch, confined to a loopback receiver. No OpenWork account or media.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path')
const {once}=require('node:events'),{webkit,chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const key='ow.testimonial.diagnostics.v1',secret='DO_NOT_SEND_PRIVATE_FILENAME.MOV',events=[]
const modulePath=path.resolve(__dirname,'../../public/impression-events.js')
const pageHtml='<!doctype html><meta name="referrer" content="no-referrer"><script type="module">import {impressionEvent} from "/impression-events.js";window.track=impressionEvent</script>'
const server=http.createServer(async(req,res)=>{
 if(req.url.startsWith('/?'))return res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'}).end(pageHtml)
 if(req.url==='/impression-events.js')return res.writeHead(200,{'content-type':'text/javascript','cache-control':'no-store'}).end(await fs.readFile(modulePath))
 if(req.url==='/api/impressions/events'&&req.method==='POST'){
  let body='';for await(const part of req)body+=part
  events.push({payload:JSON.parse(body),referrer:req.headers.referer});return res.writeHead(204).end()
 }
 res.writeHead(404).end()
})
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
async function one(engine,base){
 const browser=await engine.launch({executablePath:process.env[engine===webkit?'WEBKIT_BIN':'CHROMIUM_BIN']})
 try{
  const ctx=await browser.newContext({locale:'en-US',serviceWorkers:'block'}),page=await ctx.newPage()
  const since=events.length,localOnly=[];page.on('request',r=>{if(new URL(r.url()).origin!==base)localOnly.push(r.url())})
  const ready=()=>page.waitForFunction(()=>typeof window.track==='function'),empty=()=>page.waitForFunction(k=>!sessionStorage.getItem(k),key)
  await page.goto(base+'/?private='+secret);await ready();await ctx.setOffline(true)
  const batch=await page.evaluate(async()=>{
   const list=[];for(let i=0;i<37;i++){
    const attempt=crypto.randomUUID();list.push(attempt)
    await window.track(attempt,'upload_failed','network')
   }
   return list
  })
  const saved=await page.evaluate(k=>JSON.parse(sessionStorage.getItem(k)),key)
  assert.equal(saved.length,32);assert.deepEqual(saved.map(x=>x.attempt),batch.slice(-32))
  for(const x of saved){assert.deepEqual(Object.keys(x).sort(),['at','attempt','event','reason']);assert.match(x.attempt,uuid);assert.equal(x.event,'upload_failed');assert.equal(x.reason,'network');assert(x.at<=Date.now()+5000&&x.at>Date.now()-30000)}
  assert.equal(events.length,since,'No backend communication while actually offline')
  await ctx.setOffline(false);await empty()
  const delivered=events.slice(since)
  assert.deepEqual([...new Set(delivered.map(x=>x.payload.attempt))].sort(),batch.slice(-32).sort());assert.equal(delivered.length,32)
  for(const {payload,referrer} of delivered){assert.deepEqual(Object.keys(payload).sort(),['attempt','event','reason']);assert.ok(!referrer||referrer===base+'/')}
  // A failed request survives a real document reload, even when no online event is fired.
  await ctx.route('**/api/impressions/events',r=>r.abort('failed'))
  const one=await page.evaluate(async()=>{const id=crypto.randomUUID();await window.track(id,'validation_failed','picker_denied');return id})
  await page.reload();await ready();await page.waitForFunction(k=>JSON.parse(sessionStorage.getItem(k)||'[]').length===1,key)
  await ctx.unroute('**/api/impressions/events');await page.reload();await ready();await empty()
  assert.equal(events.filter(x=>x.payload.attempt===one).length,1)
  await ctx.setOffline(true)
  await page.evaluate(async(mark)=>{
   await window.track(mark,'video_selected')
   await window.track(crypto.randomUUID(),mark)
   await window.track(crypto.randomUUID(),'upload_failed',mark)
  },secret)
  const bad=await page.evaluate(k=>sessionStorage.getItem(k),key);assert(!bad||!bad.includes(secret),'Unrecognized IDs, event codes and reasons must never be stored')
  await ctx.setOffline(false);await empty()
  // TTL is checked on restore. Stale records and arbitrary properties must never reach the endpoint.
  const retained=await page.evaluate(([k,mark])=>{
   const allowed=crypto.randomUUID();sessionStorage.setItem(k,JSON.stringify([
    {attempt:crypto.randomUUID(),event:'upload_failed',reason:'timeout',at:Date.now()-25*3600000},
    {attempt:mark,event:'video_selected',at:Date.now()},
    {attempt:allowed,event:'upload_failed',reason:'timeout',at:Date.now(),unexpected:mark}
   ]));return allowed
  },[key,secret])
  await page.reload();await ready();await empty()
  const after=events.slice(since);assert(!JSON.stringify(after).includes(secret))
  const later=after.map(e=>e.payload).filter(x=>!batch.includes(x.attempt)&&x.attempt!==one)
  assert(later.length<=1);for(const x of later)assert.deepEqual(x,{attempt:retained,event:'upload_failed',reason:'timeout'})
  assert.deepEqual(localOnly,[])
  console.log(engine.name(),'PASS · offline 37→32, reconnect, refresh, 24h expiry, only approved anonymous codes')
 }finally{await browser.close()}
}
;(async()=>{server.listen(0,'127.0.0.1');await once(server,'listening');try{for(const engine of [chromium,webkit])await one(engine,'http://127.0.0.1:'+server.address().port)}finally{server.closeAllConnections();await new Promise(r=>server.close(r))}})().catch(e=>{console.error(e);process.exitCode=1})
