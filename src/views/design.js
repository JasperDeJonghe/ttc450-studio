// Paneel "Ontwerp": tekengereedschap, werkstuk, vormenlijst en eigenschappen.
import { store, commit, setSel, shapeById, emit, uid } from '../state.js';
import { DRAW_TOOLS } from '../editor2d.js';
import { MATERIALS } from '../materials.js';
import { worldBox, shapeSize, setShapeSize, setShapePos, rotateShape, cloneShape, splitShape, touch, FONT_NAMES, addUserFont, TYPE_NAMES } from '../shapes.js';
import { unionBox } from '../geometry.js';
import { importSVG } from '../svgImport.js';
import { OP_TYPES } from '../cam.js';
import { esc, fmt, field, setHTML, readField, toast, pickFile } from '../ui.js';

export function createOp(type, ids) {
  const P = store.project, st = P.stock;
  const vbit = P.tools.find((t) => t.type === 'vbit');
  const flat = P.tools.find((t) => t.type === 'flat' && Math.abs(t.d - 3.175) < 0.01) || P.tools.find((t) => t.type === 'flat') || P.tools[0];
  const n = P.operations.filter((o) => o.type === type).length;
  const op = {
    id: uid('op'), name: `${OP_TYPES[type].name}${n ? ' ' + (n + 1) : ''}`, type, enabled: true,
    shapeIds: [...ids],
    toolId: (type === 'engrave' ? vbit || flat : flat).id,
    depth: type === 'engrave' ? 0.6 : type === 'pocket' ? 3 : +(st.t + 0.2).toFixed(2),
    side: 'outside', auto: true, direction: 'conventional', ramp: true,
    tabs: { enabled: type === 'profile', count: 4, width: 6, height: 1.5 },
    peck: 2, stepover: 0.4,
  };
  // Uitzagen hoort als laatste: nieuwe graveer/uitkamer/boor-bewerkingen komen ervoor
  const cutIdx = P.operations.findIndex((o) => o.type === 'profile' && o.side !== 'inside' && o.side !== 'on');
  if (type !== 'profile' && cutIdx >= 0) P.operations.splice(cutIdx, 0, op);
  else P.operations.push(op);
  store.activeOp = op.id;
  commit();
  return op;
}

export async function doImport() {
  const f = await pickFile('.svg,image/svg+xml');
  if (!f) return;
  try {
    const { shape, info } = importSVG(f.data, f.name);
    const st = store.project.stock;
    let msg = `“${shape.name}” geïmporteerd: ${fmt(info.w)} × ${fmt(info.h)} mm, ${info.count} lijnen.`;
    const fit = Math.min((st.w * 0.9) / Math.max(info.w, 0.01), (st.h * 0.9) / Math.max(info.h, 0.01));
    if (fit < 1) { shape.sx = shape.sy = fit; msg += ` Verkleind tot ${Math.round(fit * 100)} % zodat het op je werkstuk past.`; }
    store.project.shapes.push(shape);
    const b = worldBox(shape);
    setShapePos(shape, (st.w - b.w) / 2, (st.h - b.h) / 2);
    if (info.hasText) msg += ' Let op: tekst-elementen worden niet meegenomen; zet tekst eerst om naar paden.';
    setSel([shape.id]);
    commit();
    toast(msg, 'long');
  } catch (e) {
    toast(e.message, 'long');
  }
}

export function deleteSelected() {
  const P = store.project;
  if (!store.sel.size) return;
  P.shapes = P.shapes.filter((s) => !store.sel.has(s.id));
  for (const op of P.operations) op.shapeIds = op.shapeIds.filter((id) => !store.sel.has(id));
  setSel([]);
  commit();
}

export function duplicateSelected() {
  const P = store.project;
  const copies = [...store.sel].map(shapeById).filter(Boolean).map((s) => { const c = cloneShape(s); c.tx += 5; c.ty -= 5; return c; });
  P.shapes.push(...copies);
  setSel(copies.map((c) => c.id));
  commit();
}

export function nudge(dx, dy) {
  for (const s of [...store.sel].map(shapeById).filter(Boolean)) { s.tx += dx; s.ty += dy; }
  commit();
}

// ---------------- linkerpaneel
export function renderDesignLeft(el) {
  const P = store.project, st = P.stock;
  const opsFor = (id) => P.operations.filter((o) => o.shapeIds.includes(id)).map((o) => o.name);
  setHTML(el, `
    <section>
      <h3>Tekenen</h3>
      <ul class="toollist">
        ${Object.entries(DRAW_TOOLS).map(([k, t]) => `<li><button data-act="tool" data-v="${k}" class="${store.tool === k ? 'on' : ''}">${t.name}<kbd>${t.key}</kbd></button></li>`).join('')}
      </ul>
      <div class="stack">
        <button class="btn" data-act="import">SVG importeren…</button>
        <button class="link" data-act="font" data-tip="Laad een .ttf-, .otf- of .woff-bestand voor tekstvormen.">Eigen lettertype laden</button>
      </div>
    </section>
    <section>
      <h3 data-tip="Het stuk hout of plaat dat je op de machine vastklemt. Alle maten van je ontwerp gaan uit van dit werkstuk.">Werkstuk</h3>
      ${field({ label: 'Materiaal', f: 'stock.material', value: st.material, options: Object.entries(MATERIALS).map(([k, m]) => [k, m.name]), tip: 'Bepaalt de aanbevolen voeding, toerental en diepte per laag.' })}
      <div class="grid3">
        ${field({ label: 'Breedte', f: 'stock.w', value: st.w, unit: 'mm', min: 1 })}
        ${field({ label: 'Lengte', f: 'stock.h', value: st.h, unit: 'mm', min: 1 })}
        ${field({ label: 'Dikte', f: 'stock.t', value: st.t, unit: 'mm', min: 0.1, tip: 'Meet de dikte met een schuifmaat. Belangrijk om niet te diep of te ondiep te frezen.' })}
      </div>
      ${field({ label: 'Nulpunt X/Y', f: 'stock.originXY', value: st.originXY, options: [['lower-left', 'Linksonder'], ['center', 'Midden']], tip: 'Het punt waar je de frees naartoe beweegt en X/Y op 0 zet voor je begint. Linksonder is het makkelijkst terug te vinden en wordt aangeraden.' })}
      ${field({ label: 'Nulpunt Z', f: 'stock.originZ', value: st.originZ, options: [['top', 'Bovenkant hout'], ['bottom', 'Onderkant / spoilboard']], tip: 'Waar de frees Z = 0 heeft. Meestal: het bovenvlak van je hout, met een blaadje papier eronder (papiermethode) of met een sonde. Bovenkant wordt aangeraden.' })}
    </section>
    <section>
      <h3>Vormen <span class="count">${P.shapes.length}</span></h3>
      ${P.shapes.length ? `<ul class="shapelist">${P.shapes.map((s) => {
        const ops = opsFor(s.id);
        return `<li class="${store.sel.has(s.id) ? 'on' : ''}" data-act="pick" data-id="${s.id}"><span class="nm">${esc(s.name)}</span><span class="meta">${ops.length ? esc(ops.join(', ')) : 'geen bewerking'}</span></li>`;
      }).join('')}</ul>` : '<p class="muted">Nog niets getekend. Kies een gereedschap hierboven of importeer een SVG.</p>'}
    </section>`);
}

export function bindDesignLeft(el) {
  el.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const act = a.dataset.act;
    if (act === 'tool') { store.tool = a.dataset.v; emit('tool'); }
    else if (act === 'import') doImport();
    else if (act === 'font') {
      const f = await pickFile('.ttf,.otf,.woff', true);
      if (!f) return;
      try {
        const key = addUserFont(f.name.replace(/\.\w+$/, ''), f.data);
        const sel = [...store.sel].map(shapeById).filter((s) => s && s.type === 'text');
        sel.forEach((s) => { s.params.font = key; touch(s); });
        commit();
        toast(`Lettertype “${f.name}” geladen.${sel.length ? '' : ' Kies het bij een tekstvorm.'} Let op: eigen lettertypes worden niet in het project bewaard.`, 'long');
      } catch (err) { toast('Kon lettertype niet lezen: ' + err.message); }
    } else if (act === 'pick') {
      const id = a.dataset.id;
      if (e.shiftKey) { const n = new Set(store.sel); n.has(id) ? n.delete(id) : n.add(id); setSel(n); }
      else setSel([id]);
    }
  });
  el.addEventListener('change', (e) => {
    const i = e.target.closest('[data-f]');
    if (i && readField(i, store.project)) {
      const st = store.project.stock;
      st.w = Math.max(1, st.w); st.h = Math.max(1, st.h); st.t = Math.max(0.1, st.t);
      commit();
    }
  });
}

// ---------------- rechterpaneel (eigenschappen)
export function renderDesignRight(el) {
  const shapes = [...store.sel].map(shapeById).filter(Boolean);
  if (!shapes.length) {
    setHTML(el, `
      <section>
        <h3>Eigenschappen</h3>
        <p class="muted">Selecteer een vorm om de maat, positie en draaiing in te stellen.</p>
      </section>
      <section class="tips">
        <h3>Sneltoetsen</h3>
        <dl class="keys">
          <dt>V R E L P T H</dt><dd>gereedschap kiezen</dd>
          <dt>Scrollen</dt><dd>zoomen</dd>
          <dt>Spatie + slepen</dt><dd>beeld verschuiven</dd>
          <dt>F</dt><dd>alles in beeld</dd>
          <dt>Pijltjes</dt><dd>1 mm verplaatsen (Shift = 10 mm)</dd>
          <dt>Ctrl + D</dt><dd>dupliceren</dd>
          <dt>Delete</dt><dd>verwijderen</dd>
          <dt>Ctrl + Z / Y</dt><dd>ongedaan maken / opnieuw</dd>
          <dt>Alt</dt><dd>vastklikken op raster uit</dd>
        </dl>
      </section>`);
    return;
  }
  const one = shapes.length === 1 ? shapes[0] : null;
  const box = unionBox(shapes.map(worldBox));
  const size = one ? shapeSize(one) : { w: box.w, h: box.h };
  let typeFields = '';
  if (one) {
    const p = one.params;
    if (one.type === 'rect') typeFields = field({ label: 'Hoekradius', f: 'params.r', value: p.r || 0, unit: 'mm', min: 0, tip: 'Afgeronde hoeken. Binnenhoeken kunnen nooit scherper zijn dan de straal van je frees.' });
    if (one.type === 'text') {
      typeFields = `
        ${field({ label: 'Tekst', f: 'params.text', value: p.text, type: 'textarea', rows: 2 })}
        <div class="grid2">
          ${field({ label: 'Lettergrootte', f: 'params.size', value: p.size, unit: 'mm', min: 1, tip: 'Grootte van het letterlichaam (em). Hoofdletters zijn ongeveer 70 % hiervan.' })}
          ${field({ label: 'Uitlijning', f: 'params.align', value: p.align || 'left', options: [['left', 'Links'], ['center', 'Midden'], ['right', 'Rechts']] })}
        </div>
        ${field({ label: 'Lettertype', f: 'params.font', value: p.font, options: Object.entries(FONT_NAMES) })}
        <p class="note">Kleine letters met een dikke frees lopen dicht. Voor tekst kleiner dan 15 mm: graveer met een V-frees.</p>`;
    }
    if (one.type === 'poly') typeFields = field({ label: 'Gesloten', f: 'params.closed', value: !!p.closed, type: 'checkbox', tip: 'Een gesloten vorm kan uitgezaagd of uitgekameerd worden; een open lijn alleen gegraveerd.' });
  }
  const ops = Object.entries(OP_TYPES);
  setHTML(el, `
    <section>
      <h3>${one ? esc(TYPE_NAMES[one.type] || 'Vorm') : `${shapes.length} vormen`}</h3>
      ${one ? field({ label: 'Naam', f: 'name', value: one.name, type: 'text' }) : ''}
      <div class="grid2">
        ${field({ label: 'X', f: '_x', value: +box.x.toFixed(2), unit: 'mm', tip: 'Afstand van de linkerkant van je werkstuk tot de linkerkant van de selectie.' })}
        ${field({ label: 'Y', f: '_y', value: +box.y.toFixed(2), unit: 'mm', tip: 'Afstand van de onderkant van je werkstuk tot de onderkant van de selectie.' })}
        ${field({ label: 'Breedte', f: '_w', value: +size.w.toFixed(2), unit: 'mm', min: 0.01 })}
        ${field({ label: 'Hoogte', f: '_h', value: +size.h.toFixed(2), unit: 'mm', min: 0.01 })}
        ${one ? field({ label: 'Draaiing', f: 'rot', value: +(one.rot || 0).toFixed(2), unit: '°' }) : ''}
      </div>
      ${field({ label: 'Verhouding vast bij schalen', f: '_lock', value: store.lockRatio !== false, type: 'checkbox' })}
      ${typeFields}
    </section>
    <section>
      <h3>Schikken</h3>
      <dl class="actions">
        <dt>Werkstuk</dt>
        <dd><button class="link" data-act="align" data-v="center">in het midden zetten</button></dd>
        <dt>Horizontaal</dt>
        <dd><button class="link" data-act="align" data-v="left">links</button><button class="link" data-act="align" data-v="hcenter">midden</button><button class="link" data-act="align" data-v="right">rechts</button></dd>
        <dt>Verticaal</dt>
        <dd><button class="link" data-act="align" data-v="bottom">onder</button><button class="link" data-act="align" data-v="vcenter">midden</button><button class="link" data-act="align" data-v="top">boven</button></dd>
        <dt>Draaien</dt>
        <dd><button class="link" data-act="rot" data-v="90">90° links</button><button class="link" data-act="rot" data-v="-90">90° rechts</button></dd>
        <dt>Spiegelen</dt>
        <dd><button class="link" data-act="mirror" data-v="x">horizontaal</button><button class="link" data-act="mirror" data-v="y">verticaal</button></dd>
      </dl>
      <div class="btnrow">
        <button class="btn" data-act="dup">Dupliceren</button>
        ${one && one.type === 'path' && one.params.paths.length > 1 ? '<button class="btn" data-act="split" data-tip="Maak van elke lijn in de import een losse vorm">Opsplitsen</button>' : ''}
        <button class="btn" data-act="del">Verwijderen</button>
      </div>
    </section>
    <section>
      <h3>Bewerking maken</h3>
      <p class="muted">Wat moet de frees met ${one ? 'deze vorm' : 'deze vormen'} doen?</p>
      <ul class="oplinks">
        ${ops.map(([k, o]) => `<li><button class="link" data-act="mkop" data-v="${k}"><b>${o.name}</b><span>${o.short}</span></button></li>`).join('')}
      </ul>
    </section>`);
}

export function bindDesignRight(el) {
  el.addEventListener('change', (e) => {
    const i = e.target.closest('[data-f]');
    if (!i) return;
    const shapes = [...store.sel].map(shapeById).filter(Boolean);
    if (!shapes.length) return;
    const f = i.dataset.f;
    const v = i.type === 'checkbox' ? i.checked : i.type === 'number' ? parseFloat(i.value) : i.value;
    if (i.type === 'number' && !Number.isFinite(v)) return;
    const box = unionBox(shapes.map(worldBox));
    if (f === '_lock') { store.lockRatio = v; return; }
    if (f === '_x' || f === '_y') {
      const dx = f === '_x' ? v - box.x : 0, dy = f === '_y' ? v - box.y : 0;
      shapes.forEach((s) => { s.tx += dx; s.ty += dy; });
    } else if (f === '_w' || f === '_h') {
      const one = shapes.length === 1 ? shapes[0] : null;
      const cur = one ? shapeSize(one) : { w: box.w, h: box.h };
      let fx = f === '_w' ? v / Math.max(1e-6, cur.w) : 1, fy = f === '_h' ? v / Math.max(1e-6, cur.h) : 1;
      if (store.lockRatio !== false) { if (f === '_w') fy = fx; else fx = fy; }
      shapes.forEach((s) => {
        const b = worldBox(s), sz = shapeSize(s);
        setShapeSize(s, sz.w * fx, sz.h * fy);
        setShapePos(s, box.x + (b.x - box.x) * fx, box.y + (b.y - box.y) * fy);
      });
    } else if (shapes.length === 1) {
      const s = shapes[0];
      if (f === 'rot') {
        const b = worldBox(s);
        s.rot = ((v % 360) + 360) % 360;
        const nb = worldBox(s);
        s.tx += (b.x + b.w / 2) - (nb.x + nb.w / 2); s.ty += (b.y + b.h / 2) - (nb.y + nb.h / 2);
      } else {
        if (!readField(i, s)) return;
        if (f.startsWith('params.')) {
          // tekst: positie linksonder behouden
          const b = worldBox(s);
          touch(s);
          if (s.type === 'text') setShapePos(s, b.x, b.y);
        }
      }
    }
    commit();
  });
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const shapes = [...store.sel].map(shapeById).filter(Boolean);
    const st = store.project.stock;
    const act = a.dataset.act, v = a.dataset.v;
    if (!shapes.length) return;
    const box = unionBox(shapes.map(worldBox));
    const move = (dx, dy) => shapes.forEach((s) => { s.tx += dx; s.ty += dy; });
    if (act === 'align') {
      if (v === 'center') move((st.w - box.w) / 2 - box.x, (st.h - box.h) / 2 - box.y);
      if (v === 'left') move(-box.x, 0);
      if (v === 'right') move(st.w - box.w - box.x, 0);
      if (v === 'hcenter') move((st.w - box.w) / 2 - box.x, 0);
      if (v === 'bottom') move(0, -box.y);
      if (v === 'top') move(0, st.h - box.h - box.y);
      if (v === 'vcenter') move(0, (st.h - box.h) / 2 - box.y);
      commit();
    } else if (act === 'rot') {
      const cx = box.x + box.w / 2, cy = box.y + box.h / 2, deg = +v;
      const a2 = deg * Math.PI / 180;
      shapes.forEach((s) => {
        const b = worldBox(s);
        const ox = b.x + b.w / 2 - cx, oy = b.y + b.h / 2 - cy;
        const nx = cx + ox * Math.cos(a2) - oy * Math.sin(a2), ny = cy + ox * Math.sin(a2) + oy * Math.cos(a2);
        rotateShape(s, deg);
        const nb = worldBox(s);
        s.tx += nx - (nb.x + nb.w / 2); s.ty += ny - (nb.y + nb.h / 2);
      });
      commit();
    } else if (act === 'mirror') {
      shapes.forEach((s) => {
        const b = worldBox(s);
        if (v === 'x') s.sx = -s.sx; else s.sy = -s.sy;
        const nb = worldBox(s);
        const tx = v === 'x' ? box.x + box.x + box.w - (b.x + b.w) : b.x;
        const ty = v === 'y' ? box.y + box.y + box.h - (b.y + b.h) : b.y;
        s.tx += tx - nb.x; s.ty += ty - nb.y;
      });
      commit();
    } else if (act === 'dup') duplicateSelected();
    else if (act === 'del') deleteSelected();
    else if (act === 'split') {
      const s = shapes[0];
      const parts = splitShape(s);
      const P = store.project;
      const idx = P.shapes.indexOf(s);
      P.shapes.splice(idx, 1, ...parts);
      for (const op of P.operations) if (op.shapeIds.includes(s.id)) op.shapeIds = op.shapeIds.filter((id) => id !== s.id).concat(parts.map((p) => p.id));
      setSel(parts.map((p) => p.id));
      commit();
      toast(`Opgesplitst in ${parts.length} vormen.`);
    } else if (act === 'mkop') {
      createOp(v, shapes.map((s) => s.id));
      emit('goto', 'ops');
    }
  });
}
