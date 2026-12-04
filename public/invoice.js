const hex=b=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
const EXPIRY_MARGIN=120_000;
// ---------- BOLT11 (mainnet, fixed amount by default). Signature is not checked: the mint pays what the invoice says,
// and we only rely on amount, payment hash and expiry, each cross-checked against the mint's quote.
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
function polymod(values) {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = (((chk & 0x1ffffff) << 5) ^ v) >>> 0;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ GEN[i]) >>> 0;
  }
  return chk;
}
const hrpExpand = hrp => [...hrp].map(c => c.charCodeAt(0) >> 5).concat([0], [...hrp].map(c => c.charCodeAt(0) & 31));
function bech32Decode(s) {
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return null;
  s = s.toLowerCase();
  const pos = s.lastIndexOf('1');
  if (pos < 1 || s.length - pos < 7) return null;
  const hrp = s.slice(0, pos), data = [];
  for (const c of s.slice(pos + 1)) { const v = CHARSET.indexOf(c); if (v < 0) return null; data.push(v); }
  for (const c of hrp) { const k = c.charCodeAt(0); if (k < 33 || k > 126) return null; }
  if (polymod(hrpExpand(hrp).concat(data)) !== 1) return null;
  return { hrp, data: data.slice(0, -6), text: s };
}
function from5(groups) {
  let acc = 0, bits = 0; const out = [];
  for (const v of groups) { acc = (acc << 5) | v; bits += 5; while (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); } acc &= (1 << bits) - 1; }
  return Uint8Array.from(out);
}
const int5 = g => g.reduce((a, v) => a * 32 + v, 0);
const MULT = { '': 100_000_000_000n, m: 100_000_000n, u: 100_000n, n: 100n };
/** Parses a mainnet BOLT11 invoice with an exact whole-sat amount. Throws {status:400} on anything else. */
export function parseInvoice(raw, nowMs, maxSats=10000, allowAmountless=false) {
  const bad = msg => { throw Object.assign(new Error(msg), { status: 400 }); };
  if (typeof raw !== 'string') bad('Use a Lightning invoice.');
  let s = raw.trim();
  if (/^lightning:/i.test(s)) s = s.slice(10);
  if (s.length < 40 || s.length > 2000) bad('Use a Lightning invoice.');
  const d = bech32Decode(s);
  if (!d) bad('Use a Lightning invoice.');
  const m = /^lnbc([1-9]\d{0,15})([munp]?)$/.exec(d.hrp);
  const amountless=allowAmountless && d.hrp==='lnbc';
  if (!m && !amountless) bad('Use a mainnet Lightning invoice with an amount.');
  let msat;
  if (amountless) msat=0n;
  else if (m[2] === 'p') { const p = BigInt(m[1]); if (p % 10n) bad('Use a whole-sat amount.'); msat = p / 10n; }
  else msat = BigInt(m[1]) * MULT[m[2]];
  if (msat % 1000n) bad('Use a whole-sat amount.');
  const satsBig = msat / 1000n;
  if ((!amountless && satsBig < 1n) || satsBig > BigInt(maxSats)) bad('Amount out of range.');
  const data = d.data;
  if (data.length < 7 + 104) bad('Use a Lightning invoice.');
  const ts = int5(data.slice(0, 7)), end = data.length - 104;
  let i = 7, hash = null, expiry = 3600, seenX = false;
  while (i < end) {
    if (i + 3 > end) bad('Use a Lightning invoice.');
    const type = data[i], len = data[i + 1] * 32 + data[i + 2]; i += 3;
    if (i + len > end) bad('Use a Lightning invoice.');
    const f = data.slice(i, i + len); i += len;
    if (type === 1 && len === 52) { if (hash) bad('Use a Lightning invoice.'); hash = hex(from5(f).slice(0, 32)); }
    else if (type === 6) { if (seenX || len < 1 || len > 7) bad('Use a Lightning invoice.'); seenX = true; expiry = int5(f); }
  }
  if (!hash) bad('Use a Lightning invoice.');
  const expiresAt = (ts + expiry) * 1000;
  if (ts * 1000 > nowMs + 600_000) bad('Invoice date is in the future.');
  if (expiresAt < nowMs + EXPIRY_MARGIN) bad('Invoice expires too soon.');
  return { invoice: d.text, sats: amountless ? null : Number(satsBig), paymentHash: hash, expiresAt };
}
