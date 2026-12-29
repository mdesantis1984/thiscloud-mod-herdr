import { resolveAgentThreadPath } from "./agent-thread.js";

const NOISE_AGENT_PREFIX = /^(?:File|Read|Edit|Write|Delete|Search|Grep|Find|List|MCP\s+Tool)\s+/i;
const MCP_ECHO_PREFIX = /^MCP\s+Tool\s+/i;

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
 * Returns true only when a persisted gentle-agents task belongs to the active session.
 * Never falls back to cwd matching so brand-new sessions stay clean.
 */
export function matchesSessionHistoricalTask(task, sessionId) {
  if (!task || typeof task !== "object") return false;
  const target = typeof sessionId === "string" ? sessionId.trim() : "";
  if (!target) return false;
  const parent = typeof task.parentSessionId === "string" ? task.parentSessionId.trim() : "";
  return parent.length > 0 && parent === target;
}

/**
 * Pure view-model builder for Card 2 (`Agents`), merging Gentle Shell subagents (`desktop-feed/v1`)
 * and live native `pi-bridge-cli-agy` streaming activity (`thiscloud.bridge-feed/v1`).
 */
export function buildAgentsCardModel(snapshot, companion = null, options = {}) {
  const nowMs = typeof options.nowMs === "number" ? options.nowMs : Date.now();
  const homeDir = typeof options.homeDir === "string" ? options.homeDir : "";
  const liveStepsById = options.liveStepsById instanceof Map ? options.liveStepsById : null;
  const historicalTasks = Array.isArray(options.historicalTasks) ? options.historicalTasks : [];
  const snapshotSessionId = typeof snapshot?.identity?.sessionId === "string"
    ? snapshot.identity.sessionId.trim()
    : "";
  const rawAgents = snapshot?.agents ?? {};
  const rawItems = Array.isArray(rawAgents.items) ? rawAgents.items : [];

  const seenIds = new Set();

  const gentleAgents = rawItems.map((item, idx) => {
    const state = normalizeAgentState(item?.state);
    const id = typeof item?.id === "string" && item.id.trim() ? item.id.trim() : `agent-${idx}`;
    seenIds.add(id);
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

  const historicGentleAgents = historicalTasks
    .filter((entry) => {
      if (!entry || typeof entry.id !== "string" || seenIds.has(entry.id)) return false;
      if (snapshotSessionId && typeof entry.parentSessionId === "string" && entry.parentSessionId.trim()) {
        return entry.parentSessionId.trim() === snapshotSessionId;
      }
      return true;
    })
    .map((entry) => {
      seenIds.add(entry.id);
      const state = normalizeAgentState(entry.status);
      const displayName = (typeof entry.label === "string" && entry.label.trim())
        || (typeof entry.agent === "string" && entry.agent.trim())
        || entry.id;
      const model = shortModelName(entry.model);
      const metaParts = [
        entry.label && entry.agent ? entry.agent : null,
        model,
        entry.thinking || null,
      ].filter(Boolean);
      const durationMs = typeof entry.startedAt === "number" && typeof entry.endedAt === "number" && entry.endedAt >= entry.startedAt
        ? entry.endedAt - entry.startedAt
        : null;
      const base = {
        id: entry.id,
        source: "gentle",
        name: displayName,
        state,
        glyph: glyphForAgentState(state),
        step: entry.currentStep || (typeof entry.agent === "string" ? entry.agent : null),
        prompt: entry.prompt || null,
        metaText: metaParts.length ? metaParts.join(" · ") : null,
        spendText: durationMs !== null ? formatDurationShort(durationMs) : formatSpendText(entry.spend),
        isRunning: state === "running",
        isCompleted: state === "done",
        isFailed: state === "failed",
        isCancelled: state === "cancelled",
        canCancel: false,
        threadPath: entry.threadPath || resolveAgentThreadPath({ source: "gentle", id: entry.id }, snapshot, homeDir),
      };
      return base;
    });

  const rawBridgeSubagents = Array.isArray(companion?.subagents) ? companion.subagents : [];
  const agySubagents = rawBridgeSubagents
    .filter((item) => {
      const name = typeof item?.name === "string" ? item.name.trim() : "";
      return Boolean(name) && !NOISE_AGENT_PREFIX.test(name);
    })
    .map((item, idx) => {
      const state = normalizeAgentState(item?.state);
      const id = typeof item?.id === "string" && item.id.trim() ? item.id.trim() : `agy-sub-${idx}`;
      const name = item.name.trim();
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

  const agents = [...gentleAgents, ...agySubagents, ...historicGentleAgents];

  const compStateLower = String(companion?.state ?? "").trim().toLowerCase();
  const compIsIdle =
    compStateLower === "idle"
    || compStateLower === "done"
    || compStateLower === "completed"
    || compStateLower === "stopped"
    || compStateLower === "cancelled";
  const rawBridgeActive = !compIsIdle && Array.isArray(companion?.activity?.active)
    ? companion.activity.active
    : [];
  const rawBridgeRecent = Array.isArray(companion?.activity?.recent) ? companion.activity.recent : [];

  const bridgeActive = rawBridgeActive
    .filter((item) => !MCP_ECHO_PREFIX.test(String(item?.name ?? "")))
    .map((item, idx) => {
      const startedAtMs = typeof item?.startedAtMs === "number" ? item.startedAtMs : nowMs;
      return {
        id: typeof item?.id === "string" && item.id ? item.id : `agy-act-${idx}`,
        kind: item?.kind === "subagent" ? "subagent" : "tool",
        name: typeof item?.name === "string" && item.name.trim() ? item.name.trim() : "working",
        toolKind: typeof item?.toolKind === "string" && item.toolKind.trim() ? item.toolKind.trim() : null,
        elapsedText: formatElapsedCompact(Math.max(0, nowMs - startedAtMs)),
      };
    });

  const bridgeRecent = rawBridgeRecent
    .filter((item) => !MCP_ECHO_PREFIX.test(String(item?.name ?? "")))
    .map((item, idx) => ({
      id: typeof item?.id === "string" && item.id ? item.id : `agy-rec-${idx}`,
      kind: item?.kind === "subagent" ? "subagent" : "tool",
      name: typeof item?.name === "string" && item.name.trim() ? item.name.trim() : "tool",
      isFailed: item?.status === "failed",
      glyph: item?.status === "failed" ? "✗" : "✓",
      durationText: formatDurationShort(item?.durationMs ?? 0),
    }));

  const bridgeActiveSubagents = bridgeActive.filter((item) => item.kind === "subagent");
  const bridgeActiveTools = bridgeActive.filter((item) => item.kind !== "subagent");

  const gentleRunning = typeof rawAgents.active === "number"
    ? rawAgents.active
    : gentleAgents.filter((a) => a.isRunning).length;
  const agyRunning = agySubagents.filter((a) => a.isRunning).length;
  const runningCount = gentleRunning + agyRunning + (agyRunning === 0 ? bridgeActiveSubagents.length : 0);

  const sessionActivity = snapshot?.activity ?? {};
  const sessionIsWorking = Boolean(
    sessionActivity.working
    || sessionActivity.streaming
    || String(sessionActivity.state ?? "").trim().toLowerCase() === "working",
  );

  const statusParts = [];
  if (runningCount > 0) statusParts.push(`${runningCount} running`);
  if (bridgeActiveTools.length > 0) {
    statusParts.push(`${bridgeActiveTools.length} ${bridgeActiveTools.length === 1 ? "tool" : "tools"}`);
  }
  const statusLabel = statusParts.length
    ? statusParts.join(" · ")
    : (sessionIsWorking ? "working" : "idle");
  const bridgeProviderLabel =
    typeof companion?.provider === "string" && companion.provider.trim()
      ? companion.provider.trim()
      : "bridge";

  return {
    title: "Agents",
    hasSession: Boolean(snapshot),
    statusLabel,
    isActive: runningCount > 0 || bridgeActive.length > 0 || sessionIsWorking,
    runningCount,
    totalSpendText: formatSpendText(rawAgents.spend),
    agents,
    bridgeProviderLabel,
    bridgeActive,
    bridgeRecent,
    hasAnyContent: agents.length > 0 || bridgeActive.length > 0 || bridgeRecent.length > 0,
    emptyText: sessionIsWorking ? "pensando… · sin subagentes activos" : "none running · /gentle:agents",
  };
}
