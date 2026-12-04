import assert from 'node:assert/strict'
import worker from '../../src/worker.js'
import front from '../../front/entry.js'

// Use the same anonymous, paused-market edge route as a spectator. Only the DB is bound.
export async function assertVenueCount(DB,count){
 const changes=()=>DB.prepare('SELECT total_changes() AS n').first('n')
 const before=await changes()
 const req=new Request('https://brain.openwork.works/api/venue/approvals')
 const response=await front.fetch(req,{BRAIN:{fetch:r=>worker.fetch(r,{DB})}})
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.equal(response.headers.get('set-cookie'),null)
 assert.deepEqual(await response.json(),{count})
 assert.equal(await changes(),before)
}
