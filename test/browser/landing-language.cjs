// Run against a local OpenWork preview that serves /landing, /about/ and the marketplace at /.
// BASE_URL=http://127.0.0.1:8787 node test/browser/landing-language.cjs
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {chromium, webkit, devices} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:8787').origin
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname), 'Use a local preview')
const profiles = [
  ['small-phone', webkit, 'iPhone SE', 320, 568],
  ['compact-iphone', webkit, 'iPhone SE', 375, 667],
  ['phone', webkit, 'iPhone 13', 390, 844],
  ['small-landscape', webkit, 'iPhone SE', 568, 320],
  ['landscape-phone', webkit, 'iPhone SE', 667, 375],
  ['landscape-iphone', webkit, 'iPhone 13', 844, 390],
  ['tablet-portrait', webkit, 'iPad (gen 7)', 768, 1024],
  ['tablet', webkit, 'iPad (gen 7)', 820, 1180],
  ['android', chromium, 'Pixel 7', 412, 915],
  ['compact-laptop', chromium, 'Desktop Chrome', 1024, 600],
  ['laptop', chromium, 'Desktop Chrome', 1280, 720],
  ['desktop', chromium, 'Desktop Chrome', 1440, 900],
]
const title = {en:'Freedom to earn. Work for freedom.', es:'Libertad para ganar dinero. Trabaja por la libertad.'}
const names = {
  en:['Source','Browse jobs','Post a task'],
  es:['Código','Explorar trabajos','Publicar una tarea'],
}
const target = {en:'Cambiar a español', es:'Switch to English'}
const switcher = '#language-switch'
const shots = process.env.LANDING_SCREENSHOTS
const normalize = s => s.trim().replace(/\s+/g,' ')

async function language(page, lang) {
  await page.getByRole('button',{name:target[lang],exact:true}).waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'),lang)
  assert.equal(await page.locator(switcher).getAttribute('lang'),lang === 'en' ? 'es' : 'en')
  assert.equal(await page.locator(switcher).innerText(),lang === 'en' ? 'Español' : 'English')
}
async function landing(page, lang) {
  await language(page,lang)
  assert.equal(normalize(await page.locator('h1').innerText()),title[lang])
  assert.equal(await page.title(),'OpenWork · '+title[lang])
  const [source,browse,post] = names[lang]
  for (const [label,host,route] of [[source,'github.com','/islandbitcoin/openwork'],[browse,'brain.openwork.works','/#home'],[post,'brain.openwork.works','/#post']]) {
    const link = page.getByRole('link',{name:label,exact:true})
    const url = new URL(await link.getAttribute('href'),'https://brain.openwork.works/landing')
    assert.equal(url.host,host)
    assert.equal(url.pathname+url.hash,route)
  }
  const image = page.locator('figure img')
  assert.deepEqual(await image.evaluate(async img => {
    await img.decode()
    return [new URL(img.currentSrc).pathname,img.naturalWidth,img.naturalHeight]
  }),['/about/media/fieldwork.webp',1440,960])
  await page.evaluate(() => document.fonts.ready.then(() => true))
  const failures = await page.evaluate(() => {
    const issues = []
    const check = (r,description) => {
      if (r.width <= 0 || r.height <= 0 || r.left < -1 || r.top < -1 || r.right > innerWidth+1 || r.bottom > innerHeight+1) issues.push(description+' outside viewport')
    }
    const elements = document.querySelectorAll('.brand, nav a, button, h1, .kicker, .lede, .sub, .actions a, figure img, figcaption')
    for (const el of elements) {
      const rect = el.getBoundingClientRect()
      check(rect,el.tagName+' '+el.textContent.trim())
      if (el.matches('a, button')) {
        if (!el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))) issues.push(el.textContent.trim()+' covered')
      }
      if (el.scrollWidth > el.clientWidth+1 || (getComputedStyle(el).overflowY !== 'visible' && el.scrollHeight > el.clientHeight+2)) issues.push(el.tagName+' clips content')
      if (el.matches('h1,.kicker,.lede,.sub,figcaption')) {
        const range = document.createRange();range.selectNodeContents(el)
        for(const box of range.getClientRects()) if(box.width && box.height) check(box,el.tagName+' text')
      }
    }
    // An adjacent label can overlap without blocking the center of either control.
    const boxes = [...document.querySelectorAll('header a, header button, .actions a')].map(el => el.getBoundingClientRect())
    for (const [i,a] of boxes.entries()) for (const b of boxes.slice(i+1)) {
      if (Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1) issues.push('overlapping controls')
    }
    if (document.documentElement.scrollWidth > innerWidth+1 || document.documentElement.scrollHeight > innerHeight+1) issues.push('document needs scrolling')
    return issues
  })
  assert.deepEqual(failures,[],page.url()+' '+lang+' '+JSON.stringify(page.viewportSize())+' '+failures.join(', '))
  return page.evaluate(() => ({
    copy:['.kicker','.lede','.sub','.slip-tag','.slip-title','.skip'].map(s=>document.querySelector(s).textContent.trim()),
    labels:['nav','.brand','figure img'].map(s=>{const e=document.querySelector(s);return e.getAttribute(s==='figure img'?'alt':'aria-label')}),
    meta:['meta[name=description]','meta[property=\"og:title\"]','meta[property=\"og:description\"]','meta[property=\"og:image:alt\"]'].map(s=>document.querySelector(s).content),
  }))
}

async function main() {
  if (shots) fs.mkdirSync(shots,{recursive:true})
  for (const engine of [webkit,chromium]) {
    const browser = await engine.launch({executablePath:engine===webkit?process.env.WEBKIT_BIN:process.env.CHROMIUM_BIN})
    try {
      for (const [name,,device,width,height] of profiles.filter(p=>p[1]===engine)) {
        const context = await browser.newContext({...devices[device],locale:'es-VE',viewport:{width,height},screen:{width,height},serviceWorkers:'block'})
        try {
          const errors=[]
          const page=await context.newPage()
          page.setDefaultTimeout(8000)
          page.on('pageerror',e=>errors.push(e.message))
          page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())})
          // The marketplace reads fixture data. Never send traffic to the public site or submit a request.
          await context.route('**/*',route=>{
            const req=route.request(), url=new URL(req.url())
            if (url.origin!==base || req.method()!=='GET') { errors.push('Unexpected request '+req.method()+' '+url.href);return route.abort() }
            if (url.pathname.startsWith('/api/')) return route.fulfill({json:url.pathname==='/api/market'?{tasks:[],paidOpen:false}:{}})
            return route.continue()
          })
          await page.goto(base+'/landing')
          const spanish=await landing(page,'es')
          if(shots) await page.screenshot({path:path.join(shots,name+'-es.png'),scale:'css'})
          if(name==='desktop'){
            for(let i=0;i<8 && !await page.locator(switcher).evaluate(e=>e===document.activeElement);i++) await page.keyboard.press('Tab')
            assert(await page.locator(switcher).evaluate(e=>e===document.activeElement),'Reach the switch by tabbing')
            await page.keyboard.press('Enter')
          } else await page.locator(switcher).click()
          const english=await landing(page,'en')
          for(const key of ['copy','labels','meta']) {
            for(let i=0;i<spanish[key].length;i++) {
              assert(spanish[key][i] && english[key][i])
              assert.notEqual(spanish[key][i],english[key][i],key+' item '+i+' should translate')
            }
          }
          if(shots) await page.screenshot({path:path.join(shots,name+'-en.png'),scale:'css'})
          assert.equal(await page.evaluate(()=>localStorage.getItem('ow.language')),'en')
          await page.reload()
          await language(page,'en')
          await page.goto(base+'/about/')
          await landing(page,'en')
          await page.getByRole('link',{name:names.en[1],exact:true}).click()
          await page.waitForURL(base+'/#home')
          await language(page,'en')
          await page.locator(switcher).click()
          await language(page,'es')
          await page.goto(base+'/about/')
          assert.deepEqual(await landing(page,'es'),spanish)
          assert.deepEqual(errors,[])
          console.log(name+' '+width+'×'+height+' both languages fit, both routes and marketplace preference verified')
        }finally{await context.close()}
      }
      const page = await browser.newPage({locale:'en-US'})
      page.setDefaultTimeout(8000)
      const errors=[]
      page.on('pageerror',e=>errors.push(e.message))
      await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage unavailable','SecurityError')}}))
      await page.goto(base+'/landing')
      await language(page,'en')
      await page.locator(switcher).focus()
      await page.keyboard.press('Space')
      await language(page,'es')
      await page.reload()
      await language(page,'en')
      assert.deepEqual(errors,[])
      console.log(engine.name()+': storage denied, English locale default and keyboard switch verified')
    }finally{await browser.close()}
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
