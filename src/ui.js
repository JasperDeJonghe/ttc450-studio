// Kleine DOM-hulpjes, velden en tooltips.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const fmt = (n, d = 1) => (Number.isFinite(+n) ? (+n).toLocaleString('nl-BE', { maximumFractionDigits: d }) : '–');

export function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h) return `${h} u ${String(m).padStart(2, '0')} min`;
  if (m) return `${m} min ${String(s).padStart(2, '0')} s`;
  return `${s} s`;
}

export function getPath(o, p) { return p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
export function setPath(o, p, v) {
  const ks = p.split('.'); const last = ks.pop();
  const t = ks.reduce((a, k) => (a[k] ??= {}), o);
  t[last] = v;
}

/** innerHTML vervangen en focus/cursor op het actieve veld behouden. */
export function setHTML(el, html) {
  const a = document.activeElement;
  let key = null, ss = null, se = null;
  if (a && el.contains(a) && a.dataset && a.dataset.f) {
    key = a.dataset.f;
    try { ss = a.selectionStart; se = a.selectionEnd; } catch { /* number inputs */ }
  }
  const scroll = el.scrollTop;
  el.innerHTML = html;
  el.scrollTop = scroll;
  if (key) {
    const n = el.querySelector(`[data-f="${CSS.escape(key)}"]`);
    if (n) { n.focus(); try { if (ss != null) n.setSelectionRange(ss, se); } catch { /* */ } }
  }
}

/** Een invoerveld met label. tip = uitleg die verschijnt bij hover. */
export function field({ label, f, value, type = 'number', step = 'any', min, max, unit, tip, options, disabled, wide, rows }) {
  const lab = `<span class="lab"${tip ? ` data-tip="${esc(tip)}"` : ''}>${esc(label)}${tip ? '<i class="q">?</i>' : ''}</span>`;
  let input;
  if (options) {
    input = `<select data-f="${f}"${disabled ? ' disabled' : ''}>${options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  } else if (type === 'checkbox') {
    return `<label class="check"><input type="checkbox" data-f="${f}"${value ? ' checked' : ''}${disabled ? ' disabled' : ''}> ${lab}</label>`;
  } else if (type === 'textarea') {
    input = `<textarea data-f="${f}" rows="${rows || 2}"${disabled ? ' disabled' : ''}>${esc(value)}</textarea>`;
  } else {
    const v = type === 'number' && Number.isFinite(+value) ? +(+value).toFixed(4) : value;
    input = `<input type="${type}" data-f="${f}" value="${esc(v)}"${type === 'number' ? ` step="${step}"` : ''}${min != null ? ` min="${min}"` : ''}${max != null ? ` max="${max}"` : ''}${disabled ? ' disabled' : ''}>`;
  }
  return `<label class="field${wide ? ' wide' : ''}">${lab}<span class="inp">${input}${unit ? `<span class="unit">${esc(unit)}</span>` : ''}</span></label>`;
}

/** Leest een veld uit en zet het op het object. Geeft true als er iets veranderde. */
export function readField(input, target) {
  const f = input.dataset.f;
  let v;
  if (input.type === 'checkbox') v = input.checked;
  else if (input.type === 'number') { v = parseFloat(input.value); if (!Number.isFinite(v)) return false; }
  else v = input.value;
  if (getPath(target, f) === v) return false;
  setPath(target, f, v);
  return true;
}

// ---------- tooltips
let tipEl;
export function initTooltips() {
  tipEl = document.createElement('div');
  tipEl.className = 'tooltip';
  document.body.appendChild(tipEl);
  let cur = null;
  document.addEventListener('mouseover', (e) => {
    const t = e.target.closest('[data-tip]');
    if (t === cur) return;
    cur = t;
    if (!t) { tipEl.classList.remove('show'); return; }
    tipEl.textContent = t.dataset.tip;
    const r = t.getBoundingClientRect();
    tipEl.classList.add('show');
    const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
    let x = r.left, y = r.bottom + 6;
    if (x + tw > innerWidth - 8) x = innerWidth - tw - 8;
    if (y + th > innerHeight - 8) y = r.top - th - 6;
    tipEl.style.left = Math.max(8, x) + 'px';
    tipEl.style.top = y + 'px';
  });
}

// ---------- meldingen
let toastEl, toastTimer;
export function toast(msg, kind = '') {
  if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; document.body.appendChild(toastEl); }
  toastEl.textContent = msg;
  toastEl.className = 'toast show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), kind === 'long' ? 7000 : 3500);
}

export function pickFile(accept, asBuffer = false) {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept;
    i.onchange = async () => {
      const file = i.files[0];
      if (!file) return resolve(null);
      resolve({ name: file.name, data: asBuffer ? await file.arrayBuffer() : await file.text() });
    };
    i.click();
  });
}
