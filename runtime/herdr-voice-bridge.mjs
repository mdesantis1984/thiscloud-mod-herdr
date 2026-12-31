#!/usr/bin/env node
// Bridges Herdr's GPUI Chat Composer directly to the user's local `PI Voice To Text`
// package (reusing its exact FallbackTransport, shared voice_server.py NPU/Whisper/Moonshine
// engines, Controller, and PvRecorder capture). Runs only for the duration of one take.
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const MAX_VOICE_TAKE_MS = 900_000; // 15 minutes per dictation take
export const VOICE_FINALIZE_GRACE_MS = 20_000; // 20 seconds grace to flush final transcript on cap
export const VOICE_LEVEL_PUBLISH_MS = 75; // ~13 Hz waveform publish cadence aligned with Herdr poll
export const DEFAULT_VOICE_IDLE_MINUTES = "15";

export function resolveDefaultVoiceIdleMinutes(env = process.env) {
  const existing = typeof env?.PI_VOICE_IDLE_MINUTES === "string" ? env.PI_VOICE_IDLE_MINUTES.trim() : "";
  return existing || DEFAULT_VOICE_IDLE_MINUTES;
}

const VALID_DICTATION_ENGINES = new Set(["auto", "tinyasr", "parakeet", "whisper"]);
const VALID_VOICE_LANGUAGES = new Set(["es", "en", "pt", "it", "auto"]);

export function readVoiceSettingsFile(settingsPath) {
  if (!settingsPath || typeof settingsPath !== "string") return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function applyVoiceSettingsToEnv(settings, env = process.env) {
  if (!settings || typeof settings !== "object" || !env || typeof env !== "object") return env;
  const eng = typeof settings.dictationEngine === "string" ? settings.dictationEngine.trim().toLowerCase() : "";
  if (!env.PI_VOICE_ENGINE && VALID_DICTATION_ENGINES.has(eng) && eng !== "auto") {
    env.PI_VOICE_ENGINE = eng;
  }
  const lang = typeof settings.language === "string" ? settings.language.trim().toLowerCase() : "";
  if (!env.PI_VOICE_LANGUAGE && VALID_VOICE_LANGUAGES.has(lang)) {
    env.PI_VOICE_LANGUAGE = lang;
  }
  return env;
}

function resolveDefaultAgentDir() {
  if (process.env.PI_CODING_AGENT_DIR) return process.env.PI_CODING_AGENT_DIR;
  const gentleDir = path.join(os.homedir(), ".gentle-shell", "agent");
  if (fs.existsSync(gentleDir)) return gentleDir;
  const vanillaDir = path.join(os.homedir(), ".pi", "agent");
  if (fs.existsSync(vanillaDir)) return vanillaDir;
  return gentleDir;
}

function parseArgs(argv) {
  const opts = {
    stateFile: null,
    stopFile: null,
    cancelFile: null,
    resultFile: null,
    agentDir: resolveDefaultAgentDir(),
    pluginDir: null,
    replacementsFile: null,
    settingsFile: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--state") opts.stateFile = argv[++i];
    else if (arg === "--stop") opts.stopFile = argv[++i];
    else if (arg === "--cancel") opts.cancelFile = argv[++i];
    else if (arg === "--result") opts.resultFile = argv[++i];
    else if (arg === "--agent-dir") opts.agentDir = argv[++i];
    else if (arg === "--plugin-dir") opts.pluginDir = argv[++i];
    else if (arg === "--replacements") opts.replacementsFile = argv[++i];
    else if (arg === "--settings") opts.settingsFile = argv[++i];
  }
  return opts;
}

const VOICE_STATUS_PREVIEW_RE = /^(?:Preparando|Escuchando|Finalizando|Transcribiendo|Grabando|Cambiando|Cargando|Iniciando)\b/i;

export function isStatusVoicePreview(text) {
  if (typeof text !== "string") return true;
  const trimmed = text.trim();
  if (!trimmed) return true;
  return VOICE_STATUS_PREVIEW_RE.test(trimmed);
}

/**
 * Normalizes `PI Voice To Text`'s 8-band FFT array (`number[8]`, 0..1) or a legacy scalar
 * level into `{ bands: number[8], level: number }` so Herdr's live audio waveform receives
 * real bass/mid/treble frequency energies.
 */
export function normalizeVoiceLevelPayload(raw) {
  const clamp = (n) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0);
  if (Array.isArray(raw) && raw.length > 0) {
    const bands = [];
    for (let i = 0; i < 8; i += 1) {
      const idx = Math.min(raw.length - 1, Math.floor((i * raw.length) / 8));
      // Keep 5 decimals: real 16kHz speech FFT RMS per band typically sits in 0.002..0.06.
      bands.push(Number(clamp(raw[idx]).toFixed(5)));
    }
    const peak = Math.max(...bands);
    const mean = bands.reduce((acc, v) => acc + v, 0) / bands.length;
    const level = Number(Math.min(1, peak * 0.65 + mean * 0.35).toFixed(5));
    return { bands, level };
  }
  const scalar = Number(clamp(raw).toFixed(5));
  const weights = [0.65, 0.85, 1, 0.96, 0.88, 0.78, 0.64, 0.5];
  const bands = weights.map((w) => Number(Math.min(1, scalar * w).toFixed(5)));
  return { bands, level: scalar };
}

/**
 * Accumulates untruncated live speech text from `partial`/`final` events emitted by the
 * voice engine (`FallbackTransport`) so the composer input streams text live without the
 * 600-character TUI footer cap.
 */
export function accumulateVoiceStreamLines(linesMap, msg) {
  if (!linesMap || !msg || typeof msg !== "object") return null;
  if (msg.kind !== "partial" && msg.kind !== "final") return null;
  if (typeof msg.text !== "string") return null;
  const key = msg.line !== undefined && msg.line !== null ? String(msg.line) : String(linesMap.size);
  const clean = msg.text.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim();
  linesMap.set(key, clean);
  return [...linesMap.values()].filter(Boolean).join(" ").trim();
}

function normalizeCarryoverCompare(str) {
  return String(str ?? "")
    .toLowerCase()
    .replace(/[.,;:!?¿¡"“”'’()\-–—]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts the trailing portion of `prevPartial` that was deferred to the next
 * utterance when Parakeet/Whisper commits an earlier forced pause boundary.
 */
function extractCarryoverSuffix(prevPartial, committedFinal) {
  if (!prevPartial || !committedFinal) return "";
  if (prevPartial.length <= committedFinal.length + 10) return "";
  const normPrev = normalizeCarryoverCompare(prevPartial);
  const normFinal = normalizeCarryoverCompare(committedFinal);
  if (!normFinal || !normPrev.startsWith(normFinal)) return "";
  const finalWords = normFinal.split(" ").filter(Boolean);
  const prevTokens = prevPartial.trim().split(/\s+/);
  if (finalWords.length === 0 || prevTokens.length <= finalWords.length) return "";
  const suffix = prevTokens.slice(finalWords.length).join(" ").replace(/^[.,;:!?¿¡\s]+/, "").trim();
  return suffix;
}

/**
 * Stateful live stream accumulator that eliminates visual flicker/backtracking
 * when Parakeet commits a forced 8s boundary before emitting the next line's first partial.
 */
export function createVoiceStreamAccumulator() {
  const lines = new Map();
  const lastPartialByLine = new Map();
  let carryover = null; // { afterKey: string, text: string }

  return {
    push(msg) {
      if (!msg || typeof msg !== "object") return null;
      if (msg.kind !== "partial" && msg.kind !== "final") return null;
      if (typeof msg.text !== "string") return null;
      const key = msg.line !== undefined && msg.line !== null ? String(msg.line) : String(lines.size);
      const clean = msg.text.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim();

      if (carryover && key !== carryover.afterKey) {
        carryover = null;
      }

      if (msg.kind === "partial") {
        lastPartialByLine.set(key, clean);
        lines.set(key, clean);
      } else {
        const prevPartial = lastPartialByLine.get(key) || "";
        const suffix = extractCarryoverSuffix(prevPartial, clean);
        lines.set(key, clean);
        lastPartialByLine.delete(key);
        carryover = suffix ? { afterKey: key, text: suffix } : null;
      }

      const parts = [...lines.values()].filter(Boolean);
      if (carryover?.text) parts.push(carryover.text);
      return parts.join(" ").trim();
    },
    clearCarryover() {
      carryover = null;
      return [...lines.values()].filter(Boolean).join(" ").trim();
    },
    clear() {
      lines.clear();
      lastPartialByLine.clear();
      carryover = null;
    },
  };
}

const STALE_VOICE_FILE_RE = /^herdr-voice-(?:result|stop|cancel)-/;

/**
 * Sweeps orphaned `herdr-voice-{result,stop,cancel}-*` files older than `maxAgeMs`
 * while never touching `herdr-voice-state.json` or files belonging to the current take.
 */
export function cleanupStaleVoiceFiles(dirPath, { maxAgeMs = 10 * 60_000, keepPaths = [], nowMs = Date.now() } = {}) {
  if (!dirPath || typeof dirPath !== "string") return 0;
  const keepSet = new Set(keepPaths.filter(Boolean).map((p) => path.resolve(p)));
  let removed = 0;
  let entries;
  try {
    entries = fs.readdirSync(dirPath);
  } catch {
    return 0;
  }
  for (const name of entries) {
    if (!STALE_VOICE_FILE_RE.test(name)) continue;
    const full = path.resolve(path.join(dirPath, name));
    if (keepSet.has(full)) continue;
    try {
      const st = fs.statSync(full);
      if (st.isFile() && nowMs - st.mtimeMs >= maxAgeMs) {
        fs.unlinkSync(full);
        removed += 1;
      }
    } catch {
      // Best-effort cleanup.
    }
  }
  return removed;
}

export function resolveVoiceBridgeTranscript({ finalText = "", lastSpokenPreview = "", cancelled = false } = {}) {
  if (cancelled) return "";
  const cleanFinal = typeof finalText === "string" ? finalText.trim() : "";
  if (cleanFinal) return cleanFinal;
  const cleanPreview = typeof lastSpokenPreview === "string" ? lastSpokenPreview.trim() : "";
  if (cleanPreview && !isStatusVoicePreview(cleanPreview)) return cleanPreview;
  return "";
}

function hasVoiceController(dir) {
  return typeof dir === "string" && Boolean(dir) && fs.existsSync(path.join(dir, "controller.mjs"));
}

function hasPvRecorderInstalled(dir) {
  return (
    typeof dir === "string" &&
    Boolean(dir) &&
    fs.existsSync(path.join(dir, "node_modules", "@picovoice", "pvrecorder-node", "package.json"))
  );
}

/**
 * Returns default candidate directories for the bundled `thiscloud-herdr-voice` runtime.
 * Covers both an installed Herdr layout (`<herdrHome>/data/thiscloud-herdr-voice`) and a
 * direct repository checkout (`<repo>/extensions/thiscloud-herdr-voice`).
 */
export function getBundledVoiceCandidateDirs(env = process.env, homeDir = os.homedir(), scriptDir = import.meta.dirname) {
  const candidates = [];
  const push = (dir) => {
    if (!dir) return;
    const resolved = path.resolve(dir);
    if (!candidates.includes(resolved)) candidates.push(resolved);
  };
  if (scriptDir) {
    // Installed under <herdrHome>/mods/thiscloud-gentle-panel/herdr-voice-bridge.mjs
    push(path.join(scriptDir, "..", "..", "data", "thiscloud-herdr-voice"));
    // Repo checkout under <repo>/runtime/herdr-voice-bridge.mjs
    push(path.join(scriptDir, "..", "extensions", "thiscloud-herdr-voice"));
  }
  const herdrHome = env.HERDR_APP_HOME || path.join(homeDir, ".config", "herdr-app");
  push(path.join(herdrHome, "data", "thiscloud-herdr-voice"));
  return candidates;
}

/**
 * Resolves the voice runtime directory dynamically:
 * 1. Explicit `--plugin-dir` override.
 * 2. Bundled `thiscloud-herdr-voice` runtime (deployed `<herdrHome>/data/thiscloud-herdr-voice`
 *    or repo `extensions/thiscloud-herdr-voice`).
 * 3. Legacy external `PI Voice To Text` entry in `<agentDir>/settings.json`.
 * Among valid candidates, prefers the first one that already has `@picovoice/pvrecorder-node`
 * installed so existing environments keep working without interruption.
 */
export function resolveVoicePluginDir(agentDir, explicitDir = null, options = {}) {
  if (explicitDir && hasVoiceController(explicitDir)) {
    return fs.realpathSync(path.resolve(explicitDir));
  }
  const bundledCandidates = Array.isArray(options.bundledDirs)
    ? options.bundledDirs
    : getBundledVoiceCandidateDirs(options.env, options.homeDir, options.scriptDir);

  const valid = [];
  const seen = new Set();
  const pushValid = (dir) => {
    if (!hasVoiceController(dir)) return;
    const real = fs.realpathSync(path.resolve(dir));
    if (seen.has(real)) return;
    seen.add(real);
    valid.push(real);
  };

  for (const dir of bundledCandidates) {
    pushValid(dir);
  }

  if (agentDir) {
    const settingsPath = path.join(agentDir, "settings.json");
    try {
      const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
      const pkgs = Array.isArray(settings?.packages) ? settings.packages : [];
      for (const pkg of pkgs) {
        if (typeof pkg !== "string" || !/voice[\s_-]*to[\s_-]*text|thiscloud-herdr-voice/i.test(pkg)) continue;
        const resolved = path.isAbsolute(pkg) ? pkg : path.resolve(agentDir, pkg);
        pushValid(resolved);
      }
    } catch {
      // Ignore malformed or missing settings.json.
    }
  }

  const ready = valid.find((dir) => hasPvRecorderInstalled(dir));
  if (ready) return ready;
  return valid[0] ?? null;
}

export function loadVoicePluginModules(pluginDir) {
  const canonicalDir = fs.realpathSync(path.resolve(pluginDir));
  const pluginRequire = createRequire(pathToFileURL(path.join(canonicalDir, "package.json")).href);
  const { Controller } = pluginRequire("./controller.mjs");
  const { FallbackTransport, enginePolicy, engineRuntime } = pluginRequire("./engines.mjs");
  const { capture } = pluginRequire("./capture.mjs");
  const { resolvePvRecorder } = pluginRequire("./pvrecorder-resolve.mjs");
  let appendRecord = null;
  let stateDir = null;
  try {
    const telemetry = pluginRequire("./telemetry.mjs");
    if (typeof telemetry?.appendRecord === "function" && typeof telemetry?.stateDir === "function") {
      appendRecord = telemetry.appendRecord;
      stateDir = telemetry.stateDir;
    }
  } catch {
    // Optional local timing telemetry; never block dictation.
  }
  return { Controller, FallbackTransport, enginePolicy, engineRuntime, capture, resolvePvRecorder, appendRecord, stateDir };
}

export function recordVoiceStartTelemetry({
  appendRecord,
  stateDir,
  engine,
  wait_s,
  ok,
  env = process.env,
  homeDir = os.homedir(),
  nowIso = new Date().toISOString(),
} = {}) {
  if (typeof appendRecord !== "function" || typeof stateDir !== "function") return false;
  try {
    const dir = stateDir(env, homeDir);
    if (!dir) return false;
    const waitValue = Number(wait_s);
    if (!Number.isFinite(waitValue)) return false;
    appendRecord(path.join(dir, "starts.jsonl"), {
      ts: nowIso,
      engine: typeof engine === "string" && engine.trim() ? engine.trim() : "Voice",
      wait_s: waitValue,
      ok: Boolean(ok),
    });
    return true;
  } catch {
    return false;
  }
}

export function recordVoiceTakeTelemetry({
  appendRecord,
  stateDir,
  engine,
  ok,
  cancelled = false,
  durationMs = 0,
  chars = 0,
  exitCode = ok ? 0 : 1,
  error = null,
  env = process.env,
  homeDir = os.homedir(),
  nowIso = new Date().toISOString(),
} = {}) {
  if (typeof appendRecord !== "function" || typeof stateDir !== "function") return false;
  try {
    const dir = stateDir(env, homeDir);
    if (!dir) return false;
    const dur = Number.isFinite(Number(durationMs)) ? Math.max(0, Math.round(Number(durationMs))) : 0;
    const len = Number.isFinite(Number(chars)) ? Math.max(0, Math.round(Number(chars))) : 0;
    const code = Number.isFinite(Number(exitCode)) ? Math.round(Number(exitCode)) : (ok ? 0 : 1);
    const cleanErr = typeof error === "string" && error.trim()
      ? error.replace(/[\r\n]+/g, " ").replace(/[\x00-\x1f\x7f-\x9f]/g, "").trim().slice(0, 240)
      : null;
    appendRecord(path.join(dir, "takes.jsonl"), {
      ts: nowIso,
      engine: typeof engine === "string" && engine.trim() ? engine.trim() : "Voice",
      ok: Boolean(ok),
      cancelled: Boolean(cancelled),
      duration_ms: dur,
      chars: len,
      exit_code: code,
      error: cleanErr,
    });
    return true;
  } catch {
    return false;
  }
}

function writeJsonAtomic(filePath, payload, mode = 0o600) {
  if (!filePath) return;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify({ ...payload, updatedAt: new Date().toISOString() })}\n`, { mode });
    fs.renameSync(tmp, filePath);
  } catch {
    // Best-effort status/result reporting.
  }
}

function writeState(stateFile, payload) {
  writeJsonAtomic(stateFile, payload, 0o600);
}

function isHerdrVoiceBridgePid(pid) {
  if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) return false;
  try {
    const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8");
    return cmdline.includes("herdr-voice-bridge.mjs");
  } catch {
    return false;
  }
}

async function cancelOrphanHerdrVoiceBridge(activeFile) {
  if (!activeFile) return;
  let prev = null;
  try {
    prev = JSON.parse(fs.readFileSync(activeFile, "utf8"));
  } catch {
    return;
  }
  const pid = Number(prev?.pid);
  if (!isHerdrVoiceBridgePid(pid)) {
    try { fs.rmSync(activeFile, { force: true }); } catch {}
    return;
  }
  if (typeof prev?.cancelFile === "string" && prev.cancelFile) {
    try { fs.writeFileSync(prev.cancelFile, "cancel\n", { mode: 0o600 }); } catch {}
  }
  const deadline = Date.now() + 400;
  while (Date.now() < deadline && isHerdrVoiceBridgePid(pid)) {
    await new Promise((r) => setTimeout(r, 40));
  }
  if (isHerdrVoiceBridgePid(pid)) {
    try { process.kill(pid, "SIGTERM"); } catch {}
    const killDeadline = Date.now() + 250;
    while (Date.now() < killDeadline && isHerdrVoiceBridgePid(pid)) {
      await new Promise((r) => setTimeout(r, 30));
    }
  }
}

function exitAfterStdout(payload, exitCode) {
  const line = `${JSON.stringify(payload)}\n`;
  let exited = false;
  const done = () => {
    if (exited) return;
    exited = true;
    process.exit(exitCode);
  };
  const guard = setTimeout(done, 400);
  guard.unref?.();
  process.stdout.write(line, done);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const pluginDir = resolveVoicePluginDir(opts.agentDir, opts.pluginDir);
  if (!pluginDir) {
    const out = {
      ok: false,
      text: "",
      error: "No se encontró el motor de voz integrado (corré `npm run install:herdr` y `npm run setup:voice`)",
    };
    writeState(opts.stateFile, { state: "error", error: out.error });
    writeJsonAtomic(opts.resultFile, out, 0o600);
    exitAfterStdout(out, 1);
    return;
  }

  const { Controller, FallbackTransport, enginePolicy, engineRuntime, capture, resolvePvRecorder, appendRecord, stateDir } =
    loadVoicePluginModules(pluginDir);

  const activeFile = opts.stateFile
    ? path.join(path.dirname(opts.stateFile), "herdr-voice-active.json")
    : null;
  await cancelOrphanHerdrVoiceBridge(activeFile);
  if (opts.stateFile) {
    cleanupStaleVoiceFiles(path.dirname(opts.stateFile), {
      keepPaths: [opts.resultFile, opts.stopFile, opts.cancelFile],
    });
  }
  if (activeFile) {
    writeJsonAtomic(
      activeFile,
      { pid: process.pid, cancelFile: opts.cancelFile ?? null, stopFile: opts.stopFile ?? null },
      0o600,
    );
  }

  // Wire native Thiscloud Mod Herdr replacements dictionary so bridge.py & voice_server.py
  // stay 100% independent of ~/.gentle-shell/ and hot-reload on every START.
  const nativeReplacements =
    opts.replacementsFile
    || process.env.THISCLOUD_VOICE_REPLACEMENTS
    || path.join(path.dirname(pluginDir), "thiscloud-voice-replacements.tsv");
  if (nativeReplacements) {
    process.env.THISCLOUD_VOICE_REPLACEMENTS = nativeReplacements;
  }
  const settingsCandidates = [
    opts.settingsFile,
    process.env.THISCLOUD_VOICE_SETTINGS,
    path.join(path.dirname(pluginDir), "thiscloud-voice-settings.json"),
    path.join(process.env.HERDR_APP_HOME || path.join(os.homedir(), ".config", "herdr-app"), "data", "thiscloud-voice-settings.json"),
  ].filter(Boolean);
  for (const cand of settingsCandidates) {
    const loaded = readVoiceSettingsFile(cand);
    if (loaded) {
      applyVoiceSettingsToEnv(loaded, process.env);
      break;
    }
  }
  process.env.PI_VOICE_IDLE_MINUTES = resolveDefaultVoiceIdleMinutes(process.env);

  const { candidates } = enginePolicy();
  const takeStartedAt = Date.now();
  let settled = false;
  let finalText = "";
  let lastSpokenPreview = "";
  let currentSpokenText = "";
  const streamAcc = createVoiceStreamAccumulator();
  let finalError = null;
  let currentState = "starting";
  let currentLevel = 0;
  let currentBands = [0, 0, 0, 0, 0, 0, 0, 0];
  let currentPreview = "Preparando micrófono…";
  let pollTimer = null;
  let stopSent = false;
  let cancelSent = false;
  let lastLevelPublishAt = 0;

  const publish = () =>
    writeState(opts.stateFile, {
      state: currentState,
      level: currentLevel,
      bands: currentBands,
      preview: currentPreview,
      spokenText: currentSpokenText,
      engine: voice?.label ?? "Voice",
      error: finalError,
    });

  let controller;
  const voice = new FallbackTransport({
    candidates,
    bridge: path.join(pluginDir, "bridge.py"),
    event: (m) => {
      const streamed = streamAcc.push(m);
      if (typeof streamed === "string" && streamed !== currentSpokenText) {
        currentSpokenText = streamed;
        if (streamed) lastSpokenPreview = streamed;
        publish();
      }
      controller?.receive(m);
    },
    failure: (m) => controller?.fail(m),
    notify: (text, next) => {
      currentPreview = next?.label ? `Preparando ${next.label}…` : String(text ?? "");
      publish();
    },
  });

  const finish = async (ok, text = "", error = null) => {
    if (settled) return;
    settled = true;
    if (pollTimer) clearInterval(pollTimer);
    currentState = "idle";
    currentLevel = 0;
    currentBands = [0, 0, 0, 0, 0, 0, 0, 0];
    finalText = resolveVoiceBridgeTranscript({
      finalText: text,
      lastSpokenPreview: currentSpokenText || lastSpokenPreview,
      cancelled: cancelSent || !ok,
    });
    currentSpokenText = "";
    streamAcc.clear();
    finalError = error;
    const exitCode = ok ? 0 : 1;
    const out = { ok, text: finalText, engine: voice.label, error: finalError };
    recordVoiceTakeTelemetry({
      appendRecord,
      stateDir,
      engine: voice?.label ?? "Voice",
      ok,
      cancelled: cancelSent,
      durationMs: Date.now() - takeStartedAt,
      chars: finalText.length,
      exitCode,
      error: finalError,
    });
    writeState(opts.stateFile, {
      state: "idle",
      level: 0,
      bands: currentBands,
      preview: "",
      spokenText: "",
      engine: voice.label,
      error,
    });
    writeJsonAtomic(opts.resultFile, out, 0o600);
    try {
      await voice.close();
    } catch {
      // Ignore close errors on exit.
    }
    if (opts.stopFile) fs.rmSync(opts.stopFile, { force: true });
    if (opts.cancelFile) fs.rmSync(opts.cancelFile, { force: true });
    if (activeFile) {
      try {
        const cur = JSON.parse(fs.readFileSync(activeFile, "utf8"));
        if (cur?.pid === process.pid) fs.rmSync(activeFile, { force: true });
      } catch {
        // Ignore cleanup errors.
      }
    }
    exitAfterStdout(out, exitCode);
  };

  const handleFatal = (err) => {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err ?? "Error inesperado de voz");
    if (!settled) {
      void finish(false, "", msg);
    } else {
      recordVoiceTakeTelemetry({
        appendRecord,
        stateDir,
        engine: voice?.label ?? "Voice",
        ok: false,
        cancelled: cancelSent,
        durationMs: Date.now() - takeStartedAt,
        chars: finalText.length,
        exitCode: 1,
        error: msg,
      });
      process.stderr.write(`${msg}\n`);
      process.exit(1);
    }
  };
  process.once("uncaughtException", handleFatal);
  process.once("unhandledRejection", handleFatal);

  const invalidRoots = () => candidates.some((name) => !path.isAbsolute(engineRuntime(name).root));

  controller = new Controller({
    get label() {
      return voice.label;
    },
    send: (message) => {
      if (message.op === "CANCEL") return voice.send(message);
      if (invalidRoots()) return Promise.reject(new Error("Invalid voice runtime root"));
      return voice.send(message);
    },
    capture: (frame, error, level) => {
      const { PvRecorder } = resolvePvRecorder({ pluginDir, agentDir: opts.agentDir });
      return capture(PvRecorder, frame, error, level);
    },
    state: (nextState) => {
      currentState = nextState;
      if (nextState === "recording" && currentPreview === "Preparando micrófono…") {
        currentPreview = "Escuchando…";
      }
      publish();
      if (nextState === "idle" && (stopSent || cancelSent)) {
        setTimeout(() => {
          if (!settled) void finish(!cancelSent, finalText, finalError);
        }, 260);
      }
    },
    level: (lvl) => {
      const normalized = normalizeVoiceLevelPayload(lvl);
      currentLevel = normalized.level;
      currentBands = normalized.bands;
      const now = Date.now();
      if (now - lastLevelPublishAt >= VOICE_LEVEL_PUBLISH_MS) {
        lastLevelPublishAt = now;
        publish();
      }
    },
    preview: (text) => {
      currentPreview = typeof text === "string" ? text : "";
      if (!isStatusVoicePreview(currentPreview)) {
        lastSpokenPreview = currentPreview.trim();
      }
      publish();
    },
    paste: (text) => {
      finalText = typeof text === "string" ? text : "";
      void finish(true, finalText, null);
    },
    started: ({ wait_s, ok }) => {
      recordVoiceStartTelemetry({
        appendRecord,
        stateDir,
        engine: voice.label,
        wait_s,
        ok,
      });
    },
    error: (message) => {
      void finish(false, "", String(message ?? "Error en dictado de voz"));
    },
  });

  publish();

  pollTimer = setInterval(() => {
    if (settled) return;
    if (opts.cancelFile && fs.existsSync(opts.cancelFile) && !cancelSent) {
      cancelSent = true;
      controller.cancel();
      void finish(true, "", null);
      return;
    }
    if (opts.stopFile && fs.existsSync(opts.stopFile) && !stopSent) {
      stopSent = true;
      currentPreview = "Transcribiendo…";
      publish();
      void controller.toggle().catch((err) => finish(false, "", String(err?.message ?? err)));
    }
  }, 80);

  // Soft cap (15 min): finalize gracefully via controller.toggle() so the full transcript is preserved
  setTimeout(() => {
    if (settled || stopSent || cancelSent) return;
    stopSent = true;
    currentPreview = "Límite de 15 min alcanzado · Finalizando…";
    publish();
    void controller.toggle().catch((err) => {
      const salvaged = resolveVoiceBridgeTranscript({ finalText, lastSpokenPreview, cancelled: false });
      void finish(Boolean(salvaged), salvaged, salvaged ? null : String(err?.message ?? err));
    });
  }, MAX_VOICE_TAKE_MS).unref();

  // Hard fallback safety cap after finalize grace: salvage spoken transcript instead of losing text
  setTimeout(() => {
    if (settled) return;
    const salvaged = resolveVoiceBridgeTranscript({ finalText, lastSpokenPreview, cancelled: false });
    void finish(
      Boolean(salvaged),
      salvaged,
      salvaged ? null : "Tiempo máximo de dictado excedido (15 min)",
    );
  }, MAX_VOICE_TAKE_MS + VOICE_FINALIZE_GRACE_MS).unref();

  try {
    await controller.toggle();
  } catch (err) {
    await finish(false, "", String(err?.message ?? err));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  void main();
}
