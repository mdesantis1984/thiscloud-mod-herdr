export const DESKTOP_FEED_SCHEMA = "gentle-shell.desktop-feed/v1";
export const BRIDGE_FEED_SCHEMA = "thiscloud.bridge-feed/v1";
export const EXTENSION_STATUSES_SCHEMA = "thiscloud.extension-statuses/v1";
export const COMMANDS_CATALOG_SCHEMA = "thiscloud.commands-catalog/v1";
export const MAX_AGENT_ROOTS = 8;

function trimTrailingSlash(p) {
  if (typeof p !== "string") return "";
  const trimmed = p.trim();
  if (trimmed === "/") return "/";
  return trimmed.replace(/\/+$/, "");
}

function expandRoot(entry, homeDir) {
  if (typeof entry !== "string") return null;
  const raw = entry.trim();
  if (!raw) return null;
  if (raw === "~") return trimTrailingSlash(homeDir);
  if (raw.startsWith("~/")) return trimTrailingSlash(`${trimTrailingSlash(homeDir)}/${raw.slice(2)}`);
  if (raw.startsWith("/")) return trimTrailingSlash(raw);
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
  if (data.schema !== DESKTOP_FEED_SCHEMA) return null;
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
  if (data.schema !== BRIDGE_FEED_SCHEMA) return null;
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
  if (data.schema !== EXTENSION_STATUSES_SCHEMA) return null;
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
  if (data.schema !== COMMANDS_CATALOG_SCHEMA) return null;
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
