// No geolocation or external tile requests. The browser draws OpenStreetMap roads downloaded with the app.
import * as L from './vendor/leaflet/map.js'
import {venezuelaPolygons} from './venezuela-data.js'
import {caracasPolygons} from './poster-geo.js'
let base
const tag=(kind,text)=>Object.assign(document.createElement(kind),text==null?{}:{textContent:text})
export function mountPosterMap(host,{areas=[],city=null,markers=[],editable=false,mapLabel='Mapa de zonas permitidas',zoomSnap=1,onChange=()=>{}}={}){
 const mapNode=tag('div');mapNode.className=city==='venezuela'?'poster-map poster-map-country':'poster-map';mapNode.setAttribute('aria-label',mapLabel);mapNode.tabIndex=0
 const tools=tag('div');tools.className='map-tools';const hint=tag('small');hint.setAttribute('role','status')
 const readout=tag('small');const caption=tag('div');caption.className='map-caption';const credits=tag('a','© OpenStreetMap contributors');credits.href='https://www.openstreetmap.org/copyright';credits.rel='noreferrer';credits.target='_blank';const sources=tag('a','Datos del mapa');sources.href='/poster-map-sources.txt';sources.target='_blank';const bc=tag('a',city==='venezuela'?'Límites: Natural Earth':'Límites: geoBoundaries / C. E. Porto Tapiquén');bc.href=city==='venezuela'?'/poster-map-sources.txt':'/caracas-boundary-license.txt';bc.target='_blank';caption.append(credits,' · ',bc,' · ',sources)
 host.replaceChildren(mapNode,tools,hint,readout,caption);
 const map=L.map(mapNode,{zoomSnap,preferCanvas:false,zoomAnimation:false,fadeAnimation:false,markerZoomAnimation:false,attributionControl:false,minZoom:city==='venezuela'?3:9,maxZoom:18,scrollWheelZoom:false,zoomControl:true}).setView([10.48,-66.90],12)
 const background=L.layerGroup().addTo(map),lab=L.layerGroup().addTo(map),overlay=L.layerGroup().addTo(map)
 let circles=areas.map(x=>({...x})),rad=250,placed=false
 const region=L.geoJSON({type:'MultiPolygon',coordinates:city==='venezuela'?venezuelaPolygons:caracasPolygons},{interactive:false,style:{color:city==='caracas'?'#256755':'#7f9686',weight:city==='caracas'?3:1,fillColor:'#6cac79',fillOpacity:city==='caracas'?.09:.025}}).addTo(map)
 function paint(){overlay.clearLayers();for(const spot of circles){L.circle([spot.lat,spot.lng],{radius:spot.radius,color:'#2345a1',weight:3,fillOpacity:.20}).addTo(overlay)}readout.textContent=city==='venezuela'?'Venezuela':city==='caracas'?'Zona permitida: área metropolitana de Caracas (5 municipios).':circles.length+' / 10 zonas seleccionadas.'}
 paint()
 for(const m of markers){const dot=L.circleMarker([m.lat,m.lng],{className:m.paid?'poster-paid':'poster-credited',radius:8,color:m.paid?'#067346':'#60696a',fillColor:m.paid?'#54ff96':'#a6aca7',weight:2,fillOpacity:1}).addTo(map);dot.bindTooltip(tag('span',m.label));}
 // Layout may not be connected until the caller appends the HTML section.
 requestAnimationFrame(()=>{if(city==='venezuela'||disposed||!host.isConnected||!map._loaded)return;map.invalidateSize();if(circles.length){const bounds=L.latLngBounds([]);for(const layer of overlay.getLayers())bounds.extend(layer.getBounds());map.fitBounds(bounds,{animate:false,maxZoom:16,padding:[16,16]})}else if(city==='caracas'||city==='venezuela')map.fitBounds(region.getBounds(),{animate:false,maxZoom:12,padding:[8,8]})})
 const canEdit=editable&&!city;
 function add(lat,lng){if(!canEdit)return;if(circles.length>=10){hint.textContent='Máximo 10 zonas. Quita una para añadir otra.';return}circles=[...circles,{lat:+lat.toFixed(6),lng:+lng.toFixed(6),radius:rad}];paint();onChange(circles.map(s=>({...s})))}
 if(canEdit){const label=tag('label','Radio de la zona '),select=tag('select');for(const n of [50,100,250,500,1000,5000]){const o=tag('option',n+' m');o.value=n;o.selected=n===rad;select.append(o)}select.onchange=()=>rad=Number(select.value);label.append(select);const at=tag('button','Añadir en el centro'),undo=tag('button','Quitar última');for(const b of [at,undo])b.type='button';at.onclick=()=>{const c=map.getCenter();add(c.lat,c.lng)};undo.onclick=()=>{circles=circles.slice(0,-1);paint();onChange(circles.map(s=>({...s})))};tools.append(label,at,undo);map.on('click',e=>add(e.latlng.lat,e.latlng.lng));hint.textContent='Toca el mapa para marcar una zona. Usa + para acercarte.'}
 if(city==='venezuela'){let disposed=false;requestAnimationFrame(()=>{if(!disposed&&host.isConnected){map.invalidateSize();map.fitBounds(region.getBounds(),{animate:false,padding:[8,8]})}});const ob=new MutationObserver(()=>{if(!host.isConnected){disposed=true;ob.disconnect();map.remove()}});ob.observe(document.body,{childList:true,subtree:true});return ()=>{if(!disposed){disposed=true;ob.disconnect();map.remove()}}}
 if(!base)base=fetch('/caracas-roads.json').then(r=>{if(!r.ok)throw Error('map');return r.json()}).catch(e=>{base=null;throw e});
 let observer, disposed=false
 function dispose(){if(disposed)return;disposed=true;observer?.disconnect();map.off();map.remove()}
 // Detach Leaflet global events when the SPA switches screens.
 observer=new MutationObserver(()=>{if(host.isConnected)placed=true;else if(placed)dispose()});observer.observe(document.body,{childList:true,subtree:true});placed=host.isConnected;
 base.then(data=>{if(disposed||!host.isConnected||!map._loaded)return;const groups=data.roads.map((_,i)=>L.polyline([],{weight:i===0?2.5:i===1?1.5:.8,color:['#ae7760','#a9a199','#bebdb1'][i],interactive:false,smoothFactor:1.4}));let last=''
 function redraw(){if(disposed||!host.isConnected||!map._loaded||!map.getPane('mapPane')?._leaflet_pos)return;const z=map.getZoom(),bounds=map.getBounds().pad(.18),sw=bounds.getSouthWest(),ne=bounds.getNorthEast(),key=z+':'+bounds.toBBoxString();if(key===last)return;last=key;
 background.clearLayers();for(let i=2;i>=0;i--){if((i===2&&z<14)||(i===1&&z<11))continue;const lines=data.roads[i].filter(r=>r.some(([lat,lng])=>lat>=sw.lat&&lat<=ne.lat&&lng>=sw.lng&&lng<=ne.lng));groups[i].setLatLngs(lines).addTo(background);groups[i].bringToBack()}
 lab.clearLayers();const used=[];for(const [lat,lng,name,size] of data.labels){if(!bounds.contains([lat,lng])||(z<12&&!['town','city'].includes(size))||(z<14&&size==='neighbourhood'))continue;const point=map.latLngToContainerPoint([lat,lng]);if(used.some(o=>Math.abs(o.x-point.x)<82&&Math.abs(o.y-point.y)<20))continue;used.push(point);const span=tag('span',name);L.marker([lat,lng],{interactive:false,keyboard:false,icon:L.divIcon({html:span,className:'map-label',iconSize:[90,16],iconAnchor:[45,8]})}).addTo(lab)}
 }
 map.on('zoomend moveend resize',redraw);redraw();paint()
 }).catch(()=>{if(host.isConnected)hint.textContent='Las vías no cargaron. Vuelve a abrir el mapa antes de elegir una zona.'})
 return dispose
}
