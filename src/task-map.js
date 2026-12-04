const LIMIT = 50000
const round = x => Math.round(x * 100) / 100

export async function taskMap(db) {
 const sources = await Promise.all([
  db.prepare("SELECT p.lat, p.lng, a.state FROM market_placements p JOIN market_attempts a ON a.id = p.attempt WHERE a.state='accepted' LIMIT ?").bind(LIMIT).all(),
  db.prepare("SELECT lat, lng, state FROM caracas_captures WHERE state='approved' AND lat IS NOT NULL AND lng IS NOT NULL LIMIT ?").bind(LIMIT).all(),
  db.prepare("SELECT json_extract(body, '$.position.lat') AS lat, json_extract(body, '$.position.lng') AS lng, state FROM submissions WHERE mission = 'place' AND state='accepted' AND json_valid(body) LIMIT ?").bind(LIMIT).all()
 ])
 const points = []
 for (const {results} of sources) for (const {lat, lng} of results) {
  if (!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180) continue
  points.push([round(lat), round(lng), 'approved'])
 }
 // Order by value only, so the array index reveals neither upload order nor source.
 points.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0))
 return {points}
}
