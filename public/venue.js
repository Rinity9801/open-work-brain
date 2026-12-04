// Uncertainty must fit inside the venue. Recheck time at submission, even for queued work.
export function locationResult(meta,stamp,policy){
 const p=meta?.position
 if(!policy||!Number.isFinite(policy.radius)||policy.radius<=0)return 'no_venue'
 if(!Number.isSafeInteger(stamp)||!Number.isSafeInteger(meta?.takenAt)||meta.takenAt<stamp-600000||meta.takenAt>stamp+120000)return 'capture_time'
 const valid=(n,b)=>Number.isFinite(n)&&Math.abs(n)<=b
 if(!p||!valid(p.lat,90)||!valid(p.lng,180)||!valid(policy.lat,90)||!valid(policy.lng,180)||!Number.isFinite(p.accuracy)||p.accuracy<=0||p.accuracy>100)return 'poor_fix'
 if(policy.footprint){
  // Approximate metres in a local tangent plane for a single building.
  let polygon;try{polygon=JSON.parse(policy.footprint)}catch{return 'no_venue'}
  if(!Array.isArray(polygon)||polygon.length<4||polygon.length>250||!polygon.every(v=>Array.isArray(v)&&valid(v[0],90)&&valid(v[1],180)))return 'no_venue'
  const scale=111195, k=scale*Math.cos(policy.lat*Math.PI/180)
  let inside=false,nearest=Infinity
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
   const [a,b]=polygon[j],[c,d]=polygon[i]
   const x=(b-p.lng)*k,y=(a-p.lat)*scale,X=(d-p.lng)*k,Y=(c-p.lat)*scale
   if((y>0)!==(Y>0)&&x+(X-x)*(-y)/(Y-y)>0)inside=!inside
   const dx=X-x,dy=Y-y,len=dx*dx+dy*dy
   const t=len?Math.max(0,Math.min(1,-(x*dx+y*dy)/len)):0
   nearest=Math.min(nearest,Math.hypot(x+t*dx,y+t*dy))
  }
  return nearest<=p.accuracy?'boundary':inside?'inside':'outside'
 }
 const rad=n=>n*Math.PI/180
 const h=Math.sin(rad(p.lat-policy.lat)/2)**2+Math.cos(rad(policy.lat))*Math.cos(rad(p.lat))*Math.sin(rad(p.lng-policy.lng)/2)**2
 const distance=12742000*Math.asin(Math.sqrt(Math.min(1,h)))
 return distance+p.accuracy<=policy.radius?'inside':distance-p.accuracy>policy.radius?'outside':'boundary'
}
