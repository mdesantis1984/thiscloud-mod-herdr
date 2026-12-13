import { resolveAgentThreadPath } from "./agent-thread.js";

function normalizeAgentState(raw) {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "idle";
  if (s === "running" || s === "working" || s === "active" || s === "pending" || s === "starting") return "running";
  if (s === "done" || s === "completed" || s === "ok") return "done";
  if (s === "failed" || s === "error") return "failed";
  if (s === "cancelled" || s === "canceled" || s === "aborted") return "cancelled";
  return "idle";
}

function glyphForAgentState(state) {
  if (state === "running") return "◐";
  if (state === "done") return "✓";
  if (state === "failed") return "✗";
  if (state === "cancelled") return "×";
  return "○";
}

export function formatCompactTokens(tokens) {
  if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens <= 0) return null;
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(Math.round(tokens));
}

export function formatCompactCost(cost) {
  if (typeof cost !== "number" || !Number.isFinite(cost) || cost < 0) return null;
  return `$${cost.toFixed(2)}`;
}

export function formatElapsedCompact(elapsedMs) {
  const safe = Math.max(0, Math.floor(elapsedMs / 1000));
  if (safe < 1) return "<1s";
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

export function formatDurationShort(durationMs) {
  const safe = Math.max(0, Number.isFinite(durationMs) ? durationMs : 0);
  if (safe < 10_000) {
    const tenths = Math.max(0.1, Math.round(safe / 100) / 10);
    return `${tenths.toFixed(1)}s`;
  }
  return formatElapsedCompact(safe);
}

function formatSpendText(spend) {
  if (!spend || typeof spend !== "object") return null;
  const parts = [];
  const tok = formatCompactTokens(spend.tokens);
  if (tok) parts.push(tok);
  const cost = formatCompactCost(spend.cost);
  if (cost) parts.push(cost);
  return parts.length ? parts.join(" · ") : null;
}

function shortModelName(model) {
  if (typeof model !== "string" || !model.trim()) return null;
  const clean = model.trim();
  const slash = clean.lastIndexOf("/");
  return slash >= 0 ? clean.slice(slash + 1) : clean;
}

/**
 * Pure view-model builder for Card 2 (`Agents`), merging Gentle Shell subagents (`desktop-feed/v1`)
 * and live native `pi-bridge-cli-agy` streaming activity (`thiscloud.bridge-feed/v1`).
 */
export function buildAgentsCardModel(snapshot, companion = null, options = {}) {
  const nowMs = typeof options.nowMs === "number" ? options.nowMs : Date.now();
  const homeDir = typeof options.homeDir === "string" ? options.homeDir : "";
  const liveStepsById = options.liveStepsById instanceof Map ? options.liveStepsById : null;
  const rawAgents = snapshot?.agents ?? {};
  const rawItems = Array.isArray(rawAgents.items) ? rawAgents.items : [];

  const gentleAgents = rawItems.map((item, idx) => {
    const state = normalizeAgentState(item?.state);
    const id = typeof item?.id === "string" && item.id.trim() ? item.id.trim() : `agent-${idx}`;
    const name = typeof item?.name === "string" && item.name.trim() ? item.name.trim() : id;
    const live = liveStepsById?.get(id) ?? null;
    const rawStep = typeof item?.step === "string" && item.step.trim() ? item.step.trim() : null;
    const step = live?.currentStep || rawStep;
    const model = shortModelName(item?.model);
    const thinking = typeof item?.thinking === "string" && item.thinking.trim() ? item.thinking.trim() : null;
    const metaParts = [model, thinking].filter(Boolean);
    const base = {
      id,
      source: "gentle",
      name,
      state,
      glyph: glyphForAgentState(state),
      step,
      prompt: live?.prompt ?? null,
      metaText: metaParts.length ? metaParts.join(" · ") : null,
      spendText: formatSpendText(item?.spend),
      isRunning: state === "running",
      isCompleted: state === "done",
      isFailed: state === "failed",
      isCancelled: state === "cancelled",
      canCancel: state === "running" && Boolean(snapshot?.identity?.sessionId && snapshot?.identity?.agentDir),
    };
    return { ...base, threadPath: resolveAgentThreadPath(base, snapshot, homeDir) };
  });

  const rawBridgeSubagents = Array.isArray(companion?.subagents) ? companion.subagents : [];
  const agySubagents = rawBridgeSubagents.map((item, idx) => {
    const state = normalizeAgentState(item?.state);
    const id = typeof item?.id === "string" && item.id.trim() ? item.id.trim() : `agy-sub-${idx}`;
    const name = typeof item?.name === "string" && item.name.trim() ? item.name.trim() : "Subagent";
    const typeName = typeof item?.typeName === "string" && item.typeName.trim() ? item.typeName.trim() : null;
    const prompt = typeof item?.prompt === "string" && item.prompt.trim() ? item.prompt.trim() : null;
    const conversationId = typeof item?.conversationId === "string" && item.conversationId.trim() ? item.conversationId.trim() : null;
    const transcriptPath = typeof item?.transcriptPath === "string" && item.transcriptPath.trim() ? item.transcriptPath.trim() : null;
    const startedAtMs = typeof item?.startedAtMs === "number" ? item.startedAtMs : nowMs;
    const live = liveStepsById?.get(id) ?? null;
    const spendText = state === "running"
      ? formatElapsedCompact(Math.max(0, nowMs - startedAtMs))
      : typeof item?.durationMs === "number"
        ? formatDurationShort(item.durationMs)
        : null;

    const base = {
      id,
      source: "agy",
      name,
      typeName,
      prompt,
      conversationId,
      transcriptPath,
      state,
      glyph: glyphForAgentState(state),
      step: live?.currentStep || prompt || (state === "running" ? "iniciando en agy…" : null),
      metaText: typeName ? `agy · ${typeName}` : "agy",
      spendText,
      isRunning: state === "running",
      isCompleted: state === "done",
      isFailed: state === "failed",
      isCancelled: state === "cancelled",
      canCancel: false,
    };
    return { ...base, threadPath: resolveAgentThreadPath(base, snapshot, homeDir) };
  });

  const agents = [...gentleAgents, ...agySubagents];

  const rawBridgeActive = Array.isArray(companion?.activity?.active) ? companion.activity.active : [];
  const rawBridgeRecent = Array.isArray(companion?.activity?.recent) ? companion.activity.recent : [];

  const bridgeActive = rawBridgeActive.map((item, idx) => {
    const startedAtMs = typeof item?.startedAtMs === "number" ? item.startedAtMs : nowMs;
    return {
      id: typeof item?.id === "string" && item.id ? item.id : `agy-act-${idx}`,
      kind: item?.kind === "subagent" ? "subagent" : "tool",
      name: typeof item?.name === "string" && item.name.trim() ? item.name.trim() : "working",
      toolKind: typeof item?.toolKind === "string" && item.toolKind.trim() ? item.toolKind.trim() : null,
      elapsedText: formatElapsedCompact(Math.max(0, nowMs - startedAtMs)),
    };
  });

  const bridgeRecent = rawBridgeRecent.map((item, idx) => ({
    id: typeof item?.id === "string" && item.id ? item.id : `agy-rec-${idx}`,
    kind: item?.kind === "subagent" ? "subagent" : "tool",
    name: typeof item?.name === "string" && item.name.trim() ? item.name.trim() : "tool",
    isFailed: item?.status === "failed",
    glyph: item?.status === "failed" ? "✗" : "✓",
    durationText: formatDurationShort(item?.durationMs ?? 0),
  }));

  const gentleRunning = typeof rawAgents.active === "number"
    ? rawAgents.active
    : gentleAgents.filter((a) => a.isRunning).length;
  const agyRunning = agySubagents.filter((a) => a.isRunning).length;
  const runningCount = gentleRunning + agyRunning;

  const statusParts = [];
  if (runningCount > 0) statusParts.push(`${runningCount} running`);
  if (bridgeActive.length > 0) statusParts.push(`${bridgeActive.length} agy`);
  const statusLabel = statusParts.length ? statusParts.join(" · ") : "idle";

  return {
    title: "Agents",
    hasSession: Boolean(snapshot),
    statusLabel,
    isActive: runningCount > 0 || bridgeActive.length > 0,
    runningCount,
    totalSpendText: formatSpendText(rawAgents.spend),
    agents,
    bridgeActive,
    bridgeRecent,
    hasAnyContent: agents.length > 0 || bridgeActive.length > 0 || bridgeRecent.length > 0,
    emptyText: "none running · /gentle:agents",
  };
}
