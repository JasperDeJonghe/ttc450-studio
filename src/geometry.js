// Geometrie-hulpmiddelen: SVG-paddata naar polylijnen, matrices, bounding boxes.
// Alle coördinaten in mm, Y-as omhoog (zoals de machine), tenzij anders vermeld.

export const TOL = 0.05; // afvlaktolerantie in mm

const NUM = /[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g;

/** Zet een SVG path "d" om naar [{pts:[[x,y]...], closed}] in dezelfde eenheden. */
export function parsePathD(d, tol = TOL) {
  const t = String(d || '').match(NUM) || [];
  const out = [];
  let i = 0, cmd = null, x = 0, y = 0, sx = 0, sy = 0;
  let cur = null, lastC = null, lastQ = null;
  const isCmd = (s) => s !== undefined && /^[a-zA-Z]$/.test(s);
  const hasNum = () => i < t.length && !isCmd(t[i]);
  const n = () => parseFloat(t[i++]);
  const flush = () => { if (cur && cur.pts.length > 1) out.push(cur); cur = null; };
  const start = (px, py) => { flush(); cur = { pts: [[px, py]], closed: false }; };
  const add = (px, py) => { if (!cur) cur = { pts: [[x, y]], closed: false }; cur.pts.push([px, py]); };

  while (i < t.length) {
    if (isCmd(t[i])) cmd = t[i++];
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C !== 'Z' && !hasNum()) { if (!isCmd(t[i])) i++; continue; }
    switch (C) {
      case 'M': {
        let px = n(), py = n(); if (rel) { px += x; py += y; }
        start(px, py); x = sx = px; y = sy = py; lastC = lastQ = null;
        cmd = rel ? 'l' : 'L';
        break;
      }
      case 'L': { let px = n(), py = n(); if (rel) { px += x; py += y; } add(px, py); x = px; y = py; lastC = lastQ = null; break; }
      case 'H': { let px = n(); if (rel) px += x; add(px, y); x = px; lastC = lastQ = null; break; }
      case 'V': { let py = n(); if (rel) py += y; add(x, py); y = py; lastC = lastQ = null; break; }
      case 'C': case 'S': {
        let x1, y1;
        if (C === 'C') { x1 = n(); y1 = n(); if (rel) { x1 += x; y1 += y; } }
        else if (lastC) { x1 = 2 * x - lastC[0]; y1 = 2 * y - lastC[1]; } else { x1 = x; y1 = y; }
        let x2 = n(), y2 = n(), px = n(), py = n();
        if (rel) { x2 += x; y2 += y; px += x; py += y; }
        cubic(x, y, x1, y1, x2, y2, px, py, tol, add);
        lastC = [x2, y2]; lastQ = null; x = px; y = py;
        break;
      }
      case 'Q': case 'T': {
        let x1, y1;
        if (C === 'Q') { x1 = n(); y1 = n(); if (rel) { x1 += x; y1 += y; } }
        else if (lastQ) { x1 = 2 * x - lastQ[0]; y1 = 2 * y - lastQ[1]; } else { x1 = x; y1 = y; }
        let px = n(), py = n(); if (rel) { px += x; py += y; }
        quad(x, y, x1, y1, px, py, tol, add);
        lastQ = [x1, y1]; lastC = null; x = px; y = py;
        break;
      }
      case 'A': {
        const rx = n(), ry = n(), rot = n();
        const la = parseFlag(t, i++), sw = parseFlag(t, i++);
        let px = n(), py = n(); if (rel) { px += x; py += y; }
        arc(x, y, rx, ry, rot, la, sw, px, py, tol, add);
        x = px; y = py; lastC = lastQ = null;
        break;
      }
      case 'Z': {
        if (cur) { cur.closed = true; dedupeClose(cur); flush(); }
        x = sx; y = sy; lastC = lastQ = null;
        if (hasNum()) cmd = rel ? 'l' : 'L'; // ongeldige maar voorkomende syntax
        break;
      }
      default: i++;
    }
  }
  flush();
  return out;
}

function parseFlag(t, idx) {
  // vlaggen kunnen aan elkaar geplakt zijn ("a10 10 0 011 5 5") — eenvoudig: neem eerste teken
  const s = t[idx];
  if (s && s.length > 1 && (s[0] === '0' || s[0] === '1') && !s.includes('.')) {
    t.splice(idx + 1, 0, s.slice(1));
    t[idx] = s[0];
  }
  return parseFloat(t[idx]) ? 1 : 0;
}

function dedupeClose(p) {
  const a = p.pts[0], b = p.pts[p.pts.length - 1];
  if (p.pts.length > 2 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9) p.pts.pop();
}

function segCount(len, tol) { return Math.max(2, Math.min(256, Math.ceil(len / (tol * 8)))); }

export function cubic(x0, y0, x1, y1, x2, y2, x3, y3, tol, add) {
  const len = Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(x3 - x2, y3 - y2);
  const n = segCount(len, tol);
  for (let k = 1; k <= n; k++) {
    const s = k / n, u = 1 - s;
    add(u * u * u * x0 + 3 * u * u * s * x1 + 3 * u * s * s * x2 + s * s * s * x3,
        u * u * u * y0 + 3 * u * u * s * y1 + 3 * u * s * s * y2 + s * s * s * y3);
  }
}

export function quad(x0, y0, x1, y1, x2, y2, tol, add) {
  const len = Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x1, y2 - y1);
  const n = segCount(len, tol);
  for (let k = 1; k <= n; k++) {
    const s = k / n, u = 1 - s;
    add(u * u * x0 + 2 * u * s * x1 + s * s * x2, u * u * y0 + 2 * u * s * y1 + s * s * y2);
  }
}

// SVG-boog (endpoint parametrisatie) volgens SVG 1.1 F.6.5
export function arc(x1, y1, rx, ry, phiDeg, fa, fs, x2, y2, tol, add) {
  if (rx === 0 || ry === 0) { add(x2, y2); return; }
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = phiDeg * Math.PI / 180, cp = Math.cos(phi), sp = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { const s = Math.sqrt(lam); rx *= s; ry *= s; }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  let co = Math.sqrt(Math.max(0, num / den));
  if (fa === fs) co = -co;
  const cxp = co * (rx * y1p) / ry, cyp = co * -(ry * x1p) / rx;
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI; else if (fs && dt < 0) dt += 2 * Math.PI;
  const n = segCount(Math.abs(dt) * Math.max(rx, ry), tol);
  for (let k = 1; k <= n; k++) {
    const a = t1 + dt * k / n;
    const ex = rx * Math.cos(a), ey = ry * Math.sin(a);
    add(cp * ex - sp * ey + cx, sp * ex + cp * ey + cy);
  }
}

// ---------- matrices [a,b,c,d,e,f]: x' = a x + c y + e, y' = b x + d y + f
export const I = () => [1, 0, 0, 1, 0, 0];
export function mul(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}
export const T = (x, y) => [1, 0, 0, 1, x, y];
export const Sc = (sx, sy) => [sx, 0, 0, sy, 0, 0];
export function R(deg) { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, 0, 0]; }
export function apply(m, [x, y]) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
export function invert(m) {
  const det = m[0] * m[3] - m[1] * m[2];
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}
export function transformPaths(paths, m) {
  return paths.map((p) => ({ pts: p.pts.map((q) => apply(m, q)), closed: p.closed }));
}

// ---------- bbox & metingen
export function bbox(paths) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of paths) for (const [x, y] of p.pts) {
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
  }
  if (!isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
export function unionBox(boxes) {
  const b = boxes.filter(Boolean);
  if (!b.length) return null;
  const x0 = Math.min(...b.map((q) => q.x)), y0 = Math.min(...b.map((q) => q.y));
  const x1 = Math.max(...b.map((q) => q.x + q.w)), y1 = Math.max(...b.map((q) => q.y + q.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
export function polyLen(pts, closed) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (closed && pts.length > 1) { const a = pts[0], b = pts[pts.length - 1]; L += Math.hypot(a[0] - b[0], a[1] - b[1]); }
  return L;
}
export function area(pts) {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] - pts[i][0]) * (pts[j][1] + pts[i][1]);
  return s / 2;
}

export function pathsToD(paths, dec = 3) {
  const f = (v) => +v.toFixed(dec);
  let d = '';
  for (const p of paths) {
    if (!p.pts.length) continue;
    d += 'M' + f(p.pts[0][0]) + ' ' + f(p.pts[0][1]);
    for (let i = 1; i < p.pts.length; i++) d += 'L' + f(p.pts[i][0]) + ' ' + f(p.pts[i][1]);
    if (p.closed) d += 'Z';
  }
  return d;
}
