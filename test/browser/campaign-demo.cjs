// Local fixture. Does not create a session, invoice, GPS record or job on a remote service.
const fs=require('node:fs'), http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const dir=path.join(__dirname,'../../public'),tid='11111111-1111-4111-8111-111111111111',pid='22222222-2222-4222-8222-222222222222';
const server=http.createServer((req,res)=>{const n=new URL(req.url,'http://localhost').pathname,p=path.resolve(dir,'.'+(n==='/'?'/market.html':n));if(!p.startsWith(dir+'/')||!fs.existsSync(p)){res.statusCode=404;return res.end()}res.setHeader('content-type',p.endsWith('.js')?'text/javascript':p.endsWith('.html')?'text/html':p.endsWith('.css')?'text/css':p.endsWith('.png')?'image/png':'text/plain');res.end(fs.readFileSync(p))});
(async()=>{await new Promise(ok=>server.listen(0,'127.0.0.1',ok));try{for(const [name,engine] of Object.entries({chromium,webkit})){
 const b=await engine.launch({headless:true,executablePath:process.env[name.toUpperCase()+'_BIN']});try{
 const ctx=await b.newContext({locale:"es-VE",viewport:{width:375,height:667},isMobile:true});const page=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port;
 let submitted=0,joined=false,spots=0,probes=0,holds=0,kind='invalid',errors=[];page.on('pageerror',e=>errors.push(e.message));
 await ctx.addInitScript(()=>{const geo=Object.getPrototypeOf(navigator.geolocation),fix=()=>({coords:{latitude:37.8,longitude:-122.4,accuracy:4},timestamp:Date.now()});geo.getCurrentPosition=ok=>ok({...fix(),timestamp:Date.now()-95000});geo.watchPosition=ok=>setTimeout(()=>ok(fix()),200);geo.clearWatch=id=>clearTimeout(id);Object.defineProperty(Object.getPrototypeOf(navigator.mediaDevices),'getUserMedia',{value:async()=>{const c=document.createElement('canvas');c.width=320;c.height=480;const g=c.getContext('2d');window.__cameraCount=(window.__cameraCount||0)+1;setInterval(()=>{g.fillStyle='#529b3c';g.fillRect(0,0,c.width,c.height);g.fillStyle='#eee';g.fillRect(20,40,150,230)},60);return c.captureStream(12)}})});

 await page.route('**/api/**',async r=>{
  const path=new URL(r.request().url()).pathname,body=r.request().method()==='POST'?r.request().postDataJSON():null
  if(path==='/api/nostr/status')return r.fulfill({json:{signedIn:false}});
  if(path==='/api/caracas/gallery')return r.fulfill({json:{approved:0,photos:[]}});
  if(path==='/api/caracas')return r.fulfill({json:{state:'published',claimed:joined,owner:false,city:'venezuela',count:250,fundedCount:250,placementsRemaining:spots,venueOpen:true,areas:[]}})
  if(path==='/api/caracas/venue-check'){assert.deepEqual(Object.keys(body).sort(),['position','takenAt']);assert.equal(body.position.lat,37.8);probes++;return r.fulfill({json:{inside:true}})}
  if(path==='/api/caracas/claim'){assert.equal(body.venuePosition.lat,37.8);if(kind!=='invalid')holds++;return kind==='invalid'?r.fulfill({status:422,json:{error:'El punto GPS está fuera de la sede del hackatón. Para registrar un afiche en Venezuela, vuelve al trabajo de afiches.'}}):r.fulfill({json:{venue:true,paid:true}})}
  if(path==='/api/caracas/demo'){assert.equal(body.aiConsent,true);assert.equal(body.lat,37.8);assert.ok(body.jpeg);submitted++;const results=[{status:'review',reason:'The review service did not return a usable result.',credited:false},{status:'review',reason:'The message qualifies. Include the poster edges and the wall around it.',credited:false},{status:'pass',credited:true,earnedSats:1900}];return r.fulfill({json:{demo:true,rewardMode:submitted===3?'credited':'eligible',...(results[submitted-1]||results[2])}})}
  if(path==='/api/session')return r.fulfill({json:{}})
  throw Error('Unexpected call: '+path)
 })
 await page.goto(origin+'/#caracas-demo');await page.getByText('Prueba en la sede del hackatón',{exact:true}).click();await page.getByRole('button',{name:'Comprobar disponibilidad en la sede'}).waitFor()
 await page.getByText('Cuando tu teléfono te pida acceso a tu ubicación, toca Permitir.').waitFor();assert.ok(page.url().endsWith('#caracas-posters'));assert.equal(await page.locator('a[href="#caracas-demo"]').count(),0)
 await page.getByRole('button',{name:'Comprobar disponibilidad en la sede'}).click();await page.getByRole('button',{name:'Comprobando ubicación…'}).waitFor();await page.getByRole('alert').filter({hasText:'fuera de la sede'}).waitFor()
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
 assert.equal(submitted,3);assert.equal(holds,1);assert.equal(probes,0)
 // With both jobs open, the ordinary Accept button recognizes a venue phone.
 spots=7;await page.reload();await page.getByRole('button',{name:'Accept job',exact:true}).click()
 await page.getByRole('button',{name:'Open camera'}).waitFor();assert.equal(probes,1);assert.equal(holds,2)
 // A previously joined worker can also use the primary camera at the venue.
 // Only the read-only location check runs until the worker confirms the venue photo.
 joined=true;await page.reload();await page.locator('.campaign-overview .poster-camera').getByRole('button',{name:'Open camera'}).click()
 await page.getByRole('button',{name:'Take photo'}).click();const sendVenue=page.getByRole('button',{name:'Send venue photo for review'})
 await sendVenue.waitFor();assert.equal(probes,2);assert.equal(holds,2);assert.equal(submitted,3)
 assert.equal(await page.locator('.poster-camera input[type=checkbox]').count(),0)
 await sendVenue.click();await page.getByRole('heading',{name:'Reward credited'}).waitFor();assert.equal(holds,3);assert.equal(submitted,4)
 assert.deepEqual(errors,[]);console.log(name+': explicit venue access, ordinary Accept at the venue, and returning member camera with confirmed venue send passed (fixtures).')
 }finally{await b.close()}}
 }finally{server.closeAllConnections();server.close()}})().catch(e=>{console.error(e);process.exit(1)})
