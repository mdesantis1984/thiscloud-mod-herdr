import { existsSync, closeSync, openSync, readSync, statSync } from 'node:fs';
import { homedir, release } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { Transport, nvidiaLibraryPath } from './transport.mjs';
import { createServerChannel } from './server-channel.mjs';

const GPU_ENGINE = 'whisper';
const RETRY_MS = 300000; // Cooldown before a higher tier is tried again after a fallback.
const GUARD_EVENT = '/var/lib/nvidia-boot-guard/last-event';

// PI_VOICE_ENGINE unset (and no legacy-only PI_MOONSHINE_HOME) or unknown means automatic fallback.
// Automatic never touches CUDA: local LLMs own the whole VRAM. TinyASR INT4 CPU (~90 MiB RAM) runs first when
// installed, falling back seamlessly to Parakeet CPU, Whisper NPU, and Moonshine.
export function enginePolicy(env = process.env) {
  const value = env.PI_VOICE_ENGINE ?? (env.PI_MOONSHINE_HOME ? 'moonshine' : 'auto');
  if (value === 'whisper') return { policy: 'whisper', candidates: ['whisper', 'tinyasr', 'parakeet', 'whisper-npu', 'moonshine'] };
  if (value === 'tinyasr') return { policy: 'tinyasr', candidates: ['tinyasr', 'parakeet', 'whisper-npu', 'moonshine'] };
  if (value === 'moonshine') return { policy: 'moonshine', candidates: ['moonshine'] };
  if (value === 'whisper-npu') return { policy: 'whisper-npu', candidates: ['whisper-npu', 'moonshine'] };
  if (value === 'parakeet') return { policy: 'parakeet', candidates: ['parakeet', 'whisper-npu', 'moonshine'] };
  return { policy: 'auto', candidates: ['tinyasr', 'parakeet', 'whisper-npu', 'moonshine'] };
}

export function engineRuntime(engine, env = process.env, home = homedir(), platform = process.platform) {
  if (engine === 'tinyasr') {
    const root = env.PI_VOICE_TINYASR_HOME ?? join(home, '.gentle-shell', 'voice-tinyasr');
    const binName = platform === 'win32' ? 'thiscloud-tinyasr.exe' : 'thiscloud-tinyasr';
    return {
      engine,
      short: 'TinyASR CPU',
      label: 'TinyASR INT4 · CPU',
      gpu: false,
      native: true,
      root,
      command: join(root, 'bin', binName),
      model: join(root, 'models'),
    };
  }
  if (engine === 'whisper') {
    const root = env.PI_VOICE_ASR_HOME ?? join(home, '.gentle-shell', 'voice-asr');
    return { engine, short: 'Whisper', label: 'Whisper large-v3-turbo · GPU', gpu: true, root,
      python: join(root, '.venv', 'bin', 'python'), model: join(root, 'models', 'faster-whisper-large-v3-turbo') };
  }
  if (engine === 'parakeet') {
    const root = env.PI_VOICE_PARAKEET_HOME ?? join(home, '.gentle-shell', 'voice-parakeet');
    return { engine, short: 'Parakeet CPU', label: 'Parakeet TDT v3 · CPU', gpu: false, root,
      python: join(root, '.venv', 'bin', 'python'), model: join(root, 'models', 'parakeet-tdt-0.6b-v3-int8') };
  }
  if (engine === 'whisper-npu') {
    const root = env.PI_VOICE_NPU_HOME ?? join(home, '.gentle-shell', 'voice-npu');
    return { engine, short: 'Whisper NPU', label: 'Whisper NPU (small+turbo)', gpu: false, root,
      python: join(root, '.venv', 'bin', 'python'), model: join(root, 'models') };
  }
  const root = env.PI_MOONSHINE_HOME ?? join(home, '.gentle-shell', 'voice-moonshine');
  return { engine, short: 'Moonshine CPU', label: 'Moonshine CPU', gpu: false, root,
    python: join(root, 'venv', 'bin', 'python'),
    model: join(root, 'models', 'download.moonshine.ai', 'model', 'tiny-streaming-es', 'quantized_26_08_24') };
}

export function transportOptions(runtime, env = process.env) {
  if (runtime.engine === 'tinyasr') {
    const rawLang = typeof env?.PI_VOICE_LANGUAGE === 'string' ? env.PI_VOICE_LANGUAGE.trim().toLowerCase() : '';
    const lang = rawLang && rawLang !== 'auto' ? rawLang : 'es';
    return {
      command: runtime.command,
      args: ['serve-stdio', '--models-dir', runtime.model, '--lang', lang],
      model: runtime.model,
      engine: runtime.engine,
      idleMs: 300000,
      readyTimeout: 10000,
      timeout: 20000,
    };
  }
  if (runtime.engine === 'parakeet') {
    return { python: runtime.python, model: runtime.model, engine: runtime.engine,
      readyTimeout: 30000, timeout: 20000 };
  }
  // User-space Intel runtime extracted under the root (no system install). A cold NPU compile takes ~137 s; the
  // longest STOP (a commit pass queued behind the final one) stays well under the larger request timeout.
  if (runtime.engine === 'whisper-npu') {
    return { python: runtime.python, model: runtime.model, engine: runtime.engine,
      libraryPath: join(runtime.root, 'sysroot', 'usr', 'lib', 'x86_64-linux-gnu'),
      env: { OCL_ICD_VENDORS: join(runtime.root, 'icd') }, readyTimeout: 180000, timeout: 20000 };
  }
  return { python: runtime.python, model: runtime.model, engine: runtime.engine,
    // Whisper unloads from VRAM after 120 s without a take and may need a cold model read.
    ...(runtime.gpu ? { libraryPath: nvidiaLibraryPath(runtime.root), idleMs: 120000, readyTimeout: 30000 } : {}) };
}

// The shared voice server lives in $XDG_RUNTIME_DIR/pi-voice (NPU) or pi-voice-parakeet (Parakeet). Without a usable
// runtime dir (set, absolute, an existing directory) the engine keeps its own per-session bridge.
export function sharedServerDir(env = process.env, engine = 'whisper-npu') {
  const base = env.XDG_RUNTIME_DIR;
  if (!base || !isAbsolute(base)) return undefined;
  const sub = engine === 'parakeet' ? 'pi-voice-parakeet' : 'pi-voice';
  try { return statSync(base).isDirectory() ? join(base, sub) : undefined; } catch { return undefined; }
}

// Last event written by the host boot guard (scripts/host/nvidia-boot-guard): first line only, control characters removed.
export function guardEvent(path = GUARD_EVENT) {
  let fd;
  try {
    fd = openSync(path, 'r');
    const buffer = Buffer.alloc(2048);
    const size = readSync(fd, buffer, 0, buffer.length, 0);
    return buffer.toString('utf8', 0, size).split(/\r?\n/)[0]
      .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim();
  } catch { return ''; } finally { if (fd !== undefined) closeSync(fd); }
}

// The NVIDIA proc file exists only while the kernel module is loaded. PI_VOICE_NVIDIA_PROC overrides it (tests).
export const nvidiaProc = (env = process.env) => env.PI_VOICE_NVIDIA_PROC || '/proc/driver/nvidia/version';
const defaultGpuReady = () => existsSync(nvidiaProc());

// Same surface as Transport for index.ts/Controller, over an ordered list of engines. The underlying Transport is
// created lazily per candidate. Whisper is skipped when the GPU is missing, and a candidate that fails before it ever
// became ready hands the pending START to the next one without the failure reaching the Controller.
export class FallbackTransport {
  shut = false;

  constructor(options) {
    this.o = options;
    this.candidates = options.candidates;
    this.create = options.create ?? (o => new Transport(o));
    this.gpuReady = options.gpuReady ?? defaultGpuReady;
    this.now = options.now ?? Date.now;
    this.env = options.env ?? process.env;
    this.createChannel = options.createChannel ?? (dir => createServerChannel({ dir }));
    this.retryMs = options.retryMs ?? RETRY_MS;
  }

  runtimeAt(index) { return (this.o.runtime ?? (name => engineRuntime(name)))(this.candidates[index]); }

  live() { return this.current && !this.current.transport.closed ? this.current : undefined; }

  // Pure selection: the first candidate, Whisper skipped without a GPU while another candidate remains.
  pick() { return this.resume ?? (this.skipsGpu() ? 1 : 0); }

  skipsGpu() { return this.candidates[0] === GPU_ENGINE && this.candidates.length > 1 && !this.gpuReady(); }

  get runtime() { return this.live()?.runtime ?? this.runtimeAt(this.pick()); }
  get engine() { return this.runtime.engine; }
  get label() { return this.runtime.label; }
  get child() { return this.live()?.transport.child; }
  get started() { return this.current !== undefined; }
  get closed() { return this.shut || (this.current?.transport.closed ?? false); }

  announce(text, runtime) { this.o.notify?.(text, { engine: runtime.engine, label: runtime.label }); }

  gpuNotice(to) {
    this.announce(`Motor de voz: GPU no disponible (kernel ${this.o.kernel ?? release()}), se usa ${to.short}.`, to);
  }

  select() {
    const skipped = this.resume === undefined && this.skipsGpu();
    const index = skipped ? 1 : this.pick();
    this.resume = undefined;
    const runtime = this.runtimeAt(index);
    const entry = { index, runtime };
    entry.transport = this.create({ ...transportOptions(runtime, this.env), bridge: this.o.bridge,
      ...(this.o.spawnChild ? { spawnChild: this.o.spawnChild } : {}),
      ...this.sharedOptions(runtime),
      event: m => { if (entry === this.current) this.o.event(m); },
      failure: (message, reason) => this.onFailure(entry, message, reason) });
    this.current = entry;
    // Announced once per FallbackTransport: later reselections without a GPU stay quiet.
    if (skipped && !this.skipAnnounced) { this.skipAnnounced = true; this.gpuNotice(runtime); }
    return entry;
  }

  // Parakeet and Whisper NPU talk to a single per-user voice_server.py instead of spawning per-session bridges.
  sharedOptions(runtime) {
    if (runtime.engine !== 'parakeet' && runtime.engine !== 'whisper-npu') return {};
    const dir = sharedServerDir(this.env, runtime.engine);
    if (!dir) return {};
    this.channels ??= new Map();
    if (!this.channels.has(dir)) this.channels.set(dir, this.createChannel(dir)); // one factory per dir: its spawn rate limit covers every reconnection
    return { shared: true, spawnChild: this.channels.get(dir), bridge: join(dirname(this.o.bridge), 'voice_server.py') };
  }

  onFailure(entry, message, reason) {
    if (entry !== this.current) return;
    const next = entry.index + 1;
    if (entry.transport.booted || next >= this.candidates.length || this.shut) return this.o.failure(message, reason);
    const to = this.runtimeAt(next);
    this.current = undefined;
    this.resume = next;
    this.switched = entry;
    this.fellBackAt = this.now();
    void Promise.resolve(entry.transport.close?.()).catch(() => {});
    if (reason === 'gpu-unavailable') this.gpuNotice(to);
    else if (reason === 'out-of-memory') this.announce(`Motor de voz: ${entry.runtime.short} no arrancó (sin memoria), se usa ${to.short}.`, to);
    else this.announce(`Motor de voz: ${entry.runtime.short} no arrancó, se usa ${to.short}.`, to);
  }

  async send(message) {
    if (this.shut) throw new Error('Engine closed');
    if (message.op === 'START') return this.start(message);
    if (message.op === 'CANCEL' && this.take === message.id) this.take = undefined; // abandons a pending retry
    const entry = this.live();
    if (!entry) {
      if (message.op === 'CANCEL') return;
      throw new Error('Engine closed');
    }
    try { return await entry.transport.send(message); } catch (error) {
      if (message.op === 'CANCEL' && entry.transport.closed) return; // the take died with its engine
      throw error;
    }
  }

  // A fallen-back engine is retried at a START once retryMs passed; the initial no-GPU skip never counts as a fallback.
  async retryHigher() {
    const live = this.live();
    if (!live || this.fellBackAt === undefined || live.index <= this.pick() || this.now() - this.fellBackAt < this.retryMs) return;
    this.current = undefined;
    this.fellBackAt = undefined;
    await Promise.resolve(live.transport.close?.()).catch(() => {});
  }

  async start(message) {
    this.take = message.id;
    await this.retryHigher();
    if (this.take !== message.id) return; // cancelled while the lower engine was closing
    for (;;) {
      const entry = this.live() ?? this.select();
      try { return await entry.transport.send(message); } catch (error) {
        if (this.shut || this.switched !== entry) throw error;
        this.switched = undefined;
        if (this.take !== message.id) return; // cancelled while the engine was switching
      }
    }
  }

  async close() {
    this.shut = true;
    await this.current?.transport.close();
  }
}
