// Loopback-only browser checks. Use PLAYWRIGHT_CORE, CHROMIUM_BIN and WEBKIT_BIN if needed.
// The mock upload handler discards the synthetic fixture. No Worker, account, camera or storage is used.
const assert=require('node:assert/strict')
const {readFile,mkdtemp,open:openFile,rm}=require('node:fs/promises'),path=require('node:path'),http=require('node:http')
const {once}=require('node:events'),{setTimeout:delay}=require('node:timers/promises')
const {chromium,webkit,devices}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const assets=path.resolve(__dirname,'../../public'),uuid=/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i
async function waitFor(fn,what='expected local events'){for(let n=0;n<200;n++){if(fn())return;await delay(25)}assert.fail('Timed out waiting for '+what)}
async function run(engine,device){
 const events=[],uploads=[],held=[],uiErrors=[]
 let base,sessionStatus=200,submitStatus=200,holdEvents=false,mine=null,formStatus=200,remaining=5
 const server=http.createServer(async(req,res)=>{
  try{
   const p=new URL(req.url,base).pathname
   if(p.startsWith('/api/')){
    const chunks=[];for await(const chunk of req)chunks.push(chunk)
    const body=Buffer.concat(chunks),json=(value,status=200)=>res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(value))
    if(p==='/api/impressions/events'){
     const payload=JSON.parse(body)
     events.push({payload,origin:req.headers.origin,referrer:req.headers.referer})
     if(holdEvents)held.push(()=>json({},503));else json({})
    }else if(p==='/api/impressions/submit'){
     uploads.push({id:req.headers['x-openwork-attempt'],bytes:body.length})
     if(submitStatus==='network')req.socket.destroy()
     else if(submitStatus==='invalid_response')json({unknown:true})
     else if(submitStatus!=='hold')json(submitStatus===200?{mine:'pending'}:{},submitStatus)
    }else if(p==='/api/session')json({},sessionStatus)
    else if(p==='/api/impressions')json({funded:true,remaining,mine},formStatus)
    else json({})
    return
   }
   const name=p==='/'?'market.html':p.slice(1)
   if(!/^[\w.-]+\.(?:html|css|js)$/.test(name)){res.writeHead(404).end();return}
   res.writeHead(200,{'content-type':{html:'text/html',css:'text/css',js:'text/javascript'}[name.split('.').at(-1)],'referrer-policy':'no-referrer'}).end(await readFile(path.join(assets,name)))
  }catch{res.writeHead(500).end()}
 })
 let browser
 try{
  server.listen(0,'127.0.0.1');await once(server,'listening');base='http://127.0.0.1:'+server.address().port
  browser=await engine.launch({executablePath:process.env[engine===webkit?'WEBKIT_BIN':'CHROMIUM_BIN']})
  const context=await browser.newContext({...devices[device],locale:'en-US',serviceWorkers:'block'}),page=await context.newPage()
  page.setDefaultTimeout(6000);page.on('pageerror',e=>uiErrors.push(e.message))
  await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort())
  await page.goto(base+'/?private-link-parameter#first-impressions')
  const find=(name)=>page.getByRole('button',{name,exact:true}),open=async(name)=>{
   const [chooser]=await Promise.all([page.waitForEvent('filechooser'),find(name).click()])
   return chooser
  }
  if(device==='Pixel 7')await context.addInitScript(()=>Object.defineProperty(crypto,'randomUUID',{value:undefined,configurable:true}))
  // The outbox may redeliver after a lost reply. The datastore deduplicates these codes.
  const actual=event=>[...new Map(events.filter(({payload})=>payload.event===event).map(({payload:x})=>[x.attempt+'/'+(x.reason||''),x])).values()]
  const count=event=>actual(event).length
  const fixture=await readFile(path.join(__dirname,'../fixtures/first-impression.mp4'))
  const clip={name:'PRIVATE-FILENAME.mp4',mimeType:'video/mp4',buffer:fixture}
  const cancel=async chooser=>{await chooser.element().dispatchEvent('cancel');await chooser.element().dispatchEvent('cancel')}
  const record='Record a video',choose='Choose a video',submit='Submit video',retry='Retry upload'
  await find(record).waitFor();await page.reload();await find(record).waitFor()
  assert.equal(events.length,0,'No impressions on render or refresh')
  const rec=await open(record);assert.equal(await rec.element().getAttribute('capture'),'user')
  await page.evaluate(()=>{dispatchEvent(new Event('blur'));dispatchEvent(new Event('focus'))})
  await waitFor(()=>count('record_tapped')===1);assert.equal(count('picker_cancelled'),0)
  await cancel(rec);await waitFor(()=>count('picker_cancelled')===1)
  for(const [name,size,type,reason] of [['empty.mp4',0,'video/mp4','empty_file'],['PRIVATE.txt',3,'text/plain','unsupported_format']]){
   const input=await open(choose);await input.setFiles({name,mimeType:type,buffer:Buffer.alloc(size)})
   await waitFor(()=>actual('validation_failed').some(e=>e.reason===reason))
   assert.equal(await find(submit).isVisible(),false)
  }
  const tooLarge=await open(choose)
  // A sparse local file exercises the size guard without writing or transmitting its contents.
  const temp=await mkdtemp(path.join(require('node:os').tmpdir(),'openwork-size-'))
  try{const name=path.join(temp,'private.mp4'),f=await openFile(name,'w');try{await f.truncate(900_000_000+1)}finally{await f.close()}await tooLarge.setFiles(name)}finally{await rm(temp,{recursive:true,force:true})}
  await waitFor(()=>actual('validation_failed').some(e=>e.reason==='too_large'))
  await page.getByText(/This video is over 900 MB/).waitFor()
  assert.equal(await find(submit).isVisible(),false)
  assert.equal(uploads.length,0)
  const picked=await open(record);await picked.setFiles(clip);await find(submit).waitFor()
  await waitFor(()=>count('video_selected')===4)
  const selected=actual('record_tapped').at(-1).attempt
  await find('Change video').click();await cancel(await open(choose))
  await waitFor(()=>count('picker_cancelled')===2)

  // A cancelled replacement leaves the original clip and its attempt intact.
  sessionStatus=503;await find(submit).click();await find(retry).waitFor()
  await waitFor(()=>actual('upload_failed').some(e=>e.reason==='session'&&e.attempt===selected))
  assert.equal(uploads.length,0)
  // Every retry keeps the picker attempt and the selected clip.
  sessionStatus=200;submitStatus=503;await find(retry).click()
  await waitFor(()=>actual('upload_failed').some(e=>e.reason==='rejected'))
  assert.equal(uploads.length,1);assert.equal(uploads[0].id,selected)
  assert.deepEqual(actual('upload_started').map(e=>e.attempt),[uploads[0].id])
  submitStatus=200;holdEvents=true;await find(retry).click();await page.getByRole('heading',{name:'Video submitted'}).waitFor()
  await waitFor(()=>actual('upload_started').some(e=>e.attempt===uploads[1].id))
  assert.equal(uploads[0].id,uploads[1].id);assert.equal(uploads[1].id,actual('upload_started').at(-1).attempt)
  assert.equal(uploads[1].bytes,fixture.length)
  holdEvents=false;for(const release of held.splice(0))release()

  // A normal capture carries the picker UUID to the upload, even when analytics requests fail.
  await page.reload();await find(record).waitFor()
  await page.route('**/api/impressions/events',r=>r.abort('failed'))
  const clean=await open(record);await clean.setFiles(clip);await find(submit).click()
  await page.getByRole('heading',{name:'Video submitted'}).waitFor()
  assert.equal(uploads.length,3);assert.match(uploads[2].id,uuid)
  await page.unroute('**/api/impressions/events')
  await page.reload();await find(choose).waitFor()
  const last=await open(choose);await last.setFiles(clip)
  // A lost reply reconciled to a saved answer is never counted as a client failure.
  submitStatus=503;mine='pending';await find(submit).click()
  await page.getByRole('heading',{name:'Video submitted'}).waitFor()
  await waitFor(()=>actual('upload_started').some(e=>e.attempt===uploads[3].id))
  assert.equal(uploads[3].id,actual('choose_tapped').at(-1).attempt)
  assert(!actual('upload_failed').some(e=>e.attempt===uploads[3].id))

  // Exercise distinct XHR failure signals with the real browser transport.
  for(const reason of ['network','invalid_response','timeout','aborted']){
   mine=null;submitStatus=['aborted','timeout'].includes(reason)?'hold':reason
   await page.reload();await find(choose).waitFor()
   if(reason==='timeout')await page.evaluate(()=>{
    const d=Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype,'timeout')
    Object.defineProperty(XMLHttpRequest.prototype,'timeout',{...d,set(){d.set.call(this,300)}})
   })
   const chooser=await open(choose);await chooser.setFiles(clip)
   const before=uploads.length;await find(submit).click()
   await waitFor(()=>uploads.length>=before+1,'an upload to test '+reason)
   if(reason==='aborted')await page.evaluate(()=>{location.hash='home'})
   await waitFor(()=>actual('upload_failed').some(e=>e.reason===reason&&e.attempt===uploads[before].id),'the '+reason+' failure event')
  }
  // Native picker denial and OS picker failures are distinct from a user cancelling.
  for(const [kind,reason] of [['NotAllowedError','picker_denied'],['InvalidStateError','picker_error']]){
   await page.goto(base+'/#first-impressions');await page.reload();await find(choose).waitFor()
   await page.evaluate(kind=>{HTMLInputElement.prototype.click=function(){throw new DOMException('fixture',kind)}},kind)
   await find(choose).click();await waitFor(()=>actual('validation_failed').some(e=>e.reason===reason&&e.attempt===actual('choose_tapped').at(-1).attempt))
  }
  await page.reload();await find(choose).waitFor()
  const unreadable=await open(choose);await unreadable.setFiles(clip);await find(submit).waitFor()
  await page.evaluate(()=>{Blob.prototype.arrayBuffer=function(){return Promise.reject(new DOMException('fixture','NotReadableError'))}})
  const beforeRead=uploads.length;await find(submit).click()
  await waitFor(()=>actual('upload_failed').some(e=>e.reason==='file_read'));assert.equal(uploads.length,beforeRead)
  const beforeForm=actual('validation_failed').filter(e=>e.reason==='form_unavailable').length;formStatus=503;await page.reload();await find('Try again').waitFor();await waitFor(()=>actual('validation_failed').filter(e=>e.reason==='form_unavailable').length>beforeForm)
  const beforeClose=count('validation_failed');remaining=0;formStatus=200;await page.reload()
  await page.getByRole('heading',{name:'All five spots are taken'}).waitFor();assert.equal(count('validation_failed'),beforeClose)
  const pickerIds=[...actual('record_tapped'),...actual('choose_tapped')].map(x=>x.attempt)
  assert.equal(new Set(pickerIds).size,pickerIds.length)
  for(const {payload,origin,referrer} of events){
   assert.match(payload.attempt,uuid)
   assert.deepEqual(Object.keys(payload).sort(),(payload.reason?['attempt','event','reason']:['attempt','event']).sort())
   assert.equal(origin,base)
   assert.ok(!referrer||referrer===base+'/', 'Telemetry referrer must omit link parameters')
  }
  assert.deepEqual(uiErrors,[])
  console.log(engine.name()+' '+device+' passed: picker, cancellation, validation, session and transport failures, retries, lost response, unavailable analytics and private payloads')
 }finally{for(const release of held.splice(0))try{release()}catch{};if(browser)await browser.close();server.closeAllConnections();server.close()}
}
;(async()=>{for(const [engine,device] of [[chromium,'Desktop Chrome'],[chromium,'Pixel 7'],[webkit,'iPhone 13']])await run(engine,device)})().catch(e=>{console.error(e);process.exitCode=1})
