// Read-only on production. In fixture mode, every API response is local.
const {chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path')
const live=process.argv.includes('--live'),pub=path.resolve(__dirname,'../../public')
const es='Coloca un afiche por la libertad de los presos políticos',en='Put up a poster calling for the release of political prisoners'
;(async()=>{
 const server=live?null:http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost'),f=path.resolve(pub,'.'+(url.pathname==='/'?'/market.html':url.pathname))
  if(url.pathname==='/join/venezuela'){res.writeHead(302,{location:'/#caracas-posters'});return res.end()}
  if(url.pathname.startsWith('/api/')){res.setHeader('content-type','application/json');return res.end(JSON.stringify(url.pathname==='/api/caracas'?{state:'published',title:es,city:'venezuela',count:150,approved:0,fundedCount:50,placementsRemaining:50,seatsRemaining:50,unitSats:1900,areas:[]}:{tasks:[],paidOpen:true}))}
  if(!f.startsWith(pub+'/')||!fs.existsSync(f)){res.statusCode=404;return res.end()}
  res.setHeader('content-type',({'.js':'application/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.jpg':'image/jpeg'})[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res)
 })
 if(server)await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 const base=live?'https://brain.openwork.works':'http://127.0.0.1:'+server.address().port
 try{for(const [name,engine] of Object.entries({chromium,webkit})){
  const browser=await engine.launch({executablePath:process.env[name.toUpperCase()+'_BIN']})
  try{
   const p=await browser.newPage({locale:'es-VE',isMobile:true,viewport:{width:375,height:700}}),writes=[],errors=[]
   p.on('pageerror',e=>errors.push(e.message));await p.route('**/api/**',r=>{if(r.request().method()!=='GET'){writes.push(r.request().method());return r.abort()}return r.continue()})
   await p.goto(base+'/join/venezuela');await p.getByRole('heading',{name:es,exact:true}).waitFor()
   assert.equal(await p.locator('a[href="#caracas-demo"]').count(),0);assert.equal(await p.getByRole('link',{name:'Descargar ejemplo (opcional)'}).getAttribute('href'),'/afiche-libertad.jpg');
   await p.getByText('Afiches financiados: 50. Aprobados: 0.',{exact:true}).waitFor()
   await p.getByText('Compartir invitación',{exact:true}).click()
   await p.getByRole('button',{name:'Switch to English'}).click()
   await p.getByRole('heading',{name:en,exact:true}).waitFor()
   await p.getByText('Funded posters: 50. Approved: 0.',{exact:true}).waitFor()
   assert.equal(await p.getByText('Download QR code').isVisible(),true)
   await p.reload();await p.getByRole('heading',{name:en,exact:true}).waitFor()
   await p.getByText('← Jobs',{exact:true}).click()
   await p.getByRole('heading',{name:en,exact:true}).waitFor()
   await p.getByRole('link',{name:'Post a Task',exact:true}).click()
   await p.getByRole('link',{name:/Create your own/}).click()
   await p.getByLabel('Task title',{exact:true}).fill('Keep my draft intact')
   await p.getByRole('button',{name:'Cambiar a español'}).click()
   assert.equal(await p.getByLabel('Título de la tarea',{exact:true}).inputValue(),'Keep my draft intact')
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[])
   console.log(name+': bilingual job card, invitation, title and funding, saved language, share panel and draft verified.')
  }finally{await browser.close()}
 }}finally{if(server){server.closeAllConnections();server.close()}}
})().catch(e=>{console.error(e.message);process.exitCode=1})
