// Run against an explicitly selected, isolated, loopback-only planner with the
// sample handbook enabled. PLAYWRIGHT_CORE may point at a separately installed module.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const pw=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const base=new URL(process.env.PLANNER_TEST_URL||'http://127.0.0.1:59292');
assert(['127.0.0.1','localhost','[::1]'].includes(base.hostname),'Only run on loopback');
const out=process.env.PLANNER_SCREENSHOTS;
if(out)await mkdir(out,{recursive:true});
const configs=process.env.PLANNER_ENGINES?process.env.PLANNER_ENGINES.split(','):['chromium','webkit'];
for(const engine of configs){
 const es=engine==='webkit',width=es?390:1100;
 const browser=await pw[engine].launch({headless:true,...(engine==='chromium'?{channel:process.env.CHROME_CHANNEL||'chrome',args:['--disable-background-networking','--no-first-run']}:{})});
 const c=await browser.newContext({locale:es?'es-VE':'en-US',viewport:{width,height:es?844:880},deviceScaleFactor:1,hasTouch:es,reducedMotion:'reduce',serviceWorkers:'block'});
 const page=await c.newPage();page.setDefaultTimeout(17000);
 const errors=[],outbound=[],posts=[],marks=[];
 const note=x=>{marks.push(x);console.log(engine+' '+x)};
 const act=(a,id)=>page.locator('button[data-action="'+a+'"]'+(id?'[data-id="'+id+'"]':''));
 const form=id=>page.locator('form'+id);
 const waitIdle=()=>page.waitForFunction(()=>document.querySelector('main')?.getAttribute('aria-busy')!=='true');
 async function screen(name){
  await waitIdle();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Overflow on '+name);
  if(out)await page.screenshot({path:resolve(out,engine+'-'+width+'-'+name+'.png'),animations:'disabled'});
 }
 async function send(f,route){
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith(route),{timeout:130000}),f.locator('[type=submit]').click()]);
  const data=await r.json();assert(r.ok(),route+' '+r.status()+' '+JSON.stringify(data).slice(0,350));await waitIdle();return data;
 }
 async function push(a,route,id){
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith(route),{timeout:130000}),act(a,id).click()]);
  const json=await r.json();assert(r.ok(),route+' '+JSON.stringify(json).slice(0,350));await waitIdle();return json;
 }
 await c.route('**/*',route=>{const u=new URL(route.request().url());if(u.protocol.startsWith('http')&&u.origin!==base.origin){outbound.push(u.origin);return route.abort()}return route.continue()});
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(r.method()==='POST')posts.push(new URL(r.url()).pathname)});
 try{
  await page.goto(new URL('/planner',base).href);await page.locator('.hero').waitFor();await waitIdle();await screen('library');note('Private landing');
  await act('nav','brief').last().click();const f=form('#brief');
  await f.locator('input[name=guideId][value="community-2026-en"]').check();
  await f.locator('[name=goal]').fill(es?'Diseñar y colocar 5 carteles para un taller de lectura.':'Design and place 5 posters for our neighborhood reading workshop.');
  await f.locator('details').filter({has:page.locator('[name=region]')}).locator('summary').click();await f.locator('[name=region]').fill('Bogotá, Colombia');
  await f.locator('[name=locale]').selectOption(es?'es':'en');
  assert.equal(await page.locator('[name=feeReserveSats]').count(),0);await f.locator('[name=budgetSats]').fill('12000');
  const d=await send(f,'/campaigns');assert.equal(d.plan.tasks.length,2);assert.ok(d.plan.tasks.find(t=>t.id==='place').instructions.includes('Bogotá, Colombia'));assert.equal(d.economics.feeReserveSats,300);assert.equal(d.economics.feeMode,'auto');await screen('plan');note('Generated two sourced tasks with quantity, reward and fees');
  const design=d.plan.tasks.find(t=>t.id==='design'),place=d.plan.tasks.find(t=>t.id==='place');assert.deepEqual(place.deps,[design.id]);
  await page.locator('#plan-revision summary').click(); const pf=form('#propose');await pf.locator('[name=instruction]').fill(es?'Limita a 3 colocaciones.':'Make it 3 placements.');
  let proposal=await send(pf,'/propose');assert(proposal.changes.length>0);await screen('diff');await act('close').click();assert.equal((await page.locator('#row-place .task-price').innerText()).replace(/[.,]/g,''),'1000 sats × 5 = 5000 sats');
  proposal=await send(pf,'/propose');const changed=await push('apply','/apply');assert.equal(changed.plan.tasks.find(t=>t.id==='place').qty,3);note('Reviewed, canceled and accepted a whole-plan revision');
  await page.locator('#plan-revision summary').click();await pf.locator('[name=instruction]').fill(es?'Limita a 3 colocaciones.':'Make it 3 placements.');const noChange=await send(pf,'/propose');assert.equal(noChange.changes.length,0);assert.equal(await act('apply').count(),0);assert.match(await page.locator('dialog').innerText(),/No supported change|No se encontró un cambio/);await act('close').click();note('No-op proposal offered no acceptance action');
  await act('edit','place').click();const edit=form('[data-form=task]');await edit.locator('[name=confirmed]').check();await edit.locator('[name=qty]').fill('4');const adjusted=await send(edit,'/edit');assert.equal(adjusted.plan.tasks.find(t=>t.id==='place').needsConfirmation,false);note('Edited quantity and explicitly checked local details');
  await act('nav','needs').click();await act('need-material','place').click();let af=form('#asset');assert.equal(await af.locator('[name=visibility]').inputValue(),'workers');assert(await af.locator('[name=scope][value=place]').isChecked());await af.locator('[name=kind]').selectOption('note');await af.locator('[name=name]').fill('Organizer note');await af.locator('[name=text]').fill('Team-only working note');await send(af,'/assets');
  af=form('#asset');await af.locator('[name=name]').fill('Approved artwork');await af.locator('[name=file]').setInputFiles({name:'artwork.txt',mimeType:'text/plain',buffer:Buffer.from('Sample approved worker material')});
  await af.locator('[name=visibility]').selectOption('workers');await af.locator('[name=scope][value=place]').check();const material=await send(af,'/assets');const file=material.plan.assets.find(a=>a.name==='Approved artwork');assert(file.approved);await screen('materials');note('Stored private note and explicitly scoped worker file');
  await act('nav','plan').click();await push('approve','/approve');await act('preview','design').click();await page.locator('dialog[open]').waitFor();assert.doesNotMatch(await page.locator('dialog').innerText(),/Organizer note|Approved artwork|Team-only/);await act('close').click();
  await act('complete','design').click();await form('[data-form=complete]').locator('select').selectOption(file.id);const done=await send(form('[data-form=complete]'),'/complete');
  assert.equal(done.plan.tasks.find(x=>x.id==='design').internalCompleted,1);assert.equal(done.statuses.find(x=>x.id==='place').state,'ready');assert.equal(done.economics.totalSats,4300);note('Internal work released dependent stage and reduced paid budget');
  await act('preview','place').click();await page.locator('dialog[open]').waitFor();const previewText=await page.locator('dialog').innerText();assert.match(previewText,/Approved artwork/);assert.doesNotMatch(previewText,/Organizer note|Team-only/);await screen('worker');await act('close').click();
  await act('nav','needs').click();await screen('needs');await act('need-stage','place').click();await act('handoff-all','place').click();
  const staged=await send(form('[data-form=handoff]'),'/handoff');assert.equal(staged.count,4);assert.equal(staged.handoffs.length,4);assert.ok(staged.handoffs.every(h=>h.state==='draft'));assert.equal(await page.locator('dialog a.action').getAttribute('href'),staged.marketUrl);
  await page.locator('dialog a.action').click();await page.locator('a[href="#pay/'+staged.marketId+'"]').waitFor();assert.equal(await page.locator('#content h1').innerText(),place.title);assert.ok(!page.url().includes('#pay/'));assert.match(await page.locator('#content').innerText(),/Approved artwork/);assert.doesNotMatch(await page.locator('#content').innerText(),/Organizer note/);await page.goto(new URL('/planner',base).href);await page.locator('#row-place').waitFor();note('Prepared four unpaid drafts and opened scoped marketplace draft without checkout');
  await act('nav','needs').click();const pending=page.locator('main a.action');await pending.first().waitFor();assert.equal(await pending.count(),1);const fundPath=await pending.getAttribute('href');assert(staged.handoffs.some(h=>h.url===fundPath));await pending.click();await page.locator('a[href^="#pay/"]').waitFor();await page.goto(new URL('/planner',base).href);await page.locator('#row-place').waitFor();note('Needs you opened the scoped material form and grouped unpaid draft');
  await page.reload();await page.locator('#row-place').waitFor();await act('nav','home').click();await act('open',d.id).click();await page.locator('#row-place').waitFor();await act('language').click();assert.equal(await page.locator('html').getAttribute('lang'),es?'en':'es');await screen('reopened');note('Reopened persisted campaign and switched interface language');
  if(!es){
   await act('nav','home').click();await act('nav','brief').last().click();const bf=form('#brief');await bf.locator('input[name=guideId][value="community-2026-en"]').check();await bf.locator('[name=goal]').fill('Design and place 10 posters.');
   await bf.locator('[name=budgetSats]').fill('6000');const limited=await send(bf,'/campaigns');assert(limited.economics.shortfallSats>0);assert(await act('approve').isDisabled());await act('suggest').click();const fit=await send(form('[data-form=fit-budget]'),'/edit');assert(fit.economics.fits);assert.equal(fit.plan.tasks.find(t=>t.id==='place').rewardSats,1000);
   const otherTab=await c.newPage();await otherTab.goto(new URL('/planner',base).href);const secondEdit=await otherTab.evaluate(async({id,rev,tasks})=>{const r=await fetch('/api/planner/campaigns/'+id+'/edit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rev,tasks,feeReserveSats:10})});return r.status},{id:fit.id,rev:fit.rev,tasks:fit.plan.tasks});await otherTab.close();assert.equal(secondEdit,200);
   await act('edit','design').click();const stale=form('[data-form=task]');await stale.locator('[name=title]').fill('Stale task name');const conflict=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/edit'));await stale.locator('[type=submit]').click();assert.equal((await conflict).status(),409);await act('refresh').click();await waitIdle();assert.equal(await page.locator('#title-design').innerText(),fit.plan.tasks.find(t=>t.id==='design').title);note('Budget shortfall blocked approval, suggested quantities held rates, stale updates did not overwrite work');
  }
  if(es){await page.setViewportSize({width:320,height:740});await screen('narrow-320')}
  assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);assert(posts.every(p=>p==='/api/session'||p.startsWith('/api/planner/')));note('Zero payment requests, external requests or page errors');
  if(out)await writeFile(resolve(out,engine+'-results.json'),JSON.stringify({engine,width,marks,errors,outbound,posts},null,2));
 }catch(e){if(out){await page.screenshot({path:resolve(out,engine+'-failure.png')});await writeFile(resolve(out,engine+'-failure.txt'),await page.locator('body').innerText())}throw e}
 finally{await browser.close()}
}
