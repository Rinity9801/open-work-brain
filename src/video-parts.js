export const partBytes=16*1024*1024,largeVideoLimit=900_000_000
export const parts=u=>Math.ceil(u.bytes/partBytes)
export const expected=(u,i)=>Math.min(partBytes,u.bytes-(i-1)*partBytes)

// Keep only a single camera slice in memory. The full recording uses backpressure.
export async function exactSlice(req,n,stop){
 const length=req.headers.get('content-length')
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)!==n))stop()
 const reader=req.body?.getReader()
 if(!reader)stop()
 const out=new Uint8Array(n);let used=0
 try{
  while(true){const x=await reader.read();if(x.done)break
   if(x.value.byteLength>n-used)stop()
   out.set(x.value,used);used+=x.value.byteLength
  }
  if(used!==n)stop()
  return out
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
export function joined(bucket,u,fail,partKey){
 let i=1,r
 return new ReadableStream({
  async pull(c){
   for(;;){
    if(!r){
     if(i>parts(u)){c.close();return}
     const obj=await bucket.get(partKey(u.id,i))
     if(!obj||obj.size!==expected(u,i))fail(400,'Some video data is missing. Retry the upload.')
     r=obj.body.getReader();i++
    }
    const x=await r.read()
    if(x.done){r.releaseLock();r=null;continue}
    c.enqueue(x.value);return
   }
  },async cancel(){if(r){await r.cancel().catch(()=>{});r.releaseLock();r=null}}
 },{highWaterMark:0})
}

// Parts are immutable. A lost response may replay identical bytes only.
export async function putVideoPart(bucket,key,bytes){
 const size=bytes.byteLength,digest=await crypto.subtle.digest('SHA-256',bytes)
 const sha=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
 const saved=await bucket.put(key,bytes,{onlyIf:new Headers({'If-None-Match':'*'}),sha256:digest,customMetadata:{sha}})
 if(saved)return true
 const previous=await bucket.head(key)
 return previous?.size===size&&previous.customMetadata?.sha===sha
}
