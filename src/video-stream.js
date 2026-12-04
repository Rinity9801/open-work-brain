// Structural checks for phone video containers. The media itself is never buffered or decoded.
const EBML = 0x1a45dfa3, SEGMENT = 0x18538067, TRACKS = 0x1654ae6b, CLUSTER = 0x1f43b675
const ENTRY = 0xae, GROUP = 0xa0
const segmentChildren = new Set([TRACKS, CLUSTER, 0x114d9b74, 0x1549a966, 0x1c53bb6b, 0x1941a469, 0x1043a770, 0x1254c367])
const maxElements = 500_000
const invalid = () => { throw new Error('Invalid video container') }
const text = bytes => String.fromCharCode(...bytes)
const uint = bytes => {
 let n = 0
 for (const b of bytes) n = n * 256 + b
 if (!Number.isSafeInteger(n)) invalid()
 return n
}
function brandType(brand) {
 if (brand === 'qt  ') return 'video/quicktime'
 if (/^3g2[a-c]$/.test(brand)) return 'video/3gpp2'
 if (/^3g[pegrs][0-9a-z]$/.test(brand)) return 'video/3gpp'
 if (/^(?:isom|iso[2-9]|mp4[12]|avc1|hvc1|hev1|av01|M4V |MSNV|XAVC|dash|cmf[cs])$/.test(brand)) return 'video/mp4'
 return null
}

// Provisional only. A matching signature does not make a file acceptable.
export function sniffVideoType(bytes) {
 if (bytes.length < 4) return null
 const first = uint(bytes.subarray(0, 4))
 if (first === EBML) return 'video/webm'
 if (bytes.length < 8 || text(bytes.subarray(4, 8)) !== 'ftyp') return null
 const p = first === 1 ? 16 : 8
 if ((first !== 1 && first < 16) || bytes.length < p + 4) return null
 return brandType(text(bytes.subarray(p, p + 4)))
}

function* parse() {
 let pos = 0, count = 0
 function* read(n, optional = false) {
  const bytes = yield n
  if (bytes === null) { if (optional) return null; invalid() }
  pos += n
  return bytes
 }
 function* skip(n) {
  if (n && !(yield -n)) invalid()
  pos += n
 }
 function endAt(n) {
  const end = pos + n
  if (!Number.isSafeInteger(end)) invalid()
  return end
 }
 function countElement() { if (++count > maxElements) invalid() }

 const first = uint(yield* read(4))
 if (first !== EBML) {
  let mime = null, video = false, media = false
  function* boxes(limit, parent, initialSize) {
   while (pos < limit) {
    countElement()
    let size = initialSize
    const start = size === undefined ? pos : pos - 4
    if (start + 8 > limit) invalid()
    if (size === undefined) {
     const header = yield* read(4, parent === 'root')
     if (header === null) break
     size = uint(header)
    }
    initialSize = undefined
    const type = text(yield* read(4))
    if (!start && type !== 'ftyp') invalid()
    if (size === 1) {
     size = uint(yield* read(8))
     if (size < 16) invalid()
    }
    const end = size === 0 ? limit : start + size
    if ((end !== Infinity && !Number.isSafeInteger(end)) || end < pos || end > limit) invalid()
    if (type === 'ftyp' && parent === 'root') {
     if (start || !size || end - pos < 8 || (end - pos) % 4) invalid()
     mime = brandType(text(yield* read(4)))
     if (!mime) invalid()
    } else if (type === 'mdat' && parent === 'root' && end > pos) {
     yield* read(1)
     media = true
    } else if (type === 'hdlr' && parent === 'mdia') {
     if (end - pos < 12) invalid()
     yield* skip(8)
     if (text(yield* read(4)) === 'vide') video = true
    } else if ((parent === 'root' && type === 'moov') || (parent === 'moov' && type === 'trak') || (parent === 'trak' && type === 'mdia')) {
     if (end === Infinity) invalid()
     yield* boxes(end, type)
    }
    yield* skip(end - pos)
   }
  }
  yield* boxes(Infinity, 'root', first)
  return mime && video && media ? mime : null
 }

 // The only unknown sizes used by streaming WebM recorders are Segment and Cluster.
 // A sibling level-one element ends an unknown-sized Cluster without consuming its header twice.
 const stack = [], videoTracks = new Set(), blockTracks = new Set(), declared = new Set()
 let header = false, docType = false, segment = false, id = EBML
 function width(firstByte, max) {
  const n = Math.clz32(firstByte) - 23
  if (n > max || !firstByte) invalid()
  return n
 }
 function* vint(firstByte, length, keepMarker) {
  let value = keepMarker ? firstByte : firstByte & (0xff >>> length)
  let unknown = !keepMarker && value === (0xff >>> length)
  if (length > 1) {
   for (const b of yield* read(length - 1)) {
    unknown = unknown && b === 255
    value = value * 256 + b
   }
  }
  if (unknown) return Infinity
  if (!Number.isSafeInteger(value)) invalid()
  return value
 }
 function pop() {
  const frame = stack.pop()
  if (frame.id === ENTRY) {
   if (!frame.track || !frame.type || declared.has(frame.track) || declared.size >= 64) invalid()
   declared.add(frame.track)
   if (frame.type === 1) videoTracks.add(frame.track)
  }
 }
 for (;;) {
  while (stack.length && stack.at(-1).end === pos) pop()
  if (id === null) {
   const firstByte = yield* read(1, true)
   if (!firstByte) break
   const b = firstByte[0]
   id = yield* vint(b, width(b, 4), true)
  }
  countElement()
  if (stack.at(-1)?.id === CLUSTER && stack.at(-1).unknown && segmentChildren.has(id)) pop()
  const parent = stack.at(-1), limit = parent?.end ?? Infinity
  const b = (yield* read(1))[0], size = yield* vint(b, width(b, 8), false)
  if (size === Infinity && !((id === SEGMENT && !parent) || (id === CLUSTER && parent?.id === SEGMENT))) invalid()
  const end = size === Infinity ? limit : endAt(size)
  if (pos > limit || end > limit) invalid()

  if ((!parent && (id === EBML || id === SEGMENT)) ||
      (parent?.id === SEGMENT && (id === TRACKS || id === CLUSTER)) ||
      (parent?.id === TRACKS && id === ENTRY) || (parent?.id === CLUSTER && id === GROUP)) {
   if (id === EBML) {
    if (header) invalid()
    header = true
   }
   if (id === SEGMENT) {
    if (!docType || segment) invalid()
    segment = true
   }
   stack.push({id, end, unknown:size === Infinity})
  } else {
   if (!parent && id !== 0xec && id !== 0xbf) invalid()
   if (id === 0x4282 && parent?.id === EBML) {
    if (docType || size !== 4 || text(yield* read(4)) !== 'webm') invalid()
    docType = true
   } else if ((id === 0xd7 || id === 0x83) && parent?.id === ENTRY) {
    if (!size || size > 8) invalid()
    const key = id === 0xd7 ? 'track' : 'type'
    if (key in parent) invalid()
    parent[key] = uint(yield* read(size))
   } else if ((id === 0xa3 && parent?.id === CLUSTER) || (id === 0xa1 && parent?.id === GROUP)) {
    if (size < 5) invalid()
    const firstByte = (yield* read(1))[0], n = width(firstByte, 8)
    if (size <= n + 3) invalid()
    const track = yield* vint(firstByte, n, false)
    const flags = (yield* read(3))[2]
    if (!track || !Number.isFinite(track)) invalid()
    // Camera video uses one frame per block. Laced (usually audio) blocks aren't evidence of video.
    if (!(flags & 6)) {
     if (!blockTracks.has(track) && blockTracks.size >= 64) invalid()
     blockTracks.add(track)
    }
   }
   if (!Number.isFinite(end)) invalid()
   yield* skip(end - pos)
  }
  id = null
 }
 if (stack.some(frame => Number.isFinite(frame.end))) invalid()
 return docType && segment && [...videoTracks].some(track => blockTracks.has(track)) ? 'video/webm' : null
}

// The parser asks for small fields (positive lengths) or discards payloads (negative lengths).
// One scratch buffer serves all input chunks, even when every header byte arrives separately.
export function createVideoInspector() {
 const parser = parse(), scratch = new Uint8Array(8)
 let step = parser.next(), consumed = 0, closed = false, mime = null
 return {
  push(bytes) {
   if (closed) invalid()
   try {
    for (let i = 0; i < bytes.length;) {
     const want = step.value, n = Math.abs(want), take = Math.min(bytes.length - i, n - consumed)
     if (want > 0) scratch.set(bytes.subarray(i, i + take), consumed)
     i += take
     consumed += take
     if (consumed === n) {
      step = parser.next(want > 0 ? scratch.subarray(0, n) : true)
      consumed = 0
     }
    }
   } catch (error) { closed = true; throw error }
  },
  finish() {
   if (closed) return mime
   closed = true
   try {
    if (consumed && step.value !== -Infinity) return null
    if (step.value === -Infinity) step = parser.next(true)
    if (!step.done) step = parser.next(null)
    if (step.done) mime = step.value
   } catch { /* A short field or unfinished container is invalid. */ }
   return mime
  }
 }
}
