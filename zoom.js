// Big card view: shows a card large in the middle of the screen over a dimmed page.
// window.optZoom.open({ items: [{ src } | { html }], index, actions: i => [{ label, run, primary }] })
{
const dlg = document.createElement('dialog');
dlg.id = 'zoomDlg';
dlg.className = 'zoom';
dlg.setAttribute('aria-label', 'Card, enlarged');
dlg.innerHTML = `<button type="button" class="zx" data-z="close" aria-label="Close">×</button>
  <button type="button" class="zn zp" data-z="prev" aria-label="Previous card">‹</button>
  <div class="zstage"><div class="zcard" id="zCard"></div><div class="zacts" id="zActs"></div></div>
  <button type="button" class="zn zf" data-z="next" aria-label="Next card">›</button>`;
document.body.appendChild(dlg);
let st = null;
function draw() {
  const it = st.items[st.index];
  const c = document.getElementById('zCard');
  c.className = 'zcard' + (it.html ? ' html' : '');
  c.innerHTML = it.html || `<img src="${it.src.replace(/"/g, '&quot;')}" alt="${(it.alt || '').replace(/[<>"]/g, '')}">`;
  const many = st.items.length > 1;
  dlg.querySelector('.zp').hidden = !many; dlg.querySelector('.zf').hidden = !many;
  const acts = st.actions ? st.actions(st.index) : [];
  document.getElementById('zActs').innerHTML = (many ? `<span class="zcount">${st.index + 1} / ${st.items.length}</span>` : '')
    + acts.map((a, i) => `<button type="button" class="${a.primary ? 'go' : 'btn'}" data-za="${i}">${a.label}</button>`).join('');
  st.cur = acts;
}
function step(d) { if (!st || st.items.length < 2) return; st.index = (st.index + d + st.items.length) % st.items.length; draw(); }
dlg.addEventListener('click', e => {
  const z = e.target.closest('[data-z]')?.dataset.z;
  if (z === 'close') return dlg.close();
  if (z === 'prev') return step(-1);
  if (z === 'next') return step(1);
  const a = e.target.closest('[data-za]');
  if (a) { const act = st.cur[+a.dataset.za]; if (act) { if (act.close !== false) dlg.close(); act.run(st.index); } return; }
  if (!e.target.closest('.zcard,.zacts')) dlg.close(); // tap the dimmed area to close
});
dlg.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); } if (e.key === 'ArrowRight') { e.preventDefault(); step(1); } });
let sx = null; // swipe between cards
dlg.addEventListener('touchstart', e => { sx = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
dlg.addEventListener('touchend', e => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); sx = null; });
dlg.addEventListener('close', () => { document.getElementById('zCard').innerHTML = ''; st = null; });
window.optZoom = {
  open(o) { st = { items: o.items, index: o.index || 0, actions: o.actions }; draw(); if (!dlg.open) dlg.showModal(); dlg.querySelector('.zx').focus(); },
  close() { if (dlg.open) dlg.close(); },
};

// Tap a card picture in a binder (card details / grid) or on the Browse detail to enlarge it.
document.addEventListener('click', e => {
  const im = e.target.closest('#dlgBody .sleeve img, #view .pk:not(.selecting) .sleeve img, #brDlgBody .bdimg');
  if (!im || !im.src) return;
  e.preventDefault(); e.stopPropagation();
  window.optZoom.open({ items: [{ src: im.src, alt: im.alt }] });
}, true);
}
