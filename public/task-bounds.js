export const WORLD=[-84,84,-180,180]
export const projectLat=lat=>Math.max(-85,Math.min(85,lat))
export function taskBounds(points){
 if(!points.length)return WORLD
 const longs=[];let south=85,north=-85
 for(const [lat,lng] of points){const y=projectLat(lat);south=Math.min(south,y);north=Math.max(north,y);longs.push((lng+360)%360)}
 longs.sort((a,b)=>a-b)
 let gap=-1,west=0
 for(let i=0;i<longs.length;i++){const next=longs[(i+1)%longs.length]+(i===longs.length-1?360:0);if(next-longs[i]>gap){gap=next-longs[i];west=next%360}}
 if(west>=180)west-=360
 const span=360-gap,pad=Math.max(.12,span*.06),dy=Math.max(.12,(north-south)*.06)
 return [Math.max(-85,south-dy),Math.min(85,north+dy),west-pad,west+span+pad]
}
