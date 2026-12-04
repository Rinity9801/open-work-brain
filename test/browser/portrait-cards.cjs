const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const video=fs.readFileSync(path.join(__dirname,'../fixtures/first-impression.mp4'));
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jAvsAAAAASUVORK5CYII=','base64');
const ids=Array.from({length:4},(_,i)=>'44444444-4444-4444-8444-44444444444'+i);
const longText='Read the full opening hours on the notice at the market entrance. '.repeat(60).trim();
const posterTitle={en:'Put up a poster calling for the release of political prisoners',es:'Coloca un afiche por la libertad de los presos políticos'};
const longTitle='Photograph the opening hours posted at the market entrance and include the whole notice in a clear photo for our records';
const longWord='communitynoticeboard'.repeat(6);
assert.equal(longTitle.length,120);assert.equal(longWord.length,120);
const jobs=ids.map((id,i)=>({id,title:['Photograph the market hours',longTitle,'Read a sign',longWord][i],
 details:i===1?longText:'Read the market opening hours.',reward:1000,state:'published',media:i<2?[{type:'file',mime:i?'video/mp4':'image/png',name:i?'brief.mp4':'notice.png',url:'/api/market/'+id+'/media'}]:i===2?[{type:'link',url:'https://example.invalid/notice.jpg'}]:[]}));
const gallery=ids.concat(ids);

async function check(engineName,engine){
 const browser=await engine.launch({executablePath:process.env[engineName.toUpperCase()+'_BIN']});
 try{for(const [width,height,locale,motion] of [[320,568,'es-VE','reduce'],[320,568,'en-US','no-preference'],[390,844,'en-US','no-preference'],[1280,900,'en-US','reduce'],[1280,900,'es-VE','reduce']]){
  const page=await browser.newPage({viewport:{width,height},locale,reducedMotion:motion,isMobile:width<500,hasTouch:width<500});
  const errors=[],external=[],loaded=[],writes=[];
  let releaseGallery;const gate=new Promise(resolve=>{releaseGallery=resolve});
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().startsWith('https://example.invalid'))external.push(r.url())});
  await page.route('**/api/**',async route=>{
   const req=route.request(),[, ,resource,id,action]=new URL(req.url()).pathname.split('/');
   if(req.method()!=='GET')writes.push(req.method());
   if(resource==='caracas'){
    if(id==='gallery'&&action)return route.fulfill({contentType:'image/png',body:image});
    if(id==='gallery'){await gate;return route.fulfill({json:{approved:8,photos:gallery}})}
    return route.fulfill({json:{state:'published',placementsRemaining:242,seatsRemaining:29,seatCap:51}});
   }
   if(resource==='impressions')return route.fulfill({json:{funded:true,remaining:5,reward:1925}});
   if(resource==='nostr')return route.fulfill({json:{signedIn:false}});
   if(resource!=='market')return route.fulfill({status:404,json:{}});
   if(!id)return route.fulfill({json:{tasks:jobs,paidOpen:true,mine:[],assigned:[]}});
   if(action==='media'){
    loaded.push(id);
    return route.fulfill({contentType:'application/octet-stream',headers:{'content-disposition':'attachment','x-content-type-options':'nosniff'},body:id===ids[0]?image:video});
   }
   if(action==='work')return route.fulfill({json:{state:'published'}});
   return route.fulfill({json:{task:jobs.find(j=>j.id===id)}});
  });
  const slide=page.locator('.job-slide:not([aria-hidden])'),frame=slide.locator('.job-media');
  const snap=async label=>{if(process.env.PORTRAIT_SNAPSHOT_DIR)await page.screenshot({path:path.join(process.env.PORTRAIT_SNAPSHOT_DIR,engineName+'-'+width+'-'+label+'.png')})};
  const measured=async()=>page.evaluate(()=>{
   const card=document.querySelector('.job-slide:not([aria-hidden])');
   const box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y+scrollY,w:r.width,h:r.height}};
   const frame=card.querySelector('.job-media'),view=document.querySelector('.job-view');
   return {card:box(card),frame:box(frame),view:box(view),browse:box(document.querySelector('.job-browse'))};
  });
  const fits=(child,parent)=>child.x>=parent.x-.5&&child.y>=parent.y-.5&&child.x+child.w<=parent.x+parent.w+.5&&child.y+child.h<=parent.y+parent.h+.5;
  const stable=(before,after)=>{for(const k of Object.keys(before))for(const f of Object.keys(before[k]))assert(Math.abs(before[k][f]-after[k][f])<1,engineName+' '+width+' '+k+'.'+f+' changed')};
  const fullTitle=async text=>{
   const heading=slide.getByRole('heading',{name:text,exact:true});
   await heading.waitFor();
   const result=await heading.evaluate(h=>{
    const range=document.createRange();range.selectNodeContents(h);
    const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}};
    return {box:rect(h),card:rect(h.closest('article')),lines:Array.from(range.getClientRects(),r=>({x:r.x,y:r.y,w:r.width,h:r.height})),
     clamp:getComputedStyle(h).webkitLineClamp};
   });
   assert.equal(result.clamp,'none');
   assert(result.lines.length>0);
   for(const line of result.lines){
    // Typographic ascenders can extend a pixel beyond a tight line box.
    assert(fits(line,{x:result.box.x,y:result.box.y-3,w:result.box.w,h:result.box.h+6}),'clipped title '+text+' '+JSON.stringify(result));
    assert(fits(line,result.card),'title outside card '+text);
   }
  };
  await page.goto(process.env.DECK_PREVIEW_URL);
  await slide.locator('video[controls][playsinline]').waitFor();await page.locator('.job-position').waitFor();
  const lang=locale.startsWith('es')?'es':'en';
  await fullTitle(posterTitle[lang]);
  const initial=await measured();
  assert(Math.abs(initial.frame.w/initial.frame.h-9/16)<.01);assert(fits(initial.frame,initial.card));
  releaseGallery();await slide.locator('.poster-rail img').first().waitFor();
  stable(initial,await measured());
  for(const selector of ['.poster-strip-heading','.poster-rail']){
   const b=await slide.locator(selector).boundingBox();assert(fits({x:b.x,y:b.y,w:b.width,h:b.height},initial.card),selector+' outside the card');
  }
  assert((await slide.locator('.poster-strip-heading').boundingBox()).y<(await slide.locator('.poster-rail').boundingBox()).y);
  assert.equal(await slide.locator('video').evaluate(e=>getComputedStyle(e).objectFit),'contain');
  assert.equal(await page.locator('html').getAttribute('lang'),lang);
  const toggle=page.locator('#language-switch');
  await toggle.click();await fullTitle(posterTitle[lang==='es'?'en':'es']);
  await toggle.click();await fullTitle(posterTitle[lang]);stable(initial,await measured());
  await snap('campaign');
  await page.locator('.job-browse button').last().click();
  const example=frame.locator('img.testimonial-cover');
  await example.waitFor();await example.evaluate(img=>img.decode());
  assert(await example.evaluate(img=>img.naturalHeight>img.naturalWidth&&getComputedStyle(img).objectFit==='cover'));
  assert.equal(await frame.locator('.example-caption').textContent(),lang==='es'?'Ejemplo IA':'AI example');
  assert.equal(await slide.locator('.reward').textContent(),lang==='es'?'US$1 por respuesta':'US$1 per response');
  stable(initial,await measured());
  const [imgRect,mediaRect]=await Promise.all([example.boundingBox(),frame.boundingBox()]);
  assert(fits({x:imgRect.x,y:imgRect.y,w:imgRect.width,h:imgRect.height},{x:mediaRect.x,y:mediaRect.y,w:mediaRect.width,h:mediaRect.height}),'testimonial crop fits its media frame');
  await snap('testimonial');

  for(let i=0;i<jobs.length;i++){
   await page.locator('.job-browse button').last().click();
   await fullTitle(jobs[i].title);
   if(i===0){await page.waitForFunction(()=>document.querySelector('.job-slide:not([aria-hidden]) .job-media img')?.naturalWidth>0);await snap('upload')}
   if(i===1){
    await page.waitForFunction(()=>document.querySelector('.job-slide:not([aria-hidden]) .job-media video')?.videoWidth>0);
    assert.equal(await frame.locator('video').evaluate(e=>e.controls&&e.playsInline&&getComputedStyle(e).objectFit==='contain'),true);
    const detail=slide.locator('.deck-detail');assert(await detail.evaluate(e=>e.scrollHeight>e.clientHeight));
   }
   if(i>=2)assert.equal(await frame.locator('img,video').count(),0);
   const after=await measured();stable(initial,after);
   assert(after.view.y>=after.card.y+after.card.h);
   assert(after.view.y+after.view.h<=height,'CTA offscreen '+JSON.stringify(after.view));
   const view=page.locator('.job-view');await view.scrollIntoViewIfNeeded();
   assert(await view.evaluate(e=>{const r=e.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===e}));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
  assert.deepEqual(loaded,ids.slice(0,2));assert.deepEqual(external,[]);assert.deepEqual(writes,[]);
  await page.locator('.job-browse button').first().click();await slide.getByRole('heading',{name:jobs[2].title}).waitFor();
  await page.locator('.job-browse button').first().click();await slide.getByRole('heading',{name:jobs[1].title}).waitFor();
  await page.locator('.job-view').click();await page.locator('.card p.detail').getByText(longText,{exact:true}).waitFor();
  assert.deepEqual(errors,[]);await page.close();
  console.log(engineName+' '+width+'×'+height+' '+locale+' '+motion+': full titles, stable cards, gallery, CTA, attachment previews and full instructions');
 }}finally{await browser.close()}
}
(async()=>{for(const [name,engine] of Object.entries({chromium,webkit}))await check(name,engine)})().catch(e=>{console.error(e);process.exitCode=1});
