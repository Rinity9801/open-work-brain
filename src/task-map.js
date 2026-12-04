// Reviewer-only task locations for the density map. No worker, task, photo or time
// is returned, and coordinates are rounded to 2 decimals (about 1 km).
// Rounding happens after the area check.
const VENEZUELA = {south: 0, north: 13, west: -74, east: -59}
const LIMIT = 50000
const OUTCOME = {
 accepted: 'approved', approved: 'approved', pass: 'approved',
 submitted: 'pending', checking: 'pending', review: 'pending', pending: 'pending',
 rejected: 'rejected', declined: 'rejected'
}
const round = x => Math.round(x * 100) / 100

export async function taskMap(db) {
 const sources = await Promise.all([
  db.prepare('SELECT p.lat, p.lng, a.state FROM market_placements p JOIN market_attempts a ON a.id = p.attempt LIMIT ?').bind(LIMIT).all(),
  db.prepare('SELECT lat, lng, state FROM caracas_captures WHERE lat IS NOT NULL AND lng IS NOT NULL LIMIT ?').bind(LIMIT).all(),
  db.prepare("SELECT json_extract(body, '$.position.lat') AS lat, json_extract(body, '$.position.lng') AS lng, state FROM submissions WHERE mission = 'place' AND json_valid(body) LIMIT ?").bind(LIMIT).all()
 ])
 const points = [], counts = {approved: 0, pending: 0, rejected: 0}
 for (const {results} of sources) for (const {lat, lng, state} of results) {
  const outcome = OUTCOME[state]
  if (!outcome || typeof lat !== 'number' || typeof lng !== 'number') continue
  if (lat < VENEZUELA.south || lat > VENEZUELA.north || lng < VENEZUELA.west || lng > VENEZUELA.east) continue
  points.push([round(lat), round(lng), outcome])
  counts[outcome]++
 }
 return {points, counts}
}
