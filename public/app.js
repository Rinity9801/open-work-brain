import {locationResult} from './venue.js';
import {locate,inviteLocation} from './location.js';
import {checkPhoto} from './quality.js';
const $=s=>document.querySelector(s),V=$('#view'),N=$('#notice'),H=$('#heading');let closeCamera=()=>{};let S,tab='For you',epoch=0;
function node(t,txt,cls){const e=document.createElement(t);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e}
function btn(label,fn,cls='action'){const b=node('button',label,cls);b.type='button';b.onclick=fn;return b}
async function api(path,body){const r=await fetch('/api/'+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)});const j=await r.json().catch(()=>({error:'The server could not confirm the request.'}));if(!r.ok)throw Error(j.error||'Could not connect.');return j}
const tabs=['For you','Levels','Ranks','Earnings','You'];for(const t of tabs)$('nav').append(btn(t,()=>render(t),'navbtn'));$('#balance').onclick=()=>render('Earnings');
function box(){const c=node('section',undefined,'card');V.append(c);return c}
function lock(m){return m.level===2?'Opens after your first accepted venue photo.':'Opens after 10 accepted book pages.'}
const celebrated=new Set();
function replayButton(){return btn('Replay demo',()=>location.assign('/replay'),'secondary replay-button')}
function milestone(s){
 const c=box();c.classList.add('milestone');const badge=node('span','✓','seal');badge.setAttribute('aria-hidden','true');
 const label=node('span','LEVEL 1 COMPLETE','eyebrow');c.append(badge,label);
 const key='ow:first-place:'+s.firstPlace.id;let fresh=!celebrated.has(key);
 try{fresh=fresh&&!localStorage.getItem(key);if(fresh)localStorage.setItem(key,'1')}catch{}
 if(fresh){celebrated.add(key);c.classList.add('celebrate');c.setAttribute('role','status')}
 c.append(node('h2',fresh&&s.level===2?'Level 2 unlocked!':'You’re at Level '+s.level),node('p','Venue photo accepted · '+s.firstPlace.amount+' sats earned.'));
 c.append(replayButton());
}
async function render(t=tab){
 closeCamera();const id=++epoch;tab=t;H.textContent=t;V.replaceChildren();N.textContent='';for(const b of $('nav').children)b.setAttribute('aria-current',b.textContent===t?'page':'false');
 try{const s=await api('status');if(epoch!==id)return;S=s;$('#balance').textContent='Earnings';
 if(t==='For you'||t==='Levels'){
  if(s.firstPlace)milestone(s);
  const missions=t==='For you'&&s.firstPlace?[...s.missions.filter(m=>m.id!=='place'),...s.missions.filter(m=>m.id==='place')]:s.missions;
  for(const m of missions){
   const done=m.id==='place'&&s.firstPlace,c=box(),r=node('div',undefined,'line');
   if(done&&t==='For you'){c.append(node('small','✓ Completed · '+m.title));continue}
   r.append(node('span',['','Place','Book','Nuance'][m.level]+' · Level '+m.level,'eyebrow'),node('span',done?'✓ Completed':m.reward+' sats','tag'));
   c.append(r,node('h2',m.title),node('p',m.brief));
   if(m.level>s.level)c.append(node('small',lock(m)));else if(!m.funded)c.append(node('small','Waiting for funding'));else c.append(btn(done?'Take another venue photo':m.id==='book'?'Scan a page':m.level===3?'Answer question':'Open camera',()=>task(m),done?'secondary':'action'));
  }
 }
 if(t==='Ranks'){const xs=await api('ranks');if(epoch!==id)return;const c=box();if(!xs.length)c.append(node('p','The first accepted task opens the leaderboard.'));else for(const [i,x] of xs.entries())c.append(node('p',(i+1)+'. Worker '+x.handle+' · '+x.xp+' XP'))}
 if(t==='Earnings'){const c=box();let w={available:0,payouts:[]};if(s.earned){w=await api('wallet/balance');if(epoch!==id)return}c.append(node('h2',w.available+' sats available'),node('p',s.pending+' submissions awaiting review.'));for(const pay of w.payouts||[])c.append(node('p',pay.amount+' sats · '+pay.state));if(w.available>0){const part=w.withdrawable||w.available;if(part<w.available)c.append(node('p','Withdraw up to '+part+' sats at a time. The rest stays available.'));const label=node('label','Paste a Lightning invoice for exactly '+part+' sats'),input=node('textarea');input.autocomplete='off';input.spellcheck=false;label.append(input);const pay=btn('Withdraw '+part+' sats',async()=>{pay.disabled=true;try{await api('wallet/pay',{invoice:input.value.trim()});await render('Earnings')}catch(e){N.textContent=e.message+' Refresh Earnings to check the payment.';pay.disabled=false}});c.append(label,pay)}if((w.payouts||[]).some(p=>p.state!=='paid'&&p.state!=='failed'))c.append(btn('Check payment status',async()=>{try{await api('wallet/reconcile',{});await render('Earnings')}catch(e){N.textContent=e.message}},'secondary'));for(const x of s.history){const why={outside:'Outside the task area',boundary:'Location overlaps the edge of the task area',poor_fix:'Location was too imprecise',capture_time:'Capture time could not be verified',photo_uncertain:'Photo needs a second look',repeat:'Possible repeat photo',location_only:'Location verified',venue_and_photo:'Venue and photo verified'}[x.reviewReason];c.append(node('p',x.mission+' · '+x.state+' · '+x.amount+' sats'+(why?' · '+why:'')))}if(!s.history.length)c.append(node('small','Your work history will appear here.'))}
 if(t==='You'){const c=box();c.append(node('h2','Level '+s.level),node('p',s.places+' accepted place photos · '+s.books+' accepted book pages.'),node('small','This browser holds your worker session. Photos, responses and precise locations are private to review. Only worker aliases and XP appear in Ranks.'));c.append(replayButton());c.append(btn('Save a recovery code',async()=>{try{await api('session',{});const r=await api('recovery/save',{});const code=node('code',r.code);code.style.overflowWrap='anywhere';c.append(node('p','Save this privately. It restores your earnings and replaces any previous code.'),code)}catch(e){N.textContent=e.message}},'secondary'));const restore=node('details'),summary=node('summary','Recover my worker account'),field=node('input'),lab=node('label','Recovery code');field.type='password';lab.append(field);restore.append(summary,lab,btn('Restore',async()=>{try{await api('recovery/restore',{code:field.value.trim()});await render('You')}catch(e){N.textContent=e.message}},'secondary'));c.append(restore)}
 }catch(e){if(epoch===id){N.textContent=e.message;V.append(btn('Try again',()=>render(t)))}}
}
function venueHint(fix){
 if(!S?.venue||!fix?.position)return ''
 if(!Number.isFinite(S.venue.lat))return 'GPS accuracy is about '+Math.ceil(fix.position.accuracy)+' m. Your location is checked against the task pin when you submit.';
 const now=Date.now(),r=locationResult({position:fix.position,takenAt:now},now,S.venue);
 return r==='inside'?'Your location is within the venue.':r==='outside'?'Your location is outside the venue. This photo will need manual review.':'GPS accuracy is about '+Math.ceil(fix.position.accuracy)+' m and crosses the venue edge. Move farther inside for automatic review.';
}
function task(m){const id=++epoch;V.replaceChildren();N.textContent='';H.textContent=m.title;const c=box();c.append(node('p',m.brief));V.append(btn('Back to tasks',()=>render('For you'),'secondary'));
 const submit=async(payload,b,status)=>{b.disabled=true;if(status)status.textContent='Submitting…';try{await api('session',{});const receipt=await api('submit',{mission:m.id,...payload});if(id!==epoch)return;if(m.id==='place'&&receipt.state==='accepted'){await render('For you');if(tab==='For you'){if(receipt.replayed)N.textContent='Already counted. Your progress is up to date.';else if(S?.places>1)N.textContent='Photo accepted. Reward credited.';H.scrollIntoView({block:'start'})}return}await render('Earnings');N.textContent=receipt.replayed?'Already received · '+receipt.state+'.':receipt.state==='accepted'?'Location verified. Your reward is available.':'Submitted for review.';N.scrollIntoView({block:'center'})}catch(e){if(id===epoch){const message=e.name==='TimeoutError'?'Upload timed out. Check Earnings or retry this same photo.':e.message;if(status)status.textContent=message;else N.textContent=message;b.disabled=false}}};
 if(m.level===3){const l=node('label','Your answer'),a=node('textarea');a.maxLength=2000;l.append(a);const b=btn('Submit answer',()=>submit({text:a.value},b));c.append(l,b);return}
 const back=V.lastElementChild;back.textContent='Back';const top=node('div',undefined,'capture-top');top.append(back,node('strong',m.id==='place'?'Venue photo':'Book page'));c.replaceChildren(top);c.classList.add('capture-shell');document.body.classList.add('capturing');
 const controls=node('div',undefined,'capture-controls'),pause=btn('Pause timer',()=>{stopTimer();msg.textContent='Frame your photo, then tap Take photo.'},'secondary');
 let timer=null;
 function stopTimer(){clearInterval(timer);timer=null;pause.hidden=true}
 function armTimer(){if(document.hidden)return;let remaining=5;pause.hidden=false;msg.textContent='Frame your photo · '+remaining+' seconds';timer=setInterval(()=>{if(document.hidden||id!==epoch||!stream){stopTimer();return}if(--remaining<=0){stopTimer();take.click()}else msg.textContent='Frame your photo · '+remaining+' seconds'},1000)}
 const onHide=()=>{if(document.hidden&&timer!==null){stopTimer();msg.textContent='Timer paused. Tap Take photo when ready.'}};
 document.addEventListener('visibilitychange',onHide);
 const video=node('video');video.hidden=true;video.autoplay=true;video.playsInline=true;video.defaultMuted=true;video.muted=true;video.setAttribute('muted','');const review=node('section');c.append(video,review);let shot=0,stream=null;
 const close=()=>{stopTimer();if(stream)for(const track of stream.getTracks())track.stop();stream=null;video.srcObject=null};closeCamera=()=>{close();document.body.classList.remove('capturing');document.removeEventListener('visibilitychange',onHide)};
 let starting=false,readyFix;
 const msg=node('p',undefined,'inline-status');msg.setAttribute('role','status');msg.setAttribute('aria-live','polite');c.insertBefore(msg,video);
 let needsPlay=false;
 async function startPreview(){try{await video.play()}catch(e){if(e.name!=='NotAllowedError')throw e;needsPlay=true;msg.textContent='Tap Start preview to frame your photo.';take.textContent='Start preview';return}needsPlay=false;if(id!==epoch||!stream)return;msg.textContent=venueHint(readyFix)||'Ready to take a photo.';take.textContent='Take photo';armTimer()}
 const open=async()=>{if(starting)return;starting=true;needsPlay=false;close();video.hidden=true;c.classList.remove('shot-review');controls.hidden=false;take.hidden=false;take.disabled=true;take.textContent='Opening camera…';review.replaceChildren();try{
 if(m.level===1&&!(readyFix&&Math.abs(Date.now()-readyFix.stamp)<=30000)){msg.textContent='Checking location before opening the camera…';const r=await locate();if(id!==epoch)return;if(r.error){msg.textContent=r.error;take.textContent='Retry location';return}readyFix=r}
 msg.textContent='Opening camera…';stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false});if(id!==epoch){close();return}video.srcObject=stream;video.hidden=false;await startPreview()
 }catch{close();msg.textContent='Camera access is off or unavailable. Allow Camera for this site, then try again.';take.textContent='Retry camera'}finally{take.disabled=false;starting=false}};
 const take=btn('Open camera',async()=>{if(!stream){await open();return}if(needsPlay){try{await startPreview()}catch{close();msg.textContent='Preview unavailable. Try the camera again.';take.textContent='Retry camera'}return}if(!video.videoWidth){msg.textContent='Camera is still starting. Try again in a moment.';return}
 let change=++shot;const takenAt=Date.now();let fix=m.level===1?locate().then(r=>r.error&&readyFix&&Math.abs(readyFix.stamp-takenAt)<=30000?readyFix:r):Promise.resolve({});const cv=node('canvas'),k=Math.min(1,900/Math.max(video.videoWidth,video.videoHeight));cv.width=Math.max(1,Math.round(video.videoWidth*k));cv.height=Math.max(1,Math.round(video.videoHeight*k));const g=cv.getContext('2d');g.drawImage(video,0,0,cv.width,cv.height);close();c.classList.add('shot-review');controls.hidden=true;video.hidden=true;take.hidden=true;review.replaceChildren();msg.textContent='';const info=node('p',m.level===1?'Submitting sends your photo and checks your location.':'Submit only a page you have permission to share.');const feedback=node('p',undefined,'inline-status');feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');const row=node('div',undefined,'row');
 const redo=btn('Retake',()=>{++shot;open()},'secondary'),send=btn('Use and submit photo',async()=>{send.disabled=true;redo.disabled=true;try{
 if(Date.now()-takenAt>600000){feedback.textContent='This photo is over 10 minutes old. Tap Retake.';return}
 feedback.textContent=m.level===1?'Checking photo location…':'Preparing your photo…';const r=await fix;if(id!==epoch||shot!==change)return;if(r.error){feedback.textContent=r.error+' Your photo is still here.';send.textContent='Retry location and submit';fix=null;return}
 if(m.level===1&&Math.abs(r.stamp-takenAt)>90000){feedback.textContent='The location arrived too late to verify this photo. Tap Retake now that location is ready.';return}
 const jpeg=cv.toDataURL('image/jpeg',.72).split(',')[1];const content=jpeg.length<=420000?jpeg:cv.toDataURL('image/jpeg',.43).split(',')[1];if(content.length>420000){feedback.textContent='The photo is too large. Tap Retake for a smaller frame.';return}
 await submit({jpeg:content,takenAt,position:r.position,permission:m.level===2},send,feedback)
 }catch{feedback.textContent='The photo could not be submitted. Your photo is still here. Try again.'}finally{if(id===epoch&&change===shot){redo.disabled=false;send.disabled=false}}});
 if(m.level===1)fix.then(r=>{if(id===epoch&&change===shot&&r.position)info.textContent=[venueHint(r),'Submitting sends your photo and checks your location.'].join(' ')});
 const runSend=send.onclick;send.onclick=()=>{if(fix===null)fix=locate();return runSend()};row.append(send,redo);review.append(cv,info,feedback,row);
 try{const tips=checkPhoto(g.getImageData(0,0,cv.width,cv.height),m.level===1?'scene':'page').tips;if(tips.length)info.title=tips.join(' ')}catch{}
 });controls.append(take,pause);pause.hidden=true;c.append(controls);open()
}

if(location.hash==='#earnings')render('Earnings');else {render();inviteLocation();}
