#!/usr/bin/env node
// Self-contained isolated launcher and job-path utilities for Thiscloud Mod Herdr's
// native faster-whisper audio/video transcriber (`herdr-transcribe.py`).
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const TRANSCRIBE_JOB_SCHEMA = "thiscloud.transcribe-job/v1";
export const DEFAULT_TRANSCRIBE_SLICE = "pi-voice.slice";
export const DEFAULT_TRANSCRIBE_MODEL = "large-v3";
export const TINYASR_REQUIRED_MODEL_FILES = ["en-es-it-pt.tzf", "silero_vad.onnx"];

export function resolveTinyAsrHome(env = process.env, homeDir = os.homedir()) {
  const explicit = typeof env?.PI_VOICE_TINYASR_HOME === "string" ? env.PI_VOICE_TINYASR_HOME.trim() : "";
  if (explicit) return path.resolve(explicit);
  return path.join(homeDir, ".gentle-shell", "voice-tinyasr");
}

export function resolveTinyAsrBinaryPath(tinyasrHome, platform = process.platform) {
  const binName = platform === "win32" ? "thiscloud-tinyasr.exe" : "thiscloud-tinyasr";
  return path.join(tinyasrHome, "bin", binName);
}

export function isTinyAsrReady(tinyasrHome = resolveTinyAsrHome(), platform = process.platform, fsImpl = fs) {
  if (!tinyasrHome) return false;
  const bin = resolveTinyAsrBinaryPath(tinyasrHome, platform);
  if (!fsImpl.existsSync(bin)) return false;
  const modelsDir = path.join(tinyasrHome, "models");
  return TINYASR_REQUIRED_MODEL_FILES.every((f) => fsImpl.existsSync(path.join(modelsDir, f)));
}

export function resolveTranscribeEngine({
  engine = "auto",
  tinyasrHome = resolveTinyAsrHome(),
  platform = process.platform,
  fsImpl = fs,
} = {}) {
  const clean = typeof engine === "string" ? engine.trim().toLowerCase() : "auto";
  if (clean === "whisper") return "whisper";
  if (clean === "tinyasr") return isTinyAsrReady(tinyasrHome, platform, fsImpl) ? "tinyasr" : "whisper";
  return isTinyAsrReady(tinyasrHome, platform, fsImpl) ? "tinyasr" : "whisper";
}

export function readPersistedVoiceSettings(env = process.env, homeDir = os.homedir(), fsImpl = fs) {
  const herdrHome = (typeof env?.HERDR_APP_HOME === "string" && env.HERDR_APP_HOME.trim())
    ? env.HERDR_APP_HOME.trim()
    : path.join(homeDir, ".config", "herdr-app");
  const settingsPath = (typeof env?.THISCLOUD_VOICE_SETTINGS === "string" && env.THISCLOUD_VOICE_SETTINGS.trim())
    ? env.THISCLOUD_VOICE_SETTINGS.trim()
    : path.join(herdrHome, "data", "thiscloud-voice-settings.json");
  try {
    const parsed = JSON.parse(fsImpl.readFileSync(settingsPath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function buildIsolatedTinyAsrTranscribeLaunch({
  binaryPath,
  modelsDir,
  inputPath,
  outputPath,
  statusPath,
  jobId,
  sessionId = "",
  label = "Media",
  mediaKind = "audio",
  language = "es",
  replacementsPath = null,
  slice = DEFAULT_TRANSCRIBE_SLICE,
  platform = process.platform,
  env = process.env,
  fsImpl = fs,
}) {
  const unitName = sanitizeTranscribeUnitId(jobId);
  const safeSlice = typeof slice === "string" && /^[a-z0-9._-]+\.slice$/i.test(slice.trim())
    ? slice.trim()
    : DEFAULT_TRANSCRIBE_SLICE;

  const binArgs = [
    "transcribe-file",
    "--models-dir",
    String(modelsDir),
    "--input",
    String(inputPath),
    "--output",
    String(outputPath),
    "--status",
    String(statusPath),
    "--job-id",
    String(jobId),
    "--session-id",
    String(sessionId),
    "--label",
    String(label),
    "--media-kind",
    mediaKind === "video" ? "video" : "audio",
    "--language",
    String(language || "es"),
  ];
  if (replacementsPath) {
    binArgs.push("--replacements", String(replacementsPath));
  }

  const runtimeDir = typeof env?.XDG_RUNTIME_DIR === "string" ? env.XDG_RUNTIME_DIR : "";
  const canSystemdScope =
    platform === "linux"
    && Boolean(runtimeDir)
    && fsImpl.existsSync(path.join(runtimeDir, "systemd", "private"));

  if (canSystemdScope) {
    return {
      command: "systemd-run",
      args: [
        "--user",
        "--scope",
        "--quiet",
        "--collect",
        `--slice=${safeSlice}`,
        `--unit=${unitName}`,
        "--description=Thiscloud Media Transcription (isolated from Herdr)",
        "--",
        String(binaryPath),
        ...binArgs,
      ],
      unitName,
      slice: safeSlice,
    };
  }

  return {
    command: String(binaryPath),
    args: binArgs,
    unitName,
    slice: safeSlice,
  };
}

const VIDEO_EXTS = new Set([
  ".mp4",
  ".mkv",
  ".mov",
  ".webm",
  ".avi",
  ".m4v",
  ".flv",
  ".wmv",
  ".mpeg",
  ".mpg",
  ".3gp",
  ".ts",
  ".mts",
  ".m2ts",
  ".ogv",
]);

export function sanitizeTranscribeSlug(value, fallback = "session") {
  const cleaned = String(value ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 80);
  return cleaned || fallback;
}

export function sanitizeTranscribeUnitId(jobId) {
  const cleaned = String(jobId ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 40);
  return `thiscloud-transcribe-${cleaned || Date.now().toString(36)}`;
}

export function detectMediaKind(filePath) {
  const ext = path.extname(String(filePath ?? "")).toLowerCase();
  return VIDEO_EXTS.has(ext) ? "video" : "audio";
}

/**
 * Resolves the sibling `herdr-transcribe.py` script packaged natively alongside this runner.
 */
export function resolveTranscribeScriptPath(customDir = null) {
  const candidates = [
    customDir ? path.join(path.resolve(customDir), "herdr-transcribe.py") : null,
    path.join(import.meta.dirname, "herdr-transcribe.py"),
    path.join(import.meta.dirname, "thiscloud-herdr-transcribe", "herdr-transcribe.py"),
    path.join(import.meta.dirname, "..", "scripts", "herdr-transcribe.py"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return fs.realpathSync(candidate);
  }
  return path.join(import.meta.dirname, "herdr-transcribe.py");
}

/**
 * Computes deterministic, session-scoped status and transcript paths under `<agentDir>/desktop/thiscloud-transcribe/`.
 */
export function buildTranscribeJobPaths(agentDir, sessionId, jobId, sourcePath) {
  const baseAgentDir = path.resolve(agentDir || path.join(os.homedir(), ".gentle-shell", "agent"));
  const sessionSlug = sanitizeTranscribeSlug(sessionId, "global");
  const safeJobId = sanitizeTranscribeSlug(jobId, `tr_${Date.now().toString(36)}`);
  const jobsDir = path.join(baseAgentDir, "desktop", "thiscloud-transcribe", sessionSlug);
  const statusPath = path.join(jobsDir, `${safeJobId}.json`);
  const baseName = sanitizeTranscribeSlug(path.parse(String(sourcePath || "media")).name, "media");
  const outputPath = path.join(jobsDir, `${safeJobId}-${baseName}.transcript.md`);
  return { jobsDir, statusPath, outputPath, sessionSlug, jobId: safeJobId };
}

export function shouldIncludeCudaWheels({ platform = process.platform, arch = process.arch, device = "auto", fsImpl = fs } = {}) {
  if (device === "cpu") return false;
  if (platform !== "linux" || arch !== "x64") return false;
  if (device === "cuda") return true;
  try {
    return fsImpl.existsSync("/proc/driver/nvidia/version") || fsImpl.existsSync("/dev/nvidiactl");
  } catch {
    return false;
  }
}

export function resolveDefaultPiAgentDir(homeDir = os.homedir(), env = process.env, fsImpl = fs) {
  const explicit = typeof env?.PI_CODING_AGENT_DIR === "string" ? env.PI_CODING_AGENT_DIR.trim() : "";
  if (explicit) return explicit;
  const gentleDir = path.join(homeDir, ".gentle-shell", "agent");
  const vanillaDir = path.join(homeDir, ".pi", "agent");
  if (fsImpl.existsSync(gentleDir)) return gentleDir;
  if (fsImpl.existsSync(vanillaDir)) return vanillaDir;
  return gentleDir;
}

/**
 * Builds the `uv run` command for `herdr-transcribe.py` isolated inside `pi-voice.slice`
 * (when user systemd is present) so Whisper GPU/RAM is never attributed to Herdr's cgroup.
 */
export function buildIsolatedTranscribeLaunch(
  scriptPath,
  {
    inputPath,
    outputPath,
    statusPath,
    jobId,
    sessionId = "",
    label = "Media",
    mediaKind = "audio",
    model = DEFAULT_TRANSCRIBE_MODEL,
    language = "es",
    device = "auto",
    slice = DEFAULT_TRANSCRIBE_SLICE,
    includeCuda = shouldIncludeCudaWheels({ device }),
  },
) {
  const unitName = sanitizeTranscribeUnitId(jobId);
  const safeSlice = typeof slice === "string" && /^[a-z0-9._-]+\.slice$/i.test(slice.trim())
    ? slice.trim()
    : DEFAULT_TRANSCRIBE_SLICE;

  const scriptArgs = [
    "--input",
    String(inputPath),
    "--output",
    String(outputPath),
    "--status",
    String(statusPath),
    "--job-id",
    String(jobId),
    "--session-id",
    String(sessionId),
    "--label",
    String(label),
    "--media-kind",
    mediaKind === "video" ? "video" : "audio",
    "--model",
    String(model || DEFAULT_TRANSCRIBE_MODEL),
    "--language",
    String(language || "es"),
    "--device",
    device === "cuda" || device === "cpu" ? device : "auto",
  ];

  const cudaWithArgs = includeCuda
    ? ["--with", "nvidia-cublas-cu12", "--with", "nvidia-cudnn-cu12>=9"]
    : [];

  const uvEnvArgs = [
    "run",
    "--python",
    "3.12",
    "--with",
    "faster-whisper",
    "--with",
    "av>=16,<17",
    ...cudaWithArgs,
    "python",
    String(scriptPath),
  ];

  const cudaEnvProbe = includeCuda
    ? 'NVIDIA_LIBS="$("$UV_BIN" run --python 3.12 --with faster-whisper --with "av>=16,<17" --with nvidia-cublas-cu12 --with "nvidia-cudnn-cu12>=9" python "$script" --print-cuda-libs 2>/dev/null || true)"\nif [ -n "$NVIDIA_LIBS" ]; then export LD_LIBRARY_PATH="$NVIDIA_LIBS${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"; fi'
    : "";

  const wrapper = [
    'unit="$1"; slice="$2"; script="$3"; shift 3',
    'UV_BIN="$(command -v uv || true)"',
    'if [ -z "$UV_BIN" ] && [ -x "$HOME/.local/bin/uv" ]; then UV_BIN="$HOME/.local/bin/uv"; fi',
    'if [ -z "$UV_BIN" ] && [ -x "$HOME/.cargo/bin/uv" ]; then UV_BIN="$HOME/.cargo/bin/uv"; fi',
    'if [ -z "$UV_BIN" ]; then echo "uv no está instalado en PATH ni en ~/.local/bin/uv" >&2; exit 127; fi',
    ...(cudaEnvProbe ? [cudaEnvProbe] : []),
    'if command -v systemd-run >/dev/null 2>&1 && [ -n "${XDG_RUNTIME_DIR:-}" ] && [ -S "$XDG_RUNTIME_DIR/systemd/private" ]; then',
    '  exec systemd-run --user --scope --quiet --collect --slice="$slice" --unit="$unit" --description="Thiscloud Media Transcription (isolated from Herdr)" -- "$UV_BIN" "$@"',
    'fi',
    'exec "$UV_BIN" "$@"',
  ].join("\n");

  return {
    command: "sh",
    args: ["-c", wrapper, "_", unitName, safeSlice, String(scriptPath), ...uvEnvArgs, ...scriptArgs],
    unitName,
    slice: safeSlice,
  };
}

/**
 * Starts a detached, non-blocking transcription job and invokes `onComplete(result)`
 * asynchronously once finished so the caller/orchestrator stays responsive.
 */
export function startBackgroundTranscriptionJob(
  {
    agentDir,
    sessionId,
    inputPath,
    outputPath: explicitOutputPath = null,
    label = null,
    language = null,
    model = DEFAULT_TRANSCRIBE_MODEL,
    device = "auto",
    engine = null,
    replacementsPath = null,
    scriptPath = null,
  },
  { onComplete } = {},
) {
  const resolvedInput = path.resolve(String(inputPath || ""));
  if (!fs.existsSync(resolvedInput)) {
    return { ok: false, error: `No se encontró el archivo multimedia: ${resolvedInput}` };
  }

  const persisted = readPersistedVoiceSettings();
  const effectiveLang =
    (typeof language === "string" && language.trim())
      ? language.trim()
      : (typeof persisted?.language === "string" && persisted.language.trim() ? persisted.language.trim() : "es");
  const requestedEngine =
    (typeof engine === "string" && engine.trim())
      ? engine.trim()
      : (process.env.PI_TRANSCRIBE_ENGINE || persisted?.transcribeEngine || "auto");
  const tinyasrHome = resolveTinyAsrHome();
  const selectedEngine = resolveTranscribeEngine({ engine: requestedEngine, tinyasrHome });

  const jobId = `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const mediaKind = detectMediaKind(resolvedInput);
  const effectiveLabel =
    typeof label === "string" && label.trim()
      ? label.trim()
      : `${mediaKind === "video" ? "Video" : "Audio"} (${path.basename(resolvedInput)})`;
  const paths = buildTranscribeJobPaths(agentDir, sessionId, jobId, resolvedInput);
  const outputPath = explicitOutputPath ? path.resolve(String(explicitOutputPath)) : paths.outputPath;
  fs.mkdirSync(paths.jobsDir, { recursive: true });
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const effectiveModel = selectedEngine === "tinyasr" ? "tinyasr" : (model || DEFAULT_TRANSCRIBE_MODEL);
  const launch = selectedEngine === "tinyasr"
    ? buildIsolatedTinyAsrTranscribeLaunch({
        binaryPath: resolveTinyAsrBinaryPath(tinyasrHome),
        modelsDir: path.join(tinyasrHome, "models"),
        inputPath: resolvedInput,
        outputPath,
        statusPath: paths.statusPath,
        jobId,
        sessionId,
        label: effectiveLabel,
        mediaKind,
        language: effectiveLang,
        replacementsPath,
      })
    : buildIsolatedTranscribeLaunch(scriptPath || resolveTranscribeScriptPath(), {
        inputPath: resolvedInput,
        outputPath,
        statusPath: paths.statusPath,
        jobId,
        sessionId,
        label: effectiveLabel,
        mediaKind,
        model: effectiveModel,
        language: effectiveLang,
        device,
      });

  const initialState = {
    schema: TRANSCRIBE_JOB_SCHEMA,
    jobId,
    sessionId: String(sessionId || ""),
    label: effectiveLabel,
    fileName: path.basename(resolvedInput),
    mediaKind,
    sourcePath: resolvedInput,
    outputPath,
    status: "starting",
    device: selectedEngine === "tinyasr" ? "cpu" : "",
    engine: selectedEngine,
    model: effectiveModel,
    language: effectiveLang,
    unitName: launch.unitName,
    slice: launch.slice,
    pid: null,
    pgid: null,
    startTimeJiffies: null,
    workerPid: null,
    workerPgid: null,
    workerStartTimeJiffies: null,
    paused: false,
    pausedAt: null,
    totalSec: 0,
    processedSec: 0,
    percent: 0,
    etaSec: null,
    speedFactor: null,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    finishedAt: "",
    previewText: "",
    error: null,
  };
  fs.writeFileSync(paths.statusPath, `${JSON.stringify(initialState, null, 2)}\n`, "utf8");

  const child = spawn(launch.command, launch.args, {
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
  });

  if (Number.isInteger(child.pid) && child.pid > 1) {
    const stat = readLinuxProcStat(child.pid);
    try {
      const current = readTranscribeJobStatus(paths.statusPath) || initialState;
      current.pid = child.pid;
      current.pgid = stat?.pgrp ?? child.pid;
      current.startTimeJiffies = stat?.startTimeJiffies ?? null;
      current.unitName = launch.unitName;
      current.slice = launch.slice;
      current.updatedAt = new Date().toISOString();
      writeTranscribeStatusAtomic(paths.statusPath, current);
    } catch {
      // Best-effort metadata update.
    }
  }

  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (chunk) => {
    stdout += chunk.toString();
    if (stdout.length > 512_000) stdout = stdout.slice(-256_000);
  });
  child.stderr?.on("data", (chunk) => {
    stderr += chunk.toString();
    if (stderr.length > 64_000) stderr = stderr.slice(-32_000);
  });

  child.on("close", (code) => {
    let parsed = null;
    const lines = stdout.trim().split("\n").filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      try {
        parsed = JSON.parse(lines[i]);
        break;
      } catch {
        // Skip non-JSON log lines.
      }
    }

    if (code === 0 && parsed?.ok) {
      onComplete?.({
        ok: true,
        jobId,
        label: effectiveLabel,
        sourcePath: resolvedInput,
        outputPath: parsed.outputPath || outputPath,
        statusPath: paths.statusPath,
        device: parsed.device || "",
        model: parsed.model || model,
        language: parsed.language || language,
        durationSec: parsed.durationSec ?? 0,
        elapsedSec: parsed.elapsedSec ?? 0,
        segmentCount: parsed.segmentCount ?? 0,
        text: parsed.text || "",
      });
      return;
    }

    const errMsg =
      parsed?.error ||
      stderr.trim().split("\n").slice(-3).join(" | ") ||
      `El proceso de transcripción finalizó con código ${code ?? "desconocido"}`;
    try {
      const prev = JSON.parse(fs.readFileSync(paths.statusPath, "utf8"));
      if (prev.status !== "error" && prev.status !== "done" && prev.status !== "stopped") {
        prev.status = "error";
        prev.error = errMsg;
        prev.finishedAt = new Date().toISOString();
        prev.updatedAt = prev.finishedAt;
        fs.writeFileSync(paths.statusPath, `${JSON.stringify(prev, null, 2)}\n`, "utf8");
      }
    } catch {
      // Ignore status write failure.
    }
    onComplete?.({
      ok: false,
      jobId,
      label: effectiveLabel,
      sourcePath: resolvedInput,
      outputPath,
      statusPath: paths.statusPath,
      error: errMsg,
    });
  });

  child.unref?.();

  return {
    ok: true,
    jobId,
    label: effectiveLabel,
    mediaKind,
    sourcePath: resolvedInput,
    outputPath,
    statusPath: paths.statusPath,
    unitName: launch.unitName,
    slice: launch.slice,
    pid: child.pid ?? null,
  };
}

export function readTranscribeJobStatus(statusPath) {
  try {
    return JSON.parse(fs.readFileSync(statusPath, "utf8"));
  } catch {
    return null;
  }
}

function writeTranscribeStatusAtomic(statusPath, payload) {
  const tmpPath = `${statusPath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  fs.renameSync(tmpPath, statusPath);
}

function readLinuxProcStat(pid) {
  if (process.platform !== "linux" || !Number.isInteger(pid) || pid <= 1) return null;
  try {
    const raw = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
    const openIdx = raw.indexOf("(");
    const closeIdx = raw.lastIndexOf(")");
    if (openIdx <= 0 || closeIdx <= openIdx) return null;
    const rest = raw.slice(closeIdx + 1).trim().split(/\s+/);
    if (rest.length < 20) return null;
    return {
      pid,
      state: rest[0],
      ppid: Number.parseInt(rest[1], 10),
      pgrp: Number.parseInt(rest[2], 10),
      startTimeJiffies: rest[19],
    };
  } catch {
    return null;
  }
}

function resolveTranscribeSignalTarget(state) {
  const candidates = [];
  if (Number.isInteger(state?.workerPid) && state.workerPid > 1) {
    candidates.push({
      pid: state.workerPid,
      pgid: Number.isInteger(state.workerPgid) ? state.workerPgid : null,
      startTimeJiffies: state.workerStartTimeJiffies || null,
    });
  }
  if (Number.isInteger(state?.pid) && state.pid > 1) {
    candidates.push({
      pid: state.pid,
      pgid: Number.isInteger(state.pgid) ? state.pgid : null,
      startTimeJiffies: state.startTimeJiffies || null,
    });
  }

  for (const cand of candidates) {
    if (cand.pid === process.pid || cand.pid === process.ppid) continue;
    const stat = readLinuxProcStat(cand.pid);
    if (!stat || stat.state === "Z" || stat.state === "X") continue;
    if (!cand.startTimeJiffies || !/^\d+$/.test(String(cand.startTimeJiffies))) continue;
    if (stat.startTimeJiffies !== String(cand.startTimeJiffies)) continue;
    const useGroup = Number.isInteger(cand.pgid) && cand.pgid === cand.pid && stat.pgrp === cand.pid && cand.pgid !== process.pid;
    return { pid: cand.pid, signalTarget: useGroup ? -cand.pgid : cand.pid, stat };
  }
  return null;
}

export function pauseTranscriptionJob(statusPath) {
  const state = readTranscribeJobStatus(statusPath);
  if (!state) return { ok: false, error: "status_not_found" };
  const target = resolveTranscribeSignalTarget(state);
  if (!target) return { ok: false, error: "process_not_running" };
  try {
    process.kill(target.signalTarget, "SIGSTOP");
  } catch (err) {
    return { ok: false, error: String(err?.code || err?.message || "sigstop_failed") };
  }
  state.paused = true;
  state.pausedAt = new Date().toISOString();
  state.updatedAt = state.pausedAt;
  writeTranscribeStatusAtomic(statusPath, state);
  return { ok: true, jobId: state.jobId, label: state.label, pid: target.pid };
}

export function resumeTranscriptionJob(statusPath) {
  const state = readTranscribeJobStatus(statusPath);
  if (!state) return { ok: false, error: "status_not_found" };
  const target = resolveTranscribeSignalTarget(state);
  if (!target) return { ok: false, error: "process_not_running" };
  try {
    process.kill(target.signalTarget, "SIGCONT");
  } catch (err) {
    return { ok: false, error: String(err?.code || err?.message || "sigcont_failed") };
  }
  state.paused = false;
  state.pausedAt = null;
  state.updatedAt = new Date().toISOString();
  writeTranscribeStatusAtomic(statusPath, state);
  return { ok: true, jobId: state.jobId, label: state.label, pid: target.pid };
}

export function cancelTranscriptionJob(statusPath) {
  const state = readTranscribeJobStatus(statusPath);
  if (!state) return { ok: false, error: "status_not_found" };
  const target = resolveTranscribeSignalTarget(state);
  if (target) {
    try {
      process.kill(target.signalTarget, "SIGCONT");
    } catch {
      // ignore
    }
    try {
      process.kill(target.signalTarget, "SIGTERM");
    } catch {
      // ignore
    }
  }
  if (typeof state.unitName === "string" && /^thiscloud-transcribe-[a-z0-9_-]+$/.test(state.unitName)) {
    try {
      execFileSync("systemctl", ["--user", "stop", `${state.unitName}.scope`], {
        stdio: "ignore",
        timeout: 1500,
      });
    } catch {
      // Scope may not exist if systemd-run wasn't used or already exited.
    }
  }
  state.status = "stopped";
  state.paused = false;
  state.pausedAt = null;
  state.finishedAt = new Date().toISOString();
  state.updatedAt = state.finishedAt;
  writeTranscribeStatusAtomic(statusPath, state);
  return { ok: true, jobId: state.jobId, label: state.label };
}

export function restartTranscriptionJob(statusPath, { agentDir = null, sessionId = null, onComplete } = {}) {
  const state = readTranscribeJobStatus(statusPath);
  if (!state) return { ok: false, error: "status_not_found" };
  if (state.status !== "done" && state.status !== "error" && state.status !== "stopped") {
    cancelTranscriptionJob(statusPath);
  }
  const effectiveAgentDir = agentDir || path.resolve(path.dirname(statusPath), "..", "..", "..");
  return startBackgroundTranscriptionJob(
    {
      agentDir: effectiveAgentDir,
      sessionId: sessionId || state.sessionId || "global",
      inputPath: state.sourcePath,
      label: state.label,
      language: state.language || "es",
      engine: state.engine || (state.model === "tinyasr" ? "tinyasr" : null),
      model: state.model && state.model !== "tinyasr" ? state.model : DEFAULT_TRANSCRIBE_MODEL,
      device: state.engine === "tinyasr" || state.model === "tinyasr"
        ? "auto"
        : (state.device === "cpu" || state.device === "cuda" ? state.device : "auto"),
    },
    { onComplete },
  );
}

export function readTranscriptionJobOutput(statusPath) {
  const state = readTranscribeJobStatus(statusPath);
  if (!state) return { ok: false, error: "status_not_found" };
  let transcript = "";
  if (typeof state.outputPath === "string" && state.outputPath && fs.existsSync(state.outputPath)) {
    try {
      transcript = fs.readFileSync(state.outputPath, "utf8");
    } catch {
      transcript = "";
    }
  }
  const headerLines = [
    `Archivo: ${state.fileName || state.sourcePath || ""}`,
    `Estado: ${state.paused ? "pausado" : state.status || "unknown"} · ${Math.round(Number(state.percent) || 0)}% · modelo ${state.model || DEFAULT_TRANSCRIBE_MODEL}${state.device ? ` (${state.device})` : ""}`,
  ];
  if (state.error) headerLines.push(`Error: ${state.error}`);
  const body = transcript.trim() || state.previewText || "(Sin salida transcrita todavía)";
  return {
    ok: true,
    label: state.label || state.fileName || state.jobId,
    status: state.paused ? "paused" : state.status,
    outputPath: state.outputPath || null,
    outputText: `${headerLines.join("\n")}\n\n${body}`,
    truncated: false,
  };
}

export function listSessionTranscribeJobs(agentDir, sessionId) {
  const baseAgentDir = path.resolve(agentDir || path.join(os.homedir(), ".gentle-shell", "agent"));
  const sessionSlug = sanitizeTranscribeSlug(sessionId, "global");
  const jobsDir = path.join(baseAgentDir, "desktop", "thiscloud-transcribe", sessionSlug);
  let entries;
  try {
    entries = fs.readdirSync(jobsDir);
  } catch {
    return [];
  }
  const results = [];
  for (const name of entries) {
    if (!name.endsWith(".json")) continue;
    const data = readTranscribeJobStatus(path.join(jobsDir, name));
    if (data && data.schema === TRANSCRIBE_JOB_SCHEMA) {
      results.push(data);
    }
  }
  return results;
}

function runCliIfMain() {
  const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
  const self = path.resolve(fileURLToPath(import.meta.url));
  if (!entry || entry !== self) return;

  const argv = process.argv.slice(2);
  const opts = {
    start: false,
    agentDir: resolveDefaultPiAgentDir(),
    sessionId: "global",
    inputPath: "",
    label: "",
    language: null,
    engine: null,
    replacementsPath: null,
    model: DEFAULT_TRANSCRIBE_MODEL,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--start") opts.start = true;
    else if (arg === "--agent-dir") opts.agentDir = argv[++i] || opts.agentDir;
    else if (arg === "--session-id") opts.sessionId = argv[++i] || opts.sessionId;
    else if (arg === "--input") opts.inputPath = argv[++i] || "";
    else if (arg === "--label") opts.label = argv[++i] || "";
    else if (arg === "--language") opts.language = argv[++i] || opts.language;
    else if (arg === "--engine") opts.engine = argv[++i] || opts.engine;
    else if (arg === "--replacements") opts.replacementsPath = argv[++i] || opts.replacementsPath;
    else if (arg === "--model") opts.model = argv[++i] || opts.model;
  }
  if (!opts.start || !opts.inputPath) {
    process.stderr.write("Usage: runner.mjs --start --input <path> [--agent-dir <dir>] [--session-id <id>] [--label <label>]\n");
    process.exit(2);
  }
  const res = startBackgroundTranscriptionJob(opts);
  process.stdout.write(`${JSON.stringify(res)}\n`);
  process.exit(res.ok ? 0 : 1);
}

runCliIfMain();
