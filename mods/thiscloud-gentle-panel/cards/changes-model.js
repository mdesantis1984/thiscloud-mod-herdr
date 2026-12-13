const DEFAULT_VISIBLE_FILES = 6;

const STATUS_META = {
  modified: { badge: "M", tone: "working", priority: 1 },
  added: { badge: "A", tone: "done", priority: 2 },
  deleted: { badge: "D", tone: "blocked", priority: 3 },
  renamed: { badge: "R", tone: "accent", priority: 4 },
  copied: { badge: "C", tone: "accent", priority: 5 },
  conflict: { badge: "!", tone: "blocked", priority: 0 },
  untracked: { badge: "?", tone: "muted", priority: 6 },
};

function resolveStatusMeta(status) {
  const key = typeof status === "string" ? status.trim().toLowerCase() : "";
  if (STATUS_META[key]) return STATUS_META[key];
  if (key.startsWith("mod")) return STATUS_META.modified;
  if (key.startsWith("add")) return STATUS_META.added;
  if (key.startsWith("del")) return STATUS_META.deleted;
  if (key.startsWith("ren")) return STATUS_META.renamed;
  if (key.startsWith("untrack")) return STATUS_META.untracked;
  if (key.includes("conflict")) return STATUS_META.conflict;
  return { badge: "M", tone: "muted", priority: 5 };
}

function splitPathParts(relPath) {
  const clean = typeof relPath === "string" ? relPath.trim() : "";
  const slashIdx = clean.lastIndexOf("/");
  if (slashIdx === -1) {
    return { dir: "", name: clean };
  }
  return {
    dir: clean.slice(0, slashIdx + 1),
    name: clean.slice(slashIdx + 1),
  };
}

function shortRootName(root) {
  if (typeof root !== "string" || !root.trim()) return "worktree";
  const parts = root.replace(/\/+$/, "").split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : root;
}

function formatFilesCount(count) {
  const n = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
  return n === 1 ? "1 file" : `${n} files`;
}

/**
 * Pure view-model builder for Card 3 (`Changes`), fed by Gentle Shell `desktop-feed/v1`.
 */
export function buildChangesCardModel(snapshot, opts = {}) {
  const showAll = Boolean(opts?.showAll);
  const maxVisible = Number.isInteger(opts?.maxVisible) && opts.maxVisible > 0
    ? opts.maxVisible
    : DEFAULT_VISIBLE_FILES;

  const branch = typeof snapshot?.project?.branch === "string" && snapshot.project.branch.trim()
    ? snapshot.project.branch.trim()
    : null;

  if (!snapshot) {
    return {
      title: "Changes",
      statusLabel: "idle",
      branch: null,
      isScanning: false,
      isClean: true,
      totalFiles: 0,
      addedText: "+0",
      deletedText: "-0",
      hasAdditions: false,
      hasDeletions: false,
      visibleFiles: [],
      hiddenCount: 0,
      worktrees: [],
      truncated: false,
      emptyText: "No active session",
    };
  }

  const rawChanges = snapshot.changes;
  if (!rawChanges || typeof rawChanges !== "object") {
    return {
      title: "Changes",
      statusLabel: "scanning",
      branch,
      isScanning: true,
      isClean: false,
      totalFiles: 0,
      addedText: "+0",
      deletedText: "-0",
      hasAdditions: false,
      hasDeletions: false,
      visibleFiles: [],
      hiddenCount: 0,
      worktrees: [],
      truncated: false,
      emptyText: "Scanning git working tree…",
    };
  }

  const rawFiles = Array.isArray(rawChanges.files) ? rawChanges.files : [];
  const rawSummary = rawChanges.summary && typeof rawChanges.summary === "object" ? rawChanges.summary : null;
  const totalFiles = Number.isFinite(rawSummary?.files) ? rawSummary.files : rawFiles.length;
  const totalAdded = Number.isFinite(rawSummary?.added) ? rawSummary.added : 0;
  const totalDeleted = Number.isFinite(rawSummary?.deleted) ? rawSummary.deleted : 0;

  const normalizedFiles = rawFiles
    .filter((f) => f && typeof f.path === "string" && f.path.trim())
    .map((f, idx) => {
      const meta = resolveStatusMeta(f.status);
      const added = typeof f.added === "number" && Number.isFinite(f.added) ? f.added : null;
      const deleted = typeof f.deleted === "number" && Number.isFinite(f.deleted) ? f.deleted : null;
      const { dir, name } = splitPathParts(f.path);
      return {
        path: f.path.trim(),
        dir,
        name,
        status: typeof f.status === "string" ? f.status : "modified",
        badge: meta.badge,
        tone: meta.tone,
        priority: meta.priority,
        originalIndex: idx,
        added,
        deleted,
        addedText: added !== null && added > 0 ? `+${added}` : null,
        deletedText: deleted !== null && deleted > 0 ? `-${deleted}` : null,
        isBinaryOrUncounted: added === null && deleted === null,
      };
    })
    .sort((a, b) => a.priority - b.priority || a.originalIndex - b.originalIndex);

  const visibleFiles = showAll ? normalizedFiles : normalizedFiles.slice(0, maxVisible);
  const hiddenCount = Math.max(0, normalizedFiles.length - visibleFiles.length);

  const rawWorktrees = Array.isArray(rawChanges.worktrees) ? rawChanges.worktrees : [];
  const worktrees = rawWorktrees
    .filter((w) => w && typeof w.root === "string" && w.root.trim())
    .map((w) => {
      const name = shortRootName(w.root);
      const wtBranch = typeof w.branch === "string" && w.branch.trim() ? w.branch.trim() : null;
      return {
        root: w.root.trim(),
        name,
        branch: wtBranch,
        label: wtBranch || name,
        files: Number.isFinite(w.files) ? w.files : 0,
        filesLabel: formatFilesCount(w.files),
      };
    });

  const isClean = totalFiles === 0 && normalizedFiles.length === 0;

  return {
    title: "Changes",
    statusLabel: isClean ? "clean" : formatFilesCount(totalFiles),
    branch,
    isScanning: false,
    isClean,
    totalFiles,
    addedText: `+${totalAdded}`,
    deletedText: `-${totalDeleted}`,
    hasAdditions: totalAdded > 0,
    hasDeletions: totalDeleted > 0,
    visibleFiles,
    hiddenCount,
    worktrees,
    truncated: Boolean(rawChanges.truncated),
    emptyText: isClean ? "Working tree clean" : null,
  };
}
