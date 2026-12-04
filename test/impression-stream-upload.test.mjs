import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {storeVideo,videoLimit} from '../src/impression-video.js'

const clip=readFileSync(new URL('./fixtures/first-impression.mp4',import.meta.url))
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
function request(bytes,headers){
 const input=new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=17)c.enqueue(bytes.subarray(i,i+17));c.close()}})
 return new Request('https://local/api/impressions/submit',{method:'POST',headers,body:input,duplex:'half'})
}
function sink(){const files=[];return {files,put:async(k,body,{httpMetadata})=>{const bytes=Buffer.from(await new Response(body).arrayBuffer());files.push({k,bytes,...httpMetadata})}}}
test('a mobile upload without Content-Length stores the selected bytes and detected content type',async()=>{
 const bucket=sink()
 await storeVideo(request(clip,{'x-openwork-video-bytes':String(clip.length),'content-type':'application/octet-stream'}),bucket,'clip',fail)
 assert.deepEqual(bucket.files,[{k:'clip',bytes:clip,contentType:'video/mp4'}])
})
test('an interrupted or inconsistent mobile transfer never completes a stored object',async()=>{
 const bucket=sink()
 for(const [chunk,headers,status] of [
  [clip.subarray(0,clip.length-1),{'content-length':String(clip.length)},400],
  [clip,{'content-length':String(clip.length-1)},400],
  [clip,{'content-length':String(clip.length),'x-openwork-video-bytes':'123'},400],
  [clip,{'x-openwork-video-bytes':String(videoLimit+1)},413],
 ]){
  await assert.rejects(storeVideo(request(chunk,headers),bucket,'clip',fail),e=>e.status===status)
 }
 assert.equal(bucket.files.length,0)
})
test('a storage outage ends the upload without waiting for a full clip', {timeout:5000},async()=>{
 const bucket={put:async()=>{throw Error('storage unavailable')}}
 await assert.rejects(storeVideo(request(clip,{'content-length':String(clip.length)}),bucket,'clip',fail),/storage unavailable/)
})
