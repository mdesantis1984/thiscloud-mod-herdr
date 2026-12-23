const MAX_THREAD_ITEMS = 40;
const MAX_TEXT_CHARS = 1200;
const MAX_OUTPUT_CHARS = 450;
const MAX_DETAIL_CHARS = 140;

export const INSPECTOR_SIZE_LIMITS = {
  minWidth: 480,
  maxWidth: 1600,
  minHeight: 340,
  maxHeight: 1000,
  defaultWidth: 780,
  defaultHeight: 560,
  expandedWidth: 1160,
  expandedHeight: 760,
};

function clip(raw, maxLen, full = false) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (full || trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1).trimEnd()}…`;
}

function cleanSingleLine(raw, maxLen = MAX_DETAIL_CHARS) {
  if (typeof raw !== "string") return "";
  return clip(raw.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " "), maxLen);
}

function stripTimestampsHeader(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/^Created At:[^\n]*\n?/i, "")
    .replace(/^Completed At:[^\n]*\n?/i, "")
    .trim();
}

function parseJsonObjectSafe(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function summarizeToolArgs(argsRaw) {
  const obj = parseJsonObjectSafe(argsRaw);
  if (!obj) {
    return typeof argsRaw === "string" ? cleanSingleLine(argsRaw, MAX_DETAIL_CHARS) : "";
  }
  const preferredKeys = [
    "toolSummary",
    "CommandLine",
    "command",
    "Path",
    "path",
    "query",
    "url",
    "Role",
    "title",
    "Prompt",
  ];
  for (const key of preferredKeys) {
    let val = obj[key];
    if (typeof val === "string" && val.trim()) {
      // Some agy transcript args are double-quoted JSON strings.
      if (val.startsWith('"') && val.endsWith('"')) {
        try {
          const unwrapped = JSON.parse(val);
          if (typeof unwrapped === "string") val = unwrapped;
        } catch {}
      }
      if (key === "Path" || key === "path") {
        const parts = val.split("/").filter(Boolean);
        return cleanSingleLine(parts.length > 2 ? parts.slice(-2).join("/") : val, MAX_DETAIL_CHARS);
      }
      return cleanSingleLine(val, MAX_DETAIL_CHARS);
    }
  }
  return "";
}

function formatStepLabel(name, detail) {
  const cleanName = cleanSingleLine(name, 48);
  const cleanDetail = cleanSingleLine(detail, 90);
  if (!cleanName) return cleanDetail || null;
  return cleanDetail ? `${cleanName} · ${cleanDetail}` : cleanName;
}

/**
 * Parses an Antigravity CLI subagent `transcript.jsonl` into bounded, human-readable thread items
 * plus a live `currentStep` summary of what the agent is doing right now.
 */
export function parseAgyTranscript(jsonlText, opts = {}) {
  const full = Boolean(opts?.full);
  if (typeof jsonlText !== "string" || !jsonlText.trim()) {
    return { prompt: null, model: null, stepCount: 0, currentStep: null, items: [] };
  }

  const lines = jsonlText.split("\n").filter((l) => l.trim());
  const items = [];
  let model = null;
  let prompt = null;
  let stepCount = 0;

  for (const line of lines) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!entry || typeof entry !== "object") continue;
    stepCount += 1;

    if (typeof entry.model === "string" && entry.model.trim()) {
      model = entry.model.trim();
    }

    if (entry.type === "USER_INPUT" && !prompt && typeof entry.content === "string") {
      const cleaned = entry.content.replace(/<\/?USER_REQUEST>/g, "").trim();
      if (cleaned) prompt = clip(cleaned, 400, full);
      continue;
    }

    if (entry.type === "SYSTEM_MESSAGE") {
      continue;
    }

    if (entry.type === "PLANNER_RESPONSE") {
      if (Array.isArray(entry.tool_calls)) {
        for (const call of entry.tool_calls) {
          const name = typeof call?.name === "string" ? call.name.trim() : "tool";
          const detail = summarizeToolArgs(call?.arguments ?? call?.args);
          items.push({
            kind: "tool",
            name,
            detail,
            running: false,
            isError: false,
            output: null,
          });
        }
      }
      if (typeof entry.content === "string" && entry.content.trim()) {
        items.push({
          kind: "text",
          text: clip(entry.content, MAX_TEXT_CHARS, full),
        });
      }
      continue;
    }

    if (entry.type === "GENERIC") {
      const running = entry.status === "RUNNING";
      const isError = typeof entry.exit_code === "number" && entry.exit_code !== 0;
      const body = clip(stripTimestampsHeader(entry.content ?? ""), MAX_OUTPUT_CHARS, full);

      // Attach to the most recent tool item without output yet (or last tool item)
      let target = null;
      for (let i = items.length - 1; i >= 0; i -= 1) {
        if (items[i].kind === "tool") {
          target = items[i];
          if (items[i].output === null) break;
        }
      }
      if (target) {
        target.running = running;
        if (isError) target.isError = true;
        if (body) target.output = body;
      } else if (body) {
        items.push({ kind: "note", text: body });
      }
    }
  }

  const bounded = full ? items : items.slice(-MAX_THREAD_ITEMS);
  let currentStep = null;
  for (let i = bounded.length - 1; i >= 0; i -= 1) {
    const it = bounded[i];
    if (it.kind === "tool" && it.running) {
      currentStep = formatStepLabel(it.name, it.detail);
      break;
    }
  }
  if (!currentStep) {
    for (let i = bounded.length - 1; i >= 0; i -= 1) {
      const it = bounded[i];
      if (it.kind === "tool") {
        currentStep = formatStepLabel(it.name, it.detail);
        break;
      }
      if (it.kind === "text" && it.text) {
        currentStep = cleanSingleLine(it.text, 100);
        break;
      }
    }
  }

  return { prompt, model, stepCount, currentStep, items: bounded };
}

/**
 * Parses a Gentle Shell persisted task file (`<agentDir>/gentle-agents/tasks/<id>.json`).
 */
export function parseGentleAgentTask(jsonText, opts = {}) {
  const full = Boolean(opts?.full);
  if (typeof jsonText !== "string" || !jsonText.trim()) {
    return { prompt: null, model: null, stepCount: 0, currentStep: null, items: [] };
  }
  let data;
  try {
    data = JSON.parse(jsonText);
  } catch {
    return { prompt: null, model: null, stepCount: 0, currentStep: null, items: [] };
  }
  const task = data?.task ?? {};
  const rawItems = Array.isArray(data?.thread?.items) ? data.thread.items : [];
  const prompt = typeof task.task === "string" && task.task.trim()
    ? clip(task.task, 400, full)
    : typeof task.prompt === "string" && task.prompt.trim()
      ? clip(task.prompt, 400, full)
      : null;

  const selectedItems = full ? rawItems : rawItems.slice(-MAX_THREAD_ITEMS);
  const items = selectedItems.map((raw) => {
    if (raw?.kind === "tool") {
      return {
        kind: "tool",
        name: typeof raw.name === "string" ? raw.name : "tool",
        detail: summarizeToolArgs(raw.args),
        running: Boolean(raw.running),
        isError: Boolean(raw.isError),
        output: typeof raw.output === "string" && raw.output.trim() ? clip(raw.output, MAX_OUTPUT_CHARS, full) : null,
      };
    }
    return {
      kind: raw?.kind === "thinking" ? "thinking" : raw?.kind === "note" ? "note" : "text",
      text: clip(typeof raw?.text === "string" ? raw.text : "", MAX_TEXT_CHARS, full),
    };
  });

  let currentStep = null;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const it = items[i];
    if (it.kind === "tool" && it.running) {
      currentStep = formatStepLabel(it.name, it.detail);
      break;
    }
  }
  if (!currentStep) {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const it = items[i];
      if (it.kind === "tool") {
        currentStep = formatStepLabel(it.name, it.detail);
        break;
      }
      if (it.text) {
        currentStep = cleanSingleLine(it.text, 100);
        break;
      }
    }
  }

  return {
    prompt,
    model: typeof task.model === "string" ? task.model : null,
    stepCount: rawItems.length,
    currentStep,
    items,
  };
}

/**
 * Resolves the local file path storing an agent's live or finished thread.
 */
export function resolveAgentThreadPath(agent, snapshot = null, homeDir = "") {
  if (!agent) return null;
  if (agent.source === "agy") {
    if (typeof agent.transcriptPath === "string" && agent.transcriptPath.trim()) {
      return agent.transcriptPath.trim();
    }
    if (typeof agent.conversationId === "string" && agent.conversationId.trim() && homeDir) {
      const cleanHome = homeDir.replace(/\/+$/, "");
      return `${cleanHome}/.gemini/antigravity-cli/brain/${agent.conversationId.trim()}/.system_generated/logs/transcript.jsonl`;
    }
    return null;
  }
  const agentDir = snapshot?.identity?.agentDir;
  if (agentDir && typeof agent.id === "string" && /^[a-z0-9-]+$/i.test(agent.id)) {
    return `${agentDir.replace(/\/+$/, "")}/gentle-agents/tasks/${agent.id}.json`;
  }
  return null;
}

function formatCodeFence(text, lang = "text") {
  const clean = typeof text === "string" ? text : "";
  const fence = clean.includes("```") ? "~~~~" : "```";
  return `${fence}${lang}\n${clean}\n${fence}`;
}

function formatBlockquote(text) {
  return String(text ?? "")
    .split("\n")
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
}

function normalizeStatusText(state) {
  if (state === "running") return "Running";
  if (state === "done" || state === "completed") return "Completed";
  if (state === "failed") return "Failed";
  return state ? String(state) : "Idle";
}

/**
 * Formats the full agent thread into a clean, self-contained Markdown (.md) document.
 */
export function formatAgentThreadMarkdown(agent, thread = null) {
  const title = agent?.name?.trim() || "Agent";
  const status = normalizeStatusText(agent?.state);
  const sourceModel = agent?.metaText || thread?.model || agent?.source || null;
  const prompt = thread?.prompt || agent?.prompt || null;
  const items = Array.isArray(thread?.items) ? thread.items : [];
  const stepCount = typeof thread?.stepCount === "number" && thread.stepCount > 0
    ? thread.stepCount
    : items.length;

  const lines = [`# ${title}`, ""];
  lines.push(`- **Status:** ${status}`);
  if (sourceModel) lines.push(`- **Source / Model:** ${sourceModel}`);
  if (agent?.spendText) lines.push(`- **Duration / Spend:** ${agent.spendText}`);
  if (stepCount > 0) lines.push(`- **Steps:** ${stepCount}`);
  if (agent?.threadPath) lines.push(`- **Thread File:** \`${agent.threadPath}\``);

  if (prompt) {
    lines.push("", "## Assigned Task", "", prompt);
  }

  lines.push("", "## History", "");
  if (items.length === 0) {
    lines.push("_No recorded thread items available yet._");
  } else {
    items.forEach((item, idx) => {
      const n = idx + 1;
      if (item.kind === "tool") {
        const glyph = item.running ? "◐" : item.isError ? "✗" : "✓";
        const detailPart = item.detail ? ` — \`${item.detail}\`` : "";
        lines.push(`### ${n}. Tool: \`${item.name}\`${detailPart} (${glyph})`);
        if (item.output) {
          lines.push("", formatCodeFence(item.output, "text"));
        }
        lines.push("");
        return;
      }
      if (item.kind === "thinking") {
        lines.push(`### ${n}. Thinking`, "", formatBlockquote(item.text), "");
        return;
      }
      if (item.kind === "note") {
        lines.push(`### ${n}. Note`, "", item.text || "", "");
        return;
      }
      lines.push(`### ${n}. Response`, "", item.text || "", "");
    });
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

/**
 * Clamps floating inspector dimensions into safe logical pixel bounds.
 */
export function clampInspectorSize(width, height) {
  const wNum = Number.isFinite(width) ? Math.round(width) : INSPECTOR_SIZE_LIMITS.defaultWidth;
  const hNum = Number.isFinite(height) ? Math.round(height) : INSPECTOR_SIZE_LIMITS.defaultHeight;
  return {
    width: Math.min(INSPECTOR_SIZE_LIMITS.maxWidth, Math.max(INSPECTOR_SIZE_LIMITS.minWidth, wNum)),
    height: Math.min(INSPECTOR_SIZE_LIMITS.maxHeight, Math.max(INSPECTOR_SIZE_LIMITS.minHeight, hNum)),
  };
}

/**
 * Computes the next inspector size during a pointer drag on the right ("e"), bottom ("s"),
 * or bottom-right ("se") resize handles.
 */
export function computeResizedInspectorSize(start, dx, dy, axis = "se") {
  const baseW = Number.isFinite(start?.width) ? start.width : INSPECTOR_SIZE_LIMITS.defaultWidth;
  const baseH = Number.isFinite(start?.height) ? start.height : INSPECTOR_SIZE_LIMITS.defaultHeight;
  const nextW = axis === "e" || axis === "se" ? baseW + (Number.isFinite(dx) ? dx : 0) : baseW;
  const nextH = axis === "s" || axis === "se" ? baseH + (Number.isFinite(dy) ? dy : 0) : baseH;
  return clampInspectorSize(nextW, nextH);
}
