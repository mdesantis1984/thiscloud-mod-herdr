export const MCP_EXPOSURE_OPTIONS = Object.freeze([
  {
    id: "codemode",
    label: "Codemode",
    shortLabel: "code",
    description: "Invocable desde scripts codemode (api()); no infla las declaraciones del modelo.",
  },
  {
    id: "deferred",
    label: "Deferred",
    shortLabel: "defer",
    description: "Se carga bajo demanda con tool_search y luego se invoca de forma directa.",
  },
  {
    id: "direct",
    label: "Direct",
    shortLabel: "direct",
    description: "Declarado directo al modelo como herramienta nativa y también en codemode.",
  },
  {
    id: "hidden",
    label: "Hidden",
    shortLabel: "hidden",
    description: "Inaccesible salvo las tools habilitadas explícitamente en toolExposure.",
  },
]);

export const MCP_PROTOCOL_OPTIONS = Object.freeze([
  {
    id: "auto",
    label: "Auto",
    description: "Handshake initialize estándar y fallback a 2026-07-28 si el servidor lo rechaza.",
  },
  {
    id: "2026-07-28",
    label: "2026-07-28",
    description: "Solo revisión stateless (server/discover + subscriptions/listen).",
  },
]);

export const MCP_TIMEOUT_PRESETS = Object.freeze([30, 60, 120, 300, 600]);

export const MCP_SOURCE_FILTERS = Object.freeze([
  { id: "all", label: "Todos" },
  { id: "active", label: "Activos" },
  { id: "disabled", label: "Inactivos" },
  { id: "overrides", label: "Sesión" },
]);

export const MCP_SCOPE_MODES = Object.freeze([
  { id: "session", label: "Esta sesión" },
  { id: "global", label: "Global" },
]);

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

function normalizeExposure(raw) {
  if (raw === "codemode-deferred") return "codemode";
  if (raw === "codemode" || raw === "deferred" || raw === "direct" || raw === "hidden") return raw;
  return null;
}

/**
 * Pure read-only fallback parser merging `<agentDir>/mcp.json`, optional `<cwd>/.pi/mcp.json`,
 * and optional extra machine-wide catalog sources (`[{ rawJson, sourceLabel }]`).
 * Returns ONLY sanitized metadata — never URLs, headers, commands, or env vars.
 */
export function parseMcpConfigFallback(globalRawJson, projectRawJson = null, extraSources = []) {
  const merged = new Map();
  const globalServers = parseMcpJsonSafe(globalRawJson);
  if (globalServers) {
    for (const [name, entry] of Object.entries(globalServers)) {
      if (!entry || typeof entry !== "object" || !/^[A-Za-z0-9_-]{1,64}$/.test(name)) continue;
      const enabled = entry.disabled !== true && entry.enabled !== false;
      const exposure = normalizeExposure(entry.exposure);
      merged.set(name.toLowerCase(), {
        name,
        enabled,
        defaultEnabled: enabled,
        inGlobalConfig: true,
        globalEnabled: enabled,
        state: enabled ? "configured" : "disabled",
        transport: inferTransport(entry),
        tools: null,
        toolCount: null,
        exposure,
        defaultExposure: exposure ?? "codemode",
        toolExposure: entry.toolExposure && typeof entry.toolExposure === "object" && !Array.isArray(entry.toolExposure)
          ? { ...entry.toolExposure }
          : {},
        timeout: typeof entry.timeout === "number" && entry.timeout > 0 ? entry.timeout : 60,
        protocol: entry.protocol === "2026-07-28" ? "2026-07-28" : "auto",
        description: typeof entry.description === "string" ? entry.description : "",
        sourceScope: "global",
        sourceLabel: "Global",
        projectOverride: false,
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
      const exposure = normalizeExposure(entry.exposure) ?? prev?.exposure ?? null;
      if (prev && !transport) {
        prev.enabled = enabled;
        prev.defaultEnabled = enabled;
        prev.state = enabled ? "configured" : "disabled";
        prev.exposure = exposure;
        prev.defaultExposure = exposure ?? "codemode";
        prev.projectOverride = true;
        prev.sourceLabel = "Global · proyecto";
      } else {
        merged.set(key, {
          name: prev?.name ?? name,
          enabled,
          defaultEnabled: enabled,
          inGlobalConfig: false,
          globalEnabled: false,
          state: enabled ? "configured" : "disabled",
          transport: transport ?? prev?.transport ?? null,
          tools: prev?.tools ?? null,
          toolCount: prev?.toolCount ?? null,
          exposure,
          defaultExposure: exposure ?? "codemode",
          toolExposure: entry.toolExposure && typeof entry.toolExposure === "object" && !Array.isArray(entry.toolExposure)
            ? { ...entry.toolExposure }
            : (prev?.toolExposure ?? {}),
          timeout: typeof entry.timeout === "number" && entry.timeout > 0 ? entry.timeout : (prev?.timeout ?? 60),
          protocol: entry.protocol === "2026-07-28" ? "2026-07-28" : (prev?.protocol ?? "auto"),
          description: typeof entry.description === "string" ? entry.description : (prev?.description ?? ""),
          sourceScope: "project",
          sourceLabel: "Proyecto",
          projectOverride: false,
          errorKind: null,
        });
      }
    }
  }

  if (Array.isArray(extraSources)) {
    for (const src of extraSources) {
      const parsed = parseMcpJsonSafe(src?.rawJson);
      if (!parsed) continue;
      const label = typeof src?.sourceLabel === "string" && src.sourceLabel.trim() ? src.sourceLabel.trim() : "Catálogo";
      for (const [name, entry] of Object.entries(parsed)) {
        if (!entry || typeof entry !== "object" || !/^[A-Za-z0-9_-]{1,64}$/.test(name)) continue;
        const transport = inferTransport(entry);
        if (!transport) continue;
        const key = name.toLowerCase();
        if (merged.has(key)) continue;
        const exposure = normalizeExposure(entry.exposure);
        merged.set(key, {
          name,
          enabled: false,
          defaultEnabled: false,
          inGlobalConfig: false,
          globalEnabled: false,
          state: "disabled",
          transport,
          tools: null,
          toolCount: null,
          exposure,
          defaultExposure: exposure ?? "codemode",
          toolExposure: entry.toolExposure && typeof entry.toolExposure === "object" && !Array.isArray(entry.toolExposure)
            ? { ...entry.toolExposure }
            : {},
          timeout: typeof entry.timeout === "number" && entry.timeout > 0 ? entry.timeout : 60,
          protocol: entry.protocol === "2026-07-28" ? "2026-07-28" : "auto",
          description: typeof entry.description === "string" ? entry.description : "",
          sourceScope: "catalog",
          sourceLabel: label,
          projectOverride: false,
          errorKind: null,
        });
      }
    }
  }

  return [...merged.values()].sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name));
}

function formatServerRow(server) {
  const rawState = typeof server.state === "string" ? server.state : (server.enabled ? "configured" : "disabled");
  const state = rawState === "connected" ? "ready" : rawState;
  const toolsList = Array.isArray(server.tools) ? server.tools : [];
  const toolsCount = typeof server.toolCount === "number" && Number.isFinite(server.toolCount)
    ? server.toolCount
    : (typeof server.tools === "number" && Number.isFinite(server.tools)
      ? server.tools
      : (toolsList.length > 0 ? toolsList.length : null));
  const transport = typeof server.transport === "string" && server.transport.trim() ? server.transport.trim() : null;
  const errorKind = typeof server.errorKind === "string" && server.errorKind.trim() ? server.errorKind.trim() : null;
  const error = typeof server.error === "string" && server.error.trim() ? server.error.trim() : null;
  const exposure = normalizeExposure(server.exposure) ?? "codemode";
  const defaultExposure = normalizeExposure(server.defaultExposure) ?? exposure;
  const toolExposure = server.toolExposure && typeof server.toolExposure === "object" && !Array.isArray(server.toolExposure)
    ? { ...server.toolExposure }
    : {};
  const toolOverrideCount = Object.keys(toolExposure).length;

  let rightText = "";
  if (state === "needs-auth") {
    rightText = "requiere login";
  } else if (state === "error" || state === "failed") {
    rightText = errorKind ? `error · ${errorKind}` : "error";
  } else if (state === "disconnected") {
    rightText = "desconectado";
  } else if (state === "connecting" || state === "starting") {
    rightText = "conectando…";
  } else if (toolsCount !== null) {
    rightText = toolsCount === 1 ? "1 tool" : `${toolsCount} tools`;
  } else if (transport) {
    rightText = transport;
  } else if (server.exposure) {
    rightText = server.exposure;
  }

  const tone = state === "ready"
    ? "done"
    : (state === "error" || state === "failed")
      ? "blocked"
      : (state === "connecting" || state === "starting" || state === "needs-auth" || state === "disconnected")
        ? "working"
        : state === "configured"
          ? "accent"
          : "muted";

  const sourceScope = typeof server.sourceScope === "string" ? server.sourceScope : "global";
  const inGlobalConfig = typeof server.inGlobalConfig === "boolean"
    ? server.inGlobalConfig
    : sourceScope === "global";
  const defaultEnabled = server.defaultEnabled !== undefined ? Boolean(server.defaultEnabled) : Boolean(server.enabled);
  const globalEnabled = typeof server.globalEnabled === "boolean"
    ? server.globalEnabled
    : (inGlobalConfig ? defaultEnabled : false);

  return {
    name: server.name,
    namespace: typeof server.namespace === "string" ? server.namespace : server.name.replace(/-/g, "_"),
    enabled: Boolean(server.enabled),
    defaultEnabled,
    inGlobalConfig,
    globalEnabled,
    hasSessionOverride: Boolean(server.hasSessionOverride),
    overrideFields: Array.isArray(server.overrideFields) ? server.overrideFields : [],
    state,
    rawState,
    tone,
    transport,
    exposure,
    defaultExposure,
    toolExposure,
    toolOverrideCount,
    timeout: typeof server.timeout === "number" && Number.isFinite(server.timeout) ? server.timeout : 60,
    defaultTimeout: typeof server.defaultTimeout === "number" && Number.isFinite(server.defaultTimeout) ? server.defaultTimeout : 60,
    protocol: server.protocol === "2026-07-28" ? "2026-07-28" : "auto",
    defaultProtocol: server.defaultProtocol === "2026-07-28" ? "2026-07-28" : "auto",
    description: typeof server.description === "string" ? server.description : "",
    defaultDescription: typeof server.defaultDescription === "string" ? server.defaultDescription : "",
    instructions: typeof server.instructions === "string" ? server.instructions : null,
    hasResources: Boolean(server.hasResources),
    usesOAuth: Boolean(server.usesOAuth),
    usesProviderAuth: Boolean(server.usesProviderAuth),
    providerAuthName: typeof server.providerAuthName === "string" ? server.providerAuthName : null,
    sourceScope,
    sourceLabel: typeof server.sourceLabel === "string" && server.sourceLabel.trim() ? server.sourceLabel.trim() : "Global",
    projectOverride: Boolean(server.projectOverride),
    readOnly: Boolean(server.readOnly),
    error,
    errorKind,
    toolCount: toolsCount,
    tools: toolsList,
    rightText,
    tooltipText: [
      server.name,
      rawState,
      toolsCount !== null ? `${toolsCount} tools` : null,
      transport,
      exposure,
      server.sourceLabel || null,
      server.hasSessionOverride ? "override de sesión" : null,
    ].filter(Boolean).join(" · "),
  };
}

/**
 * Pure view-model builder for Card 6 (`MCP Servers`).
 * Prioritizes live Pi per-session state (`opts.mcpState`), then companion feed,
 * then read-only fallback config.
 */
export function buildMcpServersCardModel(companion, fallbackServers = [], opts = {}) {
  const showDisabled = Boolean(opts?.showDisabled);
  const scopeMode = opts?.scopeMode === "global" ? "global" : "session";
  const rawFilter = typeof opts?.filter === "string" ? opts.filter : "all";
  const filter = scopeMode === "global" && rawFilter === "overrides" ? "all" : rawFilter;
  const search = typeof opts?.search === "string" ? opts.search.trim().toLowerCase() : "";
  const liveState = opts?.mcpState && typeof opts.mcpState === "object" ? opts.mcpState : null;

  const hasLiveControl = Boolean(liveState && Array.isArray(liveState.servers));
  const rawList = hasLiveControl
    ? liveState.servers
    : (Array.isArray(companion?.mcpServers) && companion.mcpServers.length > 0
      ? companion.mcpServers
      : (Array.isArray(fallbackServers) ? fallbackServers : []));

  const allNormalized = rawList
    .filter((s) => s && typeof s.name === "string" && s.name.trim())
    .map(formatServerRow);

  const globalPool = allNormalized.filter((s) => s.inGlobalConfig);
  const globalTotalCount = globalPool.length;
  const globalEnabledCount = globalPool.filter((s) => s.globalEnabled).length;
  const globalDisabledCount = globalTotalCount - globalEnabledCount;

  const scopePool = scopeMode === "global" ? globalPool : allNormalized;
  const isRowEnabledInScope = (s) => (scopeMode === "global" ? s.globalEnabled : s.enabled);

  const matchesSearch = (s) => {
    if (!search) return true;
    return (
      s.name.toLowerCase().includes(search) ||
      s.sourceLabel.toLowerCase().includes(search) ||
      s.exposure.toLowerCase().includes(search) ||
      s.description.toLowerCase().includes(search)
    );
  };

  const filtered = scopePool.filter((s) => {
    if (!matchesSearch(s)) return false;
    if (filter === "active") return isRowEnabledInScope(s);
    if (filter === "disabled") return !isRowEnabledInScope(s);
    if (filter === "overrides") return s.hasSessionOverride;
    return true;
  });

  const activeServers = filtered.filter(isRowEnabledInScope);
  const disabledServers = filtered.filter((s) => !isRowEnabledInScope(s));
  const totalActiveCount = scopePool.filter(isRowEnabledInScope).length;
  const totalDisabledCount = scopePool.filter((s) => !isRowEnabledInScope(s)).length;
  const totalOverrideCount = allNormalized.filter((s) => s.hasSessionOverride).length;
  const attentionCount = allNormalized.filter(
    (s) => s.enabled && (s.state === "needs-auth" || s.state === "error" || s.state === "failed"),
  ).length;

  const countLabel = scopeMode === "global"
    ? (globalEnabledCount === 0
      ? "0 globales"
      : (globalEnabledCount === 1 ? "1 global" : `${globalEnabledCount} globales`))
    : (totalActiveCount === 0
      ? "none"
      : `${totalActiveCount} active`);

  const showDisabledRows = scopeMode === "global" || showDisabled || filter === "disabled" || filter === "overrides" || Boolean(search);

  return {
    title: "MCP Servers",
    scopeMode,
    countLabel,
    totalCount: scopePool.length,
    totalActiveCount,
    totalDisabledCount,
    totalOverrideCount,
    globalTotalCount,
    globalEnabledCount,
    globalDisabledCount,
    attentionCount,
    hasLiveControl,
    autoEnableCodemode: liveState ? liveState.autoEnableCodemode !== false : true,
    defaultAutoEnableCodemode: liveState ? liveState.defaultAutoEnableCodemode !== false : true,
    codemodeActive: Boolean(liveState?.codemodeActive),
    toolSearchActive: Boolean(liveState?.toolSearchActive),
    resourceToolsActive: Boolean(liveState?.resourceToolsActive),
    sessionOverrideCount: liveState?.sessionOverrideCount ?? totalOverrideCount,
    configErrors: Array.isArray(liveState?.errors) ? liveState.errors : [],
    projectTrusted: Boolean(liveState?.projectTrusted),
    allServers: scopePool,
    activeServers,
    disabledCount: disabledServers.length,
    visibleDisabled: showDisabledRows ? disabledServers : [],
    emptyText: scopePool.length === 0
      ? (scopeMode === "global" ? "Sin servidores MCP globales en mcp.json" : "Sin servidores MCP configurados")
      : (activeServers.length === 0 && disabledServers.length === 0
        ? "Ningún servidor coincide con el filtro"
        : (activeServers.length === 0
          ? (scopeMode === "global"
            ? "Todos los MCP globales están bajo demanda"
            : "Sin servidores MCP activos en esta sesión")
          : null)),
  };
}

export function validateToolExposurePattern(rawPattern) {
  if (typeof rawPattern !== "string") return { ok: false, error: "Ingresá un nombre o patrón (ej. get_*)" };
  const trimmed = rawPattern.trim();
  if (!trimmed) return { ok: false, error: "Ingresá un nombre o patrón (ej. get_*)" };
  if (trimmed.length > 160) return { ok: false, error: "Máximo 160 caracteres" };
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    return { ok: false, error: "Sin espacios ni caracteres de control" };
  }
  return { ok: true, pattern: trimmed };
}

export function validateTimeoutInput(raw) {
  const num = Number(String(raw ?? "").trim());
  if (!Number.isFinite(num) || num <= 0 || num > 3600) {
    return { ok: false, error: "Timeout inválido (1 a 3600 s)" };
  }
  return { ok: true, value: Math.round(num * 100) / 100 };
}

/**
 * Pure view-model builder for the floating MCP Config & Tools Inspector window.
 */
export function buildMcpInspectorModel(server, { toolSearch = "" } = {}) {
  if (!server) return null;
  const query = typeof toolSearch === "string" ? toolSearch.trim().toLowerCase() : "";
  const allTools = Array.isArray(server.tools) ? server.tools : [];
  const filteredTools = query
    ? allTools.filter(
        (t) =>
          t.name.toLowerCase().includes(query) ||
          (t.description && t.description.toLowerCase().includes(query)) ||
          (t.effectiveExposure && t.effectiveExposure.toLowerCase().includes(query)),
      )
    : allTools;

  const rules = Object.entries(server.toolExposure ?? {}).map(([pattern, exposure]) => ({
    pattern,
    exposure,
    isWildcard: pattern.includes("*"),
  }));

  return {
    server,
    rules,
    allToolsCount: allTools.length,
    filteredTools,
    hasTools: allTools.length > 0,
    canReconnect: server.enabled && !server.readOnly && server.state !== "connecting",
    canLogin: server.enabled && server.usesOAuth && !server.readOnly,
    canLogout: server.enabled && server.usesOAuth && server.state === "ready" && !server.readOnly,
    canReset: server.hasSessionOverride && !server.readOnly,
  };
}
