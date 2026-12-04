import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {generatePlan,proposePlan} from '../src/planner-model.js'
import {SAMPLE_ID} from '../src/planner-guides.js'

const owner='synthetic-account',opt={hosted:true}
const goal={guideId:SAMPLE_ID,goal:'Inventory wheelchair access at community workshops. Drafted by Violet Quinz of Meadowburg with 27000 sats.',locale:'en'}
const task={title:'Check wheelchair entrances',steps:'Check each public entrance for ramps and accessible routes.',deliverable:'A dated table of wheelchair access and unverified entrances.',page:4,after:0}
const result=v=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(v)}}]})
function fixture(run=()=>result({tasks:[task]})){
 const raw=new DatabaseSync(':memory:')
 raw.exec(readFileSync(new URL('../migrations/0042.sql',import.meta.url),'utf8'))
 return {raw,env:{PLANNER_GUIDE_CATALOG:'1',AI:{run},DB:{prepare(sql){return {bind(...args){return {async first(){return raw.prepare(sql).get(...args)}}}}}}}}
}

test('hosted novel draft uses known task concepts and approved notes, preserves fixed rates, and cannot expose organizer text or budgets',async()=>{
 let sent,n=0
 const {env}=fixture((id,p,options)=>{
  n++;assert.equal(id,'@cf/qwen/qwen3.8-27b');assert.ok(options.signal instanceof AbortSignal)
  assert.equal(p.reasoning_effort,'low');assert.ok(p.max_completion_tokens<=1100)
  assert.equal(p.response_format.type,'json_schema');assert.equal(p.tools,undefined)
  sent=p.messages[1].content;return result({tasks:[task]})
 })
 const {provider,plan}=await generatePlan(env,goal,owner,opt)
 assert.equal(n,1);assert.equal(provider,'cloudflare-draft');assert.match(plan.tasks[0].title,/wheelchair/)
 assert.equal(plan.budgetSats,27000);assert.equal(plan.tasks[0].rewardSats,1500)
 assert.equal(plan.tasks[0].needsConfirmation,true);assert.deepEqual(plan.tasks[0].sourcePages,[4]);assert.equal(plan.approved,undefined)
 const projected=JSON.parse(sent);assert.ok(projected.goal.subjects.includes('wheelchair access'));assert.ok(projected.guide.length)
 assert.doesNotMatch(sent,/Violet|Quinz|Meadowburg|synthetic-account|27000|Drafted by/)
})

test('shared binding receives no request for implicit consent, templates-only, local mode, private case, or an unknown topic',async()=>{
 let n=0;const {env,raw}=fixture(()=>{n++;throw Error()})
 for(const [opts,input,changes] of [[{},goal,{}],[{hosted:'true'},goal,{}],[opt,goal,{PLANNER_LOCAL:'1',DB:null}],
  [opt,{...goal,goal:'Inventory wheelchair access for patient Example in the private case file.'},{}],
  [opt,{...goal,goal:'Review the clinical file; prepare an event map.'},{}],
  [opt,{...goal,goal:'Prepare ExamplePersona@example.invalid for an event'},{}],
  [opt,{...goal,goal:'Assess the fictional zerpaloop'},{}]]){
  const z=await generatePlan({...env,...changes},input,owner,opts)
  assert.match(z.provider,/reviewed-templates/)
 }
 assert.equal(n,0);assert.equal(raw.prepare('SELECT COUNT(*) n FROM planner_ai_usage').get().n,0)
})

test('hosted free-form edit receives aliases and public topics only, preserves other rows and protected terms',async()=>{
 const calls=[],{env}=fixture((_,p)=>{
  calls.push(p.messages[1].content)
  return {response:{change:true,id:'row-1',field:'instructions',text:'Measure the narrowest doorway in centimetres and record its clear width.'}}
 })
 const {plan}=await generatePlan(env,{...goal,goal:'Inventory wheelchair access at events.'},owner)
 plan.tasks[0].id='X-Yellow-99';plan.tasks[0].title='Venue check for Violet Quinz'
 plan.tasks[0].instructions='Prepared by ZZZ Name.';plan.tasks[0].proof='Synthetic proof file.'
 plan.assets=[{id:'evidence-filename',name:'secret-attachment.bin',note:'person marker',kind:'note'}]
 plan.fundingNote='Violet customer reference';plan.budgetSats=50099
 const edit='For the first task, measure the narrowest doorway in centimetres for Meadowburg.'
 const {provider,plan:updated}=await proposePlan(env,plan,edit,owner,opt)
 assert.equal(provider,'cloudflare-revision');assert.equal(calls.length,1)
 assert.match(calls[0],/row-1/);assert.match(calls[0],/centimetres/)
 assert.doesNotMatch(calls[0],/Meadowburg|X-Yellow|Violet|Quinz|Prepared by|Synthetic proof file|evidence-filename|attachment\.bin|person marker|customer reference|50099|synthetic-account/)
 assert.deepEqual(updated.tasks[1],plan.tasks[1]);assert.equal(updated.budgetSats,plan.budgetSats)
 assert.match(updated.tasks[0].instructions,/centimetres/);assert.deepEqual(updated.assets,plan.assets)
 plan.tasks[0].committed=1;const z=await proposePlan(env,plan,edit,owner,opt)
 assert.deepEqual(z.plan,plan);assert.equal(calls.length,1)
})

test('production gives reviewed templates on invalid citations, unrequested work, extra authority, oversized, truncated and unavailable replies',async()=>{
 const fallback=(await generatePlan(fixture().env,goal,owner)).plan
 for(const response of [
  result({tasks:[{...task,page:1003}]}),
  result({tasks:[{...task,rewardSats:8}]}),result({tasks:[{...task,after:1}]}),
  result({tasks:[{...task,steps:'Publish wheelchair routes and contact each worker.'}]}),
  result({tasks:[{...task,steps:'Pay one hundred dollars per wheelchair entrance.'}]}),
  result({tasks:[{...task,title:'Read a pamphlet',steps:'Read a pamphlet in plain language.',deliverable:'Return the finished text for review.'}]}),
  result({tasks:[{...task,title:'a'.repeat(8300)}]}),{choices:[{finish_reason:'length',message:{content:JSON.stringify({tasks:[task]})}}]},null
 ]){
  const {env}=fixture(()=>{if(!response)throw Error('unavailable');return response})
  const z=await generatePlan(env,goal,owner,opt)
  assert.match(z.provider,/reviewed-templates/);assert.deepEqual(z.plan,fallback)
 }
})

test('at most 12 attempts per organizer per UTC day, including provider errors and concurrent requests; quota failures use templates',async()=>{
 let called=0;const {env,raw}=fixture(()=>{called++;throw Error()})
 await Promise.all(Array.from({length:15},()=>generatePlan(env,goal,owner,opt)))
 assert.equal(called,12);assert.equal(raw.prepare('SELECT attempts FROM planner_ai_usage').get().attempts,12)
 await generatePlan(env,goal,'second-fixture',opt);assert.equal(called,13)
 raw.prepare('UPDATE planner_ai_usage SET utc_day=utc_day-1 WHERE organizer=?').run(owner)
 await generatePlan(env,goal,owner,opt);assert.equal(called,14)
 raw.exec('DROP TABLE planner_ai_usage')
 const z=await generatePlan(env,goal,owner,opt);assert.match(z.provider,/reviewed-templates/);assert.equal(called,14)
})

test('hosted poster choice receives enumerated checks only and preserves the design prerequisite and worker asset gate',async()=>{
 let sent;const {env}=fixture((id,p)=>{sent=p.messages[1].content;return {response:{choices:[{id:'design',variant:2}]}}})
 const z=await generatePlan(env,{...goal,goal:'Place three posters for Meadowburg by Friday.'},owner,opt)
 assert.equal(z.provider,'cloudflare-reviewed-choices');assert.deepEqual(z.plan.tasks[1].deps,['design'])
 assert.equal(z.plan.tasks[1].requiresAsset,true);assert.match(z.plan.tasks[0].instructions,/margins/)
 assert.doesNotMatch(sent,/Meadowburg|Friday|synthetic-account/)
})

test('specialist guides have a bilingual reviewed fallback for their own subject even with no model',async()=>{
 for(const [guideId,goal,locale,id,cite] of [
  ['hrf-bitcoin-nonprofits-en','Create a beginner Bitcoin workshop.','en','beginner-exercise',59],
  ['hrf-bitcoin-nonprofits-en','Comparar las modalidades de custodia.','es','custody-comparison',25],
  ['wlc-after-liberation-en','Recopilar recursos públicos de apoyo familiar.','es','support-list',119],
 ]){
  const {env}=fixture(()=>{throw Error()})
  const z=await generatePlan(env,{guideId,goal,locale},owner,opt)
  assert.match(z.provider,/reviewed-templates/);assert.equal(z.plan.tasks.length,1)
  assert.equal(z.plan.tasks[0].id,id);assert.ok(z.plan.tasks[0].sourcePages.includes(cite))
 }
})
