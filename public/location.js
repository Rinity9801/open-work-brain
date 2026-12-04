export const locationHint='When your phone asks for your location, tap Allow.'
function blockedHint() {
 const safariPhone=/iPhone|iPod|iPad/.test(navigator.userAgent)&&/Safari/.test(navigator.userAgent)&&!/CriOS|FxiOS|EdgiOS|OPiOS/.test(navigator.userAgent)
 return safariPhone
  ? 'In Safari, tap the page menu beside the address. Open Website Settings (or …), then choose Location → Ask for this site. Return here and check again.'
  : 'Allow location for this site in your browser settings, then check again.'
}
export function locate(){
 return new Promise(resolve=>{
  if(!navigator.geolocation)return resolve({error:'This browser cannot share location. Open the pilot in Safari or Chrome.'})
  let done=false;const end=x=>{if(done)return;done=true;clearTimeout(timer);resolve(x)},timer=setTimeout(()=>end({error:'Location timed out. Move near a window and try again.'}),14500)
  navigator.geolocation.getCurrentPosition(p=>{
   const {latitude:lat,longitude:lng,accuracy}=p.coords
   if(!Number.isFinite(accuracy)||accuracy>100||accuracy<=0)return end({error:'Location is only accurate to '+(Number.isFinite(accuracy)?Math.ceil(accuracy)+' m':'an unknown distance')+'. Turn on Precise Location or move outside, then try again.'})
   end({position:{lat,lng,accuracy},stamp:p.timestamp||Date.now()})
  },e=>end({blocked:e.code===1,error:e.code===1?blockedHint():e.code===3?'Location timed out. Move near a window and try again.':'Your phone could not locate you. Check Location Services and try again.'}),{enableHighAccuracy:true,maximumAge:0,timeout:12000})
 })
}
export function inviteLocation(){
 try{if(sessionStorage.getItem('ow-location-intro'))return}catch{}
 const d=document.createElement('dialog');d.innerHTML='<h2>Use location for photo tasks?</h2><p>When you submit a photo, the app checks your phone’s location against the hackathon pin. When your phone asks for your location, tap Allow.</p><p role="status" class="inline-status"></p><button class="action">Enable location</button><button class="secondary">Browse for now</button>'
 document.body.append(d);const [allow,skip]=d.querySelectorAll('button'),status=d.querySelector('[role=status]')
 const close=()=>{try{sessionStorage.setItem('ow-location-intro','seen')}catch{}d.close();d.remove()}
 skip.onclick=close;d.addEventListener('cancel',e=>{e.preventDefault();close()});allow.onclick=async()=>{allow.disabled=true;status.textContent='Waiting for your phone’s location…';const r=await locate();if(!d.isConnected)return;if(r.error){status.textContent=r.error;allow.textContent=r.blocked?'Check again after changing settings':'Retry location';allow.disabled=false}else close()}
 d.showModal()
}
