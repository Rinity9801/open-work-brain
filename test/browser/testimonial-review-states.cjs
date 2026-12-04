// Local synthetic queue only. The phone-to-Worker flow is covered by the separate integration test.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path')
const pw=require(process.env.PLAYWRIGHT_CORE||'playwright-core'),base='http://127.0.0.1',assets=path.join(__dirname,'../../public')
async function run(name){
 const browser=await pw[name].launch(name==='chromium'?{channel:'chrome'}:{})
 const ctx=await browser.newContext({viewport:{width:320,height:690},locale:'es-VE',serviceWorkers:'block'})
 try{
  const page=await ctx.newPage(),errors=[],decisions=[]
  const first={id:'one',answer:'video:v1',at:Date.now(),canReview:true},own={...first,id:'two',canReview:false}
  let pending=[first,own],readStatus=503,behavior='uncertain',release
  const snapshot=()=>({reviewer:true,reward:1900,queue:pending})
  await ctx.route('**/*',async r=>{
   const {protocol,origin,pathname:p}=new URL(r.request().url())
   if(protocol==='blob:'&&origin===base)return r.continue()
   if(origin!==base)return r.abort()
   if(p==='/api/nostr/status')return r.fulfill({json:{signedIn:true,campaignMap:true}})
   if(p==='/api/impressions/review'){
    if(r.request().method()==='GET')return r.fulfill({status:readStatus,json:readStatus===200?snapshot():{error:'Unavailable'}})
    decisions.push(r.request().postDataJSON())
    if(behavior==='uncertain')return r.abort('failed')
    if(behavior==='stale'){pending=pending.filter(x=>x.id!==first.id);return r.fulfill({status:409,json:{error:'Already reviewed.'}})}
    if(behavior==='approve'){await new Promise(r=>release=r);pending=[];return r.fulfill({json:snapshot()})}
   }
   if(p.startsWith('/api/')){errors.push('Unexpected API '+p);return r.abort()}
   const file=path.join(assets,p==='/'?'market.html':p)
   const mime={html:'text/html',js:'application/javascript',css:'text/css'}[file.split('.').pop()]
   return r.fulfill({body:await fs.readFile(file),contentType:mime})
  })
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6000)
  await page.goto(base+'/#testimonial-reviews');await page.getByText('No se pudieron cargar los envíos pendientes.').waitFor()
  readStatus=200;await page.getByRole('button',{name:'Volver a intentar'}).click()
  await page.getByRole('heading',{name:'2 envíos por revisar'}).waitFor()
  assert.equal(await page.locator('main video').count(),2);assert.equal(await page.locator('main .tr-reward').innerText(),'1.900 sats al aprobar')
  assert(await page.getByText('No puedes revisar tu propio envío.').isVisible())
  const b=n=>page.getByRole('button',{name:n,exact:true}),approve=b('Aprobar y acreditar'),decline=b('Rechazar'),confirm=b('Confirmar rechazo')
  for(const control of [approve,decline,b('Actualizar')]){const box=await control.boundingBox();assert(box.width>=44&&box.height>=44)}
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await decline.click();await confirm.waitFor();await b('Cancelar').click();assert.equal(decisions.length,0)
  await approve.click();await page.getByText('No se pudo confirmar tu decisión.',{exact:false}).waitFor();await approve.waitFor();assert.equal(decisions.length,1)
  behavior='stale';await approve.click();await page.getByText('Este envío ya se revisó.').waitFor();await page.getByRole('heading',{name:'1 envío por revisar'}).waitFor()
  assert.equal(await approve.count(),0)
  pending=[first];behavior='approve';await b('Actualizar').click();await approve.click();assert(await approve.isDisabled());assert(await b('Actualizar').isDisabled())
  release();await page.getByText('Aprobado. La recompensa ya está en las Ganancias', {exact:false}).waitFor();await page.getByText('No quedan vídeos por revisar.', {exact:false}).waitFor()
  assert.equal(decisions.length,3);assert.deepEqual(decisions.at(-1),{id:'one',state:'accepted'})
  for(const status of [401,403]){readStatus=status;await page.reload();await page.getByRole('link',{name:status===401?'Iniciar sesión con Nostr':'Iniciar sesión con otra cuenta',exact:true}).last().waitFor();assert.equal(await page.locator('main video,main .tr-item').count(),0);assert.equal(await page.locator('main a[href*="from=testimonial-reviews"]').count(),1)}
  assert.deepEqual(errors,[]);console.log(name+': Spanish 320px queue, self-review blocked, cancelled decline, lost response, conflict, credit confirmation, privacy, empty state passed')
 }finally{await browser.close()}
}
(async()=>{for(const name of ['chromium','webkit'])await run(name)})().catch(e=>{console.error(e);process.exitCode=1})
