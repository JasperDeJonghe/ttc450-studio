// Tabblad "Machine": verbinden, bewegen, nulpunt, taak uitvoeren, console.
import { store, on } from '../state.js';
import { Grbl, STATE_NL } from '../grbl.js';
import { jobToGcode, streamLines, workOffset, spindleS } from '../gcode.js';
import { esc, fmt, fmtTime, toast } from '../ui.js';

export const grbl = new Grbl();

const CHECKS = [
  ['clamp', 'Werkstuk ligt plat en zit stevig vast (klemmen buiten het freesgebied)'],
  ['bit', 'De juiste frees zit in de spantang en is goed aangedraaid'],
  ['xy', 'X/Y-nulpunt ingesteld op de juiste hoek van het werkstuk'],
  ['z', 'Z-nulpunt ingesteld op de bovenkant (papiermethode of sonde)'],
  ['frame', 'Omtrek afgetast: de frees blijft binnen het werkstuk en raakt geen klemmen'],
  ['safety', 'Veiligheidsbril op, gehoorbescherming, haren en mouwen weg'],
];

const ui = { step: 1, jogFeed: 800, jobIndex: 0, checks: {}, plate: 15, spinRpm: 5000, log: [], lastJob: null };

export function initMachine(el) {
  el.innerHTML = `
  <div class="mcols">
    <div class="mcol">
      <section>
        <h3>Verbinding</h3>
        <div id="m-unsupported" class="warns" hidden><p class="warn">Je browser ondersteunt geen Web Serial. Open deze pagina in <b>Chrome</b> of <b>Edge</b> op een computer om de machine aan te sturen. Je kunt wel G-code downloaden in stap 3.</p></div>
        <div class="btnrow">
          <button class="btn primary" data-act="connect" id="m-connect">Verbinden via USB</button>
          <label class="field inline"><span class="lab">Baud</span><span class="inp"><select id="m-baud"><option>115200</option><option>250000</option><option>57600</option></select></span></label>
        </div>
        <p class="muted small">Sluit de TTC450 met USB aan, zet de machine aan en kies in het venster de poort (meestal “USB-SERIAL CH340” of “CP210x”). Sluit eerst andere programma’s zoals Candle of LaserGRBL, anders is de poort bezet.</p>
      </section>
      <section>
        <h3>Positie</h3>
        <p class="mstate" id="m-state">Niet verbonden</p>
        <p class="mstatehelp muted small" id="m-statehelp"></p>
        <table class="dro">
          <tr><th>X</th><td id="m-x">0,000</td><td class="mpos" id="m-mx"></td></tr>
          <tr><th>Y</th><td id="m-y">0,000</td><td class="mpos" id="m-my"></td></tr>
          <tr><th>Z</th><td id="m-z">0,000</td><td class="mpos" id="m-mz"></td></tr>
        </table>
        <p class="muted small" id="m-fs">Voeding 0 · Spindel 0</p>
        <p class="muted small">Groot = werkpositie (t.o.v. jouw nulpunt). Klein = machinepositie.</p>
        <div class="btnrow">
          <button class="btn" data-act="unlock" data-tip="Heft een alarm op ($X). Alleen doen als je zeker weet dat de machine veilig staat.">Ontgrendelen</button>
          <button class="btn" data-act="home" data-tip="Machine zoekt de eindschakelaars op ($H). Alleen als je TTC450 eindschakelaars heeft.">Homen</button>
          <button class="btn" data-act="reset" data-tip="Zachte reset (Ctrl-X). Stopt alles.">Reset</button>
        </div>
      </section>
      <section>
        <h3>Spindel testen</h3>
        <div class="btnrow">
          <label class="field inline"><span class="lab">Toerental</span><span class="inp"><input type="number" id="m-rpm" value="${ui.spinRpm}" step="500"><span class="unit">tpm</span></span></label>
          <button class="btn" data-act="spin-on">Aan</button>
          <button class="btn" data-act="spin-off">Uit</button>
        </div>
      </section>
    </div>

    <div class="mcol">
      <section>
        <h3>Bewegen (joggen)</h3>
        <div class="jog">
          <div class="jogxy">
            <span></span><button data-jog="Y" data-dir="1">Y+</button><span></span>
            <button data-jog="X" data-dir="-1">X−</button><span class="jogc">XY</span><button data-jog="X" data-dir="1">X+</button>
            <span></span><button data-jog="Y" data-dir="-1">Y−</button><span></span>
          </div>
          <div class="jogz">
            <button data-jog="Z" data-dir="1">Z+</button>
            <span class="jogc">Z</span>
            <button data-jog="Z" data-dir="-1">Z−</button>
          </div>
        </div>
        <div class="jogsteps" id="m-steps">
          <span class="lab">Stap</span>
          ${[0.1, 1, 5, 10, 50].map((s) => `<button data-step="${s}" class="${ui.step === s ? 'on' : ''}">${fmt(s)}</button>`).join('')}
          <span class="lab">mm</span>
        </div>
        <label class="field inline"><span class="lab">Snelheid</span><span class="inp"><input type="number" id="m-jogf" value="${ui.jogFeed}" step="100" min="10"><span class="unit">mm/min</span></span></label>
        <p class="muted small">Toetsenbord: pijltjes = X/Y, Page Up / Page Down = Z. Ga dichtbij het hout altijd in stappen van 0,1 mm.</p>
      </section>
      <section>
        <h3>Nulpunt instellen</h3>
        <div class="btnrow">
          <button class="btn" data-act="zero" data-v="X0 Y0" data-tip="Huidige positie wordt X=0 en Y=0">X/Y = 0</button>
          <button class="btn" data-act="zero" data-v="Z0" data-tip="Huidige hoogte wordt Z=0">Z = 0</button>
          <button class="btn" data-act="zero" data-v="X0">X = 0</button>
          <button class="btn" data-act="zero" data-v="Y0">Y = 0</button>
        </div>
        <div class="btnrow">
          <button class="btn" data-act="gozero">Naar X/Y-nulpunt</button>
          <button class="btn" data-act="zup">Z 5 mm omhoog</button>
        </div>
        <details class="explain"><summary>Papiermethode voor Z</summary>
          <ol><li>Leg een blaadje printpapier op het hout onder de frees.</li>
          <li>Zak met Z− in stappen van 1 mm tot vlak boven het papier, daarna 0,1 mm.</li>
          <li>Schuif het papier heen en weer. Zodra het net wordt vastgehouden: stop.</li>
          <li>Klik <b>Z = 0</b>. (Papier is ±0,1 mm: voor gravure goed genoeg.)</li></ol>
        </details>
      </section>
      <section>
        <h3 data-tip="De TTC450 kan een Z-sonde (metalen plaatje + krokodillenklem) hebben. De machine zakt langzaam tot de frees het plaatje raakt.">Z-sonde</h3>
        <div class="btnrow">
          <label class="field inline"><span class="lab">Plaatdikte</span><span class="inp"><input type="number" id="m-plate" value="${ui.plate}" step="0.01"><span class="unit">mm</span></span></label>
          <button class="btn" data-act="probe">Z meten</button>
        </div>
        <p class="muted small">Leg het plaatje onder de frees, klem de krokodil aan de frees en zorg dat je max. 20 mm boven het plaatje zit. Test eerst: tik het plaatje tegen de frees, de status moet dan “P” tonen.</p>
      </section>
    </div>

    <div class="mcol wide">
      <section>
        <h3>Taak</h3>
        <div id="m-jobs"></div>
        <svg class="jobview" id="m-view"></svg>
      </section>
      <section>
        <h3>Voor je start</h3>
        <ul class="checklist" id="m-checks"></ul>
        <div class="btnrow">
          <button class="btn" data-act="frame" data-tip="De machine rijdt op veilige hoogte, zonder spindel, rond het gebied dat gefreesd wordt.">Omtrek aftasten</button>
          <button class="btn primary" data-act="start" id="m-start">Start taak</button>
          <button class="btn" data-act="pause" id="m-pause">Pauze</button>
          <button class="btn" data-act="resume" id="m-resume">Hervatten</button>
        </div>
        <div class="progress"><span id="m-bar"></span></div>
        <p class="muted small" id="m-prog">Geen taak bezig.</p>
        <div class="ovr">
          <span class="lab">Voeding</span>
          <button data-rt="\x92">−10 %</button><button data-rt="\x90">100 %</button><button data-rt="\x91">+10 %</button>
          <span id="m-ovf">100 %</span>
        </div>
        <div class="ovr">
          <span class="lab">Spindel</span>
          <button data-rt="\x9B">−10 %</button><button data-rt="\x99">100 %</button><button data-rt="\x9A">+10 %</button>
          <span id="m-ovs">100 %</span>
        </div>
      </section>
      <section>
        <h3>Console</h3>
        <div class="console" id="m-log"></div>
        <form id="m-cmd" class="cmdline"><input type="text" placeholder="G-code of $-commando, bv. $$ of G0 X10" autocomplete="off"><button class="btn">Verstuur</button></form>
      </section>
    </div>
  </div>`;

  if (!Grbl.supported()) el.querySelector('#m-unsupported').hidden = false;
  const $ = (s) => el.querySelector(s);

  // ---------- acties
  el.addEventListener('click', async (e) => {
    const jogB = e.target.closest('[data-jog]');
    if (jogB) { jog(jogB.dataset.jog, +jogB.dataset.dir); return; }
    const stepB = e.target.closest('[data-step]');
    if (stepB) { ui.step = +stepB.dataset.step; el.querySelectorAll('[data-step]').forEach((b) => b.classList.toggle('on', b === stepB)); return; }
    const rt = e.target.closest('[data-rt]');
    if (rt) { grbl.realtime(rt.dataset.rt); return; }
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const act = a.dataset.act;
    const m = store.project.machine;
    try {
      if (act === 'connect') {
        if (grbl.connected) await grbl.disconnect();
        else await grbl.connect(+$('#m-baud').value);
      }
      else if (!grbl.connected && !['jobsel', 'check'].includes(act)) { toast('Eerst verbinden met de machine.'); return; }
      if (act === 'unlock') grbl.send('$X');
      if (act === 'home') grbl.send('$H');
      if (act === 'reset') grbl.realtime('\x18');
      if (act === 'spin-on') { ui.spinRpm = +$('#m-rpm').value || 5000; grbl.send(`M3 S${spindleS(ui.spinRpm, m)}`); }
      if (act === 'spin-off') grbl.send('M5');
      if (act === 'zero') { grbl.send(`G10 L20 P1 ${a.dataset.v}`); ui.checks[a.dataset.v.includes('Z') ? 'z' : 'xy'] = true; renderChecks(); }
      if (act === 'gozero') { grbl.send(`G90 G0 Z${m.safeZ}`); grbl.send('G0 X0 Y0'); }
      if (act === 'zup') grbl.send('G91 G0 Z5'), grbl.send('G90');
      if (act === 'probe') probe();
      if (act === 'frame') frame();
      if (act === 'start') startJob();
      if (act === 'pause') grbl.pause();
      if (act === 'resume') grbl.resume();
    } catch (err) {
      if (err.name !== 'NotFoundError') toast(err.message, 'long');
      grbl.setState(grbl.connected ? grbl.status.state : 'Disconnected');
    }
  });

  el.addEventListener('change', (e) => {
    if (e.target.id === 'm-jogf') ui.jogFeed = Math.max(10, +e.target.value || 800);
    if (e.target.id === 'm-plate') ui.plate = +e.target.value || 0;
    if (e.target.dataset.check) { ui.checks[e.target.dataset.check] = e.target.checked; updateStart(); }
    if (e.target.name === 'jobsel') { ui.jobIndex = +e.target.value; ui.checks.bit = false; ui.checks.z = false; ui.checks.frame = false; renderChecks(); renderJobView(); }
  });

  $('#m-cmd').addEventListener('submit', (e) => {
    e.preventDefault();
    const i = e.target.querySelector('input');
    const v = i.value.trim();
    if (!v) return;
    if (!grbl.connected) { toast('Eerst verbinden met de machine.'); return; }
    if (grbl.job) { toast('Er loopt een taak. Wacht of stop eerst.'); return; }
    grbl.send(v);
    i.value = '';
  });

  function jog(axis, dir) {
    if (!grbl.connected) { toast('Eerst verbinden met de machine.'); return; }
    if (grbl.job) return;
    const f = axis === 'Z' ? Math.min(ui.jogFeed, 400) : ui.jogFeed;
    grbl.jog(axis, dir * ui.step, f);
  }
  ui.jog = jog;

  function probe() {
    const plate = ui.plate;
    toast('Z meten… de frees zakt langzaam.');
    const handler = (ev) => {
      grbl.removeEventListener('probe', handler);
      if (!ev.detail.ok) { toast('Geen contact gemeten.', 'long'); return; }
      grbl.send(`G10 L20 P1 Z${plate}`);
      grbl.send('G91 G0 Z5');
      grbl.send('G90');
      ui.checks.z = true; renderChecks();
      toast(`Z-nulpunt ingesteld (plaat ${fmt(plate, 2)} mm). Vergeet de krokodillenklem niet te verwijderen!`, 'long');
    };
    grbl.addEventListener('probe', handler);
    grbl.send('G21 G91');
    grbl.send('G38.2 Z-25 F60');
    grbl.send('G90');
  }

  function currentJob() {
    const jobs = store.cam?.jobs || [];
    if (ui.jobIndex >= jobs.length) ui.jobIndex = 0;
    return jobs[ui.jobIndex];
  }

  function frame() {
    const job = currentJob();
    if (!job) { toast('Geen taak om af te tasten.'); return; }
    const o = workOffset(store.project);
    const cut = job.moves.filter((mv) => mv.t !== 'r');
    const xs = cut.map((mv) => mv.x + o.x), ys = cut.map((mv) => mv.y + o.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const safe = store.project.machine.safeZ + o.z;
    const f3 = (v) => v.toFixed(3);
    ['G21', 'G90', `G0 Z${f3(safe)}`, `G1 X${f3(x0)} Y${f3(y0)} F1000`, `G1 X${f3(x1)}`, `G1 Y${f3(y1)}`, `G1 X${f3(x0)}`, `G1 Y${f3(y0)}`].forEach((l) => grbl.send(l));
    ui.checks.frame = true; renderChecks();
  }

  function startJob() {
    const job = currentJob();
    if (!job) { toast('Geen taak. Maak eerst bewerkingen.'); return; }
    if (grbl.job) { toast('Er loopt al een taak.'); return; }
    if (grbl.status.state !== 'Idle') { toast(`Machine is niet klaar (${STATE_NL[grbl.status.state] || grbl.status.state}). Ontgrendel of wacht.`, 'long'); return; }
    if (!CHECKS.every(([k]) => ui.checks[k])) { toast('Vink eerst de controlelijst af.'); return; }
    const jobs = store.cam.jobs;
    const lines = streamLines(jobToGcode(job, store.project, ui.jobIndex, jobs.length));
    grbl.startJob(lines, { name: job.tool.name, estimate: job.stats.time });
  }

  // ---------- weergave
  function renderJobs() {
    const jobs = store.cam?.jobs || [];
    if (ui.jobIndex >= jobs.length) ui.jobIndex = 0;
    $('#m-jobs').innerHTML = jobs.length
      ? `<ul class="jobpick">${jobs.map((j, i) => `<li><label class="check"><input type="radio" name="jobsel" value="${i}" ${i === ui.jobIndex ? 'checked' : ''}> <span><b>Taak ${i + 1}: ${esc(j.tool.name)}</b><br><span class="muted small">${j.ops.map((x) => esc(x.name)).join(', ')} · ±${fmtTime(j.stats.time)}</span></span></label></li>`).join('')}</ul>
         ${jobs.length > 1 ? '<p class="muted small">Na elke taak: frees wisselen, Z opnieuw op nul zetten (X/Y niet aanraken!), dan de volgende taak starten.</p>' : ''}`
      : '<p class="muted">Nog geen taak. Maak bewerkingen in stap 2.</p>';
    renderJobView();
    renderChecks();
  }

  function renderChecks() {
    const job = currentJob();
    $('#m-checks').innerHTML = CHECKS.map(([k, t]) => {
      const txt = k === 'bit' && job ? `De juiste frees zit erin: <b>${esc(job.tool.name)}</b>` : t;
      return `<li><label class="check"><input type="checkbox" data-check="${k}" ${ui.checks[k] ? 'checked' : ''}> <span>${txt}</span></label></li>`;
    }).join('');
    updateStart();
  }

  function updateStart() {
    const ok = CHECKS.every(([k]) => ui.checks[k]);
    $('#m-start').disabled = !ok || !grbl.connected || !!grbl.job || !currentJob();
  }

  function renderJobView() {
    const svg = $('#m-view');
    const P = store.project, st = P.stock;
    const job = currentJob();
    const pad = Math.max(st.w, st.h) * 0.06;
    svg.setAttribute('viewBox', `${-pad} ${-st.h - pad} ${st.w + pad * 2} ${st.h + pad * 2}`);
    let d = '';
    if (job) {
      let pen = false;
      for (const mv of job.moves) {
        if (mv.t === 'r') { pen = false; continue; }
        d += `${pen ? 'L' : 'M'}${mv.x.toFixed(2)} ${(-mv.y).toFixed(2)}`;
        pen = true;
      }
    }
    const o = workOffset(P);
    svg.innerHTML = `<rect class="jv-stock" x="0" y="${-st.h}" width="${st.w}" height="${st.h}"/>
      <path class="jv-path" d="${d}"/>
      <circle class="jv-origin" cx="${-o.x}" cy="${o.y}" r="${pad * 0.25}"/>
      <g id="m-toolpos"><circle class="jv-tool" r="${pad * 0.3}"/><path class="jv-cross" d="M${-pad * 0.7} 0H${pad * 0.7}M0 ${-pad * 0.7}V${pad * 0.7}"/></g>`;
    updateToolPos();
  }

  function updateToolPos() {
    const g = $('#m-toolpos');
    if (!g) return;
    const o = workOffset(store.project);
    const [wx, wy] = grbl.status.wpos;
    g.setAttribute('transform', `translate(${wx - o.x} ${-(wy - o.y)})`);
    g.style.display = grbl.connected ? '' : 'none';
  }

  const helpFor = (s) => ({
    Alarm: 'De machine is vergrendeld. Lees de melding in de console. Meestal: klik Ontgrendelen (of Homen als je eindschakelaars hebt).',
    Hold: 'Gepauzeerd. Klik Hervatten om verder te gaan.',
    Disconnected: grbl.connected ? '' : 'Klik op “Verbinden via USB”.',
    Door: 'Veiligheidsdeur open of sensor actief.',
  }[s] || '');

  function onStatus() {
    const s = grbl.status;
    const nl = STATE_NL[s.state] || s.state;
    $('#m-state').textContent = nl;
    $('#m-state').dataset.state = s.state;
    $('#m-statehelp').textContent = helpFor(s.state);
    const f = (v) => (+(v ?? 0)).toLocaleString('nl-BE', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    $('#m-x').textContent = f(s.wpos[0]); $('#m-y').textContent = f(s.wpos[1]); $('#m-z').textContent = f(s.wpos[2]);
    $('#m-mx').textContent = f(s.mpos[0]); $('#m-my').textContent = f(s.mpos[1]); $('#m-mz').textContent = f(s.mpos[2]);
    $('#m-fs').textContent = `Voeding ${Math.round(s.feed || 0)} mm/min · Spindel ${Math.round(s.spindle || 0)}${s.pins ? ` · Pinnen: ${s.pins}` : ''}`;
    $('#m-ovf').textContent = `${s.ov[0] ?? 100} %`;
    $('#m-ovs').textContent = `${s.ov[2] ?? 100} %`;
    $('#m-connect').textContent = grbl.connected ? 'Verbinding verbreken' : 'Verbinden via USB';
    updateToolPos();
    updateStart();
  }

  function onJob(j) {
    const bar = $('#m-bar');
    const pct = j.total ? j.done / j.total : 0;
    bar.style.width = (pct * 100).toFixed(1) + '%';
    if (j.running) {
      const el2 = (Date.now() - j.started) / 1000;
      const rem = pct > 0.02 ? el2 / pct - el2 : j.estimate;
      $('#m-prog').textContent = `${j.done} / ${j.total} regels · ${Math.round(pct * 100)} % · bezig ${fmtTime(el2)} · nog ± ${fmtTime(rem)}`;
    } else {
      const msg = { done: 'Alle regels verstuurd. De machine maakt de laatste bewegingen af.', alarm: 'Gestopt door een alarm.', gestopt: 'Gestopt.', reset: 'Gestopt door reset.', disconnect: 'Verbinding verloren.' }[j.ended] || '';
      $('#m-prog').textContent = msg + (j.errors?.length ? ` ${j.errors.length} fout(en), zie console.` : '');
    }
    updateStart();
  }

  function addLog({ text, kind }) {
    const log = $('#m-log');
    const div = document.createElement('div');
    div.className = 'l-' + kind;
    div.textContent = (kind === 'out' ? '› ' : '') + text;
    log.appendChild(div);
    while (log.childNodes.length > 400) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
  }

  grbl.addEventListener('status', () => onStatus());
  grbl.addEventListener('job', (e) => onJob(e.detail));
  grbl.addEventListener('log', (e) => addLog(e.detail));
  grbl.addEventListener('alarm', (e) => toast(`Alarm ${e.detail.code}: ${e.detail.msg}`, 'long'));
  grbl.addEventListener('connection', () => { onStatus(); renderChecks(); });
  on('cam', renderJobs);
  renderJobs();
  onStatus();
}

/** Toetsenbord-joggen (wordt vanuit main aangeroepen als het machinetabblad actief is). */
export function machineKey(e) {
  if (!ui.jog) return false;
  const map = { ArrowLeft: ['X', -1], ArrowRight: ['X', 1], ArrowUp: ['Y', 1], ArrowDown: ['Y', -1], PageUp: ['Z', 1], PageDown: ['Z', -1] };
  const m = map[e.key];
  if (!m) return false;
  e.preventDefault();
  if (!e.repeat) ui.jog(m[0], m[1]);
  return true;
}
