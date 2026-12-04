import test from 'node:test'
import assert from 'node:assert/strict'
import {listGuides,getGuide,relevantPages,WLC_ID,SAMPLE_ID} from '../src/planner-guides.js'
import {shelfEditions} from '../src/planner-editions.js'
test('hosted shelf comes from reviewed notes even if a private import exists',async()=>{
 const env={PLANNER_GUIDE_CATALOG:'1',PLANNER_PRIVATE_GUIDES:'1',DB:{prepare(){throw new Error('hosted shelf read a private table')}}}
 const guides=await listGuides(env,'signed-in-owner')
 assert.deepEqual(guides.map(g=>g.id),[WLC_ID,...shelfEditions.map(g=>g.id),SAMPLE_ID])
 for(const g of guides){
  assert.equal(g.coverUrl,null);assert.equal(g.indexedPages,0);assert.equal(g.canGenerate,true)
  assert.equal(g.indexStatus,'reviewed-adaptations')
  for(const s of g.sources){assert(s.page>0&&s.page<=g.pages);assert(s.en&&s.es)}
  assert.deepEqual(await relevantPages(env,g,g.sources.slice(0,2).map(s=>s.page),['organize']),g.sources.slice(0,2).map(s=>s.page))
 }
 // Only the two PPST handbooks are offered on the hosted shelf. The other guides
 // stay readable, so campaigns already planned with them still open.
 assert.deepEqual(guides.filter(g=>g.shelf!==false).map(g=>g.id),[WLC_ID,'wlc-after-liberation-en'])
 for(const id of ['hrf-bitcoin-nonprofits-en',SAMPLE_ID])assert.equal((await getGuide(env,id,'signed-in-owner')).shelf,false)
 // A private preview keeps its whole shelf.
 assert.ok((await listGuides({PLANNER_GUIDE_CATALOG:'1',PLANNER_LOCAL:'1'},'signed-in-owner')).every(g=>g.shelf!==false))
 await assert.rejects(getGuide(env,'private-custom','signed-in-owner'),{status:404})
 await assert.rejects(listGuides(env,''),{status:403})
})
