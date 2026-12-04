// Used by completed-poster-map.mjs --guide-return. The existing HTTPS fixture runs
// the actual Worker, migrations and login. Only the external signer is simulated.
import assert from 'node:assert/strict'

export async function testLeagueGuideReturn({browser,device,origin,sign,primal,viaHeader=false}){
 const ctx=await browser.newContext({...device,locale:'en-US',ignoreHTTPSErrors:true,serviceWorkers:'block'})
 try{
  let signatures=0
  const errors=[],standings=[]
  await ctx.exposeBinding('signChallenge',(_,e)=>{assert.equal(e.kind,27235);signatures++;return sign(e)})
  if(!primal)await ctx.addInitScript(()=>{window.nostr={signEvent:e=>window.signChallenge(e)}})
  await ctx.route('**/*',route=>{
   const u=new URL(route.request().url())
   if(u.origin!==origin){errors.push('Unexpected network request');return route.abort()}
   if(primal&&u.pathname==='/vendor/primal/primal.js')
    return route.fulfill({contentType:'text/javascript',body:`export function connect(){return {uri:'nostrconnect://fixture?relay=wss%3A%2F%2Fexample.invalid',start:()=>new Promise(resolve=>{window.approvePrimal=()=>resolve({signEvent:e=>window.signChallenge(e),close:async()=>{}})})}}`})
   return route.continue()
  })
  const p=await ctx.newPage();p.setDefaultTimeout(8000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('response',r=>{const path=new URL(r.url()).pathname;if(['/api/league','/api/ranks'].includes(path))standings.push([path,r.status()])})
  await p.goto(origin+'/league#guide')
  const see=p.getByRole('link',{name:'See the league',exact:true})
  await see.click()
  await p.getByRole('heading',{name:'Sign in with Nostr'}).waitFor()
  assert.equal(new URL(p.url()).hash,'#league')
  assert.deepEqual(standings,[],'signed-out guide and gate must not request standings')
  assert.equal((await ctx.request.get(origin+'/api/league')).status(),401)
  assert.equal((await ctx.request.get(origin+'/api/ranks')).status(),401)

  const login=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/nostr/login')
  if(viaHeader)await p.locator('header a[href="/league?from=league#signin"]').click()
  else await p.getByRole('button',{name:'Sign in with Nostr'}).click()
  if(primal){
   await p.getByRole('link',{name:'Open Primal'}).waitFor()
   assert.match(await p.getByRole('link',{name:'Open Primal'}).getAttribute('href'),/^primalconnect:/)
   await p.evaluate(()=>window.approvePrimal())
  }
  assert.equal((await login).status(),200)
  await p.getByRole('group',{name:'Leaderboard'}).waitFor()
  assert.equal(new URL(p.url()).hash,'#league')
  assert.equal(await p.locator('#heading').textContent(),'League')
  assert.deepEqual(standings.sort(),[['/api/league',200],['/api/ranks',200]])
  await p.goto(origin+'/league#guide');await p.reload()
  await p.locator('header a[data-account][href="/league#you"]').waitFor()
  await see.click();await p.getByRole('group',{name:'Leaderboard'}).waitFor()
  assert.equal(signatures,1);assert.deepEqual(errors,[])
  console.log('PASS guide → signed-out League → signed League ('+(viaHeader?'header':'button')+', '+(primal?'Primal handoff':'extension signer')+') and signed-in guide header')
 }finally{await ctx.close()}
}
