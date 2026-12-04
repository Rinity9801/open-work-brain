// Requester access is exchanged once for the current browser's session.
// Campaign reviews and payment decisions are always taken from the server.
import {mapInto,placementCamera} from './poster-ui.js';
const n=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
function btn(label,fn,primary=false){const b=n('button',label,'action'+(primary?'':' secondary'));b.type='button';b.onclick=fn;return b}
const link=(label,url,cls='small-link')=>{const a=n('a',label,cls);a.href=url;return a};
const card=()=>n('section',undefined,'card stack');
const integer=v=>Number.isSafeInteger(v)&&v>0;
const ids=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/i.test(v);
const statusNames={checking:'Verificación en curso',review:'La IA no pudo verificar la foto. Reintenta la comprobación o pide una nueva toma. Esta entrega aún no se puede aprobar ni pagar.',pass:'Foto verificada con IA · pendiente de aprobación',rejected:'No aprobada',approved:'Aprobada'};
const reasons={
 'The image shows a reproduction. Photograph the sign on the wall.':'Parece una reproducción. Fotografía el afiche instalado en la pared.',
 'The sign appears to be held. Photograph it after mounting.':'Parece que alguien sostiene el afiche. Toma la foto después de fijarlo.',
 'No poster or sign is visible.':'No se ve un afiche en la foto.',
 'Photograph the sign attached to a wall or a wall-mounted board.':'Muestra el afiche sujeto a una pared o a una cartelera fijada a la pared.',
 'The sign has a different message.':'No se distingue un mensaje que cumpla la consigna en inglés o español.',
 'The sign appears mounted and its freedom message qualifies.':'Se distingue el mensaje y el afiche parece estar fijado a la pared.',
 'Placement needs a human review.':'La verificación no fue concluyente. La entrega solo se puede aprobar después de superar la comprobación visual.',
 'The image shows a reproduction. Photograph the printed poster on the wall.':'La imagen parece una reproducción. Fotografía el afiche impreso pegado a la pared.',
 'The sheet appears to be held. Photograph it after mounting.':'Parece que alguien sostiene el papel. Toma la foto después de pegarlo.',
 'The supplied poster design is not visible in this photo.':'No se pudo identificar el afiche en esta foto. No es necesario copiar el diseño de ejemplo.',
 'Photograph the poster attached to a wall or a board secured to a wall.':'Fotografía el afiche sujeto a una pared o una cartelera fijada a la pared.',
 'The supplied design appears mounted on a wall or wall-mounted board.':'El afiche parece estar fijado a la pared o a una cartelera montada en ella.'
};
export function campaignVideo(){
 const video=n('video',undefined,'campaign-video');video.controls=true;video.playsInline=true;video.preload='none';video.poster='/caracas-brief.jpg';video.src='/caracas-brief.mp4';video.setAttribute('aria-label','Video del trabajo en Caracas');video.append(link('Abrir video','/caracas-brief.mp4'));return video
}
export const venueDemoLabel='Probar con la cámara en la sede del hackatón';
function demoReceipt(result,paidEntry=false){
 const panel=card();panel.lang='es';panel.tabIndex=-1;panel.setAttribute('role','status');
 const mode=result?.demo===true&&['pass','review','reject'].includes(result.status)?result.status:'unknown',credited=mode==='pass'&&result.credited===true&&integer(result.earnedSats);
 const title=credited?'Recompensa acreditada':{pass:'Prueba verificada',review:'La IA no pudo verificar la foto',reject:'La foto no cumple la consigna',unknown:'Resultado sin confirmar'}[mode];
 panel.append(n('p',credited||paidEntry?'DEMOSTRACIÓN PRIVADA':'DEMOSTRACIÓN · SIN PAGO','kicker'),n('h2',title));
 if(credited)panel.append(n('p',money(result.earnedSats)+' acreditados en tus ganancias. No se ha enviado un retiro a tu billetera.'),link('Abrir ganancias para retirar','/single-player#earnings','action'));
 else panel.append(n('p',paidEntry?'No se confirmó ningún crédito. Consulta el estado antes de repetir.':'Esta prueba no genera pago ni ocupa una de las 50 colocaciones de Caracas.'));
 if(credited||paidEntry)panel.append(n('p','Esta demostración no consume una de las 50 colocaciones de Caracas.','hint'));
 if(mode!=='unknown'&&result.reason&&mode!=='review')panel.append(n('p',reasons[result.reason]||result.reason,'hint'));
 if(mode==='review'||mode==='reject')panel.append(n('p','Vuelve a tomar la foto con el mensaje legible y suficiente pared visible.'));return panel
}
export function showCampaignDemo(root,{api,session,active,onLeave,key}){
 const slot='ow.stage.entry.pending';try{if(key)sessionStorage.setItem(slot,key);else key=sessionStorage.getItem(slot)||null}catch{}
 const host=n('div',undefined,'stack');host.lang='es';document.title='Prueba de cámara · OpenWork';
 const sample=link('Descargar ejemplo (opcional)','/caracas-poster.png');sample.download='caracas-poster.png';
 host.append(n('h1','Prueba de cámara en el hackatón'),n('p','Desde la sede, fotografía un afiche de papel fijado a una pared que apoye la libertad de las personas presas por motivos políticos. Puede estar en español o inglés. Deja fuera rostros y datos personales.'),sample);
 root.replaceChildren(link('← Demo','#demo','back'),host);const detail=card(),frame=n('div'),err=n('p','','error');err.setAttribute('role','alert');host.append(detail,err,frame);
 let dispose=()=>{},busy=false;function drop(){key=null;try{sessionStorage.removeItem(slot)}catch{}}
 function drawCamera(paid){dispose();frame.replaceChildren();dispose=placementCamera(frame,{task:{poster:{count:1}},work:{placements:[]},ai:true,paidDemo:paid,endpoint:'caracas/demo',api,session,alive:active,reload:async result=>{if(!active())return;dispose();const panel=demoReceipt(result,paid);frame.replaceChildren(panel,btn('Actualizar estado',load));if(result?.credited!==true&&['review','reject'].includes(result?.status))frame.append(btn('Probar otra foto',load));panel.focus()}})}
 async function load(){if(busy||!active())return;busy=true;dispose();frame.replaceChildren();err.textContent='';try{const d=await api('caracas/demo-status');if(!active())return;detail.replaceChildren();if(!['unpaid','confirming','funded','disabled'].includes(d.status))throw Error('No pudimos confirmar el estado de la demostración.');
  if(d.minePaid===true){drop();detail.append(n('h2','Recompensa acreditada'),n('p',integer(d.unitSats)?money(d.unitSats)+' acreditados por tu demostración.':'El servidor confirmó el crédito de tu demostración.'),link('Abrir ganancias para retirar','/single-player#earnings','action'));return}
  if(d.eligible===true){drop();detail.append(n('h2','Tu demo privada de US$1'));if(d.status!=='funded'||!integer(d.unitSats)){detail.append(n('p','Tu plaza está reservada. Aún falta el pago que financia la recompensa. La cámara se habilita después de confirmarlo.'),btn('Actualizar estado',load));return}detail.append(n('p',(integer(d.unitSats)?'Recompensa de '+money(d.unitSats):'Recompensa equivalente a US$1')+' por una foto verificada en la sede. Máximo una recompensa. El retiro se hace desde Ganancias.'));drawCamera(true);return}
  if(key&&!d.claimedByOther&&!d.credited){detail.append(n('h2','Invitación privada · US$1'),n('p','Reserva en este navegador una demostración con recompensa. No hace falta pagar para participar. La cámara se habilita cuando se confirma la financiación.'),btn('Activar mi demo de US$1',async()=>{if(busy||!active())return;busy=true;err.textContent='';try{await session();await api('caracas/demo-entry',{key});drop()}catch(e){if(active())err.textContent=e.message;return}finally{busy=false}if(active())await load()},true));return}
  if(key&&(d.claimedByOther||d.credited)){drop();detail.append(n('p','La plaza con recompensa ya está asignada. Puedes practicar sin pago.'))}
  detail.append(n('h2','Práctica sin pago'),n('p','Esta prueba no paga ni ocupa una de las 50 colocaciones en Caracas.'));drawCamera(false);
 }catch(e){if(active()){err.textContent=e.message;detail.replaceChildren(btn('Actualizar estado',load))}}finally{busy=false}}
 onLeave(()=>dispose());load()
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
function fundingSplit(r={}){const lines=n('ul',undefined,'funding-split');for(const [title,usd,sats] of [['50 colocaciones de Caracas','US$50',r.campaignPrincipalSats],['Una demo privada','US$1',r.demoPrincipalSats],['Reserva para comisiones','aprox. US$9',r.feePoolSats]])lines.append(n('li',title+' · '+usd+(integer(sats)?' · '+money(sats):'')));return lines}
const money=v=>integer(v)?Number(v).toLocaleString('es')+' sats':'';
export async function showCampaign(root,ownerMode,{api,session,active,onLeave,key}){
 let justSent=false,timer=null,camera=null,alive=true,busy=false,bill=null,version=0,editing=false;
 const visible=()=>alive&&active();function disposeCamera(){camera?.();camera=null}
 function leave(){alive=false;clearTimeout(timer);disposeCamera();document.removeEventListener('visibilitychange',visibility)}
 function visibility(){if(!document.hidden&&bill&&!busy&&visible())sync()}
 onLeave(leave);document.addEventListener('visibilitychange',visibility);
 const alert=n('p','','error'),body=n('div',undefined,'stack');alert.setAttribute('role','alert');body.lang='es';
 root.replaceChildren(link('← Trabajos','#home','back'),n('h1','Afiches en Caracas'),alert,body);document.title='Afiches en Caracas · OpenWork';
 const err=e=>e?.name==='AbortError'?'No se pudo confirmar la operación. Actualiza el estado antes de repetirla.':e?.message||'No se pudo conectar.';
 const safe=async (fn)=>{if(busy||!visible())return;busy=true;alert.textContent='';try{await fn()}catch(e){if(visible())alert.textContent=err(e)}finally{busy=false}};
 async function makeInvoice(){await session();const result=await api('caracas/checkout',{});if(!visible())return;bill=result;await load()}
 function later(){clearTimeout(timer);if(bill&&!document.hidden&&visible())timer=setTimeout(sync,5500)}
 async function sync(){if(!visible()||document.hidden||!bill)return;if(busy){later();return}await safe(async()=>{const next=await api('caracas/sync',{});if(!visible())return;bill=next.status==='funded'?null:{...next,invoice:next.invoice||bill?.invoice};await load()});if(bill?.status!=='expired')later()}
 const refresh=()=>safe(load);
 function addAction(parent,label,path,payload,primary=false){const b=btn(label,()=>safe(async()=>{b.disabled=true;try{await session();await api('caracas/'+path,payload);await load()}finally{b.disabled=false}}),primary);parent.append(b);return b}
 function share(host){const url=new URL('/join/caracas',location.origin).href;const field=n('input');field.readOnly=true;field.value=url;field.hidden=true;field.setAttribute('aria-label','Enlace público del trabajo');const copy=btn('Copiar enlace para trabajadores',async()=>{try{await navigator.clipboard.writeText(url);copy.textContent='Enlace copiado'}catch{field.hidden=false;field.focus();field.select()}});const box=n('details');box.append(n('summary','Compartir invitación'));const qr=n('img');qr.src='/caracas-invite.png';qr.alt='QR para abrir la invitación de Caracas';qr.width=180;qr.height=180;box.append(qr,link('Descargar QR','/caracas-invite.png'),copy,field);host.append(box)}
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
 function areaEditor(host,d){const c=card();c.append(n('h2','Zona permitida'));const map=n('div',undefined,'poster-map-slot');let city=d.city||null,areas=(d.areas||[]).map(a=>({...a}));
  if(!editing){c.append(map);mapInto(map,{city,areas,editable:false});if(ownerMode&&d.owner&&d.state==='draft')c.append(btn('Cambiar zona',()=>{editing=true;refresh()}))}
  else{const select=n('select');const l=n('label','Área de trabajo');for(const [val,title] of [['caracas','Toda Caracas'],['custom','Zonas en el mapa']]){const o=n('option',title);o.value=val;select.append(o)}select.value=city||'custom';l.append(select);c.append(l,map);function draw(){map.replaceChildren();const node=n('div');map.append(node);mapInto(node,{city,areas,editable:!city,onChange:v=>areas=v})}draw();select.onchange=()=>{city=select.value==='caracas'?'caracas':null;areas=[];draw()};c.append(btn('Guardar zona',()=>safe(async()=>{if(!city&&!areas.length)throw Error('Marca al menos una zona.');await api('caracas/areas',{city,areas});editing=false;await load()}),true),btn('Cancelar',()=>{editing=false;refresh()}))}
  host.append(c)
 }
 function reviews(host,items,owner){
  if(!Array.isArray(items)||!items.length)return;const c=card();c.append(n('h2',owner?'Revisar colocaciones':'Mis colocaciones'));
  items.forEach((r,i)=>{if(!ids(r.id))return;const a=n('article',undefined,'placement-review'),checked=r.status==='approved';a.append(n('h3','Colocación '+(i+1)),n('p',statusNames[r.status]||'Estado sin confirmar','state'));if(r.reason&&r.status!=='review')a.append(n('p',reasons[r.reason]||r.reason,'hint'));if(checked&&integer(r.earnedSats))a.append(n('p',money(r.earnedSats)+(owner?' acreditados':' ganados'),'reward'));
   if(r.status==='rejected')a.append(n('p','Toma otra foto del afiche en la pared para volver a intentarlo.','hint'));const det=n('details'),s=n('summary','Ver foto');det.append(s);det.ontoggle=()=>{if(!det.open||det.querySelector('img'))return;const img=n('img');img.loading='lazy';img.alt='Foto de la colocación';img.src='/api/caracas/proof/'+encodeURIComponent(r.id);det.append(img)};if(r.status!=='rejected')a.append(det);
   if(['review','checking'].includes(r.status))addAction(a,'Reintentar comprobación','retry',{id:r.id});
   if(owner&&r.status==='pass')addAction(a,'Aprobar y acreditar','review',{id:r.id,decision:'accept'},true);
   if(owner&&['checking','review','pass'].includes(r.status))addAction(a,'Rechazar colocación','review',{id:r.id,decision:'reject'});
   c.append(a)});host.append(c)
 }
 async function load(){
  if(!visible())return;const g=++version;const d=await api('caracas');if(!visible()||g!==version)return;disposeCamera();body.replaceChildren();const owner=ownerMode&&d.owner===true,published=d.state==='published',complete=d.state==='completed';
  if(published||complete){bill=null;clearTimeout(timer)}
  const used=d.myPlacementsUsed??(d.mine||[]).filter(r=>r.status!=='rejected').length;
  const about=card(),approved=Number(d.approved)||0,count=d.count||50;
  about.append(n('p',d.requester||'Leo L.','kicker'),n('h2',d.title||'Coloca un afiche en Caracas'),n('p','Puedes colocar hasta 5 afiches por persona en Caracas, en lugares distintos. Recibes US$1 por cada afiche aprobado, hasta US$5. La campaña paga 50 afiches en total.'),n('p',approved+' de '+count+' aprobadas','state'));
  if(Number.isInteger(d.seatsRemaining))about.append(n('p',d.claimed?'Ya aceptaste el trabajo. Has enviado '+used+' de tus 5 afiches.':d.seatsRemaining===0?'Los 50 cupos están ocupados.':d.seatsRemaining+' de 50 cupos disponibles para participantes.','state'));
  if(!ownerMode&&!d.owner&&published&&!d.claimed&&d.seatsRemaining!==0)addAction(about,'Aceptar trabajo','claim',{},true);
  if(d.placementsRemaining===0&&!complete)about.append(n('p','Ya se entregaron los 50 afiches. Si se rechaza una foto, volverá a haber una colocación disponible.','notice'));
  about.append(campaignVideo());
  if(integer(d.unitSats))about.append(n('p','Importe por colocación aprobada: '+money(d.unitSats)+'.','hint'));
  about.append(n('p',complete?'Campaña completada.':published?'Campaña financiada y abierta.':'Pendiente de financiación. Aún no hay trabajo pagado disponible.','notice'));body.append(about);
  if(!ownerMode||owner)about.append(link(venueDemoLabel,'#caracas-demo','action secondary'));
  if(ownerMode&&!owner){about.append(n('p','Abre el enlace privado del solicitante en este navegador para administrar la campaña.','hint'));return}
  if(published)share(about);
  const guide=card();guide.append(n('h2','Cómo participar'));const ol=n('ol');for(const t of ['Puedes colocar de 1 a 5 afiches en Caracas, uno por ubicación. Envía una foto por afiche mientras queden colocaciones disponibles.','Usa un afiche impreso o hecho a mano que apoye la libertad de las personas presas por motivos políticos. Puede estar en español o en inglés. No hace falta copiar el ejemplo, mencionar a un grupo ni usar una frase exacta.','Revisa la zona y pide permiso. Fija tu afiche en una pared donde esté autorizado. Deja al menos 50 metros respecto a otras colocaciones, más el margen del GPS.','Fotografía el afiche y suficiente pared para ver que está pegado. No incluyas personas, rostros, números de casa ni otros datos personales.','La IA comprueba si el mensaje apoya esa libertad y si el afiche está en la pared. No se exige un diseño concreto. El GPS se comprueba por separado. El solicitante revisa las coincidencias antes de acreditar cada colocación.'])ol.append(n('li',t));guide.append(ol);const original=link('Descargar ejemplo (opcional)','/caracas-poster.png','action secondary');original.download='caracas-poster.png';guide.append(original);body.append(guide);areaEditor(body,d);
  if(owner){reviews(body,d.reviews,true);if(d.state==='draft'&&!bill){const fund=card();fund.append(n('h2','Financiar la campaña y la demo'),n('p','Al continuar se solicita la misma factura única de US$60 que en el enlace privado de financiación. El trabajo se publica al confirmar el pago.'),fundingSplit(),btn('Preparar factura de US$60',()=>safe(makeInvoice),true));body.append(fund)}
   if(!bill&&d.state==='checkout'){const next=await api('caracas/sync',{});if(!visible()||g!==version)return;if(next.status==='funded'){body.append(n('p','Pago confirmado. Actualiza el estado para ver el trabajo publicado.','notice'),btn('Actualizar estado',refresh));return}bill=next}
   if(bill)await showBill(body,bill,g)
  }else{
   if(justSent){const received=justSent;justSent=false;const latest=d.mine?.find(r=>r.id===received.id);const done=received.demo===true?demoReceipt(received):n('p',latest?.status==='pass'?'Verificación visual superada. Falta la aprobación del solicitante.':latest?.status==='approved'?'Colocación aprobada.':latest?.status==='rejected'?'La foto no cumple la consigna. Revisa la indicación y vuelve a tomarla.':latest?.status==='review'?'La IA no pudo verificar la foto. No se ha acreditado ningún pago.':'Consulta el estado de la comprobación en Mis colocaciones.','notice');done.setAttribute('role','status');done.tabIndex=-1;body.prepend(done);done.focus()}reviews(body,d.mine,false);
   if(Array.isArray(d.mine)&&d.mine.some(r=>r.status==='approved'))body.append(link('Ver mis ganancias','/single-player#earnings','action secondary'));
   if(d.owner&&published){body.append(n('p','Estás en la vista pública. Para revisar entregas, usa el panel del solicitante.','hint'))}
   else if(published&&!d.claimed){/* Claim control is at the top. */}
   else if(published&&d.claimed&&approved<count&&used<5&&d.placementsRemaining!==0){camera=placementCamera(body,{task:{poster:{count:5,city:d.city,areas:d.areas||[]}},work:{placements:[]},api,session,alive:visible,reload:async result=>{justSent=result||{};await load()},endpoint:'caracas/placement',ai:true})}
  }
  if(!bill)body.append(btn('Actualizar estado',refresh))
 }
 try{if(ownerMode&&key){await session();if(!visible())return;await api('caracas/owner',{key});key=null}await load()}catch(e){if(visible()){alert.textContent=err(e);body.replaceChildren(btn('Actualizar estado',refresh))}}
}
