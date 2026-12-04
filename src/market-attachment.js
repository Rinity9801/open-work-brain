import {createVideoInspector} from './video-stream.js'

import {largeVideoLimit} from './video-parts.js'

export const taskFileType='application/vnd.openwork.task-file'
export const maxFileBytes=64*1024*1024
const maxJson=32768
const sizeError='Choose a file up to 64 MiB, or paste an HTTPS link.'
const typeError='Choose a JPEG, PNG, WebP, HEIC, HEIF, MP4, MOV, WebM, 3GP, PDF or text file, or paste an HTTPS link.'
const incomplete='The upload was incomplete. Try again.'
const badHeader='The attachment details could not be read. Choose the file again.'
export const storageError='The attachment could not be saved. Try again.'
export const objectKey=id=>'market-attachments/'+id
const extensions={jpg:'image/jpeg',jpeg:'image/jpeg',jfif:'image/jpeg',png:'image/png',webp:'image/webp',heic:'image/heic',heif:'image/heif',heics:'image/heic-sequence',heifs:'image/heif-sequence',mp4:'video/mp4',m4v:'video/mp4',mov:'video/quicktime',webm:'video/webm','3gp':'video/3gpp','3gpp':'video/3gpp','3g2':'video/3gpp2','3gp2':'video/3gpp2','3gpp2':'video/3gpp2',pdf:'application/pdf',txt:'text/plain'}
const types=new Set(Object.values(extensions))
const aliases={'image/jpg':'image/jpeg','image/pjpeg':'image/jpeg','video/x-m4v':'video/mp4','video/mov':'video/quicktime','video/x-quicktime':'video/quicktime','video/3gp':'video/3gpp','video/3g2':'video/3gpp2'}
const ascii=b=>String.fromCharCode(...b)

export function fileMetadata(f,fail,videoOnly=false){
 if(!f||typeof f!=='object'||typeof f.name!=='string'||!f.name.trim()||f.name.trim().length>150||/[\\/\p{Cc}\p{Cs}]/u.test(f.name))fail(400,'Choose a file with a valid name.')
 if(!Number.isSafeInteger(f.size)||f.size<(videoOnly?32:1)||f.size>(videoOnly?largeVideoLimit:maxFileBytes))fail(413,videoOnly?'Choose a video up to 900 MB.':sizeError)
 const name=f.name.trim(),hint=typeof f.mime==='string'?f.mime.split(';')[0].trim().toLowerCase():''
 const mime=!hint||hint==='application/octet-stream'||hint==='binary/octet-stream'?extensions[name.split('.').pop().toLowerCase()] : (aliases[hint]||hint)
 if(videoOnly&&(!types.has(mime)||!mime.startsWith('video/')))fail(415,'Choose an MP4, MOV, WebM or 3GP file with a video track.')
 if(!types.has(mime))fail(415,typeError)
 return {name,mime,size:f.size}
}

function checkImageOrPdf(head,mime,size){
 const s=ascii(head)
 if(mime==='image/jpeg')return s.startsWith('\xff\xd8\xff')
 if(mime==='image/png')return s.startsWith('\x89PNG\r\n\x1a\n')
 if(mime==='image/webp')return s.startsWith('RIFF')&&s.slice(8,12)==='WEBP'
 if(mime==='application/pdf')return s.startsWith('%PDF-')
 // Check brands in the ftyp box only. HEIC is the HEVC subset of HEIF.
 if(head.length<16||s.slice(4,8)!=='ftyp')return false
 const n=new DataView(head.buffer,head.byteOffset,4).getUint32(0)
 if(n<16||n>size||n%4)return false
 const brands=[s.slice(8,12)]
 for(let i=16;i+4<=Math.min(head.length,n);i+=4)brands.push(s.slice(i,i+4))
 const seq=brands.some(b=>['hevc','hevx','hevm','hevs','msf1'].includes(b))
 const hevc=brands.some(b=>['heic','heix','heim','heis','hevc','hevx','hevm','hevs'].includes(b))
 if(mime==='image/heic-sequence')return seq&&hevc
 if(mime==='image/heif-sequence')return seq
 if(mime==='image/heic')return hevc
 return mime==='image/heif'&&(hevc||brands.includes('mif1')||seq)
}

// Only the JSON header and a short signature are collected. Remainders of
// network chunks stay with the reader, including file bytes coalesced with JSON.
export async function openAttachment(req,fail){
 const reader=req.body?.getReader()
 if(!reader)fail(400,badHeader)
 const close=async()=>{try{await reader.cancel()}catch{}finally{reader.releaseLock()}}
 let tail
 const next=async()=>{
  if(tail?.length){const b=tail;tail=null;return b}
  try{for(;;){const {value,done}=await reader.read();if(done)return null;if(value.length)return value}}
  catch{fail(400,incomplete)}
 }
 const take=async(n,error)=>{
  const out=new Uint8Array(n)
  for(let i=0;i<n;){const b=await next();if(!b)fail(400,error)
   const count=Math.min(b.length,n-i);out.set(b.subarray(0,count),i);i+=count
   if(count<b.length)tail=b.subarray(count)
  }
  return out
 }
 try{
  const n=new DataView((await take(4,badHeader)).buffer).getUint32(0)
  if(n<2||n>maxJson)fail(400,badHeader)
  const raw=await take(n,badHeader)
  let meta
  try{meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw))}catch{fail(400,badHeader)}
  if(!meta||typeof meta!=='object'||Array.isArray(meta))fail(400,badHeader)
  const file=fileMetadata(meta.file,fail)
  const length=req.headers.get('content-length')
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)!==4+n+file.size))fail(400,incomplete)
  return {meta,file,async close(){
   // Finish a bounded, validated upload even on early rejection so mobile
   // browsers receive the error response instead of a connection reset.
   try{let left=file.size;for(let b;left>=0&&(b=await next());)left-=b.length}catch{}
   finally{await close()}
  },async drain(){
   // HTTP/1.1 intermediaries can reset an in-flight upload if we respond
   // without consuming its body. Receipts must survive a lost first response.
   let total=0
   for(let b;(b=await next());){total+=b.length;if(total>file.size)fail(400,incomplete)}
   if(total!==file.size)fail(400,incomplete)
  },async store(bucket,key){
   if(!bucket)fail(503,storageError)
   let head=await take(Math.min(256,file.size),incomplete)
   const video=file.mime.startsWith('video/')?createVideoInspector():null
   const decoder=file.mime==='text/plain'?new TextDecoder('utf-8',{fatal:true}):null
   const invalid=()=>fail(415,typeError)
   if(!video&&!decoder&&!checkImageOrPdf(head,file.mime,file.size))invalid()
   let sent=0,validationError
   const source=new ReadableStream({async pull(controller){
    try{
     const b=head||await next();head=null
     if(!b||b.length>file.size-sent)fail(400,incomplete)
     sent+=b.length
     if(video){try{video.push(b)}catch{invalid()}}
     if(decoder){
      for(let i=0;i<b.length;i+=65536){
       let s;try{s=decoder.decode(b.subarray(i,i+65536),{stream:true})}catch{invalid()}
       if(/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/.test(s))invalid()
      }
     }
     if(sent===file.size){
      if(await next())fail(400,incomplete)
      if(video&&video.finish()!==file.mime)invalid()
      if(decoder){try{decoder.decode()}catch{invalid()}}
      controller.enqueue(b);controller.close()
     }else controller.enqueue(b)
    }catch(e){validationError=e;controller.error(e)}
   }},{highWaterMark:0})
   // The real R2 binding requires a stream with a known byte length.
   const stream=typeof FixedLengthStream==='function'?new FixedLengthStream(file.size):new TransformStream()
   const stop=new AbortController(),pump=source.pipeTo(stream.writable,{signal:stop.signal})
   const put=Promise.resolve().then(()=>bucket.put(key,stream.readable,{httpMetadata:{contentType:'application/octet-stream'}}))
   try{await Promise.all([put,pump])}
   catch{
    stop.abort();await stream.readable.cancel().catch(()=>{})
    await Promise.allSettled([put,pump])
    if(validationError)throw validationError
    fail(503,storageError)
   }
  }}
 }catch(e){await close();throw e}
}

// A successful atomic D1 batch removes the staging receipt. That prevents
// cleanup from deleting a committed attachment after a lost database reply.
export async function discardAttachment(env,id,before=Number.MAX_SAFE_INTEGER){
 const claimed=await env.DB.prepare('UPDATE market_file_staging SET created=0 WHERE id=? AND created<=? RETURNING id').bind(id,before).first('id')
 if(!claimed)return
 await env.IMPRESSION_VIDEOS.delete(objectKey(id))
 await env.DB.prepare('DELETE FROM market_file_staging WHERE id=? AND created=0').bind(id).run()
}
export async function pruneAttachments(env,now=Date.now()){
 if(!env.IMPRESSION_VIDEOS)return
 const cutoff=now-24*3600000
 const {results}=await env.DB.prepare('SELECT id FROM market_file_staging WHERE created<=? ORDER BY created LIMIT 12').bind(cutoff).all()
 for(const {id} of results)await discardAttachment(env,id,cutoff)
}
