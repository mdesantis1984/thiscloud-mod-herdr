#!/usr/bin/env node
/**
 * Structured, non-interactive Gentle Stack updater for `Thiscloud Mod Herdr`.
 *
 * Runs each upgrade phase (Engram main backup/build/restart, `gentle-shell upgrade --channel main`,
 * `gentle-shell update`, multi-home `setup` + `update --extensions`, `gentle-ai sync`,
 * Pi `jiti` cache cleanup, final version probe & GitHub changelog capture) with:
 * - Atomic `0600` live JSON progress (`thiscloud.stack-update-run/v1`)
 * - PID lockfile protection against concurrent double runs (exit 42)
 * - Real per-step exit codes, duration, and scrubbed error diagnostics (no silent `|| true`)
 * - Before/after version tracking, updated extension package parsing, and release notes capture
 */

import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STACK_UPDATE_RUN_SCHEMA = "thiscloud.stack-update-run/v1";
export const STACK_UPDATE_REPOS = Object.freeze({
  gentleShell: "Gentleman-Programming/gentle-shell",
  gentleAi: "Gentleman-Programming/gentle-ai",
  engram: "Gentleman-Programming/engram",
  thiscloudMod: "mdesantis1984/thiscloud-mod-herdr",
});
export const THISCLOUD_MOD_RELEASES_API_URL = `https://api.github.com/repos/${STACK_UPDATE_REPOS.thiscloudMod}/releases/latest`;
const TRUSTED_MOD_RELEASE_HOSTS = new Set([
  "api.github.com",
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "codeload.github.com",
]);
const THISCLOUD_MOD_CHECK_DIRS = Object.freeze([
  "thiscloud-gentle-panel",
  "thiscloud-tabs",
  "thiscloud-sidebar",
]);

const STALE_LOCK_MS = 30 * 60 * 1000;
const MAX_RECENT_LOG_LINES = 200;
const FLUSH_THROTTLE_MS = 250;
const MAX_ERROR_SNIPPET_CHARS = 320;
const POST_UPDATE_ORPHAN_MAX_AGE_MS = 10 * 60 * 1000;
const POST_UPDATE_ATTACHMENT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const POST_UPDATE_IPC_SUBDIRS = Object.freeze([
  "thiscloud-inbox",
  "thiscloud-outbox",
  "thiscloud-jobs-inbox",
  "thiscloud-jobs-outbox",
  "thiscloud-mcp-inbox",
  "thiscloud-mcp-outbox",
]);
const POST_UPDATE_STALE_VOICE_FILE_RE = /^herdr-voice-(?:result|stop|cancel)-/;

export function isSandboxTargetDir(targetDir) {
  if (typeof targetDir !== "string" || !targetDir.trim()) return false;
  const norm = targetDir.trim().replace(/\\/g, "/");
  return /^\/(?:tmp|var\/tmp)(?:\/|$)/i.test(norm);
}

function isPidAliveForCleanup(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === "EPERM");
  }
}

function collectLiveDesktopSlugsForCleanup(desktopDir) {
  const live = new Set();
  const sessionsDir = path.join(desktopDir, "sessions");
  let names;
  try {
    names = fs.readdirSync(sessionsDir);
  } catch {
    return live;
  }
  for (const name of names) {
    if (!name.endsWith(".json") || name.startsWith(".")) continue;
    const full = path.join(sessionsDir, name);
    try {
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink() || !st.isFile() || st.size > 1048576) continue;
      const parsed = JSON.parse(fs.readFileSync(full, "utf8"));
      const pid = Number(parsed?.identity?.pid);
      if (Number.isInteger(pid) && pid > 0 && !isPidAliveForCleanup(pid)) continue;
      const baseSlug = name.slice(0, -5);
      if (baseSlug) live.add(baseSlug);
      const sid = typeof parsed?.identity?.sessionId === "string" ? parsed.identity.sessionId.trim() : "";
      if (sid) {
        const safe = /^[A-Za-z0-9_-]{1,128}$/.test(sid)
          ? sid
          : crypto.createHash("sha256").update(sid).digest("hex");
        live.add(safe);
      }
    } catch {
      // Ignore corrupt session snapshots.
    }
  }
  return live;
}

function isStaleNonEmptyDirForCleanup(dirPath, cutoffMs) {
  try {
    const st = fs.lstatSync(dirPath);
    if (st.isSymbolicLink() || !st.isDirectory()) return false;
    if (st.mtimeMs > cutoffMs) return false;
    for (const child of fs.readdirSync(dirPath)) {
      try {
        const cst = fs.lstatSync(path.join(dirPath, child));
        if (cst.mtimeMs > cutoffMs) return false;
      } catch {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function sweepDesktopOrphansForHome(agentDir, cutoffMs) {
  if (!agentDir || typeof agentDir !== "string") return 0;
  const desktopDir = path.join(agentDir, "desktop");
  if (!fs.existsSync(desktopDir)) return 0;
  const liveSlugs = collectLiveDesktopSlugsForCleanup(desktopDir);
  let removed = 0;

  for (const sub of POST_UPDATE_IPC_SUBDIRS) {
    const root = path.join(desktopDir, sub);
    let entries;
    try {
      entries = fs.readdirSync(root);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (liveSlugs.has(name)) continue;
      const target = path.join(root, name);
      try {
        const st = fs.lstatSync(target);
        if (st.isSymbolicLink() || !st.isDirectory()) continue;
        const inner = fs.readdirSync(target);
        if (inner.length === 0) {
          fs.rmdirSync(target);
          removed += 1;
        } else if (isStaleNonEmptyDirForCleanup(target, cutoffMs)) {
          fs.rmSync(target, { recursive: true, force: true });
          removed += 1;
        }
      } catch {
        // Ignore busy directories.
      }
    }
  }

  for (const stateSub of ["thiscloud-jobs", "thiscloud-mcp"]) {
    const stateRoot = path.join(desktopDir, stateSub);
    let files;
    try {
      files = fs.readdirSync(stateRoot);
    } catch {
      continue;
    }
    for (const name of files) {
      if (!name.endsWith(".json") || name.startsWith(".")) continue;
      const slug = name.slice(0, -5);
      if (liveSlugs.has(slug)) continue;
      const full = path.join(stateRoot, name);
      try {
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink() || !st.isFile() || st.size > 1048576) continue;
        let dead = false;
        try {
          const parsed = JSON.parse(fs.readFileSync(full, "utf8"));
          const pid = Number(parsed?.pid);
          if (Number.isInteger(pid) && pid > 0) dead = !isPidAliveForCleanup(pid);
          else dead = st.mtimeMs <= cutoffMs;
        } catch {
          dead = st.mtimeMs <= cutoffMs;
        }
        if (dead) {
          fs.rmSync(full, { force: true });
          removed += 1;
        }
      } catch {
        // Ignore transient cleanup errors.
      }
    }
  }

  // Sweep stale herdr-voice-{result,stop,cancel}-* files in desktopDir
  try {
    for (const name of fs.readdirSync(desktopDir)) {
      if (!POST_UPDATE_STALE_VOICE_FILE_RE.test(name)) continue;
      const full = path.join(desktopDir, name);
      try {
        const st = fs.lstatSync(full);
        if (!st.isSymbolicLink() && st.isFile() && st.mtimeMs <= cutoffMs) {
          fs.unlinkSync(full);
          removed += 1;
        }
      } catch {
        // Ignore.
      }
    }
  } catch {
    // Ignore.
  }

  return removed;
}

function hasActiveVoiceTakeInHomes(agentDirs) {
  for (const dir of Array.isArray(agentDirs) ? agentDirs : []) {
    const activePath = path.join(dir, "desktop", "herdr-voice-active.json");
    try {
      if (!fs.existsSync(activePath)) continue;
      const parsed = JSON.parse(fs.readFileSync(activePath, "utf8"));
      const pid = Number(parsed?.pid);
      if (Number.isInteger(pid) && pid > 0 && isPidAliveForCleanup(pid)) {
        return true;
      }
    } catch {
      // Ignore corrupt active marker.
    }
  }
  return false;
}

function findLegacyVoiceServerPid(voiceDir, platform = process.platform) {
  const pidPath = path.join(voiceDir, "server.pid");
  try {
    const raw = fs.readFileSync(pidPath, "utf8").trim();
    const pid = Number.parseInt(raw, 10);
    if (Number.isInteger(pid) && pid > 1 && pid !== process.pid && isPidAliveForCleanup(pid)) {
      return pid;
    }
  } catch {
    // Legacy pre-v0.12.2 daemon may not write server.pid yet.
  }
  if (platform !== "linux") return null;
  try {
    for (const entry of fs.readdirSync("/proc")) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = Number.parseInt(entry, 10);
      if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) continue;
      try {
        const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ");
        if (cmdline.includes("voice_server.py") && cmdline.includes(voiceDir)) {
          return pid;
        }
      } catch {
        // Process exited or unreadable.
      }
    }
  } catch {
    // /proc unavailable.
  }
  return null;
}

function requestVoiceServerShutdownOverSocket(sockPath, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let settled = false;
    let buffer = "";
    let sentShutdown = false;
    const done = (status) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        conn.destroy();
      } catch {
        // ignore
      }
      resolve(status);
    };
    const conn = net.createConnection({ path: sockPath });
    const timer = setTimeout(() => done(sentShutdown ? "legacy" : "unreachable"), timeoutMs);
    timer.unref?.();

    const sendOp = () => {
      if (sentShutdown || settled) return;
      sentShutdown = true;
      try {
        conn.write('{"op":"SERVER_SHUTDOWN"}\n');
      } catch {
        done("unreachable");
      }
    };

    conn.on("connect", () => {
      sendOp();
    });
    conn.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const raw of lines) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        try {
          const msg = JSON.parse(trimmed);
          if (msg?.kind === "shutdown") return done("shutdown");
          if (msg?.kind === "busy") return done("busy");
          if (msg?.kind === "error") return done("legacy");
        } catch {
          // Ignore malformed line.
        }
      }
    });
    conn.on("end", () => done(sentShutdown ? "legacy" : "unreachable"));
    conn.on("close", () => done(sentShutdown ? "legacy" : "unreachable"));
    conn.on("error", () => done("unreachable"));
  });
}

async function stopIdleVoiceServers({ runtimeDir, agentDirs, platform = process.platform }) {
  if (platform === "win32") return { stopped: 0, skippedBusy: 0 };
  const dirsToScan = [];
  const pushDir = (d) => {
    if (typeof d === "string" && d.trim() && !dirsToScan.includes(d.trim())) {
      dirsToScan.push(d.trim());
    }
  };
  pushDir(runtimeDir);
  if (!runtimeDir) {
    pushDir(process.env.XDG_RUNTIME_DIR);
    pushDir(os.tmpdir());
  }

  let stopped = 0;
  let skippedBusy = 0;
  const visitedVoiceDirs = new Set();

  for (const baseDir of dirsToScan) {
    let entries;
    try {
      entries = fs.readdirSync(baseDir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (!name.startsWith("pi-voice-")) continue;
      const voiceDir = path.join(baseDir, name);
      if (visitedVoiceDirs.has(voiceDir)) continue;
      visitedVoiceDirs.add(voiceDir);
      const sockPath = path.join(voiceDir, "server.sock");
      if (!fs.existsSync(sockPath)) continue;

      const outcome = await requestVoiceServerShutdownOverSocket(sockPath);
      if (outcome === "shutdown") {
        stopped += 1;
        continue;
      }
      if (outcome === "busy") {
        skippedBusy += 1;
        continue;
      }
      if (outcome === "legacy") {
        if (hasActiveVoiceTakeInHomes(agentDirs)) {
          skippedBusy += 1;
          continue;
        }
        const legacyPid = findLegacyVoiceServerPid(voiceDir, platform);
        if (legacyPid) {
          try {
            process.kill(legacyPid, "SIGTERM");
            const deadline = Date.now() + 1000;
            while (Date.now() < deadline && isPidAliveForCleanup(legacyPid)) {
              await new Promise((r) => setTimeout(r, 40));
            }
            if (!isPidAliveForCleanup(legacyPid)) {
              try { fs.rmSync(sockPath, { force: true }); } catch {}
              try { fs.rmSync(path.join(voiceDir, "server.pid"), { force: true }); } catch {}
              stopped += 1;
            }
          } catch {
            // Ignore race if process already exited.
          }
        }
      }
    }
  }
  return { stopped, skippedBusy };
}

/**
 * Post-update & post-install native hygiene across Linux, macOS, and Windows:
 * 1. Clears stale Pi `jiti` compile cache.
 * 2. Sweeps orphaned `desktop/` session directories & dead-PID state snapshots across all discovered homes.
 * 3. Prunes stale temporary composer attachments (>24h).
 * 4. Safely shuts down idle resident `voice_server.py` daemons (`SERVER_SHUTDOWN` protocol + legacy fallback)
 *    so the next dictation loads the newly installed voice code without ever interrupting an active take.
 */
export async function cleanupPostUpdateRuntimeState({
  homeDir = os.homedir(),
  agentDirs = [],
  targetDir = null,
  runtimeDir = null,
  platform = process.platform,
  nowMs = Date.now(),
  orphanMaxAgeMs = POST_UPDATE_ORPHAN_MAX_AGE_MS,
  attachmentMaxAgeMs = POST_UPDATE_ATTACHMENT_MAX_AGE_MS,
  skipVoiceRestart = undefined,
} = {}) {
  let jitiCleared = false;
  const jitiCandidates = [
    homeDir ? path.join(homeDir, ".cache", "pi-tmp", "jiti") : null,
    platform === "win32" ? path.join(os.tmpdir(), "pi-tmp", "jiti") : null,
  ].filter(Boolean);
  for (const jitiDir of jitiCandidates) {
    try {
      if (fs.existsSync(jitiDir)) {
        fs.rmSync(jitiDir, { recursive: true, force: true });
        jitiCleared = true;
      }
    } catch {
      // Non-fatal.
    }
  }

  const cutoffMs = nowMs - Math.max(0, Number(orphanMaxAgeMs) || POST_UPDATE_ORPHAN_MAX_AGE_MS);
  let desktopSwept = 0;
  for (const dir of [...new Set((Array.isArray(agentDirs) ? agentDirs : []).filter(Boolean))]) {
    desktopSwept += sweepDesktopOrphansForHome(dir, cutoffMs);
  }

  let attachmentsPruned = 0;
  if (targetDir) {
    const attachDir = path.join(targetDir, "data", "thiscloud-composer-attachments");
    const attachCutoff = nowMs - Math.max(0, Number(attachmentMaxAgeMs) || POST_UPDATE_ATTACHMENT_MAX_AGE_MS);
    try {
      for (const name of fs.readdirSync(attachDir)) {
        const full = path.join(attachDir, name);
        try {
          const st = fs.lstatSync(full);
          if (!st.isSymbolicLink() && st.isFile() && st.mtimeMs <= attachCutoff) {
            fs.unlinkSync(full);
            attachmentsPruned += 1;
          }
        } catch {
          // Ignore.
        }
      }
    } catch {
      // No attachments dir yet.
    }
  }

  const effectiveSkipVoice = typeof skipVoiceRestart === "boolean"
    ? skipVoiceRestart
    : isSandboxTargetDir(targetDir);
  let voiceStopped = 0;
  let voiceSkippedBusy = 0;
  if (!effectiveSkipVoice) {
    const voiceRes = await stopIdleVoiceServers({ runtimeDir, agentDirs, platform });
    voiceStopped = voiceRes.stopped;
    voiceSkippedBusy = voiceRes.skippedBusy;
  }

  return {
    jitiCleared,
    desktopSwept,
    attachmentsPruned,
    voiceStopped,
    voiceSkippedBusy,
  };
}
const MAIN_SHA_IN_VERSION_RE = /-main\.([0-9a-f]{7,40})\b/i;
const HEX_SHA_RE = /^[0-9a-f]{7,40}$/i;

export function scrubLogLine(line) {
  if (typeof line !== "string") return "";
  return line
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, "")
    .replace(/\r/g, "")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [redacted]")
    .replace(/\b(token|api[_-]?key|secret|password)(\s*[=:]\s*)[^\s,;]+/gi, "$1$2[redacted]")
    .trimEnd();
}

export function extractCommitShaFromVersion(versionStr) {
  if (typeof versionStr !== "string") return null;
  const m = MAIN_SHA_IN_VERSION_RE.exec(versionStr);
  return m ? m[1].toLowerCase() : null;
}

export function parseUpdatedPackagesFromOutput(output, homeLabel = "personal") {
  if (typeof output !== "string" || !output.trim()) return [];
  const found = [];
  const seen = new Set();
  for (const rawLine of output.split(/\r?\n/)) {
    const line = scrubLogLine(rawLine).trim();
    if (!line) continue;
    // Matches e.g. `npm:pi-btw 0.8.1 -> 0.10.1` or `npm:pi-btw (project) 0.8.1 -> 0.10.1`
    const verMatch = /^((?:npm:|git:)?[A-Za-z0-9@._/:-]+)(?:\s+\(project\))?\s+v?([0-9a-f][^\s]*)\s*(?:->|→)\s*v?([0-9a-f][^\s]*)$/i.exec(line);
    if (verMatch) {
      const key = `${verMatch[1]}|${verMatch[2]}|${verMatch[3]}|${homeLabel}`;
      if (!seen.has(key)) {
        seen.add(key);
        found.push({
          name: verMatch[1],
          from: verMatch[2],
          to: verMatch[3],
          home: homeLabel,
        });
      }
    }
  }
  return found;
}

export function computeRunProgressPercent(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return 0;
  let score = 0;
  for (const step of steps) {
    if (step.status === "ok" || step.status === "failed" || step.status === "skipped") {
      score += 1;
    } else if (step.status === "running") {
      score += 0.45;
    }
  }
  return Math.max(0, Math.min(100, Math.round((score / steps.length) * 100)));
}

export function deriveFinalRunStatus(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return "completed";
  const failed = steps.filter((s) => s.status === "failed");
  if (failed.length === 0) return "completed";
  const succeeded = steps.filter((s) => s.status === "ok");
  return succeeded.length > 0 ? "completed_with_errors" : "failed";
}

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

export function checkActiveRunLock(stateFile, now = Date.now(), pidAliveFn = isProcessAlive) {
  try {
    if (!fs.existsSync(stateFile)) return { locked: false };
    const parsed = JSON.parse(fs.readFileSync(stateFile, "utf8"));
    if (!parsed || parsed.schema !== STACK_UPDATE_RUN_SCHEMA || parsed.status !== "running") {
      return { locked: false };
    }
    const updatedMs = Date.parse(parsed.updatedAt || parsed.startedAt || "");
    if (Number.isFinite(updatedMs) && now - updatedMs > STALE_LOCK_MS) {
      return { locked: false };
    }
    if (Number.isInteger(parsed.pid) && parsed.pid !== process.pid && pidAliveFn(parsed.pid)) {
      return {
        locked: true,
        runId: parsed.runId ?? null,
        pid: parsed.pid,
        startedAt: parsed.startedAt ?? null,
      };
    }
    return { locked: false };
  } catch {
    return { locked: false };
  }
}

export function parsePiPackageSource(entry) {
  const raw = typeof entry === "string"
    ? entry.trim()
    : (entry && typeof entry === "object" && typeof entry.source === "string" ? entry.source.trim() : "");
  if (!raw) return { type: "local", source: "", name: "", pinned: false };

  if (raw.startsWith("npm:")) {
    const rest = raw.slice(4).trim();
    if (!rest) return { type: "local", source: raw, name: raw, pinned: false };
    if (rest.startsWith("@")) {
      const slashIdx = rest.indexOf("/");
      if (slashIdx < 0) return { type: "npm", source: raw, name: rest, pinned: false };
      const afterSlash = rest.slice(slashIdx + 1);
      const atIdx = afterSlash.indexOf("@");
      if (atIdx > 0) {
        const name = rest.slice(0, slashIdx + 1 + atIdx);
        return { type: "npm", source: raw, name, pinned: true };
      }
      return { type: "npm", source: raw, name: rest, pinned: false };
    }
    const atIdx = rest.indexOf("@");
    if (atIdx > 0) {
      return { type: "npm", source: raw, name: rest.slice(0, atIdx), pinned: true };
    }
    return { type: "npm", source: raw, name: rest, pinned: false };
  }

  if (raw.startsWith("git:")) {
    let rest = raw.slice(4).trim();
    rest = rest.replace(/^(?:https?:\/\/|ssh:\/\/git@|git@)/i, "");
    let pinned = false;
    const hashIdx = rest.indexOf("#");
    if (hashIdx > 0) {
      pinned = true;
      rest = rest.slice(0, hashIdx);
    }
    const atIdx = rest.indexOf("@");
    if (atIdx > 0) {
      pinned = true;
      rest = rest.slice(0, atIdx);
    }
    rest = rest.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
    const parts = rest.split("/").filter(Boolean);
    if (parts.length < 2) {
      return { type: "local", source: raw, name: raw, pinned: false };
    }
    const host = parts[0];
    const repoPath = parts.slice(1).join("/");
    return {
      type: "git",
      source: raw,
      name: `${host}/${repoPath}`,
      host,
      repoPath,
      pinned,
    };
  }

  return { type: "local", source: raw, name: raw, pinned: false };
}

function parseSemverParts(raw) {
  const clean = String(raw || "").trim().replace(/^v/i, "").split("+")[0];
  const dashIdx = clean.indexOf("-");
  const core = dashIdx >= 0 ? clean.slice(0, dashIdx) : clean;
  const pre = dashIdx >= 0 ? clean.slice(dashIdx + 1) : "";
  const nums = core.split(".").map((n) => Number.parseInt(n, 10));
  if (nums.length === 0 || nums.some((n) => !Number.isFinite(n))) return null;
  return {
    major: nums[0] ?? 0,
    minor: nums[1] ?? 0,
    patch: nums[2] ?? 0,
    pre: pre ? pre.split(".") : [],
  };
}

export function compareSemver(a, b) {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  if (!pa || !pb) {
    return String(a || "").localeCompare(String(b || ""));
  }
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
  if (pa.pre.length === 0) return 1;
  if (pb.pre.length === 0) return -1;
  const len = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < len; i += 1) {
    const x = pa.pre[i];
    const y = pb.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x) ? Number(x) : null;
    const ny = /^\d+$/.test(y) ? Number(y) : null;
    if (nx !== null && ny !== null) {
      if (nx !== ny) return nx - ny;
    } else if (nx !== null) {
      return -1;
    } else if (ny !== null) {
      return 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

export function buildPlannedSteps({ scope = "all", extraHomes = [], vanillaPiHome = null } = {}) {
  const mode =
    scope === "gentle-shell" || scope === "engram" || scope === "thiscloud-mod" || scope === "extensions"
      ? scope
      : "all";
  if (mode === "thiscloud-mod") {
    return [
      { id: "mod-git-sync", label: "Thiscloud Mod: verificar y sincronizar repositorio", component: "thiscloud-mod" },
      { id: "mod-install", label: "Thiscloud Mod: instalar layout, temas, mods y extensiones", component: "thiscloud-mod" },
      { id: "mod-herdr-check", label: "Herdr: verificar carga limpia de mods", component: "herdr" },
      { id: "finalize-versions", label: "Limpiar caché jiti y verificar versión del mod", component: "thiscloud-mod" },
    ].map((s) => ({
      ...s,
      status: "pending",
      startedAt: null,
      endedAt: null,
      durationMs: null,
      exitCode: null,
      summary: null,
      errorSnippet: null,
    }));
  }
  if (mode === "extensions") {
    const steps = [
      { id: "home-default-extensions", label: "Home principal: actualizar extensiones Pi", component: "extensions" },
    ];
    const safeHomes = Array.isArray(extraHomes)
      ? extraHomes.filter((h) => isAbsoluteCrossPlatformPath(h))
      : [];
    safeHomes.forEach((homePath, idx) => {
      const label = friendlyHomeLabel(homePath);
      steps.push({
        id: `home-extra-${idx}`,
        label: `Home ${label}: actualizar extensiones Pi`,
        component: "extensions",
        homePath,
        homeLabel: label,
      });
    });
    if (isAbsoluteCrossPlatformPath(vanillaPiHome)) {
      steps.push({
        id: "home-pi-extensions",
        label: "Home pi: actualizar extensiones Pi",
        component: "extensions",
        homePath: vanillaPiHome.trim(),
        homeLabel: "pi",
      });
    }
    steps.push({
      id: "finalize-versions",
      label: "Limpiar caché jiti y verificar extensiones",
      component: "extensions",
    });
    return steps.map((s) => ({
      ...s,
      status: "pending",
      startedAt: null,
      endedAt: null,
      durationMs: null,
      exitCode: null,
      summary: null,
      errorSnippet: null,
    }));
  }
  const includeEngram = mode === "all" || mode === "engram";
  const includeShell = mode === "all" || mode === "gentle-shell";
  const steps = [];

  if (includeEngram) {
    steps.push(
      { id: "engram-backup", label: "Engram: backup SQLite y verificación", component: "engram" },
      { id: "engram-build", label: "Engram: compilar e instalar rama main", component: "engram" },
      { id: "engram-restart", label: "Engram: reiniciar servicio y verificar salud", component: "engram" },
    );
  }

  if (includeShell) {
    steps.push(
      { id: "gentle-shell-upgrade", label: "Gentle Shell + Gentle AI (main)", component: "gentle-shell" },
      { id: "gentle-shell-update", label: "Gentle Shell / Pi: update", component: "pi" },
      { id: "home-default-setup", label: "Home principal: setup y extensiones", component: "extensions" },
    );
    const safeHomes = Array.isArray(extraHomes)
      ? extraHomes.filter((h) => isAbsoluteCrossPlatformPath(h))
      : [];
    safeHomes.forEach((homePath, idx) => {
      const label = friendlyHomeLabel(homePath);
      steps.push({
        id: `home-extra-${idx}`,
        label: `Home ${label}: setup y extensiones`,
        component: "extensions",
        homePath,
        homeLabel: label,
      });
    });
    steps.push(
      { id: "gentle-ai-sync", label: "Gentle AI: sincronizar agentes y reglas", component: "gentle-ai" },
      { id: "finalize-versions", label: "Limpiar caché jiti y verificar versiones", component: "pi" },
    );
  } else {
    steps.push({ id: "finalize-versions", label: "Verificar versiones finales", component: "engram" });
  }

  return steps.map((s) => ({
    ...s,
    status: "pending",
    startedAt: null,
    endedAt: null,
    durationMs: null,
    exitCode: null,
    summary: null,
    errorSnippet: null,
  }));
}

function isAbsoluteCrossPlatformPath(p) {
  if (typeof p !== "string") return false;
  const t = p.trim();
  return t.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(t) || /^\\\\[^\\]+\\[^\\]+/.test(t);
}

function friendlyHomeLabel(dirPath) {
  const norm = String(dirPath || "").replace(/[\\/]+$/, "");
  if (norm.includes(".gentle-shell-work")) return "work";
  const parts = norm.split(/[\\/]/).filter(Boolean);
  const last = parts[parts.length - 1] || "extra";
  if (last === "agent" && parts.length >= 2) return parts[parts.length - 2].replace(/^\./, "");
  return last;
}

const WINDOWS_RENAME_RETRY_DELAYS_MS = [40, 120, 250, 500, 1000];
const WINDOWS_LOCK_ERR_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);

function defaultSleepSync(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.round(ms));
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      // Fallback when SharedArrayBuffer is unavailable.
    }
  }
}

export function renameWithWindowsRetrySync(
  from,
  to,
  {
    platform = process.platform,
    fsImpl = fs,
    sleepSync = defaultSleepSync,
    delays = WINDOWS_RENAME_RETRY_DELAYS_MS,
  } = {},
) {
  if (platform !== "win32") {
    fsImpl.renameSync(from, to);
    return;
  }
  let lastErr = null;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    try {
      fsImpl.renameSync(from, to);
      return;
    } catch (err) {
      lastErr = err;
      if (!WINDOWS_LOCK_ERR_CODES.has(err?.code) || attempt === delays.length) {
        throw err;
      }
      sleepSync(delays[attempt]);
    }
  }
  if (lastErr) throw lastErr;
}

export function replaceBinarySafely(
  srcBin,
  targetBin,
  {
    platform = process.platform,
    fsImpl = fs,
    sleepSync = defaultSleepSync,
  } = {},
) {
  const stagedTarget = `${targetBin}.new`;
  fsImpl.copyFileSync(srcBin, stagedTarget);
  if (platform !== "win32") {
    try {
      fsImpl.chmodSync(stagedTarget, 0o755);
    } catch {
      // Best-effort permissions.
    }
    fsImpl.renameSync(stagedTarget, targetBin);
    return;
  }

  try {
    renameWithWindowsRetrySync(stagedTarget, targetBin, { platform, fsImpl, sleepSync, delays: [40, 120] });
    return;
  } catch (err) {
    if (!WINDOWS_LOCK_ERR_CODES.has(err?.code)) throw err;
  }

  // On Windows NTFS, a running .exe cannot be overwritten in-place, but it CAN be renamed
  // out of the way to `.old` (or a unique `.old.<pid>.<ts>` if a previous MCP session still holds `.old`)
  // so active MCP/client sessions keep running while new launches get the updated binary.
  let oldTarget = `${targetBin}.old`;
  try {
    if (fsImpl.existsSync(oldTarget)) {
      fsImpl.rmSync(oldTarget, { force: true });
    }
  } catch {
    // Previous `.old` is still locked by an active process; pick a unique sibling name.
  }
  if (fsImpl.existsSync(oldTarget)) {
    oldTarget = `${targetBin}.old.${process.pid}.${Date.now()}`;
  }
  let movedOriginal = false;
  if (fsImpl.existsSync(targetBin)) {
    renameWithWindowsRetrySync(targetBin, oldTarget, { platform, fsImpl, sleepSync });
    movedOriginal = true;
  }
  try {
    renameWithWindowsRetrySync(stagedTarget, targetBin, { platform, fsImpl, sleepSync });
  } catch (err) {
    if (movedOriginal) {
      try {
        renameWithWindowsRetrySync(oldTarget, targetBin, { platform, fsImpl, sleepSync });
      } catch {
        // Best-effort rollback.
      }
    }
    try {
      fsImpl.rmSync(stagedTarget, { force: true });
    } catch {
      // ignore
    }
    throw err;
  }
  try {
    fsImpl.rmSync(oldTarget, { force: true });
  } catch {
    // Harmless on Windows while an older MCP process still holds the image open.
  }
}

export function parseLatestSemverTagFromLsRemote(stdout) {
  if (typeof stdout !== "string" || !stdout.trim()) return null;
  const stableTags = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const m = /\brefs\/tags\/v(\d+\.\d+\.\d+)$/.exec(rawLine.trim());
    if (m) stableTags.push(m[1]);
  }
  if (stableTags.length === 0) return null;
  stableTags.sort((a, b) => compareSemver(b, a));
  return stableTags[0];
}

export function parseHcSessionsForSafeReload(stdout) {
  const eligible = [];
  const skippedWorking = [];
  if (typeof stdout !== "string" || !stdout.trim()) {
    return { eligible, skippedWorking };
  }
  try {
    const parsed = JSON.parse(stdout);
    const terminals = Array.isArray(parsed?.terminals) ? parsed.terminals : [];
    for (const term of terminals) {
      if (!term || typeof term !== "object") continue;
      const address = typeof term.address === "string" ? term.address.trim() : "";
      const agent = typeof term.agent === "string" ? term.agent.trim().toLowerCase() : "";
      const state = typeof term.state === "string" ? term.state.trim().toLowerCase() : "live";
      const status = typeof term.status === "string" ? term.status.trim().toLowerCase() : "";
      if (!address || state === "finished") continue;
      if (agent !== "gentle-shell" && agent !== "pi") continue;
      const item = { address, agent, status: status || "unknown", where: typeof term.where === "string" ? term.where : "" };
      if (status === "idle" || status === "done") {
        eligible.push(item);
      } else {
        skippedWorking.push(item);
      }
    }
  } catch {
    // Ignore malformed hc output cleanly.
  }
  return { eligible, skippedWorking };
}

function matchesExpectedSha(actualSha, expectedSha) {
  const normExpected = typeof expectedSha === "string" ? expectedSha.trim().toLowerCase() : "";
  if (!HEX_SHA_RE.test(normExpected)) return true;
  const normActual = typeof actualSha === "string" ? actualSha.trim().toLowerCase() : "";
  if (!HEX_SHA_RE.test(normActual)) return false;
  const len = Math.min(normActual.length, normExpected.length);
  return normActual.slice(0, len) === normExpected.slice(0, len);
}

function readChannelCommits(homeDir) {
  try {
    const channelPath = path.join(homeDir, ".pi", "gentle-ai", "channel.json");
    if (!fs.existsSync(channelPath)) return { shellCommit: null, gentleAiCommit: null };
    const parsed = JSON.parse(fs.readFileSync(channelPath, "utf8"));
    return {
      shellCommit: typeof parsed?.shellCommit === "string" && HEX_SHA_RE.test(parsed.shellCommit.trim())
        ? parsed.shellCommit.trim().toLowerCase()
        : null,
      gentleAiCommit: typeof parsed?.gentleAiCommit === "string" && HEX_SHA_RE.test(parsed.gentleAiCommit.trim())
        ? parsed.gentleAiCommit.trim().toLowerCase()
        : null,
    };
  } catch {
    return { shellCommit: null, gentleAiCommit: null };
  }
}

export async function backupAndVerifySqliteDb(
  dbPath,
  backupDb,
  {
    execCmd,
    onOutput,
    sqliteModuleLoader = () => import("node:sqlite"),
    env = process.env,
    platform = process.platform,
    fsImpl = fs,
    resolveBinary = null,
  } = {},
) {
  const escapedBackup = String(backupDb).replace(/'/g, "''");
  const sqliteBin = typeof resolveBinary === "function"
    ? await resolveBinary("sqlite3")
    : resolveExecutableInEnvPath("sqlite3", env, platform, fsImpl);
  if (sqliteBin) {
    const bkCmd = await execCmd("sqlite3", [dbPath, `.backup '${escapedBackup}'`], { onOutput });
    if (bkCmd.code !== 0) {
      return {
        ok: false,
        exitCode: bkCmd.code,
        summary: "Falló el backup SQLite de Engram",
        errorSnippet: extractErrorSnippet(bkCmd.stderr, bkCmd.stdout),
      };
    }
    const chkCmd = await execCmd("sqlite3", [backupDb, "PRAGMA integrity_check;"], { onOutput });
    const firstLine = (chkCmd.stdout || "").trim().split(/\r?\n/)[0]?.trim();
    if (chkCmd.code !== 0 || firstLine !== "ok") {
      return {
        ok: false,
        exitCode: chkCmd.code || 1,
        summary: "Integridad SQLite inválida",
        errorSnippet: `PRAGMA integrity_check devolvió: ${firstLine || "vacío"}`,
      };
    }
    onOutput?.(`Backup SQLite OK: ${backupDb}\n`);
    return { ok: true, method: "sqlite3", summary: "Backup SQLite verificado (ok)" };
  }

  // Cross-platform zero-dependency fallback (especially Windows): Node 22+ built-in `node:sqlite`.
  let sqliteMod;
  try {
    sqliteMod = await sqliteModuleLoader();
  } catch (err) {
    return {
      ok: false,
      exitCode: 1,
      summary: "sqlite3 no disponible y node:sqlite falló",
      errorSnippet: `No se encontró sqlite3 en PATH y node:sqlite no está disponible: ${scrubLogLine(err?.message ?? String(err))}`,
    };
  }
  const DatabaseSync = sqliteMod?.DatabaseSync;
  if (typeof DatabaseSync !== "function") {
    return {
      ok: false,
      exitCode: 1,
      summary: "sqlite3 no encontrado para respaldar engram.db",
      errorSnippet: "No se encontró sqlite3 en PATH ni DatabaseSync en node:sqlite (requiere Node 22+).",
    };
  }

  let srcDb = null;
  let verifyDb = null;
  try {
    if (fs.existsSync(backupDb)) {
      fs.rmSync(backupDb, { force: true });
    }
    // Try readOnly first with a 5s busy timeout; fall back to read-write if SQLite requires WAL recovery
    // (VACUUM INTO never mutates the source database).
    try {
      srcDb = new DatabaseSync(dbPath, { readOnly: true, timeout: 5000 });
    } catch {
      srcDb = new DatabaseSync(dbPath, { timeout: 5000 });
    }
    try {
      srcDb.exec("PRAGMA busy_timeout = 5000;");
    } catch {
      // Best-effort busy timeout.
    }
    srcDb.exec(`VACUUM INTO '${escapedBackup}';`);
    srcDb.close();
    srcDb = null;

    verifyDb = new DatabaseSync(backupDb, { readOnly: true, timeout: 5000 });
    const row = verifyDb.prepare("PRAGMA integrity_check;").get();
    verifyDb.close();
    verifyDb = null;
    const integrity = String(row?.integrity_check ?? Object.values(row || {})[0] ?? "").trim().toLowerCase();
    if (integrity !== "ok") {
      return {
        ok: false,
        exitCode: 1,
        summary: "Integridad SQLite inválida (node:sqlite)",
        errorSnippet: `PRAGMA integrity_check devolvió: ${integrity || "vacío"}`,
      };
    }
    onOutput?.(`Backup SQLite OK (node:sqlite): ${backupDb}\n`);
    return { ok: true, method: "node:sqlite", summary: "Backup SQLite verificado via node:sqlite (ok)" };
  } catch (err) {
    try { srcDb?.close(); } catch { /* ignore */ }
    try { verifyDb?.close(); } catch { /* ignore */ }
    return {
      ok: false,
      exitCode: 1,
      summary: "Falló el backup SQLite de Engram (node:sqlite)",
      errorSnippet: scrubLogLine(err instanceof Error ? err.message : String(err)).slice(0, MAX_ERROR_SNIPPET_CHARS),
    };
  }
}

function writeAtomicJson(filePath, payload, platform = process.platform) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
  if (platform !== "win32") {
    try {
      fs.chmodSync(tmp, 0o600);
    } catch {
      // Best-effort permissions hardening.
    }
  }
  renameWithWindowsRetrySync(tmp, filePath, { platform });
}

function getEnvCI(env, keyName) {
  if (!env || typeof env !== "object") return undefined;
  if (Object.prototype.hasOwnProperty.call(env, keyName)) return env[keyName];
  const lower = String(keyName).toLowerCase();
  for (const k of Object.keys(env)) {
    if (k.toLowerCase() === lower) return env[k];
  }
  return undefined;
}

function resolveWindowsExecutable(binName, env) {
  const name = String(binName ?? "").trim();
  if (!name) return null;
  if (fs.existsSync(name)) return name;
  const pathVal = getEnvCI(env, "PATH") || getEnvCI(process.env, "PATH") || "";
  const dirs = String(pathVal).split(path.delimiter).filter(Boolean);
  const pathext = String(getEnvCI(env, "PATHEXT") || getEnvCI(process.env, "PATHEXT") || ".EXE;.CMD;.BAT;.COM")
    .split(";")
    .filter(Boolean);
  const hasExt = path.extname(name).length > 0;
  const exts = hasExt ? [""] : pathext;
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${name}${ext}`);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        // continue
      }
    }
  }
  return null;
}

function quoteWindowsCmdToken(arg) {
  const clean = String(arg ?? "").replace(/[\r\n\0]/g, "");
  // Double any trailing backslashes so MSVC/Node CommandLineToArgvW does not interpret `\"` as an escaped quote,
  // escape embedded quotes as `""`, and split `%` outside quotes as `"^%"` so cmd.exe /c cannot expand `%VAR%`.
  const escaped = clean
    .replace(/"/g, '""')
    .replace(/(\\+)$/, "$1$1")
    .replace(/%/g, '"^%"');
  return `"${escaped}"`;
}

export function prepareCrossPlatformSpawn(
  cmd,
  args = [],
  { env = process.env, platform = process.platform, fsImpl = fs } = {},
) {
  const safeArgs = Array.isArray(args) ? args : [];
  if (platform !== "win32") {
    return { cmd, args: safeArgs, windowsVerbatimArguments: false };
  }
  const resolved = resolveExecutableInEnvPath(cmd, env, "win32", fsImpl);
  if (resolved && /\.(cmd|bat)$/i.test(resolved)) {
    const comSpec = getEnvCI(env, "ComSpec") || getEnvCI(process.env, "ComSpec") || "cmd.exe";
    const cmdLine = [resolved, ...safeArgs].map(quoteWindowsCmdToken).join(" ");
    return {
      cmd: comSpec,
      args: ["/d", "/s", "/c", `"${cmdLine}"`],
      windowsVerbatimArguments: true,
    };
  }
  return {
    cmd: resolved || cmd,
    args: safeArgs,
    windowsVerbatimArguments: false,
  };
}

export function execCommandSync(cmd, args = [], opts = {}) {
  const platform = opts.platform || process.platform;
  const fsImpl = opts.fsImpl || fs;
  const homeDir = opts.homeDir || os.homedir();
  const baseEnv = opts.env ? { ...process.env, ...opts.env } : process.env;
  const effectiveEnv = opts.skipEnvEnrich ? baseEnv : buildUpdaterEnv(baseEnv, homeDir, fsImpl, platform);
  const prepared = prepareCrossPlatformSpawn(cmd, args, { env: effectiveEnv, platform, fsImpl });
  const execOpts = {
    ...opts,
    env: effectiveEnv,
    windowsHide: true,
    ...(prepared.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
  };
  delete execOpts.platform;
  delete execOpts.fsImpl;
  delete execOpts.homeDir;
  delete execOpts.skipEnvEnrich;
  return execFileSync(prepared.cmd, prepared.args, execOpts);
}

function defaultSpawnCommand(cmd, args, { cwd, env, onOutput, timeoutMs = 0 } = {}) {
  return new Promise((resolve) => {
    const effectiveEnv = env || process.env;
    if (process.platform === "win32" && cmd === "which" && Array.isArray(args) && args.length > 0) {
      const resolved = resolveWindowsExecutable(args[0], effectiveEnv);
      resolve(resolved ? { code: 0, stdout: `${resolved}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "" });
      return;
    }
    const prepared = prepareCrossPlatformSpawn(cmd, args, { env: effectiveEnv, platform: process.platform });
    const spawnCmd = prepared.cmd;
    const spawnArgs = prepared.args;
    const windowsVerbatimArguments = prepared.windowsVerbatimArguments;
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timer = null;
    let child;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      resolve(res);
    };
    try {
      child = spawn(spawnCmd, spawnArgs, {
        cwd: cwd || undefined,
        env: effectiveEnv,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        ...(windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      finish({ code: 127, stdout: "", stderr: msg });
      return;
    }

    if (typeof timeoutMs === "number" && timeoutMs > 0) {
      timer = setTimeout(() => {
        try {
          child.kill("SIGTERM");
        } catch {
          // ignore
        }
        finish({ code: 124, stdout, stderr: stderr || `timeout after ${timeoutMs}ms` });
      }, timeoutMs);
      timer.unref?.();
    }

    child.stdout?.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stdout += text;
      onOutput?.(text);
    });
    child.stderr?.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stderr += text;
      onOutput?.(text);
    });
    child.on("error", (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      stderr += (stderr ? "\n" : "") + msg;
      onOutput?.(msg + "\n");
      finish({ code: 127, stdout, stderr });
    });
    child.on("close", (code) => {
      finish({ code: typeof code === "number" ? code : 1, stdout, stderr });
    });
  });
}

function extractErrorSnippet(stderr, stdout) {
  const combined = [stderr, stdout]
    .filter((s) => typeof s === "string" && s.trim())
    .join("\n")
    .split(/\r?\n/)
    .map(scrubLogLine)
    .filter((l) => l.trim());
  if (combined.length === 0) return "El comando finalizó con error sin detalle en salida.";
  const errorLines = combined.filter((l) => /(error|fatal|failed|enoent|econn|denied|cannot|exception)/i.test(l));
  const picked = (errorLines.length > 0 ? errorLines : combined).slice(-3).join(" | ");
  return picked.length > MAX_ERROR_SNIPPET_CHARS
    ? `${picked.slice(0, MAX_ERROR_SNIPPET_CHARS - 1)}…`
    : picked;
}

function compareVersionNamesDesc(a, b) {
  const pa = String(a).replace(/^v/i, "").split(/[^0-9]+/).map((n) => Number.parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/i, "").split(/[^0-9]+/).map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pb[i] || 0) - (pa[i] || 0);
    if (diff !== 0) return diff;
  }
  return String(b).localeCompare(String(a));
}

function scanGentleAiDir(aiRoot, binNames, fsImpl, pathMod = path) {
  if (!aiRoot) return null;
  let entries;
  try {
    entries = fsImpl.readdirSync(aiRoot, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort(compareVersionNamesDesc);
  } catch {
    return null;
  }
  for (const ver of entries.slice(0, 8)) {
    for (const name of binNames) {
      const candidate = pathMod.join(aiRoot, ver, name);
      try {
        if (fsImpl.statSync(candidate).isFile()) return candidate;
      } catch {
        // Keep scanning.
      }
    }
  }
  return null;
}

/**
 * Discovers `gentle-ai` bundled inside `gentle-shell` (`gentle-pi/.gentle-ai/v<ver>/gentle-ai(.exe)`)
 * across Windows versioned bundles, npm/pnpm/user global installs, and the active `gentle-shell` realpath.
 */
export function resolveBundledGentleAiBinary(
  homeDir = os.homedir(),
  env = process.env,
  platform = process.platform,
  fsImpl = fs,
) {
  const isWin = platform === "win32";
  const pathMod = isWin ? path.win32 : path;
  const binNames = isWin ? ["gentle-ai.exe", "gentle-ai"] : ["gentle-ai"];
  const aiRoots = [];
  const seen = new Set();
  const pushAiRoot = (dir) => {
    if (!dir) return;
    const key = isWin ? dir.toLowerCase() : dir;
    if (seen.has(key)) return;
    seen.add(key);
    aiRoots.push(dir);
  };

  // 1. Follow active `gentle-shell` binary symlink/realpath -> `<pkgRoot>/.gentle-ai`
  try {
    const shellBin = resolveExecutableInEnvPath("gentle-shell", env, platform, fsImpl);
    if (shellBin) {
      let cur = shellBin;
      try {
        cur = fsImpl.realpathSync(shellBin);
      } catch {
        // Keep original path.
      }
      for (let depth = 0; depth < 4; depth += 1) {
        const parent = pathMod.dirname(cur);
        if (!parent || parent === cur) break;
        pushAiRoot(pathMod.join(parent, ".gentle-ai"));
        pushAiRoot(pathMod.join(parent, "node_modules", "gentle-pi", ".gentle-ai"));
        cur = parent;
      }
    }
  } catch {
    // Ignore probe errors.
  }

  // 2. Scan Windows/Linux/macOS versioned bundle directories
  const localAppData = (isWin ? getEnvCI(env, "LOCALAPPDATA") : null)
    || (homeDir ? pathMod.join(homeDir, "AppData", "Local") : "");
  const appData = (isWin ? getEnvCI(env, "APPDATA") : null)
    || (homeDir ? pathMod.join(homeDir, "AppData", "Roaming") : "");
  const versionBases = [];
  if (isWin && localAppData) versionBases.push(pathMod.join(localAppData, "gentle-shell", "versions"));
  if (homeDir) versionBases.push(pathMod.join(homeDir, ".gentle-shell-bundle", "versions"));
  for (const base of versionBases) {
    let vers;
    try {
      vers = fsImpl.readdirSync(base, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort(compareVersionNamesDesc);
    } catch {
      continue;
    }
    for (const v of vers.slice(0, 8)) {
      pushAiRoot(pathMod.join(base, v, "node_modules", "gentle-pi", ".gentle-ai"));
    }
  }

  // 3. Common global/user `node_modules/gentle-pi/.gentle-ai` locations
  if (homeDir) {
    pushAiRoot(pathMod.join(homeDir, ".local", "lib", "node_modules", "gentle-pi", ".gentle-ai"));
    pushAiRoot(pathMod.join(homeDir, ".npm-global", "lib", "node_modules", "gentle-pi", ".gentle-ai"));
    if (isWin && appData) {
      pushAiRoot(pathMod.join(appData, "npm", "node_modules", "gentle-pi", ".gentle-ai"));
    }
  }
  if (!isWin && Object.keys(env || {}).length > 0) {
    pushAiRoot("/usr/local/lib/node_modules/gentle-pi/.gentle-ai");
    pushAiRoot("/opt/homebrew/lib/node_modules/gentle-pi/.gentle-ai");
  }

  for (const root of aiRoots) {
    const hit = scanGentleAiDir(root, binNames, fsImpl, pathMod);
    if (hit) return hit;
  }
  return null;
}

export function resolveGentleAiBinaryWithSource(
  homeDir = os.homedir(),
  env = process.env,
  platform = process.platform,
  fsImpl = fs,
) {
  const isWin = platform === "win32";
  const pathMod = isWin ? path.win32 : path;
  const binNames = isWin ? ["gentle-ai.exe", "gentle-ai"] : ["gentle-ai"];
  try {
    const channelPath = pathMod.join(homeDir, ".pi", "gentle-ai", "channel.json");
    if (fsImpl.existsSync(channelPath)) {
      const ch = JSON.parse(fsImpl.readFileSync(channelPath, "utf8"));
      const commit = typeof ch?.gentleAiCommit === "string" ? ch.gentleAiCommit.trim().toLowerCase() : "";
      if (/^[0-9a-f]{40}$/.test(commit)) {
        for (const name of binNames) {
          const candidate = pathMod.join(homeDir, ".pi", "gentle-ai", "main", "gentle-ai", commit, name);
          if (fsImpl.existsSync(candidate)) {
            return { path: candidate, source: "channel" };
          }
        }
      }
    }
  } catch {
    // Fall through to bundled and PATH lookups.
  }

  const bundled = resolveBundledGentleAiBinary(homeDir, env, platform, fsImpl);
  if (bundled) {
    return { path: bundled, source: "bundled" };
  }

  const fromPath = resolveExecutableInEnvPath("gentle-ai", env, platform, fsImpl);
  if (fromPath) {
    return { path: fromPath, source: "path" };
  }

  return { path: null, source: "missing" };
}

export function resolveActiveGentleAiBinary(
  homeDir = os.homedir(),
  env = null,
  platform = process.platform,
  fsImpl = fs,
) {
  const effectiveEnv = env || {};
  const resolved = resolveGentleAiBinaryWithSource(homeDir, effectiveEnv, platform, fsImpl);
  return resolved.path || "gentle-ai";
}

function resolveBundledEngramBinary(homeDir = os.homedir(), env = process.env, platform = process.platform, fsImpl = fs) {
  const isWin = platform === "win32";
  const pathMod = isWin ? path.win32 : path;
  const binName = isWin ? "engram.exe" : "engram";
  const localAppData = (isWin ? getEnvCI(env, "LOCALAPPDATA") : null)
    || (homeDir ? pathMod.join(homeDir, "AppData", "Local") : "");
  const runtimeDirs = [];
  if (homeDir) {
    runtimeDirs.push(pathMod.join(homeDir, ".gentle-shell", "runtime"));
    runtimeDirs.push(pathMod.join(homeDir, ".gentle-shell-bundle", "runtime"));
  }
  if (isWin && localAppData) {
    runtimeDirs.push(pathMod.join(localAppData, "gentle-shell", "runtime"));
  }
  for (const rDir of runtimeDirs) {
    let entries;
    try {
      entries = fsImpl.readdirSync(rDir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name.startsWith("engram-"))
        .map((e) => e.name)
        .sort(compareVersionNamesDesc);
    } catch {
      continue;
    }
    for (const sub of entries.slice(0, 6)) {
      const candidate = pathMod.join(rDir, sub, binName);
      try {
        if (fsImpl.statSync(candidate).isFile()) return candidate;
      } catch {
        // Keep scanning.
      }
    }
  }
  return null;
}

export async function probeLocalStackVersions({
  homeDir = os.homedir(),
  env = process.env,
  platform = process.platform,
  execCmd = null,
  fsImpl = fs,
} = {}) {
  const updaterEnv = buildUpdaterEnv(env, homeDir, fsImpl, platform);
  const runCmd = typeof execCmd === "function"
    ? execCmd
    : (cmd, args, opts = {}) => defaultSpawnCommand(cmd, args, { ...opts, env: updaterEnv, timeoutMs: opts.timeoutMs ?? 6000 });

  const shellBin = resolveExecutableInEnvPath("gentle-shell", updaterEnv, platform, fsImpl);
  const aiResolved = resolveGentleAiBinaryWithSource(homeDir, updaterEnv, platform, fsImpl);
  const engramPathBin = resolveExecutableInEnvPath("engram", updaterEnv, platform, fsImpl);
  const engramBundledBin = !engramPathBin ? resolveBundledEngramBinary(homeDir, updaterEnv, platform, fsImpl) : null;
  const engramBin = engramPathBin || engramBundledBin;
  const engramSource = engramPathBin ? "path" : (engramBundledBin ? "bundled" : "missing");

  const [shellRes, aiRes, engramRes] = await Promise.all([
    runCmd(shellBin || "gentle-shell", ["--version", "--json"], { timeoutMs: 6000 }).catch(() => ({ code: 1, stdout: "", stderr: "" })),
    aiResolved.path
      ? runCmd(aiResolved.path, ["--version"], { timeoutMs: 5000 }).catch(() => ({ code: 1, stdout: "", stderr: "" }))
      : Promise.resolve({ code: 1, stdout: "", stderr: "" }),
    engramBin
      ? runCmd(engramBin, ["--version"], { timeoutMs: 5000 }).catch(() => ({ code: 1, stdout: "", stderr: "" }))
      : Promise.resolve({ code: 1, stdout: "", stderr: "" }),
  ]);

  let gentleShell = null;
  let pi = null;
  if (shellRes?.code === 0 && shellRes.stdout) {
    for (const line of shellRes.stdout.trim().split(/\r?\n/).reverse()) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("{")) continue;
      try {
        const parsed = JSON.parse(trimmed);
        gentleShell = typeof parsed.gentleShell === "string" ? parsed.gentleShell.trim() : null;
        pi = typeof parsed.pi === "string" ? parsed.pi.trim() : null;
        break;
      } catch {
        // Keep scanning lines.
      }
    }
  }

  let gentleAi = null;
  if (aiRes?.code === 0 && aiRes.stdout) {
    gentleAi = aiRes.stdout.trim().split(/\r?\n/)[0].replace(/^gentle-ai\s+v?/i, "").trim() || null;
  }

  let engram = null;
  if (engramRes?.code === 0 && engramRes.stdout) {
    engram = engramRes.stdout.trim().split(/\r?\n/)[0].replace(/^engram\s+v?/i, "").trim() || null;
  }

  let channel = "main";
  let shellCommit = extractCommitShaFromVersion(gentleShell);
  let gentleAiCommit = extractCommitShaFromVersion(gentleAi);
  try {
    const channelPath = path.join(homeDir, ".pi", "gentle-ai", "channel.json");
    if (fsImpl.existsSync(channelPath)) {
      const ch = JSON.parse(fsImpl.readFileSync(channelPath, "utf8"));
      if (ch?.channel === "release") channel = "release";
      if (typeof ch?.shellCommit === "string" && HEX_SHA_RE.test(ch.shellCommit.trim())) {
        shellCommit = ch.shellCommit.trim().toLowerCase();
      }
      if (typeof ch?.gentleAiCommit === "string" && HEX_SHA_RE.test(ch.gentleAiCommit.trim())) {
        gentleAiCommit = ch.gentleAiCommit.trim().toLowerCase();
      }
    }
  } catch {
    // Ignore malformed channel.json.
  }

  return {
    schema: "thiscloud.stack-probe/v1",
    channel,
    gentleShell,
    pi,
    gentleAi,
    engram,
    shellCommit,
    gentleAiCommit,
    engramCommit: extractCommitShaFromVersion(engram),
    launcherPath: shellBin || null,
    sources: {
      gentleShell: shellBin ? "path" : (gentleShell ? "path" : "missing"),
      gentleAi: aiResolved.source,
      engram: engramSource,
    },
    probedAt: Date.now(),
  };
}

async function probeInstalledVersions(execCmd, homeDir) {
  const gentleAiBin = resolveActiveGentleAiBinary(homeDir);
  const [shellRes, aiRes, engramRes] = await Promise.all([
    execCmd("gentle-shell", ["--version", "--json"]),
    execCmd(gentleAiBin, ["--version"]),
    execCmd("engram", ["--version"]),
  ]);

  let gentleShell = null;
  let pi = null;
  if (shellRes.code === 0 && shellRes.stdout) {
    for (const line of shellRes.stdout.trim().split(/\r?\n/).reverse()) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("{")) continue;
      try {
        const parsed = JSON.parse(trimmed);
        gentleShell = typeof parsed.gentleShell === "string" ? parsed.gentleShell.trim() : null;
        pi = typeof parsed.pi === "string" ? parsed.pi.trim() : null;
        break;
      } catch {
        // Keep scanning.
      }
    }
  }

  let gentleAi = null;
  if (aiRes.code === 0 && aiRes.stdout) {
    gentleAi = aiRes.stdout.trim().split(/\r?\n/)[0].replace(/^gentle-ai\s+v?/i, "").trim() || null;
  }

  let engram = null;
  if (engramRes.code === 0 && engramRes.stdout) {
    engram = engramRes.stdout.trim().split(/\r?\n/)[0].replace(/^engram\s+v?/i, "").trim() || null;
  }

  let shellCommit = extractCommitShaFromVersion(gentleShell);
  let gentleAiCommit = extractCommitShaFromVersion(gentleAi);
  try {
    const channelPath = path.join(homeDir, ".pi", "gentle-ai", "channel.json");
    if (fs.existsSync(channelPath)) {
      const ch = JSON.parse(fs.readFileSync(channelPath, "utf8"));
      if (typeof ch?.shellCommit === "string" && HEX_SHA_RE.test(ch.shellCommit.trim())) {
        shellCommit = ch.shellCommit.trim().toLowerCase();
      }
      if (typeof ch?.gentleAiCommit === "string" && HEX_SHA_RE.test(ch.gentleAiCommit.trim())) {
        gentleAiCommit = ch.gentleAiCommit.trim().toLowerCase();
      }
    }
  } catch {
    // Ignore malformed channel.json.
  }

  return {
    gentleShell,
    pi,
    gentleAi,
    engram,
    shellCommit,
    gentleAiCommit,
    engramCommit: extractCommitShaFromVersion(engram),
  };
}

async function fetchCompareNotes(execCmd, repo, fromSha, toSha) {
  if (!repo || !toSha || !HEX_SHA_RE.test(toSha)) return null;
  const hasFrom = Boolean(fromSha && HEX_SHA_RE.test(fromSha));
  const same = hasFrom && fromSha.toLowerCase().slice(0, Math.min(fromSha.length, toSha.length)) === toSha.toLowerCase().slice(0, Math.min(fromSha.length, toSha.length));
  if (same) return null;

  const endpoint = hasFrom
    ? `repos/${repo}/compare/${encodeURIComponent(fromSha)}...${encodeURIComponent(toSha)}`
    : `repos/${repo}/commits?sha=${encodeURIComponent(toSha)}&per_page=8`;
  const url = `https://api.github.com/${endpoint}`;

  // Prefer authenticated `gh api` (5.000 req/h) when available; fall back cleanly to `curl`.
  let res = await execCmd("gh", [
    "api",
    "-H",
    "Accept: application/vnd.github+json",
    endpoint,
  ]);
  if (res.code !== 0 || !res.stdout || !res.stdout.trim().startsWith("{") && !res.stdout.trim().startsWith("[")) {
    res = await execCmd("curl", [
      "-fsSL",
      "-m",
      "8",
      "-H",
      "Accept: application/vnd.github+json",
      "-H",
      "User-Agent: thiscloud-mod-herdr",
      url,
    ]);
  }
  if (res.code !== 0 || !res.stdout) return null;
  try {
    const parsed = JSON.parse(res.stdout);
    const rawCommits = Array.isArray(parsed?.commits) ? parsed.commits : Array.isArray(parsed) ? parsed : [];
    const commits = rawCommits
      .slice(-12)
      .reverse()
      .map((c) => {
        const dateRaw = typeof c?.commit?.author?.date === "string" ? c.commit.author.date : null;
        return {
          sha: typeof c?.sha === "string" ? c.sha.slice(0, 7) : "",
          subject: typeof c?.commit?.message === "string" ? c.commit.message.split(/\r?\n/, 1)[0].trim().slice(0, 140) : "",
          date: dateRaw ? dateRaw.slice(0, 10) : null,
        };
      })
      .filter((c) => c.sha && c.subject);
    if (commits.length === 0) return null;
    return {
      repo,
      fromSha: hasFrom ? fromSha.slice(0, 12) : null,
      toSha: toSha.slice(0, 12),
      aheadBy: typeof parsed?.ahead_by === "number" ? parsed.ahead_by : commits.length,
      isDiff: hasFrom,
      commits,
    };
  } catch {
    return null;
  }
}

export function discoverExtraHomes(homeDir = os.homedir()) {
  const defaultAgentDir = path.join(homeDir, ".gentle-shell", "agent");
  const extra = [];
  const seen = new Set([defaultAgentDir]);
  try {
    const cfgPath = path.join(homeDir, ".gentle-shell", "config.json");
    if (!fs.existsSync(cfgPath)) return extra;
    const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    if (parsed?.provisioned && typeof parsed.provisioned === "object") {
      for (const dir of Object.keys(parsed.provisioned)) {
        if (typeof dir !== "string" || !path.isAbsolute(dir)) continue;
        const resolved = path.resolve(dir);
        if (seen.has(resolved) || !fs.existsSync(resolved)) continue;
        seen.add(resolved);
        extra.push(resolved);
      }
    }
  } catch {
    // Ignore malformed launcher config.
  }
  return extra;
}

export function discoverExtensionHomes(homeDir = os.homedir()) {
  const homes = [];
  const seen = new Set();
  const pushHome = (dir, label, runner) => {
    if (typeof dir !== "string" || !dir.trim()) return;
    const resolved = path.resolve(dir);
    if (seen.has(resolved) || !fs.existsSync(resolved)) return;
    seen.add(resolved);
    homes.push({ dir: resolved, label, runner });
  };

  pushHome(path.join(homeDir, ".gentle-shell", "agent"), "principal", "gentle-shell-isolated");
  for (const extra of discoverExtraHomes(homeDir)) {
    pushHome(extra, friendlyHomeLabel(extra), "gentle-shell-home");
  }
  pushHome(path.join(homeDir, ".pi", "agent"), "pi", "pi-vanilla");
  return homes;
}

function readHomePackages(agentDir) {
  try {
    const settingsPath = path.join(agentDir, "settings.json");
    if (!fs.existsSync(settingsPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
    return Array.isArray(parsed?.packages) ? parsed.packages : [];
  } catch {
    return [];
  }
}

function readInstalledNpmVersion(agentDir, pkgName) {
  try {
    const pkgJson = path.join(agentDir, "npm", "node_modules", pkgName, "package.json");
    if (!fs.existsSync(pkgJson)) return null;
    const parsed = JSON.parse(fs.readFileSync(pkgJson, "utf8"));
    return typeof parsed?.version === "string" && parsed.version.trim() ? parsed.version.trim() : null;
  } catch {
    return null;
  }
}

function parseNpmViewVersionJson(stdout) {
  const raw = String(stdout || "").trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === "string" && parsed.trim()) return parsed.trim();
    if (Array.isArray(parsed)) {
      const versions = parsed.filter((v) => typeof v === "string" && v.trim());
      if (versions.length > 0) {
        versions.sort((a, b) => compareSemver(b, a));
        return versions[0];
      }
    }
  } catch {
    const clean = raw.replace(/^["']|["']$/g, "").trim();
    if (/^\d+\.\d+\.\d+/.test(clean)) return clean;
  }
  return null;
}

async function runWithConcurrency(tasks, limit = 4) {
  const results = new Array(tasks.length);
  let nextIdx = 0;
  const workerCount = Math.max(1, Math.min(limit, tasks.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIdx < tasks.length) {
        const idx = nextIdx;
        nextIdx += 1;
        results[idx] = await tasks[idx]();
      }
    }),
  );
  return results;
}

/**
 * Checks unpinned npm and git Pi packages across all discovered homes
 * (mirroring `@earendil-works/pi-coding-agent` `DefaultPackageManager.checkForAvailableUpdates`).
 */
export async function checkExtensionPackageUpdates(
  { homeDir = os.homedir(), homes = null } = {},
  deps = {},
) {
  const rawExecCmd = deps.execCmd ?? defaultSpawnCommand;
  const updaterEnv = buildUpdaterEnv(deps.baseEnv ?? process.env, homeDir);
  const execCmd = (cmd, args = [], opts = {}) =>
    rawExecCmd(cmd, args, {
      timeoutMs: 12_000,
      ...opts,
      env: { ...updaterEnv, ...(opts.env || {}) },
    });

  const targetHomes = Array.isArray(homes) ? homes : discoverExtensionHomes(homeDir);
  const npmLatestCache = new Map();
  const getLatestNpm = (pkgName) => {
    if (!npmLatestCache.has(pkgName)) {
      npmLatestCache.set(
        pkgName,
        execCmd("npm", ["view", pkgName, "version", "--json"])
          .then((res) => (res && res.code === 0 ? parseNpmViewVersionJson(res.stdout) : null))
          .catch(() => null),
      );
    }
    return npmLatestCache.get(pkgName);
  };

  const checkEntries = [];
  const checkedPackageKeys = new Set();
  const homesWithChecks = new Set();

  for (const h of targetHomes) {
    const rawPackages = readHomePackages(h.dir);
    const seenInHome = new Set();
    for (const rawEntry of rawPackages) {
      const parsed = parsePiPackageSource(rawEntry);
      if (parsed.type === "local" || parsed.pinned || !parsed.name) continue;
      const homeKey = `${parsed.type}:${parsed.name}`;
      if (seenInHome.has(homeKey)) continue;
      seenInHome.add(homeKey);

      if (parsed.type === "npm") {
        const installed = readInstalledNpmVersion(h.dir, parsed.name);
        if (!installed) continue;
        checkedPackageKeys.add(homeKey);
        homesWithChecks.add(h.label);
        checkEntries.push({ home: h, parsed, installed });
      } else if (parsed.type === "git") {
        const installedPath = path.join(h.dir, "git", parsed.host, parsed.repoPath);
        if (!fs.existsSync(installedPath)) continue;
        checkedPackageKeys.add(homeKey);
        homesWithChecks.add(h.label);
        checkEntries.push({ home: h, parsed, installedPath });
      }
    }
  }

  const updatesByKey = new Map();
  const tasks = checkEntries.map((item) => async () => {
    const { home: h, parsed } = item;
    if (parsed.type === "npm") {
      const latest = await getLatestNpm(parsed.name);
      if (!latest || compareSemver(latest, item.installed) <= 0) return;
      const key = `npm:${parsed.name}`;
      const existing = updatesByKey.get(key);
      if (existing) {
        if (!existing.homes.includes(h.label)) existing.homes.push(h.label);
      } else {
        updatesByKey.set(key, {
          name: parsed.name,
          source: parsed.source,
          type: "npm",
          installed: item.installed,
          latest,
          homes: [h.label],
        });
      }
      return;
    }

    if (parsed.type === "git") {
      const headRes = await execCmd("git", ["rev-parse", "HEAD"], { cwd: item.installedPath }).catch(() => null);
      const localSha = headRes?.code === 0 ? headRes.stdout.trim() : "";
      if (!/^[0-9a-f]{7,40}$/i.test(localSha)) return;

      let remoteRef = "HEAD";
      const upRes = await execCmd("git", ["rev-parse", "--abbrev-ref", "@{upstream}"], { cwd: item.installedPath }).catch(() => null);
      const upstream = upRes?.code === 0 ? upRes.stdout.trim() : "";
      if (upstream.startsWith("origin/") && upstream.length > "origin/".length) {
        remoteRef = `refs/heads/${upstream.slice("origin/".length)}`;
      }
      let remoteRes = await execCmd("git", ["ls-remote", "origin", remoteRef], { cwd: item.installedPath }).catch(() => null);
      let match = remoteRes?.code === 0 ? /^([0-9a-f]{40})\s+/m.exec(remoteRes.stdout) : null;
      if (!match && remoteRef !== "HEAD") {
        remoteRes = await execCmd("git", ["ls-remote", "origin", "HEAD"], { cwd: item.installedPath }).catch(() => null);
        match = remoteRes?.code === 0 ? /^([0-9a-f]{40})\s+/m.exec(remoteRes.stdout) : null;
      }
      const remoteSha = match?.[1] ?? "";
      if (!remoteSha || remoteSha.toLowerCase() === localSha.toLowerCase()) return;

      const key = `git:${parsed.name}`;
      const existing = updatesByKey.get(key);
      if (existing) {
        if (!existing.homes.includes(h.label)) existing.homes.push(h.label);
      } else {
        updatesByKey.set(key, {
          name: parsed.name,
          source: parsed.source,
          type: "git",
          installed: localSha.slice(0, 7),
          latest: remoteSha.slice(0, 7),
          homes: [h.label],
        });
      }
    }
  });

  await runWithConcurrency(tasks, 4);

  return {
    checkedAt: Date.now(),
    checkedCount: checkedPackageKeys.size,
    homesChecked: Array.from(homesWithChecks),
    updates: Array.from(updatesByKey.values()),
  };
}

function expandHomePrefix(rawPath, homeDir) {
  if (typeof rawPath !== "string") return "";
  const trimmed = rawPath.trim().replace(/^["']|["']$/g, "");
  if (!trimmed) return "";
  if (trimmed === "~") return homeDir;
  if (trimmed.startsWith("~/")) return path.join(homeDir, trimmed.slice(2));
  return trimmed.replace(/^\$HOME(?=\/|$)/, homeDir);
}

/**
 * Builds an enriched environment for background stack updates launched from a
 * GUI desktop process (like `herdr-app`) whose PATH often lacks interactive
 * `.bashrc` toolchain exports such as `PNPM_HOME/bin`, `~/.local/bin`, or Go.
 * Without `$PNPM_HOME/bin` in PATH, `pnpm list -g` exits 1 and causes
 * `gentle-shell update` to fail with `ownership listing failed`.
 */
export function resolveThiscloudModReleaseAssetName(platform = process.platform, arch = process.arch) {
  if (platform === "win32" && arch === "x64") return "thiscloud-mod-herdr-installer-windows-amd64.exe";
  if (platform === "linux" && arch === "x64") return "thiscloud-mod-herdr-installer-linux-amd64";
  if (platform === "linux" && arch === "arm64") return "thiscloud-mod-herdr-installer-linux-arm64";
  if (platform === "darwin" && arch === "arm64") return "thiscloud-mod-herdr-installer-darwin-arm64";
  if (platform === "darwin" && arch === "x64") return "thiscloud-mod-herdr-installer-darwin-amd64";
  return null;
}

export function parseSha256SumsText(text) {
  const map = new Map();
  if (typeof text !== "string" || !text.trim()) return map;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line);
    if (!match) continue;
    const sha = match[1].toLowerCase();
    const rawName = match[2].trim();
    const baseName = rawName.split(/[\\/]/).pop() || rawName;
    map.set(rawName, sha);
    map.set(baseName, sha);
  }
  return map;
}

export function verifyFileSha256(filePath, expectedSha256, fsImpl = fs) {
  const expected = typeof expectedSha256 === "string" ? expectedSha256.trim().toLowerCase() : "";
  if (!/^[0-9a-f]{64}$/.test(expected)) {
    return { ok: false, actual: null, expected, error: "SHA-256 esperado inválido o ausente." };
  }
  try {
    const buf = fsImpl.readFileSync(filePath);
    const actual = crypto.createHash("sha256").update(buf).digest("hex").toLowerCase();
    const aBuf = Buffer.from(actual, "hex");
    const eBuf = Buffer.from(expected, "hex");
    const ok = aBuf.length === eBuf.length && crypto.timingSafeEqual(aBuf, eBuf);
    return { ok, actual, expected };
  } catch (err) {
    return {
      ok: false,
      actual: null,
      expected,
      error: scrubLogLine(err instanceof Error ? err.message : String(err)),
    };
  }
}

export function validateModReleaseUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return { ok: false, reason: "URL vacía" };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: `URL malformada: ${rawUrl}` };
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  if (parsed.protocol === "https:" && (TRUSTED_MOD_RELEASE_HOSTS.has(host) || isLoopback)) {
    return { ok: true, url: parsed.toString(), isLoopback };
  }
  if (parsed.protocol === "http:" && isLoopback) {
    return { ok: true, url: parsed.toString(), isLoopback: true };
  }
  return {
    ok: false,
    reason: `Host/protocolo no confiable (${parsed.protocol}//${host}); solo se permite GitHub HTTPS o loopback de pruebas.`,
  };
}

export function resolveThiscloudModUpdateStrategy({
  repoRoot = null,
  manifest = null,
  platform = process.platform,
  arch = process.arch,
  fsImpl = fs,
} = {}) {
  const pathMod = platform === "win32" ? path.win32 : path;
  const candidateRepo =
    (typeof repoRoot === "string" && repoRoot.trim() ? repoRoot.trim() : null)
    || (typeof manifest?.repoRoot === "string" && manifest.repoRoot.trim() ? manifest.repoRoot.trim() : null);

  if (candidateRepo && fsImpl.existsSync(candidateRepo)) {
    const primaryInstall = pathMod.join(candidateRepo, "tools", "install.mjs");
    const legacyInstall = pathMod.join(candidateRepo, "scripts", "install.mjs");
    const installScript = fsImpl.existsSync(primaryInstall)
      ? primaryInstall
      : (fsImpl.existsSync(legacyInstall) ? legacyInstall : null);
    if (installScript) {
      return {
        strategy: "local-repo",
        reason: `Repositorio local válido encontrado en ${candidateRepo}`,
        repoRoot: candidateRepo,
        installScript,
        assetName: null,
      };
    }
  }

  const assetName = resolveThiscloudModReleaseAssetName(platform, arch);
  const installedBy = typeof manifest?.installedBy === "string" && manifest.installedBy.trim()
    ? manifest.installedBy.trim()
    : null;
  let fallbackCause;
  if (candidateRepo && !fsImpl.existsSync(candidateRepo)) {
    fallbackCause = `repoRoot del manifiesto (${candidateRepo}) ya no existe en disco; cambiando a GitHub Releases`;
  } else if (candidateRepo) {
    fallbackCause = `repoRoot (${candidateRepo}) no contiene tools/install.mjs; cambiando a GitHub Releases`;
  } else if (installedBy) {
    fallbackCause = `instalación por ${installedBy} sin repo local; usando GitHub Releases`;
  } else {
    fallbackCause = "sin repositorio local configurado; usando GitHub Releases";
  }

  if (assetName) {
    return {
      strategy: "github-release-binary",
      reason: fallbackCause,
      repoRoot: null,
      installScript: null,
      assetName,
    };
  }

  return {
    strategy: "github-release-archive",
    reason: `${fallbackCause} (sin binario precompilado para ${platform}/${arch}; usando archivo fuente del release)`,
    repoRoot: null,
    installScript: null,
    assetName: null,
  };
}

export function resolveExecutableInEnvPath(binName, env, platform = process.platform, fsImpl = fs) {
  const name = String(binName ?? "").trim();
  if (!name) return null;
  const isWin = platform === "win32";
  const pathMod = isWin ? path.win32 : path;
  const rawPathext = isWin
    ? String(getEnvCI(env, "PATHEXT") || ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean)
    : [""];
  const pathext = isWin
    ? [...new Set([...rawPathext.map((e) => e.toLowerCase()), ...rawPathext])]
    : [""];
  const hasExt = isWin && pathMod.extname(name).length > 0;
  const exts = hasExt ? [""] : pathext;

  // Direct/explicit path (e.g. `C:\Tools\npm.cmd` or `/usr/local/bin/node`)
  if (name.includes("/") || name.includes("\\")) {
    for (const ext of exts) {
      const candidate = `${name}${ext}`;
      try {
        if (fsImpl.existsSync(candidate) && fsImpl.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // continue
      }
    }
    return null;
  }

  const sep = isWin ? ";" : ":";
  const pathVal = getEnvCI(env, "PATH") || "";
  const dirs = String(pathVal).split(sep).filter(Boolean);
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = pathMod.join(dir, `${name}${ext}`);
      try {
        if (fsImpl.existsSync(candidate) && fsImpl.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // continue
      }
    }
  }
  return null;
}

const HEADLESS_HERDR_CHECK_ERROR_RE =
  /(?:cannot open windows while headless|failed to open display|no wayland display|cannot open display|could not connect to display)/i;

export function isHeadlessHerdrCheckFailure(outputText) {
  if (typeof outputText !== "string" || !outputText.trim()) return false;
  return HEADLESS_HERDR_CHECK_ERROR_RE.test(outputText);
}

export function resolveHerdrAppBinary({
  homeDir = os.homedir(),
  env = process.env,
  platform = process.platform,
  fsImpl = fs,
} = {}) {
  const isWin = platform === "win32";
  const pathMod = isWin ? path.win32 : path;
  const binName = isWin ? "herdr-app.exe" : "herdr-app";
  const fromPath = resolveExecutableInEnvPath(binName, env, platform, fsImpl);
  if (fromPath) return fromPath;

  const candidates = [];
  if (isWin) {
    const localAppData = getEnvCI(env, "LOCALAPPDATA");
    if (localAppData) candidates.push(pathMod.join(localAppData, "Programs", "herdr-app", "herdr-app.exe"));
    if (homeDir) candidates.push(pathMod.join(homeDir, "AppData", "Local", "Programs", "herdr-app", "herdr-app.exe"));
  } else if (platform === "darwin") {
    if (homeDir) candidates.push(pathMod.join(homeDir, "Applications", "Herdr.app", "Contents", "MacOS", "herdr-app"));
    candidates.push("/Applications/Herdr.app/Contents/MacOS/herdr-app");
    if (homeDir) candidates.push(pathMod.join(homeDir, ".local", "bin", "herdr-app"));
    candidates.push("/opt/homebrew/bin/herdr-app", "/usr/local/bin/herdr-app");
  } else {
    if (homeDir) {
      candidates.push(
        pathMod.join(homeDir, ".local", "bin", "herdr-app"),
        pathMod.join(homeDir, ".local", "share", "herdr-app", "herdr-app"),
      );
    }
    candidates.push("/usr/local/bin/herdr-app", "/usr/bin/herdr-app");
  }
  for (const cand of candidates) {
    try {
      if (fsImpl.existsSync(cand) && fsImpl.statSync(cand).isFile()) return cand;
    } catch {
      // continue
    }
  }
  return binName;
}

export function buildUpdaterEnv(
  baseEnv = process.env,
  homeDir = os.homedir(),
  fsImpl = fs,
  platform = process.platform,
) {
  const env = { ...(baseEnv || {}) };
  const isWin = platform === "win32";
  const pathMod = isWin ? path.win32 : path;
  const sep = isWin ? ";" : ":";
  const pathKeys = Object.keys(env).filter((k) => k.toLowerCase() === "path");
  const pathKey = pathKeys[0] || (isWin ? "Path" : "PATH");
  const currentEntries = pathKeys
    .flatMap((k) => String(env[k] || "").split(sep))
    .map((p) => p.trim())
    .filter(Boolean);
  if (isWin && pathKeys.length > 1) {
    for (let i = 1; i < pathKeys.length; i += 1) {
      delete env[pathKeys[i]];
    }
  }
  const seen = new Set(isWin ? currentEntries.map((p) => p.toLowerCase()) : currentEntries);

  const dirExists = (dir) => {
    if (!dir) return false;
    try {
      return fsImpl.existsSync(dir) && fsImpl.statSync(dir).isDirectory();
    } catch {
      return false;
    }
  };

  const candidates = [];
  try {
    const nodeBinDir = process.execPath ? pathMod.dirname(process.execPath) : "";
    if (nodeBinDir && ((isWin && /^[a-zA-Z]:[\\/]/.test(nodeBinDir)) || (!isWin && nodeBinDir.startsWith("/")))) {
      candidates.push(nodeBinDir);
    }
  } catch {
    // ignore
  }

  if (isWin) {
    const appData = getEnvCI(env, "APPDATA") || pathMod.join(homeDir, "AppData", "Roaming");
    const localAppData = getEnvCI(env, "LOCALAPPDATA") || pathMod.join(homeDir, "AppData", "Local");
    const pnpmHomeEnv = getEnvCI(env, "PNPM_HOME");
    const defaultWinPnpm = pathMod.join(localAppData, "pnpm");
    if (pnpmHomeEnv) {
      candidates.push(pnpmHomeEnv, pathMod.join(pnpmHomeEnv, "bin"));
    }
    if (dirExists(defaultWinPnpm)) {
      if (!pnpmHomeEnv) env.PNPM_HOME = defaultWinPnpm;
      candidates.push(defaultWinPnpm, pathMod.join(defaultWinPnpm, "bin"));
    }
    candidates.push(
      pathMod.join(appData, "npm"),
      pathMod.join(localAppData, "gentle-shell", "bin"),
      pathMod.join(homeDir, ".gentle-shell", "bin"),
      pathMod.join(homeDir, ".local", "bin"),
      pathMod.join(homeDir, "scoop", "shims"),
      "C:\\ProgramData\\chocolatey\\bin",
      "C:\\Program Files\\Git\\cmd",
      "C:\\Program Files\\Git\\bin",
      pathMod.join(localAppData, "Microsoft", "WindowsApps"),
      pathMod.join(homeDir, ".volta", "bin"),
      pathMod.join(homeDir, ".bun", "bin"),
      pathMod.join(homeDir, "go", "bin"),
      pathMod.join(homeDir, ".cargo", "bin"),
      pathMod.join(localAppData, "Programs", "gentle-ai"),
      pathMod.join(localAppData, "Programs", "herdr-app"),
      "C:\\Program Files\\Go\\bin",
      "C:\\Program Files\\nodejs",
    );
  } else {
    const xdgDataHome = env.XDG_DATA_HOME || pathMod.join(homeDir, ".local", "share");
    const xdgConfigHome = env.XDG_CONFIG_HOME || pathMod.join(homeDir, ".config");
    const defaultPnpmHome = pathMod.join(xdgDataHome, "pnpm");

    // Respect explicit `global-bin-dir` in pnpm user rc if present.
    try {
      const pnpmRcPath = pathMod.join(xdgConfigHome, "pnpm", "rc");
      if (fsImpl.existsSync(pnpmRcPath)) {
        const rcText = fsImpl.readFileSync(pnpmRcPath, "utf8");
        for (const line of rcText.split(/\r?\n/)) {
          const m = /^\s*global-bin-dir\s*=\s*(.+?)\s*$/.exec(line);
          if (m) {
            const resolved = expandHomePrefix(m[1], homeDir);
            if (resolved) candidates.push(resolved);
          }
        }
      }
    } catch {
      // Ignore unreadable pnpm rc.
    }

    if (env.PNPM_HOME) {
      candidates.push(pathMod.join(env.PNPM_HOME, "bin"), env.PNPM_HOME);
    }
    if (dirExists(defaultPnpmHome)) {
      if (!env.PNPM_HOME) {
        env.PNPM_HOME = defaultPnpmHome;
      }
      candidates.push(pathMod.join(defaultPnpmHome, "bin"), defaultPnpmHome);
    }

    if (platform === "darwin") {
      candidates.push(
        "/opt/homebrew/bin",
        "/usr/local/bin",
        pathMod.join(homeDir, "Applications", "Herdr.app", "Contents", "MacOS"),
        "/Applications/Herdr.app/Contents/MacOS",
      );
    }

    candidates.push(
      pathMod.join(homeDir, "Library", "pnpm"),
      pathMod.join(homeDir, ".local", "bin"),
      pathMod.join(homeDir, ".local", "share", "mise", "shims"),
      pathMod.join(homeDir, ".asdf", "shims"),
      pathMod.join(homeDir, ".nix-profile", "bin"),
      pathMod.join(homeDir, ".npm-global", "bin"),
      pathMod.join(homeDir, ".volta", "bin"),
      pathMod.join(homeDir, ".bun", "bin"),
      pathMod.join(homeDir, "go", "bin"),
      pathMod.join(homeDir, ".cargo", "bin"),
      "/usr/local/go/bin",
      "/snap/bin",
    );
  }

  const extraEntries = [];
  for (const dir of candidates) {
    const key = isWin ? String(dir || "").toLowerCase() : dir;
    if (!dir || seen.has(key) || !dirExists(dir)) continue;
    seen.add(key);
    extraEntries.push(dir);
  }

  if (extraEntries.length > 0 || (isWin && pathKeys.length > 1)) {
    env[pathKey] = [...currentEntries, ...extraEntries].join(sep);
  }
  return env;
}

function readModManifestSafe(targetDir) {
  const manifestPath = targetDir ? path.join(targetDir, ".thiscloud-mod-herdr-manifest.json") : null;
  if (!manifestPath) return { path: null, exists: false, parsed: null, error: null };
  try {
    if (!fs.existsSync(manifestPath)) return { path: manifestPath, exists: false, parsed: null, error: null };
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    return { path: manifestPath, exists: true, parsed, error: null };
  } catch (err) {
    return {
      path: manifestPath,
      exists: true,
      parsed: null,
      error: scrubLogLine(err instanceof Error ? err.message : String(err)),
    };
  }
}

async function probeThiscloudModVersion(execCmd, targetDir, repoRoot) {
  let version = null;
  let commit = null;
  let resolvedRepo = repoRoot || null;
  const manifestInfo = readModManifestSafe(targetDir);
  if (manifestInfo.parsed) {
    const manifest = manifestInfo.parsed;
    if (typeof manifest?.version === "string" && manifest.version.trim()) version = manifest.version.trim();
    if (typeof manifest?.commit === "string" && manifest.commit.trim()) commit = manifest.commit.trim();
    if (!resolvedRepo && typeof manifest?.repoRoot === "string" && manifest.repoRoot.trim()) {
      resolvedRepo = manifest.repoRoot.trim();
    }
  }
  if (!version && resolvedRepo) {
    try {
      const pkgPath = path.join(resolvedRepo, "package.json");
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
        if (typeof pkg?.version === "string" && pkg.version.trim()) version = pkg.version.trim();
      }
    } catch {
      // Ignore unreadable package.json cleanly.
    }
  }
  if (!commit && resolvedRepo && fs.existsSync(resolvedRepo)) {
    const rev = await execCmd("git", ["-C", resolvedRepo, "rev-parse", "--short", "HEAD"]);
    if (rev.code === 0 && rev.stdout.trim()) commit = rev.stdout.trim().split(/\r?\n/)[0];
  }
  const label = version ? `${version}${commit ? ` · ${commit}` : ""}` : commit || null;
  return { version, commit, label, repoRoot: resolvedRepo, manifestInfo };
}

async function fetchReleaseJsonAdaptive(apiUrl, { fetchFn, execCmd, appendLog }) {
  const urlCheck = validateModReleaseUrl(apiUrl);
  if (!urlCheck.ok) {
    return { ok: false, error: `URL de release rechazada: ${urlCheck.reason}` };
  }
  const cleanUrl = urlCheck.url;
  const attempts = [];

  // 1. Prefer authenticated `gh api` for official GitHub API (avoids 60 req/h anonymous NAT rate limits)
  if (!urlCheck.isLoopback && cleanUrl.startsWith("https://api.github.com/")) {
    const endpoint = cleanUrl.slice("https://api.github.com/".length);
    const ghRes = await execCmd("gh", ["api", "-H", "Accept: application/vnd.github+json", endpoint], { timeoutMs: 15_000 }).catch(() => null);
    if (ghRes?.code === 0 && ghRes.stdout?.trim().startsWith("{")) {
      try {
        const data = JSON.parse(ghRes.stdout);
        appendLog?.(`[NET] Release JSON obtenido via gh api (${endpoint})\n`);
        return { ok: true, data, source: "gh" };
      } catch {
        attempts.push("gh api: JSON inválido");
      }
    } else if (ghRes) {
      attempts.push(`gh api exit=${ghRes.code}`);
    }
  }

  // 2. Native Node fetch
  if (typeof fetchFn === "function") {
    try {
      const resp = await fetchFn(cleanUrl, {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "thiscloud-mod-herdr-updater",
        },
        signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(20_000) : undefined,
      });
      if (resp?.ok) {
        const raw = typeof resp.text === "function" ? await resp.text() : JSON.stringify(await resp.json());
        const data = JSON.parse(raw);
        appendLog?.(`[NET] Release JSON obtenido via fetch (${cleanUrl}, HTTP ${resp.status ?? 200})\n`);
        return { ok: true, data, source: "fetch" };
      }
      const errBody = typeof resp?.text === "function" ? scrubLogLine(await resp.text().catch(() => "")).slice(0, 160) : "";
      attempts.push(`fetch HTTP ${resp?.status ?? "?"}${errBody ? `: ${errBody}` : ""}`);
    } catch (err) {
      attempts.push(`fetch error: ${scrubLogLine(err instanceof Error ? err.message : String(err))}`);
    }
  }

  // 3. curl fallback (respects enterprise ~/.curlrc & proxies)
  const curlRes = await execCmd(
    "curl",
    ["-fsSL", "-m", "20", "-H", "Accept: application/vnd.github+json", "-H", "User-Agent: thiscloud-mod-herdr-updater", cleanUrl],
    { timeoutMs: 25_000 },
  ).catch(() => null);
  if (curlRes?.code === 0 && curlRes.stdout?.trim().startsWith("{")) {
    try {
      const data = JSON.parse(curlRes.stdout);
      appendLog?.(`[NET] Release JSON obtenido via curl (${cleanUrl})\n`);
      return { ok: true, data, source: "curl" };
    } catch {
      attempts.push("curl: JSON inválido");
    }
  } else if (curlRes) {
    attempts.push(`curl exit=${curlRes.code}: ${extractErrorSnippet(curlRes.stderr, curlRes.stdout)}`);
  }

  return {
    ok: false,
    error: `No se pudo consultar ${cleanUrl} (${attempts.join(" ; ") || "sin transporte disponible"}).`,
  };
}

async function downloadReleaseFileAdaptive(rawUrl, destPath, { fetchFn, execCmd, appendLog, asText = false }) {
  const urlCheck = validateModReleaseUrl(rawUrl);
  if (!urlCheck.ok) {
    return { ok: false, error: `URL de descarga rechazada: ${urlCheck.reason}` };
  }
  const cleanUrl = urlCheck.url;
  const attempts = [];

  if (typeof fetchFn === "function") {
    try {
      const resp = await fetchFn(cleanUrl, {
        headers: { "User-Agent": "thiscloud-mod-herdr-updater" },
        redirect: "follow",
        signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(120_000) : undefined,
      });
      if (resp?.ok) {
        if (asText) {
          const text = typeof resp.text === "function" ? await resp.text() : Buffer.from(await resp.arrayBuffer()).toString("utf8");
          if (destPath) fs.writeFileSync(destPath, text, "utf8");
          appendLog?.(`[NET] Descargado texto via fetch: ${cleanUrl} (${Buffer.byteLength(text, "utf8")} bytes)\n`);
          return { ok: true, text, bytes: Buffer.byteLength(text, "utf8") };
        }
        const buf = Buffer.from(await resp.arrayBuffer());
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.writeFileSync(destPath, buf);
        appendLog?.(`[NET] Descargado archivo via fetch: ${cleanUrl} -> ${destPath} (${buf.length} bytes)\n`);
        return { ok: true, bytes: buf.length };
      }
      const errBody = typeof resp?.text === "function" ? scrubLogLine(await resp.text().catch(() => "")).slice(0, 140) : "";
      attempts.push(`fetch HTTP ${resp?.status ?? "?"}${errBody ? `: ${errBody}` : ""}`);
    } catch (err) {
      attempts.push(`fetch error: ${scrubLogLine(err instanceof Error ? err.message : String(err))}`);
    }
  }

  if (destPath) {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const curlRes = await execCmd(
      "curl",
      ["-fsSL", "-m", "120", "-H", "User-Agent: thiscloud-mod-herdr-updater", "-o", destPath, cleanUrl],
      { timeoutMs: 130_000 },
    ).catch(() => null);
    if (curlRes?.code === 0 && fs.existsSync(destPath)) {
      const stat = fs.statSync(destPath);
      const text = asText ? fs.readFileSync(destPath, "utf8") : undefined;
      appendLog?.(`[NET] Descargado archivo via curl: ${cleanUrl} -> ${destPath} (${stat.size} bytes)\n`);
      return { ok: true, text, bytes: stat.size };
    }
    if (curlRes) {
      attempts.push(`curl exit=${curlRes.code}: ${extractErrorSnippet(curlRes.stderr, curlRes.stdout)}`);
    }
  }

  return {
    ok: false,
    error: `Falló la descarga de ${cleanUrl} (${attempts.join(" ; ") || "sin transporte disponible"}).`,
  };
}

function findInstallScriptRecursive(rootDir, maxDepth = 3) {
  const queue = [{ dir: rootDir, depth: 0 }];
  while (queue.length > 0) {
    const { dir, depth } = queue.shift();
    for (const rel of [path.join("tools", "install.mjs"), path.join("scripts", "install.mjs")]) {
      const cand = path.join(dir, rel);
      if (fs.existsSync(cand)) return cand;
    }
    if (depth >= maxDepth) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules") {
        queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
      }
    }
  }
  return null;
}

/**
 * Executes a full structured stack update with atomic JSON progress tracking,
 * lockfile protection, real per-step error handling, and release notes capture.
 */
export async function runStackUpdate(
  {
    scope = "all",
    homeDir = os.homedir(),
    tmpDir = os.tmpdir(),
    logDir = null,
    stateFile = null,
    extraHomes = null,
    prefetchedNotes = null,
    repoRoot = null,
    targetDir = null,
    modReleaseApiUrl = null,
    expectShellSha = null,
    expectGentleAiSha = null,
  } = {},
  deps = {},
) {
  const effectivePlatform = deps.platform ?? process.platform;
  const effectiveArch = deps.arch ?? process.arch;
  const rawExecCmd = deps.execCmd ?? defaultSpawnCommand;
  const updaterEnv = buildUpdaterEnv(deps.baseEnv ?? process.env, homeDir, fs, effectivePlatform);
  const execCmd = (cmd, args = [], opts = {}) =>
    rawExecCmd(cmd, args, { ...opts, env: { ...updaterEnv, ...(opts.env || {}) } });
  const pidAliveFn = deps.isProcessAlive ?? isProcessAlive;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const fetchFn = deps.fetchFn ?? (!deps.execCmd && typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null);
  const effectiveModReleaseApiUrl =
    (typeof modReleaseApiUrl === "string" && modReleaseApiUrl.trim() ? modReleaseApiUrl.trim() : null)
    || (typeof updaterEnv.THISCLOUD_MOD_RELEASES_API_URL === "string" && updaterEnv.THISCLOUD_MOD_RELEASES_API_URL.trim()
      ? updaterEnv.THISCLOUD_MOD_RELEASES_API_URL.trim()
      : THISCLOUD_MOD_RELEASES_API_URL);
  const heartbeatIntervalMs = typeof deps.heartbeatIntervalMs === "number" && deps.heartbeatIntervalMs > 0
    ? deps.heartbeatIntervalMs
    : 15_000;
  const cdnMaxRetries = typeof deps.cdnMaxRetries === "number" && deps.cdnMaxRetries >= 0
    ? Math.round(deps.cdnMaxRetries)
    : 2;
  const cdnRetryDelayMs = typeof deps.cdnRetryDelayMs === "number" && deps.cdnRetryDelayMs >= 0
    ? deps.cdnRetryDelayMs
    : 35_000;
  const resolvedLogDir = logDir || path.join(homeDir, ".gentle-shell", "update-logs");
  const resolvedStateFile = stateFile || path.join(resolvedLogDir, "current-run.json");
  const resolvedTargetDir = targetDir || updaterEnv.HERDR_APP_HOME || path.join(homeDir, ".config", "herdr-app");
  const normalizedScope =
    scope === "gentle-shell" || scope === "engram" || scope === "thiscloud-mod" || scope === "extensions"
      ? scope
      : "all";
  fs.mkdirSync(resolvedLogDir, { recursive: true, mode: 0o700 });

  const lock = checkActiveRunLock(resolvedStateFile, Date.now(), pidAliveFn);
  if (lock.locked) {
    return {
      ok: false,
      code: "already_running",
      exitCode: 42,
      activeRunId: lock.runId,
      activePid: lock.pid,
    };
  }

  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-");
  const logPath = path.join(resolvedLogDir, `stack-update-${stamp}.log`);
  const runId = `upd_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
  const homes = Array.isArray(extraHomes) ? extraHomes : discoverExtraHomes(homeDir);
  const vanillaPiDir = path.join(homeDir, ".pi", "agent");
  const vanillaPiHome =
    normalizedScope === "extensions"
    && !homes.some((h) => path.resolve(h) === path.resolve(vanillaPiDir))
    && readHomePackages(vanillaPiDir).some((entry) => {
      const p = parsePiPackageSource(entry);
      return p.type !== "local" && !p.pinned;
    })
      ? vanillaPiDir
      : null;
  const steps = buildPlannedSteps({ scope: normalizedScope, extraHomes: homes, vanillaPiHome });

  const state = {
    schema: STACK_UPDATE_RUN_SCHEMA,
    runId,
    pid: process.pid,
    scope: normalizedScope,
    status: "running",
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    finishedAt: null,
    percent: 0,
    currentStepId: steps[0]?.id ?? null,
    currentStepLabel: steps[0]?.label ?? null,
    logPath,
    beforeVersions: null,
    afterVersions: null,
    packagesUpdated: [],
    releaseNotes: prefetchedNotes && typeof prefetchedNotes === "object" ? { ...prefetchedNotes } : {},
    steps,
    recentLogLines: [],
    failedSteps: [],
  };

  let logFd = null;
  try {
    logFd = fs.openSync(logPath, "a", 0o600);
    try {
      fs.fchmodSync(logFd, 0o600);
    } catch {
      // Best-effort permissions hardening.
    }
  } catch {
    logFd = null;
  }

  let lastFlushAt = 0;
  let pendingFlushTimer = null;
  let pendingLogFragment = "";

  const clearPendingFlushTimer = () => {
    if (pendingFlushTimer !== null) {
      clearTimeout(pendingFlushTimer);
      pendingFlushTimer = null;
    }
  };

  const pushRecentLine = (rawLine) => {
    const clean = scrubLogLine(rawLine);
    if (!clean) return;
    state.recentLogLines.push(clean);
    if (state.recentLogLines.length > MAX_RECENT_LOG_LINES) {
      state.recentLogLines.shift();
    }
  };

  const flushState = (force = false) => {
    const now = Date.now();
    if (!force && now - lastFlushAt < FLUSH_THROTTLE_MS) {
      if (pendingFlushTimer === null) {
        const waitMs = Math.max(20, FLUSH_THROTTLE_MS - (now - lastFlushAt));
        pendingFlushTimer = setTimeout(() => {
          pendingFlushTimer = null;
          flushState(true);
        }, waitMs);
        pendingFlushTimer.unref?.();
      }
      return;
    }
    clearPendingFlushTimer();
    if (force && pendingLogFragment) {
      pushRecentLine(pendingLogFragment);
      pendingLogFragment = "";
    }
    lastFlushAt = now;
    state.updatedAt = new Date(now).toISOString();
    state.percent = state.status === "running" ? computeRunProgressPercent(state.steps) : 100;
    state.failedSteps = state.steps
      .filter((s) => s.status === "failed")
      .map((s) => ({
        id: s.id,
        label: s.label,
        component: s.component,
        exitCode: s.exitCode,
        errorSnippet: s.errorSnippet,
      }));
    try {
      writeAtomicJson(resolvedStateFile, state, effectivePlatform);
    } catch {
      // Never crash the runner if state write fails transiently.
    }
  };

  let lastLogWriteAt = Date.now();
  const writeScrubbedLineToFd = (rawLine) => {
    if (logFd === null) return;
    try {
      fs.writeSync(logFd, `${scrubLogLine(rawLine)}\n`);
    } catch {
      // Ignore write failures.
    }
  };
  const flushPendingLogFragment = () => {
    if (!pendingLogFragment) return;
    const tail = pendingLogFragment;
    pendingLogFragment = "";
    writeScrubbedLineToFd(tail);
    pushRecentLine(tail);
  };
  const appendLog = (text) => {
    if (!text) return;
    lastLogWriteAt = Date.now();
    const combined = `${pendingLogFragment}${text}`;
    const parts = combined.split(/\r?\n/);
    pendingLogFragment = parts.pop() ?? "";
    for (const raw of parts) {
      writeScrubbedLineToFd(raw);
      pushRecentLine(raw);
    }
    flushState(false);
  };

  const findStep = (id) => state.steps.find((s) => s.id === id);
  const nowIso = () => new Date().toISOString();
  const runStartMs = Date.now();

  const tracedExecCmd = async (cmd, args = [], opts = {}) => {
    const cmdStart = Date.now();
    const safeCmd = scrubLogLine([cmd, ...(args || [])].join(" "));
    const cwdSuffix = opts?.cwd ? ` (cwd=${opts.cwd})` : "";
    appendLog(`[${nowIso()}] [CMD] ${safeCmd}${cwdSuffix}\n`);
    const res = await execCmd(cmd, args, opts);
    const durMs = Math.max(0, Date.now() - cmdStart);
    appendLog(`[${nowIso()}] [CMD END] exit=${res?.code ?? "?"} (${durMs}ms)\n`);
    if (res && res.code !== 0 && !opts?.onOutput) {
      const snippet = extractErrorSnippet(res.stderr, res.stdout);
      if (snippet) appendLog(`[${nowIso()}] [CMD ERR] ${snippet}\n`);
    }
    return res;
  };

  const runStep = async (id, fn) => {
    const step = findStep(id);
    if (!step) return { ok: true };
    step.status = "running";
    step.startedAt = nowIso();
    state.currentStepId = step.id;
    state.currentStepLabel = step.label;
    appendLog(`\n===== ${step.label} =====\n[${step.startedAt}] [START] ${step.id}\n`);
    flushState(true);

    const startMs = Date.now();
    let heartbeatTimer = null;
    if (heartbeatIntervalMs > 0) {
      const jitterTolerance = Math.min(500, Math.floor(heartbeatIntervalMs / 5));
      heartbeatTimer = setInterval(() => {
        if (Date.now() - lastLogWriteAt < heartbeatIntervalMs - jitterTolerance) return;
        const elapsedSec = Math.max(1, Math.round((Date.now() - startMs) / 1000));
        appendLog(`[en curso · ${elapsedSec}s] ${step.label} sigue ejecutándose en segundo plano…\n`);
        flushState(true);
      }, heartbeatIntervalMs);
      heartbeatTimer.unref?.();
    }
    try {
      const outcome = await fn(step);
      flushPendingLogFragment();
      step.endedAt = nowIso();
      step.durationMs = Math.max(0, Date.now() - startMs);
      step.exitCode = typeof outcome?.exitCode === "number" ? outcome.exitCode : (outcome?.ok === false ? 1 : 0);
      if (outcome?.skipped) {
        step.status = "skipped";
        step.summary = outcome.summary || "Omitido";
        appendLog(`[${step.endedAt}] [SKIPPED] ${step.id} (${step.durationMs}ms) — ${step.summary}\n`);
      } else if (outcome?.ok === false || step.exitCode !== 0) {
        step.status = "failed";
        step.summary = outcome?.summary || `Falló (exit ${step.exitCode})`;
        step.errorSnippet = outcome?.errorSnippet || "Error durante la ejecución de esta etapa.";
        appendLog(`[${step.endedAt}] [FAILED] ${step.id} (exit=${step.exitCode}, ${step.durationMs}ms) — ${step.summary}\n`);
        appendLog(`[${step.endedAt}] [ERROR] ${step.errorSnippet}\n`);
        if (outcome?.hint) {
          appendLog(`[${step.endedAt}] [HINT] ${scrubLogLine(outcome.hint)}\n`);
        }
      } else {
        step.status = "ok";
        step.summary = outcome?.summary || "Completado";
        appendLog(`[${step.endedAt}] [OK] ${step.id} (${step.durationMs}ms) — ${step.summary}\n`);
      }
      flushState(true);
      return { ok: step.status === "ok" || step.status === "skipped", status: step.status };
    } catch (err) {
      step.endedAt = nowIso();
      step.durationMs = Math.max(0, Date.now() - startMs);
      step.exitCode = 1;
      step.status = "failed";
      step.summary = "Error inesperado";
      step.errorSnippet = scrubLogLine(err instanceof Error ? err.message : String(err)).slice(0, MAX_ERROR_SNIPPET_CHARS);
      appendLog(`[${step.endedAt}] [FAILED] ${step.id} (exit=1, ${step.durationMs}ms) — ${step.summary}\n`);
      appendLog(`[${step.endedAt}] [ERROR] ${step.errorSnippet}\n`);
      flushState(true);
      return { ok: false, status: "failed" };
    } finally {
      if (heartbeatTimer !== null) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    }
  };

  const skipStep = (id, reason) => {
    const step = findStep(id);
    if (!step) return;
    step.status = "skipped";
    step.summary = reason;
    step.exitCode = 0;
    step.endedAt = nowIso();
    appendLog(`\n===== ${step.label} =====\n[${step.endedAt}] [SKIPPED] ${step.id} — ${reason}\n`);
    flushState(true);
  };

  appendLog(`Log: ${logPath}\n`);
  let resolvedModRepo = repoRoot || null;
  let modManifestInfo = readModManifestSafe(resolvedTargetDir);
  let modStrategy = null;
  if (normalizedScope === "thiscloud-mod") {
    const beforeMod = await probeThiscloudModVersion(execCmd, resolvedTargetDir, resolvedModRepo);
    resolvedModRepo = beforeMod.repoRoot;
    modManifestInfo = beforeMod.manifestInfo;
    modStrategy = resolveThiscloudModUpdateStrategy({
      repoRoot: resolvedModRepo,
      manifest: modManifestInfo.parsed,
      platform: effectivePlatform,
      arch: effectiveArch,
    });
    state.beforeVersions = {
      thiscloudMod: beforeMod.label,
      thiscloudModVersion: beforeMod.version,
      thiscloudModCommit: beforeMod.commit,
    };
    state.modUpdateStrategy = modStrategy.strategy;
  } else {
    state.beforeVersions = await probeInstalledVersions(execCmd, homeDir);
  }

  // Always emit a structured, secret-scrubbed diagnostic header so every support log is self-contained.
  const toolchainProbeNames = ["node", "git", "gh", "curl", "herdr-app", "hc", "gentle-shell", "gentle-ai", "pi", "engram", "go", "sqlite3", "npm", "pnpm"];
  const toolchainSummary = toolchainProbeNames
    .map((bin) => {
      const resolved = bin === "herdr-app"
        ? resolveHerdrAppBinary({ homeDir, env: updaterEnv, platform: effectivePlatform })
        : resolveExecutableInEnvPath(bin, updaterEnv, effectivePlatform);
      return `${bin}=${resolved && resolved !== bin && resolved !== `${bin}.exe` ? resolved : (resolved && fs.existsSync(resolved) ? resolved : "not-in-path")}`;
    })
    .join(" | ");
  const manifestSummary = modManifestInfo.exists
    ? (modManifestInfo.parsed
      ? `present (version=${modManifestInfo.parsed.version ?? "?"} commit=${modManifestInfo.parsed.commit ?? "?"} installedBy=${modManifestInfo.parsed.installedBy ?? "?"} repoRoot=${modManifestInfo.parsed.repoRoot ?? "none"})`
      : `unreadable (${modManifestInfo.error || "parse error"})`)
    : "absent";
  appendLog(
    [
      "===== DIAGNOSTIC HEADER =====",
      `runId=${runId} scope=${normalizedScope} startedAt=${state.startedAt}`,
      `os=${effectivePlatform}/${effectiveArch} release=${os.release()} node=${process.version}`,
      `homeDir=${homeDir} targetDir=${resolvedTargetDir} HERDR_APP_HOME=${updaterEnv.HERDR_APP_HOME || "(unset)"}`,
      `manifest=${modManifestInfo.path || "(none)"} -> ${manifestSummary}`,
      `extraHomes=${homes.length > 0 ? homes.join(", ") : "(none)"} vanillaPiHome=${vanillaPiHome || "(none)"}`,
      `toolchain: ${toolchainSummary}`,
      ...(modStrategy
        ? [`modUpdateStrategy: strategy=${modStrategy.strategy} asset=${modStrategy.assetName || "source-archive"} reason=${modStrategy.reason} releaseApi=${effectiveModReleaseApiUrl}`]
        : []),
      "=============================",
      "",
    ].join("\n"),
  );
  flushState(true);

  // --- THISCLOUD MOD STEPS ---
  if (findStep("mod-git-sync")) {
    let modWorkDir = null;
    let preparedInstallerPath = null;
    let preparedInstallScript = modStrategy?.installScript ?? null;
    let preparedStrategy = modStrategy?.strategy ?? "local-repo";

    const syncRes = await runStep("mod-git-sync", async (step) => {
      if (preparedStrategy === "local-repo") {
        appendLog(`Repositorio local: ${resolvedModRepo}\n`);
        if (!fs.existsSync(path.join(resolvedModRepo, ".git"))) {
          appendLog("Sin carpeta .git; se instalará directamente desde la copia local.\n");
          return { ok: true, skipped: true, summary: "Sin Git · instalando desde copia local" };
        }
        const inside = await tracedExecCmd("git", ["-C", resolvedModRepo, "rev-parse", "--is-inside-work-tree"]);
        if (inside.code !== 0 || inside.stdout.trim() !== "true") {
          appendLog("El directorio no es un worktree Git válido; se omite git pull.\n");
          return { ok: true, skipped: true, summary: "No es worktree Git · copia local" };
        }
        const branchRes = await tracedExecCmd("git", ["-C", resolvedModRepo, "rev-parse", "--abbrev-ref", "HEAD"]);
        const branch = branchRes.code === 0 ? branchRes.stdout.trim() : "HEAD";
        const upstreamRes = await tracedExecCmd("git", ["-C", resolvedModRepo, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
        if (upstreamRes.code !== 0 || !upstreamRes.stdout.trim()) {
          appendLog(`Rama actual «${branch}» sin rama de rastreo (upstream). Se omite git pull y se instala el estado local actual.\n`);
          return { ok: true, skipped: true, summary: `Rama local ${branch} sin upstream · copia local` };
        }
        const upstream = upstreamRes.stdout.trim();
        const dirtyRes = await tracedExecCmd("git", ["-C", resolvedModRepo, "status", "--porcelain"]);
        if (dirtyRes.code === 0 && dirtyRes.stdout.trim()) {
          appendLog(`Hay cambios locales sin commitear en «${branch}». Se omite git pull y se instala el estado local actual.\n`);
          return { ok: true, skipped: true, summary: `Cambios locales en ${branch} · copia local` };
        }
        appendLog(`Sincronizando ${branch} desde ${upstream} (git pull --ff-only)…\n`);
        const pullRes = await tracedExecCmd("git", ["-C", resolvedModRepo, "pull", "--ff-only"], { onOutput: appendLog });
        if (pullRes.code !== 0) {
          return {
            ok: false,
            exitCode: pullRes.code,
            errorSnippet: extractErrorSnippet(pullRes.stderr, pullRes.stdout),
          };
        }
        return { ok: true, summary: `Sincronizado (${branch} ← ${upstream})` };
      }

      // Universal end-user path (no local git repo required): official GitHub Releases
      step.label = "Thiscloud Mod: descargar y verificar release oficial";
      appendLog(`Modo adaptativo: ${preparedStrategy} (${modStrategy.reason})\n`);
      const relRes = await fetchReleaseJsonAdaptive(effectiveModReleaseApiUrl, {
        fetchFn,
        execCmd: tracedExecCmd,
        appendLog,
      });
      if (!relRes.ok || !relRes.data) {
        return {
          ok: false,
          exitCode: 1,
          summary: "No se pudo consultar el release en GitHub",
          errorSnippet: relRes.error || "Error consultando GitHub Releases.",
          hint: "Verificá conectividad a internet o autenticá `gh auth login` si estás detrás de una NAT corporativa con rate-limit.",
        };
      }
      const release = relRes.data;
      const tagName = typeof release.tag_name === "string" && release.tag_name.trim() ? release.tag_name.trim() : "latest";
      const assets = Array.isArray(release.assets) ? release.assets : [];
      modWorkDir = path.join(tmpDir, `thiscloud-mod-release-${process.pid}-${Date.now()}`);
      fs.mkdirSync(modWorkDir, { recursive: true, mode: 0o700 });

      const wantedAsset = modStrategy.assetName
        ? assets.find((a) => a && typeof a.name === "string" && a.name === modStrategy.assetName)
        : null;
      const sumsAsset = assets.find((a) => a && typeof a.name === "string" && a.name === "SHA256SUMS.txt");

      if (preparedStrategy === "github-release-binary" && wantedAsset && wantedAsset.browser_download_url) {
        if (!sumsAsset || !sumsAsset.browser_download_url) {
          return {
            ok: false,
            exitCode: 1,
            summary: "SHA256SUMS.txt ausente en el release",
            errorSnippet: `El release ${tagName} no incluye SHA256SUMS.txt; se rechaza ejecutar binarios sin verificación criptográfica.`,
          };
        }
        const sumsPath = path.join(modWorkDir, "SHA256SUMS.txt");
        const sumsDl = await downloadReleaseFileAdaptive(sumsAsset.browser_download_url, sumsPath, {
          fetchFn,
          execCmd: tracedExecCmd,
          appendLog,
          asText: true,
        });
        if (!sumsDl.ok) {
          return {
            ok: false,
            exitCode: 1,
            summary: "Falló la descarga de SHA256SUMS.txt",
            errorSnippet: sumsDl.error,
          };
        }
        const sumsMap = parseSha256SumsText(sumsDl.text || "");
        const expectedSha = sumsMap.get(wantedAsset.name);
        if (!expectedSha) {
          return {
            ok: false,
            exitCode: 1,
            summary: "Checksum ausente para el binario",
            errorSnippet: `SHA256SUMS.txt de ${tagName} no contiene entrada para ${wantedAsset.name}.`,
          };
        }

        const binDest = path.join(modWorkDir, wantedAsset.name);
        const binDl = await downloadReleaseFileAdaptive(wantedAsset.browser_download_url, binDest, {
          fetchFn,
          execCmd: tracedExecCmd,
          appendLog,
        });
        if (!binDl.ok) {
          return {
            ok: false,
            exitCode: 1,
            summary: `Falló la descarga de ${wantedAsset.name}`,
            errorSnippet: binDl.error,
          };
        }

        const shaRes = verifyFileSha256(binDest, expectedSha);
        if (!shaRes.ok) {
          try {
            fs.rmSync(binDest, { force: true });
          } catch {
            // ignore
          }
          return {
            ok: false,
            exitCode: 1,
            summary: "Verificación SHA-256 fallida",
            errorSnippet: `SHA-256 inválido para ${wantedAsset.name} (esperado ${shaRes.expected}, obtenido ${shaRes.actual || "error"}). Binario eliminado y NO ejecutado.`,
            hint: "Reintentá la descarga o verificá si un proxy/antivirus alteró el ejecutable.",
          };
        }
        if (effectivePlatform !== "win32") {
          try {
            fs.chmodSync(binDest, 0o755);
          } catch {
            // best-effort
          }
        }
        appendLog(`Verificación SHA-256 OK para ${wantedAsset.name}: ${shaRes.actual}\n`);
        preparedInstallerPath = binDest;
        return { ok: true, summary: `Release ${tagName} descargado y verificado (SHA-256 OK)` };
      }

      // Fallback: source archive (`tarball_url`) for architectures without a prebuilt native binary
      preparedStrategy = "github-release-archive";
      state.modUpdateStrategy = preparedStrategy;
      const tarballUrl = typeof release.tarball_url === "string" && release.tarball_url.trim() ? release.tarball_url.trim() : null;
      if (!tarballUrl) {
        return {
          ok: false,
          exitCode: 1,
          summary: "Release sin binario ni paquete fuente compatible",
          errorSnippet: `El release ${tagName} no ofrece binario para ${effectivePlatform}/${effectiveArch} ni tarball_url.`,
        };
      }
      const archivePath = path.join(modWorkDir, "release.tar.gz");
      const extractDir = path.join(modWorkDir, "src");
      fs.mkdirSync(extractDir, { recursive: true });
      const arcDl = await downloadReleaseFileAdaptive(tarballUrl, archivePath, {
        fetchFn,
        execCmd: tracedExecCmd,
        appendLog,
      });
      if (!arcDl.ok) {
        return {
          ok: false,
          exitCode: 1,
          summary: "Falló la descarga del paquete fuente",
          errorSnippet: arcDl.error,
        };
      }
      const tarRes = await tracedExecCmd("tar", ["-xzf", archivePath, "-C", extractDir], { onOutput: appendLog });
      if (tarRes.code !== 0) {
        return {
          ok: false,
          exitCode: tarRes.code,
          summary: "Falló la extracción del paquete fuente",
          errorSnippet: extractErrorSnippet(tarRes.stderr, tarRes.stdout),
        };
      }
      const script = findInstallScriptRecursive(extractDir);
      if (!script) {
        return {
          ok: false,
          exitCode: 1,
          summary: "tools/install.mjs no encontrado en el paquete fuente",
          errorSnippet: `No se encontró tools/install.mjs dentro del archivo extraído de ${tagName}.`,
        };
      }
      preparedInstallScript = script;
      return { ok: true, summary: `Paquete fuente ${tagName} descargado y extraído` };
    });

    let installRes = { ok: false };
    try {
      if (!syncRes.ok) {
        skipStep("mod-install", "Omitido: falló la obtención/verificación del release o repositorio");
      } else {
        installRes = await runStep("mod-install", async () => {
          const defaultTargetDir = updaterEnv.HERDR_APP_HOME || path.join(homeDir, ".config", "herdr-app");
          const isCustomTarget = path.resolve(resolvedTargetDir).toLowerCase() !== path.resolve(defaultTargetDir).toLowerCase();
          const installEnv = { HERDR_APP_HOME: resolvedTargetDir };
          const explicitAgentArgs = [];
          if (isCustomTarget && Array.isArray(extraHomes)) {
            for (const h of extraHomes) {
              if (typeof h === "string" && h.trim()) {
                explicitAgentArgs.push("--agent-dir", h.trim());
              }
            }
          }

          if (preparedStrategy === "github-release-binary" && preparedInstallerPath) {
            appendLog(`Ejecutando instalador oficial verificado en ${resolvedTargetDir} (customTarget=${isCustomTarget})…\n`);
            const args = ["--skip-herdr"];
            if (isCustomTarget) args.push("--target", resolvedTargetDir);
            args.push(...explicitAgentArgs);
            const res = await tracedExecCmd(preparedInstallerPath, args, {
              env: installEnv,
              timeoutMs: 5 * 60_000,
              onOutput: appendLog,
            });
            if (res.code !== 0) {
              return {
                ok: false,
                exitCode: res.code,
                errorSnippet: extractErrorSnippet(res.stderr, res.stdout),
              };
            }
            return { ok: true, summary: "Layout, temas, mods y extensiones instalados (instalador oficial)" };
          }

          if (!preparedInstallScript || !fs.existsSync(preparedInstallScript)) {
            return {
              ok: false,
              exitCode: 1,
              errorSnippet: "No se pudo resolver tools/install.mjs para instalar Thiscloud Mod Herdr.",
            };
          }
          appendLog(`Instalando Thiscloud Mod en ${resolvedTargetDir} via ${preparedInstallScript} (customTarget=${isCustomTarget})…\n`);
          const scriptArgs = [preparedInstallScript];
          if (isCustomTarget) scriptArgs.push("--target", resolvedTargetDir);
          scriptArgs.push(...explicitAgentArgs);
          const res = await tracedExecCmd(process.execPath, scriptArgs, {
            env: installEnv,
            timeoutMs: 5 * 60_000,
            onOutput: appendLog,
          });
          if (res.code !== 0) {
            return { ok: false, exitCode: res.code, errorSnippet: extractErrorSnippet(res.stderr, res.stdout) };
          }
          return { ok: true, summary: "Layout, temas, mods y extensiones instalados" };
        });
      }
    } finally {
      if (modWorkDir) {
        try {
          fs.rmSync(modWorkDir, { recursive: true, force: true });
        } catch {
          // Best-effort temp cleanup.
        }
      }
    }

    if (!installRes.ok) {
      skipStep("mod-herdr-check", "Omitido: falló la instalación del mod");
    } else {
      await runStep("mod-herdr-check", async () => {
        const herdrBin = resolveHerdrAppBinary({
          homeDir,
          env: updaterEnv,
          platform: effectivePlatform,
        });
        const checkEnv = { HERDR_APP_HOME: resolvedTargetDir };
        const checked = [];
        let headlessFallbackReason = null;
        for (const modName of THISCLOUD_MOD_CHECK_DIRS) {
          const modDir = path.join(resolvedTargetDir, "mods", modName);
          const checkRes = await tracedExecCmd(herdrBin, ["check", modDir], { env: checkEnv, onOutput: appendLog });
          if (checkRes.code !== 0) {
            const combinedOut = `${checkRes.stderr || ""}\n${checkRes.stdout || ""}`;
            if (checkRes.code === 127 || isHeadlessHerdrCheckFailure(combinedOut)) {
              headlessFallbackReason = extractErrorSnippet(checkRes.stderr, checkRes.stdout);
              break;
            }
            return {
              ok: false,
              exitCode: checkRes.code,
              summary: `Falló herdr-app check en ${modName}`,
              errorSnippet: extractErrorSnippet(checkRes.stderr, checkRes.stdout),
            };
          }
          checked.push(modName);
        }
        if (headlessFallbackReason) {
          appendLog(
            `AVISO: herdr-app check no disponible en entorno headless (${headlessFallbackReason}); ejecutando validación estática ESM (node --check) e integridad en los 3 mods…\n`,
          );
          const staticChecked = [];
          for (const modName of THISCLOUD_MOD_CHECK_DIRS) {
            const entryFile = path.join(resolvedTargetDir, "mods", modName, "main.js");
            if (!fs.existsSync(entryFile)) {
              return {
                ok: false,
                exitCode: 1,
                summary: `Falta main.js en ${modName}`,
                errorSnippet: `No se encontró ${entryFile} tras la instalación.`,
              };
            }
            const synRes = await tracedExecCmd(process.execPath, ["--check", entryFile], { onOutput: appendLog });
            if (synRes.code !== 0) {
              return {
                ok: false,
                exitCode: synRes.code,
                summary: `Error de sintaxis en ${modName}`,
                errorSnippet: extractErrorSnippet(synRes.stderr, synRes.stdout),
              };
            }
            staticChecked.push(modName);
          }
          return {
            ok: true,
            summary: `${staticChecked.join(", ")} validados (validación estática ESM · entorno headless)`,
          };
        }
        return { ok: true, summary: `${checked.join(", ")} validados` };
      });
    }
  }

  // --- ENGRAM STEPS ---
  const resolveRuntimeBin = async (binName) => {
    if (typeof deps.resolveBinary === "function") {
      return (await deps.resolveBinary(binName)) || "";
    }
    // Fail closed when a test injects a mock execCmd without resolveBinary so
    // unit tests can NEVER resolve and mutate a real host binary on PATH.
    if (typeof deps.execCmd === "function" && !deps.env) {
      return "";
    }
    return resolveExecutableInEnvPath(binName, updaterEnv, effectivePlatform) || "";
  };

  if (findStep("engram-backup")) {
    const engramBin = await resolveRuntimeBin("engram");
    if (!engramBin) {
      skipStep("engram-backup", "engram no encontrado en PATH");
      skipStep("engram-build", "engram no encontrado en PATH");
      skipStep("engram-restart", "engram no encontrado en PATH");
    } else {
      let engramReal = engramBin;
      try {
        engramReal = fs.realpathSync(engramBin);
      } catch {
        engramReal = engramBin;
      }
      const backupDir = path.join(homeDir, ".engram-backups", stamp);

      const backupRes = await runStep("engram-backup", async () => {
        fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
        try {
          fs.copyFileSync(engramReal, path.join(backupDir, "engram-prev"));
        } catch {
          // Non-fatal if binary cannot be copied.
        }
        const dbPath = path.join(homeDir, ".engram", "engram.db");
        if (!fs.existsSync(dbPath)) {
          appendLog("No existe engram.db local; backup binario listo.\n");
          return { ok: true, summary: "Binario respaldado (sin DB local)" };
        }
        const backupDb = path.join(backupDir, "engram.db");
        return backupAndVerifySqliteDb(dbPath, backupDb, {
          execCmd: tracedExecCmd,
          onOutput: appendLog,
          sqliteModuleLoader: deps.sqliteModuleLoader,
          env: updaterEnv,
          platform: effectivePlatform,
          resolveBinary: resolveRuntimeBin,
        });
      });

      const checkEngramHealth = async () => {
        if (fetchFn) {
          try {
            const resp = await fetchFn("http://127.0.0.1:7437/health", {
              signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(2000) : undefined,
            });
            return Boolean(resp?.ok);
          } catch {
            return false;
          }
        }
        const health = await execCmd("curl", ["-sf", "-m", "2", "http://127.0.0.1:7437/health"]);
        return health.code === 0;
      };

      let engramDaemonWasRunning = false;

      if (!backupRes.ok) {
        skipStep("engram-build", "Omitido: falló backup SQLite");
        skipStep("engram-restart", "Omitido: no se compiló Engram");
      } else {
        const buildRes = await runStep("engram-build", async () => {
          const goBin = await resolveRuntimeBin("go");
          if (!goBin) {
            return {
              ok: false,
              exitCode: 1,
              summary: "Go no encontrado en PATH",
              errorSnippet: "No se encontró el compilador Go en PATH para compilar Engram main (instalá Go desde https://go.dev/dl/ o actualizá Engram desde GitHub Releases).",
              hint: "En Windows podés instalar Go con `winget install GoLang.Go` y reabrir Herdr.",
            };
          }
          const gitBin = await resolveRuntimeBin("git");
          if (!gitBin) {
            return {
              ok: false,
              exitCode: 1,
              summary: "Git no encontrado en PATH",
              errorSnippet: "No se encontró Git en PATH para clonar Engram main (instalá Git desde https://git-scm.com/).",
              hint: "En Windows podés instalar Git con `winget install Git.Git` y reabrir Herdr.",
            };
          }
          const srcDir = path.join(tmpDir, "engram-main-src");
          const outBin = path.join(
            tmpDir,
            `engram-main-${process.pid}${effectivePlatform === "win32" ? ".exe" : ""}`,
          );
          if (fs.existsSync(path.join(srcDir, ".git"))) {
            const fetchRes = await tracedExecCmd("git", ["-C", srcDir, "fetch", "--depth=1", "origin", "main"], { onOutput: appendLog });
            if (fetchRes.code !== 0) {
              return { ok: false, exitCode: fetchRes.code, errorSnippet: extractErrorSnippet(fetchRes.stderr, fetchRes.stdout) };
            }
            const coRes = await tracedExecCmd("git", ["-C", srcDir, "checkout", "-q", "main"], { onOutput: appendLog });
            if (coRes.code !== 0) {
              return { ok: false, exitCode: coRes.code, errorSnippet: extractErrorSnippet(coRes.stderr, coRes.stdout) };
            }
            const rstRes = await tracedExecCmd("git", ["-C", srcDir, "reset", "--hard", "origin/main"], { onOutput: appendLog });
            if (rstRes.code !== 0) {
              return { ok: false, exitCode: rstRes.code, errorSnippet: extractErrorSnippet(rstRes.stderr, rstRes.stdout) };
            }
          } else {
            fs.rmSync(srcDir, { recursive: true, force: true });
            const cloneRes = await tracedExecCmd(
              "git",
              ["clone", "--depth=1", "--branch", "main", `https://github.com/${STACK_UPDATE_REPOS.engram}`, srcDir],
              { onOutput: appendLog },
            );
            if (cloneRes.code !== 0) {
              return { ok: false, exitCode: cloneRes.code, errorSnippet: extractErrorSnippet(cloneRes.stderr, cloneRes.stdout) };
            }
          }

          const shaRes = await tracedExecCmd("git", ["-C", srcDir, "rev-parse", "--short=7", "HEAD"]);
          const sha = shaRes.code === 0 ? shaRes.stdout.trim() : "main";
          const tagRes = await tracedExecCmd("git", ["-C", srcDir, "describe", "--tags", "--abbrev=0"]);
          let baseVer = tagRes.code === 0 ? tagRes.stdout.trim().replace(/^v/, "") : "";
          if (!baseVer) {
            const lsRemoteTags = await tracedExecCmd("git", ["-C", srcDir, "ls-remote", "--tags", "--refs", "origin"]);
            baseVer = (lsRemoteTags.code === 0 ? parseLatestSemverTagFromLsRemote(lsRemoteTags.stdout) : null) || "3.9.0";
          }
          const ver = `${baseVer}-main.${sha}`;

          const goRes = await tracedExecCmd(
            "go",
            ["build", "-trimpath", "-ldflags", `-s -w -X main.version=${ver}`, "-o", outBin, "./cmd/engram"],
            { cwd: srcDir, env: { GOTOOLCHAIN: "auto" }, onOutput: appendLog },
          );
          if (goRes.code !== 0) {
            return { ok: false, exitCode: goRes.code, errorSnippet: extractErrorSnippet(goRes.stderr, goRes.stdout) };
          }

          const verCheck = await tracedExecCmd(outBin, ["--version"], { onOutput: appendLog });
          if (verCheck.code !== 0) {
            return { ok: false, exitCode: verCheck.code, errorSnippet: extractErrorSnippet(verCheck.stderr, verCheck.stdout) };
          }

          if (effectivePlatform === "win32") {
            const psRes = await tracedExecCmd(engramReal, ["ps"], { timeoutMs: 5000 }).catch(() => null);
            const psOut = `${psRes?.stdout ?? ""} ${psRes?.stderr ?? ""}`.toLowerCase();
            engramDaemonWasRunning = Boolean(
              (psRes?.code === 0 && /\brunning\b/.test(psOut) && !/\bnot running\b/.test(psOut))
              || (await checkEngramHealth()),
            );
            if (engramDaemonWasRunning) {
              appendLog("Deteniendo daemon HTTP de Engram en Windows antes de reemplazar el binario…\n");
              await tracedExecCmd(engramReal, ["stop"], { timeoutMs: 8000, onOutput: appendLog }).catch(() => null);
            }
          }

          replaceBinarySafely(outBin, engramReal, { platform: effectivePlatform });
          try {
            fs.unlinkSync(outBin);
          } catch {
            // ignore
          }
          return { ok: true, summary: `Compilado e instalado engram ${ver}` };
        });

        if (!buildRes.ok) {
          skipStep("engram-restart", "Omitido: falló compilación de Engram");
        } else {
          await runStep("engram-restart", async () => {
            const waitHealthy = async () => {
              for (let i = 0; i < 15; i += 1) {
                if (await checkEngramHealth()) return true;
                await sleep(700);
              }
              return false;
            };

            if (effectivePlatform === "linux") {
              const unitCheck = await tracedExecCmd("systemctl", ["--user", "list-unit-files", "engram-serve.service"]);
              if (unitCheck.code === 0 && unitCheck.stdout.includes("engram-serve.service")) {
                const restartRes = await tracedExecCmd("systemctl", ["--user", "restart", "engram-serve.service"], { onOutput: appendLog });
                if (restartRes.code !== 0) {
                  return { ok: false, exitCode: restartRes.code, errorSnippet: extractErrorSnippet(restartRes.stderr, restartRes.stdout) };
                }
                if (!(await waitHealthy())) {
                  return {
                    ok: false,
                    exitCode: 1,
                    summary: "engram-serve no respondió /health",
                    errorSnippet: "El servicio engram-serve.service reinició pero http://127.0.0.1:7437/health no respondió a tiempo.",
                  };
                }
                return { ok: true, summary: "engram-serve reiniciado y saludable" };
              }
            }

            // On non-systemd hosts (Windows, macOS, Linux without engram-serve.service),
            // only restart the HTTP daemon if one was already active (never spawn one unexpectedly for stdio-only MCP users).
            if (!engramDaemonWasRunning) {
              const psRes = await tracedExecCmd(engramReal, ["ps"], { timeoutMs: 5000 }).catch(() => null);
              const psOut = `${psRes?.stdout ?? ""} ${psRes?.stderr ?? ""}`.toLowerCase();
              engramDaemonWasRunning = Boolean(
                psRes?.code === 0 && /\brunning\b/.test(psOut) && !/\bnot running\b/.test(psOut),
              );
            }
            if (!engramDaemonWasRunning) {
              return { ok: true, skipped: true, summary: "Sin daemon HTTP local de Engram activo" };
            }

            const restartRes = await tracedExecCmd(engramReal, ["restart"], { timeoutMs: 15_000, onOutput: appendLog });
            if (restartRes.code !== 0) {
              const runRes = await tracedExecCmd(engramReal, ["run", "-d"], { timeoutMs: 15_000, onOutput: appendLog });
              if (runRes.code !== 0) {
                return { ok: false, exitCode: runRes.code, errorSnippet: extractErrorSnippet(runRes.stderr, runRes.stdout) };
              }
            }
            if (!(await waitHealthy())) {
              return {
                ok: false,
                exitCode: 1,
                summary: "engram no respondió /health",
                errorSnippet: "El daemon de Engram reinició pero http://127.0.0.1:7437/health no respondió a tiempo.",
              };
            }
            return { ok: true, summary: "engram reiniciado y saludable" };
          });
        }
      }
    }
  }

  // --- EXTENSIONS-ONLY STEPS (`pi update --extensions` / `gentle-shell update --extensions`) ---
  if (findStep("home-default-extensions")) {
    await runStep("home-default-extensions", async () => {
      const extRes = await tracedExecCmd("gentle-shell", ["--isolated", "update", "--extensions"], { onOutput: appendLog });
      const updated = parseUpdatedPackagesFromOutput(extRes.stdout, "principal");
      state.packagesUpdated.push(...updated);
      if (extRes.code !== 0) {
        return { ok: false, exitCode: extRes.code, errorSnippet: extractErrorSnippet(extRes.stderr, extRes.stdout) };
      }
      return {
        ok: true,
        summary: updated.length > 0
          ? `${updated.length} paquete${updated.length === 1 ? "" : "s"} actualizado${updated.length === 1 ? "" : "s"}`
          : "Extensiones al día",
      };
    });

    for (const step of state.steps.filter((s) => s.id.startsWith("home-extra-"))) {
      await runStep(step.id, async () => {
        if (!step.homePath || !fs.existsSync(step.homePath)) {
          return { ok: true, skipped: true, summary: "Directorio del home no existe" };
        }
        const extRes = await tracedExecCmd("gentle-shell", ["--home", step.homePath, "update", "--extensions"], { onOutput: appendLog });
        const updated = parseUpdatedPackagesFromOutput(extRes.stdout, step.homeLabel || "extra");
        state.packagesUpdated.push(...updated);
        if (extRes.code !== 0) {
          return { ok: false, exitCode: extRes.code, errorSnippet: extractErrorSnippet(extRes.stderr, extRes.stdout) };
        }
        return {
          ok: true,
          summary: updated.length > 0
            ? `${updated.length} paquete${updated.length === 1 ? "" : "s"} actualizado${updated.length === 1 ? "" : "s"}`
            : "Extensiones al día",
        };
      });
    }

    const piStep = findStep("home-pi-extensions");
    if (piStep) {
      await runStep("home-pi-extensions", async () => {
        if (!piStep.homePath || !fs.existsSync(piStep.homePath)) {
          return { ok: true, skipped: true, summary: "Home Pi no existe" };
        }
        const extRes = await tracedExecCmd("pi", ["update", "--extensions"], {
          env: { PI_CODING_AGENT_DIR: piStep.homePath },
          onOutput: appendLog,
        });
        const updated = parseUpdatedPackagesFromOutput(extRes.stdout, "pi");
        state.packagesUpdated.push(...updated);
        if (extRes.code !== 0) {
          return { ok: false, exitCode: extRes.code, errorSnippet: extractErrorSnippet(extRes.stderr, extRes.stdout) };
        }
        return {
          ok: true,
          summary: updated.length > 0
            ? `${updated.length} paquete${updated.length === 1 ? "" : "s"} actualizado${updated.length === 1 ? "" : "s"}`
            : "Extensiones al día",
        };
      });
    }
  }

  // --- GENTLE SHELL / PI / EXTENSIONS STEPS ---
  if (findStep("gentle-shell-upgrade")) {
    await runStep("gentle-shell-upgrade", async () => {
      const hasExpectedTarget = Boolean(
        (expectShellSha && HEX_SHA_RE.test(expectShellSha))
        || (expectGentleAiSha && HEX_SHA_RE.test(expectGentleAiSha)),
      );
      const beforeChannel = readChannelCommits(homeDir);
      let attempt = 0;
      let res = null;
      while (true) {
        appendLog(
          attempt === 0
            ? "Ejecutando gentle-shell upgrade --channel main (compila Gentle AI y empaqueta Gentle Shell si hubo cambios)…\n"
            : `Reintentando gentle-shell upgrade --channel main (intento ${attempt}/${cdnMaxRetries})…\n`,
        );
        res = await tracedExecCmd("gentle-shell", ["upgrade", "--channel", "main"], {
          timeoutMs: 20 * 60_000,
          onOutput: appendLog,
        });
        if (res.code !== 0) {
          return { ok: false, exitCode: res.code, errorSnippet: extractErrorSnippet(res.stderr, res.stdout) };
        }
        if (!hasExpectedTarget) {
          return { ok: true, summary: "Gentle Shell y Gentle AI actualizados a main" };
        }
        const ch = readChannelCommits(homeDir);
        // Satisfied if component reached the UI's expected SHA OR advanced beyond its pre-upgrade commit
        // (handles the case where an even newer commit landed on main between UI check and upgrade).
        const shellOk = matchesExpectedSha(ch.shellCommit, expectShellSha)
          || Boolean(ch.shellCommit && beforeChannel.shellCommit && ch.shellCommit !== beforeChannel.shellCommit);
        const aiOk = matchesExpectedSha(ch.gentleAiCommit, expectGentleAiSha)
          || Boolean(ch.gentleAiCommit && beforeChannel.gentleAiCommit && ch.gentleAiCommit !== beforeChannel.gentleAiCommit);
        if (shellOk && aiOk) {
          return { ok: true, summary: "Gentle Shell y Gentle AI actualizados a main" };
        }
        if (attempt >= cdnMaxRetries) {
          const lagging = [];
          if (!shellOk) lagging.push(`Gentle Shell (${(ch.shellCommit || "?").slice(0, 12)} ≠ ${expectShellSha.slice(0, 12)})`);
          if (!aiOk) lagging.push(`Gentle AI (${(ch.gentleAiCommit || "?").slice(0, 12)} ≠ ${expectGentleAiSha.slice(0, 12)})`);
          const msg = `La caché CDN anónima de GitHub todavía no reflejó el commit nuevo para ${lagging.join(" y ")}. Esperá ~1 minuto y reintentá.`;
          appendLog(`AVISO CDN: ${msg}\n`);
          return {
            ok: false,
            exitCode: 75,
            summary: "Caché CDN de GitHub demorada (reintentá en 1 min)",
            errorSnippet: msg,
          };
        }
        attempt += 1;
        const waitSec = Math.max(1, Math.round(cdnRetryDelayMs / 1000));
        appendLog(`La caché CDN de GitHub todavía sirve un commit anterior; reintentando en ${waitSec}s (${attempt}/${cdnMaxRetries})…\n`);
        flushState(true);
        await sleep(cdnRetryDelayMs);
      }
    });

    await runStep("gentle-shell-update", async () => {
      const res = await tracedExecCmd("gentle-shell", ["update"], { onOutput: appendLog });
      if (res.code !== 0) {
        return { ok: false, exitCode: res.code, errorSnippet: extractErrorSnippet(res.stderr, res.stdout) };
      }
      return { ok: true, summary: "Paquete gentle-pi y runtime Pi actualizados" };
    });

    await runStep("home-default-setup", async () => {
      const setupRes = await tracedExecCmd("gentle-shell", ["--isolated", "setup"], { onOutput: appendLog });
      const extRes = await tracedExecCmd("gentle-shell", ["--isolated", "update", "--extensions"], { onOutput: appendLog });
      state.packagesUpdated.push(...parseUpdatedPackagesFromOutput(extRes.stdout, "principal"));
      if (setupRes.code !== 0) {
        return { ok: false, exitCode: setupRes.code, errorSnippet: extractErrorSnippet(setupRes.stderr, setupRes.stdout) };
      }
      if (extRes.code !== 0) {
        return { ok: false, exitCode: extRes.code, errorSnippet: extractErrorSnippet(extRes.stderr, extRes.stdout) };
      }
      return { ok: true, summary: "Setup y extensiones al día" };
    });

    for (const step of state.steps.filter((s) => s.id.startsWith("home-extra-"))) {
      await runStep(step.id, async () => {
        if (!step.homePath || !fs.existsSync(step.homePath)) {
          return { ok: true, skipped: true, summary: "Directorio del home no existe" };
        }
        const setupRes = await tracedExecCmd("gentle-shell", ["--home", step.homePath, "setup"], { onOutput: appendLog });
        const extRes = await tracedExecCmd("gentle-shell", ["--home", step.homePath, "update", "--extensions"], { onOutput: appendLog });
        state.packagesUpdated.push(...parseUpdatedPackagesFromOutput(extRes.stdout, step.homeLabel || "extra"));
        if (setupRes.code !== 0) {
          return { ok: false, exitCode: setupRes.code, errorSnippet: extractErrorSnippet(setupRes.stderr, setupRes.stdout) };
        }
        if (extRes.code !== 0) {
          return { ok: false, exitCode: extRes.code, errorSnippet: extractErrorSnippet(extRes.stderr, extRes.stdout) };
        }
        return { ok: true, summary: "Setup y extensiones al día" };
      });
    }

    await runStep("gentle-ai-sync", async () => {
      const aiEnv = (typeof deps.resolveBinary === "function" || (typeof deps.execCmd === "function" && !deps.env))
        ? {}
        : updaterEnv;
      const aiResolved = resolveGentleAiBinaryWithSource(homeDir, aiEnv, effectivePlatform);
      let gentleAiBin = aiResolved.path;
      if (!gentleAiBin) {
        gentleAiBin = await resolveRuntimeBin("gentle-ai");
      }
      if (!gentleAiBin) {
        return { ok: true, skipped: true, summary: "gentle-ai gestionado por Gentle Shell (sin binario global aparte)" };
      }
      const syncRes = await tracedExecCmd(gentleAiBin, ["sync"], { onOutput: appendLog });
      if (syncRes.code !== 0) {
        return { ok: false, exitCode: syncRes.code, errorSnippet: extractErrorSnippet(syncRes.stderr, syncRes.stdout) };
      }
      return { ok: true, summary: "Agentes y reglas sincronizados" };
    });
  }

  // --- FINALIZE: clean jiti cache, sweep dead desktop/ orphans, safely stop idle voice_server, safe /reload of idle/done sessions, probe final versions & enrich release notes ---
  await runStep("finalize-versions", async () => {
    const discoveredHomes = [...new Set([
      path.join(homeDir, ".gentle-shell", "agent"),
      vanillaPiDir,
      ...(Array.isArray(homes) ? homes.filter((h) => typeof h === "string" && h.trim()) : []),
    ])];
    const cleanupRes = await cleanupPostUpdateRuntimeState({
      homeDir,
      agentDirs: discoveredHomes,
      targetDir: resolvedTargetDir,
      platform: effectivePlatform,
      skipVoiceRestart: normalizedScope === "engram" || Boolean(deps.execCmd) || isSandboxTargetDir(resolvedTargetDir),
    });
    state.postUpdateCleanup = cleanupRes;
    if (
      cleanupRes.jitiCleared
      || cleanupRes.desktopSwept > 0
      || cleanupRes.attachmentsPruned > 0
      || cleanupRes.voiceStopped > 0
      || cleanupRes.voiceSkippedBusy > 0
    ) {
      appendLog(
        `[OK] limpieza post-actualización: jiti=${cleanupRes.jitiCleared ? "limpia" : "sin cambios"}, `
          + `desktopHuérfanos=${cleanupRes.desktopSwept}, adjuntosPodados=${cleanupRes.attachmentsPruned}, `
          + `voiceDetenidos=${cleanupRes.voiceStopped}, voiceOcupadosOmitidos=${cleanupRes.voiceSkippedBusy}\n`,
      );
    }

    // Apply our non-destructive AGENTS.md §4.5 reload policy: only send `/reload` to idle/done
    // Gentle Shell / Pi sessions via `hc`, NEVER interrupting working sessions.
    let reloadSuffix = "";
    if (normalizedScope !== "engram") {
      try {
        const lsRes = await tracedExecCmd("hc", ["ls", "--json"], { timeoutMs: 5000 });
        if (lsRes.code === 0 && lsRes.stdout) {
          const { eligible, skippedWorking } = parseHcSessionsForSafeReload(lsRes.stdout);
          const reloaded = [];
          for (const sess of eligible) {
            const sendRes = await tracedExecCmd("hc", ["send", sess.address, "/reload"], { timeoutMs: 5000 }).catch(() => null);
            if (sendRes?.code === 0) {
              reloaded.push(sess.address);
              appendLog(`Recargada sesión ${sess.address} (${sess.status}): /reload enviado.\n`);
            }
          }
          const skippedAddrs = skippedWorking.map((s) => s.address);
          if (skippedAddrs.length > 0) {
            appendLog(`Sesiones activas omitidas para no interrumpir trabajo: ${skippedAddrs.join(", ")}.\n`);
          }
          if (reloaded.length > 0 || skippedAddrs.length > 0) {
            state.sessionsReloaded = { reloaded, skippedWorking: skippedAddrs };
            const reloadParts = [];
            if (reloaded.length > 0) reloadParts.push(`${reloaded.length} recargada${reloaded.length === 1 ? "" : "s"}`);
            if (skippedAddrs.length > 0) reloadParts.push(`${skippedAddrs.length} activa${skippedAddrs.length === 1 ? "" : "s"} omitida${skippedAddrs.length === 1 ? "" : "s"}`);
            reloadSuffix = ` · sesiones: ${reloadParts.join(", ")}`;
          }
        }
      } catch {
        // Non-fatal if `hc` is unavailable on this host.
      }
    }

    if (normalizedScope === "thiscloud-mod") {
      const afterMod = await probeThiscloudModVersion(execCmd, resolvedTargetDir, resolvedModRepo);
      state.afterVersions = {
        thiscloudMod: afterMod.label,
        thiscloudModVersion: afterMod.version,
        thiscloudModCommit: afterMod.commit,
      };
      const label = `${afterMod.label ? `Thiscloud Mod ${afterMod.label}` : "Thiscloud Mod verificado"}${reloadSuffix}`;
      appendLog(`Versión final instalada: ${label}\n`);
      return { ok: true, summary: label };
    }
    if (normalizedScope === "extensions") {
      const count = state.packagesUpdated.length;
      const summary = `${count > 0
        ? `${count} paquete${count === 1 ? "" : "s"} actualizado${count === 1 ? "" : "s"} · caché jiti limpia`
        : "Extensiones verificadas · caché jiti limpia"}${reloadSuffix}`;
      appendLog(`${summary}\n`);
      return { ok: true, summary };
    }
    state.afterVersions = await probeInstalledVersions(execCmd, homeDir);

    // Fetch exact release notes for any component whose commit changed (keeping pre-fetched notes as fallback)
    const pairs = [
      ["gentleShell", STACK_UPDATE_REPOS.gentleShell, state.beforeVersions?.shellCommit, state.afterVersions?.shellCommit],
      ["gentleAi", STACK_UPDATE_REPOS.gentleAi, state.beforeVersions?.gentleAiCommit, state.afterVersions?.gentleAiCommit],
      ["engram", STACK_UPDATE_REPOS.engram, state.beforeVersions?.engramCommit, state.afterVersions?.engramCommit],
    ];
    await Promise.all(
      pairs.map(async ([key, repo, fromSha, toSha]) => {
        if (!toSha) return;
        const notes = await fetchCompareNotes(execCmd, repo, fromSha, toSha);
        if (notes) {
          state.releaseNotes[key] = notes;
        }
      }),
    );

    const parts = [
      state.afterVersions.gentleShell ? `gentle-shell ${state.afterVersions.gentleShell}` : null,
      state.afterVersions.pi ? `pi ${state.afterVersions.pi}` : null,
      state.afterVersions.engram ? `engram ${state.afterVersions.engram}` : null,
    ].filter(Boolean);
    const summaryText = `${parts.join(" · ") || "Versiones verificadas"}${reloadSuffix}`;
    appendLog(`Versiones finales: ${summaryText}\n`);
    return { ok: true, summary: summaryText };
  });

  state.status = deriveFinalRunStatus(state.steps);
  state.finishedAt = nowIso();
  state.currentStepId = null;
  state.currentStepLabel = null;
  const totalDurationMs = Math.max(0, Date.now() - runStartMs);
  const failedList = state.steps.filter((s) => s.status === "failed");
  const skippedList = state.steps.filter((s) => s.status === "skipped");
  const sessReloaded = state.sessionsReloaded?.reloaded || [];
  const sessSkipped = state.sessionsReloaded?.skippedWorking || [];
  const postClean = state.postUpdateCleanup || {};
  appendLog(
    [
      "",
      "===== RUN SUMMARY =====",
      `status=${state.status} exitCode=${state.status === "completed" ? 0 : 1} duration=${totalDurationMs}ms`,
      `before=${JSON.stringify(state.beforeVersions || {})}`,
      `after=${JSON.stringify(state.afterVersions || {})}`,
      `sessions=reloaded:${sessReloaded.length > 0 ? sessReloaded.join(",") : "none"} skippedWorking:${sessSkipped.length > 0 ? sessSkipped.join(",") : "none"}`,
      `cleanup=jiti:${Boolean(postClean.jitiCleared)} desktopSwept:${postClean.desktopSwept ?? 0} attachmentsPruned:${postClean.attachmentsPruned ?? 0} voiceStopped:${postClean.voiceStopped ?? 0} voiceSkippedBusy:${postClean.voiceSkippedBusy ?? 0}`,
      `failedSteps=${failedList.length > 0 ? failedList.map((s) => `${s.id}(exit=${s.exitCode}): ${s.errorSnippet || s.summary}`).join(" | ") : "none"}`,
      `skippedSteps=${skippedList.length > 0 ? skippedList.map((s) => `${s.id}: ${s.summary}`).join(" | ") : "none"}`,
      `logPath=${logPath}`,
      "=======================",
      "",
    ].join("\n"),
  );
  flushPendingLogFragment();
  clearPendingFlushTimer();
  flushState(true);
  if (logFd !== null) {
    try {
      fs.closeSync(logFd);
    } catch {
      // ignore
    }
    logFd = null;
  }

  return {
    ok: state.status === "completed",
    status: state.status,
    exitCode: state.status === "completed" ? 0 : 1,
    state,
  };
}

function parseCliArgs(argv) {
  const opts = {
    scope: "all",
    checkExtensions: false,
    stateFile: null,
    logDir: null,
    notesFile: null,
    repoRoot: null,
    targetDir: null,
    modReleaseApiUrl: null,
    expectShellSha: null,
    expectGentleAiSha: null,
    extraHomes: [],
    hasExplicitHomes: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check-extensions") opts.checkExtensions = true;
    else if (arg === "--probe-versions") opts.probeVersions = true;
    else if (arg === "--scope") opts.scope = argv[++i] || "all";
    else if (arg === "--state-file") opts.stateFile = argv[++i] || null;
    else if (arg === "--log-dir") opts.logDir = argv[++i] || null;
    else if (arg === "--notes-file") opts.notesFile = argv[++i] || null;
    else if (arg === "--repo-root") opts.repoRoot = argv[++i] || null;
    else if (arg === "--target") opts.targetDir = argv[++i] || null;
    else if (arg === "--mod-release-api-url") opts.modReleaseApiUrl = argv[++i] || null;
    else if (arg === "--expect-shell-sha") opts.expectShellSha = argv[++i] || null;
    else if (arg === "--expect-ai-sha") opts.expectGentleAiSha = argv[++i] || null;
    else if (arg === "--extra-home") {
      const val = argv[++i];
      if (val) {
        opts.extraHomes.push(val);
        opts.hasExplicitHomes = true;
      }
    }
  }
  return opts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const cli = parseCliArgs(process.argv.slice(2));
  if (cli.checkExtensions) {
    const extResult = await checkExtensionPackageUpdates();
    process.stdout.write(`${JSON.stringify(extResult)}\n`);
    process.exit(0);
  }
  if (cli.probeVersions) {
    const probeResult = await probeLocalStackVersions();
    process.stdout.write(`${JSON.stringify(probeResult)}\n`);
    process.exit(0);
  }
  let prefetchedNotes = null;
  if (cli.notesFile && fs.existsSync(cli.notesFile)) {
    try {
      prefetchedNotes = JSON.parse(fs.readFileSync(cli.notesFile, "utf8"));
      fs.unlinkSync(cli.notesFile);
    } catch {
      prefetchedNotes = null;
    }
  }
  const result = await runStackUpdate({
    scope: cli.scope,
    stateFile: cli.stateFile,
    logDir: cli.logDir,
    repoRoot: cli.repoRoot,
    targetDir: cli.targetDir,
    modReleaseApiUrl: cli.modReleaseApiUrl,
    expectShellSha: cli.expectShellSha,
    expectGentleAiSha: cli.expectGentleAiSha,
    extraHomes: cli.hasExplicitHomes ? cli.extraHomes : null,
    prefetchedNotes,
  });
  process.exit(result.exitCode ?? (result.ok ? 0 : 1));
}
