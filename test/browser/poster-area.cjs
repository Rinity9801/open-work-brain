// Local-only check of the real posting form. No remote sessions, payments or GPS.
const {chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const dir=path.resolve(__dirname,'../../public'),types={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json'}
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,'http://localhost').pathname
 if(p.startsWith('/api/')){res.setHeader('content-type','application/json');if(req.method!=='GET'){res.statusCode=405;return res.end('{"error":"Read-only local preview."}')}return res.end(JSON.stringify(p==='/api/market'?{paidOpen:false,tasks:[],mine:[]}:{signedIn:false}))}
 const f=path.resolve(dir,'.'+(p==='/'?'/market.html':p))
 if(!f.startsWith(dir+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.statusCode=404;return res.end()}
 res.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res)
})
async function run(){
 await new Promise(ok=>server.listen(Number(process.env.POSTER_PREVIEW_PORT)||0,'127.0.0.1',ok))
 const origin='http://127.0.0.1:'+server.address().port
 if(process.env.POSTER_PREVIEW_PORT){console.log(origin+'/#post/poster');return}
 try{for(const [name,engine,width,height] of [['desktop',chromium,1280,900],['phone',webkit,390,844]]){
  const browser=await engine.launch({headless:true,executablePath:process.env[engine===webkit?'WEBKIT_BIN':'CHROMIUM_BIN']})
  try{
   const page=await browser.newPage({viewport:{width,height},isMobile:name==='phone',reducedMotion:'reduce'}),errors=[]
   let sent,external=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(new URL(r.url()).origin!==origin)external.push(r.url())})
   await page.route('**/api/session',r=>r.fulfill({json:{}}))
   await page.route('**/api/market',r=>{if(r.request().method()==='POST'){sent=r.request().postDataJSON();return r.fulfill({json:{id:'11111111-1111-4111-8111-111111111111'}})}return r.fulfill({json:{paidOpen:true,mine:[],tasks:[]}})})
   await page.goto(origin+'/#post/poster')
   const area=page.getByRole('group',{name:'Allowed area',exact:true}),caracas=area.getByRole('radio',{name:'Throughout Caracas'}),country=area.getByRole('radio',{name:'All of Venezuela'}),zones=area.getByRole('radio',{name:'Specific areas on the map'})
   assert.equal(await area.getByRole('radio').count(),3);assert(await caracas.isChecked())
   await caracas.focus();await page.keyboard.press('ArrowDown');assert(await country.isChecked());assert(await country.evaluate(e=>e===document.activeElement));await page.getByText('Venezuela',{exact:true}).waitFor()
   await zones.check();await page.getByRole('button',{name:'Add at centre'}).click();await page.reload();assert(await zones.isChecked());await page.getByRole('button',{name:'Remove last area'}).waitFor()
   await country.check();await page.reload();assert(await country.isChecked());assert.equal(await page.getByRole('button',{name:'Add at centre'}).count(),0)
   await page.getByLabel('Requester display name').fill('Demo requester');await page.getByLabel('Task title').fill('Neighborhood concert posters');await page.getByLabel('Link to your poster').fill('https://example.invalid/poster.pdf');await page.getByLabel('Reward in sats').fill('500')
   for(const lang of ['en','es']){
    if(lang==='es')await page.getByRole('button',{name:'Cambiar a español'}).click()
    const group=page.getByRole('group',{name:lang==='en'?'Allowed area':'Zona permitida',exact:true})
    assert(await group.getByRole('radio',{name:lang==='en'?'All of Venezuela':'Toda Venezuela'}).isChecked())
    for(const r of await group.getByRole('radio').all()){const box=await r.locator('..').boundingBox();assert(box.height>=44&&box.x>=0&&box.x+box.width<=width+1)}
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await group.evaluate(e=>window.scrollTo(0,window.scrollY+e.getBoundingClientRect().top-42));await page.locator('.poster-map svg path').first().waitFor({state:'attached'})
    if(process.env.SCREENSHOT_DIR){fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,name+'-'+lang+'.png')})}
   }
   await page.getByRole('button',{name:'Switch to English'}).click();await page.getByRole('button',{name:'Continue to payment'}).click();await page.waitForURL(/#pay/);assert.deepEqual(sent.poster,{requester:'Demo requester',count:5,city:'venezuela',areas:[]})
   await page.goto(origin+'/#post/custom');const opt=page.getByLabel('Require a separate on-site photo');await opt.check();assert(await caracas.isChecked());await country.check();await opt.uncheck();assert.equal(await area.count(),0)
   await page.goto(origin+'/#leo-caracas');assert.equal(await area.count(),0);await page.getByText('Abre el enlace privado del solicitante',{exact:false}).waitFor()
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('PASS',name,'three bilingual choices, keyboard, saved draft, map editability, nationwide request, separate custom and Leo flows')
  }finally{await browser.close()}
 }}finally{server.closeAllConnections();server.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
