/**
 * Pure domain store, workspace/agent scoping, durable disk merge/tombstones,
 * and Markdown export helpers for `Notas` in `thiscloud-gentle-panel`.
 *
 * Clean Architecture boundary: zero imports from `herdr`, `gpui-*`, or `*-view.js`.
 */
import {
  DEFAULT_NOTE_COLOR,
  DEFAULT_NOTE_FONT_COLOR,
  DEFAULT_NOTE_FONT_SIZE,
  NOTES_DATA_REL_DIR,
  NOTES_DISK_FILENAME,
  getNotePostitColorSpec,
  normalizeNoteColor,
  normalizeNoteFontColor,
  normalizeNoteFontSize,
} from "./notes-palettes.js";
import { stripRichTextToPlain } from "./notes-rich-text.js";

export * from "./notes-palettes.js";
export * from "./notes-rich-text.js";

const TOMBSTONE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export function generateNoteId(now = Date.now()) {
  const rand = Math.floor(Math.random() * 0xffffff)
    .toString(36)
    .padStart(4, "0");
  return `note-${Number(now).toString(36)}-${rand}`;
}

function normalizeScopePath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return "";
  let p = rawPath.trim().replace(/\\/g, "/");
  if (/^[A-Z]:\//.test(p)) {
    p = `${p[0].toLowerCase()}${p.slice(1)}`;
  }
  return p.length > 1 ? p.replace(/\/+$/, "") : p;
}

function cleanScopeString(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function resolveNoteScope({
  spaceId = null,
  spaceName = null,
  machine = null,
  cwd = null,
  terminal = null,
  tabId = null,
  sessionId = null,
  agentLabel = null,
} = {}) {
  const normSpaceId = cleanScopeString(spaceId);
  const normMachine = cleanScopeString(machine);
  const normCwd = normalizeScopePath(cwd);
  const normTerminal = cleanScopeString(terminal);
  const normTabId = cleanScopeString(tabId);
  const normSessionId = cleanScopeString(sessionId);

  const workspaceKey = normCwd
    ? `${normMachine ?? "local"}:${normCwd}`
    : normSpaceId
      ? `space:${normSpaceId}`
      : "global";

  const agentKey = normTerminal
    ? `terminal:${normTerminal}`
    : normSessionId
      ? `session:${normSessionId}`
      : normTabId
        ? `tab:${normTabId}`
        : "default";

  const shortDir = normCwd ? normCwd.split("/").filter(Boolean).pop() : null;
  const workspaceLabel = cleanScopeString(spaceName) ?? shortDir ?? "Espacio actual";
  const resolvedAgentLabel = cleanScopeString(agentLabel) ?? normTerminal ?? (normSessionId ? normSessionId.slice(0, 8) : "Agente");

  return {
    workspaceKey,
    agentKey,
    scopeKey: `${workspaceKey}::${agentKey}`,
    spaceId: normSpaceId,
    sessionId: normSessionId,
    terminal: normTerminal,
    workspaceLabel,
    agentLabel: resolvedAgentLabel,
  };
}

export function noteMatchesScope(note, scope) {
  if (!note || typeof note !== "object") return false;
  if (!scope || typeof scope !== "object") return true;

  const noteWs = cleanScopeString(note.workspaceKey);
  const noteAgent = cleanScopeString(note.agentKey);
  const noteSpaceId = cleanScopeString(note.spaceId);
  const noteSessionId = cleanScopeString(note.sessionId);

  const wsMatch = Boolean(
    (noteWs && scope.workspaceKey && noteWs === scope.workspaceKey)
    || (noteSpaceId && scope.spaceId && noteSpaceId === scope.spaceId),
  );
  if (!wsMatch) return false;

  const agentMatch = Boolean(
    (noteAgent && scope.agentKey && noteAgent === scope.agentKey)
    || (noteSessionId && scope.sessionId && noteSessionId === scope.sessionId),
  );
  return agentMatch;
}

export function adoptLegacyUnscopedNotes(notes, scope) {
  const list = Array.isArray(notes) ? notes : [];
  if (!scope || !scope.workspaceKey || !scope.agentKey) {
    return { changed: false, notes: list };
  }
  let changed = false;
  const next = list.map((note) => {
    if (!note || typeof note !== "object") return note;
    if (cleanScopeString(note.workspaceKey) || cleanScopeString(note.agentKey)) {
      return note;
    }
    changed = true;
    return {
      ...note,
      workspaceKey: scope.workspaceKey,
      agentKey: scope.agentKey,
      spaceId: scope.spaceId ?? null,
      sessionId: scope.sessionId ?? null,
      workspaceLabel: scope.workspaceLabel ?? null,
      agentLabel: scope.agentLabel ?? null,
    };
  });
  return { changed, notes: next };
}

export function createNote({
  id = null,
  title = "",
  content = "",
  color = DEFAULT_NOTE_COLOR,
  fontSize = DEFAULT_NOTE_FONT_SIZE,
  fontColor = DEFAULT_NOTE_FONT_COLOR,
  pinned = false,
  scope = null,
  workspaceKey = null,
  agentKey = null,
  spaceId = null,
  sessionId = null,
  workspaceLabel = null,
  agentLabel = null,
  now = Date.now(),
} = {}) {
  const ts = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  return {
    id: typeof id === "string" && id.trim() ? id.trim() : generateNoteId(ts),
    title: typeof title === "string" ? title : "",
    content: typeof content === "string" ? content : "",
    color: normalizeNoteColor(color),
    fontSize: normalizeNoteFontSize(fontSize),
    fontColor: normalizeNoteFontColor(fontColor),
    pinned: Boolean(pinned),
    workspaceKey: cleanScopeString(workspaceKey ?? scope?.workspaceKey),
    agentKey: cleanScopeString(agentKey ?? scope?.agentKey),
    spaceId: cleanScopeString(spaceId ?? scope?.spaceId),
    sessionId: cleanScopeString(sessionId ?? scope?.sessionId),
    workspaceLabel: cleanScopeString(workspaceLabel ?? scope?.workspaceLabel),
    agentLabel: cleanScopeString(agentLabel ?? scope?.agentLabel),
    createdAt: ts,
    updatedAt: ts,
  };
}

export function normalizeNoteEntry(raw, fallbackNow = Date.now()) {
  if (!raw || typeof raw !== "object") return null;
  const createdAt = Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : fallbackNow;
  const updatedAt = Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : createdAt;
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : generateNoteId(createdAt),
    title: typeof raw.title === "string" ? raw.title : "",
    content: typeof raw.content === "string" ? raw.content : "",
    color: normalizeNoteColor(raw.color),
    fontSize: normalizeNoteFontSize(raw.fontSize),
    fontColor: normalizeNoteFontColor(raw.fontColor),
    pinned: Boolean(raw.pinned),
    workspaceKey: cleanScopeString(raw.workspaceKey),
    agentKey: cleanScopeString(raw.agentKey),
    spaceId: cleanScopeString(raw.spaceId),
    sessionId: cleanScopeString(raw.sessionId),
    workspaceLabel: cleanScopeString(raw.workspaceLabel),
    agentLabel: cleanScopeString(raw.agentLabel),
    createdAt,
    updatedAt,
  };
}

export function normalizeNotesStore(raw, now = Date.now()) {
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.notes)
      ? raw.notes
      : [];
  const seen = new Set();
  const notes = [];
  for (const item of list) {
    const norm = normalizeNoteEntry(item, now);
    if (!norm || seen.has(norm.id)) continue;
    seen.add(norm.id);
    notes.push(norm);
  }
  const deletedIds = {};
  const rawDeleted = raw && !Array.isArray(raw) && raw.deletedIds && typeof raw.deletedIds === "object"
    ? raw.deletedIds
    : {};
  for (const [id, rawTs] of Object.entries(rawDeleted)) {
    const cleanId = typeof id === "string" ? id.trim() : "";
    const ts = Number(rawTs);
    if (!cleanId || !Number.isFinite(ts) || ts <= 0) continue;
    if (now - ts > TOMBSTONE_MAX_AGE_MS) continue;
    deletedIds[cleanId] = ts;
  }
  return { version: 1, notes, deletedIds };
}

export function mergeNotesStores(localRaw, diskRaw, now = Date.now()) {
  const local = normalizeNotesStore(localRaw, now);
  const disk = normalizeNotesStore(diskRaw, now);

  const deletedIds = { ...disk.deletedIds };
  for (const [id, ts] of Object.entries(local.deletedIds)) {
    deletedIds[id] = Math.max(deletedIds[id] ?? 0, ts);
  }

  const byId = new Map();
  for (const note of [...disk.notes, ...local.notes]) {
    const prev = byId.get(note.id);
    if (!prev || (Number(note.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
      byId.set(note.id, note);
    }
  }

  const mergedNotes = [];
  for (const note of byId.values()) {
    const delTs = deletedIds[note.id] ?? 0;
    if (delTs > 0 && delTs >= (Number(note.updatedAt) || 0)) {
      continue;
    }
    if (delTs > 0 && (Number(note.updatedAt) || 0) > delTs) {
      delete deletedIds[note.id];
    }
    mergedNotes.push(note);
  }

  return { version: 1, notes: mergedNotes, deletedIds };
}

function normalizeBaseDir(baseDir) {
  if (typeof baseDir !== "string" || !baseDir.trim()) return "";
  return baseDir.trim().replace(/\\/g, "/").replace(/\/+$/, "");
}

export function resolveNotesDiskDir(appHomeDir) {
  const base = normalizeBaseDir(appHomeDir);
  if (!base) return "";
  return `${base}/${NOTES_DATA_REL_DIR}`;
}

export function resolveNotesDiskFilePath(appHomeDir) {
  const dir = resolveNotesDiskDir(appHomeDir);
  if (!dir) return "";
  return `${dir}/${NOTES_DISK_FILENAME}`;
}

export function resolveNotesExportDir(appHomeDir) {
  const dir = resolveNotesDiskDir(appHomeDir);
  if (!dir) return "";
  return `${dir}/exports`;
}

export function buildNotesExportFilename(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = [
    d.getFullYear(),
    pad(d.getMonth() + 1),
    pad(d.getDate()),
    "-",
    pad(d.getHours()),
    pad(d.getMinutes()),
    pad(d.getSeconds()),
  ].join("");
  return `thiscloud-notas-${stamp}.md`;
}

function formatRichContentToMarkdown(content) {
  if (typeof content !== "string" || !content) return "_(sin contenido)_";
  let out = content.replace(/\r\n/g, "\n");
  for (let i = 0; i < 6; i += 1) {
    const next = out
      .replace(/\{color:#(?:[0-9a-f]{3}|[0-9a-f]{6})\}([\s\S]*?)\{\/color\}/gi, "$1")
      .replace(/\{size:(?:sm|md|lg|xl)\}([\s\S]*?)\{\/size\}/gi, "$1")
      .replace(/__([^_\n][\s\S]*?)__/g, "<u>$1</u>");
    if (next === out) break;
    out = next;
  }
  return out;
}

function formatExportTimestamp(ts) {
  const d = new Date(Number(ts) || Date.now());
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatNotesExportMarkdown(notes, { exportedAt = Date.now(), scope = null } = {}) {
  const ordered = filterAndSortNotes(Array.isArray(notes) ? notes : [], { scope });
  const totalLabel = ordered.length === 1 ? "1 nota" : `${ordered.length} notas`;
  const scopeMeta = scope
    ? ` · Espacio: ${scope.workspaceLabel || "Espacio actual"} · Agente: ${scope.agentLabel || "Agente"}`
    : "";
  const lines = [
    "# Notas — Thiscloud Mod Herdr",
    "",
    `> Exportado: ${formatExportTimestamp(exportedAt)} · Total: ${totalLabel}${scopeMeta}`,
    "",
  ];

  if (ordered.length === 0) {
    lines.push("_(No hay notas guardadas)_", "");
    return lines.join("\n");
  }

  ordered.forEach((note, idx) => {
    const postit = getNotePostitColorSpec(note.color);
    const title = note.title?.trim() ? note.title.trim() : `Nota ${idx + 1}`;
    const heading = note.pinned ? `## ★ ${title}` : `## ${title}`;
    const meta = [
      `Color: ${postit.label}`,
      note.createdAt ? `Creada: ${formatExportTimestamp(note.createdAt)}` : null,
      note.updatedAt ? `Actualizada: ${formatExportTimestamp(note.updatedAt)}` : null,
    ].filter(Boolean).join(" · ");

    lines.push(heading, "", `_${meta}_`, "", formatRichContentToMarkdown(note.content), "");
    if (idx < ordered.length - 1) {
      lines.push("---", "");
    }
  });

  return lines.join("\n");
}

export function upsertNote(notes, patch, now = Date.now()) {
  const list = Array.isArray(notes) ? [...notes] : [];
  const normPatch = normalizeNoteEntry({ ...patch, updatedAt: now }, now);
  if (!normPatch) return list;
  const idx = list.findIndex((n) => n && n.id === normPatch.id);
  if (idx >= 0) {
    list[idx] = {
      ...list[idx],
      ...normPatch,
      createdAt: list[idx].createdAt ?? normPatch.createdAt,
      updatedAt: now,
    };
  } else {
    list.push(normPatch);
  }
  return list;
}

export function deleteNote(notes, id) {
  if (!Array.isArray(notes) || !id) return Array.isArray(notes) ? [...notes] : [];
  return notes.filter((n) => n && n.id !== id);
}

export function togglePinNote(notes, id, now = Date.now()) {
  if (!Array.isArray(notes) || !id) return Array.isArray(notes) ? [...notes] : [];
  return notes.map((n) => (n && n.id === id ? { ...n, pinned: !n.pinned, updatedAt: now } : n));
}

export function duplicateNote(notes, sourceId, { id = null, now = Date.now() } = {}) {
  const list = Array.isArray(notes) ? [...notes] : [];
  const src = list.find((n) => n && n.id === sourceId);
  if (!src) return list;
  const baseTitle = src.title?.trim() ? `${src.title.trim()} (copia)` : "Nota (copia)";
  const copy = createNote({
    id,
    title: baseTitle,
    content: src.content,
    color: src.color,
    fontSize: src.fontSize,
    fontColor: src.fontColor,
    pinned: false,
    workspaceKey: src.workspaceKey,
    agentKey: src.agentKey,
    spaceId: src.spaceId,
    sessionId: src.sessionId,
    workspaceLabel: src.workspaceLabel,
    agentLabel: src.agentLabel,
    now,
  });
  return [copy, ...list];
}


export function filterAndSortNotes(notes, { query = "", colorFilter = "all", scope = null } = {}) {
  const list = Array.isArray(notes) ? notes : [];
  const q = typeof query === "string" ? query.trim().toLowerCase() : "";
  const cf = typeof colorFilter === "string" && colorFilter !== "all" ? colorFilter.trim() : null;

  return list
    .filter((note) => {
      if (!note) return false;
      if (scope && !noteMatchesScope(note, scope)) return false;
      if (cf && note.color !== cf) return false;
      if (!q) return true;
      const hayTitle = String(note.title ?? "").toLowerCase();
      const hayBody = stripRichTextToPlain(String(note.content ?? "")).toLowerCase();
      return hayTitle.includes(q) || hayBody.includes(q);
    })
    .sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      const ca = Number(a.createdAt) || 0;
      const cb = Number(b.createdAt) || 0;
      if (ca !== cb) return ca - cb;
      return String(a.id).localeCompare(String(b.id));
    });
}


export function formatNoteRelativeTime(timestamp, now = Date.now()) {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 45) return "ahora";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `hace ${diffMin}m`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `hace ${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `hace ${diffDays}d`;
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}`;
}

