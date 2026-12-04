const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
;(async()=>{for(const [name,engine] of Object.entries({webkit,chromium})){
 const browser=await engine.launch({executablePath:process.env[name.toUpperCase()+'_BIN'],headless:true})
 try{const ctx=await browser.newContext({viewport:{width:375,height:667},isMobile:true});const p=await ctx.newPage(),posts=[],errors=[];p.on('pageerror',e=>errors.push(e.message))
 await p.goto(process.env.DECK_PREVIEW_URL);const origin=new URL(p.url()).origin
 const live={id:'44444444-4444-4444-8444-444444444444',title:'Prepaid test job',reward:200,details:'This is a fixture.',state:'published'};let scenario='empty';
 await p.route('**/api/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname;let result={}
 if(req.method()==='POST')posts.push(path)
 if(path==='/api/market')result={tasks:scenario==='empty'?[]:[live],paidOpen:true,mine:[],assigned:[]}
 else if(path.endsWith('/work'))result={state:'claimed',mine:true}
 else if(path==='/api/market/'+live.id)result={task:live}
 await route.fulfill({json:result})
 })
 await p.reload();const nameIs=t=>p.getByRole('heading',{name:t,exact:true}).waitFor()
 await nameIs('Put up a poster in Caracas');const accept=p.getByRole('button',{name:'Accept →'});const box=await accept.boundingBox();assert(box.y+box.height<=667)
 async function drag(dx){const r=await p.locator('.swipe-card').boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y,{steps:10});await p.mouse.up()}
 await drag(-90);await nameIs('You’ve seen every card');await p.getByText('Show passed jobs').click();await drag(90);await nameIs('Job accepted');await p.getByText('Submit sample proof').click();await nameIs('Proof submitted');await p.getByText('Approve sample work').click();await nameIs('Job complete');assert(!posts.length)
 await p.getByText('Replay poster job').click();await nameIs('Put up a poster in Caracas');await p.getByRole('link',{name:'Post a Task',exact:true}).click();await p.getByLabel('Task title').waitFor()
 scenario='live';await p.goto(origin+'/#home');await nameIs('Prepaid test job');await accept.click();await nameIs('Submit your work');assert.deepEqual(posts,['/api/session','/api/market/'+live.id+'/claim']);assert.deepEqual(errors,[]);console.log(name+' passed swipe both ways, pass recovery, three-stage practice, posting form and single live claim using fixtures.')
 }finally{await browser.close()}
}})().catch(e=>{console.error(e);process.exitCode=1})
