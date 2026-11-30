// Paneel "Bewerkingen": lijst van bewerkingen en de instellingen ervan.
import { store, commit, setSel, opById, toolById, emit } from '../state.js';
import { OP_TYPES, SIDE_NAMES, effectiveParams } from '../cam.js';
import { cutWidthAt, TOOL_TYPES } from '../materials.js';
import { esc, fmt, fmtTime, field, setHTML, readField } from '../ui.js';
import { createOp } from './design.js';

const EXPLAIN = {
  engrave: 'De frees volgt precies je lijn. Met een V-frees wordt de groef breder naarmate je dieper gaat. Begin ondiep (0,3–1 mm).',
  profile: 'Buitenkant: de frees loopt buiten je lijn, zodat het stuk dat overblijft exact de getekende maat heeft. Binnenkant: voor gaten, de frees blijft binnen de lijn. Op de lijn: het midden van de frees volgt de lijn.',
  pocket: 'Alles binnen de vorm wordt weggefreesd tot de gekozen diepte, laag per laag, van binnen naar buiten. Vormen binnen vormen worden eilanden die blijven staan.',
  drill: 'De frees gaat in het midden van elke vorm recht naar beneden, steeds een stukje (pikboren) en dan even omhoog om spanen kwijt te raken. Het gat is zo breed als je frees.',
};

export function renderOpsLeft(el) {
  const P = store.project;
  const cam = store.cam;
  const warnCount = (id) => (cam?.warnings || []).filter((w) => w.opId === id && w.level === 'warn').length;
  setHTML(el, `
    <section>
      <h3>Bewerkingen <span class="count">${P.operations.length}</span></h3>
      ${P.operations.length ? `<ol class="oplist">${P.operations.map((o, i) => {
        const t = toolById(o.toolId);
        const w = warnCount(o.id);
        return `<li class="${store.activeOp === o.id ? 'on' : ''}${o.enabled === false ? ' off' : ''}" data-act="pick" data-id="${o.id}">
          <span class="num">${i + 1}</span>
          <span class="body"><span class="nm">${esc(o.name)}</span>
          <span class="meta">${OP_TYPES[o.type].name}${o.type === 'profile' ? ' · ' + SIDE_NAMES[o.side || 'outside'].toLowerCase() : ''} · ${fmt(o.depth, 2)} mm · ${esc(t ? t.name.split(' · ')[0] : 'geen frees')}</span>
          ${w ? `<span class="warnmark">${w} waarschuwing${w > 1 ? 'en' : ''}</span>` : ''}</span>
          <span class="ord">
            <button data-act="up" data-id="${o.id}" title="Eerder uitvoeren">↑</button>
            <button data-act="down" data-id="${o.id}" title="Later uitvoeren">↓</button>
          </span>
        </li>`;
      }).join('')}</ol>` : '<p class="muted">Nog geen bewerkingen. Selecteer vormen in het tekenvlak en kies hieronder wat de frees moet doen.</p>'}
    </section>
    <section>
      <h3>Nieuwe bewerking</h3>
      <p class="muted">${store.sel.size ? `Met ${store.sel.size} geselecteerde vorm${store.sel.size > 1 ? 'en' : ''}:` : 'Selecteer eerst vormen in het tekenvlak.'}</p>
      <ul class="oplinks">
        ${Object.entries(OP_TYPES).map(([k, o]) => `<li><button class="link" data-act="new" data-v="${k}" ${store.sel.size ? '' : 'disabled'}><b>+ ${o.name}</b><span>${o.short}</span></button></li>`).join('')}
      </ul>
    </section>
    <section class="tips">
      <h3>Volgorde</h3>
      <p class="muted">Bewerkingen worden van boven naar beneden uitgevoerd. Doe eerst graveren en uitkameren, en het uitzagen (profiel buitenkant) als laatste. Zo zit je stuk vast zolang er nog gefreesd wordt.</p>
    </section>`);
}

export function bindOpsLeft(el) {
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const P = store.project;
    const act = a.dataset.act;
    if (act === 'up' || act === 'down') {
      e.stopPropagation();
      const i = P.operations.findIndex((o) => o.id === a.dataset.id);
      const j = act === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= P.operations.length) return;
      [P.operations[i], P.operations[j]] = [P.operations[j], P.operations[i]];
      commit();
      return;
    }
    if (act === 'pick') {
      store.activeOp = a.dataset.id;
      setSel(opById(a.dataset.id).shapeIds);
      emit('change');
    }
    if (act === 'new' && store.sel.size) createOp(a.dataset.v, [...store.sel]);
  });
}

export function renderOpsRight(el) {
  const P = store.project;
  const op = store.activeOp ? opById(store.activeOp) : null;
  if (!op) {
    setHTML(el, `<section><h3>Instellingen</h3><p class="muted">Kies links een bewerking om de diepte, frees en snelheid in te stellen.</p></section>
      <section class="tips"><h3>Hoe het werkt</h3>
      <p class="muted">Een <b>bewerking</b> vertelt de machine wat er met een vorm moet gebeuren. De blauwe banen in het tekenvlak tonen waar de frees loopt; de lichte rand eromheen is hoe breed er gefreesd wordt.</p></section>`);
    return;
  }
  const p = effectiveParams(op, P);
  const tool = p?.tool;
  const st = P.stock;
  const auto = op.auto !== false;
  const job = store.cam?.jobs.find((j) => j.ops.some((e) => e.op.id === op.id));
  const warns = (store.cam?.warnings || []).filter((w) => w.opId === op.id);
  const width = tool ? cutWidthAt(tool, op.depth) : 0;

  setHTML(el, `
    <section>
      <h3>${OP_TYPES[op.type].name}</h3>
      ${field({ label: 'Naam', f: 'name', value: op.name, type: 'text' })}
      ${field({ label: 'Actief', f: 'enabled', value: op.enabled !== false, type: 'checkbox', tip: 'Uitgeschakelde bewerkingen worden niet gefreesd.' })}
      <p class="muted small">${EXPLAIN[op.type]}</p>
      <dl class="actions">
        <dt>Vormen</dt>
        <dd>${op.shapeIds.length}</dd>
        <dt>Selectie</dt>
        <dd><button class="link" data-act="usesel" ${store.sel.size ? '' : 'disabled'}>vervangen</button><button class="link" data-act="addsel" ${store.sel.size ? '' : 'disabled'}>toevoegen</button></dd>
      </dl>
    </section>
    ${warns.length ? `<section class="warns">${warns.map((w) => `<p class="${w.level}">${esc(w.msg)}</p>`).join('')}</section>` : ''}
    <section>
      <h3>Frees en diepte</h3>
      ${field({ label: 'Frees', f: 'toolId', value: op.toolId, options: P.tools.map((t) => [t.id, t.name]), tip: 'Moet overeenkomen met de frees die in de machine zit.' })}
      <div class="grid2">
        ${field({ label: 'Diepte', f: 'depth', value: op.depth, unit: 'mm', min: 0.01, tip: `Hoe diep er gefreesd wordt, gemeten vanaf de bovenkant. Je materiaal is ${st.t} mm dik. Om door te zagen: dikte + 0,2 mm.` })}
        ${op.type === 'profile' ? field({ label: 'Kant', f: 'side', value: op.side || 'outside', options: Object.entries(SIDE_NAMES), tip: 'Buitenkant = stuk uitzagen. Binnenkant = gat zagen. Op de lijn = frees volgt de lijn.' }) : ''}
      </div>
      ${op.type === 'profile' || op.type === 'drill' ? `<div class="btnrow"><button class="btn" data-act="through">Doorzagen: ${fmt(st.t + 0.2, 2)} mm</button></div>` : ''}
      ${tool ? `<p class="muted small">Snijbreedte op deze diepte: <b>${fmt(width, 2)} mm</b>${tool.type === 'vbit' ? ` (V-frees ${tool.angle}°)` : ''}.</p>` : ''}
    </section>
    ${op.type === 'profile' && op.side !== 'on' ? `
    <section>
      <h3 data-tip="Kleine bruggetjes die blijven staan zodat je uitgezaagde stuk niet losschiet. Achteraf doorsnijden met een cutter en schuren.">Tabs (bruggetjes)</h3>
      ${field({ label: 'Tabs gebruiken', f: 'tabs.enabled', value: op.tabs?.enabled, type: 'checkbox' })}
      ${op.tabs?.enabled ? `<div class="grid3">
        ${field({ label: 'Aantal', f: 'tabs.count', value: op.tabs.count, min: 1, step: 1 })}
        ${field({ label: 'Breedte', f: 'tabs.width', value: op.tabs.width, unit: 'mm', min: 1 })}
        ${field({ label: 'Hoogte', f: 'tabs.height', value: op.tabs.height, unit: 'mm', min: 0.2 })}
      </div>` : ''}
    </section>` : ''}
    <section>
      <h3>Snelheid en lagen</h3>
      ${field({ label: 'Automatisch berekenen (aanbevolen)', f: 'auto', value: auto, type: 'checkbox', tip: 'Gebaseerd op je materiaal, de frees en de spindel van de TTC450. Zet uit om zelf waarden te kiezen.' })}
      ${p ? `<div class="grid2">
        ${field({ label: 'Voeding', f: 'feed', value: p.feed, unit: 'mm/min', disabled: auto, tip: 'Hoe snel de frees zijwaarts door het materiaal beweegt.' })}
        ${field({ label: 'Insteekvoeding', f: 'plunge', value: p.plunge, unit: 'mm/min', disabled: auto, tip: 'Hoe snel de frees naar beneden gaat. Lager dan de voeding.' })}
        ${field({ label: 'Toerental', f: 'rpm', value: p.rpm, unit: 'tpm', disabled: auto, tip: 'Omwentelingen per minuut van de spindel.' })}
        ${op.type !== 'drill' ? field({ label: 'Diepte per laag', f: 'stepdown', value: p.stepdown, unit: 'mm', disabled: auto, tip: 'De totale diepte wordt in lagen gefreesd. Kleinere lagen = minder kracht op de frees en de machine.' }) : field({ label: 'Pikdiepte', f: 'peck', value: op.peck || 2, unit: 'mm', tip: 'Na zoveel mm gaat de frees even omhoog om spanen kwijt te raken.' })}
      </div>` : ''}
      ${op.type === 'pocket' ? field({ label: 'Overlap (stepover)', f: 'stepover', value: Math.round((op.stepover || 0.4) * 100), unit: '% van diameter', min: 5, max: 90, tip: 'Hoeveel de frees per baan opschuift. 40 % is een goede start; lager = gladder maar trager.' }) : ''}
      ${op.type !== 'drill' ? `<div class="grid2">
        ${field({ label: 'Richting', f: 'direction', value: op.direction || 'conventional', options: [['conventional', 'Tegenlopend (aanbevolen)'], ['climb', 'Meelopend']], tip: 'Tegenlopend is rustiger op een lichte hobbymachine. Meelopend geeft soms een gladdere rand maar trekt harder aan de machine.' })}
        ${tool?.type === 'flat' ? field({ label: 'Schuin insteken', f: 'ramp', value: op.ramp !== false, type: 'checkbox', tip: 'De frees zakt geleidelijk naar de volgende laag terwijl hij al beweegt, in plaats van recht naar beneden te boren. Spaart de frees.' }) : ''}
      </div>` : ''}
      ${auto && p ? `<details class="explain"><summary>Hoe is dit berekend?</summary><ul>${p.explain.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
    </section>
    ${job ? `<section><h3>Taak</h3><p class="muted small">Deze bewerking zit in de taak met <b>${esc(job.tool.name)}</b>. Geschatte duur van die taak: ${fmtTime(job.stats.time)}.</p></section>` : ''}
    <section>
      <div class="btnrow">
        <button class="btn" data-act="dupop">Dupliceren</button>
        <button class="btn" data-act="delop">Verwijderen</button>
      </div>
    </section>`);
}

export function bindOpsRight(el) {
  el.addEventListener('change', (e) => {
    const i = e.target.closest('[data-f]');
    const op = store.activeOp ? opById(store.activeOp) : null;
    if (!i || !op) return;
    const f = i.dataset.f;
    if (f === 'stepover') { const v = parseFloat(i.value); if (Number.isFinite(v)) op.stepover = Math.min(0.9, Math.max(0.05, v / 100)); commit(); return; }
    if (f === 'auto' && !i.checked) {
      // huidige berekende waarden overnemen als startpunt
      const p = effectiveParams(op, store.project);
      if (p) Object.assign(op, { feed: p.feed, plunge: p.plunge, rpm: p.rpm, stepdown: p.stepdown });
    }
    if (readField(i, op)) {
      if (op.tabs) { op.tabs.count = Math.max(1, Math.round(op.tabs.count || 4)); }
      commit();
    }
  });
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    const op = store.activeOp ? opById(store.activeOp) : null;
    if (!a || !op) return;
    const P = store.project;
    const act = a.dataset.act;
    if (act === 'usesel') { op.shapeIds = [...store.sel]; commit(); }
    else if (act === 'addsel') { op.shapeIds = [...new Set([...op.shapeIds, ...store.sel])]; commit(); }
    else if (act === 'through') { op.depth = +(P.stock.t + 0.2).toFixed(2); commit(); }
    else if (act === 'delop') {
      P.operations = P.operations.filter((o) => o.id !== op.id);
      store.activeOp = null; commit();
    } else if (act === 'dupop') {
      const c = JSON.parse(JSON.stringify(op));
      c.id = 'op_' + Math.random().toString(36).slice(2, 9);
      c.name = op.name + ' kopie';
      P.operations.splice(P.operations.indexOf(op) + 1, 0, c);
      store.activeOp = c.id; commit();
    }
  });
}

export { TOOL_TYPES };
