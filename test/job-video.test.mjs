import test from 'node:test'
import assert from 'node:assert/strict'
import {jobVideo} from '../src/job-video.js'
test('Video supports mobile byte probes, mid-clip seeks, suffixes and unsatisfiable ranges',async()=>{
 for(const [range,status,want] of [['bytes=0-1',206,'01'],['bytes=4-',206,'456789'],['bytes=-2',206,'89'],['bytes=10-',416,'']]){
 const r=await jobVideo(new Request('https://worker/caracas-brief.mp4',{headers:{range}}),{fetch:req=>{assert.equal(req.headers.has('range'),false);return new Response('0123456789')}});assert.equal(r.status,status);assert.equal(await r.text(),want)
 }
})
