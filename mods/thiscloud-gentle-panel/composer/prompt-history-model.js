export const PROMPT_HISTORY_LIMIT = 200;

const ATTACHMENTS_BLOCK_RE = /^(?:>\s*)?Adjuntos referenciados por ID[^\n]*\n(?:- \[[^\n]*\n)+(?:Nota para audio\/video:[^\n]*\n)?\s*/i;
const GPUI_ATTACHED_FILES_RE = /^Attached files:\n(?:- [^\n]*\n)+\s*/i;
const HC_WRAPPER_RE = /^<hc\b[^>]*>[\s\S]*?<\/hc>\s*/i;
const HC_CONTROL_LINE_RE = /^<hc\b[^>]*>\s*\/[a-z0-9:_-]+[^\n]*\s*/i;

/**
 * Strips synthetic Herdr / GPUI attachment headers and `<hc>` wrappers from stored
 * session user messages so Up/Down recall returns only what the user actually wrote.
 */
export function stripSyntheticPromptHeaders(raw) {
  if (typeof raw !== "string") return "";
  let text = raw.replace(/\r\n/g, "\n").trim();
  let prev = null;
  while (text && text !== prev) {
    prev = text;
    text = text
      .replace(HC_WRAPPER_RE, "")
      .replace(HC_CONTROL_LINE_RE, "")
      .replace(ATTACHMENTS_BLOCK_RE, "")
      .replace(GPUI_ATTACHED_FILES_RE, "")
      .trim();
  }
  return text;
}

function extractUserTextFromEntry(entry) {
  if (!entry || typeof entry !== "object") return "";
  if (entry.type !== "message" || entry.message?.role !== "user") return "";
  const content = entry.message.content;
  if (typeof content === "string") return stripSyntheticPromptHeaders(content);
  if (Array.isArray(content)) {
    const joined = content
      .filter((part) => part && part.type === "text" && typeof part.text === "string")
      .map((part) => part.text)
      .join("\n");
    return stripSyntheticPromptHeaders(joined);
  }
  return "";
}

/**
 * Extracts oldest-first deduplicated user prompts from a Pi session `.jsonl` file
 * (capped to the most recent `PROMPT_HISTORY_LIMIT` entries).
 */
export function extractUserPromptsFromSessionJsonl(jsonlRaw, limit = PROMPT_HISTORY_LIMIT) {
  if (typeof jsonlRaw !== "string" || !jsonlRaw.trim()) return [];
  const cap = Number.isInteger(limit) && limit > 0 ? limit : PROMPT_HISTORY_LIMIT;
  const out = [];
  for (const line of jsonlRaw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const text = extractUserTextFromEntry(parsed);
    if (!text) continue;
    if (out.length > 0 && out[out.length - 1] === text) continue;
    out.push(text);
  }
  return out.length > cap ? out.slice(out.length - cap) : out;
}

export function createPromptHistory(initialEntries = []) {
  const entries = [];
  if (Array.isArray(initialEntries)) {
    for (const item of initialEntries) {
      const clean = typeof item === "string" ? item.trim() : "";
      if (!clean) continue;
      if (entries.length > 0 && entries[entries.length - 1] === clean) continue;
      entries.push(clean);
    }
  }
  const trimmed = entries.length > PROMPT_HISTORY_LIMIT
    ? entries.slice(entries.length - PROMPT_HISTORY_LIMIT)
    : entries;
  return {
    entries: trimmed,
    index: null,
    draft: "",
    seeded: trimmed.length > 0,
  };
}

export function isBrowsingPromptHistory(history) {
  return Boolean(history && typeof history.index === "number");
}

export function leavePromptHistory(history) {
  if (!history) return;
  history.index = null;
  history.draft = "";
}

/**
 * Seeds history once from session `.jsonl` transcript when the in-memory history
 * is still empty (matches `gentle-shell-gpui` `seed_prompt_history`).
 */
export function seedPromptHistoryOnce(history, prompts) {
  if (!history || history.seeded || history.entries.length > 0) return false;
  history.seeded = true;
  if (!Array.isArray(prompts) || prompts.length === 0) return false;
  for (const raw of prompts) {
    const clean = typeof raw === "string" ? raw.trim() : "";
    if (!clean) continue;
    if (history.entries.length > 0 && history.entries[history.entries.length - 1] === clean) continue;
    history.entries.push(clean);
  }
  if (history.entries.length > PROMPT_HISTORY_LIMIT) {
    history.entries.splice(0, history.entries.length - PROMPT_HISTORY_LIMIT);
  }
  return history.entries.length > 0;
}

export function recordPrompt(history, prompt) {
  if (!history) return false;
  leavePromptHistory(history);
  const clean = typeof prompt === "string" ? prompt.trim() : "";
  if (!clean) return false;
  if (history.entries.length > 0 && history.entries[history.entries.length - 1] === clean) {
    return false;
  }
  history.entries.push(clean);
  if (history.entries.length > PROMPT_HISTORY_LIMIT) {
    history.entries.splice(0, history.entries.length - PROMPT_HISTORY_LIMIT);
  }
  return true;
}

export function recallOlderPrompt(history, currentText = "") {
  if (!history || !Array.isArray(history.entries) || history.entries.length === 0) {
    return { handled: false, text: null };
  }
  if (history.index === null) {
    history.draft = typeof currentText === "string" ? currentText : "";
    history.index = history.entries.length - 1;
    return { handled: true, text: history.entries[history.index] };
  }
  if (history.index <= 0) {
    history.index = 0;
    return { handled: true, text: null };
  }
  history.index -= 1;
  return { handled: true, text: history.entries[history.index] };
}

export function recallNewerPrompt(history) {
  if (!history || typeof history.index !== "number") {
    return { handled: false, text: null };
  }
  if (history.index + 1 < history.entries.length) {
    history.index += 1;
    return { handled: true, text: history.entries[history.index] };
  }
  const draft = typeof history.draft === "string" ? history.draft : "";
  leavePromptHistory(history);
  return { handled: true, text: draft };
}

/**
 * Guards Up/Down prompt history recall inside Herdr's bubble-phase `on_key_down`:
 * - Blocks with modifiers, active attachments, `@` file menu, or non-browsing `/` / `!` menus.
 * - Uses `prevRange` (captured before `Textarea` handled the keystroke) + `currRange`
 *   so moving the caret inside multiline or soft-wrapped text never hijacks editing.
 */
export function shouldTriggerHistoryNavigation({
  direction,
  value = "",
  prevRange = null,
  currRange = null,
  browsing = false,
  acOpen = false,
  acMode = null,
  hasAttachments = false,
  modifiers = {},
} = {}) {
  if (direction !== "up" && direction !== "down") return false;
  if (modifiers?.shift || modifiers?.control || modifiers?.alt || modifiers?.platform) return false;
  if (hasAttachments) return false;
  if (acOpen && acMode === "file") return false;
  if (acOpen && !browsing) return false;
  if (direction === "down" && !browsing) return false;

  const text = typeof value === "string" ? value : "";
  const curr = currRange && typeof currRange.start === "number" && typeof currRange.end === "number"
    ? currRange
    : { start: text.length, end: text.length };
  const prev = prevRange && typeof prevRange.start === "number" && typeof prevRange.end === "number"
    ? prevRange
    : curr;

  if (curr.start !== curr.end) return false;

  const hasNewline = text.includes("\n");
  if (direction === "up") {
    if (hasNewline) {
      const prevOnFirstLine = !text.slice(0, Math.min(text.length, prev.start)).includes("\n");
      const currOnFirstLine = !text.slice(0, Math.min(text.length, curr.start)).includes("\n");
      return prevOnFirstLine && currOnFirstLine;
    }
    if (text.length === 0) return true;
    return curr.start === prev.start || curr.start === 0 || text.length <= 80;
  }

  // direction === "down" (browsing === true)
  if (hasNewline) {
    const prevOnLastLine = !text.slice(Math.min(text.length, prev.end)).includes("\n");
    const currOnLastLine = !text.slice(Math.min(text.length, curr.end)).includes("\n");
    return prevOnLastLine && currOnLastLine;
  }
  if (text.length === 0) return true;
  return curr.end === prev.end || curr.end === text.length || text.length <= 80;
}
