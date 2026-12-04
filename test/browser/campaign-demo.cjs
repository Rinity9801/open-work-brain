// Local fixture. Does not create a session, invoice, GPS record or job on a remote service.
const fs=require('node:fs'), http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const dir=path.join(__dirname,'../../public'),tid='11111111-1111-4111-8111-111111111111',pid='22222222-2222-4222-8222-222222222222';
const server=http.createServer((req,res)=>{const n=new URL(req.url,'http://localhost').pathname,p=path.resolve(dir,'.'+(n==='/'?'/market.html':n));if(!p.startsWith(dir+'/')||!fs.existsSync(p)){res.statusCode=404;return res.end()}res.setHeader('content-type',p.endsWith('.js')?'text/javascript':p.endsWith('.html')?'text/html':p.endsWith('.css')?'text/css':p.endsWith('.png')?'image/png':'text/plain');res.end(fs.readFileSync(p))});
(async()=>{await new Promise(ok=>server.listen(0,'127.0.0.1',ok));try{for(const [name,engine] of Object.entries({chromium,webkit})){
 const b=await engine.launch({headless:true,executablePath:process.env[name.toUpperCase()+'_BIN']});try{
 const ctx=await b.newContext({locale:"es-VE",viewport:{width:375,height:667},isMobile:true});const page=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port;
 let submitted=0,kind='invalid',errors=[];page.on('pageerror',e=>errors.push(e.message));
 await ctx.addInitScript(()=>{const geo=Object.getPrototypeOf(navigator.geolocation),fix=()=>({coords:{latitude:37.8,longitude:-122.4,accuracy:4},timestamp:Date.now()});geo.getCurrentPosition=ok=>ok({...fix(),timestamp:Date.now()-95000});geo.watchPosition=ok=>setTimeout(()=>ok(fix()),200);geo.clearWatch=id=>clearTimeout(id);Object.defineProperty(Object.getPrototypeOf(navigator.mediaDevices),'getUserMedia',{value:async()=>{const c=document.createElement('canvas');c.width=320;c.height=480;const g=c.getContext('2d');window.__cameraCount=(window.__cameraCount||0)+1;setInterval(()=>{g.fillStyle='#529b3c';g.fillRect(0,0,c.width,c.height);g.fillStyle='#eee';g.fillRect(20,40,150,230)},60);return c.captureStream(12)}})});

 await page.route('**/api/**',async r=>{
  const path=new URL(r.request().url()).pathname,body=r.request().method()==='POST'?r.request().postDataJSON():null
  if(path==='/api/nostr/status')return r.fulfill({json:{signedIn:false}});
  if(path==='/api/caracas/gallery')return r.fulfill({json:{approved:0,photos:[]}});
  if(path==='/api/caracas')return r.fulfill({json:{state:'published',claimed:false,owner:false,city:'venezuela',count:250,fundedCount:250,placementsRemaining:0,venueOpen:true,areas:[]}})
  if(path==='/api/caracas/claim'){assert.equal(body.venuePosition.lat,37.8);return kind==='invalid'?r.fulfill({status:422,json:{error:'Tu ubicación está fuera del área del trabajo.'}}):r.fulfill({json:{venue:true,paid:true}})}
  if(path==='/api/caracas/demo'){assert.equal(body.aiConsent,true);assert.equal(body.lat,37.8);assert.ok(body.jpeg);submitted++;const results=[{status:'review',reason:'The review service did not return a usable result.',credited:false},{status:'review',reason:'The message qualifies. Include the poster edges and the wall around it.',credited:false},{status:'pass',credited:true,earnedSats:1900}];return r.fulfill({json:{demo:true,rewardMode:submitted===3?'credited':'eligible',...results[submitted-1]}})}
  if(path==='/api/session')return r.fulfill({json:{}})
  throw Error('Unexpected call: '+path)
 })
 await page.goto(origin+'/#caracas-demo');await page.getByRole('button',{name:'Comprobar disponibilidad en la sede'}).waitFor()
 await page.getByText('Cuando tu teléfono te pida acceso a tu ubicación, toca Permitir.').waitFor();assert.ok(page.url().endsWith('#caracas-posters'));assert.equal(await page.locator('a[href="#caracas-demo"]').count(),0)
 await page.getByRole('button',{name:'Comprobar disponibilidad en la sede'}).click();await page.getByRole('button',{name:'Comprobando ubicación…'}).waitFor();await page.getByRole('alert').filter({hasText:'fuera del área'}).waitFor()
 assert.equal(await page.getByRole('button',{name:'Abrir cámara'}).count(),0);kind='venue'
 await page.getByRole('button',{name:'Comprobar disponibilidad en la sede'}).click()
 await page.getByRole('button',{name:'Abrir cámara'}).waitFor();assert.equal(await page.locator('.poster-camera input[type=checkbox]').count(),0);await page.getByRole('button',{name:'Abrir cámara'}).click()
 await page.getByRole('button',{name:'Tomar foto'}).click();await page.getByText('Al enviar la foto, la IA de Cloudflare la revisará.').waitFor();assert.equal(submitted,0);await page.getByRole('button',{name:'Switch to English'}).click();await page.getByText('When you send the photo, Cloudflare AI will review it.').waitFor();await page.getByRole('button',{name:'Send photo for review'}).waitFor();assert.equal(submitted,0);await page.getByRole('button',{name:'Send photo for review'}).click()
 await page.getByText('The review did not finish. You can submit this same photo again.').waitFor()
 await page.getByRole('button',{name:'Send photo for review'}).click()
 await page.getByText('The message qualifies. Include the poster edges and the wall around it.').waitFor()
 await page.getByText('Your US$1 reward is still available for a verified photo.').waitFor()
 await page.getByRole('button',{name:'Open camera'}).click();await page.getByRole('button',{name:'Take photo'}).click();await page.getByRole('button',{name:'Send photo for review'}).click()
 await page.getByRole('heading',{name:'Reward credited'}).waitFor()
 assert.equal(submitted,3);assert.deepEqual(errors,[]);console.log(name+': legacy link, outside-area refusal, common camera buttons and venue receipt passed (fixtures).')
 }finally{await b.close()}}
 }finally{server.closeAllConnections();server.close()}})().catch(e=>{console.error(e);process.exit(1)})
