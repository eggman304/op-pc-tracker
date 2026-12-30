// Custom cards page: design your own One Piece-style cards on an original frame (or your own frame
// image), with your own art, and save them to your account. Editor modeled on the big online card
// makers' feature set: layers, layout mode, text controls, templates, undo, PNG download.
{
const $ = id => document.getElementById(id);
const O = () => window.OPT;
const sb = () => O().sb;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BUCKET = 'custom-cards';
const SETUP_URL = 'https://github.com/eggman304/op-pc-tracker/blob/main/supabase/migrations/006_custom_cards.sql';
const TYPES = ['Leader', 'Character', 'Event', 'Stage', 'DON!!'];
const IMPORTED = 'Imported';
const COLORS = { Red: '#d9343f', Green: '#1f9e63', Blue: '#2b78cf', Purple: '#8b43b8', Black: '#2a2830', Yellow: '#e6bf2c' };
const ATTRS = ['Strike', 'Slash', 'Ranged', 'Special', 'Wisdom'];
const RARITIES = ['C', 'UC', 'R', 'SR', 'SEC', 'L', 'SP', 'TR', 'P', 'PR'];
const KEYWORDS = ['On Play', 'When Attacking', 'Activate: Main', 'Main', 'Counter', 'Trigger', 'Once Per Turn', 'Blocker', 'Rush', 'Double Attack', 'Banish', 'Unblockable', 'DON!! x1', 'DON!! x2', 'DON!! −1', 'On K.O.', 'On Block', "When Opponent's Character Attacks", 'Your Turn', "Opponent's Turn", 'End of Your Turn', 'Start of Your Turn'];
const SYMBOLS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '−', '+', '×', '★', '•', '→'];
const STYLES = [['standard', 'Standard'], ['light', 'Light'], ['fullart', 'Full art'], ['gilded', 'Gilded'], ['silver', 'Silver'], ['poster', 'Poster'], ['frameless', 'Frameless']];
const BORDERS = [['none', 'None'], ['black', 'Black'], ['white', 'White'], ['gold', 'Gold'], ['silver', 'Silver']];
const FONTS = { Outfit: 'Outfit,sans-serif', Anton: 'Anton,Outfit,sans-serif', Inter: 'Inter,sans-serif' };
const DON_COLORS = ['gold', 'black', 'purple', 'red', 'blue', 'green'];
const SHOW = {
  cost: ['Character', 'Event', 'Stage'], power: ['Leader', 'Character'], counter: ['Character'], life: ['Leader'],
  attribute: ['Leader', 'Character'], traits: ['Leader', 'Character', 'Event', 'Stage'], trigger: ['Character', 'Event', 'Stage'],
  colors: ['Leader', 'Character', 'Event', 'Stage'], plate: ['Leader', 'Character', 'Event', 'Stage'], don: ['DON!!'],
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
const blankCard = () => ({
  type: 'Character', name: '', colors: ['Red'], cost: 3, power: 5000, counter: 1000, life: 5, attribute: 'Strike', traits: '', effect: '', trigger: '',
  number: 'CUSTOM-001', rarity: 'SR', block: '',
  style: 'standard', border: 'none', foil: false,
  name2: false, nameScale: 1, nameColor: 'auto', powColor: 'white', costStyle: 'gem', ctrColor: 'silver', line: 'gold', typeStyle: 'pill', showRarity: true,
  box: 'auto', outline: false, fsScale: 1, boxExtra: 0, trigSize: 'small',
  art: null, fg: null, frame: null, tdark: false, lay: {}, extras: [],
  artist: prefs().artist || '', artistPos: 'left', logo: prefs().logo || '', serial: '',
  don: { color: 'gold', word: 'solid', power: '', text: '' },
});
const STYLE_KEYS = ['style', 'border', 'foil', 'name2', 'nameScale', 'nameColor', 'powColor', 'costStyle', 'ctrColor', 'line', 'typeStyle', 'showRarity', 'box', 'outline', 'fsScale', 'boxExtra', 'trigSize', 'frame', 'tdark', 'lay', 'extras', 'artist', 'artistPos', 'logo', 'don'];
function prefs() { try { return JSON.parse(localStorage.getItem('opt-cc-prefs') || '{}'); } catch { return {}; } }
const savePrefs = p => { try { localStorage.setItem('opt-cc-prefs', JSON.stringify(p)); } catch {} };

let list = [], frames = [], started = false, loading = null, typeF = 'all', q = '', cur = null, dirty = false, armed = null, setupNeeded = false;
let artPane = '', lastText = 'effect', signedAt = 0, dragMode = 'art', selEl = null, hist = [], fut = [], snapT = 0;
const openSecs = new Set(['info', 'text']);
const urls = new Map(); // storage path -> viewable URL
const cards = () => list.filter(x => x.card_type !== 'Template' && x.card_type !== 'Folder');
const folders = () => list.filter(x => x.card_type === 'Folder').sort((a, b) => a.name.localeCompare(b.name));
let folderF = (() => { try { return localStorage.getItem('opt-cc-folder') || 'all'; } catch { return 'all'; } })(), selMode = false, fArmed = null, fForm = null;
const selIds = new Set();
const setFolderF = v => { folderF = v; try { localStorage.setItem('opt-cc-folder', v); } catch {} };
const templates = () => list.filter(x => x.card_type === 'Template');

// ---------- images ----------
async function signPaths(paths) {
  const need = [...new Set(paths.filter(p => p && !urls.has(p)))];
  if (!need.length) return;
  const { data } = await sb().storage.from(BUCKET).createSignedUrls(need, 6 * 3600);
  (data || []).forEach(x => x.signedUrl && urls.set(x.path, x.signedUrl));
}
const up = a => a?.src === 'upload' ? a.path : null;
const pathsOf = d => [up(d?.art), up(d?.fg), up(d?.image), d?.frame?.path, ...(d?.extras || []).map(up)];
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
  const blob = await new Promise(r => c.toBlob(r, type, 0.9));
  if (!blob) throw new Error('could not read that picture');
  return { blob, ar: c.width / c.height };
}
async function uploadImage(file, folder, max, type) {
  if (!type) type = /png|webp|gif/i.test(file.type) ? 'image/png' : 'image/jpeg'; // keep see-through pictures see-through
  const { blob, ar } = await shrink(file, max, type);
  const path = `${folder}/${crypto.randomUUID()}.${type === 'image/png' ? 'png' : 'jpg'}`;
  const { error } = await sb().storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: false });
  if (error) throw error;
  urls.set(path, URL.createObjectURL(blob));
  return { path, ar };
}

// ---------- the card ----------
function fx(t) { // **bold** *italic* __underline__ [Keyword] {Trait} (reminder)
  return esc(t)
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/__([^_\n]+)__/g, '<u>$1</u>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]\n]{1,40})\]/g, (m, k) => `<span class="kw ${/^DON!!/i.test(k) ? 'k-don' : /blocker|rush|double attack|banish|unblockable/i.test(k) ? 'k-key' : /once per turn/i.test(k) ? 'k-opt' : /^trigger$/i.test(k) ? 'k-trg' : /^counter$/i.test(k) ? 'k-ctr' : 'k-time'}">${k}</span>`)
    .replace(/\{([^}\n]{1,40})\}/g, '<span class="tr">$1</span>')
    .replace(/\(([^)\n]{2,})\)/g, '<i>($1)</i>')
    .replace(/\n/g, '<br>');
}
const isNum = v => v !== '' && v != null && !isNaN(+v);
const hex = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#ffffff';
const num = (v, d) => isNum(v) ? +v : d;
function lay(d, k) { const o = d.lay?.[k]; return o ? `--lx:${num(o.x, 0).toFixed(2)}cqw;--ly:${num(o.y, 0).toFixed(2)}cqw;--ls:${num(o.s, 1).toFixed(3)};` : ''; }
function layerImg(a, thumb) {
  const src = artSrc(a, thumb);
  if (!src || a.hide) return '';
  const ar = +a.ar || 63 / 88, k = ar * 88 / 63;
  const w = 100 * (a.fit === 'fit' ? Math.min(1, k) : Math.max(1, k)) * num(a.zoom, 1);
  return `<img src="${esc(src)}" alt="" draggable="false" style="width:${w.toFixed(2)}%;left:${(50 + num(a.x, 0)).toFixed(2)}%;top:${(50 + num(a.y, 0)).toFixed(2)}%">`;
}
function extrasHTML(d, thumb) {
  return (d.extras || []).map(x => {
    const st = `left:${num(x.x, 50)}%;top:${num(x.y, 50)}%;rotate:${num(x.rot, 0)}deg;z-index:${x.front === false ? 1 : 8}`;
    if (x.kind === 'img') { const s = artSrc(x, thumb); return s ? `<div class="cc-x" data-ex="${esc(x.id)}" style="${st};width:${num(x.w, 30)}cqw"><img src="${esc(s)}" alt="" draggable="false"></div>` : ''; }
    return x.text ? `<div class="cc-x txt${x.outline ? ' ol' : ''}${x.bold === false ? '' : ' bd'}" data-ex="${esc(x.id)}" style="${st};--xs:${num(x.size, 6)}cqw;--xc:${hex(x.color)};font-family:${FONTS[x.font] || FONTS.Outfit}">${esc(x.text)}</div>` : '';
  }).join('');
}
function cardHTML(d, opt = {}) {
  if (d.type === IMPORTED) { const s = artSrc(d.image); return `<div class="ccw"><div class="cc cc-imp">${s ? `<img src="${esc(s)}" alt="" draggable="false">` : '<span class="cc-empty">Image missing</span>'}</div></div>`; }
  const t = d.type || 'Character', isDon = t === 'DON!!';
  const cols = (d.colors?.length ? d.colors : ['Red']).slice(0, 2).map(c => COLORS[c] || COLORS.Red);
  const cf = cols.length > 1 ? `linear-gradient(135deg,${cols[0]} 0 50%,${cols[1]} 50% 100%)` : cols[0];
  const cfb = cols.length > 1 ? `linear-gradient(90deg,${cols[0]} 0 50%,${cols[1]} 50% 100%)` : cols[0];
  const tpl = d.frame?.path ? urls.get(d.frame.path) : null;
  const bg = layerImg(d.art || {}, opt.thumb), fg = d.fg ? layerImg(d.fg, opt.thumb) : '';
  const eff = String(d.effect || '').trim(), trg = has(d, 'trigger') ? String(d.trigger || '').trim() : '';
  const L = eff.length + trg.length * (d.trigSize === 'big' ? 1.5 : 1) + num(d.boxExtra, 0) * 3;
  const fs = (L < 90 ? 3.9 : L < 160 ? 3.45 : L < 240 ? 3.05 : L < 340 ? 2.65 : 2.3) * num(d.fsScale, 1);
  const nm = String(d.name || (opt.thumb ? '' : 'Card name'));
  const ns = (d.name2 ? (nm.length < 22 ? 6.2 : 5) : nm.length < 12 ? 7.2 : nm.length < 16 ? 6.2 : nm.length < 21 ? 5.2 : nm.length < 27 ? 4.4 : 3.7) * num(d.nameScale, 1);
  const attr = has(d, 'attribute') && ATTRS.includes(d.attribute) ? `<span class="cc-attr" data-el="attr" style="${lay(d, 'attr')}"><i>${icon(d.attribute)}</i><small>${esc(d.attribute)}</small></span>` : '';
  const pow = has(d, 'power') && isNum(d.power) ? `<b>${esc(+d.power)}</b>` : '';
  const effBox = eff || trg ? `<div class="cc-eff" data-el="eff" style="--fs:${fs.toFixed(2)}cqw;--be:${num(d.boxExtra, 0)}cqw;${lay(d, 'eff')}">${eff ? `<div>${fx(eff)}</div>` : ''}${trg ? `<div class="cc-trg"><span class="kw k-trg">Trigger</span> ${fx(trg)}</div>` : ''}</div>` : '';
  const don = d.don || {};
  const credit = d.artist || d.logo ? `<div class="cc-credit" data-el="credit" style="${lay(d, 'credit')}">${d.artist ? `<span class="${d.artistPos === 'right' ? 'r' : 'l'}">Illust. ${esc(d.artist)}</span>` : ''}${d.logo ? `<span class="${d.artistPos === 'right' ? 'l' : 'r'}">${esc(d.logo)}</span>` : ''}</div>` : '';
  const cls = ['cc', 't-' + (isDon ? 'don' : t.toLowerCase()), 's-' + (STYLES.some(s => s[0] === d.style) ? d.style : 'standard'), 'b-' + (d.border || 'none'),
    d.foil && 'foil', tpl && 'tpl', d.tdark && 'tdark', 'nc-' + (d.nameColor || 'auto'), 'pc-' + (d.powColor || 'white'), 'cs-' + (d.costStyle || 'gem'),
    'ct-' + (d.ctrColor || 'silver'), 'ln-' + (d.line || 'gold'), 'ty-' + (d.typeStyle || 'pill'), d.showRarity === false && 'nr',
    'bx-' + (d.box || 'auto'), d.outline && 'tx-ol', d.trigSize === 'big' && 'trg-big', d.name2 && 'n2',
    isDon && 'dc-' + (DON_COLORS.includes(don.color) ? don.color : 'gold'), isDon && 'dw-' + (don.word || 'solid'), opt.lay && 'laymode'].filter(Boolean).join(' ');
  return `<div class="ccw"><div class="${cls}" style="--cf:${cf};--cfb:${cfb};--c1:${cols[0]};--c2:${cols[1] || cols[0]}">
    <div class="cc-art">${bg || (d.art ? '' : `<span class="cc-empty">${opt.thumb ? '' : 'Add art in the Art section'}</span>`)}</div>
    ${fg && !d.fg.front ? `<div class="cc-fg">${fg}</div>` : ''}
    ${tpl ? `<img class="cc-tpl" src="${esc(tpl)}" alt="">` : ''}
    ${has(d, 'cost') && isNum(d.cost) ? `<div class="cc-cost" data-el="cost" style="${lay(d, 'cost')}">${esc(+d.cost)}</div>` : ''}
    ${has(d, 'life') && isNum(d.life) ? `<div class="cc-cost cc-life" data-el="cost" style="${lay(d, 'cost')}"><i>LIFE</i>${esc(+d.life)}</div>` : ''}
    ${pow || attr ? `<div class="cc-pow" data-el="pow" style="${lay(d, 'pow')}">${pow}${attr}</div>` : ''}
    ${has(d, 'counter') && +d.counter ? `<div class="cc-ctr" data-el="ctr" style="${lay(d, 'ctr')}"><b>+${esc(+d.counter)}</b><i>COUNTER</i></div>` : ''}
    ${d.serial ? `<div class="cc-serial" data-el="serial" style="${lay(d, 'serial')}">${esc(d.serial)}</div>` : ''}
    <div class="cc-low">${effBox}${isDon
      ? `<div class="cc-don" data-el="don" style="${lay(d, 'don')}">DON!!${don.power ? `<small>${esc(don.power)}</small>` : ''}</div>${don.text ? `<div class="cc-dontext" data-el="dontext" style="${lay(d, 'dontext')}">${esc(don.text)}</div>` : ''}${credit}`
      : `<div class="cc-plate">${d.typeStyle === 'none' ? '' : `<span class="cc-type" data-el="type" style="${lay(d, 'type')}">${esc(t)}</span>`}<div class="cc-name" data-el="name" style="--ns:${ns.toFixed(2)}cqw;${lay(d, 'name')}">${esc(nm)}</div>${credit}</div><div class="cc-strip" data-el="strip" style="${lay(d, 'strip')}"><span class="cc-rar">${d.block ? `<em>${esc(d.block)}</em>` : ''}${esc(d.rarity || '')}</span><span class="cc-traits">${has(d, 'traits') ? esc(d.traits || '') : ''}</span><span class="cc-num">${esc(d.number || '')}</span></div>`}</div>
    ${fg && d.fg.front ? `<div class="cc-fg front">${fg}</div>` : ''}
    ${extrasHTML(d, opt.thumb)}
    ${d.foil ? '<span class="cc-foil"></span>' : ''}<span class="cc-rim"></span>
  </div></div>`;
}

// ---------- gallery ----------
const isMissing = e => ['42P01', 'PGRST205', 'PGRST204'].includes(e?.code) || /custom_cards|bucket not found/i.test(e?.message || '');
const setupNote = () => `<div class="setup"><b>One-time setup needed.</b> Open Supabase → SQL Editor → New query, paste the contents of <a href="${SETUP_URL}" target="_blank" rel="noopener">006_custom_cards.sql</a>, and press Run. Then reload this page.</div>`;
async function start(force) {
  if (loading) return loading;
  if (started && !force) { await signAll(); if (!cur) drawGallery(); return; }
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
const validFolder = id => !!id && folders().some(f => f.id === id);
const inFolder = x => folderF === 'all' || (folderF === 'none' ? !validFolder(x.data?.folder) : x.data?.folder === folderF);
let shown = [];
const FOLDER_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>';
function drawGallery() {
  const all = cards(), fl = folders();
  if (folderF !== 'all' && folderF !== 'none' && !validFolder(folderF)) setFolderF('all');
  const isF = folderF !== 'all' && folderF !== 'none';
  const chips = [['all', 'All cards', all.length], ['none', 'Unfiled', all.filter(x => !validFolder(x.data?.folder)).length], ...fl.map(f => [f.id, f.name, all.filter(x => x.data?.folder === f.id).length])];
  $('ccFolders').innerHTML = setupNeeded ? '' : `<span class="note">Folders</span>`
    + chips.map(([id, n, k]) => `<button type="button" class="chip fchip" data-ff="${esc(id)}" aria-pressed="${folderF === id}"${id === 'all' ? '' : ` data-drop="${esc(id)}"`}>${id === 'all' || id === 'none' ? '' : FOLDER_ICON}${esc(n)} <small>${k}</small></button>`).join('')
    + (fForm === 'new'
      ? `<span class="fform"><input id="ccFName" maxlength="40" placeholder="Folder name" aria-label="New folder name"><button type="button" class="btn" data-fsave="new">Create</button><button type="button" class="linkbtn" data-fcancel>Cancel</button></span>`
      : `<button type="button" class="chip fnew" data-fnew>+ New folder</button>`)
    + (isF ? (fForm === 'ren'
      ? `<span class="fform"><input id="ccFName" maxlength="40" value="${esc(fl.find(f => f.id === folderF)?.name || '')}" aria-label="Folder name"><button type="button" class="btn" data-fsave="ren">Save</button><button type="button" class="linkbtn" data-fcancel>Cancel</button></span>`
      : `<span class="fact"><button type="button" class="linkbtn" data-fren>Rename folder</button><button type="button" class="linkbtn danger" data-fdel2>${fArmed === folderF ? 'Tap again to delete this folder' : 'Delete folder'}</button></span>`) : '');
  const inF = all.filter(inFolder);
  const counts = Object.fromEntries([...TYPES, IMPORTED].map(t => [t, inF.filter(x => x.card_type === t).length]));
  if (typeF === IMPORTED && !counts[IMPORTED]) typeF = 'all';
  $('ccTypes').innerHTML = ['all', ...TYPES, ...(counts[IMPORTED] ? [IMPORTED] : [])].map(t => `<button type="button" class="chip" data-tf="${esc(t)}" aria-pressed="${typeF === t}">${t === 'all' ? 'All types' : esc(t)} <small>${t === 'all' ? inF.length : counts[t]}</small></button>`).join('');
  if (setupNeeded) { $('ccGrid').innerHTML = setupNote(); $('ccSelBar').innerHTML = ''; return; }
  shown = inF.filter(x => (typeF === 'all' || x.card_type === typeF) && (!q || `${x.name} ${x.data?.traits || ''} ${x.data?.number || ''}`.toLowerCase().includes(q)));
  for (const id of [...selIds]) if (!all.some(x => x.id === id)) selIds.delete(id);
  $('ccGrid').innerHTML = !all.length
    ? `<div class="ccempty"><p>No custom cards yet.</p><button type="button" class="go" data-new>Make your first card</button></div>`
    : shown.map(x => `<div class="cctile${selMode ? ' selecting' : ''}${selIds.has(x.id) ? ' sel' : ''}" role="button" tabindex="0" draggable="true" data-open="${esc(x.id)}" aria-label="${selMode ? 'Select' : 'View'} ${esc(x.name)}"${selMode ? ` aria-pressed="${selIds.has(x.id)}"` : ''}>${cardHTML(x.data || {}, { thumb: true })}<span>${esc(x.name || 'Untitled')}</span><small>${esc(x.card_type)}${folderF === 'all' && validFolder(x.data?.folder) ? ' · ' + esc(fl.find(f => f.id === x.data.folder).name) : ''}</small></div>`).join('')
      || `<p class="empty">${inF.length ? 'No custom cards match.' : isF ? 'This folder is empty. Use Select to move cards here, drag a card onto the folder, or make a new card while the folder is open.' : 'No cards here.'}</p>`;
  $('ccSelect').textContent = selMode ? 'Done' : 'Select';
  $('ccSelBar').innerHTML = selMode ? `<div class="ccselbar"><b>${selIds.size} selected</b>
      <button type="button" class="btn" data-sall>${shown.length && shown.every(x => selIds.has(x.id)) ? 'Clear' : 'Select all'}</button>
      <label class="ccmove">Move to <select id="ccMoveSel"><option value="">Unfiled</option>${fl.map(f => `<option value="${esc(f.id)}"${f.id === folderF ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>
      <button type="button" class="btn" data-smove ${selIds.size ? '' : 'disabled'}>Move</button>
      <button type="button" class="btn danger" data-sdel ${selIds.size ? '' : 'disabled'}>${armed === 'sdel' ? `Tap again to delete ${selIds.size}` : 'Delete'}</button></div>` : '';
}
$('ccTypes').addEventListener('click', e => { const b = e.target.closest('[data-tf]'); if (!b) return; typeF = b.dataset.tf; drawGallery(); });
$('ccQ').addEventListener('input', e => { q = e.target.value.trim().toLowerCase(); drawGallery(); });
$('ccNew').addEventListener('click', () => openEditor(null));
$('ccSelect').addEventListener('click', () => { selMode = !selMode; selIds.clear(); armed = null; drawGallery(); });
$('ccGrid').addEventListener('click', e => {
  if (e.target.closest('[data-new]')) return openEditor(null);
  const t = e.target.closest('[data-open]'); if (!t) return;
  const id = t.dataset.open;
  if (selMode) { selIds.has(id) ? selIds.delete(id) : selIds.add(id); armed = null; return drawGallery(); }
  const i = shown.findIndex(x => x.id === id);
  if (i >= 0) bigView(shown, i);
});
$('ccGrid').addEventListener('keydown', e => { const t = e.target.closest('[data-open]'); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); t.click(); } });
function bigView(rows, i) {
  window.optZoom.open({
    items: rows.map(x => ({ html: cardHTML(x.data || {}) })), index: i,
    actions: k => [
      { label: 'Edit card', primary: true, run: () => openEditor(rows[k]) },
      { label: '⬇ Download', close: false, run: () => rows[k].card_type === IMPORTED ? downloadImported(rows[k].data) : downloadPng(rows[k].data) },
    ],
  });
}
// ---------- folders ----------
async function saveRows(rows) {
  const { error } = await sb().from('custom_cards').upsert(rows.map(r => ({ id: r.id, name: r.name, card_type: r.card_type, data: r.data, updated_at: r.updated_at || new Date().toISOString() })));
  if (error) { impStatus("Couldn't save: " + error.message); return false; }
  return true;
}
$('ccFolders').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const ds = b.dataset;
  if (ds.ff) { setFolderF(ds.ff); fArmed = null; fForm = null; selIds.clear(); return drawGallery(); }
  if ('fnew' in ds) { fForm = 'new'; drawGallery(); return $('ccFName')?.focus(); }
  if ('fren' in ds) { fForm = 'ren'; drawGallery(); return $('ccFName')?.select(); }
  if ('fcancel' in ds) { fForm = null; return drawGallery(); }
  if (ds.fsave) return saveFolder(ds.fsave);
  if ('fdel2' in ds) {
    if (fArmed !== folderF) { fArmed = folderF; impStatus('The cards in it stay. They just become unfiled.'); return drawGallery(); }
    const id = folderF, moved = cards().filter(x => x.data?.folder === id);
    for (const x of moved) x.data.folder = '';
    if (moved.length && !(await saveRows(moved))) return;
    const { error } = await sb().from('custom_cards').delete().eq('id', id);
    if (error) return impStatus("Couldn't delete the folder: " + error.message);
    list = list.filter(x => x.id !== id); fArmed = null; setFolderF('all'); impStatus('Folder deleted.'); drawGallery();
  }
});
$('ccFolders').addEventListener('keydown', e => {
  if (e.target.id !== 'ccFName') return;
  if (e.key === 'Enter') { e.preventDefault(); saveFolder(fForm); }
  if (e.key === 'Escape') { fForm = null; drawGallery(); }
});
async function saveFolder(mode) {
  const name = ($('ccFName')?.value || '').trim();
  if (!name) return impStatus('Give the folder a name.');
  if (folders().some(f => f.name.toLowerCase() === name.toLowerCase() && (mode === 'new' || f.id !== folderF))) return impStatus('You already have a folder with that name.');
  const row = mode === 'new' ? { id: crypto.randomUUID(), name, card_type: 'Folder', data: { type: 'Folder' } } : { ...list.find(x => x.id === folderF), name };
  row.updated_at = new Date().toISOString();
  if (!(await saveRows([row]))) return;
  list = list.filter(x => x.id !== row.id); list.push(row);
  if (mode === 'new') setFolderF(row.id);
  fForm = null; impStatus(mode === 'new' ? `Folder "${name}" created.` : 'Folder renamed.'); drawGallery();
}
// ---------- select mode ----------
$('ccSelBar').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if ('sall' in b.dataset) { const all = shown.length && shown.every(x => selIds.has(x.id)); shown.forEach(x => all ? selIds.delete(x.id) : selIds.add(x.id)); return drawGallery(); }
  if ('smove' in b.dataset) return moveCards([...selIds], $('ccMoveSel').value);
  if ('sdel' in b.dataset) {
    if (armed !== 'sdel') { armed = 'sdel'; return drawGallery(); }
    const ids = [...selIds], rows = list.filter(x => ids.includes(x.id));
    for (const id of ids) { const { error } = await sb().from('custom_cards').delete().eq('id', id); if (error) return impStatus("Couldn't delete: " + error.message); }
    list = list.filter(x => !ids.includes(x.id));
    const used = new Set(list.flatMap(x => pathsOf(x.data)));
    const gone = [...new Set(rows.flatMap(x => pathsOf(x.data)))].filter(p => p && p.startsWith('art/') && !used.has(p));
    if (gone.length) sb().storage.from(BUCKET).remove(gone);
    selIds.clear(); armed = null; impStatus(`Deleted ${ids.length} card${ids.length === 1 ? '' : 's'}.`); drawGallery();
  }
});
async function moveCards(ids, folder) {
  const rows = cards().filter(x => ids.includes(x.id)); if (!rows.length) return;
  for (const x of rows) { x.data = { ...x.data, folder }; x.updated_at = new Date().toISOString(); }
  if (!(await saveRows(rows))) return;
  const name = folder ? folders().find(f => f.id === folder)?.name : 'Unfiled';
  selIds.clear(); impStatus(`Moved ${rows.length} card${rows.length === 1 ? '' : 's'} to ${name}.`); drawGallery();
}
// drag a card (or all selected cards) onto a folder
$('ccGrid').addEventListener('dragstart', e => {
  const t = e.target.closest('[data-open]'); if (!t) return;
  const ids = selMode && selIds.has(t.dataset.open) ? [...selIds] : [t.dataset.open];
  e.dataTransfer.setData('text/x-cc', JSON.stringify(ids)); e.dataTransfer.effectAllowed = 'move';
});
$('ccFolders').addEventListener('dragover', e => { const c = e.target.closest('[data-drop]'); if (c && [...e.dataTransfer.types].includes('text/x-cc')) { e.preventDefault(); c.classList.add('dropon'); } });
$('ccFolders').addEventListener('dragleave', e => { e.target.closest?.('[data-drop]')?.classList.remove('dropon'); });
$('ccFolders').addEventListener('drop', e => {
  const c = e.target.closest('[data-drop]'); if (!c) return;
  const raw = e.dataTransfer.getData('text/x-cc'); if (!raw) return;
  e.preventDefault(); e.stopPropagation(); c.classList.remove('dropon');
  moveCards(JSON.parse(raw), c.dataset.drop === 'none' ? '' : c.dataset.drop);
});

// ---------- editor ----------
function openEditor(row) {
  if (setupNeeded) return;
  let data = row ? { ...blankCard(), ...structuredClone(row.data || {}) } : blankCard();
  const tid = !row && prefs().template, tp = tid && templates().find(x => x.id === tid);
  if (tp) data = { ...data, ...structuredClone(tp.data) };
  data.don = { ...blankCard().don, ...(data.don || {}) };
  if (!row && validFolder(folderF)) data.folder = folderF;
  cur = { id: row ? row.id : crypto.randomUUID(), data, isNew: !row };
  dirty = false; armed = null; artPane = ''; selEl = null; dragMode = 'art';
  hist = [JSON.stringify(cur.data)]; fut = [];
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
const sel = (k, opts, v, lab) => `<label>${lab}<select data-k="${k}">${opts.map(([a, b]) => opt(a, b, v)).join('')}</select></label>`;
const chk = (k, v, lab) => `<label class="ck"><input type="checkbox" data-k="${k}"${v ? ' checked' : ''}> ${lab}</label>`;
const rng = (k, v, min, max, step, lab) => `<label><span>${lab} <output>${(+v).toFixed(step < 1 ? 2 : 0)}</output></span><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${esc(v)}"></label>`;
function sec(id, title, body, hide) { return hide ? '' : `<details class="ccsec" data-sec="${id}"${openSecs.has(id) ? ' open' : ''}><summary>${title}</summary><div class="ccsecb">${body}</div></details>`; }
function layerControls(key, a, label) {
  if (!a) return '';
  return `<div class="cclayer"><div class="cclayer-h"><b>${label}</b><span class="note">${a.src === 'catalog' ? 'Card art' : a.src === 'url' ? 'From a link' : 'Your picture'}</span></div>
    <div class="cczoom"><label><span>Zoom <output>${num(a.zoom, 1).toFixed(2)}</output></span><input type="range" min="0.3" max="4" step="0.01" data-lz="${key}" value="${esc(num(a.zoom, 1))}"></label></div>
    <div class="chips">
      <button type="button" class="chip" data-lk="${key}:fit:fill" aria-pressed="${a.fit !== 'fit'}">Fill</button>
      <button type="button" class="chip" data-lk="${key}:fit:fit" aria-pressed="${a.fit === 'fit'}">Fit</button>
      <button type="button" class="chip" data-lk="${key}:hide:toggle" aria-pressed="${!!a.hide}">${a.hide ? 'Hidden' : 'Hide'}</button>
      ${key === 'fg' ? `<button type="button" class="chip" data-lk="fg:front:toggle" aria-pressed="${!!a.front}">In front of frame</button>` : ''}
      <button type="button" class="btn" data-lk="${key}:center:1">Re-center</button>
      <button type="button" class="btn" data-lk="${key}:remove:1">Remove</button>
    </div></div>`;
}
function extraControls(x) {
  const k = (f, v, extra = '') => `data-xk="${esc(x.id)}:${f}" ${extra} value="${esc(v)}"`;
  return `<div class="ccextra"><div class="cclayer-h"><b>${x.kind === 'img' ? 'Image' : 'Text box'}</b><button type="button" class="btn" data-xdel="${esc(x.id)}">Remove</button></div>
    ${x.kind === 'img' ? '' : `<label>Text<input ${k('text', x.text || '')} maxlength="80"></label>`}
    <div class="ccrow">
      ${x.kind === 'img' ? `<label>Size<input type="range" min="4" max="110" step="1" ${k('w', num(x.w, 30))}></label>` : `<label>Size<input type="range" min="2" max="20" step="0.1" ${k('size', num(x.size, 6))}></label><label>Color<input type="color" ${k('color', hex(x.color))}></label><label>Font<select data-xk="${esc(x.id)}:font">${Object.keys(FONTS).map(f => opt(f, f, x.font || 'Outfit')).join('')}</select></label>`}
      <label>Rotate<input type="range" min="-180" max="180" step="1" ${k('rot', num(x.rot, 0))}></label>
    </div>
    <div class="chips">${x.kind === 'img' ? '' : `<button type="button" class="chip" data-xt="${esc(x.id)}:outline" aria-pressed="${!!x.outline}">Outline</button><button type="button" class="chip" data-xt="${esc(x.id)}:bold" aria-pressed="${x.bold !== false}">Bold</button>`}<button type="button" class="chip" data-xt="${esc(x.id)}:front" aria-pressed="${x.front !== false}">In front of frame</button></div></div>`;
}
function drawEditor() {
  if (cur.data.type === IMPORTED) return drawImportEditor();
  const d = cur.data, row = k => has(d, k) ? '' : ' hidden', don = d.don || {};
  const tpls = templates();
  $('ccEditor').innerHTML = `<div class="cced">
    <div class="ccprev">
      <div class="ccdragbar chips" role="group" aria-label="Dragging on the card moves">
        <span class="note">Drag moves:</span>
        <button type="button" class="chip" data-drag="art" aria-pressed="${dragMode === 'art'}">Art</button>
        ${d.fg ? `<button type="button" class="chip" data-drag="fg" aria-pressed="${dragMode === 'fg'}">Foreground</button>` : ''}
        <button type="button" class="chip" data-drag="lay" aria-pressed="${dragMode === 'lay'}">Text &amp; pieces</button>
      </div>
      <div id="ccPrev" class="ccdrag"></div>
      <p class="note" id="ccHint"></p>
      <div id="ccLaySel"></div>
      <div class="ccundo"><button type="button" class="btn" data-act="undo" ${hist.length < 2 ? 'disabled' : ''}>↶ Undo</button><button type="button" class="btn" data-act="redo" ${fut.length ? '' : 'disabled'}>↷ Redo</button><button type="button" class="btn" data-act="png">⬇ Download PNG</button><button type="button" class="btn" data-act="big">⤢ View large</button></div>
    </div>
    <form id="ccForm" class="ccform" autocomplete="off">
      <div class="cctop"><button type="button" class="btn" data-act="back">← All custom cards</button><span class="note" id="ccDirty"></span><button type="button" class="btn" data-act="expand">${openSecs.size >= 7 ? 'Collapse all' : 'Expand all'}</button></div>
      <div class="chips cctypes">${TYPES.map(t => `<button type="button" class="chip big" data-type="${esc(t)}" aria-pressed="${d.type === t}">${esc(t)}</button>`).join('')}</div>
      ${sec('info', 'Card info', `
        <div class="ccload"><label>Fill from a real card <span class="note">type its number, e.g. OP05-119</span><input id="ccLoadNum" placeholder="OP05-119" autocapitalize="characters"></label><label class="ck"><input type="checkbox" id="ccLoadArt" checked> Use its art too</label><button type="button" class="btn" data-act="load">Load</button></div>
${folders().length ? `<label>Folder<select data-k="folder"><option value="">Unfiled</option>${folders().map(f => `<option value="${esc(f.id)}"${d.folder === f.id ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>` : ''}
        <label>Name<input data-k="name" value="${esc(d.name)}" maxlength="60" placeholder="${d.type === 'DON!!' ? 'Only shown in your gallery' : 'e.g. Monkey.D.Luffy'}"></label>
        <div class="ccrow"${row('plate')}>${chk('name2', d.name2, 'Name on 2 lines')}${rng('nameScale', num(d.nameScale, 1), 0.5, 1.6, 0.01, 'Name size')}</div>
        <fieldset class="fg"${row('colors')}><legend>Color <span class="note">(pick 1 or 2)</span></legend><div class="chips">${Object.keys(COLORS).map(c => `<button type="button" class="chip col col-${c}" data-color="${c}" aria-pressed="${(d.colors || []).includes(c)}">${c}</button>`).join('')}</div></fieldset>
        <div class="ccrow">
          <label${row('cost')}>Cost<input data-k="cost" type="number" inputmode="numeric" min="0" max="20" value="${esc(d.cost)}"></label>
          <label${row('life')}>Life<input data-k="life" type="number" inputmode="numeric" min="0" max="20" value="${esc(d.life)}"></label>
          <label${row('power')}>Power<input data-k="power" type="number" inputmode="numeric" min="0" step="1000" value="${esc(d.power)}"></label>
          <label${row('counter')}>Counter<select data-k="counter">${opt('', 'None', d.counter)}${opt(1000, '+1000', d.counter)}${opt(2000, '+2000', d.counter)}</select></label>
          <label${row('attribute')}>Attribute<select data-k="attribute">${opt('', 'None', d.attribute)}${ATTRS.map(a => opt(a, a, d.attribute)).join('')}</select></label>
        </div>
        <label${row('traits')}>Type text (traits) <span class="note">e.g. Straw Hat Crew/Supernovas</span><input data-k="traits" value="${esc(d.traits)}" maxlength="90"></label>
        <div class="ccrow">
          <label>Card number<input data-k="number" value="${esc(d.number)}" maxlength="20"></label>
          <label>Rarity<select data-k="rarity">${opt('', 'None', d.rarity)}${RARITIES.map(r => opt(r, r, d.rarity)).join('')}</select></label>
          <label>Block number<input data-k="block" value="${esc(d.block)}" maxlength="3" placeholder="e.g. 3"></label>
        </div>`)}
      ${sec('don', 'DON!! card', `
        <div class="ccrow">${sel('don.color', DON_COLORS.map(c => [c, c[0].toUpperCase() + c.slice(1)]), don.color, 'DON!! color')}${sel('don.word', [['solid', 'Solid'], ['outline', 'Outline'], ['shine', 'Shine'], ['none', 'Hidden']], don.word, 'Word style')}
        <label>Power<select data-k="don.power">${opt('', 'No power', don.power)}${[1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000].map(v => opt('+' + v, '+' + v, don.power)).join('')}</select></label></div>
        <label>Bottom text<input data-k="don.text" value="${esc(don.text)}" maxlength="80" placeholder="optional"></label>
        <p class="note">Use the Ability text section to add an ability box over the art.</p>`, d.type !== 'DON!!')}
      ${sec('text', 'Ability text', `
        <div class="fmtbar"><button type="button" class="kwb" data-fmt="**" title="Bold"><b>B</b></button><button type="button" class="kwb" data-fmt="*" title="Italic"><em>I</em></button><button type="button" class="kwb" data-fmt="__" title="Underline"><u>U</u></button><button type="button" class="kwb" data-fmt="clear" title="Clear formatting">Tx</button><span class="note">Select text, then tap B / I / U. [On Play] = badge, {Trait} = trait, (text) = reminder.</span></div>
        <label>Effect<textarea data-k="effect" rows="5" maxlength="900">${esc(d.effect)}</textarea></label>
        <div class="kwbar" aria-label="Insert keyword">${KEYWORDS.map(k => `<button type="button" class="kwb" data-kw="${esc(k)}">${esc(k)}</button>`).join('')}</div>
        <div class="kwbar" aria-label="Insert symbol">${SYMBOLS.map(s => `<button type="button" class="kwb sym" data-sym="${esc(s)}">${esc(s)}</button>`).join('')}</div>
        <div${row('trigger')}><label>Trigger <span class="note">leave blank for none</span><textarea data-k="trigger" rows="2" maxlength="300">${esc(d.trigger)}</textarea></label>
        <div class="chips"><span class="note">Trigger size:</span><button type="button" class="chip" data-set="trigSize:small" aria-pressed="${d.trigSize !== 'big'}">Small</button><button type="button" class="chip" data-set="trigSize:big" aria-pressed="${d.trigSize === 'big'}">Big</button></div></div>
        <div class="chips"><span class="note">Text box:</span>${[['auto', 'Match style'], ['white', 'White'], ['clear', 'Transparent'], ['dark', 'Dark']].map(([v, l]) => `<button type="button" class="chip" data-set="box:${v}" aria-pressed="${(d.box || 'auto') === v}">${l}</button>`).join('')}</div>
        <div class="ccrow">${chk('outline', d.outline, 'Outline text')}${rng('fsScale', num(d.fsScale, 1), 0.6, 1.6, 0.01, 'Text size')}${rng('boxExtra', num(d.boxExtra, 0), 0, 40, 1, 'Extra box height')}</div>`)}
      ${sec('art', 'Art', `
        <div class="chips">
          <label class="btn"><input type="file" accept="image/*" id="ccFile" class="vh">Upload background</label>
          <label class="btn"><input type="file" accept="image/*" id="ccFgFile" class="vh">Upload foreground</label>
          <button type="button" class="btn" data-art="url" aria-pressed="${artPane === 'url'}">Paste image link</button>
          <button type="button" class="btn" data-art="catalog" aria-pressed="${artPane === 'catalog'}">Use card art</button>
        </div>
        <p class="note">Background fills the card. Foreground is a second layer, like a cut-out character (a see-through PNG), that can sit in front of the frame so it pops out.</p>
        <div id="ccArtPane"></div>
        ${layerControls('art', d.art, 'Background')}${layerControls('fg', d.fg, 'Foreground')}`)}
      ${sec('style', 'Style', `
        <fieldset class="fg"><legend>Frame style</legend><div class="chips">${STYLES.map(([v, l]) => `<button type="button" class="chip" data-set="style:${v}" aria-pressed="${(d.style || 'standard') === v}">${l}</button>`).join('')}</div></fieldset>
        <fieldset class="fg"><legend>Outer border</legend><div class="chips">${BORDERS.map(([v, l]) => `<button type="button" class="chip" data-set="border:${v}" aria-pressed="${(d.border || 'none') === v}">${l}</button>`).join('')}<button type="button" class="chip" data-set="foil:toggle" aria-pressed="${!!d.foil}">✦ Foil shine</button></div></fieldset>
        <div class="ccrow">
          ${sel('nameColor', [['auto', 'Auto'], ['white', 'White'], ['black', 'Black'], ['gold', 'Gold'], ['color', 'Card color']], d.nameColor, 'Name color')}
          ${sel('powColor', [['white', 'White'], ['gold', 'Gold'], ['black', 'Black'], ['color', 'Card color']], d.powColor, 'Power color')}
          ${sel('costStyle', [['gem', 'Gem'], ['flat', 'Flat'], ['ring', 'Ring']], d.costStyle, 'Cost style')}
          ${sel('ctrColor', [['silver', 'Silver'], ['gold', 'Gold'], ['yellow', 'Yellow'], ['color', 'Card color']], d.ctrColor, 'Counter color')}
          ${sel('line', [['gold', 'Gold'], ['silver', 'Silver'], ['none', 'None']], d.line, 'Frame line')}
          ${sel('typeStyle', [['pill', 'Pill'], ['plain', 'Plain'], ['none', 'Hidden']], d.typeStyle, 'Type label')}
        </div>
        ${chk('showRarity', d.showRarity !== false, 'Show rarity')}`)}
      ${sec('layout', 'Layout, extras &amp; frames', `
        <p class="note">Pick <b>Text &amp; pieces</b> above the card, then drag any piece (cost, power, name, text box…) to move it. Scroll or pinch to resize it.</p>
        <div class="chips"><button type="button" class="btn" data-act="layreset">Reset layout</button><button type="button" class="btn" data-act="addtext">+ Add text box</button><label class="btn"><input type="file" accept="image/*" id="ccExFile" class="vh">+ Add image</label></div>
        ${(d.extras || []).map(extraControls).join('')}
        <fieldset class="fg"><legend>Frame image</legend>
          <p class="note">Lay your own frame image over the art. Frames you upload stay private to your account. PNGs with a see-through art window work best. Use layout mode to line the text up with it.</p>
          <div class="ccframes" id="ccFrames"></div>
          ${d.frame ? `<div class="chips"><span class="note">Text on your frame:</span><button type="button" class="chip" data-set="tdark:false" aria-pressed="${!d.tdark}">Light</button><button type="button" class="chip" data-set="tdark:true" aria-pressed="${!!d.tdark}">Dark</button></div>` : ''}
        </fieldset>`)}
      ${sec('credits', 'Credits', `
        <div class="ccrow two"><label>Artist<input data-k="artist" value="${esc(d.artist)}" maxlength="40"></label>${sel('artistPos', [['left', 'Left'], ['right', 'Right']], d.artistPos, 'Artist side')}</div>
        <label>Bottom corner text<input data-k="logo" value="${esc(d.logo)}" maxlength="30" placeholder="e.g. your name or set name"></label>
        <label>Serial number <span class="note">e.g. 001/250, leave blank for none</span><input data-k="serial" value="${esc(d.serial)}" maxlength="16"></label>
        <button type="button" class="btn" data-act="prefcredits">Use these credits on every new card</button>`)}
      ${sec('tpl', 'Templates', `
        <p class="note">A template saves the look (style, colors, layout, extras, credits), not the card's words or art.</p>
        <div class="ccrow two"><label>Template name<input id="ccTplName" maxlength="40" placeholder="e.g. My gold leaders"></label><button type="button" class="btn" data-act="tplsave">Save as template</button></div>
        ${tpls.length ? `<div class="cctpls">${tpls.map(t => `<div class="cctpl"><b>${esc(t.name)}</b><button type="button" class="btn" data-tpl="${esc(t.id)}">Apply</button><button type="button" class="chip" data-tpldef="${esc(t.id)}" aria-pressed="${prefs().template === t.id}">Start new cards with this</button><button type="button" class="btn" data-tpldel="${esc(t.id)}">${armed === 'tpl:' + t.id ? 'Tap again' : 'Delete'}</button></div>`).join('')}</div>` : '<p class="note">No templates yet.</p>'}`)}
      <div class="ccsave"><button type="submit" class="go">Save card</button><button type="button" class="btn" data-act="dup">Duplicate</button><button type="button" class="btn danger" data-act="del">Delete</button><p class="status" id="ccStatus" role="status"></p></div>
    </form></div>`;
  drawPrev(); drawArtPane(); drawFrames(); markDirty(dirty);
}
function drawImportEditor() {
  const d = cur.data;
  $('ccEditor').innerHTML = `<div class="cced">
    <div class="ccprev"><div id="ccPrev" class="zoomable" title="Tap to view large"></div><p class="note" id="ccHint"></p></div>
    <form id="ccForm" class="ccform" autocomplete="off">
      <div class="cctop"><button type="button" class="btn" data-act="back">← All custom cards</button><span class="note" id="ccDirty"></span></div>
      <p class="note">An imported card image. To change the card itself, edit it where you made it, export it again, then use Replace image.</p>
      <label>Name<input data-k="name" value="${esc(d.name)}" maxlength="60"></label>
      ${folders().length ? `<label>Folder<select data-k="folder"><option value="">Unfiled</option>${folders().map(f => `<option value="${esc(f.id)}"${d.folder === f.id ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>` : ''}
      <div class="chips"><label class="btn"><input type="file" accept="image/*" id="ccImpFile" class="vh">Replace image</label><button type="button" class="btn" data-act="dlimg">⬇ Download image</button></div>
      <div class="ccsave"><button type="submit" class="go">Save card</button><button type="button" class="btn danger" data-act="del">Delete</button><p class="status" id="ccStatus" role="status"></p></div>
    </form></div>`;
  drawPrev(); markDirty(dirty);
}
function drawPrev() {
  const p = $('ccPrev'); if (!p) return;
  const d = cur.data;
  p.innerHTML = cardHTML(d, { lay: dragMode === 'lay' });
  if (dragMode === 'lay' && selEl) p.querySelector(selEl.startsWith('x:') ? `[data-ex="${CSS.escape(selEl.slice(2))}"]` : `[data-el="${selEl}"]`)?.classList.add('laysel');
  $('ccHint').textContent = dragMode === 'lay' ? 'Drag a piece to move it. Scroll or pinch to resize it.' : (dragMode === 'fg' ? d.fg : d.art) ? 'Drag to move the art. Scroll or pinch on the card to zoom.' : '';
  drawLaySel();
  for (const [key, cls] of [['art', '.cc-art img'], ['fg', '.cc-fg img']]) {
    const im = p.querySelector(cls), a = d[key];
    if (!im || !a) continue;
    im.addEventListener('load', () => { if (cur && cur.data[key] === a && !a.ar && im.naturalWidth) { a.ar = im.naturalWidth / im.naturalHeight; drawPrev(); } }, { once: true });
    im.addEventListener('error', () => status(a.src === 'url' ? "That link didn't load. Some sites block linking — save the picture and upload it instead." : "The art didn't load."), { once: true });
  }
  const u = ed.querySelector('[data-act=undo]'), r = ed.querySelector('[data-act=redo]');
  if (u) u.disabled = hist.length < 2; if (r) r.disabled = !fut.length;
}
function drawLaySel() {
  const el = $('ccLaySel'); if (!el) return;
  if (dragMode !== 'lay' || !selEl || selEl.startsWith('x:')) { el.innerHTML = ''; return; }
  const o = cur.data.lay?.[selEl] || {};
  el.innerHTML = `<div class="cczoom"><label><span>Selected piece size <output>${num(o.s, 1).toFixed(2)}</output></span><input type="range" min="0.3" max="3" step="0.01" data-lays value="${num(o.s, 1)}"></label><button type="button" class="btn" data-act="layone">Reset</button></div>`;
}
function drawArtPane() {
  const el = $('ccArtPane'); if (!el) return;
  if (artPane === 'url') el.innerHTML = `<div class="chips"><span class="note">Put it on:</span><button type="button" class="chip" data-tgt="art" aria-pressed="${tgt === 'art'}">Background</button><button type="button" class="chip" data-tgt="fg" aria-pressed="${tgt === 'fg'}">Foreground</button></div><div class="ccurl"><input type="url" id="ccUrl" placeholder="https://…"><button type="button" class="btn" data-art="useurl">Use link</button></div><p class="note">Right-click or long-press a picture → Copy image address. If a site blocks it, save the picture and upload it instead.</p>`;
  else if (artPane === 'catalog') el.innerHTML = `<input type="search" id="ccCatQ" placeholder="Search a character, e.g. Nami" aria-label="Search card art"><div class="cccat" id="ccCat"><p class="note">Pick any card's art, then zoom and drag to frame it.</p></div>`;
  else el.innerHTML = '';
}
let tgt = 'art';
function drawFrames() {
  const el = $('ccFrames'); if (!el) return;
  const fp = cur.data.frame?.path;
  el.innerHTML = `<button type="button" class="ccfr none" data-frame="" aria-pressed="${!fp}">Built-in</button>`
    + frames.map(p => `<span class="ccfrw"><button type="button" class="ccfr" data-frame="${esc(p)}" aria-pressed="${fp === p}" aria-label="Your frame">${urls.get(p) ? `<img src="${esc(urls.get(p))}" alt="">` : ''}</button><button type="button" class="ccfrx" data-fdel="${esc(p)}" aria-label="Delete this frame">${armed === 'f:' + p ? '✓' : '×'}</button></span>`).join('')
    + `<label class="ccfr up"><input type="file" accept="image/png,image/webp,image/jpeg" id="ccTplFile" class="vh">+ Upload frame</label>`;
}
const status = t => { const s = $('ccStatus'); if (s) s.textContent = t; };
function markDirty(v = true) { dirty = v; const el = $('ccDirty'); if (el) el.textContent = cur?.isNew && !v ? 'New card' : v ? 'Unsaved changes' : 'Saved'; }
function snap() {
  clearTimeout(snapT);
  snapT = setTimeout(() => {
    if (!cur) return;
    const j = JSON.stringify(cur.data);
    if (hist[hist.length - 1] !== j) { hist.push(j); if (hist.length > 120) hist.shift(); fut = []; }
    const u = ed.querySelector('[data-act=undo]'), r = ed.querySelector('[data-act=redo]');
    if (u) u.disabled = hist.length < 2; if (r) r.disabled = !fut.length;
  }, 350);
}
const change = () => { drawPrev(); markDirty(); status(''); armed = null; snap(); };
const redraw = () => { drawEditor(); markDirty(); snap(); };
function flushSnap() { clearTimeout(snapT); const j = JSON.stringify(cur.data); if (hist[hist.length - 1] !== j) { hist.push(j); fut = []; } }
function undo() { flushSnap(); if (hist.length < 2) return; fut.push(hist.pop()); cur.data = JSON.parse(hist[hist.length - 1]); drawEditor(); markDirty(); }
function redo() { if (!fut.length) return; const j = fut.pop(); hist.push(j); cur.data = JSON.parse(j); drawEditor(); markDirty(); }
const setPath = (o, k, v) => { const [a, b] = k.split('.'); if (b) { o[a] = { ...(o[a] || {}), [b]: v }; } else o[a] = v; };
const exById = id => (cur.data.extras || []).find(x => x.id === id);

const ed = $('ccEditor');
ed.addEventListener('toggle', e => { const s = e.target.closest?.('[data-sec]'); if (s) s.open ? openSecs.add(s.dataset.sec) : openSecs.delete(s.dataset.sec); }, true);
ed.addEventListener('input', e => {
  const t = e.target, k = t.dataset.k;
  if (k) {
    const v = t.type === 'checkbox' ? t.checked : (t.type === 'number' || t.type === 'range') && t.value !== '' ? +t.value : t.value;
    setPath(cur.data, k, v);
    const o = t.closest('label')?.querySelector('output'); if (o) o.textContent = (+v).toFixed(+t.step < 1 ? 2 : 0);
    return change();
  }
  if (t.dataset.lz) { const a = cur.data[t.dataset.lz]; if (a) { a.zoom = +t.value; t.closest('label').querySelector('output').textContent = a.zoom.toFixed(2); } return change(); }
  if ('lays' in t.dataset && selEl) { const o = (cur.data.lay ||= {})[selEl] ||= { x: 0, y: 0, s: 1 }; o.s = +t.value; t.closest('label').querySelector('output').textContent = o.s.toFixed(2); return change(); }
  if (t.dataset.xk) { const [id, f] = t.dataset.xk.split(':'), x = exById(id); if (x) { x[f] = t.type === 'range' ? +t.value : t.value; } return change(); }
  if (t.id === 'ccCatQ') catSearch(t.value);
});
ed.addEventListener('focusin', e => { if (e.target.dataset.k === 'effect' || e.target.dataset.k === 'trigger') lastText = e.target.dataset.k; });
ed.addEventListener('submit', e => { e.preventDefault(); save(); });
ed.addEventListener('keydown', e => {
  const m = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (m && k === 's') { e.preventDefault(); save(); }
  if (m && k === 'z' && !/TEXTAREA|INPUT/.test(e.target.tagName)) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  if (m && k === 'y' && !/TEXTAREA|INPUT/.test(e.target.tagName)) { e.preventDefault(); redo(); }
  if (e.key === 'Enter' && e.target.id === 'ccUrl') { e.preventDefault(); useUrl(); }
  if (e.key === 'Enter' && e.target.id === 'ccLoadNum') { e.preventDefault(); loadOfficial(); }
});
const uploadErr = (err, what) => status(isMissing(err) ? 'Run the one-time setup SQL first (006_custom_cards.sql).' : `Couldn't upload that ${what}: ` + (err.message || err));
ed.addEventListener('change', async e => {
  const t = e.target, f = t.files?.[0]; if (!f) return;
  if (t.id === 'ccFile' || t.id === 'ccFgFile') {
    const key = t.id === 'ccFile' ? 'art' : 'fg';
    status('Uploading picture…');
    try { const { path, ar } = await uploadImage(f, 'art', 2000); cur.data[key] = { src: 'upload', path, ar, x: 0, y: 0, zoom: 1, fit: key === 'fg' ? 'fit' : 'fill', front: key === 'fg' }; artPane = ''; dragMode = key; redraw(); status('Picture added. Drag it on the card to position it.'); }
    catch (err) { uploadErr(err, 'picture'); }
  }
  if (t.id === 'ccImpFile') {
    status('Uploading image…');
    try { const { path, ar } = await uploadImage(f, 'art', 2400); cur.data.image = { src: 'upload', path, ar }; redraw(); status('Image replaced. Press Save card to keep it.'); }
    catch (err) { uploadErr(err, 'image'); }
  }
  if (t.id === 'ccTplFile') {
    status('Uploading frame…');
    try { const { path } = await uploadImage(f, 'frames', 1600, 'image/png'); frames.unshift(path); cur.data.frame = { path }; redraw(); status('Frame added.'); }
    catch (err) { uploadErr(err, 'frame'); }
  }
  if (t.id === 'ccExFile') {
    status('Uploading image…');
    try { const { path, ar } = await uploadImage(f, 'art', 1200); (cur.data.extras ||= []).push({ id: crypto.randomUUID().slice(0, 8), kind: 'img', src: 'upload', path, ar, x: 50, y: 40, w: 30, rot: 0, front: true }); dragMode = 'lay'; redraw(); status('Image added. Drag it into place.'); }
    catch (err) { uploadErr(err, 'image'); }
  }
});
ed.addEventListener('click', async e => {
  if (e.target.closest('#ccPrev.zoomable')) return window.optZoom.open({ items: [{ html: cardHTML(cur.data) }] });
  const b = e.target.closest('button'); if (!b) return;
  const d = cur.data, ds = b.dataset;
  if (ds.type) { d.type = ds.type; if (d.type === 'DON!!') openSecs.add('don'); return redraw(); }
  if (ds.drag) { dragMode = ds.drag; selEl = null; ed.querySelectorAll('[data-drag]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); return drawPrev(); }
  if (ds.color) {
    const c = ds.color, cs = d.colors || [];
    d.colors = cs.includes(c) ? (cs.length > 1 ? cs.filter(x => x !== c) : cs) : [...cs, c].slice(-2);
    ed.querySelectorAll('[data-color]').forEach(x => x.setAttribute('aria-pressed', String(d.colors.includes(x.dataset.color))));
    return change();
  }
  if (ds.set) {
    const [k, v] = ds.set.split(':');
    d[k] = v === 'toggle' ? !d[k] : v === 'true' ? true : v === 'false' ? false : v;
    b.parentElement.querySelectorAll(`[data-set^="${k}:"]`).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.set.split(':')[1] === 'toggle' ? !!d[k] : String(d[k]) === x.dataset.set.split(':')[1])));
    if (k === 'tdark') return change();
    return change();
  }
  if (ds.kw || ds.sym) return insertText(ds.kw ? `[${ds.kw}] ` : ds.sym, !!ds.kw);
  if (ds.fmt) return format(ds.fmt);
  if ('frame' in ds) { d.frame = ds.frame ? { path: ds.frame } : null; return redraw(); }
  if (ds.fdel) return deleteFrame(ds.fdel);
  if (ds.tgt) { tgt = ds.tgt; return drawArtPane(); }
  if (ds.pid) { d[tgt] = { src: 'catalog', pid: +ds.pid, ar: null, x: 0, y: 0, zoom: 1, fit: 'fill', front: tgt === 'fg' }; dragMode = tgt; redraw(); return status('Card art added. Zoom in and drag to frame the part you want.'); }
  if (ds.lk) {
    const [key, f, v] = ds.lk.split(':'), a = d[key]; if (!a) return;
    if (f === 'remove') { d[key] = null; if (dragMode === key) dragMode = 'art'; }
    else if (f === 'center') Object.assign(a, { x: 0, y: 0, zoom: 1 });
    else a[f] = v === 'toggle' ? !a[f] : v;
    return redraw();
  }
  if (ds.xdel) { d.extras = (d.extras || []).filter(x => x.id !== ds.xdel); return redraw(); }
  if (ds.xt) { const [id, f] = ds.xt.split(':'), x = exById(id); if (x) x[f] = f === 'outline' ? !x.outline : x[f] === false; b.setAttribute('aria-pressed', String(f === 'outline' ? !!x.outline : x[f] !== false)); return change(); }
  if (ds.tpl) { const t = templates().find(x => x.id === ds.tpl); if (t) { Object.assign(d, structuredClone(t.data)); redraw(); status(`Applied "${t.name}".`); } return; }
  if (ds.tpldef) { const p = prefs(); p.template = p.template === ds.tpldef ? null : ds.tpldef; savePrefs(p); return drawEditor(); }
  if (ds.tpldel) {
    if (armed !== 'tpl:' + ds.tpldel) { armed = 'tpl:' + ds.tpldel; return drawEditor(); }
    await sb().from('custom_cards').delete().eq('id', ds.tpldel); list = list.filter(x => x.id !== ds.tpldel); armed = null; return drawEditor();
  }
  const art = ds.art;
  if (art === 'url' || art === 'catalog') { artPane = artPane === art ? '' : art; ed.querySelectorAll('[data-art=url],[data-art=catalog]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.art === artPane))); drawArtPane(); (artPane === 'url' ? $('ccUrl') : $('ccCatQ'))?.focus(); return; }
  if (art === 'useurl') return useUrl();
  const act = ds.act;
  if (act === 'undo') return undo();
  if (act === 'redo') return redo();
  if (act === 'png') return downloadPng();
  if (act === 'dlimg') return downloadImported();
  if (act === 'big') return window.optZoom.open({ items: [{ html: cardHTML(cur.data) }] });
  if (act === 'load') return loadOfficial();
  if (act === 'expand') { const all = ['info', 'don', 'text', 'art', 'style', 'layout', 'credits', 'tpl']; if (openSecs.size >= 7) openSecs.clear(); else all.forEach(x => openSecs.add(x)); return drawEditor(); }
  if (act === 'layreset') { d.lay = {}; selEl = null; return change(); }
  if (act === 'layone' && selEl) { delete d.lay[selEl]; return change(); }
  if (act === 'addtext') { (d.extras ||= []).push({ id: crypto.randomUUID().slice(0, 8), kind: 'text', text: 'New text', x: 50, y: 45, size: 6, color: '#ffffff', font: 'Outfit', outline: true, rot: 0, front: true }); dragMode = 'lay'; return redraw(); }
  if (act === 'prefcredits') { savePrefs({ ...prefs(), artist: d.artist || '', logo: d.logo || '' }); return status('New cards will start with these credits.'); }
  if (act === 'tplsave') return saveTemplate();
  if (act === 'back') {
    if (dirty && armed !== 'back') { armed = 'back'; b.textContent = 'Discard changes?'; return status('You have unsaved changes. Tap again to leave without saving, or press Save card.'); }
    return closeEditor();
  }
  if (act === 'dup') {
    cur = { id: crypto.randomUUID(), data: { ...structuredClone(d), name: (d.name || 'Untitled') + ' (copy)' }, isNew: true };
    hist = [JSON.stringify(cur.data)]; fut = [];
    drawEditor(); markDirty(); return status('Copy made. Save it to keep it.');
  }
  if (act === 'del') {
    if (armed !== 'del') { armed = 'del'; b.textContent = 'Tap again to delete'; return; }
    return remove();
  }
});
function insertText(ins, spaced) {
  const ta = ed.querySelector(`[data-k="${lastText}"]`) || ed.querySelector('[data-k="effect"]');
  if (!ta) return;
  const s = ta.selectionStart ?? ta.value.length, pre = spaced && s && !/\s$/.test(ta.value.slice(0, s)) ? ' ' : '';
  ta.value = ta.value.slice(0, s) + pre + ins + ta.value.slice(ta.selectionEnd ?? s);
  ta.focus(); ta.selectionStart = ta.selectionEnd = s + pre.length + ins.length;
  cur.data[ta.dataset.k] = ta.value; change();
}
function format(m) {
  const ta = ed.querySelector(`[data-k="${lastText}"]`) || ed.querySelector('[data-k="effect"]');
  if (!ta) return;
  const a = ta.selectionStart, z = ta.selectionEnd, v = ta.value;
  if (m === 'clear') { const part = v.slice(a, z).replace(/\*\*|__|\*/g, ''); ta.value = v.slice(0, a) + part + v.slice(z); ta.selectionStart = a; ta.selectionEnd = a + part.length; }
  else { const part = v.slice(a, z) || 'text'; ta.value = v.slice(0, a) + m + part + m + v.slice(z); ta.selectionStart = a + m.length; ta.selectionEnd = a + m.length + part.length; }
  ta.focus(); cur.data[ta.dataset.k] = ta.value; change();
}
function useUrl() {
  const v = ($('ccUrl')?.value || '').trim();
  if (!/^https:\/\/\S+$/i.test(v)) return status('Paste a full image link that starts with https://');
  cur.data[tgt] = { src: 'url', url: v, ar: null, x: 0, y: 0, zoom: 1, fit: tgt === 'fg' ? 'fit' : 'fill', front: tgt === 'fg' }; artPane = ''; dragMode = tgt; redraw();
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
    el.innerHTML = `<div class="chips" style="grid-column:1/-1"><span class="note">Put it on:</span><button type="button" class="chip" data-tgt="art" aria-pressed="${tgt === 'art'}">Background</button><button type="button" class="chip" data-tgt="fg" aria-pressed="${tgt === 'fg'}">Foreground</button></div>`
      + ((data || []).map(c => `<button type="button" data-pid="${esc(c.product_id)}" title="${esc(c.base_name)} · ${esc(c.number)} ${esc(c.version)}"><img src="${esc(O().img(c.product_id, 'sm'))}" alt="" loading="lazy"><span>${esc(c.number || '')}</span></button>`).join('') || '<p class="note">No cards found with that name.</p>');
  }, 250);
}
ed.addEventListener('click', e => { const b = e.target.closest('#ccCat [data-tgt]'); if (b) { tgt = b.dataset.tgt; b.parentElement.querySelectorAll('[data-tgt]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); } }, true);

// fill from the catalog by card number
async function loadOfficial() {
  const raw = ($('ccLoadNum')?.value || '').toUpperCase().replace(/\s/g, '');
  const n = raw.replace(/^([A-Z]+)(\d{2})-?(\d{1,3})$/, (m, a, b, c) => `${a}${b}-${c.padStart(3, '0')}`);
  if (!/\d/.test(n)) return status('Type a card number like OP05-119.');
  status('Looking it up…');
  const { data, error } = await sb().from('catalog').select('product_id,base_name,number,version,rarity,color,card_type,cost,power,counter,life,attribute,subtypes,description').eq('number', n).limit(30);
  if (error) return status("Couldn't look that up: " + error.message);
  const rows = data || [];
  const c = rows.find(r => r.version === 'Standard') || rows[0];
  if (!c) return status(`No card found with number ${n}.`);
  const d = cur.data, split = s => String(s || '').split(';').map(x => x.trim()).filter(Boolean);
  d.type = c.card_type === 'Leader' || c.card_type === 'Event' || c.card_type === 'Stage' ? c.card_type : /don/i.test(c.card_type || '') || c.number === 'DON!!' ? 'DON!!' : 'Character';
  d.name = c.base_name || d.name;
  const cols = split(c.color).filter(x => COLORS[x]); if (cols.length) d.colors = cols.slice(0, 2);
  if (c.cost != null) d.cost = c.cost; if (c.power != null) d.power = c.power; if (c.life != null) d.life = c.life;
  d.counter = c.counter ? c.counter : '';
  const at = split(c.attribute).find(x => ATTRS.includes(x)); d.attribute = at || '';
  d.traits = split(c.subtypes).join('/');
  const desc = String(c.description || ''), ti = desc.search(/\[Trigger\]/i);
  d.effect = (ti >= 0 ? desc.slice(0, ti) : desc).trim();
  d.trigger = ti >= 0 ? desc.slice(ti).replace(/^\[Trigger\]\s*/i, '').trim() : '';
  d.number = c.number; if (c.rarity && RARITIES.includes(c.rarity)) d.rarity = c.rarity;
  if ($('ccLoadArt')?.checked) { d.art = { src: 'catalog', pid: c.product_id, ar: null, x: 0, y: 0, zoom: 1, fit: 'fill' }; dragMode = 'art'; }
  redraw(); status(`Loaded ${c.base_name} (${c.number}).`);
}

// drag / wheel / pinch: move the art, the foreground, or any piece in layout mode
const pts = new Map(); let drag = null;
ed.addEventListener('pointerdown', e => {
  const p = e.target.closest('#ccPrev'); if (!p || !cur) return;
  const d = cur.data, r = p.querySelector('.cc').getBoundingClientRect();
  let target = null;
  if (dragMode === 'lay') {
    const el = e.target.closest('[data-ex],[data-el]');
    if (!el) { selEl = null; drawPrev(); return; }
    target = el.dataset.ex ? 'x:' + el.dataset.ex : el.dataset.el;
    if (selEl !== target) { selEl = target; p.querySelectorAll('.laysel').forEach(x => x.classList.remove('laysel')); el.classList.add('laysel'); drawLaySel(); }
  } else if (!d[dragMode]) return;
  e.preventDefault(); p.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const start = dragMode === 'lay' ? (target.startsWith('x:') ? { ...exById(target.slice(2)) } : { x: 0, y: 0, s: 1, ...(d.lay?.[target] || {}) }) : { ...d[dragMode] };
  drag = { target, start, pts: new Map([...pts].map(([k, v]) => [k, { ...v }])), r };
});
ed.addEventListener('pointermove', e => {
  if (!drag || !pts.has(e.pointerId)) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const d = cur.data, ids = [...pts.keys()].filter(k => drag.pts.has(k)), st = drag.start, r = drag.r;
  const pinch = ids.length >= 2 ? Math.hypot(pts.get(ids[0]).x - pts.get(ids[1]).x, pts.get(ids[0]).y - pts.get(ids[1]).y) / (Math.hypot(drag.pts.get(ids[0]).x - drag.pts.get(ids[1]).x, drag.pts.get(ids[0]).y - drag.pts.get(ids[1]).y) || 1) : null;
  const s0 = drag.pts.get(e.pointerId), dx = (e.clientX - s0.x) / r.width * 100, dy = (e.clientY - s0.y) / r.height * 100, dyw = (e.clientY - s0.y) / r.width * 100;
  if (dragMode === 'lay') {
    if (drag.target.startsWith('x:')) {
      const x = exById(drag.target.slice(2)); if (!x) return;
      if (pinch) { if (x.kind === 'img') x.w = Math.min(120, Math.max(3, num(st.w, 30) * pinch)); else x.size = Math.min(24, Math.max(1.5, num(st.size, 6) * pinch)); }
      else { x.x = Math.min(110, Math.max(-10, num(st.x, 50) + dx)); x.y = Math.min(110, Math.max(-10, num(st.y, 50) + dy)); }
    } else {
      const o = (d.lay ||= {})[drag.target] = { ...st };
      if (pinch) o.s = Math.min(3, Math.max(0.3, num(st.s, 1) * pinch));
      else { o.x = num(st.x, 0) + dx; o.y = num(st.y, 0) + dyw; }
    }
  } else {
    const a = d[dragMode];
    if (pinch) a.zoom = Math.min(4, Math.max(0.3, num(st.zoom, 1) * pinch));
    else { a.x = Math.min(150, Math.max(-150, num(st.x, 0) + dx)); a.y = Math.min(150, Math.max(-150, num(st.y, 0) + dy)); }
  }
  liveUpdate();
});
const endDrag = e => { if (!pts.delete(e.pointerId) || !drag) return; drag = null; pts.clear(); change(); syncSliders(); };
ed.addEventListener('pointerup', endDrag); ed.addEventListener('pointercancel', endDrag);
ed.addEventListener('wheel', e => {
  if (!e.target.closest('#ccPrev') || !cur) return;
  const d = cur.data, f = Math.exp(-e.deltaY / 500);
  if (dragMode === 'lay') {
    if (!selEl) return;
    e.preventDefault();
    if (selEl.startsWith('x:')) { const x = exById(selEl.slice(2)); if (!x) return; if (x.kind === 'img') x.w = Math.min(120, Math.max(3, num(x.w, 30) * f)); else x.size = Math.min(24, Math.max(1.5, num(x.size, 6) * f)); }
    else { const o = (d.lay ||= {})[selEl] ||= { x: 0, y: 0, s: 1 }; o.s = Math.min(3, Math.max(0.3, num(o.s, 1) * f)); }
  } else {
    const a = d[dragMode]; if (!a) return;
    e.preventDefault(); a.zoom = Math.min(4, Math.max(0.3, num(a.zoom, 1) * f));
  }
  liveUpdate(); markDirty(); snap(); clearTimeout(wheelT); wheelT = setTimeout(syncSliders, 200);
}, { passive: false });
let wheelT = 0;
function liveUpdate() { // re-render only the card, keep the selection highlight
  const p = $('ccPrev'); if (!p) return;
  p.innerHTML = cardHTML(cur.data, { lay: dragMode === 'lay' });
  if (dragMode === 'lay' && selEl) p.querySelector(selEl.startsWith('x:') ? `[data-ex="${CSS.escape(selEl.slice(2))}"]` : `[data-el="${selEl}"]`)?.classList.add('laysel');
}
function syncSliders() {
  for (const key of ['art', 'fg']) { const s = ed.querySelector(`[data-lz="${key}"]`), a = cur?.data[key]; if (s && a) { s.value = a.zoom; s.closest('label').querySelector('output').textContent = num(a.zoom, 1).toFixed(2); } }
  drawLaySel();
  for (const x of cur?.data.extras || []) for (const f of ['w', 'size']) { const s = ed.querySelector(`[data-xk="${CSS.escape(x.id)}:${f}"]`); if (s) s.value = num(x[f], f === 'w' ? 30 : 6); }
}

// ---------- PNG download ----------
let h2i = null;
function loadH2I() {
  return h2i ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js'; s.onload = () => res(window.htmlToImage); s.onerror = () => { h2i = null; rej(new Error('could not load the image tool')); }; document.head.appendChild(s); });
}
async function downloadPng(data = cur.data) {
  const status = t => { if ($('ccStatus')) $('ccStatus').textContent = t; else impStatus(t); };
  status('Making the image…');
  const box = document.createElement('div');
  box.className = 'ccexport';
  box.innerHTML = cardHTML(data);
  document.body.appendChild(box);
  try {
    const lib = await loadH2I();
    await Promise.all([...box.querySelectorAll('img')].map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; })));
    await document.fonts?.ready;
    const url = await lib.toPng(box.querySelector('.cc'), { pixelRatio: 2, style: { boxShadow: 'none' } });
    const a = document.createElement('a');
    a.href = url; a.download = `${(data.name || 'custom-card').replace(/[^\w\- ]+/g, '').trim() || 'custom-card'}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    status('Downloaded.');
  } catch (err) {
    status("Couldn't make the image" + (data.art?.src === 'catalog' || data.fg?.src === 'catalog' || data.art?.src === 'url' ? ' — card art and linked pictures from other sites can block this. Uploaded pictures always work.' : ': ' + (err.message || err)));
  } finally { box.remove(); }
}

async function downloadImported(data = cur.data) {
  const say = t => ($('ccStatus') ? status(t) : impStatus(t));
  const src = artSrc(data.image); if (!src) return say('No image to download.');
  try {
    const blob = await (await fetch(src)).blob();
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `${(data.name || 'custom-card').replace(/[^\w\- ]+/g, '').trim() || 'custom-card'}.${/png/.test(blob.type) ? 'png' : 'jpg'}`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch { window.open(src, '_blank', 'noopener'); }
}

// ---------- importing finished card images ----------
const impStatus = t => { const s = $('ccImpStatus'); if (s) s.textContent = t; };
async function importFiles(files) {
  const imgs = [...files].filter(f => /^image\//.test(f.type));
  if (!imgs.length) return impStatus('Those files aren’t images. Export the card as a PNG or JPG first.');
  if (setupNeeded) return impStatus('Run the one-time setup SQL first (006_custom_cards.sql).');
  if (!started) await start();
  let ok = 0;
  for (const [i, f] of imgs.entries()) {
    impStatus(`Importing ${i + 1} of ${imgs.length}…`);
    try {
      const { path, ar } = await uploadImage(f, 'art', 2400);
      const name = (f.name || 'Imported card').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 60).replace(/^image$/i, 'Pasted card') || 'Imported card';
      const row = { id: crypto.randomUUID(), name, card_type: IMPORTED, data: { type: IMPORTED, name, image: { src: 'upload', path, ar }, folder: validFolder(folderF) ? folderF : '' }, updated_at: new Date().toISOString() };
      const { error } = await sb().from('custom_cards').upsert(row);
      if (error) throw error;
      list.unshift(row); ok++;
    } catch (err) { impStatus(isMissing(err) ? 'Run the one-time setup SQL first (006_custom_cards.sql).' : `Couldn't import ${f.name || 'an image'}: ${err.message || err}`); drawGallery(); return; }
  }
  if (!cur) drawGallery();
  impStatus(`Imported ${ok} card${ok === 1 ? '' : 's'} ✓`);
}
$('ccImport').addEventListener('change', e => { importFiles(e.target.files); e.target.value = ''; });
const gal = $('ccGallery');
gal.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); gal.classList.add('ccdrop'); } });
gal.addEventListener('dragleave', e => { if (!gal.contains(e.relatedTarget)) gal.classList.remove('ccdrop'); });
gal.addEventListener('drop', e => { e.preventDefault(); gal.classList.remove('ccdrop'); if (e.dataTransfer?.files?.length) importFiles(e.dataTransfer.files); });
document.addEventListener('paste', e => {
  if ($('custom').hidden || cur || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  const files = [...(e.clipboardData?.files || [])].filter(f => /^image\//.test(f.type));
  if (files.length) { e.preventDefault(); importFiles(files); }
});
// card maker link (per device)
const makerUrl = () => { const u = prefs().maker; return /^https:\/\//i.test(u || '') ? u : 'https://oppp.online/create-card/leader'; };
$('ccMaker').href = makerUrl();
$('ccMakerEdit').addEventListener('click', () => {
  const p = $('ccMakerEdit').parentElement;
  if (p.querySelector('.ccmakerform')) return;
  p.insertAdjacentHTML('beforeend', `<span class="ccmakerform"><input type="url" id="ccMakerUrl" value="${esc(makerUrl())}" aria-label="Card maker link"><button type="button" class="btn" id="ccMakerSave">Save</button></span>`);
  $('ccMakerUrl').focus();
  $('ccMakerSave').addEventListener('click', () => {
    const v = $('ccMakerUrl').value.trim();
    if (!/^https:\/\/\S+$/i.test(v)) return impStatus('Use a full link that starts with https://');
    savePrefs({ ...prefs(), maker: v }); $('ccMaker').href = v; p.querySelector('.ccmakerform').remove(); impStatus('Card maker link saved on this device.');
  });
});

// ---------- save / delete / templates ----------
async function save() {
  flushSnap();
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
async function saveTemplate() {
  const name = ($('ccTplName')?.value || '').trim();
  if (!name) return status('Give the template a name first.');
  const data = Object.fromEntries(STYLE_KEYS.filter(k => k in cur.data).map(k => [k, structuredClone(cur.data[k])]));
  const old = templates().find(t => t.name.toLowerCase() === name.toLowerCase());
  const row = { id: old?.id || crypto.randomUUID(), name, card_type: 'Template', data, updated_at: new Date().toISOString() };
  const { error } = await sb().from('custom_cards').upsert(row);
  if (error) return status("Couldn't save the template: " + error.message);
  list = list.filter(x => x.id !== row.id); list.unshift(row);
  drawEditor(); status(`Template "${name}" ${old ? 'updated' : 'saved'}.`);
}
async function remove() {
  const id = cur.id, row = list.find(x => x.id === id);
  if (row) {
    const { error } = await sb().from('custom_cards').delete().eq('id', id);
    if (error) return status("Couldn't delete: " + error.message);
    list = list.filter(x => x.id !== id);
  }
  const mine = new Set([...pathsOf(cur.data), ...pathsOf(row?.data)].filter(p => p && p.startsWith('art/')));
  const used = new Set(list.flatMap(x => pathsOf(x.data)));
  const gone = [...mine].filter(p => !used.has(p));
  if (gone.length) sb().storage.from(BUCKET).remove(gone);
  closeEditor();
}
async function deleteFrame(p) {
  if (armed !== 'f:' + p) { armed = 'f:' + p; drawFrames(); return status('Tap ✓ to delete this frame' + (list.some(x => x.data?.frame?.path === p) ? '. Cards using it go back to the built-in frame.' : '.')); }
  const { error } = await sb().storage.from(BUCKET).remove([p]);
  if (error) return status("Couldn't delete the frame: " + error.message);
  frames = frames.filter(x => x !== p); armed = null;
  for (const x of list.filter(x => x.data?.frame?.path === p)) { x.data.frame = null; await sb().from('custom_cards').update({ data: x.data }).eq('id', x.id); }
  if (cur.data.frame?.path === p) cur.data.frame = null;
  drawEditor(); status('Frame deleted.');
}

window.addEventListener('opt:page', e => { if (e.detail === 'custom') start(); });
window.addEventListener('beforeunload', e => { if (dirty && cur) { e.preventDefault(); e.returnValue = ''; } });
}
