// Browse page: search and filter every One Piece single (like TCGplayer's filters),
// see today's prices, and add any card to a binder, display case or masterset.
{
const $ = id => document.getElementById(id);
const O = () => window.OPT;
const PER = 48;
const COLOR_ORDER = ['Red', 'Green', 'Blue', 'Purple', 'Black', 'Yellow'];
const RARITY_ORDER = ['L', 'SEC', 'SR', 'R', 'UC', 'C', 'SP', 'TR', 'P', 'DON!!'];
const ART = [ // matched against TCGplayer's version tags
  { k: 'standard', label: 'Standard', test: "version.eq.Standard" },
  { k: 'alt', label: 'Alt art', test: "version.ilike.*Alternate Art*,version.ilike.*Parallel*" },
  { k: 'manga', label: 'Manga', test: "version.ilike.*Manga*" },
  { k: 'sp', label: 'SP', test: "version.eq.SP,version.ilike.*· SP*" },
  { k: 'tr', label: 'Treasure rare', test: "version.ilike.*Treasure*" },
  { k: 'reprint', label: 'Reprint', test: "version.ilike.*Reprint*" },
];
let facets = null, state = null, page = 0, rows = [], total = 0, seq = 0, ready = false, setFilter = '';

const blank = () => ({ q: '', sort: 'price_desc', sets: [], rarity: [], color: [], type: [], attr: [], art: [], counter: [], costMin: '', costMax: '', powMin: '', powMax: '', priceMin: '', priceMax: '', trait: '', hidePresale: false, notMine: false });
try { state = { ...blank(), ...JSON.parse(O()?.store.get('opt-browse') || localStorage.getItem('opt-browse') || '{}') }; } catch { state = blank(); }
const save = () => { try { localStorage.setItem('opt-browse', JSON.stringify(state)); } catch {} };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => v == null ? '–' : '$' + (+v >= 1000 ? Math.round(v).toLocaleString() : (+v).toFixed(2));
const clean = t => String(t || '').replace(/[,()*%\\"'`]/g, ' ').replace(/\s+/g, ' ').trim();
const isNum = q => /^[a-z]{1,4}\d{0,2}-?\d{1,3}$/i.test(q.replace(/\s/g, '')) && /\d/.test(q);
const normNum = q => q.toUpperCase().replace(/\s/g, '').replace(/^([A-Z]+)(\d{2})-?(\d{1,3})$/, '$1$2-$3');

// ---------- page switch ----------
const PAGES = ['collection', 'browse', 'custom'];
function showPage(p) {
  if (!PAGES.includes(p)) p = 'collection';
  for (const id of PAGES) $(id).hidden = id !== p;
  document.querySelectorAll('.navbar [data-page]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.page === p)));
  try { localStorage.setItem('opt-page', p); } catch {}
  if (history.replaceState) history.replaceState(null, '', p === 'collection' ? location.pathname : '#' + p);
  if (p === 'browse') start(); else if (p === 'collection') window.dispatchEvent(new Event('resize'));
  window.dispatchEvent(new CustomEvent('opt:page', { detail: p }));
}
document.addEventListener('click', e => { const b = e.target.closest('.navbar [data-page]'); if (b) showPage(b.dataset.page); });
const firstPage = () => { let p = PAGES.includes(location.hash.slice(1)) ? location.hash.slice(1) : null; try { p = p || localStorage.getItem('opt-page'); } catch {} if (p && p !== 'collection') showPage(p); };
if (window.OPT_READY) setTimeout(firstPage); else window.addEventListener('opt:ready', firstPage, { once: true });

// ---------- filters ----------
async function start() {
  if (ready) return;
  ready = true;
  $('brQ').value = state.q; $('brSort').value = state.sort;
  const { data, error } = await O().sb.rpc('catalog_facets');
  if (error || !data) { needsSetup(); ready = false; return; }
  facets = data;
  if (!facets.types?.length) $('brSub').textContent = 'Card details fill in after the next daily price check. Name and set search work now.';
  renderFilters(); search(true);
}
function chipGroup(key, title, options, labelOf = x => x) {
  if (!options?.length) return '';
  return `<fieldset class="fg"><legend>${title}</legend><div class="chips">${options.map(o => `<button type="button" class="chip${key === 'color' ? ' col col-' + esc(o) : ''}" data-f="${key}" data-v="${esc(o)}" aria-pressed="${state[key].includes(o)}">${esc(labelOf(o))}</button>`).join('')}</div></fieldset>`;
}
function renderFilters() {
  const f = facets;
  const rar = [...(f.rarities || [])].sort((a, b) => (RARITY_ORDER.indexOf(a) + 1 || 99) - (RARITY_ORDER.indexOf(b) + 1 || 99));
  const cols = [...(f.colors || [])].sort((a, b) => (COLOR_ORDER.indexOf(a) + 1 || 99) - (COLOR_ORDER.indexOf(b) + 1 || 99));
  const sets = (f.sets || []).filter(s => !setFilter || (s.name + ' ' + s.code).toLowerCase().includes(setFilter.toLowerCase()));
  const num = (k, ph) => `<input type="number" inputmode="numeric" min="0" data-n="${k}" value="${esc(state[k])}" placeholder="${ph}" aria-label="${ph}">`;
  $('brFilters').innerHTML = `
    <div class="fhead"><b>Filters</b><button type="button" class="linkbtn" data-reset>Clear all</button></div>
    <fieldset class="fg"><legend>Set <span class="note">${state.sets.length ? state.sets.length + ' chosen' : ''}</span></legend>
      <input type="search" id="brSetQ" placeholder="Find a set…" value="${esc(setFilter)}" aria-label="Find a set">
      <div class="setlist">${sets.map(s => `<label class="ck"><input type="checkbox" data-set="${esc(s.code)}" ${state.sets.includes(s.code) ? 'checked' : ''}><span>${esc(s.name)}</span><small>${s.count}</small></label>`).join('') || '<p class="note">No sets match.</p>'}</div>
    </fieldset>
    ${chipGroup('rarity', 'Rarity', rar)}
    ${chipGroup('art', 'Art', ART.map(a => a.k), k => ART.find(a => a.k === k).label)}
    ${chipGroup('color', 'Color', cols)}
    ${chipGroup('type', 'Card type', ['Leader', 'Character', 'Event', 'Stage'].filter(t => f.types.includes(t)).concat(f.types.filter(t => !['Leader', 'Character', 'Event', 'Stage'].includes(t))))}
    <fieldset class="fg"><legend>Cost</legend><div class="rng">${num('costMin', 'Min')}<span>to</span>${num('costMax', 'Max')}</div></fieldset>
    <fieldset class="fg"><legend>Power</legend><div class="rng">${num('powMin', 'Min')}<span>to</span>${num('powMax', 'Max')}</div></fieldset>
    ${chipGroup('counter', 'Counter', ['0', '1000', '2000'], v => v === '0' ? 'None' : '+' + v)}
    ${chipGroup('attr', 'Attribute', f.attributes || [])}
    <fieldset class="fg"><legend>Trait</legend><input type="search" data-t="trait" value="${esc(state.trait)}" placeholder="Straw Hat Crew, Navy…" aria-label="Trait"></fieldset>
    <fieldset class="fg"><legend>Market price</legend><div class="rng">$${num('priceMin', 'Min')}<span>to</span>$${num('priceMax', 'Max')}</div></fieldset>
    <fieldset class="fg"><legend>Show</legend>
      <label class="ck"><input type="checkbox" data-b="notMine" ${state.notMine ? 'checked' : ''}><span>Only cards I'm not tracking</span></label>
      <label class="ck"><input type="checkbox" data-b="hidePresale" ${state.hidePresale ? 'checked' : ''}><span>Hide preorders</span></label>
    </fieldset>`;
  renderActive();
}
function activeCount() { return ['sets', 'rarity', 'color', 'type', 'attr', 'art', 'counter'].reduce((a, k) => a + state[k].length, 0) + ['costMin', 'costMax', 'powMin', 'powMax', 'priceMin', 'priceMax', 'trait'].filter(k => state[k] !== '').length + (state.notMine ? 1 : 0) + (state.hidePresale ? 1 : 0); }
function renderActive() {
  const n = activeCount();
  $('brFilterBtn').textContent = n ? `Filters (${n})` : 'Filters';
  const chips = [];
  const setName = c => facets.sets.find(s => s.code === c)?.name || c;
  for (const c of state.sets) chips.push(['sets', c, setName(c)]);
  for (const k of ['rarity', 'color', 'type', 'attr']) for (const v of state[k]) chips.push([k, v, v]);
  for (const v of state.art) chips.push(['art', v, ART.find(a => a.k === v)?.label || v]);
  for (const v of state.counter) chips.push(['counter', v, v === '0' ? 'No counter' : 'Counter +' + v]);
  if (state.costMin !== '' || state.costMax !== '') chips.push(['cost', '', `Cost ${state.costMin || 0}–${state.costMax || '∞'}`]);
  if (state.powMin !== '' || state.powMax !== '') chips.push(['pow', '', `Power ${state.powMin || 0}–${state.powMax || '∞'}`]);
  if (state.priceMin !== '' || state.priceMax !== '') chips.push(['price', '', `$${state.priceMin || 0}–${state.priceMax ? '$' + state.priceMax : 'any'}`]);
  if (state.trait) chips.push(['trait', '', 'Trait: ' + state.trait]);
  if (state.notMine) chips.push(['notMine', '', 'Not tracking']);
  if (state.hidePresale) chips.push(['hidePresale', '', 'No preorders']);
  $('brActive').innerHTML = chips.map(([k, v, l]) => `<button type="button" class="chip on" data-x="${k}" data-v="${esc(v)}" title="Remove filter">${esc(l)} ×</button>`).join('');
}
$('brFilters').addEventListener('click', e => {
  const c = e.target.closest('[data-f]');
  if (c) { const k = c.dataset.f, v = c.dataset.v; state[k] = state[k].includes(v) ? state[k].filter(x => x !== v) : [...state[k], v]; c.setAttribute('aria-pressed', String(state[k].includes(v))); changed(); return; }
  if (e.target.closest('[data-reset]')) { const { q, sort } = state; state = { ...blank(), q, sort }; setFilter = ''; renderFilters(); changed(); }
});
$('brFilters').addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.set) { state.sets = t.checked ? [...state.sets, t.dataset.set] : state.sets.filter(x => x !== t.dataset.set); renderFilters(); changed(); }
  else if (t.dataset.b) { state[t.dataset.b] = t.checked; changed(); }
});
let tTimer;
$('brFilters').addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'brSetQ') { setFilter = t.value; const pos = t.selectionStart; renderFilters(); const n = $('brSetQ'); n.focus(); n.setSelectionRange(pos, pos); return; }
  if (t.dataset.n) { state[t.dataset.n] = t.value; clearTimeout(tTimer); tTimer = setTimeout(changed, 450); }
  if (t.dataset.t) { state[t.dataset.t] = t.value.trim(); clearTimeout(tTimer); tTimer = setTimeout(changed, 450); }
});
$('brActive').addEventListener('click', e => {
  const c = e.target.closest('[data-x]'); if (!c) return;
  const k = c.dataset.x, v = c.dataset.v;
  if (Array.isArray(state[k])) state[k] = state[k].filter(x => x !== v);
  else if (k === 'cost') state.costMin = state.costMax = '';
  else if (k === 'pow') state.powMin = state.powMax = '';
  else if (k === 'price') state.priceMin = state.priceMax = '';
  else if (k === 'trait') state.trait = '';
  else state[k] = false;
  renderFilters(); changed();
});
$('brFilterBtn').addEventListener('click', () => { const open = !document.body.classList.contains('brf-open'); document.body.classList.toggle('brf-open', open); $('brFilterBtn').setAttribute('aria-expanded', String(open)); });
$('brForm').addEventListener('submit', e => { e.preventDefault(); state.q = $('brQ').value.trim(); changed(); });
let qTimer;
$('brQ').addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.q = $('brQ').value.trim(); changed(); }, 300); });
$('brSort').addEventListener('change', () => { state.sort = $('brSort').value; changed(); });
function changed() { save(); renderActive(); search(true); }

// ---------- search ----------
function buildQuery() {
  const sb = O().sb;
  let q = sb.from('catalog').select('product_id,name,base_name,version,number,rarity,set_name,set_code,color,card_type,cost,power,counter,life,attribute,subtypes,market,low,presale', { count: 'exact' });
  const text = clean(state.q);
  if (text) q = isNum(text) ? q.ilike('number', `${normNum(text)}%`) : q.or(`name.ilike.*${text}*,subtypes.ilike.*${text}*,description.ilike.*${text}*,number.ilike.*${text}*`);
  if (state.sets.length) q = q.in('set_code', state.sets);
  if (state.rarity.length) q = q.in('rarity', state.rarity);
  if (state.type.length) q = q.in('card_type', state.type);
  if (state.color.length) q = q.or(state.color.map(c => `color.ilike.*${clean(c)}*`).join(','));
  if (state.attr.length) q = q.or(state.attr.map(a => `attribute.ilike.*${clean(a)}*`).join(','));
  if (state.art.length) q = q.or(state.art.map(k => ART.find(a => a.k === k)?.test).filter(Boolean).join(','));
  if (state.counter.length) { const vals = state.counter.map(Number); q = vals.includes(0) ? q.or([`counter.is.null`, ...vals.filter(v => v).map(v => `counter.eq.${v}`), 'counter.eq.0'].join(',')) : q.in('counter', vals); }
  if (state.costMin !== '') q = q.gte('cost', +state.costMin);
  if (state.costMax !== '') q = q.lte('cost', +state.costMax);
  if (state.powMin !== '') q = q.gte('power', +state.powMin);
  if (state.powMax !== '') q = q.lte('power', +state.powMax);
  if (state.priceMin !== '') q = q.gte('market', +state.priceMin);
  if (state.priceMax !== '') q = q.lte('market', +state.priceMax);
  if (state.trait) q = q.ilike('subtypes', `%${clean(state.trait)}%`);
  if (state.hidePresale) q = q.eq('presale', false);
  if (state.notMine) { const ids = [...new Set(O().cards.map(c => c.product_id).filter(Boolean))]; if (ids.length) q = q.not('product_id', 'in', `(${ids.join(',')})`); }
  const s = state.sort;
  if (s === 'price_desc') q = q.order('market', { ascending: false, nullsFirst: false });
  else if (s === 'price_asc') q = q.order('market', { ascending: true, nullsFirst: false });
  else if (s === 'name') q = q.order('base_name').order('number');
  else if (s === 'number') q = q.order('number').order('product_id');
  else if (s === 'newest') q = q.order('set_published', { ascending: false, nullsFirst: false }).order('number');
  return q.order('product_id');
}
function needsSetup() {
  $('brCount').textContent = '';
  $('brGrid').innerHTML = `<p class="empty setup">Browse needs a one-time database update. In Supabase, open <b>SQL Editor → New query</b>, paste the contents of <b>supabase/migrations/005_browse.sql</b> from your GitHub repo, click <b>Run</b>, then reload this page.</p>`;
}
async function search(reset) {
  if (!facets) return needsSetup();
  if (reset) { page = 0; rows = []; }
  const my = ++seq;
  if (reset) $('brGrid').innerHTML = '<p class="empty">Searching…</p>';
  $('brMore').innerHTML = '';
  const { data, error, count } = await buildQuery().range(page * PER, page * PER + PER - 1);
  if (my !== seq) return;
  if (error) { if (error.code === '42703' || /does not exist|schema cache/i.test(error.message)) return needsSetup(); $('brGrid').innerHTML = `<p class="empty">Search failed: ${esc(error.message)}</p>`; return; }
  rows = rows.concat(data); total = count ?? rows.length;
  $('brCount').textContent = total ? `${total.toLocaleString()} card${total === 1 ? '' : 's'}` : '';
  renderGrid();
}
function whereIs(pid) {
  const bs = O().binders, out = [];
  for (const c of O().cards) if (c.product_id === pid) { const b = bs.find(x => x.id === c.binder_id); if (b && !out.includes(b.name)) out.push(b.name); }
  return out;
}
function tile(r, i) {
  const at = whereIs(r.product_id);
  return `<article class="bt" data-i="${i}">
    <button type="button" class="btimg" data-open="${i}" aria-label="Open ${esc(r.name)}"><img src="${O().img(r.product_id)}" data-sm="${O().img(r.product_id, 'sm')}" alt="" loading="lazy">${at.length ? `<span class="have" title="In ${esc(at.join(', '))}">✓ ${esc(at.length > 1 ? at.length + ' binders' : at[0])}</span>` : ''}${r.presale ? '<span class="pre">Preorder</span>' : ''}</button>
    <div class="btinfo">
      <div class="num">${esc(r.number)}${r.rarity && r.rarity !== r.number ? ' · ' + esc(r.rarity) : ''}</div>
      <h3 title="${esc(r.name)}">${esc(r.base_name || r.name)}</h3>
      <div class="ver">${esc(r.version)}</div>
      <div class="ver">${esc(r.set_name || '')}</div>
      <div class="btprice"><b>${money(r.market)}</b>${r.low != null ? `<span>low ${money(r.low)}</span>` : ''}</div>
      <button type="button" class="btn addbtn" data-open="${i}">+ Add</button>
    </div>
  </article>`;
}
function renderGrid() {
  if (!rows.length) { $('brGrid').innerHTML = '<p class="empty">No cards match these filters.</p>'; return; }
  $('brGrid').innerHTML = rows.map(tile).join('');
  $('brMore').innerHTML = rows.length < total ? `<button type="button" class="btn" id="brMoreBtn">Show more (${(total - rows.length).toLocaleString()} left)</button>` : '';
}
$('brMore').addEventListener('click', e => { if (e.target.id === 'brMoreBtn') { page++; e.target.disabled = true; e.target.textContent = 'Loading…'; search(false); } });
$('brGrid').addEventListener('click', e => { const o = e.target.closest('[data-open]'); if (o) openDetail(rows[+o.dataset.open]); });

// ---------- card detail + add ----------
let cur = null;
function openDetail(r) {
  cur = r;
  const at = whereIs(r.product_id), bs = O().binders;
  const lastB = O().store.get('opt-browse-binder');
  const stat = (l, v) => v == null || v === '' ? '' : `<div><dt>${l}</dt><dd>${esc(v)}</dd></div>`;
  $('brDlgBody').innerHTML = `<div class="bd">
    <img class="bdimg" src="${O().img(r.product_id)}" data-sm="${O().img(r.product_id, 'sm')}" alt="${esc(r.name)}">
    <div class="bdinfo">
      <div class="num">${esc(r.number)}${r.rarity && r.rarity !== r.number ? ' · ' + esc(r.rarity) : ''}${r.presale ? ' · preorder' : ''}</div>
      <h3>${esc(r.base_name || r.name)}</h3>
      <div class="ver">${esc(r.version)} · ${esc(r.set_name || '')}</div>
      <div class="bdprice"><b>${money(r.market)}</b><span>market</span>${r.low != null ? `<b class="lo">${money(r.low)}</b><span>lowest listing</span>` : ''}</div>
      <dl class="bdstats">${stat('Type', r.card_type)}${stat('Color', (r.color || '').split(';').join(' / '))}${stat('Cost', r.cost)}${stat('Power', r.power)}${stat('Counter', r.counter ? '+' + r.counter : null)}${stat('Life', r.life)}${stat('Attribute', r.attribute)}${stat('Traits', (r.subtypes || '').split(';').join(', '))}</dl>
      <p class="bdtext" id="brText"></p>
      ${at.length ? `<p class="note">Already in: <b>${esc(at.join(', '))}</b></p>` : ''}
      <form class="bdadd" id="brAdd">
        <label>Add to<select id="brTo">${[['binder', 'Binders'], ['case', 'Display cases'], ['masterset', 'Masterset checklists']].map(([k, l]) => { const g = bs.filter(b => (b.kind || 'binder') === k); return g.length ? `<optgroup label="${l}">${g.map(b => `<option value="${esc(b.id)}"${b.id === lastB ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</optgroup>` : ''; }).join('')}</select></label>
        <label>Buy at or under $<input id="brBuy" type="number" min="0" step="0.01" inputmode="decimal" placeholder="optional"></label>
        <button class="go" type="submit">Add card</button>
        <p class="status" id="brAddStatus"></p>
      </form>
      <a class="btn" href="${esc(O().tcgUrl({ product_id: r.product_id }))}" target="_blank" rel="noopener">TCGplayer ↗</a>
    </div></div>`;
  if (!$('brDlg').open) $('brDlg').showModal();
  // card text is fetched on demand to keep search results light
  O().sb.from('catalog').select('description').eq('product_id', r.product_id).maybeSingle().then(({ data }) => { if (cur === r && $('brText')) $('brText').textContent = data?.description || ''; });
}
$('brDlg').addEventListener('click', e => { if (e.target === $('brDlg') || e.target.closest('.dlgx')) $('brDlg').close(); });
document.addEventListener('error', e => { const t = e.target; if (t.tagName === 'IMG' && t.dataset.sm && t.src !== t.dataset.sm) t.src = t.dataset.sm; }, true);
$('brDlg').addEventListener('submit', async e => {
  if (e.target.id !== 'brAdd') return;
  e.preventDefault();
  const r = cur, to = $('brTo').value, b = O().binders.find(x => x.id === to);
  O().store.set('opt-browse-binder', to);
  if (O().cards.some(c => c.binder_id === to && c.product_id === r.product_id)) { $('brAddStatus').textContent = `Already in ${b.name}.`; return; }
  $('brAddStatus').textContent = 'Adding…';
  const row = { binder_id: to, product_id: r.product_id, name: r.base_name || r.name, number: r.number, version: r.version, rarity: r.rarity, set_name: r.set_name, buy_below: $('brBuy').value === '' ? null : +$('brBuy').value, sort: 0 };
  const { error } = await O().sb.from('cards').insert(row);
  if (error) { $('brAddStatus').textContent = 'Could not add: ' + error.message; return; }
  try { await O().reloadCards(); } catch {}
  $('brAddStatus').textContent = `Added to ${b.name}. Its price history fills in at the next morning check.`;
  renderGrid();
});
}
