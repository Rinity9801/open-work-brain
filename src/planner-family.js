// These worker briefs adapt reviewed notes from Camino hacia la Libertad.
// They work without access to anyone's case file. No step contacts a family,
// publishes a statement, or presumes that a local organization can take a case.
import {WLC_ID} from './planner-guides.js';

const plain=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const detention=/\b(?:imprison\w*|incarcerat\w*|detain\w*|detention|jailed|in (?:jail|prison|custody)|behind bars|prisoners?|arrest\w*|detenid[oa]s?|detencion|detuvieron|encarcel\w*|pres[oa]s?|prisioner[oa]s?|en (?:la )?(?:prision|carcel)|privad[oa]s? de (?:su |la )?libertad)\b/;
const family=/\b(?:famil\w*|loved ones?|relative[s]?|kin|mother|father|brother|sister|child|son|daughter|parent|spouse|husband|wife|partner|uncle|aunt|cousin|grand(?:mother|father|parent)|sibling|ser(?:es)? querid[oa]s?|madre|padre|mama|papa|herman[oa]s?|hij[oa]s?|espos[oa]|marido|mi mujer|conyuge|pareja|ti[oa]|prim[oa]|abuel[oa])\b/;
const politicalCase=/\b(?:(?:political|conscience) prisoners?|prisoner of conscience|(?:pres[oa]s?|prisioner[oa]s?|detenid[oa]s?) politic[oa]s?|(?:detencion|encarcelamiento) politic[oa])\b/;
export function isFamilyCase(goal){
 const s=plain(goal);
 return politicalCase.test(s)||(detention.test(s)&&family.test(s));
}

const deliverable=/\b(?:public resources?|official resources?|recursos (?:publicos|oficiales)|legal aid|asistencia legal|letters?|cartas?|petitions?|peticiones|press releases?|boletin|posters?|flyers?|afiches?|cartel(?:es)?|translat\w*|traduc\w*|directories|directory|directorio|calendar|calendario|schedule|cronograma|checklist|lista de verificacion|statements?|comunicado|testimoni\w*|videos?|website|sitio web|brochure|folleto)\b/;
const many=/\b(?:(?:five|5|multiple|several|varias?|varios?|cinco) (?:distinct |diferentes? )?(?:tasks?|jobs?|tareas?|trabajos?|acciones|steps?)|(?:list|lista|series|serie|conjunto|variety) (?:of |de )?(?:tasks?|jobs?|tareas?|trabajos?|acciones|steps?)|(?:what|que) (?:else |mas )?(?:can (?:we|i) do|podemos hacer|puedo hacer))\b/;
const broader=/\b(?:help|support|assist|organize support|ayud\w*|apoy\w*|acompan\w*|organizar apoyo|campaign plan|plan (?:de |una )?campana)\b/;
const limited=/\b(?:(?:only|just|solely|solamente|unicamente|solo) (?:want |need |quiero |necesito )?(?:to )?(?:design|create|make|print|put|post|place|translate|verify|review|check|disenar|crear|hacer|colocar|pegar|traducir|revisar|verificar|posters?|afiches?|cartel(?:es)?)|(?:only|just|solo|unicamente|solamente) (?:one|a|an|un|una) (?:job|task|poster|translation|letter|video|tarea|trabajo|afiche|cartel|traduccion|carta)|(?:one|single|una? sola?) (?:task|job|tarea|trabajo)|(?:poster|afiche|cartel|translation|traduccion)[ -]only)\b/;
const posterWord='(?:posters?|flyers?|afiches?|cartel(?:es)?)';
const noPoster=new RegExp("\\b(?:no|without|except|excluding|sin|excepto|evita(?:r)?|ningun|(?:do(?:es)? not|do(?:es)?n['’]t) (?:want|need)|no (?:quiero|queremos|necesito|necesitamos)|no need for)\\s+(?:(?:to )?(?:print(?:ing)?|post(?:ing)?|mak(?:e|ing)|plac(?:e|ing)|us(?:e|ing)|imprimir|hacer|pegar|colocar|usar)\\s+)?(?:(?:a|any|the|los|un|ningun) )?"+posterWord+"\\b");
export function wantsFamilyPosters(goal){const s=plain(goal);return new RegExp('\\b'+posterWord+'\\b').test(s)&&!noPoster.test(s)}
export function wantsFamilyPlan(goal){
 if(!isFamilyCase(goal))return false;
 const s=plain(goal);
 if(limited.test(s))return false;
 // Mentioning a poster as an example in a wider family brief is fine. A
 // request for a particular product ("translate a notice for my brother")
 // keeps its ordinary focused plan.
 const described=s.replace(noPoster,'');
 const focus=described.search(deliverable);
 if(focus<0)return true;
 if(many.test(described)||/\b(?:for example|such as|including|por ejemplo|incluyendo|entre ellas)\b/.test(described))return true;
 // "Help me translate a notice" still requests just that deliverable.
 if(/\b(?:help (?:me|us)(?: to)?|(?:ayudame|ayudanos|ayudarme|ayudarnos) a) (?:design|draft|make|create|write|print|place|post|translate|verify|check|preparar|disenar|hacer|crear|redactar|imprimir|colocar|pegar|traducir|verificar|revisar)\b/.test(described))return false;
 const wide=described.search(broader);
 return wide>=0&&wide<focus&&!/\b(?:by|through|mediante|con el fin de)\s+(?:making|designing|placing|printing|writing|translating|organizing|verifying|preparing|posting|putting|creating|un[oa]?|el|la)\b/.test(described);
}

const rows=[
 {id:'sharing-checklist',pages:[20],reward:750,
  en:['Make a checklist for permission to share','Create a blank checklist the family can use to decide which details, if any, may be shared and who can approve them. Leave every case field empty.','Return a blank checklist with space for permission, limits on use and a review date.'],
  es:['Preparar una lista de permisos para compartir información','Crea una plantilla en blanco para que la familia decida qué datos se pueden compartir, si los hay, y quién puede autorizarlo. Deja vacíos todos los campos del caso.','Entrega la plantilla en blanco con campos para el permiso, los límites de uso y la fecha de revisión.'],
  extra:[['Include a way to mark a detail as private.','Incluye una opción para marcar un dato como privado.'],['Include an option to revisit an earlier decision.','Incluye una opción para revisar una decisión anterior.']]},
 {id:'support-directory',pages:[46],reward:1250,
  en:['Check two public sources of family support','Use official public pages to find two organizations that describe support for affected families. Record what each offers and flag any eligibility or availability you cannot confirm.','Return two dated listings with official URLs and a short description. Omit personal contact details.'],
  es:['Verificar dos recursos públicos de apoyo a familias','Consulta páginas oficiales de dos organizaciones que describan servicios para familias afectadas. Anota qué ofrece cada una y señala los requisitos o la disponibilidad que no puedas confirmar.','Entrega dos fichas fechadas con sus enlaces oficiales y un resumen. Omite los datos personales de contacto.'],
  extra:[['Distinguish national from local services where the source does so.','Distingue los servicios nacionales de los locales cuando la fuente lo indique.'],['Mark any outdated information for the organizer to recheck.','Señala la información desactualizada para que la organización pueda revisarla.']]},
 {id:'statement-outline',pages:[55,56],reward:1000,
  en:['Draft a statement the family can adapt','Write a short statement template in plain language, with placeholders for an approved fact, the family’s request and a source. Leave it private for the family to edit.','Return an editable draft of up to 120 words using placeholders throughout. Do not include names or case details.'],
  es:['Redactar un modelo de comunicado para la familia','Redacta un modelo breve y claro. Deja espacios para un hecho autorizado, la petición de la familia y una fuente. Mantenlo en privado para que la familia pueda editarlo.','Entrega un borrador editable de hasta 120 palabras con campos en blanco. No incluyas nombres ni datos del caso.'],
  extra:[['Explain the request in one sentence.','Resume la petición en una oración.'],['Use everyday language someone new to the issue can follow.','Usa un lenguaje cotidiano que pueda entender alguien que desconozca el tema.']]},
 {id:'action-calendar',pages:[77,78],reward:1000,
  en:['Prepare a one-week action calendar','Draft a one-week calendar toward one proposed objective. For each action, give a suggested day and a way for the family to check that it is done.','Return a three-row schedule with the action, proposed day and completion check. Keep all dates provisional.'],
  es:['Preparar un calendario de acciones para una semana','Prepara un calendario de una semana para un objetivo propuesto. Indica el día sugerido y cómo puede la familia comprobar que cada acción se ha completado.','Entrega tres filas con la acción, el día propuesto y la forma de comprobarla. Deja las fechas pendientes de confirmación.'],
  extra:[['Mark which action should happen first.','Señala qué acción debería hacerse primero.'],['Include a time to review progress at the end of the week.','Reserva un momento para revisar los avances al final de la semana.']]},
 {id:'volunteer-roles',pages:[79],reward:750,
  en:['Write a handoff sheet for volunteer roles','Describe three roles for a small support team. For each, state what the volunteer prepares, who reviews it and what the next role receives. Use roles instead of names.','Return a three-row handoff sheet. Leave assignments blank and do not recruit or contact anyone.'],
  es:['Preparar una ficha de responsabilidades del voluntariado','Describe tres funciones de un pequeño equipo de apoyo. Indica qué prepara cada persona, quién lo revisa y qué recibe la siguiente. Usa funciones en lugar de nombres.','Entrega una ficha de tres filas. Deja los puestos sin asignar y no reclutes ni contactes a nadie.'],
  extra:[['Name one point where the organizer reviews the work.','Indica en qué momento revisa el trabajo la organización.'],['Give each role a clear completion check.','Indica cómo comprobar que cada función ha terminado su trabajo.']]},
];
export const familyExtras=new Map(rows.map(t=>[t.id,t.extra.map(([en,es])=>({en,es}))]));
export function familyTasks(guide,locale='en'){
 if(guide.id!==WLC_ID||!rows.every(t=>t.pages.every(n=>guide.sources.some(s=>s.page===n))))return [];
 return rows.map(t=>{
  const [title,instructions,proof]=t[locale==='es'?'es':'en'];
  return {id:t.id,title,instructions,proof,rewardSats:t.reward,qty:1,deps:[],assetIds:[],sourcePages:[...t.pages],needsConfirmation:false,requiresAsset:false};
 });
}
