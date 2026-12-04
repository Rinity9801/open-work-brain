// All browser requests go to an isolated HTTPS fixture. Exercise the deployed routes,
// real Worker, migrations and signatures. No live keys, AI, invoices, relays or jobs.
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {readFileSync,readdirSync,existsSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {createServer} from 'node:https'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {resolve,extname} from 'node:path'
import {schnorr} from '@noble/curves/secp256k1.js'
import {bech32} from '@scure/base'
import front from '../front/entry.js'
import worker from '../src/worker.js'
const pw=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const root=fileURLToPath(new URL('../',import.meta.url)),pub=resolve(root,'public')
const virtual='https://brain.openwork.works'
const temp=mkdtempSync(resolve(tmpdir(),'openwork-fixture-')),key=resolve(temp,'localhost.key'),cert=resolve(temp,'localhost.crt')
process.on('exit',()=>rmSync(temp,{force:true,recursive:true}))
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-subj','/CN=localhost','-days','1'],{stdio:'ignore'})
// Optional private, exact PPST images exercise the hosted display without committing publisher material.
const coverDir=process.env.PLANNER_PPST_FIXTURES;
const ppst={'wlc-2023-es':'camino-es.jpg','wlc-after-liberation-en':'after-en.jpg'}
const dir=process.env.PLANNER_SCREENSHOTS;if(dir)mkdirSync(dir,{recursive:true})
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.json':'application/json','.mp4':'video/mp4'}
function fixture(reviewer){
 const sql=new DatabaseSync(':memory:');for(const f of readdirSync(resolve(root,'migrations')).filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync(resolve(root,'migrations',f),'utf8'))
 const DB={prepare(query){const s=sql.prepare(query);function bind(...v){v=v.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x);return {bind,all:()=>({results:s.all(...v)}),first:k=>{const r=s.get(...v);return k?r?.[k]??null:r||null},run:()=>({meta:{changes:s.run(...v).changes}})}}return bind()},batch(q){sql.exec('BEGIN');try{const rows=q.map(x=>x.run());sql.exec('COMMIT');return rows}catch(e){sql.exec('ROLLBACK');throw e}}}
 const env={DB,PLANNER_ENABLED:'1',PLANNER_GUIDE_CATALOG:'1',LIVE_PAYMENTS:'off',WORLD_MAP_REVIEWER_NPUB:bech32.encode('npub',bech32.toWords(schnorr.getPublicKey(reviewer))),AI:{run:async()=>{throw Error('Fixture model is offline')}},ASSETS:{fetch(r){
  const p=new URL(r.url).pathname,asset=resolve(pub,'.'+(p==='/'?'/index.html':p.match(/\.[a-z0-9]+$/i)?p:p+'.html'))
  if(!asset.startsWith(pub+'/')||!existsSync(asset))return new Response('Missing fixture asset',{status:404})
  return new Response(readFileSync(asset),{headers:{'content-type':mime[extname(asset)]||'application/octet-stream'}})
 }}}
 if(coverDir){
  env.PLANNER_PPST_COVERS='1';env.IMPRESSION_VIDEOS={get(key){
   const file=Object.values(ppst).find(x=>'planner/ppst/'+x===key)
   return file?{body:readFileSync(resolve(coverDir,file))}:null
  }}
 }
 return {sql,app:{OPEN_FOR_WORK:'yes',BRAIN:{fetch:r=>worker.fetch(r,env,{waitUntil(){}})}}}
}
const kind=process.env.PLANNER_ENGINES?process.env.PLANNER_ENGINES.split(','):['chromium','webkit']
for(const engine of kind){
 const mobile=engine==='webkit',width=mobile?390:1280,sk=schnorr.utils.randomSecretKey(),{app,sql}=fixture(sk)
 const browser=await pw[engine].launch({headless:true,...(engine==='chromium'?{channel:'chrome'}:{})})
 const errors=[],foreign=[],writes=[];let site
 const server=createServer({key:readFileSync(key),cert:readFileSync(cert)},async(req,res)=>{
  try{
   const u=new URL(req.url,site),h=new Headers(req.headers);if(h.get('origin')===site)h.set('origin',virtual)
   if(req.method==='POST')writes.push(u.pathname)
   const body=[];for await(const piece of req)body.push(piece)
   const resp=await front.fetch(new Request(virtual+u.pathname+u.search,{method:req.method,headers:h,body:body.length?Buffer.concat(body):undefined}),app)
   res.writeHead(resp.status,Object.fromEntries(resp.headers));res.end(Buffer.from(await resp.arrayBuffer()))
  }catch(e){errors.push(e.message);res.writeHead(500);res.end('Fixture error')}
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));site='https://127.0.0.1:'+server.address().port
 async function context(secret,locale){
  const c=await browser.newContext({ignoreHTTPSErrors:true,locale,viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce',serviceWorkers:'block'})
  await c.exposeBinding('fixtureSign',(_source,event)=>{
   const pk=Buffer.from(schnorr.getPublicKey(secret)).toString('hex')
   const id=createHash('sha256').update(JSON.stringify([0,pk,event.created_at,event.kind,event.tags,event.content])).digest('hex')
   return {...event,pubkey:pk,id,sig:Buffer.from(schnorr.sign(Buffer.from(id,'hex'),secret)).toString('hex')}
  })
  await c.addInitScript(()=>{window.nostr={signEvent:e=>window.fixtureSign(e)}})
  await c.route('**/*',async route=>{
   const rq=route.request(),u=new URL(rq.url())
   if(u.origin!==site){foreign.push(rq.url());return route.abort()}
   return route.continue()
  })
  c.on('page',page=>{page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000)})
  return c
 }
 const base=await context(sk,mobile?'es-VE':'en-US'),page=await base.newPage(),A=(act,id)=>page.locator('[data-action="'+act+'"]'+(id?'[data-id="'+id+'"]':''))
 const lang=(en,es)=>mobile?es:en,menu=()=>page.getByRole('menu'),trigger=()=>page.getByRole('button',{name:lang('Add','Añadir'),exact:true})
 async function shot(name){assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page overflow '+name);if(dir)await page.screenshot({path:resolve(dir,engine+'-'+width+'-'+name+'.png'),animations:'disabled'})}
 async function send(target,suffix){
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith(suffix)),target.click()])
  const data=await r.json();assert(r.ok(),suffix+' '+JSON.stringify(data).slice(0,280));await page.waitForFunction(()=>document.querySelector('main')?.getAttribute('aria-busy')!=='true');return [data,r.request().postDataJSON()]
 }
 async function checkMenu(){
  const btn=trigger();await btn.click();assert.deepEqual(await menu().getByRole('menuitem').allTextContents(),[lang('Add a Task','Añadir una tarea'),lang('Plan a Campaign','Planificar una campaña')])
  assert((await btn.boundingBox()).height>=44&&(await btn.boundingBox()).width>=44);assert.equal(await btn.innerText(),'')
  assert(await page.evaluate(()=>document.activeElement===document.querySelector('[role=menuitem]')))
  await page.keyboard.press('ArrowDown');assert(await page.evaluate(()=>document.activeElement===document.querySelectorAll('[role=menuitem]')[1]))
  await page.keyboard.press('Escape');assert.equal(await btn.getAttribute('aria-expanded'),'false');assert(await btn.evaluate(n=>n===document.activeElement))
  await btn.click();await page.locator('header .brand').click({trial:true});await page.locator('body').dispatchEvent('pointerdown')
  assert.equal(await btn.getAttribute('aria-expanded'),'false')
 }
 try{
  await page.goto(site+'/#home');await checkMenu();await trigger().click();await shot('add-menu');await menu().getByRole('menuitem').first().click();await page.waitForURL('**/#post')
  const source=page.locator('main a[href="/planner#brief"]');await source.waitFor()
  await page.locator('#language-switch').click();await page.locator('#language-switch').click();await source.click()
  await page.locator('a[href="/league?from=planner-brief#signin"]').waitFor()
  assert.deepEqual(writes,[]);assert.equal(await page.locator('#guide-shelf').count(),0);await shot('guest')
  await page.locator('a[href="/league?from=planner-brief#signin"]').click();await page.locator('#guide-shelf').waitFor()
  assert.equal(new URL(page.url()).hash,'#brief');assert.deepEqual(await page.locator('[name=guideId]').evaluateAll(n=>n.map(x=>x.value)),Object.keys(ppst))
  const art=page.locator('#guide-shelf img');assert.equal(await art.count(),coverDir?2:0);assert.equal(await page.locator('#guide-shelf .guide-cover svg').count(),2)
  // PPST resources that are not handbooks are links under the shelf
  const resources=page.locator('#guide-shelf .ppst-resources a')
  assert.deepEqual(await resources.evaluateAll(n=>n.map(a=>a.href)),['https://liberator.global/','https://hesperides.edu.es/estudios/curso-universitario-en-la-liberacion-de-presos-politicos-es/','https://www.ppst.app/'+lang('en','es')])
  assert(await resources.evaluateAll(n=>n.every(a=>a.target==='_blank'&&/noopener/.test(a.rel))))
  assert.match(await page.locator('#ppst-resources-title').innerText(),lang(/PPST resources/i,/Recursos del PPST/i))
  if(coverDir){
   for(const [id,file] of Object.entries(ppst)){
    const img=page.locator('label').filter({has:page.locator('[name=guideId][value="'+id+'"]')}).locator('img')
    assert.equal(await img.getAttribute('src'),'/api/planner/guides/'+id+'/cover')
    assert.deepEqual(await img.evaluate(async n=>{await n.decode();return [n.naturalWidth,n.naturalHeight]}),[560,794])
    const actual=await base.request.get(site+await img.getAttribute('src'));assert.equal(actual.status(),200);assert.deepEqual(await actual.body(),readFileSync(resolve(coverDir,file)))
   }
  }
  await shot('guide-shelf')
  if(mobile){await page.setViewportSize({width:320,height:740});await shot('320-guide-shelf');await page.setViewportSize({width,height:844})}
  const f=page.locator('#brief'),ids=await f.locator('[name=guideId]').evaluateAll(nodes=>nodes.map(n=>n.value))
  for(const id of ids){
   await f.locator('input[value="'+id+'"]').check()
   assert.equal(await f.locator('[name=guideId]:checked').inputValue(),id);assert((await page.locator('#guide-note').innerText()).length>18)
   const link=page.locator('#guide-note a'),file=ppst[id]
   if(file){
    assert.equal(await link.getAttribute('href'),'https://www.ppst.app/recursos/'+file);assert.match(await link.getAttribute('rel'),/noreferrer/)
    assert.equal(await link.innerText(),lang('View the cover at PPST','Ver la portada en PPST'))
    await A('language').click();assert.equal(await f.locator('[name=guideId]:checked').inputValue(),id)
    assert.equal(await link.getAttribute('href'),'https://www.ppst.app/recursos/'+file);await A('language').click()
   }else assert.equal(await link.count(),0)
  }
  if(coverDir){
   const id=Object.keys(ppst)[0],endpoint='/api/planner/guides/'+id+'/cover'
   // Give the failure its own URL so the browser cannot reuse the decoded success image.
   const cover=page.locator('label').filter({has:page.locator('[name=guideId][value="'+id+'"]')}).locator('.guide-cover')
   await page.route('**'+endpoint+'?missing',r=>r.fulfill({status:404,body:'Missing'}))
   await cover.locator('img').evaluate(n=>{n.src+='?missing'})
   await cover.locator('img[hidden]').waitFor({state:'attached'});assert(await cover.locator('svg').isVisible())
   await page.unroute('**'+endpoint+'?missing')
  }
  assert.equal(await f.locator('[name=budgetSats]').count(),1);assert.equal(await f.locator('[name=feeReserveSats]').count(),0)
  assert.match(await f.innerText(),/Cloudflare/);assert.match(await f.innerText(),/PDF/);assert(!(await f.locator('[name=hostedPlanning]').isChecked()))
  const goal=lang('Design and place 3 posters for our local book club.','Diseñar y colocar 3 carteles para nuestro club de lectura.')
  // Posters are planned from Camino hacia la libertad, the shelf's poster handbook
  await f.locator('input[value="wlc-2023-es"]').check()
  await f.locator('[name=goal]').fill(goal);await f.locator('[name=budgetSats]').fill('20000')
  const [d,create]=await send(f.locator('[type=submit]'),'/campaigns');assert(!create.hostedPlanning);assert(d.plan.tasks.length>=2);assert(d.economics.fits);assert.deepEqual(d.handoffs,[])
  await shot('proposal');await page.locator('#plan-revision summary').click()
  const revise=page.locator('#propose');assert.match(await revise.innerText(),/Cloudflare/);assert.match(await revise.innerText(),/PDF/)
  await revise.locator('[name=instruction]').fill(lang('Make it 2 placements.','Limita a 2 colocaciones.'));await revise.locator('[name=hostedPlanning]').check()
  const [proposal,edit]=await send(revise.locator('[type=submit]'),'/propose');assert.equal(edit.hostedPlanning,true);assert(proposal.changes.length);await send(A('apply'),'/apply')
  const [approved]=await send(A('approve'),'/approve');assert(approved.plan.approved);assert.deepEqual(approved.handoffs,[]);assert.equal(sql.prepare('select count(*) as n from market_tasks').get().n,0)
  await A('nav','needs').click();await page.locator('h1').filter({hasText:lang('Needs you','Pendientes')}).waitFor();await A('nav','materials').click();await page.locator('#asset').waitFor()
  await page.locator('.back-board').click();await page.waitForURL('**/#post');await checkMenu()
  for(const route of ['/league#you','/league#league','/dashboard','/#admin']){await page.goto(site+route);await checkMenu();if(route==='/#admin')await shot('jobs-admin')}
  await page.goto(site+'/planner');await page.locator('.budget-overview').waitFor()
  const other=await context(schnorr.utils.randomSecretKey(),'en-US'),p=await other.newPage();await p.goto(site+'/planner');await p.getByRole('link',{name:'Sign in with Nostr'}).click();await p.getByRole('heading',{name:'Saved campaigns'}).waitFor()
  assert.equal(await p.locator('[data-action=open]').count(),0);assert.equal(await p.evaluate(async id=>(await fetch('/api/planner/campaigns/'+id)).status,d.id),404);await other.close()
  const same=await context(sk,'en-US'),s=await same.newPage();await s.goto(site+'/planner');await s.getByRole('link',{name:'Sign in with Nostr'}).click();await s.locator('[data-action=open]').first().click();await s.locator('.budget-overview').waitFor();assert.match(await s.locator('main').innerText(),/Approved privately/);await same.close()
  if(mobile){await page.setViewportSize({width:320,height:740});await page.goto(site+'/#post');await trigger().click();await shot('320-menu')}
  assert.deepEqual(errors,[]);assert.deepEqual(foreign,[]);assert(!writes.some(p=>/invoice|publish|handoff|wallet|deposit/.test(p)))
  console.log(engine,width,'PASS. Two-item header on board/account/league/map/jobs admin; real signed return; two PPST jackets and links; template generation; consented revision; one-click private approval; no public jobs; cross-account denial; same-key fresh session; no external requests or page errors.')
 }catch(e){if(dir){await page.screenshot({path:resolve(dir,engine+'-failure.png')});console.log((await page.locator('body').innerText()).slice(0,1400),'\nREQUESTS',writes,'ERRORS',errors)}throw e}
 finally{await browser.close();await new Promise(ok=>server.close(ok));sql.close()}
}
