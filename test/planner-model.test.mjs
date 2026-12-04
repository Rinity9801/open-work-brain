import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {listGuides,getGuide,relevantPages,WLC_ID,SAMPLE_ID} from '../src/planner-guides.js';
import {generatePlan,proposePlan} from '../src/planner-model.js';
import {normalizePlan,approvePlan,economics,stageStatus} from '../src/planner-engine.js';
const owner='fixture-organizer', env={PLANNER_PRIVATE_GUIDES:'1'}, ctx={guideId:WLC_ID,locale:'en',goal:'Prepare three public poster placements'};
const make=(cfg=ctx)=>generatePlan(env,cfg,owner);
function d1(){
 const raw=new DatabaseSync(':memory:');raw.exec(readFileSync(new URL('../migrations/0037.sql',import.meta.url),'utf8'));
 const prepare=(sql,values=[])=>({bind:(...args)=>prepare(sql,args),all:async()=>({results:raw.prepare(sql).all(...values)})});
 return {raw,prepare};
}
const root=fileURLToPath(new URL('../',import.meta.url));
const realFetch=globalThis.fetch;
test('private guide, library and versions require an authorized organizer',async()=>{
 await assert.rejects(listGuides(env,''),/Sign in/);
 assert.deepEqual((await listGuides({},owner)).map(g=>g.id),[SAMPLE_ID]);
 assert.equal((await listGuides(env,owner))[0].pages,116);
 await assert.rejects(getGuide({...env,PLANNER_GUIDE_OWNER:'other'},WLC_ID,owner),/unavailable/);
 await assert.rejects(generatePlan({},ctx,owner),/unavailable/);
 const g=await getGuide(env,WLC_ID,owner);
 assert.ok(g.sources.find(s=>s.page===78&&s.printed==='76'));
});
test('generic import stores a cleared sample in local SQL, indexes pages, and prints no source text',async()=>{
 const tmp=mkdtempSync(join(tmpdir(),'ow-guide-test-')),path=join(tmp,'sample.sql');
 try{
   const gen=spawnSync('python3',['ops/planner/import-guide.py','--sample','--output',path],{cwd:root,encoding:'utf8'});
   assert.equal(gen.status,0,gen.stderr);assert.equal(JSON.parse(gen.stdout).pages,5);assert.equal(statSync(path).mode&0o777,0o600);
   assert.ok(!gen.stdout.includes('short public brief'));
   const db=d1();db.raw.exec(readFileSync(path,'utf8'));db.raw.exec(readFileSync(path,'utf8'));
   const [sample]=await listGuides({DB:db},owner);assert.equal(sample.indexedPages,5);
   assert.equal(db.raw.prepare('SELECT count(*) AS n FROM planner_guide_pages').get().n,5);
   const r=await relevantPages({DB:db},sample,[1,2,3],['noticeboards']);
   assert.equal(r[0],3);assert.equal(r.includes(4),false);
   assert.equal(spawnSync('python3',['ops/planner/import-guide.py','--sample','--output',path],{cwd:root}).status,1);
   assert.equal(spawnSync('python3',['ops/planner/import-guide.py','--sample','--output',join(root,'public','should-never-exist.sql')],{cwd:root}).status,1);
 }finally{rmSync(tmp,{recursive:true,force:true})}
});
test('non-public custom imports are filtered by organizer and unsupported jobs never invent page citations',async()=>{
 const db=d1(),id='custom-test-abcdef1234-123456789abc',ref={page:1,printed:'i',en:'Use a schedule to plan dates.',es:'Usa un calendario.'};
 const m={id,owner,title:'Event checklist',sha256:'123456789abc',language:'en',pageCount:1,sources:[ref]};
 db.raw.prepare('insert into planner_guide_versions values (?,?)').run(id,JSON.stringify(m));
 assert.ok((await listGuides({...env,DB:db},owner)).some(g=>g.id===id));
 assert.ok(!(await listGuides({...env,DB:db},'second')).some(g=>g.id===id));
 const opt={...env,DB:db};
 await assert.rejects(generatePlan(opt,{guideId:id,goal:'Make a poster'},owner),/reviewed pages/);
 const r=await generatePlan(opt,{guideId:id,goal:'Prepare a calendar'},owner);assert.deepEqual(r.plan.tasks[0].sourcePages,[1]);
});
test('poster plan uses separate paid design and permission-gated placements, in the selected language',async()=>{
 const {plan,provider}=await make({...ctx,locale:'es',goal:'Diseñar un cartel y colocar 12 carteles por 14.000 sats antes del viernes.'});
 assert.equal(provider,'reviewed-templates');assert.equal(plan.budgetSats,14000);assert.equal(plan.deadline,'viernes');
 const [d,p]=plan.tasks;assert.equal(d.id,'design');assert.equal(p.id,'place');assert.equal(p.qty,12);assert.equal(p.needsConfirmation,true);
 assert.deepEqual(p.deps,['design']);assert.equal(p.requiresAsset,true);assert.match(d.title,/Diseñar/);assert.equal(plan.locale,'es');
 const allowed=new Set((await getGuide(env,WLC_ID,owner)).sources.map(s=>s.page));
 assert.ok(plan.tasks.every(t=>t.sourcePages.length&&t.sourcePages.every(p=>allowed.has(p))));
 const approved=approvePlan(normalizePlan(plan,{...plan,budgetSats:15000}));
 assert.equal(stageStatus(approved).find(x=>x.id==='place').state,'blocked');
});
test('requested text confirmations keep photos out of placement proof',async()=>{
 for(const goal of ['Design a poster. Use private text confirmations only.','Colocar un afiche. Solo una confirmación privada por escrito.']){
  const {plan}=await make({...ctx,goal,locale:'es'});
  assert.equal(plan.proofPrivacy,'private');
  assert.match(plan.tasks.find(t=>t.id==='place').proof,/No tomes ni subas fotos/);
 }
});
test('resource sheet, event logistics and translation produce different supported proposals',async()=>{
 const jobs=async(goal,id=WLC_ID)=>(await make({...ctx,guideId:id,goal})).plan.tasks.map(t=>t.id);
 assert.deepEqual(await jobs('Review two public resource listings'),['listings','copy','calendar']);
 assert.deepEqual(await jobs('Prepare an event venue schedule',SAMPLE_ID),['venue','calendar']);
 assert.deepEqual(await jobs('Translate a public notice to Spanish.'),['copy','translation']);
});
test('USD stays explicitly unconverted and never creates a fabricated sat rate',async()=>{
 const {plan}=await make({...ctx,goal:'Organize a noticeboard with a budget of $50.25.'});
 assert.equal(plan.requestedUsd,'50.25');assert.equal(plan.budgetSats,null);assert.match(plan.fundingNote,/unconverted/);
 const trusted=normalizePlan(plan,plan);assert.equal(economics(trusted).needsConversion,true);assert.throws(()=>approvePlan(trusted),/sats/);
});
test('one edit handles furnished Spanish artwork, deadline, all-in cap and private photo proof without authorizing work',async()=>{
 const {plan}=await make();const before=structuredClone(plan);
 plan.assets=[{id:'restricted',name:'Never distribute',kind:'note',approved:false,visibility:'private'}];
 const z=await proposePlan(env,plan,'We already have the Spanish poster. We have 12,000 sats for placements by Friday. Keep worker photos private.',owner);
 assert.equal(z.plan.budgetSats,12000);assert.equal(z.plan.deadline,'Friday');assert.equal(z.plan.proofPrivacy,'private');
 assert.deepEqual(z.plan.tasks.map(x=>x.id),['place']);assert.equal(z.plan.tasks[0].qty,12);assert.equal(z.plan.tasks[0].rewardSats,1000);assert.match(z.plan.tasks[0].instructions,/Spanish/);assert.match(z.plan.tasks[0].proof,/privately/);
 assert.deepEqual(plan.tasks,before.tasks);assert.deepEqual(z.plan.assets,plan.assets);
 assert.deepEqual(z.plan.tasks[0].assetIds,[]);assert.equal(z.plan.tasks[0].needsConfirmation,true);assert.equal(z.plan.tasks[0].requiresAsset,true);assert.ok(!z.plan.approved);
});
test('privacy-safe text-only edit replaces photo instructions, locale amount formatting and uncertain dates stay private',async()=>{
 const {plan}=await make({...ctx,locale:'es',goal:'Colocar carteles con diseño'});
 const {plan:p}=await proposePlan(env,plan,'Limita el total a 12.000 sats para el viernes; solo texto, sin fotos.',owner);
 assert.equal(p.budgetSats,12000);assert.equal(p.deadline,'viernes');assert.match(p.tasks[1].proof,/No tomes ni subas fotos/);
 const z=await proposePlan(env,p,'by Friday before meeting personal.contact@example.org in a private home',owner);
 assert.equal(z.plan.deadline,'Friday');assert.ok(!JSON.stringify(z.plan).includes('contact@example'));
});
test('natural edits change quantity or unit reward individually and never discount committed work',async()=>{
 const {plan}=await make();plan.budgetSats=18000;
 const {plan:a}=await proposePlan(env,plan,'Reduce placements to 2.',owner);assert.equal(a.tasks[1].qty,2);
 const {plan:b}=await proposePlan(env,a,'Pay 1,500 sats per placement.',owner);assert.equal(b.tasks[1].rewardSats,1500);assert.equal(b.budgetSats,18000);
 const funded=approvePlan(normalizePlan(b,b));await assert.rejects(proposePlan(env,funded,'Pay 500 sats per placement.',owner),/protected/);
 const reserved=structuredClone(funded);reserved.tasks[1].committed=2;
 await assert.rejects(proposePlan(env,reserved,'Reduce placements to 1.',owner),/reserved/);
 const currency=await proposePlan(env,plan,'Use $14 as the budget.',owner);assert.equal(currency.plan.budgetSats,null);assert.equal(currency.plan.requestedUsd,'14');
});
test('task additions and removals check source and prerequisite, never guessing interpretation',async()=>{
 const {plan}=await make();
 assert.deepEqual((await proposePlan(env,plan,'Add a calendar.',owner)).plan.tasks.map(t=>t.id),['design','place','calendar']);
 await assert.rejects(proposePlan(env,plan,'Remove the design.',owner),/prerequisite/);
 const {plan:same}=await proposePlan(env,plan,'hoist a purple zeppelin',owner);assert.deepEqual(same,plan);
});
test('opt-in model has one loopback destination and only reviewed choices, never user text, files, or unsupported citations',async(t)=>{
 const calls=[];t.after(()=>{globalThis.fetch=realFetch;});
 globalThis.fetch=async(url,init)=>{calls.push([url,init]);return Response.json({message:{content:JSON.stringify({choices:[{id:'design',variant:2}]})}})};
 const opt={...env,PLANNER_LOCAL:'1',PLANNER_LOCAL_MODEL:'1',PLANNER_MODEL_URL:'https://wrong.example'};
 const {plan,provider}=await generatePlan(opt,{...ctx,goal:'Prepare a poster. Private note: Violet secret@example.org.'},owner);
 assert.equal(provider,'local-ollama');assert.match(plan.tasks[0].instructions,/margins/);
 plan.assets=[{id:'sensitive-filename',name:'Unreleased financial record',kind:'file'}];
 const {provider:p}=await proposePlan(opt,plan,'We already have a poster. Private detail P4SSWORD.',owner);
 assert.equal(p,'local-ollama');assert.equal(calls.length,2);
 for(const [url,init] of calls){assert.equal(url,'http://127.0.0.1:11434/api/chat');assert.equal(init.redirect,'manual');
 assert.doesNotMatch(init.body,/Violet|secret@|P4SSWORD|Unreleased|sensitive-filename|fixture-organizer|world liberty/i);}
});
test('invalid model IDs, extra fields, malformed or oversized replies fail closed and preserve reviewed funding and references',async(t)=>{
 t.after(()=>{globalThis.fetch=realFetch;});
 const opt={...env,PLANNER_LOCAL:'1',PLANNER_LOCAL_MODEL:'1'},original=await make();
 for(const content of ['invalid','x'.repeat(30000),JSON.stringify({choices:[{id:'alien',variant:1}]}),
    JSON.stringify({choices:[{id:'design',variant:2,sourcePages:[10000]}]}),JSON.stringify({choices:[],budgetSats:999999})]){
   globalThis.fetch=async()=>Response.json({message:{content}});
   const z=await generatePlan(opt,ctx,owner);assert.match(z.provider,/invalid response/);assert.deepEqual(z.plan,original.plan);
 }
});
test('disabled inference never attempts Cloudflare or remote AI and normal editing is functional offline',async(t)=>{
 t.after(()=>{globalThis.fetch=realFetch;});let n=0;globalThis.fetch=async()=>{n++;throw Error()};
 const z=await generatePlan({...env,AI:{run:()=>{n++;throw Error()}},PLANNER_LOCAL_MODEL:'1'},ctx,owner);
 await proposePlan({}, {...z.plan,guideId:SAMPLE_ID},'Limit the plan to 4,000 sats.',owner);
 assert.equal(n,0);
});
test('custom local drafts use the organizer goal and reviewed summaries, validate provenance and dependencies and protect source text',async(t)=>{
 t.after(()=>{globalThis.fetch=realFetch;});const sent=[];
 globalThis.fetch=async(url,init)=>{sent.push(JSON.parse(init.body));return Response.json({message:{content:JSON.stringify({tasks:[
 {title:'Survey step-free entrances',steps:'Check public entrances for available ramps and aisle clearance.',deliverable:'Return an entrance-by-entrance checklist.',page:4,after:0},
 {title:'Summarize wheelchair access',steps:'Summarize the verified entrance measurements in a short public note.',deliverable:'A dated wheelchair access summary.',page:1,after:1}]})}})};
 const z=await generatePlan({PLANNER_LOCAL:'1',PLANNER_LOCAL_MODEL:'1'},{guideId:SAMPLE_ID,goal:'Inventory wheelchair access for a public event.',budgetSats:5000},owner);
 assert.equal(z.provider,'local-ollama-draft');assert.match(z.plan.tasks[0].title,/step-free/);assert.deepEqual(z.plan.tasks[1].deps,['work-1']);
 assert.equal(z.plan.budgetSats,5000);assert.equal(z.plan.tasks[1].rewardSats,1500);assert.equal(z.plan.tasks[0].needsConfirmation,true);
 assert.match(sent[0].messages[1].content,/wheelchair access/);assert.doesNotMatch(sent[0].messages[1].content,/fixture-organizer|5000|Camino hacia/);
 globalThis.fetch=async()=>Response.json({message:{content:JSON.stringify({tasks:[{title:'Invalid fake',steps:'Missing page number.',deliverable:'Something made up.',page:80,after:1}]})}});
 const badDraft=await generatePlan({PLANNER_LOCAL:'1',PLANNER_LOCAL_MODEL:'1'},{guideId:SAMPLE_ID,goal:'Inventory wheelchair access for a public event.'},owner);
 assert.match(badDraft.provider,/reviewed-templates/);assert.ok(badDraft.plan.tasks.every(t=>!t.title.includes('fake')));
});
test('free-form model edit applies a bounded public sentence only to the selected row; separate private inputs never enter the prompt',async(t)=>{
 t.after(()=>{globalThis.fetch=realFetch;});const env={PLANNER_LOCAL:'1',PLANNER_LOCAL_MODEL:'1'};
 const {plan}=await make({guideId:SAMPLE_ID,goal:'Inventory wheelchair access for a public event.',locale:'en'});
 plan.assets=[{id:'PII-notes',name:'Private member list',kind:'note',note:'never let this leave',visibility:'private'}];
 plan.fundingNote='private bank note';plan.budgetSats=27000;
 const before=structuredClone(plan);let prompt;
 globalThis.fetch=async(url,init)=>{prompt=JSON.parse(init.body).messages[1].content;return Response.json({message:{content:JSON.stringify({change:true,id:'venue',field:'instructions',text:'Measure the narrowest doorway in centimetres and record its clear width.'})}})};
 const z=await proposePlan(env,plan,'For the first task, record the narrowest doorway in centimetres.',owner);
 assert.equal(z.provider,'local-ollama-revision');assert.match(z.plan.tasks[0].instructions,/narrowest doorway/);assert.deepEqual(z.plan.tasks[1],plan.tasks[1]);
 assert.equal(z.plan.tasks[0].rewardSats,plan.tasks[0].rewardSats);assert.deepEqual(before,plan);assert.equal(z.plan.budgetSats,27000);
 assert.match(prompt,/narrowest doorway/);assert.doesNotMatch(prompt,/PII-notes|Private member list|never let this leave|private bank note|27000/);
});
test('local model cannot add unsupported pages, alter scope or touch committed work through a language edit',async(t)=>{
 t.after(()=>{globalThis.fetch=realFetch;});const {plan}=await make({guideId:SAMPLE_ID,goal:'Check two listings',locale:'en'});
 const env={PLANNER_LOCAL:'1',PLANNER_LOCAL_MODEL:'1'};plan.tasks[0].committed=1;
 for(const ch of [{change:true,id:'listings',field:'instructions',text:'Replace agreed work with this new term.'},
   {change:true,id:'copy',field:'rewardSats',text:'100'}, {change:true,id:'copy',field:'proof',text:'Send records to private@example.org.'}]){
  globalThis.fetch=async()=>Response.json({message:{content:JSON.stringify(ch)}});
  const z=await proposePlan(env,plan,'Record doorway widths in centimetres.',owner);assert.deepEqual(z.plan,plan);assert.match(z.provider,/not interpreted/);
 }
 let sent=0;globalThis.fetch=async()=>{sent++;throw Error()};
 await proposePlan(env,plan,'Here is a private note with https://example.org. Modify the checklist.',owner);assert.equal(sent,0);
});
test('an already satisfied numeric or deadline request triggers no model and cannot rename a task',async(t)=>{
 t.after(()=>{globalThis.fetch=realFetch;});let calls=0;globalThis.fetch=async()=>{calls++;throw Error()};
 const opt={...env,PLANNER_LOCAL:'1',PLANNER_LOCAL_MODEL:'1'};
 const {plan}=await make({...ctx,locale:'es'});plan.deadline='Friday';
 for(const req of ['Limita a 3 colocaciones.','Change the deadline to Friday.']){
   const out=await proposePlan(opt,plan,req,owner);assert.deepEqual(out.plan,plan);
 }
 assert.equal(calls,0);
});
test('moving the design line preserves rates, floor quantities and fee reserve without releasing unapproved artwork',async()=>{
 const {plan}=await make();plan.budgetSats=9000;plan.feeReserveSats=200;
 const z=await proposePlan(env,plan,'We have artwork. Move the design budget to placements.',owner);
 assert.deepEqual(z.plan.tasks.map(t=>t.id),['place']);assert.equal(z.plan.tasks[0].qty,5);
 assert.equal(z.plan.tasks[0].rewardSats,1000);assert.equal(z.plan.feeReserveSats,200);assert.equal(z.plan.tasks[0].requiresAsset,true);
 assert.deepEqual(z.plan.tasks[0].assetIds,[]);assert.equal(z.plan.tasks[0].needsConfirmation,true);
 const es=await proposePlan(env,plan,'Cambia la fecha límite al viernes.',owner);assert.equal(es.plan.deadline,'viernes');
});
test('custom drafts discard unrequested printing work from the guide, and neutral model failures have no side effects',async(t)=>{
 t.after(()=>{globalThis.fetch=realFetch;});
 const run=()=>generatePlan({PLANNER_LOCAL:'1',PLANNER_LOCAL_MODEL:'1'},{guideId:SAMPLE_ID,goal:'Inventory wheelchair access to public events.'},owner);
 const result={tasks:[{title:'Check step-free routes',steps:'Check public entrances and note the width of accessible aisles.',deliverable:'A dated entrance checklist with unknowns marked.',page:4,after:0},
 {title:'Print an accessible poster',steps:'Print posters and distribute them in the venue.',deliverable:'A poster ready to place on a noticeboard.',page:3,after:0}]};
 globalThis.fetch=async()=>Response.json({message:{content:JSON.stringify(result)}});assert.equal((await run()).plan.tasks.length,1);
 let calls=0;globalThis.fetch=async(url,init)=>{calls++;assert.equal(init.redirect,'manual');return new Response(null,{status:307,headers:{location:'https://not-the-operator.example'}})};
 const z=await run();assert.match(z.provider,/reviewed-templates/);assert.equal(calls,1);assert.equal(z.plan.approved,undefined);
});
test('worker instructions preserve an explicit public area and leave private addresses and language choices alone',async()=>{
 for(const [goal,expected] of [['Design and place posters in Bogotá, Colombia.','Bogotá, Colombia'],
   ['Colocar carteles en Caracas.','Caracas'],['Prepare posters in Valparaíso by Friday.','Valparaíso'],['Prepare posters in Santa Cruz, Bolivia.','Santa Cruz, Bolivia']]){
   const z=await make({...ctx,goal});assert.ok(z.plan.tasks.every(t=>t.instructions.includes(expected)));assert.equal(z.plan.tasks[1].needsConfirmation,true);
 }
 const explicit=await make({...ctx,region:'Oaxaca de Juárez, México'});assert.match(explicit.plan.tasks[1].instructions,/Oaxaca de Juárez, México/);
 const no=await make({...ctx,goal:'Prepare posters in Spanish.'});assert.ok(no.plan.tasks.every(t=>!t.instructions.includes('requested area')));
 const secret=await make({...ctx,goal:'Make a poster. Private address: 224 Example Street, New York.'});assert.ok(secret.plan.tasks.every(t=>!t.instructions.includes('Example Street')));
 const patient=await make({...ctx,goal:'Design a poster. Patients are in San José at private clinics.'});assert.ok(patient.plan.tasks.every(t=>!t.instructions.includes('San José')));
 await assert.rejects(make({...ctx,region:'224 Example Street'}),/public city/);
});
