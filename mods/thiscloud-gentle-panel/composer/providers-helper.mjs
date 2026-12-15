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
 *   node providers-helper.mjs list   <agentDir>
 *   node providers-helper.mjs logout <agentDir> <provider>
 *   node providers-helper.mjs login  <agentDir> <runId> <provider> <oauth|api_key>
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CLI_BRIDGE_AGY_ID = "agy-cli";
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

export function resolveGentlePiRoots(env = process.env) {
  const candidates = [];
  if (typeof env.GENTLE_PI_ROOT === "string" && env.GENTLE_PI_ROOT.trim()) {
    candidates.push(env.GENTLE_PI_ROOT.trim());
  }
  try {
    const found = execFileSync("which", ["gentle-shell"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (found) {
      const real = fs.realpathSync(found);
      candidates.push(path.dirname(path.dirname(real)));
    }
  } catch {
    // Fallback to well-known locations below.
  }
  const homeDir = os.homedir();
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
  candidates.push(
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
  try {
    const foundPi = execFileSync("which", ["pi"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (foundPi) {
      let cur = path.dirname(fs.realpathSync(foundPi));
      for (let i = 0; i < 4; i += 1) {
        standalonePiCandidates.push(cur);
        const parent = path.dirname(cur);
        if (parent === cur) break;
        cur = parent;
      }
    }
  } catch {
    // Ignore when `pi` is not on PATH.
  }
  standalonePiCandidates.push(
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
  if (authType === CLI_BRIDGE_AUTH_TYPE && provider !== CLI_BRIDGE_AGY_ID) {
    return { ok: false, error: "Unsupported CLI bridge provider" };
  }
  if (provider === CLI_BRIDGE_AGY_ID && authType !== CLI_BRIDGE_AUTH_TYPE) {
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

export function resolveAgyBinary(env = process.env, homeDir = os.homedir(), deps = {}) {
  const fsImpl = deps.fs ?? fs;
  const whichFn = deps.whichFn ?? ((bin, execEnv) =>
    execFileSync("which", [bin], { encoding: "utf8", env: execEnv, stdio: ["ignore", "pipe", "ignore"] }).trim());
  const localBin = path.join(homeDir, ".local", "bin");
  const currentPath = String(env?.PATH || "");
  const enrichedPath = currentPath.split(path.delimiter).includes(localBin)
    ? currentPath
    : [localBin, currentPath].filter(Boolean).join(path.delimiter);
  try {
    const found = whichFn("agy", { ...(env || {}), PATH: enrichedPath });
    if (typeof found === "string" && found.trim() && fsImpl.existsSync(found.trim())) {
      return found.trim();
    }
  } catch {
    // Fall back to standard locations below.
  }
  const fallbacks = [
    path.join(homeDir, ".local", "bin", "agy"),
    "/usr/local/bin/agy",
    "/usr/bin/agy",
  ];
  for (const candidate of fallbacks) {
    try {
      if (fsImpl.existsSync(candidate)) return candidate;
    } catch {
      // Ignore unreadable path.
    }
  }
  return null;
}

export function isAgyBridgeConfiguredInAgentDir(agentDir, fsImpl = fs) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return false;
  try {
    const settingsPath = path.join(agentDir, "settings.json");
    if (fsImpl.existsSync(settingsPath)) {
      const parsed = JSON.parse(fsImpl.readFileSync(settingsPath, "utf8"));
      if (parsed?.defaultProvider === CLI_BRIDGE_AGY_ID) return true;
      if (Array.isArray(parsed?.packages) && parsed.packages.some((p) => typeof p === "string" && /pi-bridge-cli-agy\b/i.test(p))) {
        return true;
      }
      if (parsed?.extensionChangelogVersions && typeof parsed.extensionChangelogVersions === "object") {
        if (Object.keys(parsed.extensionChangelogVersions).some((k) => /pi-bridge-cli-agy\b/i.test(k))) {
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
      if (parsed?.providers && typeof parsed.providers === "object" && Object.prototype.hasOwnProperty.call(parsed.providers, CLI_BRIDGE_AGY_ID)) {
        return true;
      }
    }
  } catch {
    // Ignore malformed models.json.
  }
  return false;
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

export function buildAgyCliBridgeProvider(agentDir, deps = {}) {
  const fsImpl = deps.fs ?? fs;
  const env = deps.env ?? process.env;
  const homeDir = deps.homeDir ?? os.homedir();
  const agyBin = deps.agyBin !== undefined ? deps.agyBin : resolveAgyBinary(env, homeDir, deps);
  const configuredInSettings = isAgyBridgeConfiguredInAgentDir(agentDir, fsImpl);
  if (!agyBin && !configuredInSettings) {
    return null;
  }

  let status;
  if (!agyBin) {
    status = {
      signedIn: false,
      missingBinary: true,
      tier: null,
      statusDetail: "Binario oficial 'agy' no encontrado en PATH",
    };
  } else {
    const runStatus = deps.runStatus ?? ((bin) => {
      try {
        const stdout = execFileSync(bin, ["login", "--status"], {
          encoding: "utf8",
          timeout: AGY_STATUS_TIMEOUT_MS,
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
    });
    const probe = runStatus(agyBin);
    status = {
      ...parseAgyLoginStatusOutput(probe.stdout, probe.stderr, probe.code),
      missingBinary: false,
    };
  }

  const feedTier = status.signedIn ? readAgyTierFromBridgeFeeds(agentDir, fsImpl) : null;
  const tier = status.tier || feedTier || null;

  return {
    id: CLI_BRIDGE_AGY_ID,
    name: "Antigravity CLI",
    kind: "cli_bridge",
    baseUrl: null,
    configured: Boolean(status.signedIn),
    source: "cli_bridge",
    missingBinary: Boolean(status.missingBinary),
    tier,
    statusDetail: tier || status.statusDetail,
    searchTerms: ["agy", "agy-cli", "antigravity", "google", "pi-bridge-cli-agy", "cli"],
    oauth: null,
    apiKey: null,
    cliBridge: {
      command: "agy",
      loginCommand: "agy login",
      logoutCommand: "agy logout",
      canLogin: Boolean(agyBin),
      canLogout: Boolean(agyBin && status.signedIn),
    },
  };
}

export function logoutAgyCliBridge(deps = {}) {
  const env = deps.env ?? process.env;
  const homeDir = deps.homeDir ?? os.homedir();
  const agyBin = deps.agyBin !== undefined ? deps.agyBin : resolveAgyBinary(env, homeDir, deps);
  if (!agyBin) {
    return { ok: false, error: "No se encontró el binario oficial 'agy' en PATH." };
  }
  const runLogout = deps.runLogout ?? ((bin) => {
    try {
      const stdout = execFileSync(bin, ["logout"], {
        encoding: "utf8",
        timeout: AGY_LOGOUT_TIMEOUT_MS,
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
  });
  const res = runLogout(agyBin);
  if (res.code !== 0) {
    const detail = scrubCliLine(res.stderr || res.stdout) || `agy logout falló (exit ${res.code})`;
    return { ok: false, error: detail };
  }
  return { ok: true, provider: CLI_BRIDGE_AGY_ID, cliBridge: true };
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

export async function runAgyCliLoginFlow(agentDir, runId, deps = {}) {
  const checked = validateLoginFlowArgs(agentDir, runId, CLI_BRIDGE_AGY_ID, CLI_BRIDGE_AUTH_TYPE);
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
    provider: CLI_BRIDGE_AGY_ID,
    authType: CLI_BRIDGE_AUTH_TYPE,
    status: "starting",
    log: ["Iniciando flujo oficial de autenticación (agy login)…"],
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

  const env = deps.env ?? process.env;
  const homeDir = deps.homeDir ?? os.homedir();
  const agyBin = deps.agyBin !== undefined ? deps.agyBin : resolveAgyBinary(env, homeDir, deps);
  if (!agyBin) {
    state.status = "error";
    state.finished = true;
    state.ok = false;
    state.error = "No se encontró el binario oficial 'agy' en PATH.";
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
        child = spawnFn(agyBin, ["login"], {
          env,
          detached: true,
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
              instructions: "Completá el inicio de sesión oficial de Antigravity CLI en el navegador. Si no se abrió automáticamente, podés abrir el enlace desde acá.",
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
      state.error = exitResult.errorLine || `agy login finalizó con error (exit ${exitResult.code})`;
      flush();
      return state;
    }

    // Confirm real active session via official `agy login --status` (never touching auth.json).
    const verifyStatus = deps.runStatus ?? ((bin) => {
      try {
        execFileSync(bin, ["login", "--status"], {
          encoding: "utf8",
          timeout: AGY_STATUS_TIMEOUT_MS,
          stdio: ["ignore", "pipe", "pipe"],
        });
        return { code: 0 };
      } catch (err) {
        return { code: typeof err?.status === "number" ? err.status : 1 };
      }
    });
    const verified = verifyStatus(agyBin);
    if (verified.code !== 0) {
      state.status = "error";
      state.finished = true;
      state.ok = false;
      state.error = "agy login terminó pero agy login --status no reportó una sesión activa.";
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

async function main() {
  const [cmd, arg1, arg2, arg3, arg4] = process.argv.slice(2);
  const agentDir = path.resolve(
    typeof arg1 === "string" && arg1.trim()
      ? arg1.trim()
      : (process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".gentle-shell", "agent")),
  );

  if (cmd === "list") {
    sweepStaleProviderRuns(agentDir);
    const { runtime } = await createRuntime(agentDir);
    // Keep CLI bridge providers strictly isolated from auth.json / models.json entries
    const providers = listProvidersFromRuntime(runtime).filter((p) => p.id !== CLI_BRIDGE_AGY_ID);
    const agyBridge = buildAgyCliBridgeProvider(agentDir);
    if (agyBridge) {
      providers.push(agyBridge);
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
    if (provider === CLI_BRIDGE_AGY_ID) {
      const result = logoutAgyCliBridge();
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
    if (provider === CLI_BRIDGE_AGY_ID && authType === CLI_BRIDGE_AUTH_TYPE) {
      await runAgyCliLoginFlow(agentDir, runId);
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
