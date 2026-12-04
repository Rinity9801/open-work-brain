import {locationHint} from './location.js'
import {locate,placementCamera,mapInto} from './poster-ui.js'
import {renderQR} from './market-qr.js'
const el=(tag,txt='')=>Object.assign(document.createElement(tag),{textContent:txt})
const a=(txt,href)=>Object.assign(el('a',txt),{href,className:'action secondary'})
function button(txt,fn){const b=Object.assign(el('button',txt),{type:'button',className:'action'});b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await fn()}finally{b.disabled=false}};return b}
export async function presentation(root,route,{api,session,active,onLeave,key}){
 const h=el('h1',route==='room-screen'?'Earn US$1 in this room':route==='venue-test'?'Private venue tests':route==='room'?'Photograph a room poster':'Completed posters in Venezuela')
 const msg=el('p'),body=el('section');msg.setAttribute('role','status');body.className='card stack';root.replaceChildren(h,msg,body)
 let timer,dispose=()=>{},busy=false,view='list'
 if(route!=='room'&&route!=='venue-test')document.body.classList.add('presenting')
 onLeave(()=>{clearInterval(timer);dispose();document.body.classList.remove('presenting')})
 const safe=fn=>async()=>{if(!active()||busy)return;busy=true;msg.textContent='';try{await fn()}catch(e){if(active())msg.textContent=e.message}finally{busy=false}}
 const refresh=()=>button('Refresh',safe(load))
 const roomUrl=new URL('/#room',location.origin).href
 const earnings=()=>a('Open Earnings to withdraw','/single-player#earnings')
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
 async function dashboard(){
  const {posters}=await api('caracas/dashboard');if(!active())return
  body.replaceChildren();msg.textContent=posters.length+' completed · '+posters.filter(r=>r.status==='paid').length+' paid by Lightning'
  const nav=el('div');nav.className='actions';for(const v of ['list','map']){const b=button(v==='list'?'List':'Map',safe(async()=>{view=v;await dashboard()}));b.setAttribute('aria-pressed',String(view===v));nav.append(b)}body.append(nav)
  const status={credited:'Credited to Earnings',partial:'Partially withdrawn',paid:'Paid by Lightning'}
  if(view==='list'){const ol=el('ol');posters.forEach((r,i)=>ol.append(el('li','Poster '+(posters.length-i)+' · '+r.sats+' sats · '+status[r.status])));body.append(ol)}
  else{const map=el('div'),groups=new Map();for(const r of posters){if(!Number.isFinite(r.lat)||!Number.isFinite(r.lng))continue;const key=r.lat+','+r.lng,group=groups.get(key)||{lat:r.lat,lng:r.lng,n:0,paid:0};group.n++;if(r.status==='paid')group.paid++;groups.set(key,group)}body.append(map,el('p','Green glow = settled Lightning payment. Gray = credited, awaiting full withdrawal. Nearby posters share an approximate marker.'));mapInto(map,{city:'venezuela',markers:[...groups.values()].map(g=>({...g,paid:g.paid>0,label:g.paid+' paid of '+g.n+' completed'}))});const missing=posters.filter(r=>r.lat===null||r.lng===null).length;if(missing)body.append(el('p',missing+' completed posters have no retained map location.'))}
  if(!posters.length)body.append(el('p','No completed Venezuela posters yet. Room photos are counted separately.'))
  body.append(refresh(),a('Show audience QR','#room-screen'),a('View job','#caracas-posters'))
  const funding=el('details');funding.append(el('summary','Fund room rewards'),el('p','One separate invoice covers 25 US$1 rewards plus a 1,600-sat routing fee reserve. No automatic refill.'));body.append(funding);
  async function checkout(create){const r=await api('caracas/'+(create?'room-checkout':'room-sync'),{});if(!active()||!funding.isConnected)return;funding.querySelector('.bill')?.remove();const out=el('div');out.className='bill';funding.append(out);if(r.status==='funded'){out.textContent='Funded. Do not pay again.';return}if(r.status==='expired'){out.textContent='Invoice expired. Do not pay.';return}if(!r.invoice||r.status!=='unpaid'){out.textContent=r.status==='unfunded'?'No invoice yet.':'Awaiting funding confirmation.';return}const qr=el('canvas');qr.className='room-qr';out.append(el('p',r.unitSats+' sats × 25 + '+r.feeReserve+' sats for fees = '+r.total+' sats.'),qr,a('Pay in wallet','lightning:'+r.invoice));await renderQR(qr,r.invoice)}
  funding.append(button('Prepare one invoice',safe(()=>checkout(true))),button('Check payment',safe(()=>checkout(false))))
 }
 await safe(load)();if(active()&&route==='room-screen')timer=setInterval(safe(load),10000)
}
