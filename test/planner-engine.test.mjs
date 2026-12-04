import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizePlan, patchPlan, approvePlan, stageStatus, workerView, economics, recordCompletion} from '../src/planner-engine.js'
const task=(id,extra={})=>({id,title:'Prepare '+id,instructions:'Review the public information.',proof:'Return two verified links.',qty:1,rewardSats:100,...extra})
const plan=(tasks,context={})=>normalizePlan({tasks},{goal:'Prepare an information sheet',guideId:'sample-v1',locale:'en',...context})
const states=p=>Object.fromEntries(stageStatus(p).map(t=>[t.id,t.state]))
const error=code=>e=>e instanceof Error && e.code===code
const file=(id,extra={})=>({id,name:id+'.txt',kind:'file',visibility:'workers',approved:true,...extra})

test('a model cannot confer authority, forge progress or raise the spending limit',()=>{
  const p=normalizePlan({approved:true,budgetSats:100000,feeReserveSats:0,requestedUsd:'1',
    proofPrivacy:'public',assets:[file('x')],tasks:[task('a',{committed:8,completed:4,internalCompleted:2,agreedRewardSats:9000})]},
    {budgetSats:110,feeReserveSats:10,goal:'Brief',guideId:'v1',locale:'es'})
  assert.deepEqual([p.approved,p.budgetSats,p.feeReserveSats,p.assets,p.requestedUsd,p.proofPrivacy],[false,110,10,[],'','private'])
  assert.deepEqual([p.tasks[0].committed,p.tasks[0].completed,p.tasks[0].agreedRewardSats],[0,0,0])
  const revised=patchPlan(p,{budgetSats:999,feeReserveSats:0,approved:true,assets:[file('x')],tasks:[{id:'a',committed:1,completed:1}]})
  assert.deepEqual(revised,p)
})

test('private approval, dependencies, reservations and genuine settlements are different states',()=>{
  const draft=plan([task('copy',{qty:2}),task('translate',{deps:['copy']}),task('local',{needsConfirmation:true})])
  assert.deepEqual(states(draft),{copy:'draft',translate:'draft',local:'draft'})
  const p=approvePlan(draft)
  assert.deepEqual(states(p),{copy:'ready',translate:'blocked',local:'blocked'})
  p.tasks[0].committed=2
  assert.throws(()=>recordCompletion(p,'copy',{kind:'internal'}),error('commitment'))
  const partial=recordCompletion(p,'copy',{kind:'market'})
  assert.deepEqual(states(partial),{copy:'blocked',translate:'blocked',local:'blocked'})
  assert.equal(economics(partial).committedSats,200)
  assert.equal(economics(partial).completedSats,100)
  const done=recordCompletion(partial,'copy',{kind:'market'})
  assert.deepEqual(states(done),{copy:'done',translate:'ready',local:'blocked'})
  assert.throws(()=>recordCompletion(done,'copy',{kind:'market'}),error('commitment'))
  assert.equal(p.tasks[0].completed,0)
})

test('unit costs, reserve, cap, USD and exact arithmetic at the safe-integer limit',()=>{
  const p=plan([task('a',{qty:3,rewardSats:200}),task('b',{qty:2,rewardSats:500})],{feeReserveSats:40,budgetSats:1640})
  const e=economics(p)
  assert.deepEqual([e.rewardTotalSats,e.feeReserveSats,e.totalSats,e.remainingSats,e.fits],[1600,40,1640,0,true])
  assert.equal(economics(plan([task('a')])).remainingSats,null)
  const usd=plan([task('a')],{requestedUsd:1.25})
  assert.equal(usd.requestedUsd,'1.25')
  assert.equal(economics(usd).needsConversion,true)
  assert.throws(()=>approvePlan(usd),error('conversion'))
  assert.equal(economics({...usd,budgetSats:103}).fits,true)
  for (const value of [-1,1.5,'7',Infinity,NaN,2**53]) assert.throws(()=>plan([task('a')],{budgetSats:value}),error('invalid'))
  for (const [qty,rewardSats] of [[0,10],[-1,10],[1,0],[1,0.1],['2',10]]) assert.throws(()=>plan([task('a',{qty,rewardSats})]),error('invalid'))
  const max=Number.MAX_SAFE_INTEGER
  assert.equal(economics(plan([task('a',{rewardSats:max})],{feeReserveSats:0})).totalSats,max)
  assert.throws(()=>plan([task('a',{qty:2,rewardSats:max})]),error('overflow'))
  assert.throws(()=>plan([task('a',{rewardSats:max}),task('b')]),error('overflow'))
  assert.throws(()=>plan([task('a',{rewardSats:max})],{feeReserveSats:1}),error('overflow'))
})

test('budget alternatives protect fees, settled units, rates and prerequisite order',()=>{
  const draft=plan([task('deliver',{deps:['design'],qty:4,rewardSats:250}),task('design',{qty:4,rewardSats:100}),
    task('review',{deps:['deliver'],rewardSats:140})],{budgetSats:1600,feeReserveSats:40})
  const issued=draft.tasks.find(t=>t.id==='design')
  issued.committed=2
  const settled=recordCompletion(draft,'design',{kind:'market'})
  const smaller={...settled,budgetSats:370}
  const e=economics(smaller)
  assert.equal(e.totalSats,1580)
  assert.equal(e.committedSats,200)
  assert.equal(e.shortfallSats,1210)
  assert.deepEqual(Object.fromEntries(e.suggestions.map(s=>[s.id,s.qty])),{design:3,deliver:0,review:0})
  assert.throws(()=>approvePlan(smaller),error('budget'))
  const quantities=new Map(e.suggestions.map(s=>[s.id,s.qty]))
  const fitted=patchPlan(smaller,{tasks:smaller.tasks.filter(t=>quantities.get(t.id)!==0).map(t=>({id:t.id,qty:quantities.get(t.id)??t.qty}))})
  assert.equal(economics(fitted).totalSats,340)
  assert.equal(economics(fitted).fits,true)
  assert.equal(fitted.tasks[0].committed,2)
  assert.equal(fitted.tasks[0].completed,1)
  assert.equal(fitted.tasks[0].rewardSats,100)
  assert.equal(smaller.tasks.find(t=>t.id==='design').qty,4)
  assert.deepEqual(economics({...smaller,budgetSats:200}).suggestions,[])
})

test('each retained row keeps its ID, signed rate and paid terms across multiple revisions',()=>{
  const original=approvePlan(plan([task('first',{qty:3}),task('second')]))
  original.tasks[0].committed=1
  for (const tasks of [[{id:'second'}],[{id:'first',qty:0}],[{id:'first',title:'Replacement work'}],
    [{id:'first',rewardSats:101}],[{id:'first',deps:['second']},{id:'second'}]]) assert.throws(()=>patchPlan(original,{tasks}))
  const revised=patchPlan(original,{tasks:[{id:'second',qty:3},{id:'first',qty:1,completed:1,committed:0,marketCompleted:1},task('third')]})
  assert.equal(revised.approved,false)
  assert.equal(revised.tasks.find(t=>t.id==='first').completed,0)
  assert.equal(revised.tasks.find(t=>t.id==='first').committed,1)
  assert.deepEqual(original.tasks.map(t=>t.id),['first','second'])
  assert.throws(()=>patchPlan(revised,{tasks:[{id:'first'},{id:'second',rewardSats:99}]}),error('agreed_rate'))
  assert.deepEqual(states(revised),{second:'draft',first:'draft',third:'draft'})
  const withFlag=plan([task('v',{needsConfirmation:true})])
  assert.equal(patchPlan(withFlag,{tasks:[{id:'v',needsConfirmation:false}]}).tasks[0].needsConfirmation,true)
})

test('invalid graphs, ambiguous identifiers and missing materials fail closed',()=>{
  for (const rows of [[],[task('a'),task('a')],[task('a',{deps:['a']})],
    [task('a',{deps:['b']}),task('b',{deps:['a']})],[task('a',{deps:['no']})],
    [task('a',{assetIds:['missing']})],[task('a',{sourcePages:[0]})],[task('../other')]]) assert.throws(()=>plan(rows))
  assert.throws(()=>plan([task('a')],{assets:[file('f'),file('f')]}),error('invalid'))
  assert.deepEqual(states(approvePlan(plan([task('constructor'),task('toString',{deps:['constructor']})]))),{constructor:'ready',toString:'blocked'})
})

test('only explicitly scoped and reviewed files survive the worker projection',()=>{
  const assets=[file('good',{taskIds:['a'],storageKey:'SECRET-KEY',rawProof:'SECRET-TEXT'}),
    file('note',{kind:'note',name:'SECRET-NOTE'}),file('private',{visibility:'private',name:'SECRET-FILE'}),
    file('pending',{approved:false}),file('raw',{purpose:'evidence'}),file('other',{taskIds:['b']})]
  const p=approvePlan(plan([task('a',{assetIds:assets.map(a=>a.id),sourcePages:[1,2]}),task('b')],{assets,
    goal:'SECRET-GOAL',fundingNote:'SECRET-NOTE',deadline:'Friday'}))
  const preview=workerView(p,'a')
  assert.deepEqual(preview.assets,[{id:'good',name:'good.txt'}])
  assert.deepEqual(Object.keys(preview).sort(),['assets','deadline','id','instructions','proof','proofPrivacy','rewardSats','title'].sort())
  assert.doesNotMatch(JSON.stringify(preview),/SECRET|guide|sourcePages/)
  assert.equal(states(p).a,'blocked')
  assert.throws(()=>workerView(p,'none'),error('missing'))
  assert.throws(()=>patchPlan(p,{proofPrivacy:'public'}),error('privacy'))
})

test('internal output is passed only to designated downstream tasks after full producer completion',()=>{
  const p=approvePlan(plan([task('make',{qty:2}),task('use',{deps:['make']}),task('also',{deps:['make']}),task('other')]))
  const outputAsset=file('art',{storageKey:'SECRET'})
  const partially=recordCompletion(p,'make',{kind:'internal',outputAsset,shareWith:['use']})
  assert.deepEqual(workerView(partially,'use').assets,[])
  assert.deepEqual([partially.tasks[0].internalCompleted,partially.tasks[0].marketCompleted],[1,0])
  assert.equal(economics(partially).internalSavingsSats,100)
  assert.equal(economics(partially).committedSats,0)
  assert.equal(economics(partially).totalSats,410)
  const done=recordCompletion(partially,'make',{kind:'internal'})
  assert.deepEqual(workerView(done,'use').assets,[{id:'art',name:'art.txt'}])
  assert.deepEqual(workerView(done,'also').assets,[])
  assert.equal(states(done).use,'ready')
  const forced=structuredClone(done); forced.tasks.find(t=>t.id==='also').assetIds=['art']
  assert.deepEqual(workerView(forced,'also').assets,[])
  assert.equal(states(forced).also,'blocked')
  assert.throws(()=>recordCompletion(p,'make',{kind:'internal',outputAsset,shareWith:['other']}),error('asset'))
  assert.throws(()=>recordCompletion(p,'use',{kind:'internal'}),error('dependency'))
  for (const a of [file('f',{approved:false}),file('f',{visibility:'private'}),file('f',{rawEvidence:true}),file('f',{kind:'note'})])
    assert.throws(()=>recordCompletion(p,'make',{kind:'internal',outputAsset:a,shareWith:['use']}),error('asset'))
  assert.equal(p.assets.length,0)
})

test('internal supply releases only the unissued proposed pay for reuse',()=>{
  const p=approvePlan(plan([task('make',{qty:3,rewardSats:500}),task('print',{deps:['make'],qty:2,rewardSats:250})],{budgetSats:2100,feeReserveSats:100}))
  p.tasks[0].committed=1
  const inside=recordCompletion(p,'make',{kind:'internal',units:2})
  assert.deepEqual([inside.tasks[0].completed,inside.tasks[0].internalCompleted,inside.tasks[0].committed],[2,2,3])
  assert.equal(states(inside).print,'blocked')
  assert.throws(()=>recordCompletion(inside,'make',{kind:'internal'}),error('commitment'))
  assert.throws(()=>recordCompletion(inside,'make',{kind:'market',outputAsset:file('proof')}),error('asset'))
  const settled=recordCompletion(inside,'make',{kind:'market'})
  const e=economics(settled)
  assert.deepEqual([e.committedSats,e.completedSats,e.remainingSats,e.internalSavingsSats],[500,500,1000,1000])
  const expanded=patchPlan(settled,{tasks:[{id:'make'},{id:'print',qty:6}]})
  assert.equal(economics(expanded).totalSats,2100)
  assert.equal(states(approvePlan(expanded)).print,'ready')
})

test('an existing materials upload can become a scoped result without losing its other permitted uses',()=>{
  const f=file('design',{taskIds:['make','print']})
  const before=approvePlan(plan([task('make',{qty:2,assetIds:['design']}),task('print',{deps:['make'],requiresAsset:true}),task('also',{deps:['make']})],{assets:[f]}))
  const event={kind:'internal',outputAsset:{id:'design'},shareWith:['print']}
  const one=recordCompletion(before,'make',event)
  assert.deepEqual(workerView(one,'print').assets,[])
  assert.deepEqual(workerView(one,'make').assets,[{id:'design',name:'design.txt'}])
  assert.deepEqual(one.assets[0].outputFor,[{taskId:'print',fromTaskId:'make'}])
  const both=recordCompletion(one,'make',event)
  assert.equal(both.assets.length,1)
  assert.deepEqual(workerView(both,'print').assets,[{id:'design',name:'design.txt'}])
  assert.deepEqual(both.tasks[1].assetIds,['design'])
  assert.throws(()=>recordCompletion(before,'make',{...event,shareWith:['also']}),error('asset'))
  const privateBefore=structuredClone(before); privateBefore.assets[0].visibility='private'
  assert.throws(()=>recordCompletion(privateBefore,'make',{...event,outputAsset:f}),error('asset'))
})
test('file-required stages and guide editions survive revisions',()=>{
  const p=plan([task('layout'),task('place',{deps:['layout'],requiresAsset:true})],{guideId:'custom-owned-flyer@1da268371beb'})
  const done=recordCompletion(approvePlan(p),'layout',{kind:'internal'})
  assert.equal(states(done).place,'blocked')
  assert.equal(patchPlan(done,{tasks:[{id:'layout'},{id:'place',requiresAsset:false}]}).tasks[1].requiresAsset,true)
  assert.match(stageStatus(done)[1].reason,/material/)
})
test('schedule edits apply to future work while existing terms and completed lines stay intact',()=>{
  const p=approvePlan(plan([task('old'),task('new')],{deadline:'Friday',locale:'es'}))
  p.tasks[0].committed=1
  const q=patchPlan(p,{deadline:'Monday',tasks:[{id:'old',agreedDeadline:'Tuesday'},{id:'new'}]})
  assert.equal(q.approved,false)
  assert.equal(workerView(q,'old').deadline,'Friday')
  assert.equal(workerView(q,'new').deadline,'Monday')
  const q2=patchPlan(q,{deadline:'Thursday',tasks:[{id:'old',agreedDeadline:'now',agreedProofPrivacy:'public'},{id:'new'}]})
  assert.equal(workerView(q2,'old').deadline,'Friday')
  assert.equal(workerView(q2,'old').proofPrivacy,'private')
  const done=recordCompletion(q2,'old',{kind:'market'})
  assert.throws(()=>patchPlan(done,{tasks:[{id:'old',qty:2},{id:'new'}]}),error('commitment'))
  assert.match(stageStatus(done)[0].reason,/terminadas/)
})

test('suggested quantities produce an affordable dependency-closed plan at the same rates across 400 budgets',()=>{
  for (let cap=0;cap<400;cap++) {
    const p=plan([task('b',{qty:2,rewardSats:23,deps:['a']}),task('c',{qty:3,rewardSats:13,deps:['b']}),
      task('a',{qty:2,rewardSats:31}),task('d',{qty:3,rewardSats:17})],{budgetSats:cap,feeReserveSats:7})
    p.tasks[2].committed=1
    const e=economics(p)
    if (e.fits || cap<38) {assert.equal(e.suggestions.length,0);continue}
    const changes=new Map(e.suggestions.map(s=>[s.id,s.qty]))
    const tasks=p.tasks.map(t=>({...t,qty:changes.get(t.id)??t.qty})).filter(t=>t.qty>0)
    assert.ok(tasks.every(t=>t.deps.every(k=>tasks.some(u=>u.id===k))))
    const alternative=patchPlan(p,{tasks})
    assert.ok(economics(alternative).fits)
    assert.equal(economics(alternative).committedSats,31)
    assert.equal(e.suggestions.reduce((total,s)=>total+s.savingsSats,0),e.totalSats-economics(alternative).totalSats)
  }
})

test('automatic fees are estimates only, rounded up on the cap or net rewards, and do not affect commitments',()=>{
 const quoted=plan([task('draft',{rewardSats:2000}),task('place',{qty:4,rewardSats:1000})],{budgetSats:8000})
 assert.deepEqual([quoted.feeMode,quoted.feeRateBps,quoted.feeReserveSats],['auto',250,200])
 let e=economics(approvePlan(quoted));assert.deepEqual([e.totalSats,e.remainingSats,e.committedSats],[6200,1800,0])
 assert.equal(economics({...quoted,budgetSats:8001}).feeReserveSats,201)
 const uncapped=plan([task('do',{qty:2,rewardSats:101})]);e=economics(uncapped);assert.equal(e.feeBasis,'rewards');assert.equal(e.feeReserveSats,6)
 const shrunk=patchPlan(uncapped,{tasks:[{id:'do',qty:1}]});assert.equal(shrunk.feeReserveSats,3)
 const done=recordCompletion(approvePlan(shrunk),'do',{kind:'internal',units:1});assert.equal(economics(done).feeReserveSats,0);assert.equal(economics({...done,budgetSats:9000}).totalSats,0)
 const legacy=plan([task('one')],{feeReserveSats:0});assert.equal(economics(legacy).feeMode,'legacy');assert.equal(economics(legacy).feeReserveSats,0)
 assert.throws(()=>plan([task('a',{rewardSats:Number.MAX_SAFE_INTEGER})]),error('overflow'))
})
