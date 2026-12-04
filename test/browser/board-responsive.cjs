// Serve the real board, League and planner pages with read-only, local fixture data.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const {chromium, webkit} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const origin = 'http://127.0.0.1';
const publicDir = path.resolve(__dirname, '../../public');
const photo = '12345678-0000-4000-8000-000000000000';
const routes = {'/':'market.html', '/league':'index.html', '/planner':'planner.html'};

async function run(name, engine) {
  const browser = await engine.launch({executablePath:process.env[name.toUpperCase()+'_BIN']});
  try {
    for (const [width,height] of [[320,568],[360,640],[375,667],[390,640],[390,844],[430,932],[460,680],[461,680],[560,800],[561,800],[1280,900]]) {
      const mobile=width<600;
      const page=await browser.newPage({viewport:{width,height},locale:'en-US',isMobile:mobile,hasTouch:mobile});
      page.setDefaultTimeout(5000);
      const errors=[];
      let signedIn=false;
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*', async route=>{
        const req=route.request(),url=new URL(req.url()),p=url.pathname;
        if (url.protocol==='blob:'&&url.origin===origin) return route.continue();
        if (url.origin!==origin||req.method()!=='GET') {
          errors.push('Unexpected request '+req.method()+' '+p);
          return route.abort();
        }
        const data={
          '/api/nostr/status':{signedIn},
          '/api/market':{paidOpen:true,tasks:[],mine:[],assigned:[]},
          '/api/caracas':{state:'published',placementsRemaining:127},
          '/api/caracas/gallery':{approved:112,photos:[photo,photo.replace(/0$/,'1')]},
          '/api/impressions':{funded:true,remaining:5},
          '/api/planner/availability':{signInRequired:true}
        };
        if (data[p]) return route.fulfill({json:data[p]});
        if (p.startsWith('/api/caracas/gallery/')) return route.fulfill({path:path.join(publicDir,'afiche-libertad.jpg')});
        if (p.startsWith('/api/')) return route.fulfill({status:404,json:{}});
        const file=path.resolve(publicDir,routes[p]||'.'+p);
        if (!file.startsWith(publicDir+path.sep)) return route.abort();
        return route.fulfill({path:file});
      });
      const brand=page.locator('.ow-header .brand'),account=page.locator('[data-account]'),add=page.locator('.add-trigger'),menu=page.getByRole('menu');
      const shot=async label=>{
        if (!process.env.BOARD_SHOTS) return;
        await fs.mkdir(process.env.BOARD_SHOTS,{recursive:true});
        await page.screenshot({path:path.join(process.env.BOARD_SHOTS,[name,width,height,label].join('-')+'.png')});
      };
      await page.goto(origin);
      const face=page.locator('.job-slide:not([aria-hidden]) .job-face');
      await face.locator('.poster-rail img').first().waitFor();
      for(const es of [false,true]){
        if(es) await page.locator('#language-switch').click();
        await page.getByRole('link',{name:es?'Iniciar sesión con Nostr':'Sign in with Nostr',exact:true}).waitFor();
        assert.equal((await account.innerText()).trim(),es?(width<=560?'Iniciar sesión':'Iniciar sesión con Nostr'):(width<=560?'Sign in':'Sign in with Nostr'));
        const m=await page.evaluate(()=>{
          const rect=e=>{const r=e.getBoundingClientRect();return {x:r.left,y:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height}};
          const face=document.querySelector('.job-slide:not([aria-hidden]) .job-face'),details=face.querySelector('.deck-detail');
          return {page:document.documentElement.scrollWidth,header:rect(document.querySelector('.ow-header')),
            targets:[...document.querySelectorAll('.ow-header .brand,.ow-header #language-switch,.ow-header [data-account],.ow-header .add-trigger')].map(rect),
            card:rect(face.closest('article')),contents:[...face.querySelectorAll('.row,h2,.deck-detail,.state,.job-media,.poster-strip-heading,.poster-rail')].map(rect),
            textHeight:[details.clientHeight,details.scrollHeight],copy:rect(details.closest('.job-copy')),detail:rect(details),state:rect(face.querySelector('.state'))};
        });
        if(name==='webkit'&&((width===320&&es)||(width===390&&height===640&&!es))) console.log('Layout '+width+'×'+height+' '+(es?'ES':'EN')+' '+JSON.stringify({headerHeight:m.header.h,cardWidth:m.card.w,controlsTop:m.targets.map(c=>c.y),textHeight:m.textHeight}));
        const msg=name+' '+width+'×'+height+' '+(es?'ES':'EN')+' ';
        assert(m.page<=width,msg+'page overflow');
        for(const [i,b] of m.targets.entries()){
          assert(b.w>=44&&b.h>=44&&b.x>=0&&b.r<=width,msg+'tap target '+i+' '+JSON.stringify(b));
          assert(Math.abs((b.y+b.b)/2-(m.targets[0].y+m.targets[0].b)/2)<=1,msg+'wrapped header control '+i);
          if(i) assert(b.x>=m.targets[i-1].r,msg+'overlapping header controls');
        }
        for(const b of m.contents) assert(b.x>=m.card.x&&b.r<=m.card.r+1&&b.y>=m.card.y&&b.b<=m.card.b+1,msg+'card content overflows');
        assert(m.textHeight[1]<=m.textHeight[0]+1,msg+'campaign instructions truncated '+m.textHeight);
        assert(m.detail.y>=m.copy.y-1&&m.state.b<=m.copy.b+1,msg+'campaign copy clipped '+JSON.stringify([m.copy,m.detail,m.state]));
        if(name==='webkit'&&((width===390&&height===640)||width===320||width===1280)) await shot(es?'es':'en');
        await add.focus();await add.press('ArrowDown');
        const items=menu.getByRole('menuitem');
        assert(await items.first().evaluate(e=>e===document.activeElement));
        const menuBox=await menu.boundingBox();
        assert(menuBox.x>=0&&menuBox.x+menuBox.width<=width,msg+'menu offscreen');
        for (const item of await items.all()) {
          const box=await item.boundingBox();
          assert(box.width>=44&&box.height>=44,msg+'small menu item');
          assert(await item.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}),msg+'menu item covered');
        }
        await items.first().press('ArrowDown');assert(await items.last().evaluate(e=>e===document.activeElement));
        await items.last().press('Escape');assert(await menu.isHidden());assert(await add.evaluate(e=>e===document.activeElement));
      }
      if(width===320||width===1280) {
        await page.locator('.job-view').click();await page.waitForURL('**/#caracas-posters');await page.locator('.campaign-overview').waitFor();
        await brand.click();await page.locator('.job-carousel').waitFor();
        await add.click(); await menu.getByRole('menuitem').first().click();
        await page.waitForURL('**/#post'); await page.locator('.template-choices').waitFor();
        await brand.click(); await page.locator('.job-carousel').waitFor();
        await add.click(); await menu.getByRole('menuitem').last().click();
        await page.waitForURL('**/planner#brief'); await page.locator('a[href*="planner-brief"]').waitFor();
        await page.goto(origin);await account.click();
        await page.waitForURL('**/league#signin');await page.getByRole('heading',{name:'Iniciar sesión con Nostr',exact:true}).waitFor();
        signedIn=true;await page.goto(origin);await page.getByRole('link',{name:'Tú',exact:true}).waitFor();
        assert.equal(await account.getAttribute('href'),'/league#you');
      }
      assert.deepEqual(errors,[]);
      console.log(name+' '+width+'×'+height+' EN/ES passed');
      await page.close();
    }
  } finally {await browser.close()}
}
(async()=>{for(const [name,engine] of Object.entries({chromium,webkit})) await run(name,engine)})().catch(e=>{console.error(e);process.exitCode=1});
