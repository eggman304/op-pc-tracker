// One-time (re-runnable) history backfill from TCGCSV's daily archives.
// Downloads https://tcgcsv.com/archive/tcgplayer/prices-YYYY-MM-DD.ppmd.7z, keeps only One Piece,
// and writes data/snapshots/YYYY-MM-DD.json.gz. Then rebuilds the market index and fills the
// price history of every card you track.
//
// Defaults: one snapshot a week from 2024-02-08, then every day for the last 200 days.
// Skips dates already on disk, and stops cleanly before the time budget so it can be re-run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { CATEGORY, UA, db, pickPrices, writeSnapshot, snapshotDates, rebuildMarket, fillHistory, fetchAll, sleep, preflight } from './lib.mjs';

const START = process.env.START || '2024-02-08';
const DAILY_DAYS = +(process.env.DAILY_DAYS || 200);
const WEEKLY_STEP = +(process.env.WEEKLY_STEP || 7);
const BUDGET_MIN = +(process.env.BUDGET_MIN || 300);
const t0 = Date.now();
const sb = db();

const iso = t => new Date(t).toISOString().slice(0, 10);
function plan() {
  const today = Date.UTC(...new Date().toISOString().slice(0, 10).split('-').map((x, i) => i === 1 ? x - 1 : +x));
  const dailyFrom = today - DAILY_DAYS * 864e5;
  const out = [];
  for (let t = Date.parse(START + 'T00:00:00Z'); t < dailyFrom; t += WEEKLY_STEP * 864e5) out.push(iso(t));
  for (let t = Math.max(dailyFrom, Date.parse(START + 'T00:00:00Z')); t < today; t += 864e5) out.push(iso(t));
  return [...new Set(out)];
}

async function main() {
  await preflight(sb);
  const singles = new Set((await fetchAll(() => sb.from('catalog').select('product_id'))).map(r => r.product_id));
  if (!singles.size) throw new Error('Catalog is empty: run the daily job once before the backfill.');
  const have = new Set(snapshotDates());
  const todo = plan().filter(d => !have.has(d));
  console.log(`${todo.length} archive days to fetch (${have.size} already on disk)`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tcgcsv-'));
  let done = 0, missing = 0;
  for (const d of todo) {
    if ((Date.now() - t0) / 60000 > BUDGET_MIN) { console.log('Time budget reached; re-run the workflow to continue.'); break; }
    const file = path.join(tmp, `${d}.7z`);
    let ok = false;
    for (let tryN = 1; tryN <= 5 && !ok; tryN++) {
      try {
        const r = await fetch(`https://tcgcsv.com/archive/tcgplayer/prices-${d}.ppmd.7z`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(180000) });
        if (r.status === 404) { console.log(d, 'no archive (404)'); break; }
        if (r.status === 429) { const wait = Math.min(300, +(r.headers.get('retry-after') || 0) || 60 * tryN); console.log(d, `rate limited, waiting ${wait}s`); await sleep(wait * 1000); continue; }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
        ok = true;
      } catch (e) { console.log(d, `download failed (try ${tryN}):`, e.message); await sleep(3000 * tryN); }
    }
    if (!ok) { missing++; continue; }
    const out = path.join(tmp, d);
    try {
    try {
      execFileSync('7z', ['x', '-y', `-o${out}`, file, `*/${CATEGORY}/*`, '-r'], { stdio: 'ignore' });
    } catch (e) { console.log(d, 'extract failed', e.message); fs.rmSync(file, { force: true }); continue; }
    const snap = {};
    const walk = dir => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); if (f.isDirectory()) walk(p); else if (f.name === 'prices') add(p); } };
    const add = p => {
      if (!p.split(path.sep).includes(String(CATEGORY))) return;
      try {
        const j = JSON.parse(fs.readFileSync(p, 'utf8'));
        for (const [id, v] of pickPrices(j.results || j)) if (singles.has(id) && (v.market != null || v.low != null)) snap[id] = [v.market, v.low];
      } catch {}
    };
    if (fs.existsSync(out)) walk(out);
    if (Object.keys(snap).length) { writeSnapshot(d, snap); done++; console.log(d, Object.keys(snap).length, 'singles'); }
    else console.log(d, 'no One Piece prices in archive');
    } catch (e) { console.log(d, 'skipped:', e.message); }
    fs.rmSync(file, { force: true }); fs.rmSync(out, { recursive: true, force: true });
    await sleep(2000); // gentle on TCGCSV
  }
  console.log(`Fetched ${done} days, ${missing} missing.`);
  console.log('Market rows:', await rebuildMarket(sb));
  console.log('History rows:', await fillHistory(sb, { onlyMissing: false }));
}

main().catch(e => { console.error(e?.message || e); if (e && !(e instanceof Error)) console.error(JSON.stringify(e)); process.exit(1); });
