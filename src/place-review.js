import {locationResult} from '../public/venue.js'
export {locationResult} from '../public/venue.js'
export async function placeReview(req,env,{json,fail,body}){
 if(!env.PLACE_REVIEW_TOKEN||req.headers.get('authorization')!=='Bearer '+env.PLACE_REVIEW_TOKEN)fail(403,'Private reviewer.')
 const db=env.DB,policy=await db.prepare('SELECT * FROM place_policy WHERE id=1').first()
 if(!policy)return json({ready:false})
 const path=new URL(req.url).pathname
 if(path==='/api/place-review/next'&&req.method==='GET'){
  const row=await db.prepare("SELECT s.id,s.body,s.stamp,s.photo FROM submissions s LEFT JOIN place_reviews a ON a.submission=s.id WHERE s.state='pending' AND s.mission='place' AND a.submission IS NULL ORDER BY s.stamp,s.id LIMIT 1").first()
  if(!row)return json({ready:true})
  const at=locationResult(JSON.parse(row.body),row.stamp,policy)
  let jpeg
  if(at==='inside'){const bytes=new Uint8Array(row.photo);let bin='';for(let i=0;i<bytes.length;i+=4096)bin+=String.fromCharCode(...bytes.subarray(i,i+4096));jpeg=btoa(bin)}
  return json({id:row.id,revision:policy.revision,location:at,jpeg})
 }
 if(path!=='/api/place-review/decision'||req.method!=='POST')fail(404,'Unknown review action.')
 const x=await body(req,1024)
 if(x.revision!==policy.revision||typeof x.id!=='string')fail(409,'Venue or task changed.')
 const row=await db.prepare("SELECT body,stamp FROM submissions WHERE id=? AND mission='place' AND state='pending'").bind(x.id).first()
 if(!row)return json({changed:false})
 const location=locationResult(JSON.parse(row.body),row.stamp,policy)
 let accept=location==='inside'&&x.scene==='public_place'&&/^[0-9a-f]{16}$/.test(x.fingerprint??'')
 const dup=accept&&await db.prepare("SELECT 1 AS n FROM place_reviews WHERE fingerprint=? AND verdict='approved'").bind(x.fingerprint).first()
 if(dup)accept=false
 const reason=location!=='inside'?location:dup?'repeat':accept?'venue_and_photo':'photo_uncertain'
 const r=await db.prepare("INSERT OR IGNORE INTO place_reviews(submission,revision,verdict,reason,fingerprint,at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM place_policy WHERE id=1 AND revision=?) AND EXISTS(SELECT 1 FROM submissions WHERE id=? AND state='pending' AND mission='place')").bind(x.id,policy.revision,accept?'approved':'manual',reason,accept?x.fingerprint:null,Date.now(),policy.revision,x.id).run()
 return json({changed:r.meta.changes>0,reason})
}
