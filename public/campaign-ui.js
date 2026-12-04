import {locationHint} from './location.js'
// Requester access is exchanged once for the current browser's session.
// Campaign reviews and payment decisions are always taken from the server.
import {mapInto,placementCamera,locate,posterAreaIssue} from './poster-ui.js';
const n=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
function btn(label,fn,primary=false){const b=n('button',label,'action'+(primary?'':' secondary'));b.type='button';b.onclick=fn;return b}
const link=(label,url,cls='small-link')=>{const a=n('a',label,cls);a.href=url;return a};
const card=()=>n('section',undefined,'card stack');
const integer=v=>Number.isSafeInteger(v)&&v>0;
const ids=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/i.test(v);
const statusNames={checking:'Verificación en curso',review:'Foto sin verificar',pass:'Foto verificada con IA · pendiente de aprobación',rejected:'No aprobada',approved:'Aprobada'};
const reasons={
 'The image shows a reproduction. Photograph the sign on the wall.':'Parece una reproducción. Fotografía el afiche instalado en la pared.',
 'The sign appears to be held. Photograph it after mounting.':'Parece que alguien sostiene el afiche. Toma la foto después de fijarlo.',
 'No poster or sign is visible.':'No se ve un afiche en la foto.',
 'Photograph the sign attached to a wall or a wall-mounted board.':'Muestra el afiche sujeto a una pared o a una cartelera fijada a la pared.',
 'The sign has a different message.':'No se distingue un mensaje que cumpla la consigna en inglés o español.',
 'The sign appears mounted and its freedom message qualifies.':'Se distingue el mensaje y el afiche parece estar fijado a la pared.',
 'The message qualifies. Include the poster edges and the wall around it.':'El mensaje cumple la consigna. Incluye los bordes del afiche y la pared que lo rodea.',
 'The poster looks mounted. Take a clearer photo of the words.':'El afiche parece estar colocado. Toma una foto donde el texto se lea mejor.',
 'Include the readable message, the poster edges and the wall around it.':'Incluye el texto legible, los bordes del afiche y la pared que lo rodea.',
 'The review service did not return a usable result.':'La revisión no terminó.',
 'Placement needs a human review.':'La verificación no fue concluyente. La entrega solo se puede aprobar después de superar la comprobación visual.',
 'The image shows a reproduction. Photograph the printed poster on the wall.':'La imagen parece una reproducción. Fotografía el afiche impreso pegado a la pared.',
 'The sheet appears to be held. Photograph it after mounting.':'Parece que alguien sostiene el papel. Toma la foto después de pegarlo.',
 'The supplied poster design is not visible in this photo.':'No se pudo identificar el afiche en esta foto. No es necesario copiar el diseño de ejemplo.',
 'Photograph the poster attached to a wall or a board secured to a wall.':'Fotografía el afiche sujeto a una pared o una cartelera fijada a la pared.',
 'The supplied design appears mounted on a wall or wall-mounted board.':'El afiche parece estar fijado a la pared o a una cartelera montada en ella.'
};
export function posterAvailability(remaining){
 if(remaining===0)return 'No funded posters left';
 if(remaining===1)return '1 funded poster left';
 return remaining+' funded posters left';
}
export function campaignVideo(){
 const video=n('video',undefined,'campaign-video');video.controls=true;video.playsInline=true;video.preload='none';video.poster='/caracas-brief.jpg';video.src='/caracas-brief.mp4';video.setAttribute('aria-label','Video del trabajo en Venezuela');video.append(link('Abrir video','/caracas-brief.mp4'));const group=n('div');group.append(video,document.createElement('poster-strip'));return group
}

function demoReceipt(result){
 const panel=card();panel.tabIndex=-1;panel.setAttribute('role','status')
 const mode=result?.status,credited=result?.credited===true&&integer(result.earnedSats)
 const unavailable=result?.reason==='The review service did not return a usable result.'
 panel.append(n('p','Ubicación de la sede confirmada.','kicker'),n('h2',credited?'Recompensa acreditada':unavailable?'Revisión temporalmente no disponible':{pass:'Prueba verificada',review:'Foto sin verificar',reject:'La foto no cumple la consigna'}[mode]||'Resultado sin confirmar'))
 if(credited)panel.append(n('p',money(result.earnedSats)+' acreditados.'),link('Abrir ganancias para retirar','/league#earnings','action'))
 else {
  if(mode==='reject'||mode==='review')panel.append(n('p',unavailable?'La revisión no terminó. Inténtalo de nuevo.':reasons[result.reason]||'Incluye el texto legible, los bordes del afiche y la pared que lo rodea.'))
  if(result.rewardMode==='eligible')panel.append(n('p','Tu recompensa de US$1 sigue disponible para una foto verificada.','hint'))
  else if(result.rewardMode==='used')panel.append(n('p','La recompensa de esta sede ya fue acreditada.','hint'))
 }
 return panel
}
function placementReceipt(latest,automatic){
 const text={pass:automatic?'Foto verificada con IA · crédito pendiente':'Verificación visual superada. Falta la aprobación del solicitante.',approved:'Colocación aprobada. Tu recompensa está en Ganancias.',rejected:statusNames.rejected,review:statusNames.review}
 const panel=n('div',undefined,'notice')
 panel.append(n('p',text[latest?.status]||'Consulta el estado de la comprobación en Mis colocaciones.'))
 if(['review','rejected'].includes(latest?.status)&&latest.reason)panel.append(n('p',reasons[latest.reason]||latest.reason))
 return panel
}
export function showDemoFunding(root,{api,active,onLeave,key}){
 const host=n('div',undefined,'stack');host.lang='es';document.title='Financiar la campaña y la demo · OpenWork';const panel=card(),msg=n('p','','error');msg.setAttribute('role','alert');
 host.append(n('h1','Financiar la campaña y la demo'),n('p','Un solo pago de US$60. La misma factura está disponible en el panel del solicitante. No hay recarga automática.'),fundingSplit(),panel,msg);root.replaceChildren(host);
 let bill=null,busy=false,closed=false,complete=false;onLeave(()=>{closed=true;key=null;bill=null});const alive=()=>!closed&&active();
 if(!key){panel.append(n('h2','Se necesita el enlace privado'),n('p','Abre el enlace privado de financiación. Si actualizaste esta página, vuelve a abrir ese enlace.'));return}
 function sync(){return update(false)}
 function ready(){panel.replaceChildren(n('h2','Pago único de US$60'),btn('Generar factura de US$60',()=>update(true),true),btn('Comprobar si ya se pagó',sync))}
 async function update(start){if(busy||!alive()||complete)return;busy=true;msg.textContent='';try{const r=await api('caracas/'+(start?'demo-fund':'demo-sync'),{key});if(!alive())return;
  if(r.status==='funded'){complete=true;bill=null;key=null;panel.replaceChildren(n('h2','Campaña y demo financiadas'),n('p','No vuelvas a pagar. El crédito del participante requiere una foto verificada.'));return}
  if(r.status==='confirming'){panel.replaceChildren(n('h2','Confirmando el pago'),n('p','No pagues otra vez.'),btn('Comprobar pago',sync));return}
  if(r.status==='expired'||(r.expiry&&Date.now()>=r.expiry*1000)){panel.replaceChildren(n('h2','Factura vencida'),n('p','No pagues esta factura. Si ya pagaste, comprueba su estado.'),btn('Comprobar pago',sync));return}
  if(r.status==='unpaid'&&!r.invoice&&!bill){ready();return}
  const invoice=r.invoice||bill;if(r.status!=='unpaid'||!/^lnbc[0-9a-z]{8,8192}$/i.test(invoice||''))throw Error('No se pudo confirmar una factura válida. No envíes ningún pago.');
  verifyCombinedQuote(r,invoice);bill=invoice;panel.replaceChildren(n('h2','Factura Lightning de US$60'),n('p',integer(r.invoiceSats||r.totalSats)?'Total de la factura: '+money(r.invoiceSats||r.totalSats):'Comprueba el importe en tu billetera.'),fundingSplit(r));
  const qr=n('canvas',undefined,'qr');qr.setAttribute('role','img');qr.setAttribute('aria-label','Código QR de financiación de US$60');const f=n('textarea');f.value=invoice;f.readOnly=true;f.hidden=true;f.setAttribute('aria-label','Factura Lightning');
  panel.append(qr,link('Abrir billetera','lightning:'+invoice,'action'),btn('Copiar factura',async()=>{try{await navigator.clipboard.writeText(invoice)}catch{f.hidden=false;f.select()}}),f,btn('Comprobar pago',sync));
  try{const {renderQR}=await import('./market-qr.js');if(alive())await renderQR(qr,invoice)}catch{qr.hidden=true}
 }catch(e){if(alive()){msg.textContent=e.message;panel.replaceChildren(n('p','No vuelvas a pagar sin confirmar el estado.'),btn('Comprobar pago',sync))}}finally{busy=false}}
 ready()
}
// Fail closed if an older endpoint returns a standalone US$1 or US$50 quote.
function verifyCombinedQuote(r,invoice=r.invoice){const total=r.invoiceSats??r.totalSats,u=r.unitSats,p=r.campaignPrincipalSats,d=r.demoPrincipalSats,f=r.feePoolSats;
 const bill=String(invoice||'').toLowerCase(),match=/^lnbc([0-9]{1,18})([munp]?)$/.exec(bill.slice(0,bill.lastIndexOf('1'))),picos={'':1000000000000n,m:1000000000n,u:1000000n,n:1000n,p:1n};
 if(![total,u,p,d,f].every(integer)||p!==50*u||d!==u||total!==p+d+f||!match||BigInt(match[1])*picos[match[2]]!==BigInt(total)*10000n)throw Error('No se pudo confirmar el importe y el desglose de la factura única de US$60. No envíes ningún pago.')}
function fundingSplit(r={}){const lines=n('ul',undefined,'funding-split');for(const [title,usd,sats] of [['50 colocaciones de Venezuela','US$50',r.campaignPrincipalSats],['Una colocación en la sede','US$1',r.demoPrincipalSats],['Reserva para comisiones','aprox. US$9',r.feePoolSats]])lines.append(n('li',title+' · '+usd+(integer(sats)?' · '+money(sats):'')));return lines}
const money=v=>integer(v)?Number(v).toLocaleString('es')+' sats':'';
export async function showCampaign(root,ownerMode,{api,session,active,onLeave,key}){
 let venue=null,focusCamera=false,justSent=false,timer=null,camera=null,alive=true,busy=false,bill=null,version=0,editing=false;
 const visible=()=>alive&&active();function disposeCamera(){camera?.();camera=null}
 function leave(){alive=false;clearTimeout(timer);disposeCamera();document.removeEventListener('visibilitychange',visibility)}
 function visibility(){if(!document.hidden&&bill&&!busy&&visible())sync()}
 onLeave(leave);document.addEventListener('visibilitychange',visibility);
 const alert=n('p','','error'),body=n('div',undefined,'stack');alert.setAttribute('role','alert');body.lang='es';
 root.replaceChildren(link('← Trabajos','#home','back'),n('h1','Coloca un afiche por la libertad de los presos políticos'),alert,body);document.title='Coloca un afiche por la libertad de los presos políticos · OpenWork';
 const err=e=>e?.name==='AbortError'?'No se pudo confirmar la operación. Actualiza el estado antes de repetirla.':e?.message||'No se pudo conectar.';
 const safe=async (fn)=>{if(busy||!visible())return;busy=true;alert.textContent='';try{await fn()}catch(e){if(visible())alert.textContent=err(e)}finally{busy=false}};
 async function makeInvoice(){await session();const result=await api('caracas/checkout',{});if(!visible())return;bill=result;await load()}
 function later(){clearTimeout(timer);if(bill&&!document.hidden&&visible())timer=setTimeout(sync,5500)}
 async function sync(){if(!visible()||document.hidden||!bill)return;if(busy){later();return}await safe(async()=>{const next=await api('caracas/sync',{});if(!visible())return;bill=next.status==='funded'?null:{...next,invoice:next.invoice||bill?.invoice};await load()});if(bill?.status!=='expired')later()}
 const refresh=()=>safe(load);
 function addAction(parent,label,path,payload,primary=false){const b=btn(label,()=>safe(async()=>{b.disabled=true;try{await session();await api('caracas/'+path,payload);await load()}finally{b.disabled=false}}),primary);parent.append(b);return b}
 function share(host){const url=new URL('/join/venezuela',location.origin).href;const field=n('input');field.readOnly=true;field.value=url;field.hidden=true;field.setAttribute('aria-label','Enlace público del trabajo');const copy=btn('Copiar enlace para trabajadores',async()=>{try{await navigator.clipboard.writeText(url);copy.textContent='Enlace copiado'}catch{field.hidden=false;field.focus();field.select()}});const box=n('details');box.append(n('summary','Compartir invitación'));const qr=n('img');qr.src='/caracas-invite.png';qr.alt='QR para abrir la invitación de Venezuela';qr.width=180;qr.height=180;box.append(qr,link('Descargar QR','/caracas-invite.png'),copy,field);host.append(box)}
 async function showBill(host,b,g){
  if(!b||b.status==='funded')return;
  const c=card();host.append(c);if(b.status==='expired'){c.append(n('h2','Factura vencida'),n('p','No pagues esta factura. Comprueba el estado si ya pagaste.'),btn('Comprobar pago',sync));return}
  if(b.status==='confirming'){c.append(n('h2','Confirmando el pago'),n('p','No vuelvas a pagar.'),btn('Comprobar pago',sync));later();return}
  if(b.status==='disabled'){c.append(n('p','El cobro está desactivado. No envíes ningún pago.'));return}
  if(b.status==='unpaid'&&!b.invoice){c.append(n('p','Todavía no se ha emitido la factura.'),btn('Preparar factura de US$60',()=>safe(makeInvoice),true));return}
  if(b.status!=='unpaid'||!/^lnbc[0-9a-z]{8,8192}$/i.test(b.invoice||'')){c.append(n('p','No pudimos leer la factura. No envíes ningún pago.'),btn('Comprobar pago',sync));return}
  if(b.expiry&&Date.now()>=b.expiry*1000){c.append(n('h2','Factura vencida'),btn('Comprobar pago',sync));return}
  verifyCombinedQuote(b);c.append(n('h2','Prepagar US$60'),n('p','Total de la factura: '+money(b.invoiceSats||b.totalSats)),fundingSplit(b),n('p',integer(b.unitSats)?'Cada colocación aprobada recibe '+money(b.unitSats)+'. La tasa queda fijada al emitir la factura.':'Comprueba el importe de la factura en tu billetera.'));
  const q=n('canvas',undefined,'qr');q.setAttribute('role','img');q.setAttribute('aria-label','Código QR de pago Lightning');c.append(q);
  const f=n('textarea');f.readOnly=true;f.hidden=true;f.value=b.invoice;f.setAttribute('aria-label','Factura Lightning');
  c.append(link('Abrir billetera','lightning:'+b.invoice,'action'),btn('Copiar factura',async()=>{try{await navigator.clipboard.writeText(b.invoice)}catch{f.hidden=false;f.focus();f.select()}}),f,btn('Comprobar pago',sync));
  try{const {renderQR}=await import('./market-qr.js');if(g===version&&visible())await renderQR(q,b.invoice)}catch{q.hidden=true}
  later()
 }
 function areaEditor(host,d){const c=card();c.append(n('h2','Ubicación'));const map=n('div',undefined,'poster-map-slot');let city=d.city||null,areas=(d.areas||[]).map(a=>({...a}));
  if(!editing){c.append(map);mapInto(map,{city,areas,editable:false});if(ownerMode&&d.owner&&d.state==='draft')c.append(btn('Cambiar zona',()=>{editing=true;refresh()}))}
  else{const select=n('select');const l=n('label','Área de trabajo');for(const [val,title] of [['venezuela','Toda Venezuela'],['custom','Zonas en el mapa']]){const o=n('option',title);o.value=val;select.append(o)}select.value=city||'custom';l.append(select);c.append(l,map);function draw(){map.replaceChildren();const node=n('div');map.append(node);mapInto(node,{city,areas,editable:!city,onChange:v=>areas=v})}draw();select.onchange=()=>{city=select.value==='venezuela'?'venezuela':null;areas=[];draw()};c.append(btn('Guardar zona',()=>safe(async()=>{if(!city&&!areas.length)throw Error('Marca al menos una zona.');await api('caracas/areas',{city,areas});editing=false;await load()}),true),btn('Cancelar',()=>{editing=false;refresh()}))}
  host.append(c)
 }
 function reviews(host,items,owner,automatic){
  if(!Array.isArray(items)||!items.length)return;const c=card();c.append(n('h2',owner?'Revisar colocaciones':'Mis colocaciones'));
  items.forEach((r,i)=>{if(!ids(r.id))return;const a=n('article',undefined,'placement-review'),checked=r.status==='approved';a.append(n('h3','Colocación '+(i+1)),n('p',r.status==='pass'&&automatic?'Foto verificada con IA · crédito pendiente':statusNames[r.status]||'Estado sin confirmar','state'));if(r.reason&&r.status!=='checking')a.append(n('p',reasons[r.reason]||r.reason,'hint'));if(checked&&integer(r.earnedSats))a.append(n('p',money(r.earnedSats)+(owner?' acreditados':' ganados'),'reward'));
   if(r.status==='rejected')a.append(n('p','Toma otra foto del afiche en la pared para volver a intentarlo.','hint'));const det=n('details'),s=n('summary','Ver foto');det.append(s);det.ontoggle=()=>{if(!det.open||det.querySelector('img'))return;const img=n('img');img.loading='lazy';img.alt='Foto de la colocación';img.src='/api/caracas/proof/'+encodeURIComponent(r.id);det.append(img)};if(r.status!=='rejected')a.append(det);
   if(['review','checking'].includes(r.status)){
    if(r.retryState==='ready')addAction(a,'Reintentar comprobación','retry',{id:r.id});
    else if(r.retryState==='exhausted')a.append(n('p',owner?'Se agotaron las comprobaciones. Si pides otra foto, selecciona «Rechazar colocación» para liberar este lugar.':'Se agotaron las comprobaciones. El revisor debe liberar esta entrega antes de que puedas enviar otra foto del mismo lugar.','hint'));
    else a.append(n('p','Actualiza el estado en unos momentos para consultar la comprobación.','hint'));
   }
   if(owner&&r.status==='pass')addAction(a,'Aprobar y acreditar','review',{id:r.id,decision:'accept'},true);
   if(owner&&['checking','review','pass'].includes(r.status))addAction(a,'Rechazar colocación','review',{id:r.id,decision:'reject'});
   if(r.gallery_ok)addAction(a,'Retirar permiso para mostrar la foto','hide-photo',{id:r.id});
   c.append(a)});host.append(c)
 }
 async function load(){
  if(!visible())return;const g=++version;const d=await api('caracas');if(!visible()||g!==version)return;disposeCamera();body.replaceChildren();const owner=ownerMode&&d.owner===true,published=d.state==='published',complete=d.state==='completed';
  if(venue?.privateTest&&!(d.privateTestsRemaining>0))venue=null;
  if(venue&&!venue.privateTest&&'myVenueHoldUntil' in d&&!(d.myVenueHoldUntil>Date.now()))venue=null
  if(published||complete){bill=null;clearTimeout(timer)}
  const used=d.myPlacementsUsed??(d.mine||[]).filter(r=>r.status!=='rejected').length;
  const overview=card(),about=n('div',undefined,'campaign-copy stack'),approved=Number(d.approved)||0;
  overview.classList.add('campaign-overview');
  overview.append(about);
  about.append(n('p',d.requester||'Leo L.','kicker'),n('p','La meta es pegar hasta 250 afiches en Venezuela antes de las 2:00 p. m., hora de Caracas. Máximo cinco por persona.'),n('p','Afiches financiados: '+d.fundedCount+'. Aprobados: '+approved+'.','state'));
  const open=published&&d.placementsRemaining>0;
  if((published||complete||d.state==='awaiting_funding')&&Number.isInteger(d.placementsRemaining))about.append(n('p',posterAvailability(d.placementsRemaining),'state'));
  if(d.claimed)about.append(n('p','Has enviado '+used+' de los 5 afiches permitidos por persona.','state'));
  else if(open)about.append(n('p','Puedes aceptar el trabajo mientras queden afiches financiados. Aceptarlo no reserva un afiche.','hint'));
  const worker=!ownerMode&&!d.owner&&!d.reviewer,canPlace=worker&&open&&d.claimed&&used<5
  const canCheckVenue='privateTestsRemaining' in d?d.privateTestsRemaining>0:d.venueOpen
  const poster={count:5,city:d.city,areas:d.areas||[]}
  async function atOtherVenue(position,takenAt){
   if(!canCheckVenue||!visible())return false
   const {venezuelaLocation}=await import('./poster-geo.js')
   if(venezuelaLocation(position.lat,position.lng,position.accuracy)!=='outside'||!visible())return false
   const result=await api('caracas/venue-check',{position,takenAt})
   return visible()&&result.inside===true
  }
  function claimButton(atVenue){
   const label=atVenue?'Comprobar disponibilidad en la sede':'Aceptar trabajo'
   const accept=btn(label,()=>safe(async()=>{
    accept.disabled=true;accept.textContent='Comprobando ubicación…'
    try{
     const position=await locate();if(!visible())return
     const takenAt=Date.now();let useVenue=atVenue
     if(!atVenue){const issue=await posterAreaIssue(poster,position);if(issue){useVenue=await atOtherVenue(position,takenAt);if(!useVenue)throw Error(issue)}}
     if(!visible())return
     await session();if(!visible())return
     const result=await api('caracas/claim',useVenue?{venuePosition:position,takenAt}:{})
     if(!visible())return
     if(useVenue){if(result.venue!==true||result.paid!==true)throw Error('No hay una recompensa financiada en esta sede.');venue=result}
     focusCamera=true;await load()
    }finally{accept.textContent=label;accept.disabled=false}
   }),!atVenue)
   return accept
  }
  if(!ownerMode&&!venue){
   if(worker&&open&&!d.claimed)about.append(n('p',locationHint,'hint'),claimButton(false))
   if(d.claimed&&used>=5)about.append(n('p','Ya enviaste 5 afiches. Si se rechaza una foto, puedes volver a intentarlo.','hint'))
  }
  if(!ownerMode&&(venue||canPlace)){
   if(venue){
    const note=venue.privateTest?'Venue rewards remaining: '+d.privateTestsRemaining:'Tu recompensa de US$1 está reservada por 15 minutos.'
    about.append(n('p',note,'notice'))
   }
   camera=placementCamera(about,{task:{poster},work:{placements:[]},api,session,alive:visible,reload:async result=>{justSent=result;if(result?.credited)venue=null;await load()},endpoint:venue?'caracas/demo':'caracas/placement',atOtherVenue:venue?undefined:atOtherVenue,ai:true})
   if(venue)about.append(btn('Volver al trabajo en Venezuela',()=>safe(async()=>{venue=null;await load()})))
  }
  if(!ownerMode&&!venue&&canCheckVenue){
   const other=n('details');other.append(n('summary','Prueba en la sede del hackatón'),n('p','Solo para quienes están en la sede del hackatón. Esta prueba tiene su propia recompensa.','hint'),n('p',locationHint,'hint'),claimButton(true));about.append(other)
  }
  const media=campaignVideo();overview.append(...media.children);
  if(integer(d.unitSats))about.append(n('p','Importe por colocación aprobada: '+money(d.unitSats)+'.','hint'));
  about.append(n('p',complete?'Campaña completada.':(published||d.state==='awaiting_funding')?'US$1 por afiche aprobado. Afiches financiados por ahora: '+d.fundedCount+'.':'Pendiente de financiación. Aún no hay trabajo pagado disponible.','notice'));body.append(overview);

  if(ownerMode&&d.nostrReview&&!d.reviewer){
   const {connect}=await import('./vendor/primal/primal.js'),{renderQR}=await import('./market-qr.js')
   if(!visible()||g!==version)return
   const {uri,start}=connect(),open=link('Abrir Primal y firmar',uri.replace(/^nostrconnect:/,'primalconnect:'),'action')
   const panel=card(),qr=n('canvas'),hint=n('p','Aprueba la conexión y la firma en Primal. Luego vuelve a esta página.'),more=n('details'),copy=btn('Copiar enlace de conexión',async()=>{try{await navigator.clipboard.writeText(uri);hint.textContent='Enlace copiado.'}catch{const field=n('textarea');field.readOnly=true;field.value=uri;more.append(field);field.select()}})
   let started=false
   function listen(){if(started)return;started=true;void safe(async()=>{let remote,timeout;try{remote=await start();if(!visible())return;await session();const challenge=await api('caracas/reviewer-challenge',{});const event=await Promise.race([remote.signEvent(challenge),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Firma vencida.')),115000)})]);if(!visible())return;await api('caracas/reviewer-login',{event});await load()}catch(e){if(visible()){await load();alert.textContent=e.status===403?'This sign-in did not match the campaign reviewer or expired.':'No se completó la firma. Vuelve a abrir Primal.'}}finally{clearTimeout(timeout);if(remote)await remote.close()}})}
   open.addEventListener('click',listen)
   more.append(n('summary','¿No se abrió Primal?'),n('p','Abre esta página en Safari o Chrome. Desde una computadora también puedes escanear este QR con Primal.'),qr,copy)
   more.addEventListener('toggle',()=>{if(more.open)listen()})
   panel.append(n('p','Use the Nostr account assigned to this campaign.'),open,hint,more,link('Jobs admin','#admin','action secondary'));body.replaceChildren(panel);await renderQR(qr,uri);return
  }
  if(ownerMode&&d.nostrReview&&d.reviewer&&!owner){if(!d.reviews?.length)body.append(n('p','No hay afiches pendientes de revisión.'));about.prepend(link('Completed poster map','#poster-map','action'),link('Abrir panel de la campaña','#poster-dashboard','action secondary'));reviews(body,d.reviews,true,d.autoApprove);body.append(btn('Actualizar estado',refresh));return}
  if(ownerMode&&!owner){about.append(n('p','Abre el enlace privado del solicitante en este navegador para administrar la campaña.','hint'));return}
  if(published)share(overview);
  const guide=card();guide.append(n('h2','Tarea 1 · Haz y pega un afiche'));const ol=n('ol');for(const t of ["Mira el video de arriba.", "Haz un afiche que pida la libertad de los presos políticos.", "Pégalo en una pared que dé a la calle.", "En OpenWork, toca Aceptar trabajo. Cuando el teléfono te pida acceso a tu ubicación, toca Permitir. Toma una foto del afiche ya pegado y envíala para que OpenWork verifique dónde la tomaste.", "OpenWork revisará cada envío. Por cada afiche aprobado recibirás el equivalente a US$1 en bitcoin a través de Lightning, hasta US$5 por persona.", "Retira el pago desde Ganancias. Si usas Binance, puedes enviarlo allí con una factura de depósito de BTC por Lightning generada en tu cuenta."])ol.append(n('li',t));guide.append(ol);const original=link('Descargar ejemplo (opcional)','/afiche-libertad.jpg','action secondary');original.download='afiche-libertad.jpg';guide.append(original);body.append(guide);areaEditor(body,d);
  if(d.owner)about.prepend(link('Abrir panel de la campaña','#poster-dashboard','action'));
  if(owner){reviews(body,d.reviews,true,d.autoApprove);if(d.state==='draft'&&!bill){const fund=card();fund.append(n('h2','Financiar la campaña y la demo'),n('p','Al continuar se solicita la misma factura única de US$60 que en el enlace privado de financiación. El trabajo se publica al confirmar el pago.'),fundingSplit(),btn('Preparar factura de US$60',()=>safe(makeInvoice),true));body.append(fund)}
   if(!bill&&d.state==='checkout'){const next=await api('caracas/sync',{});if(!visible()||g!==version)return;if(next.status==='funded'){body.append(n('p','Pago confirmado. Actualiza el estado para ver el trabajo publicado.','notice'),btn('Actualizar estado',refresh));return}bill=next}
   if(bill)await showBill(body,bill,g)
  }else{
   if(justSent){const received=justSent;justSent=false;const latest=d.mine?.find(r=>r.id===received.id);const done=received.demo===true?demoReceipt(received):placementReceipt(latest,d.autoApprove);done.setAttribute('role','status');done.tabIndex=-1;body.prepend(done);done.focus()}reviews(body,d.mine,false,d.autoApprove);
   if(Array.isArray(d.mine)&&d.mine.some(r=>r.status==='approved'))body.append(link('Ver mis ganancias','/league#earnings','action secondary'));
   if(!venue&&d.owner&&published){body.append(n('p','Estás en la vista pública. Para revisar entregas, usa el panel del solicitante.','hint'))}
  }
  if(focusCamera){focusCamera=false;body.querySelector('.poster-camera')?.scrollIntoView({block:'start'})}
  if(!bill)body.append(btn('Actualizar estado',refresh))
 }
 try{if(ownerMode&&key){await session();if(!visible())return;await api('caracas/owner',{key});key=null}await load()}catch(e){if(visible()){alert.textContent=err(e);body.replaceChildren(btn('Actualizar estado',refresh))}}
}

// Read-only and separate from the job, camera and payment flows.
class PosterStrip extends HTMLElement{
 connectedCallback(){
  const generation=this.gen=(this.gen||0)+1;
  const row=n('div',undefined,'poster-strip-heading'),title=n('p',undefined,'poster-count'),rail=n('div',undefined,'poster-rail'),pause=n('button');
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const sequence=n('div',undefined,'poster-sequence'),tail=n('div',undefined,'poster-sequence');
  tail.setAttribute('aria-hidden','true');
  rail.append(sequence);
  let signature='',photos=[],running=true,cycle=0,offset=0,raf=0,last=0,inView=false,tailCount=0;
  pause.type='button';pause.className='poster-pause';pause.hidden=true;
  rail.hidden=true;rail.setAttribute('role','region');rail.setAttribute('aria-label','Approved poster photos');
  row.append(title,pause);this.replaceChildren(row,rail);this.hidden=true;
  const tile=(id,duplicate)=>{
   const im=n('img');im.width=160;im.height=120;im.alt=duplicate?'':'Afiche colocado';
   im.loading='lazy';im.src='/api/caracas/gallery/'+id;return im;
  };
  const tick=now=>{
   // Fractional pixels keep slow motion smooth even where scrollLeft rounds.
   offset=(offset+Math.min(now-(last||now),80)*.014)%cycle;
   rail.scrollLeft=offset;last=now;raf=requestAnimationFrame(tick);
  };
  const animate=()=>{
   if(running&&cycle&&inView&&!document.hidden&&!motion.matches){
    if(!raf){offset=Math.max(0,rail.scrollLeft)%cycle;last=0;raf=requestAnimationFrame(tick)}
   }else{cancelAnimationFrame(raf);raf=0}
  };
  const sync=()=>{
   const gap=parseFloat(getComputedStyle(rail).columnGap)||0;
   const width=parseFloat(getComputedStyle(sequence).width)||0;
   cycle=photos.length>1&&!motion.matches&&rail.clientWidth?width+gap:0;
   // Only copy enough tiles to fill the viewport as the last original leaves.
   // The next frame can then wrap to the first original with no empty space.
   const count=cycle?Math.ceil(rail.clientWidth/(cycle/photos.length))+1:0;
   if(count!==tailCount){
    tailCount=count;
    if(count){tail.replaceChildren(...Array.from({length:count},(_,i)=>tile(photos[i%photos.length],true)));rail.append(tail)}
    else{tail.remove();tail.replaceChildren()}
   }
   const label=running?'Pausar fotos':'Reproducir fotos';
   if(pause.dataset.label!==label){pause.dataset.label=label;pause.textContent=label}
   pause.hidden=!cycle;rail.tabIndex=rail.scrollWidth>rail.clientWidth?0:-1;
   animate();
  };
  pause.onclick=()=>{running=!running;sync()};
  const halt=()=>{if(running){running=false;sync()}};
  rail.onpointerdown=rail.onfocus=rail.onwheel=halt;
  rail.onkeydown=event=>{
   if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
   event.preventDefault();event.stopPropagation();halt();
   rail.scrollLeft+=(sequence.firstElementChild?.offsetWidth||84)*(event.key==='ArrowLeft'?-1:1);
  };
  const watchSize=new ResizeObserver(sync);watchSize.observe(rail);watchSize.observe(sequence);
  const io=new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;animate()});io.observe(this.parentElement);
  motion.addEventListener('change',sync);
  document.addEventListener('visibilitychange',animate);
  this.dispose=()=>{
   watchSize.disconnect();io.disconnect();cancelAnimationFrame(raf);clearInterval(this.poll);
   motion.removeEventListener('change',sync);document.removeEventListener('visibilitychange',animate);
  };
  const read=async()=>{
   if(document.hidden)return;
   try{
    const r=await fetch('/api/caracas/gallery',{credentials:'omit',cache:'no-store'});if(!r.ok)return;
    const data=await r.json();if(!this.isConnected||this.gen!==generation||!Number.isInteger(data.approved)||!Array.isArray(data.photos))return;
    const heading=data.approved===0?'Aún no se han colocado afiches.':data.approved===1?'Ya se colocó 1 afiche.':'Ya se colocaron '+data.approved+' afiches.';
    if(title.dataset.count!==String(data.approved)){title.textContent=heading;title.dataset.count=data.approved}
    const next=data.photos.filter(ids),key=next.join();
    this.hidden=false;
    if(key!==signature){
     // Keep the visible image in place when newly approved photos arrive.
     const step=cycle&&photos.length?cycle/photos.length:0;
     const at=step?(Math.max(0,rail.scrollLeft)%cycle)/step:0,anchor=photos[Math.floor(at)];
     photos=next;signature=key;tailCount=-1;
     sequence.replaceChildren(...photos.map(id=>tile(id,false)));
     rail.hidden=!photos.length;sync();
     const index=photos.indexOf(anchor);
     offset=cycle&&index>=0?(index+at%1)*(cycle/photos.length):0;rail.scrollLeft=offset;
    }else sync();
   }catch{/* Keep the job card usable when the gallery is unavailable. */}
  };
  read();this.poll=setInterval(()=>{if(inView)read()},45000);
 }
 disconnectedCallback(){this.dispose?.()}
}
customElements.define('poster-strip',PosterStrip)
