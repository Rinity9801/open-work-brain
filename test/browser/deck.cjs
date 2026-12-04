const assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');

const jobs=['Prepaid test job','Check the market hours','Photograph a noticeboard'].map((title,index)=>({
 id:`44444444-4444-4444-8444-44444444444${index}`,title,reward:200+index,
 details:'This is a fixture.',state:'published'
}));

async function check(name,engine){
 const browser=await engine.launch({executablePath:process.env[name.toUpperCase()+'_BIN']});
 try{
  const page=await browser.newPage({locale:'en-US',viewport:{width:375,height:667},isMobile:true,hasTouch:true});
  const writes=[],errors=[];
  let tasks=[],claimed=false,campaign=false,gallery=[];
  const thumbnail=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jAvsAAAAASUVORK5CYII=','base64');
  page.setDefaultTimeout(7000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/**',async route=>{
   const {pathname}=new URL(route.request().url());
   const [, , resource,id,action]=pathname.split('/');
   if(route.request().method()==='POST')writes.push(pathname);
   if(resource==='caracas'&&campaign){
    if(id==='gallery'&&action)return route.fulfill({contentType:'image/png',body:thumbnail});
    if(id==='gallery')return route.fulfill({json:{approved:18,photos:gallery}});
    return route.fulfill({json:{state:'published',placementsRemaining:242,participantCount:120}});
   }
   if(resource==='session')return route.fulfill({json:{}});
   if(resource!=='market')return route.fulfill({status:404,json:{}});
   if(!id)return route.fulfill({json:{tasks,paidOpen:true,mine:[],assigned:[]}});
   if(action==='claim')claimed=true;
   if(action==='work')return route.fulfill({json:{state:claimed?'claimed':'published',mine:claimed}});
   return route.fulfill({json:{task:jobs.find(job=>job.id===id)}});
  });
  const heading=text=>page.getByRole('heading',{name:text,exact:true}).waitFor();
  const control=text=>page.getByRole('button',{name:text,exact:true});
  const link=text=>page.getByRole('link',{name:text,exact:true});

  await page.goto(process.env.DECK_PREVIEW_URL);
  await heading('No paid jobs available');
  assert.equal(await link('View job').count(),0);

  tasks=jobs.slice(0,1);
  await page.reload();
  await heading(jobs[0].title);
  assert.equal(await control('Next').count(),0);
  assert(await link('View job').isVisible());

  tasks=jobs;
  await page.reload();
  await heading(jobs[0].title);
  const activeSlide=page.locator('.job-slide:not([aria-hidden])');
  assert(await activeSlide.evaluate(slide=>{
   const {left,top,width,height}=slide.getBoundingClientRect();
   return [.15,.85].every(fraction=>
    document.elementFromPoint(left+width*fraction,top+height/2)?.closest('.job-slide')===slide);
  }));
  const slide=await activeSlide.boundingBox();
  for(const dx of [-90,90]){
   const x=slide.x+slide.width/2,y=slide.y+slide.height/2;
   await page.mouse.move(x,y);
   await page.mouse.down();
   await page.mouse.move(x+dx,y,{steps:6});
   await page.mouse.up();
   await heading(jobs[0].title);
  }

  await control('Previous').tap();
  await heading(jobs[2].title);
  assert.equal(await page.locator('.job-position').textContent(),'3 of 3');
  await control('Next').tap();
  await heading(jobs[0].title);
  await control('Next').tap();
  await heading(jobs[1].title);
  await link('View job').tap();
  await control('Claim task').waitFor();
  assert(page.url().endsWith('#task/'+jobs[1].id+'/jobs'));
  assert.deepEqual(writes,[]);
  await link('← Jobs').tap();
  await heading(jobs[1].title);

  await page.setViewportSize({width:320,height:667});
  await control('Cambiar a español').tap();
  assert.equal(await page.locator('.job-position').textContent(),'2 de 3');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  for(const item of [control('Anterior'),control('Siguiente'),link('Ver trabajo')]){
   const rect=await item.boundingBox();
   assert(rect.width>=44&&rect.height>=44&&rect.x>=0&&rect.x+rect.width<=320);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await control('Anterior').press('ArrowLeft');
  await heading(jobs[0].title);
  await control('Siguiente').tap();
  await heading(jobs[1].title);
  await control('Switch to English').tap();
  await link('View job').tap();
  await control('Claim task').tap();
  await heading('Submit your work');
  assert.deepEqual(writes,['/api/session','/api/market/'+jobs[1].id+'/claim']);
  campaign=true;tasks=jobs.slice(0,1);
  await page.goto(process.env.DECK_PREVIEW_URL);
  const strip=page.locator('.job-slide:not([aria-hidden]) poster-strip');
  const count=strip.getByText('18 posters have already been put up.',{exact:true});
  await count.waitFor();
  await activeSlide.getByText('242 funded posters left',{exact:true}).waitFor();
  const rail=strip.locator('.poster-rail');
  assert.equal(await rail.isVisible(),false);

  gallery=Array.from({length:15},(_,index)=>`66666666-6666-4666-8666-6666666666${String(index).padStart(2,'0')}`);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.reload();
  await count.waitFor();
  await rail.scrollIntoViewIfNeeded();
  await rail.getByRole('img',{name:'Posted poster'}).first().waitFor();
  assert.equal(await rail.getByRole('img').count(),15);
  assert((await count.boundingBox()).y<(await rail.boundingBox()).y);
  await page.waitForFunction(()=>document.querySelector('.job-face .poster-rail')?.scrollLeft>0);
  await control('Pause photos').click();
  await control('Play photos').waitFor();
  await rail.focus();
  const at=await rail.evaluate(el=>el.scrollLeft);
  await rail.press('ArrowRight');
  await page.waitForFunction(x=>document.querySelector('.job-face .poster-rail').scrollLeft>x,at);
  // Tapping a photo zooms in on it, and View all opens the feed of every photo. Back, from the button, the browser or
  // Esc, goes back one view at a time and leaves the page as it was.
  const feed=page.locator('dialog.poster-feed'),zoom=feed.locator('.feed-zoom'),posts=feed.getByRole('button',{name:'Zoom in on photo',exact:true});
  await rail.getByRole('img',{name:'Posted poster'}).nth(2).click();
  await zoom.getByText('3 of 15',{exact:true}).waitFor();
  await zoom.getByRole('button',{name:'Zoom in',exact:true}).click();
  await zoom.getByText('Tap the photo to zoom out.',{exact:true}).waitFor();
  await zoom.getByRole('button',{name:'Back',exact:true}).click();
  await feed.waitFor({state:'detached'});
  await control('View all photos').click();
  await feed.getByText('15 photos',{exact:true}).waitFor();
  assert.equal(await posts.count(),15);
  await posts.nth(4).click();
  await zoom.getByText('5 of 15',{exact:true}).waitFor();
  await page.goBack();
  await zoom.waitFor({state:'hidden'});
  assert.equal(await feed.getByText('15 photos',{exact:true}).isVisible(),true);
  await page.keyboard.press('Escape');
  await feed.waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(()=>[history.state?.posterFeed,document.documentElement.style.overflow]),[undefined,'']);
  assert.equal(await page.locator('.job-position').textContent(),'1 of 2');
  await control('Cambiar a español').tap();
  await strip.getByText('Ya se colocaron 18 afiches.',{exact:true}).waitFor();
  await activeSlide.getByText('Quedan 242 afiches financiados',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);

  // Two originals fit on the phone. A full viewport of silent repeats must still
  // cover the far edge just before the sequence wraps back to its beginning.
  gallery=gallery.slice(0,2);
  await page.reload();await rail.scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('.poster-sequence[aria-hidden] img'));
  const seam=await rail.evaluate(q=>{
   const [first,tail]=q.children,cycle=tail.getBoundingClientRect().left-first.getBoundingClientRect().left;
   const photos=Array.from(first.children);
   return {cycle,view:q.clientWidth,repeated:tail.scrollWidth,
    wrapOrder:Array.from(tail.children).every((im,i)=>im.src===photos[i%photos.length].src),
    h:photos[0].getBoundingClientRect().height};
  });
  assert(seam.cycle<seam.view&&seam.repeated>=seam.view&&seam.wrapOrder);
  assert(Math.abs(seam.h-31.5)<1,'short mobile thumbs should be 25% smaller than 42px');
  await rail.focus();
  await rail.evaluate((q,cycle)=>{q.scrollLeft=cycle-3;q.closest('poster-strip').querySelector('button').click()},seam.cycle);
  await page.waitForFunction(()=>{const x=document.querySelector('.job-face .poster-rail').scrollLeft;return x>=1&&x<=5},{},{timeout:4000});
  await page.waitForFunction(()=>document.querySelector('.job-face .poster-rail').scrollLeft>=7,{},{timeout:4000});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>!document.querySelector('.poster-sequence[aria-hidden]'));
  const rest=await rail.evaluate(q=>q.scrollLeft);await page.waitForTimeout(180);
  assert.equal(await rail.evaluate(q=>q.scrollLeft),rest);
  assert.equal(await rail.locator('img').count(),2);
  assert.equal(await strip.locator('.poster-pause').isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log(name+' passed Cover Flow, Spanish, smaller thumbnails, continuous ticker seam, pause, photo feed and zoom, keyboard and reduced motion.');
 }finally{await browser.close()}
}

(async()=>{
 for(const [name,engine] of Object.entries({webkit,chromium}))await check(name,engine);
})().catch(error=>{console.error(error);process.exitCode=1});
