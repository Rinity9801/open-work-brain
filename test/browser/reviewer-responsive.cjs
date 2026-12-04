// Self-contained synthetic reviewer data. This test never authenticates, reads a real dashboard or posts to a server.
// PLAYWRIGHT_CORE, CHROMIUM_BIN, REVIEWER_SHOTS and REVIEWER_ENGINES are optional.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const base='http://127.0.0.1',assets=path.resolve(__dirname,'../../public'),shots=process.env.REVIEWER_SHOTS;
const counts={record_tapped:9,choose_tapped:6,picker_cancelled:2,video_selected:7,validation_failed:1,upload_started:6,upload_failed:1,received:4};
const now=Date.UTC(2026,11,4,12,13),tracking={windowDays:7,counts,lastSeen:Object.fromEntries(Object.keys(counts).map(k=>[k,now])),pending:2,failures:[{stage:'upload_failed',reason:'storage',count:1}]};
const jobs=[
 {id:'first-impressions',title:'Task 2 · Record a video testimonial',kind:'testimonials',state:'open',participants:4,submitted:4,review:2,approved:2,rejected:0,fundedSlots:5,fundedSats:9500,creditedSats:3800,withdrawnSats:1900,date:now},
 {id:'caracas-posters',title:'Coloca un afiche por la libertad de los presos políticos',kind:'campaign',state:'open',participants:47,submitted:61,review:5,approved:52,rejected:4,fundedSlots:250,fundedSats:475000,creditedSats:98800,withdrawnSats:24700,date:now-1000},
 {id:'11111111-1111-4111-8111-111111111111',title:'Verify the venue’s accessible entrance',kind:'marketplace',state:'in_review',participants:1,submitted:1,review:1,approved:0,rejected:0,fundedSlots:1,fundedSats:3000,creditedSats:0,withdrawnSats:0,date:now-2000}
];
const activityRows=[
 {id:'22222222-2222-4222-8222-222222222222',status:'review',uploaded:now,retryState:'ready',reason:'Please check the image.',hasPhoto:true},
 {id:'33333333-3333-4333-8333-333333333333',status:'approved',uploaded:now-60000,approvalSource:'automatic',hasPhoto:true},
 {id:'44444444-4444-4444-8444-444444444444',status:'approved',uploaded:now-120000,approvalSource:'reviewer',hasPhoto:true}];
const posters=[{id:activityRows[1].id,lat:10.5,lng:-66.9,status:'paid',sats:1900,withdrawnSats:1900},{id:activityRows[2].id,lat:9.5,lng:-69.5,status:'partial',sats:1900,withdrawnSats:700}];
const fixture={jobs:3,open:2,inProgress:0,completed:0,awaitingFunding:0,drafts:4,toReview:8,fundedSats:487500,creditedSats:102600,withdrawnSats:26600};
const campaign={goal:250,funded:250,participantCount:47,placementsRemaining:198,submitted:61,counts:{checking:1,review:2,pass:2,approved:52,rejected:4},autoApprove:true,creditedSats:98800,withdrawnSats:24700,fullyWithdrawn:12,partlyWithdrawn:1,unitSats:1900,canFundRoom:false};
const types={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',png:'image/png',woff2:'font/woff2',jpg:'image/jpeg',webp:'image/webp'};
const preview=require('jpeg-js').encode({width:2,height:2,data:Buffer.alloc(16,128)}).data;
const compact=s=>s.replace(/[.,\s]/g,'');
async function test(engine,name,width){
 const small=width<=400,locale=width===320?'es-VE':'en-US',es=locale.startsWith('es');
 const ctx=await engine.newContext({locale,viewport:{width,height:small?780:900},reducedMotion:'reduce',serviceWorkers:'block',timezoneId:'America/Caracas'});
 const errors=[],requests=[],decisions=[];let pendingState='review',hasPhoto=true,approveAllowed=true,proofFails=false,reviewGate;let auth=200,empty=false,busy=false,unlock,sawLoading,loadingGate;
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),p=url.pathname;
  // Exercise every reviewer action against an intercepted endpoint; no external request or payment.
  if(url.origin===base&&req.method()==='POST'&&['/api/caracas/retry','/api/caracas/review'].includes(p)){
   const payload=req.postDataJSON();assert.equal(payload.id,activityRows[0].id);decisions.push({p,payload});if(reviewGate)await reviewGate
   pendingState=p.endsWith('/retry')?'pass':payload.decision==='accept'?'approved':'rejected'
   return route.fulfill({json:{ok:true}})
  }
  if(url.origin!==base || req.method()!=='GET') {errors.push('Unexpected request '+req.method()+' '+p);return route.abort()}
  if(p.startsWith('/api/caracas/proof/')){requests.push(p);if(proofFails)return route.fulfill({status:503,body:''});return route.fulfill({contentType:'image/jpeg',body:preview})}
  if(p==='/api/nostr/status')return route.fulfill({json:{signedIn:auth===200}});
  if(p==='/api/admin/jobs'||p==='/api/caracas/dashboard'){
   requests.push(url.pathname+url.search);
   if(busy){sawLoading();await loadingGate}
   if(auth!==200)return route.fulfill({status:auth,json:{error:auth===401?'Sign in with Nostr to open the admin dashboard.':auth===403?'Access denied.':'Could not complete this request. Try again.'}});
   const id=url.searchParams.get('job'),filter=url.searchParams.get('filter')||'all';
   if(p.endsWith('/jobs')){
    const rows=(empty?[]:jobs).filter(j=>filter==='all'||(filter==='needs_review'?j.review>0:j.state===filter));
    return route.fulfill({json:id?{job:jobs.find(j=>j.id===id),testimonialTracking:tracking}:{summary:{...fixture,filteredCount:rows.length},jobs:rows,pageSize:20,page:1,filter,testimonialTracking:tracking}});
   }
   const selected=filter==='inbox'?'pending':filter;
   const rows=(empty?[]:activityRows.map((r,i)=>i===0?{...r,hasPhoto,canApprove:approveAllowed&&hasPhoto&&['pass','review'].includes(pendingState),status:pendingState,retryState:pendingState==='review'?'ready':null}:r)).filter(j=>selected==='all'||j.status===selected||(selected==='pending'&&['checking','review','pass'].includes(j.status)));
   return route.fulfill({json:{activity:{filter:selected,page:1,pageSize:30,total:rows.length,rows},summary:campaign,posters}});
  }
  if(p.startsWith('/api/')){errors.push('Unexpected API '+p);return route.abort()}
  const file=path.resolve(assets,'.'+(p==='/'?'/market.html':p));
  if(!file.startsWith(assets+path.sep))return route.abort();
  try{return await route.fulfill({body:await fs.readFile(file),contentType:types[file.split('.').pop()]||'application/octet-stream'})}
  catch{errors.push('Missing static asset '+p);return route.fulfill({status:404,body:''})}
 });
 const pg=await ctx.newPage();pg.on('pageerror',e=>errors.push(e.message));pg.setDefaultTimeout(6500);
 async function layout(label){
  const result=await pg.evaluate(()=>({width:innerWidth,doc:document.documentElement.scrollWidth,main:document.querySelector('main').getBoundingClientRect().right,obscured:[...document.querySelectorAll('main h1, main h2, main strong, main dt, main dd')].filter(e=>e.getClientRects().length&&e.clientWidth>0&&e.scrollWidth>e.clientWidth+2&&getComputedStyle(e).overflowX==='hidden').map(e=>e.textContent.slice(0,50))}));
  assert(result.doc<=result.width+1,label+' overflows '+JSON.stringify(result));assert.equal(result.obscured.length,0,label+' clips '+result.obscured);
 }
 async function target(locator,min=44){await locator.first().waitFor({state:'visible'});const r=await locator.first().boundingBox();assert(r.width+0.5>=min&&r.height+0.5>=min,((await locator.first().textContent())||'control')+' '+JSON.stringify(r));}
 async function shot(label){if(!shots)return;await fs.mkdir(shots,{recursive:true});await pg.screenshot({path:path.join(shots,[name,width,label].join('-')+'.png'),animations:'disabled'});}
 async function language(){await pg.locator('#language-switch').click();await pg.waitForFunction(old=>document.documentElement.lang!==old,es?'es':'en');}
 try{
  busy=true;loadingGate=new Promise(r=>unlock=r);const loading=new Promise(r=>sawLoading=r);
  await pg.goto(base+'/#admin');await loading;
  assert((await pg.locator('main [role=status]').allTextContents()).some(s=>/cargando|loading/i.test(s)),'loading state must be visible before data arrives');
  busy=false;unlock();const filter=pg.locator('#job-admin-filter');
  await filter.waitFor();await layout('jobs');await shot('jobs');
  assert.equal(await pg.locator('a[href="#admin/first-impressions"]').count()>0,true);
  assert(compact(await pg.locator('main').innerText()).includes('487500'),'prepaid rewards missing');
  assert(compact(await pg.locator('main').innerText()).includes('26600'),'withdrawn sats missing');
  const queue=pg.locator('#review-open-queue');await target(queue);await target(filter);
  await queue.click();await pg.waitForFunction(()=>document.querySelector('#job-admin-filter')?.value==='needs_review');assert(requests.some(p=>p.includes('filter=needs_review')));
  await filter.selectOption('all');await pg.waitForFunction(()=>document.querySelector('#job-admin-filter')?.value==='all');

  const titleBefore=await pg.locator('main h1').textContent();await language();await pg.waitForFunction(t=>document.querySelector('main h1')?.textContent!==t,titleBefore);await layout('jobs after language change');await pg.locator('#language-switch').click();
  await pg.locator('a[href="#admin/first-impressions"]').last().click();await pg.locator('a[href="#first-impressions"]').waitFor();await layout('testimonial detail');await shot('job-detail');
  await pg.goto(base+'/#admin');await filter.waitFor();empty=true;await filter.selectOption('completed');await pg.getByText(/No jobs in this view|No hay trabajos en esta vista/i).waitFor();empty=false;
  await pg.goto(base+'/#poster-dashboard');const cfilter=pg.locator('#campaign-filter'),tabs=pg.locator('.cr-photo-tabs');
  await tabs.waitFor();await pg.locator('.cr-photo-list[data-filter=pending] li').waitFor();
  assert.equal(await pg.locator('.cr-photo-list img').count(),1);await target(tabs.locator('[data-filter=approved]'));
  const list=pg.locator('.cr-photo-list'),approve=es?'Aprobar y acreditar':'Approve and credit',reject=es?'Rechazar colocación':'Reject placement'
  const manual=list.getByRole('button',{name:approve,exact:true})
  const specific=(name)=>list.locator('details').filter({has:pg.locator('summary',{hasText:name})})
  const waitPending=()=>pg.locator('.cr-photo-list[data-filter=pending]').waitFor()
  await list.getByText(es?'GPS verificado. La IA no pudo verificar la foto.':'GPS verified. The AI could not verify the photo.',{exact:true}).waitFor()
  await target(manual);await target(specific(reject).locator('summary'))
  await specific(reject).locator('summary').click();await specific(reject).locator('button.secondary').click();assert.equal(decisions.length,0)
  // A broken preview can be reloaded without approving anything. A successful preview enables approval.
  proofFails=true;await pg.reload();await waitPending()
  const reloadPhoto=list.getByRole('button',{name:es?'Volver a cargar la foto':'Reload photo',exact:true});await reloadPhoto.waitFor()
  assert(await manual.isDisabled());proofFails=false;await reloadPhoto.click()
  await pg.waitForFunction(()=>!!document.querySelector('.cr-photo-list img')?.naturalWidth)
  // Two quick taps send exactly one accept request, without needing to rerun the AI.
  let releaseCredit;reviewGate=new Promise(resolve=>releaseCredit=resolve)
  await manual.evaluate(b=>{b.click();b.click()})
  await pg.getByText(es?'Acreditando la recompensa…':'Crediting the worker…',{exact:true}).waitFor()
  assert(await manual.isDisabled());releaseCredit();reviewGate=null
  await list.waitFor({state:'detached'})
  await pg.getByText(es?'Afiche aprobado. La recompensa ya está en las ganancias de la persona que lo colocó.':'Poster approved. The reward is in the worker’s Earnings.',{exact:true}).waitFor()
  assert.deepEqual(decisions.map(x=>x.payload.decision),['accept'])
  // The reviewer cannot approve an active check, an ineligible row or a row without proof.
  for(const [state,photo,allowed] of [['review',true,false],['checking',true,true],['review',false,false]]){
   pendingState=state;hasPhoto=photo;approveAllowed=allowed;await pg.reload();await waitPending()
   assert.equal(await manual.count(),0);assert.equal(await specific(approve).count(),0)
  }
  pendingState='review';hasPhoto=true;approveAllowed=true;await pg.reload();await waitPending()
  await list.locator('.cr-photo-actions>button').filter({hasNotText:approve}).click();await list.locator('strong[data-state=pass]').waitFor()
  await specific(approve).locator('summary').click();await specific(approve).locator('button').first().click();await list.waitFor({state:'detached'})
  assert.deepEqual(decisions.map(x=>x.payload.decision||'retry'),['accept','retry','accept'])
  pendingState='review';await pg.reload();await specific(reject).locator('summary').click();await specific(reject).locator('button').first().click();
  await list.waitFor({state:'detached'});assert.equal(decisions.at(-1).payload.decision,'reject');pendingState='review';
  await tabs.locator('[data-filter=approved]').click();await pg.locator('.cr-photo-list[data-filter=approved]').waitFor();assert.equal(await pg.locator('.cr-photo-list img').count(),2);
  await shot('completed-photos');await pg.locator('.cr-other-views button').nth(1).click();await cfilter.waitFor();await layout('campaign');await shot('campaign');
  const cbody=compact(await pg.locator('main').innerText());for(const metric of ['250','47','52','98800','24700'])assert(cbody.includes(metric),'campaign missing '+metric);
  assert.equal(await pg.locator('.campaign-activity li').count(),3);assert(requests.some(p=>p.includes('/proof/')),'reviewer should see protected thumbnails');
  await target(cfilter);await cfilter.selectOption('review');await pg.waitForFunction(()=>document.querySelectorAll('.campaign-activity li').length===1);
  await language();await layout('campaign after language change');await pg.locator('#language-switch').click();
  const map=pg.getByRole('button',{name:es?'Mapa':'Map',exact:true});await target(map);await map.click();
  await pg.locator('.campaign-atlas canvas#map').waitFor();assert.deepEqual((await pg.locator('.campaign-atlas #totals dd').allTextContents()).slice(0,3),['2','1','1']);await layout('campaign map');await shot('campaign-map');
  for(const state of [401,403,503]){
   auth=state;await pg.goto(base+'/#admin');await pg.reload();const action=state===503?pg.getByRole('button',{name:/Try again|Reintentar|Intentar de nuevo|Volver a intentar/i}):pg.getByRole('button',{name:/Sign in with Nostr|Inici.*Nostr/i});
   await target(action);assert.equal(await pg.locator('#job-admin-filter').count(),0);assert(!compact(await pg.locator('main').innerText()).includes('487500'));
   await pg.goto(base+'/#poster-dashboard');await pg.waitForFunction(()=>!document.querySelector('#campaign-filter')&&document.querySelector('main a,main button'));await layout('campaign authorization');
   assert.equal(await pg.locator('.campaign-activity li,.campaign-atlas canvas').count(),0);
  }
  assert.deepEqual(errors,[]);console.log(name,width,locale,'queue, overview, detail, filters, map, language, loading, empty view, denied/error states and 44px controls PASS')
 }finally {await ctx.close()}
}
(async()=>{for(const name of (process.env.REVIEWER_ENGINES||'webkit,chromium').split(',')){const b=await pw[name].launch({headless:true,...(name==='chromium'?{channel:process.env.CHROME_CHANNEL||'chrome'}:{})});try{for(const w of (process.env.REVIEWER_WIDTHS||'320,390,1280').split(',').map(Number))await test(b,name,w)}finally{await b.close()}}})().catch(e=>{console.error(e);process.exitCode=1})
