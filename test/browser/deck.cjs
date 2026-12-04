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
  let tasks=[],claimed=false;
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/**',async route=>{
   const {pathname}=new URL(route.request().url());
   const [, , resource,id,action]=pathname.split('/');
   if(route.request().method()==='POST')writes.push(pathname);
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
  assert.deepEqual(errors,[]);
  console.log(name+' passed Cover Flow browsing, wraparound, back navigation, Spanish, and explicit claim.');
 }finally{await browser.close()}
}

(async()=>{
 for(const [name,engine] of Object.entries({webkit,chromium}))await check(name,engine);
})().catch(error=>{console.error(error);process.exitCode=1});
