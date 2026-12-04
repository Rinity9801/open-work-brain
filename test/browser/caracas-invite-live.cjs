// Read-only verification. Never join a live job or touch a wallet.
const { chromium,webkit }=require(process.env.PLAYWRIGHT_CORE||'playwright-core'),assert=require('node:assert/strict')
;(async()=>{for(const [name,engine] of Object.entries({webkit,chromium})){
 const b=await engine.launch({executablePath:process.env[name.toUpperCase()+'_BIN']})
 try{const p=await b.newPage({locale:"es-VE",isMobile:true,viewport:{width:390,height:844}})
 const base='https://brain.openwork.works',writes=[]
 await p.route('**/api/**',r=>{if(r.request().method()!=='GET'&&r.request().method()!=='HEAD'){writes.push(r.request().method());return r.abort()}return r.continue()})
 await p.goto(base+'/join/venezuela',{waitUntil:'domcontentloaded'});await p.getByText(/^(?:Quedan \d+ afiches financiados|Queda 1 afiche financiado|No quedan afiches financiados)$/).waitFor()
 assert.equal(p.url(),base+'/#caracas-posters');await p.getByText(/250 afiches en Venezuela.*Máximo cinco por persona/).waitFor()
 await p.getByText(/^Afiches financiados: \d+\. Aprobados: \d+\.$/).waitFor();
 const vid=p.locator('video.campaign-video').first();await vid.waitFor()
 assert.equal(await vid.evaluate(v=>v.paused&&!v.autoplay&&v.controls&&v.playsInline),true)
 await vid.evaluate(v=>{v.muted=true;return v.play()});await p.waitForFunction(()=>document.querySelector('video').currentTime>.25).catch(()=>{throw Error(name+' playback did not advance')})
 const duration=await vid.evaluate(v=>v.duration);assert(duration>92&&duration<94);await vid.evaluate(v=>{v.pause();v.currentTime=75})
 await p.waitForFunction(()=>{const v=document.querySelector('video');return !v.seeking&&v.currentTime>=74.95}).catch(()=>{throw Error(name+' seek did not finish')})
 await p.getByText('Compartir invitación').click();await p.waitForFunction(()=>document.querySelector('img[src="/caracas-invite.png"]').naturalWidth>0)
 await p.goto(base+'/#home');await p.locator('.job-slide video.campaign-video').waitFor()
 assert.deepEqual(writes,[]);console.log(name+': verified invite, share QR, homepage card, video playback and seeking; no live campaign joined.')
 }finally{await b.close()}
}})().catch(e=>{console.error(e.message);process.exitCode=1})
