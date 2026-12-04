// Density map of completed work worldwide, drawn on a canvas.
// Every redraw re-bins the points for the current view, spreads sparse bins and
// shades counts with histogram equalization. Base map: Natural Earth states and
// highways, plus the app's self-hosted OpenStreetMap streets for Caracas.
// No external tiles are requested.
import {venezuelaPolygons} from './venezuela-data.js'
import {states, roads as highways} from './venezuela-map.js'
import outlines from './world-outline.js'
import {WORLD,projectLat,taskBounds} from './task-bounds.js'
import {account} from './account.js'
import {setupLanguage} from './language.js'

const RAD = Math.PI / 180
const mercX = lng => lng * RAD
const mercY = lat => Math.log(Math.tan(Math.PI / 4 + projectLat(lat) * RAD / 2))
const zoomOf = k => Math.log2(k * 2 * Math.PI / 256)      // same scale as web map zoom levels
const VIEWS = {world:WORLD,tasks:WORLD,venezuela: [0.6, 12.3, -73.4, -59.7], caracas: [10.2, 10.65, -67.25, -66.55]} // south, north, west, east
const CARACAS_BOX = [10.22, 10.62, -67.21, -66.65]          // extent of caracas-roads.json
const CITIES = [
 ['Caracas', 10.4806, -66.9036, 0.42, .045], ['Maracaibo', 10.6427, -71.6125, .1, .07], ['Valencia', 10.162, -68.0077, .09, .05],
 ['Barquisimeto', 10.0678, -69.3474, .07, .05], ['Maracay', 10.2469, -67.5958, .06, .04], ['Ciudad Guayana', 8.353, -62.6413, .05, .07],
 ['Barcelona', 10.1363, -64.6862, .04, .05], ['Maturín', 9.7457, -63.1832, .03, .05], ['Mérida', 8.5897, -71.1561, .03, .04],
 ['San Cristóbal', 7.7669, -72.225, .03, .04], ['Ciudad Bolívar', 8.1292, -63.5409, .02, .05], ['Cumaná', 10.4532, -64.182, .02, .04],
 ['Puerto Ayacucho', 5.6639, -67.6236, .01, .04]
]
// App palette (market.css, poster-map.js)
const C = {sea: '#0e292b', land: '#244641', state: '#57796c', country: '#668a78', label: '#f2f9e2', stateLabel: '#b7cebf', halo: '#213c36',
 roads: ['#ae7760', '#a9a199', '#bebdb1']}
const DENSITY = [[87,157,143],[103,189,152],[139,216,149],[180,233,138],[217,248,126],[243,255,191]]   // lime → pine
const OUTCOMES = ['approved', 'pending', 'rejected']
const OUTCOME_RGB = [[47, 122, 82], [211, 154, 31], [187, 81, 58]]
const CELL = 1                                               // CSS pixels per bin
const CELL_DEG = 0.01                                        // tasks are rounded to 2 decimals (~1 km)
const K_MAX = 100 / (CELL_DEG * RAD)                         // deepest zoom: one cell ≈ 100 px (~zoom 13.8)

const $ = id => document.getElementById(id)
const canvas = $('map'), ctx = canvas.getContext('2d'), tip = $('tip')
const off = document.createElement('canvas'), offCtx = off.getContext('2d')
let xs = new Float64Array(0), ys = new Float64Array(0), cats = new Uint8Array(0)
let view = null, kMin = 1, mode = 'density', frame = 0, last = null, streets = null, streetsLoading = false
// Twinkle: the map is drawn once per view into caches; only the glows animate.
const staticLayer = document.createElement('canvas'), labelLayer = document.createElement('canvas')
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const MAX_SPARKS = 2500
let sparks = [], dirty = true
function glowSprite([r, g, b], core = `rgba(${r},${g},${b},1)`) {
 const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = c.height = 64
 const grad = x.createRadialGradient(32, 32, 0, 32, 32, 32)
 grad.addColorStop(0, core); grad.addColorStop(.22, `rgba(${r},${g},${b},.9)`)
 grad.addColorStop(.5, `rgba(${r},${g},${b},.3)`); grad.addColorStop(1, `rgba(${r},${g},${b},0)`)
 x.fillStyle = grad; x.fillRect(0, 0, 64, 64); return c
}
const GLOW = {density: glowSprite([203,255,130]), outcome: [[64, 190, 110], [240, 180, 40], [225, 95, 65]].map(color => glowSprite(color))}
// Cache the in-between hues so a twinkle still needs just one draw per light.
const STAR_HUES = [[165, 255, 153], [255, 231, 136], [133, 246, 255]]
const STAR_GLOWS = Array.from({length: 18}, (_, index) =>
 glowSprite(lerpRamp([...STAR_HUES, STAR_HUES[0]], index / 18), '#faffef'))
const hash = (a, b) => { const v = Math.sin(a * 12.9898e3 + b * 78.233e3) * 43758.5453; return v - Math.floor(v) }

// Project base map data once
const project = ring => ring.map(([lng, lat]) => [mercX(lng), mercY(lat)])
const worldRings=outlines.map(project)
let fitName='tasks'
const countryRings = venezuelaPolygons.flatMap(p => p.map(project))
const stateRings = states.flatMap(([, , , polygons]) => polygons.flatMap(p => p.map(project)))
const stateLabels = states.map(([name, lat, lng]) => [name, mercX(lng), mercY(lat)])
const highwayLines = highways.map(group => group.map(project))

function lerpRamp(stops, t) {
 const f = Math.min(1, Math.max(0, t)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(f)), u = f - i
 return stops[i].map((v, j) => Math.round(v + (stops[i + 1][j] - v) * u))
}
function size() { const r = canvas.getBoundingClientRect(); return {w: Math.max(1, r.width), h: Math.max(1, r.height)} }
function fitView([s, n, w, e]) {
 const {w: W, h: H} = size()
 const k = Math.min(K_MAX, Math.min(W / (mercX(e) - mercX(w)), H / (mercY(n) - mercY(s))) * .94)
 return {cx: (mercX(w) + mercX(e)) / 2, cy: (mercY(s) + mercY(n)) / 2, k}
}
const toScreen = (x, y, W, H) => [(x - view.cx) * view.k + W / 2, H / 2 - (y - view.cy) * view.k]
function visibleBox(W, H, pad = 0) {
 return {x0: view.cx - (W / 2 + pad) / view.k, x1: view.cx + (W / 2 + pad) / view.k, y0: view.cy - (H / 2 + pad) / view.k, y1: view.cy + (H / 2 + pad) / view.k}
}
function tracePath(lines, W, H, close) {
 ctx.beginPath()
 for (const line of lines) line.forEach(([x, y], i) => { const [sx, sy] = toScreen(x, y, W, H); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy) })
 if (close) ctx.closePath()
}

// Caracas streets: loaded on demand from the app's own OpenStreetMap extract
function loadStreets() {
 if (streets || streetsLoading) return
 streetsLoading = true
 fetch('/caracas-roads.json').then(r => { if (!r.ok) throw Error(); return r.json() }).then(data => {
  streets = {
   classes: data.roads.map(group => group.map(line => {
    const pts = project(line.map(([lat, lng]) => [lng, lat]))
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    return {pts, x0, x1, y0, y1}
   })),
   labels: data.labels.map(([lat, lng, name, kind]) => [name, mercX(lng), mercY(lat), kind])
  }
  schedule()
 }).catch(() => { streetsLoading = false })
}

function setPoints(points) {
 xs = new Float64Array(points.length); ys = new Float64Array(points.length); cats = new Uint8Array(points.length)
 VIEWS.tasks=taskBounds(points);show('tasks')
 const totals = [0, 0, 0]
 points.forEach(([lat, lng, outcome], i) => { xs[i] = mercX(lng); ys[i] = mercY(lat); cats[i] = Math.max(0, OUTCOMES.indexOf(outcome)); totals[cats[i]]++ })
 const dl = $('totals'); dl.replaceChildren()
 for (const [label, n] of [['Approved', totals[0]], ['Total', points.length], ['In view', 0]]) {
  const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = label; dd.textContent = n.toLocaleString(); if (label === 'In view') dd.id = 'in-view'; const group=document.createElement('div');group.append(dt,dd);dl.append(group)
 }
 schedule()
}

function drawBase(W, H, z) {
 ctx.fillStyle = C.sea; ctx.fillRect(0, 0, W, H)
 const wrap=Math.round(view.cx/(2*Math.PI));for(let copy=wrap-1;copy<=wrap+1;copy++){ctx.save();ctx.translate(copy*2*Math.PI*view.k,0);tracePath(worldRings,W,H,true);ctx.fillStyle=C.land;ctx.fill('evenodd');ctx.strokeStyle=C.country;ctx.lineWidth=.6;ctx.stroke();ctx.restore()}
 if(z<4)return false
 tracePath(countryRings, W, H, true); ctx.fillStyle = C.land; ctx.fill('evenodd')

 // Streets: Caracas only, more detail as you zoom in (same thresholds as the poster map)
 const box = visibleBox(W, H, 40)
 const caracasInView = box.x1 > mercX(CARACAS_BOX[2]) && box.x0 < mercX(CARACAS_BOX[3]) && box.y1 > mercY(CARACAS_BOX[0]) && box.y0 < mercY(CARACAS_BOX[1])
 if (caracasInView && z >= 9) loadStreets()
 const useStreets = streets && caracasInView && z >= 9
 if (useStreets) for (let i = 2; i >= 0; i--) {
  if ((i === 2 && z < 13) || (i === 1 && z < 10)) continue
  const lines = streets.classes[i].filter(l => l.x1 >= box.x0 && l.x0 <= box.x1 && l.y1 >= box.y0 && l.y0 <= box.y1).map(l => l.pts)
  tracePath(lines, W, H); ctx.strokeStyle = C.roads[i]; ctx.lineWidth = [2.2, 1.3, .7][i]; ctx.lineJoin = ctx.lineCap = 'round'; ctx.stroke()
 }
 // National highways (Natural Earth): main network at country scale
 if (z < 11) for (let i = 1; i >= 0; i--) {
  tracePath(highwayLines[i], W, H); ctx.strokeStyle = C.roads[i]; ctx.lineWidth = i ? .8 : 1.6; ctx.lineJoin = ctx.lineCap = 'round'; ctx.stroke()
 }
 // State and country borders
 tracePath(stateRings, W, H, true); ctx.setLineDash([4, 3]); ctx.strokeStyle = C.state; ctx.lineWidth = .9; ctx.stroke(); ctx.setLineDash([])
 tracePath(countryRings, W, H, true); ctx.strokeStyle = C.country; ctx.lineWidth = 1.3; ctx.stroke()
 return useStreets
}

// Per-pixel buffers are kept between redraws and reallocated only when the grid size
// changes, so panning and pinching do not create megabytes of garbage every frame.
let grid = null
function gridBuffers(gw, gh) {
 const n = gw * gh
 if (!grid || grid.gw !== gw || grid.gh !== gh) {
  grid = {gw, gh, raw: OUTCOMES.map(() => new Float32Array(n)), spread: OUTCOMES.map(() => new Float32Array(n)),
   first: new Int32Array(n), total: new Float32Array(n), img: offCtx.createImageData(gw, gh)}
  off.width = gw; off.height = gh
 } else {
  for (const a of grid.raw) a.fill(0)
  for (const a of grid.spread) a.fill(0)
  grid.img.data.fill(0)
 }
 grid.first.fill(-1)
 return grid
}

function drawDensity(W, H) {
 const gw = Math.ceil(W / CELL), gh = Math.ceil(H / CELL), n = gw * gh
 const {raw, spread, first, total, img} = gridBuffers(gw, gh)
 let inView = 0
 for (let i = 0; i < xs.length; i++) {
  const [sx, sy] = toScreen(xs[i]+2*Math.PI*Math.round((view.cx-xs[i])/(2*Math.PI)), ys[i], W, H), gx = Math.floor(sx / CELL), gy = Math.floor(sy / CELL)
  if (gx < 0 || gy < 0 || gx >= gw || gy >= gh) continue
  const j = gy * gw + gx; raw[cats[i]][j]++; inView++; if (first[j] < 0) first[j] = i
 }
 const iv = $('in-view'); if (iv) iv.textContent = inView.toLocaleString()

 // Spread: sparse data gets a larger footprint so single tasks stay visible
 let occupied = 0; for (let i = 0; i < n; i++) if (raw[0][i] + raw[1][i] + raw[2][i]) occupied++
 const cellPx = CELL_DEG * RAD * view.k                       // on-screen width of one ~1 km cell
 const r = Math.max(occupied < 300 ? 3 : occupied < 2000 ? 2 : occupied < 20000 ? 1 : 0, Math.min(40, Math.round(.35 * cellPx)))   // zoomed in: a mark covers its cell
 const disk = []; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + r) disk.push([dx, dy])
 const agg = r ? spread : raw
 if (r) for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
  const i = gy * gw + gx; if (!(raw[0][i] + raw[1][i] + raw[2][i])) continue
  for (const [dx, dy] of disk) {
   const x = gx + dx, y = gy + dy; if (x < 0 || y < 0 || x >= gw || y >= gh) continue
   const j = y * gw + x; for (let c = 0; c < 3; c++) if (raw[c][i] > agg[c][j]) agg[c][j] = raw[c][i]
  }
 }

 // Histogram equalization over non-empty bins (mid-rank, so ties land in the middle)
 const values = []
 for (let i = 0; i < n; i++) { total[i] = agg[0][i] + agg[1][i] + agg[2][i]; if (total[i]) values.push(total[i]) }
 values.sort((a, b) => a - b)
 const bound = (v, upper) => { let lo = 0, hi = values.length; while (lo < hi) { const m = (lo + hi) >> 1; if (upper ? values[m] <= v : values[m] < v) lo = m + 1; else hi = m } return lo }
 const ranks = new Map(), rank = v => { let t = ranks.get(v); if (t === undefined) { t = (bound(v, false) + bound(v, true)) / 2 / values.length; ranks.set(v, t) } return t }

 const px = img.data
 for (let i = 0; i < n; i++) {
  if (!total[i]) continue
  const t = rank(total[i]); let rgb, alpha = 255
  if (mode === 'density') rgb = lerpRamp(DENSITY, .1 + .9 * t)
  else { rgb = [0, 1, 2].map(j => (agg[0][i] * OUTCOME_RGB[0][j] + agg[1][i] * OUTCOME_RGB[1][j] + agg[2][i] * OUTCOME_RGB[2][j]) / total[i]); alpha = Math.round(255 * (.55 + .45 * t)) }
  px[i * 4] = rgb[0]; px[i * 4 + 1] = rgb[1]; px[i * 4 + 2] = rgb[2]; px[i * 4 + 3] = alpha
 }
 offCtx.putImageData(img, 0, 0)
 ctx.imageSmoothingEnabled = false
 ctx.drawImage(off, 0, 0, gw * CELL, gh * CELL)
 last = {raw, gw, gh, r}

 // One spark per occupied bin, phase seeded by the task's location so it stays stable while panning
 sparks = []
 const keep = Math.min(1, MAX_SPARKS / Math.max(1, occupied))
 for (let i = 0; i < n; i++) {
  const p = first[i]; if (p < 0) continue
  const h = hash(xs[p], ys[p]); if (h > keep) continue
  const counts = [raw[0][i], raw[1][i], raw[2][i]], t = rank(total[i])
  const approved = counts[0] > 0
  const variation = hash(xs[p] + 1, ys[p])
  sparks.push({x: (i % gw + .5) * CELL, y: (Math.floor(i / gw) + .5) * CELL, size: Math.max(7 + 11 * t, r), approved,
   sprite: mode === 'density' ? GLOW.density : GLOW.outcome[counts.indexOf(Math.max(...counts))],
   phase: hash(ys[p], xs[p]), hueOffset: h, period: approved ? 480 + 420 * variation : 1600 + 2600 * variation})
 }
}

function drawLabels(ctx, W, H, z, useStreets) {
 if(z<4)return
 const placed = [], fits = box => !placed.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])
 const queue = []   // [text, sx, sy, style], in priority order
 const onScreen = (sx, sy) => sx >= 0 && sy >= 0 && sx <= W && sy <= H
 for (const [name, lat, lng] of CITIES) {
  if (useStreets) continue                        // street data has its own place names
  const [sx, sy] = toScreen(mercX(lng), mercY(lat), W, H); if (onScreen(sx, sy)) queue.push([name, sx, sy, 'city'])
 }
 if (useStreets) for (const [name, x, y, kind] of streets.labels) {
  if ((z < 12 && !['town', 'city'].includes(kind)) || (z < 13.5 && kind === 'neighbourhood')) continue
  const [sx, sy] = toScreen(x, y, W, H); if (onScreen(sx, sy)) queue.push([name, sx, sy, 'place'])
 }
 if (z < 10) for (const [name, x, y] of stateLabels) { const [sx, sy] = toScreen(x, y, W, H); if (onScreen(sx, sy)) queue.push([name.toUpperCase(), sx, sy, 'state']) }

 ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'
 for (const [text, sx, sy, style] of queue) {
  ctx.font = style === 'state' ? '600 10px system-ui, sans-serif' : style === 'city' ? '650 12px system-ui, sans-serif' : '600 11px system-ui, sans-serif'
  const w = ctx.measureText(text).width + (style === 'state' ? text.length * 1.2 : 0)
  const x = style === 'city' ? sx + 6 : sx - w / 2, box = [x - 3, sy - 8, x + w + 3, sy + 8]
  if (!fits(box)) continue
  placed.push(box)
  if (style === 'city') { ctx.fillStyle = C.label; ctx.beginPath(); ctx.arc(sx, sy, 2.5, 0, 7); ctx.fill() }
  ctx.letterSpacing = style === 'state' ? '1.2px' : '0px'
  ctx.lineWidth = 3.5; ctx.strokeStyle = C.halo; ctx.strokeText(text, x, sy)
  ctx.fillStyle = style === 'state' ? C.stateLabel : C.label; ctx.fillText(text, x, sy)
 }
 ctx.letterSpacing = '0px'
}

function renderStatic(W, H, dpr) {
 const z = zoomOf(view.k)
 const useStreets = drawBase(W, H, z)
 drawDensity(W, H)
 // Resizing a canvas reallocates its backing store, so only do it when the size changed
 for (const layer of [staticLayer, labelLayer]) {
  if (layer.width !== canvas.width || layer.height !== canvas.height) { layer.width = canvas.width; layer.height = canvas.height }
  else { const c = layer.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, layer.width, layer.height) }
 }
 staticLayer.getContext('2d').drawImage(canvas, 0, 0)
 const lctx = labelLayer.getContext('2d'); lctx.setTransform(dpr, 0, 0, dpr, 0, 0)
 drawLabels(lctx, W, H, z, useStreets)
}

function render(now) {
 frame = 0
 const {w: W, h: H} = size(), dpr = devicePixelRatio || 1
 if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); dirty = true }
 ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
 if (dirty) { dirty = false; renderStatic(W, H, dpr) }
 const animate = sparks.length && !reducedMotion.matches
 ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(staticLayer, 0, 0)
 if (animate) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.imageSmoothingEnabled = true
  for (const s of sparks) {
   const cycle = now / s.period + s.phase
   const wave = Math.sin(cycle * 2 * Math.PI)
   let sprite = s.sprite
   let size = s.size
   if (s.approved) {
    const pulse = (1 + wave) / 2
    const hueCycle = (cycle / 2.7 + s.hueOffset) % 1
    sprite = STAR_GLOWS[Math.floor(hueCycle * STAR_GLOWS.length)]
    ctx.globalAlpha = .16 + .8 * pulse ** 2
    size *= .85 + .15 * pulse
   } else {
    if (wave <= .35) continue
    ctx.globalAlpha = Math.min(1, (wave - .35) / .12)
   }
   ctx.drawImage(sprite, s.x - size, s.y - size, size * 2, size * 2)
  }
  ctx.globalAlpha = 1; ctx.setTransform(1, 0, 0, 1, 0, 0)
 }
 ctx.drawImage(labelLayer, 0, 0)
 if (animate) frame = requestAnimationFrame(render)
}
const schedule = () => { dirty = true; if (!frame) frame = requestAnimationFrame(render) }
reducedMotion.addEventListener('change', schedule)

function zoomAt(sx, sy, factor) { markView(null);
 const {w: W, h: H} = size(), k = Math.min(K_MAX, Math.max(kMin, view.k * factor))
 const x = view.cx + (sx - W / 2) / view.k, y = view.cy - (sy - H / 2) / view.k
 view = {cx: x - (sx - W / 2) / k, cy: y + (sy - H / 2) / k, k}; schedule()
}
function panBy(dx, dy) { markView(null); view.cx -= dx / view.k; view.cy += dy / view.k; schedule() }
function markView(name){fitName=name;document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===name)))}
function show(name) { markView(name);view = fitView(VIEWS[name]); schedule() }

function legend() {
 const box = $('legend'); box.replaceChildren()
 if (mode === 'density') {
  const ramp = document.createElement('div'), ends = document.createElement('div'); ramp.className = 'ramp'; ends.className = 'ends'
  ramp.style.background = `linear-gradient(90deg, ${DENSITY.map(c => `rgb(${c})`).join(', ')})`
  for (const t of ['Fewer tasks', 'More']) { const s = document.createElement('span'); s.textContent = t; ends.append(s) }
  box.append(ramp, ends)
 } else OUTCOMES.forEach((name, i) => {
  const row = document.createElement('div'), sw = document.createElement('i'); row.className = 'key'; sw.style.background = `rgb(${OUTCOME_RGB[i]})`
  row.append(sw, name[0].toUpperCase() + name.slice(1)); box.append(row)
 })
}

function hover(e) {
 if (!last || !xs.length) return tip.hidden = true
 const rect = canvas.getBoundingClientRect(), sx = e.clientX - rect.left, sy = e.clientY - rect.top
 const gx = Math.floor(sx / CELL), gy = Math.floor(sy / CELL), {raw, gw, gh, r} = last, sum = [0, 0, 0]
 for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
  const x = gx + dx, y = gy + dy; if (x < 0 || y < 0 || x >= gw || y >= gh || dx * dx + dy * dy > r * r + r) continue
  for (let c = 0; c < 3; c++) sum[c] += raw[c][y * gw + x]
 }
 const t = sum[0] + sum[1] + sum[2]
 if (!t) return tip.hidden = true
 tip.textContent = `${t} task${t === 1 ? '' : 's'} · Approved: ${sum[0]} · Pending: ${sum[1]} · Rejected: ${sum[2]}`
 tip.style.left = sx + 'px'; tip.style.top = sy + 'px'; tip.hidden = false
}

// Pointer: drag to pan, two fingers to pinch-zoom
const pointers = new Map()
canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]); canvas.classList.add('dragging'); tip.hidden = true })
canvas.addEventListener('pointermove', e => {
 if (!pointers.has(e.pointerId)) return hover(e)
 const prev = pointers.get(e.pointerId), others = [...pointers].filter(([id]) => id !== e.pointerId)
 if (others.length === 1) {
  const o = others[0][1], rect = canvas.getBoundingClientRect()
  const before = Math.hypot(prev[0] - o[0], prev[1] - o[1]), after = Math.hypot(e.clientX - o[0], e.clientY - o[1])
  if (before > 0) zoomAt((e.clientX + o[0]) / 2 - rect.left, (e.clientY + o[1]) / 2 - rect.top, after / before)
 } else panBy(e.clientX - prev[0], e.clientY - prev[1])
 pointers.set(e.pointerId, [e.clientX, e.clientY])
})
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, e => { pointers.delete(e.pointerId); if (!pointers.size) canvas.classList.remove('dragging') })
canvas.addEventListener('pointerleave', () => { tip.hidden = true })
canvas.addEventListener('wheel', e => { e.preventDefault(); const r = canvas.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * .0015)) }, {passive: false})
canvas.addEventListener('dblclick', e => { const r = canvas.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, 2) })
canvas.addEventListener('keydown', e => {
 const {w, h} = size(), moves = {ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60]}
 if (moves[e.key]) panBy(...moves[e.key]); else if (e.key === '+' || e.key === '=') zoomAt(w / 2, h / 2, 1.5); else if (e.key === '-') zoomAt(w / 2, h / 2, 1 / 1.5); else return
 e.preventDefault()
})
document.querySelectorAll('[data-zoom]').forEach(b => b.addEventListener('click', () => { const {w, h} = size(); zoomAt(w / 2, h / 2, b.dataset.zoom > 0 ? 1.5 : 1 / 1.5) }))
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => show(b.dataset.view)))
document.querySelectorAll('input[name=mode]').forEach(i => i.addEventListener('change', () => { mode = i.value; legend(); schedule() }))
new ResizeObserver(() => { kMin = fitView(WORLD).k; if(fitName)show(fitName);else schedule() }).observe(canvas)

// Authentication stays on this origin. Only the configured map reviewer can load points.
let requestId=0
const status=$('status'),sign=$('sign'),panel=$('signer')
async function api(path,body){
 const r=await fetch('/api/'+path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store'})
 if(!r.ok)throw Object.assign(Error('Request failed'),{status:r.status})
 return r.json()
}
async function load(quiet=false){
 const seq=++requestId
 try{const {points}=await api('task-map');if(seq!==requestId)return;$('source').textContent='Reviewer data';setPoints(points);panel.replaceChildren();sign.textContent='Refresh tasks';sign.dataset.ready='1';status.textContent=points.length===1?'1 task loaded.':points.length?points.length.toLocaleString()+' tasks loaded.':'No completed work with a location yet.'}
 catch(e){if(seq!==requestId)return;delete sign.dataset.ready;sign.textContent='Sign in with Nostr';if(!quiet||![401,403].includes(e.status))status.textContent='Reviewer sign-in required.'}
}
async function authenticate(signEvent){
 await api('session',{});const challenge=await api('task-map/challenge',{});await api('task-map/login',{event:await signEvent(challenge)});await load();await account()
}
sign.onclick=async()=>{
 if(sign.dataset.ready)return load()
 panel.replaceChildren();sign.disabled=true;status.textContent='Approve the request in your Nostr signer.'
 try{
 if(window.nostr?.signEvent){await authenticate(e=>window.nostr.signEvent(e));return}
 const {connect}=await import('./vendor/primal/primal.js');const {renderQR}=await import('./market-qr.js')
 const {uri,start}=connect(),link=document.createElement('a'),qr=document.createElement('canvas');link.className='action';link.href=uri.replace(/^nostrconnect:/,'primalconnect:');link.textContent='Open Primal';panel.append(link,qr);await renderQR(qr,uri)
 status.textContent='Open Primal on this phone or scan the QR with Primal on another device.'
 const remote=await start();try{await authenticate(e=>remote.signEvent(e))}finally{await remote.close()}
 }catch{status.textContent='Sign-in failed or expired. Use the authorized Nostr account and try again.';panel.replaceChildren()}finally{sign.disabled=false}
}
$('sample').onclick=()=>{++requestId;$('source').textContent='Sample data';setPoints(samplePoints());status.textContent='Showing generated sample data, not real tasks.'}
function samplePoints(){return [[10.48,-66.9],[18,-76.8],[37.8,-122.4],[-1.29,36.82],[35.68,139.65]].flatMap(([lat,lng],j)=>Array.from({length:100},(_,i)=>[lat+.25*Math.sin(i+j),lng+.2*Math.cos(i*3+j),'approved']))}
view=fitView(WORLD);kMin=view.k;legend();setPoints([]);setupLanguage();account().catch(()=>{})
if(new URLSearchParams(location.hash.slice(1)).has('sample'))$('sample').click();else load(true)
