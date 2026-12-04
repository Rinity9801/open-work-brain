// Read-only UI check of the configured private bookshelf. Creates a private browser session.
// PLAYWRIGHT_CORE can point to the installed module. SHELF_SHOTS is optional.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
const {webkit,chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core'),base=new URL(process.env.PLANNER_TEST_URL||'http://127.0.0.1:59292')
assert(['127.0.0.1','localhost','[::1]'].includes(base.hostname))
const out=process.env.SHELF_SHOTS;if(out)await mkdir(out,{recursive:true})
for(const [engine,width] of [[webkit,320],[webkit,390],[chromium,1280]]){
 const browser=await engine.launch({...(engine===chromium?{channel:'chrome'}:{})})
 try{
  const page=await browser.newPage({viewport:{width,height:width<500?844:920},locale:'en-US',reducedMotion:'reduce'})
  const external=[],bad=[];page.on('request',r=>{if(new URL(r.url()).origin!==base.origin)external.push(r.url())});page.on('pageerror',e=>bad.push(e.message))
  await page.goto(base.origin+'/planner#brief');const shelf=page.locator('#guide-shelf');await shelf.waitFor()
  const ids=await shelf.locator('input[type=radio]').evaluateAll(nodes=>nodes.map(n=>n.value));assert.deepEqual(ids,['wlc-2023-es','wlc-after-liberation-en','hrf-bitcoin-nonprofits-en','community-2026-en'])
  assert.equal(await page.locator('select[name=guideId]').count(),0);assert.equal(await shelf.locator('img').count(),3)
  await shelf.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(i=>i.decode())));assert(await shelf.locator('img').evaluateAll(imgs=>imgs.every(i=>i.naturalWidth>200)))
  await page.locator('[name=goal]').fill('Verify local public resources.')
  await shelf.locator('[data-action=shelf-next]').click();assert(await page.locator('#guide-note').innerText().then(t=>t.includes('After Liberation')))
  await shelf.locator('input:checked').focus();await page.keyboard.press('ArrowRight');assert.equal(await shelf.locator('input:checked').inputValue(),'hrf-bitcoin-nonprofits-en')
  await page.locator('[data-action=language]').click();assert.equal(await shelf.locator('input:checked').inputValue(),'hrf-bitcoin-nonprofits-en');assert.equal(await page.locator('[name=goal]').inputValue(),'Verify local public resources.')
  assert((await shelf.innerText()).includes('Elige una guía.'));assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  await page.locator('[data-action=language]').click();await shelf.locator('[data-action=shelf-previous]').click();await shelf.locator('[data-action=shelf-previous]').click();if(out)await shelf.screenshot({path:join(out,'shelf-'+width+'.png')})
  assert.deepEqual(external,[]);assert.deepEqual(bad,[]);console.log(engine.name(),width,'PASS · official covers, native keyboard, arrows, languages, goal retained, no external requests')
 }finally{await browser.close()}
}
