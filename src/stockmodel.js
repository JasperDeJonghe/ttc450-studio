// Materiaalmodel: hoogtekaart van het werkstuk die bijhoudt wat eerdere bewerkingen al hebben weggefreesd.
// Zo kan de CAM stukken freesbaan overslaan die alleen nog door de lucht gaan
// (bv. een pocket binnen een pocket) en kan de frees vlak boven het hout beginnen in plaats van boven de bovenkant.

const EPS = 0.02; // mm: kleiner verschil telt niet als materiaal

export class StockModel {
  constructor(stock) {
    this.t = stock.t;
    this.cell = Math.max(0.4, Math.max(stock.w, stock.h) / 400);
    this.nx = Math.ceil(stock.w / this.cell) + 1;
    this.ny = Math.ceil(stock.h / this.cell) + 1;
    this.H = new Float32Array(this.nx * this.ny); // 0 = bovenkant
    this.fpCache = new Map();
  }

  /** Voetafdruk van de frees: [di, dj, dz] per cel; dz = hoogte van de snijkant boven de punt. */
  footprint(tool) {
    const key = `${tool.type}|${tool.d}|${tool.angle}|${tool.tip}`;
    let fp = this.fpCache.get(key);
    if (fp) return fp;
    const c = this.cell, r = tool.d / 2;
    const reach = r + c * 0.5;
    const n = Math.ceil(reach / c);
    const tan = Math.tan(((tool.angle || 60) * Math.PI) / 360);
    const arr = [];
    for (let dj = -n; dj <= n; dj++) for (let di = -n; di <= n; di++) {
      const rho = Math.hypot(di * c, dj * c);
      if (rho > reach) continue;
      const rr = Math.min(rho, r);
      let dz = 0;
      if (tool.type === 'ball') dz = r - Math.sqrt(Math.max(0, r * r - rr * rr));
      else if (tool.type === 'vbit') dz = Math.max(0, rr - (tool.tip || 0) / 2) / tan;
      arr.push(di, dj, dz);
    }
    fp = new Float32Array(arr);
    this.fpCache.set(key, fp);
    return fp;
  }

  /** Raakt de frees met de punt op (x,y,z) nog materiaal? */
  touches(x, y, z, fp) {
    const { nx, ny, H, cell } = this;
    const ic = Math.round(x / cell), jc = Math.round(y / cell);
    for (let f = 0; f < fp.length; f += 3) {
      const i = ic + fp[f], j = jc + fp[f + 1];
      if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
      if (H[j * nx + i] > z + fp[f + 2] + EPS) return true;
    }
    return false;
  }

  /** Hoogste punt van het hout onder de frees (of -Infinity als er niets onder zit). */
  surfaceAt(x, y, fp) {
    const { nx, ny, H, cell } = this;
    const ic = Math.round(x / cell), jc = Math.round(y / cell);
    let top = -Infinity;
    for (let f = 0; f < fp.length; f += 3) {
      const i = ic + fp[f], j = jc + fp[f + 1];
      if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
      const h = H[j * nx + i];
      if (h > top) top = h;
    }
    return top;
  }

  stamp(x, y, z, fp) {
    const { nx, ny, H, cell } = this;
    const ic = Math.round(x / cell), jc = Math.round(y / cell);
    for (let f = 0; f < fp.length; f += 3) {
      const i = ic + fp[f], j = jc + fp[f + 1];
      if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
      const h = z + fp[f + 2];
      const k = j * nx + i;
      if (h < H[k]) H[k] = h;
    }
  }

  /** Bemonster een 3D-polylijn: [[x,y,z,isVertex]] met stappen van ongeveer `step`. */
  sample(pts, step) {
    const S = [[pts[0][0], pts[0][1], pts[0][2], true]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const n = Math.max(1, Math.ceil(L / step));
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        S.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, k === n]);
      }
    }
    return S;
  }

  /**
   * Knip een snede in stukken die echt hout raken. Korte stukjes lucht (< gap mm) worden
   * gewoon doorgefreesd om onnodig op- en neergaan te vermijden.
   * Geeft [{pts, top, first}] terug; top = hoogte van het hout bij het startpunt.
   */
  clip(pts, fp, gap) {
    const S = this.sample(pts, this.cell * 0.75);
    const n = S.length;
    const mat = new Uint8Array(n);
    for (let i = 0; i < n; i++) mat[i] = this.touches(S[i][0], S[i][1], S[i][2], fp) ? 1 : 0;

    // korte luchtgaten opvullen
    const dist = new Float64Array(n);
    for (let i = 1; i < n; i++) dist[i] = dist[i - 1] + Math.hypot(S[i][0] - S[i - 1][0], S[i][1] - S[i - 1][1], S[i][2] - S[i - 1][2]);
    let lastMat = -1;
    for (let i = 0; i < n; i++) {
      if (!mat[i]) continue;
      if (lastMat >= 0 && i - lastMat > 1 && dist[i] - dist[lastMat] < gap) for (let k = lastMat + 1; k < i; k++) mat[k] = 1;
      lastMat = i;
    }
    // één monster marge aan beide kanten
    const keep = new Uint8Array(n);
    for (let i = 0; i < n; i++) keep[i] = mat[i] || (i > 0 && mat[i - 1]) || (i < n - 1 && mat[i + 1]) ? 1 : 0;

    const pieces = [];
    let cur = null;
    for (let i = 0; i < n; i++) {
      if (!keep[i]) { cur = null; continue; }
      const s = S[i];
      if (!cur) {
        cur = { pts: [[s[0], s[1], s[2]]], first: i === 0, top: Math.min(0, this.surfaceAt(s[0], s[1], fp)) };
        pieces.push(cur);
      } else if (s[3] || i === n - 1 || !keep[i + 1]) {
        cur.pts.push([s[0], s[1], s[2]]);
      }
    }
    return { pieces: pieces.filter((p) => p.pts.length > 1), samples: S, keep };
  }

  /** Haal het materiaal weg langs de bewaarde monsters. */
  remove(samples, keep, fp) {
    for (let i = 0; i < samples.length; i++) if (keep[i]) this.stamp(samples[i][0], samples[i][1], samples[i][2], fp);
  }
}
