// Local fixture only. Reads checked-in frontend assets. No camera, uploads, identity, or payments.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { chromium, webkit, devices } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')
const root = path.join(__dirname, '../../public')
const evidence = process.env.VENUE_EVIDENCE
const countPath = '/api/venue/approvals'
const sourcePolicy = fs.readFileSync(path.join(root, '_headers'), 'utf8').match(/Content-Security-Policy: (.+)/)[1]
const blank = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a03cAAAAASUVORK5CYII=', 'base64')
const room = { funded: false, credited: 0, remaining: 0, unitSats: 0, venueRewardsAvailable: 9 }
const campaign = {claimed:true, state:'published', fundedCount:250, approved:5, placementsRemaining:245, reviews:[], mine:[], venueOpen:true, city:'venezuela'}
const server = http.createServer((req,res) => {
  const p = new URL(req.url, 'http://127.0.0.1').pathname
  if (req.method !== 'GET' || p.startsWith('/api/')) { res.writeHead(405); return res.end() }
  const asset = path.resolve(root, '.' + (p === '/' ? '/market.html' : p))
  if (!asset.startsWith(root + '/') || !fs.existsSync(asset) || !fs.statSync(asset).isFile()) {res.writeHead(404); return res.end()}
  if (/\.(webp|png|jpe?g)$/i.test(p)) { res.writeHead(200, {'Content-Type':'image/png'}); return res.end(blank) }
  if (/\.(mp4|webm)$/i.test(p)) {res.writeHead(204); return res.end()}
  const type = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json','.woff2':'font/woff2'}[path.extname(asset)] || 'text/plain'
  res.writeHead(200, {'Content-Type':type,'Content-Security-Policy':sourcePolicy, 'Cache-Control':'no-store'})
  res.end(fs.readFileSync(asset))
})
function probeAudio() {
  const C = window.AudioContext || window.webkitAudioContext
  window.__audio = { contexts:0, starts:0, resumed:0 }
  // Test native Web Audio scheduling and connection to the destination, with hardware output muted.
  const origConnect = AudioNode.prototype.connect
  AudioNode.prototype.connect = function (dest, ...args) {
    if (dest === this.context.destination) {
      const mute = this.context.createGain(); mute.gain.value = 0
      origConnect.call(mute, dest)
      return origConnect.call(this, mute, ...args)
    }
    return origConnect.call(this, dest, ...args)
  }
  const resume = C.prototype.resume
  C.prototype.resume = function () { window.__audio.resumed++; return resume.apply(this,arguments) }
  for (const N of [window.OscillatorNode, window.AudioBufferSourceNode]) {
    if (!N) continue
    const start = N.prototype.start
    N.prototype.start = function () { window.__audio.starts++; return start.apply(this,arguments) }
  }
  const wrapped = class extends C { constructor(...args) { super(...args); window.__audio.contexts++ } }
  window.AudioContext = wrapped
  if (window.webkitAudioContext) window.webkitAudioContext = wrapped
}
(async()=>{
  if (evidence) fs.mkdirSync(evidence,{recursive:true})
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  const origin='http://127.0.0.1:'+server.address().port
  try { await Promise.all([
    ['projector', chromium,{viewport:{width:1440,height:900}},'en-US','no-preference'],
    ['phone', webkit,{...devices['iPhone 13'], viewport:{width:390,height:844}},'es-VE','reduce'],
  ].map(async ([name,engine,profile,locale,motion])=>{
    const browser=await engine.launch({executablePath:engine===chromium?process.env.CHROMIUM_BIN:process.env.WEBKIT_BIN})
    const records=[], errors=[], rejected=[]
    try {
      const ctx=await browser.newContext({...profile,locale,reducedMotion:motion,serviceWorkers:'block'})
      await ctx.addInitScript(probeAudio)
      const page=await ctx.newPage()
      page.setDefaultTimeout(4500)
      page.on('pageerror',e=>errors.push(e.message))
      const counter={value:2,status:200},calls=[],methods=[]
      await ctx.route('**/*',r=>{
        const req=r.request(),u=new URL(req.url()); methods.push(req.method())
        if(u.origin!==origin || req.method()!=='GET'){rejected.push(req.method()+' '+u.href);return r.abort()}
        if(!u.pathname.startsWith('/api/')) return r.continue()
        if(u.pathname===countPath) {calls.push({count:counter.value,status:counter.status});return r.fulfill({status:counter.status,json:{count:counter.value}})}
        const data={'/api/market':{paidOpen:true,tasks:[],mine:[],assigned:[]},'/api/caracas':campaign,
          '/api/caracas/room':room,'/api/nostr/status':{signedIn:false},'/api/private-venue/status':{funded:true,remaining:8},
          '/api/caracas/demo-status':{funded:true,remaining:8},'/api/impressions':null,'/api/caracas/gallery':{photos:[]}}
        return r.fulfill(u.pathname in data?{json:data[u.pathname]}:{status:403,json:{error:'Private fixture.'}})
      })
      const toast=page.locator('#venue-celebration'),sound=page.locator('#venue-sound')
      const shot=async stem=>{if(evidence)await page.screenshot({path:path.join(evidence,stem+'.png'),scale:'css'})}
      const poll=async (value,status=200)=>{
        counter.value=value;counter.status=status
        const next=page.waitForResponse(r=>new URL(r.url()).pathname===countPath,{timeout:12500})
        await next;await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))))
      }
      const silence=async()=>assert(!(await toast.isVisible()),'No celebration should be visible')
      const audio=()=>page.evaluate(()=>({...window.__audio}))
      const visibleText=async()=>{await toast.waitFor();return (await toast.innerText()).trim()}
      const route=async hash=>{
        const next=page.waitForResponse(r=>new URL(r.url()).pathname===countPath,{timeout:12500})
        await page.goto(hash?origin+'/#'+hash:origin+'/',{waitUntil:'domcontentloaded'});await next
        await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))))
      }
      const lang=locale.slice(0,2),word=lang==='es'?/afiche|foto|cartel/i:/poster|photo/i
      await route('');await sound.waitFor();await silence()
      assert.equal(await sound.getAttribute('aria-pressed'),'false')
      assert.equal((await audio()).contexts,0);assert.equal((await audio()).starts,0)
      records.push('existing approvals seed a quiet baseline and sound starts off')
      await poll(3)
      const one=await visibleText();assert.match(one,word)
      assert.equal((await audio()).starts,0)
      const live=page.locator('#venue-live')
      assert.equal(await live.getAttribute('role'),'status')
      assert.equal(await live.getAttribute('aria-live'),'polite')
      assert.equal(await live.getAttribute('aria-atomic'),'true')
      assert.equal(await live.innerText(),await toast.locator('[lang="'+lang+'"]').innerText())
      assert.equal(await toast.getAttribute('aria-hidden'),'true','Do not read both visible languages aloud')
      assert.equal(await toast.locator('[lang="en"]').innerText(),'1 venue poster photo approved')
      assert.equal(await toast.locator('[lang="es"]').innerText(),'1 foto de afiche aprobada en la sede')
      // Any focus held by a person remains outside the celebration.
      assert(!(await toast.evaluate(el=>el.contains(document.activeElement))))
      const box=await toast.boundingBox(),screen=page.viewportSize()
      assert(box&&box.x>=-1&&box.y>=-1&&box.x+box.width<=screen.width+1&&box.y+box.height<=screen.height+1,'Banner fits device viewport')
      if(motion==='reduce'){
        const moving=await toast.evaluate(n=>n.getAnimations({subtree:true}).filter(a=>a.playState==='running').length)
        assert.equal(moving,0,'Reduced motion must keep the celebration still')
      }
      assert.equal(await page.locator('canvas.room-qr').count(),0)
      assert.equal(new URL(page.url()).hash,'')
      records.push('the normal website root receives the notice without a projector QR')
      await page.waitForTimeout(650)
      await shot(name+'-'+lang+'-approved')
      records.push('one live approval is announced in '+lang+' without sound or a focus change; banner fits '+screen.width+'×'+screen.height)
      if(motion==='reduce')records.push('reduced motion has no running celebratory animation')
      await toast.waitFor({state:'hidden',timeout:14000})
      await poll(3);await silence()
      records.push('unchanged count stays quiet after banner dismissal')
      await sound.click()
      await page.waitForFunction(()=>document.querySelector('#venue-sound')?.getAttribute('aria-pressed')==='true',undefined,{timeout:6000})
      const afterEnable=await audio();assert(afterEnable.contexts>0)
      await poll(6);const several=await visibleText();assert.match(several,/3/);assert.match(several,word)
      await page.waitForFunction(n=>window.__audio.starts>n,afterEnable.starts,{timeout:2000})
      records.push('three new approvals produce a single grouped notice and a gesture-enabled native audio cue')
      await sound.click();assert.equal(await sound.getAttribute('aria-pressed'),'false')
      await toast.waitFor({state:'hidden',timeout:14000})
      const mutedStarts=(await audio()).starts
      await poll(7);assert.match(await visibleText(),word);assert.equal((await audio()).starts,mutedStarts)
      records.push('turning sound off silences subsequent approvals')
      await page.goto(origin+'/#post');await sound.waitFor({state:'hidden'});await silence()
      const beforeGuard=calls.length
      counter.value=9;await page.waitForTimeout(4250);assert.equal(calls.length,beforeGuard)
      await route('caracas-posters');await sound.waitFor();await silence()
      records.push('posting is quiet; returning to the public poster job silently baselines intervening approvals')
      await poll(4);await silence()
      await poll(9);await silence()
      records.push('a stale lower count and its return to the previous high do not replay approvals')
      const camera=page.locator('.poster-camera .on-site-camera button').first()
      await page.evaluate(()=>{
        // WebKit can vend multiple wrappers for navigator.mediaDevices. Override the prototype and verify before interacting.
        if(!navigator.mediaDevices) Object.defineProperty(navigator,'mediaDevices',{value:{}})
        const mock=()=>new Promise((_,reject)=>{window.__cameraDeny=()=>reject(new DOMException('Synthetic denial','NotAllowedError'))})
        Object.defineProperty(Object.getPrototypeOf(navigator.mediaDevices),'getUserMedia',{configurable:true,value:mock})
        if(navigator.mediaDevices.getUserMedia!==mock) throw Error('Could not isolate the camera')
      })
      await camera.click()
      await page.waitForFunction(()=>typeof window.__cameraDeny==='function').catch(async e=>{throw Error(name+' camera fixture failed: '+await page.locator('.poster-camera').innerText()+' / '+await page.evaluate(()=>String(navigator.mediaDevices?.getUserMedia))+': '+e.message)})
      await sound.waitFor({state:'hidden'})
      const beforeCamera=calls.length
      counter.value=10;await page.waitForTimeout(4250);assert.equal(calls.length,beforeCamera)
      await silence()
      const resumed=page.waitForResponse(r=>new URL(r.url()).pathname===countPath)
      await page.evaluate(()=>window.__cameraDeny());await resumed;await sound.waitFor();await silence()
      records.push('the real camera button quiets all celebrations while awaiting camera permission; cancellation returns quietly')
      await poll(10,503);counter.value=11;await poll(11);await silence()
      records.push('network recovery silently samples approvals made during the gap')
      await page.goto(origin+'/#room-screen')
      await page.waitForFunction(()=>location.pathname==='/'&&!['#room-screen'].includes(location.hash))
      await page.locator('#venue-sound').waitFor()
      await silence();assert.equal(await page.locator('canvas.room-qr').count(),0)
      records.push('the former projector link takes visitors to the regular site with no QR or replay')
      assert.deepEqual(rejected,[]);assert.deepEqual(errors,[]);assert(methods.every(m=>m==='GET'))
      console.log(JSON.stringify({name,engine:browser.version(),locale,motion,one,several,checks:records,unsafeRequests:rejected,runtimeErrors:errors}))
    } finally {await browser.close()}
  }))} finally {server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
