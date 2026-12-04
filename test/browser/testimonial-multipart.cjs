// Local integration. Start LOCAL_HTTPS=1 node test/helpers/testimonial-preview.mjs in a new directory
// (WebKit requires HTTPS for the worker session cookie),
// generate media with test/helpers/testimonial-multipart-media.sh, then pass its paths via
// TESTIMONIAL_URL, TESTIMONIAL_MEDIA and TESTIMONIAL_REVIEWER_FILE. Optional TESTIMONIAL_ONLY,
// PLAYWRIGHT_CORE and TESTIMONIAL_SCREENSHOTS. Every upload is confined to the loopback fixture.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const http=require('node:http'),https=require('node:https'),{Readable}=require('node:stream'),{createHash}=require('node:crypto')
const {chromium,webkit,devices}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const url=new URL(process.env.TESTIMONIAL_URL),base=url.origin
assert(['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&['http:','https:'].includes(url.protocol),'Loopback fixture required')
const dir=process.env.TESTIMONIAL_MEDIA,reviewer=fs.readFileSync(process.env.TESTIMONIAL_REVIEWER_FILE,'utf8').trim(),shots=process.env.TESTIMONIAL_SCREENSHOTS
const MiB=1024*1024,maximum=900_000_000
async function hash(stream){const h=createHash('sha256');for await(const c of stream)h.update(c);return h.digest('hex')}
async function get(p,headers={}){
 const local=url.protocol==='https:'?https:http;
 return new Promise((resolve,reject)=>{local.get(base+p,{rejectUnauthorized:false,headers:{cookie:'ow_session='+reviewer,...headers}},r=>resolve(new Response(Readable.toWeb(r),{headers:r.headers,status:r.statusCode}))).on('error',reject)})
}
async function queue(){const r=await get('/api/impressions');assert.equal(r.status,200);const d=await r.json();assert(Array.isArray(d.queue));return d.queue}
async function checkMedia(p,file,mime,size,chunk,browser){
 const rangeOffsets=[0,size-40,...(chunk?[chunk-19]:[])],fd=fs.openSync(file,'r')
 try{for(const start of rangeOffsets){const rb=await get(p,{range:'bytes='+start+'-'+(start+31)});assert.equal(rb.status,206);assert.equal(rb.headers.get('content-range'),'bytes '+start+'-'+(start+31)+'/'+size);assert.equal(rb.headers.get('content-type'),mime);const ref=Buffer.alloc(32);assert.equal(fs.readSync(fd,ref,0,32,start),32);assert.deepEqual(Buffer.from(await rb.arrayBuffer()),ref)}}finally{fs.closeSync(fd)}
 const full=await get(p);assert.equal(full.status,200);assert.equal(full.headers.get('content-length'),String(size));const [got,wanted]=await Promise.all([hash(Readable.fromWeb(full.body)),hash(fs.createReadStream(file))]);assert.equal(got,wanted);
 const rc=await browser.newContext({ignoreHTTPSErrors:true});try{
  await rc.addCookies([{name:'ow_session',value:reviewer,url:base}]);const rp=await rc.newPage();await rp.goto(base+'/market#first-impressions')
  const player=rp.locator('video.campaign-video[src='+JSON.stringify(p)+']');await player.waitFor();assert(await player.evaluate(v=>v.controls))
  await rp.waitForFunction(src=>{const v=[...document.querySelectorAll('video.campaign-video')].find(v=>v.getAttribute('src')===src);return v?.videoHeight>0&&v.duration>=1},p,{timeout:30000})
  await player.evaluate(async v=>{v.muted=true;v.currentTime=0.5;await v.play()})
  await rp.waitForFunction(src=>[...document.querySelectorAll('video.campaign-video')].find(v=>v.getAttribute('src')===src)?.currentTime>0.55,p,{timeout:30000})
 }finally{await rc.close()}
 return {sha256:got,checkedRanges:rangeOffsets,reviewPlayback:'metadata + seek + play'};
}
async function checkAbandoned(){
 const {request}=require(process.env.PLAYWRIGHT_CORE||'playwright-core'),c=await request.newContext({baseURL:base,ignoreHTTPSErrors:true,extraHTTPHeaders:{origin:base}});
 try{const before=await queue(),session=await c.post('/api/session',{data:{}});assert(session.ok());
  const invalid=await c.post('/api/impressions/upload-start',{data:{bytes:maximum+1}});assert.equal(invalid.status(),413);
  const begin=await c.post('/api/impressions/upload-start',{data:{bytes:100*MiB}});assert(begin.ok());const {uploadId}=await begin.json();assert(uploadId);
  const cancel=await c.post('/api/impressions/upload-cancel',{data:{uploadId}});assert(cancel.ok());assert.equal((await queue()).length,before.length);
  console.log(JSON.stringify({case:'abandon-before-finish',result:'PASS',serverMaximumPlusOne:413,cancelStatus:cancel.status(),queueDelta:0}));
 }finally{await c.dispose()}
}
async function checkOversize(engine,device,locale,choose,hint,error){
 const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ow-oversize-')),file=path.join(tmp,'oversize.mov')
 let browser
 try{
  fs.writeFileSync(file,'');fs.truncateSync(file,maximum+1)
  browser=await engine.launch(engine===chromium?{channel:process.env.CHROME_CHANNEL||'chrome'}:{})
  const ctx=await browser.newContext({...devices[device],locale,ignoreHTTPSErrors:true,serviceWorkers:'block'}),page=await ctx.newPage(),writes=[]
  page.on('request',r=>{if(r.method()==='POST'&&/\/impressions\/(submit|upload-)/.test(new URL(r.url()).pathname))writes.push(r.url())})
  await page.goto(base+'/market#first-impressions')
  await page.getByText(hint,{exact:false}).waitFor()
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:choose,exact:true}).click()]);await picker.setFiles(file)
  await page.getByText(error,{exact:false}).waitFor()
  assert.equal(await page.locator('.impression-submit').isVisible(),false);assert.deepEqual(writes,[])
  console.log(JSON.stringify({case:'over-limit',result:'PASS',device,locale,bytes:maximum+1,stagingRequests:writes.length}))
 }finally{if(browser)await browser.close();fs.rmSync(tmp,{recursive:true,force:true})}
}
async function exercise(engine,device,source,filename,mime,retry=false){
 if(process.env.TESTIMONIAL_ONLY&&filename!==process.env.TESTIMONIAL_ONLY)return
 const file=path.join(dir,filename),size=fs.statSync(file).size,large=size>96*MiB,st=engine.name()+'-'+filename,target=large?'/api/impressions/upload-finish':'/api/impressions/submit';let chunk,failures=0,secondPartAttempts=0,earlyQueue=null
 if(filename==='boundary.mov')assert.equal(size,maximum,'Generate a fresh exact-boundary MOV');
 const browser=await engine.launch(engine===chromium?{channel:process.env.CHROME_CHANNEL||'chrome'}:{});let page
 try {
  const c=await browser.newContext({...devices[device],locale:'en-US',ignoreHTTPSErrors:true,serviceWorkers:'block'});page=await c.newPage();page.setDefaultTimeout(18000);const err=[],outside=[],parts=new Set(),seen=[],methods=new Set()
  page.on('request',r=>{const u=new URL(r.url());if(['http:','https:'].includes(u.protocol)&&u.origin!==base)outside.push(u.origin);if(u.pathname.startsWith('/api/impressions/')&&r.method()==='POST')methods.add(u.pathname)})
  page.on('response',r=>{const u=new URL(r.url());if(r.ok()&&u.pathname==='/api/impressions/upload-part')parts.add(Number(u.searchParams.get('part')))});page.on('pageerror',e=>err.push(e.message))
  if(retry)await c.route('**/api/impressions/upload-part?**',async r=>{const n=Number(new URL(r.request().url()).searchParams.get('part'));if(n===2){secondPartAttempts++;if(!failures){failures++;earlyQueue=(await queue()).length;return r.fulfill({status:503,contentType:'application/json',body:'{"error":"Temporary test interruption"}'})}}return r.continue()})
  const before=await queue();assert(before.length<5,'Use a fresh isolated fixture');
  await page.goto(base+'/market#first-impressions');const pick=page.getByRole('button',{name:source==='capture'?'Record a video':'Choose a video',exact:true});await pick.waitFor()
  const input=page.locator(source==='capture'?'input[type=file][capture]':'input[type=file]:not([capture])');assert.equal(await input.count(),1);if(source==='capture')assert.equal(await input.getAttribute('capture'),'user')
  const picker=page.waitForEvent('filechooser');await pick.click();await(await picker).setFiles(file)
  await page.waitForFunction(()=>{const v=document.querySelector('main video');return v?.readyState>=1&&v.videoHeight>0},null,{timeout:45000})
  const metadata=await page.locator('main video').evaluate(v=>({width:v.videoWidth,height:v.videoHeight,duration:v.duration}));assert(metadata.height>metadata.width)
  // Listen to all progress mutations, independent of network speed.
  await page.evaluate(()=>{window.qaProgress=[];new MutationObserver(rs=>{for(const r of rs){if(r.target.matches?.('.impression-meter progress')&&r.target.hasAttribute('value')){window.qaProgress.push(Number(r.oldValue),r.target.value)}}}).observe(document.body,{subtree:true,attributes:true,attributeOldValue:true,attributeFilter:['value']})})
  const start=large?page.waitForResponse(r=>new URL(r.url()).pathname==='/api/impressions/upload-start'&&r.ok(),{timeout:20000}):null
  const ok=page.waitForResponse(r=>new URL(r.url()).pathname===target&&r.ok(),{timeout:240000});ok.catch(()=>{})
  await page.getByRole('button',{name:'Submit video',exact:true}).click()
  if(start){const j=await(await start).json();assert(j.uploadId);chunk=j.chunkBytes;assert(Number.isInteger(chunk)&&chunk>0&&chunk<96*MiB)}
  if(retry){const retryButton=page.getByRole('button',{name:'Retry upload',exact:true});await Promise.race([ok,retryButton.waitFor({timeout:240000}).catch(()=>{})]);if(await retryButton.isVisible()){await retryButton.click();seen.push('manual retry same selection')}else seen.push('automatic retry')}
  await ok;await page.getByRole('heading',{name:'Video submitted',exact:true}).waitFor();const progress=await page.evaluate(()=>window.qaProgress);if(large){assert(progress.some(n=>n>0&&n<100),'Intermediate progress appeared');assert.deepEqual(Array.from(parts).sort((a,b)=>a-b),Array.from({length:Math.ceil(size/chunk)},(_,i)=>i+1));assert(!methods.has('/api/impressions/submit'));if(retry){assert.equal(failures,1);assert.equal(earlyQueue,before.length,'A partial upload must not consume a spot');assert(secondPartAttempts>=2)}}
  if(shots){fs.mkdirSync(shots,{recursive:true});await page.screenshot({path:path.join(shots,st+'.png'),fullPage:true,scale:'css'})}
  const after=await queue();const added=after.filter(a=>!before.some(b=>a.id===b.id));assert.equal(added.length,1);assert.equal(added[0].answer,'video:v1');const playback='/api/impressions/video?id='+added[0].id;
  assert.equal((await c.request.get(base+playback,{headers:{Range:'bytes=0-1'}})).status(),404);
  const mine=await(await c.request.get(base+'/api/impressions')).json();assert.equal(mine.mine,'pending')
  const verified=await checkMedia(playback,file,mime,size,chunk,browser);assert.deepEqual(err,[]);assert.deepEqual(outside,[])
  console.log(JSON.stringify({case:st,result:'PASS',device,source,bytes:size,chunk:chunk||null,partCount:parts.size,selectedFileRetry:seen,secondPartAttempts,progress:progress.length?[Math.min(...progress),Math.max(...progress)]:[],intermediateProgress:progress.some(n=>n>0&&n<100),queueDelta:after.length-before.length,nonreviewer:404,...metadata,...verified}))
 }catch(e){if(page&&shots){fs.mkdirSync(shots,{recursive:true});await page.screenshot({path:path.join(shots,st+'-failure.png')}).catch(()=>{});console.error('Visible UI:',await page.locator('main').innerText().catch(()=>''))}throw e
 }finally{await browser.close()}
}
(async()=>{
 if(!process.env.TESTIMONIAL_ONLY||process.env.TESTIMONIAL_ONLY==='oversize'){
  await checkOversize(chromium,'Pixel 7','en-US','Choose a video','Up to 900 MB','This video is over 900 MB')
  await checkOversize(webkit,'iPhone 13','es-VE','Elegir un video','Hasta 900 MB','El video supera los 900 MB')
 }
 if(!process.env.TESTIMONIAL_ONLY||process.env.TESTIMONIAL_ONLY==='cancel')await checkAbandoned();await exercise(chromium,'Pixel 7','library','small.mp4','video/mp4');await exercise(chromium,'Pixel 7','library','large.mp4','video/mp4',true);await exercise(chromium,'Pixel 7','library','boundary.mov','video/quicktime');await exercise(webkit,'iPhone 13','capture','boundary.mov','video/quicktime')})().catch(e=>{console.error(e);process.exitCode=1});
