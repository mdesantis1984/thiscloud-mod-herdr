/**
 * Pure view-model and persistence helpers for the Herdr Chat Composer (`#1`..`#5`)
 * and the `#1` Contexto & Sesión popover.
 */

import { buildPlanLimitsPopoverModel } from "../stats/plan-limits-model.js";

const SYNTHETIC_PROMPT_PREFIX = /^<hc>\s*\/(?:reload|compact|new)\b/i;

export const CONTEXT_POPOVER_DIMENSIONS = Object.freeze({
  width: 360,
  collapsedHeight: 292,
  expandedHeight: 540,
});

export const USAGE_POPOVER_WIDTH = 360;

export function computeUsagePopoverHeight(rowCount = 4) {
  const n = typeof rowCount === "number" && Number.isFinite(rowCount) ? Math.max(1, Math.round(rowCount)) : 1;
  return 58 + n * 28;
}

export function resolveContextPopoverHeight(expanded, viewportHeight = 1080) {
  if (!expanded) return CONTEXT_POPOVER_DIMENSIONS.collapsedHeight;
  const vh = typeof viewportHeight === "number" && Number.isFinite(viewportHeight) && viewportHeight > 0
    ? viewportHeight
    : 1080;
  const maxByViewport = Math.max(320, Math.round(vh * 0.6));
  return Math.min(CONTEXT_POPOVER_DIMENSIONS.expandedHeight, maxByViewport);
}

export function formatFriendlyModelName(rawId) {
  if (typeof rawId !== "string" || !rawId.trim()) return "Sin modelo";
  const cleaned = rawId.trim().replace(/^[^/]+\//, "");
  if (!cleaned || cleaned.toLowerCase() === "unknown") return "Sin modelo";
  // Join trailing major-minor digits like "opus-5-5" -> "opus-5.5" or "sonnet-4-6" -> "sonnet-4.6"
  const withDots = cleaned.replace(/-(\d+)-(\d+)(?=$|-)/g, " $1.$2");
  return withDots
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => {
      if (/^\d/.test(part)) return part;
      if (part.toLowerCase() === "gpt") return "GPT";
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(" ");
}

export function formatCompactTokens(value) {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return Number.isInteger(m) ? `${m}M` : `${m.toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (n >= 1_000) {
    const k = n / 1_000;
    return `${k.toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(Math.round(n));
}

export function formatCostShort(cost) {
  const n = typeof cost === "number" && Number.isFinite(cost) ? Math.max(0, cost) : 0;
  return `$ ${n.toFixed(2)}`;
}

export function formatCostDetailed(cost) {
  const n = typeof cost === "number" && Number.isFinite(cost) ? Math.max(0, cost) : 0;
  return `$${n.toFixed(4)}`;
}

export function normalizeComposerPrompt(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractMessageText(content) {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  const parts = [];
  for (const block of content) {
    if (block && block.type === "text" && typeof block.text === "string" && block.text.trim()) {
      parts.push(block.text.trim());
    }
  }
  return parts.join(" ").trim();
}

/**
 * Parses a Pi session `.jsonl` file and counts message roles plus title.
 */
export function parseSessionMessageBreakdown(jsonlRaw) {
  const result = {
    totalMessages: 0,
    userMessages: 0,
    assistantMessages: 0,
    toolResults: 0,
    sessionTitle: null,
  };
  if (typeof jsonlRaw !== "string" || !jsonlRaw.trim()) return result;

  let namedTitle = null;
  let firstUserPrompt = null;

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

    if (parsed.type === "session_info" && typeof parsed.name === "string" && parsed.name.trim()) {
      namedTitle = parsed.name.trim();
      continue;
    }

    if (parsed.type === "message" && parsed.message && typeof parsed.message === "object") {
      result.totalMessages += 1;
      const role = parsed.message.role;
      if (role === "user") {
        result.userMessages += 1;
        if (!firstUserPrompt) {
          const text = extractMessageText(parsed.message.content);
          if (text && !SYNTHETIC_PROMPT_PREFIX.test(text)) {
            firstUserPrompt = text.replace(/\s+/g, " ").slice(0, 120);
          }
        }
      } else if (role === "assistant") {
        result.assistantMessages += 1;
      } else if (role === "toolResult") {
        result.toolResults += 1;
      }
    }
  }

  result.sessionTitle = namedTitle || firstUserPrompt || null;
  return result;
}

function readUsageCounter(usage, keys) {
  for (const key of keys) {
    const val = usage?.[key];
    if (typeof val === "number" && Number.isFinite(val) && val >= 0) return val;
  }
  return 0;
}

/**
 * Extracts the last assistant turn's token usage from a Pi session `.jsonl` file,
 * matching `gentle-shell-gpui`'s `transcript.last_usage` for the `$ Uso` popover.
 */
export function parseLastAssistantUsage(jsonlRaw) {
  if (typeof jsonlRaw !== "string" || !jsonlRaw.trim()) return null;
  let last = null;
  for (const line of jsonlRaw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (parsed?.type !== "message" || parsed?.message?.role !== "assistant") continue;
    const usage = parsed.message.usage;
    if (!usage || typeof usage !== "object") continue;
    const input = readUsageCounter(usage, ["input", "inputTokens", "input_tokens"]);
    const output = readUsageCounter(usage, ["output", "outputTokens", "output_tokens"]);
    const cacheRead = readUsageCounter(usage, ["cacheRead", "cache_read", "cacheReadInputTokens", "cache_read_input_tokens"]);
    const cacheWrite = readUsageCounter(usage, ["cacheWrite", "cache_write", "cacheCreationInputTokens", "cache_creation_input_tokens"]);
    if (input + output + cacheRead + cacheWrite > 0) {
      last = { input, output, cacheRead, cacheWrite };
    }
  }
  return last;
}

/**
 * Builds the `$ Uso` cost popover model matching `gentle-shell-gpui`:
 * Entrada, Salida, Lectura de caché (from last response, falling back to session stats)
 * and Costo de la sesión (`$X.XX`).
 */
export function buildUsagePopoverModel(snapshot, { lastUsage = null } = {}) {
  const stats = snapshot?.stats ?? {};
  const cost = snapshot?.cost ?? {};
  const costNum = typeof stats.cost === "number" && Number.isFinite(stats.cost)
    ? Math.max(0, stats.cost)
    : typeof cost.total === "number" && Number.isFinite(cost.total)
      ? Math.max(0, cost.total)
      : 0;

  let usage = lastUsage && typeof lastUsage === "object" ? lastUsage : null;
  if (!usage) {
    const input = typeof stats.input === "number" && Number.isFinite(stats.input) ? Math.max(0, stats.input) : 0;
    const output = typeof stats.output === "number" && Number.isFinite(stats.output) ? Math.max(0, stats.output) : 0;
    const cacheRead = typeof stats.cacheRead === "number" && Number.isFinite(stats.cacheRead) ? Math.max(0, stats.cacheRead) : 0;
    if (input + output + cacheRead > 0) {
      usage = { input, output, cacheRead };
    }
  }

  const rows = [];
  if (usage) {
    rows.push(
      { id: "input", label: "Entrada", value: formatCompactTokens(usage.input ?? 0) },
      { id: "output", label: "Salida", value: formatCompactTokens(usage.output ?? 0) },
      { id: "cacheRead", label: "Lectura de caché", value: formatCompactTokens(usage.cacheRead ?? 0) },
    );
  }
  rows.push({
    id: "cost",
    label: "Costo de la sesión",
    value: `$${costNum.toFixed(2)}`,
  });

  return {
    title: "Uso",
    rows,
  };
}

export function readAutoCompactEnabled(settingsRaw) {
  if (typeof settingsRaw !== "string" || !settingsRaw.trim()) return true;
  try {
    const parsed = JSON.parse(settingsRaw);
    if (!parsed || typeof parsed !== "object") return true;
    if (parsed.compaction && typeof parsed.compaction === "object" && typeof parsed.compaction.enabled === "boolean") {
      return parsed.compaction.enabled;
    }
    return true;
  } catch {
    return true;
  }
}

export function toggleAutoCompactInSettings(settingsRaw, enabled) {
  let base = {};
  if (typeof settingsRaw === "string" && settingsRaw.trim()) {
    try {
      const parsed = JSON.parse(settingsRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        base = parsed;
      }
    } catch {
      base = {};
    }
  }
  const existingCompaction =
    base.compaction && typeof base.compaction === "object" && !Array.isArray(base.compaction)
      ? base.compaction
      : {};
  const next = {
    ...base,
    compaction: {
      ...existingCompaction,
      enabled: Boolean(enabled),
    },
  };
  return `${JSON.stringify(next, null, 2)}\n`;
}

/**
 * Builds the complete view-model for the Herdr Chat Composer bar and `#1` Contexto popover.
 */
export function buildComposerModel(snapshot, options = {}) {
  const ctx = snapshot?.context ?? {};
  const stats = snapshot?.stats ?? {};
  const cost = snapshot?.cost ?? {};
  const model = snapshot?.model ?? {};
  const identity = snapshot?.identity ?? {};
  const project = snapshot?.project ?? {};
  const permission = snapshot?.permission ?? {};
  const changes = snapshot?.changes ?? {};
  const review = snapshot?.review ?? null;
  const breakdown = options.messageBreakdown ?? null;

  const rawPercent = typeof ctx.percent === "number" && Number.isFinite(ctx.percent)
    ? Math.max(0, Math.min(100, ctx.percent))
    : 0;
  const percentRounded = Math.round(rawPercent);
  const usedTokens = typeof ctx.tokens === "number" && Number.isFinite(ctx.tokens) ? Math.max(0, ctx.tokens) : 0;
  const rawWindow = typeof ctx.window === "number" && Number.isFinite(ctx.window) ? ctx.window : ctx.contextWindow;
  const windowTokens = typeof rawWindow === "number" && Number.isFinite(rawWindow) ? Math.max(0, rawWindow) : 0;
  const tone = rawPercent >= 90 ? "danger" : rawPercent >= 70 ? "warning" : "ok";
  const advice = rawPercent >= 90
    ? "La ventana de contexto está casi llena. Compacta ahora para evitar perder contexto. Agrega qué conservar con /compact <instructions>."
    : rawPercent >= 70
      ? "La ventana de contexto se está llenando. Compactar resume la conversación para liberar contexto. Agrega qué conservar con /compact <instructions>."
      : "Compactar resume la conversación para liberar contexto. Agrega qué conservar con /compact <instructions>.";

  const inputTokens = typeof stats.input === "number" && Number.isFinite(stats.input) ? Math.max(0, stats.input) : 0;
  const outputTokens = typeof stats.output === "number" && Number.isFinite(stats.output) ? Math.max(0, stats.output) : 0;
  const cacheReadTokens = typeof stats.cacheRead === "number" && Number.isFinite(stats.cacheRead) ? Math.max(0, stats.cacheRead) : 0;
  const cacheWriteTokens = typeof stats.cacheWrite === "number" && Number.isFinite(stats.cacheWrite) ? Math.max(0, stats.cacheWrite) : 0;
  const totalTokens = inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens;

  const costNum = typeof stats.cost === "number" && Number.isFinite(stats.cost)
    ? stats.cost
    : typeof cost.total === "number" && Number.isFinite(cost.total)
      ? cost.total
      : 0;

  const toolCalls = typeof stats.toolCalls === "number" && Number.isFinite(stats.toolCalls) ? Math.max(0, stats.toolCalls) : 0;
  const turns = typeof stats.turns === "number" && Number.isFinite(stats.turns) ? Math.max(0, stats.turns) : 0;
  const totalMessages = breakdown ? breakdown.totalMessages : turns + toolCalls;

  const rawModelId = typeof model.id === "string" ? model.id.trim() : "";
  const rawProvider = typeof model.provider === "string" ? model.provider.trim() : "";
  const isSentinelUnknown = rawModelId.toLowerCase() === "unknown" || rawProvider.toLowerCase() === "unknown";
  const modelId = isSentinelUnknown ? "" : rawModelId;
  const provider = isSentinelUnknown ? "" : rawProvider;
  const modelLabel = formatFriendlyModelName(modelId);
  const effortLabel = typeof model.effort === "string" && model.effort.trim() ? model.effort.trim() : "default";

  const permMode = typeof permission.mode === "string" ? permission.mode.toLowerCase() : "normal";
  const isSuperYolo = permMode === "super-yolo";
  const isYolo = isSuperYolo || permMode === "yolo" || Boolean(permission.yolo);

  const changesCount = Array.isArray(changes.files) ? changes.files.length : 0;
  const isWorking = snapshot?.activity?.state === "working";
  const planLimits = buildPlanLimitsPopoverModel(snapshot, {
    nowMs: options.nowMs ?? Date.now(),
    refreshing: Boolean(options.refreshingUsage),
  });
  const reviewState = typeof review?.state === "string" ? review.state.trim().toLowerCase() : "";
  const reviewEnabled = Boolean(
    review && (
      review.effective === "enabled"
      || review.enabled === true
      || (reviewState.length > 0 && !["off", "disabled", "none", "idle"].includes(reviewState))
    ),
  );
  const cwd = project.cwd || identity.realCwd || identity.cwd || "";
  const backend = typeof options.machine === "string" && options.machine.trim()
    ? options.machine.trim()
    : "Esta computadora";

  const conversationTitle =
    (typeof identity.sessionName === "string" && identity.sessionName.trim())
    || breakdown?.sessionTitle
    || (typeof project.name === "string" && project.name.trim())
    || "Sin título";

  return {
    context: {
      percent: rawPercent,
      percentRounded,
      percentLabel: `${percentRounded}%`,
      ratio: rawPercent / 100,
      usedTokens,
      usedLabel: formatCompactTokens(usedTokens),
      windowTokens,
      windowLabel: windowTokens > 0 ? formatCompactTokens(windowTokens) : "—",
      tone,
      advice,
    },
    costShort: formatCostShort(costNum),
    totals: {
      totalTokens,
      costUsd: formatCostDetailed(costNum),
      totalMessages,
      toolCalls,
    },
    tokenBreakdown: {
      input: inputTokens,
      output: outputTokens,
      cacheRead: cacheReadTokens,
      cacheWrite: cacheWriteTokens,
    },
    messageBreakdown: {
      user: breakdown ? breakdown.userMessages : 0,
      assistant: breakdown ? breakdown.assistantMessages : turns,
      toolResults: breakdown ? breakdown.toolResults : toolCalls,
    },
    modelId,
    provider,
    modelLabel,
    effortLabel,
    planLimits: {
      ...planLimits,
      hasWindows: planLimits.hasData,
    },
    reviewMode: {
      enabled: reviewEnabled,
      tooltip: reviewEnabled
        ? "Modo revisión (RDD): activo"
        : "Modo revisión (RDD): desactivado",
    },
    changesCount,
    isYolo,
    isSuperYolo,
    permissionMode: permMode,
    permissionDetail: typeof permission.detail === "string" ? permission.detail : "",
    isWorking,
    autoCompactEnabled: options.autoCompactEnabled !== false,
    sessionInfo: {
      conversation: conversationTitle,
      project: cwd || "—",
      backend,
      model: provider ? `${provider} / ${modelLabel}` : modelLabel,
      effort: effortLabel,
      sessionId: typeof identity.sessionId === "string" && identity.sessionId ? identity.sessionId : "—",
      sessionFile: typeof identity.sessionFile === "string" && identity.sessionFile ? identity.sessionFile : "—",
    },
  };
}

/**
 * Returns true ONLY when `snapshot.pendingQuestion` represents a real interactive
 * blocking question (non-empty question text, selectable options, or an active tool call).
 * Empty synthetic TUI prompts (`promptKind: "custom"`, `question: ""`, `options: []`)
 * must NOT bypass multimodal `thiscloud-inbox` image delivery.
 */
export function isBlockingPendingQuestion(pendingQuestion) {
  if (!pendingQuestion || typeof pendingQuestion !== "object") return false;
  if (typeof pendingQuestion.tool === "string" && pendingQuestion.tool.trim().length > 0) return true;
  if (typeof pendingQuestion.toolCallId === "string" && pendingQuestion.toolCallId.trim().length > 0) return true;
  if (typeof pendingQuestion.question === "string" && pendingQuestion.question.trim().length > 0) return true;
  if (Array.isArray(pendingQuestion.options) && pendingQuestion.options.length > 0) return true;
  if (Array.isArray(pendingQuestion.questions)) {
    for (const q of pendingQuestion.questions) {
      if (!q || typeof q !== "object") continue;
      if (typeof q.question === "string" && q.question.trim().length > 0) return true;
      if (Array.isArray(q.options) && q.options.length > 0) return true;
    }
  }
  return false;
}

const MAX_COMPOSER_DRAFTS = 50;

/**
 * Derives a stable per-terminal draft key so drafts (text, attachments, caret)
 * stay isolated between sessions/tabs even when two tabs share the same cwd.
 */
export function resolveComposerDraftKey(ctx) {
  if (!ctx || typeof ctx !== "object") return null;
  const term = typeof ctx.terminal === "string" ? ctx.terminal.trim() : "";
  if (term) return `term:${term}`;
  const pane = typeof ctx.pane === "string" ? ctx.pane.trim() : "";
  if (pane) return `pane:${pane}`;
  const cwd = typeof ctx.cwd === "string" ? ctx.cwd.trim() : "";
  if (cwd) return `cwd:${cwd}`;
  return null;
}

export function saveComposerDraft(draftMap, key, draft) {
  if (!(draftMap instanceof Map) || typeof key !== "string" || !key) return;
  const text = typeof draft?.text === "string" ? draft.text : "";
  const attachments = Array.isArray(draft?.attachments) ? draft.attachments.map((a) => ({ ...a })) : [];
  if (!text && attachments.length === 0) {
    draftMap.delete(key);
    return;
  }
  const start = Number.isFinite(draft?.selectedRange?.start) ? Math.max(0, draft.selectedRange.start) : text.length;
  const end = Number.isFinite(draft?.selectedRange?.end) ? Math.max(start, draft.selectedRange.end) : start;
  draftMap.delete(key);
  draftMap.set(key, {
    text,
    attachments,
    selectedRange: { start: Math.min(start, text.length), end: Math.min(end, text.length) },
  });
  while (draftMap.size > MAX_COMPOSER_DRAFTS) {
    const oldest = draftMap.keys().next().value;
    if (oldest === undefined) break;
    draftMap.delete(oldest);
  }
}

export function loadComposerDraft(draftMap, key) {
  if (!(draftMap instanceof Map) || typeof key !== "string" || !key) {
    return { text: "", attachments: [], selectedRange: { start: 0, end: 0 } };
  }
  const stored = draftMap.get(key);
  if (!stored) {
    return { text: "", attachments: [], selectedRange: { start: 0, end: 0 } };
  }
  const text = typeof stored.text === "string" ? stored.text : "";
  const attachments = Array.isArray(stored.attachments) ? stored.attachments.map((a) => ({ ...a })) : [];
  const start = Number.isFinite(stored.selectedRange?.start) ? Math.min(Math.max(0, stored.selectedRange.start), text.length) : text.length;
  const end = Number.isFinite(stored.selectedRange?.end) ? Math.min(Math.max(start, stored.selectedRange.end), text.length) : start;
  return {
    text,
    attachments,
    selectedRange: { start, end },
  };
}
