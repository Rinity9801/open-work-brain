import {test} from 'node:test'
import assert from 'node:assert/strict'
import {locate} from '../public/poster-ui.js'
import {translate} from '../public/language.js'
const pos=(age=0,accuracy=8)=>({coords:{latitude:37,longitude:-122,accuracy},timestamp:Date.now()-age})
test('fresh location on first reading needs no watch',async()=>{
 assert.deepEqual(await locate({getCurrentPosition:ok=>ok(pos()),watchPosition:()=>assert.fail()}),{lat:37,lng:-122,accuracy:8})
})
test('stale and imprecise readings followed by a fresh position resolve once and stop watching',async()=>{
 let clears=0
 const result=await locate({getCurrentPosition:ok=>ok(pos(120000)),watchPosition(ok){queueMicrotask(()=>{ok(pos(0,300));ok(pos());ok(pos())});return 9},clearWatch(id){assert.equal(id,9);clears++}})
 assert.equal(result.accuracy,8);assert.equal(clears,1)
})
test('stale or missing timestamps never satisfy the check; timeout is translated',async()=>{
 for(const timestamp of [NaN,(Date.now()-120000)*1000,(Date.now()+120000)*1000,Date.now()-120000,Date.now()+120000]){
  let clears=0;await assert.rejects(locate({getCurrentPosition:ok=>ok({...pos(),timestamp}),watchPosition:()=>6,clearWatch(){clears++}},15),e=>translate(e.message,'en').startsWith('Couldn’t get a fresh location.'))
  assert.equal(clears,1)
 }
})
test('denied permission stops immediately',async()=>{
 await assert.rejects(locate({getCurrentPosition:(_,err)=>err({code:1}),watchPosition:()=>assert.fail()}),/Permite la ubicación/)
})

test('WebKit epoch microseconds preserve GPS freshness',async()=>{
 const p=pos();p.timestamp*=1000;assert.equal((await locate({getCurrentPosition:ok=>ok(p),watchPosition:()=>assert.fail()})).accuracy,8)
})
