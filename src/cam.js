// CAM: bewerkingen omzetten naar freesbanen (moves) per frees ("taak").
import ClipperLib from 'clipper-lib';
import { worldPaths, worldBox } from './shapes.js';
import { calcFeeds, cutWidthAt } from './materials.js';
import { polyLen } from './geometry.js';
import { StockModel } from './stockmodel.js';

const SC = 1000;
const toC = (pts) => pts.map(([x, y]) => ({ X: Math.round(x * SC), Y: Math.round(y * SC) }));
const fromC = (p) => p.map((q) => [q.X / SC, q.Y / SC]);

export const OP_TYPES = {
  engrave: { name: 'Graveren', short: 'Volgt de lijn precies. Voor tekst en lijntekeningen, meestal met een V-frees.' },
  profile: { name: 'Profiel', short: 'Freest langs de omtrek. Buitenkant = je vorm uitzagen, binnenkant = een gat zagen.' },
  pocket: { name: 'Uitkameren', short: 'Haalt al het materiaal binnen de vorm weg tot een vlakke bodem (pocket).' },
  drill: { name: 'Boren', short: 'Boort in het midden van elke vorm een gat, in stappen (pikboren) zodat spanen weg kunnen.' },
};

export const SIDE_NAMES = { outside: 'Buitenkant', inside: 'Binnenkant', on: 'Op de lijn' };

function region(paths) {
  const subj = paths.filter((p) => p.closed && p.pts.length > 2).map((p) => toC(p.pts));
  if (!subj.length) return [];
  const c = new ClipperLib.Clipper();
  c.AddPaths(subj, ClipperLib.PolyType.ptSubject, true);
  const out = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftEvenOdd, ClipperLib.PolyFillType.pftEvenOdd);
  return out;
}

function offset(cp, delta) {
  if (!cp.length) return [];
  const co = new ClipperLib.ClipperOffset(2, 0.01 * SC);
  co.AddPaths(cp, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const out = new ClipperLib.Paths();
  co.Execute(out, delta * SC);
  return out.filter((p) => p.length > 2);
}

/** Diepteniveaus: -stepdown, -2*stepdown, ..., -depth */
function levels(depth, stepdown) {
  const out = [];
  const sd = Math.max(0.05, stepdown);
  let z = 0;
  while (z > -depth + 1e-6) { z = Math.max(-depth, z - sd); out.push(+z.toFixed(4)); }
  return out;
}

function rotateToNearest(pts, x, y) {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < pts.length; i++) { const d = (pts[i][0] - x) ** 2 + (pts[i][1] - y) ** 2; if (d < bd) { bd = d; bi = i; } }
  return bi ? pts.slice(bi).concat(pts.slice(0, bi)) : pts;
}

/** Eén rondgang over een gesloten ring, met optioneel schuin insteken (ramp) en tabs. */
function ringPass(pts, zStart, z, rampLen, tabIv, tabZ) {
  const P = [...pts, pts[0]];
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const L = cum[cum.length - 1];
  if (L < 1e-6) return [];
  const ramp = Math.min(rampLen, L);
  const doRamp = ramp > 0.01 && zStart > z + 1e-6;
  const total = doRamp ? L + ramp : L;
  const bps = new Set(cum);
  if (doRamp) { bps.add(ramp); for (const s of cum) if (s <= ramp) bps.add(s + L); bps.add(total); }
  for (const [a, b] of tabIv) for (const k of [0, L]) { bps.add(a + k); bps.add(b + k); }
  const sorted = [...bps].filter((s) => s >= 0 && s <= total + 1e-9).sort((a, b) => a - b);

  const xyAt = (s) => {
    let u = s > L ? s - L : s;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= u) lo = mid; else hi = mid; }
    const seg = cum[hi] - cum[lo];
    const f = seg > 1e-12 ? (u - cum[lo]) / seg : 0;
    return [P[lo][0] + (P[hi][0] - P[lo][0]) * f, P[lo][1] + (P[hi][1] - P[lo][1]) * f];
  };
  const inTab = (s) => { const u = s >= L ? s - L : s; return tabIv.some(([a, b]) => u > a && u < b); };
  const zAt = (s, eps) => {
    let zz = doRamp && s < ramp ? zStart + (z - zStart) * (s / ramp) : z;
    if (tabIv.length && zz < tabZ && inTab(s + eps)) zz = tabZ;
    return zz;
  };
  const out = [];
  let prev = null;
  for (const s of sorted) {
    if (prev !== null && s - prev < 1e-7) continue;
    prev = s;
    const [x, y] = xyAt(s);
    const zl = zAt(s, -1e-4), zr = zAt(s, 1e-4);
    if (out.length && Math.abs(zl - zr) > 1e-6) { out.push([x, y, zl]); out.push([x, y, zr]); }
    else out.push([x, y, zr]);
  }
  return out;
}

function tabIntervals(L, tabs, toolD) {
  if (!tabs || !tabs.enabled || !(tabs.count > 0)) return [];
  const gap = (tabs.width || 5) + toolD;
  let n = Math.round(tabs.count);
  while (n > 0 && L < n * gap * 2.5) n--;
  const iv = [];
  for (let i = 0; i < n; i++) { const c = ((i + 0.5) / n) * L; iv.push([c - gap / 2, c + gap / 2]); }
  return iv;
}

export function effectiveParams(op, project) {
  const tool = project.tools.find((t) => t.id === op.toolId);
  if (!tool) return null;
  const calc = calcFeeds(tool, project.stock.material, project.machine);
  if (op.auto !== false) return { tool, ...calc, stepover: op.stepover || calc.stepover };
  return {
    tool, explain: calc.explain,
    rpm: op.rpm || calc.rpm, feed: op.feed || calc.feed, plunge: op.plunge || calc.plunge,
    stepdown: op.stepdown || calc.stepdown, stepover: op.stepover || calc.stepover,
  };
}

/** Maak de snedes (cuts) voor één bewerking. Een cut = {pts:[[x,y,z]], link} of {drill:{x,y,depth,peck}} */
function opCuts(op, shapes, p, project, warn) {
  const tool = p.tool;
  const depth = Math.max(0.01, op.depth || 1);
  const zs = levels(depth, p.stepdown);
  const cuts = [];
  const paths = shapes.flatMap((s) => worldPaths(s));
  let pos = [0, 0];
  const climb = op.direction === 'climb';
  const rampLen = op.ramp !== false && tool.type === 'flat' ? Math.max(tool.d * 3, 6) : 0;

  if (op.type === 'drill') {
    for (const s of shapes) {
      const b = worldBox(s);
      const dia = Math.min(b.w, b.h);
      if (dia > tool.d + 0.3) warn(`“${s.name}” is ${dia.toFixed(1).replace('.', ',')} mm breed, groter dan je frees (${tool.d} mm). Boren maakt alleen een gat ter grootte van de frees: gebruik Uitkameren of Profiel binnenkant.`, 'info');
      cuts.push({ drill: { x: b.x + b.w / 2, y: b.y + b.h / 2, depth, peck: Math.max(0.2, op.peck || tool.d) } });
    }
    return cuts;
  }

  if (op.type === 'engrave' || (op.type === 'profile' && op.side === 'on')) {
    const r = 0;
    void r;
    const list = paths.map((pp) => ({ pts: pp.pts, closed: pp.closed }));
    for (const pp of orderPaths(list)) {
      if (pp.closed) {
        let ring = rotateToNearest(pp.pts, pos[0], pos[1]);
        let zPrev = 0;
        zs.forEach((z, i) => {
          const pts = ringPass(ring, zPrev, z, rampLen, [], 0);
          if (pts.length) cuts.push({ pts, link: i > 0 });
          zPrev = z;
        });
        pos = ring[0];
      } else {
        zs.forEach((z, i) => {
          const pts = (i % 2 ? [...pp.pts].reverse() : pp.pts).map(([x, y]) => [x, y, z]);
          cuts.push({ pts, link: i > 0 });
        });
        pos = zs.length % 2 ? pp.pts[pp.pts.length - 1] : pp.pts[0];
      }
    }
    return cuts;
  }

  // gesloten gebieden
  const reg = region(paths);
  const open = paths.filter((pp) => !pp.closed);
  if (open.length) warn(`${open.length} open lijn(en) overgeslagen: ${OP_TYPES[op.type].name} werkt alleen op gesloten vormen. Gebruik Graveren voor open lijnen.`);
  if (!reg.length) { warn('Geen gesloten vormen gevonden.'); return cuts; }

  if (op.type === 'profile') {
    const r = (tool.type === 'vbit' ? cutWidthAt(tool, depth) : tool.d) / 2;
    const outside = op.side !== 'inside';
    const rings = offset(reg, outside ? r : -r);
    if (!rings.length) { warn(`Je frees (${tool.d} mm) is te dik voor deze vorm aan de binnenkant.`); return cuts; }
    // native: buiten = tegenlopend, binnen = meelopend
    const reverse = outside ? climb : !climb;
    const tabZ = -depth + Math.max(0.2, op.tabs?.height || 1.5);
    const ordered = orderRings(rings.map((c) => (reverse ? fromC(c).reverse() : fromC(c))));
    for (let ring of ordered) {
      ring = rotateToNearest(ring, pos[0], pos[1]);
      const L = polyLen(ring, true);
      const tabIv = tabIntervals(L, op.tabs, tool.d);
      let zPrev = 0;
      zs.forEach((z, i) => {
        const pts = ringPass(ring, zPrev, z, rampLen, tabIv, tabZ);
        if (pts.length) cuts.push({ pts, link: i > 0 });
        zPrev = z;
      });
      pos = ring[0];
    }
    return cuts;
  }

  if (op.type === 'pocket') {
    if (tool.type === 'vbit') warn('Uitkameren met een V-frees geeft een ribbelige bodem. Een vlakfrees is beter.', 'info');
    const r = tool.d / 2;
    const step = Math.max(0.05, tool.d * Math.min(0.9, Math.max(0.05, p.stepover)));
    let cur = offset(reg, -r);
    if (!cur.length) { warn(`Je frees (${tool.d} mm) past niet in deze vorm.`); return cuts; }
    const rings = [];
    let lvl = 0;
    while (cur.length && lvl < 2000) {
      for (const c of cur) rings.push({ pts: climb ? fromC(c) : fromC(c).reverse(), lvl });
      cur = offset(cur, -step);
      lvl++;
    }
    rings.sort((a, b) => b.lvl - a.lvl);
    let zPrev = 0;
    for (const z of zs) {
      let first = true;
      let rest = rings.map((x) => x.pts);
      while (rest.length) {
        // dichtstbijzijnde volgende ring
        let bi = 0, bd = Infinity;
        for (let i = 0; i < rest.length; i++) {
          for (const q of rest[i]) { const d = (q[0] - pos[0]) ** 2 + (q[1] - pos[1]) ** 2; if (d < bd) { bd = d; bi = i; } }
          if (rest.length > 60 && i > 60) break;
        }
        const ring = rotateToNearest(rest.splice(bi, 1)[0], pos[0], pos[1]);
        const near = !first && Math.sqrt(bd) <= tool.d * 0.95;
        const pts = ringPass(ring, near ? z : zPrev, z, near ? 0 : rampLen, [], 0);
        if (pts.length) cuts.push({ pts, link: near, linkFeed: near });
        pos = ring[0];
        first = false;
      }
      zPrev = z;
    }
    return cuts;
  }
  return cuts;
}

function orderRings(rings) {
  // kleine ringen (gaten) eerst, dan grotere: binnenkanten eerst uitzagen voor stevigheid
  return rings.sort((a, b) => Math.abs(areaOf(a)) - Math.abs(areaOf(b)));
}
function areaOf(pts) {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] - pts[i][0]) * (pts[j][1] + pts[i][1]);
  return s / 2;
}
function orderPaths(list) {
  const out = []; const rest = [...list]; let pos = [0, 0];
  while (rest.length) {
    let bi = 0, bd = Infinity;
    rest.forEach((p, i) => {
      const a = p.pts[0]; const d = (a[0] - pos[0]) ** 2 + (a[1] - pos[1]) ** 2;
      if (d < bd) { bd = d; bi = i; }
      if (!p.closed) { const e = p.pts[p.pts.length - 1]; const d2 = (e[0] - pos[0]) ** 2 + (e[1] - pos[1]) ** 2; if (d2 < bd) { bd = d2; bi = i; p._rev = true; } else p._rev = false; }
    });
    const p = rest.splice(bi, 1)[0];
    const pts = p._rev ? [...p.pts].reverse() : p.pts;
    out.push({ pts, closed: p.closed });
    pos = pts[pts.length - 1];
  }
  return out;
}

/** Snedes inkorten tot waar ze hout raken, en dat hout daarna als weggefreesd markeren. */
function trimToMaterial(cuts, model, tool) {
  const fp = model.footprint(tool);
  const gap = Math.max(2, tool.d * 1.5);
  const out = [];
  for (const cut of cuts) {
    if (cut.drill) {
      const top = model.surfaceAt(cut.drill.x, cut.drill.y, fp);
      if (top <= -cut.drill.depth + 0.01) continue;
      cut.drill.top = Math.min(0, top);
      model.stamp(cut.drill.x, cut.drill.y, -cut.drill.depth, fp);
      out.push(cut);
      continue;
    }
    const { pieces, samples, keep } = model.clip(cut.pts, fp, gap);
    for (const pc of pieces) {
      out.push({ pts: pc.pts, top: pc.top, link: pc.first ? cut.link : false, linkFeed: pc.first ? cut.linkFeed : false });
    }
    model.remove(samples, keep, fp);
  }
  return out;
}

/** Bouw de bewegingen voor een taak (één frees). */
function buildMoves(job, project) {
  const m = project.machine;
  const safe = m.safeZ || 5;
  const clear = 1;
  const mv = [];
  let pos = { x: 0, y: 0, z: safe };
  const push = (t, x, y, z, f, oi) => { mv.push({ t, x, y, z, f, oi }); pos = { x, y, z }; };
  job.ops.forEach((e, oi) => {
    const { feed, plunge } = e.p;
    for (const cut of e.cuts) {
      if (cut.drill) {
        const { x, y, depth, peck } = cut.drill;
        const top = Math.min(0, cut.drill.top ?? 0);
        const clearD = Math.min(safe, top + clear);
        if (pos.z < safe) push('r', pos.x, pos.y, safe, 0, oi);
        push('r', x, y, safe, 0, oi);
        push('r', x, y, clearD, 0, oi);
        let zc = top;
        while (zc > -depth + 1e-6) {
          const zn = Math.max(-depth, zc - peck);
          if (zc < top - 1e-6) push('r', x, y, zc + 0.3, 0, oi);
          push('p', x, y, zn, plunge, oi);
          push('r', x, y, clearD, 0, oi);
          zc = zn;
        }
        continue;
      }
      const p0 = cut.pts[0];
      const dist = Math.hypot(pos.x - p0[0], pos.y - p0[1]);
      if (cut.link && (dist < 0.01 || (cut.linkFeed && dist <= job.tool.d))) {
        if (dist >= 0.01) push('c', p0[0], p0[1], pos.z, feed, oi);
        if (Math.abs(p0[2] - pos.z) > 1e-6) push(p0[2] < pos.z ? 'p' : 'c', p0[0], p0[1], p0[2], plunge, oi);
      } else {
        if (pos.z < safe) push('r', pos.x, pos.y, safe, 0, oi);
        push('r', p0[0], p0[1], safe, 0, oi);
        // snel zakken tot vlak boven het hout (dat kan al lager liggen door eerdere bewerkingen)
        push('r', p0[0], p0[1], Math.min(safe, Math.max(p0[2], Math.min(0, cut.top ?? 0)) + clear), 0, oi);
        push('p', p0[0], p0[1], p0[2], plunge, oi);
      }
      for (let i = 1; i < cut.pts.length; i++) {
        const [x, y, z] = cut.pts[i];
        const horiz = Math.hypot(x - pos.x, y - pos.y);
        const dz = z - pos.z;
        if (horiz < 1e-6 && Math.abs(dz) < 1e-6) continue;
        const t = dz < -1e-6 && horiz < 1e-4 ? 'p' : 'c';
        push(t, x, y, z, t === 'p' ? plunge : feed, oi);
      }
    }
  });
  if (mv.length) push('r', pos.x, pos.y, safe, 0, job.ops.length - 1);
  return mv;
}

export function moveStats(moves, start, machine) {
  let cut = 0, rapid = 0, time = 0;
  let p = start || { x: 0, y: 0, z: machine.safeZ };
  for (const mv of moves) {
    const L = Math.hypot(mv.x - p.x, mv.y - p.y, mv.z - p.z);
    if (mv.t === 'r') { rapid += L; time += L / (machine.rapid || 1500) * 60; }
    else { cut += L; time += L / Math.max(1, mv.f) * 60; }
    p = mv;
  }
  return { cut, rapid, time: time * 1.1 + 5 };
}

/** Hoofdfunctie: alle actieve bewerkingen → taken per frees + waarschuwingen. */
export function computeCAM(project) {
  const warnings = [];
  const jobs = [];
  const shapeMap = new Map(project.shapes.map((s) => [s.id, s]));
  const st = project.stock;

  if (st.w > project.machine.areaX || st.h > project.machine.areaY) {
    warnings.push({ level: 'warn', msg: `Je werkstuk (${st.w} × ${st.h} mm) is groter dan het werkgebied van de TTC450 (${project.machine.areaX} × ${project.machine.areaY} mm).` });
  }

  let cutThrough = null;
  const model = new StockModel(st);
  for (const op of project.operations) {
    if (op.enabled === false) continue;
    const opName = op.name || OP_TYPES[op.type]?.name;
    const warn = (msg, level = 'warn') => warnings.push({ level, msg, opId: op.id, opName });
    if (cutThrough) warn(`Deze bewerking komt na “${cutThrough}”. Als het stuk dan al los is, kan het verschuiven. Zet het uitzagen als laatste (pijltjes in de lijst).`, 'info');
    if (op.type === 'profile' && op.side === 'outside' && (op.depth || 0) >= st.t - 0.01) cutThrough = opName;
    const p = effectiveParams(op, project);
    if (!p) { warn('Kies een frees.'); continue; }
    const shapes = op.shapeIds.map((id) => shapeMap.get(id)).filter(Boolean);
    if (!shapes.length) { warn('Deze bewerking heeft geen vormen. Selecteer vormen en klik op “Gebruik selectie”.'); continue; }

    // controles voor beginners
    const depth = op.depth || 0;
    if (depth > st.t + 0.6) warn(`Diepte ${depth} mm is meer dan je materiaal (${st.t} mm) + 0,5 mm: je freest diep in je spoilboard.`);
    if (p.tool.fluteLen && depth > p.tool.fluteLen) warn(`Diepte ${depth} mm is groter dan de snijlengte van deze frees (${p.tool.fluteLen} mm). De schacht gaat schuren of breken.`);
    if (p.feed > project.machine.maxFeed) warn(`Voeding ${p.feed} mm/min is hoger dan de ingestelde maximale voeding (${project.machine.maxFeed}).`);
    if (op.type === 'profile' && op.side !== 'on' && depth >= st.t - 0.01 && !op.tabs?.enabled) warn('Je zaagt helemaal door zonder tabs. Je stuk komt los en kan de frees raken of wegschieten. Zet tabs aan of klem het stuk extra vast.', 'warn');
    if (op.type === 'profile' && op.tabs?.enabled && depth < st.t - 0.01) warn('Tabs hebben alleen zin als je helemaal doorzaagt (diepte ≥ materiaaldikte).', 'info');
    if (p.stepdown > p.tool.d * 1.0 && p.tool.type !== 'vbit') warn(`Diepte per laag (${p.stepdown} mm) is groter dan de diameter van de frees. Kans op afbreken.`);
    for (const s of shapes) {
      const b = worldBox(s);
      if (b.x < -0.01 || b.y < -0.01 || b.x + b.w > st.w + 0.01 || b.y + b.h > st.h + 0.01) {
        warn(`“${s.name}” ligt (deels) buiten je werkstuk.`, 'info');
      }
    }

    let cuts = [];
    try { cuts = opCuts(op, shapes, p, project, warn); }
    catch (e) { console.error(e); warn('Fout bij berekenen: ' + e.message); }
    if (!cuts.length) continue;

    // alleen frezen waar nog hout zit (rekening houdend met eerdere bewerkingen)
    const before = cuts.length;
    cuts = trimToMaterial(cuts, model, p.tool);
    if (!cuts.length) {
      warn(before ? 'Deze bewerking zou alleen door de lucht frezen: dit gebied is al weggefreesd door een eerdere bewerking. De diepte wordt gemeten vanaf de bovenkant van het hout; maak ze groter dan de vorige bewerking.' : 'Niets te frezen.');
      continue;
    }

    let job = jobs[jobs.length - 1];
    if (!job || job.tool.id !== p.tool.id) { job = { tool: p.tool, ops: [] }; jobs.push(job); }
    job.ops.push({ op, p, cuts, name: opName });
  }

  for (const job of jobs) {
    job.moves = buildMoves(job, project);
    job.stats = moveStats(job.moves, null, project.machine);
  }
  return { jobs, warnings, at: Date.now() };
}
