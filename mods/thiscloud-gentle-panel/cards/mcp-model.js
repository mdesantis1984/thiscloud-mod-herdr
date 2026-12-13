function parseMcpJsonSafe(rawJson) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return null;
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    if (!parsed.mcpServers || typeof parsed.mcpServers !== "object" || Array.isArray(parsed.mcpServers)) return null;
    return parsed.mcpServers;
  } catch {
    return null;
  }
}

function inferTransport(entry) {
  if (!entry || typeof entry !== "object") return null;
  if (typeof entry.url === "string" || typeof entry.serverUrl === "string" || typeof entry.httpUrl === "string") {
    return "http";
  }
  if (entry.type === "http" || entry.type === "sse" || entry.type === "streamable-http") {
    return "http";
  }
  if (typeof entry.command === "string" || entry.type === "stdio") {
    return "stdio";
  }
  return null;
}

/**
 * Pure read-only fallback parser merging `<agentDir>/mcp.json` and optional `<cwd>/.pi/mcp.json`.
 * Returns ONLY `name`, `enabled`, `state`, `transport`, `exposure` — never URLs, headers, or env vars.
 */
export function parseMcpConfigFallback(globalRawJson, projectRawJson = null) {
  const merged = new Map();
  const globalServers = parseMcpJsonSafe(globalRawJson);
  if (globalServers) {
    for (const [name, entry] of Object.entries(globalServers)) {
      if (!entry || typeof entry !== "object" || !/^[A-Za-z0-9_-]{1,64}$/.test(name)) continue;
      const enabled = entry.disabled !== true && entry.enabled !== false;
      merged.set(name.toLowerCase(), {
        name,
        enabled,
        state: enabled ? "configured" : "disabled",
        transport: inferTransport(entry),
        tools: null,
        exposure: typeof entry.exposure === "string" ? entry.exposure : null,
        errorKind: null,
      });
    }
  }

  const projectServers = parseMcpJsonSafe(projectRawJson);
  if (projectServers) {
    for (const [name, entry] of Object.entries(projectServers)) {
      if (!entry || typeof entry !== "object" || !/^[A-Za-z0-9_-]{1,64}$/.test(name)) continue;
      const key = name.toLowerCase();
      const prev = merged.get(key);
      const transport = inferTransport(entry);
      const enabled = entry.disabled === true
        ? false
        : typeof entry.enabled === "boolean"
          ? entry.enabled
          : (prev?.enabled ?? true);
      const exposure = typeof entry.exposure === "string" ? entry.exposure : (prev?.exposure ?? null);
      if (prev && !transport) {
        prev.enabled = enabled;
        prev.state = enabled ? "configured" : "disabled";
        prev.exposure = exposure;
      } else {
        merged.set(key, {
          name: prev?.name ?? name,
          enabled,
          state: enabled ? "configured" : "disabled",
          transport: transport ?? prev?.transport ?? null,
          tools: prev?.tools ?? null,
          exposure,
          errorKind: null,
        });
      }
    }
  }

  return [...merged.values()].sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name));
}

function formatServerRow(server) {
  const state = typeof server.state === "string" ? server.state : (server.enabled ? "configured" : "disabled");
  const tools = typeof server.tools === "number" && Number.isFinite(server.tools) ? server.tools : null;
  const transport = typeof server.transport === "string" && server.transport.trim() ? server.transport.trim() : null;
  const errorKind = typeof server.errorKind === "string" && server.errorKind.trim() ? server.errorKind.trim() : null;

  let rightText = "";
  if (state === "error") {
    rightText = errorKind ? `error · ${errorKind}` : "error";
  } else if (state === "connecting") {
    rightText = "connecting…";
  } else if (tools !== null) {
    rightText = tools === 1 ? "1 tool" : `${tools} tools`;
  } else if (transport) {
    rightText = transport;
  } else if (server.exposure) {
    rightText = server.exposure;
  }

  const tone = state === "ready"
    ? "done"
    : state === "error"
      ? "blocked"
      : state === "connecting"
        ? "working"
        : state === "configured"
          ? "accent"
          : "muted";

  return {
    name: server.name,
    enabled: Boolean(server.enabled),
    state,
    tone,
    rightText,
    tooltipText: [
      server.name,
      state,
      tools !== null ? `${tools} tools` : null,
      transport,
      server.exposure,
    ].filter(Boolean).join(" · "),
  };
}

/**
 * Pure view-model builder for Card 6 (`MCP Servers`).
 */
export function buildMcpServersCardModel(companion, fallbackServers = [], opts = {}) {
  const showDisabled = Boolean(opts?.showDisabled);
  const rawList = Array.isArray(companion?.mcpServers) && companion.mcpServers.length > 0
    ? companion.mcpServers
    : (Array.isArray(fallbackServers) ? fallbackServers : []);

  const normalized = rawList
    .filter((s) => s && typeof s.name === "string" && s.name.trim())
    .map(formatServerRow);

  const activeServers = normalized.filter((s) => s.enabled);
  const disabledServers = normalized.filter((s) => !s.enabled);
  const countLabel = activeServers.length === 0
    ? "none"
    : `${activeServers.length} active`;

  return {
    title: "MCP Servers",
    countLabel,
    activeServers,
    disabledCount: disabledServers.length,
    visibleDisabled: showDisabled ? disabledServers : [],
    emptyText: activeServers.length === 0 ? "No active MCP servers" : null,
  };
}
