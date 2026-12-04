// This standalone page never opens a worker session. All progress belongs to this tab.
const title=document.querySelector('h1'), msg=document.querySelector('#message'), card=document.querySelector('#step')
let objectURL, generation=0
function clearPhoto(){if(objectURL){URL.revokeObjectURL(objectURL);objectURL=null}}
function element(tag,text){const el=document.createElement(tag);el.textContent=text;return el}
function button(label,action,secondary=false){const b=element('button',label);b.type='button';b.className=secondary?'secondary':'action';b.onclick=action;return b}
function screen(heading,status=''){++generation;clearPhoto();title.textContent=heading;msg.textContent=status;card.replaceChildren();title.focus({preventScroll:true});window.scrollTo(0,0)}
function photo(level){
 const place=level===1, name=place?'Venue photo':'Book page'
 screen(name,place?'Start at Level 1. Your real progress and earnings stay as they are.':'✓ Level 2 unlocked! Your practice venue photo is complete.')
 card.append(element('small','Step '+level+' of 3'),element('p',place?'Try a venue photo. Practice skips the location check.':'Try one page to unlock Level 3 in this demo.'))
 const input=document.createElement('input');input.type='file';input.accept='image/*';input.setAttribute('capture','environment');input.hidden=true
 const current=generation
 function preview(src,sample){
   card.replaceChildren()
   const img=document.createElement('img');img.alt=sample?(place?'Sample illustration of the venue':'Sample illustration of an open book'):name+' preview'
   img.onload=()=>{if(current===generation)use.disabled=false}
   img.onerror=()=>{if(current!==generation)return;msg.textContent='This image could not be opened. Choose another or use the sample.'}
   const use=button('Use '+(place?'photo':'page'),()=>place?photo(2):nuance());use.disabled=true
   card.append(img,element('small',sample?'Sample image':'Only visible on this device'),use,button('Choose again',()=>photo(level),true));img.src=src
 }
 input.onchange=()=>{if(current!==generation||!input.files[0])return;objectURL=URL.createObjectURL(input.files[0]);preview(objectURL,false)}
 card.append(input,button('Take a '+(place?'photo':'page photo'),()=>input.click()),button('Use sample '+(place?'photo':'page'),()=>preview(place?'/replay-place.svg':'/replay-page.svg',true)))
}
function nuance(){
 screen('Local question','✓ Level 3 unlocked! Your practice book page is complete.')
 const label=element('label','What would you tell someone visiting the venue for the first time?'),answer=document.createElement('textarea');answer.maxLength=2000;label.append(answer)
 const submit=button('Finish demo',()=>{if(!answer.value.trim()){msg.textContent='Add a short answer to finish.';answer.focus();return}finish()})
 card.append(element('small','Step 3 of 3'),label,submit)
}
function finish(){
 screen('Demo complete','✓ You finished all three practice tasks.')
 const exit=element('a','Back to my progress');exit.className='action';exit.href='/single-player'
 card.append(element('p','Your real level, earnings and payout history are unchanged.'),exit,button('Replay demo',()=>photo(1),true))
}
window.addEventListener('pagehide',clearPhoto)
photo(1)
