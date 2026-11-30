// Vormen: lokale geometrie per type + transformatie naar wereldcoördinaten (mm, Y omhoog).
import { parse as parseFont } from 'opentype.js';
import interUrl from '@fontsource/inter/files/inter-latin-600-normal.woff?url';
import { bbox, mul, T, Sc, R, transformPaths, parsePathD, TOL } from './geometry.js';
import { uid } from './state.js';

const fonts = {};
export const FONT_NAMES = { inter: 'Inter (standaard)' };

export async function loadFonts() {
  try {
    const buf = await (await fetch(interUrl)).arrayBuffer();
    fonts.inter = parseFont(buf);
  } catch (e) { console.warn('Lettertype laden mislukt', e); }
}

export function addUserFont(name, buffer) {
  const key = 'user_' + name.replace(/\W+/g, '_');
  fonts[key] = parseFont(buffer);
  FONT_NAMES[key] = name;
  return key;
}

export const TYPE_NAMES = {
  rect: 'Rechthoek', ellipse: 'Ellips', poly: 'Lijn', text: 'Tekst', path: 'Import',
};

export function newShape(type, params, x = 0, y = 0) {
  return { id: uid('s'), rev: uid('r'), type, name: TYPE_NAMES[type] || 'Vorm', params, tx: x, ty: y, rot: 0, sx: 1, sy: 1 };
}

export function touch(shape) { shape.rev = uid('r'); }

// ---------- lokale paden (cache per id+rev)
const localCache = new Map();

function textPaths(p) {
  const font = fonts[p.font] || fonts.inter;
  if (!font) return [];
  const lines = String(p.text || ' ').split('\n');
  const lh = p.size * (p.lineHeight || 1.2);
  const res = [];
  // per regel paden, uitgelijnd
  const lineData = lines.map((line, i) => {
    const path = font.getPath(line, 0, i * lh, p.size, { kerning: true });
    const adv = font.getAdvanceWidth(line, p.size, { kerning: true });
    return { path, adv };
  });
  const maxW = Math.max(...lineData.map((l) => l.adv), 0);
  for (const { path, adv } of lineData) {
    const dx = p.align === 'center' ? (maxW - adv) / 2 : p.align === 'right' ? maxW - adv : 0;
    let d = '';
    for (const c of path.commands) {
      if (c.type === 'M') d += `M${c.x + dx} ${-c.y}`;
      else if (c.type === 'L') d += `L${c.x + dx} ${-c.y}`;
      else if (c.type === 'Q') d += `Q${c.x1 + dx} ${-c.y1} ${c.x + dx} ${-c.y}`;
      else if (c.type === 'C') d += `C${c.x1 + dx} ${-c.y1} ${c.x2 + dx} ${-c.y2} ${c.x + dx} ${-c.y}`;
      else if (c.type === 'Z') d += 'Z';
    }
    res.push(...parsePathD(d, TOL));
  }
  return res;
}

/** Aantal segmenten zodat de afwijking van de echte boog kleiner is dan 0,01 mm. */
function arcSegs(r, angle, min) {
  if (r <= 0.01) return min;
  const step = 2 * Math.acos(Math.max(-1, 1 - 0.01 / r));
  return Math.max(min, Math.min(1440, Math.ceil(angle / step)));
}

function ellipsePts(w, h) {
  const rx = w / 2, ry = h / 2;
  const n = arcSegs(Math.max(rx, ry), Math.PI * 2, 24);
  const pts = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push([rx + rx * Math.cos(a), ry + ry * Math.sin(a)]); }
  return pts;
}

function rectPts(w, h, r) {
  r = Math.max(0, Math.min(r || 0, w / 2, h / 2));
  if (r <= 0) return [[0, 0], [w, 0], [w, h], [0, h]];
  const pts = [];
  const n = arcSegs(r, Math.PI / 2, 4);
  const corner = (cx, cy, a0) => {
    for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * Math.PI / 2; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  };
  corner(w - r, r, -Math.PI / 2);
  corner(w - r, h - r, 0);
  corner(r, h - r, Math.PI / 2);
  corner(r, r, Math.PI);
  return pts;
}

export function localPaths(s) {
  const c = localCache.get(s.id);
  if (c && c.rev === s.rev) return c;
  let paths = [];
  const p = s.params;
  switch (s.type) {
    case 'rect': paths = [{ pts: rectPts(p.w, p.h, p.r), closed: true }]; break;
    case 'ellipse': paths = [{ pts: ellipsePts(p.w, p.h), closed: true }]; break;
    case 'poly': paths = [{ pts: p.pts.map((q) => [...q]), closed: !!p.closed }]; break;
    case 'text': paths = textPaths(p); break;
    case 'path': paths = p.paths; break;
  }
  let box = bbox(paths);
  if (s.type === 'rect' || s.type === 'ellipse') box = { x: 0, y: 0, w: p.w, h: p.h };
  const res = { rev: s.rev, paths, box };
  localCache.set(s.id, res);
  return res;
}

/** Matrix lokaal → wereld. tx/ty = linksonder van de niet-gedraaide box. Draaien/spiegelen rond het midden. */
export function shapeMatrix(s) {
  const { box } = localPaths(s);
  const ax = Math.abs(s.sx), ay = Math.abs(s.sy);
  const w = box.w * ax, h = box.h * ay;
  const cx = w / 2, cy = h / 2;
  let m = T(s.tx, s.ty);
  m = mul(m, T(cx, cy));
  m = mul(m, R(s.rot || 0));
  m = mul(m, Sc(Math.sign(s.sx) || 1, Math.sign(s.sy) || 1));
  m = mul(m, T(-cx, -cy));
  m = mul(m, Sc(ax, ay));
  m = mul(m, T(-box.x, -box.y));
  return m;
}

const worldCache = new Map();
export function worldPaths(s) {
  const key = `${s.rev}|${s.tx}|${s.ty}|${s.rot}|${s.sx}|${s.sy}`;
  const c = worldCache.get(s.id);
  if (c && c.key === key) return c.paths;
  const paths = transformPaths(localPaths(s).paths, shapeMatrix(s));
  worldCache.set(s.id, { key, paths });
  return paths;
}

export function worldBox(s) {
  if (s.type === 'rect' || s.type === 'ellipse') {
    if (!s.rot) return { x: s.tx, y: s.ty, w: s.params.w * Math.abs(s.sx), h: s.params.h * Math.abs(s.sy) };
  }
  return bbox(worldPaths(s));
}

/** Afmetingen zoals getoond in het eigenschappenpaneel (niet-gedraaid). */
export function shapeSize(s) {
  const { box } = localPaths(s);
  return { w: box.w * Math.abs(s.sx), h: box.h * Math.abs(s.sy) };
}

export function setShapeSize(s, w, h) {
  const { box } = localPaths(s);
  w = Math.max(0.01, w); h = Math.max(0.01, h);
  if (s.type === 'rect' || s.type === 'ellipse') {
    s.params.w = w; s.params.h = h; s.sx = Math.sign(s.sx) || 1; s.sy = Math.sign(s.sy) || 1;
    touch(s);
  } else {
    if (box.w > 1e-9) s.sx = (Math.sign(s.sx) || 1) * w / box.w;
    if (box.h > 1e-9) s.sy = (Math.sign(s.sy) || 1) * h / box.h;
  }
}

/** Verplaats zodat de wereld-bbox linksonder op (x,y) komt. */
export function setShapePos(s, x, y) {
  const b = worldBox(s);
  s.tx += x - b.x; s.ty += y - b.y;
}

export function rotateShape(s, deg) {
  s.rot = (((s.rot || 0) + deg) % 360 + 360) % 360;
}

export function cloneShape(s) {
  const c = JSON.parse(JSON.stringify(s));
  c.id = uid('s'); c.rev = uid('r');
  c.name = s.name + ' kopie';
  return c;
}

/** Splits een importvorm in losse vormen (een per gesloten omtrek met eventuele gaten erin). */
export function splitShape(s) {
  const paths = worldPaths(s);
  if (paths.length < 2) return [s];
  return paths.map((p, i) => {
    const b = bbox([p]);
    const local = [{ pts: p.pts.map(([x, y]) => [x - b.x, y - b.y]), closed: p.closed }];
    const n = newShape('path', { paths: local }, b.x, b.y);
    n.name = `${s.name} ${i + 1}`;
    return n;
  });
}
