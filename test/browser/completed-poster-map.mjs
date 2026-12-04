// Browser UI + real Worker and database migrations over a temporary loopback HTTPS server.
// PLAYWRIGHT_CORE, CHROMIUM_BIN, WEBKIT_BIN, MAP_ENGINES and MAP_SHOTS are optional.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {createServer} from 'node:https'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {schnorr} from '@noble/curves/secp256k1.js'
import {bech32} from '@scure/base'
import worker from '../../src/worker.js'
import {activateWalletLimit,campaignCheckout,campaignCredit} from '../../src/campaign-pay.js'
import {Fake} from '../helpers/cashu.mjs'
import {dbFixture,exchange} from '../helpers/campaign-ledger.mjs'

// The simulated mint supplies its own transport. Reject any accidental external Worker request.
globalThis.fetch=async()=>{throw new Error('Outbound network disabled in the map fixture')}
const pw=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const assets=fileURLToPath(new URL('../../public/',import.meta.url))
const mime={js:'text/javascript',html:'text/html',css:'text/css',json:'application/json',svg:'image/svg+xml',png:'image/png'}
const makeKey=()=>schnorr.utils.randomSecretKey()
const keys={leo:makeKey(),world:makeKey(),ordinary:makeKey()}
const npub=key=>bech32.encode('npub',bech32.toWords(schnorr.getPublicKey(key)))
function sign(e,key){
 const pubkey=Buffer.from(schnorr.getPublicKey(key)).toString('hex')
 const id=createHash('sha256').update(JSON.stringify([0,pubkey,e.created_at,e.kind,e.tags,e.content])).digest('hex')
 return {...e,pubkey,id,sig:Buffer.from(schnorr.sign(Buffer.from(id,'hex'),key)).toString('hex')}
}

async function fixture(){
 const mint=new Fake(),{db,d}=await dbFixture(mint)
 const env={DB:db,WALLET_KEY:'f3'.repeat(32),CAMPAIGN_ENABLED:'1',LIVE_PAYMENTS:'off',
  CARACAS_REVIEWER_NPUB:npub(keys.leo),WORLD_MAP_REVIEWER_NPUB:npub(keys.world)}
 const options={now:()=>mint.now,fetcher:exchange(mint.now),walletFactory:()=>mint}
 await activateWalletLimit(env,options)
 await campaignCheckout(env,{...options,create:true})
 mint.quotes.get('q1').state='PAID'
 assert.equal((await campaignCheckout(env,options)).status,'funded')
 const insert=d.prepare('INSERT INTO caracas_captures(id,worker,state,lat,lng,taken,uploaded,digest,ai_consent) VALUES(?,?,?,?,?,1,1,?,1)')
 for(const [id,who,lat,lng,state] of [['one','a',10.48123,-66.91123,'approved'],['two','b',8.12123,-63.54123,'approved'],['wait','a',10.23,-69.25,'review']]){
  insert.run(id,who,state,lat,lng,id)
  if(state==='approved')campaignCredit(db,id).run()
 }
 // The test ledger requires reserved inputs for a settled reward, including a zero-fee one.
 d.exec("INSERT INTO wallet_payouts VALUES('local','a',1280,1280,2,0,NULL,'local','local','local','test','test',100,'new',1,1)")
 for(const amount of [1024,256])d.prepare("UPDATE wallet_proofs SET state='reserved',payout='local' WHERE y=(SELECT y FROM wallet_proofs WHERE amount=? AND state='unspent' LIMIT 1)").run(amount)
 d.exec("UPDATE wallet_payouts SET state='reserved' WHERE id='local';UPDATE wallet_payouts SET state='pending' WHERE id='local';UPDATE wallet_payouts SET state='paid',change=0 WHERE id='local'")
 // A worldwide completion unrelated to this campaign must never reach the scoped map.
 d.prepare("INSERT INTO submissions(id,worker,mission,amount,stamp,body,hash) SELECT 'unrelated','b',id,reward,1,?,'unrelated' FROM missions WHERE id='place'").run(JSON.stringify({position:{lat:51.5,lng:-0.12}}))
 d.exec("UPDATE submissions SET state='accepted' WHERE id='unrelated'")
 // The ledger helper returns a sqlite run result. Production D1 wraps it in meta.
 env.DB={...db,prepare(sql){const q=db.prepare(sql)
  function wrap(query){return {...query,bind:(...v)=>wrap(query.bind(...v)),run:()=>({meta:query.run()})}}
  return wrap(q)
 }}
 return {env,d}
}

// An actual HTTPS response exercises the Worker’s HttpOnly, Secure, SameSite cookie in both engines.
async function serve(env){
 const dir=await fs.mkdtemp(path.join(tmpdir(),'ow-map-https-')),key=path.join(dir,'key.pem'),cert=path.join(dir,'cert.pem')
 let origin
 async function handle(req,res){
  const url=new URL(req.url,origin),p=url.pathname
  if(p.startsWith('/api/')){
   const chunks=[];for await(const b of req)chunks.push(b)
   const method=req.method
   if(method!=='GET')assert(['POST /api/session','POST /api/nostr/challenge','POST /api/nostr/login'].includes(method+' '+p),'unexpected write '+method+' '+p)
   const response=await worker.fetch(new Request(url,{method,headers:{...req.headers,'x-ow-work-enabled':'yes'},body:chunks.length?Buffer.concat(chunks):undefined}),env)
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return
  }
  const name=({'/':'market.html','/league':'index.html','/dashboard':'dashboard.html'})[p]??p.slice(1),file=path.resolve(assets,name)
  assert(file.startsWith(assets))
  if(p==='/favicon.ico'){res.writeHead(204);res.end();return}
  const body=await fs.readFile(file);res.writeHead(200,{'content-type':mime[path.extname(name).slice(1)]||'application/octet-stream'});res.end(body)
 }
 try{
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'})
  const server=createServer({key:await fs.readFile(key),cert:await fs.readFile(cert)},(req,res)=>{handle(req,res).catch(e=>{res.writeHead(500);res.end(e.message)})})
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
  origin='https://127.0.0.1:'+server.address().port
  return {origin,close:()=>{server.closeAllConnections();return new Promise(ok=>server.close(ok))}}
 }finally{await fs.rm(dir,{recursive:true,force:true})}
}

const mapUrl='/#poster-map',endpoint='/api/caracas/completed-map'
const profiles={webkit:{device:'iPhone 13',locale:'es-VE',label:'Mapa de afiches completados'},chromium:{device:'Pixel 7',locale:'en-US',label:'Completed poster map'}}
async function testRole(browser,engine,role,origin,{deep=false}={}){
 const {device,locale,label}=profiles[engine],ctx=await browser.newContext({...pw.devices[device],locale,ignoreHTTPSErrors:true,reducedMotion:'reduce',serviceWorkers:'block'})
 try{
  const seen=[],errors=[],signatures=[]
  await ctx.exposeBinding('fixtureSign',(_source,event)=>{signatures.push(event);return sign(event,keys[role])})
  await ctx.addInitScript(()=>{window.nostr={signEvent:e=>window.fixtureSign(e)}})
  await ctx.route('**/*',async r=>{
   if(new URL(r.request().url()).origin!==origin){errors.push('Unexpected external request');return r.abort()}
   return r.continue()
  })
  const page=await ctx.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{const p=new URL(r.url()).pathname;if(p.startsWith('/api/'))seen.push({p,status:r.status(),response:r})})
  const link=page.locator('a[href="/#poster-map"]'),worldLink=page.locator('.profile-links a[href="/dashboard"]'),jobs=page.locator('.profile-links a[href="/#admin"]')
  const paid=page.locator('.poster-paid'),credited=page.locator('.poster-credited')
  const profile=()=>page.goto(origin+'/league#you')
  const latestMap=()=>seen.filter(row=>row.p===endpoint).at(-1)
  const checkWidth=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page overflows the viewport')
  async function shot(name){
   if(process.env.MAP_SHOTS){await fs.mkdir(process.env.MAP_SHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.MAP_SHOTS,engine+'-'+name+'.png'),animations:'disabled'})}
  }
  const waitMap=async(s)=>{const response=page.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&s.includes(r.status()));await page.goto(origin+mapUrl);await response}
  if(deep){await waitMap([401]);assert.equal(await paid.count()+await credited.count(),0);await page.locator('main a[href*="#signin"]').click()}
  else{await profile();await page.getByRole('button',{name:/Nostr/i}).click()}
  await page.waitForURL(deep?'**/#poster-map':'**/league#you')
  if(deep){await paid.waitFor();assert.equal(signatures.length,1);assert.equal(latestMap().status,200);assert.deepEqual(errors,[]);console.log(engine,role,'guest sign-in returns to map PASS');return}
  await page.locator('#earnings').waitFor()
  assert.equal(signatures.length,1,'normal profile sign-in must suffice')
  assert.equal(await worldLink.count(),role==='world'?1:0);assert.equal(await jobs.count(),role==='world'?1:0)
  assert.equal(await link.count(),role==='leo'?1:0)
  assert(!seen.some(r=>r.status>=500),'unexpected server error during sign-in')
  if(role==='leo'){
   assert.equal(await link.innerText(),label)
   const rect=await link.boundingBox();assert(rect&&rect.y>=0&&rect.y+rect.height<=page.viewportSize().height&&rect.height>=44,'map link should be visible at a finger-friendly size')
   await checkWidth();await shot('leo-profile')
   await link.click();await page.waitForURL('**/#poster-map');await paid.waitFor();await credited.waitFor()
   assert.equal(await paid.count(),1);assert.equal(await credited.count(),1)
   assert.deepEqual((await latestMap().response.json()).posters.map(p=>[p.lat,p.lng,p.status]).sort(),[[10.5,-66.9,'paid'],[8.1,-63.5,'credited']].sort())
   assert(!seen.some(r=>r.p==='/api/task-map'||r.p==='/api/admin/jobs'||r.p==='/api/caracas/dashboard'))
   assert.equal(signatures.length,1,'opening the map must not prompt again')
   const bounds=await page.locator('.poster-map').boundingBox();assert(bounds&&bounds.width>250&&bounds.height>200)
   await checkWidth();await shot('leo-map')
   await page.locator('main a[href="/league#you"]').click();await link.waitFor()
   await page.locator('#language-switch').click()
   assert.equal(await link.innerText(),profiles[engine==='webkit'?'chromium':'webkit'].label)
  }else if(role==='ordinary'){
   await waitMap([403]);await page.locator('main a').first().waitFor()
   assert.equal(await paid.count()+await credited.count(),0);assert.equal('posters' in await latestMap().response.json(),false)
   await shot('ordinary-denied')
  }else{
   await worldLink.click();await page.locator('#sign[data-ready="1"]').waitFor();assert.equal(await page.locator('#totals dd').nth(1).innerText(),'3')
   await checkWidth()
   assert(seen.some(r=>r.p==='/api/task-map'&&r.status===200))
   await waitMap([403]);assert.equal('posters' in await latestMap().response.json(),false)
  }
  assert.deepEqual(errors,[])
  console.log(engine,role,deep?'deep link':'profile','PASS')
 }finally{await ctx.close()}
}

const {env,d}=await fixture(),server=await serve(env)
try{
 for(const engine of (process.env.MAP_ENGINES||'webkit,chromium').split(',')){
  const browser=await pw[engine].launch({headless:true,executablePath:process.env[engine.toUpperCase()+'_BIN']})
  try{for(const role of ['ordinary','world','leo'])await testRole(browser,engine,role,server.origin);await testRole(browser,engine,'leo',server.origin,{deep:true})}finally{await browser.close()}
 }
}finally{await server.close();d.close()}
