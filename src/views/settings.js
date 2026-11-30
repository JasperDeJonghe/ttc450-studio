// Tabblad "Frezen & instellingen": machineprofiel, freesbibliotheek, calculator.
import { store, commit, uid, DEFAULT_TOOLS } from '../state.js';
import { MATERIALS, SPINDLES, TOOL_TYPES, calcFeeds, cutWidthAt } from '../materials.js';
import { esc, fmt, field, setHTML, readField, toast } from '../ui.js';
import { grbl } from './machine.js';

const calcState = { toolId: null, material: null };

export function renderSettings(el) {
  const P = store.project, m = P.machine;
  const tool = P.tools.find((t) => t.id === calcState.toolId) || P.tools[0];
  const mat = calcState.material || P.stock.material;
  const c = tool ? calcFeeds(tool, mat, m) : null;
  setHTML(el, `
  <div class="pagecols">
    <div class="pcol">
      <section>
        <h2>Machine</h2>
        <p class="muted">TwoTrees TTC450 · werkgebied 460 × 460 × 80 mm · MKS DLC32 (GRBL).</p>
        ${field({ label: 'Spindel', f: 'machine.spindle', value: m.spindle, options: Object.entries(SPINDLES).map(([k, s]) => [k, s.name]), tip: 'De standaard TTC450 heeft een 80 W 775-motor (±8000 tpm). Met de 500 W upgrade kan je dieper en sneller frezen.' })}
        <div class="grid2">
          ${field({ label: 'Max. toerental', f: 'machine.maxRpm', value: m.maxRpm, unit: 'tpm', tip: 'Kijk op het typeplaatje van je spindel.' })}
          ${field({ label: 'S-waarde bij max. ($30)', f: 'machine.sMax', value: m.sMax, tip: 'GRBL-instelling $30. Typ $$ in de console om ze te lezen. Bepaalt hoe het toerental naar een S-getal wordt omgerekend.' })}
          ${field({ label: 'Max. voeding', f: 'machine.maxFeed', value: m.maxFeed, unit: 'mm/min', tip: 'Bovengrens voor berekende voedingen. 1000–1500 is veilig voor de TTC450.' })}
          ${field({ label: 'Verplaatssnelheid', f: 'machine.rapid', value: m.rapid, unit: 'mm/min', tip: 'Alleen gebruikt voor de tijdschatting (G0).' })}
          ${field({ label: 'Veilige hoogte', f: 'machine.safeZ', value: m.safeZ, unit: 'mm', tip: 'Hoogte boven het werkstuk waarop de frees zich verplaatst. Hoger dan je klemmen!' })}
          ${field({ label: 'Spindel opstarttijd', f: 'machine.spinup', value: m.spinup, unit: 's' })}
        </div>
        <div class="grid3">
          ${field({ label: 'Werkgebied X', f: 'machine.areaX', value: m.areaX, unit: 'mm' })}
          ${field({ label: 'Werkgebied Y', f: 'machine.areaY', value: m.areaY, unit: 'mm' })}
          ${field({ label: 'Werkgebied Z', f: 'machine.areaZ', value: m.areaZ, unit: 'mm' })}
        </div>
        <div class="btnrow"><button class="btn" data-act="readgrbl" data-tip="Leest $30 en andere instellingen uit de verbonden machine">Instellingen uit machine lezen</button></div>
        <div id="grblset">${grblSettingsHTML()}</div>
      </section>
    </div>
    <div class="pcol">
      <section>
        <h2>Frezen</h2>
        <p class="muted">Je TTC450 gebruikt een ER11-spantang met 3,175 mm (1/8") schacht. Bij de machine zitten meestal V-frezen van 20° met een punt van 0,1 mm.</p>
        <table class="tools">
          <thead><tr><th>Naam</th><th>Soort</th><th>Ø mm</th><th>Snijkanten</th><th>Snijlengte</th><th>Hoek / punt</th><th></th></tr></thead>
          <tbody>
          ${P.tools.map((t) => `<tr data-id="${t.id}">
            <td><input type="text" data-tf="name" value="${esc(t.name)}"></td>
            <td><select data-tf="type">${Object.entries(TOOL_TYPES).map(([k, n]) => `<option value="${k}" ${t.type === k ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
            <td><input type="number" step="any" data-tf="d" value="${t.d}"></td>
            <td><input type="number" step="1" data-tf="flutes" value="${t.flutes || 2}"></td>
            <td><input type="number" step="any" data-tf="fluteLen" value="${t.fluteLen || 10}"></td>
            <td>${t.type === 'vbit' ? `<input type="number" step="any" data-tf="angle" value="${t.angle || 60}" title="Hoek in graden"> <input type="number" step="any" data-tf="tip" value="${t.tip || 0}" title="Puntdiameter in mm">` : '<span class="muted">–</span>'}</td>
            <td><button class="link" data-act="deltool" data-id="${t.id}">Verwijder</button></td>
          </tr>`).join('')}
          </tbody>
        </table>
        <div class="btnrow">
          <button class="btn" data-act="addtool">Frees toevoegen</button>
          <button class="link" data-act="resettools">Standaardlijst terugzetten</button>
        </div>
      </section>
      <section>
        <h2>Calculator: voeding en toerental</h2>
        <div class="grid2">
          ${field({ label: 'Frees', f: 'calc.toolId', value: tool?.id, options: P.tools.map((t) => [t.id, t.name]) })}
          ${field({ label: 'Materiaal', f: 'calc.material', value: mat, options: Object.entries(MATERIALS).map(([k, x]) => [k, x.name]) })}
        </div>
        ${c ? `<dl class="stats big">
          <dt>Toerental</dt><dd>${fmt(c.rpm, 0)} tpm</dd>
          <dt>Voeding</dt><dd>${fmt(c.feed, 0)} mm/min</dd>
          <dt>Insteekvoeding</dt><dd>${fmt(c.plunge, 0)} mm/min</dd>
          <dt>Diepte per laag</dt><dd>${fmt(c.stepdown, 2)} mm</dd>
          <dt>Overlap bij uitkameren</dt><dd>${Math.round(c.stepover * 100)} %</dd>
          ${tool.type === 'vbit' ? `<dt>Groefbreedte op 1 mm diep</dt><dd>${fmt(cutWidthAt(tool, 1), 2)} mm</dd>` : ''}
        </dl>
        <ul class="explainlist">${c.explain.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        <p class="muted small">Dit zijn voorzichtige startwaarden. Luister naar de machine: piept of gilt de frees, dan is de voeding te laag of het toerental te hoog (wrijven in plaats van snijden). Bonkt of trilt hij, ga dan minder diep per laag.</p>` : ''}
      </section>
    </div>
  </div>`);
}

function grblSettingsHTML() {
  const s = grbl.settings;
  const keys = Object.keys(s);
  if (!keys.length) return '';
  const names = { 30: 'Max. spindel S', 31: 'Min. spindel S', 20: 'Soft limits', 21: 'Hard limits', 22: 'Homen aan', 110: 'Max. snelheid X', 111: 'Max. snelheid Y', 112: 'Max. snelheid Z', 130: 'Bereik X', 131: 'Bereik Y', 132: 'Bereik Z', 100: 'Stappen/mm X', 101: 'Stappen/mm Y', 102: 'Stappen/mm Z', 32: 'Lasermodus' };
  return `<table class="kv"><tbody>${keys.filter((k) => names[k]).map((k) => `<tr><th>$${k}</th><td>${names[k]}</td><td class="mono">${s[k]}</td></tr>`).join('')}</tbody></table>
    ${s[32] === 1 ? '<p class="warn">Lasermodus ($32=1) staat aan! Voor frezen moet dit uit: typ <code>$32=0</code> in de console.</p>' : ''}`;
}

export function bindSettings(el) {
  grbl.addEventListener('settings', () => {
    const box = el.querySelector('#grblset');
    if (box) box.innerHTML = grblSettingsHTML();
  });
  el.addEventListener('change', (e) => {
    const t = e.target;
    const P = store.project;
    if (t.dataset.f?.startsWith('calc.')) { calcState[t.dataset.f.slice(5)] = t.value; renderSettings(el); return; }
    if (t.dataset.f) {
      if (readField(t, P)) {
        if (t.dataset.f === 'machine.spindle') { const sp = SPINDLES[P.machine.spindle]; if (sp?.maxRpm) P.machine.maxRpm = sp.maxRpm; }
        commit();
        renderSettings(el);
      }
      return;
    }
    if (t.dataset.tf) {
      const id = t.closest('tr').dataset.id;
      const tool = P.tools.find((x) => x.id === id);
      const k = t.dataset.tf;
      tool[k] = t.type === 'number' ? parseFloat(t.value) || 0 : t.value;
      if (k === 'type' && tool.type === 'vbit') { tool.angle ??= 60; tool.tip ??= 0; }
      commit();
      renderSettings(el);
    }
  });
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const P = store.project;
    if (a.dataset.act === 'addtool') {
      P.tools.push({ id: uid('tool'), name: 'Nieuwe frees', type: 'flat', d: 3.175, flutes: 2, fluteLen: 12 });
      commit(); renderSettings(el);
    }
    if (a.dataset.act === 'deltool') {
      const id = a.dataset.id;
      if (P.operations.some((o) => o.toolId === id)) { toast('Deze frees wordt nog gebruikt in een bewerking.'); return; }
      if (P.tools.length <= 1) return;
      P.tools = P.tools.filter((t) => t.id !== id);
      commit(); renderSettings(el);
    }
    if (a.dataset.act === 'resettools') {
      const used = new Set(P.operations.map((o) => o.toolId));
      const keep = P.tools.filter((t) => used.has(t.id));
      const defs = DEFAULT_TOOLS().filter((t) => !keep.some((k) => k.id === t.id));
      P.tools = [...keep, ...defs];
      commit(); renderSettings(el);
    }
    if (a.dataset.act === 'readgrbl') {
      if (!grbl.connected) { toast('Eerst verbinden in het tabblad Machine.'); return; }
      grbl.send('$$');
      setTimeout(() => {
        if (grbl.settings[30] && grbl.settings[30] !== P.machine.sMax) {
          P.machine.sMax = grbl.settings[30]; commit(); renderSettings(el);
          toast(`$30 = ${grbl.settings[30]} overgenomen.`);
        }
      }, 1500);
    }
  });
}
