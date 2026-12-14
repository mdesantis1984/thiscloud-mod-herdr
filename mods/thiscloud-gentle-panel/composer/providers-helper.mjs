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

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PROVIDER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SAFE_RUN_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
const NATIVE_PROVIDERS_TIMEOUT_MS = 3_000;
const LOGIN_FLOW_TIMEOUT_MS = 5 * 60 * 1000;
const STALE_RUN_MAX_AGE_MS = 15 * 60 * 1000;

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
  if (authType !== "oauth" && authType !== "api_key") {
    return { ok: false, error: "Invalid authType" };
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

  // Register gentle-pi native providers (bounded to 3s, best effort).
  if (typeof runtime.registerNativeProvider === "function") {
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
    const providers = listProvidersFromRuntime(runtime);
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
    const { runtime } = await createRuntime(agentDir);
    await runtime.logout(provider);
    process.stdout.write(`${JSON.stringify({ ok: true, provider })}\n`);
    return;
  }

  if (cmd === "login") {
    await runLoginFlow(agentDir, String(arg2 || ""), String(arg3 || ""), String(arg4 || "oauth"));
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
