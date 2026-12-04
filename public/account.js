export async function account(){
 const r=await fetch('/api/nostr/status',{cache:'no-store'});if(!r.ok)throw Error('Could not connect.')
 const data=await r.json(),link=document.querySelector('[data-account]')
 if(link){
  const full=data.signedIn?'You':'Sign in with Nostr'
  link.href=data.signedIn?'/league#you':'/league#signin'
  link.setAttribute('aria-label',full)
  const long=link.querySelector('.account-full'),short=link.querySelector('.account-short')
  if(long&&short){long.textContent=full;short.textContent=data.signedIn?'You':'Sign in'}
  else link.textContent=full
 }
 return data
}
export async function signIn(panel,status,done){
 const api=async(path,body)=>{const r=await fetch('/api/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw Error('Sign-in failed.');return r.json()}
 async function authenticate(sign){await api('session',{});const req=await api('nostr/challenge',{});await api('nostr/login',{event:await sign(req)});await done()}
 try{
  status.textContent='Approve the request in your Nostr signer.'
  if(window.nostr?.signEvent){await authenticate(e=>window.nostr.signEvent(e));return}
  const {connect}=await import('./vendor/primal/primal.js'),{renderQR}=await import('./market-qr.js'),{uri,start}=connect()
  const link=document.createElement('a'),qr=document.createElement('canvas');link.className='action';link.href=uri.replace(/^nostrconnect:/,'primalconnect:');link.textContent='Open Primal';panel.replaceChildren(link,qr);await renderQR(qr,uri)
  status.textContent='Open Primal on this phone or scan the QR with Primal on another device.'
  const remote=await start();try{await authenticate(e=>remote.signEvent(e))}finally{await remote.close()}
 }catch{panel.replaceChildren();status.textContent='Sign-in failed or expired. Try again.'}
}
