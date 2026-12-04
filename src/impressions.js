import {chunkUpload} from './impression-chunks.js'
import {uploadTracking} from './impression-tracking.js'
import {storeVideo,playVideo} from './impression-video.js'
import {lockedDeposit} from './market-pay.js'
import {reviewerKey} from './reviewer.js'
export async function syncImpressions(env){
 const p=await env.DB.prepare('SELECT unit FROM impression_price WHERE id=1').first()
 if(p)return lockedDeposit(env,'leo-impressions-v1',5*p.unit,{create:true,unitSats:p.unit})
}
export async function impressions(req,env,{id,json,fail,body,wait}){
 const db=env.DB,op=new URL(req.url).pathname.split('/')[3]||''
 const key=reviewerKey(env.CARACAS_REVIEWER_NPUB)
 const reviewer=!!(key&&id&&await db.prepare('SELECT 1 FROM reviewer_login WHERE worker=? AND pubkey=? AND until_ms>?').bind(id,key,Date.now()).first())
 if(req.method==='GET'&&op==='video'){
  const ref=new URL(req.url).searchParams.get('id')
  if(!reviewer||!ref||!await db.prepare("SELECT 1 FROM impression_answers WHERE id=? AND answer='video:v1'").bind(ref).first())fail(404,'Video unavailable.')
  return playVideo(req,env.IMPRESSION_VIDEOS,ref)
 }
 if(req.method==='POST'){
  if(['upload-start','upload-part','upload-finish','upload-cancel'].includes(op)){
   const response=await chunkUpload(op,req,env,{id,reviewer,fail,body,track:uploadTracking(req,db,wait)})
   if(response)return json(response)
  }else if(op==='submit'){
   const track=uploadTracking(req,db,wait)
   await track('upload_started')
   let reason='session'
   try{
    if(!id)fail(401,'Start a session first.')
    reason='reviewer'
    if(reviewer)fail(403,'The requester cannot submit.')
    reason='availability'
    const spot=await db.prepare("SELECT 1 FROM impression_deposit WHERE state='funded' AND NOT EXISTS(SELECT 1 FROM impression_answers WHERE worker=?) AND (SELECT count(*) FROM impression_answers WHERE state!='declined')<5").bind(id).first()
    if(!spot){reason='no_spot';fail(409,'No spot is available for this account.')}
    const ref=crypto.randomUUID()
    reason='storage'
    await storeVideo(req,env.IMPRESSION_VIDEOS,ref,(status,message)=>{
     reason=({400:'incomplete',413:'file_size',415:'unsupported_format'})[status]||'storage'
     fail(status,message)
    })
    reason='save'
    try{await db.prepare("INSERT INTO impression_answers(id,worker,answer,at) VALUES(?,?,'video:v1',?)").bind(ref,id,Date.now()).run()}
    catch(e){
     if(!/unique|no funded spots/i.test(String(e)+e.cause))throw e
     reason='no_spot';await env.IMPRESSION_VIDEOS.delete(ref)
     fail(409,'You already responded or all funded spots are taken.')
    }
   }catch(e){await track('upload_failed',reason);throw e}
   // Only confirm after BOTH object storage and the pending review insert succeeded.
   await track('received')
  }else if(!id)fail(401,'Start a session first.')
  else if(op==='review'){
   if(!reviewer)fail(403,'Sign in as Leo to review.')
   const x=await body(req,10000)
   if(!['accepted','declined'].includes(x.state)||typeof x.id!=='string')fail(400,'Invalid decision.')
   await db.prepare("UPDATE impression_answers SET state=? WHERE id=? AND state='pending' AND worker!=?").bind(x.state,x.id,id).run()
  }else fail(404,'Not found.')
 }else if(req.method!=='GET'||!['','fund'].includes(op))fail(404,'Not found.')
 const d=await db.prepare('SELECT state,amount,invoice,expiry FROM impression_deposit').first(),funded=d?.state==='funded'
 if(op==='fund')return json({funded,total:d?.amount,expiry:d?.expiry,invoice:d?.state==='open'&&d.expiry>Date.now()/1000?d.invoice:null})
 const count=await db.prepare("SELECT count(*) n FROM impression_answers WHERE state!='declined'").first('n')
 return json({funded,remaining:funded?5-count:0,reward:d?d.amount/5:null,mine:id?await db.prepare('SELECT state FROM impression_answers WHERE worker=?').bind(id).first('state'):null,reviewer,queue:reviewer?(await db.prepare("SELECT id,answer FROM impression_answers WHERE state='pending' ORDER BY at").all()).results:[]})
}
