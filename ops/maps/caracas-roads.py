"""Rebuild the self-hosted OSM reference map: python caracas-roads.py extract.osm.pbf output.json (uses pyosmium)."""
import json,math,osmium,sys
classes={'motorway':0,'motorway_link':0,'trunk':0,'trunk_link':0,'primary':1,'secondary':1,'tertiary':1,'residential':2,'unclassified':2}
roads=[[],[],[]]; labels=[]; seen=set()
def inside(y,x):return 10.22 <= y <= 10.62 and -67.21 <= x <= -66.65
class Map(osmium.SimpleHandler):
 def node(self,n):
  if n.tags.get('place') not in ('city','town','suburb','neighbourhood','quarter','village'):return
  if not n.location.valid():return
  y,x=n.location.lat,n.location.lon; name=n.tags.get('name')
  if name and inside(y,x) and name not in seen:
   labels.append([round(y,5),round(x,5),name,n.tags.get('place')]);seen.add(name)
 def way(self,w):
  k=classes.get(w.tags.get('highway'))
  if k is None or len(w.nodes)<2:return
  first=w.nodes[0].location
  if not first.valid() or not inside(first.lat,first.lon):return
  line=[];last=None
  for i,n in enumerate(w.nodes):
   if not n.location.valid():return
   y,x=n.location.lat,n.location.lon
   if last and i<len(w.nodes)-1 and math.hypot(y-last[0],x-last[1]) < (0.00018 if k==2 else 0.00035):continue
   last=[round(y,5),round(x,5)];line.append(last)
  if len(line)>1:roads[k].append(line)
Map().apply_file(sys.argv[1],locations=True,idx='flex_mem')
with open(sys.argv[2],'w') as f:json.dump({'roads':roads,'labels':labels,'source':'OpenStreetMap contributors, ODbL 1.0, Venezuela 2026-12-03, Geofabrik'},f,ensure_ascii=False,separators=(',',':'))
print([len(x) for x in roads],len(labels))
