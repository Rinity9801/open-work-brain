// Render a QR into a camera fixture. Nothing is sent to a wallet or remote server.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const pub=path.resolve(__dirname,'../../public');
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost'),file=path.resolve(pub,'.'+url.pathname);
 if(url.pathname==='/'){res.setHeader('content-type','text/html');return res.end('<main></main>')}
 if(!file.startsWith(pub+'/')||!fs.existsSync(file)){res.writeHead(404);return res.end()}
 res.setHeader('content-type','text/javascript');fs.createReadStream(file).pipe(res)
});
(async()=>{const {bech32}=await import('@scure/base');const ts=BigInt(Math.floor(Date.now()/1000));const words=Array.from({length:7},(_,i)=>Number((ts>>BigInt(5*(6-i)))&31n)).concat([1,1,20],Array(52).fill(0),Array(104).fill(0));const fixed=bech32.encode('lnbc70n',words,2500),blank=bech32.encode('lnbc',words,2500),over=bech32.encode('lnbc210n',words,2500);
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));try{for(const [name,engine] of Object.entries({webkit,chromium})){const b=await engine.launch({executablePath:process.env[name.toUpperCase()+'_BIN']});try{
 const p=await b.newPage({viewport:{width:375,height:700},isMobile:true});await p.goto('http://127.0.0.1:'+server.address().port)
 await p.evaluate(async inv=>{
  const {withdrawForm}=await import('/withdraw.js'),{renderQR}=await import('/market-qr.js');
  window.writes=[];withdrawForm(document.querySelector('main'),20,async(i,a)=>window.writes.push(a));
  const frame=document.createElement('canvas');await renderQR(frame,'lightning:'+inv);
  const c=document.createElement('canvas');c.width=c.height=frame.width;const g=c.getContext('2d');Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{window.stream=c.captureStream(12);window.draw=setInterval(()=>g.drawImage(frame,0,0),60);return window.stream}})
 },fixed);
 await p.getByRole('button',{name:'Scan invoice'}).click();await p.getByRole('button',{name:'Withdraw 7 sats'}).waitFor({timeout:8500}).catch(async e=>{console.error(name,await p.locator('[role=status]').innerText(),await p.locator('video').evaluate(v=>[v.readyState,v.videoWidth,v.paused]));throw e});
 assert.deepEqual(await p.evaluate(()=>[window.writes.length,window.stream.getTracks()[0].readyState]),[0,'ended']);
 await p.getByRole('button',{name:'Withdraw 7 sats'}).click();await p.locator('textarea').fill(over);assert(await p.getByRole('button',{name:'Withdraw',exact:true}).isDisabled());
 await p.locator('textarea').fill(blank);assert(await p.getByLabel('Withdrawal amount in sats').isHidden());assert(await p.getByRole('button',{name:'Withdraw',exact:true}).isDisabled());await p.getByText(/Your earnings are still available/).waitFor();assert.deepEqual(await p.evaluate(()=>window.writes),[7]);
 await p.evaluate(async()=>{const {withdrawForm}=await import('/withdraw.js');const m=document.querySelector('main');m.replaceChildren();withdrawForm(m,20,async(i,a)=>window.writes.push(a),true)});await p.locator('textarea').fill(blank);await p.getByLabel('Withdrawal amount in sats').fill('3');await p.getByRole('button',{name:'Withdraw 3 sats'}).click();assert.deepEqual(await p.evaluate(()=>window.writes),[7,3]);console.log(name+' passed QR decoding, explicit withdrawal, amount selection and over-balance checks')
 }finally{await b.close()}}}finally{server.closeAllConnections();server.close()}})().catch(e=>{console.error(e);process.exitCode=1})
