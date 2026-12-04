// Creates two private fixture drafts and two unsaved proposals on an isolated local preview.
// This smoke never approves, stages, publishes or funds a task.
import assert from 'node:assert/strict';
const origin=new URL(process.argv[2]||'http://127.0.0.1:8787');
assert.ok(origin.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(origin.hostname) && !origin.username && !origin.password,
  'Use a local preview URL.');
const headers={origin:origin.origin,'content-type':'application/json'};
async function call(path,body){
 const r=await fetch(new URL(path,origin.origin),{headers,redirect:'error',...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
 assert.ok(r.ok,path+' returned HTTP '+r.status);
 return r;
}
const s=await call('/api/session',{});headers.cookie=s.headers.get('set-cookie').split(';')[0];
const get=async(p,b)=>(await call('/api/planner/'+p,b)).json();
const guides=await get('guides');assert.ok(guides.guides.some(g=>g.id==='community-2026-en'));
const fixture=async(goal,budgetSats,feeReserveSats)=>get('campaigns',{guideId:'community-2026-en',locale:'en',goal,budgetSats,feeReserveSats});
const propose=(p,instruction)=>get('campaigns/'+p.id+'/propose',{rev:p.rev,instruction});
const poster=await fixture('Prepare a poster for a public noticeboard in Bogotá, Colombia.',7000,200);
assert.equal(poster.provider,'local-ollama');assert.ok(poster.plan.tasks.every(t=>t.instructions.includes('Bogotá, Colombia')));
const priced=await propose(poster,'We already have the Spanish poster. We have 12,000 sats for placements by Friday. Keep worker photos private.');
assert.equal(priced.provider,'local-ollama');assert.deepEqual(priced.plan.tasks.map(t=>t.id),['place']);
assert.equal(priced.plan.tasks[0].qty,11);assert.equal(priced.plan.tasks[0].requiresAsset,true);assert.equal(priced.economics.totalSats,11200);
assert.deepEqual((await get('campaigns/'+poster.id)).plan,poster.plan);
const access=await fixture('Inventory wheelchair access for a public event. Check whether entrances have ramps and whether wheelchairs can pass through the aisles.',8000,150);
assert.equal(access.provider,'local-ollama-draft');assert.match(JSON.stringify(access.plan.tasks),/wheelchair|ramp/i);
const edited=await propose(access,'For the first task, ask the worker to measure the narrowest doorway in centimetres and record the width.');
assert.equal(edited.provider,'local-ollama-revision');assert.match(JSON.stringify(edited.changes),/centim|\bcm\b/i);
assert.equal(edited.plan.tasks[0].rewardSats,access.plan.tasks[0].rewardSats);assert.equal(edited.plan.tasks[0].qty,access.plan.tasks[0].qty);
assert.deepEqual((await get('campaigns/'+access.id)).plan,access.plan);
console.log('Two local drafts and two unsaved proposals verified. No checkout or publication.');
