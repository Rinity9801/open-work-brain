const round = x => Math.round(x * 100) / 100

export async function taskMap(db) {
 // A campaign poster contributes exactly one point. Prefer its durable, coarse
 // map cell; older approved records may still have only the original GPS.
 const [market,posters,places,other] = await Promise.all([
  db.prepare("SELECT p.lat, p.lng FROM market_placements p JOIN market_attempts a ON a.id=p.attempt WHERE a.state='accepted'").all(),
  db.prepare(`SELECT CASE WHEN m.capture IS NOT NULL THEN m.lat ELSE c.lat END AS lat,
    CASE WHEN m.capture IS NOT NULL THEN m.lng ELSE c.lng END AS lng
    FROM caracas_captures c LEFT JOIN poster_map_cells m ON m.capture=c.id WHERE c.state='approved'`).all(),
  db.prepare(`SELECT CASE WHEN json_valid(body) THEN json_extract(body,'$.position.lat') END AS lat,
    CASE WHEN json_valid(body) THEN json_extract(body,'$.position.lng') END AS lng
    FROM submissions WHERE mission='place' AND state='accepted'`).all(),
  // Jobs without location proof (e.g. testimonials) still count as completed.
  // For a paid multi-poster task the individual placements are already counted above.
  db.prepare(`SELECT COUNT(*) AS n FROM submissions s WHERE s.state='accepted'
    AND s.mission NOT IN ('place','campaign:caracas-50-v1')
    AND NOT EXISTS(SELECT 1 FROM market_attempts a JOIN market_placements p ON p.attempt=a.id
      WHERE a.id=s.id AND a.state='accepted' AND s.mission='posted:'||a.task)`).first('n')
 ])
 const points = []
 let withoutLocation=other
 for (const {results} of [market,posters,places]) for (const {lat, lng} of results) {
  if (!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180) {withoutLocation++;continue}
  points.push([round(lat), round(lng), 'approved'])
 }
 // Order by value only, so the array index reveals neither upload order nor source.
 points.sort((a,b)=>a[0]-b[0]||a[1]-b[1])
 return {points,withoutLocation}
}
