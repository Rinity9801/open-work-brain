// Isolated UI contract using the actual planner assets and synthetic campaign data. No real requests.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
const {chromium,webkit}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core')
const shots=process.env.PLANNER_SCREENSHOTS
if(shots)await mkdir(shots,{recursive:true})
for(const [engine,width,lang] of [[webkit,320,'es'],[webkit,390,'en'],[chromium,1280,'en']]){
 const browser=await engine.launch(engine===chromium?{channel:'chrome'}:{})
 try{
 const c=await browser.newContext({viewport:{width,height:844},locale:lang==='es'?'es-VE':'en-US',serviceWorkers:'block'}),p=await c.newPage(),origin='http://planner.invalid',bad=[],writes=[]
 const guide={id:'sample',title:'Community reference guide',language:'es',pages:2},t={id:'directory',title:'Public contact list',instructions:'Check public links only.',proof:'A list of links.',qty:2,rewardSats:1000,deps:[],assetIds:[]}
 let detail
 function mock(b,legacy=false){const rew=2000,cap=b.budgetSats??null,fee=legacy?175:Math.ceil((cap??rew)*.025),total=fee+rew;return {id:'qa',rev:1,plan:{...b,tasks:[t],feeReserveSats:fee},economics:{budgetSats:cap,feeReserveSats:fee,rewardTotalSats:rew,totalSats:total,remainingSats:cap==null?null:Math.max(0,cap-total),fits:cap==null||cap>=total,committedSats:0,feeMode:legacy?'legacy':'auto',feeRateBps:legacy?null:250,feeBasis:cap==null?'rewards':'cap'}}}
 await c.route('**/*',async r=>{const q=r.request(),u=new URL(q.url()),b=q.method()==='POST'?q.postDataJSON():null,src={'/planner':'planner.html','/planner.js':'planner.js','/planner.css':'planner.css'}[u.pathname];if(u.origin!==origin){bad.push(u.origin);return r.abort()}if(src)return r.fulfill({body:await readFile(new URL('../public/'+src,import.meta.url)),contentType:src.endsWith('.html')?'text/html':src.endsWith('.js')?'text/javascript':'text/css'})
 let d;if(u.pathname==='/api/session')d={};else if(u.pathname.endsWith('/guides'))d={guides:[guide],feeRateBps:250};else if(u.pathname.endsWith('/campaigns')&&b==null)d={campaigns:[]};else if(u.pathname.endsWith('/campaigns')&&b){writes.push(b);d=detail=mock(b,true)}else if(u.pathname.endsWith('/edit')&&b){writes.push(b);d=detail=mock({...detail.plan,...b})}else {bad.push(u.pathname);return r.abort()}return r.fulfill({json:d})})
 await p.goto(origin+'/planner#brief');const f=p.locator('#brief'),cap=f.locator('[name=budgetSats]');await f.waitFor();assert.equal(await p.locator('[name=feeReserveSats]').count(),0);assert(await cap.isVisible());const region=f.locator('[name=region]'),langSel=f.locator('[name=locale]');assert(!await region.isVisible());assert(!await langSel.isVisible())
 await cap.fill('8000');assert.match(await f.locator('#planner-budgetSats-hint').innerText(),/200 sats/);const goal='Prepare a public resource list for Caracas.';await f.locator('[name=goal]').fill(goal);await p.locator('[data-action=language]').click();assert.equal(await cap.inputValue(),'8000');assert.equal(await f.locator('[name=goal]').inputValue(),goal);assert.match(await f.locator('#planner-budgetSats-hint').innerText(),/200 sats/);await p.locator('[data-action=language]').click()
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));if(shots)await p.locator('.brief-inputs').screenshot({path:join(shots,'brief-'+width+'.png')})
 await f.locator('details.brief-options summary').click();await region.fill('Caracas, Venezuela');if(lang==='es')await langSel.selectOption('en');await f.locator('[type=submit]').click();await p.locator('#row-directory').waitFor();assert.equal(writes[0].region,'Caracas, Venezuela');assert.equal(writes[0].locale,'en');assert.equal('feeReserveSats' in writes[0],false);assert.equal(writes[0].budgetSats,8000)
 assert(!await p.locator('.cost-detail dl').isVisible());assert(!await p.locator('.task .details p').first().isVisible());assert(await p.getByText('Public contact list',{exact:true}).isVisible());await p.locator('.cost-detail summary').click();assert.match(await p.locator('.cost-detail').innerText(),/175 sats/);assert.equal(await p.locator('[name=feeReserveSats]').count(),0)
 await p.locator('.budget-editor summary').click();const b=p.locator('#budget');await b.locator('[name=budgetSats]').fill('4000');await b.locator('[type=submit]').click();await p.waitForFunction(()=>document.querySelector('.sum')?.textContent?.replace(/[.,\s]/g,'').includes('2100'));assert.equal(writes.length,2);assert.equal('feeReserveSats' in writes[1],false);assert.equal(writes[1].feeMode,'auto');assert.equal(writes[1].budgetSats,4000)
 await p.locator('.cost-detail summary').click();assert.match(await p.locator('.cost-detail').innerText(),/100 sats/);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(bad,[]);if(shots)await p.locator('.budget-overview').screenshot({path:join(shots,'review-'+width+'.png')});console.log(engine.name(),width,lang,'PASS · one budget, editable optional defaults, live estimate, legacy read, automatic save, readable proposal')
 }finally{await browser.close()}
}
