import { randomUUID } from 'node:crypto';

function canonicalLineId(value) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) return undefined;
    return String(value);
  }
  if (typeof value !== 'string' || value.length > 20 || !/^(0|[1-9][0-9]*)$/.test(value)) return undefined;
  if (value.length === 20 && value > '18446744073709551615') return undefined;
  return value;
}

export const MAX_PCM_BUFFER_BYTES = 16000 * 2 * 60; // 60 s of 16 kHz 16-bit mono PCM (~1.92 MB raw)
const MAX_PCM_BUFFER_B64 = Math.ceil((MAX_PCM_BUFFER_BYTES * 4) / 3);
export const MAX_TAKE_DURATION_MS = 900_000; // 15 minutes per dictation take
export const MAX_TRANSCRIPT_LINES = 2048;
export const MAX_TRANSCRIPT_CHARS = 131072;

export class Controller {
  state = 'idle';
  take;
  constructor(io) { this.io = io; }

  async drain(take) {
    if (take.draining) return take.draining;
    if (take.buffer.length === 0) return;
    let done = false;
    const loop = (async () => {
      try {
        while (this.take === take && take.buffer.length > 0) {
          const pcm = take.buffer.shift();
          take.bufferBytes -= pcm.length;
          await this.io.send({ op: 'AUDIO', id: take.id, pcm });
        }
      } finally {
        done = true;
        take.draining = undefined;
      }
    })();
    if (!done) take.draining = loop;
    return loop;
  }

  async toggle() {
    if (this.state === 'starting') {
      const take = this.take;
      if (!take || take.buffer.length === 0) return this.cancel();
      this.state = 'stopping';
      this.io.state?.(this.state);
      clearTimeout(take.timer);
      take.stopRequested = true;
      try {
        take.mic?.close();
        take.mic = undefined;
        this.io.preview('Finalizando…');
      } catch { if (this.take === take) this.fail('No se pudo finalizar el dictado.'); return; }
      return take.run;
    }
    if (this.state === 'stopping') return;
    if (this.state === 'recording') {
      const take = this.take;
      this.state = 'stopping';
      this.io.state?.(this.state);
      clearTimeout(take.timer);
      try {
        take.mic?.close();
        take.mic = undefined;
        this.io.preview('Finalizando…');
        await this.drain(take);
        if (this.take !== take) return;
        await this.io.send({ op: 'STOP', id: take.id });
      } catch { if (this.take === take) this.fail('No se pudo finalizar el dictado.'); }
      return;
    }
    const take = { id: randomUUID(), lines: new Map(), buffer: [], bufferBytes: 0, ready: false, draining: undefined, stopRequested: false };
    this.take = take;
    this.state = 'starting';
    this.io.state?.(this.state);
    this.io.preview(`Preparando ${this.io.label ?? 'motor de voz'}…`);
    const began = performance.now();
    let reported = false;
    const report = (ok, wait_s = Math.round(performance.now() - began) / 1000) => {
      if (reported) return;
      reported = true;
      this.io.started?.({ wait_s, ok });
    };
    const start = this.io.send({ op: 'START', id: take.id });
    start.catch(() => {});
    const run = (async () => {
      try {
        take.mic = this.io.capture(async (pcm) => {
          if (this.take !== take || (this.state !== 'starting' && this.state !== 'recording')) return;
          if (take.ready && !take.draining && take.buffer.length === 0) {
            await this.io.send({ op: 'AUDIO', id: take.id, pcm });
            return;
          }
          if (take.bufferBytes + pcm.length > MAX_PCM_BUFFER_B64) {
            this.fail('Cola de audio excedida.');
            return;
          }
          take.buffer.push(pcm);
          take.bufferBytes += pcm.length;
          if (take.ready) await this.drain(take);
        }, () => { if (this.take === take) this.fail('Falló la captura de audio.'); }, level => {
          if (this.take === take && (this.state === 'starting' || this.state === 'recording')) this.io.level?.(level);
        });
        const micWait = Math.round(performance.now() - began) / 1000;
        take.timer = setTimeout(() => this.toggle(), MAX_TAKE_DURATION_MS);
        await start;
        if (this.take !== take) return;
        take.ready = true;
        if (take.stopRequested) {
          await this.drain(take);
          if (this.take !== take) return;
          await this.io.send({ op: 'STOP', id: take.id });
          report(true, micWait);
          return;
        }
        this.state = 'recording';
        this.io.state?.(this.state);
        this.io.preview('Grabando · F8/Enter detener · /moonshine-cancel descartar');
        report(true, micWait);
        try {
          await this.drain(take);
        } catch {
          if (this.take === take) this.fail('No se pudo enviar audio.');
        }
      } catch {
        if (this.take === take) { report(false); this.fail('No se pudo iniciar el motor de voz o el micrófono.'); }
      }
    })();
    take.run = run;
    return run;
  }

  receive(m) {
    const take = this.take;
    if (!take || m.id !== take.id) return;
    if (m.kind === 'error') return this.fail('Falló el motor de voz.');
    if (m.kind === 'stopped' && this.state === 'stopping') {
      const text = [...take.lines.values()].filter(l => l.final).map(l => l.text).join(' ').trim();
      this.clear(); // Fence duplicate STOP replies before touching the editor.
      if (text) this.io.paste(text);
      return;
    }
    if (!['partial', 'final'].includes(m.kind)) return;
    const lineId = canonicalLineId(m.line);
    if (lineId === undefined || typeof m.text !== 'string') return this.fail('Protocolo inválido.');
    const clean = m.text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim();
    take.lines.set(lineId, { text: clean, final: m.kind === 'final' });
    const text = [...take.lines.values()].map(l => l.text).join(' ');
    if (take.lines.size > MAX_TRANSCRIPT_LINES || text.length > MAX_TRANSCRIPT_CHARS) return this.fail('Dictado excede el límite de texto.');
    this.io.preview(text.slice(-600));
  }

  clear() {
    const take = this.take;
    this.take = undefined;
    this.state = 'idle';
    this.io.state?.(this.state);
    if (take) {
      clearTimeout(take.timer);
      try { take.mic?.close(); } catch { this.io.error('No se pudo liberar el micrófono.'); }
    }
    this.io.preview('');
    return take;
  }

  cancel() {
    const take = this.clear();
    if (take) void this.io.send({ op: 'CANCEL', id: take.id }).catch(() => {});
  }

  fail(message) { this.cancel(); this.io.error(message); }
}

export class LineDecoder {
  buffer = Buffer.alloc(0);
  constructor(emit) { this.emit = emit; }
  push(chunk) {
    // Check each line, not the combined chunk: one read may contain many lines.
    this.buffer = Buffer.concat([this.buffer, chunk]);
    let end;
    while ((end = this.buffer.indexOf(10)) !== -1) {
      if (end > 65536) throw new Error('NDJSON line limit');
      const message = JSON.parse(this.buffer.subarray(0, end).toString('utf8'));
      this.buffer = this.buffer.subarray(end + 1);
      if (!message || typeof message !== 'object' || Array.isArray(message)) throw new Error('Invalid NDJSON');
      this.emit(message);
    }
    if (this.buffer.length > 65536) throw new Error('NDJSON line limit');
  }
}
