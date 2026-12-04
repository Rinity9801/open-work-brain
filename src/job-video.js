// The deployed static asset binding can return the full clip for a Range request.
// Native video controls need byte ranges for seeking, especially on mobile.
export async function jobVideo(req,assets){
 const range=req.headers.get('range')
 if(!range||req.method!=='GET')return assets.fetch(req)
 const m=/^bytes=(\d*)-(\d*)$/.exec(range)
 if(!m||(!m[1]&&!m[2]))return assets.fetch(req)
 const headers=new Headers(req.headers);headers.delete('range');headers.delete('if-range');headers.delete('if-none-match');headers.delete('if-modified-since')
 const r=await assets.fetch(new Request(req,{headers}))
 if(r.status!==200)return r
 const body=await r.arrayBuffer(),len=body.byteLength
 const start=m[1]?Number(m[1]):Math.max(0,len-Number(m[2])),end=m[1]&&m[2]?Math.min(len-1,Number(m[2])):len-1
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=len)return new Response(null,{status:416,headers:{'content-range':'bytes */'+len}})
 const h=new Headers(r.headers);h.delete('content-encoding');h.set('content-type','video/mp4');h.set('accept-ranges','bytes');h.set('content-range',`bytes ${start}-${end}/${len}`);h.set('content-length',String(end-start+1))
 return new Response(new Uint8Array(body,start,end-start+1),{status:206,headers:h})
}
