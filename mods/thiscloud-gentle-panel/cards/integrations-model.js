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
    if (sepIdx > 0) {
      return {
        id: `ext:${lowerKey}`,
        kind: "account",
        label: clean.slice(0, sepIdx).trim(),
        badge: null,
        detail: clean.slice(sepIdx + 3).trim(),
        tone,
      };
    }
    return {
      id: `ext:${lowerKey}`,
      kind: "account",
      label: "Claude",
      badge: null,
      detail: clean,
      tone,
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
  if (sepIdx > 0) {
    return {
      id: `ext:${lowerKey}`,
      kind: "extension",
      label: clean.slice(0, sepIdx).trim(),
      badge: null,
      detail: clean.slice(sepIdx + 3).trim(),
      tone,
    };
  }
  return {
    id: `ext:${lowerKey}`,
    kind: "extension",
    label: key,
    badge: null,
    detail: clean,
    tone,
  };
}

/**
 * Pure view-model builder for Card 5 (`Integrations`):
 * merges Gentle Shell `desktop-feed/v1` `permission`, live Pi `extensionStatuses`
 * (`thiscloud.extension-statuses/v1`), and `thiscloud.bridge-feed/v1` `integrations[]`
 * while strictly excluding MCP namespace summaries (which belong exclusively to Card 6 `MCP Servers`).
 */
export function buildIntegrationsCardModel(snapshot, companion, extensionStatuses = null) {
  const nativeStatuses = Array.isArray(snapshot?.statuses) ? snapshot.statuses : [];
  const statusList = [
    ...(Array.isArray(extensionStatuses) ? extensionStatuses : []),
    ...nativeStatuses,
  ];
  const nativeIntegrations = Array.isArray(snapshot?.integrations) ? snapshot.integrations : [];
  if (!snapshot && !companion && statusList.length === 0) {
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
    if (state !== "degraded" && kind === "account" && usagePlan && (!detail || detail === "agy-cli" || detail === "Antigravity CLI")) {
      detail = usagePlan;
    }

    const sig = `${kind}|${(label || kind).toLowerCase()}|${detail.toLowerCase()}`;
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);

    const entryId = typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : `int-${items.length}`;
    const tone = state === "degraded" ? "working" : state === "disabled" ? "muted" : "done";
    const quickAction = entryId === "agy-account" && state === "degraded"
      ? {
          id: "agy-login",
          label: "Iniciar sesión",
          providerId: "agy-cli",
          providerName: label || "Antigravity CLI",
          authType: "cli_bridge",
        }
      : null;

    items.push({
      id: entryId,
      kind,
      label: label || kind,
      badge: null,
      detail,
      state,
      tone,
      quickAction,
    });
    seenKinds.add(kind);
  }

  // 4. Fallback account/provider row for non-companion sessions without an explicit account status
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
