import {withdrawForm} from './withdraw.js';
import {locationResult} from './venue.js';
import {locate,inviteLocation} from './location.js';
import {checkPhoto} from './quality.js';
const $=s=>document.querySelector(s),V=$('#view'),N=$('#notice'),H=$('#heading');let closeCamera=()=>{};let S,tab='For you',epoch=0;
function node(t,txt,cls){const e=document.createElement(t);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e}
function btn(label,fn,cls='action'){const b=node('button',label,cls);b.type='button';b.onclick=fn;return b}
async function api(path,body){const r=await fetch('/api/'+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)});const j=await r.json().catch(()=>({error:'The server could not confirm the request.'}));if(!r.ok)throw Error(j.error||'Could not connect.');return j}
const tabs=['For you','Levels','Ranks','You'];for(const t of tabs)$('nav').append(btn(t,()=>render(t),'navbtn'));$('#balance').onclick=()=>render('Earnings');
function box(){const c=node('section',undefined,'card');V.append(c);return c}
function lock(m){return m.level===2?'Opens after your first accepted venue photo.':'Opens after 10 accepted book pages.'}
const celebrated=new Set();
function milestone(s){
 const c=box();c.classList.add('milestone');const badge=node('span','✓','seal');badge.setAttribute('aria-hidden','true');
 const label=node('span','LEVEL 1 COMPLETE','eyebrow');c.append(badge,label);
 const key='ow:first-place:'+s.firstPlace.id;let fresh=!celebrated.has(key);
 try{fresh=fresh&&!localStorage.getItem(key);if(fresh)localStorage.setItem(key,'1')}catch{}
 if(fresh){celebrated.add(key);c.classList.add('celebrate');c.setAttribute('role','status')}
 c.append(node('h2',fresh&&s.level===2?'Level 2 unlocked!':'You’re at Level '+s.level),node('p','Venue photo accepted · '+s.firstPlace.amount+' sats earned.'));

}
// League: standing card, podium, ranked list and a small celebration when you climb.
const calm=matchMedia('(prefers-reduced-motion: reduce)').matches,MEDAL=['🥇','🥈','🥉'];
function avatar(r){const v=node('span',/^An? /.test(r.name)?r.icon:r.name[0].toUpperCase(),'avatar t-'+r.tier.toLowerCase()+(r.me?' mine':''));v.setAttribute('aria-hidden','true');return v}
function countUp(n,to,suffix){if(calm||to<=0){n.textContent=to.toLocaleString()+suffix;return}const t0=performance.now(),step=t=>{const k=Math.min(1,(t-t0)/900);n.textContent=Math.round(to*(1-Math.pow(1-k,3))).toLocaleString()+suffix;if(k<1&&n.isConnected)requestAnimationFrame(step)};requestAnimationFrame(step)}
function fillTo(fill,share){requestAnimationFrame(()=>requestAnimationFrame(()=>{fill.style.width=Math.round(Math.max(0,Math.min(1,share))*100)+'%'}))}
function timeLeft(ms){if(ms<=0)return 'Closing…';const s=Math.floor(ms/1000),d=Math.floor(s/86400),two=v=>String(v).padStart(2,'0');return (d?d+'d ':'')+two(Math.floor(s%86400/3600))+':'+two(Math.floor(s%3600/60))+':'+two(s%60)}
function podium(rows){const p=node('div',undefined,'podium');for(const i of [1,0,2]){const r=rows[i];if(!r)continue;const spot=node('div',undefined,'spot place-'+Math.min(r.rank,3)+(r.me?' mine':''));spot.append(node('span',MEDAL[Math.min(r.rank,3)-1],'medal'),avatar(r),node('b',r.name),node('small',r.xp.toLocaleString()+' XP'),node('div',String(r.rank),'plinth'));p.append(spot)}return p}
function rankList(rows){const list=node('ol',undefined,'ranklist');rows.forEach((r,i)=>{const li=node('li',undefined,'rankrow'+(r.me?' me':'')),who=node('span',undefined,'who');li.style.setProperty('--i',i);who.append(node('b',r.name),node('small',r.icon+' '+r.tier));li.append(node('span',String(r.rank),'pos'),avatar(r),who);if(r.me)li.append(node('span','YOU','you-chip'));li.append(node('span',r.xp.toLocaleString()+' XP','xp'));list.append(li)});return list}
function leagueBoard(rows,empty){const w=node('div');if(!rows.length){w.append(node('p',empty,'empty'));return w}w.append(podium(rows.slice(0,3)));if(rows.length>3)w.append(rankList(rows.slice(3)));return w}
function leagueHero(c,lg,me,id){
 c.classList.add('league-hero');const top=node('div',undefined,'line'),clock=node('span','','clock'),end=Date.parse(lg.week.end);top.append(node('span','WEEKLY LEAGUE','eyebrow'),clock);c.append(top);
 const tick=()=>{clock.textContent='⏱ '+timeLeft(end-Date.now())};tick();const timer=setInterval(()=>{if(epoch!==id||!clock.isConnected)clearInterval(timer);else tick()},1000);
 const s=lg.me;if(!s){c.append(node('h2','Join this week’s league'),node('p','Your first accepted task this week puts you on the board.'),btn('Find work',()=>render('For you'),'action lime'));return}
 const standing=node('div',undefined,'standing'),xp=node('b','0 XP'),meta=node('div');countUp(xp,s.xp,' XP');meta.append(xp,node('small','of '+s.of+' this week'+(me?.streak?.days?' · 🔥 '+me.streak.days+'-day streak':'')));standing.append(node('span','#'+s.rank,'big-rank'),meta);c.append(standing);
 // The server names the rank to pass and whether #1 is shared: lg.rows holds only the top of the board.
 const runnerUp=lg.rows.find(r=>!r.me&&r.xp<s.xp);
 const chase=s.rank===1?(s.tied?'You’re tied for #1. One more task takes the crown!':runnerUp?'You lead by '+(s.xp-runnerUp.xp).toLocaleString()+' XP. Hold the crown!':'You’re #1. Keep going!'):s.toNext.toLocaleString()+' XP to pass #'+(s.nextRank??s.rank-1)+(s.toTop3&&s.toTop3!==s.toNext?' · '+s.toTop3.toLocaleString()+' to the podium':'');
 const bar=node('div',undefined,'bar glow'),fill=node('i');bar.append(fill);c.append(bar,node('small',chase,'chase'));fillTo(fill,s.rank===1?1:s.xp/(s.xp+s.toNext));
}
function celebrate(c,lg){
 const s=lg.me;if(!s)return;const key='ow:league:'+lg.week.start;let last=null;try{last=JSON.parse(localStorage.getItem(key));localStorage.setItem(key,JSON.stringify(s.rank))}catch{}
 const text=last&&s.rank>=last?'':s.rank===1?'👑 You’re #1 this week!':s.rank<=3&&(!last||last>3)?'🏆 You made the podium!':last?'▲ You climbed '+(last-s.rank)+' place'+(last-s.rank>1?'s':'')+'!':'✦ You’re on the board at #'+s.rank+'!';
 if(!text)return;const toast=node('div',text,'toast');toast.setAttribute('role','status');c.append(toast);if(calm)return;
 const fx=node('div',undefined,'confetti');fx.setAttribute('aria-hidden','true');for(let i=0;i<30;i++){const bit=node('i');bit.style.left=Math.random()*100+'%';bit.style.animationDelay=Math.random()*.4+'s';bit.style.background=['#e1fa80','#ffd75e','#ffffff','#8fe3b0'][i%4];bit.style.setProperty('--r',Math.round(Math.random()*720-360)+'deg');fx.append(bit)}c.append(fx);setTimeout(()=>fx.remove(),2800)
}
function you(me,afterTier=()=>{}){
 const c=box();c.classList.add('league-hero');c.append(node('span',me.tier.icon+' '+me.tier.name.toUpperCase(),'eyebrow'),node('h2',me.handle||(me.signedIn?'You':'Guest explorer')),node('p',me.xp.total+' XP · '+me.xp.week+' this week'+(me.streak.days?' · 🔥 '+me.streak.days+'-day streak':'')));
 const bar=node('div',undefined,'bar glow'),fill=node('i');fillTo(fill,me.tier.progress);bar.append(fill);c.append(bar,node('small',me.tier.next?me.tier.toGo+' XP to '+me.tier.next.name+'.':'Top tier reached.'));
 if(me.rank.week||me.rank.allTime)c.append(node('small',[me.rank.week&&'#'+me.rank.week.rank+' of '+me.rank.week.of+' this week',me.rank.allTime&&'#'+me.rank.allTime.rank+' of '+me.rank.allTime.of+' all time'].filter(Boolean).join(' · ')+'.'));
 afterTier()
 const n=box(),lab=node('label','Name (3 to 20 letters, digits or _)'),field=node('input'),show=node('label'),tick=node('input');
 field.value=me.handle||'';field.maxLength=20;field.autocomplete='off';field.spellcheck=false;lab.append(field);tick.type='checkbox';tick.checked=me.showName;show.append(tick,' Show my name in Ranks');
 n.append(node('h2','Your name'),node('small','Others see you as “'+me.shownAs+'”.'),lab,show,btn('Save name',async()=>{try{await api('session',{});await api('me',{handle:field.value.trim()||null,showName:tick.checked});await render('You');N.textContent='Saved.'}catch(e){N.textContent=e.message}},'secondary'));
 const k=box();k.append(node('h2','Skills'),node('small','You earn a skill after '+me.skills[0].need+' accepted pieces of work that need it.'));
 for(const x of me.skills){const r=node('div',undefined,'line skill'),l=node('span');l.append(node('b',x.name),node('small',x.what));r.append(l,node('span',x.earned?'✓ Earned':x.open?x.count+' / '+x.need:'Soon','tag'));k.append(r)}
 const posted=me.posted.drafts+me.posted.live+me.posted.completed;if(posted){const p=box();p.append(node('h2','Your posts'),node('p',me.posted.live+' live · '+me.posted.completed+' completed · '+me.posted.drafts+' unpaid drafts.'));const a=node('a','Open the task board','secondary action');a.href='/';p.append(a)}
}
// Earnings: balance, withdrawal, payouts and work history, shown on You.
function earnings(s,w,id){const c=box();c.id='earnings';c.append(node('span','EARNINGS','eyebrow'));c.append(node('h2',w.available+' sats available'),node('p',s.pending+' submissions awaiting review.'));for(const pay of w.payouts||[])c.append(node('p',pay.amount+' sats · '+pay.state));if(w.available>0){const part=w.withdrawable||w.available;if(part<w.available)c.append(node('p','Withdraw up to '+part+' sats at a time. The rest stays available.'));closeCamera=withdrawForm(c,part,async(invoice,amount)=>{await api('wallet/pay',{invoice,amount});if(epoch===id)await render('Earnings')},w.amountlessSupported===true)}if((w.payouts||[]).some(p=>p.state!=='paid'&&p.state!=='failed'))c.append(btn('Check payment status',async()=>{try{await api('wallet/reconcile',{});await render('Earnings')}catch(e){N.textContent=e.message}},'secondary'));if(s.history.length)c.append(node('h3','Recent work'));const more=node('details');more.append(node('summary','Earlier work ('+Math.max(0,s.history.length-3)+')'));for(const [i,x] of s.history.entries()){const why={outside:'Outside the task area',boundary:'Location overlaps the edge of the task area',poor_fix:'Location was too imprecise',capture_time:'Capture time could not be verified',photo_uncertain:'Photo needs a second look',repeat:'Possible repeat photo',location_only:'Location verified',venue_and_photo:'Venue and photo verified'}[x.reviewReason];(i<3?c:more).append(node('p',x.mission+' · '+x.state+' · '+x.amount+' sats'+(why?' · '+why:'')))}if(s.history.length>3)c.append(more);if(!s.history.length)c.append(node('small','Your work history will appear here.'));return c}
async function render(t=tab){
 const toEarnings=t==='Earnings';if(toEarnings)t='You';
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
 if(t==='Ranks'){const [lg,all,me]=await Promise.all([api('league'),api('ranks'),api('me').catch(()=>null)]);if(epoch!==id)return;
  const h=box();leagueHero(h,lg,me,id);celebrate(h,lg);
  const c=box(),seg=node('div',undefined,'seg'),area=node('div'),how=node('details');seg.setAttribute('role','group');seg.setAttribute('aria-label','Leaderboard');
  const show=k=>{for(const b of seg.children)b.setAttribute('aria-pressed',String(b.dataset.k===k));area.replaceChildren(k==='week'?leagueBoard(lg.rows,'The first accepted task this week opens the league.'):leagueBoard(all,'The first accepted task opens the leaderboard.'))};
  for(const [k,label] of [['week','This week'],['all','All time']]){const b=btn(label,()=>show(k),'seg-btn');b.dataset.k=k;seg.append(b)}
  how.append(node('summary','How ranking works'),node('small','Ranked by XP from accepted work, never by sats. A task-board job earns at most one XP per sat it pays. At most '+lg.posterWeeklyCap+' XP a week from any one poster counts, and '+lg.marketWeeklyCap+' from all posters together. Names stay hidden unless a worker shows theirs in You. The week ends Sunday at midnight UTC.'));
  c.append(seg,area,how);show('week')}
 // Earnings (and the withdraw form) must render even when the league query behind /api/me fails.
 if(t==='You'){const [me,w]=await Promise.all([api('me').catch(()=>null),s.earned?api('wallet/balance'):{available:0,payouts:[]}]);if(epoch!==id)return;let card;if(me)you(me,()=>{card=earnings(s,w,id)});else card=earnings(s,w,id);if(toEarnings)card.scrollIntoView({block:'start'});const c=box();c.append(node('h2','Level '+s.level),node('p',s.places+' accepted place photos · '+s.books+' accepted book pages.'),node('small','This browser holds your worker session. Photos, responses and precise locations are private to review. Only your tier, or your name if you show it, and XP appear in Ranks.'));c.append(btn('Save a recovery code',async()=>{try{await api('session',{});const r=await api('recovery/save',{});const code=node('code',r.code);code.style.overflowWrap='anywhere';c.append(node('p','Save this privately. It restores your earnings and replaces any previous code.'),code)}catch(e){N.textContent=e.message}},'secondary'));const restore=node('details'),summary=node('summary','Recover my worker account'),field=node('input'),lab=node('label','Recovery code');field.type='password';lab.append(field);restore.append(summary,lab,btn('Restore',async()=>{try{await api('recovery/restore',{code:field.value.trim()});await render('You')}catch(e){N.textContent=e.message}},'secondary'));c.append(restore)}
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
