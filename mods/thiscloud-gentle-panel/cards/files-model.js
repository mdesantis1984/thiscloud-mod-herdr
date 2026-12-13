import { resolveFileIcon } from "./file-icons.js";

const MAX_VISIBLE_ROWS = 400;
const MAX_SEARCH_RESULTS = 80;

export const FILE_VIEWER_SIZE_LIMITS = {
  minWidth: 560,
  maxWidth: 1700,
  minHeight: 380,
  maxHeight: 1020,
  defaultWidth: 940,
  defaultHeight: 660,
  expandedWidth: 1340,
  expandedHeight: 840,
};

export function clampFileViewerSize(width, height) {
  const wNum = Number.isFinite(width) ? Math.round(width) : FILE_VIEWER_SIZE_LIMITS.defaultWidth;
  const hNum = Number.isFinite(height) ? Math.round(height) : FILE_VIEWER_SIZE_LIMITS.defaultHeight;
  return {
    width: Math.min(FILE_VIEWER_SIZE_LIMITS.maxWidth, Math.max(FILE_VIEWER_SIZE_LIMITS.minWidth, wNum)),
    height: Math.min(FILE_VIEWER_SIZE_LIMITS.maxHeight, Math.max(FILE_VIEWER_SIZE_LIMITS.minHeight, hNum)),
  };
}

export function computeResizedFileViewerSize(start, dx, dy, axis = "se") {
  const baseW = Number.isFinite(start?.width) ? start.width : FILE_VIEWER_SIZE_LIMITS.defaultWidth;
  const baseH = Number.isFinite(start?.height) ? start.height : FILE_VIEWER_SIZE_LIMITS.defaultHeight;
  const nextW = axis === "e" || axis === "se" ? baseW + (Number.isFinite(dx) ? dx : 0) : baseW;
  const nextH = axis === "s" || axis === "se" ? baseH + (Number.isFinite(dy) ? dy : 0) : baseH;
  return clampFileViewerSize(nextW, nextH);
}

/**
 * Builds direct file status marks and ancestor directory dirty flags from `snapshot.changes.files`.
 */
export function propagateGitMarks(changeFiles) {
  const fileMarks = new Map();
  const dirMarks = new Set();
  if (!Array.isArray(changeFiles)) return { fileMarks, dirMarks };

  for (const f of changeFiles) {
    const cleanPath = typeof f?.path === "string" ? f.path.trim().replace(/^\/+/, "") : "";
    if (!cleanPath) continue;
    fileMarks.set(cleanPath, typeof f.status === "string" ? f.status : "modified");
    const parts = cleanPath.split("/").filter(Boolean);
    let prefix = "";
    for (let i = 0; i < parts.length - 1; i += 1) {
      prefix = prefix ? `${prefix}/${parts[i]}` : parts[i];
      dirMarks.add(prefix);
    }
  }
  return { fileMarks, dirMarks };
}

/**
 * Validates a user-typed relative file/folder name (allows nested segments like `src/utils/foo.ts`,
 * rejects empty names, `..`, leading `/`, or control characters).
 */
export function validateEntryName(rawName) {
  if (typeof rawName !== "string") return { ok: false, error: "Nombre inválido" };
  const trimmed = rawName.trim().replace(/\/+$/, "");
  if (!trimmed) return { ok: false, error: "Ingresá un nombre" };
  if (trimmed.startsWith("/") || trimmed.startsWith("\\")) {
    return { ok: false, error: "Usá una ruta relativa (sin / al inicio)" };
  }
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    return { ok: false, error: "El nombre contiene caracteres de control" };
  }
  const segments = trimmed.split("/").filter((s) => s.length > 0);
  if (segments.length === 0) return { ok: false, error: "Ingresá un nombre" };
  for (const seg of segments) {
    if (seg === "." || seg === ".." || seg.includes("\\")) {
      return { ok: false, error: "Segmento de ruta inválido (no uses '..')" };
    }
  }
  return { ok: true, value: segments.join("/") };
}

/**
 * Generates a collision-free duplicate path (`foo copy.ts`, `foo copy 2.ts`, `docs copy`).
 */
export function computeDuplicateName(relPath, existingPaths = new Set()) {
  const clean = typeof relPath === "string" ? relPath.trim().replace(/\/+$/, "") : "";
  if (!clean) return "";
  const slashIdx = clean.lastIndexOf("/");
  const dir = slashIdx >= 0 ? clean.slice(0, slashIdx) : "";
  const base = slashIdx >= 0 ? clean.slice(slashIdx + 1) : clean;
  const dotIdx = base.lastIndexOf(".");
  const hasExt = dotIdx > 0;
  const stem = hasExt ? base.slice(0, dotIdx) : base;
  const ext = hasExt ? base.slice(dotIdx) : "";

  const makeCandidate = (n) => {
    const suffix = n === 1 ? " copy" : ` copy ${n}`;
    const nextBase = `${stem}${suffix}${ext}`;
    return dir ? `${dir}/${nextBase}` : nextBase;
  };

  for (let n = 1; n <= 999; n += 1) {
    const candidate = makeCandidate(n);
    if (!existingPaths.has(candidate)) return candidate;
  }
  return makeCandidate(Date.now());
}

function sortEntries(entries) {
  return [...entries].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
}

function parentDirOf(relPath) {
  const idx = relPath.lastIndexOf("/");
  return idx >= 0 ? relPath.slice(0, idx) : "";
}

/**
 * Builds renderable file tree rows OR flat search result rows with color-coded tech icons,
 * `.gitignore` filtering, muted dotfiles, and propagated Git dirty markers.
 */
export function buildFilesTreeRows({
  entriesByDir,
  expandedDirs = new Set(),
  ignoredPaths = new Set(),
  showIgnored = false,
  fileMarks = new Map(),
  dirMarks = new Set(),
  searchQuery = "",
  allIndexedFiles = [],
}) {
  const query = typeof searchQuery === "string" ? searchQuery.trim().toLowerCase() : "";

  if (query) {
    const pool = Array.isArray(allIndexedFiles) ? allIndexedFiles : [];
    const results = [];
    for (const rawPath of pool) {
      if (results.length >= MAX_SEARCH_RESULTS) break;
      const clean = typeof rawPath === "string" ? rawPath.trim().replace(/^\/+/, "") : "";
      if (!clean) continue;
      if (!clean.toLowerCase().includes(query)) continue;
      const ignored = ignoredPaths.has(clean);
      if (ignored && !showIgnored) continue;
      const name = clean.split("/").pop() || clean;
      const dir = parentDirOf(clean);
      const gitStatus = fileMarks.get(clean) ?? null;
      const iconInfo = resolveFileIcon(name, false, false);
      results.push({
        path: clean,
        name,
        dirLabel: dir,
        dir: false,
        depth: 0,
        open: false,
        ignored,
        hidden: name.startsWith("."),
        dirty: Boolean(gitStatus),
        gitStatus,
        icon: iconInfo.icon,
        iconColor: iconInfo.color,
        iconBadge: iconInfo.badge,
        iconLabel: iconInfo.label,
        isSearchResult: true,
      });
    }
    return results;
  }

  const out = [];
  const walk = (prefix, depth, parentIgnored) => {
    if (out.length >= MAX_VISIBLE_ROWS || depth > 24) return;
    const list = entriesByDir?.get?.(prefix);
    if (!Array.isArray(list)) return;

    for (const entry of sortEntries(list)) {
      if (out.length >= MAX_VISIBLE_ROWS) break;
      if (!entry?.name || entry.name === ".git") continue;
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const ignored = parentIgnored || ignoredPaths.has(relPath);
      if (ignored && !showIgnored) continue;

      const isDir = Boolean(entry.dir);
      const open = isDir && expandedDirs.has(relPath);
      const gitStatus = isDir ? null : (fileMarks.get(relPath) ?? null);
      const dirty = isDir ? dirMarks.has(relPath) : Boolean(gitStatus);
      const iconInfo = resolveFileIcon(entry.name, isDir, open);

      out.push({
        path: relPath,
        name: entry.name,
        dirLabel: prefix,
        dir: isDir,
        depth,
        open,
        ignored,
        hidden: entry.name.startsWith("."),
        dirty,
        gitStatus,
        icon: iconInfo.icon,
        iconColor: iconInfo.color,
        iconBadge: iconInfo.badge,
        iconLabel: iconInfo.label,
        isSearchResult: false,
      });

      if (isDir && open) {
        walk(relPath, depth + 1, ignored);
      }
    }
  };

  walk("", 0, false);
  return out;
}
