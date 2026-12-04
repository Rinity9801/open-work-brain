import {locationHint} from './location.js'
import {locate,placementCamera,mapInto} from './poster-ui.js'
import {renderQR} from './market-qr.js'
const el=(tag,txt='')=>Object.assign(document.createElement(tag),{textContent:txt})
const a=(txt,href)=>Object.assign(el('a',txt),{href,className:'action secondary'})
function button(txt,fn){const b=Object.assign(el('button',txt),{type:'button',className:'action'});b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await fn()}finally{b.disabled=false}};return b}
export async function presentation(root,route,{api,session,active,onLeave,key}){
 const h=el('h1',route==='room-screen'?'Earn US$1 in this room':route==='venue-test'?'Private venue tests':route==='room'?'Photograph a room poster':'Poster campaign dashboard')
 const msg=el('p'),body=el('section');msg.setAttribute('role','status');body.className='card stack';root.replaceChildren(h,msg,body)
 let timer,dispose=()=>{},busy=false,view='activity',filter='all',page=1
 if(route!=='room'&&route!=='venue-test')document.body.classList.add('presenting')
 onLeave(()=>{clearInterval(timer);dispose();document.body.classList.remove('presenting')})
 const safe=fn=>async()=>{if(!active()||busy)return;busy=true;msg.textContent='';try{await fn()}catch(e){if(active())msg.textContent=e.message}finally{busy=false}}
 const refresh=()=>button('Refresh',safe(load))
 const roomUrl=new URL('/#room',location.origin).href
 const earnings=()=>a('Open Earnings to withdraw','/league#earnings')
 function camera(){body.replaceChildren(el('p','Choose any one of the three posters. Include its message and the wall.'));dispose();dispose=placementCamera(body,{task:{poster:{count:1}},work:{},api:route==='venue-test'?((path,data)=>api(path==='caracas/room-photo'?'private-venue/photo':path,data)):api,session,alive:active,endpoint:'caracas/room-photo',ai:true,reload:async r=>{if(!active())return;if(r.credited){dispose();body.replaceChildren(el('h2','US$1 credited'),el('p',r.earnedSats+' sats are available in Earnings.'),earnings(),...(route==='venue-test'?[refresh()]:[]))}else{camera();msg.textContent=r.reason||'The poster could not be verified. Try a clearer photo.'}}});return body.querySelector('.poster-camera button')}
 async function load(){
  if(route==='venue-test'){
   if(key){body.replaceChildren(button('Use this phone for the ten tests',safe(async()=>{await session();await api('private-venue/bind',{key});key=null;location.hash='caracas-posters'})));return}
   const s=await api('private-venue/status');if(!active())return;body.replaceChildren();msg.textContent=s.funded?s.remaining+' of 10 test rewards remaining.':'Waiting for your US$10 payment.'
   if(s.funded&&s.remaining)body.append(el('p','Take a fresh photo of a poster on the wall. Tap Allow when your phone asks for location.'),button('Start next photo',async()=>camera()?.click()))
   body.append(refresh(),earnings());return
  }
  if(route==='poster-dashboard'){await dashboard();return}
  const s=await api('caracas/room');if(!active())return
  if(route==='room-screen'){
   if(!body.querySelector('canvas')){const qr=el('canvas');qr.setAttribute('aria-label','Scan to photograph a room poster');qr.className='room-qr';body.append(qr,el('h2','Scan. Photograph any of the three posters. Earn US$1.'),el('p','One reward per worker account.'),a('Open the room job',roomUrl),el('p',roomUrl));await renderQR(qr,roomUrl)}
   msg.textContent=s.funded?s.remaining+' available · '+s.credited+' of 25 credited':'Awaiting room funding. Rewards are not open yet.';return
  }
  body.replaceChildren()
  if(s.mine){body.append(el('h2','You’ve earned your room reward'),earnings());return}
  if(s.holdUntil){camera();return}
  if(!s.funded||!s.remaining){body.append(el('p',s.funded?'All room rewards are reserved or claimed.':'Room rewards open after the organizer prepays.'),refresh());return}
  body.append(el('p','Take your own photo of any one of the three posters on the wall. One verified photo earns US$1 ('+s.unitSats+' sats).'),
   el('p',locationHint),button('Open camera',safe(async()=>{msg.textContent='Checking your location…';const p=await locate();if(!active())return;await session();if(!active())return;const r=await api('caracas/room-claim',{...p,takenAt:Date.now()});if(!active())return;msg.textContent='';if(r.credited){await load();return}camera()?.click()})))
 }
 const sats=amount=>amount.toLocaleString('en-US')+' sats'
 function metric(label,value,detail){
  const card=Object.assign(el('div'),{className:'campaign-metric'})
  card.append(el('span',label),el('strong',value))
  if(detail)card.append(el('small',detail))
  return card
 }
 function showActivity(activity,summary,posters){
  const tools=Object.assign(el('div'),{className:'campaign-tools'})
  const label=el('label','Filter submissions')
  const select=el('select');select.id='campaign-filter';label.htmlFor=select.id
  const statuses={all:'All submissions',checking:'Checking photo',review:'Needs review',pass:summary.autoApprove?'Waiting for credit':'Ready for approval',approved:'Approved',rejected:'Rejected'}
  for(const [state,name] of Object.entries(statuses)){
   const option=el('option',name);option.value=state;select.append(option)
  }
  select.value=activity.filter
  select.onchange=safe(async()=>{filter=select.value;page=1;await dashboard();body.querySelector('select')?.focus()})
  tools.append(label,select,el('span','Caracas time'));body.append(tools)
  const payments=new Map(posters.map(p=>[p.id,p]))
  const list=Object.assign(el('ul'),{className:'campaign-activity'})
  for(const row of activity.rows){
   const item=el('li'),line=Object.assign(el('div'),{className:'campaign-entry'})
   const date=new Date(row.uploaded),time=el('time',date.toLocaleString('en-CA',{
    year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'America/Caracas'
   }))
   time.dateTime=date.toISOString()
   const approvals={automatic:'Approved by AI',reviewer:'Approved by reviewer'}
   const status=el('strong',approvals[row.approvalSource]||statuses[row.status])
   line.append(status,time);item.append(line)
   const reward=payments.get(row.id)
   if(reward){
    item.append(el('p',reward.status==='paid'?'Paid by Lightning':reward.status==='partial'?'Partially withdrawn':'Credited to Earnings'))
    const amount=el('p',reward.status==='partial'?sats(reward.withdrawnSats)+' / '+sats(reward.sats):sats(reward.sats))
    amount.className='campaign-credit';item.append(amount)
   }
   if(row.reason&&row.status!=='approved')item.append(el('p',row.reason))
   if(row.hasPhoto){
    const proof=el('details');proof.append(el('summary','View proof photo'))
    proof.ontoggle=()=>{
     if(!proof.open||proof.querySelector('img'))return
     const photo=el('img');photo.alt='Placement photo';photo.src='/api/caracas/proof/'+encodeURIComponent(row.id);proof.append(photo)
    }
    item.append(proof)
   }
   list.append(item)
  }
  if(!activity.rows.length)body.append(el('p','No submissions in this view.'))
  else body.append(list)
  const lastPage=Math.ceil(activity.total/activity.pageSize)
  if(lastPage>1){
   const pagination=Object.assign(el('div'),{className:'actions campaign-pagination'})
   const prev=button('Previous',safe(async()=>{page--;await dashboard()})),next=button('Next',safe(async()=>{page++;await dashboard()}))
   prev.disabled=activity.page<=1;next.disabled=activity.page>=lastPage
   pagination.append(prev,el('span',activity.page+' of '+lastPage),next);body.append(pagination)
  }
 }
 function showMap(posters){
  const map=el('div'),groups=new Map()
  for(const r of posters){
   if(!Number.isFinite(r.lat)||!Number.isFinite(r.lng))continue
   const key=r.lat+','+r.lng,group=groups.get(key)||{lat:r.lat,lng:r.lng,n:0,paid:0}
   group.n++
   if(r.status==='paid')group.paid++
   groups.set(key,group)
  }
  body.append(map,el('p','Green glow shows a settled Lightning payment. Gray shows a credit awaiting full withdrawal. Poster locations are approximate.'))
  mapInto(map,{city:'venezuela',markers:[...groups.values()].map(g=>({...g,paid:g.paid>0,label:g.paid+' paid of '+g.n+' completed'}))})
  if(!groups.size)body.append(el('p','No approved posters with a map location yet.'))
 }
 async function dashboard(){
  const path='caracas/dashboard?'+new URLSearchParams({filter,page})
  let data
  try{data=await api(path)}catch(e){
   if(active())body.replaceChildren(a('Open reviewer sign-in','#leo-caracas'),refresh())
   throw e
  }
  if(!active())return
  const {activity,summary,posters}=data
  body.className='campaign-admin stack'
  body.replaceChildren()
  const top=Object.assign(el('div'),{className:'campaign-admin-bar'})
  top.append(el('strong',summary.autoApprove?'AI auto-approval on':'Reviewer approval'),refresh(),a('Review and sharing','#leo-caracas'))
  const stats=Object.assign(el('div'),{className:'campaign-stats'})
  stats.append(
   metric('Funded placements',summary.funded,summary.placementsRemaining+' available · '+summary.goal+' target'),
   metric('Participant slots',summary.claimed+' / '+summary.seatCap,summary.seatsRemaining+' available'),
   metric('Photos submitted',summary.submitted,''),
   metric('Approved posters',summary.counts.approved,summary.fullyWithdrawn+' fully withdrawn')
  )
  const rewards=Object.assign(el('div'),{className:'campaign-stats campaign-wallet'})
  rewards.append(
   metric('Credited to Earnings',sats(summary.creditedSats),summary.unitSats?sats(summary.unitSats)+' per approved poster':'Awaiting funding'),
   metric('Withdrawn over Lightning',sats(summary.withdrawnSats),summary.partlyWithdrawn+' partially withdrawn')
  )
  const nav=Object.assign(el('div'),{className:'actions campaign-tabs'})
  for(const [v,name] of [['activity','Submissions'],['map','Map']]){
   const b=button(name,safe(async()=>{view=v;await dashboard();body.querySelector('.campaign-tabs [aria-pressed=true]')?.focus()}))
   b.setAttribute('aria-pressed',String(view===v));nav.append(b)
  }
  const queue=Object.assign(el('dl'),{className:'campaign-queue'})
  for(const [count,label] of [
   [summary.counts.checking,'Checking photo'],[summary.counts.review,'Needs review'],
   [summary.counts.pass,summary.autoApprove?'Waiting for credit':'Ready for approval'],[summary.counts.rejected,'Rejected']
  ]){
   const stage=el('div');stage.append(el('dt',label),el('dd',count));queue.append(stage)
  }
  body.append(top,stats,queue,rewards,nav)
  if(view==='activity')showActivity(activity,summary,posters)
  else showMap(posters)
  const links=Object.assign(el('div'),{className:'actions'})
  links.append(a('View job','#caracas-posters'))
  if(summary.canFundRoom)links.append(a('Show audience QR','#room-screen'))
  body.append(links)
  if(summary.canFundRoom)roomFundingControls()
 }
 function roomFundingControls(){
  const funding=el('details');funding.append(el('summary','Fund room rewards'),el('p','One separate invoice covers 25 US$1 rewards plus a 1,600-sat routing fee reserve. No automatic refill.'));body.append(funding);
  async function checkout(create){const r=await api('caracas/'+(create?'room-checkout':'room-sync'),{});if(!active()||!funding.isConnected)return;funding.querySelector('.bill')?.remove();const out=el('div');out.className='bill';funding.append(out);if(r.status==='funded'){out.textContent='Funded. Do not pay again.';return}if(r.status==='expired'){out.textContent='Invoice expired. Do not pay.';return}if(!r.invoice||r.status!=='unpaid'){out.textContent=r.status==='unfunded'?'No invoice yet.':'Awaiting funding confirmation.';return}const qr=el('canvas');qr.className='room-qr';out.append(el('p',r.unitSats+' sats × 25 + '+r.feeReserve+' sats for fees = '+r.total+' sats.'),qr,a('Pay in wallet','lightning:'+r.invoice));await renderQR(qr,r.invoice)}
  funding.append(button('Prepare one invoice',safe(()=>checkout(true))),button('Check payment',safe(()=>checkout(false))))
 }
 await safe(load)();if(active()&&route==='room-screen')timer=setInterval(safe(load),10000)
}
