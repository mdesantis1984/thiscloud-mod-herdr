#!/usr/bin/env node
/**
 * Headless provider sign-in / sign-out / catalog helper for Herdr's native
 * `Proveedores` modal, using `@earendil-works/pi-coding-agent`'s official
 * `ModelRuntime` and `gentle-pi`'s `runtime/provider-configs.mjs` — identical
 * to `gentle-shell-gpui`'s `login-helper.mjs`.
 *
 * Security invariants:
 * - Never reads, prints, or persists raw secrets (`ModelRuntime` owns `auth.json`).
 * - External packages are loaded only through canonicalized `createRequire`
 *   with literal relative specifiers (zero dynamic `import()`).
 * - Secrets entered during interactive flows pass only through a `0600` file
 *   inside `<agentDir>/desktop/thiscloud-providers/<runId>/response.json`
 *   (`0700` dir) which is immediately unlinked before parsing (even when no
 *   prompt is active) and swept on startup/exit.
 *
 * Commands:
 *   node providers-helper.mjs list    <agentDir> [--cwd <dir>]
 *   node providers-helper.mjs bridges <agentDir> [--cwd <dir>]
 *   node providers-helper.mjs logout  <agentDir> <provider> [--cwd <dir>]
 *   node providers-helper.mjs login   <agentDir> <runId> <provider> <oauth|api_key|cli_bridge> [--cwd <dir>]
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CLI_BRIDGE_AGY_ID = "agy-cli";
export const CLI_BRIDGE_CLAUDE_ID = "claude-bridge";
export const CLI_BRIDGE_OPENCODE_ID = "opencode";
export const CLI_BRIDGE_CODEX_ID = "codex";
export const CLI_BRIDGE_IDS = new Set([
  CLI_BRIDGE_AGY_ID,
  CLI_BRIDGE_CLAUDE_ID,
  CLI_BRIDGE_OPENCODE_ID,
  CLI_BRIDGE_CODEX_ID,
]);
export const CLI_BRIDGE_AUTH_TYPE = "cli_bridge";

const PROVIDER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SAFE_RUN_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
const NATIVE_PROVIDERS_TIMEOUT_MS = 3_000;
const AGY_STATUS_TIMEOUT_MS = 5_000;
const AGY_LOGOUT_TIMEOUT_MS = 10_000;
const LOGIN_FLOW_TIMEOUT_MS = 5 * 60 * 1000;
const STALE_RUN_MAX_AGE_MS = 15 * 60 * 1000;
const BRIDGE_FEED_SCHEMA = "thiscloud.bridge-feed/v1";
const URL_IN_LINE_RE = /(https?:\/\/[^\s"'<>]+)/i;

function getEnvCICaseInsensitive(env, key) {
  if (!env || typeof env !== "object") return undefined;
  const target = key.toLowerCase();
  for (const [k, v] of Object.entries(env)) {
    if (k.toLowerCase() === target && v !== undefined && v !== "") return String(v);
  }
  return undefined;
}

function quoteWinCmdArg(arg) {
  const clean = String(arg ?? "").replace(/[\r\n\0]/g, "");
  const escaped = clean
    .replace(/"/g, '""')
    .replace(/(\\+)$/, "$1$1")
    .replace(/%/g, '"^%"');
  return `"${escaped}"`;
}

function prepareWinShimInvocation(bin, args, env = process.env, platform = process.platform) {
  const safeArgs = Array.isArray(args) ? args : [];
  if (platform === "win32" && typeof bin === "string" && /\.(cmd|bat)$/i.test(bin)) {
    const comSpec = getEnvCICaseInsensitive(env, "ComSpec") || getEnvCICaseInsensitive(process.env, "ComSpec") || "cmd.exe";
    const cmdLine = [bin, ...safeArgs].map(quoteWinCmdArg).join(" ");
    return { cmd: comSpec, args: ["/d", "/s", "/c", `"${cmdLine}"`], windowsVerbatimArguments: true };
  }
  return { cmd: bin, args: safeArgs, windowsVerbatimArguments: false };
}

function findExecutableInPathDirs(binName, env = process.env, homeDir = os.homedir(), platform = process.platform, fsImpl = fs) {
  const name = String(binName ?? "").trim();
  if (!name) return null;
  const isWin = platform === "win32";
  const pathMod = isWin ? path.win32 : path;
  const sep = isWin ? ";" : ":";
  const pathEntries = Object.entries(env || {})
    .filter(([k]) => k.toLowerCase() === "path")
    .flatMap(([, v]) => String(v || "").split(sep))
    .map((p) => p.trim())
    .filter(Boolean);
  const extraDirs = isWin
    ? [
        pathMod.join(getEnvCICaseInsensitive(env, "APPDATA") || pathMod.join(homeDir, "AppData", "Roaming"), "npm"),
        pathMod.join(getEnvCICaseInsensitive(env, "LOCALAPPDATA") || pathMod.join(homeDir, "AppData", "Local"), "pnpm"),
        pathMod.join(getEnvCICaseInsensitive(env, "LOCALAPPDATA") || pathMod.join(homeDir, "AppData", "Local"), "gentle-shell", "bin"),
        pathMod.join(homeDir, ".local", "bin"),
        pathMod.join(homeDir, "scoop", "shims"),
        "C:\\Program Files\\nodejs",
      ]
    : [
        pathMod.join(homeDir, ".local", "bin"),
        ...(platform === "darwin" ? ["/opt/homebrew/bin"] : []),
        "/usr/local/bin",
        "/usr/bin",
      ];
  const dirs = [...new Set([...pathEntries, ...extraDirs])];
  const rawExts = isWin
    ? String(getEnvCICaseInsensitive(env, "PATHEXT") || ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean)
    : [""];
  const exts = isWin && pathMod.extname(name).length === 0
    ? [...new Set([...rawExts.map((e) => e.toLowerCase()), ...rawExts])]
    : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = pathMod.join(dir, `${name}${ext}`);
      try {
        if (fsImpl.existsSync(candidate) && (typeof fsImpl.statSync !== "function" || fsImpl.statSync(candidate).isFile())) {
          return candidate;
        }
      } catch {
        // continue
      }
    }
  }
  return null;
}

export function resolveGentlePiRoots(env = process.env) {
  const candidates = [];
  if (typeof env.GENTLE_PI_ROOT === "string" && env.GENTLE_PI_ROOT.trim()) {
    candidates.push(env.GENTLE_PI_ROOT.trim());
  }
  const homeDir = os.homedir();
  const foundGentle = findExecutableInPathDirs("gentle-shell", env, homeDir, process.platform, fs);
  if (foundGentle) {
    try {
      const real = fs.realpathSync(foundGentle);
      candidates.push(path.dirname(path.dirname(real)));
      candidates.push(path.join(path.dirname(real), "node_modules", "gentle-pi"));
    } catch {
      // ignore
    }
  }
  const binFallbacks = [
    path.join(homeDir, ".local", "bin", "gentle-shell"),
    "/usr/local/bin/gentle-shell",
  ];
  for (const binPath of binFallbacks) {
    try {
      if (fs.existsSync(binPath)) {
        const real = fs.realpathSync(binPath);
        candidates.push(path.dirname(path.dirname(real)));
      }
    } catch {
      // Ignore unreadable symlink.
    }
  }
  const appData = getEnvCICaseInsensitive(env, "APPDATA") || path.join(homeDir, "AppData", "Roaming");
  candidates.push(
    path.join(appData, "npm", "node_modules", "gentle-pi"),
    path.join(homeDir, ".local", "lib", "node_modules", "gentle-pi"),
    "/usr/local/lib/node_modules/gentle-pi",
  );

  for (const root of candidates) {
    try {
      const canonicalRoot = fs.realpathSync(root);
      const piPkgDir = fs.realpathSync(path.join(canonicalRoot, "node_modules", "@earendil-works", "pi-coding-agent"));
      if (fs.existsSync(path.join(piPkgDir, "dist", "index.js"))) {
        return { gentlePiRoot: canonicalRoot, piPkgDir };
      }
    } catch {
      // Try next candidate.
    }
  }

  // Fallback for vanilla Pi (`@earendil-works/pi-coding-agent` installed standalone without `gentle-pi`)
  const standalonePiCandidates = [];
  if (typeof env.PI_PACKAGE_ROOT === "string" && env.PI_PACKAGE_ROOT.trim()) {
    standalonePiCandidates.push(env.PI_PACKAGE_ROOT.trim());
  }
  const foundPi = findExecutableInPathDirs("pi", env, homeDir, process.platform, fs);
  if (foundPi) {
    try {
      const realPi = fs.realpathSync(foundPi);
      standalonePiCandidates.push(path.join(path.dirname(realPi), "node_modules", "@earendil-works", "pi-coding-agent"));
      let cur = path.dirname(realPi);
      for (let i = 0; i < 4; i += 1) {
        standalonePiCandidates.push(cur);
        const parent = path.dirname(cur);
        if (parent === cur) break;
        cur = parent;
      }
    } catch {
      // Ignore unreadable symlink.
    }
  }
  standalonePiCandidates.push(
    path.join(appData, "npm", "node_modules", "@earendil-works", "pi-coding-agent"),
    path.join(homeDir, ".local", "lib", "node_modules", "@earendil-works", "pi-coding-agent"),
    "/usr/local/lib/node_modules/@earendil-works/pi-coding-agent",
    "/usr/lib/node_modules/@earendil-works/pi-coding-agent",
  );
  for (const dir of standalonePiCandidates) {
    try {
      const canonicalPi = fs.realpathSync(dir);
      if (fs.existsSync(path.join(canonicalPi, "dist", "index.js"))) {
        return { gentlePiRoot: null, piPkgDir: canonicalPi };
      }
    } catch {
      // Try next candidate.
    }
  }
  return null;
}

/**
 * Validates `login` arguments and returns canonicalized `providersRoot` and `runDir`,
 * rejecting path traversal, malformed `runId`, invalid `provider`, or invalid `authType`.
 */
export function validateLoginFlowArgs(agentDir, runId, provider, authType) {
  if (typeof agentDir !== "string" || !agentDir.trim()) {
    return { ok: false, error: "Invalid agentDir" };
  }
  if (typeof runId !== "string" || !SAFE_RUN_ID_RE.test(runId)) {
    return { ok: false, error: "Invalid runId" };
  }
  if (typeof provider !== "string" || !PROVIDER_ID_RE.test(provider)) {
    return { ok: false, error: "Invalid provider" };
  }
  if (authType !== "oauth" && authType !== "api_key" && authType !== CLI_BRIDGE_AUTH_TYPE) {
    return { ok: false, error: "Invalid authType" };
  }
  if (authType === CLI_BRIDGE_AUTH_TYPE && !CLI_BRIDGE_IDS.has(provider)) {
    return { ok: false, error: "Unsupported CLI bridge provider" };
  }
  if (CLI_BRIDGE_IDS.has(provider) && authType !== CLI_BRIDGE_AUTH_TYPE) {
    return { ok: false, error: "CLI bridge providers must authenticate via official CLI (cli_bridge)" };
  }
  const providersRoot = path.resolve(agentDir.trim(), "desktop", "thiscloud-providers");
  const runDir = path.resolve(providersRoot, runId);
  if (!runDir.startsWith(`${providersRoot}${path.sep}`)) {
    return { ok: false, error: "Unsafe run directory" };
  }
  return { ok: true, providersRoot, runDir };
}

/**
 * Fail-closed consumer for `<runDir>/response.json`: unlinks the file immediately
 * whenever it exists (even if `!activePrompt`) so plaintext secrets never linger on disk.
 */
export function consumeResponseFileOnce(responsePath, activePrompt) {
  if (!responsePath || !fs.existsSync(responsePath)) {
    return { consumed: false, matched: false };
  }
  let raw = null;
  try {
    raw = fs.readFileSync(responsePath, "utf8");
  } catch {
    raw = null;
  }
  try {
    fs.unlinkSync(responsePath);
  } catch {
    return { consumed: false, matched: false };
  }
  if (!activePrompt || typeof raw !== "string") {
    return { consumed: true, matched: false };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { consumed: true, matched: false };
  }
  if (parsed && parsed.id === activePrompt.id) {
    return {
      consumed: true,
      matched: true,
      cancel: Boolean(parsed.cancel),
      value: typeof parsed.value === "string" ? parsed.value : "",
    };
  }
  return { consumed: true, matched: false };
}

/**
 * Sweeps orphaned/finished provider login directories under `<agentDir>/desktop/thiscloud-providers/`:
 * immediately unlinks any stray `response.json` in non-active dirs and deletes finished or stale run dirs.
 */
export function sweepStaleProviderRuns(agentDir, activeRunId = null, maxAgeMs = STALE_RUN_MAX_AGE_MS, nowMs = Date.now()) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return 0;
  const providersRoot = path.resolve(agentDir.trim(), "desktop", "thiscloud-providers");
  let entries;
  try {
    entries = fs.readdirSync(providersRoot);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of entries) {
    if (activeRunId && name === activeRunId) continue;
    const runDir = path.resolve(providersRoot, name);
    if (!runDir.startsWith(`${providersRoot}${path.sep}`)) continue;
    try {
      const resp = path.join(runDir, "response.json");
      if (fs.existsSync(resp)) {
        try { fs.unlinkSync(resp); } catch { /* ignore */ }
      }
      let shouldRemove = false;
      const statePath = path.join(runDir, "state.json");
      if (fs.existsSync(statePath)) {
        try {
          const st = fs.statSync(statePath);
          const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
          if (parsed?.finished || nowMs - st.mtimeMs > maxAgeMs) {
            shouldRemove = true;
          }
        } catch {
          shouldRemove = true;
        }
      } else {
        const dirStat = fs.statSync(runDir);
        if (nowMs - dirStat.mtimeMs > maxAgeMs) {
          shouldRemove = true;
        }
      }
      if (shouldRemove) {
        fs.rmSync(runDir, { recursive: true, force: true });
        removed += 1;
      }
    } catch {
      // Ignore concurrent cleanup races.
    }
  }
  return removed;
}

async function createRuntime(agentDir) {
  const resolved = resolveGentlePiRoots();
  if (!resolved) {
    throw new Error("No se encontró la instalación de gentle-pi / @earendil-works/pi-coding-agent.");
  }
  const { gentlePiRoot, piPkgDir } = resolved;
  const piRequire = createRequire(pathToFileURL(path.join(piPkgDir, "package.json")).href);
  const { ModelRuntime, SettingsManager } = piRequire("./dist/index.js");
  const runtime = await ModelRuntime.create({
    authPath: path.join(agentDir, "auth.json"),
    modelsPath: path.join(agentDir, "models.json"),
  });

  // Register gentle-pi native providers when installed (bounded to 3s, best effort; skipped cleanly in vanilla Pi).
  if (gentlePiRoot && typeof runtime.registerNativeProvider === "function") {
    let timer;
    try {
      const modPath = path.join(gentlePiRoot, "runtime", "provider-configs.mjs");
      if (fs.existsSync(modPath)) {
        const gentleRequire = createRequire(pathToFileURL(path.join(gentlePiRoot, "package.json")).href);
        const step = Promise.resolve().then(() => {
          const { getProviderConfigs } = gentleRequire("./runtime/provider-configs.mjs");
          for (const provider of getProviderConfigs()) {
            try {
              runtime.registerNativeProvider(provider);
            } catch {
              // Skip invalid/unsupported provider individually.
            }
          }
        }).catch(() => {});
        const bound = new Promise((resolve) => {
          timer = setTimeout(resolve, NATIVE_PROVIDERS_TIMEOUT_MS);
        });
        await Promise.race([step, bound]);
      }
    } catch {
      // Never print error or file contents.
    } finally {
      clearTimeout(timer);
    }
  }

  return { runtime, SettingsManager };
}

function listProvidersFromRuntime(runtime) {
  return runtime
    .getProviders()
    .map((p) => {
      const status = runtime.getProviderAuthStatus(p.id) ?? {};
      return {
        id: p.id,
        name: p.name ?? p.id,
        baseUrl: p.baseUrl ?? null,
        configured: Boolean(status.configured),
        source: status.source ?? null,
        oauth: p.auth?.oauth
          ? {
              label: p.auth.oauth.loginLabel ?? p.auth.oauth.name ?? "Sign in with an account",
              subscription: Boolean(p.auth.oauth.isSubscription),
            }
          : null,
        apiKey: p.auth?.apiKey ? { interactive: Boolean(p.auth.apiKey.login) } : null,
      };
    })
    .filter((p) => p.oauth || p.apiKey)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function writeAtomicJson600(filePath, payload) {
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(payload)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

async function runLoginFlow(agentDir, runId, provider, authType) {
  const checked = validateLoginFlowArgs(agentDir, runId, provider, authType);
  if (!checked.ok) throw new Error(checked.error);
  const { providersRoot, runDir } = checked;

  fs.mkdirSync(providersRoot, { recursive: true, mode: 0o700 });
  fs.chmodSync(providersRoot, 0o700);
  sweepStaleProviderRuns(agentDir, runId);
  fs.mkdirSync(runDir, { recursive: true, mode: 0o700 });
  fs.chmodSync(runDir, 0o700);

  const statePath = path.join(runDir, "state.json");
  const responsePath = path.join(runDir, "response.json");
  const cancelPath = path.join(runDir, "cancel.flag");

  const state = {
    runId,
    provider,
    authType,
    status: "starting",
    log: [],
    authUrl: null,
    device: null,
    prompt: null,
    finished: false,
    ok: false,
    error: null,
    updatedAt: new Date().toISOString(),
  };

  const flush = () => {
    state.updatedAt = new Date().toISOString();
    try {
      writeAtomicJson600(statePath, state);
    } catch {
      // Ignore transient write errors on cleanup.
    }
  };
  flush();

  const abort = new AbortController();
  let seq = 0;
  let activePrompt = null;

  const rejectActivePrompt = (reason) => {
    if (!activePrompt) return;
    const current = activePrompt;
    activePrompt = null;
    state.prompt = null;
    flush();
    current.reject(new Error(reason));
  };

  const checkControlFiles = () => {
    if (fs.existsSync(cancelPath)) {
      try { fs.unlinkSync(cancelPath); } catch { /* ignore */ }
      rejectActivePrompt("Inicio de sesión cancelado");
      abort.abort();
      return;
    }
    const consumed = consumeResponseFileOnce(responsePath, activePrompt);
    if (consumed.matched && activePrompt) {
      const current = activePrompt;
      activePrompt = null;
      state.prompt = null;
      flush();
      if (consumed.cancel) {
        current.reject(new Error("Inicio de sesión cancelado"));
      } else {
        current.resolve(consumed.value);
      }
    }
  };

  const pollTimer = setInterval(checkControlFiles, 120);
  const safetyTimer = setTimeout(() => {
    state.error = "Tiempo máximo de inicio de sesión agotado (5 min).";
    rejectActivePrompt(state.error);
    abort.abort();
  }, LOGIN_FLOW_TIMEOUT_MS);

  try {
    const { runtime, SettingsManager } = await createRuntime(agentDir);
    const settings = SettingsManager.create(process.cwd(), agentDir);
    state.status = "running";
    flush();

    await runtime.login(
      provider,
      authType,
      {
        signal: abort.signal,
        notify: (event) => {
          if (!event || typeof event !== "object") return;
          if (event.type === "auth_url" && typeof event.url === "string") {
            state.authUrl = {
              url: event.url,
              instructions: typeof event.instructions === "string" ? event.instructions : null,
            };
          } else if (event.type === "device_code" && typeof event.userCode === "string") {
            state.device = {
              userCode: event.userCode,
              verificationUri: typeof event.verificationUri === "string" ? event.verificationUri : "",
            };
          } else if ((event.type === "info" || event.type === "progress") && typeof event.message === "string") {
            state.log = [...state.log.slice(-11), event.message];
          }
          flush();
        },
        prompt: (p) =>
          new Promise((resolve, reject) => {
            const id = ++seq;
            const { signal, ...rest } = p ?? {};
            const kind = typeof rest.type === "string" ? rest.type : "text";
            state.prompt = {
              id,
              type: kind,
              message: typeof rest.message === "string" ? rest.message : "",
              placeholder: typeof rest.placeholder === "string" ? rest.placeholder : null,
              options: Array.isArray(rest.options)
                ? rest.options.map((opt) => ({
                    id: String(opt?.id ?? ""),
                    label: String(opt?.label ?? opt?.id ?? ""),
                    description: typeof opt?.description === "string" ? opt.description : null,
                  }))
                : null,
            };
            const onAbort = () => {
              if (activePrompt?.id === id) {
                activePrompt = null;
                state.prompt = null;
                flush();
                reject(new Error("Inicio de sesión cancelado"));
              }
            };
            activePrompt = { id, resolve, reject };
            flush();
            signal?.addEventListener("abort", onAbort, { once: true });
            abort.signal.addEventListener("abort", onAbort, { once: true });
          }),
      },
      { getDeviceId: () => settings.getOrCreateDeviceId() },
    );

    state.status = "done";
    state.finished = true;
    state.ok = true;
    state.prompt = null;
    flush();
  } catch (err) {
    state.status = "error";
    state.finished = true;
    state.ok = false;
    state.prompt = null;
    state.error = state.error || String(err?.message ?? err ?? "Error al iniciar sesión");
    flush();
  } finally {
    clearInterval(pollTimer);
    clearTimeout(safetyTimer);
    try {
      if (fs.existsSync(responsePath)) fs.unlinkSync(responsePath);
    } catch {
      // Ignore cleanup errors.
    }
  }
}

function scrubCliLine(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, "")
    .replace(/\r/g, "")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [redacted]")
    .replace(/\b(access_token|refresh_token|id_token|token|secret|password|code)(\s*[=:]\s*)[^\s&;,]+/gi, "$1$2[redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[redacted-jwt]")
    .trim();
}

function normalizeOptionalCwd(rawCwd, fsImpl = fs) {
  if (typeof rawCwd !== "string" || !rawCwd.trim()) return undefined;
  const resolved = path.resolve(rawCwd.trim());
  try {
    if (fsImpl.existsSync(resolved) && fsImpl.statSync(resolved).isDirectory()) {
      return resolved;
    }
  } catch {
    // Ignore inaccessible cwd.
  }
  return undefined;
}

export function resolveCliBinary(binName, env = process.env, homeDir = os.homedir(), deps = {}, extraCandidates = []) {
  const fsImpl = deps.fs ?? fs;
  const platform = deps.platform ?? process.platform;
  for (const rawCandidate of extraCandidates) {
    if (typeof rawCandidate !== "string" || !rawCandidate.trim()) continue;
    const candidate = rawCandidate.trim();
    try {
      if (fsImpl.existsSync(candidate)) return candidate;
    } catch {
      // Ignore unreadable candidate.
    }
  }
  if (typeof deps.whichFn === "function") {
    const localBin = path.join(homeDir, ".local", "bin");
    const currentPath = String(getEnvCICaseInsensitive(env, "PATH") || "");
    const sep = platform === "win32" ? ";" : ":";
    const enrichedPath = currentPath.split(sep).includes(localBin)
      ? currentPath
      : [localBin, currentPath].filter(Boolean).join(sep);
    try {
      const found = deps.whichFn(binName, { ...(env || {}), PATH: enrichedPath });
      if (typeof found === "string" && found.trim() && fsImpl.existsSync(found.trim())) {
        return found.trim();
      }
    } catch {
      // Fall back to cross-platform path scan below.
    }
  }
  return findExecutableInPathDirs(binName, env, homeDir, platform, fsImpl);
}

export function resolveAgyBinary(env = process.env, homeDir = os.homedir(), deps = {}) {
  return resolveCliBinary("agy", env, homeDir, deps, [env?.AGY_CLI_BIN]);
}

export function resolveClaudeBridgeBinary(agentDir, env = process.env, homeDir = os.homedir(), deps = {}) {
  const fsImpl = deps.fs ?? fs;
  const extras = [];
  if (typeof agentDir === "string" && agentDir.trim()) {
    try {
      const cfgPath = path.join(agentDir.trim(), "claude-bridge.json");
      if (fsImpl.existsSync(cfgPath)) {
        const parsed = JSON.parse(fsImpl.readFileSync(cfgPath, "utf8"));
        const configuredPath = parsed?.provider?.pathToClaudeCodeExecutable;
        if (typeof configuredPath === "string" && configuredPath.trim()) {
          extras.push(configuredPath.trim());
        }
      }
    } catch {
      // Ignore malformed claude-bridge.json.
    }
  }
  if (typeof env?.CLAUDE_CODE_BIN === "string" && env.CLAUDE_CODE_BIN.trim()) {
    extras.push(env.CLAUDE_CODE_BIN.trim());
  }
  if (typeof env?.PI_CLAUDE_BIN === "string" && env.PI_CLAUDE_BIN.trim()) {
    extras.push(env.PI_CLAUDE_BIN.trim());
  }
  return resolveCliBinary("claude", env, homeDir, deps, extras);
}

export function resolveOpencodeBinary(env = process.env, homeDir = os.homedir(), deps = {}) {
  return resolveCliBinary("opencode", env, homeDir, deps, [env?.OPENCODE_PI_BIN]);
}

export function resolveCodexBinary(env = process.env, homeDir = os.homedir(), deps = {}) {
  return resolveCliBinary("codex", env, homeDir, deps, [env?.CODEX_CLI_BIN]);
}

export function isCliBridgeConfiguredInAgentDir(agentDir, bridgeId, fsImpl = fs) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return false;
  const pkgPatterns = {
    [CLI_BRIDGE_AGY_ID]: /pi-bridge-cli-agy\b/i,
    [CLI_BRIDGE_CLAUDE_ID]: /pi-claude-bridge\b/i,
    [CLI_BRIDGE_OPENCODE_ID]: /pi-opencode-cli-bridge\b/i,
    [CLI_BRIDGE_CODEX_ID]: /pi-codex(?:-cli)?-bridge\b/i,
  };
  const pkgRe = pkgPatterns[bridgeId];
  if (!pkgRe) return false;
  if (bridgeId === CLI_BRIDGE_CLAUDE_ID) {
    try {
      if (fsImpl.existsSync(path.join(agentDir, "claude-bridge.json"))) return true;
    } catch {
      // Ignore unreadable path.
    }
  }
  try {
    const settingsPath = path.join(agentDir, "settings.json");
    if (fsImpl.existsSync(settingsPath)) {
      const parsed = JSON.parse(fsImpl.readFileSync(settingsPath, "utf8"));
      if (parsed?.defaultProvider === bridgeId) return true;
      if (Array.isArray(parsed?.packages) && parsed.packages.some((p) => typeof p === "string" && pkgRe.test(p))) {
        return true;
      }
      if (parsed?.extensionChangelogVersions && typeof parsed.extensionChangelogVersions === "object") {
        if (Object.keys(parsed.extensionChangelogVersions).some((k) => pkgRe.test(k))) {
          return true;
        }
      }
    }
  } catch {
    // Ignore malformed settings.json.
  }
  try {
    const modelsPath = path.join(agentDir, "models.json");
    if (fsImpl.existsSync(modelsPath)) {
      const parsed = JSON.parse(fsImpl.readFileSync(modelsPath, "utf8"));
      if (parsed?.providers && typeof parsed.providers === "object" && Object.prototype.hasOwnProperty.call(parsed.providers, bridgeId)) {
        return true;
      }
    }
  } catch {
    // Ignore malformed models.json.
  }
  return false;
}

export function isAgyBridgeConfiguredInAgentDir(agentDir, fsImpl = fs) {
  return isCliBridgeConfiguredInAgentDir(agentDir, CLI_BRIDGE_AGY_ID, fsImpl);
}

export function readAgyTierFromBridgeFeeds(agentDir, fsImpl = fs) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const bridgeDir = path.join(agentDir, "desktop", "bridge");
  let entries;
  try {
    entries = fsImpl.readdirSync(bridgeDir);
  } catch {
    return null;
  }
  const files = entries
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      const full = path.join(bridgeDir, name);
      try {
        const st = fsImpl.statSync(full);
        return { full, mtimeMs: st.mtimeMs, size: st.size };
      } catch {
        return null;
      }
    })
    .filter((f) => f && f.size > 0 && f.size <= 131_072)
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, 8);

  for (const file of files) {
    try {
      const parsed = JSON.parse(fsImpl.readFileSync(file.full, "utf8"));
      if (parsed?.schema !== BRIDGE_FEED_SCHEMA || !Array.isArray(parsed.integrations)) continue;
      const agy = parsed.integrations.find((item) => item && item.id === "agy-account");
      if (!agy || String(agy.state || "").toLowerCase() !== "ready") continue;
      const detail = typeof agy.detail === "string" ? agy.detail.trim() : "";
      if (
        detail
        && detail.toLowerCase() !== "agy-cli"
        && detail.toLowerCase() !== "antigravity cli"
        && !/authentication required/i.test(detail)
      ) {
        return detail;
      }
    } catch {
      // Skip unreadable feed file.
    }
  }
  return null;
}

export function parseAgyLoginStatusOutput(stdout, stderr, exitCode) {
  const signedIn = exitCode === 0;
  const combinedLines = [stdout, stderr]
    .filter((s) => typeof s === "string" && s.trim())
    .join("\n")
    .split(/\r?\n/)
    .map(scrubCliLine)
    .filter(Boolean);

  if (!signedIn) {
    return {
      signedIn: false,
      tier: null,
      statusDetail: "Requiere inicio de sesión (agy login)",
    };
  }

  // Extract human-friendly tier/account detail if printed by `agy login --status`.
  let tier = null;
  for (const line of combinedLines) {
    const tierMatch = /\b(?:tier|plan)\s*[:=]\s*(.+)$/i.exec(line);
    if (tierMatch && tierMatch[1].trim()) {
      tier = tierMatch[1].trim().slice(0, 80);
      break;
    }
    const signedMatch = /^signed in(?:\s+as)?\s+(.+)$/i.exec(line);
    if (signedMatch && signedMatch[1].trim()) {
      tier = signedMatch[1].trim().slice(0, 80);
      break;
    }
  }
  return {
    signedIn: true,
    tier,
    statusDetail: tier || "Sesión activa vía CLI oficial",
  };
}

export function parseClaudeAuthStatusOutput(stdout, stderr, exitCode) {
  const rawOut = typeof stdout === "string" ? stdout.trim() : "";
  let parsed = null;
  if (rawOut) {
    const jsonStart = rawOut.indexOf("{");
    const jsonEnd = rawOut.lastIndexOf("}");
    if (jsonStart >= 0 && jsonEnd > jsonStart) {
      try {
        parsed = JSON.parse(rawOut.slice(jsonStart, jsonEnd + 1));
      } catch {
        parsed = null;
      }
    }
  }
  if (parsed && typeof parsed === "object") {
    if (parsed.loggedIn === true && exitCode === 0) {
      const parts = [];
      if (typeof parsed.email === "string" && parsed.email.trim()) parts.push(parsed.email.trim());
      if (typeof parsed.orgName === "string" && parsed.orgName.trim()) {
        parts.push(parsed.orgName.trim());
      } else if (typeof parsed.subscriptionType === "string" && parsed.subscriptionType.trim()) {
        parts.push(parsed.subscriptionType.trim());
      }
      const tier = parts.join(" · ") || "Sesión activa vía Claude Code CLI";
      return {
        signedIn: true,
        tier,
        blockedReason: null,
        statusDetail: tier,
      };
    }
    if (parsed.loggedIn === false) {
      return {
        signedIn: false,
        tier: null,
        blockedReason: null,
        statusDetail: "Requiere inicio de sesión (claude auth login)",
      };
    }
  }
  const errLine = [stderr, stdout]
    .filter((s) => typeof s === "string" && s.trim())
    .join("\n")
    .split(/\r?\n/)
    .map(scrubCliLine)
    .find(Boolean) || null;
  return {
    signedIn: false,
    tier: null,
    blockedReason: exitCode !== 0 ? errLine : null,
    statusDetail: errLine || "Requiere inicio de sesión (claude auth login)",
  };
}

export function parseOpencodeAuthListOutput(stdout, stderr, exitCode) {
  if (exitCode !== 0) {
    const errLine = scrubCliLine(stderr || stdout) || "Requiere inicio de sesión (opencode auth login)";
    return {
      signedIn: false,
      optionalAuth: false,
      tier: null,
      blockedReason: errLine,
      statusDetail: errLine,
    };
  }
  const lines = String(stdout || "")
    .split(/\r?\n/)
    .map(scrubCliLine)
    .filter((line) => line && !/^(?:no\s+(?:saved\s+)?credentials|provider\s+key|─+|-+)/i.test(line));
  if (lines.length > 0) {
    const label = lines.length === 1
      ? lines[0].slice(0, 72)
      : `${lines.length} credenciales activas`;
    return {
      signedIn: true,
      optionalAuth: false,
      tier: label,
      blockedReason: null,
      statusDetail: label,
    };
  }
  return {
    signedIn: false,
    optionalAuth: true,
    tier: null,
    blockedReason: null,
    statusDetail: "Modelos gratuitos activos · iniciá sesión para integraciones pagas",
  };
}

export function parseCodexLoginStatusOutput(stdout, stderr, exitCode) {
  const combined = [stdout, stderr]
    .filter((s) => typeof s === "string" && s.trim())
    .join("\n")
    .split(/\r?\n/)
    .map(scrubCliLine)
    .filter(Boolean);
  const firstLine = combined[0] || "";
  if (exitCode === 0 && !/not\s+logged\s+in/i.test(firstLine)) {
    return {
      signedIn: true,
      tier: firstLine || "Sesión activa vía Codex CLI",
      blockedReason: null,
      statusDetail: firstLine || "Sesión activa vía Codex CLI",
    };
  }
  return {
    signedIn: false,
    tier: null,
    blockedReason: null,
    statusDetail: "Requiere inicio de sesión (codex login)",
  };
}

function defaultRunCliCommand(bin, args, { cwd = undefined, env = process.env, timeout = AGY_STATUS_TIMEOUT_MS } = {}) {
  try {
    const inv = prepareWinShimInvocation(bin, args, env, process.platform);
    const stdout = execFileSync(inv.cmd, inv.args, {
      encoding: "utf8",
      timeout,
      cwd,
      env,
      windowsHide: true,
      ...(inv.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { code: 0, stdout, stderr: "" };
  } catch (err) {
    return {
      code: typeof err?.status === "number" ? err.status : 1,
      stdout: typeof err?.stdout === "string" ? err.stdout : "",
      stderr: typeof err?.stderr === "string" ? err.stderr : String(err?.message ?? ""),
    };
  }
}

export function getCliBridgeDescriptor(providerId) {
  switch (providerId) {
    case CLI_BRIDGE_AGY_ID:
      return {
        id: CLI_BRIDGE_AGY_ID,
        name: "Antigravity CLI",
        command: "agy",
        statusArgs: ["login", "--status"],
        loginArgs: ["login"],
        logoutArgs: ["logout"],
        loginCommand: "agy login",
        logoutCommand: "agy logout",
        searchTerms: ["agy", "agy-cli", "antigravity", "google", "pi-bridge-cli-agy", "cli"],
        resolveBinary: (agentDir, env, homeDir, deps) =>
          deps.agyBin !== undefined ? deps.agyBin : resolveAgyBinary(env, homeDir, deps),
        parseStatus: parseAgyLoginStatusOutput,
      };
    case CLI_BRIDGE_CLAUDE_ID:
      return {
        id: CLI_BRIDGE_CLAUDE_ID,
        name: "Claude Code CLI",
        command: "claude",
        statusArgs: ["auth", "status", "--json"],
        loginArgs: ["auth", "login"],
        logoutArgs: ["auth", "logout"],
        loginCommand: "claude auth login",
        logoutCommand: "claude auth logout",
        searchTerms: ["claude", "claude-bridge", "anthropic", "claude-code", "pi-claude-bridge", "cli"],
        resolveBinary: (agentDir, env, homeDir, deps) =>
          deps.claudeBin !== undefined ? deps.claudeBin : resolveClaudeBridgeBinary(agentDir, env, homeDir, deps),
        parseStatus: parseClaudeAuthStatusOutput,
      };
    case CLI_BRIDGE_OPENCODE_ID:
      return {
        id: CLI_BRIDGE_OPENCODE_ID,
        name: "OpenCode CLI",
        command: "opencode",
        statusArgs: ["auth", "list"],
        loginArgs: ["auth", "login"],
        logoutArgs: ["auth", "logout"],
        loginCommand: "opencode auth login",
        logoutCommand: "opencode auth logout",
        searchTerms: ["opencode", "opencode-cli", "pi-opencode-cli-bridge", "cli"],
        resolveBinary: (agentDir, env, homeDir, deps) =>
          deps.opencodeBin !== undefined ? deps.opencodeBin : resolveOpencodeBinary(env, homeDir, deps),
        parseStatus: parseOpencodeAuthListOutput,
      };
    case CLI_BRIDGE_CODEX_ID:
      return {
        id: CLI_BRIDGE_CODEX_ID,
        name: "Codex CLI",
        command: "codex",
        statusArgs: ["login", "status"],
        loginArgs: ["login"],
        logoutArgs: ["logout"],
        loginCommand: "codex login",
        logoutCommand: "codex logout",
        searchTerms: ["codex", "codex-cli", "openai", "cli"],
        resolveBinary: (agentDir, env, homeDir, deps) =>
          deps.codexBin !== undefined ? deps.codexBin : resolveCodexBinary(env, homeDir, deps),
        parseStatus: parseCodexLoginStatusOutput,
      };
    default:
      return null;
  }
}

export function buildCliBridgeProvider(agentDir, providerId, deps = {}) {
  const desc = getCliBridgeDescriptor(providerId);
  if (!desc) return null;
  const fsImpl = deps.fs ?? fs;
  const env = deps.env ?? process.env;
  const homeDir = deps.homeDir ?? os.homedir();
  const cwd = normalizeOptionalCwd(deps.cwd, fsImpl);
  const configuredInSettings = isCliBridgeConfiguredInAgentDir(agentDir, providerId, fsImpl);
  const bin = desc.resolveBinary(agentDir, env, homeDir, deps);

  // Symmetrical visibility across all official CLI bridges:
  // - `list` mode (`includeInstalledUnconfigured: true`): surface any bridge whose CLI binary is installed OR configured in agentDir.
  // - `bridges` alert mode (default): only probe bridges configured in this agentDir (or explicitly injected via deps for testing).
  const includeInstalledUnconfigured = Boolean(deps.includeInstalledUnconfigured);
  const hasExplicitBin = (providerId === CLI_BRIDGE_AGY_ID && deps.agyBin !== undefined)
    || (providerId === CLI_BRIDGE_CLAUDE_ID && deps.claudeBin !== undefined)
    || (providerId === CLI_BRIDGE_OPENCODE_ID && deps.opencodeBin !== undefined)
    || (providerId === CLI_BRIDGE_CODEX_ID && deps.codexBin !== undefined);
  if (!includeInstalledUnconfigured && !configuredInSettings && !hasExplicitBin) {
    return null;
  }
  if (!bin && !configuredInSettings) {
    return null;
  }

  let status;
  if (!bin) {
    status = {
      signedIn: false,
      missingBinary: true,
      optionalAuth: false,
      tier: null,
      blockedReason: null,
      statusDetail: `Binario oficial '${desc.command}' no encontrado en PATH`,
    };
  } else {
    const runStatus = deps.runStatus ?? ((b, args, opts) =>
      defaultRunCliCommand(b, args, { cwd: opts?.cwd, env, timeout: AGY_STATUS_TIMEOUT_MS }));
    const probe = runStatus(bin, desc.statusArgs, { cwd, env });
    status = {
      optionalAuth: false,
      blockedReason: null,
      ...desc.parseStatus(probe.stdout, probe.stderr, probe.code),
      missingBinary: false,
    };
  }

  const feedTier = providerId === CLI_BRIDGE_AGY_ID && status.signedIn
    ? readAgyTierFromBridgeFeeds(agentDir, fsImpl)
    : null;
  const tier = status.tier || feedTier || null;

  return {
    id: desc.id,
    name: desc.name,
    kind: "cli_bridge",
    baseUrl: null,
    configured: Boolean(status.signedIn),
    source: "cli_bridge",
    missingBinary: Boolean(status.missingBinary),
    optionalAuth: Boolean(status.optionalAuth),
    blockedReason: status.blockedReason || null,
    tier,
    statusDetail: tier || status.statusDetail,
    searchTerms: [...desc.searchTerms],
    oauth: null,
    apiKey: null,
    cliBridge: {
      command: desc.command,
      loginCommand: desc.loginCommand,
      logoutCommand: desc.logoutCommand,
      canLogin: Boolean(bin),
      canLogout: Boolean(bin && status.signedIn),
    },
  };
}

export function buildAgyCliBridgeProvider(agentDir, deps = {}) {
  const adapted = deps.runStatus
    ? { ...deps, runStatus: (bin) => deps.runStatus(bin) }
    : deps;
  return buildCliBridgeProvider(agentDir, CLI_BRIDGE_AGY_ID, adapted);
}

export function buildClaudeCliBridgeProvider(agentDir, deps = {}) {
  return buildCliBridgeProvider(agentDir, CLI_BRIDGE_CLAUDE_ID, deps);
}

export function buildOpencodeCliBridgeProvider(agentDir, deps = {}) {
  return buildCliBridgeProvider(agentDir, CLI_BRIDGE_OPENCODE_ID, deps);
}

export function buildCodexCliBridgeProvider(agentDir, deps = {}) {
  return buildCliBridgeProvider(agentDir, CLI_BRIDGE_CODEX_ID, deps);
}

export function buildAllCliBridgeProviders(agentDir, deps = {}) {
  const bridges = [];
  for (const id of CLI_BRIDGE_IDS) {
    const prov = buildCliBridgeProvider(agentDir, id, deps);
    if (prov) bridges.push(prov);
  }
  return bridges;
}

export function logoutCliBridge(agentDir, providerId, deps = {}) {
  const desc = getCliBridgeDescriptor(providerId);
  if (!desc) {
    return { ok: false, error: `CLI bridge no soportado: ${providerId}` };
  }
  const fsImpl = deps.fs ?? fs;
  const env = deps.env ?? process.env;
  const homeDir = deps.homeDir ?? os.homedir();
  const cwd = normalizeOptionalCwd(deps.cwd, fsImpl);
  const bin = desc.resolveBinary(agentDir, env, homeDir, deps);
  if (!bin) {
    return { ok: false, error: `No se encontró el binario oficial '${desc.command}' en PATH.` };
  }
  const runLogout = deps.runLogout ?? ((b, args, opts) =>
    defaultRunCliCommand(b, args, { cwd: opts?.cwd, env, timeout: AGY_LOGOUT_TIMEOUT_MS }));
  const res = runLogout(bin, desc.logoutArgs, { cwd, env });
  if (res.code !== 0) {
    const detail = scrubCliLine(res.stderr || res.stdout) || `${desc.logoutCommand} falló (exit ${res.code})`;
    return { ok: false, error: detail };
  }
  return { ok: true, provider: desc.id, cliBridge: true };
}

export function logoutAgyCliBridge(deps = {}) {
  const adapted = deps.runLogout
    ? { ...deps, runLogout: (bin) => deps.runLogout(bin) }
    : deps;
  return logoutCliBridge("", CLI_BRIDGE_AGY_ID, adapted);
}

function terminateChildGroup(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (child.pid > 0) {
      process.kill(-child.pid, "SIGTERM");
    }
  } catch {
    try { child.kill("SIGTERM"); } catch { /* ignore */ }
  }
  const forceKill = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) {
      try {
        if (child.pid > 0) process.kill(-child.pid, "SIGKILL");
      } catch {
        try { child.kill("SIGKILL"); } catch { /* ignore */ }
      }
    }
  }, 500);
  child.once?.("close", () => clearTimeout(forceKill));
  forceKill.unref?.();
}

export async function runCliBridgeLoginFlow(agentDir, runId, providerId, deps = {}) {
  const desc = getCliBridgeDescriptor(providerId);
  if (!desc) throw new Error(`Unsupported CLI bridge provider: ${providerId}`);
  const checked = validateLoginFlowArgs(agentDir, runId, providerId, CLI_BRIDGE_AUTH_TYPE);
  if (!checked.ok) throw new Error(checked.error);
  const { providersRoot, runDir } = checked;

  fs.mkdirSync(providersRoot, { recursive: true, mode: 0o700 });
  fs.chmodSync(providersRoot, 0o700);
  sweepStaleProviderRuns(agentDir, runId);
  fs.mkdirSync(runDir, { recursive: true, mode: 0o700 });
  fs.chmodSync(runDir, 0o700);

  const statePath = path.join(runDir, "state.json");
  const cancelPath = path.join(runDir, "cancel.flag");
  const state = {
    runId,
    provider: desc.id,
    providerName: desc.name,
    cliLoginCommand: desc.loginCommand,
    authType: CLI_BRIDGE_AUTH_TYPE,
    status: "starting",
    log: [`Iniciando flujo oficial de autenticación (${desc.loginCommand})…`],
    authUrl: null,
    device: null,
    prompt: null,
    finished: false,
    ok: false,
    error: null,
    updatedAt: new Date().toISOString(),
  };

  const flush = () => {
    state.updatedAt = new Date().toISOString();
    try {
      writeAtomicJson600(statePath, state);
    } catch {
      // Ignore transient write errors on cleanup.
    }
  };
  flush();

  const fsImpl = deps.fs ?? fs;
  const env = deps.env ?? process.env;
  const homeDir = deps.homeDir ?? os.homedir();
  const cwd = normalizeOptionalCwd(deps.cwd, fsImpl);
  const cliBin = desc.resolveBinary(agentDir, env, homeDir, deps);
  if (!cliBin) {
    state.status = "error";
    state.finished = true;
    state.ok = false;
    state.error = `No se encontró el binario oficial '${desc.command}' en PATH.`;
    flush();
    return state;
  }

  let child = null;
  let cancelled = false;
  let timedOut = false;

  const pollTimer = setInterval(() => {
    if (fs.existsSync(cancelPath)) {
      try { fs.unlinkSync(cancelPath); } catch { /* ignore */ }
      cancelled = true;
      terminateChildGroup(child);
    }
  }, 120);

  const timeoutMs = typeof deps.timeoutMs === "number" ? deps.timeoutMs : LOGIN_FLOW_TIMEOUT_MS;
  const safetyTimer = setTimeout(() => {
    timedOut = true;
    terminateChildGroup(child);
  }, timeoutMs);

  try {
    state.status = "running";
    flush();

    const spawnFn = deps.spawnFn ?? spawn;
    const exitResult = await new Promise((resolve) => {
      let lastErrorLine = "";
      try {
        const inv = deps.spawnFn
          ? { cmd: cliBin, args: desc.loginArgs, windowsVerbatimArguments: false }
          : prepareWinShimInvocation(cliBin, desc.loginArgs, env, process.platform);
        child = spawnFn(inv.cmd, inv.args, {
          env,
          cwd,
          detached: true,
          windowsHide: true,
          ...(inv.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (err) {
        resolve({ code: 127, errorLine: String(err?.message ?? err) });
        return;
      }

      const handleChunk = (chunk, isStderr) => {
        const text = chunk.toString("utf8");
        for (const rawLine of text.split(/\r?\n/)) {
          const ansiFree = rawLine.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
          const urlMatch = URL_IN_LINE_RE.exec(ansiFree);
          if (urlMatch && !state.authUrl) {
            state.authUrl = {
              url: urlMatch[1],
              instructions: `Completá el inicio de sesión oficial de ${desc.name} en el navegador. Si no se abrió automáticamente, podés abrir el enlace desde acá.`,
              autoOpenedByCli: true,
            };
          }
          const clean = scrubCliLine(ansiFree);
          if (!clean) continue;
          if (isStderr) lastErrorLine = clean;
          state.log = [...state.log.slice(-11), clean];
        }
        flush();
      };

      child.stdout?.on("data", (c) => handleChunk(c, false));
      child.stderr?.on("data", (c) => handleChunk(c, true));
      child.on("error", (err) => {
        resolve({ code: 127, errorLine: scrubCliLine(String(err?.message ?? err)) });
      });
      child.on("close", (code) => {
        resolve({ code: typeof code === "number" ? code : 1, errorLine: lastErrorLine });
      });
    });

    if (cancelled) {
      state.status = "error";
      state.finished = true;
      state.ok = false;
      state.error = "Inicio de sesión cancelado";
      flush();
      return state;
    }
    if (timedOut) {
      state.status = "error";
      state.finished = true;
      state.ok = false;
      state.error = "Tiempo máximo de inicio de sesión agotado (5 min).";
      flush();
      return state;
    }
    if (exitResult.code !== 0) {
      state.status = "error";
      state.finished = true;
      state.ok = false;
      state.error = exitResult.errorLine || `${desc.loginCommand} finalizó con error (exit ${exitResult.code})`;
      flush();
      return state;
    }

    // Confirm real active session via official status command (never touching auth.json).
    const verifyStatus = deps.runStatus ?? ((b, args, opts) =>
      defaultRunCliCommand(b, args, { cwd: opts?.cwd, env, timeout: AGY_STATUS_TIMEOUT_MS }));
    const verified = verifyStatus(cliBin, desc.statusArgs, { cwd, env });
    const parsedVerify = desc.parseStatus(verified.stdout ?? "", verified.stderr ?? "", verified.code);
    if (verified.code !== 0 || (desc.id !== CLI_BRIDGE_OPENCODE_ID && !parsedVerify.signedIn)) {
      state.status = "error";
      state.finished = true;
      state.ok = false;
      state.error = parsedVerify.blockedReason || `${desc.loginCommand} terminó pero la verificación de sesión no reportó una cuenta activa.`;
      flush();
      return state;
    }

    state.status = "done";
    state.finished = true;
    state.ok = true;
    state.error = null;
    flush();
    return state;
  } finally {
    clearInterval(pollTimer);
    clearTimeout(safetyTimer);
    terminateChildGroup(child);
  }
}

export async function runAgyCliLoginFlow(agentDir, runId, deps = {}) {
  const adapted = deps.runStatus
    ? { ...deps, runStatus: (bin) => deps.runStatus(bin) }
    : deps;
  return runCliBridgeLoginFlow(agentDir, runId, CLI_BRIDGE_AGY_ID, adapted);
}

function parseCliArgsWithOptionalCwd(argv) {
  const positional = [];
  let cwd = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--cwd" && i + 1 < argv.length) {
      cwd = argv[i + 1];
      i += 1;
      continue;
    }
    positional.push(argv[i]);
  }
  return { positional, cwd };
}

async function main() {
  const { positional, cwd } = parseCliArgsWithOptionalCwd(process.argv.slice(2));
  const [cmd, arg1, arg2, arg3, arg4] = positional;
  const agentDir = path.resolve(
    typeof arg1 === "string" && arg1.trim()
      ? arg1.trim()
      : (process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".gentle-shell", "agent")),
  );

  if (cmd === "bridges") {
    const bridges = buildAllCliBridgeProviders(agentDir, { cwd });
    process.stdout.write(`${JSON.stringify({ ok: true, bridges })}\n`);
    return;
  }

  if (cmd === "list") {
    sweepStaleProviderRuns(agentDir);
    const { runtime } = await createRuntime(agentDir);
    // Keep CLI bridge providers strictly isolated from auth.json / models.json entries
    const providers = listProvidersFromRuntime(runtime).filter((p) => !CLI_BRIDGE_IDS.has(p.id));
    for (const bridge of buildAllCliBridgeProviders(agentDir, { cwd, includeInstalledUnconfigured: true })) {
      providers.push(bridge);
    }
    process.stdout.write(`${JSON.stringify({ ok: true, providers })}\n`);
    return;
  }

  if (cmd === "logout") {
    sweepStaleProviderRuns(agentDir);
    const provider = typeof arg2 === "string" ? arg2.trim() : "";
    if (!PROVIDER_ID_RE.test(provider)) {
      process.stdout.write(`${JSON.stringify({ ok: false, error: "Proveedor inválido" })}\n`);
      process.exitCode = 1;
      return;
    }
    if (CLI_BRIDGE_IDS.has(provider)) {
      const result = logoutCliBridge(agentDir, provider, { cwd });
      process.stdout.write(`${JSON.stringify(result)}\n`);
      if (!result.ok) process.exitCode = 1;
      return;
    }
    const { runtime } = await createRuntime(agentDir);
    await runtime.logout(provider);
    process.stdout.write(`${JSON.stringify({ ok: true, provider })}\n`);
    return;
  }

  if (cmd === "login") {
    const runId = String(arg2 || "");
    const provider = String(arg3 || "");
    const authType = String(arg4 || "oauth");
    if (CLI_BRIDGE_IDS.has(provider) && authType === CLI_BRIDGE_AUTH_TYPE) {
      await runCliBridgeLoginFlow(agentDir, runId, provider, { cwd });
      return;
    }
    await runLoginFlow(agentDir, runId, provider, authType);
    return;
  }

  process.stdout.write(`${JSON.stringify({ ok: false, error: `Unknown command: ${cmd || "(empty)"}` })}\n`);
  process.exitCode = 1;
}

function isDirectCliEntry() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return import.meta.url === pathToFileURL(process.argv[1]).href;
  }
}

if (isDirectCliEntry()) {
  main().catch((err) => {
    process.stdout.write(`${JSON.stringify({ ok: false, error: String(err?.message ?? err ?? "error") })}\n`);
    process.exitCode = 1;
  });
}
