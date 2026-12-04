import decode from 'jpeg-js/lib/decoder.js'
import {encode} from 'fast-png'
export function thumbnail(bytes){
 const im=decode(new Uint8Array(bytes),{useTArray:true,maxResolutionInMP:2,maxMemoryUsageInMB:48,tolerantDecoding:false})
 const w=160,h=120,scale=Math.min(im.width/w,im.height/h),ox=(im.width-w*scale)/2,oy=(im.height-h*scale)/2,data=new Uint8Array(w*h*4)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=4*(Math.floor(oy+y*scale)*im.width+Math.floor(ox+x*scale));data.set(im.data.subarray(i,i+4),4*(y*w+x))
 }
 return Uint8Array.from(encode({width:w,height:h,data,channels:4,depth:8}))
}
