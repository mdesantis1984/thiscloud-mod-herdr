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
    // Matches e.g. `npm:pi-btw 0.8.1 -> 0.10.1` or `pi-btw 0.8.1 -> 0.10.1`
    const verMatch = /^((?:npm:|git:)?[A-Za-z0-9@._/:-]+)\s+v?([0-9][^\s]*)\s*(?:->|→)\s*v?([0-9][^\s]*)$/.exec(line);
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

export function buildPlannedSteps({ scope = "all", extraHomes = [] } = {}) {
  const mode = scope === "gentle-shell" || scope === "engram" || scope === "thiscloud-mod" ? scope : "all";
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
      ? extraHomes.filter((h) => typeof h === "string" && h.trim().startsWith("/"))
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

function friendlyHomeLabel(dirPath) {
  const norm = String(dirPath || "").replace(/\/+$/, "");
  if (norm.includes(".gentle-shell-work")) return "work";
  const parts = norm.split("/").filter(Boolean);
  const last = parts[parts.length - 1] || "extra";
  if (last === "agent" && parts.length >= 2) return parts[parts.length - 2].replace(/^\./, "");
  return last;
}

function writeAtomicJson(filePath, payload) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
  try {
    fs.chmodSync(tmp, 0o600);
  } catch {
    // Best-effort permissions hardening.
  }
  fs.renameSync(tmp, filePath);
}

function defaultSpawnCommand(cmd, args, { cwd, env, onOutput } = {}) {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let child;
    try {
      child = spawn(cmd, args, {
        cwd: cwd || undefined,
        env: env || process.env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      resolve({ code: 127, stdout: "", stderr: msg });
      return;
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
      resolve({ code: 127, stdout, stderr });
    });
    child.on("close", (code) => {
      resolve({ code: typeof code === "number" ? code : 1, stdout, stderr });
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
        const candidate = path.join(homeDir, ".pi", "gentle-ai", "main", "gentle-ai", commit, "gentle-ai");
        if (fs.existsSync(candidate)) return candidate;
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
export function buildUpdaterEnv(baseEnv = process.env, homeDir = os.homedir(), fsImpl = fs) {
  const env = { ...(baseEnv || {}) };
  const sep = path.delimiter;
  const currentEntries = String(env.PATH || "")
    .split(sep)
    .map((p) => p.trim())
    .filter(Boolean);
  const seen = new Set(currentEntries);

  const dirExists = (dir) => {
    if (!dir) return false;
    try {
      return fsImpl.existsSync(dir) && fsImpl.statSync(dir).isDirectory();
    } catch {
      return false;
    }
  };

  const xdgDataHome = env.XDG_DATA_HOME || path.join(homeDir, ".local", "share");
  const xdgConfigHome = env.XDG_CONFIG_HOME || path.join(homeDir, ".config");
  const defaultPnpmHome = path.join(xdgDataHome, "pnpm");
  const candidates = [];

  // Respect explicit `global-bin-dir` in pnpm user rc if present.
  try {
    const pnpmRcPath = path.join(xdgConfigHome, "pnpm", "rc");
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
    candidates.push(path.join(env.PNPM_HOME, "bin"), env.PNPM_HOME);
  }
  if (dirExists(defaultPnpmHome)) {
    if (!env.PNPM_HOME) {
      env.PNPM_HOME = defaultPnpmHome;
    }
    candidates.push(path.join(defaultPnpmHome, "bin"), defaultPnpmHome);
  }

  candidates.push(
    path.join(homeDir, "Library", "pnpm"),
    path.join(homeDir, ".local", "bin"),
    path.join(homeDir, ".npm-global", "bin"),
    path.join(homeDir, ".volta", "bin"),
    path.join(homeDir, ".bun", "bin"),
    path.join(homeDir, "go", "bin"),
    path.join(homeDir, ".cargo", "bin"),
    "/usr/local/go/bin",
  );

  const extraEntries = [];
  for (const dir of candidates) {
    if (!dir || seen.has(dir) || !dirExists(dir)) continue;
    seen.add(dir);
    extraEntries.push(dir);
  }

  if (extraEntries.length > 0) {
    env.PATH = [...currentEntries, ...extraEntries].join(sep);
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
  } = {},
  deps = {},
) {
  const rawExecCmd = deps.execCmd ?? defaultSpawnCommand;
  const updaterEnv = buildUpdaterEnv(deps.baseEnv ?? process.env, homeDir);
  const execCmd = (cmd, args = [], opts = {}) =>
    rawExecCmd(cmd, args, { ...opts, env: { ...updaterEnv, ...(opts.env || {}) } });
  const pidAliveFn = deps.isProcessAlive ?? isProcessAlive;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const resolvedLogDir = logDir || path.join(homeDir, ".gentle-shell", "update-logs");
  const resolvedStateFile = stateFile || path.join(resolvedLogDir, "current-run.json");
  const resolvedTargetDir = targetDir || updaterEnv.HERDR_APP_HOME || path.join(homeDir, ".config", "herdr-app");
  const normalizedScope =
    scope === "gentle-shell" || scope === "engram" || scope === "thiscloud-mod" ? scope : "all";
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
  const steps = buildPlannedSteps({ scope: normalizedScope, extraHomes: homes });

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
      writeAtomicJson(resolvedStateFile, state);
    } catch {
      // Never crash the runner if state write fails transiently.
    }
  };

  const appendLog = (text) => {
    if (!text) return;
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
      const installScript = path.join(resolvedModRepo, "scripts", "install.mjs");
      if (!fs.existsSync(installScript)) {
        return {
          ok: false,
          exitCode: 1,
          errorSnippet: `No se encontró scripts/install.mjs en ${resolvedModRepo}.`,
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
        const whichSqlite = await execCmd("which", ["sqlite3"]);
        if (whichSqlite.code !== 0) {
          return {
            ok: false,
            exitCode: 1,
            summary: "sqlite3 no encontrado para respaldar engram.db",
            errorSnippet: "No se encontró sqlite3 en PATH para garantizar un backup íntegro de Engram.",
          };
        }
        const backupDb = path.join(backupDir, "engram.db");
        const bkCmd = await execCmd("sqlite3", [dbPath, `.backup '${backupDb}'`], { onOutput: appendLog });
        if (bkCmd.code !== 0) {
          return {
            ok: false,
            exitCode: bkCmd.code,
            summary: "Falló el backup SQLite de Engram",
            errorSnippet: extractErrorSnippet(bkCmd.stderr, bkCmd.stdout),
          };
        }
        const chkCmd = await execCmd("sqlite3", [backupDb, "PRAGMA integrity_check;"], { onOutput: appendLog });
        const firstLine = (chkCmd.stdout || "").trim().split(/\r?\n/)[0]?.trim();
        if (chkCmd.code !== 0 || firstLine !== "ok") {
          return {
            ok: false,
            exitCode: chkCmd.code || 1,
            summary: "Integridad SQLite inválida",
            errorSnippet: `PRAGMA integrity_check devolvió: ${firstLine || "vacío"}`,
          };
        }
        appendLog(`Backup SQLite OK: ${backupDb}\n`);
        return { ok: true, summary: "Backup SQLite verificado (ok)" };
      });

      if (!backupRes.ok) {
        skipStep("engram-build", "Omitido: falló backup SQLite");
        skipStep("engram-restart", "Omitido: no se compiló Engram");
      } else {
        const buildRes = await runStep("engram-build", async () => {
          const srcDir = path.join(tmpDir, "engram-main-src");
          const outBin = path.join(tmpDir, `engram-main-${process.pid}`);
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
          const baseVer = tagRes.code === 0 ? tagRes.stdout.trim().replace(/^v/, "") : "3.7.3";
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

          const stagedTarget = `${engramReal}.new`;
          fs.copyFileSync(outBin, stagedTarget);
          fs.chmodSync(stagedTarget, 0o755);
          fs.renameSync(stagedTarget, engramReal);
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
            const unitCheck = await execCmd("systemctl", ["--user", "list-unit-files", "engram-serve.service"]);
            if (unitCheck.code !== 0 || !unitCheck.stdout.includes("engram-serve.service")) {
              return { ok: true, skipped: true, summary: "Sin servicio engram-serve.service de usuario" };
            }
            const restartRes = await execCmd("systemctl", ["--user", "restart", "engram-serve.service"], { onOutput: appendLog });
            if (restartRes.code !== 0) {
              return { ok: false, exitCode: restartRes.code, errorSnippet: extractErrorSnippet(restartRes.stderr, restartRes.stdout) };
            }
            let healthy = false;
            for (let i = 0; i < 15; i += 1) {
              const health = await execCmd("curl", ["-sf", "-m", "2", "http://127.0.0.1:7437/health"]);
              if (health.code === 0) {
                healthy = true;
                break;
              }
              await sleep(700);
            }
            if (!healthy) {
              return {
                ok: false,
                exitCode: 1,
                summary: "engram-serve no respondió /health",
                errorSnippet: "El servicio engram-serve.service reinició pero http://127.0.0.1:7437/health no respondió a tiempo.",
              };
            }
            return { ok: true, summary: "engram-serve reiniciado y saludable" };
          });
        }
      }
    }
  }

  // --- GENTLE SHELL / PI / EXTENSIONS STEPS ---
  if (findStep("gentle-shell-upgrade")) {
    await runStep("gentle-shell-upgrade", async () => {
      const res = await execCmd("gentle-shell", ["upgrade", "--channel", "main"], { onOutput: appendLog });
      if (res.code !== 0) {
        return { ok: false, exitCode: res.code, errorSnippet: extractErrorSnippet(res.stderr, res.stdout) };
      }
      return { ok: true, summary: "Gentle Shell y Gentle AI actualizados a main" };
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

  // --- FINALIZE: clean jiti cache, probe final versions & enrich release notes ---
  await runStep("finalize-versions", async () => {
    try {
      fs.rmSync(path.join(homeDir, ".cache", "pi-tmp", "jiti"), { recursive: true, force: true });
    } catch {
      // Non-fatal.
    }
    if (normalizedScope === "thiscloud-mod") {
      const afterMod = await probeThiscloudModVersion(execCmd, resolvedTargetDir, resolvedModRepo);
      state.afterVersions = {
        thiscloudMod: afterMod.label,
        thiscloudModVersion: afterMod.version,
        thiscloudModCommit: afterMod.commit,
      };
      const label = afterMod.label ? `Thiscloud Mod ${afterMod.label}` : "Thiscloud Mod verificado";
      appendLog(`Versión final instalada: ${label}\n`);
      return { ok: true, summary: label };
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
    appendLog(`Versiones finales: ${parts.join(" · ")}\n`);
    return { ok: true, summary: parts.join(" · ") || "Versiones verificadas" };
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
    stateFile: null,
    logDir: null,
    notesFile: null,
    repoRoot: null,
    targetDir: null,
    extraHomes: [],
    hasExplicitHomes: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--scope") opts.scope = argv[++i] || "all";
    else if (arg === "--state-file") opts.stateFile = argv[++i] || null;
    else if (arg === "--log-dir") opts.logDir = argv[++i] || null;
    else if (arg === "--notes-file") opts.notesFile = argv[++i] || null;
    else if (arg === "--repo-root") opts.repoRoot = argv[++i] || null;
    else if (arg === "--target") opts.targetDir = argv[++i] || null;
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
    extraHomes: cli.hasExplicitHomes ? cli.extraHomes : null,
    prefetchedNotes,
  });
  process.exit(result.exitCode ?? (result.ok ? 0 : 1));
}
