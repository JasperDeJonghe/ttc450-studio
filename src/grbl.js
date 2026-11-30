// GRBL-verbinding via Web Serial (Chrome / Edge). Werkt met de MKS DLC32 in de TTC450.

export const STATE_NL = {
  Idle: 'Klaar', Run: 'Bezig', Hold: 'Gepauzeerd', Jog: 'Bewegen', Alarm: 'Alarm', Door: 'Deur open',
  Check: 'Testmodus', Home: 'Homen', Sleep: 'Slaapstand', Tool: 'Gereedschapswissel', Disconnected: 'Niet verbonden', Connecting: 'Verbinden…',
};

export const ALARMS = {
  1: 'Eindschakelaar geraakt (hard limit). Machine is gestopt; positie is onzeker. Ontgrendel, beweeg weg van de schakelaar en home opnieuw.',
  2: 'Beweging zou buiten het werkgebied gaan (soft limit). Controleer je nulpunt en de grootte van je ontwerp.',
  3: 'Gereset tijdens beweging. Positie kan verloren zijn: home opnieuw of stel het nulpunt opnieuw in.',
  4: 'Sonde stond al in contact voor het meten begon. Controleer de krokodillenklem en de plaat.',
  5: 'Sonde heeft geen contact gemaakt binnen de afstand. Begin dichter bij de plaat of controleer de bedrading.',
  6: 'Homen afgebroken (reset tijdens homen).',
  7: 'Homen mislukt: deur open tijdens homen.',
  8: 'Homen mislukt: kon niet loskomen van de eindschakelaar.',
  9: 'Homen mislukt: geen eindschakelaar gevonden. Heeft je machine eindschakelaars en zijn ze aangesloten?',
  10: 'Homen mislukt (dubbele schakelaar).',
};

export const ERRORS = {
  1: 'Onbekend commando (verwacht een letter).',
  2: 'Ongeldig getal in het commando.',
  3: 'Ongeldig $-commando.',
  5: 'Homen is niet ingeschakeld ($22=0). Je machine heeft mogelijk geen eindschakelaars.',
  8: 'Commando alleen toegestaan als de machine Klaar (Idle) is.',
  9: 'Machine is vergrendeld (alarm). Klik op Ontgrendelen of Home.',
  10: 'Soft limits vereisen homen.',
  15: 'Jog-beweging valt buiten het werkgebied.',
  16: 'Ongeldig jog-commando.',
  20: 'Niet-ondersteund G-code commando.',
  22: 'Geen voeding (F) ingesteld.',
  24: 'Twee commando’s die dezelfde as gebruiken in één regel.',
  33: 'Ongeldig doel voor de beweging.',
};

export class Grbl extends EventTarget {
  constructor() {
    super();
    this.port = null;
    this.connected = false;
    this.status = { state: 'Disconnected', mpos: [0, 0, 0], wpos: [0, 0, 0], wco: [0, 0, 0], feed: 0, spindle: 0, ov: [100, 100, 100], pins: '' };
    this.settings = {};
    this.queue = [];
    this.sent = [];
    this.bufSize = 120;
    this.job = null;
    this.writeChain = Promise.resolve();
    this.enc = new TextEncoder();
  }

  static supported() { return 'serial' in navigator; }

  emitE(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  log(text, kind = 'in') { this.emitE('log', { text, kind, t: Date.now() }); }

  async connect(baud = 115200) {
    if (!Grbl.supported()) throw new Error('Je browser ondersteunt geen Web Serial. Gebruik Chrome of Edge op een computer.');
    const port = await navigator.serial.requestPort();
    this.setState('Connecting');
    await port.open({ baudRate: baud, bufferSize: 8192 });
    this.port = port;
    this.connected = true;
    this.writer = port.writable.getWriter();
    this.readLoop();
    this.emitE('connection', true);
    this.log(`Verbonden op ${baud} baud`, 'sys');
    // ESP32 herstart vaak bij verbinden; geef het even
    setTimeout(() => { if (this.connected) this.write('\r\n\r\n'); }, 1200);
    setTimeout(() => { if (this.connected) this.send('$I'); }, 1800);
    this.poll = setInterval(() => { if (this.connected) this.realtime('?'); }, 250);
    port.addEventListener?.('disconnect', () => this.cleanup('Verbinding verbroken (kabel los?)'));
  }

  async disconnect() {
    try { this.reader && (await this.reader.cancel()); } catch { /* */ }
    try { this.writer && this.writer.releaseLock(); } catch { /* */ }
    try { this.port && (await this.port.close()); } catch { /* */ }
    this.cleanup('Verbinding gesloten');
  }

  cleanup(msg) {
    if (!this.connected && !this.port) return;
    clearInterval(this.poll);
    this.connected = false;
    this.port = null;
    this.queue = []; this.sent = [];
    if (this.job) { this.job.running = false; this.emitE('job', { ...this.job, ended: 'disconnect' }); this.job = null; }
    this.setState('Disconnected');
    this.emitE('connection', false);
    this.log(msg, 'sys');
  }

  async readLoop() {
    const dec = new TextDecoder();
    let buf = '';
    while (this.port && this.port.readable) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).replace(/\r$/, '').trim();
            buf = buf.slice(i + 1);
            if (line) this.handle(line);
          }
        }
      } catch (e) {
        this.log('Leesfout: ' + e.message, 'err');
      } finally {
        try { this.reader.releaseLock(); } catch { /* */ }
      }
      if (!this.connected) break;
      // poort is weg
      this.cleanup('Verbinding verbroken');
      break;
    }
  }

  write(str) {
    if (!this.writer) return Promise.resolve();
    this.writeChain = this.writeChain.then(() => this.writer.write(this.enc.encode(str))).catch((e) => this.log('Schrijffout: ' + e.message, 'err'));
    return this.writeChain;
  }

  /** Realtime-commando (geen buffer): ? ! ~ 0x18 0x85 overrides */
  realtime(ch) { if (this.connected) this.write(ch); }

  /** Eén regel versturen (wordt in de wachtrij gezet, character-counting). */
  send(line, silent = false) {
    if (!this.connected) return false;
    line = String(line).trim();
    if (!line) return false;
    this.queue.push({ line, silent });
    this.pump();
    return true;
  }

  pump() {
    let used = this.sent.reduce((a, s) => a + s.len, 0);
    while (this.queue.length) {
      const next = this.queue[0];
      const len = next.line.length + 1;
      if (used + len > this.bufSize && this.sent.length) break;
      this.queue.shift();
      this.sent.push({ ...next, len });
      used += len;
      this.write(next.line + '\n');
      if (!next.silent && !next.job) this.log(next.line, 'out');
    }
  }

  ack(ok, code) {
    const s = this.sent.shift();
    if (!ok) {
      const msg = ERRORS[code] || 'Onbekende fout';
      this.log(`error:${code} — ${msg}${s ? `  (regel: ${s.line})` : ''}`, 'err');
      this.emitE('error', { code, msg, line: s?.line });
    } else if (s && !s.job && !s.silent) this.log('ok', 'ok');
    if (s && s.job && this.job) {
      this.job.done++;
      if (!ok) this.job.errors.push({ code, line: s.line });
      this.emitE('job', { ...this.job });
      if (this.job.done >= this.job.total) this.finishJob('done');
    }
    this.pump();
  }

  handle(line) {
    if (line.startsWith('<')) return this.parseStatus(line);
    if (line === 'ok') return this.ack(true);
    let m;
    if ((m = /^error:(\d+)/.exec(line))) return this.ack(false, +m[1]);
    if ((m = /^ALARM:(\d+)/.exec(line))) {
      const msg = ALARMS[m[1]] || 'Onbekend alarm';
      this.log(`ALARM:${m[1]} — ${msg}`, 'err');
      this.emitE('alarm', { code: +m[1], msg });
      if (this.job) this.finishJob('alarm');
      return;
    }
    if (/^Grbl|^\[VER|^\[OPT/.test(line)) {
      this.log(line, 'in');
      if (/^Grbl/.test(line)) {
        // herstart: buffers leeg
        this.sent = []; this.queue = [];
        if (this.job) this.finishJob('reset');
        this.emitE('welcome', line);
      }
      return;
    }
    if ((m = /^\$(\d+)=([\d.\-]+)/.exec(line))) {
      this.settings[m[1]] = parseFloat(m[2]);
      this.emitE('settings', this.settings);
      this.log(line, 'in');
      return;
    }
    if ((m = /^\[PRB:([\d.\-]+),([\d.\-]+),([\d.\-]+)(?:,[\d.\-]+)*:(\d)\]/.exec(line))) {
      this.emitE('probe', { pos: [+m[1], +m[2], +m[3]], ok: m[4] === '1' });
      this.log(line, 'in');
      return;
    }
    this.log(line, 'in');
  }

  parseStatus(line) {
    const parts = line.slice(1, -1).split('|');
    const st = this.status;
    const [state, sub] = parts[0].split(':');
    st.state = state; st.sub = sub;
    st.pins = '';
    for (const p of parts.slice(1)) {
      const [k, v] = p.split(':');
      const nums = v ? v.split(',').map(Number) : [];
      if (k === 'MPos') { st.mpos = nums; st.wpos = nums.map((n, i) => n - (st.wco[i] || 0)); }
      else if (k === 'WPos') { st.wpos = nums; st.mpos = nums.map((n, i) => n + (st.wco[i] || 0)); }
      else if (k === 'WCO') { st.wco = nums; if (parts.some((q) => q.startsWith('MPos'))) st.wpos = st.mpos.map((n, i) => n - nums[i]); }
      else if (k === 'FS') { st.feed = nums[0]; st.spindle = nums[1] || 0; }
      else if (k === 'F') { st.feed = nums[0]; }
      else if (k === 'Ov') st.ov = nums;
      else if (k === 'Pn') st.pins = v;
    }
    this.emitE('status', st);
  }

  setState(s) { this.status.state = s; this.emitE('status', this.status); }

  // ---------- taken
  startJob(lines, meta = {}) {
    if (!this.connected) throw new Error('Niet verbonden');
    if (this.job) throw new Error('Er loopt al een taak');
    this.job = { total: lines.length, done: 0, started: Date.now(), errors: [], running: true, ...meta };
    for (const line of lines) this.queue.push({ line, job: true });
    this.log(`Taak gestart: ${lines.length} regels`, 'sys');
    this.emitE('job', { ...this.job });
    this.pump();
  }

  finishJob(reason) {
    if (!this.job) return;
    const j = { ...this.job, running: false, ended: reason, finished: Date.now() };
    this.job = null;
    this.queue = this.queue.filter((q) => !q.job);
    this.log(reason === 'done' ? 'Taak klaar' : `Taak gestopt (${reason})`, 'sys');
    this.emitE('job', j);
  }

  pause() { this.realtime('!'); }
  resume() { this.realtime('~'); }

  /** Noodstop: feed hold + soft reset. Spindel stopt, positie blijft meestal geldig na hold. */
  stop() {
    this.realtime('!');
    setTimeout(() => {
      this.realtime('\x18');
      this.queue = []; this.sent = [];
      if (this.job) this.finishJob('gestopt');
    }, 120);
  }

  jog(axis, dist, feed) {
    this.send(`$J=G91 G21 ${axis}${(+dist).toFixed(3)} F${Math.round(feed)}`);
  }
  jogCancel() { this.realtime('\x85'); }
}
