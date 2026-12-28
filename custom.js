// Custom cards page: design your own One Piece-style cards (original frame or your own frame
// template, your own art or card art from the catalog) and save them to your account.
{
const $ = id => document.getElementById(id);
const O = () => window.OPT;
const sb = () => O().sb;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BUCKET = 'custom-cards';
const SETUP_URL = 'https://github.com/eggman304/op-pc-tracker/blob/main/supabase/migrations/006_custom_cards.sql';
const TYPES = ['Leader', 'Character', 'Event', 'Stage', 'DON!!'];
const COLORS = { Red: '#d9343f', Green: '#1f9e63', Blue: '#2b78cf', Purple: '#8b43b8', Black: '#2a2830', Yellow: '#e6bf2c' };
const ATTRS = ['Strike', 'Slash', 'Ranged', 'Special', 'Wisdom'];
const RARITIES = ['C', 'UC', 'R', 'SR', 'SEC', 'L', 'SP', 'TR', 'P'];
const KEYWORDS = ['On Play', 'When Attacking', 'Activate: Main', 'Main', 'Counter', 'Once Per Turn', 'Blocker', 'Rush', 'Double Attack', 'Banish', 'DON!! x1', 'DON!! −1', 'On K.O.', 'Your Turn', "Opponent's Turn", 'End of Your Turn'];
const SHOW = {
  cost: ['Character', 'Event', 'Stage'], power: ['Leader', 'Character'], counter: ['Character'], life: ['Leader'],
  attribute: ['Leader', 'Character'], traits: ['Leader', 'Character', 'Event', 'Stage'], trigger: ['Character', 'Event', 'Stage'],
  colors: ['Leader', 'Character', 'Event', 'Stage'],
};
const has = (d, k) => SHOW[k].includes(d.type);
const ICON = { // simple original glyphs
  Strike: '<circle cx="12" cy="12" r="4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3"/>',
  Slash: '<path d="M4 20 20 4M10 21 21 10"/>',
  Ranged: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5"/>',
  Special: '<path d="M12 2l2.6 6.6L21 11l-6.4 2.4L12 20l-2.6-6.6L3 11l6.4-2.4z"/>',
  Wisdom: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
};
const icon = a => ICON[a] ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[a]}</svg>` : '';
const blankCard = () => ({ type: 'Character', name: '', colors: ['Red'], cost: 3, power: 5000, counter: 1000, life: 5, attribute: 'Strike', traits: '', effect: '', trigger: '', number: 'CUSTOM-001', rarity: 'SR', style: 'standard', art: null, frame: null, tdark: false });

let list = [], frames = [], started = false, loading = null, typeF = 'all', q = '', cur = null, dirty = false, armed = null, setupNeeded = false, artPane = '', lastText = 'effect', signedAt = 0;
const urls = new Map(); // storage path -> viewable URL

// ---------- images ----------
async function signPaths(paths) {
  const need = [...new Set(paths.filter(p => p && !urls.has(p)))];
  if (!need.length) return;
  const { data } = await sb().storage.from(BUCKET).createSignedUrls(need, 6 * 3600);
  (data || []).forEach(x => x.signedUrl && urls.set(x.path, x.signedUrl));
}
const pathsOf = d => [d?.art?.src === 'upload' ? d.art.path : null, d?.frame?.path];
async function signAll() {
  if (Date.now() - signedAt > 5 * 3600e3) { for (const [k, v] of urls) if (!v.startsWith('blob:')) urls.delete(k); signedAt = Date.now(); }
  await signPaths([...list.flatMap(x => pathsOf(x.data)), ...frames]);
}
function artSrc(a, thumb) {
  if (!a) return null;
  if (a.src === 'upload') return urls.get(a.path) || null;
  if (a.src === 'catalog') return O().img(a.pid, thumb ? 'sm' : '');
  if (a.src === 'url') return /^https:\/\//i.test(a.url || '') ? a.url : null;
  return null;
}
async function shrink(file, max, type) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, type, 0.88));
  if (!blob) throw new Error('could not read that picture');
  return { blob, ar: c.width / c.height };
}
async function uploadImage(file, folder, max, type) {
  const { blob, ar } = await shrink(file, max, type);
  const path = `${folder}/${crypto.randomUUID()}.${type === 'image/png' ? 'png' : 'jpg'}`;
  const { error } = await sb().storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: false });
  if (error) throw error;
  urls.set(path, URL.createObjectURL(blob));
  return { path, ar };
}

// ---------- the card ----------
function fx(t) { // effect text: [Keyword] badges, (reminder text) in italics, {Trait} highlighted
  return esc(t)
    .replace(/\[([^\]\n]{1,32})\]/g, (m, k) => `<span class="kw ${/^DON!!/i.test(k) ? 'k-don' : /blocker|rush|double attack|banish|unblockable/i.test(k) ? 'k-key' : /once per turn/i.test(k) ? 'k-opt' : /^trigger$/i.test(k) ? 'k-trg' : /^counter$/i.test(k) ? 'k-ctr' : 'k-time'}">${k}</span>`)
    .replace(/\{([^}\n]{1,40})\}/g, '<span class="tr">$1</span>')
    .replace(/\(([^)\n]{2,})\)/g, '<i>($1)</i>')
    .replace(/\n/g, '<br>');
}
const isNum = v => v !== '' && v != null && !isNaN(+v);
function cardHTML(d, opt = {}) {
  const t = d.type || 'Character';
  const cols = (d.colors?.length ? d.colors : ['Red']).slice(0, 2).map(c => COLORS[c] || COLORS.Red);
  const cf = cols.length > 1 ? `linear-gradient(135deg,${cols[0]} 0 50%,${cols[1]} 50% 100%)` : cols[0];
  const cfb = cols.length > 1 ? `linear-gradient(90deg,${cols[0]} 0 50%,${cols[1]} 50% 100%)` : cols[0];
  const tpl = d.frame?.path ? urls.get(d.frame.path) : null;
  const src = artSrc(d.art, opt.thumb);
  const a = d.art || {}, ar = +a.ar || 63 / 88;
  const w = 100 * Math.max(1, ar * 88 / 63) * (+a.zoom || 1);
  const art = src
    ? `<img src="${esc(src)}" alt="" draggable="false" style="width:${w.toFixed(2)}%;left:${(50 + (+a.x || 0)).toFixed(2)}%;top:${(50 + (+a.y || 0)).toFixed(2)}%">`
    : `<span class="cc-empty">${opt.thumb ? '' : 'Add art in the form'}</span>`;
  const eff = String(d.effect || '').trim(), trg = has(d, 'trigger') ? String(d.trigger || '').trim() : '';
  const L = eff.length + trg.length;
  const fs = L < 90 ? 3.9 : L < 160 ? 3.45 : L < 240 ? 3.05 : L < 340 ? 2.65 : 2.3;
  const nm = String(d.name || (opt.thumb ? '' : 'Card name'));
  const ns = nm.length < 12 ? 7.2 : nm.length < 16 ? 6.2 : nm.length < 21 ? 5.2 : nm.length < 27 ? 4.4 : 3.7;
  const attr = has(d, 'attribute') && ATTRS.includes(d.attribute) ? `<span class="cc-attr"><i>${icon(d.attribute)}</i><small>${esc(d.attribute)}</small></span>` : '';
  const pow = has(d, 'power') && isNum(d.power) ? `<b>${esc(+d.power)}</b>` : '';
  const effBox = eff || trg ? `<div class="cc-eff" style="--fs:${fs}cqw">${eff ? `<div>${fx(eff)}</div>` : ''}${trg ? `<div class="cc-trg"><span class="kw k-trg">Trigger</span> ${fx(trg)}</div>` : ''}</div>` : '';
  const cls = ['cc', 't-' + (t === 'DON!!' ? 'don' : t.toLowerCase()), d.style === 'fullart' ? 'fullart' : d.style === 'light' ? 'light' : '', d.foil ? 'foil' : '', tpl ? 'tpl' : '', d.tdark ? 'tdark' : ''].filter(Boolean).join(' ');
  return `<div class="ccw"><div class="${cls}" style="--cf:${cf};--cfb:${cfb};--c1:${cols[0]};--c2:${cols[1] || cols[0]}">
    <div class="cc-art">${art}</div>${tpl ? `<img class="cc-tpl" src="${esc(tpl)}" alt="">` : ''}
    ${has(d, 'cost') && isNum(d.cost) ? `<div class="cc-cost">${esc(+d.cost)}</div>` : ''}
    ${has(d, 'life') && isNum(d.life) ? `<div class="cc-cost cc-life"><i>LIFE</i>${esc(+d.life)}</div>` : ''}
    ${pow || attr ? `<div class="cc-pow">${pow}${attr}</div>` : ''}
    ${has(d, 'counter') && +d.counter ? `<div class="cc-ctr"><b>+${esc(+d.counter)}</b><i>COUNTER</i></div>` : ''}
    <div class="cc-low">${effBox}${t === 'DON!!'
      ? `<div class="cc-don">DON!!</div>`
      : `<div class="cc-plate"><span class="cc-type">${esc(t)}</span><div class="cc-name" style="--ns:${ns}cqw">${esc(nm)}</div></div><div class="cc-strip"><span class="cc-rar">${esc(d.rarity || '')}</span><span class="cc-traits">${has(d, 'traits') ? esc(d.traits || '') : ''}</span><span class="cc-num">${esc(d.number || '')}</span></div>`}</div>
    ${d.foil ? '<span class="cc-foil"></span>' : ''}<span class="cc-rim"></span>
  </div></div>`;
}

// ---------- gallery ----------
const isMissing = e => ['42P01', 'PGRST205', 'PGRST204'].includes(e?.code) || /custom_cards|bucket not found/i.test(e?.message || '');
const setupNote = () => `<div class="setup"><b>One-time setup needed.</b> Open Supabase → SQL Editor → New query, paste the contents of <a href="${SETUP_URL}" target="_blank" rel="noopener">006_custom_cards.sql</a>, and press Run. Then reload this page.</div>`;
async function start(force) {
  if (loading) return loading;
  if (started && !force) { await signAll(); drawGallery(); return; }
  $('ccGrid').innerHTML = '<p class="note">Loading your custom cards…</p>';
  loading = (async () => {
    const { data, error } = await sb().from('custom_cards').select('id,name,card_type,data,updated_at').order('updated_at', { ascending: false });
    if (error) { setupNeeded = isMissing(error); if (!setupNeeded) $('ccGrid').innerHTML = `<p class="status">Couldn't load custom cards: ${esc(error.message)}</p>`; else drawGallery(); return; }
    setupNeeded = false; started = true; list = data || [];
    await loadFrames(); await signAll(); drawGallery();
  })();
  try { await loading; } finally { loading = null; }
}
async function loadFrames() {
  const { data } = await sb().storage.from(BUCKET).list('frames', { limit: 200, sortBy: { column: 'created_at', order: 'desc' } });
  frames = (data || []).filter(f => f.name && !f.name.startsWith('.')).map(f => 'frames/' + f.name);
}
function drawGallery() {
  const counts = Object.fromEntries(TYPES.map(t => [t, list.filter(x => x.card_type === t).length]));
  $('ccTypes').innerHTML = ['all', ...TYPES].map(t => `<button type="button" class="chip" data-tf="${esc(t)}" aria-pressed="${typeF === t}">${t === 'all' ? 'All' : esc(t)} <small>${t === 'all' ? list.length : counts[t]}</small></button>`).join('');
  if (setupNeeded) { $('ccGrid').innerHTML = setupNote(); return; }
  const f = list.filter(x => (typeF === 'all' || x.card_type === typeF) && (!q || `${x.name} ${x.data?.traits || ''} ${x.data?.number || ''}`.toLowerCase().includes(q)));
  $('ccGrid').innerHTML = !list.length
    ? `<div class="ccempty"><p>No custom cards yet.</p><button type="button" class="go" data-new>Make your first card</button></div>`
    : f.map(x => `<div class="cctile" role="button" tabindex="0" data-open="${esc(x.id)}" aria-label="Edit ${esc(x.name)}">${cardHTML(x.data || {}, { thumb: true })}<span>${esc(x.name || 'Untitled')}</span><small>${esc(x.card_type)}</small></div>`).join('') || '<p class="empty">No custom cards match.</p>';
}
$('ccTypes').addEventListener('click', e => { const b = e.target.closest('[data-tf]'); if (!b) return; typeF = b.dataset.tf; drawGallery(); });
$('ccQ').addEventListener('input', e => { q = e.target.value.trim().toLowerCase(); drawGallery(); });
$('ccNew').addEventListener('click', () => openEditor(null));
$('ccGrid').addEventListener('click', e => {
  if (e.target.closest('[data-new]')) return openEditor(null);
  const t = e.target.closest('[data-open]'); if (t) openEditor(list.find(x => x.id === t.dataset.open));
});
$('ccGrid').addEventListener('keydown', e => { const t = e.target.closest('[data-open]'); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); t.click(); } });

// ---------- editor ----------
function openEditor(row) {
  if (setupNeeded) return;
  cur = row ? { id: row.id, data: { ...blankCard(), ...structuredClone(row.data || {}) } } : { id: crypto.randomUUID(), data: blankCard(), isNew: true };
  dirty = false; armed = null; artPane = '';
  $('ccGallery').hidden = true; $('ccEditor').hidden = false;
  drawEditor();
  $('custom').scrollIntoView({ block: 'start' });
}
function closeEditor() {
  cur = null; dirty = false; armed = null;
  $('ccEditor').hidden = true; $('ccGallery').hidden = false; $('ccEditor').innerHTML = '';
  drawGallery();
}
const opt = (v, label, sel) => `<option value="${esc(v)}"${String(sel) === String(v) ? ' selected' : ''}>${esc(label)}</option>`;
function drawEditor() {
  const d = cur.data, row = k => has(d, k) ? '' : ' hidden';
  $('ccEditor').innerHTML = `<div class="cced">
    <div class="ccprev"><div id="ccPrev" class="ccdrag"></div><p class="note" id="ccHint"></p></div>
    <form id="ccForm" class="ccform" autocomplete="off">
      <div class="cctop"><button type="button" class="btn" data-act="back">← All custom cards</button><span class="note" id="ccDirty"></span></div>
      <fieldset class="fg"><legend>Card type</legend><div class="chips">${TYPES.map(t => `<button type="button" class="chip" data-type="${esc(t)}" aria-pressed="${d.type === t}">${esc(t)}</button>`).join('')}</div></fieldset>
      <label>Name<input data-k="name" value="${esc(d.name)}" maxlength="48" placeholder="${d.type === 'DON!!' ? 'e.g. DON!! (Gear 5)' : 'e.g. Monkey.D.Luffy'}"></label>
      <fieldset class="fg"${row('colors')}><legend>Color <span class="note">(pick 1 or 2)</span></legend><div class="chips">${Object.keys(COLORS).map(c => `<button type="button" class="chip col col-${c}" data-color="${c}" aria-pressed="${(d.colors || []).includes(c)}">${c}</button>`).join('')}</div></fieldset>
      <div class="ccrow">
        <label${row('cost')}>Cost<input data-k="cost" type="number" inputmode="numeric" min="0" max="10" value="${esc(d.cost)}"></label>
        <label${row('life')}>Life<input data-k="life" type="number" inputmode="numeric" min="0" max="10" value="${esc(d.life)}"></label>
        <label${row('power')}>Power<input data-k="power" type="number" inputmode="numeric" min="0" step="1000" value="${esc(d.power)}"></label>
        <label${row('counter')}>Counter<select data-k="counter">${opt('', 'None', d.counter)}${opt(1000, '+1000', d.counter)}${opt(2000, '+2000', d.counter)}</select></label>
        <label${row('attribute')}>Attribute<select data-k="attribute">${opt('', 'None', d.attribute)}${ATTRS.map(a => opt(a, a, d.attribute)).join('')}</select></label>
      </div>
      <label${row('traits')}>Traits <span class="note">e.g. Straw Hat Crew/Supernovas</span><input data-k="traits" value="${esc(d.traits)}" maxlength="80"></label>
      <label>Effect <span class="note">use [On Play] for badges, {Trait} for traits, (text) for reminder text</span><textarea data-k="effect" rows="5" maxlength="700">${esc(d.effect)}</textarea></label>
      <div class="kwbar" aria-label="Insert keyword">${KEYWORDS.map(k => `<button type="button" class="kwb" data-kw="${esc(k)}">${esc(k)}</button>`).join('')}</div>
      <label${row('trigger')}>Trigger <span class="note">leave blank for none</span><textarea data-k="trigger" rows="2" maxlength="300">${esc(d.trigger)}</textarea></label>
      <div class="ccrow two">
        <label>Card number<input data-k="number" value="${esc(d.number)}" maxlength="20"></label>
        <label>Rarity<select data-k="rarity">${opt('', 'None', d.rarity)}${RARITIES.map(r => opt(r, r, d.rarity)).join('')}</select></label>
      </div>
      <fieldset class="fg"><legend>Art</legend>
        <div class="chips">
          <label class="btn"><input type="file" accept="image/*" id="ccFile" class="vh">Upload picture</label>
          <button type="button" class="btn" data-art="url" aria-pressed="${artPane === 'url'}">Paste image link</button>
          <button type="button" class="btn" data-art="catalog" aria-pressed="${artPane === 'catalog'}">Use card art</button>
          ${d.art ? '<button type="button" class="btn" data-art="remove">Remove art</button>' : ''}
        </div>
        <div id="ccArtPane"></div>
        ${d.art ? `<div class="cczoom"><label>Zoom<input type="range" min="0.5" max="3" step="0.01" data-zoom value="${esc(d.art.zoom || 1)}"></label><button type="button" class="btn" data-art="center">Re-center</button></div>` : ''}
      </fieldset>
      <fieldset class="fg"><legend>Frame</legend>
        <div class="chips">
          <button type="button" class="chip" data-style="standard" aria-pressed="${!d.style || d.style === 'standard'}">Standard</button>
          <button type="button" class="chip" data-style="light" aria-pressed="${d.style === 'light'}">Light</button>
          <button type="button" class="chip" data-style="fullart" aria-pressed="${d.style === 'fullart'}">Full art</button>
          <button type="button" class="chip" data-foil aria-pressed="${!!d.foil}">✦ Foil shine</button>
        </div>
        <p class="note">Or lay your own frame image over the art. Frame images you upload stay private to your account. PNGs with a see-through art window work best.</p>
        <div class="ccframes" id="ccFrames"></div>
        ${d.frame ? `<div class="chips"><span class="note">Text on your frame:</span><button type="button" class="chip" data-tone="light" aria-pressed="${!d.tdark}">Light</button><button type="button" class="chip" data-tone="dark" aria-pressed="${!!d.tdark}">Dark</button></div>` : ''}
      </fieldset>
      <div class="ccsave"><button type="submit" class="go">Save card</button><button type="button" class="btn" data-act="dup">Duplicate</button><button type="button" class="btn danger" data-act="del">Delete</button></div>
      <p class="status" id="ccStatus" role="status"></p>
    </form></div>`;
  drawPrev(); drawArtPane(); drawFrames(); markDirty(dirty);
}
function drawPrev() {
  const p = $('ccPrev'); if (!p) return;
  p.innerHTML = cardHTML(cur.data);
  $('ccHint').textContent = cur.data.art ? 'Drag the art to move it. Scroll or pinch on the card to zoom.' : '';
  const im = p.querySelector('.cc-art img');
  if (im) {
    im.addEventListener('load', () => { const a = cur?.data.art; if (a && !a.ar && im.naturalWidth) { a.ar = im.naturalWidth / im.naturalHeight; drawPrev(); } }, { once: true });
    im.addEventListener('error', () => status(cur.data.art?.src === 'url' ? "That link didn't load. Some sites block linking — save the picture and upload it instead." : "The art didn't load."), { once: true });
  }
}
function drawArtPane() {
  const el = $('ccArtPane'); if (!el) return;
  if (artPane === 'url') el.innerHTML = `<div class="ccurl"><input type="url" id="ccUrl" placeholder="https://…" value="${cur.data.art?.src === 'url' ? esc(cur.data.art.url) : ''}"><button type="button" class="btn" data-art="useurl">Use link</button></div><p class="note">Right-click or long-press a picture → Copy image address. If a site blocks it, save the picture and upload it instead.</p>`;
  else if (artPane === 'catalog') el.innerHTML = `<input type="search" id="ccCatQ" placeholder="Search a character, e.g. Nami" aria-label="Search card art"><div class="cccat" id="ccCat"><p class="note">Pick any card's art, then zoom and drag to frame it.</p></div>`;
  else el.innerHTML = '';
}
function drawFrames() {
  const el = $('ccFrames'); if (!el) return;
  const fp = cur.data.frame?.path;
  el.innerHTML = `<button type="button" class="ccfr none" data-frame="" aria-pressed="${!fp}">Built-in</button>`
    + frames.map(p => `<span class="ccfrw"><button type="button" class="ccfr" data-frame="${esc(p)}" aria-pressed="${fp === p}" aria-label="Your frame">${urls.get(p) ? `<img src="${esc(urls.get(p))}" alt="">` : ''}</button><button type="button" class="ccfrx" data-fdel="${esc(p)}" aria-label="Delete this frame">${armed === 'f:' + p ? '✓' : '×'}</button></span>`).join('')
    + `<label class="ccfr up"><input type="file" accept="image/png,image/webp,image/jpeg" id="ccTplFile" class="vh">+ Upload frame</label>`;
}
const status = t => { const s = $('ccStatus'); if (s) s.textContent = t; };
function markDirty(v = true) { dirty = v; const el = $('ccDirty'); if (el) el.textContent = cur?.isNew && !v ? 'New card' : v ? 'Unsaved changes' : 'Saved'; }
const change = () => { drawPrev(); markDirty(); status(''); armed = null; };

const ed = $('ccEditor');
ed.addEventListener('input', e => {
  const k = e.target.dataset.k;
  if (k) { cur.data[k] = e.target.type === 'number' && e.target.value !== '' ? +e.target.value : e.target.value; return change(); }
  if (e.target.matches('[data-zoom]') && cur.data.art) { cur.data.art.zoom = +e.target.value; return change(); }
  if (e.target.id === 'ccCatQ') catSearch(e.target.value);
});
ed.addEventListener('focusin', e => { if (e.target.dataset.k === 'effect' || e.target.dataset.k === 'trigger') lastText = e.target.dataset.k; });
ed.addEventListener('submit', e => { e.preventDefault(); save(); });
ed.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } if (e.key === 'Enter' && e.target.id === 'ccUrl') { e.preventDefault(); useUrl(); } });
ed.addEventListener('change', async e => {
  if (e.target.id === 'ccFile' && e.target.files[0]) {
    status('Uploading picture…');
    try { const { path, ar } = await uploadImage(e.target.files[0], 'art', 1800, 'image/jpeg'); cur.data.art = { src: 'upload', path, ar, x: 0, y: 0, zoom: 1 }; artPane = ''; drawEditor(); markDirty(); status('Picture added. Drag it on the card to position it.'); }
    catch (err) { status(isMissing(err) ? 'Run the one-time setup SQL first (006_custom_cards.sql).' : "Couldn't upload that picture: " + (err.message || err)); }
  }
  if (e.target.id === 'ccTplFile' && e.target.files[0]) {
    status('Uploading frame…');
    try { const { path } = await uploadImage(e.target.files[0], 'frames', 1500, 'image/png'); frames.unshift(path); cur.data.frame = { path }; drawEditor(); markDirty(); status('Frame added.'); }
    catch (err) { status(isMissing(err) ? 'Run the one-time setup SQL first (006_custom_cards.sql).' : "Couldn't upload that frame: " + (err.message || err)); }
  }
});
ed.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = cur.data;
  if (b.dataset.type) { d.type = b.dataset.type; drawEditor(); return markDirty(); }
  if (b.dataset.color) {
    const c = b.dataset.color, cs = d.colors || [];
    d.colors = cs.includes(c) ? (cs.length > 1 ? cs.filter(x => x !== c) : cs) : [...cs, c].slice(-2);
    ed.querySelectorAll('[data-color]').forEach(x => x.setAttribute('aria-pressed', String(d.colors.includes(x.dataset.color))));
    return change();
  }
  if (b.dataset.kw) {
    const ta = ed.querySelector(`[data-k="${lastText}"]`) || ed.querySelector('[data-k="effect"]');
    const s = ta.selectionStart ?? ta.value.length, ins = (s && !/\s$/.test(ta.value.slice(0, s)) ? ' ' : '') + `[${b.dataset.kw}] `;
    ta.value = ta.value.slice(0, s) + ins + ta.value.slice(ta.selectionEnd ?? s);
    ta.focus(); ta.selectionStart = ta.selectionEnd = s + ins.length;
    d[ta.dataset.k] = ta.value; return change();
  }
  if (b.dataset.style) { d.style = b.dataset.style; ed.querySelectorAll('[data-style]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); return change(); }
  if ('foil' in b.dataset) { d.foil = !d.foil; b.setAttribute('aria-pressed', String(d.foil)); return change(); }
  if (b.dataset.tone) { d.tdark = b.dataset.tone === 'dark'; ed.querySelectorAll('[data-tone]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); return change(); }
  if ('frame' in b.dataset) { d.frame = b.dataset.frame ? { path: b.dataset.frame } : null; drawEditor(); return markDirty(); }
  if (b.dataset.fdel) return deleteFrame(b.dataset.fdel);
  if (b.dataset.pid) { d.art = { src: 'catalog', pid: +b.dataset.pid, ar: null, x: 0, y: 0, zoom: 1 }; drawEditor(); markDirty(); return status('Card art added. Zoom in and drag to frame the part you want.'); }
  const art = b.dataset.art;
  if (art === 'url' || art === 'catalog') { artPane = artPane === art ? '' : art; ed.querySelectorAll('[data-art=url],[data-art=catalog]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.art === artPane))); drawArtPane(); (artPane === 'url' ? $('ccUrl') : $('ccCatQ'))?.focus(); return; }
  if (art === 'useurl') return useUrl();
  if (art === 'remove') { d.art = null; drawEditor(); return markDirty(); }
  if (art === 'center' && d.art) { Object.assign(d.art, { x: 0, y: 0, zoom: 1 }); drawEditor(); return markDirty(); }
  const act = b.dataset.act;
  if (act === 'back') {
    if (dirty && armed !== 'back') { armed = 'back'; b.textContent = 'Discard changes?'; return status('You have unsaved changes. Tap again to leave without saving, or press Save card.'); }
    return closeEditor();
  }
  if (act === 'dup') {
    cur = { id: crypto.randomUUID(), data: { ...structuredClone(d), name: (d.name || 'Untitled') + ' (copy)' }, isNew: true };
    drawEditor(); markDirty(); return status('Copy made. Save it to keep it.');
  }
  if (act === 'del') {
    if (armed !== 'del') { armed = 'del'; b.textContent = 'Tap again to delete'; return; }
    return remove();
  }
});
function useUrl() {
  const v = ($('ccUrl')?.value || '').trim();
  if (!/^https:\/\/\S+$/i.test(v)) return status('Paste a full image link that starts with https://');
  cur.data.art = { src: 'url', url: v, ar: null, x: 0, y: 0, zoom: 1 }; artPane = ''; drawEditor(); markDirty();
}
let catT = 0, catSeq = 0;
function catSearch(v) {
  clearTimeout(catT);
  catT = setTimeout(async () => {
    const term = v.replace(/[,()*%\\"'`]/g, ' ').trim(), el = $('ccCat'); if (!el) return;
    if (term.length < 2) { el.innerHTML = '<p class="note">Type at least 2 letters.</p>'; return; }
    const my = ++catSeq;
    const { data, error } = await sb().from('catalog').select('product_id,base_name,number,version,set_name').ilike('base_name', `%${term}%`).order('product_id', { ascending: false }).limit(60);
    if (my !== catSeq || !$('ccCat')) return;
    if (error) { el.innerHTML = `<p class="status">${esc(error.message)}</p>`; return; }
    el.innerHTML = (data || []).map(c => `<button type="button" data-pid="${esc(c.product_id)}" title="${esc(c.base_name)} · ${esc(c.number)} ${esc(c.version)}"><img src="${esc(O().img(c.product_id, 'sm'))}" alt="" loading="lazy"><span>${esc(c.number || '')}</span></button>`).join('') || '<p class="note">No cards found with that name.</p>';
  }, 250);
}

// drag / wheel / pinch to position the art
const pts = new Map(); let drag = null;
ed.addEventListener('pointerdown', e => {
  const p = e.target.closest('#ccPrev'); if (!p || !cur?.data.art) return;
  e.preventDefault(); p.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const a = cur.data.art;
  drag = { x: a.x || 0, y: a.y || 0, zoom: a.zoom || 1, pts: new Map([...pts].map(([k, v]) => [k, { ...v }])), r: p.getBoundingClientRect() };
});
ed.addEventListener('pointermove', e => {
  if (!drag || !pts.has(e.pointerId)) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const a = cur.data.art, ids = [...pts.keys()].filter(k => drag.pts.has(k));
  if (ids.length >= 2) {
    const dist = m => Math.hypot(m.get(ids[0]).x - m.get(ids[1]).x, m.get(ids[0]).y - m.get(ids[1]).y);
    a.zoom = Math.min(3, Math.max(0.5, drag.zoom * dist(pts) / (dist(drag.pts) || 1)));
  } else {
    const s = drag.pts.get(e.pointerId);
    a.x = Math.min(100, Math.max(-100, drag.x + (e.clientX - s.x) / drag.r.width * 100));
    a.y = Math.min(100, Math.max(-100, drag.y + (e.clientY - s.y) / drag.r.height * 100));
  }
  placeArt();
});
const endDrag = e => { if (!pts.delete(e.pointerId) || !drag) return; drag = null; pts.clear(); markDirty(); const z = ed.querySelector('[data-zoom]'); if (z) z.value = cur.data.art?.zoom || 1; };
ed.addEventListener('pointerup', endDrag); ed.addEventListener('pointercancel', endDrag);
ed.addEventListener('wheel', e => {
  if (!e.target.closest('#ccPrev') || !cur?.data.art) return;
  e.preventDefault();
  const a = cur.data.art; a.zoom = Math.min(3, Math.max(0.5, (a.zoom || 1) * Math.exp(-e.deltaY / 500)));
  placeArt(); markDirty(); const z = ed.querySelector('[data-zoom]'); if (z) z.value = a.zoom;
}, { passive: false });
function placeArt() { // move the image without re-rendering the card
  const im = $('ccPrev')?.querySelector('.cc-art img'), a = cur.data.art; if (!im || !a) return;
  im.style.width = (100 * Math.max(1, (+a.ar || 63 / 88) * 88 / 63) * a.zoom).toFixed(2) + '%';
  im.style.left = (50 + a.x).toFixed(2) + '%'; im.style.top = (50 + a.y).toFixed(2) + '%';
}

// ---------- save / delete ----------
async function save() {
  const d = cur.data;
  const row = { id: cur.id, name: (d.name || '').trim() || 'Untitled', card_type: d.type, data: d, updated_at: new Date().toISOString() };
  status('Saving…');
  const { error } = await sb().from('custom_cards').upsert(row);
  if (error) return status(isMissing(error) ? 'Run the one-time setup SQL first (006_custom_cards.sql).' : "Couldn't save: " + error.message);
  const i = list.findIndex(x => x.id === row.id);
  if (i >= 0) list.splice(i, 1);
  list.unshift(structuredClone(row));
  cur.isNew = false; armed = null; markDirty(false); status('Saved ✓');
}
async function remove() {
  const id = cur.id, row = list.find(x => x.id === id);
  if (row) {
    const { error } = await sb().from('custom_cards').delete().eq('id', id);
    if (error) return status("Couldn't delete: " + error.message);
    list = list.filter(x => x.id !== id);
  }
  const p = cur.data.art?.src === 'upload' ? cur.data.art.path : (row?.data?.art?.src === 'upload' ? row.data.art.path : null);
  if (p && !list.some(x => x.data?.art?.path === p)) sb().storage.from(BUCKET).remove([p]);
  closeEditor();
}
async function deleteFrame(p) {
  if (armed !== 'f:' + p) { armed = 'f:' + p; drawFrames(); return status('Tap ✓ to delete this frame' + (list.some(x => x.data?.frame?.path === p) ? '. Cards using it go back to the built-in frame.' : '.')); }
  const { error } = await sb().storage.from(BUCKET).remove([p]);
  if (error) return status("Couldn't delete the frame: " + error.message);
  frames = frames.filter(x => x !== p); armed = null;
  const using = list.filter(x => x.data?.frame?.path === p);
  for (const x of using) { x.data.frame = null; await sb().from('custom_cards').update({ data: x.data }).eq('id', x.id); }
  if (cur.data.frame?.path === p) cur.data.frame = null;
  drawEditor(); status('Frame deleted.');
}

window.addEventListener('opt:page', e => { if (e.detail === 'custom') start(); });
window.addEventListener('beforeunload', e => { if (dirty && cur) { e.preventDefault(); e.returnValue = ''; } });
}
