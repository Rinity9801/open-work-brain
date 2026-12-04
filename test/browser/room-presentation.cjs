// Local fixture. Does not create a session, invoice, GPS record or job on a remote service.
const fs=require('node:fs'), http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const dir=path.join(__dirname,'../../public'),tid='11111111-1111-4111-8111-111111111111',pid='22222222-2222-4222-8222-222222222222';
const server=http.createServer((req,res)=>{const n=new URL(req.url,'http://localhost').pathname,p=path.resolve(dir,'.'+(n==='/'?'/market.html':n));if(!p.startsWith(dir+'/')||!fs.existsSync(p)){res.statusCode=404;return res.end()}res.setHeader('content-type',p.endsWith('.js')?'text/javascript':p.endsWith('.html')?'text/html':p.endsWith('.css')?'text/css':p.endsWith('.png')?'image/png':'text/plain');res.end(fs.readFileSync(p))});
(async()=>{await new Promise(ok=>server.listen(0,'127.0.0.1',ok));try{for(const [name,engine] of Object.entries({chromium,webkit})){
 const b=await engine.launch({headless:true,executablePath:process.env[name.toUpperCase()+'_BIN']});try{
 const ctx=await b.newContext({locale:"en-US",viewport:{width:375,height:667},isMobile:true});const page=await ctx.newPage(),origin='http://127.0.0.1:'+server.address().port;
 let submitted=0,kind='invalid',errors=[];page.on('pageerror',e=>errors.push(e.message));
 await ctx.addInitScript(()=>{const geo=Object.getPrototypeOf(navigator.geolocation),fix=()=>({coords:{latitude:37.8,longitude:-122.4,accuracy:4},timestamp:Date.now()});geo.getCurrentPosition=ok=>ok({...fix(),timestamp:Date.now()-95000});geo.watchPosition=ok=>setTimeout(()=>ok(fix()),200);geo.clearWatch=id=>clearTimeout(id);Object.defineProperty(Object.getPrototypeOf(navigator.mediaDevices),'getUserMedia',{value:async()=>{const c=document.createElement('canvas');c.width=320;c.height=480;const g=c.getContext('2d');window.__cameraCount=(window.__cameraCount||0)+1;setInterval(()=>{g.fillStyle='#529b3c';g.fillRect(0,0,c.width,c.height);g.fillStyle='#eee';g.fillRect(20,40,150,230)},60);return c.captureStream(12)}})});

 let auth=true;const posts=[];
 await page.route('**/api/**',async r=>{
  const p=new URL(r.request().url()).pathname, j=v=>r.fulfill({json:v});
  if(r.request().method()==='POST')posts.push(p);
  if(p.endsWith('/room'))return j({funded:true,credited:0,remaining:25,unitSats:1900});
  if(p.endsWith('/session'))return j({});
  if(p.endsWith('/room-claim'))return j({holdUntil:Date.now()+900000});
  if(p.endsWith('/room-photo')){const x=r.request().postDataJSON();assert(x.jpeg&&x.aiConsent&&x.accuracy===4);return j({credited:true,earnedSats:1900})}
  if(p.endsWith('/dashboard'))return auth?j({
   summary:{goal:250,funded:250,participantCount:85,placementsRemaining:248,submitted:2,counts:{checking:0,review:0,pass:0,approved:2,rejected:0},autoApprove:true,creditedSats:3800,withdrawnSats:1900,fullyWithdrawn:1,partlyWithdrawn:0,unitSats:1900,canFundRoom:true},
   activity:{page:1,pageSize:30,filter:'all',total:2,rows:[{id:tid,status:'approved',approvalSource:'automatic',uploaded:Date.now()},{id:pid,status:'approved',uploaded:Date.now()}]},
   posters:[{id:tid,lat:10.5,lng:-66.9,sats:1900,withdrawnSats:1900,status:'paid'},{id:pid,lat:9.5,lng:-69.5,sats:1900,withdrawnSats:0,status:'credited'}]
  }):r.fulfill({status:403,json:{error:'Private dashboard.'}});
  return r.fulfill({status:404,json:{error:'Missing fixture'}})
 });
 await page.goto(origin+'/#room-screen');await page.getByText('25 available · 0 of 25 credited').waitFor();
 await page.addScriptTag({url:origin+'/vendor/jsqr/jsQR.js'});const decoded=await page.evaluate(()=>{const c=document.querySelector('.room-qr');return jsQR(c.getContext('2d').getImageData(0,0,c.width,c.height).data,c.width,c.height).data});assert.equal(decoded,origin+'/#room');assert.deepEqual(posts,[]);
 await page.goto(decoded);await page.getByText('When your phone asks for your location, tap Allow.').waitFor();await page.getByRole('button',{name:'Cambiar a español'}).click();await page.getByText('Cuando tu teléfono te pida acceso a tu ubicación, toca Permitir.').waitFor();await page.getByRole('button',{name:'Switch to English'}).click();assert.deepEqual(posts,[]);
 await page.getByRole('button',{name:'Open camera'}).click();await page.getByRole('button',{name:'Take photo'}).waitFor();await page.waitForFunction(()=>document.querySelector('video')?.videoWidth>0);await page.getByRole('button',{name:'Take photo'}).click();await page.getByRole('button',{name:'Send photo for review'}).click();await page.getByText('1900 sats are available in Earnings.').waitFor();assert.equal(posts.filter(p=>p.endsWith('/room-photo')).length,1);
 await page.goto(origin+'/#poster-dashboard');await page.getByText('AI auto-approval on',{exact:true}).waitFor();assert.equal(await page.locator('.campaign-metric').filter({hasText:'Participants'}).locator('strong').textContent(),'85');assert.equal(await page.locator('.campaign-activity li').count(),2);await page.getByRole('button',{name:'Map',exact:true}).click();await page.locator('.campaign-atlas canvas#map').waitFor();assert.deepEqual((await page.locator('.campaign-atlas #totals dd').allTextContents()).slice(0,3),['2','1','1']);
 if(process.env.REHEARSAL_SCREEN&&name==='chromium'){await page.setViewportSize({width:1060,height:850});await page.evaluate(()=>{const cue=document.createElement('p');cue.textContent='LOCAL REHEARSAL · SAMPLE DATA';document.querySelector('main').prepend(cue)});await page.screenshot({path:process.env.REHEARSAL_SCREEN})}
 auth=false;await page.reload();await page.getByText('Private dashboard.').waitFor();assert.equal(await page.locator('.campaign-atlas canvas,.campaign-activity li').count(),0);assert.deepEqual(errors,[]);console.log(name+' passed room QR, bilingual permission guidance, capture, receipt, list, map, and requester-only dashboard checks.')
 }finally{await b.close()}}
 }finally{server.closeAllConnections();server.close()}})().catch(e=>{console.error(e);process.exit(1)})
