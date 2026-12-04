// Real browser → Worker → D1/R2 on loopback. The checkout response is fabricated.
// Use the same Playwright / browser environment as task-attachments.cjs.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const https=require('node:https'),{createHash}=require('node:crypto')
const {preview}=require('./task-attachments.cjs'),{chromium,webkit,devices}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const max=900_000_000,MiB=1024*1024,part=16*MiB
function sample(tmp,size,name,source){
 const file=path.join(tmp,name),fd=fs.openSync(file,'w')
 try{
  let offset=0
  if(source){
   const video=fs.readFileSync(path.join(__dirname,'../fixtures/phone-video',source)),free=Buffer.alloc(8)
   fs.writeSync(fd,video);free.writeUInt32BE(size-video.length);free.write('free',4);fs.writeSync(fd,free)
   for(offset=part;offset<size-8;offset+=part){const marker=Buffer.alloc(8);marker.writeBigUInt64BE(BigInt(offset));fs.writeSync(fd,marker,0,8,offset)}
  }
  fs.ftruncateSync(fd,size)
 }finally{fs.closeSync(fd)}
 return file
}
async function sha(stream){const digest=createHash('sha256');for await(const chunk of stream)digest.update(chunk);return digest.digest('hex')}
async function download(url,cookie){
 return new Promise((resolve,reject)=>https.get(url,{headers:{cookie},rejectUnauthorized:false},resolve).on('error',reject))
}
const numDrafts=f=>f.db.prepare('select count(*) n from market_tasks').first('n')
async function exercise(f,engine,phone,kind,file,tooLarge){
 const es=engine===webkit,name=engine.name(),browser=await engine.launch({executablePath:process.env[name.toUpperCase()+'_BIN']})
 try{
  const c=await browser.newContext({...devices[phone],locale:es?'es-VE':'en-US',ignoreHTTPSErrors:true}),p=await c.newPage()
  const size=fs.statSync(file).size,title='Library sign · '+phone,parts=[],errors=[],foreign=[]
  p.setDefaultTimeout(20000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{const u=new URL(r.url());if(u.protocol.startsWith('http')&&u.origin!==f.base)foreign.push(u.href);if(u.pathname==='/api/market/upload-part')parts.push(+u.searchParams.get('part'))})
  const select=p.locator('#field-file'),submit=p.locator('button[type=submit]')
  await p.goto(f.base+'/market#post/'+kind)
  await p.getByText(/900 MB/).waitFor()
  await p.locator('#field-title').fill(title);await p.locator('#field-reward').fill('5')
  if(kind==='custom')await p.locator('#field-details').fill('Please check the poster shown in the video.')
  await select.setInputFiles(tooLarge)
  await p.locator('#task-file-error').filter({hasText:es?/supera los 900 MB/:/over 900 MB/}).waitFor()
  await submit.click();assert.deepEqual(parts,[])
  await select.setInputFiles(file)
  assert.equal(await p.locator('#task-file-error').textContent(),'')
  const before=await numDrafts(f)
  // Cut the second part, then reload and reselect the same file. Its first
  // acknowledged part must survive and must not travel over the network again.
  let cut=false
  await p.route('**/api/market/upload-part?**',route=>{
   if(cut||new URL(route.request().url()).searchParams.get('part')!=='2')return route.continue()
   cut=true;return route.fulfill({status:503,contentType:'application/json',body:'{}'})
  })
  await submit.click()
  await p.getByRole('button',{name:es?'Reintentar envío':'Retry upload',exact:true}).waitFor().catch(async e=>{throw Error(e.message+'\n'+(await p.locator('#content').innerText())+'\nParts: '+parts)})
  assert.equal(await numDrafts(f),before);assert.deepEqual(parts,[1,2])
  await p.unroute('**/api/market/upload-part?**');await p.reload();await select.setInputFiles(file);assert.equal(await p.locator('#field-title').inputValue(),title)
  await p.evaluate(()=>{window.testProgress=[];new MutationObserver(rs=>{for(const r of rs)if(r.target.tagName==='PROGRESS')window.testProgress.push(r.target.value)}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['value']})})
  // Lose the successful finish reply; a repeated start must find the saved
  // task by requestKey, without re-uploading or opening a second checkout.
  f.loseNext=true;await submit.click()
  const retry=p.getByRole('button',{name:es?'Reintentar envío':'Retry upload',exact:true})
  await retry.waitFor({timeout:300000}).catch(async e=>{throw Error(e.message+'\n'+(await p.locator('#content').innerText())+'\nParts: '+parts+'\nFinish receipts: '+JSON.stringify(f.events))})
  assert.equal(await numDrafts(f),before+1);assert.deepEqual(parts,[1,2,...Array.from({length:Math.ceil(size/part)-1},(_,i)=>i+2)])
  assert((await p.evaluate(()=>window.testProgress)).some(value=>value>0&&value<100))
  const submitted=parts.length;await retry.click();await p.waitForURL(/#pay\/[a-f0-9-]{36}$/)
  await p.locator('canvas.qr').waitFor();assert.equal(parts.length,submitted)
  const id=p.url().split('#pay/')[1]
  assert.equal(f.checkout.at(-1),'/api/market/'+id+'/checkout');assert.equal(await numDrafts(f),before+1)
  const link=p.locator('a[download]');assert.equal(await link.getAttribute('download'),path.basename(file))
  const url=await link.getAttribute('href'),cookie=(await c.cookies()).map(c=>c.name+'='+c.value).join('; ')
  const anon=await f.mf.dispatchFetch(url);assert.equal(anon.status,404)
  const response=await download(url,cookie);assert.equal(response.statusCode,200);assert.match(response.headers['content-disposition'],/^attachment;/)
  assert.equal(Number(response.headers['content-length']),size);assert.equal(await sha(response),await sha(fs.createReadStream(file)))
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  assert.deepEqual(errors,[]);assert.deepEqual(foreign,[])
  if(process.env.EVIDENCE_DIR){fs.mkdirSync(process.env.EVIDENCE_DIR,{recursive:true});await p.screenshot({path:path.join(process.env.EVIDENCE_DIR,name+'-video-checkout.png')})}
  console.log('PASS',phone,kind,es?'Spanish':'English',size,'bytes,',Math.ceil(size/part),'parts; 900 MB + 1 rejected, interrupted part, reload/reselect, progress, lost finish, one unpaid checkout, private download SHA-256 matched')
 }finally{await browser.close()}
}
;(async()=>{
 let f;const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ow-task-video-'))
 try{
  const tooLarge=sample(dir,max+1,'oversize.mov'),mov=sample(dir,max,'phone.mov','blue.mov'),mp4=sample(dir,64*MiB+1,'phone.mp4','faststart.mp4')
  f=await preview({mockCheckout:true})
  await exercise(f,chromium,'Pixel 7','custom',mp4,tooLarge)
  await exercise(f,webkit,'iPhone 13','video',mov,tooLarge)
  assert.deepEqual(f.outside,[]);assert.equal((await f.db.prepare('select count(*) n from market_deposits').first('n')),0)
 }finally{if(f)await f.mf.dispose();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
