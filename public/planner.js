// Private planner. The server owns campaign state, economics and the worker view.
// Only the interface language and the ID of the last opened campaign persist here.
const $ = selector => document.querySelector(selector);
const main = $('#content'), overlay = $('#overlay');
const read = (store,key) => { try {return window[store].getItem(key)} catch {return null} };
function save(store,key,value) {try { if(value) window[store].setItem(key,value); else window[store].removeItem(key) } catch {}}
let lang=read('localStorage','ow.language') || (navigator.language.toLowerCase().startsWith('es')?'es':'en');
const tr=(en,es)=>lang==='es'?es:en;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const local=x=>typeof x==='string'?x:x?.[lang]??x?.en??x?.es??'';
const sats=n=>new Intl.NumberFormat(lang==='es'?'es-VE':'en-US').format(n)+' sats';
const safePath=(raw,pattern)=>{try{const u=new URL(raw,location.origin);return u.origin===location.origin&&!u.username&&!u.password&&!u.search&&pattern.test(u.pathname+u.hash)?u.pathname+u.hash:null}catch{return null}};
const marketLink=u=>safePath(u,/^\/market(?:\.html)?#task\/[\w-]+$/);
const assetLink=u=>safePath(u,/^\/api\/planner\/[\w/-]+(?:\.[\w-]+)?$/);
const b=(act,label,{id='',cls='',disabled=false}={})=>`<button type="button" data-action="${act}" data-id="${esc(id)}" class="${cls}" ${disabled?'disabled':''}>${esc(label)}</button>`;
const submit=(label,cls='primary')=>`<button type="submit" class="${cls}">${esc(label)}</button>`;
const pill=(text,cls='')=>`<span class="pill ${cls}">${esc(text)}</span>`;
const title=(eyebrow,name,desc='')=>`<p class="kicker">${esc(eyebrow)}</p><h1>${esc(name)}</h1>${desc?`<p class="intro">${esc(desc)}</p>`:''}`;
const field=(label,name,val='',opts={})=>`<label class="field"><span>${esc(label)}</span>${opts.multi?`<textarea rows="${opts.rows||3}" name="${name}" ${opts.required?'required':''} ${opts.max?'maxlength="'+opts.max+'"':''} placeholder="${esc(opts.placeholder||'')}">${esc(val)}</textarea>`:`<input name="${name}" type="${opts.number?'number':opts.type||'text'}" ${opts.number?`min="${opts.min??0}" step="1" inputmode="numeric"`:''} ${opts.max?(opts.number?'max':'maxlength')+'="'+opts.max+'"':''} value="${esc(val)}" ${opts.required?'required':''} placeholder="${esc(opts.placeholder||'')}">`}${opts.help?`<small class="help">${esc(opts.help)}</small>`:''}</label>`;
const names={home:()=>tr('Campaigns','Campañas'),brief:()=>tr('New campaign','Nueva campaña'),plan:()=>tr('Task plan','Plan de tareas'),needs:()=>tr('Needs you','Pendientes'),materials:()=>tr('Materials','Materiales')};
const app={guides:[],campaigns:[],detail:null,page:'home',edit:'',feedback:'',busy:false,ready:false,localPreview:false,hostedPlanning:false,gate:null,proposal:null,newGoal:null};
const plan=()=>app.detail?.plan||{};
const tasks=()=>plan().tasks||[];
const assets=()=>plan().assets||[];
const status=id=>app.detail?.statuses?.find(s=>s.id===id)||{state:'draft'};
const taskBy=id=>tasks().find(t=>t.id===id);
const guideBy=id=>app.guides.find(g=>g.id===id);
const taskTitle=id=>taskBy(id)?.title||id;
const countTasks=n=>n===1?tr('1 task','1 tarea'):tr(n+' tasks',n+' tareas');
const capWord=()=>tr('Budget cap','Tope de gasto');
const stateLabel=s=>({draft:tr('Draft','Borrador'),blocked:tr('Blocked','Bloqueada'),ready:tr('Ready','Lista'),done:tr('Complete','Terminada'),committed:tr('Reserved','Reservada')})[s]||s;
const guideName=g=>local(g?.title)||tr('Handbook','Guía');
const mark='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m3 6 9 4 9-4-9-4-9 4Zm0 4 9 4 9-4M3 14l9 4 9-4M3 18l9 4 9-4" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
function chrome(){
 document.documentElement.lang=lang; document.title=names[app.page]()+' · OpenWork';
 $('.skip').textContent=tr('Skip to planner','Ir al planificador');
 $('#masthead').innerHTML=`<div class="identity"><span class="brand"><span class="mark">${mark}</span>OpenWork</span><small>${tr('Campaign planner','Planificador de campañas')}</small></div><div class="head-actions">${pill(app.localPreview?tr('Local preview','Vista previa local'):tr('Private workspace','Espacio privado'))}${b('language',tr('Español','English'))}</div>`;
 const pages=!app.ready?[]:app.detail?['home','plan','needs','materials']:['home','brief'];
 $('#rail').innerHTML=`<a class="back-board" href="${app.localPreview?'/market#post':'/#post'}">← ${tr('Post a task','Publicar una tarea')}</a><p class="nav-title">${tr('Your workspace','Tu espacio')}</p><nav aria-label="${tr('Planner navigation','Secciones del planificador')}">${pages.map((p,i)=>`<button type="button" class="nav-item ${app.page===p?'active':''}" data-action="nav" data-id="${p}" ${app.page===p?'aria-current="page"':''}><span class="num" aria-hidden="true">${String(i+1).padStart(2,'0')}</span>${names[p]()} ${p==='needs'&&app.detail.needsYou?.length?'('+app.detail.needsYou.length+')':''}</button>`).join('')}</nav><p class="rail-foot"><strong>OpenWork</strong>${tr('Approval saves a private plan. Funding is a separate step.','La aprobación guarda un plan privado. El pago se hace por separado.')}</p>`;
}
function home(){
 const art=`<div class="bookstage" aria-hidden="true"><div class="book"><div><small>OpenWork · 01</small><b>${tr('Campaign handbook','Guía de campaña')}</b></div><svg viewBox="0 0 150 65" fill="none"><path d="M-5 55Q35 -12 74 28T160 6 M-5 61Q35 -6 74 34T160 12 M-5 67Q35 0 74 40T160 18 M-5 73Q35 6 74 46T160 24 M-5 79Q35 12 74 52T160 30" stroke="currentColor"/></svg><small>${tr('Field notes','Notas de campo')}</small></div></div>`;
 const saved=app.campaigns.map(c=>`<li><button type="button" class="saved" data-action="open" data-id="${esc(c.id)}"><span>${esc(c.goal)}</span><span>${c.approved?tr('Approved','Aprobada'):tr('Draft','Borrador')} →</span></button></li>`).join('');
 return `<section class="hero"><div>${title(tr('Private campaign planner','Planificador privado'),tr('Start with a handbook.','Empieza con una guía.'),tr('Describe the work. Get tasks with a reward, proof to submit and a place in the plan.','Describe el trabajo. Recibe tareas con su recompensa, la entrega requerida y el orden para hacerlas.'))}<div class="row">${b('nav',tr('Plan from a guide →','Planificar con una guía →'),{id:'brief',cls:'primary'})}</div></div>${art}</section><section class="section top-rule"><p class="kicker">${tr('Your workspace','Tu espacio')}</p><h2>${tr('Saved campaigns','Campañas guardadas')}</h2>${saved?`<ul class="collection">${saved}</ul>`:`<p class="empty">${tr('Your campaigns will appear here after you generate a plan.','Tus campañas aparecerán aquí cuando generes un plan.')}</p>`}</section>`;
}
function processingNote(){
 if(app.localPreview)return `<p class="help model-note">${tr('Local preview. If enabled, the model on this Mac uses your goal or edit, proposed task text and reviewed guide notes. It receives no PDFs or attachments.','Vista previa local. Si está activo, el modelo de este Mac usa tu objetivo o cambio, el texto de las tareas y notas revisadas de la guía. No recibe PDF ni adjuntos.')}</p>`;
 if(!app.hostedPlanning)return `<p class="help model-note">${tr('Uses reviewed guide templates. No request is sent to an AI model.','Usa plantillas revisadas de la guía. No se envía ninguna solicitud a un modelo de IA.')}</p>`;
 return `<div class="model-choice"><label class="check"><input type="checkbox" name="hostedPlanning" value="yes"><span>${tr('Use Cloudflare AI for this draft','Usar la IA de Cloudflare para este borrador')}</span></label><p class="help">${tr('Cloudflare may process topics from your goal or edits and reviewed guide notes. PDFs and attachments stay out of the model. Leave unchecked to use guide templates only.','Cloudflare puede procesar temas de tu objetivo o tus cambios y notas revisadas de la guía. El modelo no recibe PDF ni adjuntos. Deja la casilla vacía para usar solo las plantillas de la guía.')}</p></div>`;
}
// Original OpenWork artwork remains visible if an edition has no available cover.
const jackets={
 'wlc-2023-es':{paper:'#176257',ink:'#fff0c2',lines:['Camino hacia','la libertad'],num:'01',
  art:'<circle cx="114" cy="117" r="23" fill="#ffb74d"/><g fill="none" stroke="#c8e6c8" stroke-width="2"><path d="M-9 185 55 112l32 25 31-13 53 42M-9 194l66-72 32 25 29-13 53 41M-9 204l67-72 32 25 28-13 55 40M-9 214l69-72 32 25 27-13 54 39"/></g>'},
 'wlc-after-liberation-en':{paper:'#783d45',ink:'#fff2d4',lines:['After','Liberation'],num:'02',
  art:'<path d="M30 186v-46a49 49 0 0 1 98 0v46h-13v-45a36 36 0 0 0-72 0v45z" fill="#e8b2a6"/><path d="M52 186v-46a27 27 0 0 1 54 0v46H95v-46a16 16 0 0 0-32 0v46z" fill="#edcda6"/><path d="M70 186v-43a9 9 0 0 1 18 0v43z" fill="#f8e8b9"/><path d="m70 186-20 11h70l-32-11z" fill="#e8b2a6"/>'},
 'hrf-bitcoin-nonprofits-en':{paper:'#263d59',ink:'#fff1cf',lines:['Bitcoin for','Nonprofits'],num:'03',
  art:'<g stroke="#9dbbd0" fill="none" stroke-width="2"><path d="M16 106h127M16 135h127M16 164h127M28 95v92m46-92v92m49-92v92" opacity=".45"/><path d="m28 164 47-29 48-29" stroke="#fac674" stroke-width="3"/></g><g fill="#263d59" stroke="#fac674" stroke-width="2"><circle cx="28" cy="164" r="12"/><circle cx="75" cy="135" r="16"/><circle cx="123" cy="106" r="11"/><circle cx="28" cy="164" r="7"/><circle cx="75" cy="135" r="10"/><circle cx="123" cy="106" r="6"/></g>'}
};
function libraryJacket(g){
 const j=jackets[g.id];if(!j)return '';
 return `<svg viewBox="0 0 160 225" class="library-art" aria-hidden="true"><rect width="160" height="225" fill="${j.paper}"/><path d="M4 0v225" stroke="#fff" opacity=".12" stroke-width="6"/><g fill="${j.ink}" font-family="system-ui,sans-serif"><text x="17" y="21" font-size="8.4" font-weight="700" letter-spacing="1">OPENWORK  /  ${j.num}</text><g font-family="Georgia,serif" font-size="${g.id==='wlc-2023-es'?18:22}" font-weight="700"><text x="16" y="54">${j.lines[0]}</text><text x="16" y="78">${j.lines[1]}</text></g></g>${j.art}<path d="M16 199h128" stroke="${j.ink}" stroke-opacity=".55"/><text x="16" y="214" fill="${j.ink}" font-family="system-ui,sans-serif" font-size="9.1">${esc(g.author)}</text></svg>`;
}
function shelfCover(g,i){
 if(g.id==='community-2026-en')return `<span class="guide-cover sample-book" aria-hidden="true"><svg viewBox="0 0 160 225" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet"><rect width="160" height="225" fill="#f2d494"/><path d="M0 0h7v225H0z" fill="#d2a968"/><g fill="#263d33" font-family="system-ui,sans-serif"><text x="17" y="21" font-size="8" font-weight="700" letter-spacing="1.4">OPENWORK</text><text x="17" y="52" font-size="19" font-weight="700">Community</text><text x="17" y="73" font-size="19" font-weight="700">noticeboard</text><text x="17" y="94" font-size="19" font-weight="700">handbook</text></g><g stroke="#233e35" stroke-width="2"><rect x="19" y="110" width="121" height="81" rx="1" fill="#315246"/><g transform="rotate(-8 53 148)"><path d="M29 123h43v50H29z" fill="#fff1cc"/><path d="M36 132h27m-27 7h20m-20 24h24" fill="none"/><circle cx="50" cy="124" r="2" fill="#a34e35"/></g><g transform="rotate(7 100 155)"><path d="M79 135h45v47H79z" fill="#d8835e"/><path d="m85 162 8-10 5 6 11-14 9 17" fill="none"/><circle cx="100" cy="137" r="2" fill="#faf1c2"/></g></g><text x="17" y="210" fill="#263d33" font-size="7.5" font-weight="700" letter-spacing="1.3" font-family="system-ui,sans-serif">FIELD LIBRARY  /  01</text></svg></span>`;

 const path=g.coverUrl&&safePath(g.coverUrl,/^\/api\/planner\/guides\/[a-z0-9-]+\/cover$/);
 const cover=path==='/api/planner/guides/'+g.id+'/cover'?path:null;
 const jacket=libraryJacket(g);
 if(jacket)return `<span class="guide-cover" aria-hidden="true">${jacket}${cover?`<img src="${esc(cover)}" alt="" class="cover-art" decoding="async" draggable="false">`: ''}</span>`;
 return `<span class="guide-cover jacket-${i%4}" aria-hidden="true"><span class="guide-jacket"><small>${esc(g.author||'OpenWork')}</small><b>${esc(guideName(g))}</b><i></i><span>${tr('Field library','Biblioteca')}</span></span>${cover?`<img src="${esc(cover)}" alt="" class="cover-art" decoding="async" draggable="false">`:''}</span>`;
}
function shelfDescription(g){
 const facts=[g.author,g.pages?g.pages+' '+tr('pages','páginas'):'',g.language?.toUpperCase()].filter(Boolean).join(' · ');
 const description=local(g.description);
 const source=/^https:\/\/www\.ppst\.app\/recursos\/(?:camino-es|after-en)\.jpg$/.test(g.publisherCoverSource)?g.publisherCoverSource:null;
 const credit=source?`<a class="publisher-cover-link" href="${esc(source)}" target="_blank" rel="noreferrer noopener">${tr('View the cover at PPST','Ver la portada en PPST')}</a>`:'';
 return `<strong>${esc(guideName(g))}</strong><small>${esc(facts)}</small>${description?`<span>${esc(description)}</span>`:''}${credit}${g.canGenerate===false?`<span>${tr('This guide needs a reviewed page before it can be used for a campaign.','Esta guía necesita al menos una página revisada antes de usarse en una campaña.')}</span>`:''}`;
}
// Guides marked shelf:false stay usable for existing campaigns but are not offered.
function shelfGuides(){const s=app.guides.filter(g=>g.shelf!==false);return s.length?s:app.guides}
// PPST resources that are not handbooks, shown as links under the shelf.
const ppstLinks=[
 ['https://liberator.global','Liberator','Liberator','An AI assistant for families, former political prisoners and organizations.','Un asistente de inteligencia artificial para familias, expresos políticos y organizaciones.'],
 ['https://hesperides.edu.es/estudios/curso-universitario-en-la-liberacion-de-presos-politicos-es/','University diploma course','Diplomado universitario','Accredited training with Universidad de las Hespérides for families and facilitators.','Formación acreditada con la Universidad de las Hespérides para familias y facilitadores.'],
];
function ppstResources(){
 const item=([href,en,es,den,des])=>`<li><a href="${href}" target="_blank" rel="noopener noreferrer">${tr(en,es)}</a><span>${tr(den,des)}</span></li>`;
 return `<aside class="ppst-resources" aria-labelledby="ppst-resources-title"><p id="ppst-resources-title" class="kicker">${tr('PPST resources','Recursos del PPST')}</p><ul>${ppstLinks.map(item).join('')}</ul><a class="ppst-home" href="https://www.ppst.app/${tr('en','es')}" target="_blank" rel="noopener noreferrer">${tr('Political Prisoners Support Team','Equipo de Apoyo a Presos Políticos')} · ppst.app</a></aside>`;
}
function bookshelf(g){
 const books=shelfGuides(),selected=books.indexOf(g),count=books.length;
 const control=(direction,label,sign,disabled)=>`<button type="button" data-action="shelf-${direction}" class="shelf-control" aria-label="${label}" aria-controls="guide-shelf-track" ${disabled?'disabled':''}><span aria-hidden="true">${sign}</span></button>`;
 return `<fieldset id="guide-shelf" class="guide-shelf"><legend>${tr('Source handbook','Guía de referencia')}</legend><div class="shelf-toolbar"><div><p class="kicker">${tr('Guide library','Biblioteca de guías')}</p><p class="shelf-title">${tr('Choose a handbook.','Elige una guía.')}</p></div><div class="shelf-controls">${control('previous',tr('Previous handbook','Guía anterior'),'←',selected===0||count<2)}<span class="shelf-index" aria-hidden="true"><b>${selected+1}</b> / ${count}</span>${control('next',tr('Next handbook','Guía siguiente'),'→',selected===count-1||count<2)}</div></div><div class="shelf-case"><div id="guide-shelf-track" class="shelf-track">${books.map((x,i)=>`<label class="shelf-choice"><input type="radio" name="guideId" value="${esc(x.id)}" aria-label="${esc(guideName(x))}" required ${x.id===g.id?'checked':''}><span class="shelf-tile">${shelfCover(x,i)}<span class="shelf-check" aria-hidden="true">✓</span><span class="shelf-caption">${esc(guideName(x))}</span></span></label>`).join('')}</div></div><div id="guide-note" class="shelf-note" aria-live="polite" aria-atomic="true">${shelfDescription(g)}</div>${ppstResources()}</fieldset>`;
}
function syncShelf(scroll=false){
 const root=$('#guide-shelf'),track=$('#guide-shelf-track');if(!root||!track)return;
 const input=root.querySelector('[name=guideId]:checked');if(!input)return;
 const books=shelfGuides(),g=guideBy(input.value),i=books.indexOf(g);
 root.querySelector('.shelf-index b').textContent=String(i+1);
 root.querySelector('[data-action=shelf-previous]').disabled=i===0;
 root.querySelector('[data-action=shelf-next]').disabled=i===books.length-1;
 $('#guide-note').innerHTML=shelfDescription(g);
 const generate=$('#brief button[type=submit]');if(generate)generate.disabled=g.canGenerate===false;
 if(scroll){
  const tile=input.closest('.shelf-choice'),edge=track.getBoundingClientRect(),book=tile.getBoundingClientRect();
  const offset=book.left<edge.left+8?book.left-edge.left-9:book.right>edge.right-8?book.right-edge.right+9:0;
  if(offset)track.scrollBy({left:offset,behavior:scroll==='instant'||matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
 }
}
function brief(){
 const f=app.newGoal||{}, saved=guideBy(f.guideId), g=saved&&shelfGuides().includes(saved)?saved:shelfGuides()[0];
 if(!g)return title(tr('Guide library','Biblioteca'),tr('No guides available.','No hay guías disponibles.'),tr('Add a private guide to start.','Añade una guía privada para empezar.'));
 return title(tr('01 / Campaign brief','01 / Objetivo'),tr('Plan a campaign.','Planifica una campaña.'))+
 `<form id="brief" class="card form-grid section brief-book-form">${bookshelf(g)}<div class="brief-inputs">`+
 field(tr('What do you want to get done?','¿Qué quieres lograr?'),'goal',f.goal,{multi:true,required:true,max:2000,placeholder:tr('Prepare a resource sheet for families in Caracas.','Preparar una hoja de recursos para familias en Caracas.')})+
 budgetEditor(f,true)+
 `<details class="brief-options"><summary>${tr('Location and language','Ubicación e idioma')} <small>${tr('Optional','Opcional')}</small></summary><div class="pair">${field(tr('Public city or country','Ciudad o país público'),'region',f.region,{max:90,placeholder:tr('Use the place in your goal','Usar el lugar del objetivo')})}<label class="field">${tr('Worker language','Idioma de las tareas')}<select name="locale"><option value="">${tr('Automatic','Automático')}</option><option value="en" ${f.locale==='en'?'selected':''}>English</option><option value="es" ${f.locale==='es'?'selected':''}>Español</option></select></label></div></details>${processingNote()}<div class="row">${submit(tr('Generate task plan →','Generar plan de tareas →'))}${b('nav',tr('Cancel','Cancelar'),{id:'home',cls:'text'})}</div></div></form>`;
}
function estimateHint(value,bps=app.feeRateBps){
 const n=Number(value),basic=tr('Includes estimated fees.','Incluye las comisiones estimadas.');
 if(value==null||value===''||!Number.isSafeInteger(n)||n<0||!Number.isInteger(bps)||bps<0||bps>10000)return basic;
 const amount=Number((BigInt(n)*BigInt(bps)+9999n)/10000n);
 return tr('Includes an estimated '+sats(amount)+' for fees.','Incluye aproximadamente '+sats(amount)+' para comisiones.');
}
function budgetEditor(p,brief=false){
 const label=tr('Total budget','Presupuesto total'),id='planner-budgetSats';
 const field=`<div class="money-field single-cap"><label for="${id}">${label}<span class="sr"> (${tr('in sats','en sats')})</span> <small>${tr('Optional','Opcional')}</small></label><div class="money-input"><input id="${id}" name="budgetSats" type="number" inputmode="numeric" min="0" step="1" value="${esc(p.budgetSats??'')}" placeholder="${tr('No limit','Sin límite')}" aria-describedby="${id}-hint"><span aria-hidden="true">sats</span></div><small id="${id}-hint" class="help">${estimateHint(p.budgetSats,brief?app.feeRateBps:app.detail?.economics?.feeRateBps??app.feeRateBps)}</small></div>`;
 return brief ? field : `<details class="budget-editor"><summary>${tr('Change budget','Cambiar presupuesto')}</summary><form id="budget" class="budget-form">${field}<div>${submit(tr('Save budget','Guardar presupuesto'),'')}</div></form></details>`;
}
function moneyRow(k,v){return `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`}
function summary(){
 const e=app.detail.economics,p=plan(),over=e.fits===false;
 const metrics=[[tr('Worker rewards','Recompensas'),sats(e.rewardTotalSats)],[e.feeMode==='legacy'?tr('Saved fee allowance','Reserva de comisiones guardada'):tr('Estimated fees','Comisiones estimadas'),sats(e.feeReserveSats)],[capWord(),e.budgetSats==null?tr('No cap','Sin tope'):sats(e.budgetSats)],[tr('Committed','Comprometido'),sats(e.committedSats??0)]];
 if(e.internalSavingsSats)metrics.push([tr('Completed internally','Realizado internamente'),sats(e.internalSavingsSats)]);
 if(e.budgetSats!=null)metrics.push([over?tr('Over cap','Sobre el tope'):tr('Room under cap','Disponible'),sats(over?e.shortfallSats:e.remainingSats)]);
 return `<section class="panel section budget-overview" aria-label="${tr('Campaign budget','Presupuesto de campaña')}"><div class="summary"><div><p class="kicker">${tr('Estimated total','Total estimado')}</p><strong class="sum">${sats(e.totalSats)}</strong><p class="help">${countTasks(tasks().length)}</p></div><div>${p.approved?pill(tr('✓ Approved privately','✓ Aprobación privada')):b('approve',tr('Approve '+countTasks(tasks().length),'Aprobar '+countTasks(tasks().length)),{cls:'primary',disabled:over||!tasks().length||!!app.edit})}<p class="help">${tr('No posting or payment.','Sin publicación ni pago.')}</p></div></div><details class="cost-detail"><summary>${tr('Cost breakdown','Desglose de costos')}</summary><dl class="metrics">${metrics.map(([a,v])=>moneyRow(a,v)).join('')}</dl>${e.feeMode==='auto'&&e.feeRateBps!=null?`<p class="help">${esc(new Intl.NumberFormat(lang,{style:'percent',maximumFractionDigits:2}).format(e.feeRateBps/10000))} ${e.feeBasis==='cap'?tr('of the total budget.','del presupuesto total.'):tr('of worker rewards.','de las recompensas.')}</p>`:''}</details>${over?`<p class="alert">${e.needsConversion?tr('Confirm a budget cap in sats for your USD budget. No exchange rate has been assumed.','Confirma el tope en sats para el presupuesto en USD. No se ha supuesto un tipo de cambio.'):tr('The estimated total exceeds the cap. Adjust quantities, rewards or your budget.','El total estimado supera el tope. Ajusta las cantidades, las recompensas o el presupuesto.')}${e.suggestions?.length?' '+b('suggest',tr('See suggested quantities','Ver cantidades sugeridas'),{cls:'text'}):''}</p>`:''}${budgetEditor(p)}</section>`;
}
function labelOfProvider(p){
 const id=typeof p==='string'?p:p?.name||p?.model||'';
 if(!id)return '';
 if(id.startsWith('cloudflare-'))return tr('Prepared with Cloudflare AI using reviewed guide notes.','Preparado con IA de Cloudflare a partir de notas revisadas de la guía.');
 if(id.startsWith('reviewed-templates'))return tr('Prepared from reviewed handbook templates.','Preparado a partir de plantillas revisadas de la guía.');
 const name=({'local-ollama-draft':tr('Task drafts written by the local model.','Tareas redactadas con el modelo local.'),'local-ollama-revision':tr('Changes drafted by the local model.','Cambios redactados con el modelo local.'),'local-ollama':tr('Handbook tasks adapted using local model checks.','Tareas de la guía adaptadas con verificaciones del modelo local.')})[id];
 return name||tr('Prepared with ','Preparado con ')+id;
}
function settings(){
 const p=plan(),g=guideBy(p.guideId);
 const pairs=[[tr('Goal','Objetivo'),p.goal],[tr('Source','Fuente'),[guideName(g),g?.version].filter(Boolean).join(' · ')],[tr('Task language','Idioma de las tareas'),p.locale==='es'?'Español':'English']];
 if(app.detail.relatedPages?.length)pairs.push([tr('Other PDF pages to check (unverified)','Otras páginas del PDF para revisar (sin verificar)'),app.detail.relatedPages.join(', ')]);
 if(g?.author)pairs.push([tr('Publisher','Editorial'),g.author]);
 if(p.deadline)pairs.push([tr('Deadline','Fecha límite'),p.deadline]);
 if(p.proofPrivacy)pairs.push([tr('Proof visibility','Visibilidad de las pruebas'),p.proofPrivacy==='public'?tr('Public','Pública'):tr('Private','Privada')]);
 if(p.requestedUsd)pairs.push([tr('Requested USD budget','Presupuesto solicitado en USD'),p.requestedUsd]);
 if(p.fundingNote)pairs.push([tr('Private funding note','Nota privada de financiación'),p.fundingNote]);
 return `<details class="section compact"><summary>${tr('Brief and source','Objetivo y fuente')}</summary><dl class="metrics">${pairs.map(([k,v])=>moneyRow(k,v)).join('')}</dl><p class="help">${esc(labelOfProvider(app.detail.provider))}</p></details>`;
}
function planView(){
 const p=plan(),g=guideBy(p.guideId);
 return title(tr('02 / Campaign proposal','02 / Propuesta de campaña'),tr('Your task plan.','Tu plan de tareas.'))+summary()+`<section class="section top-rule"><div class="spread"><h2>${tr('Campaign tasks','Tareas de la campaña')}</h2><p class="meta">${esc(guideName(g))}</p></div>${app.detail.canExpandFamily?b('expand-family',tr('Preview a five-task family support plan','Ver una propuesta de cinco tareas de apoyo familiar')):''}${tasks().map(taskCard).join('')}</section><details id="plan-revision" class="section compact"><summary>${tr('Edit the whole plan in one sentence','Ajustar todo el plan en una frase')}</summary><form id="propose" class="form-grid section compact">${field(tr('What should change?','¿Qué quieres cambiar?'),'instruction','',{multi:true,rows:2,required:true,max:1600,placeholder:tr('Limit the plan to 12,000 sats including fees.','Limita el plan a 12.000 sats, incluidas las comisiones.')})}${processingNote()}<div>${submit(tr('Preview changes','Ver cambios propuestos'),'')}</div></form></details>`+settings();
}
function sourceNotes(t){
 const g=guideBy(plan().guideId),r=t.sourcePages||[];
 if(!r.length)return `<p>${tr('No source page cited.','Sin página citada.')}</p>`;
 return r.map(p=>{const s=g?.sources?.find(x=>x.page===p);return `<p><strong>PDF ${esc(p)}${s?.printed?' · '+tr('print','impresa')+' '+esc(s.printed):''}</strong> ${esc(local(s)||'')}</p>`}).join('');
}
function editor(t){
 const lock=(t.committed||0)>0||(t.completed||0)>0;
 return `<form class="task-editor form-grid" data-form="task" data-id="${esc(t.id)}"><p class="kicker">${tr('Edit task','Editar tarea')}</p>${field(tr('Task title','Título de la tarea'),'title',t.title,{required:true,max:120})}${field(tr('Instructions','Instrucciones'),'instructions',t.instructions,{multi:true,required:true,max:3500})}${field(tr('What to submit','Qué entregar'),'proof',t.proof,{multi:true,required:true,max:1000})}<div class="pair">${field(tr('Reward per completion (sats)','Recompensa por entrega (sats)'),'rewardSats',t.rewardSats,{required:true,number:true,min:1})}${field(tr('Number of completions','Cantidad de entregas'),'qty',t.qty,{required:true,number:true,min:Math.max(t.committed||0,1)})}</div>${!lock&&tasks().length>1?`<details><summary>${tr('Change prerequisites','Cambiar requisitos')}</summary><fieldset><legend>${tr('Finish these tasks first','Completar estas tareas primero')}</legend>${tasks().filter(x=>x.id!==t.id).map(x=>`<label><input type="checkbox" name="dep" value="${esc(x.id)}" ${t.deps.includes(x.id)?'checked':''}>${esc(x.title)}</label>`).join('')}</fieldset></details>`:''}${t.needsConfirmation?`<label class="check"><input name="confirmed" type="checkbox"> ${tr('I checked the local details for this task.','Ya verifiqué los datos locales de esta tarea.')}</label>`:''}${lock?`<p class="help">${tr('Reserved work is protected. Some changes may require a new task.','Los trabajos reservados están protegidos. Algunos cambios pueden requerir una nueva tarea.')}</p>`:''}<div class="row">${submit(tr('Save changes','Guardar cambios'))}${b('cancel-edit',tr('Cancel','Cancelar'),{cls:'text'})}</div></form>`;
}
function taskCard(t,i){
 const id=t.id,s=status(id),h=(app.detail.handoffs||[]).filter(h=>h.taskId===id),n=Math.max(0,t.qty-(t.committed||0));
 const sl=t.assetIds?.map(k=>assets().find(a=>a.id===k)).filter(Boolean)||[];
 const stage=s.state==='ready'&&n>0&&plan().approved;
 return `<article class="card task" id="row-${esc(id)}" aria-labelledby="title-${esc(id)}"><div class="spread"><p class="kicker">${tr('Task','Tarea')} ${String(i+1).padStart(2,'0')}</p>${pill(stateLabel(s.state),s.state==='blocked'?'warm':'')}</div><div class="spread task-head"><h3 id="title-${esc(id)}">${esc(t.title)}</h3><span class="task-price">${sats(t.rewardSats)} × ${esc(t.qty-(t.internalCompleted||0))} = ${sats(t.rewardSats*(t.qty-(t.internalCompleted||0)))}</span></div>${t.needsConfirmation?pill(tr('Local check needed','Verificación local pendiente'),'warm'):''}${app.edit===id?editor(t):`<div class="foot"><details class="details"><summary>${tr('Task details','Detalles de la tarea')}</summary><p>${esc(t.instructions)}</p><h4>${tr('What to submit','Qué entregar')}</h4><p>${esc(t.proof)}</p><h4>${tr('Depends on','Depende de')}</h4><p>${esc(t.deps?.length?t.deps.map(taskTitle).join(' · '):tr('No earlier tasks.','Ninguna tarea anterior.'))}</p><h4>${tr('Handbook basis','Referencia de la guía')}</h4>${sourceNotes(t)}<h4>${tr('Attached materials','Materiales adjuntos')}</h4><p>${esc(sl.length?sl.map(a=>a.name).join(' · '):tr('None','Ninguno'))}</p></details><div class="row">${b('edit',tr('Edit task','Editar tarea'),{id,cls:'text'})}${b('preview',tr('Preview as worker','Vista del trabajador'),{id,cls:'text'})}${stage?b('handoff',tr('Prepare job','Preparar trabajo'),{id}):''}${stage&&n>1?b('handoff-all',(n>1000?tr('Prepare next 1,000 jobs','Preparar los siguientes 1000 trabajos'):tr('Prepare remaining '+n+' jobs','Preparar los '+n+' trabajos restantes')),{id,cls:'text'}):''}${stage?b('complete',tr('Record internal work','Registrar trabajo interno'),{id,cls:'text'}):''}</div></div>`}${s.reason?`<p class="help">${esc(s.reason)}</p>`:''}${t.committed||t.completed?`<p class="help">${tr('Reserved','Reservadas')} ${esc(t.committed||0)}/${esc(t.qty)} · ${tr('Complete','Terminadas')} ${esc(t.completed||0)}/${esc(t.qty)}</p>`:''}${h.length?`<details><summary>${tr('Prepared jobs','Trabajos preparados')} (${h.length})</summary><ul>${h.map((x,i)=>marketLink(x.url)?`<li><a href="${esc(marketLink(x.url))}">${tr('Open job','Abrir trabajo')} ${i+1}</a> · ${esc(marketState(x.state))}</li>`:'').join('')}</ul></details>`:''}</article>`;
}
function marketState(v){return ({draft:tr('Unpaid draft','Borrador sin pagar'),published:tr('Published','Publicado'),claimed:tr('Claimed','Reclamado'),submitted:tr('Submitted','Entregado'),completed:tr('Completed','Terminado')})[v]||v}
function needsView(){
 const list=app.detail.needsYou||[],p=plan();
 return title(tr('Campaign desk','Mesa de campaña'),names.needs(),tr('Decisions and ready tasks for this campaign.','Decisiones y tareas listas para esta campaña.'))+`<div class="spread section"><p class="help">${esc(p.goal)}</p>${b('refresh',tr('Refresh','Actualizar'))}</div>`+
 (list.length?list.map(n=>{const url=marketLink(n.url);return `<article class="card section compact"><div class="spread"><div><strong>${esc(n.title)}</strong>${n.taskId&&!n.title.includes(taskTitle(n.taskId))?`<p class="help">${esc(taskTitle(n.taskId))}</p>`:''}</div>${url?`<a href="${esc(url)}" class="action">${n.kind==='fund'?tr('Review unpaid draft','Revisar borrador sin pagar'):tr('Review submission','Revisar entrega')}</a>`:b('need-'+n.kind,n.kind==='confirm'?tr('Review details','Revisar detalles'):n.kind==='budget'?tr('Review budget','Revisar presupuesto'):n.kind==='material'?tr('Add a file','Añadir un archivo'):n.kind==='stage'?tr('View task','Ver tarea'):tr('Review plan','Revisar plan'),{id:n.taskId})}</div></article>`}).join(''):`<p class="empty">${tr('Nothing needs your attention right now.','No hay decisiones pendientes por ahora.')}</p>`);
}
function completedJobs(){return (app.detail.handoffs||[]).filter(h=>h.state==='completed'&&tasks().some(t=>t.deps.includes(h.taskId)&&!t.committed))}
function resultPicker(){
 const jobs=completedJobs();if(!jobs.length)return '';
 return `<label class="field" data-result hidden>${tr('Output of completed job (optional)','Resultado de un trabajo terminado (opcional)')}<select name="fromMarketId"><option value="">${tr('Ordinary campaign material','Material de campaña')}</option>${jobs.map((h,i)=>`<option value="${esc(h.marketId)}">${esc(taskTitle(h.taskId))} · ${tr('Job','Trabajo')} ${i+1}</option>`).join('')}</select><small class="help">${tr('Upload the approved result. Worker submissions stay private. Choose the dependent tasks that may use this file.','Sube el resultado aprobado. Las entregas de trabajadores se mantienen privadas. Elige las tareas dependientes que pueden usar este archivo.')}</small></label>`;
}
function materialView(){
 const list=assets();
 return title(tr('Private campaign library','Biblioteca privada de la campaña'),names.materials(),tr('Keep notes for yourself. Share a file only with workers on the tasks you choose.','Guarda tus notas privadas. Comparte un archivo solo con quienes hagan las tareas que elijas.'))+
 `<section class="section"><h2>${tr('Campaign materials','Materiales de la campaña')}</h2>${list.length?`<ul class="collection">${list.map(a=>{const names=tasks().filter(t=>t.assetIds?.includes(a.id)).map(t=>t.title);return `<li><div class="spread"><strong>${esc(a.name)}</strong>${pill(a.visibility==='workers'?tr('Scoped to workers','Para tareas específicas'):tr('Organizer only','Solo para ti'),a.visibility==='workers'?'':'quiet')}</div><p class="scope muted">${esc(names.join(' · '))}</p><a class="subtle" download href="/api/planner/campaigns/${encodeURIComponent(app.detail.id)}/assets/${encodeURIComponent(a.id)}">${tr('Download','Descargar')}</a></li>`}).join('')}</ul>`:`<p class="empty">${tr('No materials yet.','Aún no hay materiales.')}</p>`}</section>
 <section class="card section"><h2>${tr('Add a material','Añadir material')}</h2><form id="asset" class="form-grid section compact"><label class="field">${tr('Material type','Tipo de material')}<select name="kind"><option value="file">${tr('File','Archivo')}</option><option value="note">${tr('Private note','Nota privada')}</option></select></label>${field(tr('Material name','Nombre del material'),'name','',{max:150})}<div data-file class="form-grid"><label class="field">${tr('File (up to 1 MiB)','Archivo (hasta 1 MiB)')}<input name="file" type="file" required accept="image/png,image/jpeg,image/webp,application/pdf,text/plain,video/mp4,video/webm"></label><label class="field">${tr('Who may see it?','¿Quién puede verlo?')}<select name="visibility"><option value="private">${tr('Only me','Solo yo')}</option><option value="workers">${tr('Workers on selected tasks','Trabajadores de las tareas seleccionadas')}</option></select></label>${resultPicker()}<fieldset data-scopes hidden><legend>${tr('Approve this file for these tasks','Aprobar el archivo para estas tareas')}</legend>${tasks().map(t=>`<label><input type="checkbox" name="scope" value="${esc(t.id)}" ${t.committed?'disabled':''}>${esc(t.title)}</label>`).join('')}</fieldset></div><div data-note hidden>${field(tr('Private note','Nota privada'),'text','',{multi:true,max:8000})}</div><div>${submit(tr('Save material','Guardar material'))}</div></form></section>`;
}
function render(){
 chrome(); if(app.gate==='signin'){main.innerHTML=title(tr('Campaign planner','Planificador de campañas'),tr('Sign in to plan a campaign.','Inicia sesión para planificar una campaña.'),tr('Your Nostr account keeps your guides and saved campaigns together. You’ll return here after signing in.','Tu cuenta Nostr reúne tus guías y campañas guardadas. Volverás aquí después de iniciar sesión.'))+`<div class="row section"><a class="action primary" href="/league?from=${location.hash==='#brief'?'planner-brief':'planner'}#signin">${tr('Sign in with Nostr','Iniciar sesión con Nostr')}</a></div>`;return}
 if(!app.ready){main.innerHTML=`<p role="status">${tr('Opening planner…','Abriendo planificador…')}</p>`;return}
 const sections={home,brief,plan:planView,materials:materialView,needs:needsView};
 main.innerHTML=`<div class="crumb">OpenWork <span>/</span> ${names[app.page]()}</div><div id="status-area"></div>${sections[app.page]()}`;
 if(app.page==='brief')syncShelf('instant');
 if(app.feedback){$('#status-area').innerHTML=`<p class="notice" role="status">${esc(app.feedback)}</p>`;app.feedback=''}
}
function syncScope(f){
 const note=f.elements.kind.value==='note',shared=!note&&f.elements.visibility.value==='workers';
 f.querySelector('[data-file]').hidden=note;f.querySelector('[data-note]').hidden=!note;f.querySelector('[data-scopes]').hidden=!shared;
 f.elements.file.required=!note;f.elements.text.required=note;
 const source=f.elements.fromMarketId;
 if(source){
  f.querySelector('[data-result]').hidden=!shared;
  const selected=shared&&completedJobs().find(x=>x.marketId===source.value);
  for(const el of f.querySelectorAll('[name=scope]')){const t=taskBy(el.value);el.disabled=!!t.committed||!!(selected&&!t.deps.includes(selected.taskId));if(el.disabled)el.checked=false}
 }
}
function navigate(page){if(!names[page]||(!app.detail&&!['home','brief'].includes(page)))return;
 const briefForm=$('#brief');if(briefForm)app.newGoal=Object.fromEntries(new FormData(briefForm));
 if(page==='brief'&&location.hash!=='#brief')history.replaceState(null,'',location.pathname+location.search+'#brief');
 if(page!=='brief'&&location.hash==='#brief')history.replaceState(null,'',location.pathname+location.search);
 app.page=page;app.edit='';render();main.focus({preventScroll:true});window.scrollTo(0,0);
}
function accept(d){if(!d?.id||!d?.plan||!d?.economics)throw Error(tr('Could not read the campaign.','No se pudo leer la campaña.'));
 app.detail=d;save('sessionStorage','ow.planner.last',d.id);
 const row={id:d.id,goal:d.plan.goal,approved:d.plan.approved,updatedAt:d.updatedAt};app.campaigns=[row,...app.campaigns.filter(c=>c.id!==d.id)];
}
function announce(s){$('#announcer').textContent=s}
function busy(on,msg=''){
 app.busy=on;for(const e of [main,$('#rail'),$('#masthead'),$('#dialog-body')])e.inert=on;
 main.setAttribute('aria-busy',String(on));
 let p=$('#working');if(!on){p?.remove();return}
 if(!p){p=document.createElement('p');p.id='working';p.className='working';p.setAttribute('role','status');(overlay.open?overlay:document.body).append(p)}
 p.textContent=msg||tr('Saving…','Guardando…');
}
async function api(route,payload,session=false){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),125000);
 const form=payload instanceof FormData;
 try{
  const r=await fetch(session?'/api/session':'/api/planner/'+route,{credentials:'same-origin',cache:'no-store',method:payload===undefined?'GET':'POST',headers:payload===undefined||form?{}:{'Content-Type':'application/json'},body:form?payload:payload===undefined?undefined:JSON.stringify(payload),signal:controller.signal});
  const json=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(typeof json.error==='string'?json.error:tr('Could not finish the request.','No se pudo completar la solicitud.')),{status:r.status});return json;
 }finally{clearTimeout(timer)}
}
const path=(suffix='')=>'campaigns/'+encodeURIComponent(app.detail.id)+suffix;
const post=(act,body={})=>api(path('/'+act),{rev:app.detail.rev,...body});
function failUI(e){
 if(e.status===401&&!app.localPreview){if(overlay.open)closeModal();app.detail=null;app.campaigns=[];app.guides=[];app.newGoal=null;app.ready=false;app.gate='signin';render();return}
 const msg=e.name==='AbortError'?tr('The request timed out. Refresh to check what was saved before trying again.','La solicitud tardó demasiado. Actualiza para ver qué se guardó antes de volver a intentarlo.'):e.message||tr('Could not connect.','No se pudo conectar.');
 const host=overlay.open?$('#dialog-body'):($('#status-area')||main);
 const old=host.querySelector('.alert[data-error]');if(old)old.remove();
 const alert=document.createElement('div');alert.dataset.error='';alert.setAttribute('role','alert');alert.className='alert';alert.innerHTML=esc(msg)+(e.status===409&&app.detail?' '+b('refresh',tr('Reload saved campaign','Volver a cargar la campaña'),{cls:'text'}):'');
 host.prepend(alert);alert.scrollIntoView({block:'nearest'});announce(msg);
}
async function perform(fn,msg){if(app.busy)return;busy(true,msg);try{await fn()}catch(e){failUI(e)}finally{busy(false)}}
function modal(body){$('#dialog-body').innerHTML=body;if(!overlay.open)overlay.showModal()}
function closeModal(){overlay.close();app.proposal=null}
overlay.addEventListener('cancel',e=>{if(app.busy)e.preventDefault()});
overlay.addEventListener('close',()=>{app.proposal=null});
const modalHead=(k,t)=>`<p class="kicker">${esc(k)}</p><h2 id="dialog-title">${esc(t)}</h2>`;
function proposalDialog(res){
 app.proposal=res;
 const e=res.economics,rows=res.changes||[],prior=app.detail.economics;
 modal(modalHead(tr('Proposed edit','Cambio propuesto'),rows.length?tr('Review the changes.','Revisa los cambios.'):tr('No supported change found.','No se encontró un cambio compatible.'))+
 `<p class="help section compact">${tr('Your saved plan stays the same until you accept.','Tu plan guardado se mantiene igual hasta que aceptes.')} ${esc(labelOfProvider(res.provider))}</p>`+
 (rows.length?`<ul class="diff">${rows.map(x=>`<li>${esc(x)}</li>`).join('')}</ul><p><strong>${tr('Estimated total','Total estimado')}</strong> · ${sats(prior.totalSats)} → ${sats(e.totalSats)}</p>${e.fits===false?`<p class="alert">${tr('Over cap by ','Sobre el tope por ')}${sats(e.shortfallSats)}</p>`:''}`:`<p class="help">${tr('Try naming the task and the exact change, such as “Make it 3 placements.” You can also choose Edit task.','Indica la tarea y el cambio concreto, por ejemplo, «Limita a 3 colocaciones». También puedes elegir Editar tarea.')}</p>`)+
 `<div class="row">${rows.length?b('apply',tr('Accept changes','Aceptar cambios'),{cls:'primary'}):''}${b('close',tr('Cancel','Cancelar'))}</div>`);
}
function workerDialog({task:t}){
 modal(modalHead(tr('Worker preview','Vista del trabajador'),t.title)+
 `<section class="details section compact"><p><strong>${tr('Reward per completion','Recompensa por entrega')} · ${sats(t.rewardSats)}</strong></p><h4>${tr('Instructions','Instrucciones')}</h4><p>${esc(t.instructions)}</p><h4>${tr('What to submit','Qué entregar')}</h4><p>${esc(t.proof)}</p>${t.deadline?`<h4>${tr('Deadline','Fecha límite')}</h4><p>${esc(t.deadline)}</p>`:''}${t.proofPrivacy?`<p>${tr('Proof visibility','Visibilidad de las pruebas')} · ${t.proofPrivacy==='public'?tr('Public','Pública'):tr('Private','Privada')}</p>`:''}<h4>${tr('Files for this task','Archivos para esta tarea')}</h4>${t.assets?.length?`<ul>${t.assets.map(a=>`<li>${assetLink(a.url)?`<a download href="${esc(assetLink(a.url))}">${esc(a.name)}</a>`:esc(a.name)}</li>`).join('')}</ul>`:`<p>${tr('No files shared.','No hay archivos compartidos.')}</p>`}</section><div class="row">${b('close',tr('Close preview','Cerrar vista previa'))}</div>`);
}
function completeDialog(t){
 const next=tasks().filter(x=>x.deps.includes(t.id)&&!x.committed);
 const recipients=a=>next.filter(x=>a.taskIds?.includes(x.id)).map(x=>x.title);
 const files=assets().filter(a=>a.kind==='file'&&a.visibility==='workers'&&a.approved&&recipients(a).length);
 modal(modalHead(tr('Internal work','Trabajo interno'),tr('Record completed work.','Registrar trabajo terminado.'))+
 `<p class="intro">${esc(t.title)}</p><p class="help">${tr('Use this when your team did the work without a paid job. No worker payment is recorded.','Usa esta opción cuando tu equipo haya hecho el trabajo sin un encargo remunerado. No se registra un pago.')}</p><form data-form="complete" data-id="${esc(t.id)}" class="form-grid section compact">${field(tr('Completions to record','Entregas que registrar'),'count',1,{number:true,min:1,max:t.qty-t.committed,required:true})}${next.length?`<label class="field">${tr('Use a file for the next tasks','Usar un archivo en las tareas siguientes')}<select name="assetId"><option value="">${tr('No file','Ningún archivo')}</option>${files.map(a=>`<option value="${esc(a.id)}">${esc(a.name)} → ${esc(recipients(a).join(' · '))}</option>`).join('')}</select><small class="help">${tr('Only files approved for a dependent task appear here. Add one in Materials if needed.','Solo se muestran archivos ya autorizados para una tarea dependiente. Puedes añadirlos en Materiales.')}</small></label>`:''}<div class="row">${submit(tr('Record completion','Registrar entrega'))}${b('close',tr('Cancel','Cancelar'))}</div></form>`);
}
function handoffDialog(t,count){
 modal(modalHead(tr('Private handoff','Traspaso privado'),count===1?tr('Prepare one unpaid job?','¿Preparar un trabajo sin pagar?'):tr('Prepare '+count+' unpaid jobs?','¿Preparar '+count+' trabajos sin pagar?'))+
 `<p class="intro">${esc(t.title)}</p><p>${sats(t.rewardSats)} × ${count} = <strong>${sats(t.rewardSats*count)}</strong></p><p class="help section compact">${tr('This reserves the work at the agreed reward and creates a private draft for each completion. Funding and posting happen separately.','Se reserva el trabajo con la recompensa acordada y se crea un borrador privado por cada entrega. La financiación y la publicación son pasos separados.')}</p><form data-form="handoff" data-id="${esc(t.id)}"><input type="hidden" name="count" value="${count}"><div class="row">${submit(tr('Prepare unpaid drafts','Preparar borradores sin pagar'))}${b('close',tr('Cancel','Cancelar'))}</div></form>`);
}
function resultDialog(res){
 const url=marketLink(res.marketUrl),count=res.count||1;
 modal(modalHead(tr('Private handoff','Traspaso privado'),count===1?tr('Job draft ready.','Borrador listo.'):tr(count+' job drafts ready.',count+' borradores listos.'))+
 `<p class="intro">${tr('No jobs have been published and no invoice was created. You can reopen every draft from its campaign task.','No se publicaron trabajos ni se crearon facturas. Puedes volver a abrir cada borrador desde su tarea.')}</p><div class="row">${url?`<a class="action primary" href="${esc(url)}">${tr('Open unpaid draft','Abrir borrador sin pagar')}</a>`:''}${b('close',tr('Back to plan','Volver al plan'))}</div>`);
}
async function reloadCurrent(){const d=await api(path());if(overlay.open)closeModal();accept(d);app.edit='';app.feedback=tr('Loaded the saved campaign.','Se cargó la campaña guardada.');render()}
function focusRow(id){const row=document.getElementById('row-'+id);if(row){row.scrollIntoView({block:'center'});const input=row.querySelector('form input');if(input)input.focus({preventScroll:true})}}
async function start(){
 busy(true,tr('Opening planner…','Abriendo planificador…'));chrome();
 try{const access=await api('availability');app.localPreview=access.localPreview===true;
 if(access.signInRequired){app.gate='signin';render();return}
 if(!access.enabled)throw Error(tr('This workspace is unavailable.','Este espacio no está disponible.'));
 if(app.localPreview)await api('',{},true);
 app.gate=null;const [g,c]=await Promise.all([api('guides'),api('campaigns')]);app.guides=g.guides;app.hostedPlanning=!app.localPreview&&g.hostedPlanning===true;app.feeRateBps=Number.isInteger(g.feeRateBps)?g.feeRateBps:null;app.campaigns=c.campaigns;app.ready=true;
 const last=read('sessionStorage','ow.planner.last');if(location.hash==='#brief')app.page='brief';else if(last&&c.campaigns.some(x=>x.id===last)){try{accept(await api('campaigns/'+encodeURIComponent(last)));app.page='plan'}catch{save('sessionStorage','ow.planner.last',null)}}
 render();
 }catch(e){app.gate=null;app.ready=false;main.innerHTML=title(tr('Private workspace','Espacio privado'),tr('Planner unavailable.','Planificador no disponible.'),tr('Check your connection and access to this workspace, then try again.','Verifica tu conexión y el acceso a este espacio, y vuelve a intentarlo.'))+`<div class="row section compact">${b('retry',tr('Try again','Reintentar'))}<a href="${app.localPreview?'/market':'/#home'}" class="action">${tr('Open task board','Abrir lista de trabajos')}</a></div>`;failUI(e)}finally{busy(false)}
}
// Re-check the account before restoring a private page from browser history.
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
function setLang(){
 const f=$('#brief');if(f)app.newGoal=Object.fromEntries(new FormData(f));
 const forms=[...main.querySelectorAll('form')].map(form=>({id:form.id,kind:form.dataset.form,values:[...form.elements].filter(e=>e.name).map(e=>[e.name,e.type,e.type==='file'?e.files:e.value,e.checked])}));
 const expanded=[...main.querySelectorAll('details')].map(d=>d.open);
 lang=lang==='en'?'es':'en';save('localStorage','ow.language',lang);render();
 for(const {id,kind,values} of forms){
  const f=id?document.getElementById(id):main.querySelector('form[data-form="'+kind+'"]');if(!f)continue;
  for(const [name,type,value,check] of values){const e=[...f.elements].find(e=>e.name===name&&(!['checkbox','radio'].includes(type)||e.value===value));if(!e)continue;if(type==='checkbox'||type==='radio')e.checked=check;else if(type==='file'){if(value?.length)e.files=value}else e.value=value}
  if(id==='asset')syncScope(f);if(id==='brief')syncShelf('instant');f.elements.budgetSats?.dispatchEvent(new Event('input',{bubbles:true}));
 }
 [...main.querySelectorAll('details')].forEach((d,i)=>d.open=!!expanded[i]);
}
async function action(act,id){
 if(act==='retry'){await start();return}
 if(act==='language'){if(!app.ready){lang=lang==='es'?'en':'es';save('localStorage','ow.language',lang);if(app.gate==='signin')render();else await start()}else setLang();return}if(!app.ready)return;
 if(act==='shelf-previous'||act==='shelf-next'){
  const radios=[...document.querySelectorAll('#guide-shelf input[type=radio]')],i=radios.findIndex(e=>e.checked),next=radios[i+(act==='shelf-next'?1:-1)];
  if(next){next.checked=true;next.dispatchEvent(new Event('change',{bubbles:true}));}return;
 }
 if(act==='nav'){
  if(id==='home'){await perform(async()=>{const r=await api('campaigns');app.campaigns=r.campaigns;save('sessionStorage','ow.planner.last',null);navigate('home')},tr('Loading campaigns…','Cargando campañas…'));return}
  if(id==='needs'){await perform(async()=>{accept(await api(path()));navigate('needs')},tr('Checking decisions…','Consultando pendientes…'));return}
  navigate(id);return
 }
 if(act==='open'){await perform(async()=>{accept(await api('campaigns/'+encodeURIComponent(id)));navigate('plan')},tr('Opening campaign…','Abriendo campaña…'));return}
 if(act==='refresh'){await perform(reloadCurrent,tr('Refreshing…','Actualizando…'));return}
 if(act==='edit'){app.edit=id;render();focusRow(id);return}
 if(act==='cancel-edit'){const id=app.edit;app.edit='';render();focusRow(id);return}
 if(act==='approve'){await perform(async()=>{accept(await post('approve'));app.feedback=tr('Plan approved privately. Open Needs you to see which tasks are ready.','Plan aprobado en privado. Abre Pendientes para ver qué tareas están listas.');render();window.scrollTo(0,0)});return}
 if(act.startsWith('need-')){
  if(act==='need-material'){navigate('materials');const f=$('#asset');f.elements.visibility.value='workers';syncScope(f);const target=[...f.querySelectorAll('[name=scope]')].find(e=>e.value===id);if(target&&!target.disabled)target.checked=true;f.scrollIntoView({block:'start'});return}
  navigate('plan');if(act==='need-confirm'){app.edit=id;render();focusRow(id)}
  else if(id)focusRow(id);else if(act==='need-budget'){const f=$('#budget');f.closest('details').open=true;f.elements.budgetSats.focus()}return
 }
 if(act==='close'){closeModal();return}
 if(act==='preview'){await perform(async()=>workerDialog(await api(path('/tasks/'+encodeURIComponent(id)+'/preview'))),tr('Opening preview…','Abriendo vista previa…'));return}
 if(act==='complete'){completeDialog(taskBy(id));return}
 if(act==='handoff'||act==='handoff-all'){const t=taskBy(id);handoffDialog(t,act==='handoff'?1:Math.min(1000,t.qty-t.committed));return}
 if(act==='apply'&&app.proposal){const {rev,token}=app.proposal;await perform(async()=>{accept(await post('apply',{rev,token}));closeModal();app.feedback=tr('Changes accepted and saved.','Cambios aceptados y guardados.');render();window.scrollTo(0,0)});return}
 if(act==='expand-family'){await perform(async()=>proposalDialog(await post('expand-family',{})),tr('Finding handbook tasks…','Buscando tareas en el manual…'));return}
 if(act==='suggest'){budgetSuggestion();return}
}
document.addEventListener('click',e=>{const el=e.target.closest('button[data-action]');if(el&&!app.busy)action(el.dataset.action,el.dataset.id).catch(failUI)});
document.addEventListener('input',e=>{
 if(e.target.name==='budgetSats'){const form=e.target.form,econ=app.detail?.economics;
 const hint=document.getElementById(e.target.getAttribute('aria-describedby'));if(hint)hint.textContent=estimateHint(e.target.value,form?.id==='budget'?econ?.feeRateBps??app.feeRateBps:app.feeRateBps)}
});
document.addEventListener('change',e=>{
 const f=e.target.form;if(f?.id==='asset')syncScope(f);
 if(f?.id==='brief'&&e.target.name==='guideId')syncShelf(true);
});
document.addEventListener('error',e=>{if(e.target instanceof HTMLImageElement&&e.target.classList.contains('cover-art'))e.target.hidden=true},true);
window.addEventListener('hashchange',()=>{if(location.hash==='#brief'&&app.ready&&!app.busy)navigate('brief')});
function cents(v){return v==null||v===''?null:Number(v)}
// An explicit task-language preference wins. A place or a handbook language alone is not a preference.
function taskLanguage(goal,fallback){
 const text=String(goal).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const m=text.match(/(?:tasks?|instructions?|tareas|instrucciones)\s+(?:(?:should be|deben estar|escritas?|written)\s+)?(?:in|en)\s+(english|spanish|ingles|espanol)\b/);
 return m?(['espanol','spanish'].includes(m[1])?'es':'en'):fallback;
}
async function onSubmit(f){
 const a=Object.fromEntries(new FormData(f)),id=f.dataset.id,kind=f.dataset.form||f.id;
 if(kind==='brief'){
  const p={guideId:a.guideId,goal:a.goal.trim(),region:(a.region||'').trim(),locale:a.locale||taskLanguage(a.goal,lang)};
  if(app.hostedPlanning&&a.hostedPlanning==='yes')p.hostedPlanning=true;
  if(a.budgetSats!=='')p.budgetSats=cents(a.budgetSats);
  await perform(async()=>{accept(await api('campaigns',p));navigate('plan');app.newGoal=null},tr('Generating task plan…','Generando plan de tareas…'));return
 }
 if(kind==='propose'){await perform(async()=>proposalDialog(await post('propose',{instruction:a.instruction.trim(),...(app.hostedPlanning&&a.hostedPlanning==='yes'?{hostedPlanning:true}:{})})),tr('Preparing a change preview…','Preparando los cambios propuestos…'));return}
 if(kind==='task'){
  const t=taskBy(id),newRow={...t,title:a.title.trim(),instructions:a.instructions.trim(),proof:a.proof.trim(),qty:Number(a.qty),rewardSats:Number(a.rewardSats),deps:f.querySelector('[name=dep]')?new FormData(f).getAll('dep'):t.deps,needsConfirmation:t.needsConfirmation&&!a.confirmed};
  await perform(async()=>{accept(await post('edit',{tasks:tasks().map(x=>x.id===id?newRow:x)}));app.edit='';app.feedback=tr('Task changes saved.','Cambios en la tarea guardados.');render();focusRow(id)});return
 }
 if(kind==='budget'){await perform(async()=>{accept(await post('edit',{tasks:tasks(),budgetSats:cents(a.budgetSats),feeMode:'auto'}));app.feedback=tr('Campaign budget saved.','Presupuesto guardado.');render()});return}
 if(kind==='asset'){
  const isFile=a.kind==='file',scopes=isFile&&a.visibility==='workers'?new FormData(f).getAll('scope'):[];
  if(isFile&&(!a.file?.size||a.file.size>1048576))throw Error(tr('Choose a file with content, up to 1 MiB.','Elige un archivo que no esté vacío, de hasta 1 MiB.'));
  if(isFile&&a.visibility==='workers'&&!scopes.length)throw Error(tr('Choose at least one task to receive this file.','Selecciona al menos una tarea para este archivo.'));
  const form=new FormData();form.set('rev',String(app.detail.rev));form.set('name',a.name);form.set('visibility',isFile?a.visibility:'private');form.set('taskIds',JSON.stringify(scopes));if(isFile&&a.visibility==='workers'&&a.fromMarketId)form.set('fromMarketId',a.fromMarketId);form.set(isFile?'file':'text',isFile?a.file:a.text);
  await perform(async()=>{accept(await api(path('/assets'),form));app.feedback=tr('Material saved.','Material guardado.');render();window.scrollTo(0,0)});return
 }
 if(kind==='complete'){
  await perform(async()=>{accept(await post('tasks/'+encodeURIComponent(id)+'/complete',{count:Number(a.count),...(a.assetId?{assetId:a.assetId}:{})}));closeModal();app.feedback=tr('Internal completion recorded. The budget and dependent tasks are updated.','Entrega interna registrada. Se actualizaron el presupuesto y las tareas dependientes.');render();focusRow(id)});return
 }
 if(kind==='handoff'){
  await perform(async()=>{const res=await post('tasks/'+encodeURIComponent(id)+'/handoff',{count:Number(a.count)});accept(res);render();resultDialog(res)},tr('Preparing unpaid drafts…','Preparando borradores sin pagar…'));return
 }
 if(kind==='fit-budget'){
  await perform(async()=>{const changes=new Map(app.detail.economics.suggestions.map(i=>[i.id,i.qty]));const proposed=tasks().flatMap(t=>{const qty=changes.get(t.id)??t.qty;return qty>0?[{...t,qty}]:[]});if(!proposed.length)throw Error(tr('The budget cannot cover one task. Increase the cap or edit the rewards.','El presupuesto no cubre una tarea. Aumenta el tope o ajusta las recompensas.'));
   accept(await post('edit',{tasks:proposed}));closeModal();app.feedback=tr('Quantities updated. Rewards per completion stayed the same.','Cantidades actualizadas. Se mantuvo la recompensa por entrega.');render()});return
 }
}
function budgetSuggestion(){
 const changes=app.detail.economics.suggestions||[];
 modal(modalHead(tr('Budget suggestion','Sugerencia de presupuesto'),tr('Keep the reward per worker.','Conserva la recompensa por persona.'))+
 `<p class="help">${tr('Review the quantity changes before saving. Tasks reduced to zero are deferred and removed from this plan.','Revisa las cantidades. Las tareas que se reducen a cero se posponen y se quitan de este plan.')}</p><ul class="diff">${changes.map(i=>`<li>${esc(taskTitle(i.id))} · ${i.previousQty} → ${i.qty} × ${sats(i.rewardSats)}</li>`).join('')}</ul><form data-form="fit-budget"><div class="row">${submit(tr('Accept quantities','Aceptar cantidades'))}${b('close',tr('Cancel','Cancelar'))}</div></form>`);
}
document.addEventListener('submit',e=>{e.preventDefault();if(!app.busy)onSubmit(e.target).catch(failUI)});
start();
