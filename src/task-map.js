// Reviewer-only task locations for the density map. No worker, task, photo or time
// is returned, and coordinates are rounded to 2 decimals (about 1 km).
// The Venezuela check runs on the exact location; rounding happens after it.
import {insideVenezuela} from '../public/poster-geo.js'

const LIMIT = 50000
// A Caracas capture in 'pass' passed the vision check but still waits for the owner.
const OUTCOME = {
 accepted: 'approved', approved: 'approved',
 submitted: 'pending', checking: 'pending', review: 'pending', pass: 'pending', pending: 'pending',
 rejected: 'rejected', declined: 'rejected'
}
const round = x => Math.round(x * 100) / 100

export async function taskMap(db) {
 const sources = await Promise.all([
  db.prepare('SELECT p.lat, p.lng, a.state FROM market_placements p JOIN market_attempts a ON a.id = p.attempt LIMIT ?').bind(LIMIT).all(),
  db.prepare('SELECT lat, lng, state FROM caracas_captures WHERE lat IS NOT NULL AND lng IS NOT NULL LIMIT ?').bind(LIMIT).all(),
  db.prepare("SELECT json_extract(body, '$.position.lat') AS lat, json_extract(body, '$.position.lng') AS lng, state FROM submissions WHERE mission = 'place' AND json_valid(body) LIMIT ?").bind(LIMIT).all()
 ])
 const points = []
 for (const {results} of sources) for (const {lat, lng, state} of results) {
  const outcome = OUTCOME[state]
  if (!outcome || typeof lat !== 'number' || typeof lng !== 'number') continue
  if (!insideVenezuela(lat, lng, 0)) continue
  points.push([round(lat), round(lng), outcome])
 }
 // Order by value only, so the array index reveals neither upload order nor source.
 points.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0))
 return {points}
}
