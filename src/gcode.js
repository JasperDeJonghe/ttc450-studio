// Freesbanen → G-code voor GRBL (TTC450 / MKS DLC32).
import { MATERIALS } from './materials.js';
import { OP_TYPES } from './cam.js';

const f3 = (v) => {
  const s = (+v).toFixed(3).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
};

/** Verschuiving van projectcoördinaten (linksonder werkstuk, bovenkant = 0) naar werkcoördinaten. */
export function workOffset(project) {
  const st = project.stock;
  return {
    x: st.originXY === 'center' ? -st.w / 2 : 0,
    y: st.originXY === 'center' ? -st.h / 2 : 0,
    z: st.originZ === 'bottom' ? st.t : 0,
  };
}

export function spindleS(rpm, machine) {
  const s = (rpm / (machine.maxRpm || 8000)) * (machine.sMax || 1000);
  return Math.round(Math.max(0, Math.min(machine.sMax || 1000, s)));
}

export function jobToGcode(job, project, index = 0, total = 1) {
  const m = project.machine, st = project.stock;
  const o = workOffset(project);
  const safe = f3((m.safeZ || 5) + o.z);
  const L = [];
  L.push(`(TTC450 Studio · ${project.name})`);
  L.push(`(Taak ${index + 1} van ${total}: ${job.tool.name})`);
  L.push(`(Materiaal: ${MATERIALS[st.material]?.name || st.material}, ${st.w} x ${st.h} x ${st.t} mm)`);
  L.push(`(Nulpunt XY: ${st.originXY === 'center' ? 'midden werkstuk' : 'linksonder werkstuk'}, Z: ${st.originZ === 'bottom' ? 'onderkant (spoilboard)' : 'bovenkant werkstuk'})`);
  L.push(`(Bewerkingen: ${job.ops.map((e) => e.name).join(', ')})`);
  L.push('G21 (millimeters)');
  L.push('G90 (absolute coordinaten)');
  L.push('G17 G94');
  L.push(`G0 Z${safe}`);
  let rpm = null, feed = null, lastOi = -1;
  let cx = null, cy = null, cz = null;
  for (const mv of job.moves) {
    if (mv.oi !== lastOi) {
      const e = job.ops[mv.oi];
      L.push(`(--- ${e.name}: ${OP_TYPES[e.op.type]?.name || ''} ---)`);
      if (e.p.rpm !== rpm) {
        rpm = e.p.rpm;
        L.push(`M3 S${spindleS(rpm, m)} (spindel aan, ${rpm} tpm)`);
        if (lastOi === -1) L.push(`G4 P${m.spinup ?? 3} (wachten tot spindel op toeren is)`);
      }
      lastOi = mv.oi;
    }
    const x = mv.x + o.x, y = mv.y + o.y, z = mv.z + o.z;
    let w = mv.t === 'r' ? 'G0' : 'G1';
    if (cx === null || Math.abs(x - cx) > 5e-4) w += ' X' + f3(x);
    if (cy === null || Math.abs(y - cy) > 5e-4) w += ' Y' + f3(y);
    if (cz === null || Math.abs(z - cz) > 5e-4) w += ' Z' + f3(z);
    if (w.length <= 2) continue;
    if (mv.t !== 'r' && mv.f !== feed) { feed = mv.f; w += ' F' + Math.round(feed); }
    L.push(w);
    cx = x; cy = y; cz = z;
  }
  if (cz === null || Math.abs(cz - (+safe)) > 5e-4) L.push(`G0 Z${safe}`);
  L.push('M5 (spindel uit)');
  L.push('G0 X0 Y0 (terug naar nulpunt)');
  L.push('M2');
  return L.join('\n') + '\n';
}

/** Regels klaarmaken om te streamen: commentaar en lege regels weg. */
export function streamLines(gcode) {
  return gcode.split('\n')
    .map((l) => l.replace(/\(.*?\)/g, '').replace(/;.*$/, '').trim())
    .filter(Boolean);
}

export function downloadText(name, text, type = 'text/plain') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

export function safeFileName(s) {
  return String(s || 'project').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '') || 'project';
}
