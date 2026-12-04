import {posterConfig,proof} from './posters.js'
import { requesterDeposit } from './market-pay.js'
import { marketWork,expireMarketClaims } from './market-work.js'
const fields='id,title,details,reward,state,created,published,link,filename,mime,poster'
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const project=r=>({id:r.id,title:r.title,details:r.details,reward:r.reward,state:r.state,created:r.created,published:r.published,...(r.poster?{poster:JSON.parse(r.poster)}:{}),media:[
 ...(r.filename?[{type:'file',name:r.filename,mime:r.mime,url:'/api/market/'+r.id+'/media'}]:[]),
 ...(r.link?[{type:'link',name:'Supporting link',url:r.link}]:[])]})
export function validateDraft(x,fail){
 const line=(s,min,max)=>typeof s==='string'&&s.trim().length>=min&&s.trim().length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)
 if(!uuid.test(x.requestKey)||!line(x.title,1,120)||!line(x.details,1,4000))fail(400,'Add a title (up to 120 characters) and task details (up to 4,000).')
 if(!Number.isSafeInteger(x.reward)||x.reward<1||x.reward>4000)fail(400,'Enter a reward from 1 to 4,000 whole sats.')
 let link=null,file=null
 if(x.link){try{const u=new URL(x.link);if(u.protocol!=='https:'||!u.hostname||u.username||u.password||u.href.length>2000)throw Error();link=u.href}catch{fail(400,'Use a full HTTPS link without a login or password.')}}
 if(x.file){const f=x.file;if(!line(f.name,1,150)||/[\\/\r\n]/.test(f.name)||typeof f.data!=='string'||f.data.length>1398104||!f.data.length||f.data.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(f.data))fail(400,'Choose a file up to 1 MiB, or paste an HTTPS link.')
  const bytes=Uint8Array.from(atob(f.data),c=>c.charCodeAt(0));if(bytes.length>1048576)fail(413,'Use a file under 1 MiB or paste an HTTPS link.')
  const head=String.fromCharCode(...bytes.subarray(0,16))
  const ok={'image/jpeg':head.startsWith('\xff\xd8\xff'),'image/png':head.startsWith('\x89PNG\r\n\x1a\n'),'image/webp':head.startsWith('RIFF')&&head.slice(8,12)==='WEBP','video/mp4':head.slice(4,8)==='ftyp','video/webm':head.startsWith('\x1a\x45\xdf\xa3'),'application/pdf':head.startsWith('%PDF-'),'text/plain':false}
  if(f.mime==='text/plain'){try{const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);ok['text/plain']=!/[\u0000-\u0008\u000e-\u001f]/.test(text)}catch{}}
  if(!Object.hasOwn(ok,f.mime)||!ok[f.mime])fail(415,'Choose a JPEG, PNG, WebP, MP4, WebM, PDF or text file. You can also paste a link.')
  file={name:f.name.trim(),mime:f.mime,bytes:bytes.buffer}
 }
 return {title:x.title.trim(),details:x.details.trim(),reward:x.reward,key:x.requestKey,link,file,poster:posterConfig(x.poster,file,link,fail)}
}
async function rate(req,env,c,kind,limit){
 const now=Date.now(),ip=req.headers.get('cf-connecting-ip')||'unknown',period=3600000,epoch=Math.floor(now/period)
 const key=await c.hash(env.REVIEW_TOKEN+'|market|'+kind+'|'+ip+'|'+epoch)
 const hit=await env.DB.prepare('INSERT INTO market_rate(bucket,n,until_ms) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET n=n+1 WHERE n<? RETURNING n').bind(key,(epoch+1)*period,limit).first()
 if(!hit)c.fail(429,'Too many requests. Please try again later.')
}
export async function market(req,env,c){
 const {id,body,json,fail}=c,db=env.DB, url=new URL(req.url),method=req.method
 const open=req.headers.get('x-ow-work-enabled')==='yes'
 const match=url.pathname.match(/^\/api\/market(?:\/([0-9a-f-]{36})(?:\/(checkout|sync|media|claim|submit|review|work|placement|proof)(?:\/([0-9a-f-]{36}))?)?)?$/)
 if(!match)fail(404,'Task not found.')
 const [,key,action,proofId]=match
 if(proofId&&action!=='proof'||action==='proof'&&!proofId)fail(404,'Task not found.')
 if(!key&&method==='GET'){
  await expireMarketClaims(db)
  const [list,mine,assigned]=await Promise.all([db.prepare("SELECT "+fields+" FROM market_tasks WHERE state='published' ORDER BY published DESC,id LIMIT 100").all(),id?db.prepare('SELECT '+fields+' FROM market_tasks WHERE owner=? ORDER BY created DESC LIMIT 50').bind(id).all():{results:[]},id?db.prepare("SELECT "+fields+" FROM market_tasks WHERE id IN (SELECT task FROM market_attempts WHERE worker=? AND state IN ('claimed','submitted','accepted')) ORDER BY created DESC LIMIT 100").bind(id).all():{results:[]}])
  return json({paidOpen:open,maxReward:4000,tasks:list.results.map(project),mine:mine.results.map(project),assigned:assigned.results.map(project)})
 }
 if(method==='POST'&&!open)fail(503,'Paid work is not open in this browser yet.')
 if(!key&&method==='POST'){
  if(!id)fail(401,'Start a browser session first.')
  const x=validateDraft(await body(req,1415000),fail)
  const dupe=()=>db.prepare('SELECT id FROM market_tasks WHERE owner=? AND request_key=?').bind(id,x.key).first('id')
  const saved=await dupe();if(saved)return json({id:saved})
  await rate(req,env,c,'draft',24)
  const task=crypto.randomUUID()
  try{await db.prepare("INSERT INTO market_tasks(id,owner,title,details,reward,created,request_key,link,filename,mime,attachment,poster) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").bind(task,id,x.title,x.details,x.reward,Date.now(),x.key,x.link,x.file?.name??null,x.file?.mime??null,x.file?.bytes??null,x.poster?JSON.stringify(x.poster):null).run()}catch(e){const already=await dupe();if(already)return json({id:already});throw e}
  return json({id:task},201)
 }
 if(!key||!uuid.test(key))fail(404,'Task not found.')
 const row=await db.prepare('SELECT '+fields+',owner FROM market_tasks WHERE id=?').bind(key).first()
 if(!row||(row.state==='draft'&&row.owner!==id))fail(404,'Task not found.')
 if(!action&&method==='GET')return json({task:project(row)})
 if(action==='proof')return proof(req,db,c,key,proofId)
 if(action==='media'&&method==='GET'){
  if(!row.filename)fail(404,'No attachment.')
  const blob=await db.prepare('SELECT attachment FROM market_tasks WHERE id=?').bind(key).first('attachment')
  return new Response(new Uint8Array(blob),{headers:{'content-type':'application/octet-stream','content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(row.filename).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16)),'content-security-policy':"sandbox; default-src 'none'",'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}})
 }
 if(['claim','submit','review','work','placement'].includes(action))return marketWork(req,env,c,key,action)
 if(!['checkout','sync'].includes(action)||method!=='POST')fail(405,'Unsupported request.')
 if(row.owner!==id)fail(404,'Task not found.')
 if(action==='checkout'&&!await db.prepare('SELECT 1 AS n FROM market_deposits WHERE task=?').bind(key).first())await rate(req,env,c,'invoice',12)
 try{return json(await requesterDeposit(env,key,row.reward,{create:action==='checkout'}))}catch(e){
 if(/market lifetime cap|market .*cap|outstanding .*cap|outstanding .*limit/i.test(String(e)+' '+e.cause))fail(409,'There is not enough room in the pilot budget for this invoice. No payment is due.')
 throw e}
}
export async function syncMarketplace(env){
 const db=env.DB,now=Date.now()
 await db.prepare('DELETE FROM market_rate WHERE until_ms<?').bind(now).run()
 await expireMarketClaims(db)
 const rows=(await db.prepare("SELECT d.task,d.amount,d.expiry,d.state FROM market_deposits d LEFT JOIN market_sync s ON d.task=s.task WHERE d.state!='funded' AND coalesce(s.next_check,0)<=? ORDER BY coalesce(s.next_check,0) LIMIT 4").bind(now).all()).results
 for(const d of rows){await db.prepare('INSERT INTO market_sync(task,next_check) VALUES(?,?) ON CONFLICT(task) DO UPDATE SET next_check=excluded.next_check').bind(d.task,now+(d.state==='open'&&d.expiry*1000<now?3600000:60000)).run()
 try{await requesterDeposit(env,d.task,d.amount,{create:false})}catch{console.warn('Marketplace payment check deferred.')}}
}
