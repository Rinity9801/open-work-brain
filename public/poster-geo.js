// Same code runs in the camera and in the Worker. The server's decision is authoritative.
import {venezuelaPolygons} from './venezuela-data.js'
import {data} from './caracas-boundary-data.js'
export const caracasPolygons = data
const bounds=[-67.165,10.337,-66.694,10.563]
// Conservative lower metric bounds across this small, non-polar AOI. 110 km per
// degree is below the WGS84 scale for latitude and (before cos) longitude here.
// Eight extra decimetres cover rounding of the source to six decimal places.
const north=110000,east=110000*Math.cos(bounds[3]*Math.PI/180)
function ringCheck(ring,lng,lat,radius,eastScale=east){
 let inside=false
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const a=ring[j],b=ring[i]
  const x=(a[0]-lng)*eastScale,y=(a[1]-lat)*north,X=(b[0]-lng)*eastScale,Y=(b[1]-lat)*north
  const dx=X-x,dy=Y-y,len=dx*dx+dy*dy
  if((y>0)!==(Y>0)&&x-dx*y/dy>0)inside=!inside
  const t=len?Math.min(1,Math.max(0,-(x*dx+y*dy)/len)):0
  if((x+t*dx)**2+(y+t*dy)**2<=radius*radius)return 0
 }
 return inside?1:-1
}
// Does the entire accuracy disk fit inside one MultiPolygon component?
// Designed for Caracas; geographic scaling and bounding box above are regional.
export function diskInCaracasPolygons(polygons,lat,lng,accuracy){
 if(![lat,lng,accuracy].every(Number.isFinite)||accuracy<0||lat<bounds[1]||lat>bounds[3]||lng<bounds[0]||lng>bounds[2])return false
 return polygons.some(([shell,...holes])=>
  ringCheck(shell,lng,lat,accuracy+.8)===1&&holes.every(h=>ringCheck(h,lng,lat,accuracy+.8)===-1))
}
export function insideCaracas(lat,lng,accuracy){return diskInCaracasPolygons(caracasPolygons,lat,lng,accuracy)}

// Country checks distinguish a definitely foreign fix from a disk that
// touches the boundary. Only 'inside' qualifies for a poster placement.
export function venezuelaLocation(lat,lng,accuracy){
 if(![lat,lng,accuracy].every(Number.isFinite)||Math.abs(lat)>90||Math.abs(lng)>180||accuracy<0)return 'invalid'
 if(lng < -74||lng > -59||lat<0||lat>16)return 'outside'
 const scale=110000*Math.cos(16*Math.PI/180),radius=accuracy+.8
 let boundary=false
 for(const [outer,...holes] of venezuelaPolygons){
  const shell=ringCheck(outer,lng,lat,radius,scale)
  if(shell<0)continue
  if(shell===0){boundary=true;continue}
  const inner=holes.map(h=>ringCheck(h,lng,lat,radius,scale))
  if(inner.every(v=>v===-1))return 'inside'
  if(inner.includes(0))boundary=true
 }
 return boundary?'boundary':'outside'
}
export function insideVenezuela(lat,lng,accuracy){return venezuelaLocation(lat,lng,accuracy)==='inside'}

// The camera and the submission endpoint give the same feedback for nationwide jobs.
export function venezuelaPosterIssue(lat,lng,accuracy){
 const result=venezuelaLocation(lat,lng,accuracy)
 if(result==='inside')return null
 return result==='boundary'?'The GPS accuracy circle crosses the edge of the job area. Turn on Precise Location and try again at the poster.':'Your phone’s GPS point is outside the area shown on the map. If you’re in the area, turn on Precise Location and try again at the poster.'
}
