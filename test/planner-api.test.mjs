import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import app from '../src/worker.js'
function fixture(){
 const d=new DatabaseSync(':memory:');for(const f of fs.readdirSync(new URL('../migrations/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())d.exec(fs.readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'))
 const db={prepare(sql){const st=d.prepare(sql);function bind(...v){return {bind,all:()=>({results:st.all(...v)}),first:k=>{const r=st.get(...v);return k?r?.[k]:r},run:()=>({meta:{changes:st.run(...v).changes}})}}return bind()},batch(cmd){d.exec('BEGIN');try{const rows=cmd.map(s=>s.run());d.exec('COMMIT');return rows}catch(e){d.exec('ROLLBACK');throw e}}}
 const env={DB:db,PLANNER_LOCAL:'1',PLANNER_ENABLED:'1',PLANNER_PRIVATE_GUIDES:'1'}
 async function send(path,cookie='',body,opts={}){
  const host=opts.host||'http://127.0.0.1:8950',form=body instanceof FormData
  const r=await app.fetch(new Request(host+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{origin:host,cookie,...(form?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:form?body:JSON.stringify(body)})}),env)
  return {status:r.status,data:r.headers.get('content-type')?.includes('json')?await r.json():await r.text(),cookie:r.headers.get('set-cookie')?.split(';')[0]}
 }
 return {d,send,env}
}
const ok=x=>{assert.ok(x.status>=200&&x.status<300,JSON.stringify(x));return x.data}
test('one organizer can review, revise, share approved output and stage work without paying',async()=>{
 const {d,send}=fixture(),a=(await send('session','',{})).cookie,b=(await send('session','',{})).cookie
 const create=ok(await send('planner/campaigns',a,{guideId:'community-2026-en',locale:'en',goal:'Put up posters in Kingston',budgetSats:20000,feeReserveSats:100})),prefix='planner/campaigns/'+create.id
 assert.equal((await send(prefix,b)).status,404);assert.equal((await send('planner/campaigns',a,undefined,{host:'https://example.test'})).status,404)
 let v=create;const post=async(path,body={})=>ok(await send(prefix+'/'+path,a,{rev:v.rev,...body}))
 const prop=await post('propose',{instruction:'Change the deadline to Friday.'});assert.ok(prop.changes.length,JSON.stringify(prop));assert.equal(ok(await send(prefix,a)).rev,v.rev)
 v=await post('apply',{token:prop.token});assert.equal((await send(prefix+'/apply',a,{rev:v.rev,token:prop.token})).status,409)
 v=await post('edit',{tasks:v.plan.tasks.map(t=>({...t,needsConfirmation:false}))})
 v=await post('approve');assert.ok(v.plan.approved)
 const des=v.plan.tasks.find(t=>t.id==='design'),place=v.plan.tasks.find(t=>t.id==='place');assert.ok(des&&place)
 assert.equal((await send(prefix+'/tasks/place/handoff',a,{rev:v.rev})).status,409)
 const form=(name,visibility,ids,file)=>{const f=new FormData();for(const [k,val] of Object.entries({rev:String(v.rev),name,visibility,taskIds:JSON.stringify(ids)}))f.set(k,val);if(file)f.set('file',new Blob([file],{type:'text/plain'}),'approved.txt');else f.set('text','Confidential family note');return f}
 v=ok(await send(prefix+'/assets',a,form('Family notes','private',[],null)));const priv=v.plan.assets.at(-1)
 assert.equal((await send(prefix+'/assets/'+priv.id,b)).status,404)
 v=ok(await send(prefix+'/assets',a,form('Print copy','workers',['design','place'],'Approved print copy')));const file=v.plan.assets.at(-1)
 v=await post('tasks/design/complete',{assetId:file.id})
 assert.equal(v.statuses.find(t=>t.id==='place').state,'ready')
 const preview=ok(await send(prefix+'/tasks/place/preview',a));assert.deepEqual(preview.task.assets.map(f=>f.name),['Print copy']);assert.ok(!JSON.stringify(preview).includes('Family'))
 const rev=v.rev;v=await post('tasks/place/handoff',{count:2});assert.equal(v.count,2);assert.equal(v.handoffs.length,2)
 const x=ok(await send(prefix+'/tasks/place/handoff',a,{rev,count:2}));assert.equal(x.marketId,v.marketId)
 assert.equal(d.prepare("SELECT count(*) n FROM market_tasks WHERE state='draft'").get().n,2);assert.equal(d.prepare('SELECT count(*) n FROM market_deposits').get().n,0)
 assert.equal((await send('planner/work/'+v.marketId+'/files',b)).status,404);const files=ok(await send('planner/work/'+v.marketId+'/files',a));assert.deepEqual(files.files.map(f=>f.name),['Print copy'])
 const lock=await send(prefix+'/edit',a,{rev:v.rev,tasks:v.plan.tasks.map(t=>t.id==='place'?{...t,rewardSats:11}:t)});assert.equal(lock.status,422)
 assert.equal((await send('market/'+v.marketId+'/checkout',a,{})).status,403)
})
test('an explicit replacement dollar cap needs a new sat confirmation before approval',async()=>{
 const {send}=fixture(),cookie=(await send('session','',{})).cookie
 const a=ok(await send('planner/campaigns',cookie,{guideId:'community-2026-en',goal:'Prepare posters.',budgetSats:20000})),k='planner/campaigns/'+a.id
 const change=ok(await send(k+'/propose',cookie,{rev:a.rev,instruction:'Set the budget to US$100 instead.'}))
 assert.equal(change.plan.budgetSats,null);assert.equal(change.plan.requestedUsd,'100')
 const b=ok(await send(k+'/apply',cookie,{rev:a.rev,token:change.token}))
 assert.equal((await send(k+'/approve',cookie,{rev:b.rev})).status,422)
 const c=ok(await send(k+'/edit',cookie,{rev:b.rev,budgetSats:20000}))
 assert.equal(ok(await send(k+'/approve',cookie,{rev:c.rev})).plan.approved,true)
})
test('additional page discovery searches the complete selected edition and remains organizer-only',async()=>{
 const {send,d}=fixture(),cookie=(await send('session','',{})).cookie
 for(const [g,p,body] of [['wlc-2023-es',90,'Plan de apoyo a las familias. CONFIDENTIAL'],['wlc-2023-es',91,'xyz'],['community-2026-en',99,'Families support. WRONG EDITION']])d.prepare('INSERT INTO planner_guide_pages VALUES(?,?,?,?)').run(g,p,String(p),body)
 const a=ok(await send('planner/campaigns',cookie,{guideId:'wlc-2023-es',goal:'Prepare a public resource list for families seeking support.'}));assert.deepEqual(a.relatedPages,[90]);assert.ok(!JSON.stringify(a).includes('CONFIDENTIAL'))
 const w=ok(await send('planner/campaigns/'+a.id+'/tasks/'+a.plan.tasks[0].id+'/preview',cookie));assert.ok(!('relatedPages' in w));assert.ok(!JSON.stringify(w).includes('CONFIDENTIAL'));assert.ok(!a.plan.tasks.some(t=>t.sourcePages.includes(90)))
})
test('private shelf exposes imported editions and their covers only to authorized organizers',async()=>{
 const {send,env,d}=fixture(),c=(await send('session','',{})).cookie
 const {shelfEditions}=await import('../src/planner-editions.js')
 for(const e of shelfEditions)d.prepare('INSERT INTO planner_guide_versions VALUES (?,?)').run(e.id,JSON.stringify({id:e.id,sha256:e.sha256,pageCount:e.pages,coverJpeg:'/9j/2Q=='}))
 const guides=ok(await send('planner/guides',c)).guides
 assert.deepEqual(guides.map(x=>x.id),['wlc-2023-es',...shelfEditions.map(e=>e.id),'community-2026-en'])
 assert.ok(!JSON.stringify(guides).includes('/9j/'))
 for(const e of shelfEditions){
  const g=guides.find(x=>x.id===e.id);assert.equal(g.indexedPages,e.pages);const url=g.coverUrl.slice('/api/'.length)
  assert.equal((await send(url,c)).status,200);assert.equal((await send(url)).status,401)
  const draft=ok(await send('planner/campaigns',c,{guideId:e.id,goal:'Verify public resource listings for our workshop.'}));assert.equal(draft.plan.guideId,e.id);assert(draft.plan.tasks.length);assert(draft.plan.tasks.every(t=>t.sourcePages.every(p=>e.sources.some(x=>x.page===p))))
 }
 env.PLANNER_PRIVATE_GUIDES='0'
 assert.deepEqual(ok(await send('planner/guides',c)).guides.map(x=>x.id),['community-2026-en'])
 assert.equal((await send('planner/guides/'+shelfEditions[0].id+'/cover',c)).status,404)
})

test('automatic estimates are server-owned through drafting, approval and revisions; a saved budget converts historical fees without rewriting old approvals on read',async()=>{
 const {d,send,env}=fixture();env.PLANNER_FEE_ALLOWANCE_BPS='300'
 const user=(await send('session','',{})).cookie
 const fresh=ok(await send('planner/campaigns',user,{goal:'Design a poster and place 4 posters.',guideId:'community-2026-en',budgetSats:8000,feeMode:'auto',feeRateBps:0,feeReserveSats:0})),p='planner/campaigns/'+fresh.id
 assert.equal(fresh.plan.feeMode,'auto');assert.equal(fresh.plan.feeRateBps,300);assert.equal(fresh.economics.feeReserveSats,240)
 const approved=ok(await send(p+'/approve',user,{rev:fresh.rev}));assert(approved.plan.approved);assert.equal(approved.economics.committedSats,0)
 const table=d.prepare('SELECT plan FROM planner_campaigns WHERE id=?'),raw=JSON.parse(table.get(fresh.id).plan)
 delete raw.feeMode;delete raw.feeRateBps;raw.feeReserveSats=200
 const oldJson=JSON.stringify(raw);d.prepare('UPDATE planner_campaigns SET plan=? WHERE id=?').run(oldJson,fresh.id)
 const untouched=ok(await send(p,user));assert.equal(untouched.economics.feeReserveSats,200);assert(untouched.plan.approved);assert.equal(untouched.economics.feeMode,'legacy');assert.equal(table.get(fresh.id).plan,oldJson)
 const edit=ok(await send(p+'/edit',user,{rev:approved.rev,budgetSats:9000,feeMode:'auto'}));assert.equal(edit.plan.feeReserveSats,270);assert.equal(edit.plan.approved,false);assert.equal(edit.economics.feeMode,'auto')
 const prop=ok(await send(p+'/propose',user,{rev:edit.rev,instruction:'Limit the budget to 10,010 sats.'}))
 assert.equal(prop.plan.feeReserveSats,301);assert.equal(prop.economics.feeReserveSats,301);assert.equal(ok(await send(p,user)).plan.feeReserveSats,270)
 const applied=ok(await send(p+'/apply',user,{rev:edit.rev,token:prop.token}));assert.equal(applied.economics.totalSats,6301)
 const uncapped=ok(await send(p+'/edit',user,{rev:applied.rev,budgetSats:null,feeMode:'auto'}));assert.equal(uncapped.economics.feeBasis,'rewards');assert.equal(uncapped.economics.feeReserveSats,180)
 const altered=ok(await send(p+'/edit',user,{rev:uncapped.rev,tasks:uncapped.plan.tasks.map(t=>t.id==='place'?{...t,qty:3}:t)}));assert.equal(altered.economics.feeReserveSats,150)
 assert.equal(altered.handoffs.length,0);assert.equal(altered.economics.committedSats,0)
})

test('five handbook drafts survive private approval without posting jobs, touching funds or modifying another saved plan',async()=>{
 const {d,send}=fixture()
 const cookie=(await send('session','',{})).cookie,other=(await send('session','',{})).cookie
 const prefix='planner/campaigns',brief={guideId:'wlc-2023-es',locale:'es'}
 const old=ok(await send(prefix,cookie,{...brief,goal:'Diseñar un afiche y colocar tres afiches.'}))
 assert.equal(old.plan.tasks.length,2)
 const current=ok(await send(prefix,cookie,{...brief,goal:'Necesitamos ayuda para un familiar que fue encarcelado en Venezuela.',budgetSats:15000}))
 const path=prefix+'/'+current.id
 assert.ok(current.plan.tasks.length>=5)
 assert.equal(current.plan.approved,false)
 assert.equal(current.economics.fits,true)
 assert.equal((await send(path,other)).status,404)
 const approved=ok(await send(path+'/approve',cookie,{rev:current.rev}))
 assert.equal(approved.plan.approved,true)
 const fresh=ok(await send(path,cookie))
 assert.deepEqual(fresh.plan.tasks.map(t=>t.id),current.plan.tasks.map(t=>t.id))
 assert.deepEqual(ok(await send(prefix+'/'+old.id,cookie)).plan,old.plan)
 for(const table of ['market_tasks','market_deposits','market_reward_holds'])
   assert.equal(d.prepare('SELECT COUNT(*) n FROM '+table).get().n,0)
})

test('a saved two-poster draft expands on request, keeps its terms and budget, and writes no job or invoice',async()=>{
 const {d,send}=fixture(),owner=(await send('session','',{})).cookie,other=(await send('session','',{})).cookie
 const c=ok(await send('planner/campaigns',owner,{guideId:'wlc-2023-es',goal:'Design one poster and place 3 posters in Venezuela.',budgetSats:5200}))
 const path='planner/campaigns/'+c.id,base=ok(await send(path,owner))
 assert.deepEqual(base.plan.tasks.map(t=>t.id),['design','place'])
 assert.equal(base.canExpandFamily,true)
 const previewPath=path+'/expand-family',body={rev:base.rev}
 assert.equal((await send(previewPath,other,body)).status,404)
 const preview=ok(await send(previewPath,owner,body))
 assert.ok(preview.token)
 assert.equal(preview.rev,base.rev)
 assert.equal(preview.plan.tasks.length,5)
 assert.deepEqual(preview.plan.tasks.slice(0,2),base.plan.tasks)
 assert.equal(preview.plan.budgetSats,base.plan.budgetSats)
 assert.equal(preview.economics.fits,false)
 assert.equal(preview.economics.shortfallSats,preview.economics.totalSats-base.plan.budgetSats)
 assert.deepEqual(ok(await send(path,owner)).plan,base.plan)
 const apply={rev:base.rev,token:preview.token}
 assert.equal((await send(path+'/apply',other,apply)).status,404)
 const applied=ok(await send(path+'/apply',owner,apply))
 const saved=ok(await send(path,owner))
 assert.equal(saved.rev,applied.rev)
 assert.equal(saved.canExpandFamily,false)
 assert.deepEqual(saved.plan.tasks,preview.plan.tasks)
 assert.equal(saved.plan.budgetSats,5200)
 assert.equal((await send(previewPath,owner,{rev:saved.rev})).status,409)
 assert.equal((await send(path+'/approve',owner,{rev:saved.rev})).status,422)
 for(const table of ['market_tasks','market_deposits','market_reward_holds'])
   assert.equal(d.prepare('SELECT COUNT(*) n FROM '+table).get().n,0)
})
