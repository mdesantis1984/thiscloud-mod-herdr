/**
 * Pure model for partitioning and sorting spaces into Active (has live agents)
 * and Inactive (no live agents) groups for `thiscloud-sidebar`.
 */

export const HIDE_INACTIVE_SHARED_KEY = "thiscloud.sidebar.hideInactive.v1";
export const HIDE_INACTIVE_STORAGE_KEY = "thiscloud.sidebar.hideInactive.v1";

const LEADING_EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

export function normalizeHideInactiveValue(value) {
  if (value === true) return true;
  if (value === false) return false;
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === "true" || trimmed === "1") return true;
    if (trimmed === "false" || trimmed === "0") return false;
  }
  return false;
}

export function readHideInactivePreference(sharedValue, storedRaw) {
  if (typeof sharedValue === "boolean") return sharedValue;
  if (typeof storedRaw === "string" && storedRaw.trim()) {
    try {
      const parsed = JSON.parse(storedRaw);
      if (typeof parsed === "boolean") return parsed;
      return normalizeHideInactiveValue(parsed);
    } catch {
      return normalizeHideInactiveValue(storedRaw);
    }
  }
  return false;
}

/**
 * Returns the set of space IDs that currently have at least one active agent.
 * Matches Herdr's `agents()` list 1:1, with defensive fallback to tab membership.
 */
export function collectActiveSpaceIds(agentList, spaceList = []) {
  const activeIds = new Set();
  if (!Array.isArray(agentList) || agentList.length === 0) return activeIds;

  const spaceByTab = new Map();
  if (Array.isArray(spaceList)) {
    for (const sp of spaceList) {
      if (!sp || typeof sp.id !== "string" || !sp.id) continue;
      for (const tab of sp.tabs ?? []) {
        if (tab && typeof tab.id === "string" && tab.id) {
          spaceByTab.set(tab.id, sp.id);
        }
      }
    }
  }

  for (const agent of agentList) {
    if (!agent || typeof agent !== "object") continue;
    if (typeof agent.space === "string" && agent.space.trim()) {
      activeIds.add(agent.space);
      continue;
    }
    if (typeof agent.tab === "string" && agent.tab) {
      const resolved = spaceByTab.get(agent.tab);
      if (resolved) activeIds.add(resolved);
    }
  }
  return activeIds;
}

function sortableLabel(name) {
  if (typeof name !== "string") return "";
  const trimmed = name.trim();
  const emoji = LEADING_EMOJI.exec(trimmed)?.[0];
  const stripped = emoji ? trimmed.slice(emoji.length).trim() : trimmed;
  return stripped || trimmed;
}

function compareNatural(a, b) {
  const partsA = a.split(/(\d+)/);
  const partsB = b.split(/(\d+)/);
  const len = Math.min(partsA.length, partsB.length);
  for (let i = 0; i < len; i += 1) {
    const segA = partsA[i];
    const segB = partsB[i];
    if (segA === segB) continue;
    const isNumA = /^\d+$/.test(segA);
    const isNumB = /^\d+$/.test(segB);
    if (isNumA && isNumB) {
      const diff = Number(segA) - Number(segB);
      if (diff !== 0) return diff;
      if (segA.length !== segB.length) return segA.length - segB.length;
    } else {
      return segA < segB ? -1 : 1;
    }
  }
  return partsA.length - partsB.length;
}

export function compareSpaceRows(a, b) {
  const labelA = sortableLabel(a?.w?.name).toLowerCase();
  const labelB = sortableLabel(b?.w?.name).toLowerCase();
  const cmp = compareNatural(labelA, labelB);
  if (cmp !== 0) return cmp;
  const rawA = String(a?.w?.name ?? "").toLowerCase();
  const rawB = String(b?.w?.name ?? "").toLowerCase();
  const rawCmp = compareNatural(rawA, rawB);
  if (rawCmp !== 0) return rawCmp;
  const idA = String(a?.w?.id ?? "");
  const idB = String(b?.w?.id ?? "");
  return idA < idB ? -1 : idA > idB ? 1 : 0;
}

function normalizeSearchText(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function rowMatchesQuery(row, normQuery) {
  if (!normQuery) return true;
  const folderBase = typeof row?.w?.folder === "string"
    ? row.w.folder.replace(/\/+$/, "").split("/").pop() ?? ""
    : "";
  const haystack = [row?.w?.name, row?.g?.name, row?.g?.branch, folderBase]
    .filter(Boolean)
    .map(normalizeSearchText);
  return haystack.some((text) => text.includes(normQuery));
}

/**
 * Partitions ordered space rows (with optional nested `tree: true` worktree rows
 * immediately following their main checkout) into deterministically sorted
 * `active` and `inactive` groups. When `query` is non-empty, matches both active
 * and inactive spaces regardless of `hideInactive`.
 */
export function partitionAndSortSpaces(rows, activeSpaceIds, { hideInactive = false, query = "" } = {}) {
  const input = Array.isArray(rows) ? rows : [];
  const activeSet = activeSpaceIds instanceof Set ? activeSpaceIds : new Set(activeSpaceIds ?? []);
  const normQuery = normalizeSearchText(query);
  const isSearching = normQuery.length > 0;

  const clusters = [];
  for (const row of input) {
    if (!row || !row.w) continue;
    if (row.tree && clusters.length > 0) {
      clusters[clusters.length - 1].children.push(row);
    } else {
      clusters.push({ head: row, children: [] });
    }
  }

  const activeClusters = [];
  const inactiveClusters = [];

  for (const cluster of clusters) {
    cluster.children.sort(compareSpaceRows);
    const isActive =
      activeSet.has(cluster.head.w.id) ||
      cluster.children.some((child) => activeSet.has(child.w.id));

    if (isSearching) {
      const headMatches = rowMatchesQuery(cluster.head, normQuery);
      const matchingChildren = cluster.children.filter((child) => rowMatchesQuery(child, normQuery));
      if (!headMatches && matchingChildren.length === 0) continue;
      const filteredCluster = {
        head: cluster.head,
        children: headMatches ? cluster.children : matchingChildren,
      };
      if (isActive) activeClusters.push(filteredCluster);
      else inactiveClusters.push(filteredCluster);
      continue;
    }

    if (isActive) activeClusters.push(cluster);
    else inactiveClusters.push(cluster);
  }

  activeClusters.sort((a, b) => compareSpaceRows(a.head, b.head));
  inactiveClusters.sort((a, b) => compareSpaceRows(a.head, b.head));

  const flatten = (list) => list.flatMap((c) => [c.head, ...c.children]);
  const active = flatten(activeClusters);
  const inactive = flatten(inactiveClusters);
  const minimized = !isSearching && Boolean(hideInactive);

  return {
    active,
    inactive,
    visibleInactive: minimized ? [] : inactive,
    activeCount: active.length,
    inactiveCount: inactive.length,
    isSearching,
  };
}

export const SPACE_GIT_ACTIVE_WATCHED_MS = 120_000;
export const SPACE_GIT_ACTIVE_UNWATCHED_MS = 60_000;
export const SPACE_GIT_INACTIVE_WATCHED_MS = 300_000;
export const SPACE_GIT_INACTIVE_UNWATCHED_MS = 180_000;

/**
 * Resolves the periodic git refresh fallback TTL for a space so inactive or already-watched
 * local repositories do not storm `git` subprocesses every 60 seconds.
 */
export function resolveSpaceGitFallbackMs({ isActiveSpace = false, isLocalWatched = false } = {}) {
  if (isActiveSpace) {
    return isLocalWatched ? SPACE_GIT_ACTIVE_WATCHED_MS : SPACE_GIT_ACTIVE_UNWATCHED_MS;
  }
  return isLocalWatched ? SPACE_GIT_INACTIVE_WATCHED_MS : SPACE_GIT_INACTIVE_UNWATCHED_MS;
}

/**
 * Only allocate recursive `.git` inotify watchers for local repositories belonging
 * to the currently selected space or spaces with live agents. Inactive spaces rely
 * on the long fallback TTL instead of holding dozens of idle kernel inotify FDs.
 */
export function shouldWatchSpaceGitRepo({ isLocal = false, isActiveSpace = false, hasActiveAgent = false } = {}) {
  return Boolean(isLocal && (isActiveSpace || hasActiveAgent));
}
