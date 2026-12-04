import {shelfEditions} from './planner-editions.js';
// Only original adaptations and catalogue metadata belong in this module.
// The copyrighted source stays on the operator's machine. Page numbers are PDF indices.
export const WLC_ID = 'wlc-2023-es';
export const SAMPLE_ID = 'community-2026-en';
const ref = (page, printed, en, es) => ({page, printed: String(printed), en, es});
const wlc = {
  id: WLC_ID, version: '2023-es-c35d3fac', language: 'es',
  title: 'Camino hacia la libertad', author: 'World Liberty Congress', pages: 116,
  rights: 'Private reference only. No redistribution.', private: true,
  description:{en:'Campaign communication, public resources and organizing. Private reference, 116 PDF pages.',es:'Comunicación, recursos públicos y organización de campañas. Referencia privada de 116 páginas.'},
  sources: [
    ref(20,18,'Confirm permission before sharing a case detail. Keep the identifying record separate from campaign copy.','Confirma el permiso antes de compartir un dato del caso. Separa el registro identificativo del texto de campaña.'),
    ref(29,27,'Decide what can be done with the people, time and resources available.','Decide qué se puede hacer con las personas, el tiempo y los recursos disponibles.'),
    ref(46,44,'List possible sources of public support. An entry in a directory does not confirm participation.','Identifica posibles fuentes de apoyo público. Una ficha en un directorio no confirma la participación.'),
    ref(55,53,'Choose details that the campaign has permission to use and that help readers understand its message.','Elige datos que la campaña tenga permiso para usar y que ayuden a entender el mensaje.'),
    ref(56,54,'Use understandable language and make the purpose clear to someone new to the issue.','Usa un lenguaje comprensible y explica el propósito a quien desconozca el tema.'),
    ref(61,59,'Check how a proposed image represents the subject before selecting it.','Comprueba cómo una imagen representa a la persona antes de elegirla.'),
    ref(62,60,'Consider an illustration when an appropriate photograph is unavailable.','Considera una ilustración si no hay una fotografía adecuada.'),
    ref(66,64,'Choose a communications channel suited to the message and its intended readers.','Escoge un canal de comunicación adecuado para el mensaje y sus lectores.'),
    ref(77,75,'Define one observable campaign objective and identify who can help carry it out.','Define un objetivo de campaña observable e identifica quién podría contribuir.'),
    ref(78,76,'Put proposed activities on a schedule and match them to available resources.','Organiza las actividades propuestas en un calendario según los recursos disponibles.'),
    ref(79,77,'Assign practical responsibilities and consider what participants will need.','Asigna responsabilidades concretas y considera qué necesitarán los participantes.'),
    ref(80,78,'Consider a public activity that supporters can carry out. The organizer chooses the format.','Considera una actividad pública que puedan realizar las personas que apoyan la campaña. La organización elige el formato.'),
  ],
};
const sample = {
  id: SAMPLE_ID, version:'1.0-2026-12', language:'en', title:'Community noticeboard handbook',
  author:'OpenWork', description:{en:'A five-page sample about designing, placing and checking public notices.',es:'Guía de ejemplo de cinco páginas para diseñar, colocar y revisar avisos públicos.'}, pages:5, private:false, rights:'Original OpenWork sample, MIT.',
  sources:[
    ref(1,1,'Start with one deliverable and a short public brief. Leave personal records out of the worker copy.','Define una entrega y un encargo público breve. Omite los expedientes personales del texto para trabajadores.'),
    ref(2,2,'Draft one legible sign using approved text. Test the headline and print contrast before distributing it.','Diseña un cartel legible con texto aprobado. Revisa el título y el contraste antes de distribuirlo.'),
    ref(3,3,'Use only approved noticeboards. Ask permission for the spot and verify each placement without recording bystanders.','Usa tableros autorizados. Comprueba el permiso de cada lugar y registra las colocaciones sin identificar a nadie.'),
    ref(4,4,'Check a public resource against its official listing. Date the check and mark details that are still unknown.','Comprueba un recurso en su página oficial. Anota la fecha y señala los datos pendientes.'),
    ref(5,5,'Prepare a short schedule with an owner for each action. Compare estimated rewards with the available budget.','Prepara un calendario breve con una persona responsable por acción. Compara las recompensas con el presupuesto disponible.'),
  ],
};

function ownerId(owner) {
  const id=typeof owner==='string'?owner:owner?.id;
  if(typeof id!=='string'||!id.trim()) throw Object.assign(new Error('Sign in to open the guide library.'),{status:403});
  return id;
}
function privateAllowed(env, id) {
  return env?.PLANNER_PRIVATE_GUIDES==='1' && (!env.PLANNER_GUIDE_OWNER||env.PLANNER_GUIDE_OWNER===id);
}
// Exact publisher editions, independent of the organizer’s interface language.
const publisherCovers=new Map([[WLC_ID,'camino-es.jpg'],['wlc-after-liberation-en','after-en.jpg']]);
export const publisherCoverFile=id=>publisherCovers.get(id);
// The hosted shelf shows only the two PPST handbooks. Other catalogue guides stay
// readable (shelf:false), so campaigns already planned with them still open.
const ppstShelf=new Set([WLC_ID,'wlc-after-liberation-en']);
function publicGuide(g, metadata=null, hostedCovers=false) {
  const file=publisherCoverFile(g.id);
  return {...g, ...(file?{publisherCoverSource:'https://www.ppst.app/recursos/'+file}:{}),
    coverUrl:(metadata?.hasCover||(file&&hostedCovers))?'/api/planner/guides/'+g.id+'/cover':null,sources:g.sources.map(x=>({...x})), indexedPages:metadata?.pageCount||0,
    indexStatus:metadata?'indexed':'reviewed-adaptations', canGenerate:g.sources.length>0};
}
const validCustom = (m, row, owner) => m.owner === owner && /^custom-[a-z0-9-]+-[0-9a-f]{12}$/.test(row.guide_id)
  && m.id===row.guide_id && typeof m.title==='string' && typeof m.sha256==='string' && Array.isArray(m.sources);
export async function listGuides(env={}, owner){
  const id=ownerId(owner);
  // The hosted shelf uses original notes. A private import on the same database
  // must never change a hosted book's cover, search index or available pages.
  if(env.PLANNER_GUIDE_CATALOG==='1' && env.PLANNER_LOCAL!=='1'){
    const primary={...wlc, description:{en:'Campaign planning and public communication, with page references to the Spanish handbook.',es:'Planificación y comunicación de campañas, con referencias a la edición en español.'}};
    return [primary,...shelfEditions,sample].map(g=>publicGuide({
      ...g, private:false, version:g.version||g.sha256.slice(0,12),
      rights:g.id===SAMPLE_ID?sample.rights:'Original OpenWork notes with references to the publisher’s edition.',
      ...(ppstShelf.has(g.id)?{}:{shelf:false})
    },null,env.PLANNER_PPST_COVERS==='1'&&!!env.IMPRESSION_VIDEOS));
  }
  const allow=privateAllowed(env,id);
  let metadata=[];
  if(env.DB) {
    const r=await env.DB.prepare("SELECT guide_id,json_remove(metadata,'$.coverJpeg') AS body,json_type(metadata,'$.coverJpeg')='text' AS hasCover FROM planner_guide_versions WHERE (guide_id IN (?1,?2) OR json_extract(metadata,'$.owner')=?3 OR guide_id IN (SELECT value FROM json_each(?4))) ORDER BY guide_id LIMIT 64").bind(WLC_ID,SAMPLE_ID,id,JSON.stringify(shelfEditions.map(e=>e.id))).all();
    metadata=(r.results??[]).map(row=>{try{return [row,{...JSON.parse(row.body),hasCover:!!row.hasCover}]}catch{return [row,{}]}});
  }
  const editions=shelfEditions.filter(e=>allow&&metadata.some(([r,m])=>r.guide_id===e.id&&m.sha256===e.sha256&&m.pageCount===e.pages)).map(e=>({...e,private:true,version:e.sha256.slice(0,12),rights:'Private reference only. No redistribution.'}));
  const guides=[wlc,...editions,sample].filter(g=>!g.private||allow).map(g=>publicGuide(g,metadata.find(([r])=>r.guide_id===g.id)?.[1]));
  if(allow) for(const [r,m] of metadata){
    if(validCustom(m,r,id)) guides.push(publicGuide({id:m.id,title:m.title,author:m.author,language:m.language,version:m.sha256.slice(0,12),
      pages:m.pageCount,private:true,rights:'Private organizer import.',sources:m.sources},m));
  }
  return guides;
}
export async function getGuide(env,guideId,owner){
  const g=(await listGuides(env,owner)).find(g=>g.id===guideId);
  if(!g) throw Object.assign(new Error('This guide is unavailable to this organizer.'),{status:404});
  return g;
}
// Rank only verified citation pages. The SQL returns a number and a page index.
// Raw passage text never crosses this function's boundary or enters an AI prompt.
export async function relevantPages(env,g,allowed,words=[]){
  const eligible=allowed.filter(p=>g.sources.some(s=>s.page===p));
  if(!env.DB||!g.indexedPages||eligible.length<2||!words.length) return eligible;
  const r=await env.DB.prepare(`SELECT page,(SELECT count(*) FROM json_each(?3) AS w WHERE instr(lower(body),w.value)>0) AS hits
    FROM planner_guide_pages WHERE guide_id=?1 AND page IN (SELECT value FROM json_each(?2)) ORDER BY hits DESC, page`)
    .bind(g.id,JSON.stringify(eligible),JSON.stringify(words.slice(0,8))).all();
  const found=(r.results||[]).map(x=>x.page).filter(p=>eligible.includes(p));
  return [...new Set([...found,...eligible])];
}
