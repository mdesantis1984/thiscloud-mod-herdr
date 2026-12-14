#!/usr/bin/env node
// Bridges Herdr's GPUI Chat Composer directly to the user's local `PI Voice To Text`
// package (reusing its exact FallbackTransport, shared voice_server.py NPU/Whisper/Moonshine
// engines, Controller, and PvRecorder capture). Runs only for the duration of one take.
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

function parseArgs(argv) {
  const opts = {
    stateFile: null,
    stopFile: null,
    cancelFile: null,
    resultFile: null,
    agentDir: process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".gentle-shell", "agent"),
    pluginDir: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--state") opts.stateFile = argv[++i];
    else if (arg === "--stop") opts.stopFile = argv[++i];
    else if (arg === "--cancel") opts.cancelFile = argv[++i];
    else if (arg === "--result") opts.resultFile = argv[++i];
    else if (arg === "--agent-dir") opts.agentDir = argv[++i];
    else if (arg === "--plugin-dir") opts.pluginDir = argv[++i];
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

export function resolveVoiceBridgeTranscript({ finalText = "", lastSpokenPreview = "", cancelled = false } = {}) {
  if (cancelled) return "";
  const cleanFinal = typeof finalText === "string" ? finalText.trim() : "";
  if (cleanFinal) return cleanFinal;
  const cleanPreview = typeof lastSpokenPreview === "string" ? lastSpokenPreview.trim() : "";
  if (cleanPreview && !isStatusVoicePreview(cleanPreview)) return cleanPreview;
  return "";
}

/**
 * Resolves the user's installed `PI Voice To Text` plugin directory dynamically from
 * `<agentDir>/settings.json` packages list (with a safe fallback check).
 */
export function resolveVoicePluginDir(agentDir, explicitDir = null) {
  if (explicitDir && fs.existsSync(path.join(explicitDir, "controller.mjs"))) {
    return fs.realpathSync(path.resolve(explicitDir));
  }
  const settingsPath = path.join(agentDir, "settings.json");
  try {
    const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    const pkgs = Array.isArray(settings?.packages) ? settings.packages : [];
    for (const pkg of pkgs) {
      if (typeof pkg !== "string" || !/voice\s*to\s*text/i.test(pkg)) continue;
      const resolved = path.isAbsolute(pkg) ? pkg : path.resolve(agentDir, pkg);
      if (fs.existsSync(path.join(resolved, "controller.mjs"))) {
        return fs.realpathSync(resolved);
      }
    }
  } catch {
    // Ignore malformed or missing settings.json.
  }
  return null;
}

export function loadVoicePluginModules(pluginDir) {
  const canonicalDir = fs.realpathSync(path.resolve(pluginDir));
  const pluginRequire = createRequire(pathToFileURL(path.join(canonicalDir, "package.json")).href);
  const { Controller } = pluginRequire("./controller.mjs");
  const { FallbackTransport, enginePolicy, engineRuntime } = pluginRequire("./engines.mjs");
  const { capture } = pluginRequire("./capture.mjs");
  const { resolvePvRecorder } = pluginRequire("./pvrecorder-resolve.mjs");
  return { Controller, FallbackTransport, enginePolicy, engineRuntime, capture, resolvePvRecorder };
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
    const out = { ok: false, text: "", error: "No se encontró el paquete PI Voice To Text en settings.json" };
    writeState(opts.stateFile, { state: "error", error: out.error });
    writeJsonAtomic(opts.resultFile, out, 0o600);
    exitAfterStdout(out, 1);
    return;
  }

  const { Controller, FallbackTransport, enginePolicy, engineRuntime, capture, resolvePvRecorder } =
    loadVoicePluginModules(pluginDir);

  const { candidates } = enginePolicy();
  let settled = false;
  let finalText = "";
  let lastSpokenPreview = "";
  let finalError = null;
  let currentState = "starting";
  let currentLevel = 0;
  let currentPreview = "Preparando micrófono…";
  let pollTimer = null;
  let stopSent = false;
  let cancelSent = false;

  const publish = () =>
    writeState(opts.stateFile, {
      state: currentState,
      level: currentLevel,
      preview: currentPreview,
      engine: voice?.label ?? "Voice",
      error: finalError,
    });

  let controller;
  const voice = new FallbackTransport({
    candidates,
    bridge: path.join(pluginDir, "bridge.py"),
    event: (m) => controller?.receive(m),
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
    finalText = resolveVoiceBridgeTranscript({
      finalText: text,
      lastSpokenPreview,
      cancelled: cancelSent || !ok,
    });
    finalError = error;
    const out = { ok, text: finalText, engine: voice.label, error: finalError };
    writeState(opts.stateFile, { state: "idle", level: 0, preview: "", engine: voice.label, error });
    writeJsonAtomic(opts.resultFile, out, 0o600);
    try {
      await voice.close();
    } catch {
      // Ignore close errors on exit.
    }
    if (opts.stopFile) fs.rmSync(opts.stopFile, { force: true });
    if (opts.cancelFile) fs.rmSync(opts.cancelFile, { force: true });
    exitAfterStdout(out, ok ? 0 : 1);
  };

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
      currentLevel = typeof lvl === "number" ? lvl : 0;
      publish();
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

  // Safety cap: max 3 minutes per dictation take
  setTimeout(() => {
    if (!settled) void finish(false, "", "Tiempo máximo de dictado excedido");
  }, 180_000).unref();

  try {
    await controller.toggle();
  } catch (err) {
    await finish(false, "", String(err?.message ?? err));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  void main();
}
