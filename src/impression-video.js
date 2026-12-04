// Accept camera MP4/MOV files with a declared video track and media payload.
export const videoLimit=32*1024*1024
export function videoType(bytes){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),tag=i=>String.fromCharCode(...bytes.subarray(i,i+4))
 let brand='',track=false,data=false,boxes=0
 function scan(start,end,path){
  for(let i=start;i<end;){
   if(++boxes>20000||i+8>end)throw Error()
   let len=v.getUint32(i),header=8;const kind=tag(i+4)
   if(len===1){if(i+16>end||v.getUint32(i+8)!==0)throw Error();len=v.getUint32(i+12);header=16}
   if(!len)len=end-i
   if(len<header||len>end-i)throw Error()
   const p=i+header,next=i+len
   if(!path&&kind==='ftyp'&&next-p>=8)brand=tag(p)
   if(!path&&kind==='mdat'&&next-p>0)data=true
   if(path==='moov/trak/mdia'&&kind==='hdlr'&&p+12<=next&&tag(p+8)==='vide')track=true
   if((!path&&kind==='moov')||(path==='moov'&&kind==='trak')||(path==='moov/trak'&&kind==='mdia'))scan(p,next,path?path+'/'+kind:kind)
   i=next
  }
 }
 try{scan(0,bytes.length,'')}catch{return null}
 return brand&&track&&data?(brand==='qt  '?'video/quicktime':'video/mp4'):null
}
export async function readVideo(req,fail){
 const n=Number(req.headers.get('content-length'));if(!Number.isSafeInteger(n)||n<32||n>videoLimit)fail(413,'Choose an MP4 or MOV video up to 32 MiB.')
 const reader=req.body?.getReader();if(!reader)fail(400,'Choose a video.')
 const bytes=new Uint8Array(n);let pos=0
 while(true){const {done,value}=await reader.read();if(done)break;if(pos+value.length>n){await reader.cancel();fail(413,'Video exceeds the size limit.')}bytes.set(value,pos);pos+=value.length}
 const mime=pos===n&&videoType(bytes);if(!mime)fail(415,'Choose an MP4 or MOV file with a video track.')
 return {bytes,mime}
}
export async function playVideo(req,bucket,key){
 const headers={'cache-control':'private, no-store','cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff','accept-ranges':'bytes'}
 const meta=await bucket.head(key);if(!meta)return new Response(null,{status:404})
 let start=0,end=meta.size-1;const range=req.headers.get('range')
 if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(m&&(m[1]||m[2])){start=m[1]?Number(m[1]):Math.max(0,meta.size-Number(m[2]));if(m[1]&&m[2])end=Math.min(end,Number(m[2]))}else start=meta.size
 if(start>end)return new Response(null,{status:416,headers:{...headers,'content-range':'bytes */'+meta.size}})
 headers['content-range']=`bytes ${start}-${end}/${meta.size}`}
 headers['content-type']=meta.httpMetadata.contentType;headers['content-length']=String(end-start+1)
 const obj=await bucket.get(key,{range:{offset:start,length:end-start+1}})
 return new Response(obj?.body,{status:obj?(range?206:200):404,headers})
}
