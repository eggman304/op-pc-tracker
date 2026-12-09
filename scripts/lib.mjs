// Shared helpers for the daily job and the history backfill.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createClient } from '@supabase/supabase-js';

export const CATEGORY = 68; // One Piece Card Game on TCGplayer
export const TCG = `https://tcgcsv.com/tcgplayer/${CATEGORY}`;
export const UA = 'op-pc-tracker (personal collection tracker; github.com/eggman304/op-pc-tracker)';
export const SNAP_DIR = path.resolve('data/snapshots');
// Mainline booster sets: OP01..OP99, EB01..EB99, and combined ones like OP14-EB04.
export const MAINLINE = /^(OP\d{2}(-EB\d{2})?|EB\d{2})$/;

export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Accepts the project URL in any of the shapes people paste: https://REF.supabase.co, with a trailing
// slash or /rest/v1, or even the dashboard link https://supabase.com/dashboard/project/REF/...
export function cleanUrl(raw) {
  let u = String(raw || '').trim().replace(/^["']|["']$/g, '');
  const dash = /supabase\.com\/dashboard\/project\/([a-z0-9]+)/i.exec(u);
  if (dash) return `https://${dash[1]}.supabase.co`;
  if (/^[a-z0-9]{20}$/i.test(u)) return `https://${u}.supabase.co`;
  return u.replace(/\/+(rest\/v1\/?)?$/i, '').replace(/\/+$/, '');
}
export function keyKind(raw) {
  const k = String(raw || '').trim();
  if (k.startsWith('sb_secret_')) return 'secret';
  if (k.startsWith('sb_publishable_')) return 'publishable';
  if (k.split('.').length === 3) { try { return 'jwt:' + JSON.parse(Buffer.from(k.split('.')[1], 'base64url')).role; } catch { return 'jwt:?'; } }
  return 'unknown';
}
export function db() {
  const url = cleanUrl(process.env.SUPABASE_URL), key = String(process.env.SUPABASE_SERVICE_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_KEY must be set (GitHub repo secrets).');
  const kind = keyKind(key);
  console.log(`Supabase: ${url.replace(/^https:\/\/([a-z0-9]{4})[a-z0-9]*/i, 'https://$1…')} · key type ${kind}`);
  if (kind === 'publishable' || kind === 'jwt:anon')
    throw new Error('SUPABASE_SERVICE_KEY holds the PUBLIC key. Replace it with the secret one: Supabase → Project Settings → API Keys → Secret key (sb_secret_…), or the "service_role" key on the Legacy API Keys tab.');
  if (kind === 'unknown') throw new Error('SUPABASE_SERVICE_KEY doesn\'t look like a Supabase key. It should start with sb_secret_ (or be the long "service_role" key starting with eyJ).');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
export function supaError(res, what) {
  const e = res.error || {};
  const hint = e.code === '42501' ? ' → the database tables are missing access grants: re-run supabase/schema.sql in the Supabase SQL Editor (it includes the GRANT statements).'
    : res.status === 401 || res.status === 403 ? ' → the SUPABASE_SERVICE_KEY secret is probably wrong or has extra spaces; paste the Secret key (sb_secret_…) again.'
    : res.status === 404 || e.code === 'PGRST205' || e.code === '42P01' ? ' → the tables are missing: run supabase/schema.sql in the Supabase SQL Editor (or SUPABASE_URL points at the wrong project).'
    : '';
  return new Error(`Supabase error while ${what}: HTTP ${res.status ?? '?'} ${res.statusText || ''} ${e.code || ''} ${e.message || '(no message)'} ${e.details || ''} ${e.hint || ''}${hint}`.replace(/\s+/g, ' '));
}
// Fail fast, before the slow TCGCSV download, with a readable reason.
export async function preflight(sb) {
  const r = await sb.from('settings').select('id').limit(1);
  if (r.error) throw supaErr(r, 'checking the connection');
  const w = await sb.from('settings').upsert({ id: 1 }, { onConflict: 'id', ignoreDuplicates: true });
  if (w.error) throw supaErr(w, 'test write');
  console.log('Supabase connection OK');
}
const supaErr = supaError;

export async function getJSON(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      const j = await r.json();
      await sleep(250); // be polite to TCGCSV
      return j;
    } catch (e) {
      if (i >= tries) throw new Error(`GET ${url} failed: ${e.message}`);
      await sleep(1500 * i);
    }
  }
}

export const ext = (p, key) => (p.extendedData || []).find(x => x.name === key)?.value ?? null;

// "Shanks (Alternate Art) (Manga)" -> { base: "Shanks", version: "Alternate Art Manga" }
export function splitName(name) {
  // TCGplayer adds the card number to many names: "Sabo (001) (Alternate Art)" in older sets,
  // "Krieg (OP15-001) (Alternate Art)" in newer ones. Those aren't art styles, so they're dropped.
  const isNumber = t => /^\d{1,3}$/.test(t) || /^[A-Z]{1,4}\d{0,2}-\d{2,3}[A-Z]?$/i.test(t);
  const tags = [...String(name).matchAll(/\(([^)]+)\)/g)].map(m => m[1].trim()).filter(t => !isNumber(t));
  // Some names also carry the number after a dash: "Jinbe - OP14-040".
  const base = String(name).replace(/\s*\(.*$/, '').replace(/\s+-\s+[A-Z]{1,4}\d{0,2}-\d{2,3}[A-Z]?$/i, '').trim();
  return { base, tags, version: tags.length ? tags.join(' · ') : 'Standard' };
}

// Group -> "OP-05 Awakening of the New Era", "OP-14-EB04 The Azure Sea's Seven", "EB-01 Memorial Collection"
export function setLabel(g) {
  const abbr = g.abbreviation || '';
  const code = abbr.replace(/^([A-Z]+)(\d{2})/, '$1-$2');
  let title = String(g.name).includes(':') ? String(g.name).split(':').slice(1).join(':').trim() : String(g.name);
  title = title.replace(/^Extra Booster\s+/i, '');
  return MAINLINE.test(abbr) ? `${code} ${title}` : String(g.name);
}

// Masterset ordering: OP sets by number, then EB sets.
export function setOrder(abbr) {
  const op = /^OP(\d{2})/.exec(abbr), eb = /^EB(\d{2})$/.exec(abbr);
  if (op) return +op[1];
  if (eb) return 100 + +eb[1];
  return 500;
}

// One price per product: prefer Normal, then Foil, then whatever exists.
export function pickPrices(rows) {
  const by = new Map();
  for (const r of rows || []) {
    const cur = by.get(r.productId);
    const rank = r.subTypeName === 'Normal' ? 0 : r.subTypeName === 'Foil' ? 1 : 2;
    if (!cur || rank < cur.rank) by.set(r.productId, { rank, market: r.marketPrice ?? null, low: r.lowPrice ?? null });
  }
  return by;
}

// ---- snapshots: data/snapshots/YYYY-MM-DD.json.gz = { productId: [market, low] } for every single ----
export function writeSnapshot(d, snap) {
  fs.mkdirSync(SNAP_DIR, { recursive: true });
  fs.writeFileSync(path.join(SNAP_DIR, `${d}.json.gz`), zlib.gzipSync(JSON.stringify(snap)));
}
export function readSnapshot(d) {
  const f = path.join(SNAP_DIR, `${d}.json.gz`);
  return fs.existsSync(f) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(f))) : null;
}
export function snapshotDates() {
  if (!fs.existsSync(SNAP_DIR)) return [];
  return fs.readdirSync(SNAP_DIR).filter(f => /^\d{4}-\d{2}-\d{2}\.json\.gz$/.test(f)).map(f => f.slice(0, 10)).sort();
}

// Market row for day d, chained from the previous snapshot over cards present both days.
export function marketRow(d, snap, prevSnap, prevValue) {
  let raw = 0, singles = 0;
  for (const v of Object.values(snap)) if (v[0] > 0) { raw += v[0]; singles++; }
  if (!prevSnap || !prevValue) return { d, value: round(raw), raw_total: round(raw), singles, up: null, down: null };
  let a = 0, b = 0, up = 0, down = 0;
  for (const [id, v] of Object.entries(snap)) {
    const p = prevSnap[id];
    if (!(v[0] > 0) || !p || !(p[0] > 0)) continue;
    a += p[0]; b += v[0];
    if (v[0] > p[0]) up++; else if (v[0] < p[0]) down++;
  }
  const value = a > 0 ? prevValue * (b / a) : prevValue;
  return { d, value: round(value), raw_total: round(raw), singles, up, down };
}
export const round = v => Math.round(v * 100) / 100;

// Rebuild the whole market table from every snapshot on disk (used after a backfill).
export async function rebuildMarket(sb) {
  const dates = snapshotDates();
  let prev = null, prevValue = null;
  const rows = [];
  for (const d of dates) {
    const s = readSnapshot(d);
    const row = marketRow(d, s, prev, prevValue);
    rows.push(row); prev = s; prevValue = row.value;
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from('market').upsert(rows.slice(i, i + 500));
    if (error) throw error;
  }
  return rows.length;
}

// Fill price history for tracked products from snapshots on disk.
// onlyMissing: only products with <= 1 stored day (newly added cards).
export async function fillHistory(sb, { onlyMissing = true } = {}) {
  const { data: cards, error } = await sb.from('cards').select('product_id').not('product_id', 'is', null);
  if (error) throw error;
  let ids = [...new Set(cards.map(c => c.product_id))];
  if (onlyMissing) {
    const { data: counts, error: e2 } = await sb.rpc('history_counts');
    if (e2) throw e2;
    const n = new Map(counts.map(r => [r.product_id, Number(r.n)]));
    ids = ids.filter(id => (n.get(id) || 0) <= 1);
  }
  if (!ids.length) return 0;
  const rows = [];
  for (const d of snapshotDates()) {
    const s = readSnapshot(d);
    for (const id of ids) { const v = s[id]; if (v && (v[0] != null || v[1] != null)) rows.push({ product_id: id, d, market: v[0], low: v[1] }); }
  }
  for (let i = 0; i < rows.length; i += 1000) {
    const { error: e3 } = await sb.from('prices').upsert(rows.slice(i, i + 1000));
    if (e3) throw e3;
  }
  return rows.length;
}

export async function fetchAll(build, page = 1000) {
  const out = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await build().range(from, from + page - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < page) return out;
  }
}
