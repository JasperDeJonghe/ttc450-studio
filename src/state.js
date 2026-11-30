// Centrale projectstatus, undo/redo en opslag in de browser.

export const uid = (p = 'id') => p + '_' + Math.random().toString(36).slice(2, 9);

export const DEFAULT_TOOLS = () => [
  { id: 'tool_flat3', name: 'Vlakfrees 3,175 mm · 2 snijkanten', type: 'flat', d: 3.175, flutes: 2, fluteLen: 12 },
  { id: 'tool_flat2', name: 'Vlakfrees 2 mm · 2 snijkanten', type: 'flat', d: 2, flutes: 2, fluteLen: 8 },
  { id: 'tool_flat1', name: 'Vlakfrees 1 mm · 2 snijkanten', type: 'flat', d: 1, flutes: 2, fluteLen: 4 },
  { id: 'tool_v20', name: 'V-frees 20° · punt 0,1 mm', type: 'vbit', d: 3.175, angle: 20, tip: 0.1, flutes: 1, fluteLen: 6 },
  { id: 'tool_v30', name: 'V-frees 30° · punt 0,2 mm', type: 'vbit', d: 3.175, angle: 30, tip: 0.2, flutes: 1, fluteLen: 6 },
  { id: 'tool_v60', name: 'V-frees 60°', type: 'vbit', d: 6, angle: 60, tip: 0, flutes: 2, fluteLen: 6 },
  { id: 'tool_ball3', name: 'Kogelkopfrees 3,175 mm', type: 'ball', d: 3.175, flutes: 2, fluteLen: 12 },
];

export const DEFAULT_MACHINE = () => ({
  spindle: '80w',
  maxRpm: 8000,
  sMax: 1000,       // GRBL $30
  maxFeed: 1200,    // mm/min, veilige bovengrens voor de TTC450
  rapid: 1500,      // voor tijdschatting
  safeZ: 5,
  areaX: 460, areaY: 460, areaZ: 80,
  baud: 115200,
  spinup: 3,        // seconden wachten na spindel aan
});

export function defaultProject(prev) {
  return {
    version: 1,
    name: 'Naamloos project',
    stock: { w: 200, h: 150, t: 18, material: 'hardwood', originXY: 'lower-left', originZ: 'top' },
    shapes: [],
    operations: [],
    tools: prev ? prev.tools : DEFAULT_TOOLS(),
    machine: prev ? prev.machine : DEFAULT_MACHINE(),
  };
}

const KEY = 'ttc450-studio:project';

function load() {
  try {
    const s = localStorage.getItem(KEY);
    if (!s) return null;
    const p = JSON.parse(s);
    return migrate(p);
  } catch { return null; }
}

export function migrate(p) {
  const d = defaultProject();
  p.stock = { ...d.stock, ...(p.stock || {}) };
  p.machine = { ...d.machine, ...(p.machine || {}) };
  p.tools = Array.isArray(p.tools) && p.tools.length ? p.tools : d.tools;
  p.shapes = Array.isArray(p.shapes) ? p.shapes : [];
  p.operations = Array.isArray(p.operations) ? p.operations : [];
  p.name = p.name || d.name;
  return p;
}

export const store = {
  project: load() || defaultProject(),
  sel: new Set(),
  activeOp: null,
  tab: 'design',
  tool: 'select',
  undo: [],
  redo: [],
  cam: null,
};

const listeners = {};
export function on(evt, fn) { (listeners[evt] ||= []).push(fn); }
export function emit(evt, data) { (listeners[evt] || []).forEach((fn) => fn(data)); }

let lastSnap = JSON.stringify(store.project);
let saveTimer = null;
function save(s) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, s); } catch { /* opslag vol of geblokkeerd */ }
  }, 300);
}

/** Leg een wijziging vast: undo-stap, opslaan en iedereen laten hertekenen. */
export function commit() {
  const s = JSON.stringify(store.project);
  if (s !== lastSnap) {
    store.undo.push(lastSnap);
    if (store.undo.length > 150) store.undo.shift();
    store.redo = [];
    lastSnap = s;
    save(s);
  }
  emit('change');
}

/** Tijdens slepen: hertekenen zonder undo-stap. */
export function live() { emit('live'); }

function restore(snap) {
  store.project = JSON.parse(snap);
  lastSnap = snap;
  const ids = new Set(store.project.shapes.map((s) => s.id));
  for (const id of [...store.sel]) if (!ids.has(id)) store.sel.delete(id);
  if (store.activeOp && !store.project.operations.find((o) => o.id === store.activeOp)) store.activeOp = null;
  save(snap);
  emit('change');
  emit('select');
}
export function undo() { if (!store.undo.length) return; store.redo.push(lastSnap); restore(store.undo.pop()); }
export function redo() { if (!store.redo.length) return; store.undo.push(lastSnap); restore(store.redo.pop()); }

export function replaceProject(p) {
  store.undo.push(lastSnap);
  store.project = migrate(p);
  store.sel.clear();
  store.activeOp = null;
  lastSnap = JSON.stringify(store.project);
  save(lastSnap);
  emit('change');
  emit('select');
}

export function setSel(ids) {
  store.sel = new Set(ids);
  emit('select');
}

export const shapeById = (id) => store.project.shapes.find((s) => s.id === id);
export const toolById = (id) => store.project.tools.find((t) => t.id === id);
export const opById = (id) => store.project.operations.find((o) => o.id === id);
