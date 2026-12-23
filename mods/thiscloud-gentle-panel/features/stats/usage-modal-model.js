/**
 * Pure view-model builders for the full "Uso" modal (`Ver todo →`), mirroring
 * `Gentleman-Programming/gentle-shell-gpui` (`crates/app/src/features/usage/`):
 * - Tab 1: "Suscripción" — provider cards aggregated across active desktop sessions.
 * - Tab 2: "Estadísticas locales" — aggregated session totals, models, and projects.
 */

import {
  formatPlanStatusText,
  formatResetClockLabel,
  planLimitTone,
} from "./plan-limits-model.js";
import { formatCompactTokens, formatCostShort, formatFriendlyModelName } from "../composer/composer-model.js";

const PROVIDER_TITLES = {
  "agy-cli": "Agy Cli",
  "claude-bridge": "Claude Code · bridge",
  anthropic: "Claude",
  openai: "OpenAI",
  "openai-codex": "Codex",
  google: "Google",
  "google-gemini-cli": "Gemini CLI",
  "github-copilot": "GitHub Copilot",
};

export function formatUsageProviderTitle(providerId) {
  if (typeof providerId !== "string" || !providerId.trim()) return "Proveedor";
  const key = providerId.trim().toLowerCase();
  if (PROVIDER_TITLES[key]) return PROVIDER_TITLES[key];
  return providerId
    .trim()
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

export function subscriptionBarTone(percent, limitReached = false) {
  const base = planLimitTone(percent, limitReached);
  if (base === "danger" || base === "warning") return base;
  if (Number.isFinite(percent) && percent >= 50) return "accent";
  return "done";
}

function normalizeProviderCard(raw, { inUse = false, nowMs = Date.now(), refreshing = false } = {}) {
  const providerId = typeof raw?.provider === "string" && raw.provider.trim() ? raw.provider.trim() : "";
  const status = refreshing ? "pending" : (typeof raw?.status === "string" ? raw.status.toLowerCase() : "unavailable");
  const plan = typeof raw?.plan === "string" && raw.plan.trim() ? raw.plan.trim() : null;
  const fetchedAt = typeof raw?.fetchedAt === "number" && Number.isFinite(raw.fetchedAt) ? raw.fetchedAt : null;

  const rawLimits = Array.isArray(raw?.limits) ? raw.limits : [];
  const limits = rawLimits
    .filter((l) => l && typeof l.name === "string" && l.name.trim())
    .map((l) => {
      const limitReached = Boolean(l.limitReached);
      const windows = (Array.isArray(l.windows) ? l.windows : [])
        .filter((w) => w && typeof w.usedPercent === "number" && Number.isFinite(w.usedPercent))
        .map((w) => {
          const pct = Math.max(0, Math.min(100, Math.round(w.usedPercent)));
          return {
            label: typeof w.label === "string" && w.label.trim() ? w.label.trim() : "Período",
            percent: pct,
            percentLabel: `${pct}%`,
            tone: subscriptionBarTone(pct, limitReached),
            resetText: formatResetClockLabel(w.resetAt, nowMs),
          };
        });
      return {
        name: l.name.trim(),
        limitReached,
        windows,
      };
    })
    .filter((l) => l.windows.length > 0);

  let statusChip = null;
  if (status === "pending") statusChip = { label: "actualizando…", tone: "info" };
  else if (status === "stale") statusChip = { label: "desactualizado", tone: "warning" };
  else if (status === "unavailable") statusChip = { label: "no disponible", tone: "muted" };
  else if (status === "failed" || status === "error") statusChip = { label: "error", tone: "danger" };

  let emptyMessage = null;
  if (limits.length === 0) {
    if (status === "pending") emptyMessage = "Consultando ventanas de suscripción…";
    else if (status === "failed" || status === "error") emptyMessage = "No se pudo consultar el uso de este proveedor.";
    else if (status === "stale") emptyMessage = "Todavía no hay ventanas reportadas para este proveedor.";
    else emptyMessage = "No hay uso de suscripción disponible para este proveedor.";
  }

  return {
    providerId,
    title: formatUsageProviderTitle(providerId),
    inUse: Boolean(inUse),
    plan,
    status,
    statusChip,
    updatedText: status === "ok" ? formatPlanStatusText("ok", fetchedAt, nowMs) : "",
    limits,
    emptyMessage,
  };
}

/**
 * Aggregates subscription cards across the active snapshot and all live desktop sessions,
 * matching `gentle-shell-gpui`'s Subscription tab.
 */
export function buildUsageSubscriptionCards(activeSnapshot, allSnapshots = [], { nowMs = Date.now(), refreshing = false } = {}) {
  const snapshots = [];
  if (activeSnapshot) snapshots.push(activeSnapshot);
  if (Array.isArray(allSnapshots)) {
    for (const s of allSnapshots) {
      if (s && s !== activeSnapshot) snapshots.push(s);
    }
  }

  const activeProviders = new Set();
  for (const s of snapshots) {
    if (typeof s?.model?.provider === "string" && s.model.provider.trim()) {
      activeProviders.add(s.model.provider.trim().toLowerCase());
    }
  }

  const bestByProvider = new Map();
  for (const snap of snapshots) {
    const usage = snap?.usage;
    if (!usage || typeof usage !== "object") continue;
    const list = Array.isArray(usage.providers) && usage.providers.length > 0 ? usage.providers : [usage];
    for (const raw of list) {
      if (!raw || typeof raw !== "object" || typeof raw.provider !== "string" || !raw.provider.trim()) continue;
      const key = raw.provider.trim().toLowerCase();
      const prev = bestByProvider.get(key);
      const curLimits = Array.isArray(raw.limits) ? raw.limits.length : 0;
      const prevLimits = prev && Array.isArray(prev.limits) ? prev.limits.length : -1;
      const curAt = Number.isFinite(raw.fetchedAt) ? raw.fetchedAt : 0;
      const prevAt = prev && Number.isFinite(prev.fetchedAt) ? prev.fetchedAt : -1;
      if (!prev || curLimits > prevLimits || (curLimits === prevLimits && curAt > prevAt)) {
        bestByProvider.set(key, raw);
      }
    }
  }

  const activePrimaryProvider = typeof activeSnapshot?.model?.provider === "string"
    ? activeSnapshot.model.provider.trim().toLowerCase()
    : "";

  const cards = [];
  for (const [key, raw] of bestByProvider.entries()) {
    cards.push(
      normalizeProviderCard(raw, {
        inUse: activeProviders.has(key),
        nowMs,
        refreshing,
      }),
    );
  }

  // Order: active session's provider first, then cards with limits, then alphabetically.
  cards.sort((a, b) => {
    const aPrimary = a.providerId.toLowerCase() === activePrimaryProvider ? 0 : 1;
    const bPrimary = b.providerId.toLowerCase() === activePrimaryProvider ? 0 : 1;
    if (aPrimary !== bPrimary) return aPrimary - bPrimary;
    const aHas = a.limits.length > 0 ? 0 : 1;
    const bHas = b.limits.length > 0 ? 0 : 1;
    if (aHas !== bHas) return aHas - bHas;
    return a.title.localeCompare(b.title);
  });

  const countLabel = cards.length === 1 ? "1 proveedor" : `${cards.length} proveedores`;
  return {
    cards,
    countLabel,
  };
}

/**
 * Extracts local usage metrics from one Pi session `.jsonl` string.
 */
export function parseLocalSessionStats(jsonlRaw, fallbackProject = "") {
  const result = {
    timestampMs: 0,
    project: fallbackProject || "",
    messages: 0,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cost: 0,
    models: new Map(),
  };
  if (typeof jsonlRaw !== "string" || !jsonlRaw.trim()) return result;

  for (const line of jsonlRaw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object") continue;

    if (parsed.type === "session") {
      if (typeof parsed.cwd === "string" && parsed.cwd.trim()) {
        result.project = parsed.cwd.trim();
      }
      if (typeof parsed.timestamp === "string") {
        const ts = Date.parse(parsed.timestamp);
        if (Number.isFinite(ts) && ts > result.timestampMs) result.timestampMs = ts;
      }
      continue;
    }

    if (typeof parsed.timestamp === "string") {
      const ts = Date.parse(parsed.timestamp);
      if (Number.isFinite(ts) && ts > result.timestampMs) result.timestampMs = ts;
    }

    if (parsed.type === "message" && parsed.message && typeof parsed.message === "object") {
      result.messages += 1;
      const msg = parsed.message;
      const u = msg.usage;
      if (u && typeof u === "object") {
        const inp = Number.isFinite(u.input) ? Math.max(0, u.input) : 0;
        const out = Number.isFinite(u.output) ? Math.max(0, u.output) : 0;
        const cr = Number.isFinite(u.cacheRead) ? Math.max(0, u.cacheRead) : 0;
        const cw = Number.isFinite(u.cacheWrite) ? Math.max(0, u.cacheWrite) : 0;
        const cost = Number.isFinite(u.cost?.total)
          ? Math.max(0, u.cost.total)
          : Number.isFinite(u.cost)
            ? Math.max(0, u.cost)
            : 0;
        result.input += inp;
        result.output += out;
        result.cacheRead += cr;
        result.cacheWrite += cw;
        result.cost += cost;

        const modelKey = typeof msg.model === "string" && msg.model.trim()
          ? msg.model.trim()
          : (typeof msg.provider === "string" && msg.provider.trim() ? msg.provider.trim() : "");
        if (modelKey) {
          const cur = result.models.get(modelKey) ?? { tokens: 0, cost: 0, messages: 0 };
          cur.tokens += inp + out + cr + cw;
          cur.cost += cost;
          cur.messages += 1;
          result.models.set(modelKey, cur);
        }
      }
    }
  }
  return result;
}

/**
 * Aggregates parsed session stats for the selected range (`all` | `30d` | `7d`).
 */
export function buildLocalStatsSummary(sessionRecords, range = "all", nowMs = Date.now()) {
  const cutoffMs = range === "7d"
    ? nowMs - 7 * 86_400_000
    : range === "30d"
      ? nowMs - 30 * 86_400_000
      : 0;

  let sessions = 0;
  let messages = 0;
  let input = 0;
  let output = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let cost = 0;
  const modelMap = new Map();
  const projectMap = new Map();

  for (const rec of Array.isArray(sessionRecords) ? sessionRecords : []) {
    if (!rec) continue;
    if (cutoffMs > 0 && rec.timestampMs > 0 && rec.timestampMs < cutoffMs) continue;
    sessions += 1;
    messages += rec.messages || 0;
    input += rec.input || 0;
    output += rec.output || 0;
    cacheRead += rec.cacheRead || 0;
    cacheWrite += rec.cacheWrite || 0;
    cost += rec.cost || 0;

    if (rec.models instanceof Map) {
      for (const [mKey, val] of rec.models.entries()) {
        const cur = modelMap.get(mKey) ?? { id: mKey, label: formatFriendlyModelName(mKey), tokens: 0, cost: 0, messages: 0 };
        cur.tokens += val.tokens || 0;
        cur.cost += val.cost || 0;
        cur.messages += val.messages || 0;
        modelMap.set(mKey, cur);
      }
    }

    const projPath = typeof rec.project === "string" && rec.project.trim() ? rec.project.trim() : "Sin proyecto";
    const projParts = projPath.replace(/\/+$/, "").split("/").filter(Boolean);
    const projLabel = projParts.length ? projParts[projParts.length - 1] : projPath;
    const pCur = projectMap.get(projPath) ?? { path: projPath, label: projLabel, sessions: 0, tokens: 0, cost: 0 };
    pCur.sessions += 1;
    pCur.tokens += (rec.input || 0) + (rec.output || 0) + (rec.cacheRead || 0) + (rec.cacheWrite || 0);
    pCur.cost += rec.cost || 0;
    projectMap.set(projPath, pCur);
  }

  const totalTokens = input + output + cacheRead + cacheWrite;
  const models = [...modelMap.values()]
    .sort((a, b) => b.tokens - a.tokens || b.cost - a.cost)
    .slice(0, 8)
    .map((m) => ({
      ...m,
      tokensLabel: formatCompactTokens(m.tokens),
      costLabel: formatCostShort(m.cost),
      share: totalTokens > 0 ? Math.min(100, Math.round((m.tokens / totalTokens) * 100)) : 0,
    }));

  const projects = [...projectMap.values()]
    .sort((a, b) => b.tokens - a.tokens || b.sessions - a.sessions)
    .slice(0, 8)
    .map((p) => ({
      ...p,
      tokensLabel: formatCompactTokens(p.tokens),
      costLabel: formatCostShort(p.cost),
    }));

  return {
    sessions,
    messages,
    totalTokens,
    totalTokensLabel: formatCompactTokens(totalTokens),
    inputLabel: formatCompactTokens(input),
    outputLabel: formatCompactTokens(output),
    cacheReadLabel: formatCompactTokens(cacheRead),
    cacheWriteLabel: formatCompactTokens(cacheWrite),
    cost,
    costLabel: formatCostShort(cost),
    models,
    projects,
    filesLabel: sessions === 1 ? "1 archivo de sesión" : `${sessions} archivos de sesión`,
  };
}
