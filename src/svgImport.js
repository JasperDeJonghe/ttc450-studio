// SVG-bestanden importeren naar een vorm met paden in mm.
import { parsePathD, transformPaths, bbox } from './geometry.js';
import { newShape } from './shapes.js';

const UNIT_MM = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, '': 25.4 / 96 };

function lenMM(v) {
  const m = /^\s*([\d.eE+-]+)\s*([a-z%]*)\s*$/.exec(v || '');
  if (!m || m[2] === '%') return null;
  const f = UNIT_MM[m[2]];
  return f ? parseFloat(m[1]) * f : null;
}

function elementToD(el) {
  const g = (a) => parseFloat(el.getAttribute(a)) || 0;
  switch (el.tagName.toLowerCase()) {
    case 'path': return el.getAttribute('d') || '';
    case 'rect': {
      const x = g('x'), y = g('y'), w = g('width'), h = g('height');
      let rx = el.hasAttribute('rx') ? g('rx') : null, ry = el.hasAttribute('ry') ? g('ry') : null;
      if (rx == null) rx = ry ?? 0; if (ry == null) ry = rx;
      rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      if (!rx && !ry) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
      return `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`;
    }
    case 'circle': {
      const cx = g('cx'), cy = g('cy'), r = g('r');
      return `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`;
    }
    case 'ellipse': {
      const cx = g('cx'), cy = g('cy'), rx = g('rx'), ry = g('ry');
      return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
    }
    case 'line': return `M${g('x1')} ${g('y1')}L${g('x2')} ${g('y2')}`;
    case 'polyline': case 'polygon': {
      const nums = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
      if (nums.length < 4) return '';
      let d = `M${nums[0]} ${nums[1]}`;
      for (let i = 2; i + 1 < nums.length; i += 2) d += `L${nums[i]} ${nums[i + 1]}`;
      return el.tagName.toLowerCase() === 'polygon' ? d + 'Z' : d;
    }
  }
  return '';
}

/**
 * @returns {{shape, info}} shape met paden genormaliseerd naar (0,0), info met originele maat
 */
export function importSVG(text, filename = 'import.svg') {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const src = doc.querySelector('svg');
  if (!src || doc.querySelector('parsererror')) throw new Error('Dit lijkt geen geldig SVG-bestand.');

  // eenheden: mm per gebruikerseenheid
  const vb = (src.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const wMM = lenMM(src.getAttribute('width'));
  const hMM = lenMM(src.getAttribute('height'));
  let mmPerUnit = 25.4 / 96;
  if (vb.length === 4 && vb[2] > 0) {
    if (wMM) mmPerUnit = wMM / vb[2];
    else if (hMM) mmPerUnit = hMM / vb[3];
  }

  // Tijdelijk in de pagina zetten zodat de browser transformaties (ook CSS) kan uitrekenen
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-10000px;top:0;width:10px;height:10px;overflow:hidden;visibility:hidden';
  const svg = document.importNode(src, true);
  svg.removeAttribute('width'); svg.removeAttribute('height');
  svg.removeAttribute('viewBox');
  svg.setAttribute('width', '10'); svg.setAttribute('height', '10');
  host.appendChild(svg);
  document.body.appendChild(host);

  const paths = [];
  try {
    const ref = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    svg.insertBefore(ref, svg.firstChild);
    const refInv = ref.getScreenCTM().inverse();
    const els = svg.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon');
    for (const el of els) {
      if (el.closest('defs,clipPath,mask,symbol,marker,pattern')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none') continue;
      const d = elementToD(el);
      if (!d) continue;
      const ctm = el.getScreenCTM();
      if (!ctm) continue;
      const m = refInv.multiply(ctm);
      const mat = [m.a, m.b, m.c, m.d, m.e, m.f];
      const scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) * mmPerUnit || 1;
      const local = parsePathD(d, 0.03 / scale);
      for (const p of transformPaths(local, mat)) {
        // naar mm en Y omdraaien
        p.pts = p.pts.map(([x, y]) => [x * mmPerUnit, -y * mmPerUnit]);
        paths.push(p);
      }
    }
  } finally {
    host.remove();
  }
  if (!paths.length) throw new Error('Geen lijnen gevonden. Tip: zet tekst in je tekenprogramma eerst om naar paden ("Object naar pad").');

  const b = bbox(paths);
  for (const p of paths) p.pts = p.pts.map(([x, y]) => [x - b.x, y - b.y]);
  const shape = newShape('path', { paths }, 0, 0);
  shape.name = filename.replace(/\.svg$/i, '');
  return { shape, info: { w: b.w, h: b.h, count: paths.length, hasText: !!svg.querySelector('text') } };
}
