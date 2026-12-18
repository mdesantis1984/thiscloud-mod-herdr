function formatTokens(n) {
  if (!Number.isFinite(n) || n < 0) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1_000)}k`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

function formatCost(cost) {
  const num = Number.isFinite(cost) && cost >= 0 ? cost : 0;
  return `$${num.toFixed(3)}`;
}

function formatDurationCompact(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "0s";
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}h${String(mins).padStart(2, "0")}m` : `${hours}h`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins}m${String(secs).padStart(2, "0")}s` : `${mins}m`;
  }
  return `${secs}s`;
}

function formatResetCountdown(resetAtMs, nowMs) {
  if (!Number.isFinite(resetAtMs) || resetAtMs <= 0) return null;
  const diffMs = resetAtMs - nowMs;
  if (diffMs <= 0) return "resets soon";
  const totalMin = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return hours > 0 ? `resets ${days}d ${hours}h` : `resets ${days}d`;
  if (hours > 0) return mins > 0 ? `resets ${hours}h ${mins}m` : `resets ${hours}h`;
  return `resets ${Math.max(1, mins)}m`;
}

function percentTone(pct, limitReached = false) {
  if (limitReached || pct >= 85) return "blocked";
  if (pct >= 60) return "working";
  return "done";
}

function normalizeUsageBlock(usage, nowMs) {
  if (!usage || typeof usage !== "object") return null;
  const rawLimits = Array.isArray(usage.limits) ? usage.limits : [];
  const limits = rawLimits
    .filter((l) => l && typeof l.name === "string" && l.name.trim())
    .map((l) => {
      const windows = (Array.isArray(l.windows) ? l.windows : [])
        .filter((w) => w && typeof w.label === "string")
        .map((w) => {
          const pct = Number.isFinite(w.usedPercent)
            ? Math.min(100, Math.max(0, Math.round(w.usedPercent)))
            : 0;
          return {
            label: w.label.trim(),
            usedPercent: pct,
            tone: percentTone(pct, Boolean(l.limitReached)),
            resetText: formatResetCountdown(w.resetAt, nowMs),
          };
        });
      return {
        name: l.name.trim(),
        limitReached: Boolean(l.limitReached),
        windows,
      };
    });

  return {
    provider: typeof usage.provider === "string" ? usage.provider : null,
    plan: typeof usage.plan === "string" && usage.plan.trim() ? usage.plan.trim() : null,
    status: typeof usage.status === "string" ? usage.status : "unknown",
    note: typeof usage.note === "string" && usage.note.trim() ? usage.note.trim() : null,
    limits,
  };
}

/**
 * Pure view-model builder for Card 4 (`Stats` + `agy-cli` quota), fed by Gentle Shell `desktop-feed/v1`.
 */
export function buildStatsCardModel(snapshot, opts = {}) {
  const nowMs = Number.isFinite(opts?.nowMs) ? opts.nowMs : Date.now();

  if (!snapshot) {
    return {
      title: "Stats",
      costHeader: "$0.000",
      hasStats: false,
      profileName: null,
      effort: null,
      spentText: "$0.000",
      turnsDurationText: null,
      tokensText: null,
      cacheText: null,
      cacheTone: "muted",
      toolsText: null,
      toolErrorsText: null,
      context: null,
      models: [],
      usage: null,
      emptyText: "No active session",
    };
  }

  const stats = snapshot.stats && typeof snapshot.stats === "object" ? snapshot.stats : null;
  const totalCost = Number.isFinite(stats?.cost)
    ? stats.cost
    : Number.isFinite(snapshot.cost?.total)
      ? snapshot.cost.total
      : 0;
  const costHeader = formatCost(totalCost);

  const profileName = typeof snapshot.model?.profile?.name === "string" && snapshot.model.profile.name.trim()
    ? snapshot.model.profile.name.trim()
    : null;
  const effort = typeof snapshot.model?.effort === "string" && snapshot.model.effort.trim()
    ? snapshot.model.effort.trim()
    : null;

  const turns = Number.isFinite(stats?.turns) ? stats.turns : 0;
  const durationText = Number.isFinite(stats?.durationMs) && stats.durationMs > 0
    ? formatDurationCompact(stats.durationMs)
    : null;
  const turnsLabel = turns === 1 ? "1 turn" : `${turns} turns`;
  const turnsDurationText = durationText ? `${turnsLabel} · ${durationText}` : turnsLabel;

  const inputTokens = Number.isFinite(stats?.input) ? stats.input : 0;
  const outputTokens = Number.isFinite(stats?.output) ? stats.output : 0;
  const tokensText = `in ${formatTokens(inputTokens)} · out ${formatTokens(outputTokens)}`;

  const cacheHitPct = Number.isFinite(stats?.cacheHitRate)
    ? Math.min(100, Math.max(0, Math.round(stats.cacheHitRate * 100)))
    : 0;
  const cacheRead = Number.isFinite(stats?.cacheRead) ? stats.cacheRead : 0;
  const cacheText = `${cacheHitPct}% hit · ${formatTokens(cacheRead)} read`;
  const cacheTone = cacheHitPct >= 75 ? "done" : cacheHitPct >= 40 ? "accent" : "muted";

  const toolCalls = Number.isFinite(stats?.toolCalls) ? stats.toolCalls : 0;
  const toolErrors = Number.isFinite(stats?.toolErrors) ? stats.toolErrors : 0;
  const toolsText = toolCalls === 1 ? "1 call" : `${toolCalls} calls`;
  const toolErrorsText = toolErrors > 0 ? `${toolErrors} failed` : null;

  let context = null;
  const ctxWindow = Number.isFinite(snapshot.context?.window)
    ? snapshot.context.window
    : snapshot.context?.contextWindow;
  if (snapshot.context && Number.isFinite(snapshot.context.percent) && Number.isFinite(ctxWindow) && ctxWindow > 0) {
    const pct = Math.min(100, Math.max(0, Math.round(snapshot.context.percent)));
    context = {
      percent: pct,
      tone: percentTone(pct, pct >= 85),
      label: `${pct}% · ${formatTokens(snapshot.context.tokens ?? 0)} / ${formatTokens(ctxWindow)}`,
    };
  }

  const rawModels = Array.isArray(stats?.models) ? stats.models : [];
  const models = rawModels
    .filter((m) => m && typeof m.model === "string" && m.model.trim())
    .map((m) => {
      const mTurns = Number.isFinite(m.turns) ? m.turns : 0;
      const mTurnsLabel = mTurns === 1 ? "1 turn" : `${mTurns} turns`;
      return {
        name: m.model.trim(),
        metaText: `${mTurnsLabel} · ${formatTokens(m.tokens ?? 0)} · ${formatCost(m.cost ?? 0)}`,
      };
    });

  const usage = normalizeUsageBlock(snapshot.usage, nowMs);
  const hasStats = Boolean(stats || context || usage);

  return {
    title: "Stats",
    costHeader,
    hasStats,
    profileName,
    effort,
    spentText: costHeader,
    turnsDurationText,
    tokensText,
    cacheText,
    cacheTone,
    toolsText,
    toolErrorsText,
    context,
    models,
    usage,
    emptyText: hasStats ? null : "No session stats yet",
  };
}
