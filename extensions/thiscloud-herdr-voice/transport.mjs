import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { release } from 'node:os';
import { join } from 'node:path';
import { LineDecoder } from './controller.mjs';

// The bridge reports {kind:'error', reason:'gpu-unavailable'} when CUDA sees no device.
export function gpuUnavailableMessage(kernel = release()) {
  return `GPU NVIDIA no disponible: el kernel ${kernel} no tiene el driver NVIDIA cargado. `
    + 'Diagnóstico: scripts/gpu-doctor.sh · alternativa CPU: PI_VOICE_ENGINE=moonshine en una sesión nueva.';
}

export const OUT_OF_MEMORY_MESSAGE = 'Sin memoria para cargar el motor de voz.';
export const BUSY_MESSAGE = 'El dictado está en uso en otra sesión de Pi.';

// Cheap status probe: the proc file exists only while the NVIDIA kernel module is loaded.
export function gpuStatus(engine, exists = existsSync, kernel = release()) {
  if (engine === 'tinyasr') return 'GPU: no usada (TinyASR INT4 CPU)';
  if (engine === 'moonshine') return 'GPU: no usada (Moonshine CPU)';
  if (engine === 'whisper-npu') return 'GPU: no usada (Whisper en la NPU)';
  return exists('/proc/driver/nvidia/version')
    ? 'GPU: driver NVIDIA cargado'
    : `GPU: sin driver NVIDIA (kernel ${kernel}) · ver scripts/gpu-doctor.sh`;
}

// ctranslate2 needs the pip-installed CUDA libs on the loader path (T1: libcublas.so.12 otherwise).
export function nvidiaLibraryPath(root) {
  const dirs = [];
  try {
    const lib = join(root, '.venv', 'lib');
    for (const python of readdirSync(lib).filter(n => n.startsWith('python')).sort()) {
      const nvidia = join(lib, python, 'site-packages', 'nvidia');
      for (const name of readdirSync(nvidia).sort()) {
        try { readdirSync(join(nvidia, name, 'lib')); dirs.push(join(nvidia, name, 'lib')); } catch { /* no lib dir */ }
      }
    }
  } catch { /* venv missing: the bridge reports the load failure */ }
  return dirs.join(':');
}

export class Transport {
  closed = false;
  pending = new Map();
  sequence = 0;
  constructor(options) { this.o = options; this.timeout = options.timeout ?? 10000; }

  wait(key, ms = this.timeout) {
    if (this.pending.size >= 4 || this.pending.has(key)) throw new Error('Request limit');
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail('El motor de voz no responde.'), ms);
      this.pending.set(key, { resolve, reject, timer });
    });
  }

  settle(key) {
    const p = this.pending.get(key);
    if (p) { clearTimeout(p.timer); this.pending.delete(key); p.resolve(); }
  }

  boot() {
    if (this.closed) return Promise.reject(new Error('Engine closed'));
    if (this.ready) return this.ready;
    this.ready = this.wait('ready', this.o.readyTimeout ?? this.timeout);
    this.exited = false;
    this.booted = false; // Describes the current child: a respawn after an idle unload must answer ready again.
    const engine = this.o.engine ?? 'whisper';
    // The GPU engine needs CUDA visible; the CPU and NPU engines keep GPUs hidden from their child.
    const hideGpu = engine === 'tinyasr' || engine === 'moonshine' || engine === 'whisper-npu';
    const isNative = typeof this.o.command === 'string' && this.o.command.length > 0;
    const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1',
      ...(hideGpu ? { CUDA_VISIBLE_DEVICES: '', HIP_VISIBLE_DEVICES: '' } : {}),
      ...(isNative || engine === 'moonshine' ? {}
        : { LD_LIBRARY_PATH: [this.o.libraryPath, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') }),
      ...this.o.env };
    try {
      const execBin = isNative ? this.o.command : this.o.python;
      const execArgs = isNative
        ? (Array.isArray(this.o.args) ? this.o.args : [])
        : ['-u', '-B', this.o.bridge, this.o.model, engine];
      const child = (this.o.spawnChild ?? spawn)(execBin, execArgs, {
        shell: false, stdio: ['pipe', 'pipe', 'ignore'], env,
      });
      this.child = child;
      const current = () => child === this.child; // An unloaded child must not affect its successor.
      const decoder = new LineDecoder(m => {
        if (this.closed || !current()) return;
        if (m.kind === 'error') {
          const text = m.reason === 'gpu-unavailable' ? gpuUnavailableMessage()
            : m.reason === 'out-of-memory' ? OUT_OF_MEMORY_MESSAGE : 'Falló el proceso del motor de voz.';
          return this.fail(text, m.reason);
        }
        // The shared server already sent ready, so the engine counts as booted: no fallback, the next take reconnects.
        if (m.kind === 'busy') return this.fail(BUSY_MESSAGE, 'busy');
        if (m.kind === 'ready') { this.booted = true; this.settle('ready'); }
        else {
          if (m.kind === 'started') this.settle(`${m.id}:START`);
          this.o.event(m);
          if (m.kind === 'stopped') { this.settle(`${m.id}:STOP`); this.endTake(m.id); }
        }
      });
      this.onData = chunk => { try { decoder.push(chunk); } catch { this.fail('Salida del motor de voz inválida.'); } };
      child.stdout.on('data', this.onData);
      child.stdin.on('error', () => current() && this.fail('Canal del motor de voz cerrado.'));
      child.once('error', () => current() && this.fail(isNative ? 'Motor nativo no disponible.' : 'Python no disponible.'));
      child.once('exit', () => {
        if (!current()) return;
        this.exited = true;
        // The shared server exits when idle: with no take and nothing pending that is an unload, not a failure.
        if (this.o.shared && !this.closed && this.take === undefined && !this.pending.size) return this.dropChild();
        this.fail('El motor de voz terminó inesperadamente.');
      });
    } catch { this.fail(isNative ? 'No se pudo iniciar el motor nativo.' : 'No se pudo iniciar Python.'); }
    return this.ready;
  }

  clearIdle() { clearTimeout(this.idle); this.idle = undefined; }

  // Only the reply for the active take may re-arm the idle timer; a late reply for an older take must not.
  endTake(id) {
    if (this.take === id) this.take = undefined;
    this.armIdle();
  }

  // Free the model's VRAM after a quiet period; the next START respawns the child.
  armIdle() {
    this.clearIdle();
    if (!this.o.idleMs || this.closed || this.take !== undefined) return;
    this.idle = setTimeout(() => this.unload(), this.o.idleMs);
    this.idle.unref?.();
  }

  unload() {
    this.idle = undefined;
    if (this.closed || !this.child || this.pending.size || this.take !== undefined) return;
    const child = this.child;
    this.child = undefined;
    this.ready = undefined;
    this.retiring = this.terminate(child, this.onData).then(() => { this.retiring = undefined; });
  }

  // The child is gone and needs no shutdown: the next START boots a new one.
  dropChild() {
    this.clearIdle();
    this.child = undefined;
    this.ready = undefined;
  }

  async send(message) {
    // A CANCEL before the engine is ready never reaches the child, but it still ends the take.
    if (message.op === 'CANCEL' && !this.ready) return this.endTake(message.id);
    if (message.op === 'START') { this.take = message.id; this.clearIdle(); }
    await this.retiring; // Never hold two models in VRAM.
    await this.boot();
    if (this.closed) throw new Error('Engine closed');
    const data = JSON.stringify(message) + '\n';
    if (Buffer.byteLength(data) > 65536 || this.child.stdin.writableLength > 65536) {
      this.fail('Cola de audio excedida.');
      throw new Error('Input limit');
    }
    const reply = ['START', 'STOP'].includes(message.op) ? this.wait(`${message.id}:${message.op}`) : undefined;
    // Attach immediately: an exit during write must not create an unhandled rejection.
    reply?.catch(() => {});
    try {
      const key = `write:${++this.sequence}`;
      const written = this.wait(key);
      written.catch(() => {});
      this.child.stdin.write(data, error => {
        if (error) this.fail('Canal del motor de voz cerrado.');
        else this.settle(key);
      });
      await written;
      await reply;
      if (message.op === 'CANCEL') this.endTake(message.id);
      // Cancelled while booting: nothing else will re-arm the idle timer for this engine.
      if (message.op === 'START' && this.take !== message.id) this.armIdle();
    } catch (error) { this.fail('No se pudo enviar audio.'); throw error; }
  }

  rejectPending() {
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('Engine closed')); }
    this.pending.clear();
  }

  // `booted` tells the owner whether this engine ever answered ready; `reason` is the bridge's error reason.
  fail(message, reason) {
    if (this.closed) return;
    this.closed = true;
    this.rejectPending();
    this.o.failure(message, reason);
    void this.close();
  }

  terminate(child, onData) {
    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(term); clearTimeout(kill); clearTimeout(bound);
        child.stdout.off('data', onData);
        child.off('exit', finish);
        resolve();
      };
      const term = setTimeout(() => child.kill('SIGTERM'), 1000);
      const kill = setTimeout(() => child.kill('SIGKILL'), 2000);
      const bound = setTimeout(finish, 3000);
      child.once('exit', finish);
      child.stdin.end('{"op":"SHUTDOWN"}\n');
    });
  }

  close() {
    if (this.closing) return this.closing;
    this.closed = true;
    this.clearIdle();
    this.rejectPending();
    const child = this.child;
    const live = child && !this.exited;
    if (!live && !this.retiring) return Promise.resolve();
    this.closing = Promise.all([this.retiring, live ? this.terminate(child, this.onData) : undefined]).then(() => {});
    return this.closing;
  }
}
