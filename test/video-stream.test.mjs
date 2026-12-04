import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createVideoInspector, sniffVideoType} from '../src/video-stream.js'

const file = name => fs.readFileSync(new URL('./fixtures/'+name, import.meta.url))
const phone = name => file('phone-video/'+name)
function inspect(bytes, stride = 1024) {
 const inspector = createVideoInspector()
 try {
  inspector.push(new Uint8Array())
  for (let i = 0; i < bytes.length; i += stride) inspector.push(bytes.subarray(i, i+stride))
 } catch { assert.equal(inspector.finish(), null); return null }
 return inspector.finish()
}

test('real phone formats retain a single MIME across fragmented headers and frames', () => {
 const recordings = [
  [file('first-impression.mp4'), 'video/mp4'], [phone('faststart.mp4'), 'video/mp4'],
  [phone('blue.mov'),'video/quicktime'], [phone('blue.3gp'),'video/3gpp'],
  [phone('blue.3g2'),'video/3gpp2'], [phone('blue.webm'),'video/webm'],
  [phone('recording.webm'),'video/webm'],
 ]
 for (const [bytes,mime] of recordings) {
  assert.equal(sniffVideoType(bytes.subarray(0,3)),null)
  assert.equal(sniffVideoType(bytes.subarray(0,mime==='video/webm'?4:12)),mime)
  for (const chunk of [1,2,3,5,7,8,13,64,256,bytes.length]) assert.equal(inspect(bytes,chunk),mime)
 }
 const fast = phone('faststart.mp4'), late = phone('blue.mov')
 assert(fast.indexOf('moov') < fast.indexOf('mdat'))
 assert(late.indexOf('moov') > late.indexOf('mdat'))
})

test('rejects incomplete containers, audio-only handlers, wrong DocType and missing video blocks', () => {
 for (const bytes of [phone('blue.mov'),phone('blue.webm'),phone('faststart.mp4')]) {
  assert.equal(inspect(bytes.subarray(0,bytes.length-1)), null)
  assert.equal(inspect(bytes.subarray(0,14)), null)
 }
 const noHandler = phone('blue.mov')
 const handler = noHandler.indexOf('hdlr') + 12
 assert.equal(noHandler.toString('ascii',handler,handler+4),'vide')
 noHandler.write('soun',handler)
 assert.equal(inspect(noHandler),null)
 const noMedia = phone('faststart.mp4')
 noMedia.write('free',noMedia.indexOf('mdat'))
 assert.equal(inspect(noMedia),null)
 const badDoc = phone('blue.webm')
 badDoc.write('xxxx',badDoc.indexOf('webm'))
 assert.equal(inspect(badDoc,2),null)
 // Being able to guess the format is insufficient to accept it.
 assert.equal(sniffVideoType(badDoc), 'video/webm')
 assert.equal(inspect(Buffer.from('ordinary text')),null)
})

const asBytes = s => Buffer.from(s,'hex')
function node(id, ...items) {
 const data = Buffer.concat(items)
 assert(data.length < 127)
 return Buffer.concat([asBytes(id),Buffer.of(128+data.length),data])
}
const open = (id,...children) => Buffer.concat([asBytes(id),Buffer.of(255),...children])
const ebml = node('1a45dfa3',node('4282',Buffer.from('webm')))
const track = (number,type) => node('ae',node('d7',Buffer.of(number)),node('83',Buffer.of(type)))
const tracks = node('1654ae6b',track(1,1),track(2,2))
const block = (track, id='a3', payload='aa') => node(id,asBytes('8'+track+'000080'+payload))
const webm = (...children) => Buffer.concat([ebml,open('18538067',...children)])
test('matches a nonempty block to its actual video track across streamed clusters', () => {
 assert.equal(inspect(webm(tracks,open('1f43b675',block(2))),1),null)
 assert.equal(inspect(webm(tracks,open('1f43b675',block(2)),open('1f43b675',block(1))),2),'video/webm')
 assert.equal(inspect(webm(tracks,open('1f43b675',node('a0',block(1,'a1')))),3),'video/webm')
 assert.equal(inspect(webm(tracks,open('1f43b675',block(1,'a3','')))),null)
 assert.equal(inspect(webm(node('1654ae6b',track(1,2)),open('1f43b675',block(1)))),null)
 assert.equal(inspect(webm(tracks,node('ec',block(1)))),null)
 assert.equal(inspect(Buffer.concat([webm(tracks,open('1f43b675',block(1))),Buffer.of(0xa3,0x86,0x81)])),null)
})

test('checks extended-size ISO headers and streams a large final media box using fixed chunks', () => {
 const original=phone('faststart.mp4'), at=original.indexOf('mdat')-4
 const extended=Buffer.concat([Buffer.of(0,0,0,1),Buffer.from('ftyp'),Buffer.alloc(8),original.subarray(8)])
 extended.writeBigUInt64BE(BigInt(original.readUInt32BE(0)+8),8)
 assert.equal(sniffVideoType(extended.subarray(0,19)),null)
 assert.equal(sniffVideoType(extended.subarray(0,20)),'video/mp4')
 assert.equal(inspect(extended,1),'video/mp4')
 extended.writeBigUInt64BE(0n,8)
 assert.equal(inspect(extended),null)
 const inspector=createVideoInspector()
 inspector.push(original.subarray(0,at))
 inspector.push(asBytes('000000006d646174')) // Final box extends to EOF.
 const slice=new Uint8Array(64*1024)
 for(let i=0;i<2048;i++) inspector.push(slice)
 assert.equal(inspector.finish(),'video/mp4')
 assert.equal(inspector.finish(),'video/mp4')
 assert.throws(()=>inspector.push(slice))
 const short=createVideoInspector()
 short.push(original.subarray(0,at))
 short.push(asBytes('000000006d646174'))
 assert.equal(short.finish(),null)
})
