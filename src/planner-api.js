// Plans belong to a verified organizer (or a loopback preview session). A proposal can never call a payment service.
import {normalizePlan,patchPlan,approvePlan,economics,stageStatus,workerView,recordCompletion} from './planner-engine.js'
import {configuredFeeBps,defaultFeeBps} from './planner-allowance.js'
import {generatePlan,proposePlan} from './planner-model.js'
import {listGuides,publisherCoverFile,WLC_ID} from './planner-guides.js'
import {familyTasks} from './planner-family.js'
import {supplementaryPages} from './planner-search.js'
import {validateDraft} from './market.js'
const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
const check=(yes,msg,status=422)=>{if(!yes)fail(status,msg)}
const bounded=(v,n)=>typeof v==='string'?v.trim().slice(0,n):''
const run=(fn)=>{try{return fn()}catch(e){fail(422,e.message||'Review your plan.')}}
const local=(url,env)=>env.PLANNER_LOCAL==='1'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)
const q=(db,sql,...v)=>db.prepare(sql).bind(...v)
const owned=(db,id,owner)=>q(db,'SELECT * FROM planner_campaigns WHERE id=? AND owner=?',id,owner).first()
const marketUrl=id=>'/market#task/'+id
const readyTask=(p,id)=>p.tasks.find(x=>x.id===id)||fail(404,'Task unavailable.')
const clone=x=>structuredClone(x)
async function allowedGuide(env,owner,id){const guide=(await listGuides(env,owner)).find(g=>g.id===id);check(guide,'Guide unavailable.',404);return guide}
function cited(plan,guide){const refs=new Set(guide.sources.map(s=>s.page));check(plan.tasks.every(t=>t.sourcePages.length&&t.sourcePages.every(n=>refs.has(n))),'Select verified pages from the chosen handbook.');return plan}
function changes(a,b){
 const out=[],s=a.locale==='es',changed=(x,y)=>JSON.stringify(x)!==JSON.stringify(y)
 for(const [k,en,es] of [['budgetSats','Budget','Presupuesto'],['feeReserveSats','Fee allowance','Reserva para comisiones'],['requestedUsd','USD budget','Presupuesto en USD'],['deadline','Deadline','Fecha límite'],['proofPrivacy','Proof visibility','Visibilidad de las pruebas'],['fundingNote','Funding note','Nota de financiación']]){
  if(changed(a[k],b[k]))out.push((s?es:en)+' · '+(a[k]??'—')+' → '+(b[k]??'—'))
 }
 const format=t=>t.qty+' × '+t.rewardSats+' sats'
 for(const t of a.tasks){const u=b.tasks.find(x=>x.id===t.id);if(!u){out.push((s?'Quitar':'Remove')+' · '+t.title);continue}
  if(t.rewardSats!==u.rewardSats||t.qty!==u.qty)out.push(u.title+' · '+format(t)+' → '+format(u))
  if(t.title!==u.title)out.push(t.title+' → '+u.title)
  for(const [k,en,es] of [['instructions','Instructions','Instrucciones'],['proof','Deliverable','Entrega'],['deps','Prerequisites','Requisitos'],['assetIds','Materials','Materiales'],['needsConfirmation','Local check','Verificación local']])if(changed(t[k],u[k]))out.push(u.title+' · '+(s?es:en)+' · '+(Array.isArray(u[k])?u[k].join(', '):String(u[k]??'—')))
 }
 for(const t of b.tasks)if(!a.tasks.some(x=>x.id===t.id))out.push((s?'Añadir':'Add')+' · '+t.title+' · '+format(t))
 return out
}
// A saved short draft stays as written until the organizer previews and accepts additions.
const canExpandFamily=p=>p.guideId===WLC_ID&&!p.approved&&p.tasks.length>0&&p.tasks.length<5&&!p.tasks.some(t=>t.committed||t.completed)
function expandedFamily(p,guide){
 check(canExpandFamily(p),'Only a short, uncommitted handbook draft can be expanded.',409)
 const aliases={'support-directory':'listings','statement-outline':'copy','action-calendar':'calendar'}
 const existing=new Set(p.tasks.map(t=>t.id))
 const titles=new Set(p.tasks.map(t=>t.title.trim().toLowerCase()))
 const add=familyTasks(guide,p.locale).filter(t=>!existing.has(t.id)&&!existing.has(aliases[t.id])&&!titles.has(t.title.trim().toLowerCase())).slice(0,5-p.tasks.length)
 check(add.length===5-p.tasks.length,'There are not enough distinct, reviewed tasks to expand this draft.')
 return {plan:{...p,tasks:[...p.tasks,...add]},provider:'reviewed-templates'}
}
async function details(env,r){
 const db=env.DB
 const plan=JSON.parse(r.plan),statuses=stageStatus(plan),e=economics(plan),es=plan.locale==='es'
 const displayPlan={...plan,feeReserveSats:e.feeReserveSats,feeMode:e.feeMode,feeRateBps:e.feeRateBps}
 const handoffs=(await q(db,'SELECT h.market_id,h.task_id,m.state FROM planner_handoffs h JOIN market_tasks m ON m.id=h.market_id WHERE h.campaign=? ORDER BY h.created_rev DESC',r.id).all()).results.map(h=>({marketId:h.market_id,taskId:h.task_id,state:h.state,url:marketUrl(h.market_id)}))
 const needsYou=[]
 if(!e.fits)needsYou.push({kind:'budget',title:es?'Ajusta el presupuesto o las cantidades.':'Adjust the budget or the number of completions.'})
 if(!plan.approved)needsYou.push({kind:'approve',title:es?'Revisa el plan y aprueba las tareas.':'Review and approve the campaign plan.'})
 for(const h of handoffs.filter(h=>h.state==='submitted'))needsYou.push({kind:'review',taskId:h.taskId,title:es?'Revisa una entrega.':'Review a worker’s submission.',url:h.url})
 const unpaid=new Map();for(const h of handoffs.filter(h=>h.state==='draft')){if(!unpaid.has(h.taskId))unpaid.set(h.taskId,[]);unpaid.get(h.taskId).push(h)}
 for(const [taskId,jobs] of unpaid)needsYou.push({kind:'fund',taskId,title:(es?'Pendientes de prepago · ':'Awaiting prepayment · ')+jobs.length+' × '+readyTask(plan,taskId).rewardSats+' sats',url:jobs[0].url})
 for(const t of plan.tasks){
  if(t.requiresAsset&&t.completed<t.qty&&!workerView(plan,t.id).assets.length)needsYou.push({kind:'material',taskId:t.id,title:(es?'Añade el archivo aprobado · ':'Supply the approved file · ')+t.title});
  if(t.needsConfirmation)needsYou.push({kind:'confirm',taskId:t.id,title:(es?'Verifica los supuestos locales · ':'Confirm local assumptions · ')+t.title})}
 for(const st of statuses){if(st.state==='ready')needsYou.push({kind:'stage',taskId:st.id,title:(es?'Lista para preparar · ':'Ready to stage · ')+readyTask(plan,st.id).title})}
 return {id:r.id,rev:r.rev,canExpandFamily:canExpandFamily(plan),plan:displayPlan,relatedPages:env.PLANNER_GUIDE_CATALOG==='1'?[]:await supplementaryPages(db,plan),provider:r.provider,statuses,economics:e,needsYou,handoffs,updatedAt:r.updated_at}
}
// D1 batches are transactions. Side effects are conditional on the winning CAS mutation.
async function save(db,r,plan,{extra=()=>[],provider=r.provider}={}){
 const op=crypto.randomUUID(),now=Date.now(),update=q(db,'UPDATE planner_campaigns SET rev=rev+1,plan=?,provider=?,updated_at=?,operation=? WHERE id=? AND owner=? AND rev=?',JSON.stringify(plan),provider,now,op,r.id,r.owner,r.rev)
 const rs=await db.batch([update,...extra(op)])
 check(Number(rs[0].meta?.changes??rs[0].changes)===1,'This campaign changed. Reopen it before saving.',409)
 return {id:r.id,owner:r.owner,rev:r.rev+1,plan:JSON.stringify(plan),provider,updated_at:now,operation:op}
}
const won='EXISTS(SELECT 1 FROM planner_campaigns WHERE id=? AND operation=?)'
async function reconciled(db,r){
 // A marketplace unit advances a dependency only after OpenWork accepts that actual job.
 const rows=(await q(db,"SELECT h.market_id,h.task_id FROM planner_handoffs h JOIN market_tasks m ON m.id=h.market_id WHERE h.campaign=? AND h.settled=0 AND m.state='completed'",r.id).all()).results
 if(!rows.length)return r
 let p=JSON.parse(r.plan)
 for(const h of rows)p=recordCompletion(p,h.task_id,{kind:'market',units:1})
 return save(db,r,p,{extra:op=>rows.map(h=>q(db,'UPDATE planner_handoffs SET settled=1 WHERE market_id=? AND '+won,h.market_id,r.id,op))})
}
function download(a,name){return new Response(new Uint8Array(a.bytes),{headers:{'content-type':'application/octet-stream','cache-control':'private, no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"sandbox; default-src 'none'",'content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))}})}
async function form(req){
 const limit=1048576+32000;check((Number(req.headers.get('content-length'))||0)<=limit,'File must be 1 MiB or smaller.',413)
 const reader=req.body?.getReader();check(reader,'Missing upload.');const chunks=[];let size=0
 while(true){const c=await reader.read();if(c.done)break;size+=c.value.length;if(size>limit){await reader.cancel();fail(413,'File must be 1 MiB or smaller.')}chunks.push(c.value)}
 try{return await new Response(new Blob(chunks),{headers:{'content-type':req.headers.get('content-type')}}).formData()}catch{fail(400,'Invalid file form.')}
}
async function addAsset(req,db,r,p){
 const f=await form(req);check(Number(f.get('rev'))===r.rev,'Refresh before uploading.',409)
 const id=crypto.randomUUID(),file=f.get('file'),isFile=file&&typeof file.arrayBuffer==='function'&&file.size>0
 let bytes,name,mime
 if(isFile){check(file.size<=1048576,'File must be 1 MiB or smaller.',413);bytes=new Uint8Array(await file.arrayBuffer());mime=file.type||'application/octet-stream';name=bounded(f.get('name')||file.name,150)
  let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
  validateDraft({requestKey:id,title:'Asset',details:'Asset',reward:1,file:{name,mime,data:btoa(binary)}},fail)
 }else{const note=bounded(f.get('text')||f.get('note')||f.get('value'),8000);check(note,'Add a file or a private note.');bytes=new TextEncoder().encode(note);mime='text/plain';name=bounded(f.get('name'),150)||'Private note'}
 let taskIds;try{taskIds=JSON.parse(f.get('taskIds')||'[]')}catch{fail(400,'Invalid task selection.')}
 check(Array.isArray(taskIds)&&taskIds.every(x=>p.tasks.some(t=>t.id===x)),'Choose existing tasks.')
 const shared=isFile&&f.get('visibility')==='workers'
 check(!shared||taskIds.length,'Choose the tasks that may receive the file.')
 const asset={id,name,kind:isFile?'file':'note',visibility:shared?'workers':'private',approved:!!shared,taskIds:shared?[...new Set(taskIds)]:[]}
 const sourceJob=f.get('fromMarketId');
 if(sourceJob){
  check(isFile&&shared&&uuid.test(sourceJob),'Select a completed job and explicitly shared output file.')
  const src=await q(db,"SELECT h.task_id FROM planner_handoffs h JOIN market_tasks m ON m.id=h.market_id WHERE h.campaign=? AND h.market_id=? AND h.settled=1 AND m.state='completed'",r.id,sourceJob).first();
  check(src,'The source job has not been accepted.',409);
  check(taskIds.every(id=>readyTask(p,id).deps.includes(src.task_id)),'Share the output only with tasks that depend on this work.');
  asset.fromTaskId=src.task_id;asset.fromMarketId=sourceJob;
 }
 check(p.assets.length<128,'This plan already has 128 materials.');p.assets.push(asset)
 if(shared)for(const t of p.tasks.filter(t=>taskIds.includes(t.id))){
  check(t.committed===0,'Material for an already reserved job cannot be changed.',409);t.assetIds=[...new Set([...t.assetIds,id])]
 }
 try{return await save(db,r,p,{extra:op=>[q(db,'INSERT INTO planner_assets(id,campaign,mime,bytes) SELECT ?,?,?,? WHERE '+won,id,r.id,mime,bytes.buffer,r.id,op)]})}catch(e){if(/planner_material_limit/.test(String(e)+' '+e?.cause))fail(409,'An organizer can store up to 16 MiB of materials.');throw e}
}
async function workFiles(req,db,id,requester,market,asset,c){
 check(req.method==='GET','Unsupported request.',405)
 const h=await q(db,"SELECT h.*,c.plan,m.owner FROM planner_handoffs h JOIN planner_campaigns c ON c.id=h.campaign JOIN market_tasks m ON m.id=h.market_id WHERE h.market_id=? AND (m.owner IN (?,?) OR EXISTS(SELECT 1 FROM market_attempts a WHERE a.task=m.id AND a.worker=? AND ((a.state='claimed' AND a.expires>?) OR a.state IN ('submitted','accepted'))))",market,id,requester,id,Date.now()).first()
 check(h,'Files unavailable.',404);const p=JSON.parse(h.plan),ids=JSON.parse(h.shared_ids),files=p.assets.filter(a=>ids.includes(a.id)&&a.kind==='file'&&a.visibility==='workers'&&a.approved)
 if(!asset)return c.json({files:files.map(a=>({id:a.id,name:a.name,url:'/api/planner/work/'+market+'/files/'+a.id}))})
 const a=files.find(x=>x.id===asset);check(a,'File unavailable.',404);const blob=await q(db,'SELECT bytes FROM planner_assets WHERE campaign=? AND id=?',h.campaign,a.id).first();check(blob,'File unavailable.',404);return download(blob,a.name)
}
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k)
const satAmounts=s=>Array.from(s.matchAll(/([0-9][0-9,. ]*)\s*(?:sats?|satoshis?)\b/gi),m=>Number(m[1].replace(/[, .]/g,'')));
function explicitDollar(text,amount){
 if(amount==null||amount==='')return false
 const matches=[...text.matchAll(/(?:US\$|\$|\bUSD)\s*(\d+(?:[.,]\d+)*)|\b(\d+(?:[.,]\d+)*)\s*(?:USD|dollars?|d[oó]lares?)\b/gi)]
 return matches.some(m=>{const value=(m[1]||m[2]).replace(/([.,])(?=\d{3}(?:[.,]|$))/g,'').replace(',','.');return Number(value)===Number(amount)})
}
function operatorTerms(p,obj,{trusted=true,bps=defaultFeeBps}={}){
 const changedCap=has(obj,'budgetSats')&&obj.budgetSats!==p.budgetSats
 if(has(obj,'budgetSats')){const n=obj.budgetSats;check(n===null||(Number.isSafeInteger(n)&&n>=0),'Use a whole nonnegative number of sats.');p.budgetSats=n}
 if(trusted&&has(obj,'feeMode'))check(['auto','legacy'].includes(obj.feeMode),'Invalid fee allowance mode.')
 if(trusted&&has(obj,'feeReserveSats')&&obj.feeMode!=='auto'){
  check(Number.isSafeInteger(obj.feeReserveSats)&&obj.feeReserveSats>=0,'Use a whole nonnegative number of sats.')
  p.feeMode='legacy';p.feeReserveSats=obj.feeReserveSats;delete p.feeRateBps
 }else if((trusted&&obj.feeMode==='auto')||changedCap||(!p.feeMode&&!p.tasks)){
  p.feeMode='auto';p.feeRateBps??=bps
 }
 if(has(obj,'requestedUsd')&&obj.requestedUsd!=null&&obj.requestedUsd!==''){check(/^\d{1,10}(?:\.\d{1,2})?$/.test(String(obj.requestedUsd)),'Invalid dollar amount.');p.requestedUsd=String(obj.requestedUsd)}
 if(p.budgetSats!==null&&p.budgetSats!==undefined&&p.tasks?.length){const e=economics(p);check(e.committedSats<=p.budgetSats,'The cap must cover reserved rewards.')}
}
function prepareEdited(p,x,manual=false,bps){
 const base=clone(p);operatorTerms(base,x,{trusted:manual,bps})
 // Confirming a local fact is an organizer decision. A generated proposal cannot clear it.
 if(manual&&Array.isArray(x.tasks))for(const old of base.tasks){const n=x.tasks.find(t=>t.id===old.id);if(n&&typeof n.needsConfirmation==='boolean'&&n.needsConfirmation!==old.needsConfirmation){check(!old.committed,'Reserved terms are locked.',409);old.needsConfirmation=n.needsConfirmation}}
 const result=run(()=>patchPlan(base,{...x,tasks:x.tasks||base.tasks}));if(JSON.stringify(base)!==JSON.stringify(p))result.approved=false;return result
}
async function handoff(env,r,p,t,x,c){
 const db=env.DB
 const replay=async()=>{const rows=(await q(db,'SELECT market_id FROM planner_handoffs WHERE campaign=? AND task_id=? AND created_rev=? ORDER BY unit_index',r.id,t.id,x.rev).all()).results;return rows.length?{id:rows[0].market_id,n:rows.length}:null}
 const already=await replay();if(already)return c.json({marketId:already.id,marketUrl:marketUrl(already.id),count:already.n,...await details(env,r)})
 check(x.rev===r.rev,'The campaign changed. Refresh before staging.',409)
 check(p.approved&&stageStatus(p).some(s=>s.id===t.id&&s.state==='ready')&&economics(p).fits,'This task is not ready to stage.',409)
 const count=x.count??1;check(Number.isSafeInteger(count)&&count>=1&&count<=t.qty-t.committed,'Choose a quantity within the unreserved work.')
 // Regular D1 statements stay fixed in size even when the organizer prepares a whole stage.
 check(count<=1000,'Prepare up to 1,000 private drafts at a time.')
 const total=await q(db,'SELECT count(*) AS n FROM planner_handoffs WHERE campaign=?',r.id).first('n');check(total+count<=1000,'A campaign can stage up to 1,000 marketplace jobs.',409)
 const view=workerView(p,t.id),shared=view.assets.map(a=>a.id)
 const title=view.title,detailsText=view.instructions+'\n\n'+(p.locale==='es'?'Qué entregar':'What to submit')+'\n'+view.proof+(view.deadline?'\n\n'+(p.locale==='es'?'Fecha límite':'Deadline')+' · '+view.deadline:'')+'\n\n'+(p.locale==='es'?'Tu entrega se comparte solo con quien revisa el trabajo.':'Only the requester can review your submission.')
 check(title.length<=120&&detailsText.length<=4000,'Shorten the worker-facing copy before checkout.')
 const units=Array.from({length:count},()=>({id:crypto.randomUUID(),key:crypto.randomUUID()})),raw=JSON.stringify(units)
 t.committed+=count;t.agreedRewardSats=t.rewardSats
 const saved=await save(db,r,p,{extra:op=>[
  q(db,"INSERT INTO market_tasks(id,owner,title,details,reward,created,request_key) SELECT json_extract(j.value,'$.id'),?,?,?,?,?,json_extract(j.value,'$.key') FROM json_each(?) j WHERE "+won,r.owner,title,detailsText,t.rewardSats,Date.now(),raw,r.id,op),
  q(db,"INSERT INTO planner_handoffs(campaign,task_id,created_rev,unit_index,market_id,shared_ids) SELECT ?,?,?,j.key,json_extract(j.value,'$.id'),? FROM json_each(?) j WHERE "+won,r.id,t.id,r.rev,JSON.stringify(shared),raw,r.id,op)
 ]})
 return c.json({...await details(env,saved),marketId:units[0].id,marketUrl:marketUrl(units[0].id),count})
}
export async function planner(req,env,c){
 const u=new URL(req.url),db=env.DB,parts=u.pathname.slice('/api/planner/'.length).split('/').filter(Boolean)
 const localPreview=local(u,env),permitted=env.PLANNER_ENABLED==='1'&&(env.PLANNER_LOCAL!=='1'||localPreview)
 const owner=permitted&&(localPreview?c.id:await c.requester())||null
 const hostedPlanning=!!(permitted&&owner&&!localPreview&&typeof env.AI?.run==='function'),aiProvider=hostedPlanning?'Cloudflare Workers AI':null
 if(permitted&&parts[0]==='work'&&uuid.test(parts[1])&&parts[2]==='files'&&parts.length<=4){
  check(c.id,'Start an OpenWork session.',401)
  return workFiles(req,db,c.id,owner,parts[1],parts[3],c)
 }
 const enabled=permitted&&(localPreview||!!owner&&(env.PLANNER_MEMBERS_ONLY!=='1'||!!await q(db,'SELECT 1 FROM planner_members WHERE owner=?',owner).first()))
 if(parts[0]==='availability'&&parts.length===1&&req.method==='GET')return c.json({enabled,signInRequired:permitted&&!localPreview&&!owner,localPreview,hostedPlanning:enabled&&hostedPlanning,aiProvider:enabled?aiProvider:null})
 check(permitted,'Planner unavailable.',404)
 check(owner,localPreview?'Start an OpenWork session.':'Sign in with Nostr to open the planner.',401)
 check(enabled,'Planner unavailable.',404)
 if(req.method==='GET'&&parts.length===1&&parts[0]==='guides')return c.json({guides:await listGuides(env,owner),feeRateBps:configuredFeeBps(env),hostedPlanning,aiProvider})
 if(req.method==='GET'&&parts.length===3&&parts[0]==='guides'&&parts[2]==='cover'){
  const guide=await allowedGuide(env,owner,parts[1]);check(guide.coverUrl,'Cover unavailable.',404)
  const headers={'content-type':'image/jpeg','cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','cross-origin-resource-policy':'same-origin'};
  if(!localPreview){
   const file=publisherCoverFile(guide.id);
   check(file&&env.PLANNER_GUIDE_CATALOG==='1'&&env.PLANNER_PPST_COVERS==='1'&&env.IMPRESSION_VIDEOS,'Cover unavailable.',404)
   const image=await env.IMPRESSION_VIDEOS.get('planner/ppst/'+file);
   check(image,'Cover unavailable.',404);
   return new Response(image.body,{headers})
  }
  const r=await q(db,"SELECT json_extract(metadata,'$.coverJpeg') AS jpeg FROM planner_guide_versions WHERE guide_id=?",guide.id).first()
  check(r?.jpeg&&r.jpeg.length<=80000,'Cover unavailable.',404)
  return new Response(Uint8Array.from(atob(r.jpeg),x=>x.charCodeAt(0)),{headers})
 }
 check(parts[0]==='campaigns','Page not found.',404)
 if(parts.length===1){
  if(req.method==='GET'){const rows=(await q(db,"SELECT id,json_extract(plan,'$.goal') goal,json_extract(plan,'$.approved') approved,updated_at AS updatedAt FROM planner_campaigns WHERE owner=? ORDER BY updated_at DESC",owner).all()).results;return c.json({campaigns:rows})}
  check(req.method==='POST','Unsupported request.',405)
  const x=await c.body(req,9000);check(typeof x.goal==='string'&&x.goal.trim()&&x.goal.length<=2600,'Describe the outcome in 2,600 characters or fewer.')
  const ctx={guideId:bounded(x.guideId,120),goal:x.goal.trim(),region:bounded(x.region,90),locale:x.locale==='es'?'es':'en'};operatorTerms(ctx,x,{bps:configuredFeeBps(env)});const guide=await allowedGuide(env,owner,ctx.guideId)
  check(!await q(db,'SELECT 1 FROM planner_campaign_days WHERE owner=? AND day=unixepoch()/86400 AND created>=24',owner).first(),'You created 24 campaigns today. You can create another after midnight UTC.',429)
  const result=await generatePlan(env,ctx,owner,{hosted:x.hostedPlanning===true})
  const plan=run(()=>normalizePlan(result.plan,{...ctx,budgetSats:ctx.budgetSats??(satAmounts(ctx.goal).includes(result.plan.budgetSats)?result.plan.budgetSats:null),feeReserveSats:ctx.feeReserveSats,requestedUsd:ctx.requestedUsd??(explicitDollar(ctx.goal,result.plan.requestedUsd)?result.plan.requestedUsd:null),proofPrivacy:'private',assets:[]}))
  cited(plan,guide);const r={id:crypto.randomUUID(),rev:1,owner,updated_at:Date.now(),plan:JSON.stringify(plan),provider:String(result.provider)}
  // No session or recovery code can resolve this non-hex token hash.
  const create=[q(db,'INSERT INTO planner_campaigns VALUES(?,?,?,?,?,?,?)',r.id,owner,r.rev,r.plan,r.provider,r.updated_at,crypto.randomUUID())]
  if(!localPreview)create.unshift(q(db,'INSERT INTO workers(id,token_hash,created) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING',owner,owner,r.updated_at))
  try{await db.batch(create)}catch(e){if(/planner_campaign_limit/.test(String(e)+' '+e?.cause))fail(429,'You created 24 campaigns today. You can create another after midnight UTC.');throw e}
  return c.json(await details(env,r),201)
 }
 const [,id,act,tid,op]=parts;check(uuid.test(id),'Campaign unavailable.',404)
 let r=await owned(db,id,owner);check(r,'Campaign unavailable.',404);const guide=await allowedGuide(env,owner,JSON.parse(r.plan).guideId)
 r=await reconciled(db,r);const p=JSON.parse(r.plan)
 if(req.method==='GET'){
  if(parts.length===2)return c.json(await details(env,r))
  if(parts.length===4&&act==='assets'){const a=p.assets.find(a=>a.id===tid);check(a,'File unavailable.',404);const blob=await q(db,'SELECT bytes FROM planner_assets WHERE id=? AND campaign=?',tid,id).first();check(blob,'File unavailable.',404);return download(blob,a.name)}
  if(act==='tasks'&&op==='preview'){const t=run(()=>workerView(p,tid));return c.json({task:{...t,assets:t.assets.map(a=>({...a,url:'/api/planner/campaigns/'+id+'/assets/'+a.id}))}})}
  fail(404,'Page not found.')
 }
 check(req.method==='POST','Unsupported request.',405)
 if(act==='assets'&&parts.length===3)return c.json(await details(env,await addAsset(req,db,r,p)))
 const x=await c.body(req,88000)
 if(act==='tasks'&&op==='handoff')return handoff(env,r,p,readyTask(p,tid),x,c)
 check(x.rev===r.rev,'The campaign changed. Refresh before saving.',409)
 if(act==='propose'||act==='expand-family'){
  const instruction=act==='expand-family'?'':x.instruction
  if(act==='propose')check(typeof x.instruction==='string'&&x.instruction.trim()&&x.instruction.length<=1600,'Describe a change in 1,600 characters or fewer.')
  // Never supply private notes, binary materials or worker evidence to a model.
  const safe={...p,assets:p.assets.filter(a=>a.kind==='file'&&a.visibility==='workers'&&a.approved).map(a=>({id:a.id,name:a.name,kind:a.kind,approved:true,visibility:a.visibility}))}
  const z=act==='expand-family'?expandedFamily(p,guide):await proposePlan(env,safe,instruction.trim(),owner,{hosted:x.hostedPlanning===true}),candidate={...z.plan}
  // A model cannot invent authority to increase a spending cap. Match a stated sat amount.
  const literalSats=satAmounts(instruction),dollar=explicitDollar(instruction,candidate.requestedUsd)
  if(candidate.requestedUsd!==p.requestedUsd&&!dollar)candidate.requestedUsd=p.requestedUsd
  if(candidate.budgetSats!==p.budgetSats&&!literalSats.includes(candidate.budgetSats)&&!(candidate.budgetSats==null&&dollar))candidate.budgetSats=p.budgetSats
  candidate.feeReserveSats=p.feeReserveSats
  const next=cited(prepareEdited(p,candidate,false,configuredFeeBps(env)),guide),diff=changes(p,next)
  const token=crypto.randomUUID()
  if(diff.length)await db.batch([q(db,'DELETE FROM planner_proposals WHERE campaign=? OR expires<?',id,Date.now()),q(db,'INSERT INTO planner_proposals VALUES(?,?,?,?,?,?)',token,id,r.rev,JSON.stringify(next),String(z.provider),Date.now()+30*60*1000)])
  return c.json({token:diff.length?token:null,rev:r.rev,changes:diff,plan:next,economics:economics(next),provider:z.provider})
 }
 if(act==='apply'){const z=await q(db,'SELECT plan,provider FROM planner_proposals WHERE token=? AND campaign=? AND rev=? AND expires>?',String(x.token),id,r.rev,Date.now()).first();check(z,'Proposal expired or already applied. Refresh and try again.',409);r=await save(db,r,JSON.parse(z.plan),{provider:z.provider,extra:op=>[q(db,'DELETE FROM planner_proposals WHERE campaign=? AND '+won,id,id,op)]})}
 else if(act==='edit')r=await save(db,r,cited(prepareEdited(p,x,true,configuredFeeBps(env)),guide))
 else if(act==='approve'){if(!p.approved)r=await save(db,r,run(()=>approvePlan(p)))}
 else if(act==='tasks'&&op==='complete'){
  const t=readyTask(p,tid),units=x.count??1;check(p.approved,'Approve the plan before recording completed work.',409)
  const asset=x.assetId?p.assets.find(a=>a.id===x.assetId&&a.visibility==='workers'&&a.approved&&a.kind==='file'):null
  if(x.assetId)check(asset,'Select an explicitly shared, approved file.',409)
  const next=run(()=>recordCompletion(p,t.id,{kind:'internal',units,...(asset?{outputAsset:asset,shareWith:p.tasks.filter(a=>a.deps.includes(t.id)&&asset.taskIds?.includes(a.id)).map(a=>a.id)}:{})}));r=await save(db,r,next)
 }else fail(404,'Action unavailable.')
 return c.json(await details(env,r))
}
