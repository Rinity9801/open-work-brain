import {parseInvoice} from './invoice.js';
let decoder;
function loadDecoder(){
 if(globalThis.jsQR)return Promise.resolve(globalThis.jsQR);
 if(!decoder)decoder=new Promise((ok,no)=>{const s=document.createElement('script');s.src='/vendor/jsqr/jsQR.js';s.onload=()=>ok(globalThis.jsQR);s.onerror=()=>{decoder=null;no(Error('Could not load the scanner. Paste your invoice instead.'))};document.head.append(s)});
 return decoder;
}
export function withdrawForm(parent,limit,submit,allowsAmountless=false){
 const make=(t,text)=>Object.assign(document.createElement(t),{textContent:text||''});
 const label=make('label','Lightning invoice'),input=make('textarea'),scan=make('button','Scan invoice'),cancel=make('button','Close camera'),video=make('video'),status=make('p'),al=make('label','Withdrawal amount in sats'),amt=make('input'),pay=make('button','Withdraw');
 label.append(input);al.append(amt);amt.type='number';amt.min=1;amt.step=1;amt.max=limit;amt.value=limit;input.autocomplete='off';input.spellcheck=false;input.placeholder='Paste or scan an invoice';status.setAttribute('role','status');
 for(const b of [scan,cancel,pay]){b.type='button';b.className='action'}
 video.playsInline=true;video.muted=true;video.style.width='100%';parent.append(label,scan,video,cancel,al,pay,status);
 let stream,timer,seq=0,busy=false,dead=false;
 function stop(){seq++;clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;video.hidden=cancel.hidden=true;scan.disabled=busy}
 function validate(){let sats;al.hidden=true;pay.disabled=true;pay.textContent='Withdraw';status.textContent='';
  if(!input.value.trim())return;
  try{const inv=parseInvoice(input.value,Date.now(),Number.MAX_SAFE_INTEGER,true);
   if(inv.sats===null&&!allowsAmountless){status.textContent='This invoice has no amount. In your receiving wallet, tap Receive and enter 1 to '+limit+' sats. Scan or paste the new invoice here. Your earnings are still available.';return}
   al.hidden=inv.sats!==null;sats=inv.sats??Number(amt.value);
   if(!Number.isSafeInteger(sats)||sats<1||sats>limit)throw Error('Choose an invoice or amount between 1 and '+limit+' sats.');
   pay.textContent='Withdraw '+sats+' sats';pay.disabled=busy;if(inv.sats===null)status.textContent='Choose how many sats to withdraw.';return sats
  }catch(e){status.textContent=e.message}
 }
 input.oninput=amt.oninput=validate;cancel.onclick=()=>{stop();validate()};
 scan.onclick=async()=>{stop();const id=seq;scan.disabled=true;cancel.hidden=false;status.textContent='Point your camera at a Lightning invoice.';
  try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera unavailable. Paste your invoice instead.');
   const read=await loadDecoder();if(seq!==id)return;const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
   if(seq!==id){media.getTracks().forEach(t=>t.stop());return}stream=media;video.srcObject=media;video.hidden=false;await video.play();
   const canvas=make('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
   function frame(){if(seq!==id)return;try{if(video.readyState>=2&&video.videoWidth){const scale=Math.min(1,900/Math.max(video.videoWidth,video.videoHeight));canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);ctx.drawImage(video,0,0,canvas.width,canvas.height);const decoded=read(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height);if(decoded){stop();input.value=decoded.data;validate();return}}timer=setTimeout(frame,160)}catch{stop();status.textContent='Could not read the camera. Paste your invoice instead.'}}
   frame()
  }catch(e){if(seq===id){stop();status.textContent=e.name==='NotAllowedError'?'Allow camera access or paste your invoice.':e.message}}
 };
 pay.onclick=async()=>{if(busy)return;const sats=validate();if(!sats)return;busy=true;stop();input.disabled=amt.disabled=pay.disabled=true;status.textContent='Checking withdrawal…';
  try{await submit(input.value.trim(),sats)}catch(e){if(!dead){status.textContent=e.name==='TimeoutError'?'Payment status is unknown. Refresh Earnings before trying again.':e.message}}finally{busy=false;if(!dead){input.disabled=amt.disabled=scan.disabled=pay.disabled=false}}};
 const hide=()=>{if(document.hidden){stop()}};document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',stop);stop();validate();return ()=>{dead=true;stop();document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',stop)}
}
