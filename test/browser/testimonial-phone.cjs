// Real local workerd, D1 and R2. Start test/helpers/testimonial-preview.mjs with a fresh fixture.
// Generate clips with sh test/helpers/testimonial-media.sh <media dir>. This uses five local spots.
// TESTIMONIAL_URL=http://127.0.0.1:8787 TESTIMONIAL_MEDIA=<media dir> \
// TESTIMONIAL_REVIEWER_FILE=<state dir>/reviewer-session node test/browser/testimonial-phone.cjs
// Optional: TESTIMONIAL_SCREENSHOTS, TESTIMONIAL_ONLY=<fixture filename>, PLAYWRIGHT_CORE,
// WEBKIT_BIN and CHROMIUM_BIN to select local browsers and save visual evidence.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {createHash}=require('node:crypto')
const {chromium,webkit,devices}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const base=new URL(process.env.TESTIMONIAL_URL).origin
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname),'Must use a private loopback preview')
const dir=process.env.TESTIMONIAL_MEDIA,shots=process.env.TESTIMONIAL_SCREENSHOTS
const reviewer=fs.readFileSync(process.env.TESTIMONIAL_REVIEWER_FILE,'utf8').trim()
const digest=b=>createHash('sha256').update(b).digest('hex')
const cases=[
  [webkit,'iPhone 13','capture','iphone.mov','video/quicktime'],
  [webkit,'iPhone 13','library','gallery.mp4','video/mp4'],
  [chromium,'Pixel 7','capture','camera.webm','video/webm'],
  [chromium,'Pixel 7','library','phone-large.mp4','video/mp4'],
  [chromium,'Pixel 7','library','phone.3gp','video/3gpp'],
]
async function main(){
  for(const [engine,device,source,file,mime] of cases){
    if(process.env.TESTIMONIAL_ONLY && process.env.TESTIMONIAL_ONLY!==file)continue
    const browser=await engine.launch({executablePath:process.env[engine===webkit?'WEBKIT_BIN':'CHROMIUM_BIN']})
    const context=await browser.newContext({...devices[device],locale:'en-US',ignoreHTTPSErrors:true,serviceWorkers:'block'})
    const page=await context.newPage(), errors=[]
    page.setDefaultTimeout(12000)
    page.on('pageerror',e=>errors.push(e.message))
    const filePath=path.join(dir,file),bytes=fs.readFileSync(filePath)
    const name=engine.name()+'-'+source+'-'+path.parse(file).name
    try{
      // Forbid off-device networking. The app's read and upload requests reach the actual Worker.
      await context.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort())
      const review=await browser.newContext({ignoreHTTPSErrors:true})
      await review.addCookies([{url:base,name:'ow_session',value:reviewer}])
      const queue=async()=>(await(await review.request.get(base+'/api/impressions')).json()).queue
      const before=await queue()
      assert(before.length<5,'Use a fresh, synthetic funded fixture for each full run')
      await page.goto(base+'/market#first-impressions')
      const record=page.getByRole('button',{name:'Record a video',exact:true}), choose=page.getByRole('button',{name:'Choose a video',exact:true})
      const status=page.getByRole('heading',{name:'Video submitted',exact:true})
      const button=source==='capture'?record:choose
      await button.waitFor()
      const input=page.locator(source==='capture'?'input[type=file][capture]':'input[type=file]:not([capture])')
      assert.equal(await input.count(),1)
      assert.match(await input.getAttribute('accept'),/video\//)
      if(source==='capture')assert.equal(await input.getAttribute('capture'),'user')
      const picked=page.waitForEvent('filechooser')
      await button.click()
      await(await picked).setFiles(filePath)
      const preview=page.locator('main video')
      await preview.waitFor()
      await page.waitForFunction(()=>{const v=document.querySelector('main video');if(v?.error)throw Error(v.error.message||'Preview decode failed');return v?.readyState>=1},null,{timeout:12000})
      const meta=await preview.evaluate(v=>({width:v.videoWidth,height:v.videoHeight,duration:v.duration,inline:v.playsInline,controls:v.controls}))
      assert(meta.width>0&&meta.height>meta.width&&meta.inline&&meta.controls&&meta.duration>=1)
      if(file==='phone-large.mp4')assert(bytes.length>32*1024*1024,'Tests the previous limit')
      const send=page.getByRole('button',{name:'Submit video',exact:true})
      if(shots){fs.mkdirSync(shots,{recursive:true});await page.screenshot({path:path.join(shots,name+'-selected.png'),scale:'css',fullPage:true})}
      const upload=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/impressions/submit'&&r.request().method()==='POST',{timeout:90000})
      await send.click()
      const res=await upload
      assert(res.ok(),'Worker returned '+res.status())
      await status.waitFor()
      const answer=await(await context.request.get(base+'/api/impressions')).json()
      assert.equal(answer.mine,'pending')
      if(shots)await page.screenshot({path:path.join(shots,name+'-submitted.png'),scale:'css',fullPage:true})
      await page.reload()
      await status.waitFor()
      assert.equal(await send.count(),0)
      const after=await queue(),added=after.filter(a=>!before.some(b=>a.id===b.id))
      assert.equal(added.length,1)
      assert.equal(added[0].answer,'video:v1')
      const playback=base+'/api/impressions/video?id='+added[0].id
      assert.equal((await context.request.get(playback)).status(),404,'Submitter cannot fetch reviewer media')
      const stored=await review.request.get(playback)
      assert.equal(stored.status(),200)
      assert.equal(stored.headers()['content-type'],mime)
      assert.equal(digest(await stored.body()),digest(bytes),'Reviewer receives exact uploaded bytes from local R2')
      const range=await review.request.get(playback,{headers:{range:'bytes=0-31'}})
      assert.equal(range.status(),206)
      assert.deepEqual(await range.body(),bytes.subarray(0,32))
      assert.deepEqual(errors,[])
      console.log(JSON.stringify({device,engine:engine.name(),source,file,mime,...meta,bytes:bytes.length,sha256:digest(bytes),stored:'byte-identical',state:answer.mine,remaining:answer.remaining,nonReviewerStatus:404,privatePlayback:200,rangePlayback:206}))
    }finally{await browser.close()}
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
