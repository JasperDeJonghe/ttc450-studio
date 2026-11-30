// 3D-voorbeeld: hoogtekaart van het eikenhouten werkstuk die door de frees wordt weggefreesd.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const OAK = { base: '#c9a26b', light: '#d8b585', dark: '#a87d4a', side: '#b8915c' };

function woodTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = OAK.base;
  g.fillRect(0, 0, 1024, 1024);
  // jaarringen / nerf in de lengterichting (X)
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 260; i++) {
    const y0 = rnd() * 1024;
    const amp = 4 + rnd() * 18, freq = 0.002 + rnd() * 0.006, ph = rnd() * 6.28;
    const dark = rnd() < 0.55;
    g.strokeStyle = dark ? `rgba(120,80,40,${0.05 + rnd() * 0.16})` : `rgba(235,205,160,${0.06 + rnd() * 0.14})`;
    g.lineWidth = 0.6 + rnd() * (dark ? 2.6 : 3.5);
    g.beginPath();
    for (let x = -10; x <= 1034; x += 8) {
      const y = y0 + Math.sin(x * freq + ph) * amp + Math.sin(x * freq * 3.1 + ph * 2) * amp * 0.25;
      x < 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.stroke();
  }
  // eiken "spiegels": korte lichte vlekjes
  for (let i = 0; i < 500; i++) {
    g.fillStyle = `rgba(240,215,170,${0.05 + rnd() * 0.1})`;
    g.fillRect(rnd() * 1024, rnd() * 1024, 4 + rnd() * 18, 1 + rnd() * 2);
  }
  // poriën
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = `rgba(90,60,30,${0.08 + rnd() * 0.15})`;
    g.fillRect(rnd() * 1024, rnd() * 1024, 1 + rnd() * 3, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class Sim3D {
  constructor(host) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 10000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.addEventListener('change', () => { this.dirty = true; });

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x50463c, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-150, 300, 200);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.4);
    fill.position.set(200, 120, -150);
    this.scene.add(fill);

    this.tex = woodTexture();
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.pathGroup = new THREE.Group();
    this.scene.add(this.pathGroup);
    this.tool = new THREE.Group();
    this.scene.add(this.tool);

    this.active = false;
    this.playing = false;
    this.speed = 20; // mm per seconde sim
    this.s = 0;
    this.onProgress = null;
    this.showPaths = true;
    this.showRapids = false;

    new ResizeObserver(() => this.resize()).observe(host);
    this.loop = this.loop.bind(this);
    this.last = performance.now();
    requestAnimationFrame(this.loop);
  }

  setTheme(dark) {
    this.dark = dark;
    this.scene.background = new THREE.Color(dark ? '#161616' : '#eeeeee');
    if (this.bed) this.bed.material.color.set(dark ? '#242424' : '#d6d6d6');
    this.dirty = true;
  }

  resize() {
    const r = this.host.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    this.renderer.setSize(r.width, r.height);
    this.camera.aspect = r.width / r.height;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  /** Laad werkstuk + taken. */
  load(project, cam, accent) {
    this.project = project;
    this.accent = accent || '#1f4dff';
    const st = project.stock;
    const changedStock = !this.st || this.st.w !== st.w || this.st.h !== st.h || this.st.t !== st.t;
    this.st = { ...st };

    // tijdlijn van alle bewegingen
    const moves = [];
    let p = { x: 0, y: 0, z: project.machine.safeZ };
    const cum = [0];
    for (const job of cam.jobs) {
      for (const mv of job.moves) {
        const L = Math.hypot(mv.x - p.x, mv.y - p.y, mv.z - p.z);
        moves.push({ ...mv, tool: job.tool, from: p, L });
        cum.push(cum[cum.length - 1] + L);
        p = mv;
      }
    }
    this.moves = moves;
    this.cum = cum;
    this.total = cum[cum.length - 1];

    this.buildStock(changedStock);
    this.buildPaths();
    this.reset();
    if (changedStock || !this.framed) this.frame();
    this.seek(this.total); // standaard: eindresultaat tonen
  }

  frame() {
    const st = this.st;
    const d = Math.max(st.w, st.h);
    this.controls.target.set(st.w / 2, -st.t / 2, -st.h / 2);
    this.camera.position.set(st.w / 2 + d * 0.35, d * 1.45, -st.h / 2 + d * 1.75);
    this.camera.near = d / 200; this.camera.far = d * 50;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.framed = true;
    this.dirty = true;
  }

  view(kind) {
    const st = this.st, d = Math.max(st.w, st.h);
    const tx = st.w / 2, tz = -st.h / 2;
    this.controls.target.set(tx, -st.t / 2, tz);
    if (kind === 'top') this.camera.position.set(tx, d * 2.6, tz + 0.01);
    else if (kind === 'front') this.camera.position.set(tx, d * 0.35, tz + d * 2.4);
    else if (kind === 'side') this.camera.position.set(tx + d * 2.4, d * 0.45, tz);
    else return this.frame();
    this.controls.update();
    this.dirty = true;
  }

  buildStock() {
    const st = this.st;
    for (const c of [...this.group.children]) { c.geometry?.dispose(); this.group.remove(c); }
    const maxN = 600;
    const cell = Math.max(0.2, Math.max(st.w, st.h) / maxN);
    const nx = Math.max(2, Math.round(st.w / cell) + 1), ny = Math.max(2, Math.round(st.h / cell) + 1);
    this.grid = { nx, ny, cx: st.w / (nx - 1), cy: st.h / (ny - 1) };
    this.H = new Float32Array(nx * ny);

    // bovenvlak
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2), col = new Float32Array(nx * ny * 3);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      pos[k * 3] = i * this.grid.cx; pos[k * 3 + 1] = 0; pos[k * 3 + 2] = -j * this.grid.cy;
      uv[k * 2] = (i * this.grid.cx) / 220; uv[k * 2 + 1] = (j * this.grid.cy) / 220;
      col[k * 3] = col[k * 3 + 1] = col[k * 3 + 2] = 1;
    }
    const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
    let q = 0;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx[q++] = a; idx[q++] = b; idx[q++] = c; idx[q++] = b; idx[q++] = d; idx[q++] = c;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ map: this.tex, vertexColors: true, roughness: 0.78, metalness: 0 });
    this.top = new THREE.Mesh(g, mat);
    this.group.add(this.top);

    // zijkanten (rok)
    const per = 2 * (nx - 1) + 2 * (ny - 1) + 1;
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(per * 2 * 3), 3));
    sg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(per * 2 * 2), 2));
    const sidx = [];
    for (let i = 0; i < per - 1; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; sidx.push(a, b, c, b, d, c); }
    sg.setIndex(sidx);
    this.sideMat = new THREE.MeshStandardMaterial({ map: this.tex, color: OAK.side, roughness: 0.85, side: THREE.DoubleSide });
    this.sides = new THREE.Mesh(sg, this.sideMat);
    this.group.add(this.sides);
    this.perimeter = [];
    for (let i = 0; i < nx; i++) this.perimeter.push([i, 0]);
    for (let j = 1; j < ny; j++) this.perimeter.push([nx - 1, j]);
    for (let i = nx - 2; i >= 0; i--) this.perimeter.push([i, ny - 1]);
    for (let j = ny - 2; j >= 0; j--) this.perimeter.push([0, j]);

    // onderkant
    const bottom = new THREE.Mesh(new THREE.PlaneGeometry(st.w, st.h), new THREE.MeshStandardMaterial({ color: OAK.dark, side: THREE.DoubleSide }));
    bottom.rotation.x = -Math.PI / 2; bottom.position.set(st.w / 2, -st.t, -st.h / 2);
    this.group.add(bottom);

    // spoilboard / bed
    if (!this.bed) {
      this.bed = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: '#d6d6d6', roughness: 1 }));
      this.bed.rotation.x = -Math.PI / 2;
      this.scene.add(this.bed);
      this.gridHelper = new THREE.GridHelper(1, 1, 0x999999, 0xbbbbbb);
      this.scene.add(this.gridHelper);
    }
    this.bed.material.color.set(this.dark ? '#242424' : '#d6d6d6');
    const bs = Math.max(st.w, st.h) * 2.2;
    this.bed.scale.set(bs, bs, 1);
    this.bed.position.set(st.w / 2, -st.t - 0.05, -st.h / 2);
    this.scene.remove(this.gridHelper);
    this.gridHelper = new THREE.GridHelper(Math.ceil(bs / 10) * 10, Math.ceil(bs / 10), 0x8a8a8a, 0xb5b5b5);
    this.gridHelper.material.transparent = true; this.gridHelper.material.opacity = 0.35;
    this.gridHelper.position.set(st.w / 2, -st.t - 0.02, -st.h / 2);
    this.scene.add(this.gridHelper);
    this.updateSides();
  }

  buildPaths() {
    for (const c of [...this.pathGroup.children]) { c.geometry.dispose(); this.pathGroup.remove(c); }
    const cut = [], rapid = [];
    for (const mv of this.moves) {
      const arr = mv.t === 'r' ? rapid : cut;
      arr.push(mv.from.x, mv.from.z + 0.05, -mv.from.y, mv.x, mv.z + 0.05, -mv.y);
    }
    const mk = (arr, color, opacity, dashed) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      const m = dashed
        ? new THREE.LineDashedMaterial({ color, dashSize: 2, gapSize: 2, transparent: true, opacity })
        : new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: true });
      const l = new THREE.LineSegments(g, m);
      if (dashed) l.computeLineDistances();
      return l;
    };
    this.cutLines = mk(cut, this.accent, 0.35);
    this.rapidLines = mk(rapid, '#777777', 0.6, true);
    this.cutLines.visible = this.showPaths;
    this.rapidLines.visible = this.showRapids;
    this.pathGroup.add(this.cutLines, this.rapidLines);
    this.dirty = true;
  }

  setVisibility({ paths, rapids }) {
    if (paths != null) { this.showPaths = paths; if (this.cutLines) this.cutLines.visible = paths; }
    if (rapids != null) { this.showRapids = rapids; if (this.rapidLines) this.rapidLines.visible = rapids; }
    this.dirty = true;
  }

  buildTool(tool) {
    if (this.toolKey === tool.id + tool.d + tool.type + tool.angle) return;
    this.toolKey = tool.id + tool.d + tool.type + tool.angle;
    for (const c of [...this.tool.children]) { c.geometry.dispose(); this.tool.remove(c); }
    const steel = new THREE.MeshStandardMaterial({ color: '#c8c8c8', metalness: 0.85, roughness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: '#2a2a2a', metalness: 0.4, roughness: 0.5 });
    const r = tool.d / 2;
    const fl = Math.max(4, tool.fluteLen || 10);
    if (tool.type === 'vbit') {
      const h = Math.max(0.5, (r - (tool.tip || 0) / 2) / Math.tan(((tool.angle || 60) * Math.PI) / 360));
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(r, Math.max(0.02, (tool.tip || 0) / 2), h, 24), steel);
      cone.position.y = h / 2;
      const shank = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 25, 24), steel);
      shank.position.y = h + 12.5;
      this.tool.add(cone, shank);
    } else {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, fl, 24), steel);
      body.position.y = fl / 2;
      if (tool.type === 'ball') {
        const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 12), steel);
        ball.position.y = r; body.position.y = fl / 2 + r * 0.01;
        this.tool.add(ball);
      }
      const shank = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 25, 24), steel);
      shank.position.y = fl + 12.5;
      this.tool.add(body, shank);
    }
    const collet = new THREE.Mesh(new THREE.CylinderGeometry(6, 8, 14, 32), dark);
    collet.position.y = fl + 22;
    this.tool.add(collet);
  }

  // ---------- simulatie
  reset() {
    this.H.fill(0);
    this.s = 0; this.mi = 0;
    this.dirtyBox = [0, 0, this.grid.nx - 1, this.grid.ny - 1];
    this.flush(true);
  }

  footprint(tool) {
    const key = `${tool.id}|${tool.d}|${tool.type}|${tool.angle}|${tool.tip}`;
    if (this.fpKey === key) return this.fp;
    const { cx, cy } = this.grid;
    const r = tool.d / 2;
    const ri = Math.ceil(r / cx) + 1, rj = Math.ceil(r / cy) + 1;
    const fp = [];
    const tan = Math.tan(((tool.angle || 60) * Math.PI) / 360);
    for (let dj = -rj; dj <= rj; dj++) for (let di = -ri; di <= ri; di++) {
      const rho = Math.hypot(di * cx, dj * cy);
      if (rho > r + Math.min(cx, cy) * 0.35) continue;
      let dz = 0;
      const rr = Math.min(rho, r);
      if (tool.type === 'ball') dz = r - Math.sqrt(Math.max(0, r * r - rr * rr));
      else if (tool.type === 'vbit') dz = Math.max(0, rr - (tool.tip || 0) / 2) / tan;
      fp.push(di, dj, dz);
    }
    this.fp = new Float32Array(fp);
    this.fpKey = key;
    return this.fp;
  }

  stampSegment(a, b, tool) {
    if (a.z >= 0 && b.z >= 0) return;
    const { nx, ny, cx, cy } = this.grid;
    const fp = this.footprint(tool);
    const L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const step = Math.min(cx, cy) * 0.6;
    const n = Math.max(1, Math.ceil(L / step));
    const H = this.H, floor = -this.st.t - 0.4;
    const db = this.dirtyBox || [Infinity, Infinity, -Infinity, -Infinity];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
      if (z >= 0) continue;
      const ic = Math.round(x / cx), jc = Math.round(y / cy);
      for (let f = 0; f < fp.length; f += 3) {
        const i = ic + fp[f], j = jc + fp[f + 1];
        if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
        const h = Math.max(floor, z + fp[f + 2]);
        const id = j * nx + i;
        if (h < H[id]) {
          H[id] = h;
          if (i < db[0]) db[0] = i; if (j < db[1]) db[1] = j; if (i > db[2]) db[2] = i; if (j > db[3]) db[3] = j;
        }
      }
    }
    this.dirtyBox = db;
  }

  /** Simuleer tot afstand s (mm langs het pad). */
  advanceTo(s) {
    s = Math.max(0, Math.min(this.total, s));
    if (s < this.s) { this.reset(); }
    while (this.mi < this.moves.length) {
      const mv = this.moves[this.mi];
      const start = this.cum[this.mi], end = this.cum[this.mi + 1];
      if (start >= s) break;
      const from = this.s > start ? lerp(mv.from, mv, (this.s - start) / Math.max(1e-9, mv.L)) : mv.from;
      const tEnd = Math.min(1, (s - start) / Math.max(1e-9, mv.L));
      const to = lerp(mv.from, mv, tEnd);
      if (mv.t !== 'r') this.stampSegment(from, to, mv.tool);
      if (end <= s) this.mi++;
      else break;
    }
    this.s = s;
    // gereedschap positie
    const i = Math.min(this.mi, this.moves.length - 1);
    if (i >= 0 && this.moves.length) {
      const mv = this.moves[i];
      const p = lerp(mv.from, mv, Math.max(0, Math.min(1, (s - this.cum[i]) / Math.max(1e-9, mv.L))));
      this.buildTool(mv.tool);
      this.tool.position.set(p.x, p.z, -p.y);
      this.tool.visible = true;
      this.current = { ...p, move: mv };
    } else this.tool.visible = false;
    this.onProgress?.(this.s, this.total, this.current);
  }

  seek(s) { this.advanceTo(s); this.flush(true); }

  flush(force) {
    const db = this.dirtyBox;
    if (!db || db[0] > db[2]) { this.dirty = true; return; }
    const now = performance.now();
    if (!force && now - (this.lastFlush || 0) < 90) return;
    this.lastFlush = now;
    const { nx } = this.grid;
    const pos = this.top.geometry.attributes.position.array;
    const col = this.top.geometry.attributes.color.array;
    const t = this.st.t;
    for (let j = db[1]; j <= db[3]; j++) for (let i = db[0]; i <= db[2]; i++) {
      const k = j * nx + i;
      const h = Math.max(this.H[k], -t);
      pos[k * 3 + 1] = h;
      // dieper = iets donkerder (eindhout / schaduw van de groef), door = bed
      const through = this.H[k] <= -t + 0.01;
      const c = through ? 0.35 : 1 - Math.min(0.22, (-h / Math.max(1, t)) * 0.35);
      col[k * 3] = c; col[k * 3 + 1] = through ? 0.35 : c * 0.97; col[k * 3 + 2] = through ? 0.35 : c * 0.93;
    }
    this.top.geometry.attributes.position.needsUpdate = true;
    this.top.geometry.attributes.color.needsUpdate = true;
    this.top.geometry.computeVertexNormals();
    this.top.geometry.computeBoundingSphere();
    this.updateSides();
    this.dirtyBox = [Infinity, Infinity, -Infinity, -Infinity];
    this.dirty = true;
  }

  updateSides() {
    if (!this.sides) return;
    const { nx, cx, cy } = this.grid;
    const pos = this.sides.geometry.attributes.position.array;
    const uv = this.sides.geometry.attributes.uv.array;
    const t = this.st.t;
    let u = 0;
    this.perimeter.forEach(([i, j], n) => {
      const x = i * cx, z = -j * cy;
      const h = Math.max(this.H[j * nx + i], -t);
      pos.set([x, h, z, x, -t, z], n * 6);
      if (n > 0) { const [pi, pj] = this.perimeter[n - 1]; u += Math.hypot((i - pi) * cx, (j - pj) * cy); }
      uv.set([u / 220, (h + t) / 220 + 0.3, u / 220, 0.3], n * 4);
    });
    this.sides.geometry.attributes.position.needsUpdate = true;
    this.sides.geometry.attributes.uv.needsUpdate = true;
    this.sides.geometry.computeVertexNormals();
    this.sides.geometry.computeBoundingSphere();
  }

  play() { if (this.s >= this.total) this.reset(); this.playing = true; }
  pause() { this.playing = false; this.flush(true); }

  loop(now) {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.active) return;
    if (this.playing && this.moves?.length) {
      // snelheid: speed × echte voeding (mm/s) benadering via vaste mm/s
      const mv = this.moves[Math.min(this.mi, this.moves.length - 1)];
      const realRate = mv.t === 'r' ? 25 : Math.max(1, mv.f) / 60;
      this.advanceTo(this.s + realRate * this.speed * dt);
      this.flush(false);
      if (this.s >= this.total) { this.playing = false; this.flush(true); this.onEnd?.(); }
    }
    const moved = this.controls.update();
    if (this.dirty || moved || this.playing) {
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
  }
}

function lerp(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}
