import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import './style.css';

import { store, on, emit, commit, undo, redo, replaceProject, defaultProject, setSel } from './state.js';
import { loadFonts } from './shapes.js';
import { computeCAM } from './cam.js';
import { Editor2D, DRAW_TOOLS } from './editor2d.js';
import { Sim3D } from './sim3d.js';
import { renderDesignLeft, bindDesignLeft, renderDesignRight, bindDesignRight, deleteSelected, duplicateSelected, nudge, doImport } from './views/design.js';
import { renderOpsLeft, bindOpsLeft, renderOpsRight, bindOpsRight } from './views/ops.js';
import { renderPreviewLeft, bindPreviewLeft, renderPreviewRight, bindPreviewRight } from './views/preview.js';
import { initMachine, grbl, machineKey } from './views/machine.js';
import { STATE_NL } from './grbl.js';
import { renderSettings, bindSettings } from './views/settings.js';
import { renderLearn } from './views/learn.js';
import { initTooltips, toast, pickFile, esc } from './ui.js';
import { downloadText, safeFileName } from './gcode.js';

const TABS = [
  ['design', '1', 'Ontwerp'],
  ['ops', '2', 'Bewerkingen'],
  ['preview', '3', 'Voorbeeld'],
  ['machine', '4', 'Machine'],
  ['settings', '', 'Instellingen'],
  ['learn', '', 'Leren'],
];

async function boot() {
  await loadFonts();
  const app = document.getElementById('app');
  app.innerHTML = `
    <header class="top">
      <div class="brand">TTC450 <span>Studio</span></div>
      <nav class="tabs">${TABS.map(([k, n, t]) => `<a href="#${k}" data-tab="${k}">${n ? `<span class="n">${n}</span>` : ''}${t}</a>`).join('')}</nav>
      <div class="proj">
        <input class="projname" id="projname" spellcheck="false" title="Projectnaam">
        <button class="link" data-act="new">Nieuw</button>
        <button class="link" data-act="open">Openen</button>
        <button class="link" data-act="save">Opslaan</button>
        <button class="link icon" data-act="undo" title="Ongedaan maken (Ctrl+Z)">↶</button>
        <button class="link icon" data-act="redo" title="Opnieuw (Ctrl+Y)">↷</button>
      </div>
      <div class="conn">
        <span class="connstate" id="connstate" data-state="off">Offline</span>
        <button class="stop" id="stopbtn" title="Noodstop: pauzeert en reset GRBL (Esc)">STOP</button>
      </div>
    </header>
    <main>
      <section class="view work" id="v-work">
        <aside class="left panel" id="left-design"></aside>
        <aside class="left panel" id="left-ops"></aside>
        <aside class="left panel" id="left-preview"></aside>
        <div class="center"><div id="ed" class="ed-host"></div><div id="sim" class="sim-host"></div></div>
        <aside class="right panel" id="right-design"></aside>
        <aside class="right panel" id="right-ops"></aside>
        <aside class="right panel" id="right-preview"></aside>
      </section>
      <section class="view page" id="v-machine"></section>
      <section class="view page" id="v-settings"></section>
      <section class="view page scroll" id="v-learn"></section>
    </main>`;

  initTooltips();
  const $ = (s) => document.querySelector(s);
  const editor = new Editor2D($('#ed'));
  const sim = new Sim3D($('#sim'));
  sim.setTheme(false);
  const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#1f4dff';

  const P = {
    ld: $('#left-design'), rd: $('#right-design'), lo: $('#left-ops'), ro: $('#right-ops'), lp: $('#left-preview'), rp: $('#right-preview'),
  };
  bindDesignLeft(P.ld); bindDesignRight(P.rd); bindOpsLeft(P.lo); bindOpsRight(P.ro); bindPreviewLeft(P.lp); bindPreviewRight(P.rp, sim);
  initMachine($('#v-machine'));
  bindSettings($('#v-settings'));
  renderSettings($('#v-settings'));

  let simStale = true;

  function renderPanels() {
    const t = store.tab;
    if (t === 'design') { renderDesignLeft(P.ld); renderDesignRight(P.rd); }
    if (t === 'ops') { renderOpsLeft(P.lo); renderOpsRight(P.ro); }
    if (t === 'preview') { renderPreviewLeft(P.lp); }
  }

  function goto(tab) {
    store.tab = tab;
    document.querySelectorAll('[data-tab]').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
    const work = ['design', 'ops', 'preview'].includes(tab);
    $('#v-work').hidden = !work;
    $('#v-machine').hidden = tab !== 'machine';
    $('#v-settings').hidden = tab !== 'settings';
    $('#v-learn').hidden = tab !== 'learn';
    for (const k of ['design', 'ops', 'preview']) {
      $('#left-' + k).hidden = tab !== k;
      $('#right-' + k).hidden = tab !== k;
    }
    $('#v-work').dataset.mode = tab;
    $('#ed').hidden = tab === 'preview';
    $('#sim').hidden = tab !== 'preview';
    sim.active = tab === 'preview';
    if (work && tab !== 'preview') { editor.setMode(tab); editor.resize(); }
    if (tab === 'preview') {
      sim.resize();
      if (simStale && store.cam) { sim.load(store.project, store.cam, accent()); simStale = false; }
      renderPreviewRight(P.rp, sim);
    }
    if (tab === 'settings') renderSettings($('#v-settings'));
    renderPanels();
    if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
  }

  // CAM herberekenen (vertraagd)
  let camTimer = null;
  const recompute = () => {
    clearTimeout(camTimer);
    camTimer = setTimeout(() => {
      store.cam = computeCAM(store.project);
      simStale = true;
      if (store.tab === 'preview') { sim.load(store.project, store.cam, accent()); simStale = false; renderPreviewRight(P.rp, sim); }
      emit('cam');
    }, 120);
  };

  on('change', () => { renderPanels(); recompute(); $('#projname').value = store.project.name; });
  on('select', () => { if (store.tab === 'design' || store.tab === 'ops') renderPanels(); });
  on('tool', () => { if (store.tab === 'design') renderDesignLeft(P.ld); editor.updateHint(); editor.cancelPen(); });
  on('cam', () => { if (store.tab === 'ops' || store.tab === 'preview') renderPanels(); });
  on('goto', goto);
  on('focus-props', () => setTimeout(() => {
    const t = P.rd.querySelector('[data-f="params.text"]') || P.rd.querySelector('[data-f="name"]');
    if (t) { t.focus(); t.select?.(); }
  }, 30));

  // header
  document.querySelector('.tabs').addEventListener('click', (e) => {
    const a = e.target.closest('[data-tab]');
    if (a) { e.preventDefault(); goto(a.dataset.tab); }
  });
  $('#projname').value = store.project.name;
  $('#projname').addEventListener('change', (e) => { store.project.name = e.target.value.trim() || 'Naamloos project'; commit(); });
  document.querySelector('.proj').addEventListener('click', async (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const act = a.dataset.act;
    if (act === 'undo') undo();
    if (act === 'redo') redo();
    if (act === 'save') saveProject();
    if (act === 'open') openProject();
    if (act === 'new') {
      if (store.project.shapes.length && !confirm('Een nieuw project beginnen? Sla je huidige project eerst op als je het wil bewaren. (Ongedaan maken kan nog.)')) return;
      replaceProject(defaultProject(store.project));
      editor.fit();
    }
  });
  $('#stopbtn').addEventListener('click', () => {
    if (!grbl.connected) { toast('Niet verbonden met de machine.'); return; }
    grbl.stop();
    toast('STOP verstuurd: gepauzeerd en gereset. Controleer de machine voor je verder gaat.', 'long');
  });
  const updConn = () => {
    const s = grbl.status.state;
    const el = $('#connstate');
    el.textContent = grbl.connected ? (STATE_NL[s] || s) : 'Offline';
    el.title = grbl.connected ? 'Verbonden met de TTC450' : 'Niet verbonden met de machine';
    el.dataset.state = grbl.connected ? s : 'off';
    $('#stopbtn').classList.toggle('armed', grbl.connected);
  };
  grbl.addEventListener('status', updConn);
  grbl.addEventListener('connection', updConn);

  function saveProject() {
    downloadText(`${safeFileName(store.project.name)}.ttc450.json`, JSON.stringify(store.project, null, 1), 'application/json');
    toast('Project gedownload als .ttc450.json');
  }
  async function openProject() {
    const f = await pickFile('.json,application/json');
    if (!f) return;
    try {
      const p = JSON.parse(f.data);
      if (!p.stock || !Array.isArray(p.shapes)) throw new Error('Geen TTC450 Studio-project.');
      replaceProject(p);
      editor.fit(true);
      toast(`“${esc(p.name || f.name)}” geopend.`);
    } catch (e) { toast('Kon project niet openen: ' + e.message, 'long'); }
  }

  // sleep een SVG-bestand op het venster
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (!file) return;
    if (/\.svg$/i.test(file.name)) {
      const { importSVG } = await import('./svgImport.js');
      try {
        const { shape } = importSVG(await file.text(), file.name);
        store.project.shapes.push(shape);
        setSel([shape.id]);
        commit();
        goto('design');
        toast(`“${shape.name}” geïmporteerd.`);
      } catch (err) { toast(err.message, 'long'); }
    } else if (/\.json$/i.test(file.name)) {
      try { replaceProject(JSON.parse(await file.text())); editor.fit(true); } catch (err) { toast('Kon project niet openen: ' + err.message); }
    }
  });

  // toetsenbord
  window.addEventListener('keydown', (e) => {
    const tag = e.target.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape' && grbl.job) { grbl.stop(); toast('STOP verstuurd.', 'long'); return; }
    if (typing) { if (e.key === 'Escape') e.target.blur(); return; }
    if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject(); return; }
    if (ctrl && e.key.toLowerCase() === 'o') { e.preventDefault(); openProject(); return; }
    if (store.tab === 'machine') { machineKey(e); return; }
    if (store.tab !== 'design' && store.tab !== 'ops') return;
    if (e.key === ' ') { editor.space = true; e.preventDefault(); return; }
    if (e.key.toLowerCase() === 'f' && !ctrl) { editor.fit(true); return; }
    if (store.tab !== 'design') return;
    if (e.key === 'Escape') { if (editor.pen) editor.cancelPen(); else setSel([]); return; }
    if (e.key === 'Enter' && editor.pen) { editor.finishPen(false); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { deleteSelected(); return; }
    if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); return; }
    if (ctrl && e.key.toLowerCase() === 'a') { e.preventDefault(); setSel(store.project.shapes.map((s) => s.id)); return; }
    if (ctrl && e.key.toLowerCase() === 'i') { e.preventDefault(); doImport(); return; }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (arrows[e.key] && store.sel.size) { e.preventDefault(); const k = e.shiftKey ? 10 : 1; nudge(arrows[e.key][0] * k, arrows[e.key][1] * k); return; }
    if (!ctrl && !e.altKey) {
      const t = Object.entries(DRAW_TOOLS).find(([, v]) => v.key.toLowerCase() === e.key.toLowerCase());
      if (t) { store.tool = t[0]; emit('tool'); }
    }
  });
  window.addEventListener('keyup', (e) => { if (e.key === ' ') editor.space = false; });
  window.addEventListener('beforeunload', (e) => { if (grbl.job) { e.preventDefault(); e.returnValue = ''; } });

  window.addEventListener('hashchange', () => {
    const h = location.hash.slice(1);
    if (h !== store.tab && TABS.some(([k]) => k === h)) goto(h);
  });
  if (import.meta.env.DEV) window.__ttc = { store, editor, sim, grbl };

  const start = (location.hash || '').slice(1);
  goto(TABS.some(([k]) => k === start) ? start : (store.project.shapes.length ? 'design' : 'learn'));
  recompute();
  renderLearn($('#v-learn'), (t) => { goto(t); editor.fit(true); });
}

boot();
