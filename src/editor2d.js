// 2D-tekenvlak: tekenen, selecteren, verplaatsen, schalen, freesbanen tonen.
import { store, commit, live, setSel, shapeById, opById, on, emit } from './state.js';
import { localPaths, shapeMatrix, worldBox, newShape, setShapeSize, setShapePos, shapeSize } from './shapes.js';
import { pathsToD, unionBox } from './geometry.js';
import { cutWidthAt } from './materials.js';
import { workOffset } from './gcode.js';
import { fmt } from './ui.js';

export const DRAW_TOOLS = {
  select: { name: 'Selecteren', key: 'V', hint: 'Klik om te selecteren, sleep om te verplaatsen. Shift = meerdere. Hoeken slepen = schalen.' },
  rect: { name: 'Rechthoek', key: 'R', hint: 'Sleep om een rechthoek te tekenen. Shift = vierkant.' },
  ellipse: { name: 'Cirkel / ellips', key: 'E', hint: 'Sleep om een ellips te tekenen. Shift = cirkel.' },
  line: { name: 'Lijn', key: 'L', hint: 'Sleep om een rechte lijn te tekenen.' },
  pen: { name: 'Polylijn', key: 'P', hint: 'Klik punten. Klik op het eerste punt om te sluiten, Enter of dubbelklik om af te ronden, Esc om te annuleren.' },
  text: { name: 'Tekst', key: 'T', hint: 'Klik waar de tekst moet beginnen.' },
  hand: { name: 'Verschuiven', key: 'H', hint: 'Sleep om het beeld te verschuiven. Scrollen = zoomen.' },
};

export class Editor2D {
  constructor(host) {
    this.host = host;
    this.mode = 'design';
    this.showPaths = false; // freesbanen alleen in Bewerkingen
    host.classList.add('editor');
    host.innerHTML = `
      <svg class="ed-svg" tabindex="0">
        <g class="world">
          <path class="grid-minor"/><path class="grid-major"/>
          <rect class="stock"/>
          <g class="shapes"></g>
          <g class="paths"></g>
          <g class="origin"></g>
          <g class="draft"></g>
          <g class="handles"></g>
        </g>
      </svg>
      <div class="ed-status"><span class="coords">X – Y –</span><span class="hint"></span><span class="zoom"></span></div>`;
    this.svg = host.querySelector('svg');
    this.g = Object.fromEntries(['world', 'grid-minor', 'grid-major', 'stock', 'shapes', 'paths', 'origin', 'draft', 'handles']
      .map((k) => [k, host.querySelector('.' + k)]));
    this.statusCoords = host.querySelector('.coords');
    this.statusHint = host.querySelector('.hint');
    this.statusZoom = host.querySelector('.zoom');
    this.dCache = new Map();
    this.view = null;
    this.drag = null;
    this.pen = null;
    this.space = false;

    new ResizeObserver(() => this.resize()).observe(host);
    this.bind();
    on('change', () => this.render());
    on('live', () => { this.renderShapes(); this.renderHandles(); });
    on('select', () => { this.renderShapes(); this.renderHandles(); });
    on('cam', () => this.renderPaths());
  }

  setMode(mode) { this.mode = mode; this.cancelPen(); this.render(); this.updateHint(); }

  // ---------- view
  resize() {
    const r = this.host.getBoundingClientRect();
    this.W = r.width; this.H = r.height - 28;
    if (this.W < 40 || this.H < 40) return;
    this.svg.setAttribute('width', this.W); this.svg.setAttribute('height', this.H);
    if (!this.view || this.tinyFit) { this.tinyFit = false; this.fit(true); this.render(); return; }
    this.renderView();
  }
  fit(all = false) {
    if (!(this.W >= 40 && this.H >= 40)) { this.tinyFit = true; return; }
    const st = store.project.stock;
    let box = { x: 0, y: 0, w: st.w, h: st.h };
    if (all) box = unionBox([box, ...store.project.shapes.map(worldBox)]);
    const s = Math.min(this.W / (box.w * 1.2 + 20), this.H / (box.h * 1.2 + 20));
    this.view = { cx: box.x + box.w / 2, cy: box.y + box.h / 2, s: Math.max(0.05, s) };
    this.renderView();
  }
  toWorld(e) {
    const r = this.svg.getBoundingClientRect();
    const { cx, cy, s } = this.view;
    return [(e.clientX - r.left - this.W / 2) / s + cx, -(e.clientY - r.top - this.H / 2) / s + cy];
  }
  snap(p, e) {
    if (e && e.altKey) return p;
    const g = this.view.s > 8 ? 0.5 : 1;
    return [Math.round(p[0] / g) * g, Math.round(p[1] / g) * g];
  }

  // ---------- render
  render() { if (!this.view) return; this.renderView(); this.renderShapes(); this.renderPaths(); }

  renderView() {
    if (!this.view) return;
    const { cx, cy, s } = this.view;
    this.g.world.setAttribute('transform', `translate(${this.W / 2} ${this.H / 2}) scale(${s} ${-s}) translate(${-cx} ${-cy})`);
    // raster
    const x0 = cx - this.W / 2 / s, x1 = cx + this.W / 2 / s, y0 = cy - this.H / 2 / s, y1 = cy + this.H / 2 / s;
    const minor = s * 10 >= 7 ? 10 : 50, major = minor === 10 ? 50 : 100;
    const lines = (step, skip) => {
      let d = '';
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) if (!skip || x % skip) d += `M${x} ${y0}V${y1}`;
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) if (!skip || y % skip) d += `M${x0} ${y}H${x1}`;
      return d;
    };
    this.g['grid-minor'].setAttribute('d', lines(minor, major));
    this.g['grid-major'].setAttribute('d', lines(major));
    const st = store.project.stock;
    const sr = this.g.stock;
    sr.setAttribute('x', 0); sr.setAttribute('y', 0); sr.setAttribute('width', st.w); sr.setAttribute('height', st.h);
    this.renderOrigin();
    this.renderHandles();
    this.statusZoom.textContent = `${Math.round(s * 100 / 3.78)} %`;
  }

  label(x, y, text, cls = '', anchor = 'start', dx = 0, dy = 0) {
    const s = this.view.s;
    return `<text class="lbl ${cls}" text-anchor="${anchor}" transform="translate(${x} ${y}) scale(${1 / s} ${-1 / s}) translate(${dx} ${dy})">${text}</text>`;
  }

  renderOrigin() {
    const st = store.project.stock;
    const o = workOffset(store.project);
    const ox = -o.x, oy = -o.y;
    const L = 36 / this.view.s, a = 6 / this.view.s;
    let h = `<path class="axis" d="M${ox} ${oy}H${ox + L}M${ox + L - a} ${oy - a * 0.6}L${ox + L} ${oy}L${ox + L - a} ${oy + a * 0.6}M${ox} ${oy}V${oy + L}M${ox - a * 0.6} ${oy + L - a}L${ox} ${oy + L}L${ox + a * 0.6} ${oy + L - a}"/>`;
    h += `<circle class="axis-dot" cx="${ox}" cy="${oy}" r="${3 / this.view.s}"/>`;
    h += this.label(ox + L, oy, 'X', 'axis-l', 'start', 4, 4);
    h += this.label(ox, oy + L, 'Y', 'axis-l', 'middle', 0, -4);
    h += this.label(0, 0, `${fmt(st.w)} × ${fmt(st.h)} × ${fmt(st.t)} mm`, 'stock-l', 'start', 0, 16);
    this.g.origin.innerHTML = h;
  }

  shapeD(s) {
    const c = this.dCache.get(s.id);
    if (c && c.rev === s.rev) return c;
    const lp = localPaths(s);
    const res = { rev: s.rev, d: pathsToD(lp.paths), closed: lp.paths.some((p) => p.closed), open: lp.paths.some((p) => !p.closed) };
    this.dCache.set(s.id, res);
    return res;
  }

  renderShapes() {
    const P = store.project;
    const active = this.mode === 'ops' && store.activeOp ? opById(store.activeOp) : null;
    const inOp = new Set(active ? active.shapeIds : []);
    const assigned = new Set(P.operations.flatMap((o) => o.shapeIds));
    let h = '';
    for (const s of P.shapes) {
      const c = this.shapeD(s);
      const m = shapeMatrix(s).map((v) => +v.toFixed(6)).join(' ');
      let cls = 'shape';
      if (c.closed) cls += ' closed';
      if (store.sel.has(s.id)) cls += ' sel';
      if (inOp.has(s.id)) cls += ' inop';
      if (this.mode === 'ops' && !assigned.has(s.id)) cls += ' unassigned';
      if (c.open) h += `<path class="hit" data-id="${s.id}" d="${c.d}" transform="matrix(${m})"/>`;
      h += `<path data-id="${s.id}" class="${cls}" d="${c.d}" transform="matrix(${m})"/>`;
    }
    this.g.shapes.innerHTML = h;
  }

  renderPaths() {
    const cam = store.cam;
    const show = this.mode === 'ops' || this.showPaths;
    if (!cam || !show) { this.g.paths.innerHTML = ''; return; }
    let h = '';
    for (const job of cam.jobs) {
      const byOp = new Map();
      let cur = null, last = null;
      for (const mv of job.moves) {
        if (mv.t === 'r') { cur = null; last = mv; continue; }
        if (!byOp.has(mv.oi)) byOp.set(mv.oi, []);
        if (!cur || cur.oi !== mv.oi) {
          cur = { oi: mv.oi, d: last ? `M${last.x.toFixed(3)} ${last.y.toFixed(3)}` : `M${mv.x} ${mv.y}` };
          byOp.get(mv.oi).push(cur);
        }
        cur.d += `L${mv.x.toFixed(3)} ${mv.y.toFixed(3)}`;
        last = mv;
      }
      for (const [oi, list] of byOp) {
        const e = job.ops[oi];
        const w = cutWidthAt(job.tool, e.op.depth || 1);
        const act = store.activeOp === e.op.id ? ' active' : '';
        const d = list.map((x) => x.d).join('');
        h += `<path class="tp-width${act}" d="${d}" stroke-width="${w}"/>`;
        h += `<path class="tp-line${act}" d="${d}"/>`;
        if (e.op.type === 'drill') {
          for (const c of e.cuts) if (c.drill) h += `<circle class="tp-drill${act}" cx="${c.drill.x}" cy="${c.drill.y}" r="${job.tool.d / 2}"/>`;
        }
      }
    }
    this.g.paths.innerHTML = h;
  }

  selBox() {
    const shapes = [...store.sel].map(shapeById).filter(Boolean);
    return shapes.length ? unionBox(shapes.map(worldBox)) : null;
  }

  renderHandles() {
    if (!this.view) return;
    const b = this.selBox();
    if (!b) { this.g.handles.innerHTML = ''; return; }
    const s = this.view.s, hs = 8 / s;
    let h = `<rect class="selbox" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"/>`;
    if (this.mode === 'design') {
      [[b.x, b.y, 'sw'], [b.x + b.w, b.y, 'se'], [b.x + b.w, b.y + b.h, 'ne'], [b.x, b.y + b.h, 'nw']].forEach(([x, y, k]) => {
        h += `<rect class="handle" data-h="${k}" x="${x - hs / 2}" y="${y - hs / 2}" width="${hs}" height="${hs}"/>`;
      });
    }
    h += this.label(b.x + b.w / 2, b.y + b.h, `${fmt(b.w)} × ${fmt(b.h)} mm`, 'dim', 'middle', 0, -10);
    this.g.handles.innerHTML = h;
  }

  updateHint() {
    const t = this.mode === 'ops' ? 'select' : store.tool;
    this.statusHint.textContent = this.mode === 'ops'
      ? 'Klik vormen om ze te selecteren (Shift = meerdere) en voeg ze toe aan een bewerking.'
      : DRAW_TOOLS[t]?.hint || '';
    this.svg.dataset.tool = t;
  }

  // ---------- interactie
  bind() {
    const svg = this.svg;
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const before = this.toWorld(e);
      const k = Math.exp(-e.deltaY * 0.0015);
      this.view.s = Math.min(200, Math.max(0.05, this.view.s * k));
      const after = this.toWorld(e);
      this.view.cx += before[0] - after[0];
      this.view.cy += before[1] - after[1];
      this.renderView();
    }, { passive: false });

    svg.addEventListener('pointerdown', (e) => this.down(e));
    svg.addEventListener('pointermove', (e) => this.move(e));
    svg.addEventListener('pointerup', (e) => this.up(e));
    svg.addEventListener('dblclick', (e) => {
      if (this.pen) { this.finishPen(); return; }
      const t = e.target.closest('[data-id]');
      if (t) { setSel([t.dataset.id]); emit('focus-props'); }
    });
    svg.addEventListener('pointerleave', () => { this.statusCoords.textContent = 'X – Y –'; });
  }

  currentTool() { return this.mode === 'ops' ? 'select' : store.tool; }

  down(e) {
    this.svg.focus({ preventScroll: true });
    const w = this.toWorld(e);
    const tool = this.currentTool();
    if (e.button === 1 || this.space || tool === 'hand' || (e.button === 0 && e.ctrlKey && tool === 'select' && !e.target.closest('[data-id]'))) {
      this.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, v: { ...this.view } };
      this.svg.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    this.svg.setPointerCapture(e.pointerId);
    const ws = this.snap(w, e);

    if (tool === 'select') {
      const handle = e.target.closest('[data-h]');
      if (handle && this.mode === 'design') {
        const b = this.selBox();
        const k = handle.dataset.h;
        const anchor = [k.includes('w') ? b.x + b.w : b.x, k.includes('s') ? b.y + b.h : b.y];
        this.drag = {
          kind: 'scale', anchor, box: b, moved: false,
          shapes: [...store.sel].map(shapeById).filter(Boolean).map((s) => ({ s, box: worldBox(s), size: shapeSize(s) })),
        };
        return;
      }
      const hit = e.target.closest('[data-id]');
      if (hit) {
        const id = hit.dataset.id;
        const wasSel = store.sel.has(id);
        if (e.shiftKey) {
          const n = new Set(store.sel); wasSel ? n.delete(id) : n.add(id); setSel(n);
        } else if (!wasSel) setSel([id]);
        if (this.mode === 'design' && store.sel.has(id)) {
          this.drag = {
            kind: 'move', start: ws, moved: false, id, wasSel, shift: e.shiftKey,
            orig: [...store.sel].map(shapeById).filter(Boolean).map((s) => ({ s, tx: s.tx, ty: s.ty })),
          };
        }
        return;
      }
      if (!e.shiftKey) setSel([]);
      this.drag = { kind: 'marquee', start: w, add: e.shiftKey ? new Set(store.sel) : new Set() };
      return;
    }
    if (tool === 'rect' || tool === 'ellipse' || tool === 'line') {
      this.drag = { kind: 'draw', tool, start: ws, end: ws };
      return;
    }
    if (tool === 'pen') {
      if (!this.pen) this.pen = { pts: [ws] };
      else {
        const f = this.pen.pts[0];
        if (this.pen.pts.length > 2 && Math.hypot(ws[0] - f[0], ws[1] - f[1]) * this.view.s < 8) { this.finishPen(true); return; }
        this.pen.pts.push(ws);
      }
      this.renderDraft(ws);
      return;
    }
    if (tool === 'text') {
      const s = newShape('text', { text: 'Tekst', size: 20, font: 'inter', align: 'left', lineHeight: 1.2 }, ws[0], ws[1]);
      store.project.shapes.push(s);
      store.tool = 'select';
      setSel([s.id]);
      commit();
      emit('tool');
      emit('focus-props');
    }
  }

  move(e) {
    const w = this.toWorld(e);
    const o = workOffset(store.project);
    this.statusCoords.textContent = `X ${fmt(w[0] + o.x, 1)}  Y ${fmt(w[1] + o.y, 1)} mm`;
    const d = this.drag;
    if (this.pen && !d) { this.renderDraft(this.snap(w, e)); return; }
    if (!d) return;
    if (d.kind === 'pan') {
      this.view.cx = d.v.cx - (e.clientX - d.sx) / this.view.s;
      this.view.cy = d.v.cy + (e.clientY - d.sy) / this.view.s;
      this.renderView();
      return;
    }
    const ws = this.snap(w, e);
    if (d.kind === 'move') {
      const dx = ws[0] - d.start[0], dy = ws[1] - d.start[1];
      if (!d.moved && Math.hypot(dx, dy) * this.view.s < 3) return;
      d.moved = true;
      for (const o2 of d.orig) { o2.s.tx = o2.tx + dx; o2.s.ty = o2.ty + dy; }
      live();
    } else if (d.kind === 'scale') {
      const [ax, ay] = d.anchor, b = d.box;
      let fx = Math.abs(ws[0] - ax) / Math.max(1e-6, b.w);
      let fy = Math.abs(ws[1] - ay) / Math.max(1e-6, b.h);
      if (!e.shiftKey) { const f = b.w < 1e-6 ? fy : b.h < 1e-6 ? fx : Math.max(fx, fy); fx = fy = f; }
      fx = Math.max(0.01, fx); fy = Math.max(0.01, fy);
      d.moved = true;
      for (const it of d.shapes) {
        const rotated = it.s.rot % 180 !== 0 && it.s.rot % 90 === 0;
        setShapeSize(it.s, it.size.w * (rotated ? fy : fx), it.size.h * (rotated ? fx : fy));
        // punt p wordt a + (p - a) · f; met f > 0 blijft de linksonderhoek linksonder
        setShapePos(it.s, ax + (it.box.x - ax) * fx, ay + (it.box.y - ay) * fy);
      }
      live();
    } else if (d.kind === 'marquee') {
      d.end = w;
      const x = Math.min(d.start[0], w[0]), y = Math.min(d.start[1], w[1]);
      this.g.draft.innerHTML = `<rect class="marquee" x="${x}" y="${y}" width="${Math.abs(w[0] - d.start[0])}" height="${Math.abs(w[1] - d.start[1])}"/>`;
    } else if (d.kind === 'draw') {
      d.end = ws;
      let [x0, y0] = d.start, [x1, y1] = ws;
      if (d.tool !== 'line' && e.shiftKey) { const m = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); x1 = x0 + Math.sign(x1 - x0 || 1) * m; y1 = y0 + Math.sign(y1 - y0 || 1) * m; d.end = [x1, y1]; }
      const x = Math.min(x0, x1), y = Math.min(y0, y1), W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
      let h = '';
      if (d.tool === 'rect') h = `<rect class="draftshape" x="${x}" y="${y}" width="${W}" height="${H}"/>`;
      else if (d.tool === 'ellipse') h = `<ellipse class="draftshape" cx="${x + W / 2}" cy="${y + H / 2}" rx="${W / 2}" ry="${H / 2}"/>`;
      else h = `<path class="draftshape" d="M${x0} ${y0}L${x1} ${y1}"/>`;
      const len = d.tool === 'line' ? `${fmt(Math.hypot(W, H))} mm` : `${fmt(W)} × ${fmt(H)} mm`;
      h += this.label(x1, y1, len, 'dim', 'start', 10, -8);
      this.g.draft.innerHTML = h;
    }
  }

  up(e) {
    const d = this.drag;
    this.drag = null;
    try { this.svg.releasePointerCapture(e.pointerId); } catch { /* */ }
    if (!d) return;
    if (d.kind === 'move') {
      if (d.moved) commit();
      else if (d.wasSel && !d.shift && store.sel.size > 1) setSel([d.id]);
    } else if (d.kind === 'scale') {
      if (d.moved) commit();
    } else if (d.kind === 'marquee') {
      this.g.draft.innerHTML = '';
      if (!d.end) return;
      const x0 = Math.min(d.start[0], d.end[0]), x1 = Math.max(d.start[0], d.end[0]);
      const y0 = Math.min(d.start[1], d.end[1]), y1 = Math.max(d.start[1], d.end[1]);
      const ids = new Set(d.add);
      for (const s of store.project.shapes) {
        const b = worldBox(s);
        if (b.x >= x0 && b.y >= y0 && b.x + b.w <= x1 && b.y + b.h <= y1) ids.add(s.id);
      }
      setSel(ids);
    } else if (d.kind === 'draw') {
      this.g.draft.innerHTML = '';
      this.createFromDraw(d);
    }
  }

  createFromDraw(d) {
    let [x0, y0] = d.start, [x1, y1] = d.end;
    let W = Math.abs(x1 - x0), H = Math.abs(y1 - y0);
    let s;
    if (d.tool === 'line') {
      if (Math.hypot(W, H) < 0.5) { x1 = x0 + 50; y1 = y0; }
      const mx = Math.min(x0, x1), my = Math.min(y0, y1);
      s = newShape('poly', { pts: [[x0 - mx, y0 - my], [x1 - mx, y1 - my]], closed: false }, mx, my);
      s.name = 'Lijn';
    } else {
      if (W < 0.5 && H < 0.5) { W = d.tool === 'rect' ? 40 : 30; H = 30; x1 = x0 + W; y1 = y0 + H; }
      W = Math.max(W, 0.5); H = Math.max(H, 0.5);
      const x = Math.min(x0, x1), y = Math.min(y0, y1);
      s = newShape(d.tool, d.tool === 'rect' ? { w: W, h: H, r: 0 } : { w: W, h: H }, x, y);
      s.name = d.tool === 'rect' ? (Math.abs(W - H) < 1e-6 ? 'Vierkant' : 'Rechthoek') : (Math.abs(W - H) < 1e-6 ? 'Cirkel' : 'Ellips');
    }
    store.project.shapes.push(s);
    store.tool = 'select';
    setSel([s.id]);
    commit();
    emit('tool');
  }

  renderDraft(cursor) {
    if (!this.pen) { this.g.draft.innerHTML = ''; return; }
    const pts = this.pen.pts;
    let d = `M${pts[0][0]} ${pts[0][1]}` + pts.slice(1).map((p) => `L${p[0]} ${p[1]}`).join('');
    if (cursor) d += `L${cursor[0]} ${cursor[1]}`;
    const r = 4 / this.view.s;
    this.g.draft.innerHTML = `<path class="draftshape" d="${d}"/>` + pts.map((p, i) => `<circle class="${i ? 'penpt' : 'penpt first'}" cx="${p[0]}" cy="${p[1]}" r="${r}"/>`).join('');
  }

  finishPen(closed = false) {
    const pen = this.pen;
    this.pen = null;
    this.g.draft.innerHTML = '';
    if (!pen || pen.pts.length < 2) return;
    // dubbelklik voegt een dubbel punt toe
    const pts = pen.pts.filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-6);
    if (pts.length < 2) return;
    const mx = Math.min(...pts.map((p) => p[0])), my = Math.min(...pts.map((p) => p[1]));
    const s = newShape('poly', { pts: pts.map(([x, y]) => [x - mx, y - my]), closed: closed && pts.length > 2 }, mx, my);
    s.name = closed ? 'Veelhoek' : 'Polylijn';
    store.project.shapes.push(s);
    setSel([s.id]);
    commit();
  }
  cancelPen() { this.pen = null; if (this.g) this.g.draft.innerHTML = ''; }
}
