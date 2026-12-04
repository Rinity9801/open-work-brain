import {forgeMint} from './forge-transport.js'
// Forge mint wallet for Open Work. One funded pool, Lightning payouts for earned work.
// Contract: CONTRACT.md. Schema and balance triggers: migrations/0003.sql.
// Rules this file keeps: crypto material is sealed in D1 before the mint sees it; a melt is sent at most
// once per payout; every ambiguous answer freezes state until reconcile reads the mint; errors carry no
// secrets, quote ids, proofs or invoices.
import {
  Amount, Keyset, Mint, constructUnblindedSignature, createRandomRawBlindedMessage, hashToCurve, pointFromHex,
  verifyDLEQProof,
} from '@cashu/cashu-ts';

export const FUND_SATS = 1000;
export const BUDGETS = Object.freeze({ place: 500, book: 200, nuance: 120 }); // credited by SQL trigger
export const FEE_POOL = FUND_SATS - BUDGETS.place - BUDGETS.book - BUDGETS.nuance; // 180, credited by SQL trigger
// Explicit funding split, sized for 10 to 30 sat payouts: 64 outputs, many 8/16/32s, a few small coins.
export const FUND_SPLIT = Object.freeze([[32, 17], [16, 20], [8, 12], [4, 7], [2, 4], [1, 4]]);
export const FUND_AMOUNTS = Object.freeze(FUND_SPLIT.flatMap(([a, k]) => Array(k).fill(a)));
export const MAX_EXCESS = 64; // most a payout may lock above its face value (inputs minus invoice)
export const MAX_INPUTS = 40;
export const MAX_PAYOUT = 10000;
const MAX_COINS = 400;
const EXPIRY_MARGIN = 120_000; // an invoice or quote must live at least this long when we commit to it
const RELEASE_GRACE = 60_000; // after quote expiry, before an unpaid payout is released
if (FUND_AMOUNTS.reduce((a, b) => a + b, 0) !== FUND_SATS || FEE_POOL !== 180) throw new Error('forge constants');

const te = new TextEncoder(), td = new TextDecoder();
const hex = b => Array.from(b, v => v.toString(16).padStart(2, '0')).join('');
function unhex(h) {
  if (typeof h !== 'string' || h.length % 2 || !/^[0-9a-f]*$/i.test(h)) throw new Error('hex');
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}
const b64 = b => { let s = ''; for (const v of b) s += String.fromCharCode(v); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
const sha = async s => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', typeof s === 'string' ? te.encode(s) : s)));
/** Amount-like to safe integer, NaN when it is not one. */
export function amt(x) { try { const v = Amount.from(x).toNumber(); return Number.isSafeInteger(v) ? v : NaN; } catch { return NaN; } }
const pow2 = v => Number.isSafeInteger(v) && v > 0 && v <= 2 ** 30 && (v & (v - 1)) === 0;
const bitLength = v => (v > 0 ? Math.floor(Math.log2(v)) + 1 : 0);
const sum = xs => xs.reduce((a, b) => a + b, 0);

// ---------- BOLT11 (mainnet, amount required). Signature is not checked: the mint pays what the invoice says,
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
export function parseInvoice(raw, nowMs, maxSats=MAX_PAYOUT) {
  const bad = msg => { throw Object.assign(new Error(msg), { status: 400 }); };
  if (typeof raw !== 'string') bad('Use a Lightning invoice.');
  let s = raw.trim();
  if (/^lightning:/i.test(s)) s = s.slice(10);
  if (s.length < 40 || s.length > 2000) bad('Use a Lightning invoice.');
  const d = bech32Decode(s);
  if (!d) bad('Use a Lightning invoice.');
  const m = /^lnbc([1-9]\d{0,15})([munp]?)$/.exec(d.hrp);
  if (!m) bad('Use a mainnet Lightning invoice with an amount.');
  let msat;
  if (m[2] === 'p') { const p = BigInt(m[1]); if (p % 10n) bad('Use a whole-sat amount.'); msat = p / 10n; }
  else msat = BigInt(m[1]) * MULT[m[2]];
  if (msat % 1000n) bad('Use a whole-sat amount.');
  const satsBig = msat / 1000n;
  if (satsBig < 1n || satsBig > BigInt(maxSats)) bad('Amount out of range.');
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
  return { invoice: d.text, sats: Number(satsBig), paymentHash: hash, expiresAt };
}

// ---------- Coin selection: smallest input sum that covers amount + fee reserve + input fees, bounded excess.
/**
 * coins: [{y, amount, keyset}], ppkOf(keysetId) -> input_fee_ppk.
 * Returns {coins, sum, inputFee, count} or null. sum - amount <= maxExcess always.
 */
export function selectInputs(coins, amount, feeReserve, ppkOf, maxExcess, maxInputs = MAX_INPUTS) {
  if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(feeReserve) || feeReserve < 0) return null;
  maxExcess = Math.min(maxExcess, MAX_EXCESS);
  if (!Number.isSafeInteger(maxExcess) || maxExcess < feeReserve) return null;
  const limit = amount + maxExcess, W = limit + 1;
  const list = coins.filter(c => pow2(c.amount) && c.amount <= limit).slice(0, MAX_COINS);
  const cost = new Float64Array(W).fill(Infinity); cost[0] = 0;
  const take = new Uint8Array(list.length * W);
  list.forEach((c, i) => {
    const ppk = ppkOf(c.keyset);
    if (!Number.isInteger(ppk) || ppk < 0) return;
    const w = ppk * 1000 + 1; // minimise fee first, then input count (count < 1000)
    for (let s = limit; s >= c.amount; s--) {
      const v = cost[s - c.amount] + w;
      if (v < cost[s]) { cost[s] = v; take[i * W + s] = 1; }
    }
  });
  for (let s = amount + feeReserve; s <= limit; s++) {
    if (cost[s] === Infinity) continue;
    const ppk = Math.floor(cost[s] / 1000), count = cost[s] % 1000, fee = Math.ceil(ppk / 1000);
    if (count > maxInputs || s < amount + feeReserve + fee) continue;
    const picked = []; let r = s;
    for (let i = list.length - 1; i >= 0 && r > 0; i--) if (take[i * W + r]) { picked.push(list[i]); r -= list[i].amount; }
    if (r !== 0 || picked.length !== count) return null; // never happens; fail closed if it does
    return { coins: picked, sum: s, inputFee: fee, count };
  }
  return null;
}

// ---------- Sealing (AES-256-GCM, key = env.WALLET_KEY hex, AAD binds each blob to its row).
let keyCache = null;
async function walletKey(c) {
  const h = c.env.WALLET_KEY;
  if (typeof h !== 'string' || !/^[0-9a-f]{64}$/i.test(h)) c.fail(503, 'Wallet unavailable.');
  if (!keyCache || keyCache.h !== h) keyCache = { h, k: crypto.subtle.importKey('raw', unhex(h), 'AES-GCM', false, ['encrypt', 'decrypt']) };
  return keyCache.k;
}
async function seal(c, aad, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, await walletKey(c), te.encode(JSON.stringify(value))));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return 'v1.' + b64(out);
}
async function open(c, aad, blob) {
  try {
    if (typeof blob !== 'string' || !blob.startsWith('v1.')) throw 0;
    const raw = unb64(blob.slice(3));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: te.encode(aad) }, await walletKey(c), raw.slice(12));
    return JSON.parse(td.decode(pt));
  } catch (e) { if (e && e.status) throw e; c.fail(503, 'Wallet unavailable.'); }
}

// ---------- Blinded outputs and proofs.
/** Fresh random outputs {a, id, B, r, s}; blanks (NUT-08) carry a=1 and take their amount from the mint. */
function makeOutputs(keysetId, amounts) {
  return amounts.map(a => {
    const m = createRandomRawBlindedMessage();
    return { a, id: keysetId, B: m.B_.toHex(true), r: m.r.toString(16).padStart(64, '0'), s: td.decode(m.secret) };
  });
}
const validOut = o => o && pow2(o.a) && typeof o.id === 'string' && /^0[23][0-9a-f]{64}$/.test(o.B) && /^[0-9a-f]{64}$/.test(o.r) && /^[0-9a-f]{64}$/.test(o.s);
const wire = o => ({ amount: Amount.from(o.a), id: o.id, B_: o.B });
/** Unblinds one mint signature for one of our outputs. Throws (fail closed) on any mismatch or a bad DLEQ. */
function toProof(o, sig, keysets, blank = false) {
  if (!validOut(o) || !sig || sig.id !== o.id || typeof sig.C_ !== 'string') throw new Error('sig');
  const a = amt(sig.amount), ks = keysets.get(sig.id);
  if (!ks || !pow2(a) || !ks.keys[String(a)] || (!blank && a !== o.a)) throw new Error('sig');
  const A = pointFromHex(ks.keys[String(a)]), C_ = pointFromHex(sig.C_), B_ = pointFromHex(o.B);
  const dl = sig.dleq;
  if (!dl || typeof dl.s !== 'string' || typeof dl.e !== 'string' || !verifyDLEQProof({ s: unhex(dl.s), e: unhex(dl.e) }, B_, C_, A)) throw new Error('dleq');
  const secret = te.encode(o.s);
  const C = constructUnblindedSignature({ C_, id: sig.id }, BigInt('0x' + o.r), secret, A).C.toHex(true);
  return { y: hashToCurve(secret).toHex(true), amount: a, keyset: sig.id, secret: o.s, C };
}
const proofAad = p => `proof:${p.y}:${p.amount}:${p.keyset}`;
async function insertProofs(c, origin, proofs) {
  return Promise.all(proofs.map(async p => c.db.prepare('INSERT INTO wallet_proofs(y,keyset,amount,enc,origin) VALUES(?,?,?,?,?)')
    .bind(p.y, p.keyset, p.amount, await seal(c, proofAad(p), { s: p.secret, C: p.C }), origin)));
}
/** NUT-09: signatures the mint already issued for these outputs, by B_. null if the mint could not answer. */
async function restored(c, outs) {
  let r;
  try { r = await c.mint().restore({ outputs: outs.map(wire) }); } catch { return null; }
  if (!r || !Array.isArray(r.outputs) || !Array.isArray(r.signatures) || r.outputs.length !== r.signatures.length || r.outputs.length > outs.length) return null;
  const map = new Map();
  r.outputs.forEach((o, i) => { if (o && typeof o.B_ === 'string') map.set(o.B_, r.signatures[i]); });
  return map;
}

// ---------- Keysets.
async function loadKeysets(c) {
  const rows = (await c.db.prepare('SELECT id,input_fee_ppk,keys FROM wallet_keysets').all()).results;
  return new Map(rows.map(r => [r.id, { id: r.id, fee: r.input_fee_ppk, keys: JSON.parse(r.keys) }]));
}
/** The mint's active sat keyset, verified against its id and pinned in D1 on first sight. */
async function activeKeyset(c) {
  const mint = c.mint(), r = await mint.getKeySets();
  const list = (Array.isArray(r?.keysets) ? r.keysets : []).filter(k => k && k.unit === 'sat' && k.active === true && typeof k.id === 'string' && k.id.length <= 66);
  if (!list.length) c.fail(502, 'Mint has no usable keyset.');
  list.sort((a, b) => (a.input_fee_ppk ?? 0) - (b.input_fee_ppk ?? 0) || (a.id < b.id ? -1 : 1));
  const meta = list[0], fee = meta.input_fee_ppk ?? 0;
  if (!Number.isInteger(fee) || fee < 0 || fee > 1000) c.fail(502, 'Mint fees are out of range.');
  const known = await c.db.prepare('SELECT id,input_fee_ppk,keys FROM wallet_keysets WHERE id=?').bind(meta.id).first();
  if (known) {
    if (known.input_fee_ppk !== fee) c.fail(502, 'Mint keyset changed.');
    return { id: known.id, fee, keys: JSON.parse(known.keys) };
  }
  const kr = await mint.getKeys(meta.id);
  const mk = (Array.isArray(kr?.keysets) ? kr.keysets : []).find(k => k && k.id === meta.id);
  let ok = false;
  try { ok = !!mk && mk.unit === 'sat' && Keyset.verifyKeysetId(mk); } catch { ok = false; }
  if (!ok) c.fail(502, 'Mint keyset could not be verified.');
  const keys = {};
  for (const [a, h] of Object.entries(mk.keys || {})) {
    const v = Number(a);
    if (!pow2(v) || String(v) !== a) continue; // denominations we never use are left out
    if (typeof h !== 'string' || !/^0[23][0-9a-f]{64}$/.test(h)) c.fail(502, 'Mint keyset could not be verified.');
    try { pointFromHex(h); } catch { c.fail(502, 'Mint keyset could not be verified.'); }
    keys[a] = h;
  }
  if (!keys['1']) c.fail(502, 'Mint keyset could not be verified.');
  await c.db.prepare("INSERT OR IGNORE INTO wallet_keysets(id,unit,input_fee_ppk,keys,added) VALUES(?,'sat',?,?,?)").bind(meta.id, fee, JSON.stringify(keys), c.now()).run();
  return { id: meta.id, fee, keys };
}

function requireWorker(c){if(typeof c.id!=='string'||!c.id)c.fail(401,'Start a worker session first.');return c.id}
// ---------- Worker side.
const STATE_VIEW = { reserved: 'pending', pending: 'pending', paid: 'paid', failed: 'failed', frozen: 'review' };
const feeOf = p => (p.state === 'paid' ? p.fee_hold - p.change : p.state === 'failed' ? 0 : p.fee_hold);
const available = async (c, worker) => (await c.db.prepare('SELECT sats FROM wallet_available WHERE worker=?').bind(worker).first('sats')) ?? 0;

async function balance(c) {
  const worker = requireWorker(c);
  const rows = (await c.db.prepare("SELECT amount,fee_hold,change,state FROM wallet_payouts WHERE worker=? AND state!='new' ORDER BY created DESC LIMIT 25").bind(worker).all()).results;
  const earned=Math.max(0,await available(c,worker));
  return c.json({ available: earned, ...(earned>MAX_PAYOUT?{withdrawable:MAX_PAYOUT}:{}), payouts: rows.map(p => ({ amount: p.amount, fee: feeOf(p), state: STATE_VIEW[p.state] })) });
}

async function pay(c) {
  const worker = requireWorker(c);
  const x = await c.body(c.req, 4096);
  const inv = parseInvoice(x.invoice, c.now());
  const db = c.db;
  const funding = await db.prepare("SELECT payment_hash FROM wallet_funding WHERE status='funded'").first();
  if (!funding) c.fail(409, 'Payouts are not open yet.');
  if (inv.paymentHash === funding.payment_hash) c.fail(400, 'Use your own invoice.');
  if (!(await db.prepare("SELECT 1 AS k FROM submissions WHERE worker=? AND state='accepted' LIMIT 1").bind(worker).first('k'))) c.fail(403, 'Payouts open after your first accepted task.');
  if (inv.sats !== Math.min(MAX_PAYOUT,await available(c, worker))) c.fail(409, 'Use an invoice for your exact available balance.');
  const invoiceHash = await sha('invoice:' + inv.invoice);
  if (await db.prepare('SELECT 1 AS k FROM wallet_payouts WHERE payment_hash=? OR invoice_hash=?').bind(inv.paymentHash, invoiceHash).first('k')) c.fail(409, 'This invoice was already used.');
  if (await db.prepare("SELECT 1 AS k FROM wallet_payouts WHERE worker=? AND state IN ('new','reserved','pending','frozen')").bind(worker).first('k')) c.fail(409, 'A payout is already in progress.');

  const mint = c.mint();
  const ks = await activeKeyset(c); // change outputs go to the active keyset
  const q = await mint.createMeltQuoteBolt11({ unit: 'sat', request: inv.invoice });
  const feeReserve = amt(q?.fee_reserve), nowS = c.now() / 1000;
  if (!q || typeof q.quote !== 'string' || !q.quote || q.quote.length > 256 || amt(q.amount) !== inv.sats || (q.unit !== undefined && q.unit !== 'sat')
    || q.state !== 'UNPAID' || !Number.isSafeInteger(q.expiry) || q.expiry < nowS + EXPIRY_MARGIN / 1000
    || !Number.isSafeInteger(feeReserve) || feeReserve < 0
    || (typeof q.request === 'string' && q.request.toLowerCase() !== inv.invoice)) c.fail(502, 'The mint could not quote this invoice.');

  const pool = (await db.prepare('SELECT fees FROM wallet_pool WHERE id=1').first('fees')) ?? 0;
  const keysets = await loadKeysets(c);
  const coins = (await db.prepare("SELECT y,amount,keyset FROM (SELECT y,amount,keyset,row_number() OVER(PARTITION BY amount ORDER BY y) AS ord FROM wallet_proofs WHERE state='unspent' AND amount<=?) ORDER BY ord,amount,y LIMIT ?").bind(inv.sats + MAX_EXCESS, MAX_COINS).all()).results;
  const sel = selectInputs(coins, inv.sats, feeReserve, id => keysets.get(id)?.fee ?? -1, Math.min(MAX_EXCESS, pool));
  if (!sel) c.fail(409, 'This payout cannot be covered right now. Try a different amount.');
  const over = sel.sum - inv.sats - sel.inputFee; // the most the mint can owe back as change
  const blanks = makeOutputs(ks.id, Array(bitLength(over)).fill(1));
  const pid = crypto.randomUUID(), t = c.now(), expiry = Math.min(inv.expiresAt, q.expiry * 1000);
  const ys = sel.coins.map(k => k.y);
  try {
    await db.batch([
      db.prepare("INSERT INTO wallet_payouts(id,worker,amount,input_sum,input_count,fee_hold,payment_hash,invoice_hash,quote_hash,quote_enc,blanks_enc,expiry,state,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'new',?,?)")
        .bind(pid, worker, inv.sats, sel.sum, sel.count, sel.sum - inv.sats, inv.paymentHash, invoiceHash, await sha('melt-quote:' + q.quote),
          await seal(c, 'payout-quote:' + pid, { q: q.quote }), await seal(c, 'payout-blanks:' + pid, blanks), expiry, t, t),
      db.prepare(`UPDATE wallet_proofs SET state='reserved',payout=? WHERE state='unspent' AND y IN (${ys.map(() => '?').join(',')})`).bind(pid, ...ys),
      db.prepare("UPDATE wallet_payouts SET state='reserved',updated=? WHERE id=? AND state='new'").bind(t, pid),
    ]);
  } catch { c.fail(409, 'This payout could not be reserved. Try again.'); }

  const p = await db.prepare('SELECT * FROM wallet_payouts WHERE id=?').bind(pid).first();
  let inputs;
  try { inputs = await reservedInputs(c, p, keysets); } catch { await freeze(c, p); c.fail(503, 'Wallet unavailable.'); }
  let res;
  try { res = await mint.meltBolt11({ quote: q.quote, inputs, outputs: blanks.map(wire) }); }
  catch { await markPending(c, p); return payoutView(c, p.id, 202); } // ambiguous: frozen until reconcile
  if (!res || (res.quote !== undefined && res.quote !== q.quote)) { await markPending(c, p); return payoutView(c, p.id, 202); }
  if (res.state === 'PAID') {
    const pairs = Array.isArray(res.change) && res.change.length ? pairChange(blanks, res.change) : over > 0 ? await restoredChange(c, blanks) : [];
    if (pairs) await settle(c, p, pairs, keysets, res.payment_preimage); else await markPending(c, p);
  } else await markPending(c, p);
  return payoutView(c, p.id, (await stateOf(c, p.id)) === 'paid' ? 200 : 202);
}

async function reservedInputs(c, p, keysets) {
  const rows = (await c.db.prepare("SELECT y,amount,keyset,enc FROM wallet_proofs WHERE payout=? AND state='reserved' ORDER BY y").bind(p.id).all()).results;
  if (rows.length !== p.input_count || sum(rows.map(r => r.amount)) !== p.input_sum) throw new Error('inputs');
  return Promise.all(rows.map(async r => {
    const v = await open(c, proofAad(r), r.enc);
    if (!v || typeof v.s !== 'string' || typeof v.C !== 'string' || !keysets.has(r.keyset) || hashToCurve(te.encode(v.s)).toHex(true) !== r.y) throw new Error('inputs');
    return { id: r.keyset, amount: Amount.from(r.amount), secret: v.s, C: v.C };
  }));
}
function pairChange(blanks, sigs) {
  if (!Array.isArray(sigs) || sigs.length > blanks.length) return null;
  return sigs.map((sig, i) => ({ o: blanks[i], sig }));
}
/** Change recovery by NUT-09 for our saved blanks. [] means the mint signed none; null means ask again later. */
async function restoredChange(c, blanks) {
  if (!blanks.length) return [];
  const map = await restored(c, blanks);
  return map ? blanks.filter(o => map.has(o.B)).map(o => ({ o, sig: map.get(o.B) })) : null;
}
async function settle(c, p, pairs, keysets, preimage) {
  const hasReceipt=typeof preimage==='string'&&/^[a-f0-9]{64}$/i.test(preimage);
  if(hasReceipt&&await sha(unhex(preimage))!==p.payment_hash)return freeze(c,p);

  let proofs;
  try { proofs = pairs.map(({ o, sig }) => toProof(o, sig, keysets, true)); } catch { return freeze(c, p); }
  const change = sum(proofs.map(k => k.amount));
  if (change > p.fee_hold || new Set(proofs.map(k => k.y)).size !== proofs.length) return freeze(c, p);
  try {
    await c.db.batch([...await insertProofs(c, p.id, proofs),
      c.db.prepare("UPDATE wallet_payouts SET state='paid',change=?,updated=? WHERE id=? AND state IN ('reserved','pending')").bind(change, c.now(), p.id),
      ...(hasReceipt?[c.db.prepare('INSERT OR IGNORE INTO wallet_receipts(payout,checked) VALUES(?,?)').bind(p.id,c.now())]:[])]);
  } catch { /* lost a race with another settle, or inconsistent: state is re-read by the caller */ }
}
const stateOf = (c, id) => c.db.prepare('SELECT state FROM wallet_payouts WHERE id=?').bind(id).first('state');
const markPending = (c, p) => c.db.prepare("UPDATE wallet_payouts SET state='pending',updated=? WHERE id=? AND state IN ('reserved','pending')").bind(c.now(), p.id).run();
const freeze = (c, p) => c.db.prepare("UPDATE wallet_payouts SET state='frozen',updated=? WHERE id=? AND state IN ('reserved','pending')").bind(c.now(), p.id).run();
async function payoutView(c, id, status = 200) {
  const p = await c.db.prepare('SELECT amount,fee_hold,change,state FROM wallet_payouts WHERE id=?').bind(id).first();
  return c.json({ state: STATE_VIEW[p.state] || 'review', amount: p.amount, fee: feeOf(p) }, status);
}

/** Reads the mint for the caller's own open payout. Never sends a melt. */
async function reconcile(c) {
  const worker = requireWorker(c);
  const p = await c.db.prepare("SELECT * FROM wallet_payouts WHERE worker=? AND state IN ('reserved','pending') LIMIT 1").bind(worker).first();
  if (!p) {
    const last = await c.db.prepare("SELECT id FROM wallet_payouts WHERE worker=? AND state!='new' ORDER BY created DESC LIMIT 1").bind(worker).first('id');
    return last ? payoutView(c, last) : c.json({ state: 'none', amount: 0, fee: 0 });
  }
  const mint = c.mint(), quote = (await open(c, 'payout-quote:' + p.id, p.quote_enc)).q;
  const q = await mint.checkMeltQuoteBolt11(quote);
  if (!q || q.quote !== quote || amt(q.amount) !== p.amount) { await freeze(c, p); return payoutView(c, p.id); }
  if (q.state === 'PAID') {
    const blanks = await open(c, 'payout-blanks:' + p.id, p.blanks_enc);
    if (!Array.isArray(blanks) || !blanks.every(validOut)) { await freeze(c, p); return payoutView(c, p.id); }
    const pairs = Array.isArray(q.change) && q.change.length ? pairChange(blanks, q.change) : await restoredChange(c, blanks);
    if (pairs) await settle(c, p, pairs, await loadKeysets(c), q.payment_preimage); else await markPending(c, p);
    return payoutView(c, p.id);
  }
  if (q.state === 'UNPAID') {
    const ys = (await c.db.prepare("SELECT y FROM wallet_proofs WHERE payout=? AND state='reserved'").bind(p.id).all()).results.map(r => r.y);
    const r = await mint.check({ Ys: ys });
    const states = Array.isArray(r?.states) ? r.states : [];
    const byY = new Map(states.map(s => [s?.Y, s?.state]));
    if (ys.length !== p.input_count || states.length !== ys.length || !ys.every(y => byY.has(y))) { await markPending(c, p); return payoutView(c, p.id); }
    if (ys.some(y => byY.get(y) === 'SPENT')) { await freeze(c, p); return payoutView(c, p.id); } // unpaid yet spent: inconsistent
    if (ys.every(y => byY.get(y) === 'UNSPENT') && c.now() > p.expiry + RELEASE_GRACE) {
      // The quote has expired unpaid with every input unspent: nothing left can move these proofs.
      await c.db.prepare("UPDATE wallet_payouts SET state='failed',updated=? WHERE id=? AND state IN ('reserved','pending')").bind(c.now(), p.id).run();
      return payoutView(c, p.id);
    }
  }
  await markPending(c, p);
  return payoutView(c, p.id, 202);
}

/**
 * Routes /api/wallet/*. ctx = {id, body, fail, json} from the worker. deps = {mint, now} for tests.
 * The outer worker already enforces same-origin POSTs; this checks again.
 */
export async function forge(req, env, ctx, deps = {}) {
  const url = new URL(req.url), p = url.pathname, method = req.method;
  let mint = null;
  const c = {
    req, env, db: env.DB, id: ctx.id ?? null, body: ctx.body, fail: ctx.fail, json: ctx.json,
    now: deps.now || Date.now,
    mint() {
      if (mint) return mint;
      if (deps.mint) return (mint = deps.mint);
      return (mint = forgeMint());
    },
  };
  if (!c.db) ctx.fail(503, 'Wallet unavailable.');
  if (method === 'POST' && req.headers.get('origin') !== url.origin) ctx.fail(403, 'Same-origin request required.');
  if(p==='/api/wallet/check'&&method==='GET'){
    if(!env.REVIEW_TOKEN||req.headers.get('authorization')!=='Bearer '+env.REVIEW_TOKEN)c.fail(403,'Private wallet.')
    let stage='keyset';try{const ks=await activeKeyset(c)
    stage='records';const rows=(await c.db.prepare("SELECT y,keyset,amount,enc FROM wallet_proofs WHERE state='unspent' ORDER BY y LIMIT 100").all()).results
    if(!rows.length)return c.json({unspent:0,sats:0})
    stage='decryption';for(const r of rows){const v=await open(c,proofAad(r),r.enc);if(!v||!v.s||!v.C||hashToCurve(te.encode(v.s)).toHex(true)!==r.y)c.fail(503,'Wallet record mismatch.')}
    stage='mint read-back';const check=await c.mint().check({Ys:rows.map(r=>r.y)}),verified=new Set(check.states.filter(x=>x.state==='UNSPENT').map(x=>x.Y))
    if(!rows.every(r=>verified.has(r.y)))c.fail(503,'Mint state mismatch.')
    return c.json({unspent:rows.length,sats:sum(rows.map(r=>r.amount)),activeSatKeyset:!!ks.id})}catch(e){if(e.status)throw e;const label=/illegal invocation/i.test(String(e))?'invalid fetch binding':/fetch|network/i.test(String(e))?'network':/operation is not implemented/i.test(String(e))?'unsupported runtime':e.name==='TypeError'?'type error':'provider error';c.fail(503,'Wallet check: '+stage+' ('+label+').')}
  }
  if (p === '/api/wallet/balance' && method === 'GET') return balance(c);
  if (p === '/api/wallet/pay' && method === 'POST') return pay(c);
  if (p === '/api/wallet/reconcile' && method === 'POST') return reconcile(c);
  return ctx.json({ error: 'Not found.' }, 404);
}
