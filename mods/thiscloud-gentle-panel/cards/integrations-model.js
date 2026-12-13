const DUPLICATE_MCP_PATTERN = /\b\d+\s+mcp\s+namespaces?\b|^mcp$/i;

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

/**
 * Pure view-model builder for Card 5 (`Integrations`):
 * merges Gentle Shell `desktop-feed/v1` `permission` with `thiscloud.bridge-feed/v1` `integrations[]`
 * while strictly excluding MCP namespace summaries (which belong exclusively to Card 6 `MCP Servers`).
 */
export function buildIntegrationsCardModel(snapshot, companion) {
  if (!snapshot && !companion) {
    return {
      title: "Integrations",
      countLabel: "0",
      items: [],
      emptyText: "No active session",
    };
  }

  const items = [];
  const seenKinds = new Set();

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

  // 2. Companion integrations (account/bridge, Engram, etc.) — never duplicating MCP counts
  const rawList = Array.isArray(companion?.integrations) ? companion.integrations : [];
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

    // Enrich generic provider placeholder with live usage plan (e.g. "Google AI Ultra") when available
    if (kind === "account" && usagePlan && (!detail || detail === "agy-cli" || detail === "Antigravity CLI")) {
      detail = usagePlan;
    }

    const state = typeof entry.state === "string" ? entry.state.trim().toLowerCase() : "ready";
    const tone = state === "degraded" ? "working" : state === "disabled" ? "muted" : "done";

    items.push({
      id: typeof entry.id === "string" && entry.id.trim() ? entry.id.trim() : `int-${items.length}`,
      kind,
      label: label || kind,
      badge: null,
      detail,
      tone,
    });
    seenKinds.add(kind);
  }

  // 3. Fallback account/provider row for non-companion sessions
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
