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
    $('dDrop').value = settings.default_drop_pct; $('dMove').value = settings.move_pct;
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
  const drop = Number(c.drop_pct || settings.default_drop_pct);
  const fromHi = hi ? (cur - hi) / hi * 100 : null;
  const buy = !c.owned && ((c.buy_below != null && cur <= Number(c.buy_below)) || (fromHi != null && win.length > 1 && fromHi <= -drop));
  return { cur, dd1: prev != null ? cur - prev : null, d1: prev ? (cur - prev) / prev * 100 : null, d30: base && win.length > 1 ? (cur - base) / base * 100 : null, fromHi, hi, buy, estimated: last.p == null, date: last.d };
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
  const rule = c.owned ? '' : [c.buy_below != null ? 'Buy ≤ ' + money(+c.buy_below) : null, 'Drop ' + (c.drop_pct || settings.default_drop_pct) + '%'].filter(Boolean).join(' · ');
  const art = c.product_id ? `<img src="${img(c.product_id)}" data-sm="${img(c.product_id, 'sm')}" alt="${esc(c.name)} ${esc(c.version || '')}" loading="lazy">` : `<div class="noimg">No image</div>`;
  return `<article class="pk${s && s.buy ? ' buy' : ''}${c.owned ? ' owned' : ''}" data-id="${esc(c.id)}">${tag}
    <div class="sleeve">${art}</div>
    <div class="num">${esc(c.number || '')}${c.rarity ? ' · ' + esc(c.rarity) : ''}</div><h3>${esc(c.name)}</h3>
    <div class="ver">${esc([c.version, ms ? '' : c.set_name].filter(Boolean).join(' · '))}</div>
    <div class="price">${s ? money(s.cur) : '–'}${s && s.estimated ? '<span class="note"> low listing</span>' : ''}</div>
    <div class="chg"><span class="${cls(s && s.d1)}">1d ${pct(s && s.d1)}</span><span class="${cls(s && s.d30)}">30d ${pct(s && s.d30)}</span></div>
    ${spark(c, s)}
    ${rule ? `<div class="rules">${esc(rule)}</div>` : ''}
    <div class="act">${ms || c.owned ? `<button type="button" class="ownbtn" data-own aria-pressed="${!!c.owned}">${c.owned ? 'Owned ✓' : 'Mark owned'}</button>` : ''}<a class="btn" href="${esc(tcgUrl(c))}" target="_blank" rel="noopener">TCGplayer ↗</a><button type="button" data-edit>Edit</button><button type="button" data-del>Remove</button></div>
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
  const list = cards.filter(c => c.binder_id === b.id), ms = b.kind === 'masterset';
  let head = `<div class="bhead"><div><h2>${esc(b.name)}</h2><div class="kind">${esc(KIND[b.kind] || 'Binder')} · ${list.length} card${list.length === 1 ? '' : 's'}</div></div><div class="bact"><button class="btn" type="button" data-rename>Rename</button><button class="btn" type="button" data-bdel>${list.length ? 'Delete…' : 'Delete'}</button></div></div>`;
  let body = '';
  if (ms) {
    const own = list.filter(c => c.owned).length, miss = list.filter(c => !c.owned);
    const priced = miss.map(stats).filter(Boolean), cost = priced.reduce((a, s) => a + s.cur, 0), p = list.length ? own / list.length * 100 : 0;
    head += `${b.autofill ? '<p class="note" style="margin:-6px 0 12px">New mainline sets are added automatically: every leader, standard + regular alt art, as soon as the set appears on TCGplayer.</p>' : ''}<div class="prog"><div><b>${own} / ${list.length}</b> owned <span class="note">· ${p.toFixed(0)}% complete</span></div><div class="cost">Cost to finish<b>${priced.length ? money(cost) : '–'}</b>${priced.length < miss.length ? `${priced.length} of ${miss.length} missing priced so far` : ''}</div><div class="bar"><i style="width:${p.toFixed(1)}%"></i></div></div>
    <div class="chips" style="margin-bottom:12px">${['all', 'missing', 'owned'].map(f => `<button class="chip" type="button" data-filter="${f}" aria-pressed="${filter === f}">${f[0].toUpperCase() + f.slice(1)}</button>`).join('')}</div>`;
    const shown = list.filter(c => filter === 'all' || (filter === 'owned') === !!c.owned), groups = new Map();
    for (const c of shown) { const k = c.set_name || 'Other'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
    if (!openSets.size && groups.size) openSets.add([...groups.keys()][0]);
    body = `<div class="grid" style="margin-bottom:18px"><div id="addSlot" style="display:contents"></div></div>` + ([...groups].map(([set, cs]) => { const all = list.filter(c => (c.set_name || 'Other') === set), o = all.filter(c => c.owned).length; return `<details class="setg" data-set="${esc(set)}"${openSets.has(set) ? ' open' : ''}><summary><span>${esc(set)}</span><small>${o}/${all.length} owned</small></summary><div class="grid ms">${openSets.has(set) ? cs.map(c => pocket(c, true)).join('') : ''}</div></details>`; }).join('') || '<p class="empty">Nothing here with this filter.</p>');
  } else {
    const sorted = [...list].sort((a, b) => String(b.added_at).localeCompare(String(a.added_at)));
    body = `<div class="grid"><div id="addSlot" style="display:contents"></div>${sorted.map(c => pocket(c, false)).join('')}</div>`;
  }
  v.innerHTML = head + body;
  const slot = $('addSlot');
  if (keep) slot.replaceWith(keep); else { slot.replaceWith($('addTpl').content.cloneNode(true)); wireForm(); }
  $('addBtn').textContent = 'Add to ' + b.name;
}

// ---------- report + moves ----------
function renderReport() {
  const all = cards.map(c => ({ c, s: stats(c) })), buys = all.filter(x => x.s && x.s.buy);
  $('sCards').textContent = cards.length; $('sBuy').textContent = buys.length;
  const last = market.at(-1)?.d || all.map(x => x.s && x.s.date).filter(Boolean).sort().at(-1);
  $('sDate').textContent = last ? new Date(last + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '–';
  if (latest) { $('repTitle').textContent = 'Report for ' + new Date(latest.d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }); $('repSub').textContent = latest.summary || ''; }
  $('alerts').innerHTML = buys.length ? buys.slice(0, 8).map(({ c, s }) => `<div class="alert"><small>${esc(bName(c.binder_id))}</small><b>${esc(c.name)}</b> (${esc(c.number)}${c.version ? ' ' + esc(c.version) : ''}) is at ${money(s.cur)}${c.buy_below != null && s.cur <= c.buy_below ? ', at or under your ' + money(+c.buy_below) : ''}${s.fromHi < 0 ? ', ' + Math.abs(s.fromHi).toFixed(1) + '% under its 30-day high of ' + money(s.hi) : ''}.</div>`).join('') + (buys.length > 8 ? `<p class="note">+${buys.length - 8} more in the binders below.</p>` : '') : '<p class="empty">No buy signals right now.</p>';
  renderMoves(all);
}
function renderMoves(all) {
  const key = x => mvMode === 'pct' ? x.s.d1 : x.s.dd1, m = all.filter(x => x.s && x.s.d1 != null && x.s.dd1);
  const up = m.filter(x => x.s.dd1 > 0).sort((a, b) => key(b) - key(a)).slice(0, 8), dn = m.filter(x => x.s.dd1 < 0).sort((a, b) => key(a) - key(b)).slice(0, 8);
  const tile = ({ c, s }) => `<div class="mt${s.dd1 < 0 ? ' down' : ''}"><b class="${cls(s.dd1)}">${mvMode === 'pct' ? pct(s.d1) : sd(s.dd1)}</b><span class="mn" title="${esc(c.name)}">${esc(c.name)}</span><span class="note">${esc(c.number)}${c.version ? ' · ' + esc(c.version) : ''}</span><span class="note">${esc(bName(c.binder_id))}</span><span class="mp">${money(s.cur)} <span class="note">${mvMode === 'pct' ? sd(s.dd1) : pct(s.d1)}</span></span></div>`;
  const none = m.length ? null : 'Shows up once cards have two days of prices.';
  $('mvUp').innerHTML = up.length ? up.map(tile).join('') : `<p class="empty">${none || 'Nothing rose since the last check.'}</p>`;
  $('mvDn').innerHTML = dn.length ? dn.map(tile).join('') : `<p class="empty">${none || 'Nothing dropped since the last check.'}</p>`;
  for (const b of $('mvToggle').children) b.setAttribute('aria-pressed', b.dataset.mv === mvMode);
}
$('mvToggle').addEventListener('click', e => { const b = e.target.closest('[data-mv]'); if (!b) return; mvMode = b.dataset.mv; store.set('opt-mv', mvMode); renderReport(); });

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
  if (t) { active = t.dataset.tab; filter = 'all'; openSets.clear(); store.set('opt-tab', active); render(); return; }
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
$('view').addEventListener('click', async e => {
  const f = e.target.closest('[data-filter]'); if (f) { filter = f.dataset.filter; openSets.clear(); renderView(); return; }
  const rg = e.target.closest('[data-range]'); if (rg) { ranges.set(rg.closest('.pk').dataset.id, +rg.dataset.range); renderView(); return; }
  const b = binders.find(x => x.id === active);
  if (e.target.matches('[data-rename]')) { const h = e.target.closest('.bhead').querySelector('h2'); h.innerHTML = `<form data-rn style="display:flex;gap:6px"><input value="${esc(b.name)}" style="font:700 20px Outfit,sans-serif"><button class="btn" type="submit">Save</button></form>`; h.querySelector('input').focus(); return; }
  if (e.target.matches('[data-bdel]')) {
    const n = cards.filter(c => c.binder_id === b.id).length;
    if (n) { e.target.textContent = 'Move or remove its ' + n + ' cards first'; return; }
    if (e.target.dataset.sure) { const { error } = await sb.from('binders').delete().eq('id', b.id); if (error) return alertBox(error.message); binders = binders.filter(x => x.id !== b.id); active = null; render(); }
    else { e.target.dataset.sure = 1; e.target.textContent = 'Tap again to delete'; }
    return;
  }
  const pk = e.target.closest('.pk'); if (!pk) return; const id = pk.dataset.id, c = cards.find(x => x.id === id);
  if (e.target.matches('[data-own]')) return patchCard(id, { owned: !c.owned });
  if (e.target.matches('[data-del]')) {
    if (e.target.dataset.sure) { const { error } = await sb.from('cards').delete().eq('id', id); if (error) return alertBox(error.message); cards = cards.filter(x => x.id !== id); render(); }
    else { e.target.dataset.sure = 1; e.target.textContent = 'Tap again to remove'; }
  }
  if (e.target.matches('[data-edit]')) {
    pk.querySelector('.act').innerHTML = `<form data-f><input type="number" step="0.01" min="0" placeholder="Buy ≤ $" value="${c.buy_below ?? ''}" aria-label="Buy at or under"><input type="number" min="1" max="90" placeholder="Drop %" value="${c.drop_pct ?? ''}" aria-label="Drop percent"><select aria-label="Binder">${binders.map(x => `<option value="${esc(x.id)}"${x.id === c.binder_id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select><button class="btn" type="submit">Save</button></form>`;
  }
});
$('view').addEventListener('submit', async e => {
  if (e.target.matches('[data-rn]')) { e.preventDefault(); const v = e.target.querySelector('input').value.trim(); if (!v) return renderView(); const { error } = await sb.from('binders').update({ name: v }).eq('id', active); if (error) return alertBox(error.message); binders.find(x => x.id === active).name = v; render(); return; }
  if (!e.target.matches('[data-f]')) return; e.preventDefault();
  const id = e.target.closest('.pk').dataset.id, [b, d] = e.target.querySelectorAll('input'), sel = e.target.querySelector('select');
  patchCard(id, { buy_below: b.value === '' ? null : +b.value, drop_pct: d.value === '' ? null : +d.value, binder_id: sel.value });
});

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
    const row = { binder_id: active, product_id: v.product_id, name: v.base_name, number: v.number, version: v.version, rarity: v.rarity, set_name: v.set_name, buy_below: $('fBuy').value === '' ? null : +$('fBuy').value, drop_pct: $('fDrop').value === '' ? null : +$('fDrop').value, sort: 0 };
    const { error } = await sb.from('cards').insert(row);
    if (error) { $('addStatus').textContent = 'Could not save: ' + error.message; return; }
    e.target.reset(); selName = null; clearVers();
    $('addStatus').textContent = `Added to ${b.name}. Its price history fills in at the next morning check.`;
    reloadCards();
  });
}

$('setForm').addEventListener('submit', async e => {
  e.preventDefault();
  const row = { id: 1, default_drop_pct: +$('dDrop').value || 15, move_pct: +$('dMove').value || 5 };
  const { error } = await sb.from('settings').upsert(row); $('setStatus').textContent = error ? error.message : 'Saved.';
  if (!error) { settings = row; render(); }
});

boot();
}
