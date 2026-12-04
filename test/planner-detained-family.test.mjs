import test from 'node:test'
import assert from 'node:assert/strict'
import {generatePlan} from '../src/planner-model.js'
import {WLC_ID,SAMPLE_ID,getGuide} from '../src/planner-guides.js'
import {normalizePlan,approvePlan,economics} from '../src/planner-engine.js'

const owner='fictional-organizer'
const env={PLANNER_GUIDE_CATALOG:'1'}
const briefs={
 en:'Give me a list of tasks to help a family member who has been imprisoned in Venezuela.',
 es:'Necesito una lista de tareas para ayudar a un familiar que está preso en Venezuela.'
}
const gen=(locale,overrides={},settings=env,options={})=>generatePlan(settings,
 {locale,guideId:WLC_ID,goal:briefs[locale],...overrides},owner,options)

// These PDF indices point to reviewed 2023 Camino notes, not the other WLC edition.
const anchors=[20,46,55,77,79]
async function checkStarter(plan,locale) {
 const guide=await getGuide(env,WLC_ID,owner)
 const reviewed=new Set(guide.sources.map(s=>s.page))
 assert.equal(plan.guideId,guide.id)
 assert.equal(plan.locale,locale)
 assert.equal(plan.proofPrivacy,'private')
 assert.ok(plan.tasks.length>=5,'one task performed five times is not five different tasks')
 for (const key of ['id','title','proof']) {
   assert.equal(new Set(plan.tasks.map(t=>t[key].trim().toLowerCase())).size,plan.tasks.length,key)
 }
 for (const t of plan.tasks) {
   assert.ok(t.sourcePages.length>0 && t.sourcePages.every(p=>reviewed.has(p)),t.title)
   assert.ok(t.instructions.trim() && t.proof.trim() && t.rewardSats>0 && t.qty>=1,t.title)
 }
 for(const page of anchors) assert.ok(plan.tasks.some(t=>t.sourcePages.includes(page)),'missing coverage of PDF page '+page)
 return normalizePlan(plan,{...plan,feeMode:'auto'})
}

test('a broad WLC detention brief offers five distinct, cited, payable drafts in either interface language without inference',async()=>{
 const titles={}
 for(const locale of ['en','es']) {
   const {plan}=await gen(locale)
   const draft=await checkStarter(plan,locale)
   assert.equal(draft.approved,false)
   assert.equal(approvePlan(draft).approved,true)
   assert.equal(economics(draft).committedSats,0)
   titles[locale]=plan.tasks.map(t=>t.title)
 }
 assert.ok(titles.es.every(title=>!titles.en.includes(title)),'Spanish tasks have translated names')
})

test('opting into hosted suggestions cannot shorten a WLC family plan or expose case details',async()=>{
 const sentinel='FixturePerson99'
 const brief=briefs.en+' My relative is '+sentinel+'.'
 for(const result of ['single-choice','short','unavailable']){
   const prompts=[]
   const settings={...env,DB:{prepare:()=>({bind:()=>({first:async()=>({attempts:1})})})},
     AI:{async run(_model,p){prompts.push(JSON.stringify(p.messages))
       if(result==='unavailable')throw Error('synthetic outage')
       if(result==='single-choice')return {response:{choices:[{id:'sharing-checklist',variant:1}]}}
       return {response:{tasks:[{title:'Draft a public notice',steps:'Prepare a short public notice for organizer review.',deliverable:'A one-paragraph draft.',page:55,after:0}]}}
     }}}
   const {plan,provider}=await gen('en',{goal:brief},settings,{hosted:true})
   assert.equal(prompts.length,1,'exercise a real call to the stub binding')
   if(result==='single-choice')assert.equal(provider,'cloudflare-reviewed-choices')
   await checkStarter(plan,'en')
   assert.ok(!prompts.join(' ').includes(sentinel))
   assert.ok(!JSON.stringify(plan.tasks).includes(sentinel))
 }
})

test('showing five options leaves an explicit budget intact and flags a real shortfall before approval',async()=>{
 const {plan}=await gen('en',{budgetSats:3})
 const draft=await checkStarter(plan,'en')
 const e=economics(draft)
 assert.equal(e.budgetSats,3)
 assert.equal(e.shortfallSats,e.totalSats-3)
 assert.equal(e.fits,false)
 assert.throws(()=>approvePlan(draft),/exceed your budget/)
})

test('family context does not broaden explicitly scoped poster or translation work, or change a different guide',async()=>{
 const narrow=await gen('en',{goal:'Only design a poster and place three posters for my imprisoned brother in Venezuela.'})
 assert.deepEqual(narrow.plan.tasks.map(t=>t.id),['design','place'])
 assert.equal(narrow.plan.tasks.find(t=>t.id==='place').qty,3)
 const translate=await gen('es',{goal:'Solo quiero traducir al español un aviso para mi familiar encarcelado en Venezuela.'})
 assert.deepEqual(translate.plan.tasks.map(t=>t.id),['copy','translation'])
 const sample=await gen('en',{guideId:SAMPLE_ID})
 assert.deepEqual(sample.plan.tasks.map(t=>t.id),['copy','calendar'])
})

test('asking for posters in a list of family campaign tasks keeps both kinds of work; explicitly excluding posters omits them',async()=>{
 const {plan}=await gen('en',{goal:'Give me a list of tasks to help an imprisoned relative in Venezuela, including posters.'})
 await checkStarter(plan,'en')
 assert.ok(plan.tasks.some(t=>t.id==='design') && plan.tasks.some(t=>t.id==='place'))
 const noPosters=await gen('es',{goal:'Dame una lista de tareas para ayudar a un familiar preso en Venezuela, sin afiches.'})
 await checkStarter(noPosters.plan,'es')
 assert.ok(!noPosters.plan.tasks.some(t=>t.id==='design'||t.id==='place'))
})
