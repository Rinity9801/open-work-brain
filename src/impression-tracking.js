// This token follows one picker or retry only. Never put it on a worker or media record.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const attemptId=value=>typeof value==='string'&&value.length===36&&uuid.test(value)?value.toLowerCase():null
const stages=['record_tapped','choose_tapped','picker_cancelled','video_selected','validation_failed','upload_started','upload_failed']
const reasons={
 validation_failed:['empty_file','too_large','unsupported_format','picker_error','picker_denied','form_unavailable','unknown'],
 upload_failed:['session','network','timeout','aborted','invalid_response','rejected','file_read','expired','edge_limit','no_spot','unknown','unsupported_format','capacity','offline','rate_limited','picker_error','file_size']
}
const windowDays=7,day=86400000
const minute=()=>Math.floor(Date.now()/60000)*60000

// Bound new events per hour, independently for the phone and the upload route.
// Duplicate signals cost no rows. Authoritative receipts bypass this ceiling.
async function write(db,attempt,event,reason,server){
 const at=minute()
 await db.prepare(`INSERT INTO impression_events(attempt,event,reason,server,at)
  SELECT ?1,?2,?3,?4,?5 WHERE ?2='received'
   OR EXISTS(SELECT 1 FROM impression_events WHERE attempt=?1 AND server=?4)
   OR NOT EXISTS(SELECT 1 FROM impression_events WHERE server=?4 AND at>=?6 LIMIT 1 OFFSET 239)
  ON CONFLICT(attempt,event) DO UPDATE SET reason=excluded.reason,server=excluded.server,at=excluded.at
   WHERE excluded.server>=impression_events.server AND (excluded.reason!='' OR excluded.event='upload_started') AND
     (excluded.at>impression_events.at OR excluded.reason!=impression_events.reason OR excluded.server!=impression_events.server)`).bind(attempt,event,reason,server,at,at-3600000).run()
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
 await db.prepare('DELETE FROM impression_problems WHERE at<?').bind(minute()-windowDays*day).run()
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
  const idleMinutes=30
  // A picker tap, selection or stalled transfer is a last observation, never proof of an error.
  const stale=(await db.prepare(`SELECT stage,COUNT(*) n FROM (SELECT CASE WHEN MAX(event='upload_started') THEN 'transfer'
    WHEN MAX(event='video_selected') THEN 'selected' ELSE 'picker' END stage,MAX(at) last
    FROM impression_events WHERE at>=? GROUP BY attempt
    HAVING MAX(event IN ('picker_cancelled','received','validation_failed','upload_failed'))=0 AND MAX(at)<?) GROUP BY stage`).bind(since,minute()-idleMinutes*60000).all()).results
  const unconfirmed={picker:0,selected:0,transfer:0}; for(const row of stale)unconfirmed[row.stage]=row.n
  const records=(await db.prepare(`WITH latest AS (
   SELECT d.attempt,d.event,d.reason,d.at,d.server,
     EXISTS(SELECT 1 FROM impression_events r WHERE r.attempt=d.attempt AND r.event='received') recovered,
     ROW_NUMBER() OVER(PARTITION BY d.attempt,d.event,d.reason ORDER BY d.at DESC,d.server DESC) ord
   FROM impression_problems d WHERE d.at>=? AND NOT (d.server=0 AND d.reason='rejected' AND EXISTS(
     SELECT 1 FROM impression_problems details WHERE details.attempt=d.attempt AND details.event=d.event AND details.server=1 AND ABS(details.at-d.at)<=60000)))
   SELECT event AS stage,reason,at,recovered,COUNT(*) n FROM latest WHERE ord=1
   GROUP BY event,reason,at,recovered ORDER BY at DESC,stage,reason LIMIT 24`).bind(since).all()).results
  return {windowDays,counts,lastSeen,failures,pending,diagnostics:{idleMinutes,unconfirmed,recent:records}}
 }catch{return null} // The rest of the admin dashboard also works during a migration.
}
