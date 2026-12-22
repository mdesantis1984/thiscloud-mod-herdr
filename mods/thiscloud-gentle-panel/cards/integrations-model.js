const DUPLICATE_MCP_PATTERN = /\b\d+\s+mcp\s+namespaces?\b|^mcp$/i;
const EXCLUDED_EXTENSION_KEYS = new Set([
  "gentle-fast",
  "gentle-mode",
  "gentle-yolo",
  "gentle-jobs",
  "gentle:fast",
  "gentle:mode",
  "gentle:yolo",
  "gentle:jobs",
  "mcp",
]);

function normalizePermissionMode(mode) {
  if (typeof mode !== "string" || !mode.trim()) return null;
  return mode.trim().toUpperCase();
}

function permissionTone(mode) {
  const key = typeof mode === "string" ? mode.trim().toLowerCase() : "";
  if (key === "super-yolo" || key === "yolo") return "working";
  if (key === "auto") return "accent";
  return "done";
}

const AUTH_ISSUE_TEXT_RE = /blocked|auth(?:entication)?\s+required|not\s+(?:signed|logged)\s+in|unauthenticated|sin\s+sesi[oó]n|login\s+required|expired/i;

const KNOWN_CLI_BRIDGES = [
  {
    providerId: "agy-cli",
    providerName: "Antigravity CLI",
    actionId: "agy-login",
    match: (raw) => raw === "agy-cli" || raw === "agy-account" || raw.includes("antigravity"),
  },
  {
    providerId: "claude-bridge",
    providerName: "Claude Code CLI",
    actionId: "bridge-login",
    match: (raw) => raw === "claude-bridge" || raw === "claude-account" || raw === "ext:claude-account" || raw.includes("claude"),
  },
  {
    providerId: "opencode",
    providerName: "OpenCode CLI",
    actionId: "bridge-login",
    match: (raw) => raw === "opencode" || raw === "opencode-account" || raw === "ext:opencode-account" || raw.includes("opencode"),
  },
  {
    providerId: "codex",
    providerName: "Codex CLI",
    actionId: "bridge-login",
    match: (raw) =>
      raw === "codex"
      || raw === "codex-cli"
      || raw === "codex-account"
      || raw === "ext:codex-account"
      || (raw.includes("codex") && !raw.includes("openai-codex")),
  },
];

function inferBridgeIdentity({ id = "", key = "", label = "", providerId = "" }) {
  const candidates = [providerId, id, key, label]
    .filter((v) => typeof v === "string" && v.trim())
    .map((v) => v.trim().toLowerCase());
  for (const cand of candidates) {
    for (const entry of KNOWN_CLI_BRIDGES) {
      if (entry.match(cand)) return entry;
    }
  }
  return null;
}

function resolveBridgeQuickAction({
  id = "",
  key = "",
  label = "",
  detail = "",
  kind = "",
  tone = "",
  state = "",
  providerId = "",
  authType = "",
}) {
  if (kind === "permission" || kind === "engram") return null;
  const needsAuth = tone === "blocked"
    || tone === "working"
    || state === "degraded"
    || state === "blocked"
    || state === "error"
    || state === "unauthenticated"
    || AUTH_ISSUE_TEXT_RE.test(detail);
  if (!needsAuth) return null;

  const cleanProviderId = typeof providerId === "string" ? providerId.trim() : "";
  const cleanAuthType = typeof authType === "string" ? authType.trim().toLowerCase() : "";
  const cleanLabel = typeof label === "string" ? label.trim() : "";
  const cleanId = typeof id === "string" ? id.trim() : "";

  // 1. Explicit declarative OAuth / API-Key provider action from bridge-feed/v1
  if (cleanProviderId && (cleanAuthType === "oauth" || cleanAuthType === "api_key")) {
    return {
      id: "provider-login",
      label: "Iniciar sesión",
      providerId: cleanProviderId,
      providerName: cleanLabel || cleanProviderId,
      authType: cleanAuthType,
    };
  }

  // 2. Known official CLI bridge action (`agy-cli`, `claude-bridge`, `opencode`, `codex`)
  const known = inferBridgeIdentity({ id, key, label, providerId });
  if (known) {
    return {
      id: known.actionId,
      label: "Iniciar sesión",
      providerId: known.providerId,
      providerName: known.providerId === "agy-cli" && cleanLabel ? cleanLabel : known.providerName,
      authType: "cli_bridge",
    };
  }

  // 3. Agnostic fallback for ANY native Pi provider or custom third-party bridge reporting auth issues
  const isAuthRelated = kind === "account" || Boolean(cleanProviderId) || AUTH_ISSUE_TEXT_RE.test(detail);
  if (!isAuthRelated) return null;
  const targetId = cleanProviderId || cleanLabel || cleanId;
  if (!targetId) return null;
  return {
    id: "open-provider-login",
    label: "Iniciar sesión",
    providerId: targetId,
    providerName: cleanLabel || targetId,
    authType: "provider_modal",
    searchQuery: cleanProviderId || cleanLabel || "",
  };
}

function parseExtensionStatusEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const key = typeof entry.key === "string" ? entry.key.trim() : "";
  const rawText = typeof entry.text === "string" ? entry.text.trim() : "";
  if (!key || !rawText) return null;
  const lowerKey = key.toLowerCase();
  if (EXCLUDED_EXTENSION_KEYS.has(lowerKey) || DUPLICATE_MCP_PATTERN.test(rawText)) return null;

  const isBlocked = /^[✗✖✘]|blocked|error|failed/i.test(rawText);
  const isWarning = /^[⚠!]|degraded|warn|offline/i.test(rawText);
  const tone = isBlocked ? "blocked" : isWarning ? "working" : "done";

  // Claude Account Guard (`● WORK · user@domain` or `✗ CLAUDE BLOCKED · WORK`)
  if (lowerKey === "claude-account") {
    const clean = rawText.replace(/^[●○•✓✔✗✖✘⚠]\s*/, "").trim();
    const sepIdx = clean.indexOf(" · ");
    const label = sepIdx > 0 ? clean.slice(0, sepIdx).trim() : "Claude";
    const detail = sepIdx > 0 ? clean.slice(sepIdx + 3).trim() : clean;
    const quickAction = resolveBridgeQuickAction({
      id: `ext:${lowerKey}`,
      key: lowerKey,
      label,
      detail,
      kind: "account",
      tone,
    });
    return {
      id: `ext:${lowerKey}`,
      kind: "account",
      label,
      badge: null,
      detail,
      tone,
      providerId: "claude-bridge",
      quickAction,
    };
  }

  // Engram (`🧠 project · ready` or `🧠 unknown · ready`)
  if (lowerKey === "engram" || lowerKey === "gentle-engram" || rawText.startsWith("🧠")) {
    const clean = rawText.replace(/^🧠\s*/, "").trim();
    return {
      id: `ext:${lowerKey}`,
      kind: "engram",
      label: "Engram",
      badge: null,
      detail: clean,
      tone,
    };
  }

  // FFF (`FFF indexed`)
  if (lowerKey === "fff" || /^FFF\b/i.test(rawText)) {
    const detail = rawText.replace(/^FFF\s*/i, "").trim();
    return {
      id: `ext:${lowerKey}`,
      kind: "extension",
      label: "FFF",
      badge: null,
      detail: detail || rawText,
      tone,
    };
  }

  // Generic extension status for any user extension in any environment
  const clean = rawText.replace(/^[●○•✓✔✗✖✘⚠]\s*/, "").trim();
  const sepIdx = clean.indexOf(" · ");
  const label = sepIdx > 0 ? clean.slice(0, sepIdx).trim() : key;
  const detail = sepIdx > 0 ? clean.slice(sepIdx + 3).trim() : clean;
  const knownBridge = inferBridgeIdentity({ id: `ext:${lowerKey}`, key: lowerKey, label });
  const quickAction = resolveBridgeQuickAction({
    id: `ext:${lowerKey}`,
    key: lowerKey,
    label,
    detail,
    kind: knownBridge ? "account" : "extension",
    tone,
  });
  return {
    id: `ext:${lowerKey}`,
    kind: knownBridge ? "account" : "extension",
    label,
    badge: null,
    detail,
    tone,
    ...(knownBridge ? { providerId: knownBridge.providerId } : {}),
    ...(quickAction ? { quickAction } : {}),
  };
}

/**
 * Pure view-model builder for Card 5 (`Integrations`):
 * merges Gentle Shell `desktop-feed/v1` `permission`, live Pi `extensionStatuses`
 * (`thiscloud.extension-statuses/v1`), `thiscloud.bridge-feed/v1` `integrations[]`,
 * and probed CLI bridges (`cliBridges`) while strictly excluding MCP namespace
 * summaries (which belong exclusively to Card 6 `MCP Servers`).
 */
export function buildIntegrationsCardModel(snapshot, companion, extensionStatuses = null, cliBridges = null) {
  const nativeStatuses = Array.isArray(snapshot?.statuses) ? snapshot.statuses : [];
  const statusList = [
    ...(Array.isArray(extensionStatuses) ? extensionStatuses : []),
    ...nativeStatuses,
  ];
  const nativeIntegrations = Array.isArray(snapshot?.integrations) ? snapshot.integrations : [];
  const bridgeList = Array.isArray(cliBridges) ? cliBridges : [];
  if (!snapshot && !companion && statusList.length === 0 && bridgeList.length === 0) {
    return {
      title: "Integrations",
      countLabel: "0",
      items: [],
      emptyText: "No active session",
    };
  }

  const items = [];
  const seenKinds = new Set();
  const seenSignatures = new Set();
  const seenBridgeProviders = new Set();

  // 1. Permission mode & detail from Gentle Shell desktop-feed/v1
  const perm = snapshot?.permission;
  if (perm && typeof perm === "object") {
    const badge = normalizePermissionMode(perm.mode);
    const detail = typeof perm.detail === "string" && perm.detail.trim()
      ? perm.detail.trim()
      : badge
        ? `mode: ${perm.mode}`
        : null;
    if (badge || detail) {
      items.push({
        id: "permission",
        kind: "permission",
        label: "permissions",
        badge,
        detail: detail || "",
        tone: permissionTone(perm.mode),
      });
      seenKinds.add("permission");
    }
  }

  // 2. Live Pi extension statuses (works across every home & provider: WORK account, Engram, FFF, custom extensions)
  for (const rawEntry of statusList) {
    const parsed = parseExtensionStatusEntry(rawEntry);
    if (!parsed) continue;
    const sig = `${parsed.kind}|${parsed.label.toLowerCase()}|${parsed.detail.toLowerCase()}`;
    if (seenSignatures.has(sig)) continue;
    if (parsed.kind === "engram" && seenKinds.has("engram")) continue;
    seenSignatures.add(sig);
    seenKinds.add(parsed.kind);
    if (parsed.providerId) seenBridgeProviders.add(parsed.providerId);
    items.push(parsed);
  }

  // 3. Companion integrations (account/bridge, Engram, etc.) — deduplicating against live Pi statuses and never duplicating MCP counts
  const rawList = [
    ...(Array.isArray(companion?.integrations) ? companion.integrations : []),
    ...nativeIntegrations,
  ];
  const usagePlan = typeof snapshot?.usage?.plan === "string" && snapshot.usage.plan.trim()
    ? snapshot.usage.plan.trim()
    : null;

  for (const entry of rawList) {
    if (!entry || typeof entry !== "object") continue;
    const label = typeof entry.label === "string" ? entry.label.trim() : "";
    let detail = typeof entry.detail === "string" ? entry.detail.trim() : "";
    const kind = typeof entry.kind === "string" ? entry.kind.trim().toLowerCase() : "other";
    if (!label && !detail) continue;
    if (kind === "mcp" || DUPLICATE_MCP_PATTERN.test(label) || DUPLICATE_MCP_PATTERN.test(detail)) {
      continue;
    }
    if (kind === "engram" && seenKinds.has("engram")) {
      continue;
    }

    const state = typeof entry.state === "string" ? entry.state.trim().toLowerCase() : "ready";
    // Enrich generic provider placeholder with live usage plan (e.g. "Google AI Ultra") when ready
    if (state !== "degraded" && state !== "blocked" && state !== "error" && kind === "account" && usagePlan && (!detail || detail === "agy-cli" || detail === "Antigravity CLI")) {
      detail = usagePlan;
    }

    const sig = `${kind}|${(label || kind).toLowerCase()}|${detail.toLowerCase()}`;
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);

    const entryId = typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : `int-${items.length}`;
    const tone = (state === "blocked" || state === "error")
      ? "blocked"
      : (state === "degraded" || state === "unauthenticated")
        ? "working"
        : state === "disabled"
          ? "muted"
          : "done";
    const knownBridge = inferBridgeIdentity({ id: entryId, label, providerId: entry.providerId });
    const quickAction = resolveBridgeQuickAction({
      id: entryId,
      label: label || kind,
      detail,
      kind,
      tone,
      state,
      providerId: entry.providerId,
      authType: entry.authType,
    });

    items.push({
      id: entryId,
      kind,
      label: label || kind,
      badge: null,
      detail,
      state,
      tone,
      ...(knownBridge ? { providerId: knownBridge.providerId } : {}),
      quickAction,
    });
    seenKinds.add(kind);
    if (knownBridge) seenBridgeProviders.add(knownBridge.providerId);
  }

  // 4. Probed CLI bridges for the active agentDir (surfaces unauthenticated/blocked bridges even without a guard extension)
  for (const bridge of bridgeList) {
    if (!bridge || typeof bridge !== "object" || !bridge.id) continue;
    if (seenBridgeProviders.has(bridge.id)) continue;
    if (bridge.configured) continue;
    if (bridge.optionalAuth && !bridge.blockedReason) continue;

    const isBlocked = Boolean(bridge.blockedReason || bridge.missingBinary);
    const tone = isBlocked ? "blocked" : "working";
    const state = isBlocked ? "blocked" : "degraded";
    const canLogin = Boolean(bridge.cliBridge?.canLogin && !bridge.missingBinary);
    const quickAction = canLogin
      ? resolveBridgeQuickAction({
          id: bridge.id,
          label: bridge.name || bridge.id,
          detail: bridge.statusDetail || "",
          kind: "account",
          tone,
          state,
          providerId: bridge.id,
        })
      : null;

    items.push({
      id: bridge.id,
      kind: "account",
      label: bridge.name || bridge.id,
      badge: null,
      detail: bridge.blockedReason || bridge.statusDetail || "Sin sesión",
      state,
      tone,
      providerId: bridge.id,
      quickAction,
    });
    seenBridgeProviders.add(bridge.id);
    seenKinds.add("account");
  }

  // 5. Fallback account/provider row for non-companion sessions without an explicit account status
  if (!seenKinds.has("account") && snapshot?.model?.provider) {
    const provider = String(snapshot.model.provider).trim();
    if (provider) {
      items.push({
        id: "provider-account",
        kind: "account",
        label: provider,
        badge: null,
        detail: usagePlan || "connected",
        tone: "done",
      });
    }
  }

  return {
    title: "Integrations",
    countLabel: String(items.length),
    items,
    emptyText: items.length === 0 ? "No active integrations" : null,
  };
}
