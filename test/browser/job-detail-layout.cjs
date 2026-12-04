// Serve public/ locally and set DECK_PREVIEW_URL to its market.html. No remote data or writes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const base=process.env.DECK_PREVIEW_URL,shots=process.env.DETAIL_SCREENSHOTS;
const photos=Array.from({length:48},(_,i)=>'11111111-1111-4111-8111-'+String(i).padStart(12,'0'));
const taskId=photos[0],taskTitle='communitynoticeboard'.repeat(6);
const campaignTitle={en:'Put up a poster calling for the release of political prisoners',es:'Coloca un afiche por la libertad de los presos políticos'};

async function check(name,engine,thumbs){
 const browser=await engine.launch({executablePath:process.env[name.toUpperCase()+'_BIN']});
 try{
  for(const [width,height] of [[320,667],[390,844],[850,900],[1440,900]]){
   for(const lang of ['es','en']){
    const page=await browser.newPage({viewport:{width,height},locale:lang==='es'?'es-VE':'en-US',isMobile:width<500,hasTouch:width<500});
    try{
     const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(7000);
     await page.route('**/api/**',route=>{
      const req=route.request(),p=new URL(req.url()).pathname;
      assert.equal(req.method(),'GET');
      if(p.startsWith('/api/caracas/gallery/'))return route.fulfill({contentType:'image/png',body:thumbs[Number(p.slice(-3))%thumbs.length]});
      const data={
       '/api/caracas/gallery':{approved:48,photos},
       '/api/caracas':{state:'published',count:250,approved:48,fundedCount:250,placementsRemaining:202,participantCount:135,unitSats:1900,areas:[],city:'venezuela'},
       '/api/nostr/status':{signedIn:false},'/api/impressions':{funded:true,remaining:4},
       ['/api/market/'+taskId]:{task:{id:taskId,title:taskTitle,reward:1000,details:'An unbroken reference '+('x'.repeat(120)),media:[],state:'published'}},
       ['/api/market/'+taskId+'/work']:{state:'published',mine:false}
      };
      assert(Object.hasOwn(data,p),'unexpected API call '+p);return route.fulfill({json:data[p]});
     });
     await page.goto(base+'#caracas-posters');
     await page.getByRole('heading',{name:campaignTitle[lang],exact:true}).waitFor();
     await page.getByRole('button',{name:lang==='es'?'Aceptar trabajo':'Accept job',exact:true}).waitFor();
     await page.locator('.poster-map').waitFor();await page.locator('.poster-rail img').first().waitFor();
     await page.locator('.poster-rail').scrollIntoViewIfNeeded();
     await page.waitForFunction(()=>document.querySelector('.poster-rail img')?.naturalWidth===160);
     await page.evaluate(()=>window.scrollTo(0,0));
     // Both the player and the native poster image must fit the actual portrait footage.
     const natural=await page.locator('.campaign-video').evaluate(async v=>{
      const im=new Image();im.src=v.poster;await im.decode();return im.naturalWidth/im.naturalHeight;
     });
     const layout=await page.evaluate(()=>{
      const q=s=>document.querySelector(s),rect=el=>el.getBoundingClientRect();
      const main=q('main'),hero=q('.campaign-overview'),vid=q('.campaign-video'),rail=q('.poster-rail');
      const fits=(box,el)=>{
       const c=rect(box),r=rect(el),s=getComputedStyle(box);
       return r.left>=c.left+parseFloat(s.paddingLeft)-1.1&&r.right<=c.right-parseFloat(s.paddingRight)+1.1;
      };
      const failures=[];
      for(const el of main.querySelectorAll('h1,.card'))if(!fits(main,el))failures.push(el.tagName+' outside main');
      for(const el of main.querySelectorAll('h2,.card p,.card li,.action,video,poster-strip,.poster-strip-heading,.poster-rail,.poster-map,.map-caption')){
       if(el.getClientRects().length&&!fits(el.closest('.card')||main,el))failures.push(el.className||el.tagName);
      }
      for(const el of main.querySelectorAll('h1,h2,.card li,.card p,.action')){
       if(!el.getClientRects().length)continue;
       if(el.scrollWidth>el.clientWidth+1||el.scrollHeight>el.clientHeight+1)failures.push('clipped '+el.tagName);
       const range=new Range();range.selectNodeContents(el);
       for(const r of range.getClientRects())if(r.right>rect(el).right+1.1||r.left<rect(el).left-1.1)failures.push('text outside '+el.tagName);
      }
      return {failures,hero:Math.round(hero.clientWidth),rail:rail.clientWidth,railScroll:rail.scrollWidth,
       video:rect(vid).width/rect(vid).height,font:parseFloat(getComputedStyle(q('h1')).fontSize),
       page:document.documentElement.scrollWidth,viewport:innerWidth,photos:rail.firstElementChild.children.length};
     });
     const label=[name,width,lang].join('-');
     if(shots){fs.mkdirSync(shots,{recursive:true});await page.screenshot({path:path.join(shots,label+'.png'),fullPage:true})}
     assert.deepEqual(layout.failures,[],label+' '+JSON.stringify(layout));
     assert.equal(layout.page,layout.viewport,label);assert.equal(layout.photos,48);
     assert(layout.railScroll>layout.rail*2&&layout.rail<=layout.hero,label+' gallery');
     assert(Math.abs(layout.video-natural)<.02,label+' portrait ratio '+layout.video);
     assert(layout.font>=24&&layout.font<=38,label+' heading size '+layout.font);
     await page.goto(base+'#task/'+taskId);
     await page.getByRole('heading',{name:taskTitle,exact:true}).waitFor();
     const within=()=>page.evaluate(()=>{const main=document.querySelector('main'),r=main.getBoundingClientRect();return [...main.querySelectorAll('h1,.card,.action,input[type=file]')].filter(el=>el.getClientRects().length).every(el=>{const b=el.getBoundingClientRect();return b.left>=r.left&&b.right<=r.right+.5&&el.scrollWidth<=el.clientWidth+1})});
     assert(await within(),label+' long requester title and action');
     await page.goto(base+'#first-impressions');await page.locator('input[type=file]:visible').waitFor();
     assert(await within(),label+' video job title and upload');assert.deepEqual(errors,[]);
     console.log(label+' contained title, cards, text, controls, portrait player, scrolling gallery, instructions and map.');
    }finally{await page.close()}
   }
  }
 }finally{await browser.close()}
}

(async()=>{
 assert(base,'DECK_PREVIEW_URL is required');
 assert(['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname),'A local preview is required');
 const {thumbnail}=await import('../../src/poster-thumb.js');
 const thumbs=['es-original.jpg','en-oneword.jpg'].map(f=>Buffer.from(thumbnail(fs.readFileSync(path.join(__dirname,'../fixtures/poster-vision',f)))));
 for(const [name,engine] of Object.entries({chromium,webkit}))await check(name,engine,thumbs);
})().catch(e=>{console.error(e);process.exitCode=1});
