import {lockedDeposit} from './market-pay.js'
import {reviewerKey} from './reviewer.js'
export async function syncImpressions(env){
 const p=await env.DB.prepare('SELECT unit FROM impression_price WHERE id=1').first()
 if(p)return lockedDeposit(env,'leo-impressions-v1',5*p.unit,{create:true,unitSats:p.unit})
}
export async function impressions(req,env,{id,json,fail,body}){
 const db=env.DB,op=new URL(req.url).pathname.split('/')[3]||''
 const key=reviewerKey(env.CARACAS_REVIEWER_NPUB)
 const reviewer=!!(key&&id&&await db.prepare('SELECT 1 FROM reviewer_login WHERE worker=? AND pubkey=? AND until_ms>?').bind(id,key,Date.now()).first())
 if(req.method==='POST'){
  if(!id)fail(401,'Start a session first.')
  const x=await body(req,10000)
  if(op==='submit'){
   if(reviewer)fail(403,'The requester cannot submit.')
   if(typeof x.text!=='string'||x.text.trim().length<5||x.text.trim().length>2000)fail(400,'Write a short first impression.')
   try{await db.prepare('INSERT INTO impression_answers(id,worker,answer,at) VALUES(?,?,?,?)').bind(crypto.randomUUID(),id,x.text.trim(),Date.now()).run()}catch(e){if(!/unique|no funded spots/i.test(String(e)+e.cause))throw e;fail(409,'You already responded or all funded spots are taken.')}
  }else if(op==='review'){
   if(!reviewer)fail(403,'Sign in as Leo to review.')
   if(!['accepted','declined'].includes(x.state)||typeof x.id!=='string')fail(400,'Invalid decision.')
   await db.prepare("UPDATE impression_answers SET state=? WHERE id=? AND state='pending' AND worker!=?").bind(x.state,x.id,id).run()
  }else fail(404,'Not found.')
 }else if(req.method!=='GET'||!['','fund'].includes(op))fail(404,'Not found.')
 const d=await db.prepare('SELECT state,amount,invoice,expiry FROM impression_deposit').first(),funded=d?.state==='funded'
 if(op==='fund')return json({funded,total:d?.amount,expiry:d?.expiry,invoice:d?.state==='open'&&d.expiry>Date.now()/1000?d.invoice:null})
 const count=await db.prepare("SELECT count(*) n FROM impression_answers WHERE state!='declined'").first('n')
 return json({funded,remaining:funded?5-count:0,reward:d?d.amount/5:null,mine:id?await db.prepare('SELECT state FROM impression_answers WHERE worker=?').bind(id).first('state'):null,reviewer,queue:reviewer?(await db.prepare("SELECT id,answer FROM impression_answers WHERE state='pending' ORDER BY at").all()).results:[]})
}
