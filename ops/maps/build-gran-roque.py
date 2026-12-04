"""Rebuild the land outline from an OpenStreetMap API XML extract (see poster-map-sources.txt)."""
import hashlib
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

# Follow only connected, directed coastline ways. Never include unrelated ways,
# named places, personal edits, other islands or the extract's bounding box.
START = '731859683'
MARKER = '// Gran Roque land outline'
root = ET.parse(sys.argv[1]).getroot()
nodes = {n.attrib['id']: [float(n.attrib['lon']), float(n.attrib['lat'])] for n in root.findall('node')}
ways = {w.attrib['id']: [n.attrib['ref'] for n in w.findall('nd')] for w in root.findall('way')
        if any(t.get('k') == 'natural' and t.get('v') == 'coastline' for t in w.findall('tag'))}
ring = ways[START][:]
used = {START}
while ring[0] != ring[-1]:
    matches = [k for k, refs in ways.items() if k not in used and refs[0] == ring[-1]]
    if len(matches) != 1:
        raise ValueError('Expected exactly one next coastline segment')
    way = matches[0]
    used.add(way)
    ring.extend(ways[way][1:])
points = [nodes[n] for n in ring]
if not all(-66.71 < x < -66.65 and 11.93 < y < 11.97 for x, y in points):
    raise ValueError('Unexpected island extent')
encoded = json.dumps(points, separators=(',', ':'))
digest = hashlib.sha256(encoded.encode()).hexdigest()
if digest != 'b2c9e2041a0f57e64fd16648bd591856db5116ce65238918111ed792e73dc250':
    raise ValueError('Coastline changed. Inspect the source before updating its pinned digest: ' + digest)
out = Path(__file__).resolve().parents[2] / 'public/venezuela-data.js'
base = out.read_text().split(MARKER, 1)[0].rstrip()
out.write_text(base + '\n' + MARKER + ' © OpenStreetMap contributors, ODbL 1.0. See poster-map-sources.txt.\n'
               + 'venezuelaPolygons.push([' + encoded + '])\n')
