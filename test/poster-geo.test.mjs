import test from 'node:test'
import assert from 'node:assert/strict'
import {insideCaracas,caracasPolygons,diskInCaracasPolygons} from '../public/poster-geo.js'
test('the published Caracas metro polygon includes each of the five municipalities',()=>{
 for(const [name,lat,lng] of [['Plaza Bolívar in Libertador',10.5064,-66.9146],['Chacao',10.4935,-66.8525],['Baruta',10.4358,-66.875],['El Hatillo',10.4225,-66.8268],['Petare in Sucre',10.4767,-66.8137]]){
  assert.equal(insideCaracas(lat,lng,50),true,name)
 }
 // On the former Libertador–Chacao seam; the accuracy disk spans both municipalities.
 assert.equal(insideCaracas(10.50363625,-66.86412780,100),true)
 assert.deepEqual(caracasPolygons[0][0][0],caracasPolygons[0][0].at(-1))
})
test('nearby localities outside the five municipalities stay excluded',()=>{
 for(const [name,lat,lng] of [['Guarenas',10.47,-66.62],['Los Teques',10.34,-67.04],['San Antonio de los Altos',10.374,-66.951],['La Guaira',10.60,-66.93],['Maiquetía airport',10.603,-66.991],['San Francisco',37.79,-122.45]]){
  assert.equal(insideCaracas(lat,lng,5),false,name)
 }
})
test('only a GPS uncertainty disk fully inside the exterior passes; map points may have zero radius',()=>{
 const vertex=caracasPolygons[0][0][0]
 assert.equal(insideCaracas(vertex[1],vertex[0],0),false)
 assert.equal(insideCaracas(10.358038774,-66.767786873,5),true)
 assert.equal(insideCaracas(10.358038774,-66.767786873,30),false)
 assert.equal(insideCaracas(10.357964252,-66.767393876,5),false)
 for(const acc of [-1,NaN,Infinity,undefined,'5'])assert.equal(insideCaracas(10.5064,-66.9146,acc),false)
 assert.equal(insideCaracas(NaN,-66.91,4),false);assert.equal(insideCaracas(10.48,Infinity,1),false)
})
test('holes and their boundaries never count as eligible land',()=>{
 const rect=(x,y,w)=>[[x,y],[x+w,y],[x+w,y+w],[x,y+w],[x,y]]
 const polygons=[[rect(-66.9,10.4,.08),rect(-66.87,10.43,.02)]]
 assert.equal(diskInCaracasPolygons(polygons,10.41,-66.89,30),true)
 assert.equal(diskInCaracasPolygons(polygons,10.44,-66.86,0),false)
 assert.equal(diskInCaracasPolygons(polygons,10.44,-66.87003,10),false)
 assert.equal(diskInCaracasPolygons(polygons,10.44,-66.8703,10),true)
})
