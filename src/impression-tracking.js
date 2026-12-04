// This token follows one picker or retry only. Never put it on a worker or media record.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const attemptId=value=>typeof value==='string'&&value.length===36&&uuid.test(value)?value.toLowerCase():null
const stages=['record_tapped','choose_tapped','picker_cancelled','video_selected','validation_failed','upload_started','upload_failed']
const reasons={
 validation_failed:['empty_file','too_large','unsupported_format'],
 upload_failed:['session','network','timeout','aborted','invalid_response','rejected']
}
const windowDays=7,day=86400000
const minute=()=>Math.floor(Date.now()/60000)*60000

// Bound new events per hour, independently for the phone and the upload route.
// Duplicate signals cost no rows. Authoritative receipts bypass this ceiling.
async function write(db,attempt,event,reason,server){
 const at=minute()
 await db.prepare(`INSERT INTO impression_events(attempt,event,reason,server,at)
  SELECT ?1,?2,?3,?4,?5 WHERE ?2='received'
   OR EXISTS(SELECT 1 FROM impression_events WHERE attempt=?1 AND event=?2)
   OR NOT EXISTS(SELECT 1 FROM impression_events WHERE server=?4 AND at>=?6 LIMIT 1 OFFSET 239)
  ON CONFLICT(attempt,event) DO UPDATE SET reason=excluded.reason,server=1
   WHERE excluded.server=1 AND impression_events.server=0`).bind(attempt,event,reason,server,at,at-3600000).run()
}

export async function impressionEvent(req,db,{body,fail}){
 if(req.method!=='POST')fail(405,'Unsupported request.')
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))fail(415,'Use JSON.')
 const x=await body(req,256),attempt=attemptId(x.attempt),event=x.event
 if(!attempt||!stages.includes(event)||Object.keys(x).some(k=>!['attempt','event','reason'].includes(k))
  ||(reasons[event]?!reasons[event].includes(x.reason):Object.hasOwn(x,'reason')))fail(400,'Invalid testimonial event.')
 // No session lookup or response data. The upload works independently of collection.
 await write(db,attempt,event,x.reason||'',0)
 return new Response(null,{status:204,headers:{'cache-control':'no-store'}})
}

export function uploadTracking(req,db,wait){
 const attempt=attemptId(req.headers.get('x-openwork-attempt'))||crypto.randomUUID()
 return async(event,reason='')=>{
  const done=write(db,attempt,event,reason,1).catch(()=>{})
  if(wait)wait(done)
  else await done
 }
}

export async function pruneImpressionEvents(db){
 await db.prepare('DELETE FROM impression_events WHERE at<?').bind(minute()-windowDays*day).run()
}

// Read authoritative counts from the queue itself, including pre-tracking videos.
// A lost HTTP reply must not put a received attempt in the failure breakdown.
export async function testimonialTracking(db){
 try{
  const since=minute()-windowDays*day
  const rows=(await db.prepare(`SELECT e.event,e.reason,COUNT(*) AS n,MAX(e.at) AS latest
   FROM impression_events e WHERE e.at>=?1 AND e.event!='received'
    AND (e.event!='upload_failed' OR NOT EXISTS(SELECT 1 FROM impression_events r
     WHERE r.attempt=e.attempt AND r.event='received'))
   GROUP BY e.event,e.reason
   UNION ALL SELECT 'received','',COUNT(*),(MAX(at)/60000)*60000 FROM impression_answers WHERE answer='video:v1' AND at>=?1
   UNION ALL SELECT 'pending','',COUNT(*),NULL FROM impression_answers WHERE answer='video:v1' AND state='pending'
   ORDER BY n DESC,event,reason`).bind(since).all()).results
  const counts=Object.fromEntries([...stages,'received'].map(k=>[k,0])),failures=[]
  const lastSeen=Object.fromEntries(Object.keys(counts).map(k=>[k,null]))
  let pending=0
  for(const {event,reason,n,latest} of rows){
   if(event==='pending')pending=n
   else {
    counts[event]+=n
    if(latest!==null)lastSeen[event]=Math.max(lastSeen[event]??0,latest)
    if(reason)failures.push({stage:event,reason,count:n})
   }
  }
  return {windowDays,counts,lastSeen,failures,pending}
 }catch{return null} // The rest of the admin dashboard also works during a migration.
}
