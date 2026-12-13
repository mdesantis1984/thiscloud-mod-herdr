const STATUS_BADGE = {
  modified: { badge: "M", tone: "working", priority: 1 },
  added: { badge: "A", tone: "done", priority: 2 },
  deleted: { badge: "D", tone: "blocked", priority: 3 },
  renamed: { badge: "R", tone: "accent", priority: 4 },
  copied: { badge: "C", tone: "accent", priority: 5 },
  conflict: { badge: "!", tone: "blocked", priority: 0 },
  untracked: { badge: "?", tone: "muted", priority: 6 },
};

function resolveStatus(status) {
  const key = typeof status === "string" ? status.trim().toLowerCase() : "";
  if (STATUS_BADGE[key]) return STATUS_BADGE[key];
  if (key.startsWith("mod")) return STATUS_BADGE.modified;
  if (key.startsWith("add")) return STATUS_BADGE.added;
  if (key.startsWith("del")) return STATUS_BADGE.deleted;
  if (key.startsWith("ren")) return STATUS_BADGE.renamed;
  if (key.startsWith("untrack")) return STATUS_BADGE.untracked;
  if (key.includes("conflict")) return STATUS_BADGE.conflict;
  return { badge: "M", tone: "muted", priority: 5 };
}

function isUntracked(file) {
  const s = typeof file?.status === "string" ? file.status.trim().toLowerCase() : "";
  return s === "untracked" || s === "?";
}

function createDirNode(name, key) {
  return {
    kind: "dir",
    name,
    label: name,
    key,
    dirs: new Map(),
    files: [],
    fileCount: 0,
    added: 0,
    deleted: 0,
  };
}

function finalizeDirNode(dir) {
  const childDirs = [...dir.dirs.values()].map(finalizeDirNode);
  const childFiles = [...dir.files].sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));

  // Compress single-child folder chains (e.g. "Proxmox-Homelab" -> "runbooks" => "Proxmox-Homelab/runbooks")
  if (dir.key !== "" && childDirs.length === 1 && childFiles.length === 0) {
    const only = childDirs[0];
    return {
      ...only,
      label: `${dir.label}/${only.label}`,
      key: only.key,
    };
  }

  childDirs.sort((a, b) => {
    const aHasTracked = a.trackedCount > 0 ? 0 : 1;
    const bHasTracked = b.trackedCount > 0 ? 0 : 1;
    if (aHasTracked !== bHasTracked) return aHasTracked - bHasTracked;
    return a.label.localeCompare(b.label);
  });

  const children = [...childDirs, ...childFiles];
  let fileCount = childFiles.length;
  let trackedCount = childFiles.filter((f) => !f.isUntracked).length;
  let added = childFiles.reduce((sum, f) => sum + (f.added ?? 0), 0);
  let deleted = childFiles.reduce((sum, f) => sum + (f.deleted ?? 0), 0);

  for (const sub of childDirs) {
    fileCount += sub.fileCount;
    trackedCount += sub.trackedCount;
    added += sub.added;
    deleted += sub.deleted;
  }

  return {
    kind: "dir",
    key: dir.key,
    label: dir.label,
    fileCount,
    trackedCount,
    added,
    deleted,
    children,
  };
}

/**
 * Builds a compressed hierarchical folder tree of changed files with tracked/untracked counts.
 */
export function buildChangesTree(rawFiles, opts = {}) {
  const filter = opts?.filter === "tracked" || opts?.filter === "untracked" ? opts.filter : "all";
  const valid = Array.isArray(rawFiles)
    ? rawFiles.filter((f) => f && typeof f.path === "string" && f.path.trim())
    : [];

  let trackedTotal = 0;
  let untrackedTotal = 0;
  for (const f of valid) {
    if (isUntracked(f)) untrackedTotal += 1;
    else trackedTotal += 1;
  }

  const filtered = valid.filter((f) => {
    if (filter === "tracked") return !isUntracked(f);
    if (filter === "untracked") return isUntracked(f);
    return true;
  });

  const root = createDirNode("", "");
  for (const f of filtered) {
    const cleanPath = f.path.trim().replace(/^\/+/, "");
    const segments = cleanPath.split("/").filter(Boolean);
    if (!segments.length) continue;

    let cursor = root;
    let prefix = "";
    for (let i = 0; i < segments.length - 1; i += 1) {
      const seg = segments[i];
      prefix = prefix ? `${prefix}/${seg}` : seg;
      let next = cursor.dirs.get(seg);
      if (!next) {
        next = createDirNode(seg, prefix);
        cursor.dirs.set(seg, next);
      }
      cursor = next;
    }

    const fileName = segments[segments.length - 1];
    const meta = resolveStatus(f.status);
    const added = typeof f.added === "number" && Number.isFinite(f.added) ? f.added : null;
    const deleted = typeof f.deleted === "number" && Number.isFinite(f.deleted) ? f.deleted : null;
    cursor.files.push({
      kind: "file",
      key: cleanPath,
      path: cleanPath,
      name: fileName,
      status: typeof f.status === "string" ? f.status : "modified",
      badge: meta.badge,
      tone: meta.tone,
      priority: meta.priority,
      isUntracked: isUntracked(f),
      added,
      deleted,
      addedText: added !== null && added > 0 ? `+${added}` : null,
      deletedText: deleted !== null && deleted > 0 ? `-${deleted}` : null,
      isBinaryOrUncounted: added === null && deleted === null,
    });
  }

  const finalized = finalizeDirNode(root);
  return {
    filter,
    counts: {
      all: valid.length,
      tracked: trackedTotal,
      untracked: untrackedTotal,
    },
    nodes: finalized.children,
  };
}

/**
 * Flattens visible tree nodes into renderable rows respecting collapsed folder keys.
 */
export function flattenChangesTree(nodes, collapsedDirs = new Set(), depth = 0, out = []) {
  if (!Array.isArray(nodes)) return out;
  for (const node of nodes) {
    if (node.kind === "dir") {
      const collapsed = Boolean(collapsedDirs?.has?.(node.key));
      out.push({
        kind: "dir",
        key: node.key,
        label: node.label,
        depth,
        collapsed,
        fileCount: node.fileCount,
      });
      if (!collapsed && Array.isArray(node.children)) {
        flattenChangesTree(node.children, collapsedDirs, depth + 1, out);
      }
    } else if (node.kind === "file") {
      out.push({
        ...node,
        depth,
      });
    }
  }
  return out;
}
