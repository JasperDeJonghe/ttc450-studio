// Tabblad "Leren": uitleg voor beginners + voorbeeldproject.
import { replaceProject, store, defaultProject } from '../state.js';
import { newShape, worldBox, setShapePos } from '../shapes.js';
import { uid } from '../state.js';

export function exampleProject() {
  const P = defaultProject(store.project);
  P.name = 'Onderzetter in eik';
  P.stock = { w: 120, h: 120, t: 8, material: 'hardwood', originXY: 'lower-left', originZ: 'top' };
  const disc = newShape('ellipse', { w: 100, h: 100 }, 10, 10); disc.name = 'Rand';
  const ring = newShape('ellipse', { w: 88, h: 88 }, 16, 16); ring.name = 'Sierring';
  const text = newShape('text', { text: 'EIK', size: 30, font: 'inter', align: 'center', lineHeight: 1.2 }, 0, 0); text.name = 'Tekst';
  P.shapes.push(disc, ring, text);
  const b = worldBox(text);
  setShapePos(text, 60 - b.w / 2, 60 - b.h / 2);
  const v = P.tools.find((t) => t.type === 'vbit') || P.tools[0];
  const f = P.tools.find((t) => t.type === 'flat') || P.tools[0];
  P.operations.push(
    { id: uid('op'), name: 'Tekst en ring graveren', type: 'engrave', enabled: true, shapeIds: [ring.id, text.id], toolId: v.id, depth: 0.6, side: 'on', auto: true, direction: 'conventional', ramp: true, tabs: { enabled: false, count: 4, width: 6, height: 1.5 }, peck: 2, stepover: 0.4 },
    { id: uid('op'), name: 'Onderzetter uitzagen', type: 'profile', enabled: true, shapeIds: [disc.id], toolId: f.id, depth: 8.2, side: 'outside', auto: true, direction: 'conventional', ramp: true, tabs: { enabled: true, count: 3, width: 5, height: 1.5 }, peck: 2, stepover: 0.4 },
  );
  return P;
}

/** Testproject: pocket in een pocket, daarna uitzagen. Toont dat de frees pas begint waar nog hout zit. */
export function testProject() {
  const P = defaultProject(store.project);
  P.name = 'Test: pocket in pocket';
  P.stock = { w: 200, h: 150, t: 10, material: 'plywood', originXY: 'lower-left', originZ: 'top' };
  const outer = newShape('ellipse', { w: 107, h: 107 }, 46.5, 21.5); outer.name = 'Rand';
  const ring = newShape('ellipse', { w: 86, h: 86 }, 57, 32); ring.name = 'Ronde pocket';
  const square = newShape('rect', { w: 33, h: 33, r: 0 }, 83.5, 58.5); square.name = 'Vierkante pocket';
  P.shapes.push(outer, ring, square);
  const f = P.tools.find((t) => t.type === 'flat' && Math.abs(t.d - 3.175) < 0.01) || P.tools.find((t) => t.type === 'flat') || P.tools[0];
  const base = { enabled: true, toolId: f.id, side: 'outside', auto: true, direction: 'conventional', ramp: true, tabs: { enabled: false, count: 4, width: 6, height: 1.5 }, peck: 2, stepover: 0.4 };
  P.operations.push(
    { ...base, id: uid('op'), name: 'Ronde pocket 5 mm', type: 'pocket', shapeIds: [ring.id], depth: 5 },
    { ...base, id: uid('op'), name: 'Vierkante pocket 6 mm', type: 'pocket', shapeIds: [square.id], depth: 6 },
    { ...base, id: uid('op'), name: 'Uitzagen', type: 'profile', shapeIds: [outer.id], depth: 10.2, tabs: { enabled: true, count: 4, width: 6, height: 1.5 } },
  );
  return P;
}

export function renderLearn(el, goto) {
  el.innerHTML = `
  <article class="learn">
    <header>
      <h1>CNC frezen met de TTC450</h1>
      <p class="lead">Alles wat je nodig hebt om van tekening naar gefreesd stuk hout te gaan. Lees dit één keer helemaal door voor je eerste project.</p>
      <div class="btnrow">
        <button class="btn primary" data-act="example">Voorbeeldproject laden: onderzetter in eik</button>
        <button class="btn" data-act="test" data-tip="Een vierkante pocket (6 mm) in een ronde pocket (5 mm), daarna uitzagen met tabs. In de simulatie zie je dat de tweede pocket pas begint te frezen op de bodem van de eerste.">Testproject laden: pocket in pocket</button>
      </div>
    </header>

    <nav class="toc">
      <a href="#l-flow">De vier stappen</a><a href="#l-first">Je eerste keer</a><a href="#l-bits">Frezen kiezen</a>
      <a href="#l-words">Begrippen</a><a href="#l-safety">Veiligheid</a><a href="#l-trouble">Problemen</a><a href="#l-gcode">G-code</a>
    </nav>

    <section id="l-flow">
      <h2>De vier stappen</h2>
      <ol class="steps">
        <li><b>Ontwerp.</b> Teken vormen of importeer een SVG uit Inkscape, Illustrator of Figma. Stel de maat van je werkstuk in: zo groot als het stuk hout dat je vastklemt.</li>
        <li><b>Bewerkingen.</b> Vertel per vorm wat de frees moet doen: graveren, uitkameren, uitzagen (profiel) of boren. Kies de frees en de diepte. Voeding en toerental worden voor je berekend.</li>
        <li><b>Voorbeeld.</b> Bekijk in 3D hoe je hout eruit komt te zien. Controleer de waarschuwingen. Hier kan je ook de G-code downloaden.</li>
        <li><b>Machine.</b> Verbind via USB, zet het nulpunt, tast de omtrek af en start. Blijf bij de machine.</li>
      </ol>
    </section>

    <section id="l-first">
      <h2>Je eerste keer frezen</h2>
      <ol class="steps">
        <li><b>Spoilboard.</b> Leg een offerplaat (MDF of multiplex) op het bed. Als je doorzaagt, frees je daar een beetje in in plaats van in je machine.</li>
        <li><b>Vastklemmen.</b> Klem het werkstuk vlak en stevig vast met de meegeleverde klemmen, of met dubbelzijdig tape + extra klemmen. Klemmen liggen buiten het freesgebied en zijn lager dan de veilige hoogte (standaard 5 mm boven het hout).</li>
        <li><b>Frees plaatsen.</b> Spantang (ER11) in de moer, frees minstens 10 mm in de spantang, aandraaien met de twee sleutels. Spindel uit en stekker weg terwijl je dit doet.</li>
        <li><b>Verbinden.</b> In het tabblad Machine: Verbinden via USB. Staat er Alarm? Klik Ontgrendelen (of Homen als je eindschakelaars hebt).</li>
        <li><b>X/Y-nulpunt.</b> Jog de frees boven de linkeronderhoek van je werkstuk (of het midden, zoals ingesteld). Klik X/Y = 0.</li>
        <li><b>Z-nulpunt.</b> Zak tot de frees het hout net raakt: papiermethode of Z-sonde. Klik Z = 0. Dit is de belangrijkste stap: 1 mm fout = 1 mm te diep of te ondiep.</li>
        <li><b>Omtrek aftasten.</b> De machine rijdt boven het hout rond het freesgebied. Kijk of hij nergens een klem raakt en binnen het hout blijft.</li>
        <li><b>Starten.</b> Zet afzuiging aan, bril op, vink de controlelijst af en klik Start. Hou je hand bij de STOP-knop (bovenaan, of Esc) en blijf erbij.</li>
        <li><b>Frees wisselen?</b> Gebruikt je project meerdere frezen, dan krijg je meerdere taken. Na elke taak: frees wisselen, <i>alleen Z</i> opnieuw op nul zetten, volgende taak starten. X/Y niet aanraken.</li>
      </ol>
    </section>

    <section id="l-bits">
      <h2>Frezen kiezen</h2>
      <dl class="defs">
        <dt>Vlakfrees (flat end mill)</dt>
        <dd>Platte onderkant. Voor uitzagen (profiel), uitkameren en boren. 3,175 mm is de allrounder. Kleinere frezen (1–2 mm) breken snel: ondiep en rustig.</dd>
        <dt>V-frees (graveerfrees)</dt>
        <dd>Puntig. Voor tekst, lijnen en fijne details. Hoe dieper, hoe breder de groef. Een 20°-frees met 0,1 mm punt (zit bij de TTC450) is ideaal voor fijne tekst: op 0,5 mm diep is de groef ±0,28 mm breed.</dd>
        <dt>Kogelkopfrees (ball nose)</dt>
        <dd>Ronde punt. Voor afgeronde groeven en 3D-reliëf. Laat een gladde holle bodem achter.</dd>
        <dt>Up-cut / down-cut</dt>
        <dd>Up-cut trekt spanen omhoog (goed voor diepe sneden, wat rafelig bovenaan). Down-cut duwt naar beneden (strakke bovenkant, ideaal voor multiplex en dunne plaat).</dd>
      </dl>
    </section>

    <section id="l-words">
      <h2>Begrippen</h2>
      <dl class="defs">
        <dt>Werkstuk (stock)</dt><dd>Het stuk materiaal dat je bewerkt.</dd>
        <dt>Nulpunt</dt><dd>Het punt dat je zelf aanwijst als X=0, Y=0, Z=0. Alle coördinaten in de G-code zijn hiertegenover. In het ontwerp zie je het als het blauwe assenkruis.</dd>
        <dt>Werk- vs machinepositie</dt><dd>Machinepositie is waar de machine zelf denkt te zijn (sinds homen of aanzetten). Werkpositie is ten opzichte van jouw nulpunt.</dd>
        <dt>Voeding (feed rate)</dt><dd>Hoe snel de frees zijwaarts beweegt, in mm per minuut.</dd>
        <dt>Insteekvoeding (plunge)</dt><dd>Hoe snel de frees naar beneden gaat.</dd>
        <dt>Toerental (RPM)</dt><dd>Omwentelingen per minuut van de spindel.</dd>
        <dt>Spaanbelasting (chip load)</dt><dd>Hoe dik het spaantje is dat één snijkant per omwenteling neemt. Te dun = wrijven en verbranden, te dik = breken.</dd>
        <dt>Diepte per laag (stepdown)</dt><dd>Hoeveel mm per keer dieper. Een 18 mm plank zaag je door in vele lagen.</dd>
        <dt>Overlap (stepover)</dt><dd>Hoeveel de frees zijwaarts opschuift bij uitkameren, in % van de diameter.</dd>
        <dt>Tabs</dt><dd>Kleine bruggetjes die je stuk vasthouden bij het uitzagen. Achteraf doorsnijden en schuren.</dd>
        <dt>Tegenlopend / meelopend</dt><dd>De richting waarin de frees langs de rand loopt. Tegenlopend (conventional) is rustiger op lichte machines zoals de TTC450.</dd>
        <dt>Joggen</dt><dd>De machine handmatig verplaatsen met de knoppen.</dd>
        <dt>Homen</dt><dd>De machine zoekt zijn eindschakelaars om zijn absolute positie te kennen. Alleen mogelijk als ze aanwezig zijn.</dd>
      </dl>
    </section>

    <section id="l-safety">
      <h2>Veiligheid</h2>
      <ul class="plain">
        <li>Blijf altijd bij de machine terwijl hij draait. Hout kan vlam vatten als een frees blijft wrijven.</li>
        <li>Veiligheidsbril, gehoorbescherming en bij MDF een stofmasker.</li>
        <li>Geen losse kleding, lange haren vast, handen weg van de draaiende frees.</li>
        <li>Wissel frezen alleen als de spindel uit is en stil staat.</li>
        <li>Weet waar de STOP-knop zit: bovenaan rechts, of de Esc-toets. Ken ook de noodstop op je machine.</li>
      </ul>
    </section>

    <section id="l-trouble">
      <h2>Problemen oplossen</h2>
      <dl class="defs">
        <dt>Frees freest in de lucht</dt><dd>Z-nulpunt te hoog gezet, of je werkstuk is dunner dan ingesteld.</dd>
        <dt>Frees gaat veel te diep</dt><dd>Z-nulpunt te laag, of nulpunt Z staat op “onderkant” terwijl je op de bovenkant hebt genuld. Stop meteen.</dd>
        <dt>Verbrand hout, piepend geluid</dt><dd>Voeding te laag of toerental te hoog: de frees wrijft. Verhoog de voeding of verlaag het toerental. Controleer of de frees bot is.</dd>
        <dt>Machine trilt, stappen overgeslagen</dt><dd>Te diep per laag of te snel. Verminder de diepte per laag. Controleer of de V-wielen en riemen goed gespannen zijn.</dd>
        <dt>Ontwerp verschoven of gespiegeld</dt><dd>Controleer waar het nulpunt staat (linksonder vs midden) en of je de frees op dezelfde hoek hebt genuld.</dd>
        <dt>Alarm 2 (soft limit)</dt><dd>Een beweging zou buiten het werkgebied vallen. Je nulpunt staat te dicht bij de rand van de machine.</dd>
        <dt>error:9</dt><dd>De machine is vergrendeld. Klik Ontgrendelen.</dd>
        <dt>Poort is bezet / niet zichtbaar</dt><dd>Sluit Candle, LaserGRBL of andere software. Installeer eventueel de CH340-driver. Probeer een andere USB-kabel (sommige kabels laden alleen op).</dd>
        <dt>Spindel draait niet of op vol toeren</dt><dd>Controleer $30 (max. S) en zet $32=0 (lasermodus uit) via de console.</dd>
      </dl>
    </section>

    <section id="l-gcode">
      <h2>G-code: de taal van de machine</h2>
      <p>Deze site maakt G-code voor je, maar het helpt om te weten wat je in de console ziet.</p>
      <table class="kv">
        <tbody>
          <tr><th>G0 X10 Y20</th><td>Zo snel mogelijk verplaatsen (zonder frezen)</td></tr>
          <tr><th>G1 X10 F600</th><td>Frezend verplaatsen met voeding 600 mm/min</td></tr>
          <tr><th>G21 / G90</th><td>Millimeters / absolute coördinaten</td></tr>
          <tr><th>M3 S1000</th><td>Spindel aan (rechtsom) met snelheid S</td></tr>
          <tr><th>M5</th><td>Spindel uit</td></tr>
          <tr><th>G10 L20 P1 X0</th><td>Huidige positie wordt X = 0 (nulpunt)</td></tr>
          <tr><th>G38.2 Z-25 F60</th><td>Sonde: langzaam zakken tot contact</td></tr>
          <tr><th>$$</th><td>Alle GRBL-instellingen tonen</td></tr>
          <tr><th>$X</th><td>Alarm opheffen (ontgrendelen)</td></tr>
          <tr><th>$H</th><td>Homen</td></tr>
          <tr><th>?</th><td>Status opvragen (doet deze site automatisch)</td></tr>
        </tbody>
      </table>
    </section>
  </article>`;

  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act="example"]');
    if (a) { replaceProject(exampleProject()); goto('design'); }
    if (e.target.closest('[data-act="test"]')) { replaceProject(testProject()); goto('preview'); }
    const t = e.target.closest('.toc a');
    if (t) { e.preventDefault(); el.querySelector(t.getAttribute('href'))?.scrollIntoView({ behavior: 'smooth' }); }
  });
}
