// Daily job: refresh the card catalog, save today's prices, update the market index,
// add new mainline sets to masterset binders, write the report and push it to ntfy.
// Runs on GitHub Actions (see .github/workflows/daily.yml).
import { buildPush } from './report.mjs';
import {
  TCG, MAINLINE, db, getJSON, ext, splitName, setLabel, setOrder, pickPrices,
  writeSnapshot, readSnapshot, snapshotDates, marketRow, fillHistory, fetchAll, round, preflight, supaError,
} from './lib.mjs';

const sb = db();
const SITE = process.env.SITE_URL || 'https://eggman304.github.io/op-pc-tracker/';
const TOPIC = process.env.NTFY_TOPIC || '';
const DRY = process.env.DRY_RUN === '1';

async function dataDate() {
  try {
    const r = await fetch('https://tcgcsv.com/last-updated.txt');
    if (r.ok) {
      const t = (await r.text()).trim();
      const d = /^\d+$/.test(t) ? new Date(+t * (t.length <= 10 ? 1000 : 1)) : new Date(t);
      if (!isNaN(d) && Math.abs(Date.now() - d) < 3 * 864e5) return d.toISOString().slice(0, 10);
    }
  } catch {}
  // TCGCSV refreshes around 20:00 UTC; anything earlier than that is still yesterday's data.
  return new Date(Date.now() - 20 * 3600e3).toISOString().slice(0, 10);
}

async function main() {
  await preflight(sb);
  const d = await dataDate();
  const runDay = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  console.log('Data date', d, '· run day', runDay);
  // Backup schedule: if an earlier scheduled run already sent today's report, stop here.
  if (process.env.EVENT === 'schedule') {
    const { data: last } = await sb.from('reports').select('d,body').order('d', { ascending: false }).limit(1);
    if (last?.[0]?.body?.scheduled_day === runDay) return console.log('Already reported today; backup run skipped.');
  }

  // 1. Catalog + today's snapshot for every One Piece single.
  const groups = (await getJSON(`${TCG}/groups`)).results;
  const catalog = [], snap = {}, leadersByGroup = new Map();
  for (const g of groups) {
    const [prods, prices] = await Promise.all([getJSON(`${TCG}/${g.groupId}/products`), getJSON(`${TCG}/${g.groupId}/prices`)]);
    const pp = pickPrices(prices.results);
    for (const p of prods.results) {
      // DON!! cards have no card number on TCGplayer; give them "DON!!" so they group together.
      // Anything else without a number (packs, boxes, DON!! card packs) is sealed product.
      const isDon = ext(p, 'CardType') === 'DON!!' || ext(p, 'Rarity') === 'DON!!';
      const number = ext(p, 'Number') || (isDon ? 'DON!!' : null);
      if (!number) continue;
      const { base, version, tags } = splitName(p.name);
      const rarity = ext(p, 'Rarity');
      const pr = pp.get(p.productId);
      catalog.push({
        product_id: p.productId, group_id: g.groupId, set_code: g.abbreviation, set_name: setLabel(g),
        name: p.name, base_name: base, version, number, rarity,
        presale: !!p.presaleInfo?.isPresale, updated_at: new Date().toISOString(),
        // Browse-page details (migration 005)
        color: ext(p, 'Color'), card_type: ext(p, 'CardType'), cost: int(ext(p, 'Cost')), power: int(ext(p, 'Power')),
        counter: int(ext(p, 'Counterplus')), life: int(ext(p, 'Life')), attribute: ext(p, 'Attribute'), subtypes: ext(p, 'Subtypes'),
        description: plain(ext(p, 'Description')), market: pr?.market ?? null, low: pr?.low ?? null,
        set_published: g.publishedOn ? String(g.publishedOn).slice(0, 10) : null,
      });
      if (pr && (pr.market != null || pr.low != null)) snap[p.productId] = [pr.market, pr.low];
      if (rarity === 'L' && MAINLINE.test(g.abbreviation || '')) {
        if (!leadersByGroup.has(g.groupId)) leadersByGroup.set(g.groupId, { g, list: [] });
        leadersByGroup.get(g.groupId).list.push({ p, base, tags, number });
      }
    }
  }
  console.log(`Catalog: ${catalog.length} singles in ${groups.length} sets; ${Object.keys(snap).length} priced`);
  if (DRY) return console.log('DRY_RUN: stopping before writes');

  const EXTRA = ['color', 'card_type', 'cost', 'power', 'counter', 'life', 'attribute', 'subtypes', 'description', 'market', 'low', 'set_published'];
  let withExtra = true;
  for (let i = 0; i < catalog.length; i += 500) {
    let chunk = catalog.slice(i, i + 500);
    if (!withExtra) chunk = chunk.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => !EXTRA.includes(k))));
    let res = await sb.from('catalog').upsert(chunk);
    if (res.error && withExtra && (res.error.code === 'PGRST204' || /column/i.test(res.error.message))) {
      console.log('Browse columns missing (run supabase/migrations/005_browse.sql); saving the catalog without them.');
      withExtra = false; i -= 500; continue;
    }
    if (res.error) throw supaError(res, 'saving the card catalog');
  }
  writeSnapshot(d, snap);

  // 2. Market index, chained from the most recent earlier snapshot.
  const earlier = snapshotDates().filter(x => x < d);
  const prevD = earlier.at(-1);
  let prevValue = null;
  if (prevD) {
    const { data } = await sb.from('market').select('value').eq('d', prevD).maybeSingle();
    prevValue = data?.value ?? null;
  }
  const mrow = marketRow(d, snap, prevD ? readSnapshot(prevD) : null, prevValue);
  { const { error } = await sb.from('market').upsert(mrow); if (error) throw error; }

  // 3. Masterset autofill: every mainline leader, standard + the one regular alt art.
  const { data: binders, error: be } = await sb.from('binders').select('*');
  if (be) throw be;
  const newSets = [];
  for (const b of binders.filter(x => x.autofill)) {
    const { data: have, error } = await sb.from('cards').select('product_id,set_name').eq('binder_id', b.id);
    if (error) throw error;
    const haveIds = new Set(have.map(c => c.product_id));
    const haveSets = new Set(have.map(c => c.set_name));
    const rows = [];
    for (const { g, list } of leadersByGroup.values()) {
      const byNum = new Map();
      for (const x of list) { if (!byNum.has(x.number)) byNum.set(x.number, []); byNum.get(x.number).push(x); }
      let i = 0;
      for (const [number, xs] of [...byNum].sort((a, b) => a[0].localeCompare(b[0]))) {
        xs.sort((a, b) => a.p.productId - b.p.productId);
        const std = xs.find(x => x.tags.length === 0);
        const alt = xs.find(x => x.tags.length === 1 && /^(Parallel|Alternate Art)$/i.test(x.tags[0]));
        for (const [x, version] of [[std, 'Standard'], [alt, 'Alt art']]) {
          i++;
          if (!x || haveIds.has(x.p.productId)) continue;
          rows.push({
            binder_id: b.id, product_id: x.p.productId, name: x.base, number, version, rarity: 'L',
            set_name: setLabel(g), auto: true, sort: setOrder(g.abbreviation) * 1000 + i,
          });
        }
      }
      if (rows.some(r => r.set_name === setLabel(g)) && !haveSets.has(setLabel(g)) && have.length) newSets.push({ binder: b.name, set: setLabel(g), count: rows.filter(r => r.set_name === setLabel(g)).length });
    }
    if (rows.length) {
      const { error: ie } = await sb.from('cards').insert(rows);
      if (ie) throw ie;
      console.log(`${b.name}: added ${rows.length} leaders`);
    }
  }

  // 4. Prices for tracked cards: today's row, plus history from snapshots for newly added cards.
  const cards = await fetchAll(() => sb.from('cards').select('*').order('sort'));
  for (const c of cards) {
    const clean = String(c.name).replace(/\s+-\s+[A-Z]{1,4}\d{0,2}-\d{2,3}[A-Z]?$/i, '').trim();
    if (clean && clean !== c.name) { const { error } = await sb.from('cards').update({ name: clean }).eq('id', c.id); if (!error) c.name = clean; }
  }
  const tracked = [...new Set(cards.map(c => c.product_id).filter(Boolean))];
  const today = tracked.filter(id => snap[id]).map(id => ({ product_id: id, d, market: snap[id][0], low: snap[id][1] }));
  for (let i = 0; i < today.length; i += 1000) {
    const { error } = await sb.from('prices').upsert(today.slice(i, i + 1000)); if (error) throw error;
  }
  const filled = await fillHistory(sb, { onlyMissing: true });
  console.log(`Prices: ${today.length} today, ${filled} history rows filled for new cards`);

  // 5. Report.
  const { data: settings } = await sb.from('settings').select('*').eq('id', 1).maybeSingle();
  const dropDefault = Number(settings?.default_drop_pct ?? 15), movePct = Number(settings?.move_pct ?? 5);
  const { data: hist, error: he } = await sb.rpc('card_history', { days: 400 });
  if (he) throw he;
  const H = new Map(hist.map(r => [r.product_id, r.h.map(([dd, p, low]) => ({ d: dd, p: p == null ? null : +p, low: low == null ? null : +low }))]));
  const bName = Object.fromEntries(binders.map(b => [b.id, b.name]));
  const buys = [], moves = [], ms = {};
  for (const c of cards) {
    const s = stats(H.get(c.product_id) || [], c, dropDefault);
    if (!s) continue;
    if (s.buy) buys.push({ c, s });
    if (s.d1 != null && Math.abs(s.d1) >= movePct) moves.push({ c, s });
  }
  for (const b of binders.filter(x => x.kind === 'masterset')) {
    const list = cards.filter(c => c.binder_id === b.id);
    const miss = list.filter(c => !c.owned).map(c => ({ c, s: stats(H.get(c.product_id) || [], c, dropDefault) }));
    const priced = miss.filter(x => x.s);
    ms[b.name] = {
      owned: list.length - miss.length, total: list.length, missingCount: miss.length, pricedMissing: priced.length,
      costToFinish: round(priced.reduce((a, x) => a + x.s.cur, 0)),
      cheapest: priced.sort((a, b) => a.s.cur - b.s.cur).slice(0, 3).map(x => `${x.c.name} ${x.c.number}${x.c.version === 'Alt art' ? ' alt' : ''} $${x.s.cur.toFixed(2)}`),
    };
  }
  moves.sort((a, b) => Math.abs(b.s.d1) - Math.abs(a.s.d1));
  buys.sort((a, b) => a.s.cur - b.s.cur); // cheapest first, same as the site

  const { data: mk } = await sb.from('market').select('d,value').order('d', { ascending: false }).limit(120);
  const mkt = marketSummary(mk || [], mrow);
  const money = v => '$' + (v >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2));
  const pct = v => (v > 0 ? '+' : '') + v.toFixed(1) + '%';

  const lines = [];
  if (buys.length) {
    lines.push(`BUY SIGNALS (${buys.length})`);
    for (const { c, s } of buys.slice(0, 8)) lines.push(`• ${c.name} ${c.number} ${c.version || ''} – ${money(s.cur)}${s.low != null && s.low !== s.cur ? ` (lowest listing ${money(s.low)})` : ''} · ${c.buy_below != null && s.cur <= c.buy_below ? 'under your ' + money(+c.buy_below) : Math.abs(s.fromHi).toFixed(0) + '% under 30-day high'} [${bName[c.binder_id]}]`);
  }
  if (moves.length) {
    lines.push(`MOVES`);
    for (const { c, s } of moves.slice(0, 8)) lines.push(`• ${c.name} ${c.number} ${pct(s.d1)} (${s.dd1 >= 0 ? '+' : '−'}${money(Math.abs(s.dd1))}) → ${money(s.cur)}`);
  }
  for (const n of newSets) lines.push(`NEW SET: ${n.set} added to ${n.binder} (${n.count} leaders)`);
  for (const [name, m] of Object.entries(ms)) {
    lines.push(`${name.toUpperCase()}: ${m.owned}/${m.total} owned · cost to finish ${money(m.costToFinish)}${m.pricedMissing < m.missingCount ? ` (${m.pricedMissing}/${m.missingCount} priced)` : ''}`);
    if (m.cheapest.length) lines.push(`Cheapest missing: ${m.cheapest.join(', ')}`);
  }
  if (mkt) lines.push(`MARKET: ${mkt.line}`);
  const quiet = cards.length - buys.length - moves.length;
  if (quiet > 0) lines.push(`${quiet} other cards steady.`);

  const push = buildPush(cards.map(c => ({ c, s: stats(H.get(c.product_id) || [], c, dropDefault) })), binders);
  const summary = push.summary.replace(/\.$/, '');
  const body = {
    buys: buys.map(({ c, s }) => ({ id: c.id, name: c.name, number: c.number, version: c.version, binder: bName[c.binder_id], price: s.cur, low: s.low })),
    moves: moves.map(({ c, s }) => ({ id: c.id, name: c.name, number: c.number, d1: round(s.d1), dd1: round(s.dd1), price: s.cur })),
    newSets, masterset: ms, market: mkt, lines, push: push.lines, bucketMoves: push.buckets,
    run_day: runDay, scheduled_day: process.env.EVENT === 'schedule' ? runDay : undefined,
  };
  { const { error } = await sb.from('reports').upsert({ d, summary: `${summary}.`, body }); if (error) throw error; }

  if (process.env.QUIET === '1') console.log('Quiet run: no notification sent.');
  else if (TOPIC) {
    const r = await fetch(`https://ntfy.sh/${encodeURIComponent(TOPIC)}`, {
      method: 'POST',
      headers: {
        Title: ascii(push.title),
        Tags: buys.length ? 'moneybag' : 'chart_with_upwards_trend',
        Priority: buys.length ? '4' : '3',
        Click: SITE,
      },
      body: push.lines.join('\n').slice(0, 3900),
    });
    console.log('ntfy', r.status);
  } else console.log('NTFY_TOPIC not set; skipping push');
  console.log(push.lines.join('\n'));
}

function stats(h, c, dropDefault) {
  h = h.filter(x => (x.p ?? x.low) != null);
  if (!h.length) return null;
  const P = x => x.p ?? x.low;
  const last = h.at(-1), cur = P(last), prev = h.length > 1 ? P(h.at(-2)) : null;
  const end = new Date(last.d + 'T12:00:00Z');
  const win = h.filter(x => (end - new Date(x.d + 'T12:00:00Z')) / 864e5 <= 30);
  const hi = Math.max(...win.map(P));
  const fromHi = hi ? (cur - hi) / hi * 100 : null;
  const buy = !c.owned && c.buy_below != null && cur <= Number(c.buy_below); // price-only buy signal
  return { cur, prev, low: last.low, d1: prev ? (cur - prev) / prev * 100 : null, dd1: prev != null ? cur - prev : null, fromHi, buy };
}

function marketSummary(rows, today) {
  if (!rows.length) return null;
  rows = [...rows].sort((a, b) => a.d.localeCompare(b.d));
  const v = Number(today.value), prev = rows.length > 1 ? Number(rows.at(-2).value) : null;
  const end = new Date(today.d + 'T12:00:00Z');
  const last90 = rows.filter(r => (end - new Date(r.d + 'T12:00:00Z')) / 864e5 <= 90).map(r => Number(r.value));
  const avg90 = last90.reduce((a, b) => a + b, 0) / last90.length;
  const vsAvg = avg90 ? (v - avg90) / avg90 * 100 : null;
  const d1 = prev ? (v - prev) / prev * 100 : null;
  const breadth = today.up != null ? Math.round(today.up / Math.max(1, today.up + today.down) * 100) : null;
  const parts = [`all singles ≈ $${Math.round(v).toLocaleString('en-US')}`];
  if (d1 != null) parts.push(`${d1 >= 0 ? '+' : ''}${d1.toFixed(1)}% vs last check`);
  if (breadth != null) parts.push(`${breadth}% of cards up`);
  if (vsAvg != null && last90.length > 7) parts.push(`${Math.abs(vsAvg).toFixed(1)}% ${vsAvg >= 0 ? 'above' : 'below'} its 90-day average`);
  return { value: v, d1, breadth, vsAvg90: vsAvg, line: parts.join(' · ') };
}

const int = v => { const n = parseInt(String(v ?? '').replace(/[^\d-]/g, ''), 10); return Number.isFinite(n) ? n : null; };
// TCGplayer card text has <br>/<strong> tags; keep it as plain text with line breaks.
const plain = v => v == null ? null : String(v).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n').trim();
const ascii = s => s.normalize('NFKD').replace(/[^\x20-\x7E]/g, '');

main().catch(e => { console.error(e?.message || e); if (e && !(e instanceof Error)) console.error(JSON.stringify(e)); process.exit(1); });
