// A bounded, short-lived outbox of event codes only. Never store a file, its name,
// a worker ID, URLs, device information, or a browser-wide identifier.
const key='ow.testimonial.diagnostics.v1',ttl=24*3600*1000,limit=32
const inFlight=new Set(),memory=new Map()
const idOf=x=>[x.attempt,x.event,x.reason||''].join('/')
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const stages=new Set(['record_tapped','choose_tapped','picker_cancelled','video_selected','upload_started'])
const codes={
 validation_failed:new Set(['empty_file','too_large','unsupported_format','picker_error','picker_denied','form_unavailable','unknown']),
 upload_failed:new Set(['session','network','timeout','aborted','invalid_response','rejected','file_read','expired','edge_limit','no_spot','unknown','unsupported_format','capacity','offline','rate_limited','picker_error','file_size'])
}
function safe(x){
 if(!x||typeof x.attempt!=='string'||x.attempt.length!==36||!uuid.test(x.attempt)||!Number.isSafeInteger(x.at)||x.at<=Date.now()-ttl||x.at>Date.now()+60000)return null
 if(stages.has(x.event)?x.reason!==undefined:!Object.hasOwn(codes,x.event)||!codes[x.event].has(x.reason))return null
 return {attempt:x.attempt,event:x.event,...(x.reason?{reason:x.reason}:{}),at:x.at}
}
function read(){
 let a=[]
 try{a=JSON.parse(sessionStorage.getItem(key)||'[]')}catch{}
 return new Map([...(Array.isArray(a)?a:[]),...memory.values()].map(safe).filter(Boolean).map(x=>[idOf(x),x]))
}
function write(map){
 const list=[...map.values()].slice(-limit)
 memory.clear();for(const x of list)memory.set(idOf(x),x)
 try{if(list.length)sessionStorage.setItem(key,JSON.stringify(list));else sessionStorage.removeItem(key)}catch{}
}
async function deliver(x){
 const k=idOf(x);if(inFlight.has(k))return;inFlight.add(k)
 try{
  const {attempt,event,reason}=x
  const r=await fetch('/api/impressions/events',{method:'POST',credentials:'same-origin',mode:'same-origin',referrerPolicy:'origin',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({attempt,event,reason})})
  if(r.ok||[400,405,415].includes(r.status)){const q=read();q.delete(k);write(q)}
 }catch{}finally{inFlight.delete(k)}
}
export function impressionEvent(attempt,event,reason){
 const x=safe({attempt,event,reason,at:Date.now()});if(!x)return
 const q=read()
 q.set(idOf(x),x);write(q);return deliver(x)
}
function retry(){const q=read();write(q);for(const x of q.values())void deliver(x)}
if(typeof window!=='undefined'){window.addEventListener('online',retry);window.addEventListener('pageshow',retry);retry()}
