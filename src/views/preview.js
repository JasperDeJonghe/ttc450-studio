// Paneel "Voorbeeld": 3D-simulatie bedienen, statistieken, G-code downloaden.
import { store } from '../state.js';
import { jobToGcode, downloadText, safeFileName } from '../gcode.js';
import { esc, fmt, fmtTime, setHTML } from '../ui.js';

export function renderPreviewLeft(el) {
  const cam = store.cam;
  const P = store.project;
  if (!cam || !cam.jobs.length) {
    setHTML(el, `<section><h3>Nog niets te tonen</h3><p class="muted">Maak eerst een bewerking in stap 2. Daarna zie je hier hoe je hout eruit komt te zien.</p></section>
      ${warnHTML(cam)}`);
    return;
  }
  const total = cam.jobs.reduce((a, j) => a + j.stats.time, 0);
  setHTML(el, `
    <section>
      <h3>Overzicht</h3>
      <dl class="stats">
        <dt>Geschatte tijd</dt><dd>${fmtTime(total)}</dd>
        <dt>Freesweg</dt><dd>${fmt(cam.jobs.reduce((a, j) => a + j.stats.cut, 0) / 1000, 2)} m</dd>
        <dt>Taken</dt><dd>${cam.jobs.length}</dd>
      </dl>
    </section>
    <section>
      <h3>Taken</h3>
      <p class="muted small">Eén taak per frees. Tussen taken wissel je de frees en stel je Z opnieuw op nul.</p>
      <ol class="joblist">${cam.jobs.map((j, i) => `
        <li><span class="nm">${esc(j.tool.name)}</span>
        <span class="meta">${j.ops.map((e) => esc(e.name)).join(', ')} · ${fmtTime(j.stats.time)}</span>
        <button class="link" data-act="dl" data-i="${i}">G-code downloaden (.nc)</button></li>`).join('')}
      </ol>
      ${cam.jobs.length > 1 ? '<button class="link" data-act="dlall">Alle taken downloaden</button>' : ''}
    </section>
    ${warnHTML(cam)}
    <section class="tips">
      <h3>Materiaal</h3>
      <p class="muted small">${esc(P.stock.w)} × ${esc(P.stock.h)} × ${esc(P.stock.t)} mm. Donkere plekken zijn helemaal doorgezaagd.</p>
    </section>`);
}

function warnHTML(cam) {
  const w = cam?.warnings || [];
  if (!w.length) return '<section class="warns"><h3>Controle</h3><p class="ok">Geen problemen gevonden.</p></section>';
  return `<section class="warns"><h3>Controle</h3>${w.map((x) => `<p class="${x.level}">${x.opName ? `<b>${esc(x.opName)}:</b> ` : ''}${esc(x.msg)}</p>`).join('')}</section>`;
}

export function bindPreviewLeft(el) {
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a || !store.cam) return;
    const P = store.project;
    const jobs = store.cam.jobs;
    const one = (i) => downloadText(`${safeFileName(P.name)}${jobs.length > 1 ? `_taak${i + 1}_${safeFileName(jobs[i].tool.name.split(' · ')[0])}` : ''}.nc`, jobToGcode(jobs[i], P, i, jobs.length));
    if (a.dataset.act === 'dl') one(+a.dataset.i);
    if (a.dataset.act === 'dlall') jobs.forEach((_, i) => setTimeout(() => one(i), i * 300));
  });
}

export function renderPreviewRight(el, sim) {
  setHTML(el, `
    <section>
      <h3>Simulatie</h3>
      <div class="btnrow">
        <button class="btn primary" data-act="play">${sim.playing ? 'Pauze' : 'Afspelen'}</button>
        <button class="btn" data-act="restart">Opnieuw</button>
        <button class="btn" data-act="end">Eindresultaat</button>
      </div>
      <label class="field wide"><span class="lab">Voortgang</span><input type="range" class="range" data-act="scrub" min="0" max="1000" value="${sim.total ? Math.round((sim.s / sim.total) * 1000) : 0}"></label>
      <label class="field wide"><span class="lab">Snelheid <span class="speedv">${sim.speed}×</span></span><input type="range" class="range" data-act="speed" min="0" max="100" value="${Math.round(Math.log(sim.speed) / Math.log(500) * 100)}"></label>
      <p class="simpos mono small"></p>
    </section>
    <section>
      <h3>Weergave</h3>
      <label class="check"><input type="checkbox" data-act="paths" ${sim.showPaths ? 'checked' : ''}> Freesbanen</label>
      <label class="check"><input type="checkbox" data-act="rapids" ${sim.showRapids ? 'checked' : ''}> Verplaatsingen boven het hout (stippel)</label>
      <div class="btnrow">
        <button class="btn" data-act="view" data-v="iso">3D</button>
        <button class="btn" data-act="view" data-v="top">Boven</button>
        <button class="btn" data-act="view" data-v="front">Voor</button>
        <button class="btn" data-act="view" data-v="side">Zij</button>
      </div>
      <p class="muted small">Slepen = draaien, rechtermuisknop = verschuiven, scrollen = zoomen.</p>
    </section>`);
}

export function bindPreviewRight(el, sim) {
  const update = () => {
    const r = el.querySelector('[data-act="scrub"]');
    if (r && document.activeElement !== r) r.value = sim.total ? Math.round((sim.s / sim.total) * 1000) : 0;
    const pb = el.querySelector('[data-act="play"]');
    if (pb) pb.textContent = sim.playing ? 'Pauze' : 'Afspelen';
    const sp = el.querySelector('.simpos');
    if (sp && sim.current) {
      const c = sim.current;
      sp.textContent = `X ${fmt(c.x, 2)}  Y ${fmt(c.y, 2)}  Z ${fmt(c.z, 2)}${c.move ? (c.move.t === 'r' ? '  · verplaatsen' : `  · F${Math.round(c.move.f)}`) : ''}`;
    }
  };
  sim.onProgress = (() => { let t = 0; return () => { const n = performance.now(); if (n - t > 100) { t = n; update(); } }; })();
  sim.onEnd = update;
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const act = a.dataset.act;
    if (act === 'play') { sim.playing ? sim.pause() : sim.play(); update(); }
    if (act === 'restart') { sim.reset(); sim.play(); update(); }
    if (act === 'end') { sim.pause(); sim.seek(sim.total); update(); }
    if (act === 'view') sim.view(a.dataset.v);
  });
  el.addEventListener('input', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    if (a.dataset.act === 'scrub') { sim.pause(); sim.seek((+a.value / 1000) * sim.total); update(); }
    if (a.dataset.act === 'speed') {
      sim.speed = Math.max(1, Math.round(Math.pow(500, +a.value / 100)));
      el.querySelector('.speedv').textContent = sim.speed + '×';
    }
  });
  el.addEventListener('change', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    if (a.dataset.act === 'paths') sim.setVisibility({ paths: a.checked });
    if (a.dataset.act === 'rapids') sim.setVisibility({ rapids: a.checked });
  });
}
