// A public, anonymous count. Never open an account, read a photo or send a claim here.
const boardRoutes=new Set(['','#home','#work','#tasks','#room-screen'])
const routes=new Set([...boardRoutes,'#room','#venue-test','#caracas-posters'])
const content=document.querySelector('#content'),area=document.querySelector('#venue-area')
const banner=document.querySelector('#venue-celebration'),sound=document.querySelector('#venue-sound')
const live=document.querySelector('#venue-live'),english=banner.querySelector('[lang=en]'),spanish=banner.querySelector('[lang=es]')
const quietSelector='[data-venue-busy],[data-venue-private],dialog[open]'
const interval=4000,timeout=6000,maxGap=12000,storageKey='ow.venue.last-chime.v1'
let running=false,pageActive=true,epoch=0,baseline=null,highest=0,lastRead=0,request=null,next,hide
let audio=null,armed=false,voices=[],shownCount=0

function eligible(){
  return pageActive&&!document.hidden&&navigator.onLine!==false&&routes.has(location.hash)&&!document.body.querySelector(quietSelector)
}
function silence(){for(const voice of voices){try{voice.stop()}catch{}}voices=[]}
function dismiss(){clearTimeout(hide);banner.hidden=true;live.textContent='';shownCount=0}
function reset(){
  running=false;epoch++;clearTimeout(next);request?.abort();request=null
  baseline=null;lastRead=0;dismiss();silence()
}
function reconcile(force=false){
  const ok=eligible()
  if(!force&&ok===running)return
  reset();area.hidden=!ok
  if(!ok)return
  const board=boardRoutes.has(location.hash)
  area.toggleAttribute('data-board',board)
  const anchor=board?document.querySelector('.shell > header'):content
  if(anchor.nextElementSibling!==area)anchor.after(area)
  running=true;void poll(epoch)
}

function chime(){
  if(!armed||!eligible()||audio?.state!=='running')return
  const start=audio.currentTime
  for(const [delay,frequency] of [[0,660],[.12,880]]){
    const osc=audio.createOscillator(),gain=audio.createGain(),t=start+delay
    osc.type='sine';osc.frequency.value=frequency
    gain.gain.setValueAtTime(0.0001,t);gain.gain.exponentialRampToValueAtTime(.055,t+.025)
    gain.gain.exponentialRampToValueAtTime(.0001,t+.23)
    osc.connect(gain);gain.connect(audio.destination)
    osc.onended=()=>{osc.disconnect();gain.disconnect();voices=voices.filter(v=>v!==osc)}
    voices.push(osc);osc.start(t);osc.stop(t+.24)
  }
}
async function soundOnce(count,g){
  if(!armed)return
  const expires=Date.now()+3400
  const play=()=>{
    if(g!==epoch||banner.hidden||Date.now()>expires||!armed||!eligible()||audio?.state!=='running')return
    try{
      if(Number(localStorage.getItem(storageKey))>=count)return
      localStorage.setItem(storageKey,String(count))
    }catch{if(!document.hasFocus())return}
    chime()
  }
  try{
    if(navigator.locks?.request)await navigator.locks.request(storageKey,play)
    else if(document.hasFocus())play()
  }catch{/* Visual approvals also work without audio or browser storage. */}
}
sound.addEventListener('click',async()=>{
  if(armed){armed=false;silence();sound.setAttribute('aria-pressed','false');return}
  const g=epoch;sound.disabled=true
  try{
    const Audio=window.AudioContext||window.webkitAudioContext
    audio??=new Audio();await audio.resume()
    if(g===epoch&&eligible()&&audio.state==='running'){armed=true;sound.setAttribute('aria-pressed','true')}
  }catch{live.textContent=document.documentElement.lang==='es'?'El sonido no está disponible.':'Sound is unavailable.'}
  finally{sound.disabled=false}
})

function show(delta,count,g){
  if(g!==epoch||!eligible())return
  shownCount+=delta
  const n=shownCount
  english.textContent=n===1?'1 venue poster photo approved':n+' venue poster photos approved'
  spanish.textContent=n===1?'1 foto de afiche aprobada en la sede':n+' fotos de afiches aprobadas en la sede'
  banner.hidden=false;live.textContent=document.documentElement.lang==='es'?spanish.textContent:english.textContent
  clearTimeout(hide);hide=setTimeout(dismiss,3400)
  void soundOnce(count,g)
}
async function poll(g){
  if(g!==epoch||!eligible()){reconcile();return}
  const controller=new AbortController();request=controller
  const deadline=setTimeout(()=>controller.abort(),timeout),started=Date.now()
  try{
    const res=await fetch('/api/venue/approvals',{credentials:'omit',cache:'no-store',mode:'same-origin',referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal})
    if(!res.ok)throw Error()
    const {count}=await res.json(),now=Date.now()
    if(!Number.isSafeInteger(count)||count<0)throw Error()
    if(g!==epoch||!eligible())return
    // A missed interval, a stale replica or a restored page must never replay old approvals.
    if(baseline!==null&&now>=lastRead&&now-lastRead<=maxGap&&now-started<=timeout&&count>highest)
      show(count-Math.max(highest,baseline),count,g)
    highest=Math.max(highest,count);baseline=count;lastRead=now
  }catch{if(g===epoch){baseline=null;lastRead=0;dismiss();silence()}}
  finally{
    clearTimeout(deadline)
    if(g===epoch){request=null;if(eligible())next=setTimeout(()=>poll(g),interval);else reconcile()}
  }
}
window.addEventListener('hashchange',()=>reconcile(true))
document.addEventListener('visibilitychange',()=>reconcile(true))
window.addEventListener('pagehide',()=>{pageActive=false;reconcile(true)})
window.addEventListener('pageshow',e=>{pageActive=true;if(e.persisted)reconcile(true)})
window.addEventListener('offline',()=>reconcile(true))
window.addEventListener('online',()=>reconcile(true))
new MutationObserver(()=>reconcile()).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-venue-busy','data-venue-private','open']})
reconcile(true)
