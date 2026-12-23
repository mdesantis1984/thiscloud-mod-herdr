export const DESKTOP_FEED_SCHEMA = "gentle-shell.desktop-feed/v1";
export const BRIDGE_FEED_SCHEMA = "thiscloud.bridge-feed/v1";
export const EXTENSION_STATUSES_SCHEMA = "thiscloud.extension-statuses/v1";
export const COMMANDS_CATALOG_SCHEMA = "thiscloud.commands-catalog/v1";
export const MCP_STATE_SCHEMA = "thiscloud.mcp-state/v1";
export const JOBS_STATE_SCHEMA = "thiscloud.jobs-state/v1";
export const MAX_AGENT_ROOTS = 8;

function isCompatibleSchemaVersion(actual, baseSchema) {
  if (typeof actual !== "string" || typeof baseSchema !== "string") return false;
  if (actual === baseSchema) return true;
  if (!actual.startsWith(`${baseSchema}.`)) return false;
  return /^\d+(?:\.\d+)*$/.test(actual.slice(baseSchema.length + 1));
}

function trimTrailingSlash(p) {
  if (typeof p !== "string") return "";
  const trimmed = p.trim().replace(/\\/g, "/");
  if (trimmed === "/" || /^[a-zA-Z]:\/$/.test(trimmed)) return trimmed;
  return trimmed.replace(/\/+$/, "");
}

function expandRoot(entry, homeDir) {
  if (typeof entry !== "string") return null;
  const raw = entry.trim();
  if (!raw) return null;
  if (raw === "~") return trimTrailingSlash(homeDir);
  if (raw.startsWith("~/") || raw.startsWith("~\\")) {
    return trimTrailingSlash(`${trimTrailingSlash(homeDir)}/${raw.slice(2)}`);
  }
  if (raw.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith("\\\\")) {
    return trimTrailingSlash(raw);
  }
  return null;
}

function extractLauncherConfigRoots(launcherConfigText, baseHome) {
  if (typeof launcherConfigText !== "string" || !launcherConfigText.trim()) return [];
  try {
    const parsed = JSON.parse(launcherConfigText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    const candidates = [];
    if (typeof parsed.home === "string") {
      const expandedHome = expandRoot(parsed.home, baseHome);
      if (expandedHome) candidates.push(expandedHome);
    }
    if (parsed.provisioned && typeof parsed.provisioned === "object" && !Array.isArray(parsed.provisioned)) {
      const entries = Object.entries(parsed.provisioned).map(([dir, meta]) => ({
        dir,
        at: typeof meta?.at === "string" ? Date.parse(meta.at) || 0 : 0,
      }));
      entries.sort((a, b) => (b.at - a.at) || (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0));
      for (const entry of entries) {
        const expanded = expandRoot(entry.dir, baseHome);
        if (expanded) candidates.push(expanded);
      }
    }
    return candidates;
  } catch {
    return [];
  }
}

/**
 * Resolves agent directories to scan for desktop session feeds.
 * Order: ~/.gentle-shell/agent, ~/.pi/agent, explicit entries from gentle-shell-roots.json,
 * then provisioned homes from ~/.gentle-shell/config.json sorted most-recent-first (max 8).
 */
export function resolveRoots(homeDir, rootsJsonText = null, launcherConfigText = null) {
  const baseHome = trimTrailingSlash(homeDir);
  const out = [];
  const seen = new Set();

  const push = (candidate) => {
    if (!candidate || seen.has(candidate) || out.length >= MAX_AGENT_ROOTS) return;
    seen.add(candidate);
    out.push(candidate);
  };

  if (baseHome) {
    push(`${baseHome}/.gentle-shell/agent`);
    push(`${baseHome}/.pi/agent`);
  }

  if (typeof rootsJsonText === "string" && rootsJsonText.trim()) {
    try {
      const parsed = JSON.parse(rootsJsonText);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.roots) ? parsed.roots : [];
      for (const item of list) {
        push(expandRoot(item, baseHome));
      }
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && Array.isArray(parsed.homes)) {
        for (const homeEntry of parsed.homes) {
          if (homeEntry && typeof homeEntry === "object" && typeof homeEntry.path === "string") {
            push(expandRoot(homeEntry.path, baseHome));
          }
        }
      }
    } catch {
      // Ignore malformed roots override file cleanly.
    }
  }

  for (const item of extractLauncherConfigRoots(launcherConfigText, baseHome)) {
    push(item);
  }

  return out;
}

/**
 * Parses and validates one `gentle-shell.desktop-feed/v1` session snapshot.
 */
export function parseDesktopSnapshot(rawJson) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return null;
  let data;
  try {
    data = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  if (!isCompatibleSchemaVersion(data.schema, DESKTOP_FEED_SCHEMA)) return null;
  if (!data.identity || typeof data.identity !== "object" || typeof data.identity.sessionId !== "string" || !data.identity.sessionId) {
    return null;
  }

  const provider = typeof data.model?.provider === "string" ? data.model.provider : null;

  return {
    schema: data.schema,
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
    identity: data.identity,
    project: data.project ?? null,
    model: data.model ?? null,
    persona: data.persona ?? null,
    context: data.context ?? null,
    cost: data.cost ?? null,
    usage: data.usage ?? null,
    profiles: data.profiles ?? null,
    permission: data.permission ?? null,
    statuses: Array.isArray(data.statuses) ? data.statuses : null,
    integrations: Array.isArray(data.integrations) ? data.integrations : null,
    todo: data.todo ?? null,
    changes: data.changes ?? null,
    agents: data.agents ?? null,
    jobs: data.jobs ?? null,
    review: data.review ?? null,
    stats: data.stats ?? null,
    activity: data.activity ?? null,
    pendingQuestion: data.pendingQuestion ?? null,
    commands: data.commands ?? null,
    isAgyBridge: provider === "agy-cli",
  };
}

/**
 * Parses an optional companion feed (`thiscloud.bridge-feed/v1`) emitted by
 * `pi-bridge-cli-agy` or companion Pi extensions for live streaming activity,
 * integrations, and MCP server metadata not yet exported by `desktop-feed/v1`.
 */
export function parseBridgeCompanion(rawJson) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return null;
  let data;
  try {
    data = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  if (!isCompatibleSchemaVersion(data.schema, BRIDGE_FEED_SCHEMA)) return null;
  if (typeof data.sessionId !== "string" || !data.sessionId) return null;

  return {
    schema: data.schema,
    sessionId: data.sessionId,
    provider: typeof data.provider === "string" ? data.provider : null,
    pid: typeof data.pid === "number" && Number.isInteger(data.pid) ? data.pid : null,
    state: typeof data.state === "string" ? data.state : null,
    subagents: Array.isArray(data.subagents) ? data.subagents : [],
    activity: data.activity && typeof data.activity === "object" ? data.activity : null,
    integrations: Array.isArray(data.integrations) ? data.integrations : null,
    mcpServers: Array.isArray(data.mcpServers) ? data.mcpServers : null,
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
  };
}

/**
 * Parses a live Pi extension statuses snapshot (`thiscloud.extension-statuses/v1`)
 * emitted by `thiscloud-herdr-tui-sync.js` for any Gentle Shell home/provider.
 */
export function parseExtensionStatusesSnapshot(rawJson) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return null;
  let data;
  try {
    data = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  if (!isCompatibleSchemaVersion(data.schema, EXTENSION_STATUSES_SCHEMA)) return null;
  if (typeof data.sessionId !== "string" || !data.sessionId) return null;
  const statuses = Array.isArray(data.statuses)
    ? data.statuses
        .filter((s) => s && typeof s === "object" && typeof s.key === "string" && typeof s.text === "string")
        .map((s) => ({ key: s.key.trim(), text: s.text.trim() }))
        .filter((s) => s.key && s.text)
    : [];
  return {
    schema: data.schema,
    sessionId: data.sessionId,
    pid: typeof data.pid === "number" && Number.isInteger(data.pid) ? data.pid : null,
    statuses,
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
  };
}

/**
 * Parses an uncapped live Pi commands catalog (`thiscloud.commands-catalog/v1`)
 * emitted by `thiscloud-herdr-tui-sync.js`.
 */
export function parseCommandsCatalogSnapshot(rawJson) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return null;
  let data;
  try {
    data = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  if (!isCompatibleSchemaVersion(data.schema, COMMANDS_CATALOG_SCHEMA)) return null;
  if (typeof data.sessionId !== "string" || !data.sessionId) return null;
  const commands = Array.isArray(data.commands)
    ? data.commands
        .filter((c) => c && typeof c === "object" && typeof c.name === "string" && c.name.trim())
        .map((c) => ({
          name: c.name.trim().replace(/^\/+/, ""),
          description: typeof c.description === "string" ? c.description.trim() : "",
          source: typeof c.source === "string" && c.source.trim() ? c.source.trim() : "command",
        }))
        .filter((c) => c.name)
    : [];
  return {
    schema: data.schema,
    sessionId: data.sessionId,
    pid: typeof data.pid === "number" && Number.isInteger(data.pid) ? data.pid : null,
    commands,
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
  };
}

/**
 * Parses a live per-session MCP state snapshot (`thiscloud.mcp-state/v1`)
 * emitted by `thiscloud-herdr-mcp.js`.
 */
export function parseMcpStateSnapshot(rawJson) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return null;
  let data;
  try {
    data = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || !isCompatibleSchemaVersion(data.schema, MCP_STATE_SCHEMA)) return null;
  if (typeof data.sessionId !== "string" || !data.sessionId) return null;

  const sanitizeMap = (raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof k === "string" && k.trim() && typeof v === "string" && v.trim()) {
        out[k.trim()] = v.trim();
      }
    }
    return out;
  };

  const servers = Array.isArray(data.servers)
    ? data.servers
        .filter((s) => s && typeof s === "object" && typeof s.name === "string" && s.name.trim())
        .map((s) => ({
          name: s.name.trim(),
          namespace: typeof s.namespace === "string" ? s.namespace : s.name.trim().replace(/-/g, "_"),
          transport: s.transport === "http" || s.transport === "stdio" ? s.transport : null,
          enabled: s.enabled !== false,
          defaultEnabled: s.defaultEnabled !== false,
          inGlobalConfig: typeof s.inGlobalConfig === "boolean"
            ? s.inGlobalConfig
            : (typeof s.sourceScope === "string" ? s.sourceScope === "global" : true),
          globalEnabled: typeof s.globalEnabled === "boolean"
            ? s.globalEnabled
            : (s.defaultEnabled !== false),
          hasSessionOverride: Boolean(s.hasSessionOverride),
          overrideFields: Array.isArray(s.overrideFields)
            ? s.overrideFields.filter((f) => typeof f === "string")
            : [],
          state: typeof s.state === "string" ? s.state : (s.enabled !== false ? "connecting" : "disabled"),
          exposure: typeof s.exposure === "string" ? s.exposure : "codemode",
          defaultExposure: typeof s.defaultExposure === "string" ? s.defaultExposure : "codemode",
          toolExposure: sanitizeMap(s.toolExposure),
          defaultToolExposure: sanitizeMap(s.defaultToolExposure),
          timeout: typeof s.timeout === "number" && Number.isFinite(s.timeout) ? s.timeout : 60,
          defaultTimeout: typeof s.defaultTimeout === "number" && Number.isFinite(s.defaultTimeout) ? s.defaultTimeout : 60,
          protocol: s.protocol === "2026-07-28" ? "2026-07-28" : "auto",
          defaultProtocol: s.defaultProtocol === "2026-07-28" ? "2026-07-28" : "auto",
          description: typeof s.description === "string" ? s.description : "",
          defaultDescription: typeof s.defaultDescription === "string" ? s.defaultDescription : "",
          instructions: typeof s.instructions === "string" && s.instructions.trim() ? s.instructions.trim() : null,
          hasResources: Boolean(s.hasResources),
          usesOAuth: Boolean(s.usesOAuth),
          usesProviderAuth: Boolean(s.usesProviderAuth),
          providerAuthName: typeof s.providerAuthName === "string" && s.providerAuthName.trim() ? s.providerAuthName.trim() : null,
          sourceScope: typeof s.sourceScope === "string" ? s.sourceScope : "global",
          sourceLabel: typeof s.sourceLabel === "string" && s.sourceLabel.trim() ? s.sourceLabel.trim() : "Global",
          projectOverride: Boolean(s.projectOverride),
          readOnly: Boolean(s.readOnly),
          error: typeof s.error === "string" && s.error.trim() ? s.error.trim() : null,
          errorKind: typeof s.errorKind === "string" && s.errorKind.trim() ? s.errorKind.trim() : null,
          toolCount: typeof s.toolCount === "number" && Number.isFinite(s.toolCount) ? s.toolCount : null,
          tools: Array.isArray(s.tools)
            ? s.tools
                .filter((t) => t && typeof t === "object" && typeof t.name === "string" && t.name.trim())
                .map((t) => ({
                  name: t.name.trim(),
                  piToolName: typeof t.piToolName === "string" ? t.piToolName : `mcp__${s.name.trim().replace(/-/g, "_")}__${t.name.trim()}`,
                  description: typeof t.description === "string" ? t.description : "",
                  effectiveExposure: typeof t.effectiveExposure === "string" ? t.effectiveExposure : "codemode",
                  isToolOverride: Boolean(t.isToolOverride),
                  matchedPattern: typeof t.matchedPattern === "string" ? t.matchedPattern : null,
                  demoted: Boolean(t.demoted),
                  annotations: {
                    readOnly: Boolean(t.annotations?.readOnly),
                    destructive: Boolean(t.annotations?.destructive),
                    idempotent: Boolean(t.annotations?.idempotent),
                    openWorld: Boolean(t.annotations?.openWorld),
                  },
                }))
            : [],
        }))
    : [];

  return {
    schema: data.schema,
    sessionId: data.sessionId,
    pid: typeof data.pid === "number" && Number.isInteger(data.pid) ? data.pid : null,
    cwd: typeof data.cwd === "string" ? data.cwd : null,
    projectTrusted: Boolean(data.projectTrusted),
    autoEnableCodemode: data.autoEnableCodemode !== false,
    defaultAutoEnableCodemode: data.defaultAutoEnableCodemode !== false,
    codemodeActive: Boolean(data.codemodeActive),
    codemodeAvailable: Boolean(data.codemodeAvailable),
    toolSearchActive: Boolean(data.toolSearchActive),
    toolSearchAvailable: Boolean(data.toolSearchAvailable),
    resourceToolsActive: Boolean(data.resourceToolsActive),
    sessionOverrideCount: typeof data.sessionOverrideCount === "number" && Number.isFinite(data.sessionOverrideCount)
      ? Math.max(0, Math.round(data.sessionOverrideCount))
      : 0,
    errors: Array.isArray(data.errors) ? data.errors.filter((e) => typeof e === "string" && e.trim()) : [],
    servers,
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
  };
}

/**
 * Parses an optional per-session Jobs control-plane state (`thiscloud.jobs-state/v1`)
 * emitted by `extensions/thiscloud-herdr-jobs.js` with live pause state, PGID capability
 * flags, output paths, and network/timeout warnings.
 */
export function parseJobsStateSnapshot(rawJson) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return null;
  let data;
  try {
    data = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  if (!isCompatibleSchemaVersion(data.schema, JOBS_STATE_SCHEMA)) return null;
  if (typeof data.sessionId !== "string" || !data.sessionId.trim()) return null;

  const jobs = Array.isArray(data.jobs)
    ? data.jobs
        .filter((j) => j && typeof j === "object" && typeof j.id === "string" && j.id.trim())
        .map((j) => ({
          id: j.id.trim(),
          source: typeof j.source === "string" && j.source.trim() ? j.source.trim() : "gentle-pi",
          sourceLabel: typeof j.sourceLabel === "string" && j.sourceLabel.trim() ? j.sourceLabel.trim() : (j.kind === "monitor" ? "monitor" : "bash"),
          kind: typeof j.kind === "string" && j.kind.trim() ? j.kind.trim() : "command",
          label: typeof j.label === "string" && j.label.trim() ? j.label.trim() : j.id.trim(),
          status: typeof j.status === "string" && j.status.trim() ? j.status.trim() : "running",
          paused: Boolean(j.paused),
          pausedAt: typeof j.pausedAt === "number" && Number.isFinite(j.pausedAt) ? j.pausedAt : null,
          stopping: Boolean(j.stopping),
          startedAt: typeof j.startedAt === "number" && Number.isFinite(j.startedAt) ? j.startedAt : null,
          endedAt: typeof j.endedAt === "number" && Number.isFinite(j.endedAt) ? j.endedAt : null,
          exitCode: typeof j.exitCode === "number" && Number.isFinite(j.exitCode) ? j.exitCode : null,
          events: typeof j.events === "number" && Number.isFinite(j.events) ? j.events : null,
          pid: typeof j.pid === "number" && Number.isInteger(j.pid) ? j.pid : null,
          pgid: typeof j.pgid === "number" && Number.isInteger(j.pgid) ? j.pgid : null,
          outputPath: typeof j.outputPath === "string" && j.outputPath.trim() ? j.outputPath.trim() : null,
          hasCommand: Boolean(j.hasCommand),
          networkWarning: Boolean(j.networkWarning),
          timeoutWarning: Boolean(j.timeoutWarning),
          timeoutSeconds: typeof j.timeoutSeconds === "number" && Number.isFinite(j.timeoutSeconds) ? j.timeoutSeconds : null,
          capabilities: {
            inspectOutput: j.capabilities?.inspectOutput !== false,
            pause: Boolean(j.capabilities?.pause),
            resume: Boolean(j.capabilities?.resume),
            cancel: Boolean(j.capabilities?.cancel),
            rerun: j.capabilities?.rerun !== false,
          },
        }))
    : [];

  return {
    schema: data.schema,
    sessionId: data.sessionId.trim(),
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
    jobs,
  };
}
