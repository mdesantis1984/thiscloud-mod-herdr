// Thiscloud Mod Herdr — Hexagonal Jobs Control Plane extension for Pi / Gentle Shell.
//
// Zero mutation of `gentle-pi` or `pi`:
// - Discovers `gentle-pi`'s versioned `gentle:desktop:jobs-service/v1` via `pi.events`
//   for live job tracking, `output(id)`, `cancel(id)`, and push `observe()`.
// - Hooks `tool_call` / `tool_result` for `bash_background` and `monitor` to deterministically
//   bind each `jobId` to its detached Linux process group (`PGID == child.pid`) and kernel
//   `startTimeJiffies` (immune to PID reuse) for safe `SIGSTOP` / `SIGCONT` pause & resume.
// - Controls native Thiscloud transcription jobs (`thiscloud-herdr-transcribe/runner.mjs`).
// - Emits structured agent notices via `pi.sendMessage(..., { deliverAs: "steer", triggerTurn: true })`
//   whenever the human pauses, resumes, cancels, or requests rerunning a job from Herdr.

import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildTranscribeJobPaths,
  cancelTranscriptionJob,
  pauseTranscriptionJob,
  readTranscriptionJobOutput,
  restartTranscriptionJob,
  resumeTranscriptionJob,
} from "./thiscloud-herdr-transcribe/runner.mjs";

function isJobsPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === "EPERM");
  }
}

export function pruneDeadJobsStateFiles(stateDir, { currentSessionId = null, fsImpl = fs } = {}) {
  if (!stateDir || typeof stateDir !== "string") return 0;
  const currentSlug = currentSessionId ? desktopSessionSlug(currentSessionId) : null;
  let files;
  try {
    files = fsImpl.readdirSync(stateDir);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of files) {
    if (!name.endsWith(".json") || name.startsWith(".")) continue;
    const slug = name.slice(0, -5);
    if (currentSlug && slug === currentSlug) continue;
    const full = path.join(stateDir, name);
    try {
      const parsed = JSON.parse(fsImpl.readFileSync(full, "utf8"));
      const pid = Number(parsed?.pid);
      if (Number.isInteger(pid) && pid > 0 && isJobsPidAlive(pid)) continue;
      fsImpl.rmSync(full, { force: true });
      removed += 1;
    } catch {
      // Ignore transient/unreadable snapshot files.
    }
  }
  return removed;
}

export const JOBS_IDLE_POLL_INTERVAL_MS = 2500;
export const JOBS_ACTIVE_POLL_INTERVAL_MS = 500;

export const THISCLOUD_JOBS_STATE_SCHEMA = "thiscloud.jobs-state/v1";
export const THISCLOUD_JOBS_ACTION_SCHEMA = "thiscloud.jobs-action/v1";
export const THISCLOUD_JOBS_NOTICE_TYPE = "thiscloud-jobs.notice";
export const DESKTOP_JOBS_SERVICE_CHANNEL = "gentle:desktop:jobs-service";

const SAFE_SLUG_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SAFE_ACTION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const ALLOWED_JOB_ACTIONS = new Set([
  "inspect_output",
  "pause_job",
  "resume_job",
  "cancel_job",
  "rerun_job",
]);
const TRACKED_BACKGROUND_TOOLS = new Set(["bash_background", "monitor"]);
const MAX_OUTPUT_BYTES = 64 * 1024;
const MAX_OUTPUT_LINES = 240;

const NETWORK_COMMAND_PATTERNS = [
  /\b(?:curl|wget|http|xh|httpie)\b/i,
  /https?:\/\//i,
  /\b(?:ssh|scp|sftp|rsync)\b/i,
  /\b(?:psql|mysql|mongosh|redis-cli|sqlcmd)\b/i,
  /\bgh\s+(?:run|pr|issue|api|release|workflow)\b/i,
  /\bgit\s+(?:fetch|pull|push|clone)\b/i,
  /\b(?:npm|pnpm|yarn|bun|pip|uv)\s+(?:install|add|publish|upgrade|update)\b/i,
  /\bdocker\s+(?:pull|push|login)\b/i,
];

function desktopSessionSlug(sessionId) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return "";
  const trimmed = sessionId.trim();
  if (SAFE_SLUG_PATTERN.test(trimmed)) return trimmed;
  return createHash("sha256").update(trimmed).digest("hex");
}

function resolveAgentDirFromModuleUrl(moduleUrl, fsImpl = fs) {
  if (typeof moduleUrl !== "string" || !moduleUrl.startsWith("file:")) return null;
  try {
    const filePath = fileURLToPath(moduleUrl);
    const extDir = path.dirname(filePath);
    if (path.basename(extDir).toLowerCase() !== "extensions") return null;
    const parentDir = path.dirname(extDir);
    if (!parentDir || parentDir === extDir) return null;
    if (
      fsImpl.existsSync(path.join(parentDir, "package.json"))
      && fsImpl.existsSync(path.join(parentDir, "mods"))
    ) {
      return null;
    }
    return parentDir;
  } catch {
    return null;
  }
}

export function resolveDefaultAgentDir(env = process.env, fsImpl = fs, homeDir = os.homedir(), moduleUrl = import.meta.url) {
  const explicit = typeof env?.PI_CODING_AGENT_DIR === "string" ? env.PI_CODING_AGENT_DIR.trim() : "";
  if (explicit) return path.resolve(explicit);
  const fromModule = resolveAgentDirFromModuleUrl(moduleUrl, fsImpl);
  if (fromModule) return fromModule;
  const gentleDir = path.join(homeDir, ".gentle-shell", "agent");
  const vanillaDir = path.join(homeDir, ".pi", "agent");
  if (fsImpl.existsSync(gentleDir)) return gentleDir;
  if (fsImpl.existsSync(vanillaDir)) return vanillaDir;
  return gentleDir;
}

function ensurePrivateDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dirPath, 0o700);
  } catch {
    // Best-effort on filesystems without POSIX chmod support.
  }
}

function writeAtomicJsonFile(targetPath, payload, mode = 0o600) {
  ensurePrivateDir(path.dirname(targetPath));
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, { encoding: "utf8", mode });
  fs.renameSync(tmpPath, targetPath);
}

/**
 * Parses Linux `/proc/<pid>/stat` safely even when `comm` contains spaces or nested parentheses.
 */
export function parseProcStat(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const openIdx = raw.indexOf("(");
  const closeIdx = raw.lastIndexOf(")");
  if (openIdx <= 0 || closeIdx <= openIdx) return null;

  const pid = Number.parseInt(raw.slice(0, openIdx).trim(), 10);
  const comm = raw.slice(openIdx + 1, closeIdx);
  const rest = raw.slice(closeIdx + 1).trim().split(/\s+/);
  // After ')': rest[0] = state (field 3), rest[1] = ppid (4), rest[2] = pgrp (5), ..., rest[19] = starttime (22)
  if (!Number.isInteger(pid) || pid <= 0 || rest.length < 20) return null;

  const state = rest[0] || "";
  const ppid = Number.parseInt(rest[1], 10);
  const pgrp = Number.parseInt(rest[2], 10);
  const startTimeJiffies = rest[19] || "";
  if (!Number.isInteger(ppid) || !Number.isInteger(pgrp) || !/^\d+$/.test(startTimeJiffies)) return null;

  return { pid, comm, state, ppid, pgrp, startTimeJiffies };
}

export function readProcStat(pid, fsImpl = fs) {
  if (!Number.isInteger(pid) || pid <= 1) return null;
  if (process.platform !== "linux") return null;
  try {
    const raw = fsImpl.readFileSync(`/proc/${pid}/stat`, "utf8");
    return parseProcStat(raw);
  } catch {
    return null;
  }
}

export function snapshotDirectChildPids(parentPid = process.pid, fsImpl = fs) {
  const out = new Set();
  if (process.platform !== "linux" || !Number.isInteger(parentPid) || parentPid <= 0) return out;

  // Fast path: `/proc/<parentPid>/task/*/children` (avoids scanning every PID in /proc).
  let usedTaskChildren = false;
  try {
    const taskDir = `/proc/${parentPid}/task`;
    const tids = fsImpl.readdirSync(taskDir);
    for (const tid of tids) {
      if (!/^\d+$/.test(tid)) continue;
      try {
        const raw = fsImpl.readFileSync(`${taskDir}/${tid}/children`, "utf8").trim();
        usedTaskChildren = true;
        if (!raw) continue;
        for (const token of raw.split(/\s+/)) {
          const childPid = Number.parseInt(token, 10);
          if (Number.isInteger(childPid) && childPid > 1 && childPid !== parentPid) {
            out.add(childPid);
          }
        }
      } catch {
        // Thread exited or kernel built without CONFIG_PROC_CHILDREN.
      }
    }
  } catch {
    // Fall back to /proc scan below.
  }

  if (usedTaskChildren) return out;

  try {
    for (const entry of fsImpl.readdirSync("/proc")) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = Number.parseInt(entry, 10);
      if (pid <= 1 || pid === parentPid) continue;
      const stat = readProcStat(pid, fsImpl);
      if (stat && stat.ppid === parentPid) out.add(pid);
    }
  } catch {
    // Ignore /proc read failures.
  }
  return out;
}

/**
 * Strict OS signal safety validator: prevents signaling init, self, parent,
 * non-group-leaders, or recycled PIDs whose kernel `startTimeJiffies` changed.
 */
export function validatePgidControlTarget(
  meta,
  procStat,
  { selfPid = process.pid, selfPpid = process.ppid } = {},
) {
  if (!meta || !Number.isInteger(meta.pgid) || meta.pgid <= 1) {
    return { ok: false, reason: "invalid_pgid" };
  }
  if (meta.pgid === selfPid || meta.pgid === selfPpid) {
    return { ok: false, reason: "protected_pid" };
  }
  if (!procStat) {
    return { ok: false, reason: "process_gone" };
  }
  if (procStat.state === "Z" || procStat.state === "X") {
    return { ok: false, reason: "process_exited" };
  }
  if (!meta.startTimeJiffies || !/^\d+$/.test(String(meta.startTimeJiffies))) {
    return { ok: false, reason: "missing_start_time" };
  }
  if (procStat.pid !== meta.pgid) {
    return { ok: false, reason: "pid_mismatch" };
  }
  if (procStat.startTimeJiffies !== String(meta.startTimeJiffies)) {
    return { ok: false, reason: "pid_reused" };
  }
  if (procStat.pgrp !== meta.pgid) {
    return { ok: false, reason: "not_group_leader" };
  }
  return { ok: true, reason: null };
}

export function detectNetworkBoundCommand(command) {
  if (typeof command !== "string" || !command.trim()) return false;
  return NETWORK_COMMAND_PATTERNS.some((pattern) => pattern.test(command));
}

/**
 * Builds the structured steer notice delivered to the agent whenever the user
 * controls a background job from the Herdr Jobs UI.
 */
export function buildJobControlNotice({
  action,
  jobId,
  source = "gentle-pi",
  label = "",
  command = "",
  networkWarning = false,
  timeoutWarning = false,
  newJobId = "",
}) {
  const safeLabel = label ? ` ("${label}")` : "";
  const sourceNoun = source === "transcribe" ? "Transcription job" : "Background job";

  if (action === "pause") {
    const lines = [
      `${sourceNoun} ${jobId}${safeLabel} was paused (SIGSTOP) by the user from the Jobs panel.`,
    ];
    if (networkWarning) {
      lines.push("Note: this command appears network-bound; remote sockets or servers may time out while paused.");
    }
    if (timeoutWarning) {
      lines.push("Note: monitor wall-clock timers continue running while the OS process is paused.");
    }
    lines.push("Do not cancel or restart this job unless the user asks; wait for resume or continue independent authorized work.");
    return lines.join("\n");
  }

  if (action === "resume") {
    return [
      `${sourceNoun} ${jobId}${safeLabel} was resumed (SIGCONT) by the user from the Jobs panel.`,
      "Execution is active again; continue normal tracking and wait for its completion or output.",
    ].join("\n");
  }

  if (action === "cancel") {
    return [
      `${sourceNoun} ${jobId}${safeLabel} was cancelled by the user from the Jobs panel.`,
      "That is an explicit user stop on this job. Do not restart it unless the user asks.",
    ].join("\n");
  }

  if (action === "rerun") {
    if (source === "transcribe") {
      const restartedRef = newJobId ? ` as ${newJobId}` : "";
      return [
        `${sourceNoun} ${jobId}${safeLabel} was restarted by the user from the Jobs panel${restartedRef}.`,
        "Track the restarted transcription job and use its new transcript when ready.",
      ].join("\n");
    }
    const lines = [
      `The user requested rerunning ${sourceNoun.toLowerCase()} ${jobId}${safeLabel} from the Jobs panel.`,
    ];
    if (command) {
      lines.push(`Previous command: ${command}`);
    }
    lines.push("Re-run it using the normal background job tool while respecting the session's active permission mode.");
    return lines.join("\n");
  }

  return `${sourceNoun} ${jobId}${safeLabel} received user action "${action}" from the Jobs panel.`;
}

const ANSI_ESCAPE_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const PGID_CAPTURE_RETRY_DELAYS_MS = [20, 60, 150, 300];
const MAX_LAST_OUTPUT_LINE_CHARS = 140;

export function extractLastOutputLine(rawText, maxChars = MAX_LAST_OUTPUT_LINE_CHARS) {
  if (typeof rawText !== "string" || !rawText) return null;
  const cleaned = rawText.replace(ANSI_ESCAPE_RE, "").replace(/\r/g, "");
  const lines = cleaned.split("\n");
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.length <= maxChars) return line;
    return `${line.slice(0, maxChars - 1).trimEnd()}…`;
  }
  return null;
}

function readTailFile(filePath, maxBytes = MAX_OUTPUT_BYTES, maxLines = MAX_OUTPUT_LINES) {
  if (typeof filePath !== "string" || !filePath.trim()) return null;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    const size = stat.size;
    const start = Math.max(0, size - maxBytes);
    const length = size - start;
    const fd = fs.openSync(filePath, "r");
    try {
      const buf = Buffer.alloc(length);
      fs.readSync(fd, buf, 0, length, start);
      let text = buf.toString("utf8");
      let truncated = start > 0;
      if (start > 0) {
        const firstNewline = text.indexOf("\n");
        if (firstNewline >= 0) text = text.slice(firstNewline + 1);
      }
      const lines = text.split("\n");
      if (lines.length > maxLines) {
        truncated = true;
        text = lines.slice(-maxLines).join("\n");
      }
      return { text, truncated, bytes: size };
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

function discoverDesktopJobsService(pi, context) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      resolve(null);
    }, 100);
    timer.unref?.();

    const respond = (service) => {
      const valid =
        service &&
        typeof service === "object" &&
        typeof service.read === "function" &&
        typeof service.cancel === "function";
      if (!valid) return;
      if (settled) {
        try {
          service.dispose?.();
        } catch {
          // ignore
        }
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(service);
    };

    try {
      pi.events?.emit?.(DESKTOP_JOBS_SERVICE_CHANNEL, { context, respond });
    } catch {
      settled = true;
      clearTimeout(timer);
      resolve(null);
    }
  });
}

function isProcessStoppedState(state) {
  return state === "T" || state === "t";
}

function sleepMs(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

export function createThiscloudJobsExtension(
  pi,
  {
    agentDir: explicitAgentDir = null,
    pollIntervalMs = 250,
    fsImpl = fs,
    env = process.env,
  } = {},
) {
  // Ensure piped Python background jobs flush stdout line-by-line unless user explicitly configured it.
  if (env && (env.PYTHONUNBUFFERED === undefined || env.PYTHONUNBUFFERED === "")) {
    env.PYTHONUNBUFFERED = "1";
  }

  const agentDir = explicitAgentDir ? path.resolve(explicitAgentDir) : resolveDefaultAgentDir(env);
  let activeContext = null;
  let activeSessionId = "";
  let jobsService = null;
  let observeDispose = null;
  let inboxWatcher = null;
  let inboxTimer = null;
  let disposed = false;

  const pendingToolCalls = new Map();
  const trackedGentleJobs = new Map();
  const pgidRetryTimers = new Set();
  const inFlightActions = new Set();
  let actionQueue = Promise.resolve();

  function clearPgidRetryTimers() {
    for (const t of pgidRetryTimers) {
      clearTimeout(t);
    }
    pgidRetryTimers.clear();
  }

  function scheduleDelayedPgidCapture(jobId, beforeChildPids, sessionId) {
    if (process.platform !== "linux" || disposed) return;
    let step = 0;
    const attempt = () => {
      if (disposed) return;
      const meta = trackedGentleJobs.get(jobId);
      if (!meta || Number.isInteger(meta.pgid)) return;
      const childStat = resolveNewJobPgid(beforeChildPids);
      if (childStat) {
        meta.pid = childStat.pid;
        meta.pgid = childStat.pgrp;
        meta.startTimeJiffies = childStat.startTimeJiffies;
        writeStateSnapshot(sessionId || getSessionId());
        return;
      }
      if (step >= PGID_CAPTURE_RETRY_DELAYS_MS.length) return;
      const delay = PGID_CAPTURE_RETRY_DELAYS_MS[step];
      step += 1;
      const timer = setTimeout(() => {
        pgidRetryTimers.delete(timer);
        attempt();
      }, delay);
      timer.unref?.();
      pgidRetryTimers.add(timer);
    };
    const firstDelay = PGID_CAPTURE_RETRY_DELAYS_MS[0];
    step = 1;
    const timer = setTimeout(() => {
      pgidRetryTimers.delete(timer);
      attempt();
    }, firstDelay);
    timer.unref?.();
    pgidRetryTimers.add(timer);
  }

  function getSessionId(ctx = activeContext) {
    const id = ctx?.sessionManager?.getSessionId?.();
    return typeof id === "string" && id.trim() ? id.trim() : activeSessionId;
  }

  function emitAgentNotice(payload) {
    if (typeof pi?.sendMessage !== "function") return false;
    const content = buildJobControlNotice(payload);
    try {
      pi.sendMessage(
        {
          customType: THISCLOUD_JOBS_NOTICE_TYPE,
          content,
          display: true,
          details: {
            action: payload.action,
            jobId: payload.jobId,
            source: payload.source,
            label: payload.label || "",
            newJobId: payload.newJobId || null,
          },
        },
        { deliverAs: "steer", triggerTurn: true },
      );
      return true;
    } catch {
      return false;
    }
  }

  function findBoundPgids() {
    const used = new Set();
    for (const meta of trackedGentleJobs.values()) {
      if (Number.isInteger(meta.pgid)) used.add(meta.pgid);
    }
    return used;
  }

  function resolveNewJobPgid(beforePids) {
    if (process.platform !== "linux") return null;
    const afterPids = snapshotDirectChildPids(process.pid, fsImpl);
    const alreadyBound = findBoundPgids();
    const candidates = [];
    for (const pid of afterPids) {
      if (beforePids?.has(pid) || alreadyBound.has(pid)) continue;
      const stat = readProcStat(pid, fsImpl);
      if (!stat) continue;
      if (stat.pgrp === stat.pid && stat.pid !== process.pid && stat.pid !== process.ppid) {
        candidates.push(stat);
      }
    }
    if (candidates.length === 0) return null;
    // Prefer newest started process if multiple appeared concurrently.
    candidates.sort((a, b) => Number(b.startTimeJiffies) - Number(a.startTimeJiffies));
    return candidates[0];
  }

  function readNormalizedGentleJobs() {
    let rawJobs = [];
    if (jobsService && typeof jobsService.read === "function") {
      try {
        const readRes = jobsService.read();
        if (Array.isArray(readRes?.jobs)) rawJobs = readRes.jobs;
      } catch {
        rawJobs = [];
      }
    }

    const out = [];
    const seenIds = new Set();
    for (const entry of rawJobs) {
      if (!entry || typeof entry.id !== "string") continue;
      seenIds.add(entry.id);
      const meta = trackedGentleJobs.get(entry.id) || null;
      let isRunning = entry.status === "running";
      let paused = false;
      let canSignalPgid = false;

      if (meta && Number.isInteger(meta.pgid) && isRunning) {
        const stat = readProcStat(meta.pgid, fsImpl);
        const check = validatePgidControlTarget(meta, stat);
        if (check.ok) {
          canSignalPgid = true;
          if (isProcessStoppedState(stat.state)) {
            paused = true;
            meta.paused = true;
            if (!meta.pausedAt) meta.pausedAt = Date.now();
          } else {
            paused = false;
            meta.paused = false;
            meta.pausedAt = null;
          }
        } else {
          meta.paused = false;
          meta.pausedAt = null;
        }
      } else if (meta && !isRunning) {
        meta.paused = false;
        meta.pausedAt = null;
      }

      const effectiveStatus = isRunning && paused ? "paused" : entry.status;
      const kind = entry.kind || meta?.kind || "command";
      const isMonitor = kind === "monitor";
      let lastOutputLine = null;
      if (meta?.outputPath) {
        const tail = readTailFile(meta.outputPath, 8192, 24);
        if (tail?.text) lastOutputLine = extractLastOutputLine(tail.text);
      }
      if (!lastOutputLine && jobsService && typeof jobsService.output === "function") {
        try {
          const outRes = jobsService.output(entry.id);
          if (outRes?.kind === "ok" && Array.isArray(outRes.view?.output) && outRes.view.output.length > 0) {
            lastOutputLine = extractLastOutputLine(outRes.view.output.join("\n"));
          }
        } catch {
          // Non-fatal; omit live preview line.
        }
      }

      out.push({
        id: entry.id,
        source: "gentle-pi",
        sourceLabel: isMonitor ? "monitor" : "bash",
        kind,
        label: entry.label || meta?.label || entry.id,
        status: effectiveStatus,
        paused,
        pausedAt: paused ? meta?.pausedAt ?? null : null,
        stopping: Boolean(entry.stopping),
        startedAt: entry.startedAt ?? meta?.startedAt ?? null,
        endedAt: entry.endedAt ?? null,
        exitCode: entry.exitCode ?? null,
        events: entry.events ?? null,
        pid: canSignalPgid ? meta.pid : null,
        pgid: canSignalPgid ? meta.pgid : null,
        outputPath: meta?.outputPath || null,
        lastOutputLine,
        hasCommand: Boolean(meta?.command),
        networkWarning: Boolean(meta?.networkWarning),
        timeoutWarning: Boolean(isMonitor && meta?.timeoutSeconds),
        timeoutSeconds: meta?.timeoutSeconds ?? null,
        capabilities: {
          inspectOutput: true,
          pause: isRunning && !paused && canSignalPgid,
          resume: isRunning && paused && canSignalPgid,
          cancel: isRunning,
          rerun: true,
        },
      });
    }

    // Prune very old tracked jobs that are no longer reported by the owner service (keep bounded).
    if (trackedGentleJobs.size > 120) {
      for (const id of trackedGentleJobs.keys()) {
        if (!seenIds.has(id)) trackedGentleJobs.delete(id);
        if (trackedGentleJobs.size <= 80) break;
      }
    }

    return out;
  }

  function writeStateSnapshot(sessionId = getSessionId()) {
    if (disposed || !sessionId) return;
    const slug = desktopSessionSlug(sessionId);
    if (!slug) return;
    const targetPath = path.join(agentDir, "desktop", "thiscloud-jobs", `${slug}.json`);
    const jobs = readNormalizedGentleJobs();
    try {
      writeAtomicJsonFile(
        targetPath,
        {
          schema: THISCLOUD_JOBS_STATE_SCHEMA,
          sessionId,
          updatedAt: new Date().toISOString(),
          jobs,
        },
        0o600,
      );
    } catch {
      // Non-fatal; Herdr still falls back to desktop-feed/v1 snapshot.jobs.
    }
  }

  async function ensureJobsService(ctx) {
    if (!ctx || disposed) return null;
    if (jobsService) return jobsService;
    const service = await discoverDesktopJobsService(pi, ctx);
    if (disposed || !service) return null;
    jobsService = service;
    try {
      observeDispose?.();
    } catch {
      // ignore
    }
    try {
      observeDispose =
        typeof service.observe === "function"
          ? service.observe((changedSessionId) => {
              const current = getSessionId();
              if (!changedSessionId || changedSessionId === current) {
                writeStateSnapshot(current);
              }
            })
          : null;
    } catch {
      observeDispose = null;
    }
    return jobsService;
  }

  function findTranscribeStatusPath(sessionId, jobId) {
    const slug = desktopSessionSlug(sessionId) || "global";
    const safeId = String(jobId ?? "")
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .slice(0, 80);
    if (!safeId) return null;
    const direct = path.join(agentDir, "desktop", "thiscloud-transcribe", slug, `${safeId}.json`);
    if (fsImpl.existsSync(direct)) return direct;
    const fallbackPaths = buildTranscribeJobPaths(agentDir, sessionId, safeId, "media");
    if (fsImpl.existsSync(fallbackPaths.statusPath)) return fallbackPaths.statusPath;
    return null;
  }

  async function handleGentleJobAction(kind, args, sessionId) {
    const jobId = typeof args?.jobId === "string" ? args.jobId.trim() : "";
    if (!jobId) return { ok: false, error: "missing_job_id" };

    const service = jobsService || (await ensureJobsService(activeContext));
    const meta = trackedGentleJobs.get(jobId) || null;
    const currentList = readNormalizedGentleJobs();
    const currentJob = currentList.find((j) => j.id === jobId) || null;
    const label = currentJob?.label || meta?.label || jobId;

    if (kind === "inspect_output") {
      let serviceLines = [];
      let truncated = false;
      let jobInfo = currentJob;
      if (service && typeof service.output === "function") {
        try {
          const res = service.output(jobId);
          if (res?.kind === "ok" && res.view) {
            serviceLines = Array.isArray(res.view.output) ? res.view.output : [];
            truncated = Boolean(res.view.truncated);
            if (!jobInfo && res.view.job) jobInfo = res.view.job;
          }
        } catch {
          // Fall back to outputPath file below.
        }
      }
      const fileTail = meta?.outputPath ? readTailFile(meta.outputPath) : null;
      const outputText = fileTail ? fileTail.text : serviceLines.join("\n");
      return {
        ok: true,
        result: {
          jobId,
          source: "gentle-pi",
          label,
          status: jobInfo?.status || "unknown",
          outputPath: meta?.outputPath || null,
          outputText,
          truncated: fileTail ? fileTail.truncated : truncated,
          networkWarning: Boolean(meta?.networkWarning),
          timeoutWarning: Boolean(currentJob?.timeoutWarning),
        },
      };
    }

    if (kind === "pause_job") {
      if (!meta || !Number.isInteger(meta.pgid)) {
        return { ok: false, error: "pgid_unavailable" };
      }
      const statBefore = readProcStat(meta.pgid, fsImpl);
      const check = validatePgidControlTarget(meta, statBefore);
      if (!check.ok) {
        return { ok: false, error: check.reason };
      }
      try {
        process.kill(-meta.pgid, "SIGSTOP");
      } catch (err) {
        return { ok: false, error: String(err?.code || err?.message || "sigstop_failed") };
      }
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const after = readProcStat(meta.pgid, fsImpl);
        if (after && isProcessStoppedState(after.state)) break;
        await sleepMs(20);
      }
      meta.paused = true;
      meta.pausedAt = Date.now();
      writeStateSnapshot(sessionId);
      emitAgentNotice({
        action: "pause",
        jobId,
        source: "gentle-pi",
        label,
        networkWarning: Boolean(meta.networkWarning),
        timeoutWarning: Boolean(currentJob?.timeoutWarning),
      });
      return {
        ok: true,
        result: {
          jobId,
          status: "paused",
          pgid: meta.pgid,
          networkWarning: Boolean(meta.networkWarning),
          timeoutWarning: Boolean(currentJob?.timeoutWarning),
        },
      };
    }

    if (kind === "resume_job") {
      if (!meta || !Number.isInteger(meta.pgid)) {
        return { ok: false, error: "pgid_unavailable" };
      }
      const statBefore = readProcStat(meta.pgid, fsImpl);
      const check = validatePgidControlTarget(meta, statBefore);
      if (!check.ok) {
        return { ok: false, error: check.reason };
      }
      try {
        process.kill(-meta.pgid, "SIGCONT");
      } catch (err) {
        return { ok: false, error: String(err?.code || err?.message || "sigcont_failed") };
      }
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const after = readProcStat(meta.pgid, fsImpl);
        if (after && !isProcessStoppedState(after.state)) break;
        await sleepMs(20);
      }
      meta.paused = false;
      meta.pausedAt = null;
      writeStateSnapshot(sessionId);
      emitAgentNotice({
        action: "resume",
        jobId,
        source: "gentle-pi",
        label,
      });
      return { ok: true, result: { jobId, status: "running", pgid: meta.pgid } };
    }

    if (kind === "cancel_job") {
      if (!service || typeof service.cancel !== "function") {
        return { ok: false, error: "jobs_service_unavailable" };
      }
      // Critical Linux invariant: wake SIGSTOP'd processes with SIGCONT before SIGTERM
      // so the child terminates immediately instead of hanging in stopped state.
      if (meta && Number.isInteger(meta.pgid)) {
        const stat = readProcStat(meta.pgid, fsImpl);
        const check = validatePgidControlTarget(meta, stat);
        if (check.ok && (meta.paused || isProcessStoppedState(stat?.state))) {
          try {
            process.kill(-meta.pgid, "SIGCONT");
          } catch {
            // Best-effort wake before cancel.
          }
          meta.paused = false;
          meta.pausedAt = null;
        }
      }
      try {
        const cancelRes = await service.cancel(jobId);
        writeStateSnapshot(sessionId);
        if (cancelRes?.kind === "not_found") {
          return { ok: false, error: "job_not_found" };
        }
        // Note: `service.cancel(jobId)` in gentle-pi already dispatches `JOB_NOTICE_TYPE`
        // to the agent, so we intentionally do NOT emit a duplicate notice here.
        return { ok: true, result: { jobId, status: "stopped" } };
      } catch (err) {
        return { ok: false, error: String(err?.message || err || "cancel_failed") };
      }
    }

    if (kind === "rerun_job") {
      // Safe rerun: never bypass Gentle Shell permissions/YOLO; steer the agent explicitly.
      const delivered = emitAgentNotice({
        action: "rerun",
        jobId,
        source: "gentle-pi",
        label,
        command: meta?.command || "",
      });
      if (!delivered) return { ok: false, error: "agent_notice_failed" };
      return { ok: true, result: { jobId, delegatedToAgent: true } };
    }

    return { ok: false, error: "unsupported_action" };
  }

  async function handleTranscribeJobAction(kind, args, sessionId) {
    const jobId = typeof args?.jobId === "string" ? args.jobId.trim() : "";
    if (!jobId) return { ok: false, error: "missing_job_id" };
    const statusPath = findTranscribeStatusPath(sessionId, jobId);
    if (!statusPath) return { ok: false, error: "transcribe_job_not_found" };

    if (kind === "inspect_output") {
      const out = readTranscriptionJobOutput(statusPath);
      if (!out.ok) return { ok: false, error: out.error || "inspect_failed" };
      return { ok: true, result: { ...out, jobId, source: "transcribe" } };
    }

    if (kind === "pause_job") {
      const res = pauseTranscriptionJob(statusPath);
      if (!res.ok) return { ok: false, error: res.error || "pause_failed" };
      emitAgentNotice({ action: "pause", jobId, source: "transcribe", label: res.label || jobId });
      return { ok: true, result: { jobId, status: "paused" } };
    }

    if (kind === "resume_job") {
      const res = resumeTranscriptionJob(statusPath);
      if (!res.ok) return { ok: false, error: res.error || "resume_failed" };
      emitAgentNotice({ action: "resume", jobId, source: "transcribe", label: res.label || jobId });
      return { ok: true, result: { jobId, status: "running" } };
    }

    if (kind === "cancel_job") {
      const res = cancelTranscriptionJob(statusPath);
      if (!res.ok) return { ok: false, error: res.error || "cancel_failed" };
      emitAgentNotice({ action: "cancel", jobId, source: "transcribe", label: res.label || jobId });
      return { ok: true, result: { jobId, status: "stopped" } };
    }

    if (kind === "rerun_job") {
      const res = restartTranscriptionJob(statusPath, { agentDir, sessionId });
      if (!res.ok) return { ok: false, error: res.error || "rerun_failed" };
      emitAgentNotice({
        action: "rerun",
        jobId,
        source: "transcribe",
        label: res.label || jobId,
        newJobId: res.jobId || "",
      });
      return { ok: true, result: { jobId, newJobId: res.jobId || null, status: "starting" } };
    }

    return { ok: false, error: "unsupported_action" };
  }

  async function processActionFile(filePath, outboxDir, expectedSessionId) {
    let raw;
    try {
      raw = fsImpl.readFileSync(filePath, "utf8");
    } catch {
      return;
    }
    try {
      fsImpl.unlinkSync(filePath);
    } catch {
      // Already consumed.
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object" || parsed.schema !== THISCLOUD_JOBS_ACTION_SCHEMA) return;
    const actionId = typeof parsed.id === "string" && SAFE_ACTION_ID_PATTERN.test(parsed.id) ? parsed.id : null;
    const writeReceipt = (receipt) => {
      if (!actionId) return;
      try {
        writeAtomicJsonFile(path.join(outboxDir, `${actionId}.json`), { id: actionId, ...receipt }, 0o600);
      } catch {
        // Ignore receipt write failure.
      }
    };

    if (parsed.sessionId !== expectedSessionId) {
      writeReceipt({ ok: false, error: "session_mismatch" });
      return;
    }
    if (!ALLOWED_JOB_ACTIONS.has(parsed.kind)) {
      writeReceipt({ ok: false, error: "unknown_action_kind" });
      return;
    }

    const source = parsed.args?.source === "transcribe" ? "transcribe" : "gentle-pi";
    try {
      const outcome =
        source === "transcribe"
          ? await handleTranscribeJobAction(parsed.kind, parsed.args || {}, expectedSessionId)
          : await handleGentleJobAction(parsed.kind, parsed.args || {}, expectedSessionId);
      writeReceipt(outcome);
    } catch (err) {
      writeReceipt({ ok: false, error: String(err?.message || err || "action_failed") });
    }
  }

  function stopInbox() {
    if (inboxWatcher) {
      try {
        inboxWatcher.close();
      } catch {
        // ignore
      }
      inboxWatcher = null;
    }
    if (inboxTimer) {
      clearInterval(inboxTimer);
      inboxTimer = null;
    }
  }

  function startInbox(sessionId) {
    stopInbox();
    if (!sessionId || disposed) return;
    const slug = desktopSessionSlug(sessionId);
    if (!slug) return;
    pruneDeadJobsStateFiles(path.join(agentDir, "desktop", "thiscloud-jobs"), {
      currentSessionId: sessionId,
      fsImpl,
    });
    const inboxDir = path.join(agentDir, "desktop", "thiscloud-jobs-inbox", slug);
    const outboxDir = path.join(agentDir, "desktop", "thiscloud-jobs-outbox", slug);
    ensurePrivateDir(inboxDir);
    ensurePrivateDir(outboxDir);

    const drain = () => {
      if (disposed) return;
      let files;
      try {
        files = fsImpl.readdirSync(inboxDir).filter((name) => name.endsWith(".json")).sort();
      } catch {
        return;
      }
      for (const name of files) {
        const full = path.join(inboxDir, name);
        if (inFlightActions.has(full)) continue;
        inFlightActions.add(full);
        actionQueue = actionQueue
          .then(() => processActionFile(full, outboxDir, sessionId))
          .catch(() => {})
          .finally(() => {
            inFlightActions.delete(full);
          });
      }
    };

    try {
      inboxWatcher = fsImpl.watch(inboxDir, () => drain());
    } catch {
      inboxWatcher = null;
    }
    const explicitPollMs = Number(pollIntervalMs);
    const hasExplicitPoll = Number.isFinite(explicitPollMs) && explicitPollMs > 0;
    const basePollMs = hasExplicitPoll
      ? Math.max(30, explicitPollMs)
      : (inboxWatcher ? JOBS_IDLE_POLL_INTERVAL_MS : JOBS_ACTIVE_POLL_INTERVAL_MS);
    let lastIdleDrainAt = Date.now();
    const tickIntervalMs = hasExplicitPoll ? basePollMs : (inboxWatcher ? JOBS_ACTIVE_POLL_INTERVAL_MS : 250);
    inboxTimer = setInterval(() => {
      const now = Date.now();
      if (trackedGentleJobs.size > 0) {
        drain();
        writeStateSnapshot(sessionId);
        lastIdleDrainAt = now;
        return;
      }
      if (hasExplicitPoll || !inboxWatcher || now - lastIdleDrainAt >= basePollMs) {
        lastIdleDrainAt = now;
        drain();
      }
    }, tickIntervalMs);
    inboxTimer.unref?.();
    drain();
  }

  async function bindSession(ctx) {
    if (disposed) return;
    activeContext = ctx;
    const sessionId = getSessionId(ctx);
    if (!sessionId) return;
    const switched = sessionId !== activeSessionId;
    activeSessionId = sessionId;
    if (switched) {
      try {
        observeDispose?.();
      } catch {
        // ignore
      }
      observeDispose = null;
      try {
        jobsService?.dispose?.();
      } catch {
        // ignore
      }
      jobsService = null;
      clearPgidRetryTimers();
      pendingToolCalls.clear();
      trackedGentleJobs.clear();
    }
    await ensureJobsService(ctx);
    startInbox(sessionId);
    writeStateSnapshot(sessionId);
  }

  pi.on("session_start", async (_event, ctx) => {
    await bindSession(ctx);
  });

  pi.on("session_switch", async (_event, ctx) => {
    await bindSession(ctx);
  });

  pi.on("tool_call", async (event, ctx) => {
    if (!event || !TRACKED_BACKGROUND_TOOLS.has(event.toolName)) return;
    if (ctx) activeContext = ctx;
    const toolCallId = typeof event.toolCallId === "string" ? event.toolCallId : "";
    if (!toolCallId) return;
    const input = event.input && typeof event.input === "object" ? event.input : {};
    const command = typeof input.command === "string" ? input.command : "";
    pendingToolCalls.set(toolCallId, {
      toolName: event.toolName,
      kind: event.toolName === "monitor" ? "monitor" : "command",
      command,
      label: typeof input.label === "string" ? input.label.trim() : "",
      timeoutSeconds: typeof input.timeout_seconds === "number" ? input.timeout_seconds : null,
      cwd: ctx?.cwd || "",
      beforeChildPids: snapshotDirectChildPids(process.pid, fsImpl),
      startedAt: Date.now(),
    });
  });

  pi.on("tool_result", async (event, ctx) => {
    if (!event || !TRACKED_BACKGROUND_TOOLS.has(event.toolName)) return;
    if (ctx) activeContext = ctx;
    const toolCallId = typeof event.toolCallId === "string" ? event.toolCallId : "";
    const pending = toolCallId ? pendingToolCalls.get(toolCallId) : null;
    if (toolCallId) pendingToolCalls.delete(toolCallId);
    if (event.isError) return;

    const gentleJobs = event.details?.gentleJobs;
    const jobId = typeof gentleJobs?.jobId === "string" ? gentleJobs.jobId.trim() : "";
    if (!jobId) return;

    const childStat = resolveNewJobPgid(pending?.beforeChildPids);
    const command = pending?.command || "";
    const kind = gentleJobs.kind || pending?.kind || "command";
    trackedGentleJobs.set(jobId, {
      jobId,
      kind,
      label: gentleJobs.label || pending?.label || command || jobId,
      command,
      cwd: pending?.cwd || ctx?.cwd || "",
      outputPath: typeof gentleJobs.outputPath === "string" ? gentleJobs.outputPath : null,
      timeoutSeconds: pending?.timeoutSeconds ?? null,
      networkWarning: detectNetworkBoundCommand(command),
      pid: childStat?.pid ?? null,
      pgid: childStat?.pgrp ?? null,
      startTimeJiffies: childStat?.startTimeJiffies ?? null,
      startedAt: pending?.startedAt ?? Date.now(),
      paused: false,
      pausedAt: null,
    });

    const sid = getSessionId(ctx || activeContext);
    if (!childStat && pending?.beforeChildPids) {
      scheduleDelayedPgidCapture(jobId, pending.beforeChildPids, sid);
    }

    await ensureJobsService(ctx || activeContext);
    writeStateSnapshot(sid);
  });

  pi.on("agent_end", async (_event, ctx) => {
    if (ctx) activeContext = ctx;
    writeStateSnapshot(getSessionId(ctx || activeContext));
  });

  pi.on("session_shutdown", () => {
    dispose();
  });

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopInbox();
    const closingSlug = activeSessionId ? desktopSessionSlug(activeSessionId) : null;
    if (closingSlug) {
      const desktopRoot = path.join(agentDir, "desktop");
      try { fsImpl.rmSync(path.join(desktopRoot, "thiscloud-jobs", `${closingSlug}.json`), { force: true }); } catch {}
      try { fsImpl.rmSync(path.join(desktopRoot, "thiscloud-jobs-inbox", closingSlug), { recursive: true, force: true }); } catch {}
      try { fsImpl.rmSync(path.join(desktopRoot, "thiscloud-jobs-outbox", closingSlug), { recursive: true, force: true }); } catch {}
    }
    try {
      observeDispose?.();
    } catch {
      // ignore
    }
    observeDispose = null;
    try {
      jobsService?.dispose?.();
    } catch {
      // ignore
    }
    jobsService = null;
    clearPgidRetryTimers();
    pendingToolCalls.clear();
  }

  return {
    dispose,
    writeStateSnapshot,
    getTrackedGentleJobs: () => new Map(trackedGentleJobs),
  };
}

export default function thiscloudHerdrJobsExtension(pi) {
  createThiscloudJobsExtension(pi);
}
