// One Piece PC Tracker — front end. Talks to Supabase with the public anon key;
// row-level security means only your signed-in account can read or change anything.
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => v == null ? '–' : '$' + (v >= 1000 ? Math.round(v).toLocaleString() : v.toFixed(2));
const pct = v => v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(1) + '%';
const sd = v => (v > 0 ? '+' : '−') + money(Math.abs(v));
const cls = v => v == null ? '' : v < 0 ? 'dn' : 'upc';
const DAY = 864e5, dt = d => new Date(d + 'T12:00:00').getTime();
const KIND = { binder: 'Binder', case: 'Display case', masterset: 'Masterset checklist' };
const img = (pid, size) => `https://tcgplayer-cdn.tcgplayer.com/product/${encodeURIComponent(pid)}_${size === 'sm' ? '200w' : 'in_1000x1000'}.jpg`;
const tcgUrl = c => c.product_id ? `https://www.tcgplayer.com/product/${encodeURIComponent(c.product_id)}` : `https://www.tcgplayer.com/search/one-piece-card-game/product?q=${encodeURIComponent([c.name, c.number].filter(Boolean).join(' '))}`;
const store = { get(k) { try { return localStorage.getItem(k) } catch { return null } }, set(k, v) { try { localStorage.setItem(k, v) } catch {} } };

const cfg = window.OPT_CONFIG || {};
let sb = null;
let binders = [], cards = [], hist = new Map(), market = [], settings = { default_drop_pct: 15, move_pct: 5 }, latest = null;
let active = store.get('opt-tab'), filter = 'all', openSets = new Set(), newOpen = false;
let mvMode = store.get('opt-mv') === 'usd' ? 'usd' : 'pct';
let mvScope = store.get('opt-scope') || 'market', mvDays = +(store.get('opt-range') || 91);
const ranges = new Map();

// ---------- boot ----------
async function boot() {
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) {
    $('login').hidden = false; $('loginForm').innerHTML = '<h2>Almost there</h2><p class="sub">Add your Supabase URL and anon key to <b>config.js</b> to finish setup.</p>'; return;
  }
  sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  const { data } = await sb.auth.getSession();
  if (!data.session) return showLogin();
  start(data.session);
}
function showLogin() { $('app').hidden = true; $('login').hidden = false; }
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault(); if (!sb) return;
  $('loginStatus').textContent = 'Signing in…';
  const { data, error } = await sb.auth.signInWithPassword({ email: $('lEmail').value.trim(), password: $('lPass').value });
  if (error) { $('loginStatus').textContent = error.message; return; }
  start(data.session);
});
async function start(session) {
  $('login').hidden = true; $('app').hidden = false;
  $('who').innerHTML = `Signed in as ${esc(session.user.email)} · <button type="button" id="signOut">Sign out</button>`;
  $('signOut').onclick = async () => { await sb.auth.signOut(); location.reload(); };
  await loadAll();
  window.OPT_READY = true; window.dispatchEvent(new Event('opt:ready'));
}

async function fetchAll(build, page = 1000) {
  const out = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await build().range(from, from + page - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < page) return out;
  }
}
async function loadAll() {
  try {
    const [b, c, h, m, s, r] = await Promise.all([
      sb.from('binders').select('*').order('sort'),
      fetchAll(() => sb.from('cards').select('*').order('sort').order('added_at')),
      sb.rpc('card_history', { days: 400 }),
      fetchAll(() => sb.from('market').select('*').order('d')),
      sb.from('settings').select('*').eq('id', 1).maybeSingle(),
      sb.from('reports').select('*').order('d', { ascending: false }).limit(1),
    ]);
    for (const x of [b, h, s, r]) if (x.error) throw x.error;
    binders = b.data; cards = c; market = m.map(x => ({ ...x, value: +x.value }));
    hist = new Map((h.data || []).map(x => [x.product_id, x.h.map(([d, p, low]) => ({ d, p: p == null ? null : +p, low: low == null ? null : +low }))]));
    if (s.data) settings = s.data;
    latest = r.data?.[0] || null;
    $('dMove').value = settings.move_pct;
    render();
  } catch (e) {
    console.error(e);
    if (/JWT|auth/i.test(e.message || '')) return showLogin();
    $('view').innerHTML = `<p class="empty">Couldn't load your data: ${esc(e.message || e)}</p>`;
  }
}
async function reloadCards() {
  cards = await fetchAll(() => sb.from('cards').select('*').order('sort').order('added_at'));
  const ids = cards.map(c => c.product_id).filter(id => id && !hist.has(id));
  if (ids.length) { const { data } = await sb.from('prices').select('product_id,d,market,low').in('product_id', ids).order('d'); for (const r of data || []) { if (!hist.has(r.product_id)) hist.set(r.product_id, []); hist.get(r.product_id).push({ d: r.d, p: r.market == null ? null : +r.market, low: r.low == null ? null : +r.low }); } }
  render();
}

// ---------- stats ----------
const P = h => h.p != null ? h.p : h.low;
function H(c) { return (hist.get(c.product_id) || []).filter(x => P(x) != null); }
function stats(c) {
  const h = H(c); if (!h.length) return null;
  const last = h.at(-1), cur = P(last), prev = h.length > 1 ? P(h.at(-2)) : null;
  const end = dt(last.d), win = h.filter(x => end - dt(x.d) <= 30 * DAY);
  const hi = Math.max(...win.map(P)), base = P(win[0]);
  const fromHi = hi ? (cur - hi) / hi * 100 : null;
  const buy = !c.owned && c.buy_below != null && cur <= Number(c.buy_below); // price-only buy signal
  return { cur, dd1: prev != null ? cur - prev : null, d1: prev ? (cur - prev) / prev * 100 : null, d30: base && win.length > 1 ? (cur - base) / base * 100 : null, fromHi, hi, buy, estimated: last.p == null, low: last.low, date: last.d };
}
const bName = id => (binders.find(b => b.id === id) || {}).name || 'Binder';

// ---------- card chart ----------
function spark(c, s) {
  if (!s) return `<div class="nochart">${c.product_id ? 'Price chart starts after the next check' : 'Not linked to a TCGplayer listing'}</div>`;
  const rd = ranges.get(c.id) || 30, h = H(c), end = dt(h.at(-1).d), first = dt(h[0].d);
  const pts = h.filter(x => end - dt(x.d) <= rd * DAY), short = end - first < (rd - 1) * DAY;
  const btns = [[30, '1M'], [91, '3M'], [182, '6M']].map(([n, l]) => `<button type="button" data-range="${n}" aria-pressed="${rd === n}">${l}</button>`).join('');
  let chg = ''; if (pts.length > 1) { const a = P(pts[0]), b = P(pts.at(-1)), p = (b - a) / a * 100; chg = `<small class="${cls(p)}">${pct(p)}</small>`; }
  const head = `<div class="ranges"><div class="rg" role="group" aria-label="Chart range">${btns}</div>${chg}</div>`;
  if (pts.length < 2) return head + '<div class="nochart">Day 1 of prices. The line appears after the next check.</div>';
  const v = pts.map(P), mn = Math.min(...v), mx = Math.max(...v), r = mx - mn || 1, t0 = short ? first : end - rd * DAY, span = end - t0 || 1;
  const d = pts.map((x, i) => (i ? 'L' : 'M') + ((dt(x.d) - t0) / span * 100).toFixed(2) + ' ' + (37 - (P(x) - mn) / r * 33).toFixed(2)).join('');
  const x0 = ((dt(pts[0].d) - t0) / span * 100).toFixed(2), col = v.at(-1) < v[0] ? 'var(--dn)' : 'var(--up)';
  const fmt = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return head + `<div class="mini"><svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-label="Price over the last ${rd} days"><path d="${d} L100 40 L${x0} 40Z" fill="${col}" opacity=".14"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div class="hl"><span>${fmt(t0)}${short ? ' (start)' : ''}</span><span>${money(mn)} – ${money(mx)}</span></div></div>`;
}

// ---------- pockets ----------
function pocket(c, ms) {
  const s = stats(c);
  const tag = c.owned ? '<span class="tag own">Owned</span>' : !c.product_id ? '<span class="tag warn">Needs a listing</span>' : s && s.buy ? '<span class="tag">Buy signal</span>' : '';
  const rule = c.owned ? '' : c.buy_below != null ? 'Buy at or under ' + money(+c.buy_below) : 'No buy price set';
  const art = c.product_id ? `<img src="${img(c.product_id)}" data-sm="${img(c.product_id, 'sm')}" alt="${esc(c.name)} ${esc(c.version || '')}" loading="lazy">` : `<div class="noimg">No image</div>`;
  return `<article class="pk${s && s.buy ? ' buy' : ''}${c.owned ? ' owned' : ''}${selecting && selected.has(c.id) ? ' sel' : ''}${selecting ? ' selecting' : ''}" data-id="${esc(c.id)}">${tag}
    <div class="sleeve">${art}</div>
    <div class="num">${esc(c.number || '')}${c.rarity && c.rarity !== c.number ? ' · ' + esc(c.rarity) : ''}</div><h3>${esc(c.name)}</h3>
    <div class="ver">${esc([c.version, ms ? '' : c.set_name].filter(Boolean).join(' · '))}</div>
    <div class="price">${s ? money(s.cur) : '–'}${s && s.estimated ? '<span class="note"> no recent sales</span>' : ''}</div>
    ${s && s.low != null ? `<div class="ask" title="Cheapest copy listed on TCGplayer at the morning check; may include played condition">Lowest listing <b>${money(s.low)}</b></div>` : ''}
    <div class="chg"><span class="${cls(s && s.d1)}">1d ${pct(s && s.d1)}</span><span class="${cls(s && s.d30)}">30d ${pct(s && s.d30)}</span></div>
    ${spark(c, s)}
    ${rule ? `<div class="rules">${esc(rule)}</div>` : ''}
    <div class="act"><button type="button" class="ownbtn" data-own aria-pressed="${!!c.owned}">${c.owned ? 'Owned ✓' : 'Mark owned'}</button><a class="btn" href="${esc(tcgUrl(c))}" target="_blank" rel="noopener">TCGplayer ↗</a><button type="button" data-edit>Edit</button><button type="button" data-del>Remove</button></div>
  </article>`;
}
document.addEventListener('error', e => { const t = e.target; if (t.tagName === 'IMG' && t.dataset.sm && t.src !== t.dataset.sm) t.src = t.dataset.sm; }, true);

// ---------- tabs + view ----------
function renderTabs() {
  if (binders.length && !binders.find(b => b.id === active)) active = binders[0].id;
  $('tabs').innerHTML = binders.map(b => { const n = cards.filter(c => c.binder_id === b.id).length; return `<button class="tab" role="tab" aria-selected="${b.id === active}" data-tab="${esc(b.id)}">${esc(b.name)}<small>${n}</small></button>`; }).join('') + '<button class="tab new" type="button" id="newTab">+ New binder or case</button>';
}
function renderView() {
  const v = $('view'), keep = $('addForm'); if (keep) keep.remove();
  const b = binders.find(x => x.id === active);
  if (!b) { v.innerHTML = '<p class="empty">No binders yet. Create one above.</p>'; return; }
  const list = cards.filter(c => c.binder_id === b.id), ms = b.kind === 'masterset', mode = viewMode(b);
  const modes = `<div class="rg seg" role="group" aria-label="View">${(b.kind === 'case' ? [['case', 'Display case'], ['grid', 'Grid']] : [['pages', 'Binder pages'], ['grid', 'Grid']]).map(([m, l]) => `<button type="button" data-mode="${m}" aria-pressed="${mode === m}">${l}</button>`).join('')}</div>`;
  let head = `<div class="bhead"><div><h2>${esc(b.name)}</h2><div class="kind">${esc(KIND[b.kind] || 'Binder')} · ${list.length} card${list.length === 1 ? '' : 's'}</div></div><div class="bact">${modes}${list.length ? `<button class="btn${selecting ? ' on' : ''}" type="button" data-select aria-pressed="${selecting}">${selecting ? 'Done selecting' : 'Select cards'}</button>` : ''}<button class="btn" type="button" data-rename>Rename</button><button class="btn" type="button" data-bdel>${list.length ? 'Delete…' : 'Delete'}</button></div></div>`;
  let body = '';
  {
    const own = list.filter(c => c.owned).length, miss = list.filter(c => !c.owned);
    const priced = miss.map(stats).filter(Boolean), cost = priced.reduce((a, s) => a + s.cur, 0), p = list.length ? own / list.length * 100 : 0;
    head += `${ms && b.autofill ? '<p class="note" style="margin:-6px 0 12px">New mainline sets are added automatically: every leader, standard + regular alt art, as soon as the set appears on TCGplayer.</p>' : ''}${list.length ? `<div class="prog"><div><b>${own} / ${list.length}</b> owned <span class="note">· ${p.toFixed(0)}% complete</span></div><div class="cost">Cost to finish<b>${priced.length ? money(cost) : '–'}</b>${priced.length < miss.length ? `${priced.length} of ${miss.length} missing priced so far` : ''}</div><div class="bar"><i style="width:${p.toFixed(1)}%"></i></div></div>` : ''}
    ${mode === 'pages' || !list.length ? '' : `<div class="chips" style="margin-bottom:12px">`}${mode === 'pages' || !list.length ? '' : ['all', 'missing', 'owned'].map(f => `<button class="chip" type="button" data-filter="${f}" aria-pressed="${filter === f}">${f[0].toUpperCase() + f.slice(1)}</button>`).join('') + '</div>'}`;
  }
  if (ms) {
    const shown = list.filter(c => filter === 'all' || (filter === 'owned') === !!c.owned), groups = new Map();
    for (const c of shown) { const k = c.set_name || 'Other'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
    if (!openSets.size && groups.size) openSets.add([...groups.keys()][0]);
    body = `<div class="grid" style="margin-bottom:18px"><div id="addSlot" style="display:contents"></div></div>` + ([...groups].map(([set, cs]) => { const all = list.filter(c => (c.set_name || 'Other') === set), o = all.filter(c => c.owned).length; return `<details class="setg" data-set="${esc(set)}"${openSets.has(set) ? ' open' : ''}><summary><span>${esc(set)}</span><small>${o}/${all.length} owned</small></summary><div class="grid ms">${openSets.has(set) ? cs.map(c => pocket(c, true)).join('') : ''}</div></details>`; }).join('') || '<p class="empty">Nothing here with this filter.</p>');
  } else {
    const sorted = list.filter(c => filter === 'all' || (filter === 'owned') === !!c.owned).sort((a, b) => String(b.added_at).localeCompare(String(a.added_at)));
    body = `<div class="grid"><div id="addSlot" style="display:contents"></div>${sorted.map(c => pocket(c, false)).join('')}</div>`;
  }
  if (mode === 'pages') body = `<div class="grid" style="margin-bottom:18px"><div id="addSlot" style="display:contents"></div></div>` + pagesHTML(b, list);
  if (mode === 'case') body = `<div class="grid" style="margin-bottom:18px"><div id="addSlot" style="display:contents"></div></div>` + caseHTML(b, list);
  v.innerHTML = head + selBarHTML(b, list) + body;
  const slot = $('addSlot');
  if (keep) slot.replaceWith(keep); else { slot.replaceWith($('addTpl').content.cloneNode(true)); wireForm(); }
  $('addBtn').textContent = 'Add to ' + b.name;
  refreshDlg();
}

// ---------- report + moves ----------
function renderReport() {
  const all = cards.map(c => ({ c, s: stats(c) })), buys = all.filter(x => x.s && x.s.buy && !x.c.owned).sort((x, y) => x.s.cur - y.s.cur); // unowned only, cheapest first
  $('sCards').textContent = cards.length; $('sBuy').textContent = buys.length;
  const last = market.at(-1)?.d || all.map(x => x.s && x.s.date).filter(Boolean).sort().at(-1);
  $('sDate').textContent = last ? new Date(last + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '–';
  if (latest) { $('repTitle').textContent = 'Report for ' + new Date(latest.d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }); $('repSub').textContent = latest.summary || ''; }
  $('alerts').innerHTML = buys.length ? `<div class="alhead"><span class="note">${buys.length} card${buys.length > 1 ? 's' : ''} at or under your buy price · cheapest first</span>${pager('al', buys.length)}</div>` + pageOf('al', buys).map(({ c, s }) => `<div class="alert"><small>${esc(bName(c.binder_id))}</small><a class="alname" href="${esc(tcgUrl(c))}" target="_blank" rel="noopener" title="Open on TCGplayer">${esc(c.name)} ↗</a> (${esc(c.number)}${c.version ? ' ' + esc(c.version) : ''}) is at ${money(s.cur)}, at or under your ${money(+c.buy_below)}${s.low != null && s.low < s.cur ? ` (lowest listing ${money(s.low)})` : ''}.${s.fromHi < -0.5 ? `<small class="info">${Math.abs(s.fromHi).toFixed(1)}% under its 30-day high of ${money(s.hi)}</small>` : ''}<button type="button" class="goto" data-goto="${esc(c.id)}">Go to card →</button></div>`).join('') + '' : '<p class="empty">No cards are at or under your buy price right now. Set a buy price on any card with Edit.</p>';
  renderMoves(all);
  renderBuckets();
}
// ---------- price buckets: the same groups as the morning notification ----------
const BUCKETS = [[0, 10, 'Under $10'], [10, 20, '$10–$20'], [20, 30, '$20–$30'], [30, 40, '$30–$40'], [40, 50, '$40–$50'], [50, 100, '$50–$100'], [100, Infinity, 'Over $100']];
const bucketOf = p => BUCKETS.findIndex(([lo, hi]) => p >= lo && p < hi);
let bkSel = store.get('opt-bk') == null ? null : +store.get('opt-bk');
const bkOpen = new Map(); // group -> page (missing = collapsed to one row)
function bkCols(el) { const small = matchMedia('(max-width:520px)').matches, minW = small ? 104 : 128, gap = small ? 8 : 12; return Math.max(1, Math.floor(((el.clientWidth || 1000) + gap) / (minW + gap))); }
function renderBuckets() {
  const el = $('buckets'); if (!el) return;
  const rows = cards.filter(c => !c.owned).map(c => ({ c, s: stats(c) })), priced = rows.filter(r => r.s && r.s.cur != null);
  const by = BUCKETS.map(() => []);
  let up = 0, down = 0;
  for (const r of priced) {
    const i = bucketOf(r.s.cur); by[i].push(r);
    if (r.s.dd1 != null) { const a = bucketOf(r.s.cur - r.s.dd1); if (i > a) { up++; r.mv = 'up'; r.from = a; } else if (i < a) { down++; r.mv = 'down'; r.from = a; } }
  }
  if (bkSel == null || !(bkSel in by)) bkSel = Math.max(0, by.findIndex(x => x.length));
  const flags = priced.filter(r => r.s.buy).length, order = new Map(binders.map((b, i) => [b.id, i]));
  const list = by[bkSel].sort((a, b) => a.s.cur - b.s.cur || a.c.name.localeCompare(b.c.name)), groups = new Map();
  for (const r of list) { if (!groups.has(r.c.binder_id)) groups.set(r.c.binder_id, []); groups.get(r.c.binder_id).push(r); }
  const gs = [...groups].sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99));
  const nf = r => r.filter(x => x.s.buy).length, cols = bkCols(el); bkCw = cols;
  el.innerHTML = `<div class="bkhead"><div><h2>Price buckets</h2><p class="sub">Every card you don't own yet, grouped by price the same way as the morning notification.</p></div>
    <p class="bksum"><b>${flags}</b> purchase flag${flags === 1 ? '' : 's'} · <span class="dn">▼ ${down} moved to a lower bucket</span> · <span class="up">▲ ${up} moved higher</span>${priced.length < rows.length ? ` · ${rows.length - priced.length} without a price yet` : ''}</p></div>
    <div class="bktabs" role="tablist" aria-label="Price buckets">${BUCKETS.map((b, i) => `<button type="button" role="tab" class="bktab" data-bk="${i}" aria-selected="${i === bkSel}"><span>${b[2]}</span><b>${by[i].length}</b>${nf(by[i]) ? `<i>${nf(by[i])} flag${nf(by[i]) === 1 ? '' : 's'}</i>` : '<i class="none">&nbsp;</i>'}</button>`).join('')}</div>
    <div class="bkbody">${!list.length ? '<p class="empty">No tracked cards in this bucket right now.</p>' : gs.map(([bid, rs]) => {
      const key = bkSel + ':' + bid, st = bkOpen.get(key), per = st == null ? cols : cols * 3;
      const pages = Math.max(1, Math.ceil(rs.length / per)), page = st == null ? 0 : Math.min(st, pages - 1), vis = rs.slice(page * per, page * per + per);
      const a = page * per + 1, z = Math.min(rs.length, a + per - 1);
      const ctl = rs.length <= cols ? '' : st == null
        ? `<button type="button" class="btn bkmore" data-bkx="${esc(key)}">Show more <small>${rs.length - cols} more</small></button>`
        : `${pages > 1 ? `<div class="pager"><button type="button" class="btn" data-bkp="${esc(key)}" data-d="-1" ${page ? '' : 'disabled'} aria-label="Previous page">‹</button><span>${a}–${z} of ${rs.length}</span><button type="button" class="btn" data-bkp="${esc(key)}" data-d="1" ${page < pages - 1 ? '' : 'disabled'} aria-label="Next page">›</button></div>` : ''}<button type="button" class="btn bkmore" data-bkc="${esc(key)}">Show less</button>`;
      return `<div class="bkgroup"><div class="bkg-h"><b>${esc(bName(bid))}</b><span class="note">${rs.length} card${rs.length === 1 ? '' : 's'}${nf(rs) ? ` · <span class="bkfl">${nf(rs)} flagged</span>` : ''}</span></div>
        <div class="bkgrid" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${vis.map(bkTile).join('')}</div>${ctl ? `<div class="bkctl">${ctl}</div>` : ''}</div>`;
    }).join('')}</div>`;
}
function bkTile({ c, s, mv, from }) {
  return `<button type="button" class="bkcard${s.buy ? ' buy' : ''}" data-bkcard="${esc(c.id)}" aria-label="${esc(c.name)} ${esc(money(s.cur))}">
    <span class="bkimg">${c.product_id ? `<img src="${img(c.product_id, 'sm')}" alt="" loading="lazy">` : '<span class="noimg">No image</span>'}${s.buy ? '<em class="bkflag">Buy</em>' : ''}${mv ? `<em class="bkmv ${mv}">${mv === 'down' ? '▼' : '▲'} from ${BUCKETS[from][2]}</em>` : ''}</span>
    <span class="bkname">${esc(c.name)}</span><span class="bkmeta">${esc(c.number || '')}${c.version && c.version !== 'Standard' ? ' · ' + esc(c.version) : ''}</span>
    <span class="bkprice"><b>${money(s.cur)}</b>${c.buy_below != null ? `<small class="${s.buy ? 'hit' : ''}">buy ≤ ${money(+c.buy_below)}</small>` : ''}</span></button>`;
}
document.addEventListener('click', e => {
  const box = e.target.closest('#buckets'); if (!box) return;
  const t = e.target.closest('[data-bk]'); if (t) { bkSel = +t.dataset.bk; store.set('opt-bk', bkSel); return renderBuckets(); }
  const x = e.target.closest('[data-bkx]'); if (x) { bkOpen.set(x.dataset.bkx, 0); return renderBuckets(); }
  const cl = e.target.closest('[data-bkc]'); if (cl) { bkOpen.delete(cl.dataset.bkc); return renderBuckets(); }
  const pgb = e.target.closest('[data-bkp]'); if (pgb) { const k = pgb.dataset.bkp; bkOpen.set(k, Math.max(0, (bkOpen.get(k) || 0) + +pgb.dataset.d)); return renderBuckets(); }
  const c = e.target.closest('[data-bkcard]'); if (c) openCard(c.dataset.bkcard);
});
let bkCw = 0, bkT = 0; // re-flow the rows when the screen width changes how many cards fit
window.addEventListener('resize', () => { clearTimeout(bkT); bkT = setTimeout(() => { const el = $('buckets'); if (el && bkCols(el) !== bkCw) renderBuckets(); }, 150); });
// Report lists show 4 at a time.
const PER = 4, pg = { al: 0, up: 0, dn: 0 }, pgLen = { al: 0, up: 0, dn: 0 };
function pageOf(k, list) { pgLen[k] = list.length; const max = Math.max(0, Math.ceil(list.length / PER) - 1); pg[k] = Math.min(pg[k], max); return list.slice(pg[k] * PER, pg[k] * PER + PER); }
function pager(k, n) {
  if (n <= PER) return '';
  const a = pg[k] * PER + 1, b = Math.min(n, a + PER - 1), last = Math.ceil(n / PER) - 1;
  return `<div class="pager"><button type="button" class="btn" data-pg="${k}" data-d="-1" ${pg[k] ? '' : 'disabled'} aria-label="Previous 4">‹</button><span>${a}–${b} of ${n}</span><button type="button" class="btn" data-pg="${k}" data-d="1" ${pg[k] < last ? '' : 'disabled'} aria-label="Next 4">›</button></div>`;
}
document.addEventListener('click', e => { const b = e.target.closest('[data-pg]'); if (!b) return; const k = b.dataset.pg; pg[k] = Math.max(0, pg[k] + +b.dataset.d); renderReport(); });
function renderMoves(all) {
  const key = x => mvMode === 'pct' ? x.s.d1 : x.s.dd1, m = all.filter(x => x.s && x.s.d1 != null && x.s.dd1);
  const up = m.filter(x => x.s.dd1 > 0).sort((a, b) => key(b) - key(a)).slice(0, 12), dn = m.filter(x => x.s.dd1 < 0).sort((a, b) => key(a) - key(b)).slice(0, 12);
  const tile = ({ c, s }) => `<div class="mt${s.dd1 < 0 ? ' down' : ''}"><b class="${cls(s.dd1)}">${mvMode === 'pct' ? pct(s.d1) : sd(s.dd1)}</b><span class="mn" title="${esc(c.name)}">${esc(c.name)}</span><span class="note">${esc(c.number)}${c.version ? ' · ' + esc(c.version) : ''}</span><span class="note">${esc(bName(c.binder_id))}</span><span class="mp">${money(s.cur)} <span class="note">${mvMode === 'pct' ? sd(s.dd1) : pct(s.d1)}</span></span></div>`;
  const none = m.length ? null : 'Shows up once cards have two days of prices.';
  $('mvUp').innerHTML = up.length ? pageOf('up', up).map(tile).join('') : `<p class="empty">${none || 'Nothing rose since the last check.'}</p>`;
  $('mvDn').innerHTML = dn.length ? pageOf('dn', dn).map(tile).join('') : `<p class="empty">${none || 'Nothing dropped since the last check.'}</p>`;
  $('pgUp').innerHTML = pager('up', up.length); $('pgDn').innerHTML = pager('dn', dn.length);
  for (const b of $('mvToggle').children) b.setAttribute('aria-pressed', b.dataset.mv === mvMode);
}
// Jump from a report alert to the card in its binder, case or masterset, and highlight it.
function goToCard(id) {
  const c = cards.find(x => x.id === id); if (!c) return;
  const b = binders.find(x => x.id === c.binder_id); if (!b) return;
  document.querySelector('.navbar [data-page="collection"]')?.click();
  if ($('cardDlg').open) $('cardDlg').close();
  active = b.id; store.set('opt-tab', active); filter = 'all'; stopSelecting(); arranging = false; picked = null;
  const mode = viewMode(b);
  if (mode === 'pages') { const L = layoutOf(b, cards.filter(x => x.binder_id === b.id)); for (const [slot, x] of L.placed) if (x.id === id) pagePos.set(b.id, Math.floor(slot / 9) + 1); }
  if (mode === 'grid' && b.kind === 'masterset') { openSets.clear(); openSets.add(c.set_name || 'Other'); }
  render();
  requestAnimationFrame(() => {
    const el = document.querySelector(`#view [data-id="${CSS.escape(id)}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 2600);
  });
}
$('alerts').addEventListener('click', e => { const g = e.target.closest('[data-goto]'); if (g) goToCard(g.dataset.goto); });
$('mvToggle').addEventListener('click', e => { const b = e.target.closest('[data-mv]'); if (!b) return; mvMode = b.dataset.mv; pg.up = pg.dn = 0; store.set('opt-mv', mvMode); renderReport(); });

// ---------- market chart ----------
function mySeries(list, days) {
  const hs = list.map(H).filter(h => h.length); if (!hs.length) return [];
  const end = Math.max(...hs.map(h => dt(h.at(-1).d)));
  const dates = [...new Set(hs.flatMap(h => h.map(x => x.d)))].filter(d => end - dt(d) <= days * DAY).sort();
  return dates.map(d => { let v = 0; for (const h of hs) { let p = null; for (const x of h) { if (x.d <= d) p = P(x); else break; } v += p != null ? p : P(h[0]); } return { d, t: dt(d), v }; });
}
function niceTicks(mn, mx, n) { const span = mx - mn || mx || 1, s0 = span / n, mag = 10 ** Math.floor(Math.log10(s0)), step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= s0), out = []; for (let v = Math.ceil(mn / step) * step; v <= mx + 1e-9; v += step) out.push(v); return out; }
const short$ = v => v >= 1e6 ? '$' + (v / 1e6).toFixed(v >= 1e7 ? 0 : 1) + 'M' : v >= 1e4 ? '$' + (v / 1e3).toFixed(0) + 'k' : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'k' : '$' + Math.round(v);
function drawMV() {
  const fig = $('mvFig'), svg = $('mvSvg'), empty = $('mvEmpty');
  if (!fig.clientWidth) return; // hidden (Browse page open)
  $('mvScope').innerHTML = [['market', 'Whole market'], ['mine', 'My cards'], ['owned', 'Owned']].map(([k, l]) => `<button class="chip" type="button" data-scope="${k}" aria-pressed="${mvScope === k}">${l}</button>`).join('');
  $('mvRange').innerHTML = [[91, '3M'], [365, '1Y'], [10000, 'All']].map(([n, l]) => `<button type="button" data-days="${n}" aria-pressed="${mvDays === n}">${l}</button>`).join('');
  let ser;
  if (mvScope === 'market') {
    const end = market.length ? dt(market.at(-1).d) : 0;
    ser = market.filter(r => end - dt(r.d) <= mvDays * DAY).map(r => ({ d: r.d, t: dt(r.d), v: r.value }));
    $('mvTitle').textContent = 'One Piece market';
    const lastRow = market.at(-1);
    $('mvSub').textContent = lastRow ? `Every One Piece single on TCGplayer (${(lastRow.singles || 0).toLocaleString()} cards), adjusted so new sets don't count as growth` : 'Every One Piece single on TCGplayer';
  } else {
    const list = cards.filter(c => mvScope === 'owned' ? c.owned : true);
    ser = mySeries(list, mvDays);
    $('mvTitle').textContent = mvScope === 'owned' ? 'My collection' : 'My tracked cards';
    $('mvSub').textContent = `${list.filter(c => stats(c)).length} of ${list.length} cards priced`;
  }
  const now = ser.length ? ser.at(-1).v : null;
  $('mvNow').textContent = now != null ? money(now) : '–';
  if (ser.length > 1) { const a = ser[0].v, dv = now - a, p = a ? dv / a * 100 : 0; $('mvChg').innerHTML = `<span class="${cls(dv)}">${dv >= 0 ? '+' : '−'}${money(Math.abs(dv))} (${pct(p)})</span> <span class="note">since ${esc(new Date(ser[0].t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: mvDays > 300 ? 'numeric' : undefined }))}</span>`; } else $('mvChg').textContent = '';
  $('mvRead').innerHTML = mvScope === 'market' ? marketRead() : '';
  if (ser.length < 2) { svg.innerHTML = ''; empty.hidden = false; empty.textContent = ser.length ? 'One day of prices so far. The line grows after each morning check.' : 'No prices yet. The chart starts after the first daily check (and fills in further back once the history backfill has run).'; return; }
  empty.hidden = true;
  const W = fig.clientWidth, Hh = fig.clientHeight, ml = W < 520 ? 48 : 60, mr = 12, mt = 12, mb = 26;
  const vs = ser.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo || hi * .05 || 1) * .12, y0 = Math.max(0, lo - pad), y1 = hi + pad;
  const end = ser.at(-1).t, t0 = ser[0].t, span = end - t0 || 1;
  const X = t => ml + (t - t0) / span * (W - ml - mr), Y = v => mt + (1 - (v - y0) / (y1 - y0)) * (Hh - mt - mb);
  const yt = niceTicks(y0, y1, W < 520 ? 3 : 4);
  const xt = [], d0 = new Date(t0), maxT = Math.max(2, Math.floor((W - ml - mr) / 72));
  if (span > 40 * DAY) {
    const months = span / (30.4 * DAY), step = [1, 2, 3, 6, 12, 24].find(s => months / s <= maxT) || 24, withYear = span > 300 * DAY;
    for (let m = new Date(d0.getFullYear(), Math.ceil((d0.getMonth() + 1) / step) * step, 1); m.getTime() <= end; m.setMonth(m.getMonth() + step))
      if (m.getTime() >= t0) xt.push({ t: m.getTime(), l: m.toLocaleDateString(undefined, withYear ? { month: 'short', year: '2-digit' } : { month: 'short' }) });
  } else { const step = Math.max(1, Math.ceil(span / DAY / maxT)); for (let t = t0; t <= end; t += step * DAY) xt.push({ t, l: new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }); }
  const line = ser.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(p.v).toFixed(1)).join('');
  const area = line + ` L${X(end).toFixed(1)} ${Hh - mb} L${X(t0).toFixed(1)} ${Hh - mb}Z`;
  svg.innerHTML = `<defs><linearGradient id="mvg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--pink)" stop-opacity=".32"/><stop offset="1" stop-color="var(--pink)" stop-opacity="0"/></linearGradient></defs>
    ${yt.map(v => `<line x1="${ml}" x2="${W - mr}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${ml - 8}" y="${Y(v) + 4}" text-anchor="end">${short$(v)}</text>`).join('')}
    ${xt.map(x => `<text x="${X(x.t)}" y="${Hh - 6}" text-anchor="middle">${esc(x.l)}</text>`).join('')}
    <path d="${area}" fill="url(#mvg)"/><path d="${line}" fill="none" stroke="var(--pink)" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="${X(end)}" cy="${Y(now)}" r="4.5" fill="var(--pink)" stroke="var(--bg)" stroke-width="2"/>
    <g id="mvHover" visibility="hidden"><line id="mvHl" y1="${mt}" y2="${Hh - mb}" stroke="var(--lav)" stroke-dasharray="3 3"/><circle id="mvHc" r="5" fill="var(--lav)" stroke="var(--bg)" stroke-width="2"/></g>
    <rect x="${ml}" y="${mt}" width="${W - ml - mr}" height="${Hh - mt - mb}" fill="transparent" id="mvHit"/>`;
  const hit = $('mvHit'), g = $('mvHover'), tip = $('mvTip');
  const show = e => { const r = svg.getBoundingClientRect(), x = e.clientX - r.left; let best = ser[0]; for (const p of ser) if (Math.abs(X(p.t) - x) < Math.abs(X(best.t) - x)) best = p;
    g.setAttribute('visibility', 'visible'); $('mvHl').setAttribute('x1', X(best.t)); $('mvHl').setAttribute('x2', X(best.t)); $('mvHc').setAttribute('cx', X(best.t)); $('mvHc').setAttribute('cy', Y(best.v));
    tip.hidden = false; tip.style.left = Math.min(Math.max(X(best.t), 70), W - 70) + 'px'; tip.style.top = Y(best.v) + 'px';
    tip.innerHTML = `<b>${money(best.v)}</b>${esc(new Date(best.t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}`; };
  hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show);
  hit.addEventListener('pointerleave', () => { g.setAttribute('visibility', 'hidden'); tip.hidden = true; });
}
function marketRead() {
  if (market.length < 2) return '';
  const last = market.at(-1), end = dt(last.d), parts = [];
  const prev = market.at(-2); const d1 = (last.value - prev.value) / prev.value * 100;
  parts.push(`Last check: <b class="${cls(d1)}">${pct(d1)}</b>`);
  if (last.up != null) { const b = Math.round(last.up / Math.max(1, last.up + last.down) * 100); parts.push(`<b>${b}%</b> of cards that moved went up`); }
  const w90 = market.filter(r => end - dt(r.d) <= 90 * DAY).map(r => r.value);
  if (w90.length > 7) { const avg = w90.reduce((a, b) => a + b, 0) / w90.length, vs = (last.value - avg) / avg * 100; parts.push(`market is <b>${Math.abs(vs).toFixed(1)}% ${vs >= 0 ? 'above' : 'below'}</b> its 90-day average`); }
  const y1 = market.filter(r => end - dt(r.d) <= 365 * DAY).map(r => r.value);
  if (y1.length > 20) { const hi = Math.max(...y1), lo = Math.min(...y1), pos = hi > lo ? (last.value - lo) / (hi - lo) * 100 : 50; parts.push(`sitting at <b>${pos.toFixed(0)}%</b> of its 1-year range (0% = yearly low, 100% = yearly high)`); }
  return parts.join(' · ');
}
$('mvScope').addEventListener('click', e => { const b = e.target.closest('[data-scope]'); if (b) { mvScope = b.dataset.scope; store.set('opt-scope', mvScope); drawMV(); } });
$('mvRange').addEventListener('click', e => { const b = e.target.closest('[data-days]'); if (b) { mvDays = +b.dataset.days; store.set('opt-range', String(mvDays)); drawMV(); } });
new ResizeObserver(() => { if (!$('app').hidden) drawMV(); }).observe($('mvFig'));

function render() { renderTabs(); renderView(); renderReport(); drawMV(); $('newBinder').hidden = !newOpen; }

// ---------- binder actions ----------
$('tabs').addEventListener('click', e => {
  const t = e.target.closest('[data-tab]');
  if (t) { active = t.dataset.tab; filter = 'all'; openSets.clear(); stopSelecting(); store.set('opt-tab', active); render(); return; }
  if (e.target.closest('#newTab')) { newOpen = true; $('newBinder').hidden = false; $('nbName').focus(); }
});
$('nbCancel').addEventListener('click', () => { newOpen = false; $('newBinder').hidden = true; });
$('newBinder').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('nbName').value.trim(); if (!name) return;
  const id = (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'binder').slice(0, 40) + '-' + Date.now().toString(36);
  const row = { id, name, kind: $('nbKind').value, sort: Math.max(0, ...binders.map(b => b.sort || 0)) + 1 };
  const { error } = await sb.from('binders').insert(row); if (error) return alertBox(error.message);
  binders.push(row); active = id; newOpen = false; e.target.reset(); store.set('opt-tab', active); render();
});
$('view').addEventListener('toggle', e => { const d = e.target; if (!d.matches?.('details.setg')) return; const k = d.dataset.set; if (d.open) { if (!openSets.has(k)) { openSets.add(k); renderView(); } } else openSets.delete(k); }, true);
function alertBox(msg) { const s = $('addStatus'); if (s) s.textContent = msg; else console.warn(msg); }
async function patchCard(id, patch) {
  const { error } = await sb.from('cards').update(patch).eq('id', id); if (error) return alertBox(error.message);
  Object.assign(cards.find(c => c.id === id), patch); render();
}
async function onCardClick(e) {
  if (selectClick(e)) return;
  if (pagesClick(e)) return;
  const f = e.target.closest('[data-filter]'); if (f) { filter = f.dataset.filter; openSets.clear(); renderView(); return; }
  const rg = e.target.closest('[data-range]'); if (rg) { ranges.set(rg.closest('.pk').dataset.id, +rg.dataset.range); renderView(); return; }
  const b = binders.find(x => x.id === active);
  if (e.target.matches('[data-rename]')) { const h = e.target.closest('.bhead').querySelector('h2'); h.innerHTML = `<form data-rn style="display:flex;gap:6px"><input value="${esc(b.name)}" style="font:700 20px Outfit,sans-serif"><button class="btn" type="submit">Save</button></form>`; h.querySelector('input').focus(); return; }
  if (e.target.matches('[data-bdel]')) {
    const n = cards.filter(c => c.binder_id === b.id).length;
    if (n) return openDeleteFlow(b);
    if (e.target.dataset.sure) { const { error } = await sb.from('binders').delete().eq('id', b.id); if (error) return alertBox(error.message); binders = binders.filter(x => x.id !== b.id); active = null; render(); }
    else { e.target.dataset.sure = 1; e.target.textContent = 'Tap again to delete'; }
    return;
  }
  const pk = e.target.closest('.pk'); if (!pk) return; const id = pk.dataset.id, c = cards.find(x => x.id === id);
  if (e.target.matches('[data-own]')) return patchCard(id, { owned: !c.owned });
  if (e.target.matches('[data-del]')) {
    if (e.target.dataset.sure) { const { error } = await sb.from('cards').delete().eq('id', id); if (error) return alertBox(error.message); cards = cards.filter(x => x.id !== id); if ($('cardDlg').open) $('cardDlg').close(); render(); }
    else { e.target.dataset.sure = 1; e.target.textContent = 'Tap again to remove'; }
  }
  if (e.target.matches('[data-edit]')) {
    pk.querySelector('.act').innerHTML = `<form data-f><input type="number" step="0.01" min="0" placeholder="Buy ≤ $" value="${c.buy_below ?? ''}" aria-label="Buy at or under"><select aria-label="Binder">${binders.map(x => `<option value="${esc(x.id)}"${x.id === c.binder_id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select><button class="btn" type="submit">Save</button></form>`;
  }
}
$('view').addEventListener('click', onCardClick);
$('cardDlg').addEventListener('click', e => { if (e.target === $('cardDlg') || e.target.closest('.dlgx')) return $('cardDlg').close(); onCardClick(e); });
async function onCardSubmit(e) {
  if (e.target.matches('[data-mvpage]')) { e.preventDefault(); return moveToPage(dlgId, +e.target.querySelector('select').value); }
  if (e.target.matches('[data-rn]')) { e.preventDefault(); const v = e.target.querySelector('input').value.trim(); if (!v) return renderView(); const { error } = await sb.from('binders').update({ name: v }).eq('id', active); if (error) return alertBox(error.message); binders.find(x => x.id === active).name = v; render(); return; }
  if (!e.target.matches('[data-f]')) return; e.preventDefault();
  const id = e.target.closest('.pk').dataset.id, [b] = e.target.querySelectorAll('input'), sel = e.target.querySelector('select');
  patchCard(id, { buy_below: b.value === '' ? null : +b.value, binder_id: sel.value });
}
$('view').addEventListener('submit', onCardSubmit);
$('cardDlg').addEventListener('submit', onCardSubmit);

// ---------- binder pages: 9 pockets a page, first and last page on their own, spreads between ----------
const pagePos = new Map();               // binder id -> page number being viewed
const DEFAULT_PAGES = 20;                 // first page + 18 middle pages + last page, like a standard 9-pocket binder
let arranging = false, picked = null, turning = false, dlgId = null;
const narrow = () => matchMedia('(max-width: 760px)').matches;
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function viewMode(b) { const m = store.get('opt-mode-' + b.id), ok = b.kind === 'case' ? ['case', 'grid'] : ['pages', 'grid']; return ok.includes(m) ? m : b.kind === 'binder' ? 'pages' : b.kind === 'case' ? 'case' : 'grid'; }
function layoutOf(b, list) {
  const placed = new Map(), rest = [];
  const ordered = [...list].sort((x, y) => (x.sort ?? 0) - (y.sort ?? 0) || String(x.added_at).localeCompare(String(y.added_at)));
  for (const c of ordered) { if (c.slot != null && c.slot >= 0 && !placed.has(c.slot)) placed.set(c.slot, c); else rest.push(c); }
  let i = 0; for (const c of rest) { while (placed.has(i)) i++; placed.set(i, c); }
  const maxSlot = placed.size ? Math.max(...placed.keys()) : -1;
  let pages = Math.max(2, b.pages ?? DEFAULT_PAGES, Math.ceil((maxSlot + 1) / 9));
  if (pages % 2) pages++;
  const needed = Math.max(2, Math.ceil((maxSlot + 1) / 9) + (Math.ceil((maxSlot + 1) / 9) % 2));
  return { placed, pages, needed };
}
// Pages shown together: page 1 alone on the right, then 2–3, 4–5 …, and the last (even) page alone on the left.
function spreadOf(p, N) { if (narrow()) return [p]; const k = Math.floor(p / 2); return [k === 0 ? null : 2 * k, 2 * k + 1 <= N ? 2 * k + 1 : null]; }
function stepTo(p, dir, N) {
  if (narrow()) return Math.min(N, Math.max(1, p + dir));
  const k = Math.min(Math.floor(N / 2), Math.max(0, Math.floor(p / 2) + dir));
  return k === 0 ? 1 : 2 * k;
}
function slotHTML(slot, c, b) {
  if (!c) return `<div class="slot empty" data-slot="${slot}"${arranging ? ' aria-label="Empty pocket"' : ''}></div>`;
  const s = stats(c), ms = b.kind === 'masterset';
  const cl = ['slot', 'full', picked === c.id ? 'picked' : '', selecting && selected.has(c.id) ? 'sel' : '', selecting ? 'selecting' : '', s && s.buy ? 'buy' : '', !c.owned ? 'missing' : ''].filter(Boolean).join(' ');
  const art = c.product_id ? `<img src="${img(c.product_id)}" data-sm="${img(c.product_id, 'sm')}" alt="" loading="lazy" draggable="false">` : `<span class="noimg">${esc(c.name)}</span>`;
  return `<div class="${cl}" data-slot="${slot}" data-id="${esc(c.id)}"${arranging ? ' draggable="true"' : ''} title="${esc(c.name)} ${esc(c.number || '')} ${esc(c.version || '')}" role="button" tabindex="0">
    ${art}${c.owned ? '<span class="own" aria-label="Owned">✓</span>' : ''}
    ${!c.owned && (s || c.buy_below != null) ? `<span class="pt">${s ? `<b>${money(s.cur)}</b>${s.low != null ? `<i>low ${money(s.low)}</i>` : ''}` : ''}${c.buy_below != null && !c.owned ? `<em class="${s && s.cur <= +c.buy_below ? 'hit' : ''}">buy ≤ ${money(+c.buy_below)}</em>` : ''}</span>` : ''}</div>`;
}
function pageHTML(pn, L, b, side) {
  if (pn == null && side === 'back') return '<div class="page inside"></div>';
  if (pn == null) return `<div class="page inside"><div class="cover"><b>${esc(b.name)}</b><span>${L.placed.size} card${L.placed.size === 1 ? '' : 's'} · ${L.pages} pages</span></div></div>`;
  let cells = ''; for (let i = 0; i < 9; i++) { const slot = (pn - 1) * 9 + i; cells += slotHTML(slot, L.placed.get(slot), b); }
  return `<div class="page" data-page="${pn}"><div class="pockets">${cells}</div><span class="pno">${pn}</span></div>`;
}
function emptyTail(L, N) { for (let s = (N - 2) * 9; s < N * 9; s++) if (L.placed.has(s)) return false; return true; }
function pagesHTML(b, list) {
  const L = layoutOf(b, list), N = L.pages, p = Math.min(Math.max(1, pagePos.get(b.id) || 1), N);
  pagePos.set(b.id, p);
  const sp = spreadOf(p, N), shown = sp.filter(x => x != null);
  const atStart = stepTo(p, -1, N) === p, atEnd = stepTo(p, 1, N) === p;
  const canShrink = N > L.needed && N > 2 && emptyTail(L, N);
  return `<div class="btool">
      <button class="btn" type="button" data-turn="-1" ${atStart ? 'disabled' : ''} aria-label="Previous page">‹ Prev</button>
      <span class="pgl">${shown.length > 1 ? `Pages ${shown[0]}–${shown[1]}` : `Page ${shown[0]}`} <span class="note">of ${N}</span></span>
      <button class="btn" type="button" data-turn="1" ${atEnd ? 'disabled' : ''} aria-label="Next page">Next ›</button>
      <span class="sp"></span>
      <button class="btn ${arranging ? 'on' : ''}" type="button" data-arrange aria-pressed="${arranging}">${arranging ? 'Done arranging' : 'Arrange cards'}</button>
      <button class="btn" type="button" data-addsheet>+ Add sheet</button>
      ${canShrink ? '<button class="btn" type="button" data-rmsheet>Remove empty sheet</button>' : ''}
    </div>
    ${arranging ? `<p class="arrhint">${picked ? 'Now tap the pocket to put it in (any page; the card there swaps places). Tap it again to cancel.' : 'Tap a card to pick it up' + (narrow() ? '.' : ', or drag it to another pocket.')}</p>` : ''}
    <div class="bookwrap"><div class="book${narrow() ? ' single' : ''}${arranging ? ' arranging' : ''}" id="book">${sp.map((x, i) => pageHTML(x, L, b, i ? 'back' : 'front')).join('')}${narrow() ? '' : '<div class="rings" aria-hidden="true"><i></i><i></i><i></i></div>'}</div></div>`;
}
function turn(dir) {
  if (turning) return;
  const b = binders.find(x => x.id === active); if (!b) return;
  const L = layoutOf(b, cards.filter(c => c.binder_id === b.id)), N = L.pages, p = pagePos.get(b.id) || 1, q = stepTo(p, dir, N);
  if (q === p) return;
  pagePos.set(b.id, q);
  const book = $('book');
  if (reduceMotion() || !book) return renderView();
  const cur = spreadOf(p, N), nxt = spreadOf(q, N), H = (x, side) => pageHTML(x, L, b, side), rings = narrow() ? '' : '<div class="rings" aria-hidden="true"><i></i><i></i><i></i></div>';
  let under, leaf;
  if (narrow()) {
    if (dir > 0) { under = H(nxt[0]); leaf = `<div class="leaf single fwd"><div class="face front">${H(cur[0])}</div><div class="face back"><div class="page blank"></div></div></div>`; }
    else { under = H(cur[0]); leaf = `<div class="leaf single in"><div class="face front">${H(nxt[0])}</div><div class="face back"><div class="page blank"></div></div></div>`; }
  } else if (dir > 0) { under = H(cur[0], 'front') + H(nxt[1], 'back'); leaf = `<div class="leaf right fwd"><div class="face front">${H(cur[1], 'back')}</div><div class="face back">${H(nxt[0], 'front')}</div></div>`; }
  else { under = H(nxt[0], 'front') + H(cur[1], 'back'); leaf = `<div class="leaf left bwd"><div class="face front">${H(cur[0], 'front')}</div><div class="face back">${H(nxt[1], 'back')}</div></div>`; }
  turning = true;
  book.style.minHeight = book.offsetHeight + 'px'; // keep the book's size while the page turns
  book.innerHTML = under + rings + leaf;
  const done = () => { if (!turning) return; turning = false; renderView(); };
  book.querySelector('.leaf').addEventListener('animationend', done, { once: true });
  setTimeout(done, 1300);
}
async function saveSlots(pos) {
  const ids = [...pos.keys()], slots = ids.map(i => pos.get(i));
  const { error } = await sb.rpc('set_slots', { ids, slots });
  if (error) { alertBox(/set_slots|PGRST202|function/i.test(error.message) ? 'Run supabase/migrations/002_binder_pages.sql in the Supabase SQL Editor once, then try again.' : error.message); return false; }
  for (const c of cards) if (pos.has(c.id)) c.slot = pos.get(c.id);
  return true;
}
async function moveCard(id, target) {
  const b = binders.find(x => x.id === active), list = cards.filter(c => c.binder_id === b.id), L = layoutOf(b, list);
  const pos = new Map(); for (const [s, c] of L.placed) pos.set(c.id, s);
  const from = pos.get(id); if (from == null || from === target) { picked = null; return renderView(); }
  const occ = L.placed.get(target);
  pos.set(id, target); if (occ) pos.set(occ.id, from);
  picked = null;
  if (await saveSlots(pos)) renderView();
}
async function addSheet(dir) {
  const b = binders.find(x => x.id === active), L = layoutOf(b, cards.filter(c => c.binder_id === b.id));
  const pages = dir > 0 ? L.pages + 2 : Math.max(L.needed, L.pages - 2);
  const { error } = await sb.from('binders').update({ pages }).eq('id', b.id);
  if (error) return alertBox(/pages/.test(error.message) ? 'Run supabase/migrations/002_binder_pages.sql in the Supabase SQL Editor once, then try again.' : error.message);
  b.pages = pages; if (dir > 0) pagePos.set(b.id, pages - 1); else pagePos.set(b.id, Math.min(pagePos.get(b.id) || 1, pages));
  renderView();
}
function openCard(id) {
  const c = cards.find(x => x.id === id); if (!c) return;
  dlgId = id; refreshDlg(true);
  if (!$('cardDlg').open) $('cardDlg').showModal();
}
function refreshDlg(force) {
  const d = $('cardDlg'); if (!d.open && !force) return;
  const c = cards.find(x => x.id === dlgId);
  if (!c) { if (d.open) d.close(); return; }
  const b = binders.find(x => x.id === c.binder_id);
  let move = '';
  if (b && viewMode(b) === 'pages') {
    const L = layoutOf(b, cards.filter(x => x.binder_id === b.id)); let cur = null;
    for (const [s, x] of L.placed) if (x.id === c.id) cur = Math.floor(s / 9) + 1;
    const opts = Array.from({ length: L.pages }, (_, i) => { const n = i + 1, free = 9 - [...Array(9).keys()].filter(k => L.placed.has(i * 9 + k)).length; return `<option value="${n}"${n === cur ? ' selected' : ''}>Page ${n}${n === cur ? ' (here now)' : free ? ` · ${free} empty` : ' · full'}</option>`; }).join('');
    move = `<form class="mvpage" data-mvpage><label>Move to page<select aria-label="Page">${opts}</select></label><button class="btn" type="submit">Move</button><span class="status" id="mvStatus"></span></form>`;
  }
  $('dlgBody').innerHTML = pocket(c, b && b.kind === 'masterset') + move;
}
async function moveToPage(id, page) {
  const c = cards.find(x => x.id === id), b = binders.find(x => x.id === c.binder_id), L = layoutOf(b, cards.filter(x => x.binder_id === b.id));
  let target = null; for (let k = 0; k < 9; k++) if (!L.placed.has((page - 1) * 9 + k)) { target = (page - 1) * 9 + k; break; }
  if (target == null) { $('mvStatus').textContent = `Page ${page} is full. Use Arrange cards to swap with a card there.`; return; }
  const pos = new Map(); for (const [s, x] of L.placed) pos.set(x.id, s); pos.set(id, target);
  if (await saveSlots(pos)) { pagePos.set(b.id, page); $('cardDlg').close(); renderView(); }
}
// ---------- display case: a lit glass cabinet with shelves of cards on stands ----------
const CASE_DEFAULT = { rows: 3, cols: 4 }; // a common countertop case; change it with the shelf buttons
function caseSize(b) { const l = b.layout || {}; return { rows: Math.min(8, Math.max(1, +l.rows || CASE_DEFAULT.rows)), cols: Math.min(8, Math.max(2, +l.cols || CASE_DEFAULT.cols)) }; }
function caseHTML(b, list) {
  const { rows, cols } = caseSize(b), cap = rows * cols, L = layoutOf(b, list);
  const extra = [...L.placed].filter(([s]) => s >= cap).sort((x, y) => x[0] - y[0]);
  let shelves = '';
  for (let r = 0; r < rows; r++) {
    let cells = ''; for (let k = 0; k < cols; k++) { const slot = r * cols + k; cells += `<div class="stand">${slotHTML(slot, L.placed.get(slot), b)}</div>`; }
    shelves += `<div class="shelf" style="--cols:${cols}">${cells}<div class="ledge" aria-hidden="true"></div></div>`;
  }
  const btn = (k, d, label, off) => `<button class="btn sq" type="button" data-case="${k}" data-d="${d}" ${off ? 'disabled' : ''} aria-label="${label}">${d > 0 ? '+' : '−'}</button>`;
  return `<div class="btool">
      <span class="ctl">Shelves ${btn('rows', -1, 'Remove a shelf', rows <= 1)}<b>${rows}</b>${btn('rows', 1, 'Add a shelf', rows >= 8)}</span>
      <span class="ctl">Cards per shelf ${btn('cols', -1, 'Fewer cards per shelf', cols <= 2)}<b>${cols}</b>${btn('cols', 1, 'More cards per shelf', cols >= 8)}</span>
      <span class="note">${Math.min(list.length, cap)} of ${cap} spots filled</span>
      <span class="sp"></span>
      <button class="btn ${arranging ? 'on' : ''}" type="button" data-arrange aria-pressed="${arranging}">${arranging ? 'Done arranging' : 'Arrange cards'}</button>
    </div>
    ${arranging ? `<p class="arrhint">${picked ? 'Now tap the spot to put it in. The card there swaps places. Tap it again to cancel.' : 'Tap a card to pick it up' + (narrow() ? '.' : ', or drag it to another spot.')}</p>` : ''}
    <div class="casewrap"><div class="case${arranging ? ' arranging' : ''}" style="--cols:${cols}">
      <div class="case-top" aria-hidden="true"><span class="led"></span></div>
      <div class="shelves">${shelves}</div>
      <div class="glass" aria-hidden="true"></div>
      <div class="case-base" aria-hidden="true"><span>${esc(b.name)}</span></div>
    </div></div>
    ${extra.length ? `<div class="tray"><p class="note">${extra.length} card${extra.length > 1 ? 's don’t' : ' doesn’t'} fit in the case. Add a shelf, or use Arrange to swap ${extra.length > 1 ? 'them' : 'it'} in.</p><div class="trayrow">${extra.map(([s, c]) => `<div class="stand">${slotHTML(s, c, b)}</div>`).join('')}</div></div>` : ''}`;
}
async function resizeCase(k, d) {
  const b = binders.find(x => x.id === active), cur = caseSize(b), next = { ...cur, [k]: cur[k] + d };
  next.rows = Math.min(8, Math.max(1, next.rows)); next.cols = Math.min(8, Math.max(2, next.cols));
  if (k === 'cols') {
    // keep each card on the same shelf and position when the width changes
    const list = cards.filter(c => c.binder_id === b.id), L = layoutOf(b, list), pos = new Map();
    for (const [s, c] of L.placed) { const r = Math.floor(s / cur.cols), col = s % cur.cols; pos.set(c.id, s < cur.rows * cur.cols && col < next.cols ? r * next.cols + col : null); }
    let free = 0; const taken = new Set([...pos.values()].filter(v => v != null));
    for (const [id, v] of pos) if (v == null) { while (taken.has(free)) free++; pos.set(id, free); taken.add(free); }
    if (!(await saveSlots(pos))) return;
  }
  const { error } = await sb.from('binders').update({ layout: next }).eq('id', b.id);
  if (error) return alertBox(/layout/.test(error.message) ? 'Run supabase/migrations/004_display_case.sql in the Supabase SQL Editor once, then try again.' : error.message);
  b.layout = next; renderView();
}

// ---------- select several cards at once ----------
let selecting = false, selected = new Set(), selConfirm = false;
function selBarHTML(b, list) {
  if (!selecting) return '';
  const n = selected.size, others = binders.filter(x => x.id !== b.id);
  return `<div class="selbar" role="region" aria-label="Selected cards">
    <b>${n} selected</b>
    <button class="btn" type="button" data-selall>${n === list.length && n ? 'Select none' : 'Select all ' + list.length}</button>
    <span class="sp"></span>
    <button class="btn" type="button" data-selown ${n ? '' : 'disabled'}>Mark owned</button>
    <label class="selmove">Move to<select data-selto ${n ? '' : 'disabled'}><option value="">Choose…</option>${others.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>
    <button class="btn danger" type="button" data-selremove ${n ? '' : 'disabled'}>${selConfirm ? `Tap again to remove ${n}` : `Remove ${n || ''}`.trim()}</button>
    <button class="btn" type="button" data-select>Done</button>
  </div>`;
}
function stopSelecting() { selecting = false; selected = new Set(); selConfirm = false; }
async function bulk(patch, ids) {
  const { error } = await sb.from('cards').update(patch).in('id', ids);
  if (error) { alertBox(error.message); return false; }
  for (const c of cards) if (ids.includes(c.id)) Object.assign(c, patch);
  return true;
}
function selectClick(e) {
  if (e.target.closest('[data-select]')) { if (selecting) stopSelecting(); else { selecting = true; arranging = false; picked = null; } renderView(); return true; }
  if (!selecting) return false;
  const b = binders.find(x => x.id === active), list = cards.filter(c => c.binder_id === b.id);
  if (e.target.closest('[data-selall]')) { selected = selected.size === list.length ? new Set() : new Set(list.map(c => c.id)); selConfirm = false; renderView(); return true; }
  if (e.target.closest('[data-selown]')) { const ids = [...selected]; bulk({ owned: true }, ids).then(ok => { if (ok) { selected = new Set(); render(); } }); return true; }
  if (e.target.closest('[data-selremove]')) {
    const ids = [...selected]; if (!ids.length) return true;
    if (!selConfirm) { selConfirm = true; renderView(); return true; }
    sb.from('cards').delete().in('id', ids).then(({ error }) => {
      if (error) return alertBox(error.message);
      cards = cards.filter(c => !ids.includes(c.id)); selected = new Set(); selConfirm = false; render();
    });
    return true;
  }
  if (e.target.closest('.selbar')) return true;
  // tapping a card toggles it
  const card = e.target.closest('.pk[data-id], [data-slot][data-id]');
  if (card) { e.preventDefault(); const id = card.dataset.id; selected.has(id) ? selected.delete(id) : selected.add(id); selConfirm = false; renderView(); return true; }
  return !!e.target.closest('.pk, [data-slot]');
}
document.addEventListener('change', e => {
  const s = e.target.closest?.('[data-selto]'); if (!s || !s.value) return;
  const ids = [...selected], to = s.value, dest = binders.find(x => x.id === to);
  bulk({ binder_id: to, slot: null }, ids).then(ok => { if (ok) { selected = new Set(); render(); alertBox(`Moved ${ids.length} card${ids.length > 1 ? 's' : ''} to ${dest?.name || 'the other binder'}.`); } });
});

// ---------- delete a binder that still has cards: three steps ----------
function openDeleteFlow(b, step = 1) {
  const list = cards.filter(c => c.binder_id === b.id), n = list.length, owned = list.filter(c => c.owned).length;
  const body = step === 1 ? `<h3>Delete “${esc(b.name)}”?</h3>
      <p>It still has <b>${n} card${n > 1 ? 's' : ''}</b>. Deleting it removes ${n > 1 ? 'those cards' : 'that card'} from your tracker too.</p>
      <p class="note">Want to keep them? Cancel, then use <b>Select cards → Select all → Move to</b> another binder first.</p>
      <div class="cfact"><button class="btn" type="button" data-cf="cancel">Cancel</button><button class="btn danger" type="button" data-cf="2">Yes, continue (step 1 of 3)</button></div>`
    : step === 2 ? `<h3>Are you sure?</h3>
      <p>This can't be undone. <b>${n} card${n > 1 ? 's' : ''}</b>${owned ? `, including <b>${owned}</b> marked owned,` : ''} will be removed along with the binder. Their price history stays, so you can add them back later.</p>
      <div class="cfact"><button class="btn" type="button" data-cf="cancel">Cancel</button><button class="btn danger" type="button" data-cf="3">I'm sure (step 2 of 3)</button></div>`
    : `<h3>Last step</h3>
      <p>Type the binder's name to confirm: <b>${esc(b.name)}</b></p>
      <input id="cfName" autocomplete="off" aria-label="Binder name" placeholder="${esc(b.name)}">
      <div class="cfact"><button class="btn" type="button" data-cf="cancel">Cancel</button><button class="btn danger" type="button" data-cf="go" id="cfGo" disabled>Delete binder and ${n} card${n > 1 ? 's' : ''}</button></div>
      <p class="status" id="cfStatus"></p>`;
  $('cfBody').innerHTML = body; $('cfBody').dataset.binder = b.id;
  if (!$('confirmDlg').open) $('confirmDlg').showModal();
  if (step === 3) $('cfName').focus();
}
$('confirmDlg').addEventListener('input', e => { if (e.target.id !== 'cfName') return; const b = binders.find(x => x.id === $('cfBody').dataset.binder); $('cfGo').disabled = e.target.value.trim().toLowerCase() !== b.name.trim().toLowerCase(); });
$('confirmDlg').addEventListener('click', async e => {
  if (e.target === $('confirmDlg')) return $('confirmDlg').close();
  const a = e.target.closest('[data-cf]'); if (!a) return;
  const b = binders.find(x => x.id === $('cfBody').dataset.binder);
  if (a.dataset.cf === 'cancel') return $('confirmDlg').close();
  if (a.dataset.cf !== 'go') return openDeleteFlow(b, +a.dataset.cf);
  a.disabled = true; $('cfStatus').textContent = 'Deleting…';
  const r1 = await sb.from('cards').delete().eq('binder_id', b.id);
  if (r1.error) { $('cfStatus').textContent = r1.error.message; a.disabled = false; return; }
  const r2 = await sb.from('binders').delete().eq('id', b.id);
  if (r2.error) { $('cfStatus').textContent = r2.error.message; a.disabled = false; return; }
  cards = cards.filter(c => c.binder_id !== b.id); binders = binders.filter(x => x.id !== b.id); active = null;
  $('confirmDlg').close(); stopSelecting(); render();
});

function pagesClick(e) {
  const mo = e.target.closest('[data-mode]'); if (mo) { store.set('opt-mode-' + active, mo.dataset.mode); arranging = false; picked = null; renderView(); return true; }
  const tn = e.target.closest('[data-turn]'); if (tn) { turn(+tn.dataset.turn); return true; }
  const cz = e.target.closest('[data-case]'); if (cz) { resizeCase(cz.dataset.case, +cz.dataset.d); return true; }
  if (e.target.closest('[data-arrange]')) { arranging = !arranging; picked = null; renderView(); return true; }
  if (e.target.closest('[data-addsheet]')) { addSheet(1); return true; }
  if (e.target.closest('[data-rmsheet]')) { addSheet(-1); return true; }
  const sl = e.target.closest('[data-slot]'); if (!sl || turning) return !!sl;
  const slot = +sl.dataset.slot, cid = sl.dataset.id;
  if (arranging) {
    if (!picked) { if (cid) { picked = cid; renderView(); } }
    else if (picked === cid) { picked = null; renderView(); }
    else moveCard(picked, slot);
  } else if (cid) openCard(cid);
  return true;
}
// Keyboard: arrows turn pages; Enter opens a pocket.
document.addEventListener('keydown', e => {
  if (!$('book') || $('cardDlg').open || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  if (e.key === 'ArrowRight') { e.preventDefault(); turn(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); turn(-1); }
  else if (e.key === 'Enter' && document.activeElement?.matches?.('[data-slot]')) document.activeElement.click();
});
// Swipe to turn on touch screens.
let sw = null;
$('view').addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' && e.target.closest('#book')) sw = { x: e.clientX, y: e.clientY }; });
$('view').addEventListener('pointerup', e => { if (!sw) return; const dx = e.clientX - sw.x, dy = e.clientY - sw.y; sw = null; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) turn(dx < 0 ? 1 : -1); });
// Drag and drop between pockets (computer).
$('view').addEventListener('dragstart', e => { const sl = e.target.closest('[data-slot][data-id]'); if (!arranging || !sl) return; picked = sl.dataset.id; sl.classList.add('picked'); e.dataTransfer.setData('text/plain', picked); e.dataTransfer.effectAllowed = 'move'; });
$('view').addEventListener('dragover', e => { const sl = e.target.closest('[data-slot]'); if (!arranging || !sl || !picked) return; e.preventDefault(); document.querySelectorAll('.slot.over').forEach(x => x !== sl && x.classList.remove('over')); sl.classList.add('over'); });
$('view').addEventListener('drop', e => { const sl = e.target.closest('[data-slot]'); if (!arranging || !sl || !picked) return; e.preventDefault(); moveCard(picked, +sl.dataset.slot); });
$('view').addEventListener('dragend', () => { document.querySelectorAll('.slot.over').forEach(x => x.classList.remove('over')); });
let lastNarrow = narrow();
addEventListener('resize', () => { if (narrow() !== lastNarrow) { lastNarrow = narrow(); if ($('book')) renderView(); } });

// ---------- add card: search TCGplayer's catalog ----------
let selNum = null, selName = null, versions = [];
const looksLikeNumber = q => /^[a-z]{1,3}-?\d{0,2}(-\d{0,3})?$/i.test(q.trim()) && /\d/.test(q);
const normNum = s => String(s || '').toUpperCase().replace(/\s/g, '').replace(/^([A-Z]+)(\d{2})-?(\d{0,3})$/, (m, a, b, c) => c ? `${a}${b}-${c}` : `${a}${b}`);
const hl = (t, q) => { const i = q ? t.toLowerCase().indexOf(q.toLowerCase()) : -1; return i < 0 ? esc(t) : esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length)); };
let qTimer = null, qSeq = 0;
async function nameItems(q) {
  q = q.trim(); if (q.length < 2) return [];
  const { data } = await sb.from('catalog').select('base_name,number').ilike('base_name', `%${q.replace(/[%_]/g, '')}%`).limit(1000);
  const by = new Map(); for (const r of data || []) { if (!by.has(r.base_name)) by.set(r.base_name, new Set()); by.get(r.base_name).add(r.number); }
  const lq = q.toLowerCase();
  return [...by].sort((a, b) => (a[0].toLowerCase().startsWith(lq) ? 0 : 1) - (b[0].toLowerCase().startsWith(lq) ? 0 : 1) || a[0].length - b[0].length).slice(0, 30)
    .map(([n, nums]) => ({ html: `<span>${hl(n, q)}</span><small>${nums.size} card${nums.size > 1 ? 's' : ''}</small>`, pick: () => pickName(n) }));
}
async function numItems(q) {
  let rows;
  if (selName) { const r = await sb.from('catalog').select('number,base_name,rarity').eq('base_name', selName).limit(1000); rows = r.data || []; }
  else { const n = normNum(q); if (n.length < 3) return []; const r = await sb.from('catalog').select('number,base_name,rarity').ilike('number', `${n}%`).limit(1000); rows = r.data || []; }
  const nq = normNum(q);
  const by = new Map(); for (const r of rows) { if (nq && selName && !r.number.includes(nq)) continue; if (!by.has(r.number)) by.set(r.number, { name: r.base_name, n: 0, rar: new Set() }); const x = by.get(r.number); x.n++; if (r.rarity) x.rar.add(r.rarity); }
  return [...by].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 80)
    .map(([num, x]) => ({ html: `<span>${hl(num, nq)} ${selName ? '' : '· ' + esc(x.name)}</span><small>${esc([...x.rar].join('/'))} · ${x.n} version${x.n > 1 ? 's' : ''}</small>`, pick: () => pickNum(num) }));
}
function pickName(n) { selName = n; $('fName').value = n; clearVers(); $('fNum').value = ''; $('fNum').focus(); openList($('fNum')); }
async function pickNum(num) {
  closeList(); $('fNum').value = num;
  const { data, error } = await sb.from('catalog').select('*').eq('number', num).order('product_id');
  if (error) return alertBox(error.message);
  versions = data || []; selNum = num; if (versions[0] && !selName) { selName = versions[0].base_name; $('fName').value = selName; }
  $('verBox').hidden = false; $('verCount').textContent = `(${versions.length})`;
  $('verList').innerHTML = versions.map((v, i) => `<label class="vt"><input type="radio" name="ver" value="${i}"${versions.length === 1 ? ' checked' : ''}><img src="${img(v.product_id, 'sm')}" alt="" loading="lazy"><b>${esc(v.version)}</b><span class="meta">${esc(v.rarity || '')} · ${esc(v.set_name || '')}${v.presale ? ' · preorder' : ''}</span></label>`).join('') || '<p class="empty">No versions found.</p>';
}
function clearVers() { selNum = null; versions = []; const b = $('verBox'); if (b) { b.hidden = true; $('verList').innerHTML = ''; } }
let act = -1, items = [], openFor = null;
const lists = () => ({ fName: [$('lName'), nameItems], fNum: [$('lNum'), numItems] });
async function openList(inp) {
  const L = lists(), [ul, fn] = L[inp.id], seq = ++qSeq;
  const res = await fn(inp.value); if (seq !== qSeq) return;
  items = res; act = -1; openFor = inp;
  for (const k in L) { L[k][0].hidden = true; $(k).setAttribute('aria-expanded', 'false'); }
  if (!items.length) return;
  ul.innerHTML = items.map((it, i) => `<li role="option" id="${inp.id}o${i}" data-i="${i}">${it.html}</li>`).join('');
  ul.hidden = false; inp.setAttribute('aria-expanded', 'true');
}
function closeList() { const L = lists(); for (const k in L) if (L[k][0]) { L[k][0].hidden = true; $(k).setAttribute('aria-expanded', 'false'); } openFor = null; qSeq++; }
function move(d) { const ul = lists()[openFor.id][0]; act = (act + d + items.length) % items.length; [...ul.children].forEach((li, i) => li.setAttribute('aria-selected', i === act)); ul.children[act].scrollIntoView({ block: 'nearest' }); openFor.setAttribute('aria-activedescendant', openFor.id + 'o' + act); }
function wireForm() {
  const L = lists();
  for (const id in L) {
    const inp = $(id), ul = L[id][0];
    inp.addEventListener('input', () => {
      if (id === 'fName') { selName = null; clearVers(); }
      if (id === 'fNum') { clearVers(); if (!selName || looksLikeNumber(inp.value) && !$('fName').value) selName = null; }
      clearTimeout(qTimer); qTimer = setTimeout(() => openList(inp), 180);
    });
    inp.addEventListener('focus', () => { if (id === 'fNum' && selName && !selNum) openList(inp); });
    inp.addEventListener('blur', () => setTimeout(() => { if (openFor === inp) closeList(); }, 150));
    inp.addEventListener('keydown', e => {
      if (openFor !== inp || !items.length) { if (e.key === 'ArrowDown') openList(inp); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter' && act >= 0) { e.preventDefault(); items[act].pick(); }
      else if (e.key === 'Escape') closeList();
    });
    ul.addEventListener('mousedown', e => e.preventDefault());
    ul.addEventListener('click', e => { const li = e.target.closest('li'); if (li) items[+li.dataset.i].pick(); });
  }
  $('addForm').addEventListener('submit', async e => {
    e.preventDefault();
    const r = $('verList')?.querySelector('input:checked');
    if (!selNum || !r) { $('addStatus').textContent = selNum ? 'Pick which version you want.' : 'Pick a card from the suggestions first.'; return; }
    const v = versions[+r.value], b = binders.find(x => x.id === active);
    if (cards.some(c => c.binder_id === active && c.product_id === v.product_id)) { $('addStatus').textContent = 'That exact card is already in ' + b.name + '.'; return; }
    const row = { binder_id: active, product_id: v.product_id, name: v.base_name, number: v.number, version: v.version, rarity: v.rarity, set_name: v.set_name, buy_below: $('fBuy').value === '' ? null : +$('fBuy').value, sort: 0 };
    const { error } = await sb.from('cards').insert(row);
    if (error) { $('addStatus').textContent = 'Could not save: ' + error.message; return; }
    e.target.reset(); selName = null; clearVers();
    $('addStatus').textContent = `Added to ${b.name}. Its price history fills in at the next morning check.`;
    reloadCards();
  });
}

$('setForm').addEventListener('submit', async e => {
  e.preventDefault();
  const row = { id: 1, default_drop_pct: settings.default_drop_pct ?? 15, move_pct: +$('dMove').value || 5 };
  const { error } = await sb.from('settings').upsert(row); $('setStatus').textContent = error ? error.message : 'Saved.';
  if (!error) { settings = row; render(); }
});

// Shared with browse.js (the Browse page).
window.OPT = {
  get sb() { return sb; }, get cards() { return cards; }, get binders() { return binders; },
  reloadCards, img, esc, money, store, KIND, tcgUrl,
};
boot();
}
