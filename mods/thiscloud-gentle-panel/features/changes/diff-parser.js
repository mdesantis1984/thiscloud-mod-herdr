const DEFAULT_MAX_DIFF_ROWS = 1200;

export const DIFF_INSPECTOR_SIZE_LIMITS = {
  minWidth: 700,
  maxWidth: 1800,
  minHeight: 420,
  maxHeight: 1050,
  defaultWidth: 1080,
  defaultHeight: 680,
  expandedWidth: 1440,
  expandedHeight: 880,
};

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

function flushPendingChanges(delBuf, addBuf, sideBySide, maxRows, truncatedRef) {
  const maxLen = Math.max(delBuf.length, addBuf.length);
  for (let i = 0; i < maxLen; i += 1) {
    if (sideBySide.length >= maxRows) {
      truncatedRef.value = true;
      break;
    }
    const left = i < delBuf.length ? delBuf[i] : null;
    const right = i < addBuf.length ? addBuf[i] : null;
    const kind = left && right ? "change" : left ? "del" : "add";
    sideBySide.push({ kind, left, right });
  }
  delBuf.length = 0;
  addBuf.length = 0;
}

/**
 * Parses a git unified diff string into aligned side-by-side rows and unified rows.
 */
export function parseUnifiedDiff(diffText, opts = {}) {
  const maxRows = Number.isInteger(opts?.maxRows) && opts.maxRows > 0
    ? opts.maxRows
    : DEFAULT_MAX_DIFF_ROWS;

  if (typeof diffText !== "string" || !diffText.trim()) {
    return {
      isBinary: false,
      added: 0,
      deleted: 0,
      truncated: false,
      sideBySide: [],
      unified: [],
      rawDiff: typeof diffText === "string" ? diffText : "",
    };
  }

  if (/^Binary files .+ differ$/m.test(diffText) || /^GIT binary patch$/m.test(diffText)) {
    return {
      isBinary: true,
      added: 0,
      deleted: 0,
      truncated: false,
      sideBySide: [],
      unified: [],
      rawDiff: diffText,
    };
  }

  const lines = diffText.split("\n");
  const sideBySide = [];
  const unified = [];
  const delBuf = [];
  const addBuf = [];
  const truncatedRef = { value: false };

  let inHunk = false;
  let oldLine = 0;
  let newLine = 0;
  let added = 0;
  let deleted = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (i === lines.length - 1 && line === "") break;

    const hunkMatch = line.match(HUNK_HEADER_RE);
    if (hunkMatch) {
      flushPendingChanges(delBuf, addBuf, sideBySide, maxRows, truncatedRef);
      inHunk = true;
      oldLine = Number.parseInt(hunkMatch[1], 10);
      newLine = Number.parseInt(hunkMatch[3], 10);
      const headerText = line.trim();
      if (sideBySide.length < maxRows) {
        sideBySide.push({ kind: "hunk", hunkHeader: headerText, left: null, right: null });
      } else {
        truncatedRef.value = true;
      }
      if (unified.length < maxRows) {
        unified.push({ kind: "hunk", oldLineNo: null, newLineNo: null, text: headerText });
      }
      continue;
    }

    if (!inHunk) continue;
    if (line.startsWith("\\ No newline at end of file")) continue;

    if (line.startsWith("-")) {
      const text = line.slice(1);
      deleted += 1;
      delBuf.push({ lineNo: oldLine, text, kind: "del" });
      if (unified.length < maxRows) {
        unified.push({ kind: "del", oldLineNo: oldLine, newLineNo: null, text });
      } else {
        truncatedRef.value = true;
      }
      oldLine += 1;
      continue;
    }

    if (line.startsWith("+")) {
      const text = line.slice(1);
      added += 1;
      addBuf.push({ lineNo: newLine, text, kind: "add" });
      if (unified.length < maxRows) {
        unified.push({ kind: "add", oldLineNo: null, newLineNo: newLine, text });
      } else {
        truncatedRef.value = true;
      }
      newLine += 1;
      continue;
    }

    if (line.startsWith(" ")) {
      flushPendingChanges(delBuf, addBuf, sideBySide, maxRows, truncatedRef);
      const text = line.slice(1);
      if (sideBySide.length < maxRows) {
        sideBySide.push({
          kind: "context",
          left: { lineNo: oldLine, text, kind: "context" },
          right: { lineNo: newLine, text, kind: "context" },
        });
      } else {
        truncatedRef.value = true;
      }
      if (unified.length < maxRows) {
        unified.push({ kind: "context", oldLineNo: oldLine, newLineNo: newLine, text });
      }
      oldLine += 1;
      newLine += 1;
    }
  }

  flushPendingChanges(delBuf, addBuf, sideBySide, maxRows, truncatedRef);

  return {
    isBinary: false,
    added,
    deleted,
    truncated: truncatedRef.value,
    sideBySide,
    unified,
    rawDiff: diffText,
  };
}

/**
 * Builds side-by-side, unified, and valid `.diff` output for a brand-new untracked text file.
 */
export function buildUntrackedDiffModel(fileText, relPath = "new-file", opts = {}) {
  const maxRows = Number.isInteger(opts?.maxRows) && opts.maxRows > 0
    ? opts.maxRows
    : DEFAULT_MAX_DIFF_ROWS;

  if (typeof fileText !== "string") {
    return { isBinary: false, added: 0, deleted: 0, truncated: false, sideBySide: [], unified: [], rawDiff: "" };
  }

  if (fileText.includes("\0")) {
    return { isBinary: true, added: 0, deleted: 0, truncated: false, sideBySide: [], unified: [], rawDiff: "" };
  }

  const rawLines = fileText.length === 0 ? [] : fileText.split("\n");
  if (rawLines.length > 0 && rawLines[rawLines.length - 1] === "") {
    rawLines.pop();
  }

  const total = rawLines.length;
  const hunkHeader = `@@ -0,0 +1,${total} @@ (nuevo archivo)`;
  const sideBySide = [{ kind: "hunk", hunkHeader, left: null, right: null }];
  const unified = [{ kind: "hunk", oldLineNo: null, newLineNo: null, text: hunkHeader }];
  let truncated = false;

  for (let i = 0; i < rawLines.length; i += 1) {
    const lineNo = i + 1;
    const text = rawLines[i];
    if (sideBySide.length >= maxRows) {
      truncated = true;
      break;
    }
    sideBySide.push({ kind: "add", left: null, right: { lineNo, text, kind: "add" } });
    unified.push({ kind: "add", oldLineNo: null, newLineNo: lineNo, text });
  }

  const diffBody = rawLines.map((l) => `+${l}`).join("\n");
  const rawDiff = total > 0
    ? `--- /dev/null\n+++ b/${relPath}\n@@ -0,0 +1,${total} @@\n${diffBody}\n`
    : `--- /dev/null\n+++ b/${relPath}\n`;

  return {
    isBinary: false,
    added: total,
    deleted: 0,
    truncated,
    sideBySide,
    unified,
    rawDiff,
  };
}

/**
 * Maps a `git status --porcelain=v1` line into a clean human-readable stage badge.
 */
export function parsePorcelainStageState(porcelainLine) {
  if (typeof porcelainLine !== "string" || porcelainLine.length < 2) return null;
  const x = porcelainLine[0];
  const y = porcelainLine[1];
  if (x === "?" && y === "?") return "untracked";
  if (x === "U" || y === "U" || (x === "A" && y === "A") || (x === "D" && y === "D")) return "conflict";
  const hasStaged = x !== " " && x !== "?";
  const hasUnstaged = y !== " " && y !== "?";
  if (hasStaged && hasUnstaged) return "staged + unstaged";
  if (x === "D" || y === "D") return "deleted";
  if (hasStaged) return "staged";
  if (hasUnstaged) return "unstaged";
  return null;
}

export function clampDiffInspectorSize(width, height) {
  const wNum = Number.isFinite(width) ? Math.round(width) : DIFF_INSPECTOR_SIZE_LIMITS.defaultWidth;
  const hNum = Number.isFinite(height) ? Math.round(height) : DIFF_INSPECTOR_SIZE_LIMITS.defaultHeight;
  return {
    width: Math.min(DIFF_INSPECTOR_SIZE_LIMITS.maxWidth, Math.max(DIFF_INSPECTOR_SIZE_LIMITS.minWidth, wNum)),
    height: Math.min(DIFF_INSPECTOR_SIZE_LIMITS.maxHeight, Math.max(DIFF_INSPECTOR_SIZE_LIMITS.minHeight, hNum)),
  };
}

export function computeResizedDiffSize(start, dx, dy, axis = "se") {
  const baseW = Number.isFinite(start?.width) ? start.width : DIFF_INSPECTOR_SIZE_LIMITS.defaultWidth;
  const baseH = Number.isFinite(start?.height) ? start.height : DIFF_INSPECTOR_SIZE_LIMITS.defaultHeight;
  const nextW = axis === "e" || axis === "se" ? baseW + (Number.isFinite(dx) ? dx : 0) : baseW;
  const nextH = axis === "s" || axis === "se" ? baseH + (Number.isFinite(dy) ? dy : 0) : baseH;
  return clampDiffInspectorSize(nextW, nextH);
}

/**
 * Parses an SSH or HTTPS GitHub remote URL into normalized `{ owner, repo, slug, webUrl }`.
 * Strips any embedded credentials and rejects non-GitHub hosts.
 */
export function parseGitHubRemote(remoteUrl) {
  if (typeof remoteUrl !== "string") return null;
  const trimmed = remoteUrl.trim();
  if (!trimmed) return null;

  let pathPart = null;
  const scpMatch = trimmed.match(/^git@github\.com:([^/]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  if (scpMatch) {
    pathPart = [scpMatch[1], scpMatch[2]];
  } else {
    const urlMatch = trimmed.match(/^(?:https?|ssh):\/\/(?:[^@/\s]+@)?github\.com\/([^/]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
    if (urlMatch) {
      pathPart = [urlMatch[1], urlMatch[2]];
    }
  }
  if (!pathPart) return null;
  const [owner, repo] = pathPart;
  if (!owner || !repo || /[\s?#]/.test(owner) || /[\s?#]/.test(repo)) return null;
  return {
    owner,
    repo,
    slug: `${owner}/${repo}`,
    webUrl: `https://github.com/${owner}/${repo}`,
  };
}

/**
 * Builds a safe GitHub blob URL for a tracked file on a branch.
 */
export function buildGitHubBlobUrl(remoteInfo, branch, relPath) {
  if (!remoteInfo?.webUrl || typeof branch !== "string" || !branch.trim() || typeof relPath !== "string" || !relPath.trim()) {
    return null;
  }
  const encodedBranch = branch.trim().split("/").map((seg) => encodeURIComponent(seg)).join("/");
  const encodedPath = relPath.trim().replace(/^\/+/, "").split("/").map((seg) => encodeURIComponent(seg)).join("/");
  return `${remoteInfo.webUrl}/blob/${encodedBranch}/${encodedPath}`;
}

/**
 * Parses `git rev-list --left-right --count @{u}...HEAD` output (`<behind>\t<ahead>`).
 */
export function parseAheadBehind(stdout) {
  if (typeof stdout !== "string" || !stdout.trim()) return null;
  const parts = stdout.trim().split(/\s+/);
  if (parts.length < 2) return null;
  const behind = Number.parseInt(parts[0], 10);
  const ahead = Number.parseInt(parts[1], 10);
  if (!Number.isFinite(behind) || !Number.isFinite(ahead) || behind < 0 || ahead < 0) return null;
  if (ahead === 0 && behind === 0) return { behind: 0, ahead: 0, label: "al día" };
  const tokens = [];
  if (ahead > 0) tokens.push(`↑${ahead}`);
  if (behind > 0) tokens.push(`↓${behind}`);
  return { behind, ahead, label: tokens.join(" ") };
}

/**
 * Returns the parent directory of an absolute POSIX path.
 */
export function resolveParentDir(absPath) {
  if (typeof absPath !== "string" || !absPath.trim()) return null;
  const clean = absPath.trim().replace(/\/+$/, "");
  const idx = clean.lastIndexOf("/");
  if (idx < 0) return null;
  return idx === 0 ? "/" : clean.slice(0, idx);
}

/**
 * Aggregates total files, added lines, and deleted lines across the repo change list.
 */
export function summarizeRepoChanges(files) {
  const list = Array.isArray(files) ? files : [];
  let added = 0;
  let deleted = 0;
  for (const f of list) {
    if (typeof f?.added === "number" && Number.isFinite(f.added)) added += f.added;
    if (typeof f?.deleted === "number" && Number.isFinite(f.deleted)) deleted += f.deleted;
  }
  return { fileCount: list.length, added, deleted };
}
