const {chromium,webkit}=require(process.env.PLAYWRIGHT_CORE||'playwright-core')
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const dir=path.resolve(__dirname,'../../public'),apiHits=[]
const state={level:2,places:1,books:0,firstPlace:{id:'previous',amount:10},missions:[],earned:10,pending:0,history:[]}
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,'http://localhost').pathname
 if(p.startsWith('/api/')){apiHits.push([req.method,p]);res.setHeader('content-type','application/json');return res.end(JSON.stringify(p==='/api/status'?state:{}))}
 const f=path.join(dir,p==='/single-player'?'index.html':p==='/replay'?'replay.html':p.slice(1));if(!fs.existsSync(f)){res.writeHead(404);return res.end()}
 res.setHeader('content-type',({'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.html':'text/html'})[path.extname(f)]);fs.createReadStream(f).pipe(res)
})
;(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));try{for(const [name,engine] of Object.entries({webkit,chromium})){
 const executablePath=process.env[name.toUpperCase()+'_BIN'];const browser=await engine.launch({executablePath,headless:true})
 try{const ctx=await browser.newContext({viewport:{width:375,height:667},isMobile:true});const pg=await ctx.newPage();const errors=[];pg.on('pageerror',e=>errors.push(e.message))
 const url='http://127.0.0.1:'+server.address().port;await pg.goto(url+'/single-player');await pg.getByText('Browse for now').click()
 await pg.getByRole('button',{name:'Replay demo'}).click();await pg.getByRole('heading',{name:'Venue photo'}).waitFor()
 const start=apiHits.length
 await pg.getByText('Use sample photo').click();await pg.getByRole('button',{name:'Use photo',exact:true}).click();await pg.getByText(/Level 2 unlocked/).waitFor()
 await pg.locator('input[type=file]').setInputFiles(path.join(dir,'replay-page.svg'));await pg.getByText('Only visible on this device').waitFor();await pg.getByText('Choose again').click()
 await pg.getByText('Use sample page').click();await pg.getByRole('button',{name:'Use page',exact:true}).click();await pg.getByText('Finish demo').click();await pg.getByText('Add a short answer to finish.').waitFor()
 await pg.getByRole('textbox').fill('Try the side entrance.');await pg.getByText('Finish demo').click();await pg.getByRole('heading',{name:'Demo complete'}).waitFor()
 await pg.getByText('Replay demo',{exact:true}).click();await pg.getByRole('heading',{name:'Venue photo'}).waitFor();assert.equal(apiHits.length,start)
 await pg.getByText('Exit demo').click();await pg.getByText('For you',{exact:true}).first().waitFor();await pg.getByRole('button',{name:'You',exact:true}).click();await pg.getByRole('heading',{name:'Level 2'}).waitFor();await pg.getByRole('button',{name:'Replay demo'}).waitFor()
 assert(apiHits.every(([method,url])=>method==='GET'&&url==='/api/status'));assert.deepEqual(errors,[]);console.log(name+': entered from milestone, completed and restarted replay, exited to original level; no replay API calls.')
 }finally{await browser.close()}
}}finally{server.close()}})().catch(e=>{console.error(e);process.exitCode=1})
