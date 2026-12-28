// Per-session MCP Server manager & Herdr live bridge for Pi / Gentle Shell.
// Wraps Pi's official `createMcpExtension` (replacing `builtin:mcp` via `/mcp`),
// discovers MCPs across global, project, other Gentle Shell homes, and previously
// seen project configs (path-only index, zero secrets duplicated), applies
// per-session overrides persisted in the Pi session branch (`pi.appendEntry`),
// emits sanitized `thiscloud.mcp-state/v1` snapshots, and processes authenticated
// `thiscloud.mcp-action/v1` inbox actions from `thiscloud-gentle-panel`.

import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MCP_INBOX_WATCHED_POLL_INTERVAL_MS = 2500;
export const MCP_STATUS_REFRESH_INTERVAL_MS = 15_000;

export const THISCLOUD_MCP_STATE_SCHEMA = "thiscloud.mcp-state/v1";
export const THISCLOUD_MCP_ACTION_SCHEMA = "thiscloud.mcp-action/v1";
export const THISCLOUD_MCP_SOURCES_SCHEMA = "thiscloud.mcp-sources/v1";
export const THISCLOUD_MCP_SESSION_ENTRY_TYPE = "thiscloud-mcp-session";

export const MCP_EXPOSURES = Object.freeze(["codemode", "deferred", "direct", "hidden"]);
export const MCP_PROTOCOLS = Object.freeze(["auto", "2026-07-28"]);
const MCP_EXPOSURE_SET = new Set(MCP_EXPOSURES);
const MCP_PROTOCOL_SET = new Set(MCP_PROTOCOLS);
const MCP_OVERRIDE_KEYS = new Set(["enabled", "exposure", "toolExposure"]);
const SERVER_NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SAFE_SLUG_RE = /^[A-Za-z0-9_-]{1,128}$/;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const MCP_RESOURCE_TOOL_NAMES = new Set([
  "list_mcp_resources",
  "list_mcp_resource_templates",
  "read_mcp_resource",
]);
const MAX_TOOL_EXPOSURE_RULES = 200;
const MAX_SOURCES_INDEX = 100;
const MAX_ERROR_CHARS = 240;
const MAX_DESCRIPTION_CHARS = 500;
const MAX_INSTRUCTIONS_CHARS = 600;
const MAX_TIMEOUT_SECONDS = 3600;

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringRecord(value) {
  return isRecord(value) && Object.values(value).every((v) => typeof v === "string");
}

function stripBom(text) {
  return typeof text === "string" && text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function normalizeMcpNamespace(name) {
  return typeof name === "string" ? name.replace(/-/g, "_") : "";
}

export function normalizeExposureValue(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "codemode-deferred") return "codemode";
  return MCP_EXPOSURE_SET.has(trimmed) ? trimmed : null;
}

export function normalizeProtocolValue(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return MCP_PROTOCOL_SET.has(trimmed) ? trimmed : null;
}

export function normalizeTimeoutValue(value) {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0 || num > MAX_TIMEOUT_SECONDS) return null;
  return Math.round(num * 100) / 100;
}

export function normalizeToolExposureMap(raw) {
  if (!isRecord(raw)) return null;
  const out = {};
  let count = 0;
  for (const [key, val] of Object.entries(raw)) {
    const cleanKey = typeof key === "string" ? key.trim() : "";
    if (!cleanKey || cleanKey.length > 160 || /[\u0000-\u001f\u007f]/.test(cleanKey)) continue;
    const exp = normalizeExposureValue(val);
    if (!exp) return null;
    out[cleanKey] = exp;
    count += 1;
    if (count >= MAX_TOOL_EXPOSURE_RULES) break;
  }
  return out;
}

export function toolPatternToRegExp(pattern) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`);
}

export function resolveEffectiveToolExposure(config, toolName) {
  const overrides = isRecord(config?.toolExposure) ? config.toolExposure : {};
  if (Object.prototype.hasOwnProperty.call(overrides, toolName)) {
    const exact = normalizeExposureValue(overrides[toolName]);
    if (exact) return { exposure: exact, isOverride: true, matchedPattern: toolName };
  }
  for (const [pattern, val] of Object.entries(overrides)) {
    if (!pattern.includes("*")) continue;
    const exp = normalizeExposureValue(val);
    if (exp && toolPatternToRegExp(pattern).test(toolName)) {
      return { exposure: exp, isOverride: true, matchedPattern: pattern };
    }
  }
  const base = normalizeExposureValue(config?.exposure) ?? "codemode";
  return { exposure: base, isOverride: false, matchedPattern: null };
}

export function desktopSessionSlug(sessionId) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return "";
  const trimmed = sessionId.trim();
  if (SAFE_SLUG_RE.test(trimmed)) return trimmed;
  return crypto.createHash("sha256").update(trimmed).digest("hex");
}

function isHttpUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isValidAuth(auth, url) {
  if (auth === undefined) return true;
  if (!isRecord(auth) || typeof auth.provider !== "string" || !auth.provider.trim()) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || LOOPBACK_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

function hasAuthorizationHeader(headers) {
  if (!isRecord(headers)) return false;
  return Object.keys(headers).some((k) => k.toLowerCase() === "authorization");
}

export function inferServerTransport(config) {
  if (!isRecord(config)) return null;
  if (typeof config.url === "string") return "http";
  if (typeof config.command === "string") return "stdio";
  if (config.type === "http" || config.type === "streamable-http") return "http";
  if (config.type === "stdio") return "stdio";
  return null;
}

export function serverUsesOAuth(config) {
  if (!isRecord(config) || typeof config.url !== "string") return false;
  if (config.auth !== undefined) return false;
  if (hasAuthorizationHeader(config.headers)) return false;
  return true;
}

export function isProjectOverrideEntry(entry) {
  return (
    isRecord(entry) &&
    entry.command === undefined &&
    entry.url === undefined &&
    entry.type === undefined
  );
}

/**
 * Validates and normalizes a raw MCP server config entry per Pi's `mcp.schema.json`.
 * Returns `{ ok: true, config, transport }` or `{ ok: false, error }`.
 */
export function validateRawMcpServerEntry(name, raw) {
  if (typeof name !== "string" || !SERVER_NAME_RE.test(name)) {
    return { ok: false, error: `Invalid server name "${String(name)}"` };
  }
  if (!isRecord(raw)) {
    return { ok: false, error: `server "${name}": expected object` };
  }
  if (raw.type === "sse") {
    return { ok: false, error: `server "${name}": legacy SSE transport is not supported` };
  }
  if (raw.enabled !== undefined && typeof raw.enabled !== "boolean") {
    return { ok: false, error: `server "${name}": enabled must be boolean` };
  }
  if (raw.description !== undefined && typeof raw.description !== "string") {
    return { ok: false, error: `server "${name}": description must be string` };
  }
  if (raw.timeout !== undefined && normalizeTimeoutValue(raw.timeout) === null) {
    return { ok: false, error: `server "${name}": timeout must be a positive number` };
  }
  if (raw.protocol !== undefined && normalizeProtocolValue(raw.protocol) === null) {
    return { ok: false, error: `server "${name}": invalid protocol` };
  }
  let exposure;
  if (raw.exposure !== undefined) {
    exposure = normalizeExposureValue(raw.exposure);
    if (!exposure) return { ok: false, error: `server "${name}": invalid exposure` };
  }
  let toolExposure;
  if (raw.toolExposure !== undefined) {
    toolExposure = normalizeToolExposureMap(raw.toolExposure);
    if (!toolExposure) return { ok: false, error: `server "${name}": invalid toolExposure` };
  }

  const normalized = { ...raw };
  if (exposure !== undefined) normalized.exposure = exposure;
  if (toolExposure !== undefined) normalized.toolExposure = toolExposure;

  if (typeof raw.url === "string" && (raw.type === undefined || raw.type === "http" || raw.type === "streamable-http")) {
    if (!isHttpUrl(raw.url)) {
      return { ok: false, error: `server "${name}": invalid HTTP url` };
    }
    if (raw.headers !== undefined && !isStringRecord(raw.headers)) {
      return { ok: false, error: `server "${name}": headers must be string map` };
    }
    if (!isValidAuth(raw.auth, raw.url)) {
      return { ok: false, error: `server "${name}": invalid auth configuration` };
    }
    return { ok: true, config: normalized, transport: "http" };
  }

  if (typeof raw.command === "string" && (raw.type === undefined || raw.type === "stdio")) {
    if (raw.args !== undefined && !(Array.isArray(raw.args) && raw.args.every((a) => typeof a === "string"))) {
      return { ok: false, error: `server "${name}": args must be string array` };
    }
    if (raw.env !== undefined && !isStringRecord(raw.env)) {
      return { ok: false, error: `server "${name}": env must be string map` };
    }
    if (raw.cwd !== undefined && typeof raw.cwd !== "string") {
      return { ok: false, error: `server "${name}": cwd must be string` };
    }
    return { ok: true, config: normalized, transport: "stdio" };
  }

  return { ok: false, error: `server "${name}": needs command (stdio) or url (http)` };
}

export function scrubErrorMessage(raw) {
  if (typeof raw !== "string") return null;
  const first = raw.split(/\r?\n/)[0]?.trim() ?? "";
  if (!first) return null;
  const scrubbed = first
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [redacted]")
    .replace(/\b(token|api[_-]?key|secret|password)(\s*[=:]\s*)[^\s,;]+/gi, "$1$2[redacted]");
  return scrubbed.length > MAX_ERROR_CHARS ? `${scrubbed.slice(0, MAX_ERROR_CHARS - 1)}…` : scrubbed;
}

export function classifyMcpErrorKind(state, errorText) {
  if (state === "needs-auth") return "auth";
  if (state !== "failed" && state !== "error") return null;
  const msg = typeof errorText === "string" ? errorText.toLowerCase() : "";
  if (!msg) return "unknown";
  if (/(auth|401|403|oauth|sign.?in|unauthoriz|token)/.test(msg)) return "auth";
  if (/(timeout|timed out|etimedout|aborted)/.test(msg)) return "timeout";
  if (/(config|invalid|enoent|not found|command)/.test(msg)) return "config";
  if (/(connect|econn|socket|network|http|eof|closed|broken pipe|spawn|exit)/.test(msg)) return "transport";
  return "unknown";
}

function readJsonFileSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return { status: "missing", data: null, error: null };
    const raw = stripBom(fs.readFileSync(filePath, "utf8"));
    const data = JSON.parse(raw);
    if (!isRecord(data)) return { status: "invalid", data: null, error: `${filePath}: expected JSON object` };
    return { status: "valid", data, error: null };
  } catch (err) {
    return {
      status: "invalid",
      data: null,
      error: `${filePath}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function writeAtomicJsonFile(filePath, payload) {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
    try {
      fs.chmodSync(tmp, 0o600);
    } catch {
      // Best-effort permission hardening.
    }
    fs.renameSync(tmp, filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads the path-only project MCP sources registry (`thiscloud-mcp-sources.json`).
 * Only stores file paths and project labels — never stores server configs or secrets.
 */
export function readMcpSourcesIndex(sourcesFilePath) {
  const res = readJsonFileSafe(sourcesFilePath);
  if (res.status !== "valid" || res.data.schema !== THISCLOUD_MCP_SOURCES_SCHEMA) {
    return [];
  }
  if (!Array.isArray(res.data.projectFiles)) return [];
  const seen = new Set();
  const list = [];
  for (const item of res.data.projectFiles) {
    if (!isRecord(item) || typeof item.path !== "string" || !path.isAbsolute(item.path)) continue;
    const resolved = path.resolve(item.path);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    list.push({
      path: resolved,
      projectName: typeof item.projectName === "string" && item.projectName.trim()
        ? item.projectName.trim().slice(0, 80)
        : path.basename(path.dirname(path.dirname(resolved))) || "proyecto",
      lastSeenAt: typeof item.lastSeenAt === "string" ? item.lastSeenAt : null,
    });
    if (list.length >= MAX_SOURCES_INDEX) break;
  }
  return list;
}

export function recordProjectMcpSource(sourcesFilePath, projectMcpPath, cwd) {
  if (!sourcesFilePath || !projectMcpPath || !path.isAbsolute(projectMcpPath)) return;
  const resolved = path.resolve(projectMcpPath);
  const projectName = cwd ? path.basename(path.resolve(cwd)) : path.basename(path.dirname(path.dirname(resolved)));
  const existing = readMcpSourcesIndex(sourcesFilePath).filter((item) => item.path !== resolved);
  const now = new Date().toISOString();
  const next = [{ path: resolved, projectName: projectName || "proyecto", lastSeenAt: now }, ...existing].slice(
    0,
    MAX_SOURCES_INDEX,
  );
  writeAtomicJsonFile(sourcesFilePath, {
    schema: THISCLOUD_MCP_SOURCES_SCHEMA,
    updatedAt: now,
    projectFiles: next,
  });
}

function expandHomePath(candidate, homeDir) {
  if (typeof candidate !== "string") return null;
  const trimmed = candidate.trim();
  if (!trimmed) return null;
  if (trimmed === "~") return path.resolve(homeDir);
  if (trimmed.startsWith("~/")) return path.resolve(homeDir, trimmed.slice(2));
  if (path.isAbsolute(trimmed)) return path.resolve(trimmed);
  return null;
}

function friendlyHomeLabel(dirPath, homeDir) {
  const rel = path.relative(homeDir, dirPath);
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
    const parts = rel.split(path.sep).filter(Boolean);
    if (parts[0] === ".gentle-shell" && parts[1] === "profiles" && parts[2]) {
      return `Perfil: ${parts[2]}`;
    }
    if (parts[0] === ".gentle-shell-work") return "Home: work";
    if (parts[0] === ".gentle-shell") return "Home: personal";
    if (parts[0] === ".pi") return "Home: ~/.pi";
    return `Home: ${parts[0]}`;
  }
  return `Home: ${path.basename(dirPath)}`;
}

/**
 * Discovers additional `mcp.json` files on this machine (other Gentle Shell homes,
 * `~/.pi/agent/mcp.json`, and previously seen trusted project `.pi/mcp.json` files).
 */
export function discoverMachineMcpFiles({
  agentDir,
  cwd = "",
  homeDir = os.homedir(),
  sourcesFilePath = null,
}) {
  const currentGlobal = path.resolve(agentDir, "mcp.json");
  const currentProject = cwd ? path.resolve(cwd, ".pi", "mcp.json") : null;
  const seen = new Set([currentGlobal]);
  if (currentProject) seen.add(currentProject);

  const files = [];
  const pushFile = (filePath, kind, label) => {
    const resolved = path.resolve(filePath);
    if (seen.has(resolved)) return;
    if (!fs.existsSync(resolved)) return;
    seen.add(resolved);
    files.push({ path: resolved, kind, label });
  };

  // Other Gentle Shell homes from ~/.gentle-shell/config.json
  const launcherCfg = readJsonFileSafe(path.join(homeDir, ".gentle-shell", "config.json"));
  if (launcherCfg.status === "valid") {
    if (typeof launcherCfg.data.home === "string") {
      const dir = expandHomePath(launcherCfg.data.home, homeDir);
      if (dir) pushFile(path.join(dir, "mcp.json"), "other-home", friendlyHomeLabel(dir, homeDir));
    }
    if (isRecord(launcherCfg.data.provisioned)) {
      for (const dirKey of Object.keys(launcherCfg.data.provisioned)) {
        const dir = expandHomePath(dirKey, homeDir);
        if (dir) pushFile(path.join(dir, "mcp.json"), "other-home", friendlyHomeLabel(dir, homeDir));
      }
    }
  }

  // Standard ~/.pi/agent/mcp.json
  pushFile(path.join(homeDir, ".pi", "agent", "mcp.json"), "other-home", "Home: ~/.pi");

  // Previously recorded trusted project .pi/mcp.json files
  if (sourcesFilePath) {
    for (const item of readMcpSourcesIndex(sourcesFilePath)) {
      pushFile(item.path, "other-project", `Proyecto: ${item.projectName}`);
    }
  }

  return files;
}

/**
 * Loads the complete MCP catalog for a session:
 * 1. Global `<agentDir>/mcp.json`
 * 2. Trusted project `<cwd>/.pi/mcp.json` (honoring Pi override & auth rules)
 * 3. Machine-wide catalog (other Gentle Shell homes, `~/.pi/agent/mcp.json`, known project `.pi/mcp.json`),
 *    imported with `defaultEnabled: false` so they appear in the UI and can be enabled per-session.
 */
export function loadMachineMcpCatalog({
  agentDir,
  cwd = "",
  projectTrusted = false,
  homeDir = os.homedir(),
  sourcesFilePath = null,
}) {
  const servers = new Map();
  const errors = [];
  let autoEnableCodemode = true;

  const hasNamespaceClash = (name) => {
    const ns = normalizeMcpNamespace(name);
    for (const other of servers.keys()) {
      if (other !== name && normalizeMcpNamespace(other) === ns) return other;
    }
    return null;
  };

  // 1. Global <agentDir>/mcp.json
  const globalPath = path.resolve(agentDir, "mcp.json");
  const globalFile = readJsonFileSafe(globalPath);
  if (globalFile.status === "invalid") {
    errors.push(globalFile.error);
  } else if (globalFile.status === "valid") {
    if (typeof globalFile.data.autoEnableCodemode === "boolean") {
      autoEnableCodemode = globalFile.data.autoEnableCodemode;
    } else if (globalFile.data.autoEnableCodemode !== undefined) {
      errors.push(`${globalPath}: autoEnableCodemode must be a boolean`);
    }
    if (globalFile.data.mcpServers !== undefined && !isRecord(globalFile.data.mcpServers)) {
      errors.push(`${globalPath}: expected an object with an "mcpServers" object`);
    } else if (isRecord(globalFile.data.mcpServers)) {
      for (const [name, raw] of Object.entries(globalFile.data.mcpServers)) {
        const res = validateRawMcpServerEntry(name, raw);
        if (!res.ok) {
          errors.push(`${globalPath}: ${res.error}`);
          continue;
        }
        const clash = hasNamespaceClash(name);
        if (clash) {
          errors.push(`${globalPath}: server "${name}" conflicts with "${clash}"`);
          continue;
        }
        servers.set(name, {
          name,
          namespace: normalizeMcpNamespace(name),
          transport: res.transport,
          defaultConfig: res.config,
          defaultEnabled: res.config.enabled !== false,
          inGlobalConfig: true,
          globalEnabled: res.config.enabled !== false,
          source: globalPath,
          sourceScope: "global",
          sourceLabel: "Global",
          projectOverride: false,
        });
      }
    }
  }

  // 2. Trusted project <cwd>/.pi/mcp.json
  const projectPath = projectTrusted && cwd ? path.resolve(cwd, ".pi", "mcp.json") : null;
  if (projectPath) {
    const projectFile = readJsonFileSafe(projectPath);
    if (projectFile.status === "invalid") {
      errors.push(projectFile.error);
    } else if (projectFile.status === "valid") {
      if (typeof projectFile.data.autoEnableCodemode === "boolean") {
        autoEnableCodemode = projectFile.data.autoEnableCodemode;
      } else if (projectFile.data.autoEnableCodemode !== undefined) {
        errors.push(`${projectPath}: autoEnableCodemode must be a boolean`);
      }
      if (projectFile.data.mcpServers !== undefined && !isRecord(projectFile.data.mcpServers)) {
        errors.push(`${projectPath}: expected an object with an "mcpServers" object`);
      } else if (isRecord(projectFile.data.mcpServers)) {
        if (sourcesFilePath) {
          recordProjectMcpSource(sourcesFilePath, projectPath, cwd);
        }
        for (const [name, raw] of Object.entries(projectFile.data.mcpServers)) {
          if (isProjectOverrideEntry(raw)) {
            const base = servers.get(name);
            const extraKeys = Object.keys(raw).filter((k) => !MCP_OVERRIDE_KEYS.has(k));
            if (!base) {
              errors.push(`${projectPath}: server "${name}" needs "command" or "url", or a global server to override`);
              continue;
            }
            if (extraKeys.length > 0) {
              errors.push(`${projectPath}: server "${name}": an override can only set enabled, exposure, toolExposure`);
              continue;
            }
            const merged = validateRawMcpServerEntry(name, { ...base.defaultConfig, ...raw });
            if (!merged.ok) {
              errors.push(`${projectPath}: ${merged.error}`);
              continue;
            }
            servers.set(name, {
              ...base,
              transport: merged.transport,
              defaultConfig: merged.config,
              defaultEnabled: merged.config.enabled !== false,
              sourceLabel: "Global · proyecto",
              projectOverride: true,
              overrideSource: projectPath,
            });
            continue;
          }
          const res = validateRawMcpServerEntry(name, raw);
          if (!res.ok) {
            errors.push(`${projectPath}: ${res.error}`);
            continue;
          }
          if (res.transport === "http" && res.config.auth !== undefined) {
            errors.push(`${projectPath}: server "${name}": auth is only allowed in the global mcp.json`);
            continue;
          }
          const clash = hasNamespaceClash(name);
          if (clash) {
            errors.push(`${projectPath}: server "${name}" conflicts with "${clash}"`);
            continue;
          }
          servers.set(name, {
            name,
            namespace: normalizeMcpNamespace(name),
            transport: res.transport,
            defaultConfig: res.config,
            defaultEnabled: res.config.enabled !== false,
            inGlobalConfig: false,
            globalEnabled: false,
            source: projectPath,
            sourceScope: "project",
            sourceLabel: "Proyecto",
            projectOverride: false,
          });
        }
      }
    }
  }

  // 3. Machine-wide catalog (other homes & known projects — disabled by default for this session)
  const extraFiles = discoverMachineMcpFiles({ agentDir, cwd, homeDir, sourcesFilePath });
  for (const extra of extraFiles) {
    const parsed = readJsonFileSafe(extra.path);
    if (parsed.status !== "valid" || !isRecord(parsed.data.mcpServers)) continue;
    for (const [name, raw] of Object.entries(parsed.data.mcpServers)) {
      if (isProjectOverrideEntry(raw)) continue;
      if (servers.has(name) || hasNamespaceClash(name)) continue;
      const res = validateRawMcpServerEntry(name, raw);
      if (!res.ok) continue;
      if (extra.kind === "other-project" && res.transport === "http" && res.config.auth !== undefined) continue;
      const catalogConfig = { ...res.config, enabled: false };
      servers.set(name, {
        name,
        namespace: normalizeMcpNamespace(name),
        transport: res.transport,
        defaultConfig: catalogConfig,
        defaultEnabled: false,
        source: extra.path,
        sourceScope: "catalog",
        sourceLabel: extra.label,
        projectOverride: false,
      });
    }
  }

  return {
    servers,
    autoEnableCodemode,
    errors,
    projectConfig: projectPath ?? undefined,
  };
}

/**
 * Sanitizes a partial per-session server override patch.
 * Returns `{ ok: true, patch }` or `{ ok: false, error }`.
 */
/**
 * Atomically and losslessly toggles `enabled` for an existing server inside the
 * user's global `<agentDir>/mcp.json`, preserving all unrelated top-level keys,
 * server properties (auth/OAuth, headers, env, toolExposure, unknown fields),
 * and `0o600` permissions. Fails closed on missing/invalid JSON or servers not
 * defined in the global file.
 */
const FORBIDDEN_SERVER_NAMES = new Set(["__proto__", "constructor", "prototype"]);

export function setServerGlobalEnabledInMcpJson(globalMcpPath, serverName, enabled) {
  const name = typeof serverName === "string" ? serverName.trim() : "";
  if (!name || !SERVER_NAME_RE.test(name) || FORBIDDEN_SERVER_NAMES.has(name)) {
    return { ok: false, code: "invalid_name", error: "Nombre de servidor inválido" };
  }
  if (typeof enabled !== "boolean") {
    return { ok: false, code: "invalid_value", error: "enabled debe ser booleano" };
  }
  const read = readJsonFileSafe(globalMcpPath);
  if (read.status === "missing") {
    return { ok: false, code: "global_config_missing", error: "No existe mcp.json global en este home" };
  }
  if (read.status === "invalid") {
    return { ok: false, code: "global_config_invalid", error: read.error || "mcp.json global inválido" };
  }
  const serversMap = read.data.mcpServers;
  if (
    !isRecord(serversMap)
    || !Object.prototype.hasOwnProperty.call(serversMap, name)
    || !isRecord(serversMap[name])
  ) {
    return {
      ok: false,
      code: "not_in_global_config",
      error: `El servidor "${name}" no está definido en el mcp.json global de este home`,
    };
  }

  const nextEntry = { ...serversMap[name] };
  if ("disabled" in nextEntry) {
    delete nextEntry.disabled;
  }
  if (enabled) {
    if (nextEntry.enabled === false) {
      delete nextEntry.enabled;
    }
  } else {
    nextEntry.enabled = false;
  }

  const nextDoc = {
    ...read.data,
    mcpServers: {
      ...serversMap,
      [name]: nextEntry,
    },
  };

  if (!writeAtomicJsonFile(globalMcpPath, nextDoc)) {
    return { ok: false, code: "write_failed", error: "No se pudo escribir mcp.json global" };
  }
  return { ok: true, name, enabled };
}

export function sanitizeServerOverridePatch(rawPatch) {
  if (!isRecord(rawPatch)) return { ok: false, error: "Invalid server patch" };
  const patch = {};
  if (Object.prototype.hasOwnProperty.call(rawPatch, "enabled")) {
    if (rawPatch.enabled === null) {
      patch.enabled = undefined;
    } else if (typeof rawPatch.enabled === "boolean") {
      patch.enabled = rawPatch.enabled;
    } else {
      return { ok: false, error: "enabled must be boolean or null" };
    }
  }
  if (Object.prototype.hasOwnProperty.call(rawPatch, "exposure")) {
    if (rawPatch.exposure === null) {
      patch.exposure = undefined;
    } else {
      const exp = normalizeExposureValue(rawPatch.exposure);
      if (!exp) return { ok: false, error: "Invalid exposure mode" };
      patch.exposure = exp;
    }
  }
  if (Object.prototype.hasOwnProperty.call(rawPatch, "toolExposure")) {
    if (rawPatch.toolExposure === null) {
      patch.toolExposure = undefined;
    } else {
      const map = normalizeToolExposureMap(rawPatch.toolExposure);
      if (!map) return { ok: false, error: "Invalid toolExposure map" };
      patch.toolExposure = map;
    }
  }
  if (Object.prototype.hasOwnProperty.call(rawPatch, "timeout")) {
    if (rawPatch.timeout === null) {
      patch.timeout = undefined;
    } else {
      const timeout = normalizeTimeoutValue(rawPatch.timeout);
      if (timeout === null) return { ok: false, error: "timeout must be a number between 0 and 3600" };
      patch.timeout = timeout;
    }
  }
  if (Object.prototype.hasOwnProperty.call(rawPatch, "protocol")) {
    if (rawPatch.protocol === null) {
      patch.protocol = undefined;
    } else {
      const proto = normalizeProtocolValue(rawPatch.protocol);
      if (!proto) return { ok: false, error: "Invalid protocol value" };
      patch.protocol = proto;
    }
  }
  if (Object.prototype.hasOwnProperty.call(rawPatch, "description")) {
    if (rawPatch.description === null) {
      patch.description = undefined;
    } else if (typeof rawPatch.description === "string") {
      const trimmed = rawPatch.description.trim().slice(0, MAX_DESCRIPTION_CHARS);
      patch.description = trimmed;
    } else {
      return { ok: false, error: "description must be string or null" };
    }
  }
  return { ok: true, patch };
}

function stableEqual(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * Merges a sanitized patch into an existing per-session override entry, pruning
 * fields that match the server's default config so `hasSessionOverride` stays exact.
 */
export function mergeServerOverride(defaultConfig, existingOverride, patch) {
  const next = isRecord(existingOverride) ? { ...existingOverride } : {};
  for (const [key, val] of Object.entries(patch)) {
    if (val === undefined) {
      delete next[key];
    } else {
      next[key] = val;
    }
  }

  // Prune values that equal defaults
  const defaultEnabled = defaultConfig.enabled !== false;
  if (next.enabled === defaultEnabled) delete next.enabled;
  const defaultExposure = normalizeExposureValue(defaultConfig.exposure) ?? "codemode";
  if (next.exposure === defaultExposure) delete next.exposure;
  const defaultTimeout = normalizeTimeoutValue(defaultConfig.timeout) ?? 60;
  if (next.timeout === defaultTimeout) delete next.timeout;
  const defaultProtocol = normalizeProtocolValue(defaultConfig.protocol) ?? "auto";
  if (next.protocol === defaultProtocol) delete next.protocol;
  const defaultDescription = typeof defaultConfig.description === "string" ? defaultConfig.description.trim() : "";
  if (typeof next.description === "string" && next.description === defaultDescription) delete next.description;
  const defaultToolExposure = isRecord(defaultConfig.toolExposure) ? defaultConfig.toolExposure : {};
  if (next.toolExposure !== undefined && stableEqual(next.toolExposure, defaultToolExposure)) {
    delete next.toolExposure;
  }

  return Object.keys(next).length > 0 ? next : null;
}

/**
 * Builds the effective Pi `McpServerConfig` from a catalog server's defaultConfig
 * and its optional per-session override.
 */
export function buildEffectiveServerConfig(defaultConfig, sessionOverride) {
  const effective = { ...defaultConfig };
  if (!isRecord(sessionOverride)) return effective;
  if (typeof sessionOverride.enabled === "boolean") effective.enabled = sessionOverride.enabled;
  if (typeof sessionOverride.exposure === "string") effective.exposure = sessionOverride.exposure;
  if (isRecord(sessionOverride.toolExposure)) {
    if (Object.keys(sessionOverride.toolExposure).length > 0) {
      effective.toolExposure = { ...sessionOverride.toolExposure };
    } else {
      delete effective.toolExposure;
    }
  }
  if (typeof sessionOverride.timeout === "number") effective.timeout = sessionOverride.timeout;
  if (typeof sessionOverride.protocol === "string") effective.protocol = sessionOverride.protocol;
  if (typeof sessionOverride.description === "string") {
    if (sessionOverride.description) effective.description = sessionOverride.description;
    else delete effective.description;
  }
  return effective;
}

/**
 * Reconstructs the latest `thiscloud-mcp-session` state from a Pi session branch.
 */
export function reconstructSessionMcpState(branchEntries) {
  let state = { autoEnableCodemode: null, overrides: {} };
  if (!Array.isArray(branchEntries)) return state;
  for (const entry of branchEntries) {
    if (entry?.type !== "custom" || entry?.customType !== THISCLOUD_MCP_SESSION_ENTRY_TYPE) continue;
    const data = entry.data;
    if (!isRecord(data)) continue;
    const overrides = {};
    if (isRecord(data.overrides)) {
      for (const [name, raw] of Object.entries(data.overrides)) {
        if (!SERVER_NAME_RE.test(name)) continue;
        const sanitized = sanitizeServerOverridePatch(raw);
        if (sanitized.ok && Object.keys(sanitized.patch).length > 0) {
          overrides[name] = sanitized.patch;
        }
      }
    }
    state = {
      autoEnableCodemode: typeof data.autoEnableCodemode === "boolean" ? data.autoEnableCodemode : null,
      overrides,
    };
  }
  return state;
}

/**
 * Parses Pi's built-in `formatStatus()` text (emitted by `/mcp` in print mode)
 * into a map of `{ [serverName]: { state, toolCount, exposure, error } }`.
 */
export function parsePiMcpFormatStatus(text) {
  const result = new Map();
  if (typeof text !== "string" || !text.trim()) return result;
  const lines = text.split(/\r?\n/);
  let current = null;
  for (const line of lines) {
    if (!line.trim()) continue;
    if (line.startsWith("    ") && current) {
      const errLine = line.trim();
      current.error = current.error ? `${current.error} ${errLine}` : errLine;
      continue;
    }
    if (line.startsWith("config error:") || line.startsWith("overridden:") || line.startsWith("No MCP servers")) {
      current = null;
      continue;
    }
    const match = /^([A-Za-z0-9_-]+):\s+(.+?)\s+\(([^)]+)\)\s*$/.exec(line);
    if (!match) {
      current = null;
      continue;
    }
    const [, name, body, exposure] = match;
    let state = "starting";
    let toolCount = null;
    if (body.startsWith("needs sign-in")) {
      state = "needs-auth";
    } else if (body.startsWith("disabled")) {
      state = "disabled";
    } else if (body.startsWith("disconnected")) {
      state = "disconnected";
    } else if (body.startsWith("connected")) {
      state = "connected";
      const countMatch = /(\d+)\s+tools?\b/.exec(body);
      if (countMatch) toolCount = Number.parseInt(countMatch[1], 10);
    } else if (body.startsWith("connecting")) {
      state = "connecting";
    } else if (body.startsWith("failed")) {
      state = "failed";
    } else if (body.startsWith("starting")) {
      state = "starting";
    }
    current = {
      name,
      state,
      toolCount,
      exposure: normalizeExposureValue(exposure) ?? exposure,
      error: null,
    };
    result.set(name, current);
  }
  return result;
}

/**
 * Processes a single `thiscloud.mcp-action/v1` inbox file atomically, validates
 * `sessionId` and payload, runs `executeAction(parsed)`, and writes a `0600` receipt.
 */
export async function processMcpActionFile(filePath, outboxDir, expectedSessionId, executeAction) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return { ok: false, error: "read_failed" };
  }
  try {
    fs.unlinkSync(filePath);
  } catch {
    return { ok: false, error: "already_consumed" };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "invalid_json" };
  }
  if (!isRecord(parsed) || parsed.schema !== THISCLOUD_MCP_ACTION_SCHEMA) {
    return { ok: false, error: "invalid_schema" };
  }
  const actionId = typeof parsed.id === "string" && SAFE_SLUG_RE.test(parsed.id) ? parsed.id : null;
  const writeReceipt = (payload) => {
    if (!actionId || !outboxDir) return;
    writeAtomicJsonFile(path.join(outboxDir, `${actionId}.json`), {
      ...payload,
      id: actionId,
      processedAt: new Date().toISOString(),
    });
  };

  if (!expectedSessionId || typeof parsed.sessionId !== "string" || parsed.sessionId !== expectedSessionId) {
    writeReceipt({
      ok: false,
      error: { code: "session_mismatch", message: "La acción pertenece a otra sesión" },
    });
    return { ok: false, error: "session_mismatch" };
  }

  try {
    const res = await executeAction(parsed);
    if (!res?.ok) {
      writeReceipt({
        ok: false,
        error: { code: res?.code || "action_failed", message: res?.error || "No se pudo aplicar el cambio MCP" },
      });
      return { ok: false, error: res?.code || "action_failed" };
    }
    writeReceipt({ ok: true, result: res.result ?? { applied: true } });
    return { ok: true, result: res.result ?? null };
  } catch (err) {
    writeReceipt({
      ok: false,
      error: { code: "action_exception", message: scrubErrorMessage(err?.message ?? String(err)) || "Error interno" },
    });
    return { ok: false, error: "action_exception" };
  }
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

export function resolveAgentDir(env = process.env, fsImpl = fs, homeDir = os.homedir(), moduleUrl = import.meta.url) {
  const explicit = env?.PI_CODING_AGENT_DIR?.trim();
  if (explicit) return path.resolve(explicit);
  const fromModule = resolveAgentDirFromModuleUrl(moduleUrl, fsImpl);
  if (fromModule) return fromModule;
  const gentleDir = path.join(homeDir, ".gentle-shell", "agent");
  const vanillaDir = path.join(homeDir, ".pi", "agent");
  if (fsImpl.existsSync(gentleDir)) return gentleDir;
  if (fsImpl.existsSync(vanillaDir)) return vanillaDir;
  return gentleDir;
}

function isCodemodeTool(tool) {
  return tool?.name === "codemode" && Boolean(tool?.reachesTools);
}

function isToolSearchTool(tool) {
  return tool?.name === "tool_search" && Boolean(tool?.reachesTools);
}

function defaultIsPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

/**
 * Sweeps stale dead-PID snapshots from `<agentDir>/desktop/thiscloud-mcp` so
 * Herdr's QuickJS runtime never accumulates megabytes of dead MCP tool schemas.
 */
export function pruneDeadMcpStateFiles(stateDir, { currentSessionId = null, isPidAlive = defaultIsPidAlive } = {}) {
  if (!stateDir || typeof stateDir !== "string") return 0;
  let entries;
  try {
    entries = fs.readdirSync(stateDir);
  } catch {
    return 0;
  }
  const currentFile = currentSessionId ? `${desktopSessionSlug(currentSessionId)}.json` : null;
  let removed = 0;
  for (const name of entries) {
    if (!name.endsWith(".json") || (currentFile && name === currentFile)) continue;
    const fullPath = path.join(stateDir, name);
    try {
      const raw = fs.readFileSync(fullPath, "utf8");
      const parsed = JSON.parse(raw);
      const pid = Number(parsed?.pid);
      if (Number.isInteger(pid) && pid > 0 && !isPidAlive(pid)) {
        fs.rmSync(fullPath, { force: true });
        removed += 1;
      }
    } catch {
      // Leave unreadable or concurrently-written files untouched.
    }
  }
  return removed;
}

/**
 * Core factory wiring Pi's official `createMcpExtension` with per-session overrides,
 * machine-wide catalog discovery, sanitized live state snapshots, and inbox actions.
 */
export function createThiscloudMcpExtension(pi, deps = {}) {
  const createMcpExtension = deps.createMcpExtension;
  if (typeof createMcpExtension !== "function") {
    return { active: false };
  }

  const env = deps.env ?? process.env;
  const homeDir = deps.homeDir ?? os.homedir();
  const agentDir = deps.agentDir ?? resolveAgentDir(env);
  const clearConfigValueCacheFn = typeof deps.clearConfigValueCache === "function" ? deps.clearConfigValueCache : null;
  const desktopDir = path.join(agentDir, "desktop");
  const stateDir = path.join(desktopDir, "thiscloud-mcp");
  const sourcesFilePath = path.join(desktopDir, "thiscloud-mcp-sources.json");

  let activeSessionId = null;
  let activeSessionCtx = null;
  let activeCwd = process.cwd();
  let activeProjectTrusted = false;
  let activeInboxDir = null;
  let activeOutboxDir = null;
  let inboxWatcher = null;
  let inboxPollTimer = null;
  let statusRefreshTimer = null;
  let stateEmitTimer = null;
  let actionQueue = Promise.resolve();
  const inFlightInbox = new Set();

  let catalog = {
    servers: new Map(),
    autoEnableCodemode: true,
    errors: [],
    projectConfig: undefined,
  };
  let sessionState = {
    autoEnableCodemode: null,
    overrides: {},
  };

  // Live runtime tracking per server name
  const runtimeByServer = new Map();
  const toolsByServer = new Map(); // serverName -> Map<piToolName, toolInfo>
  let resourceToolsActive = false;
  let innerMcpCommand = null;
  let innerSessionStartHandlers = [];
  let startupSettled = false;
  let statusCapturePromise = null;

  const invalidateCredentialCaches = () => {
    try {
      activeSessionCtx?.modelRegistry?.authStorage?.reload?.();
    } catch {
      // Best-effort auth.json reload.
    }
    try {
      clearConfigValueCacheFn?.();
    } catch {
      // Best-effort !command cache clear.
    }
  };

  const ensureRuntimeRecord = (name) => {
    let rec = runtimeByServer.get(name);
    if (!rec) {
      rec = {
        state: "disabled",
        error: null,
        instructions: null,
        hasResources: false,
      };
      runtimeByServer.set(name, rec);
    }
    return rec;
  };

  const getEffectiveAutoEnableCodemode = () =>
    typeof sessionState.autoEnableCodemode === "boolean"
      ? sessionState.autoEnableCodemode
      : catalog.autoEnableCodemode;

  const buildSnapshotPayload = () => {
    const activeToolsSet = new Set(typeof pi.getActiveTools === "function" ? pi.getActiveTools() : []);
    const allTools = typeof pi.getAllTools === "function" ? pi.getAllTools() : [];
    const codemodeAvailable = allTools.some(isCodemodeTool);
    const toolSearchAvailable = allTools.some(isToolSearchTool);

    const servers = [];
    const seenNames = new Set();

    for (const [name, entry] of catalog.servers.entries()) {
      seenNames.add(name);
      const override = sessionState.overrides[name] ?? null;
      const effective = buildEffectiveServerConfig(entry.defaultConfig, override);
      const enabled = effective.enabled !== false;
      const defaultExposure = normalizeExposureValue(entry.defaultConfig.exposure) ?? "codemode";
      const exposure = normalizeExposureValue(effective.exposure) ?? "codemode";
      const defaultTimeout = normalizeTimeoutValue(entry.defaultConfig.timeout) ?? 60;
      const timeout = normalizeTimeoutValue(effective.timeout) ?? 60;
      const defaultProtocol = normalizeProtocolValue(entry.defaultConfig.protocol) ?? "auto";
      const protocol = normalizeProtocolValue(effective.protocol) ?? "auto";
      const defaultDescription = typeof entry.defaultConfig.description === "string"
        ? entry.defaultConfig.description.trim().slice(0, MAX_DESCRIPTION_CHARS)
        : "";
      const description = typeof effective.description === "string"
        ? effective.description.trim().slice(0, MAX_DESCRIPTION_CHARS)
        : "";
      const defaultToolExposure = isRecord(entry.defaultConfig.toolExposure)
        ? { ...entry.defaultConfig.toolExposure }
        : {};
      const toolExposure = isRecord(effective.toolExposure) ? { ...effective.toolExposure } : {};

      const rt = runtimeByServer.get(name);
      const toolMap = toolsByServer.get(name);
      const tools = [];
      if (enabled && toolMap) {
        for (const info of toolMap.values()) {
          if (info.hiddenByDrop) continue;
          const eff = resolveEffectiveToolExposure(effective, info.rawName);
          tools.push({
            name: info.rawName,
            piToolName: info.piToolName,
            description: info.description,
            effectiveExposure: info.demoted ? "codemode" : eff.exposure,
            isToolOverride: eff.isOverride,
            matchedPattern: eff.matchedPattern,
            demoted: Boolean(info.demoted),
            annotations: info.annotations,
          });
        }
        tools.sort((a, b) => a.name.localeCompare(b.name));
      }

      let state = "disabled";
      if (enabled) {
        if (rt?.state && rt.state !== "disabled") {
          state = rt.state;
        } else if (tools.length > 0) {
          state = "connected";
        } else {
          state = "connecting";
        }
      }

      const error = enabled ? scrubErrorMessage(rt?.error) : null;
      const errorKind = classifyMcpErrorKind(state, error);
      const overrideFields = isRecord(override) ? Object.keys(override) : [];

      servers.push({
        name,
        namespace: entry.namespace,
        transport: entry.transport,
        enabled,
        defaultEnabled: entry.defaultEnabled,
        inGlobalConfig: Boolean(entry.inGlobalConfig),
        globalEnabled: entry.inGlobalConfig ? Boolean(entry.globalEnabled) : false,
        hasSessionOverride: overrideFields.length > 0,
        overrideFields,
        state,
        exposure,
        defaultExposure,
        toolExposure,
        defaultToolExposure,
        timeout,
        defaultTimeout,
        protocol,
        defaultProtocol,
        description,
        defaultDescription,
        instructions: rt?.instructions ? rt.instructions.slice(0, MAX_INSTRUCTIONS_CHARS) : null,
        hasResources: Boolean(rt?.hasResources),
        usesOAuth: serverUsesOAuth(effective),
        usesProviderAuth: Boolean(isRecord(effective.auth) && typeof effective.auth.provider === "string"),
        providerAuthName: isRecord(effective.auth) && typeof effective.auth.provider === "string"
          ? effective.auth.provider
          : null,
        sourceScope: entry.sourceScope,
        sourceLabel: entry.sourceLabel,
        projectOverride: Boolean(entry.projectOverride),
        readOnly: false,
        error,
        errorKind,
        toolCount: state === "connected" ? tools.length : (tools.length > 0 ? tools.length : null),
        tools,
      });
    }

    // Include third-party extension-registered MCP servers as read-only entries
    if (typeof pi.getMcpServers === "function") {
      for (const reg of pi.getMcpServers()) {
        if (seenNames.has(reg.name)) continue;
        const cfg = reg.config ?? {};
        const enabled = cfg.enabled !== false;
        const exposure = normalizeExposureValue(cfg.exposure) ?? "codemode";
        const rt = runtimeByServer.get(reg.name);
        const toolMap = toolsByServer.get(reg.name);
        const tools = [];
        if (enabled && toolMap) {
          for (const info of toolMap.values()) {
            if (info.hiddenByDrop) continue;
            const eff = resolveEffectiveToolExposure(cfg, info.rawName);
            tools.push({
              name: info.rawName,
              piToolName: info.piToolName,
              description: info.description,
              effectiveExposure: info.demoted ? "codemode" : eff.exposure,
              isToolOverride: eff.isOverride,
              matchedPattern: eff.matchedPattern,
              demoted: Boolean(info.demoted),
              annotations: info.annotations,
            });
          }
          tools.sort((a, b) => a.name.localeCompare(b.name));
        }
        const state = !enabled
          ? "disabled"
          : (rt?.state && rt.state !== "disabled" ? rt.state : (tools.length > 0 ? "connected" : "connecting"));
        const error = enabled ? scrubErrorMessage(rt?.error) : null;
        servers.push({
          name: reg.name,
          namespace: normalizeMcpNamespace(reg.name),
          transport: inferServerTransport(cfg),
          enabled,
          defaultEnabled: enabled,
          inGlobalConfig: false,
          globalEnabled: false,
          hasSessionOverride: false,
          overrideFields: [],
          state,
          exposure,
          defaultExposure: exposure,
          toolExposure: isRecord(cfg.toolExposure) ? { ...cfg.toolExposure } : {},
          defaultToolExposure: isRecord(cfg.toolExposure) ? { ...cfg.toolExposure } : {},
          timeout: normalizeTimeoutValue(cfg.timeout) ?? 60,
          defaultTimeout: normalizeTimeoutValue(cfg.timeout) ?? 60,
          protocol: normalizeProtocolValue(cfg.protocol) ?? "auto",
          defaultProtocol: normalizeProtocolValue(cfg.protocol) ?? "auto",
          description: typeof cfg.description === "string" ? cfg.description.slice(0, MAX_DESCRIPTION_CHARS) : "",
          defaultDescription: typeof cfg.description === "string" ? cfg.description.slice(0, MAX_DESCRIPTION_CHARS) : "",
          instructions: rt?.instructions ? rt.instructions.slice(0, MAX_INSTRUCTIONS_CHARS) : null,
          hasResources: Boolean(rt?.hasResources),
          usesOAuth: serverUsesOAuth(cfg),
          usesProviderAuth: Boolean(isRecord(cfg.auth) && typeof cfg.auth.provider === "string"),
          providerAuthName: isRecord(cfg.auth) && typeof cfg.auth.provider === "string" ? cfg.auth.provider : null,
          sourceScope: "extension",
          sourceLabel: "Extensión",
          projectOverride: false,
          readOnly: true,
          error,
          errorKind: classifyMcpErrorKind(state, error),
          toolCount: state === "connected" ? tools.length : (tools.length > 0 ? tools.length : null),
          tools,
        });
      }
    }

    servers.sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name));

    const overrideCount = Object.keys(sessionState.overrides).length +
      (typeof sessionState.autoEnableCodemode === "boolean" && sessionState.autoEnableCodemode !== catalog.autoEnableCodemode ? 1 : 0);

    return {
      schema: THISCLOUD_MCP_STATE_SCHEMA,
      sessionId: activeSessionId,
      pid: process.pid,
      cwd: activeCwd,
      projectTrusted: activeProjectTrusted,
      autoEnableCodemode: getEffectiveAutoEnableCodemode(),
      defaultAutoEnableCodemode: catalog.autoEnableCodemode,
      codemodeActive: activeToolsSet.has("codemode"),
      codemodeAvailable,
      toolSearchActive: activeToolsSet.has("tool_search"),
      toolSearchAvailable,
      resourceToolsActive,
      sessionOverrideCount: overrideCount,
      errors: catalog.errors.slice(0, 12).map((e) => scrubErrorMessage(e)).filter(Boolean),
      servers,
      updatedAt: new Date().toISOString(),
    };
  };

  const writeStateSnapshotNow = () => {
    if (!activeSessionId) return;
    const slug = desktopSessionSlug(activeSessionId);
    if (!slug) return;
    writeAtomicJsonFile(path.join(stateDir, `${slug}.json`), buildSnapshotPayload());
  };

  const scheduleStateEmit = (delayMs = 50) => {
    if (stateEmitTimer) return;
    stateEmitTimer = setTimeout(() => {
      stateEmitTimer = null;
      writeStateSnapshotNow();
    }, delayMs);
    if (typeof stateEmitTimer.unref === "function") stateEmitTimer.unref();
  };

  const persistSessionState = () => {
    if (typeof pi.appendEntry !== "function") return;
    try {
      pi.appendEntry(THISCLOUD_MCP_SESSION_ENTRY_TYPE, {
        v: 1,
        autoEnableCodemode: sessionState.autoEnableCodemode,
        overrides: sessionState.overrides,
      });
    } catch {
      // Ignore if session is not writable yet.
    }
  };

  const findServerNameByNamespace = (nsName) => {
    if (typeof nsName !== "string") return null;
    const clean = nsName.startsWith("mcp__") ? nsName.slice(5) : nsName;
    for (const [name, entry] of catalog.servers.entries()) {
      if (name === clean || entry.namespace === clean) return name;
    }
    if (typeof pi.getMcpServers === "function") {
      for (const reg of pi.getMcpServers()) {
        if (reg.name === clean || normalizeMcpNamespace(reg.name) === clean) return reg.name;
      }
    }
    return null;
  };

  const syncDirectToolsActiveSet = (serverName, effectiveConfig) => {
    if (typeof pi.getActiveTools !== "function" || typeof pi.setActiveTools !== "function") return;
    const toolMap = toolsByServer.get(serverName);
    if (!toolMap || toolMap.size === 0) return;
    const active = pi.getActiveTools();
    const enabled = effectiveConfig?.enabled !== false;
    const toDrop = new Set();
    for (const info of toolMap.values()) {
      if (!enabled) {
        toDrop.add(info.piToolName);
        continue;
      }
      const eff = resolveEffectiveToolExposure(effectiveConfig, info.rawName);
      if (eff.exposure !== "direct" || info.demoted) {
        toDrop.add(info.piToolName);
      }
    }
    if (toDrop.size === 0) return;
    const filtered = active.filter((t) => !toDrop.has(t));
    if (filtered.length !== active.length) {
      pi.setActiveTools(filtered);
    }
  };

  const syncDiscoveryToolsActiveSet = () => {
    if (
      typeof pi.getAllTools !== "function" ||
      typeof pi.getActiveTools !== "function" ||
      typeof pi.setActiveTools !== "function"
    ) {
      return;
    }
    const allTools = pi.getAllTools();
    const hasCodemode = allTools.some(isCodemodeTool);
    const hasToolSearch = allTools.some(isToolSearchTool);
    const autoCodemode = getEffectiveAutoEnableCodemode();

    let needsCodemode = false;
    let needsToolSearch = false;
    for (const [name, entry] of catalog.servers.entries()) {
      const effective = buildEffectiveServerConfig(entry.defaultConfig, sessionState.overrides[name]);
      if (effective.enabled === false) continue;
      const expSet = new Set([
        normalizeExposureValue(effective.exposure) ?? "codemode",
        ...Object.values(effective.toolExposure ?? {}).map(normalizeExposureValue).filter(Boolean),
      ]);
      if (expSet.has("codemode")) needsCodemode = true;
      if (expSet.has("deferred")) needsToolSearch = true;
    }

    const active = pi.getActiveTools();
    let next = [...active];
    if (hasCodemode) {
      if (needsCodemode && autoCodemode && !next.includes("codemode")) {
        next.push("codemode");
      } else if (!autoCodemode && next.includes("codemode")) {
        next = next.filter((n) => n !== "codemode");
      }
    }
    if (hasToolSearch && needsToolSearch && !next.includes("tool_search")) {
      next.push("tool_search");
    }
    if (next.length !== active.length || next.some((v, idx) => v !== active[idx])) {
      pi.setActiveTools(next);
    }
  };

  const registerAllCatalogServers = () => {
    if (typeof pi.registerMcpServer !== "function") return;
    const foreignNames = new Set();
    if (typeof pi.getMcpServers === "function") {
      for (const reg of pi.getMcpServers()) {
        if (!catalog.servers.has(reg.name)) {
          foreignNames.add(normalizeMcpNamespace(reg.name));
        }
      }
    }
    for (const [name, entry] of catalog.servers.entries()) {
      if (foreignNames.has(entry.namespace)) continue;
      const effective = buildEffectiveServerConfig(entry.defaultConfig, sessionState.overrides[name]);
      const rt = ensureRuntimeRecord(name);
      if (effective.enabled === false) {
        rt.state = "disabled";
        rt.error = null;
      } else if (rt.state === "disabled") {
        rt.state = "connecting";
      }
      try {
        pi.registerMcpServer(name, effective);
      } catch {
        // Keep other servers working if one registration conflicts.
      }
    }
  };

  const captureStatusFromInner = async ({ force = false } = {}) => {
    if (!innerMcpCommand || typeof innerMcpCommand.handler !== "function" || !activeSessionCtx) return;
    if (!force && !startupSettled) return;
    if (statusCapturePromise) {
      if (!force) return;
      try {
        await statusCapturePromise;
      } catch {
        // Proceed with fresh capture below.
      }
    }
    const run = (async () => {
      let captured = "";
      const syntheticCtx = {
        ...activeSessionCtx,
        mode: "print",
        hasUI: false,
        ui: {
          notify: (msg) => {
            if (typeof msg === "string") captured = msg;
          },
          select: async () => undefined,
          confirm: async () => false,
          input: async () => undefined,
        },
      };
      try {
        await innerMcpCommand.handler("", syntheticCtx);
      } catch {
        return;
      }
      const parsed = parsePiMcpFormatStatus(captured);
      let changed = false;
      for (const [name, info] of parsed.entries()) {
        const rt = ensureRuntimeRecord(name);
        if (rt.state !== info.state || rt.error !== info.error) {
          rt.state = info.state;
          rt.error = info.error;
          changed = true;
        }
      }
      if (changed) scheduleStateEmit(20);
    })();
    statusCapturePromise = run;
    try {
      await run;
    } finally {
      if (statusCapturePromise === run) statusCapturePromise = null;
    }
  };

  const applyServerPatch = async (name, rawPatch) => {
    const entry = catalog.servers.get(name);
    if (!entry) {
      return { ok: false, code: "server_not_found", error: `Servidor MCP "${name}" no encontrado en el catálogo` };
    }
    const sanitized = sanitizeServerOverridePatch(rawPatch);
    if (!sanitized.ok) {
      return { ok: false, code: "invalid_patch", error: sanitized.error };
    }
    const merged = mergeServerOverride(entry.defaultConfig, sessionState.overrides[name], sanitized.patch);
    if (merged) {
      sessionState.overrides[name] = merged;
    } else {
      delete sessionState.overrides[name];
    }
    persistSessionState();

    const effective = buildEffectiveServerConfig(entry.defaultConfig, merged);
    const rt = ensureRuntimeRecord(name);
    if (effective.enabled === false) {
      rt.state = "disabled";
      rt.error = null;
      syncDirectToolsActiveSet(name, effective);
      toolsByServer.delete(name);
    } else {
      rt.state = "connecting";
      rt.error = null;
    }

    try {
      pi.registerMcpServer(name, effective);
    } catch (err) {
      return { ok: false, code: "register_failed", error: scrubErrorMessage(err?.message ?? String(err)) || "Error al aplicar" };
    }
    if (effective.enabled !== false) {
      syncDirectToolsActiveSet(name, effective);
    }
    syncDiscoveryToolsActiveSet();
    writeStateSnapshotNow();
    setTimeout(() => {
      void captureStatusFromInner().then(() => writeStateSnapshotNow());
    }, 350);
    return {
      ok: true,
      result: {
        name,
        enabled: effective.enabled !== false,
        exposure: normalizeExposureValue(effective.exposure) ?? "codemode",
        hasSessionOverride: Boolean(merged),
      },
    };
  };

  const executeMcpInboxAction = async (action) => {
    const kind = typeof action.kind === "string" ? action.kind.trim() : "";
    const args = isRecord(action.args) ? action.args : {};

    if (kind === "set_server") {
      const name = typeof args.name === "string" ? args.name.trim() : "";
      if (!name) return { ok: false, code: "missing_name", error: "Falta el nombre del servidor" };
      return applyServerPatch(name, args.patch ?? args);
    }

    if (kind === "set_global_enabled") {
      const name = typeof args.name === "string" ? args.name.trim() : "";
      if (!name) return { ok: false, code: "missing_name", error: "Falta el nombre del servidor" };
      if (typeof args.enabled !== "boolean") {
        return { ok: false, code: "invalid_value", error: "enabled debe ser booleano" };
      }
      const prevEntry = catalog.servers.get(name);
      const prevEffectiveEnabled = prevEntry
        ? buildEffectiveServerConfig(prevEntry.defaultConfig, sessionState.overrides[name]).enabled !== false
        : null;

      const globalMcpPath = path.resolve(agentDir, "mcp.json");
      const writeRes = setServerGlobalEnabledInMcpJson(globalMcpPath, name, args.enabled);
      if (!writeRes.ok) return writeRes;

      catalog = loadMachineMcpCatalog({
        agentDir,
        cwd: activeCwd,
        projectTrusted: activeProjectTrusted,
        homeDir,
        sourcesFilePath,
      });
      const entry = catalog.servers.get(name);
      let nextEffectiveEnabled = args.enabled;
      if (entry) {
        // Reconcile any existing session override against the updated global default.
        if (sessionState.overrides[name]) {
          const cleaned = mergeServerOverride(entry.defaultConfig, sessionState.overrides[name], {});
          if (cleaned) sessionState.overrides[name] = cleaned;
          else delete sessionState.overrides[name];
          persistSessionState();
        }
        const effective = buildEffectiveServerConfig(entry.defaultConfig, sessionState.overrides[name]);
        nextEffectiveEnabled = effective.enabled !== false;

        if (prevEffectiveEnabled === null || nextEffectiveEnabled !== prevEffectiveEnabled) {
          const rt = ensureRuntimeRecord(name);
          if (!nextEffectiveEnabled) {
            rt.state = "disabled";
            rt.error = null;
            syncDirectToolsActiveSet(name, effective);
            toolsByServer.delete(name);
          } else {
            rt.state = "connecting";
            rt.error = null;
          }
          if (typeof pi.registerMcpServer === "function") {
            try {
              pi.registerMcpServer(name, effective);
            } catch (err) {
              writeStateSnapshotNow();
              return { ok: false, code: "register_failed", error: scrubErrorMessage(err?.message ?? String(err)) || "Error al aplicar" };
            }
          }
          if (nextEffectiveEnabled) {
            syncDirectToolsActiveSet(name, effective);
          }
          syncDiscoveryToolsActiveSet();
          setTimeout(() => void captureStatusFromInner().then(() => writeStateSnapshotNow()), 350);
        }
      }
      writeStateSnapshotNow();
      return {
        ok: true,
        result: {
          name,
          globalEnabled: args.enabled,
          enabled: nextEffectiveEnabled,
        },
      };
    }

    if (kind === "reset_server") {
      const name = typeof args.name === "string" ? args.name.trim() : "";
      const entry = catalog.servers.get(name);
      if (!entry) return { ok: false, code: "server_not_found", error: `Servidor "${name}" no encontrado` };
      delete sessionState.overrides[name];
      persistSessionState();
      const effective = buildEffectiveServerConfig(entry.defaultConfig, null);
      const rt = ensureRuntimeRecord(name);
      rt.state = effective.enabled === false ? "disabled" : "connecting";
      rt.error = null;
      if (effective.enabled === false) {
        syncDirectToolsActiveSet(name, effective);
        toolsByServer.delete(name);
      }
      pi.registerMcpServer(name, effective);
      if (effective.enabled !== false) {
        syncDirectToolsActiveSet(name, effective);
      }
      syncDiscoveryToolsActiveSet();
      writeStateSnapshotNow();
      setTimeout(() => void captureStatusFromInner().then(() => writeStateSnapshotNow()), 350);
      return { ok: true, result: { name, reset: true } };
    }

    if (kind === "reset_all") {
      const prevNames = Object.keys(sessionState.overrides);
      sessionState = { autoEnableCodemode: null, overrides: {} };
      persistSessionState();
      for (const name of prevNames) {
        const entry = catalog.servers.get(name);
        if (!entry) continue;
        const effective = buildEffectiveServerConfig(entry.defaultConfig, null);
        const rt = ensureRuntimeRecord(name);
        rt.state = effective.enabled === false ? "disabled" : "connecting";
        rt.error = null;
        if (effective.enabled === false) toolsByServer.delete(name);
        try {
          pi.registerMcpServer(name, effective);
        } catch {
          // Continue resetting remaining servers.
        }
        syncDirectToolsActiveSet(name, effective);
      }
      syncDiscoveryToolsActiveSet();
      writeStateSnapshotNow();
      setTimeout(() => void captureStatusFromInner().then(() => writeStateSnapshotNow()), 350);
      return { ok: true, result: { resetCount: prevNames.length } };
    }

    if (kind === "set_auto_enable_codemode") {
      if (args.value === null) {
        sessionState.autoEnableCodemode = null;
      } else if (typeof args.value === "boolean") {
        sessionState.autoEnableCodemode = args.value === catalog.autoEnableCodemode ? null : args.value;
      } else {
        return { ok: false, code: "invalid_value", error: "autoEnableCodemode debe ser booleano" };
      }
      persistSessionState();
      syncDiscoveryToolsActiveSet();
      writeStateSnapshotNow();
      return { ok: true, result: { autoEnableCodemode: getEffectiveAutoEnableCodemode() } };
    }

    if (kind === "reconnect" || kind === "logout" || kind === "login" || kind === "reauth") {
      const name = typeof args.name === "string" ? args.name.trim() : "";
      if (!name || !SERVER_NAME_RE.test(name)) {
        return { ok: false, code: "invalid_name", error: "Nombre de servidor inválido" };
      }
      if (!innerMcpCommand || typeof innerMcpCommand.handler !== "function" || !activeSessionCtx) {
        return { ok: false, code: "mcp_unavailable", error: "El comando /mcp no está disponible en esta sesión" };
      }

      const reloadFreshServerConfig = () => {
        catalog = loadMachineMcpCatalog({
          agentDir,
          cwd: activeCwd,
          projectTrusted: activeProjectTrusted,
          homeDir,
          sourcesFilePath,
        });
        invalidateCredentialCaches();
        const entry = catalog.servers.get(name);
        if (entry && typeof pi.registerMcpServer === "function") {
          const effective = buildEffectiveServerConfig(entry.defaultConfig, sessionState.overrides[name]);
          try {
            pi.registerMcpServer(name, effective);
          } catch {
            // Keep existing registration if re-register throws.
          }
        }
      };

      if (kind === "reconnect" || kind === "reauth") {
        reloadFreshServerConfig();
        const rt = ensureRuntimeRecord(name);
        rt.state = "connecting";
        rt.error = null;
        writeStateSnapshotNow();
      }
      let lastMessage = null;
      let lastLevel = "info";
      const makePrintCtx = () => ({
        ...activeSessionCtx,
        mode: "print",
        ui: {
          ...activeSessionCtx.ui,
          notify: (msg, level = "info") => {
            lastMessage = typeof msg === "string" ? msg : String(msg);
            lastLevel = level;
          },
        },
      });
      // For OAuth login or reauth (logout + login), run sign-in in background so the
      // inbox receipt returns immediately while the browser/TUI sign-in flow completes.
      if (kind === "login") {
        invalidateCredentialCaches();
        void Promise.resolve(innerMcpCommand.handler(`login ${name}`, activeSessionCtx))
          .catch(() => undefined)
          .finally(() => {
            void captureStatusFromInner({ force: true }).then(() => writeStateSnapshotNow());
          });
        return { ok: true, result: { name, kind: "login", started: true } };
      }
      if (kind === "reauth") {
        await innerMcpCommand.handler(`logout ${name}`, makePrintCtx());
        void Promise.resolve(innerMcpCommand.handler(`login ${name}`, activeSessionCtx))
          .catch(() => undefined)
          .finally(() => {
            void captureStatusFromInner({ force: true }).then(() => writeStateSnapshotNow());
          });
        await captureStatusFromInner({ force: true });
        writeStateSnapshotNow();
        return { ok: true, result: { name, kind: "reauth", started: true } };
      }
      await innerMcpCommand.handler(`${kind} ${name}`, makePrintCtx());
      await captureStatusFromInner({ force: true });
      writeStateSnapshotNow();
      if (lastLevel === "error") {
        return { ok: false, code: `${kind}_failed`, error: scrubErrorMessage(lastMessage) || `Error en ${kind}` };
      }
      return { ok: true, result: { name, kind, message: scrubErrorMessage(lastMessage) } };
    }

    if (kind === "refresh") {
      const fresh = loadMachineMcpCatalog({
        agentDir,
        cwd: activeCwd,
        projectTrusted: activeProjectTrusted,
        homeDir,
        sourcesFilePath,
      });
      catalog = fresh;
      invalidateCredentialCaches();
      registerAllCatalogServers();
      await captureStatusFromInner({ force: true });

      const reconnectAll = Boolean(args.reconnectAll);
      const reconnectedServers = [];
      if (innerMcpCommand && typeof innerMcpCommand.handler === "function" && activeSessionCtx) {
        const toReconnect = [];
        for (const [srvName, entry] of catalog.servers.entries()) {
          const eff = buildEffectiveServerConfig(entry.defaultConfig, sessionState.overrides[srvName]);
          if (eff.enabled === false) continue;
          const rt = runtimeByServer.get(srvName);
          const needsReconnect = reconnectAll
            || rt?.state === "failed"
            || rt?.state === "error"
            || rt?.state === "disconnected";
          if (needsReconnect) toReconnect.push(srvName);
        }
        const silentCtx = {
          ...activeSessionCtx,
          mode: "print",
          ui: {
            ...activeSessionCtx.ui,
            notify: () => {},
          },
        };
        for (const srvName of toReconnect) {
          const rt = ensureRuntimeRecord(srvName);
          rt.state = "connecting";
          rt.error = null;
          writeStateSnapshotNow();
          try {
            await innerMcpCommand.handler(`reconnect ${srvName}`, silentCtx);
            reconnectedServers.push(srvName);
          } catch {
            // Continue reconnecting other errored servers.
          }
        }
        if (toReconnect.length > 0) {
          await captureStatusFromInner({ force: true });
        }
      }
      writeStateSnapshotNow();
      return { ok: true, result: { serverCount: catalog.servers.size, reconnectedServers } };
    }

    return { ok: false, code: "unknown_kind", error: `Acción desconocida: ${kind}` };
  };

  const drainMcpInbox = () => {
    if (!activeInboxDir) return;
    let entries;
    try {
      entries = fs.readdirSync(activeInboxDir);
    } catch {
      return;
    }
    const files = entries.filter((f) => f.endsWith(".json")).sort();
    for (const file of files) {
      const fullPath = path.join(activeInboxDir, file);
      if (inFlightInbox.has(fullPath)) continue;
      inFlightInbox.add(fullPath);
      const outboxSnapshot = activeOutboxDir;
      const sessionSnapshot = activeSessionId;
      actionQueue = actionQueue
        .then(() => processMcpActionFile(fullPath, outboxSnapshot, sessionSnapshot, executeMcpInboxAction))
        .catch(() => null)
        .finally(() => {
          inFlightInbox.delete(fullPath);
        });
    }
  };

  const stopInboxWatch = () => {
    if (inboxWatcher) {
      try {
        inboxWatcher.close();
      } catch {
        // ignore
      }
      inboxWatcher = null;
    }
    if (inboxPollTimer) {
      clearInterval(inboxPollTimer);
      inboxPollTimer = null;
    }
    if (statusRefreshTimer) {
      clearInterval(statusRefreshTimer);
      statusRefreshTimer = null;
    }
    if (stateEmitTimer) {
      clearTimeout(stateEmitTimer);
      stateEmitTimer = null;
    }
  };

  const startInboxWatch = (sessionId) => {
    stopInboxWatch();
    const slug = desktopSessionSlug(sessionId);
    if (!slug) return;
    activeInboxDir = path.join(desktopDir, "thiscloud-mcp-inbox", slug);
    activeOutboxDir = path.join(desktopDir, "thiscloud-mcp-outbox", slug);
    try {
      fs.mkdirSync(activeInboxDir, { recursive: true, mode: 0o700 });
      fs.mkdirSync(activeOutboxDir, { recursive: true, mode: 0o700 });
      fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    } catch {
      return;
    }
    try {
      inboxWatcher = fs.watch(activeInboxDir, () => drainMcpInbox());
      if (typeof inboxWatcher.unref === "function") inboxWatcher.unref();
    } catch {
      inboxWatcher = null;
    }
    inboxPollTimer = setInterval(drainMcpInbox, inboxWatcher ? MCP_INBOX_WATCHED_POLL_INTERVAL_MS : 350);
    if (typeof inboxPollTimer.unref === "function") inboxPollTimer.unref();

    statusRefreshTimer = setInterval(() => {
      void captureStatusFromInner();
    }, MCP_STATUS_REFRESH_INTERVAL_MS);
    if (typeof statusRefreshTimer.unref === "function") statusRefreshTimer.unref();
    drainMcpInbox();
  };

  // Build wrapped Pi API to observe tools, pending namespaces, commands, and lifecycle
  const wrappedPi = new Proxy(pi, {
    get(target, prop, receiver) {
      if (prop === "registerTool") {
        return (definition) => {
          if (definition && typeof definition.name === "string") {
            if (MCP_RESOURCE_TOOL_NAMES.has(definition.name)) {
              resourceToolsActive = definition.exposure !== "hidden";
              scheduleStateEmit(40);
            } else if (definition.name.startsWith("mcp__")) {
              const nsName = definition.namespace?.name ?? null;
              const match = /^mcp__(.+?)__(.+)$/.exec(definition.name);
              const serverName = findServerNameByNamespace(nsName ?? match?.[1] ?? "");
              if (serverName) {
                let map = toolsByServer.get(serverName);
                if (!map) {
                  map = new Map();
                  toolsByServer.set(serverName, map);
                }
                const labelParts = typeof definition.label === "string" && definition.label.includes("/")
                  ? definition.label.split("/").slice(1).join("/")
                  : (match?.[2] ?? definition.name);
                const hiddenByDrop = definition.exposure === "hidden" && (() => {
                  const entry = catalog.servers.get(serverName);
                  if (!entry) return false;
                  const eff = buildEffectiveServerConfig(entry.defaultConfig, sessionState.overrides[serverName]);
                  if (eff.enabled === false) return true;
                  return resolveEffectiveToolExposure(eff, labelParts).exposure !== "hidden";
                })();
                const entry = catalog.servers.get(serverName);
                const effConfig = entry
                  ? buildEffectiveServerConfig(entry.defaultConfig, sessionState.overrides[serverName])
                  : null;
                const configuredExp = effConfig ? resolveEffectiveToolExposure(effConfig, labelParts).exposure : null;
                const demoted = configuredExp === "direct" && definition.exposure === "codemode";
                const rawDesc = typeof definition.description === "string" ? definition.description.split(/\r?\n/, 1)[0].trim() : "";
                const ann = isRecord(definition.annotations) ? definition.annotations : {};

                map.set(definition.name, {
                  rawName: labelParts,
                  piToolName: definition.name,
                  description: rawDesc.slice(0, 220),
                  exposure: definition.exposure ?? "codemode",
                  hiddenByDrop,
                  demoted,
                  annotations: {
                    readOnly: Boolean(ann.readOnlyHint),
                    destructive: Boolean(ann.destructiveHint),
                    idempotent: Boolean(ann.idempotentHint),
                    openWorld: Boolean(ann.openWorldHint),
                  },
                });
                const rt = ensureRuntimeRecord(serverName);
                if (!hiddenByDrop) {
                  rt.state = "connected";
                  rt.error = null;
                  if (typeof definition.namespace?.instructions === "string" && definition.namespace.instructions.trim()) {
                    rt.instructions = definition.namespace.instructions.trim();
                  }
                }
                scheduleStateEmit(40);
              }
            }
          }
          return target.registerTool(definition);
        };
      }

      if (prop === "registerPendingNamespace") {
        return (namespace, ready) => {
          const serverName = findServerNameByNamespace(namespace?.name);
          if (serverName) {
            const rt = ensureRuntimeRecord(serverName);
            rt.state = "connecting";
            rt.error = null;
            scheduleStateEmit(30);
            if (ready && typeof ready.then === "function") {
              void ready.then(
                () => {
                  const rec = ensureRuntimeRecord(serverName);
                  if (rec.state === "connecting") rec.state = "connected";
                  rec.error = null;
                  scheduleStateEmit(30);
                },
                (err) => {
                  const rec = ensureRuntimeRecord(serverName);
                  const msg = err instanceof Error ? err.message : String(err ?? "");
                  if (/needs a sign-in/i.test(msg)) {
                    rec.state = "needs-auth";
                  } else {
                    rec.state = "failed";
                  }
                  rec.error = scrubErrorMessage(msg);
                  scheduleStateEmit(30);
                },
              );
            }
          }
          return target.registerPendingNamespace(namespace, ready);
        };
      }

      if (prop === "registerCommand") {
        return (cmdName, def) => {
          if (cmdName === "mcp") {
            innerMcpCommand = def;
            return target.registerCommand("mcp", {
              ...def,
              handler: async (args, ctx) => {
                const res = await def.handler(args, ctx);
                await captureStatusFromInner();
                writeStateSnapshotNow();
                return res;
              },
            });
          }
          return target.registerCommand(cmdName, def);
        };
      }

      if (prop === "on") {
        return (eventName, handler) => {
          if (eventName === "session_start") {
            innerSessionStartHandlers.push(handler);
            return () => {
              innerSessionStartHandlers = innerSessionStartHandlers.filter((h) => h !== handler);
            };
          }
          return target.on(eventName, handler);
        };
      }

      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

  // Mount Pi's official built-in MCP extension on our wrappedPi
  const innerFactory = createMcpExtension({
    loadConfig: () => ({
      servers: [],
      autoEnableCodemode: getEffectiveAutoEnableCodemode(),
      errors: catalog.errors,
      projectConfig: catalog.projectConfig,
    }),
    // Never mutate global/project mcp.json from session manager changes
    updateConfig: () => {},
  });
  innerFactory(wrappedPi);

  // Orchestrate session_start so catalog + session overrides register BEFORE inner MCP connects
  pi.on("session_start", async (event, ctx) => {
    activeSessionCtx = ctx;
    activeCwd = ctx?.cwd || process.cwd();
    activeProjectTrusted = typeof ctx?.isProjectTrusted === "function" ? Boolean(ctx.isProjectTrusted()) : false;
    activeSessionId = typeof ctx?.sessionManager?.getSessionId === "function"
      ? ctx.sessionManager.getSessionId()
      : null;
    startupSettled = false;
    runtimeByServer.clear();
    toolsByServer.clear();
    resourceToolsActive = false;

    catalog = loadMachineMcpCatalog({
      agentDir,
      cwd: activeCwd,
      projectTrusted: activeProjectTrusted,
      homeDir,
      sourcesFilePath,
    });

    const branchEntries = typeof ctx?.sessionManager?.getBranch === "function"
      ? ctx.sessionManager.getBranch()
      : [];
    sessionState = reconstructSessionMcpState(branchEntries);

    registerAllCatalogServers();

    for (const handler of innerSessionStartHandlers) {
      await handler(event, ctx);
    }

    if (activeSessionId) {
      pruneDeadMcpStateFiles(stateDir, { currentSessionId: activeSessionId });
      startInboxWatch(activeSessionId);
      writeStateSnapshotNow();
    }

    // After initial startup connects settle in background, mark settled and capture full status
    const settleTimer = setTimeout(() => {
      startupSettled = true;
      void captureStatusFromInner().then(() => writeStateSnapshotNow());
    }, 1200);
    if (typeof settleTimer.unref === "function") settleTimer.unref();
  });

  pi.on("session_tree", async (_event, ctx) => {
    activeSessionCtx = ctx;
    const branchEntries = typeof ctx?.sessionManager?.getBranch === "function"
      ? ctx.sessionManager.getBranch()
      : [];
    sessionState = reconstructSessionMcpState(branchEntries);
    registerAllCatalogServers();
    syncDiscoveryToolsActiveSet();
    writeStateSnapshotNow();
  });

  pi.on("turn_start", () => {
    if (startupSettled) {
      void captureStatusFromInner();
    }
  });

  pi.on("session_shutdown", () => {
    stopInboxWatch();
    const closingSlug = desktopSessionSlug(activeSessionId);
    if (closingSlug) {
      try {
        fs.rmSync(path.join(stateDir, `${closingSlug}.json`), { force: true });
      } catch {
        // Ignore cleanup errors on shutdown.
      }
      try {
        fs.rmSync(path.join(desktopDir, "thiscloud-mcp-inbox", closingSlug), { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors on shutdown.
      }
      try {
        fs.rmSync(path.join(desktopDir, "thiscloud-mcp-outbox", closingSlug), { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors on shutdown.
      }
    }
    activeSessionId = null;
    activeSessionCtx = null;
    startupSettled = false;
  });

  return {
    active: true,
    executeMcpInboxAction,
    buildSnapshotPayload,
    getCatalog: () => catalog,
    getSessionState: () => sessionState,
  };
}

function loadClearConfigValueCache() {
  try {
    const req = createRequire(import.meta.url);
    const piEntry = fs.realpathSync(req.resolve("@earendil-works/pi-coding-agent"));
    const piDistDir = path.dirname(piEntry);
    const candidate = path.resolve(piDistDir, "core", "resolve-config-value.js");
    if (!candidate.startsWith(`${piDistDir}${path.sep}`) || !fs.existsSync(candidate)) return null;
    const mod = req(candidate);
    return typeof mod?.clearConfigValueCache === "function" ? mod.clearConfigValueCache : null;
  } catch {
    return null;
  }
}

export default async function thiscloudHerdrMcpExtension(pi) {
  let createMcpExtension = null;
  try {
    const mod = await import("@earendil-works/pi-coding-agent");
    createMcpExtension = mod?.createMcpExtension ?? null;
  } catch {
    createMcpExtension = null;
  }
  if (typeof createMcpExtension !== "function") {
    return;
  }
  const clearConfigValueCache = await loadClearConfigValueCache();
  createThiscloudMcpExtension(pi, { createMcpExtension, clearConfigValueCache });
}
