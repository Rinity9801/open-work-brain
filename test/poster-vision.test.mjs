import test from 'node:test'
import assert from 'node:assert/strict'
import {posterModel,posterVerdict,judgePoster} from '../src/poster-vision.js'
// A synthetic 24×24 JPEG fixture. No person, account or place data.
const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/wAALCAAYABgBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APMtI/hrudI/hrutI/hrwzSP4a7nSP4a7rSP4a8M0j+Gu50j+Gu60j+Gv//Z','base64')
const valid={message:'qualifies',display:'mounted'}
test('accepts qualifying original designs; unclear content or mounting requires review',()=>{
 assert.equal(posterVerdict(valid).status,'pass')
 for(const x of [{message:'unclear'},{display:'unclear'},{display:'maybe'},{unexpected:true}])assert.equal(posterVerdict({...valid,...x}).status,'review')
 for(const x of [{message:'unrelated'},...['screen','held','digital','absent','freestanding'].map(display=>({display}))])assert.equal(posterVerdict({...valid,...x}).status,'reject')
})
const goodRaw={choices:[{finish_reason:'stop',message:{content:JSON.stringify(valid)}}]}
const env=run=>({AI:{run},ASSETS:{fetch(){throw Error('No example artwork should be fetched')}}})
test('judge receives exactly one sanitized photo; no reference, coordinates or identity',async()=>{
 const secret=Buffer.from('private-test-gps-comment'),len=secret.length+2,bytes=Buffer.concat([jpeg.subarray(0,2),Buffer.from([255,254,len>>8,len&255]),secret,jpeg.subarray(2)])
 let called=0;const ai=env(async(name,payload)=>{called++;assert.equal(name,posterModel);const content=payload.messages[1].content
 assert.equal(content.length,2);assert.match(content[0].text,/standalone.*Freedom/);assert.match(content[0].text,/handmade/);assert.match(content[0].text,/Libertad/);assert.match(content[0].text,/unrelated/i)
 const data=Buffer.from(content[1].image_url.url.split(',')[1],'base64')
 assert.equal(data.indexOf(secret),-1);assert.equal(data.indexOf('JFIF'),-1);assert.equal(data[0],255);return goodRaw})
 const r=await judgePoster(ai,bytes);assert.equal(called,1);assert.equal(r.status,'pass')
})
test('missing binding, bad JPEG, old schema, malformed output, truncation and outages defer to human review',async()=>{
 let called=0;const count=()=>{called++;return goodRaw}
 for(const args of [[{},jpeg],[env(count),new Uint8Array(40)]])assert.equal((await judgePoster(...args)).status,'review')
 assert.equal(called,0)
 for(const response of [{response:'yes'},{response:JSON.stringify({design:'same',display:'mounted'})},{choices:[{finish_reason:'length',message:{content:JSON.stringify(valid)}}]},null]){
  assert.equal((await judgePoster(env(()=>response),jpeg)).status,'review')
 }
 assert.equal((await judgePoster(env(()=>{throw Error('down')}),jpeg)).status,'review')
})

test('Inconclusive mounting, unreadable text and a provider failure have distinct retry advice',async()=>{
 assert.match(posterVerdict({message:'qualifies',display:'unclear'}).reason,/message qualifies/i)
 assert.match(posterVerdict({message:'unclear',display:'mounted'}).reason,/clearer photo of the words/i)
 assert.match((await judgePoster(env(()=>{throw Error('offline')}),jpeg)).reason,/service/)
 assert.equal((await judgePoster(env(()=>({response:valid})),jpeg)).status,'pass')
})
