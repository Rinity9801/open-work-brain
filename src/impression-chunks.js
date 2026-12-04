import {storeVideo,videoSizeMessage} from './impression-video.js'

export const partBytes=16*1024*1024,largeVideoLimit=900_000_000
const lifetime=6*3600_000,leaseTime=45*60_000
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const prefix=id=>'testimonial-staging/'+id+'/'
const partKey=(id,i)=>prefix(id)+i
const parts=u=>Math.ceil(u.bytes/partBytes)
const expected=(u,i)=>Math.min(partBytes,u.bytes-(i-1)*partBytes)
const tempKeys=u=>Array.from({length:parts(u)},(_,i)=>partKey(u.id,i+1))
const pendingSpot="SELECT 1 FROM impression_deposit WHERE state='funded' AND NOT EXISTS(SELECT 1 FROM impression_answers WHERE worker=?) AND (SELECT count(*) FROM impression_answers WHERE state!='declined')<5"
const discard=(db,id)=>db.prepare("UPDATE impression_uploads SET state='discard' WHERE id=?").bind(id).run()
const reasonFor=s=>({400:'incomplete',401:'session',404:'expired',410:'expired',413:'file_size',415:'unsupported_format',429:'capacity'})[s]||'storage'

// Keep only a single camera slice in memory. The full recording uses backpressure.
async function exactSlice(req,n,stop){
 const length=req.headers.get('content-length')
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)!==n))stop()
 const reader=req.body?.getReader()
 if(!reader)stop()
 const out=new Uint8Array(n);let used=0
 try{
  while(true){const x=await reader.read();if(x.done)break
   if(x.value.byteLength>n-used)stop()
   out.set(x.value,used);used+=x.value.byteLength
  }
  if(used!==n)stop()
  return out
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
function joined(bucket,u,fail){
 let i=1,r
 return new ReadableStream({
  async pull(c){
   for(;;){
    if(!r){
     if(i>parts(u)){c.close();return}
     const obj=await bucket.get(partKey(u.id,i))
     if(!obj||obj.size!==expected(u,i))fail(400,'Some video data is missing. Retry the upload.')
     r=obj.body.getReader();i++
    }
    const x=await r.read()
    if(x.done){r.releaseLock();r=null;continue}
    c.enqueue(x.value);return
   }
  },async cancel(){if(r){await r.cancel().catch(()=>{});r.releaseLock();r=null}}
 },{highWaterMark:0})
}

// The approved video remains in the ordinary reviewer-only object namespace.
// Clean abandoned and successful transfers alike. A D1 row survives R2 outages
// so that the following cron tick can retry removing its deterministic keys.
async function sweepUpload(env,u){
 const {DB:db,IMPRESSION_VIDEOS:bucket}=env
 const keys=tempKeys(u)
 if(!await db.prepare('SELECT 1 FROM impression_answers WHERE id=?').bind(u.id).first())keys.push(u.id)
 await bucket.delete(keys)
 await db.prepare("DELETE FROM impression_uploads WHERE id=? AND state='discard'").bind(u.id).run()
}
export async function pruneImpressionUploads(env,now=Date.now()){
 if(!env.IMPRESSION_VIDEOS)return
 await env.DB.prepare("UPDATE impression_uploads SET state='discard' WHERE expires<=?1 AND (state='open' OR (state='finishing' AND lease_until<=?1))").bind(now).run()
 const {results}=await env.DB.prepare("SELECT id,bytes FROM impression_uploads WHERE state='discard' ORDER BY expires LIMIT 8").all()
 for(const u of results)await sweepUpload(env,u)
}

export async function chunkUpload(op,req,env,{id,reviewer,fail,body,track}){
 const {DB:db,IMPRESSION_VIDEOS:bucket}=env,now=Date.now()
 let reason=''
 const stop=(status,msg,why)=>{reason=why||reasonFor(status);fail(status,msg)}
 const available=async()=>{if(!await db.prepare(pendingSpot).bind(id).first())stop(409,'No spot is available for this account.','no_spot')}
 const fetchRow=ref=>db.prepare('SELECT * FROM impression_uploads WHERE id=? AND worker=?').bind(ref,id).first()
 const receipt=ref=>db.prepare("SELECT 1 FROM impression_answers WHERE id=? AND worker=? AND answer='video:v1'").bind(ref,id).first()
 try{
  if(op==='upload-start')await track('upload_started')
  if(!id)stop(401,'Start a session first.')
  if(reviewer)stop(403,'The requester cannot submit.','reviewer')
  if(op==='upload-start'){
   const {bytes,uploadKey}=await body(req,256)
   if(!Number.isSafeInteger(bytes)||bytes<32||bytes>largeVideoLimit)stop(413,videoSizeMessage(largeVideoLimit))
   if(uploadKey!=null&&!uuid.test(uploadKey))stop(400,'Invalid video selection.')
   // A client key is independent of the anonymous diagnostics token.
   const key=uploadKey||'',active=()=>db.prepare("SELECT * FROM impression_uploads WHERE worker=? AND state!='discard'").bind(id).first()
   await available()
   let u=await active()
   if(u&&(u.bytes!==bytes||u.client_key!==key||u.expires<=now)){
    if(u.state==='finishing'&&u.lease_until>now)stop(409,'Another video is finishing. Try again shortly.','availability')
    await db.prepare("UPDATE impression_uploads SET state='discard' WHERE id=? AND (state='open' OR lease_until<=?)").bind(u.id,now).run()
    u=null
   }
   if(!u){
    // The cap also includes discarded uploads until their objects are cleaned.
    await db.prepare("INSERT OR IGNORE INTO impression_uploads(id,worker,client_key,bytes,state,expires) SELECT ?,?,?,?,'open',? WHERE (SELECT count(*) FROM impression_uploads)<24 AND (SELECT count(*) FROM impression_uploads WHERE worker=?)<4").bind(crypto.randomUUID(),id,key,bytes,now+lifetime,id).run()
    u=await active()
   }
   if(!u)stop(429,'Uploads are busy. Try again in a few minutes.','capacity')
   if(u.bytes!==bytes||u.client_key!==key)stop(409,'Another video is already uploading. Retry this selection.','availability')
   return {uploadId:u.id,chunkBytes:partBytes}
  }
  const url=new URL(req.url),ref=op==='upload-part'?url.searchParams.get('uploadId'):(await body(req,256)).uploadId
  if(typeof ref!=='string'||!uuid.test(ref))stop(404,'Upload unavailable.')
  if(op==='upload-finish'&&await receipt(ref)){await track('received');return null}
  const u=await fetchRow(ref)
  if(!u){if(op==='upload-cancel')return {ok:true};stop(404,'Upload unavailable.')}
  if(op==='upload-cancel'){
   if(u.state==='finishing'&&u.lease_until>now)stop(409,'The video is already finishing.','availability')
   await db.prepare("UPDATE impression_uploads SET state='discard' WHERE id=? AND (state!='finishing' OR lease_until<=?)").bind(ref,now).run()
   return {ok:true}
  }
  if(u.state==='discard'||u.expires<=now)stop(410,'The upload expired. Choose the video again.')
  if(op==='upload-part'){
   if(u.state!=='open')stop(409,'The video is already finishing.','availability')
   const raw=url.searchParams.get('part'),i=Number(raw)
   if(!/^[1-9]\d?$/.test(raw||'')||i>parts(u))stop(400,'Invalid video part.','part_size')
   const n=expected(u,i),bytes=await exactSlice(req,n,()=>stop(400,'The video part was incomplete. Retry it.','part_size'))
   const key=partKey(ref,i),digest=await crypto.subtle.digest('SHA-256',bytes)
   const sha=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
   const result=await bucket.put(key,bytes,{onlyIf:new Headers({'If-None-Match':'*'}),sha256:digest,customMetadata:{sha}})
   if(!result){const previous=await bucket.head(key);if(previous?.size!==n||previous.customMetadata?.sha!==sha)stop(409,'This part belongs to a different recording. Choose the video again.','incomplete')}
   const latest=await fetchRow(ref)
   if(!latest||latest.state==='discard'){await bucket.delete(key);stop(410,'The upload expired. Choose the video again.')}
   return {ok:true}
  }
  const lease=crypto.randomUUID()
  const locked=await db.prepare("UPDATE impression_uploads SET state='finishing',lease=?,lease_until=? WHERE id=? AND worker=? AND expires>? AND (state='open' OR (state='finishing' AND lease_until<=?)) RETURNING id").bind(lease,now+leaseTime,ref,id,now,now).first()
  if(!locked){if(await receipt(ref)){await track('received');return null}stop(409,'Video confirmation is in progress. Try again shortly.','availability')}
  try{
   await available()
   const listed=await bucket.list({prefix:prefix(ref),limit:parts(u)+1})
   const sizes=new Map(listed.objects.map(o=>[o.key,o.size]))
   if(listed.truncated||sizes.size!==parts(u)||tempKeys(u).some((k,j)=>sizes.get(k)!==expected(u,j+1)))stop(409,'One or more video parts are missing. Retry the upload.','incomplete')
   const reqStream={headers:new Headers({'content-length':String(u.bytes)}),body:joined(bucket,u,fail)}
   await storeVideo(reqStream,bucket,ref,(s,m)=>stop(s,m),largeVideoLimit)
   reason='save'
   try{
    const row=await db.prepare("INSERT INTO impression_answers(id,worker,answer,at) SELECT id,worker,'video:v1',? FROM impression_uploads WHERE id=? AND worker=? AND state='finishing' AND lease=? RETURNING id").bind(Date.now(),ref,id,lease).first()
    if(!row&&!await receipt(ref))stop(409,'Upload confirmation changed. Try again.','availability')
   }catch(e){if(/unique|no funded spots/i.test(String(e)+e.cause)){if(!await receipt(ref))stop(409,'You already responded or all funded spots are taken.','no_spot')}else throw e}
   await discard(db,ref);await track('received');return null
  }catch(e){
   if(reason==='unsupported_format'||reason==='no_spot'){
    await db.prepare("UPDATE impression_uploads SET state='discard' WHERE id=? AND state='finishing' AND lease=?").bind(ref,lease).run()
   }else{
    await db.prepare("UPDATE impression_uploads SET state='open',lease=NULL,lease_until=0 WHERE id=? AND state='finishing' AND lease=?").bind(ref,lease).run()
   }
   throw e
  }
 }catch(e){if(op!=='upload-cancel')await track('upload_failed',reason||reasonFor(e.status));throw e}
}
