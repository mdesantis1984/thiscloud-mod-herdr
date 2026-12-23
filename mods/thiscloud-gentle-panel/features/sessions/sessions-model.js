const MAX_TITLE_CHARS = 120;
const MAX_PROMPT_CHARS = 140;
const SYNTHETIC_CONTROL_PROMPT_RE = /^(?:<hc\b[^>]*>\s*\/[a-z0-9:_-]+\s*<\/hc>|\/(?:reload|compact|new|resume)\b.*)$/i;

export const SESSIONS_MODAL_SIZE_LIMITS = {
  minWidth: 620,
  maxWidth: 1400,
  minHeight: 420,
  maxHeight: 960,
  defaultWidth: 820,
  defaultHeight: 620,
  expandedWidth: 1120,
  expandedHeight: 780,
};

function clip(raw, maxLen) {
  if (typeof raw !== "string") return "";
  const cleaned = raw.replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function shortFolder(cwd) {
  if (typeof cwd !== "string" || !cwd.trim()) return "";
  const parts = cwd.replace(/\/+$/, "").split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : cwd;
}

function formatRelativeTime(tsMs, nowMs) {
  if (!Number.isFinite(tsMs) || tsMs <= 0) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - tsMs) / 1000));
  if (diffSec < 60) return "ahora";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `hace ${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `hace ${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 14) return `hace ${diffDay}d`;
  const d = new Date(tsMs);
  const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  return `${d.getDate()} ${months[d.getMonth()] ?? ""}`.trim();
}

function extractUserText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = [];
    for (const block of content) {
      if (block && block.type === "text" && typeof block.text === "string" && block.text.trim()) {
        parts.push(block.text.trim());
      }
    }
    return parts.join(" ");
  }
  return "";
}

function cleanUserPrompt(raw) {
  if (typeof raw !== "string") return "";
  const stripped = raw
    .replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, " ")
    .replace(/<\/?USER_REQUEST>/gi, " ")
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, " ")
    .trim();
  return clip(stripped, MAX_PROMPT_CHARS);
}

/**
 * Encodes an absolute workspace path to Pi / Gentle Shell's session directory slug:
 * `/workspace/projects/Foo` -> `--workspace-projects-Foo--`
 */
export function encodeSessionDirSlug(cwd) {
  if (typeof cwd !== "string" || !cwd.trim()) return "";
  const normalized = cwd.trim().replace(/^\/+/, "").replace(/\/+$/, "").replace(/\//g, "-");
  return normalized ? `--${normalized}--` : "";
}

/**
 * Parses a Gentle Shell / Pi session `.jsonl` file into a lightweight visual summary.
 */
export function parseSessionSummary(jsonlText, filePath = "", opts = {}) {
  if (typeof jsonlText !== "string" || !jsonlText.trim()) return null;
  const nowMs = Number.isFinite(opts?.nowMs) ? opts.nowMs : Date.now();
  const lines = jsonlText.split("\n");

  let id = null;
  let cwd = null;
  let name = null;
  let firstPrompt = null;
  let fallbackPrompt = null;
  let lastEntryId = null;
  let messageCount = 0;
  let createdAtMs = 0;
  let updatedAtMs = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!entry || typeof entry !== "object") continue;

    if (typeof entry.id === "string" && entry.id.trim()) {
      lastEntryId = entry.id.trim();
    }
    if (typeof entry.timestamp === "string") {
      const parsedTs = Date.parse(entry.timestamp);
      if (Number.isFinite(parsedTs)) {
        if (!createdAtMs) createdAtMs = parsedTs;
        if (parsedTs > updatedAtMs) updatedAtMs = parsedTs;
      }
    }

    if (entry.type === "session") {
      if (typeof entry.id === "string" && entry.id.trim()) id = entry.id.trim();
      if (typeof entry.cwd === "string" && entry.cwd.trim()) cwd = entry.cwd.trim();
      continue;
    }

    if (entry.type === "session_info" && typeof entry.name === "string" && entry.name.trim()) {
      name = clip(entry.name, MAX_TITLE_CHARS);
      continue;
    }

    if (entry.type === "message") {
      messageCount += 1;
      if (!firstPrompt && entry.message?.role === "user") {
        const rawUser = extractUserText(entry.message.content).trim();
        const cleaned = cleanUserPrompt(rawUser);
        if (cleaned) {
          if (SYNTHETIC_CONTROL_PROMPT_RE.test(rawUser) || SYNTHETIC_CONTROL_PROMPT_RE.test(cleaned)) {
            if (!fallbackPrompt) fallbackPrompt = cleaned;
          } else {
            firstPrompt = cleaned;
          }
        }
      }
    }
  }

  if (!firstPrompt && fallbackPrompt) {
    firstPrompt = fallbackPrompt;
  }

  if (!id && typeof filePath === "string") {
    const base = filePath.split("/").pop() || "";
    const m = base.match(/_([a-z0-9-]+)\.jsonl$/i);
    if (m?.[1]) id = m[1];
  }
  if (!id) return null;

  const shortId = id.slice(0, 8);
  const displayTitle = name || firstPrompt || `Sesión ${shortId}`;
  const effectiveUpdated = updatedAtMs || createdAtMs || 0;

  return {
    id,
    shortId,
    cwd: cwd || null,
    projectLabel: shortFolder(cwd),
    name,
    isNamed: Boolean(name),
    firstPrompt,
    displayTitle,
    lastEntryId,
    messageCount,
    createdAtMs,
    updatedAtMs: effectiveUpdated,
    timeLabel: formatRelativeTime(effectiveUpdated, nowMs),
    filePath: typeof filePath === "string" ? filePath : "",
  };
}

/**
 * Builds a valid append-only Pi `session_info` rename entry for a session `.jsonl`.
 */
export function buildSessionRenameRecord(
  newName,
  parentId = null,
  timestampIso = new Date().toISOString(),
  entryId = Math.random().toString(16).slice(2, 10),
) {
  if (typeof newName !== "string") return null;
  const cleaned = clip(newName, MAX_TITLE_CHARS);
  if (!cleaned) return null;
  return {
    type: "session_info",
    id: String(entryId || "rename01").slice(0, 32),
    parentId: typeof parentId === "string" && parentId.trim() ? parentId.trim() : null,
    timestamp: timestampIso,
    name: cleaned,
  };
}

/**
 * Filters sessions by search query (title, prompt, project, id) and sorts active first then newest first.
 */
export function filterAndSortSessions(sessions, opts = {}) {
  const list = Array.isArray(sessions) ? sessions : [];
  const query = typeof opts?.query === "string" ? opts.query.trim().toLowerCase() : "";
  const activeId = typeof opts?.activeSessionId === "string" ? opts.activeSessionId.trim() : "";

  const matched = list
    .filter((s) => {
      if (!s || typeof s.id !== "string") return false;
      if (!query) return true;
      const haystack = `${s.name ?? ""} ${s.firstPrompt ?? ""} ${s.projectLabel ?? ""} ${s.id}`.toLowerCase();
      return haystack.includes(query);
    })
    .map((s) => ({
      ...s,
      isActive: Boolean(activeId && s.id === activeId),
    }));

  matched.sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    return (b.updatedAtMs || 0) - (a.updatedAtMs || 0);
  });

  return matched;
}

/**
 * Builds the CLI argv for opening or forking a session in a new Herdr tab.
 * Supports both `gentle-shell` (default) and standalone vanilla `pi`.
 */
export function buildResumeSessionArgv(sessionFile, mode = "resume", cli = "gentle-shell") {
  if (typeof sessionFile !== "string" || !sessionFile.trim()) return null;
  const bin = cli === "pi" ? "pi" : "gentle-shell";
  const flag = mode === "fork" ? "--fork" : "--session";
  return [bin, flag, sessionFile.trim()];
}

export function buildNewSessionArgv(cli = "gentle-shell") {
  return [cli === "pi" ? "pi" : "gentle-shell"];
}

/**
 * Safety guard (matching `gentle-shell-gpui`): blocks trashing any session currently open or live
 * in any Gentle Shell tab/process.
 */
export function canTrashSession(session, liveSessionIds = new Set()) {
  if (!session || typeof session.id !== "string") {
    return { allowed: false, reason: "Sesión inválida." };
  }
  if (session.isActive || liveSessionIds?.has?.(session.id)) {
    return { allowed: false, reason: "No se puede eliminar una sesión que está abierta en una pestaña activa." };
  }
  return { allowed: true, reason: null };
}

export function formatSessionsCountBadge(count, hasMore = false) {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return hasMore && n >= 50 ? "50+" : String(n);
}

export function clampSessionsModalSize(width, height) {
  const wNum = Number.isFinite(width) ? Math.round(width) : SESSIONS_MODAL_SIZE_LIMITS.defaultWidth;
  const hNum = Number.isFinite(height) ? Math.round(height) : SESSIONS_MODAL_SIZE_LIMITS.defaultHeight;
  return {
    width: Math.min(SESSIONS_MODAL_SIZE_LIMITS.maxWidth, Math.max(SESSIONS_MODAL_SIZE_LIMITS.minWidth, wNum)),
    height: Math.min(SESSIONS_MODAL_SIZE_LIMITS.maxHeight, Math.max(SESSIONS_MODAL_SIZE_LIMITS.minHeight, hNum)),
  };
}

export function computeResizedSessionsModalSize(start, dx, dy, axis = "se") {
  const baseW = Number.isFinite(start?.width) ? start.width : SESSIONS_MODAL_SIZE_LIMITS.defaultWidth;
  const baseH = Number.isFinite(start?.height) ? start.height : SESSIONS_MODAL_SIZE_LIMITS.defaultHeight;
  const nextW = axis === "e" || axis === "se" ? baseW + (Number.isFinite(dx) ? dx : 0) : baseW;
  const nextH = axis === "s" || axis === "se" ? baseH + (Number.isFinite(dy) ? dy : 0) : baseH;
  return clampSessionsModalSize(nextW, nextH);
}
