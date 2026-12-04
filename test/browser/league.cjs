// Local fixture for the single-player League and You tabs. Every /api/* call is answered here.
const engine=process.env.LEAGUE_ENGINE||'chromium',browserType=require(process.env.PLAYWRIGHT_CORE||'playwright-core')[engine]
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const dir=path.resolve(__dirname,'../../public')
const status={level:2,places:1,books:0,firstPlace:null,missions:[],earned:500,pending:1,history:[1,2,3,4].map(i=>({mission:'place',state:'accepted',amount:10*i}))}
const wallet={available:500,withdrawable:500,payouts:[{amount:100,state:'pending'}],amountlessSupported:false}
const tier={name:'Novice',icon:'✳',at:0,next:{name:'Archivist',at:1000},toGo:900,progress:.1}
const me={signedIn:true,handle:null,showName:false,showNickname:false,alias:null,shownAs:'A Novice',tier,xp:{total:100,week:100},rank:{week:null,allTime:null},streak:{days:2,today:true},work:{places:10,pages:0,answers:0,tasks:0,posters:0},posted:{drafts:0,live:0,completed:0},skills:[{name:'Photography',what:'Sharp photos.',count:10,need:5,earned:true,open:true}],rules:{posterWeeklyCap:300,marketWeeklyCap:900,tiers:[]}}
const row=(rank,name,xp,mine)=>({rank,name,tier:'Novice',icon:'✳',xp,...(mine?{me:true}:{})})
const myNickname={emoji:'🦉',en:'Gentle Owl 41',es:'Búho Gentil 41'}
const week={ago:0,start:new Date(Date.now()-86400000).toISOString(),end:new Date(Date.now()+86400000).toISOString()}
const five=[{...row(1,'A Novice',400),alias:{emoji:'🦊',en:'Swift Fox 27',es:'Zorro Veloz 27'}},row(2,'maya_scans',300),row(3,'A Novice',200),row(4,'A Novice',150),row(5,'You',100,true)]
const boards={
 // Ranked 5th of 5: the chase names #4 and the gap to the podium.
 fifth:{week,posterWeeklyCap:300,marketWeeklyCap:900,workers:5,rows:five,me:{rank:5,xp:100,of:5,toNext:51,nextRank:4,tied:false,toTop3:101}},
 // Ranked 80th: only the top rows are sent, so the rank to pass comes from the server, not the last row shown.
 far:{week,posterWeeklyCap:300,marketWeeklyCap:900,workers:80,rows:five.slice(0,4),me:{rank:80,xp:20,of:80,toNext:6,nextRank:79,tied:false,toTop3:181}},
 // Two workers share #1: no "You lead" for a tie.
 tied:{week,posterWeeklyCap:300,marketWeeklyCap:900,workers:3,rows:[row(1,'A Novice',400),row(1,'You',400,true),row(3,'A Novice',100)],me:{rank:1,xp:400,of:3,toNext:0,nextRank:null,tied:true,toTop3:0}},
}
let board='fifth',meFails=false,reviewer=false,signed=false;const calls=[],saves=[]
const server=http.createServer(async(req,res)=>{
 const p=new URL(req.url,'http://localhost').pathname
 if(p.startsWith('/api/')){
  calls.push(p); if(p==='/api/nostr/login')signed=true;
  res.setHeader('content-type','application/json')
  if(p==='/api/me'&&req.method==='POST'){
   let raw='';for await(const chunk of req)raw+=chunk;
   const data=JSON.parse(raw);saves.push(data);
   if(!signed||data.showName&&(!data.handle||data.showNickname)){res.statusCode=400;return res.end(JSON.stringify({error:'Choose a name before showing it.'}))}
   Object.assign(me,data,{alias:data.showNickname?myNickname:null,shownAs:data.showName?data.handle:'A Novice'});
  }
  const out=p==='/api/market'?{tasks:[],paidOpen:true}:p==='/api/nostr/status'?{signedIn:signed,taskMap:reviewer}:p==='/api/status'?status:p==='/api/wallet/balance'?wallet:p==='/api/league'?boards[board]:p==='/api/ranks'?five:p==='/api/me'?me:{}
  if(p==='/api/me'&&meFails){res.statusCode=500;return res.end(JSON.stringify({error:'League unavailable.'}))}
  return res.end(JSON.stringify(out))
 }
 const f=path.join(dir,p==='/'?'market.html':p==='/league'?'index.html':p.slice(1));if(!f.startsWith(dir+'/')||!fs.existsSync(f)){res.writeHead(404);return res.end()}
 res.setHeader('content-type',({'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.html':'text/html'})[path.extname(f)]||'text/plain');fs.createReadStream(f).pipe(res)
})
;(async()=>{await new Promise(ok=>server.listen(0,'127.0.0.1',ok));const browser=await browserType.launch({executablePath:process.env[engine.toUpperCase()+'_BIN'],headless:true});try{
 const ctx=await browser.newContext({viewport:{width:375,height:667},isMobile:true}),pg=await ctx.newPage(),errors=[];pg.on('pageerror',e=>errors.push(e.message))
 const url='http://127.0.0.1:'+server.address().port
 // (1) /league#earnings opens You at the Earnings card: tier card first, then balance and the withdraw form, in view.
 await pg.addInitScript(()=>{window.nostr={signEvent:async e=>({...e,sig:'fixture'})}})
 await pg.goto(url+'/#home')
 await pg.locator('header').getByRole('link',{name:'Sign in with Nostr'}).waitFor()
 assert.equal(await pg.locator('a[href*="#league"]').count(),0)
 const homeHeader=pg.locator('header'),plus=homeHeader.locator('.add-trigger')
 for(const width of [320,375,390]){
  await pg.setViewportSize({width,height:667})
  for(const lang of ['en','es']){
   assert.equal(await pg.locator('html').getAttribute('lang'),lang)
   const rect=await plus.boundingBox()
   assert(rect&&rect.x>=0&&rect.x+rect.width<=width&&rect.width>=44&&rect.height>=44,'visible + button at '+width+'px in '+lang)
   await plus.click()
   const items=homeHeader.getByRole('menuitem')
   assert.equal(await items.count(),2)
   for(const item of await items.all()){
    const r=await item.boundingBox();assert(r&&r.x>=0&&r.x+r.width<=width,'menu fits at '+width+'px in '+lang)
   }
   await pg.keyboard.press('Escape');await homeHeader.getByRole('menu').waitFor({state:'hidden'})
   if(process.env.LEAGUE_PROOF_DIR&&width===320)await homeHeader.screenshot({path:path.join(process.env.LEAGUE_PROOF_DIR,'home-header-'+lang+'-320.png')})
   await pg.locator('#language-switch').click()
  }
 }
 await pg.setViewportSize({width:375,height:667})
 for(const hash of ['you','earnings']){
  await pg.goto(url+'/league#'+hash)
  await pg.getByRole('heading',{name:'Sign in with Nostr'}).waitFor()
  assert.equal(await pg.locator('#earnings').count(),0)
 }
 assert(!calls.some(p=>['/api/status','/api/me','/api/wallet/balance'].includes(p)))
 await pg.getByRole('button',{name:'Sign in with Nostr',exact:true}).click()
 await pg.getByRole('heading',{name:'500 sats available'}).waitFor()
 assert(calls.includes('/api/nostr/login'));assert.equal(new URL(pg.url()).hash,'#earnings')
 assert.equal(await pg.locator('#heading').textContent(),'You')
 assert.equal(await pg.locator('nav [aria-current=page]').textContent(),'You')
 assert.match(await pg.locator('#earnings').evaluate(e=>e.previousElementSibling.textContent),/NOVICE.*100 XP · 100 this week/)
 await pg.getByLabel('Lightning invoice').waitFor();await pg.getByRole('button',{name:'Withdraw'}).waitFor()
 await pg.getByRole('button',{name:'Check payment status'}).waitFor()
 assert.equal(await pg.locator('#earnings details summary').textContent(),'Earlier work (1)')
 const box=await pg.locator('#earnings').evaluate(e=>{const r=e.getBoundingClientRect();return {top:r.top,h:innerHeight,scrolled:scrollY}})
 assert.ok(box.scrolled>0&&box.top>=0&&box.top<box.h/2,'Earnings card scrolled into view: '+JSON.stringify(box))
 assert.equal(await pg.getByRole('link',{name:'Task map',exact:true}).count(),0)
 assert.equal(await pg.locator('header').getByRole('link',{name:'League',exact:true}).count(),0)
 // The signed-in homepage leads to the League through You, with no separate trophy.
 await pg.goto(url+'/#home');await pg.locator('header').getByRole('link',{name:'You',exact:true}).click()
 await pg.getByRole('heading',{name:'Your name'}).waitFor()
 assert.equal(await pg.locator('header a[href*="#league"]').count(),0)
 const settings=pg.locator('section').filter({has:pg.locator('.league-name-options')})
 const radio=label=>settings.getByRole('radio',{name:label,exact:true})
 async function fits(){
  assert.ok(await settings.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth&&[...e.querySelectorAll('label,legend,button')].every(n=>n.getBoundingClientRect().right<=innerWidth)), 'settings fit at '+(await pg.viewportSize()).width+'px')
 }
 assert(await radio('Show only my tier').isChecked());assert.equal(await settings.locator('.nick').count(),0)
 await settings.getByRole('textbox').fill('Photography')
 await radio('Show an animal nickname').check()
 assert.equal(saves.length,0);assert.equal(await settings.locator('.nick').count(),0)
 await settings.getByRole('button',{name:'Save changes'}).click()
 await settings.getByText(myNickname.en,{exact:true}).waitFor()
 assert.deepEqual(saves.at(-1),{handle:'Photography',showName:false,showNickname:true})
 await pg.reload();await settings.getByText(myNickname.en,{exact:true}).waitFor()
 assert(await radio('Show an animal nickname').isChecked())
 await pg.setViewportSize({width:320,height:640});await pg.locator('#language-switch').click()
 await settings.getByText(myNickname.es,{exact:true}).waitFor();await fits()
 assert.equal(await settings.getByRole('textbox').inputValue(),'Photography')
 assert.equal(await settings.getByText(myNickname.en,{exact:true}).isVisible(),false)
 assert(await radio('Mostrar un apodo de animal').isChecked())
 if(process.env.LEAGUE_PROOF_DIR)await settings.screenshot({path:path.join(process.env.LEAGUE_PROOF_DIR,'nickname-setting-es-320.png')})
 await radio('Mostrar mi nombre en la clasificación').check();await settings.getByRole('button',{name:'Guardar cambios'}).click()
 await settings.getByText('Photography',{exact:true}).waitFor();assert.equal(await settings.locator('.nick').count(),0)
 assert.deepEqual(saves.at(-1),{handle:'Photography',showName:true,showNickname:false})
 await radio('Mostrar solo mi nivel').check();await settings.getByRole('button',{name:'Guardar cambios'}).click()
 await settings.getByText('Principiante',{exact:true}).waitFor()
 assert.deepEqual(saves.at(-1),{handle:'Photography',showName:false,showNickname:false})
 await pg.reload();await settings.getByText('Principiante',{exact:true}).waitFor()
 assert(await radio('Mostrar solo mi nivel').isChecked());assert.equal(await settings.getByRole('textbox').inputValue(),'Photography')
 assert.equal(await settings.locator('.nick').count(),0)
 await pg.locator('#language-switch').click();await settings.getByText('A Novice',{exact:true}).waitFor();await fits()
 await pg.setViewportSize({width:375,height:667})
 reviewer=true;await pg.reload();await pg.getByRole('link',{name:'Task map',exact:true}).waitFor()
 // (2) Ranks: podium of 3, the other 2 in the list, YOU on the viewer's row and the chase text.
 await pg.getByRole('link',{name:'League',exact:true}).click()
 await pg.locator('.podium .spot').nth(2).waitFor()
 assert.equal(await pg.locator('.podium .spot').count(),3);assert.equal(await pg.locator('.ranklist .rankrow').count(),2)
 assert.equal(await pg.locator('.rankrow.me .you-chip').textContent(),'YOU');assert.equal(await pg.locator('.you-chip').count(),1)
 assert.equal(await pg.locator('.league-hero .chase').textContent(),'51 XP to pass #4 · 101 to the podium')
 // A nickname replaces "A Novice", with its animal as the avatar, in the page's language.
 assert.equal(await pg.getByText('Swift Fox 27',{exact:true}).isVisible(),true);assert.equal(await pg.getByText('Zorro Veloz 27',{exact:true}).isVisible(),false)
 assert.equal(await pg.locator('.podium .place-1 .avatar').textContent(),'🦊')
 assert.equal(await pg.locator('.podium .place-3 .avatar').textContent(),'✳')
 assert.equal(await pg.locator('.podium .place-3 .nick').count(),0)
 await pg.locator('#language-switch').click()
 await pg.getByText('Te faltan 51 XP para superar al puesto 4 · 101 para llegar al podio').waitFor()
 assert.equal(await pg.getByText('Zorro Veloz 27',{exact:true}).isVisible(),true);assert.equal(await pg.getByText('Swift Fox 27',{exact:true}).isVisible(),false)
 await pg.getByText('Principiante',{exact:true}).first().waitFor()
 assert.equal(await pg.getByText('maya_scans',{exact:true}).count(),1)
 await pg.getByRole('button',{name:'Histórico'}).click()
 // (2b) The board links to the guide, which reads the weekly caps from /api/me.
 await pg.getByRole('link',{name:'Cómo funciona la liga'}).click()
 await pg.getByRole('heading',{name:'Cómo funciona la liga'}).waitFor()
 await pg.setViewportSize({width:320,height:640})
 for(const guide of [
  {lang:'es',title:'Cómo ganar XP',jobs:'Tareas publicadas en el tablero',rows:[['Campaña de afiches en Venezuela','10 XP por afiche'],['Demo pagada en la sede y tarea de afiches de la sala','10 XP por foto'],['Prueba privada en la sede y testimonios en video','0 XP']],values:'En las tareas de afiches ganas hasta 10 XP por afiche aprobado. En las demás, ganas hasta 20 XP por tarea.',example:'En ambos casos, el límite es de 1 XP por cada sat de la recompensa total. Si una tarea paga 5 sats por colocar 2 afiches, ganas 5 XP en total.',cap:'Cada semana cuentan como máximo 300 XP de las tareas de un mismo solicitante, y 900 sumando todos los solicitantes.',shared:'La campaña en Venezuela, la demo pagada en la sede y la tarea de afiches de la sala cuentan como un solo solicitante.'},
  {lang:'en',title:'How to earn XP',jobs:'Jobs posted on the task board',rows:[['Venezuela poster campaign','10 XP per poster'],['Paid venue demo and room poster job','10 XP per photo'],['Private venue test and video testimonials','0 XP']],values:'Poster jobs earn up to 10 XP per approved poster. Other jobs earn up to 20 XP per job.',example:'Both are limited to 1 XP per sat of the total job reward. If a job pays 5 sats for 2 posters, you earn 5 XP in total.',cap:'At most 300 XP a week counts from any one requester’s jobs, and 900 from all requesters together.',shared:'The Venezuela campaign, paid venue demo and room poster job count as one requester.'},
 ]){
  await pg.getByText(guide.lang==='en'?'On the board you appear as your tier, like “A Novice”.':'En la clasificación apareces con tu nivel, como “Principiante”.',{exact:true}).waitFor()
  await pg.getByText(guide.lang==='en'?/In You, you can choose an animal nickname/:/En Tú puedes elegir un apodo de animal/).waitFor()
  const card=pg.locator('section').filter({has:pg.getByRole('heading',{name:guide.title,exact:true})})
  await card.getByRole('heading',{name:guide.jobs,exact:true}).waitFor()
  assert.deepEqual(await card.locator('.skill').evaluateAll(rows=>rows.map(r=>[r.querySelector('b').textContent,r.querySelector('.tag').textContent])),guide.rows)
  for(const copy of [guide.values,guide.example,guide.cap,guide.shared])await pg.getByText(copy,{exact:true}).waitFor()
  assert.ok(await card.evaluate(c=>{const b=c.getBoundingClientRect();return b.left>=0&&b.right<=320&&[...c.querySelectorAll('*')].every(e=>{const r=e.getBoundingClientRect();return r.left>=b.left&&r.right<=b.right&&e.scrollWidth<=e.clientWidth+1})}),guide.lang+' guide fits a 320px screen')
  await pg.locator('#language-switch').click()
 }
 await pg.setViewportSize({width:375,height:667})
 await pg.getByRole('button',{name:'Tú',exact:true}).click()
 await pg.getByRole('heading',{name:'500 sats disponibles'}).waitFor()
 await pg.getByLabel('Factura Lightning').fill('invalid')
 await pg.getByText('Usa una factura Lightning.').waitFor()
 await pg.getByText('Fotografía',{exact:true}).waitFor()
 await pg.getByText('Recuperación de cuenta',{exact:true}).waitFor()
 await pg.locator('#language-switch').click()
 // Beyond the rows sent, the chase uses the server's nextRank.
 board='far';await pg.getByRole('button',{name:'You',exact:true}).click();await pg.getByRole('heading',{name:'500 sats available'}).waitFor()
 await pg.getByRole('link',{name:'League',exact:true}).click();await pg.locator('.league-hero .chase').waitFor()
 assert.equal(await pg.locator('.league-hero .chase').textContent(),'6 XP to pass #79 · 181 to the podium')
 // A shared #1 is a tie, not a lead.
 board='tied';await pg.getByRole('button',{name:'You',exact:true}).click();await pg.getByRole('heading',{name:'500 sats available'}).waitFor()
 await pg.getByRole('link',{name:'League',exact:true}).click();await pg.locator('.league-hero .chase').waitFor()
 assert.equal(await pg.locator('.league-hero .chase').textContent(),'You’re tied for #1. One more task takes the crown!')
 // (3) /api/me failing still leaves the balance and the withdraw form on You.
 meFails=true;await pg.goto('about:blank');await pg.goto(url+'/league#earnings')
 await pg.getByRole('heading',{name:'500 sats available'}).waitFor()
 await pg.getByLabel('Lightning invoice').waitFor();await pg.getByRole('button',{name:'Withdraw'}).waitFor()
 assert.equal(await pg.getByRole('button',{name:'Try again'}).count(),0);assert.equal(await pg.getByRole('heading',{name:'Your name'}).count(),0)
 assert.deepEqual(errors,[]);console.log(engine+' passed. The mobile + menu at 320/375/390px in EN/ES, League access through You, all three saved name choices, bilingual nicknames and the 320px Spanish settings passed. The bilingual XP guide, standings and Earnings fallback also passed.')
}finally{await browser.close();server.close()}})().catch(e=>{console.error(e);process.exitCode=1})
