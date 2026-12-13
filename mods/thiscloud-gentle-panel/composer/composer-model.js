/**
 * Pure view-model and persistence helpers for the Herdr Chat Composer (`#1`..`#5`)
 * and the `#1` Contexto & Sesión popover.
 */

const SYNTHETIC_PROMPT_PREFIX = /^<hc>\s*\/(?:reload|compact|new)\b/i;

export function formatFriendlyModelName(rawId) {
  if (typeof rawId !== "string" || !rawId.trim()) return "Sin modelo";
  const cleaned = rawId.trim().replace(/^[^/]+\//, "");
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
  const usage = snapshot?.usage ?? null;
  const review = snapshot?.review ?? null;
  const breakdown = options.messageBreakdown ?? null;

  const rawPercent = typeof ctx.percent === "number" && Number.isFinite(ctx.percent)
    ? Math.max(0, Math.min(100, ctx.percent))
    : 0;
  const percentRounded = Math.round(rawPercent);
  const usedTokens = typeof ctx.tokens === "number" && Number.isFinite(ctx.tokens) ? Math.max(0, ctx.tokens) : 0;
  const windowTokens = typeof ctx.window === "number" && Number.isFinite(ctx.window) ? Math.max(0, ctx.window) : 0;
  const tone = rawPercent >= 85 ? "danger" : rawPercent >= 65 ? "warning" : "ok";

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

  const modelId = typeof model.id === "string" ? model.id : "";
  const provider = typeof model.provider === "string" ? model.provider : "";
  const modelLabel = formatFriendlyModelName(modelId);
  const effortLabel = typeof model.effort === "string" && model.effort.trim() ? model.effort.trim() : "default";

  const permMode = typeof permission.mode === "string" ? permission.mode.toLowerCase() : "normal";
  const isSuperYolo = permMode === "super-yolo";
  const isYolo = isSuperYolo || permMode === "yolo" || Boolean(permission.yolo);

  const changesCount = Array.isArray(changes.files) ? changes.files.length : 0;
  const isWorking = snapshot?.activity?.state === "working";
  const planLimitWindows = [];
  if (usage && Array.isArray(usage.limits)) {
    for (const group of usage.limits) {
      if (!group || !Array.isArray(group.windows)) continue;
      for (const win of group.windows) {
        if (win && typeof win.usedPercent === "number" && Number.isFinite(win.usedPercent)) {
          planLimitWindows.push({
            group: typeof group.name === "string" ? group.name : "",
            label: typeof win.label === "string" ? win.label : "",
            usedPercent: Math.max(0, Math.min(100, Math.round(win.usedPercent))),
          });
        }
      }
    }
  }
  const maxPlanPercent = planLimitWindows.length > 0
    ? Math.max(...planLimitWindows.map((w) => w.usedPercent))
    : null;
  const planLimitsTone = maxPlanPercent === null
    ? "ok"
    : maxPlanPercent >= 90
      ? "danger"
      : maxPlanPercent >= 75
        ? "warning"
        : "ok";
  const planLimitsTooltip = planLimitWindows.length > 0
    ? `Cuota del plan${usage?.plan ? ` · ${usage.plan}` : ""}: ${planLimitWindows
        .slice(0, 4)
        .map((w) => `${w.group ? `${w.group} ` : ""}${w.label}: ${w.usedPercent}%`.trim())
        .join(" · ")}`
    : "Cuota del plan sin datos aún";
  const reviewEnabled = Boolean(
    review && (review.effective === "enabled" || review.enabled === true),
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
      hasWindows: planLimitWindows.length > 0,
      percent: maxPlanPercent,
      percentLabel: maxPlanPercent !== null ? `${maxPlanPercent}%` : `${percentRounded}%`,
      tone: planLimitsTone,
      tooltip: planLimitsTooltip,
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
