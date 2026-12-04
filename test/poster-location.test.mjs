import {test} from 'node:test'
import assert from 'node:assert/strict'
import {locate,posterAreaIssue} from '../public/poster-ui.js'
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

test('poster checks distinguish an uncertain border fix from a point outside the area',async()=>{
 const rule={areas:[{lat:10,lng:-66,radius:50}]},centre={lat:10,lng:-66,accuracy:5}
 assert.equal(await posterAreaIssue(rule,centre),null)
 assert.match(translate(await posterAreaIssue(rule,{...centre,accuracy:51}),'en'),/accuracy circle crosses/)
 assert.match(translate(await posterAreaIssue(rule,{...centre,lat:9}),'en'),/outside the area shown/)
})

test('coarse GPS states the measured accuracy and the requirement in both languages',async()=>{
 const geo={getCurrentPosition:ok=>ok(pos(0,300.1)),watchPosition:()=>1,clearWatch(){}}
 await assert.rejects(locate(geo,15),e=>e.message.includes('301 m')&&translate(e.message,'en').includes('301 m. It needs to be 100 m or better.'))
})
test('phone errors are distinguished from an outside reading',async()=>{
 for(const [code,feedback] of [[2,'Location Services'],[3,'GPS timed out']]){
  const geo={getCurrentPosition:(ok,err)=>err({code}),watchPosition:()=>1,clearWatch(){}}
  await assert.rejects(locate(geo,15),e=>translate(e.message,'en').includes(feedback))
 }
})

test('a Venezuelan coastal boundary reading counts neither as a valid poster fix nor a foreign fix',async()=>{
 const {venezuelaLocation}=await import('../public/poster-geo.js'),{venezuelaPolygons}=await import('../public/venezuela-data.js')
 const [lng,lat]=venezuelaPolygons[0][0][0]
 assert.equal(venezuelaLocation(lat,lng,50),'boundary')
 assert.match(translate(await posterAreaIssue({city:'venezuela'},{lat,lng,accuracy:50}),'en'),/accuracy circle crosses/)
 assert.equal(venezuelaLocation(10.5,-66.9,20),'inside')
 assert.equal(venezuelaLocation(37.8,-122.4,20),'outside')
})
