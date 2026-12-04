// Run with Node 22.13+, the repository dependencies, and Playwright Core with Chromium and WebKit.
// PLAYWRIGHT_CORE, CHROMIUM_BIN, WEBKIT_BIN and an optional EVIDENCE_DIR can be set by the caller.
// All pages, sessions, Worker requests, D1 rows and private R2 objects are local to this test run.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createHash}=require('node:crypto'),jpeg=require('jpeg-js')
const {chromium,webkit,devices}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const {Miniflare,convertV4MiniflareOptions}=require('miniflare'),{buildSync}=require('esbuild'),{unstable_splitSqlQuery:split}=require('wrangler')
const root=path.resolve(__dirname,'../..'),pub=path.join(root,'public'),MiB=1024*1024
const evidence=process.env.EVIDENCE_DIR
const sha=b=>createHash('sha256').update(b).digest('hex')
function phonePhoto(){
 const width=1440,height=1080,pixels=Buffer.alloc(width*height*4)
 let n=1925
 for(let i=0;i<pixels.length;i+=4){n=(Math.imul(1664525,n)+1013904223)>>>0;pixels[i]=n>>>24;pixels[i+1]=n>>>16;pixels[i+2]=n>>>8;pixels[i+3]=255}
 const buffer=Buffer.from(jpeg.encode({data:pixels,width,height},90).data)
 assert(buffer.length>MiB);assert.equal(jpeg.decode(buffer).width,width)
 return {name:'foto del teléfono.jpg',mimeType:'image/jpeg',buffer}
}
// A synthetic 32×32 blue HEIC. It has a real HEVC image, not just a container signature.
const heic={name:'IMG_0001.HEIC',mimeType:'application/octet-stream',buffer:Buffer.from('AAAAJGZ0eXBoZWljAAAAAG1pZjFNaVBybWlhZk1pSEJoZWljAAABhm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAHBpY3QAAAAAAAAAAAAAAAAAAAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAAADnBpdG0AAAAAAAEAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAOZpcHJwAAAAxWlwY28AAAATY29scm5jbHgAAgACAAaAAAAADGNsbGkAywBAAAAAFGlzcGUAAAAAAAAAIAAAACAAAAAJaXJvdAAAAAAQcGl4aQAAAAADCAgIAAAAcWh2Y0MBA3AAAACwAAAAAAAe8AD8/fj4AAALA6AAAQAXQAEMAf//A3AAAAMAsAAAAwAAAwAecCShAAEAI0IBAQNwAAADALAAAAMAAAMAHqAUIEHAgwjiHuRZVNwICBgCogABAAlEAcBhcshAUyQAAAAZaXBtYQAAAAAAAAABAAEGgQIDBYaEAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAAboAAAA/AAAAAW1kYXQAAAAAAAAATwAAADsoAa+i+kaBfP/+2evr/zjv/+33vVf/12n//3b9n95I90yyZ/og+cI57fDn/dIPvI9CL2FfgrcISbIrgA==','base64')}
const mov={name:'IMG_0002.MOV',mimeType:'application/octet-stream',buffer:fs.readFileSync(path.join(root,'test/fixtures/phone-video/blue.mov'))}
const wire='application/vnd.openwork.task-file'
async function preview({mockCheckout=false}={}){
 const events=[],checkout=[],outside=[]
 const state={events,checkout,outside,loseNext:false}
 const script=buildSync({stdin:{contents:`
  import worker from './src/worker.js'
  export default {async fetch(req,env,ctx){
   const p=new URL(req.url).pathname
   if (/^\\/api\\/market\\/[a-f0-9-]+\\/(checkout|sync)$/.test(p))
    return env.QA.fetch('https://fixture.local/checkout',{method:'POST',body:p});
   const headers=new Headers(req.headers);headers.set('x-ow-work-enabled','yes')
   const r=await worker.fetch(new Request(req,{headers}),env,ctx)
   if(req.method==='POST' && (p==='/api/market'||p==='/api/market/upload-finish')){
    const receipt=await env.QA.fetch('https://fixture.local/create',{method:'POST',body:JSON.stringify({status:r.status,type:req.headers.get('content-type'),body:await r.clone().json()})})
    if(!receipt.ok)return receipt;
   }
   return r;
  }}`,resolveDir:root},bundle:true,platform:'browser',format:'esm',target:'es2022',write:false,logLevel:'silent'}).outputFiles[0].text
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,script,compatibilityDate:'2026-09-23',host:'127.0.0.1',port:0,https:true,cf:false,
  bindings:{LIVE_PAYMENTS:'off',CAMPAIGN_ENABLED:'0'},d1Databases:['DB'],r2Buckets:['IMPRESSION_VIDEOS'],
  outboundService:req=>{outside.push(req.url);return new Response('Outbound access disabled',{status:403})},
  serviceBindings:{
   ASSETS:req=>{
    const p=new URL(req.url).pathname,file=path.resolve(pub,'.'+(p==='/market'||p==='/'?'/market.html':p))
    if(!file.startsWith(pub+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return new Response(null,{status:404})
    return new Response(fs.readFileSync(file),{headers:{'content-type':({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream'}})
   },
   QA:async req=>{
    if(new URL(req.url).pathname==='/checkout'){checkout.push(await req.text());if(mockCheckout)return Response.json({status:'unpaid',invoice:'lnbc1openworkfixture'});return Response.json({error:'Pago desactivado en esta prueba local.'},{status:503})}
    const event=await req.json();events.push(event)
    if(state.loseNext&&[200,201].includes(event.status)){state.loseNext=false;return Response.json({error:'No se pudo confirmar la solicitud. Vuelve a intentarlo.'},{status:503})}
    return new Response()
   }
  }}))
 try{
  const base=(await mf.ready).origin,db=await mf.getD1Database('DB'),bucket=await mf.getR2Bucket('IMPRESSION_VIDEOS')
  for(const f of fs.readdirSync(path.join(root,'migrations')).filter(f=>f.endsWith('.sql')).sort()){
   const statements=split(fs.readFileSync(path.join(root,'migrations',f),'utf8'))
   if(statements.length)await db.batch(statements.map(sql=>db.prepare(sql)))
  }
  return Object.assign(state,{mf,base,db,bucket})
 }catch(e){await mf.dispose();throw e}
}
const get=(p,s)=>p.locator('#field-'+s)
async function fill(p,base,title){
 await p.goto(base+'/market#post/custom')
 await p.getByRole('button',{name:'Continuar al pago',exact:true}).waitFor()
 assert.equal(await p.locator('form input[type=checkbox]').first().isChecked(),false)
 await get(p,'title').fill(title);await get(p,'details').fill('Toma una foto del cartel de la biblioteca.')
 await get(p,'mustShow').fill('El texto completo');await get(p,'reward').fill('5')
}
async function fields(p,title){
 assert.equal(await get(p,'title').inputValue(),title);assert.equal(await get(p,'reward').inputValue(),'5')
 assert.equal(await get(p,'details').inputValue(),'Toma una foto del cartel de la biblioteca.')
 assert.equal(await get(p,'mustShow').inputValue(),'El texto completo')
 assert.equal(await p.locator('form input[type=checkbox]').first().isChecked(),false)
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
}
function send(p){return p.getByRole('button',{name:'Continuar al pago',exact:true}).click()}
async function paidScreen(p,fixture,title){
 await p.waitForURL(/#pay\/[a-f0-9-]{36}$/).catch(async e=>{throw Error(e.message+'\nObserved creates '+JSON.stringify(fixture.events)+'\n'+(await p.locator('#content').innerText()).slice(-1800))})
 await p.getByRole('heading',{name:'Pago no disponible',exact:true}).waitFor()
 const id=p.url().split('#pay/')[1]
 assert.equal(fixture.checkout.at(-1),'/api/market/'+id+'/checkout')
 const response=await p.request.get(fixture.base+'/api/market/'+id);assert(response.ok())
 const {task}=await response.json()
 assert.equal(task.id,id);assert.equal(task.title,title);assert.equal(task.reward,5);assert.equal(task.state,'draft');assert.equal(task.poster,undefined)
 assert(task.details.includes('El texto completo'))
 return task
}
async function verifyFile(p,f,task,file,mime){
 const [m]=task.media;assert.equal(m.type,'file');assert.equal(m.name,file.name);assert.equal(m.mime,mime)
 const url=f.base+m.url,download=await p.request.get(url)
 assert.equal(download.status(),200);assert.equal(sha(await download.body()),sha(file.buffer))
 assert.match(download.headers()['content-disposition'],/^attachment;/);assert.equal(download.headers()['x-content-type-options'],'nosniff')
 const anon=await f.mf.dispatchFetch(url);assert.equal(anon.status,404)
 const obj=await f.bucket.get('market-attachments/'+task.id);assert(obj);assert.equal(sha(Buffer.from(await obj.arrayBuffer())),sha(file.buffer))
}
async function take(p,engine,name){
 if(!evidence)return
 fs.mkdirSync(evidence,{recursive:true});await p.screenshot({path:path.join(evidence,engine+'-'+name+'.png')})
}
async function exercise(engineName,engine,fixture,photo,oversize){
 const device=engineName==='webkit'?'iPhone 13':'Pixel 7'
 const b=await engine.launch({executablePath:process.env[engineName.toUpperCase()+'_BIN']})
 try{
  const c=await b.newContext({...devices[device],locale:'es-VE',ignoreHTTPSErrors:true}),p=await c.newPage(),errors=[],foreign=[]
  await c.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==fixture.base){foreign.push(url.href);return route.abort()}return route.continue()})
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(7000)
  let title='Foto del cartel · '+device
  const at=fixture.events.length
  await fill(p,fixture.base,title);await get(p,'file').setInputFiles(photo);await fields(p,title)
  await get(p,'file').scrollIntoViewIfNeeded();await take(p,engineName,'elegido')
  fixture.loseNext=true;await send(p)
  await p.getByText('No se pudo confirmar la solicitud. Vuelve a intentarlo.',{exact:true}).waitFor()
  await fields(p,title);assert.equal(await get(p,'file').evaluate(n=>n.files[0]?.name),photo.name)
  const first=fixture.events[at];assert.equal(first.status,201);assert.equal(first.type.split(';')[0],wire)
  await send(p);const task=await paidScreen(p,fixture,title);await verifyFile(p,fixture,task,photo,'image/jpeg')
  assert.equal(fixture.events.length,at+2);assert.equal(fixture.events[at+1].status,200);assert.equal(first.body.id,task.id);assert.equal(fixture.events[at+1].body.id,task.id)
  await take(p,engineName,'pago-local')
  console.log('PASS',device,'Spanish custom form, 5 sats, JPEG',photo.buffer.length,'bytes, post-commit retry, one private draft, exact download',sha(photo.buffer))
  for(const [file,mime] of [[heic,'image/heic'],[mov,'video/quicktime']]){
   title=file.name+' · '+device;await fill(p,fixture.base,title);await get(p,'file').setInputFiles(file)
   await send(p);await verifyFile(p,fixture,await paidScreen(p,fixture,title),file,mime)
   console.log('PASS',device,file.name,'generic MIME, private R2 download matches',sha(file.buffer))
  }
  title='Sin archivo · '+device;await fill(p,fixture.base,title);await send(p)
  assert.deepEqual((await paidScreen(p,fixture,title)).media,[]);assert.match(fixture.events.at(-1).type,/application\/json/)

  title='Con enlace · '+device;await fill(p,fixture.base,title)
  // This unsupported content has an allowed filename/MIME and therefore reaches the Worker.
  const broken=Buffer.from(photo.buffer);broken.fill(0,0,4)
  await get(p,'file').setInputFiles({name:'foto-dañada.jpg',mimeType:'image/jpeg',buffer:broken})
  await send(p)
  await p.locator('#task-file-error').filter({hasText:/No se pudo leer el archivo en el formato seleccionado.*enlace HTTPS/}).waitFor().catch(async e=>{throw Error(e.message+'\nObserved creates: '+JSON.stringify(fixture.events.slice(-10))+'\n'+(await p.locator('form').innerText()).slice(-800))})
  assert.equal(fixture.events.at(-1).status,415);await fields(p,title)
  const before=fixture.events.length,link='https://example.org/archivo.pdf'
  for(const [file,msg] of [
   [{name:'programa.exe',mimeType:'application/octet-stream',buffer:Buffer.from('MZ unsupported')},/Este tipo de archivo no es compatible/i],
   [{name:'vacio.pdf',mimeType:'application/pdf',buffer:Buffer.alloc(0)},/está vacío/i],
   [oversize,/supera los 64 MiB/i]
  ]){
   await get(p,'file').setInputFiles(file)
   const error=p.locator('#task-file-error');await error.filter({hasText:msg}).waitFor()
   if(file===oversize)assert.match(await error.innerText(),/HTTPS/i)
   await send(p);await fields(p,title);assert.equal(fixture.events.length,before)
  }
  await get(p,'file').scrollIntoViewIfNeeded();await take(p,engineName,'tamano')
  await p.getByRole('button',{name:'Quitar archivo',exact:true}).click()
  assert.equal(await get(p,'file').evaluate(n=>n.files.length),0);await fields(p,title)
  await get(p,'link').fill(link);await send(p)
  const linked=await paidScreen(p,fixture,title);assert.deepEqual(linked.media.map(m=>m.url),[link])
  assert.match(fixture.events.at(-1).type,/application\/json/)
  assert.deepEqual(errors,[]);assert.deepEqual(foreign,[])
  console.log('PASS',device,'optional no-file; unsupported, empty, 64 MiB+1 Spanish errors; remove and retry with HTTPS preserved all fields')
  await c.close()
  const en=await b.newContext({...devices[device],locale:'en-US',ignoreHTTPSErrors:true})
  try{
   const page=await en.newPage();await page.goto(fixture.base+'/market#post/custom')
   for(const [file,message] of [[{name:'bad.exe',mimeType:'application/octet-stream',buffer:Buffer.from('MZ')},/This file type is not supported/],[{name:'empty.pdf',mimeType:'application/pdf',buffer:Buffer.alloc(0)},/This file is empty/],[oversize,/This file is over 64 MiB.*HTTPS/]]){
    await get(page,'file').setInputFiles(file)
    await page.locator('#task-file-error').filter({hasText:message}).waitFor()
   }
   console.log('PASS',device,'server-side damaged JPEG rejected with Spanish guidance; English unsupported/empty/oversize guidance')
  }finally{await en.close()}
 }finally{await b.close()}
}
module.exports={preview};
if(require.main===module)(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'openwork-attachments-qa-'))
 let f
 try{
  const large=path.join(tmp,'demasiado-grande.jpg');fs.closeSync(fs.openSync(large,'w'));fs.truncateSync(large,64*MiB+1)
  const photo=phonePhoto();f=await preview()
  for(const [name,engine] of Object.entries({chromium,webkit}))await exercise(name,engine,f,photo,large)
  assert.deepEqual(f.outside,[]);assert.equal(f.checkout.length,10)
  const stats=await f.db.prepare("SELECT COUNT(*) n, SUM(state='draft') drafts FROM market_tasks").first()
  assert.equal(stats.n,10);assert.equal(stats.drafts,10)
  assert.equal((await f.bucket.list()).objects.length,6)
  for(const table of ['market_deposits','market_file_staging'])assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM '+table).first()).n,0)
  console.log('PASS 10 local unpaid drafts, 6 private R2 objects; all checkout calls intercepted, no outbound provider calls')
 }finally{if(f)await f.mf.dispose();fs.rmSync(tmp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1})
