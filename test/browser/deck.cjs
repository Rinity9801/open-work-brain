const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
;(async()=>{for(const [name,engine] of Object.entries({webkit,chromium})){
 const browser=await engine.launch({executablePath:process.env[name.toUpperCase()+'_BIN'],headless:true})
 try{const ctx=await browser.newContext({viewport:{width:375,height:667},isMobile:true});const p=await ctx.newPage(),posts=[],errors=[];p.on('pageerror',e=>errors.push(e.message))
 const origin=process.env.DECK_PREVIEW_URL
 const live={id:'44444444-4444-4444-8444-444444444444',title:'Prepaid test job',reward:200,details:'This is a fixture.',state:'published'};let scenario='empty';
 await p.route('**/api/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname;let result={}
 if(req.method()==='POST')posts.push(path)
 if(path==='/api/market')result={tasks:scenario==='empty'?[]:[live],paidOpen:true,mine:[],assigned:[]}
 else if(path.endsWith('/work'))result={state:'claimed',mine:true}
 else if(path==='/api/market/'+live.id)result={task:live}
 await route.fulfill({json:result})
 })
 await p.goto(origin);const nameIs=t=>p.getByRole('heading',{name:t,exact:true}).waitFor()
 await nameIs('No paid jobs available');assert(!posts.length);scenario='live';await p.reload();await nameIs('Prepaid test job');const accept=p.getByRole('button',{name:'Accept →'});const box=await accept.boundingBox();assert(box.y+box.height<=667)
 async function drag(dx){const r=await p.locator('.swipe-card').boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y,{steps:10});await p.mouse.up()}
 await drag(-90);await nameIs('You’ve seen every card');await p.getByText('Show passed jobs').click();assert(!posts.length);await drag(90);await nameIs('Submit your work');assert.deepEqual(posts,['/api/session','/api/market/'+live.id+'/claim']);assert.deepEqual(errors,[]);console.log(name+' passed swipe both ways, pass recovery, empty paid board and a single funded claim using fixtures.')
 }finally{await browser.close()}
}})().catch(e=>{console.error(e);process.exitCode=1})
