const {chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const dir=path.resolve(__dirname,'../../public'),apiHits=[]
const state={level:2,places:1,books:0,firstPlace:{id:'previous',amount:10},missions:[],earned:10,pending:0,history:[]}
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,'http://localhost').pathname
 if(p.startsWith('/api/')){apiHits.push([req.method,p]);res.setHeader('content-type','application/json');if(p==='/api/impressions')res.statusCode=404;return res.end(JSON.stringify(p==='/api/status'?state:{}))}
 const f=path.join(dir,p==='/'?'market.html':p==='/single-player'?'index.html':p==='/replay'?'replay.html':p.slice(1));if(!fs.existsSync(f)){res.writeHead(404);return res.end()}
 res.setHeader('content-type',({'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.html':'text/html'})[path.extname(f)]);fs.createReadStream(f).pipe(res)
})
;(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));try{for(const [name,engine] of Object.entries({webkit,chromium})){
 const executablePath=process.env[name.toUpperCase()+'_BIN'];const browser=await engine.launch({executablePath,headless:true})
 try{const ctx=await browser.newContext({viewport:{width:375,height:667},isMobile:true});const pg=await ctx.newPage();const errors=[];pg.on('pageerror',e=>errors.push(e.message))
 const url='http://127.0.0.1:'+server.address().port;await pg.goto(url+'/');await pg.getByRole('link',{name:'Sign in with Nostr',exact:true}).waitFor();assert.equal(await pg.getByText('Browse for now').count(),0)
 assert.equal(await pg.getByRole('button',{name:'Replay demo'}).count(),0)
 await pg.goto(url+'/replay');await pg.waitForURL('**/#home');await pg.getByRole('heading',{name:'No paid jobs available'}).waitFor()
 for(const fragment of ['#demo','#practice-job']){await pg.goto(url+'/'+fragment);await pg.waitForURL('**/#home');await pg.getByRole('heading',{name:'No paid jobs available'}).waitFor()}
 assert(apiHits.every(([method])=>method==='GET'));assert.deepEqual(errors,[]);console.log(name+': retired practice links open the board without a claim or payment.')
 }finally{await browser.close()}
}}finally{server.close()}})().catch(e=>{console.error(e);process.exitCode=1})
