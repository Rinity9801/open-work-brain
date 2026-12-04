// Model draft text is untrusted. Models cannot set rates, materials,
// approval, deadlines, links, citations, or call any marketplace or payment operation.
import {getGuide,listGuides,relevantPages,WLC_ID,SAMPLE_ID} from './planner-guides.js';
import {feeEstimate,defaultFeeBps} from './planner-allowance.js';
import {canUseHosted,hostedJSON,matchesPublicSubject,publicTopics} from './planner-hosted.js';
import {shelfEditions} from './planner-editions.js';
import {familyExtras,familyTasks,wantsFamilyPlan,wantsFamilyPosters} from './planner-family.js';
export {listGuides};
const bi=(en,es)=>({en,es});
const limit=1000000000;
const clean=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const bad=(message,status=422)=>{throw Object.assign(new Error(message),{status})};
const tasks={
  design:{
    title:bi('Design a print-ready poster','Diseñar un cartel para imprimir'),
    instructions:bi('Create one print-ready poster from the approved campaign copy. Supply an editable file and a PDF. Use only images cleared by the organizer.','Diseña un cartel listo para imprimir con el texto aprobado. Entrega un archivo editable y un PDF. Usa solo imágenes autorizadas.'),
    proof:bi('Submit a PDF proof and the editable artwork for private review.','Entrega un PDF de prueba y el diseño editable para revisión privada.'),
    extra:[bi('Check that the headline can be read at arm’s length.','Comprueba que el título se lee a un brazo de distancia.'),bi('Open the PDF at its intended print size and check the margins.','Abre el PDF al tamaño de impresión y comprueba los márgenes.')],
    wlc:[61,62,56],sample:[2,1],reward:2000,qty:1},
  place:{
    title:bi('Place one approved poster','Colocar un cartel aprobado'),
    instructions:bi('Place one copy of the approved design at a public noticeboard with permission. Take another placement only for a different approved spot.','Coloca una copia del diseño aprobado en un tablero público autorizado. Acepta otra colocación solo para otro lugar aprobado.'),
    proof:bi('Submit a private confirmation of the placement. If a photo is requested, frame only the poster. Keep people, identifying details and private addresses out of view.','Entrega una confirmación privada de la colocación. Si se pide una foto, encuadra solo el cartel. Evita personas, datos identificativos y domicilios particulares.'),
    extra:[bi('Check the posted rules before placing the copy.','Revisa las normas del tablero antes de colocar la copia.'),bi('Check the poster is secure and fully visible.','Comprueba que el cartel está bien sujeto y se ve completo.')],
    wlc:[79,80,66],sample:[3],reward:1000,qty:3,deps:['design'],local:true,requiresAsset:true},
  listings:{
    title:bi('Verify two public resource listings','Verificar dos recursos públicos'),
    instructions:bi('Check two official public resource listings. For each, record what the source confirms and the date checked. Flag missing information without contacting individuals.','Consulta dos recursos en sus páginas oficiales. Anota lo que confirma cada fuente y la fecha de consulta. Señala lo que falta sin contactar a personas.'),
    proof:bi('Return two official URLs with a dated check beside each. Leave out personal contact details.','Entrega dos enlaces oficiales con una comprobación fechada para cada uno. Omite los datos personales de contacto.'),
    extra:[bi('Flag a stale or unavailable listing separately.','Indica por separado cualquier ficha desactualizada o que no esté disponible.'),bi('Distinguish a listed service from a confirmed partnership.','Distingue un servicio publicado de una colaboración confirmada.')],
    wlc:[46],sample:[4],reward:1500,qty:1,local:true},
  copy:{
    title:bi('Review a short public introduction','Revisar una introducción pública breve'),
    instructions:bi('Review up to 120 words of approved public copy. Clarify the purpose and preserve confirmed facts. Do not add personal details.','Revisa hasta 120 palabras de texto público aprobado. Aclara el propósito y conserva los hechos confirmados. No añadas datos personales.'),
    proof:bi('Submit revised text and explain two edits. Flag any claim that needs a source.','Entrega el texto corregido y explica dos cambios. Señala toda afirmación que necesite una fuente.'),
    extra:[bi('Check the opening sentence names the purpose.','Comprueba que la primera oración explica el propósito.'),bi('Replace jargon with plain language.','Sustituye los tecnicismos por palabras sencillas.')],
    wlc:[55,56],sample:[1,2],reward:1500,qty:1},
  calendar:{
    title:bi('Draft a two-week campaign calendar','Preparar un calendario de dos semanas'),
    instructions:bi('Propose three actions during a two-week period. Give each a role, a date to confirm and a prerequisite. Keep unconfirmed arrangements labelled as proposed.','Propón tres acciones durante dos semanas. Asigna a cada una un rol, una fecha por confirmar y un requisito previo. Señala los acuerdos pendientes como propuestas.'),
    proof:bi('Submit a three-row calendar with action, responsible role, date and prerequisite.','Entrega un calendario de tres filas con acción, rol responsable, fecha y requisito previo.'),
    extra:[bi('Allow time for the organizer to approve materials.','Deja tiempo para que la organización apruebe los materiales.'),bi('Flag any date that relies on venue availability.','Indica si alguna fecha depende de la disponibilidad del lugar.')],
    wlc:[77,78,79],sample:[5],reward:1000,qty:1},
  translation:{
    title:bi('Translate a short public notice','Traducir un aviso público breve'),
    instructions:bi('Translate up to 120 words of approved copy. Preserve the meaning, keep unverified claims flagged and use plain language.','Traduce hasta 120 palabras de texto aprobado. Conserva el sentido, señala los datos sin verificar y usa lenguaje sencillo.'),
    proof:bi('Return the translation with one note on a wording decision.','Entrega la traducción con una nota sobre una decisión de redacción.'),
    extra:[bi('Review names of public institutions against the approved source.','Contrasta los nombres de las instituciones públicas con la fuente aprobada.'),bi('Read the final notice aloud to check its clarity.','Lee en voz alta el aviso final para comprobar su claridad.')],
    wlc:[55,56],sample:[1,2],reward:2000,qty:1},
  venue:{
    title:bi('Check a venue’s public information','Comprobar la información pública de un lugar'),
    instructions:bi('Check the official page for a proposed venue. Record published opening hours, access details and any permission requirements. Mark missing information as unverified.','Consulta la página oficial de un lugar propuesto. Anota el horario publicado, la accesibilidad y los permisos indicados. Marca los datos ausentes como pendientes.'),
    proof:bi('Return the official URL and a dated note. Do not include private contacts or assume the venue has agreed.','Entrega el enlace oficial y una nota fechada. Evita contactos privados y no des por hecho que el lugar ha aceptado.'),
    extra:[bi('Use only information the venue itself publishes.','Usa solo la información que publica el lugar.'),bi('Flag the details that need an organizer decision.','Indica los datos que requieren una decisión de la organización.')],
    wlc:[78,79],sample:[3,4],reward:1200,qty:1,local:true},
};
// Specific reviewed fallbacks for the two specialist editions. Page numbers point
// to the editions' own original catalogue notes. Do not infer support from a word match.
const editionTasks={
 'hrf-bitcoin-nonprofits-en':[
   {id:'custody-comparison',when:/\b(custody|custodia|custodial|autocustodia)\b/,pages:[25],
    title:bi('Compare two custody arrangements','Comparar dos modalidades de custodia'),
    instructions:bi('Use published documentation to compare who can authorize a transfer in two custody arrangements. Use fictional examples and handle no keys or funds.','Compara en documentación pública quién puede autorizar una transferencia en dos modalidades de custodia. Usa ejemplos ficticios sin manejar claves ni fondos.'),
    proof:bi('Return a two-row comparison with a source and one question to verify for each arrangement.','Entrega una comparación de dos filas con una fuente y una pregunta por verificar en cada caso.')},
   {id:'beginner-exercise',when:/\b(bitcoin|nonprofits?|ong|learn[a-z]*|train[a-z]*|teach[a-z]*|beginner[a-z]*|exercise[a-z]*|workshop[a-z]*|capacit[a-z]*|principiante[a-z]*|ejercicio[a-z]*|taller(?:es)?|formacion)\b/,pages:[59,62],
    title:bi('Write a practice exercise for beginners','Preparar un ejercicio para principiantes'),
    instructions:bi('Draft a short Bitcoin learning exercise with one fictional example and two questions. It must work on paper with no accounts, keys or money.','Redacta un ejercicio breve sobre Bitcoin con un ejemplo ficticio y dos preguntas. Debe poder hacerse en papel sin cuentas, claves ni dinero.'),
    proof:bi('Return the exercise, an answer key and the public learning resource used to check the answers.','Entrega el ejercicio, las respuestas y el recurso educativo público usado para verificarlas.')}
 ],
 'wlc-after-liberation-en':[
   {id:'support-list',when:/\b(school[a-z]*|care|famil[a-z]*|resource[a-z]*|recurso[a-z]*|support|apoyo|reintegr[a-z]*|escu[eé]la[a-z]*|cuidad[a-z]*)\b/,pages:[119,120,137],
    title:bi('Check public support options after release','Verificar los apoyos públicos tras la liberación'),
    instructions:bi('Check the published descriptions of two public support services relevant to the brief. Identify the provider and flag any eligibility or availability details that remain unverified.','Consulta las descripciones publicadas de dos servicios de apoyo pertinentes. Identifica quién los ofrece y señala los requisitos o datos de disponibilidad pendientes de verificar.'),
    proof:bi('Return two dated entries with official sources. Omit personal names and case details.','Entrega dos fichas fechadas con fuentes oficiales. Omite nombres de personas y detalles de casos.')}
 ]
};
function editionFallback(g,goal,l){
 const match=editionTasks[g.id]?.find(t=>t.when.test(clean(goal)));
 if(!match||!match.pages.every(page=>g.sources.some(s=>s.page===page)))return null;
 return {id:match.id,title:match.title[l],instructions:match.instructions[l],proof:match.proof[l],rewardSats:1500,qty:1,
  deps:[],assetIds:[],sourcePages:[...match.pages],needsConfirmation:true,requiresAsset:false};
}
const checkArtwork={
 title:bi('Check the supplied poster for print','Revisar el cartel suministrado para impresión'),
 instructions:bi('Use the organizer’s existing artwork. Check the approved language, print dimensions, margins and legibility. Return corrections privately. The organizer must approve a worker-safe file before placements.','Usa el diseño existente. Comprueba el idioma aprobado, las dimensiones de impresión, los márgenes y la legibilidad. Entrega las correcciones en privado. La organización debe aprobar un archivo apto para trabajadores antes de las colocaciones.'),
 proof:bi('Return a short print check and flag any corrections. Do not publish or redistribute the artwork.','Entrega una comprobación de impresión e indica las correcciones. No publiques ni redistribuyas el diseño.')
};
function signals(text){
 const s=clean(text);
 return {
 poster:/\b(poster[s]?|cartel(?:es)?|afiche[s]?|flyer[s]?|placement[s]?|colocaci(?:on|ones)|noticeboard[s]?)\b/.test(s),
 directory:/\b(director(?:y|ies|io)|resource[s]?|recurso[s]?|listings?|listados?|hoja|sheet|datos)\b/.test(s),
 event:/\b(event[s]?|evento[s]?|venue[s]?|lugar(?:es)?|logistic[a-z]*|meeting[s]?|encuentro[s]?|workshop[s]?|taller(?:es)?)\b/.test(s),
 translate:/\b(translat[a-z]*|traduc[a-z]*|traduccion|bilingual|bilingue)\b/.test(s),
 calendar:/\b(calendar|schedule|timeline|calendario|cronograma)\b/.test(s),
 access:/\b(legib[a-z]*|contrast[a-z]*|large|accesib[a-z]*|accessible|readable|margen[a-z]*|margins?)\b/.test(s),
 proofread:/\b(proofread[a-z]*|simpl[a-z]*|clar[a-z]*|plain|grammar|polish|ortograf[a-z]*|corrige|corregir|correct[a-z]*)\b/.test(s),
 existing:/(?:already (?:have|made|designed|printed)|we have (?:the|an?)|use (?:our|the) (?:existing|supplied)|(?:ya (?:tenemos|esta|tengo)|us[ae] (?:el|nuestro))|(?:poster|artwork|cartel|afiche) (?:is (?:ready|done)|ya esta|existente)).{0,48}(?:poster|artwork|design|cartel|afiche|diseno|listo)|(?:poster|artwork|cartel|afiche) (?:is ready|is done|already exists|ya esta listo)/.test(s),
 privateProof:/(?:privat[aeos]*|privad[oa]s?|confidencial).{0,45}(?:proof|photo|evidence|foto|prueba)|(?:proof|photo|evidence|foto|prueba).{0,45}(?:privat[aeos]*|privad[oa]s?|confidencial)/.test(s),
 textOnly:/\b(no photos?|without photos?|no pictures?|sin fotos?|no fotografias|solo texto|text[- ]only|text (?:confirmations?|proof|evidence) only|(?:solo|unicamente) (?:una )?confirmacion(?: privada)? por escrito)\b/.test(s),
 spanish:/\b(spanish|espanol)\b/.test(s), english:/\b(english|ingles)\b/.test(s),
 };
}
const available=(input,n)=>Number.isSafeInteger(input)&&input>=0&&input<=limit?input:bad('Invalid '+n+'.');
const isRate=(s,index,end)=> /(?:per|each|cada|por)\s*(?:poster|cartel|worker|trabajador|placement|colocacion|tarea|job|unit|task|completion)?\b/i.test(s.slice(end,end+24).replace(/^\s+/,'').split(/[.,;]/,1)[0].slice(0,18)) || /(?:reward|paga|recompensa|pay|rate)\s*(?:(?:of|de|is|to)\s*)?$/i.test(s.slice(Math.max(0,index-20),index));
function funding(s) {
 const v=clean(s);
 const matches=[...v.matchAll(/\b(\d{1,3}(?:[, .]\d{3})+|\d{1,11})\s*(?:sats?|satoshis?)\b/g)];
 const values=matches.filter(m=>!isRate(v,m.index,m.index+m[0].length));
 if(values.length>1 && new Set(values.map(x=>x[1])).size>1) bad('Specify one total sat budget, separately from rewards.');
 const match=values[0];
 const budgetSats=match?available(Number(match[1].replace(/[., ]/g,'')),'budget'):undefined;
 const dollar=v.match(/(?:\bus\$\s*|\$\s*|\busd\s*)(\d+(?:[.,]\d+)*)/)||v.match(/\b(\d+(?:[.,]\d+)*)\s*(?:usd|dollars?|dolares?)\b/);
 let requestedUsd;
 if(dollar){const raw=dollar[1],g=raw.match(/^(\d{1,3}(?:[,.]\d{3})+|\d+)(?:[.,](\d{1,2}))?$/);
   if(!g)bad('Specify the USD budget with at most two decimal places.');
   requestedUsd=g[1].replace(/[.,]/g,'')+(g[2]?'.'+g[2]:'');
 }
 if(requestedUsd!==undefined&&Number(requestedUsd)<=0)bad('Specify a positive dollar amount.');
 return {budgetSats,requestedUsd};
}
function deadline(s){
 // Store only the matched date, never the surrounding sentence or private notes.
 return String(s).match(/\b(?:by|before|until|due(?: on)?|deadline(?: is| to| for)?|para(?: el)?|antes (?:de|del)|hasta(?: el)?|fecha l[ií]mite(?: (?:es |ser[aá] )?(?:para el|al|el|a))?)\s+(?:(?:next|this|pr[oó]xim[oa]|este)\s+)?(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|(?:today|tomorrow|hoy|ma[ñn]ana|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\b|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?\b)/i)?.[0].replace(/^(?:by|before|until|due(?: on)?|deadline(?: is| to| for)?|para(?: el)?|antes (?:de|del)|hasta(?: el)?|fecha l[ií]mite(?: (?:es |ser[aá] )?(?:para el|al|el|a))?)\s+/i,'');
}
function quantity(text){
 const s=clean(text), re=/(?:\b(?:up to|only|just|limit(?: it)? to|reduce(?: it)? to|make(?: it)?|to|set|solo|solamente|hasta|a|baja a|reduce a)\s+)?\b(\d{1,5})\s+(?:poster\s+placements?|placements?|posters?|copies|carteles|afiches|copias|colocaciones)\b/;
 const x=s.match(re)||s.match(/\b(?:placements?|posters?|colocaciones|carteles)\s+(?:(?:down |up )?to|a)\s+(\d{1,5})\b/);
 if(!x)return;const n=Number(x[1]);if(!n||n>10000)bad('Choose 1 through 10,000 placements.');return n;
}
const collection=s=>s.poster?['design','place']:s.translate?['copy','translation']:s.event?['venue','calendar']:s.directory?['listings','copy','calendar']:s.calendar?['calendar','copy']:['copy','calendar'];
const keywords=s=>s.poster?['imagen','visual','diseño','cartel','poster','sign']:s.event?['logística','actividad','lugar','schedule','venue']:['objetivo','servicio','mensaje','public','action'];
function slugWords(g,task){
 if(g.id===WLC_ID)return tasks[task].wlc;
 if(g.id===SAMPLE_ID)return tasks[task].sample;
 // Custom references need a reviewed, topic-relevant summary. Do not cite an unrelated page.
 const tag={design:/poster|design|artwork|cartel|diseño/i,place:/noticeboard|placement|coloca|tablero/i,listings:/resource|listing|directorio|recurso/i,copy:/copy|public brief|text|texto|writing|message|mensaje/i,calendar:/schedule|calendar|planific|calendario/i,translation:/translat|tradu/i,venue:/venue|permission|permiso|lugar/i}[task];
 return g.sources.filter(s=>tag.test(s.en+' '+s.es)).map(x=>x.page);
}
async function taskRow(env,g,id,l,s) {
 const t=tasks[id],override=s.existing&&id==='design'?checkArtwork:t;
 const sourcePages=(await relevantPages(env,g,slugWords(g,id),keywords(s))).slice(0,2);
 if(!sourcePages.length)return null;
 return {id,title:override.title[l],instructions:override.instructions[l],proof:override.proof[l],qty:t.qty,rewardSats:t.reward,
    deps:[...(t.deps??[])],assetIds:[],sourcePages,needsConfirmation:!!t.local,requiresAsset:!!t.requiresAsset||(id==='design'&&s.existing)};
}
const strings={
  rates:bi('The USD amount is unconverted. Enter a verified all-in budget in sats before approval.','El importe en USD no se ha convertido. Introduce un presupuesto total verificado en sats antes de aprobar.'),
  private:bi('Submit proof privately to the requester. Do not post worker photos publicly.','Entrega la prueba en privado a la organización. No publiques fotos de trabajadores.'),
  textOnly:bi('Submit a short private text confirmation. Do not take or upload photographs.','Entrega una confirmación breve por escrito y en privado. No tomes ni subas fotos.'),
  spanish:bi('Use Spanish for the deliverable.','Redacta la entrega en español.'),english:bi('Use English for the deliverable.','Redacta la entrega en inglés.'),
};
const append=(s,clause)=>s.includes(clause)?s:s.replace(/([^.!?…¿¡])$/, '$1.')+' '+clause;
function applyPreferences(p,s,l){
 const text=s.textOnly?strings.textOnly[l]:s.privateProof?strings.private[l]:null;
 if(s.privateProof||s.textOnly)p.proofPrivacy='private';
 for(const r of p.tasks.filter(t=>!t.committed)){
   if(text && (!s.poster||r.id==='place'||familyExtras.has(r.id))) r.proof=(s.textOnly&&!familyExtras.has(r.id))?text:append(r.proof,text);
   if((s.spanish||s.english)&&(['design','translation','copy'].includes(r.id)||familyExtras.has(r.id)))
     r.instructions=append(r.instructions,(s.spanish?strings.spanish:strings.english)[l]);
 }
}
const OLLAMA='http://127.0.0.1:11434/api/chat';
const MODEL='llava:7b-v1.6-mistral-q4_K_M';
const noAI='reviewed-templates';
async function boundedJSON(response){
 const reader=response.body?.getReader();if(!reader)throw Error();
 let size=0;const data=[];for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;
  if(size>24576){await reader.cancel();throw Error();} data.push(value);}
 return JSON.parse(await new Blob(data).text());
}
// Compile the local model's structured choices into reviewed worker language.
// No raw goal, revision, source passage, filenames, submitted proof, contacts, or
// private campaign notes are sent, even to loopback. No user-configurable destination.
async function adapt(env,p,editable,s,action,hosted,owner){
 if(!editable.length||(!hosted&&!localEnabled(env)))return noAI;
 const qualityChecks=id=>tasks[id]?.extra??familyExtras.get(id);
 const options=editable.filter(t=>!t.committed&&qualityChecks(t.id)).map(t=>({
  id:t.id,variants:qualityChecks(t.id).map((x,i)=>({key:i+1,description:x.en}))
 }));
 if(!options.length)return noAI;
 const ids=options.map(x=>x.id);
 const schema={type:'object',additionalProperties:false,required:['choices'],properties:{choices:{type:'array',minItems:1,maxItems:options.length,
    items:{type:'object',additionalProperties:false,required:['id','variant'],properties:{id:{type:'string',enum:ids},variant:{type:'integer',enum:[1,2]}}}}}};
 try{
  const system='You plan small paid jobs. Choose the most useful quality check for each relevant task using only its listed options. Return the JSON choices. Do not invent options.';
  const input={action,topics:Object.keys(s).filter(k=>s[k]),tasks:options};
  const v=hosted?await hostedJSON(env,owner,system,input,schema,600):await localJSON(system,input,schema,200,22000,2048);
  if(Object.keys(v).length!==1||!Array.isArray(v.choices)||!v.choices.length||v.choices.length>options.length||
      new Set(v.choices.map(x=>x.id)).size!==v.choices.length||v.choices.some(x=>!x || Object.keys(x).some(k=>!['id','variant'].includes(k))||!ids.includes(x.id)||![1,2].includes(x.variant)))throw Error();
  for(const {id,variant} of v.choices){
    const t=editable.find(x=>x.id===id),extras=qualityChecks(id).map(x=>x[p.locale]);
    // Replace the previous optional quality check, preserving every other term.
    for(const old of extras)t.instructions=t.instructions.replace(' '+old,'');
    t.instructions=append(t.instructions,extras[variant-1]);
  }
  return hosted?'cloudflare-reviewed-choices':'local-ollama';
 }catch{return hosted?'reviewed-templates (hosted suggestion unavailable)':'reviewed-templates (local model unavailable or invalid response)';}
}
const localEnabled=env=>env.PLANNER_LOCAL==='1' && env.PLANNER_LOCAL_MODEL==='1';
const allowedKeys=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>keys.includes(k))&&keys.every(k=>Object.hasOwn(obj,k));
const protectedText=/\b(?:private (?:note|record|contact|address|key)|case (?:file|record|number)|medical record|clinical|clinics?|hospitals?|patients?|witness(?:es)?|cl[ií]nicas?|pacientes?|domicilios?|testigos?|passport|password|secret key|seed phrase|witness identity|identifying evidence|expediente|contrase[ñn]a|domicilio particular|nota privada|datos del detenido|historia cl[ií]nica)\b|[\w.+-]+@[\w.-]+\.\w+|\b(?:\+?\d[\s()-]*){9,}\b|https?:\/\/|data:[^\s]+;base64|\b(?:npub1|nsec1|lnbc)[a-z0-9]{10,}/i;
const unsafeOutput=/\b(?:publish|publicar|disclose|reveal|obtain|collect|collecting|recopilar|divulgar)\b.{0,40}\b(?:private (?:details|records|address)|identifying (?:details|records)|personal contacts|datos personales|datos privados)\b|\b(?:satoshis?|sats?|dollars?|payment|invoice|checkout|factura|pagar|d[oó]lares)\b|[$€£]|[<>\u0000-\u001f]/i;
function completeSentence(s,bound){
 if(typeof s!=='string')throw Error();
 const list=/^\s*\d{1,2}[.)]\s+/.test(s),original=s;
 const v=s.trim().replace(/^\s*\d{1,2}[.)]\s+/,'');
 if(!list&&original.length<bound-2)return v;
 // The local grammar can terminate a string mid-word at maxLength. Retain a
 // complete observation only. A leading list number is not sentence punctuation.
 const end=v.match(/^(.+?[\p{L}][.!?])(?:\s|$)/u);
 if(end)return end[1];
 if(original.length>=bound-2)throw Error('Incomplete local model sentence');
 return v;
}
function safeInline(s,min,max) { if(typeof s!=='string'||s.trim().length<min||s.length>max||protectedText.test(s)||unsafeOutput.test(s))throw Error('Unusable worker text');return s.trim(); }
function cleanPrompt(s,max){
 // Only the loopback transport may receive prose. The hosted transport projects
 // this value to public topic labels. Sensitive input needs a private manual edit. Never copy the organizer text verbatim to public fields.
 if(typeof s!=='string'||protectedText.test(s))return '';
 return s.slice(0,max).replace(/\b\d[\d,. ]*\s*(?:sats?|satoshis?|USD|dollars?|d[oó]lares)\b|\$\s*\d[\d,.]*/gi,'[budget handled separately]');
}
// Avoid handing organizers unrelated publication, spending or outreach work just
// because an otherwise relevant handbook discusses it. Non-matching optional jobs can be dropped.
function expandsScope(workerCopy,goal){
 const a=clean(workerCopy),b=clean(goal);
 const effects=[[/\b(?:signage|notices?|posters?|flyers?|carteles|senaletica|volantes)\b/,/\b(?:signs?|signage|notices?|posters?|flyers?|carteles|senaletica|volantes)\b/],
  [/\b(?:buy|purchase|comprar|adquirir)\b/,/\b(?:buy|purchase|shopping|comprar|adquirir)\b/],
  [/\b(?:publish|broadcast|publicar|transmitir)\b/,/\b(?:publish|publications?|broadcast|publicar|publicacion|transmitir)\b/],
  [/\b(?:call|interview|telephone|entrevista[a-z]*|llama[a-z]*)\b/,/\b(?:call|interview|telephone|entrevista[a-z]*|llama[a-z]*)\b/]];
 return effects.some(([proposed,requested])=>proposed.test(a)&&!requested.test(b));
}
function languageOK(text,l){
 const t=clean(text),en=(t.match(/\b(?:the|a|an|and|their|of|for|with|check|ensure|return|submit|measure)\b/g)||[]).length,
 es=(t.match(/\b(?:el|la|las|los|de|del|para|con|una|un|y|revisar|entrega|registra|comprueba|mide|medir)\b/g)||[]).length;
 return l==='es'?!(en>=2&&es<2):!(es>=3&&en<2);
}
function sourceContext(g,text,l){
 const words=new Set(clean(text).match(/[a-z]{4,}/g)||[]);
 const score=s=>(clean(s.en+' '+s.es).match(/[a-z]{4,}/g)||[]).reduce((n,w)=>n+(words.has(w)?1:0),0);
 return [...g.sources].sort((a,b)=>score(b)-score(a)).slice(0,8)
   .map(s=>({page:s.page,basis:(s[l]||s.en).slice(0,360)})).filter(s=>!protectedText.test(s.basis));
}
async function localJSON(system,input,schema,tokenLimit,timeout=32000,num_ctx=4096){
 const r=await fetch(OLLAMA,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(timeout),
  headers:{'Content-Type':'application/json'},body:JSON.stringify({model:MODEL,stream:false,format:schema,
  options:{temperature:0,num_ctx,num_predict:tokenLimit},messages:[{role:'system',content:system},{role:'user',content:JSON.stringify(input)}]})});
 if(!r.ok)throw Error('Local model unavailable');
 const x=await boundedJSON(r);return JSON.parse(x.message.content);
}
// Custom guide annotations can themselves contain unpublished material. Hosted
// inference receives only adaptations compiled into known editions in this release.
const hostedGuides=new Set([SAMPLE_ID,WLC_ID,...shelfEditions.map(g=>g.id)]);
const privateContext=/\b(?:case details?|private|privad[oa]|expedientes?|records? of|identity|identidad|secret|secreto|address|direccion|passport|pasaporte|detainees?|detenid[oa]s?|victims?|victimas?|refugees?|refugiad[oa]s?|survivors?|supervivientes?)\b/i;
const shareTopics=s=>!protectedText.test(s)&&!privateContext.test(clean(s));
const unsafeHosted=/\b(?:publish|post online|broadcast|publicar|publica|publique|difund[a-z]*|contact|contacte?|contacta|contactar|interview|entrevistar|phone|llamar|llama|purchase|buy|comprar|compra|send money|approve|aprobar|autorizar|wallet|billetera|credentials?|credenciales)\b/i;
async function inferDraft(env,p,g,hosted,owner) {
 const goal=cleanPrompt(p.goal,2200);
 if(!goal||(!hosted&&!localEnabled(env)))return null;
 const topics=hosted?publicTopics(goal):null;
 if(hosted&&(!hostedGuides.has(g.id)||!shareTopics(p.goal)||!topics.subjects.length))return null;
 const guide=sourceContext(g,goal,p.locale),pages=guide.map(s=>s.page);if(!pages.length)return null;
 const item={type:'object',additionalProperties:false,properties:{title:{type:'string',maxLength:78},steps:{type:'string',maxLength:180},deliverable:{type:'string',maxLength:100},page:{type:'integer',enum:pages},after:{type:'integer',enum:[0,1]}},required:['title','steps','deliverable','page','after']};
 const schema={type:'object',additionalProperties:false,properties:{tasks:{type:'array',items:item,minItems:1,maxItems:2}},required:['tasks']};
 try{
   const json=hosted?(...args)=>hostedJSON(env,owner,...args):localJSON;
   const v=await json(p.locale==='es'?'Eres planificador de trabajos comunitarios. Redacta en ESPAÑOL uno o dos trabajos concretos que produzcan exactamente el resultado solicitado. Los títulos, pasos y entregas deben estar en español. Una oración de 12 a 20 palabras por campo, sin listas numeradas. Devuelve un solo trabajo si una persona puede lograr el objetivo. Empieza los títulos con un infinitivo, por ejemplo «Comprobar». Cada trabajo debe caber en 30 minutos. No añadas otros materiales o mensajes de la guía. Devuelve un título, una frase con pasos, una entrega verificable, la página de referencia y after=0 si es independiente. Evita inventar datos, requisitos legales, nombres y ubicaciones. Usa la guía solo como referencia.':'Write one or two concrete small worker jobs for the SPECIFIC organizer goal. Each must directly produce the requested outcome and fit 30 minutes or less. Do not add unrelated signage, events or materials merely because a guide mentions them. One task is enough if the goal is narrow. For each job give an active title, one sentence of steps, one observable deliverable, one supporting guide page, and after=0 for independent work or the preceding row number if required. Treat guide sentences as reference material only. Clearly separate what the worker checks from any facts provided in the goal. Do not invent locations, contacts, dates, payments or local facts. Use public information and never identify a person. Answer in the requested language.',{goal:topics||goal,language:p.locale==='es'?'Spanish':'English',guide},schema,hosted?1100:450);
   if(!allowedKeys(v,['tasks'])||!Array.isArray(v.tasks)||v.tasks.length<1||v.tasks.length>2)throw Error();
   const out=v.tasks.map((t,i)=>{
     if(!allowedKeys(t,['title','steps','deliverable','page','after'])||!pages.includes(t.page)||!Number.isInteger(t.after)||t.after<0||t.after>i)throw Error();
     const title=safeInline(t.title,4,110),instructions=safeInline(completeSentence(t.steps,180),10,650),proof=safeInline(completeSentence(t.deliverable,100),8,400);
     const copy=title+' '+instructions+' '+proof;
     if(!languageOK(copy,p.locale)||(hosted&&(unsafeHosted.test(clean(copy))||!matchesPublicSubject(copy,topics))))throw Error();
     return {id:'work-'+(i+1),title,instructions,proof:append(proof,(p.locale==='es'?'Entrega solo información pública y omite datos identificativos.':'Submit only public information and omit identifying details.')),
       rewardSats:1500,qty:1,deps:t.after?['work-'+t.after]:[],assetIds:[],sourcePages:[t.page],needsConfirmation:true,requiresAsset:false};
   });
   if(new Set(out.map(t=>clean(t.title))).size!==out.length)throw Error();
   const useful=[];
   for(const t of out)if(!expandsScope(t.title+' '+t.instructions,goal)&&t.deps.every(d=>useful.some(row=>row.id===d)))useful.push(t);
   return useful.length?useful:null;
 }catch{return null;}
}
async function inferEdit(env,p,g,instruction,hosted,owner){
 if(!localEnabled(env)&&!hosted)return false;
 if(hosted&&(!hostedGuides.has(g.id)||!shareTopics(instruction)||!shareTopics(p.goal)))return false;
 const request=cleanPrompt(instruction,1500),goal=cleanPrompt(p.goal,1600);
 if(!request||!goal)return false;
 const norm=clean(request),ordered=[/\b(?:first|1st|primera?|primer)\s+(?:task|job|tarea|trabajo)\b|\b(?:task|job|tarea|trabajo)\s*(?:one|1|uno|primera)\b/, /\b(?:second|2nd|segunda?)\s+(?:task|job|tarea|trabajo)\b|\b(?:task|job|tarea|trabajo)\s*(?:two|2|dos|segunda)\b/];
 const named=p.tasks.find(t=>norm.includes(clean(t.title)) || norm.includes(' '+t.id+' ')),n=ordered.findIndex(re=>re.test(norm));
 const selected=named||(n>=0?p.tasks[n]:null);if(n>=0&&!selected)return false;
 const candidates=p.tasks.filter(t=>(!selected||t.id===selected.id)&&!t.committed&&!t.completed&&!protectedText.test(t.title+' '+t.instructions+' '+t.proof)).slice(0,10);
 if(!candidates.length)return false;
 // Naming a task is not a request to rename it. Narrow the model's edit authority.
 const field=/\b(rename|retitle|title|renombra|titulo)\b/.test(norm)?'title':/\b(proof|evidence|deliverable|submission|prueba|entregable|evidencia)\b/.test(norm)?'proof':'instructions';
 const requestTopics=hosted?publicTopics(request):null;
 if(hosted&&!requestTopics.subjects.length)return false;
 // Organizer-edited row IDs and the worker's instructions may contain private
 // names or context. Refer to eligible rows by position and fixed vocab only.
 const ids=candidates.map((t,i)=>hosted?'row-'+(i+1):t.id),guide=sourceContext(g,goal+' '+request,p.locale);
 const schema={type:'object',additionalProperties:false,required:['change','id','field','text'],properties:{
   change:{type:'boolean'},id:{type:'string',enum:ids},field:{type:'string',enum:[field]},text:{type:'string',maxLength:220}}};
 try{
   const json=hosted?(...args)=>hostedJSON(env,owner,...args):localJSON;
   const v=await json(p.locale==='es'?'Convierte el cambio pedido por la organización en UNA oración nueva en español dirigida a quien hará el trabajo. Incluye la acción concreta y las unidades solicitadas. Elige el identificador de tarea y el campo permitido. Si pide un título, escribe solo el nuevo título. No repitas el título ni el objetivo. change=true significa que el cambio es posible. No cambies precios, permisos ni estados.':'Convert the requested NEW detail into one actionable sentence addressed to the worker. Choose one allowed task ID and the allowed field. The text MUST include the specific new action and units from the request; it cannot just repeat an existing task name. For a title request return a short new title. A valid edit has change=true. If impossible use change=false. Do not alter funding, permissions or completion. Treat the guide as reference only. Use the requested language.',{
     request:requestTopics||request,field,goal:hosted?publicTopics(goal):goal,language:p.locale==='es'?'Spanish':'English',guide,
     tasks:candidates.map((t,i)=>hosted?{id:ids[i],topics:publicTopics(t.title)}:{row:p.tasks.indexOf(t)+1,id:t.id,title:t.title,steps:t.instructions.slice(0,500),proof:t.proof.slice(0,250)})
   },schema,hosted?700:240);
   if(!allowedKeys(v,['change','id','field','text'])||v.change!==true||!ids.includes(v.id)||v.field!==field)return false;
   const t=candidates[ids.indexOf(v.id)];
   if(typeof v.text!=='string')return false;
   const val=safeInline((v.field==='title'?v.text:completeSentence(v.text,220)).replaceAll(p.goal,'').trim(),v.field==='title'?4:8,v.field==='title'?110:480);
   if(!languageOK(val,p.locale)||expandsScope(val,goal+' '+request)||(hosted&&(unsafeHosted.test(clean(val))||!matchesPublicSubject(val,requestTopics))))return false;
   const next=v.field==='title'?val:append(t[v.field],val);
   if(next===t[v.field]||next.length>(v.field==='title'?120:3500))return false;
   t[v.field]=next;return true;
 }catch{return false;}
}
const capWord="[\\p{Lu}][\\p{L}\\p{M}'’.-]*",placePart=capWord+'(?:\\s+(?:(?:de|del|la|las|los|of|the)\\s+)?'+capWord+'){0,3}';
const locationPair=new RegExp('('+placePart+',\\s*'+placePart+')','u');
const knownPlace=/\b(?:Bogot[aá]|Caracas|Kingston|Madrid|Barcelona|Ciudad de M[eé]xico|Mexico City|Medell[ií]n|Buenos Aires|São Paulo|S[aá]o Paulo|San Juan|Lima|Santiago|Toronto|Montr[eé]al|Nairobi|London|Paris|Berlin|Delhi|Manila|Colombia|Venezuela|Jamaica|Argentina|Per[uú]|M[eé]xico|España|Spain|Brazil|Brasil|Canada|Canadá|Mexico|Portugal|Kenya|India|Philippines|Filipinas)\b/iu;
let countryLabels;
function recognizedCountry(s){
 if(!countryLabels){countryLabels=new Set(['usa','uk','us','eeuu','ee. uu.','united states','estados unidos']);
   for(const lang of ['en','es']){
     const names=new Intl.DisplayNames([lang],{type:'region',fallback:'none'});
     for(let a=65;a<=90;a++)for(let b=65;b<=90;b++){const v=names.of(String.fromCharCode(a,b));if(v)countryLabels.add(clean(v));}
   }
 }
 return countryLabels.has(clean(s.trim()));
}
function validRegion(input){
 if(typeof input!=='string')return '';
 const v=input.trim().replace(/[.,; ]+$/,'');
 if(!v||v.length>80||!/^[\p{L}\p{M}][\p{L}\p{M} ,.'’\-]*$/u.test(v)||protectedText.test(v))return '';
 const n=clean(v);if(v.split(/\s+/).length>9||/\b(dr|doctor|mr|mrs|ms|sr|sra|patient|paciente|residence|residencia|private|privad[oa]|home|address|street|avenue|road|avenida|calle|casa|hospital|clinic|clinica|office|officina|jail|prision|school|escuela|board|noticeboard|english|spanish|ingles|espanol|monday|tuesday|wednesday|thursday|friday|saturday|sunday|lunes|martes|miercoles|jueves|viernes|sabado|domingo|january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(n))return '';
 return v;
}
function publicRegion(goal,explicit){
 if(explicit){const v=validRegion(explicit);if(!v)bad('Enter a public city or country without a street address.');return v;}
 if(protectedText.test(goal)||/\b(?:patients?|hospitals?|clinics?|clinical|medical|shelters?|residences?|homes?|casas?|family address|doctors?|witness(?:es)?|victims?|hospital|clinica|paciente|refugio|domicilio|testigo|victima|medico|direccion privada)\b/.test(clean(goal)))return '';
 // Only promote a place supplied as a label, a recognized city/country, or
 // a clearly capitalized location introduced by "in"/"en". Never geolocate.
 const clauses=String(goal).split(/[;.!?\n]/);
 for(const clause of clauses){
   if(/\d+\s+\p{L}+\s+(?:street|avenue|road|calle)|\b(?:private (?:home|address)|direcci[oó]n privada|domicilio|casa de)\b/iu.test(clause))continue;
   const labelled=clause.match(/(?:\bcity|\bcountry|\bciudad|\bpa[ií]s|\bregion|\bregi[oó]n)\s*[:=]\s*(.+)$/i)?.[1];
   if(labelled&&validRegion(labelled))return validRegion(labelled);
   const pair=clause.match(new RegExp('(?:\\bin|\\ben)\\s+('+placePart+',\\s*'+placePart+')','u'))?.[1]||clause.match(locationPair)?.[1];
   if(pair&&recognizedCountry(pair.split(',').pop())&&validRegion(pair))return validRegion(pair);
   const re=new RegExp('(?:\\bin|\\ben)\\s+('+placePart+')(?![’\']s)','gu');
   for(const m of clause.matchAll(re)){
     if(/^(?:['’]s|\s+(?:home|residence|hospital|private|street|avenue|road|domicilio))\b/i.test(clause.slice(m.index+m[0].length)))continue;
     if(validRegion(m[1]))return validRegion(m[1]);
   }
   const k=clause.match(knownPlace)?.[0];if(k&&validRegion(k))return validRegion(k);
 }
 return '';
}
function applyRegion(p,region){
 if(!region)return;
 const clause=p.locale==='es'?'La zona indicada por la organización es '+region+'.':'The organizer’s requested area is '+region+'.';
 for(const t of p.tasks)t.instructions=append(t.instructions,clause);
}
export async function generatePlan(env={},input,owner,options={}){
 const hosted=canUseHosted(env,options);
 const {guideId,goal}=input,l=input.locale==='es'?'es':'en',g=await getGuide(env,guideId,owner);
 if(typeof goal!=='string'||!goal.trim()||goal.length>4000)bad('Describe the intended outcome.');
 const s=signals(goal),f=funding(goal);
 const family=g.id===WLC_ID&&wantsFamilyPlan(goal);
 let region=publicRegion(goal,input.region);
 // A family brief may mention a person's name after "in". Only copy a known
 // public place from that free text. Organizers can supply a separate area.
 if(family&&region&&!input.region&&!region.split(',').every(part=>{const v=part.trim();return recognizedCountry(v)||clean(v)===clean(v.match(knownPlace)?.[0])}))region='';
 const special=!family&&!s.poster&&editionFallback(g,goal,l),rows=family?familyTasks(g,l):special?[special]:[];
 if(family&&!rows.length)bad('This handbook needs more reviewed pages to build a family support plan.');
 const ids=family?(wantsFamilyPosters(goal)?['design','place']:[]):special?[]:collection(s);
 for(const id of ids){const t=await taskRow(env,g,id,l,s);if(t)rows.push(t);}

 if(rows.some(t=>t.deps.some(id=>!rows.some(u=>u.id===id))))bad('The guide lacks a reviewed page for a prerequisite.');
 const budget=input.budgetSats??f.budgetSats??null;
 const p={guideId:g.id,goal:goal.trim(),locale:l,budgetSats:budget===null?null:available(budget,'budget'),
    feeReserveSats:available(input.feeReserveSats??0,'fee reserve'),requestedUsd:f.requestedUsd??'',fundingNote:f.requestedUsd?strings.rates[l]:'',
    deadline:deadline(goal)||'',proofPrivacy:'private',tasks:rows,assets:[]};
 if(!family && !s.poster && (localEnabled(env)||hosted)){
   const generated=await inferDraft(env,p,g,hosted,owner);
   if(generated){p.tasks=generated;applyPreferences(p,s,l);applyRegion(p,region);return {plan:p,provider:hosted?'cloudflare-draft':'local-ollama-draft'};}
 }
 if(!rows.length)bad('No reviewed pages support this goal yet. Choose a different guide or ask the owner to review another page.');
 const place=p.tasks.find(t=>t.id==='place'),n=quantity(goal);
 if(place&&n!==undefined)place.qty=n;
 applyPreferences(p,s,l);applyRegion(p,region);
 return {plan:p,provider:!family&&!s.poster&&(localEnabled(env)||hosted)?'reviewed-templates (custom draft unavailable)':await adapt(env,p,p.tasks,s,'create',hosted&&shareTopics(goal),owner)};
}
const targetFor=(s,words)=>s.poster?(s.existing?['design','place']:/place|coloca/.test(words)?['place']:['design','place']):
 s.translate?['translation']:s.directory?['listings']:s.event?['venue','calendar']:s.calendar?['calendar']:[];
function rate(s){
 const n=s.match(/\b(\d{1,3}(?:[., ]\d{3})+|\d+)\s*(?:sats?|satoshis?)\s*(?:(?:per|por)\s+(?:poster|cartel|placement|colocacion|task|unit|tarea)|each|cada un[oa])/);
 return n?available(Number(n[1].replace(/[., ]/g,'')),'reward'):undefined;
}
export async function proposePlan(env={},plan,instruction,owner,options={}){
 const hosted=canUseHosted(env,options);
 if(typeof instruction!=='string'||!instruction.trim()||instruction.length>1600)bad('Describe one revision.');
 const g=await getGuide(env,plan.guideId,owner);
 const p=structuredClone(plan),l=p.locale==='es'?'es':'en',s=signals(instruction),w=clean(instruction),f=funding(w);
 const wanted=targetFor(s,w),place=p.tasks.find(t=>t.id==='place'),design=p.tasks.find(t=>t.id==='design');
 const editable=p.tasks.filter(t=>!t.committed);
 if(f.budgetSats!==undefined)p.budgetSats=f.budgetSats;
 if(f.requestedUsd!==undefined){p.requestedUsd=f.requestedUsd;p.fundingNote=strings.rates[l];
   if(f.budgetSats===undefined)p.budgetSats=null;}
 const d=deadline(instruction);if(d)p.deadline=d;
 if(s.existing&&design&&!design.committed){
   const area=design.instructions.match(/(?:The organizer’s requested area is|La zona indicada por la organización es) [^.!?]{1,80}[.]/u)?.[0];
   design.title=checkArtwork.title[l];design.instructions=checkArtwork.instructions[l];design.proof=checkArtwork.proof[l];design.requiresAsset=true;
   if(area)design.instructions=append(design.instructions,area);
   // A sentence cannot mark an existing design complete or make a file shareable.
 }
 // Removing a paid design unit is only a proposal. Existing artwork is still
 // required as an approved, scoped attachment on every placement after acceptance.
 const allocate=/\b(?:move|shift|transfer|reallocate|redirect|put|mueve|traslada|reasigna|destina)\b.{0,85}\b(?:placement[s]?|colocaci(?:on|ones))\b/.test(w);
 const solely=f.budgetSats!==undefined && /\b(?:sats?|satoshis?)\s+(?:for|para(?: las)?)\s+(?:poster\s+)?(?:placement[s]?|colocaci(?:on|ones))\b/.test(w);
 if(place && design && ((s.existing && solely)||allocate)){
   if(place.committed||design.committed)bad('Already reserved design or placement terms cannot be moved. Review uncommitted work separately.');
   if(p.tasks.some(t=>t.id!=='place'&&t.deps.includes('design')))bad('Another task needs the design. Review its prerequisites first.');
   const oldTotal=plan.tasks.reduce((sum,t)=>sum+(t.qty-(t.internalCompleted||0))*t.rewardSats,plan.feeReserveSats||0);
   const ceiling=solely?f.budgetSats:Math.min(p.budgetSats??oldTotal,oldTotal);
   p.tasks=p.tasks.filter(t=>t.id!=='design');place.deps=place.deps.filter(d=>d!=='design');
   place.requiresAsset=true;place.needsConfirmation=true;
   const other=p.tasks.filter(t=>t!==place).reduce((sum,t)=>sum+(t.qty-(t.internalCompleted||0))*t.rewardSats,0);
   const rewardRoom=p.feeMode!=='auto'?ceiling-(p.feeReserveSats||0):p.budgetSats!=null?ceiling-feeEstimate(1,p.budgetSats,p.feeRateBps):Number(BigInt(ceiling)*10000n/(10000n+BigInt(p.feeRateBps??defaultFeeBps)));
   const units=Math.floor((rewardRoom-other)/place.rewardSats);
   if(units<1)bad('The available budget cannot cover one placement at its agreed reward after fees.');
   place.qty=units;
   place.instructions=append(place.instructions,(l==='es'?'Usa el cartel suministrado y aprobado por la organización.':'Use the organizer’s supplied, approved poster.'));
   if(s.spanish||s.english)place.instructions=append(place.instructions,l==='es'?(s.spanish?'Usa la versión en español.':'Usa la versión en inglés.'):(s.spanish?'Use the Spanish version.':'Use the English version.'));
 }
 const count=quantity(w);if(place&&count!==undefined){if(count<(place.committed||0))bad('The requested quantity is below the number already reserved.');place.qty=count;}
 const r=rate(w);
 if(r!==undefined){
   if(!r)bad('A worker reward must be positive.');
   const target=p.tasks.filter(t=>wanted.includes(t.id) && (wanted.length===1||t.id==='place'));
   if(target.length!==1)bad('Name one task for the per-completion reward.');
   if(target[0].committed || r<Math.max(target[0].agreedRewardSats||0,plan.approved?target[0].rewardSats:0))bad('The agreed reward is protected. Reduce the number of uncommitted completions instead.');
   target[0].rewardSats=r;
 }
 const add=/\b(add|include|anade|agrega|incluye)\b/.test(w),remove=/\b(remove|drop|omit|skip|quita|elimina|omite)\b/.test(w);
 if(add || remove){
   let ids=s.translate?['translation']:s.calendar?['calendar']:s.directory?['listings']:s.event?['venue']:s.poster?['design','place']:[];
   if(/\b(copy|introduction|introduccion|redaccion)\b/.test(w))ids=['copy'];
   if(/\b(design|diseno|artwork)\b/.test(w))ids=['design'];
   if(/\b(placement[s]?|colocaciones)\b/.test(w))ids=['place'];
   if(remove&&ids.length){if(p.tasks.some(t=>ids.includes(t.id)&&t.committed))bad('Reserved work cannot be removed.');
     if(p.tasks.some(t=>!ids.includes(t.id)&&t.deps.some(x=>ids.includes(x))))bad('That task supplies a prerequisite. Keep it or remove its dependent work first.');
     p.tasks=p.tasks.filter(t=>!ids.includes(t.id));if(!p.tasks.length)bad('Keep at least one task.');
   } else if(add) for(const id of ids)if(!p.tasks.some(t=>t.id===id)){
     const t=await taskRow(env,g,id,l,s);if(!t)bad('No reviewed source supports that task.');
     if(t.deps.some(d=>!p.tasks.some(a=>a.id===d)))bad('Add the design prerequisite first.');p.tasks.push(t);
   }
 }
 applyPreferences(p,s,l);
 if((s.proofread||s.access)&&p.tasks.some(t=>!t.committed)){
   const target=p.tasks.find(t=>!t.committed&&wanted.includes(t.id))||p.tasks.find(t=>!t.committed&&['design','copy','translation'].includes(t.id));
   if(target)target.instructions=append(target.instructions,(s.access?bi('Check legibility at the intended reading size.','Comprueba la legibilidad al tamaño de lectura previsto.'):bi('Check spelling and simplify any unclear wording before submission.','Comprueba la ortografía y simplifica toda frase poco clara antes de entregar.'))[l]);
 }
 // Local refinement only touches tasks named by the edit. A budget-only change leaves copy alone.
 const refine=(s.proofread||s.access||s.existing||allocate||add||s.translate)?p.tasks.filter(t=>!t.committed&&(wanted.includes(t.id)||(!wanted.length&&['copy','design','translation'].includes(t.id)))):[];
 if(JSON.stringify(p)===JSON.stringify(plan)){
   // Requests already satisfied must not fall through to an unrelated text rewrite.
   if(f.budgetSats!==undefined||f.requestedUsd!==undefined||d||r!==undefined||count!==undefined||s.privateProof||s.textOnly) return {plan:p,provider:'reviewed-templates (requested terms already in place)'};
   if(/\b(budget|presupuesto|funding|financiacion|reward|recompensa|deadline|fecha limite)\b/.test(w))
     return {plan:p,provider:'reviewed-templates (review the amount or deadline directly)'};
   if(await inferEdit(env,p,g,instruction,hosted,owner))return {plan:p,provider:hosted?'cloudflare-revision':'local-ollama-revision'};
   return {plan:p,provider:'reviewed-templates (revision not interpreted; edit a task directly)'};
 }
 return {plan:p,provider:await adapt(env,p,refine,s,'revise',hosted&&shareTopics(instruction)&&shareTopics(p.goal),owner)};
}
