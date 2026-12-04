import {createVideoInspector,sniffVideoType} from './video-stream.js'

export const videoLimit=96*1024*1024
export function videoSizeMessage(bytes){
 const size=bytes%1_000_000===0?(bytes/1_000_000)+' MB':(bytes/1048576)+' MiB'
 return 'Choose a video up to '+size+'.'
}

// A phone sends the file directly. Its explicit size also works behind a proxy
// that omits Content-Length. Always enforce that size against the actual stream.
export async function storeVideo(req,bucket,key,fail,maxBytes=videoLimit){
 const length=req.headers.get('content-length'),hint=req.headers.get('x-openwork-video-bytes')
 const parse=s=>s!==null&&/^\d+$/.test(s)?Number(s):NaN
 const n=parse(length??hint)
 if(length!==null&&hint!==null&&n!==parse(hint))fail(400,'The video size changed. Choose it again.')
 if(!Number.isSafeInteger(n)||n<32||n>maxBytes)fail(413,videoSizeMessage(maxBytes))
 const reader=req.body?.getReader()
 if(!reader)fail(400,'Choose a video.')
 const invalid=()=>fail(415,'Choose an MP4, MOV, WebM or 3GP file with a video track.')
 const sizeError=()=>fail(400,'The upload was incomplete. Try again.')
 const read=()=>reader.read().catch(sizeError)
 const stop=()=>reader.cancel().catch(()=>{})
 const first=[],prefix=new Uint8Array(32)
 let used=0,total=0
 try{
  while(used<prefix.length){
   const {done,value}=await read()
   if(done)sizeError()
   if(!value.length)continue
   if(value.length>n-total)sizeError()
   first.push(value);total+=value.length
   const part=value.subarray(0,prefix.length-used)
   prefix.set(part,used);used+=part.length
  }
  const mime=sniffVideoType(prefix)
  if(!mime)invalid()
  const inspector=createVideoInspector()
  let pos=0,next=0
  const source=new ReadableStream({
   async pull(controller){
    let chunk
    if(next<first.length){chunk=first[next];first[next++]=null}
    else{const part=await read();if(part.done)sizeError();chunk=part.value}
    pos+=chunk.byteLength
    if(pos>n)sizeError()
    try{inspector.push(chunk)}catch{invalid()}
    // Validate before releasing the last bytes to storage or recording a spot.
    if(pos===n){
     if(!(await read()).done)sizeError()
     let result
     try{result=inspector.finish()}catch{invalid()}
     if(result!==mime)invalid()
     controller.enqueue(chunk);controller.close()
    }else controller.enqueue(chunk)
   },
   cancel:stop,
  },{highWaterMark:0})
  // R2 accepts a stream of known length. Transfer under backpressure instead
  // of loading an entire camera recording into the Worker's memory.
  const stream=typeof FixedLengthStream==='function'?new FixedLengthStream(n):new TransformStream()
  const abort=new AbortController()
  const pump=source.pipeTo(stream.writable,{signal:abort.signal})
  const save=Promise.resolve().then(()=>bucket.put(key,stream.readable,{httpMetadata:{contentType:mime}}))
  try{await Promise.all([pump,save])}
  catch(e){
   abort.abort()
   await stream.readable.cancel().catch(()=>{})
   await Promise.allSettled([pump,save])
   throw e
  }
 }finally{await stop();reader.releaseLock()}
}

// Saved copies get a real name and extension, such as testimonial-2026-12-03-ab12cd34.mp4, instead of "video".
// ?download=1 asks the browser to save the file rather than play it.
const extensions={'video/mp4':'mp4','video/quicktime':'mov','video/webm':'webm','video/3gpp':'3gp','video/3gpp2':'3g2'}
export async function playVideo(req,bucket,key,name='video'){
 const headers={'cache-control':'private, no-store','cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff','accept-ranges':'bytes'}
 const meta=await bucket.head(key);if(!meta)return new Response(null,{status:404})
 headers['content-disposition']=(new URL(req.url).searchParams.get('download')==='1'?'attachment':'inline')+'; filename="'+(String(name).replace(/[^\w.-]/g,'')||'video')+'.'+(extensions[meta.httpMetadata?.contentType]||'mp4')+'"'
 let start=0,end=meta.size-1;const range=req.headers.get('range')
 if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(m&&(m[1]||m[2])){start=m[1]?Number(m[1]):Math.max(0,meta.size-Number(m[2]));if(m[1]&&m[2])end=Math.min(end,Number(m[2]))}else start=meta.size
 if(start>end)return new Response(null,{status:416,headers:{...headers,'content-range':'bytes */'+meta.size}})
 headers['content-range']=`bytes ${start}-${end}/${meta.size}`}
 headers['content-type']=meta.httpMetadata.contentType;headers['content-length']=String(end-start+1)
 const obj=await bucket.get(key,{range:{offset:start,length:end-start+1}})
 return new Response(obj?.body,{status:obj?(range?206:200):404,headers})
}
