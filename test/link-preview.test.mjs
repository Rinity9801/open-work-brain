import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import front from '../front/entry.js'

const origin='https://brain.openwork.works',pub=new URL('../public/',import.meta.url)
const tags=html=>Object.fromEntries([...html.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)">/g)].map(m=>[m[1],m[2]]))
// Width and height from a JPEG's start-of-frame segment.
function jpegSize(b){
 assert.equal(b.readUInt16BE(0),0xffd8)
 for(let i=2;i<b.length;i+=2+b.readUInt16BE(i+2))if(b[i+1]>=0xc0&&b[i+1]<=0xc3)return [b.readUInt16BE(i+7),b.readUInt16BE(i+5)]
}
// The Brain serves the job board at /market and the League at /, as in production; anything else is a file in public/.
const brain=[],env={BRAIN:{fetch:async r=>{
 const p=new URL(r.url).pathname;brain.push(p)
 const page={'/market':'market.html','/':'index.html'}[p]
 if(page)return new Response(fs.readFileSync(new URL(page,pub)),{headers:{'content-type':'text/html; charset=utf-8','content-length':'1','etag':'"old"'}})
 return fs.existsSync(new URL('.'+p,pub))?new Response(fs.readFileSync(new URL('.'+p,pub)),{headers:{'content-type':'image/jpeg'}}):new Response('Not found',{status:404})
}}}
const invite={url:origin+'/join/venezuela',title:'Coloca un afiche por la libertad de los presos políticos',image:'/preview-venezuela.jpg',locale:'es_VE'}
const pages=[
 ['/',{url:origin+'/',title:'OpenWork · Freedom to earn.',image:'/preview-openwork.jpg',locale:'en_US'},'/market'],
 ['/league',{url:origin+'/league',title:'OpenWork · League',image:'/preview-league.jpg',locale:'en_US'},'/'],
 ['/join/venezuela',invite,'/market'],['/join/venezuela/',invite,'/market'],['/join/caracas',invite,'/market']]

test('the job board, the League and the Venezuela invite each have their own link preview, with a public 1200×630 image',async()=>{
 for(const [path,want,served] of pages){
  brain.length=0
  const r=await front.fetch(new Request(origin+path),env),html=await r.text(),t=tags(html)
  assert.equal(r.status,200,path);assert.deepEqual(brain,[served],path)
  assert.equal((html.match(/property="og:title"/g)||[]).length,1,path)
  assert.deepEqual({url:t['og:url'],title:t['og:title'],image:new URL(t['og:image']).pathname,locale:t['og:locale']},want,path)
  assert.equal(new URL(t['og:image']).origin,origin)
  assert.ok(t['og:description'].length>=80&&t['og:description']===t.description,path)
  assert.ok(t['og:image:alt'].length>20);assert.equal(t['twitter:card'],'summary_large_image')
  assert.deepEqual([t['og:image:width'],t['og:image:height'],t['og:image:type']],['1200','630','image/jpeg'])
  // Preview apps are not signed in: the image must load even while paid work is closed.
  const img=await front.fetch(new Request(t['og:image']),env),bytes=Buffer.from(await img.arrayBuffer())
  assert.equal(img.status,200,t['og:image']);assert.deepEqual(jpegSize(bytes),[1200,630]);assert.ok(bytes.length<300_000,'small enough for WhatsApp')
 }
})

test('the Venezuela invite is the job board itself, not a redirect, and keeps every other part of the page',async()=>{
 const board=await (await front.fetch(new Request(origin+'/'),env)).text()
 for(const method of ['GET','HEAD']){
  const r=await front.fetch(new Request(origin+'/join/venezuela',{method}),env)
  assert.equal(r.status,200);assert.equal(r.headers.get('location'),null);assert.match(r.headers.get('content-type'),/^text\/html/)
  // The Brain's length and validator describe the board, not this page.
  assert.equal(r.headers.get('content-length'),null);assert.equal(r.headers.get('etag'),null)
  if(method==='GET'){
   const page=await r.text(),strip=s=>s.replace(/<!-- preview -->[\s\S]*?<!-- \/preview -->/,'')
   assert.equal(strip(page),strip(board));assert.match(page,/US\$1 en bitcoin por Lightning, hasta US\$5 por persona/)
  }
 }
 // Other methods and responses that are not the page pass through unchanged.
 assert.equal((await front.fetch(new Request(origin+'/join/venezuela',{method:'POST'}),{BRAIN:{fetch:()=>new Response('{}',{headers:{'content-type':'application/json'}})}})).status,503)
 const missing=await front.fetch(new Request(origin+'/join/venezuela'),{BRAIN:{fetch:()=>new Response('Down',{status:500,headers:{'content-type':'text/html'}})}})
 assert.equal(missing.status,500);assert.equal(await missing.text(),'Down')
})
