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

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const STACK_UPDATE_RUN_SCHEMA = "thiscloud.stack-update-run/v1";
export const STACK_UPDATE_REPOS = Object.freeze({
  gentleShell: "Gentleman-Programming/gentle-shell",
  gentleAi: "Gentleman-Programming/gentle-ai",
  engram: "Gentleman-Programming/engram",
});

const STALE_LOCK_MS = 30 * 60 * 1000;
const MAX_RECENT_LOG_LINES = 200;
const FLUSH_THROTTLE_MS = 250;
const MAX_ERROR_SNIPPET_CHARS = 320;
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
  { execCmd, onOutput, sqliteModuleLoader = () => import("node:sqlite") } = {},
) {
  const escapedBackup = String(backupDb).replace(/'/g, "''");
  const whichSqlite = await execCmd("which", ["sqlite3"]);
  if (whichSqlite.code === 0) {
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
  const str = String(arg ?? "");
  const escaped = str.replace(/"/g, '""').replace(/%/g, "%%");
  return `"${escaped}"`;
}

function defaultSpawnCommand(cmd, args, { cwd, env, onOutput, timeoutMs = 0 } = {}) {
  return new Promise((resolve) => {
    const effectiveEnv = env || process.env;
    if (process.platform === "win32" && cmd === "which" && Array.isArray(args) && args.length > 0) {
      const resolved = resolveWindowsExecutable(args[0], effectiveEnv);
      resolve(resolved ? { code: 0, stdout: `${resolved}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "" });
      return;
    }
    let spawnCmd = cmd;
    let spawnArgs = args;
    let windowsVerbatimArguments = false;
    if (process.platform === "win32") {
      const resolved = resolveWindowsExecutable(cmd, effectiveEnv);
      if (resolved && /\.(cmd|bat)$/i.test(resolved)) {
        spawnCmd = getEnvCI(effectiveEnv, "ComSpec") || getEnvCI(process.env, "ComSpec") || "cmd.exe";
        const cmdLine = [resolved, ...(args || [])].map(quoteWindowsCmdToken).join(" ");
        spawnArgs = ["/d", "/s", "/c", `"${cmdLine}"`];
        windowsVerbatimArguments = true;
      } else if (resolved) {
        spawnCmd = resolved;
      }
    }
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

export function resolveActiveGentleAiBinary(homeDir) {
  try {
    const channelPath = path.join(homeDir, ".pi", "gentle-ai", "channel.json");
    if (fs.existsSync(channelPath)) {
      const ch = JSON.parse(fs.readFileSync(channelPath, "utf8"));
      const commit = typeof ch?.gentleAiCommit === "string" ? ch.gentleAiCommit.trim().toLowerCase() : "";
      if (/^[0-9a-f]{40}$/.test(commit)) {
        const binName = process.platform === "win32" ? "gentle-ai.exe" : "gentle-ai";
        const candidate = path.join(homeDir, ".pi", "gentle-ai", "main", "gentle-ai", commit, binName);
        if (fs.existsSync(candidate)) return candidate;
        if (binName !== "gentle-ai") {
          const fallback = path.join(homeDir, ".pi", "gentle-ai", "main", "gentle-ai", commit, "gentle-ai");
          if (fs.existsSync(fallback)) return fallback;
        }
      }
    }
  } catch {
    // Fall back to gentle-ai on PATH.
  }
  return "gentle-ai";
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
export function buildUpdaterEnv(
  baseEnv = process.env,
  homeDir = os.homedir(),
  fsImpl = fs,
  platform = process.platform,
) {
  const env = { ...(baseEnv || {}) };
  const isWin = platform === "win32";
  const pathMod = isWin ? path.win32 : path;
  const sep = isWin ? ";" : path.delimiter;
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

    candidates.push(
      pathMod.join(homeDir, "Library", "pnpm"),
      pathMod.join(homeDir, ".local", "bin"),
      pathMod.join(homeDir, ".npm-global", "bin"),
      pathMod.join(homeDir, ".volta", "bin"),
      pathMod.join(homeDir, ".bun", "bin"),
      pathMod.join(homeDir, "go", "bin"),
      pathMod.join(homeDir, ".cargo", "bin"),
      "/usr/local/go/bin",
    );
  }

  const extraEntries = [];
  for (const dir of candidates) {
    const key = isWin ? String(dir || "").toLowerCase() : dir;
    if (!dir || seen.has(key) || !dirExists(dir)) continue;
    seen.add(key);
    extraEntries.push(dir);
  }

  if (extraEntries.length > 0) {
    env[pathKey] = [...currentEntries, ...extraEntries].join(sep);
  }
  return env;
}

async function probeThiscloudModVersion(execCmd, targetDir, repoRoot) {
  let version = null;
  let commit = null;
  let resolvedRepo = repoRoot || null;
  if (targetDir) {
    try {
      const manifestPath = path.join(targetDir, ".thiscloud-mod-herdr-manifest.json");
      if (fs.existsSync(manifestPath)) {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
        if (typeof manifest?.version === "string" && manifest.version.trim()) version = manifest.version.trim();
        if (typeof manifest?.commit === "string" && manifest.commit.trim()) commit = manifest.commit.trim();
        if (!resolvedRepo && typeof manifest?.repoRoot === "string" && manifest.repoRoot.trim()) {
          resolvedRepo = manifest.repoRoot.trim();
        }
      }
    } catch {
      // Ignore unreadable manifest cleanly.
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
  if (!commit && resolvedRepo) {
    const rev = await execCmd("git", ["-C", resolvedRepo, "rev-parse", "--short", "HEAD"]);
    if (rev.code === 0 && rev.stdout.trim()) commit = rev.stdout.trim().split(/\r?\n/)[0];
  }
  const label = version ? `${version}${commit ? ` · ${commit}` : ""}` : commit || null;
  return { version, commit, label, repoRoot: resolvedRepo };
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
    expectShellSha = null,
    expectGentleAiSha = null,
  } = {},
  deps = {},
) {
  const effectivePlatform = deps.platform ?? process.platform;
  const rawExecCmd = deps.execCmd ?? defaultSpawnCommand;
  const updaterEnv = buildUpdaterEnv(deps.baseEnv ?? process.env, homeDir, fs, effectivePlatform);
  const execCmd = (cmd, args = [], opts = {}) =>
    rawExecCmd(cmd, args, { ...opts, env: { ...updaterEnv, ...(opts.env || {}) } });
  const pidAliveFn = deps.isProcessAlive ?? isProcessAlive;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const fetchFn = deps.fetchFn ?? (!deps.execCmd && typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null);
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
  const appendLog = (text) => {
    if (!text) return;
    lastLogWriteAt = Date.now();
    if (logFd !== null) {
      try {
        fs.writeSync(logFd, text);
      } catch {
        // Ignore write failures.
      }
    }
    const combined = `${pendingLogFragment}${text}`;
    const parts = combined.split(/\r?\n/);
    pendingLogFragment = parts.pop() ?? "";
    for (const raw of parts) {
      pushRecentLine(raw);
    }
    flushState(false);
  };

  const findStep = (id) => state.steps.find((s) => s.id === id);

  const runStep = async (id, fn) => {
    const step = findStep(id);
    if (!step) return { ok: true };
    step.status = "running";
    step.startedAt = new Date().toISOString();
    state.currentStepId = step.id;
    state.currentStepLabel = step.label;
    appendLog(`\n===== ${step.label} =====\n`);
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
      step.endedAt = new Date().toISOString();
      step.durationMs = Math.max(0, Date.now() - startMs);
      step.exitCode = typeof outcome?.exitCode === "number" ? outcome.exitCode : (outcome?.ok === false ? 1 : 0);
      if (outcome?.skipped) {
        step.status = "skipped";
        step.summary = outcome.summary || "Omitido";
      } else if (outcome?.ok === false || step.exitCode !== 0) {
        step.status = "failed";
        step.summary = outcome?.summary || `Falló (exit ${step.exitCode})`;
        step.errorSnippet = outcome?.errorSnippet || "Error durante la ejecución de esta etapa.";
      } else {
        step.status = "ok";
        step.summary = outcome?.summary || "Completado";
      }
      flushState(true);
      return { ok: step.status === "ok" || step.status === "skipped", status: step.status };
    } catch (err) {
      step.endedAt = new Date().toISOString();
      step.durationMs = Math.max(0, Date.now() - startMs);
      step.exitCode = 1;
      step.status = "failed";
      step.summary = "Error inesperado";
      step.errorSnippet = scrubLogLine(err instanceof Error ? err.message : String(err)).slice(0, MAX_ERROR_SNIPPET_CHARS);
      appendLog(`ERROR: ${step.errorSnippet}\n`);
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
    flushState(true);
  };

  appendLog(`Log: ${logPath}\n`);
  let resolvedModRepo = repoRoot || null;
  if (normalizedScope === "thiscloud-mod") {
    const beforeMod = await probeThiscloudModVersion(execCmd, resolvedTargetDir, resolvedModRepo);
    resolvedModRepo = beforeMod.repoRoot;
    state.beforeVersions = {
      thiscloudMod: beforeMod.label,
      thiscloudModVersion: beforeMod.version,
      thiscloudModCommit: beforeMod.commit,
    };
  } else {
    state.beforeVersions = await probeInstalledVersions(execCmd, homeDir);
  }
  flushState(true);

  // --- THISCLOUD MOD STEPS ---
  if (findStep("mod-git-sync")) {
    await runStep("mod-git-sync", async () => {
      if (!resolvedModRepo || !fs.existsSync(resolvedModRepo)) {
        return {
          ok: false,
          exitCode: 1,
          summary: "Repositorio local no encontrado",
          errorSnippet: "No se encontró el repositorio local de Thiscloud Mod Herdr en el manifiesto.",
        };
      }
      appendLog(`Repositorio local: ${resolvedModRepo}\n`);
      if (!fs.existsSync(path.join(resolvedModRepo, ".git"))) {
        appendLog("Sin carpeta .git; se instalará directamente desde la copia local.\n");
        return { ok: true, skipped: true, summary: "Sin Git · instalando desde copia local" };
      }
      const inside = await execCmd("git", ["-C", resolvedModRepo, "rev-parse", "--is-inside-work-tree"]);
      if (inside.code !== 0 || inside.stdout.trim() !== "true") {
        appendLog("El directorio no es un worktree Git válido; se omite git pull.\n");
        return { ok: true, skipped: true, summary: "No es worktree Git · copia local" };
      }
      const branchRes = await execCmd("git", ["-C", resolvedModRepo, "rev-parse", "--abbrev-ref", "HEAD"]);
      const branch = branchRes.code === 0 ? branchRes.stdout.trim() : "HEAD";
      const upstreamRes = await execCmd("git", ["-C", resolvedModRepo, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
      if (upstreamRes.code !== 0 || !upstreamRes.stdout.trim()) {
        appendLog(`Rama actual «${branch}» sin rama de rastreo (upstream). Se omite git pull y se instala el estado local actual.\n`);
        return { ok: true, skipped: true, summary: `Rama local ${branch} sin upstream · copia local` };
      }
      const upstream = upstreamRes.stdout.trim();
      const dirtyRes = await execCmd("git", ["-C", resolvedModRepo, "status", "--porcelain"]);
      if (dirtyRes.code === 0 && dirtyRes.stdout.trim()) {
        appendLog(`Hay cambios locales sin commitear en «${branch}». Se omite git pull y se instala el estado local actual.\n`);
        return { ok: true, skipped: true, summary: `Cambios locales en ${branch} · copia local` };
      }
      appendLog(`Sincronizando ${branch} desde ${upstream} (git pull --ff-only)…\n`);
      const pullRes = await execCmd("git", ["-C", resolvedModRepo, "pull", "--ff-only"], { onOutput: appendLog });
      if (pullRes.code !== 0) {
        return {
          ok: false,
          exitCode: pullRes.code,
          errorSnippet: extractErrorSnippet(pullRes.stderr, pullRes.stdout),
        };
      }
      return { ok: true, summary: `Sincronizado (${branch} ← ${upstream})` };
    });

    const installRes = await runStep("mod-install", async () => {
      if (!resolvedModRepo) {
        return {
          ok: false,
          exitCode: 1,
          errorSnippet: "No se pudo resolver el repositorio de Thiscloud Mod Herdr.",
        };
      }
      const primaryInstall = path.join(resolvedModRepo, "tools", "install.mjs");
      const legacyInstall = path.join(resolvedModRepo, "scripts", "install.mjs");
      const installScript = fs.existsSync(primaryInstall) ? primaryInstall : legacyInstall;
      if (!fs.existsSync(installScript)) {
        return {
          ok: false,
          exitCode: 1,
          errorSnippet: `No se encontró tools/install.mjs en ${resolvedModRepo}.`,
        };
      }
      appendLog(`Instalando Thiscloud Mod en ${resolvedTargetDir}…\n`);
      const res = await execCmd(process.execPath, [installScript, "--target", resolvedTargetDir], { onOutput: appendLog });
      if (res.code !== 0) {
        return { ok: false, exitCode: res.code, errorSnippet: extractErrorSnippet(res.stderr, res.stdout) };
      }
      return { ok: true, summary: "Layout, temas, mods y extensiones instalados" };
    });

    if (!installRes.ok) {
      skipStep("mod-herdr-check", "Omitido: falló la instalación del mod");
    } else {
      await runStep("mod-herdr-check", async () => {
        const panelDir = path.join(resolvedTargetDir, "mods", "thiscloud-gentle-panel");
        const tabsDir = path.join(resolvedTargetDir, "mods", "thiscloud-tabs");
        const checkEnv = { HERDR_APP_HOME: resolvedTargetDir };
        const p1 = await execCmd("herdr-app", ["check", panelDir], { env: checkEnv, onOutput: appendLog });
        if (p1.code !== 0) {
          return { ok: false, exitCode: p1.code, errorSnippet: extractErrorSnippet(p1.stderr, p1.stdout) };
        }
        const p2 = await execCmd("herdr-app", ["check", tabsDir], { env: checkEnv, onOutput: appendLog });
        if (p2.code !== 0) {
          return { ok: false, exitCode: p2.code, errorSnippet: extractErrorSnippet(p2.stderr, p2.stdout) };
        }
        return { ok: true, summary: "thiscloud-gentle-panel y thiscloud-tabs validados" };
      });
    }
  }

  // --- ENGRAM STEPS ---
  if (findStep("engram-backup")) {
    const whichEngram = await execCmd("which", ["engram"]);
    const engramBin = whichEngram.code === 0 ? whichEngram.stdout.trim().split(/\r?\n/)[0] : "";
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
          execCmd,
          onOutput: appendLog,
          sqliteModuleLoader: deps.sqliteModuleLoader,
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
          const srcDir = path.join(tmpDir, "engram-main-src");
          const outBin = path.join(
            tmpDir,
            `engram-main-${process.pid}${effectivePlatform === "win32" ? ".exe" : ""}`,
          );
          if (fs.existsSync(path.join(srcDir, ".git"))) {
            const fetchRes = await execCmd("git", ["-C", srcDir, "fetch", "--depth=1", "origin", "main"], { onOutput: appendLog });
            if (fetchRes.code !== 0) {
              return { ok: false, exitCode: fetchRes.code, errorSnippet: extractErrorSnippet(fetchRes.stderr, fetchRes.stdout) };
            }
            const coRes = await execCmd("git", ["-C", srcDir, "checkout", "-q", "main"], { onOutput: appendLog });
            if (coRes.code !== 0) {
              return { ok: false, exitCode: coRes.code, errorSnippet: extractErrorSnippet(coRes.stderr, coRes.stdout) };
            }
            const rstRes = await execCmd("git", ["-C", srcDir, "reset", "--hard", "origin/main"], { onOutput: appendLog });
            if (rstRes.code !== 0) {
              return { ok: false, exitCode: rstRes.code, errorSnippet: extractErrorSnippet(rstRes.stderr, rstRes.stdout) };
            }
          } else {
            fs.rmSync(srcDir, { recursive: true, force: true });
            const cloneRes = await execCmd(
              "git",
              ["clone", "--depth=1", "--branch", "main", `https://github.com/${STACK_UPDATE_REPOS.engram}`, srcDir],
              { onOutput: appendLog },
            );
            if (cloneRes.code !== 0) {
              return { ok: false, exitCode: cloneRes.code, errorSnippet: extractErrorSnippet(cloneRes.stderr, cloneRes.stdout) };
            }
          }

          const shaRes = await execCmd("git", ["-C", srcDir, "rev-parse", "--short=7", "HEAD"]);
          const sha = shaRes.code === 0 ? shaRes.stdout.trim() : "main";
          const tagRes = await execCmd("git", ["-C", srcDir, "describe", "--tags", "--abbrev=0"]);
          let baseVer = tagRes.code === 0 ? tagRes.stdout.trim().replace(/^v/, "") : "";
          if (!baseVer) {
            const lsRemoteTags = await execCmd("git", ["-C", srcDir, "ls-remote", "--tags", "--refs", "origin"]);
            baseVer = (lsRemoteTags.code === 0 ? parseLatestSemverTagFromLsRemote(lsRemoteTags.stdout) : null) || "3.9.0";
          }
          const ver = `${baseVer}-main.${sha}`;

          const goRes = await execCmd(
            "go",
            ["build", "-trimpath", "-ldflags", `-s -w -X main.version=${ver}`, "-o", outBin, "./cmd/engram"],
            { cwd: srcDir, env: { GOTOOLCHAIN: "auto" }, onOutput: appendLog },
          );
          if (goRes.code !== 0) {
            return { ok: false, exitCode: goRes.code, errorSnippet: extractErrorSnippet(goRes.stderr, goRes.stdout) };
          }

          const verCheck = await execCmd(outBin, ["--version"], { onOutput: appendLog });
          if (verCheck.code !== 0) {
            return { ok: false, exitCode: verCheck.code, errorSnippet: extractErrorSnippet(verCheck.stderr, verCheck.stdout) };
          }

          if (effectivePlatform === "win32") {
            const psRes = await execCmd(engramReal, ["ps"], { timeoutMs: 5000 }).catch(() => null);
            const psOut = `${psRes?.stdout ?? ""} ${psRes?.stderr ?? ""}`.toLowerCase();
            engramDaemonWasRunning = Boolean(
              (psRes?.code === 0 && /\brunning\b/.test(psOut) && !/\bnot running\b/.test(psOut))
              || (await checkEngramHealth()),
            );
            if (engramDaemonWasRunning) {
              appendLog("Deteniendo daemon HTTP de Engram en Windows antes de reemplazar el binario…\n");
              await execCmd(engramReal, ["stop"], { timeoutMs: 8000, onOutput: appendLog }).catch(() => null);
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
              const unitCheck = await execCmd("systemctl", ["--user", "list-unit-files", "engram-serve.service"]);
              if (unitCheck.code === 0 && unitCheck.stdout.includes("engram-serve.service")) {
                const restartRes = await execCmd("systemctl", ["--user", "restart", "engram-serve.service"], { onOutput: appendLog });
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
              const psRes = await execCmd(engramReal, ["ps"], { timeoutMs: 5000 }).catch(() => null);
              const psOut = `${psRes?.stdout ?? ""} ${psRes?.stderr ?? ""}`.toLowerCase();
              engramDaemonWasRunning = Boolean(
                psRes?.code === 0 && /\brunning\b/.test(psOut) && !/\bnot running\b/.test(psOut),
              );
            }
            if (!engramDaemonWasRunning) {
              return { ok: true, skipped: true, summary: "Sin daemon HTTP local de Engram activo" };
            }

            const restartRes = await execCmd(engramReal, ["restart"], { timeoutMs: 15_000, onOutput: appendLog });
            if (restartRes.code !== 0) {
              const runRes = await execCmd(engramReal, ["run", "-d"], { timeoutMs: 15_000, onOutput: appendLog });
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
      const extRes = await execCmd("gentle-shell", ["--isolated", "update", "--extensions"], { onOutput: appendLog });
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
        const extRes = await execCmd("gentle-shell", ["--home", step.homePath, "update", "--extensions"], { onOutput: appendLog });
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
        const extRes = await execCmd("pi", ["update", "--extensions"], {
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
        res = await execCmd("gentle-shell", ["upgrade", "--channel", "main"], {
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
      const res = await execCmd("gentle-shell", ["update"], { onOutput: appendLog });
      if (res.code !== 0) {
        return { ok: false, exitCode: res.code, errorSnippet: extractErrorSnippet(res.stderr, res.stdout) };
      }
      return { ok: true, summary: "Paquete gentle-pi y runtime Pi actualizados" };
    });

    await runStep("home-default-setup", async () => {
      const setupRes = await execCmd("gentle-shell", ["--isolated", "setup"], { onOutput: appendLog });
      const extRes = await execCmd("gentle-shell", ["--isolated", "update", "--extensions"], { onOutput: appendLog });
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
        const setupRes = await execCmd("gentle-shell", ["--home", step.homePath, "setup"], { onOutput: appendLog });
        const extRes = await execCmd("gentle-shell", ["--home", step.homePath, "update", "--extensions"], { onOutput: appendLog });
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
      const gentleAiBin = resolveActiveGentleAiBinary(homeDir);
      if (gentleAiBin === "gentle-ai") {
        const whichAi = await execCmd("which", ["gentle-ai"]);
        if (whichAi.code !== 0) {
          return { ok: true, skipped: true, summary: "gentle-ai no encontrado en PATH" };
        }
      }
      const syncRes = await execCmd(gentleAiBin, ["sync"], { onOutput: appendLog });
      if (syncRes.code !== 0) {
        return { ok: false, exitCode: syncRes.code, errorSnippet: extractErrorSnippet(syncRes.stderr, syncRes.stdout) };
      }
      return { ok: true, summary: "Agentes y reglas sincronizados" };
    });
  }

  // --- FINALIZE: clean jiti cache, safe /reload of idle/done sessions, probe final versions & enrich release notes ---
  await runStep("finalize-versions", async () => {
    try {
      fs.rmSync(path.join(homeDir, ".cache", "pi-tmp", "jiti"), { recursive: true, force: true });
    } catch {
      // Non-fatal.
    }

    // Apply our non-destructive AGENTS.md §4.5 reload policy: only send `/reload` to idle/done
    // Gentle Shell / Pi sessions via `hc`, NEVER interrupting working sessions.
    let reloadSuffix = "";
    if (normalizedScope !== "engram") {
      try {
        const lsRes = await execCmd("hc", ["ls", "--json"], { timeoutMs: 5000 });
        if (lsRes.code === 0 && lsRes.stdout) {
          const { eligible, skippedWorking } = parseHcSessionsForSafeReload(lsRes.stdout);
          const reloaded = [];
          for (const sess of eligible) {
            const sendRes = await execCmd("hc", ["send", sess.address, "/reload"], { timeoutMs: 5000 }).catch(() => null);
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
  state.finishedAt = new Date().toISOString();
  state.currentStepId = null;
  state.currentStepLabel = null;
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
    expectShellSha: null,
    expectGentleAiSha: null,
    extraHomes: [],
    hasExplicitHomes: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check-extensions") opts.checkExtensions = true;
    else if (arg === "--scope") opts.scope = argv[++i] || "all";
    else if (arg === "--state-file") opts.stateFile = argv[++i] || null;
    else if (arg === "--log-dir") opts.logDir = argv[++i] || null;
    else if (arg === "--notes-file") opts.notesFile = argv[++i] || null;
    else if (arg === "--repo-root") opts.repoRoot = argv[++i] || null;
    else if (arg === "--target") opts.targetDir = argv[++i] || null;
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
    expectShellSha: cli.expectShellSha,
    expectGentleAiSha: cli.expectGentleAiSha,
    extraHomes: cli.hasExplicitHomes ? cli.extraHomes : null,
    prefetchedNotes,
  });
  process.exit(result.exitCode ?? (result.ok ? 0 : 1));
}
