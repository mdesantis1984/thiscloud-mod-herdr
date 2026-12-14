/**
 * Pure view-model builder for the composer's "Límites de uso del plan" chip & popover,
 * mirroring `Gentleman-Programming/gentle-shell-gpui` (`crates/app/src/features/session/view/plan_limits.rs`).
 */

export const PLAN_LIMIT_WARN_THRESHOLD = 80;
export const PLAN_LIMIT_DANGER_THRESHOLD = 95;

export function planLimitTone(percent, limitReached = false) {
  const pct = Number.isFinite(percent) ? percent : 0;
  if (limitReached || pct >= PLAN_LIMIT_DANGER_THRESHOLD) return "danger";
  if (pct >= PLAN_LIMIT_WARN_THRESHOLD) return "warning";
  return "ok";
}

export function formatWindowDisplayLabel(rawLabel) {
  if (typeof rawLabel !== "string" || !rawLabel.trim()) return "Límite";
  const clean = rawLabel.trim();
  const lower = clean.toLowerCase();
  if (lower === "5h" || lower === "5-hour" || lower === "5 hours") return "5-hour limit";
  if (lower === "weekly" || lower === "7d" || lower === "week") return "Weekly · all models";
  return clean;
}

export function formatResetClockLabel(resetAtMs, nowMs = Date.now()) {
  if (!Number.isFinite(resetAtMs) || resetAtMs <= 0) return "";
  const diffMs = resetAtMs - nowMs;
  if (diffMs <= 0) return "reinicia pronto";
  const totalMin = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return hours > 0 ? `reinicia en ${days}d ${hours}h` : `reinicia en ${days}d`;
  if (hours > 0) return mins > 0 ? `reinicia en ${hours}h ${mins}m` : `reinicia en ${hours}h`;
  return `reinicia en ${Math.max(1, mins)}m`;
}

export function formatPlanStatusText(status, fetchedAtMs = null, nowMs = Date.now()) {
  const s = typeof status === "string" ? status.toLowerCase() : "";
  if (s === "pending" || s === "updating") return "actualizando…";
  if (s === "stale") return "desactualizado";
  if (s === "failed" || s === "error") return "no se pudo actualizar";
  if (s === "unavailable") return "no disponible";
  if (s === "ok") {
    if (Number.isFinite(fetchedAtMs) && fetchedAtMs > 0) {
      const diffSec = Math.max(0, Math.floor((nowMs - fetchedAtMs) / 1000));
      if (diffSec < 60) return "actualizado ahora";
      const mins = Math.floor(diffSec / 60);
      if (mins < 60) return `actualizado hace ${mins} min`;
      const hours = Math.floor(mins / 60);
      return `actualizado hace ${hours} h`;
    }
    return "actualizado";
  }
  return "";
}

function extractSortedWindows(limits, nowMs) {
  if (!Array.isArray(limits)) return [];
  const validGroups = limits.filter((g) => g && Array.isArray(g.windows) && g.windows.length > 0);
  const hasMultipleGroups = validGroups.length > 1;
  const rows = [];
  let order = 0;

  for (const group of validGroups) {
    const groupName = typeof group.name === "string" && group.name.trim() ? group.name.trim() : "";
    const groupReached = Boolean(group.limitReached);
    for (const win of group.windows) {
      if (!win || typeof win.usedPercent !== "number" || !Number.isFinite(win.usedPercent)) continue;
      const percent = Math.max(0, Math.min(100, Math.round(win.usedPercent)));
      const windowSeconds =
        typeof win.windowSeconds === "number" && Number.isFinite(win.windowSeconds) && win.windowSeconds > 0
          ? win.windowSeconds
          : Number.MAX_SAFE_INTEGER;
      rows.push({
        label: formatWindowDisplayLabel(win.label),
        groupName: hasMultipleGroups ? groupName : "",
        resetText: formatResetClockLabel(win.resetAt, nowMs),
        percent,
        percentLabel: `${percent}%`,
        tone: planLimitTone(percent, groupReached),
        windowSeconds,
        order: order++,
      });
    }
  }

  // Shortest window first (5h before Weekly), preserving group order on ties.
  rows.sort((a, b) => a.windowSeconds - b.windowSeconds || a.order - b.order);
  return rows;
}

function normalizeProviderEntry(raw, nowMs) {
  if (!raw || typeof raw !== "object") return null;
  const rows = extractSortedWindows(raw.limits, nowMs);
  if (rows.length === 0) return null;
  const mostUsed = rows.reduce((best, cur) => (cur.percent > best.percent ? cur : best), rows[0]);
  const providerId = typeof raw.provider === "string" && raw.provider.trim() ? raw.provider.trim() : "";
  const plan = typeof raw.plan === "string" && raw.plan.trim() ? raw.plan.trim() : null;
  const status = typeof raw.status === "string" ? raw.status.toLowerCase() : "unknown";
  const fetchedAt = typeof raw.fetchedAt === "number" && Number.isFinite(raw.fetchedAt) ? raw.fetchedAt : null;

  return {
    providerId,
    plan,
    title: plan ? (providerId ? `${providerId} · ${plan}` : plan) : (providerId || "Plan"),
    status,
    isStale: status === "stale",
    statusText: formatPlanStatusText(status, fetchedAt, nowMs),
    mostUsed,
    rows,
  };
}

/**
 * Builds the view-model for the composer's Plan Limits trigger pill and popover card.
 */
export function buildPlanLimitsPopoverModel(snapshot, { nowMs = Date.now(), refreshing = false } = {}) {
  const usage = snapshot?.usage ?? null;
  if (!usage || typeof usage !== "object") {
    return {
      hasData: false,
      percent: null,
      percentLabel: "",
      triggerLabel: "",
      moreProviders: 0,
      tone: "ok",
      title: "Límites de uso del plan",
      providerId: null,
      isStale: false,
      statusText: "",
      rows: [],
      providers: [],
      tooltip: "Límites de uso del plan sin datos",
    };
  }

  const rawProviders = Array.isArray(usage.providers) && usage.providers.length > 0
    ? usage.providers
    : [usage];

  // Deduplicate identical provider entries if snapshot carries both top-level and providers[].
  const entries = [];
  const seenKeys = new Set();
  for (const p of rawProviders) {
    const normalized = normalizeProviderEntry(p, nowMs);
    if (!normalized) continue;
    const key = `${normalized.providerId}|${normalized.plan ?? ""}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    entries.push(normalized);
  }

  if (entries.length === 0) {
    return {
      hasData: false,
      percent: null,
      percentLabel: "",
      triggerLabel: "",
      moreProviders: 0,
      tone: "ok",
      title: usage.plan ? `Límites de uso del plan · ${usage.plan}` : "Límites de uso del plan",
      providerId: typeof usage.provider === "string" ? usage.provider : null,
      isStale: usage.status === "stale",
      statusText: refreshing ? "actualizando…" : formatPlanStatusText(usage.status, usage.fetchedAt, nowMs),
      rows: [],
      providers: [],
      tooltip: "Límites de uso del plan sin ventanas reportadas",
    };
  }

  // Single provider: show every window sorted shortest-first (matching `plan_limits.rs`).
  if (entries.length === 1) {
    const only = entries[0];
    const percent = only.mostUsed.percent;
    const title = only.plan
      ? `Límites de uso del plan · ${only.plan}`
      : "Límites de uso del plan";
    const statusText = refreshing ? "actualizando…" : only.statusText;
    const tooltip = `${title} · ${only.rows
      .slice(0, 4)
      .map((r) => `${r.label}${r.groupName ? ` (${r.groupName})` : ""}: ${r.percentLabel}`)
      .join(" · ")}`;

    return {
      hasData: true,
      percent,
      percentLabel: `${percent}%`,
      triggerLabel: `${percent}%`,
      moreProviders: 0,
      tone: planLimitTone(percent),
      title,
      providerId: only.providerId || null,
      isStale: only.isStale,
      statusText,
      rows: only.rows,
      providers: [],
      tooltip,
    };
  }

  // Multiple providers: order most pressing first, show each provider's most-used window.
  entries.sort((a, b) => b.mostUsed.percent - a.mostUsed.percent);
  const first = entries[0];
  const more = entries.length - 1;
  const percent = first.mostUsed.percent;
  const title = `Límites de uso del plan · ${entries.length} proveedores`;

  return {
    hasData: true,
    percent,
    percentLabel: `${percent}%`,
    triggerLabel: `${percent}% +${more}`,
    moreProviders: more,
    tone: planLimitTone(percent),
    title,
    providerId: first.providerId || null,
    isStale: entries.some((e) => e.isStale),
    statusText: refreshing ? "actualizando…" : "",
    rows: [],
    providers: entries.map((e) => ({
      title: e.title,
      statusText: refreshing ? "actualizando…" : e.statusText,
      row: e.mostUsed,
    })),
    tooltip: `${title} · ${entries.map((e) => `${e.title}: ${e.mostUsed.percentLabel}`).join(" · ")}`,
  };
}
