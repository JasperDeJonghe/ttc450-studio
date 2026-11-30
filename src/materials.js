// Materialen, spindels en de voeding/toerental-calculator.

export const MATERIALS = {
  softwood: { name: 'Zachthout (grenen, vuren)', chip: 0.010, doc: 0.5, note: 'Vergevingsgezind; ideaal om te oefenen.' },
  hardwood: { name: 'Hardhout (eik, beuk, noten)', chip: 0.008, doc: 0.3, note: 'Eik is hard: liever een extra laag dan te diep in één keer.' },
  mdf: { name: 'MDF', chip: 0.011, doc: 0.5, note: 'Veel fijn stof: zet afzuiging aan en draag een stofmasker.' },
  plywood: { name: 'Multiplex / berken triplex', chip: 0.009, doc: 0.4, note: 'Lijm tussen de lagen slijt je frees sneller.' },
  acrylic: { name: 'Acryl (plexiglas)', chip: 0.008, doc: 0.25, note: 'Gebruik bij voorkeur een 1-snijkant frees, anders smelt het plastic.' },
  plastic: { name: 'Kunststof (HDPE, POM)', chip: 0.010, doc: 0.4, note: 'Snelle voeding houdt het plastic koel.' },
  alu: { name: 'Aluminium (gevorderd)', chip: 0.003, doc: 0.08, note: 'Lastig met 80 W: heel ondiep frezen en smeren met WD-40 of alcohol.' },
};

export const SPINDLES = {
  '80w': { name: '80 W standaard (775-motor, ER11)', maxRpm: 8000, power: 0.6 },
  '500w': { name: '500 W upgrade', maxRpm: 12000, power: 1 },
  custom: { name: 'Eigen spindel', maxRpm: null, power: 0.8 },
};

export const TOOL_TYPES = {
  flat: 'Vlakfrees',
  vbit: 'V-frees',
  ball: 'Kogelkopfrees',
};

const round = (v, s) => Math.round(v / s) * s;

/** Snijbreedte van een frees op een bepaalde diepte (V-frees wordt breder naarmate dieper). */
export function cutWidthAt(tool, depth) {
  if (tool.type === 'vbit') {
    const w = (tool.tip || 0) + 2 * Math.max(0, depth) * Math.tan((tool.angle || 60) * Math.PI / 360);
    return Math.min(tool.d, w);
  }
  if (tool.type === 'ball') {
    const r = tool.d / 2, dd = Math.min(depth, r);
    return Math.min(tool.d, 2 * Math.sqrt(Math.max(0, r * r - (r - dd) * (r - dd))));
  }
  return tool.d;
}

/**
 * Bereken aanbevolen instellingen.
 * @returns {{rpm, feed, plunge, stepdown, stepover, chip, explain:string[]}}
 */
export function calcFeeds(tool, matKey, machine) {
  const mat = MATERIALS[matKey] || MATERIALS.hardwood;
  const sp = SPINDLES[machine.spindle] || SPINDLES.custom;
  const D = tool.d || 3.175;
  // V-frezen snijden alleen met de punt: rekenen met de schachtdiameter en min. 2 snijkanten
  const flutes = tool.type === 'vbit' ? Math.max(2, tool.flutes || 2) : Math.max(1, tool.flutes || 2);
  const rpm = machine.maxRpm || sp.maxRpm || 8000;
  const effD = D;
  const chip = Math.min(0.08, Math.max(0.004, mat.chip * effD));
  let feed = rpm * flutes * chip;
  const maxFeed = machine.maxFeed || 1200;
  const capped = feed > maxFeed;
  feed = Math.max(100, Math.min(maxFeed, round(feed, 10)));
  const plunge = Math.max(50, round(feed * 0.3, 10));
  let stepdown = D * mat.doc * sp.power;
  if (tool.type === 'vbit') stepdown = Math.min(1.5, stepdown * 1.5);
  stepdown = Math.max(0.1, round(stepdown, 0.05));
  const stepover = tool.type === 'ball' ? 0.15 : tool.type === 'vbit' ? 0.3 : 0.4;
  const explain = [
    `Spaanbelasting ${chip.toFixed(3).replace('.', ',')} mm: hoe dik elke snijkant per omwenteling afschraapt.`,
    `Voeding = toerental × snijkanten × spaanbelasting = ${rpm} × ${flutes} × ${chip.toFixed(3).replace('.', ',')} ≈ ${Math.round(rpm * flutes * chip)} mm/min${capped ? `, begrensd tot ${maxFeed} mm/min (machinelimiet)` : ''}.`,
    `Insteekvoeding is 30 % van de voeding: naar beneden boren belast de frees zwaarder.`,
    `Diepte per laag = ${Math.round(mat.doc * 100)} % van de diameter × ${sp.power} (vermogen spindel) = ${String(stepdown).replace('.', ',')} mm.`,
  ];
  if (mat.note) explain.push(mat.note);
  return { rpm, feed, plunge, stepdown, stepover, chip, explain };
}
