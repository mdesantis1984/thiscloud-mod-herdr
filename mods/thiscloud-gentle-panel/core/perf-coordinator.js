export const DEFAULT_PID_CACHE_TTL_MS = 15_000;
export const DEFAULT_FEED_MIN_INTERVAL_MS = 1100;
export const DEFAULT_HEAVY_FEED_TTL_MS = 2500;
export const DEFAULT_WATCHED_HEAVY_FEED_TTL_MS = 15_000;
export const DEFAULT_TRAILING_DEBOUNCE_MS = 150;
export const DEFAULT_REVIEW_MODE_TTL_MS = 300_000;
export const DEFAULT_HISTORY_PASSIVE_TTL_MS = 30_000;
export const DEFAULT_FALLBACK_POLL_MS = 3000;
export const DEFAULT_WATCHED_FALLBACK_POLL_MS = 15_000;
export const DEFAULT_ROOTS_CACHE_TTL_MS = 30_000;
export const DEFAULT_MATCHED_META_TTL_MS = 30_000;

const ACTIVE_TRANSCRIBE_STATUSES = new Set(["starting", "loading_model", "transcribing"]);
const TERMINAL_AGENT_STATES = new Set(["done", "completed", "ok", "failed", "error", "cancelled", "canceled", "aborted", "stopped"]);
const TERMINAL_JOB_STATES = new Set(["done", "completed", "failed", "error", "cancelled", "canceled", "stopped"]);

/**
 * Decides how a feed refresh request should be handled under a centralized singleflight
 * coordinator so concurrent views never pile up duplicate refreshes and watcher events
 * inside the cooldown window are coalesced on the trailing edge instead of dropped.
 */
export function decideRefreshAction({
  now = Date.now(),
  forceMeta = false,
  includeHeavy = false,
  fromWatcher = false,
  inFlight = false,
  lastRefreshAt = 0,
  lastHeavyRefreshAt = 0,
  minIntervalMs = DEFAULT_FEED_MIN_INTERVAL_MS,
  heavyTtlMs = DEFAULT_HEAVY_FEED_TTL_MS,
  trailingDebounceMs = DEFAULT_TRAILING_DEBOUNCE_MS,
} = {}) {
  if (inFlight) {
    return { action: "defer_in_flight" };
  }

  const elapsed = lastRefreshAt > 0 ? Math.max(0, now - lastRefreshAt) : Number.POSITIVE_INFINITY;
  const heavyElapsed = lastHeavyRefreshAt > 0 ? Math.max(0, now - lastHeavyRefreshAt) : Number.POSITIVE_INFINITY;
  const wantsHeavy = Boolean(includeHeavy) && (Boolean(forceMeta) || heavyElapsed >= heavyTtlMs);

  if (!forceMeta && elapsed < minIntervalMs) {
    if (fromWatcher) {
      return {
        action: "debounce",
        delayMs: Math.max(trailingDebounceMs, minIntervalMs - elapsed),
      };
    }
    return { action: "sync_from_cache" };
  }

  return {
    action: "run",
    includeHeavy: wantsHeavy,
  };
}

/**
 * Returns true only when the shared PID liveness cache is stale or misses at least one PID.
 */
export function shouldRefreshPidCache({
  pids = [],
  cacheMap = null,
  checkedAt = 0,
  now = Date.now(),
  ttlMs = DEFAULT_PID_CACHE_TTL_MS,
} = {}) {
  if (!Array.isArray(pids) || pids.length === 0) return false;
  if (!(cacheMap instanceof Map) || cacheMap.size === 0 || checkedAt <= 0) return true;
  if (now - checkedAt >= ttlMs) return true;
  for (const pid of pids) {
    if (Number.isInteger(pid) && pid > 0 && !cacheMap.has(pid)) {
      return true;
    }
  }
  return false;
}

/**
 * Merges newly verified PID states into the shared cache without wiping still-valid entries
 * from the same refresh cycle (e.g. `loaded` snapshot PIDs vs companion `extraPids`).
 */
export function mergePidCache(existingMap, updatesMap, { maxEntries = 256 } = {}) {
  const next = new Map();
  if (existingMap instanceof Map) {
    for (const [k, v] of existingMap) next.set(k, v);
  }
  if (updatesMap instanceof Map) {
    for (const [k, v] of updatesMap) next.set(k, v);
  }
  if (next.size > maxEntries) {
    const excess = next.size - maxEntries;
    let dropped = 0;
    for (const key of next.keys()) {
      next.delete(key);
      dropped += 1;
      if (dropped >= excess) break;
    }
  }
  return next;
}

export function shouldPollReviewMode({
  lastSyncAt = 0,
  now = Date.now(),
  force = false,
  remoteHomePending = false,
  ttlMs = DEFAULT_REVIEW_MODE_TTL_MS,
} = {}) {
  if (force || lastSyncAt <= 0) return true;
  const effectiveTtl = remoteHomePending ? 2500 : ttlMs;
  return now - lastSyncAt >= effectiveTtl;
}

export function shouldSeedComposerHistory({
  lastSyncAt = 0,
  now = Date.now(),
  force = false,
  ttlMs = DEFAULT_HISTORY_PASSIVE_TTL_MS,
} = {}) {
  if (force || lastSyncAt <= 0) return true;
  return now - lastSyncAt >= ttlMs;
}

export function shouldRunTranscribeTimer({ jobs = [], windowActive = true } = {}) {
  if (!windowActive || !Array.isArray(jobs) || jobs.length === 0) return false;
  return jobs.some((job) => ACTIVE_TRANSCRIBE_STATUSES.has(job?.status));
}

function normCwdForCompare(raw) {
  return typeof raw === "string" ? raw.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() : "";
}

/**
 * Returns true only when composer submit genuinely needs to block on `hc get` to disambiguate
 * multiple live sessions sharing the same repository `cwd` (or when no snapshot matched yet).
 */
export function shouldRefreshTerminalMetaOnSubmit({
  terminal = null,
  snapshot = null,
  matchBy = null,
  snapshots = [],
} = {}) {
  if (!terminal) return false;
  if (!snapshot) return true;
  if (matchBy !== "cwd") return false;
  const targetCwd = normCwdForCompare(snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? snapshot?.identity?.cwd ?? "");
  if (!targetCwd) return true;
  let sameCwdCount = 0;
  for (const candidate of Array.isArray(snapshots) ? snapshots : []) {
    const c = normCwdForCompare(candidate?.project?.cwd ?? candidate?.identity?.realCwd ?? candidate?.identity?.cwd ?? "");
    if (c === targetCwd) {
      sameCwdCount += 1;
      if (sameCwdCount >= 2) return true;
    }
  }
  return false;
}

/**
 * Returns true only when the mascot animation timer should actually tick.
 * Stops all QuickJS timer wakeups and GPUI re-renders when idle, hidden, or unfocused.
 */
export function shouldRunMascotTimer({
  active = false,
  windowVisible = true,
  windowActive = true,
  composerVisible = true,
} = {}) {
  return Boolean(active && windowVisible && windowActive && composerVisible);
}

/**
 * Walks a Herdr layout tree and checks whether a node is visible (`hidden !== true`).
 * Fails open (`true`) if the layout tree or node is unavailable so UI never freezes.
 */
export function isLayoutNodeVisible(layoutRoot, nodeId) {
  if (!layoutRoot || typeof layoutRoot !== "object" || !nodeId) return true;
  const stack = [{ node: layoutRoot, ancestorHidden: false }];
  while (stack.length > 0) {
    const { node, ancestorHidden } = stack.pop();
    if (!node || typeof node !== "object") continue;
    const isHidden = ancestorHidden || node.hidden === true;
    if (node.id === nodeId) {
      return !isHidden;
    }
    if (Array.isArray(node.children)) {
      for (let i = 0; i < node.children.length; i += 1) {
        stack.push({ node: node.children[i], ancestorHidden: isHidden });
      }
    }
  }
  return true;
}

export function resolveEffectiveFallbackPollMs({
  hasWatchers = false,
  watchedMs = DEFAULT_WATCHED_FALLBACK_POLL_MS,
  unwatchedMs = DEFAULT_FALLBACK_POLL_MS,
} = {}) {
  return hasWatchers ? watchedMs : unwatchedMs;
}

/**
 * Memoizes parsing of text files by exact raw string identity (`===`).
 * Avoids repeated `JSON.parse()` / transcript parsing on unchanged files.
 */
export function parseCachedText(cacheMap, key, raw, parser) {
  if (typeof raw !== "string") {
    return { hit: false, value: null, changed: false };
  }
  if (cacheMap instanceof Map && cacheMap.has(key)) {
    const entry = cacheMap.get(key);
    if (entry && entry.raw === raw) {
      return { hit: true, value: entry.value, changed: false };
    }
  }
  const value = typeof parser === "function" ? parser(raw) : raw;
  if (cacheMap instanceof Map) {
    cacheMap.set(key, { raw, value });
  }
  return { hit: false, value, changed: true };
}

export function pruneRawFileCache(cacheMap, validKeys, { maxEntries = 256 } = {}) {
  if (!(cacheMap instanceof Map)) return;
  if (validKeys instanceof Set) {
    for (const key of cacheMap.keys()) {
      if (!validKeys.has(key)) {
        cacheMap.delete(key);
      }
    }
  }
  if (cacheMap.size > maxEntries) {
    const excess = cacheMap.size - maxEntries;
    let dropped = 0;
    for (const key of cacheMap.keys()) {
      cacheMap.delete(key);
      dropped += 1;
      if (dropped >= excess) break;
    }
  }
}

/**
 * Computes a fast deterministic digest over raw string entries so views only call
 * `cx.notify()` when actual serialized content changed.
 */
export function computeFeedDigest(entries = [], extraParts = []) {
  const normalized = [];
  for (const item of Array.isArray(entries) ? entries : []) {
    if (!item || typeof item.key !== "string") continue;
    const raw = typeof item.raw === "string" ? item.raw : "";
    let h = 2166136261;
    const len = raw.length;
    // Sampled FNV-1a over head, tail, and stride for O(1) cost even on 200KB MCP JSONs,
    // combined with exact length so edits anywhere are detected immediately.
    const step = len > 4096 ? Math.floor(len / 512) : 1;
    for (let i = 0; i < len; i += step) {
      h ^= raw.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    if (len > 0 && step > 1) {
      for (let i = Math.max(0, len - 256); i < len; i += 1) {
        h ^= raw.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
    }
    normalized.push(`${item.key}:${len}:${(h >>> 0).toString(36)}`);
  }
  normalized.sort();
  if (Array.isArray(extraParts) && extraParts.length > 0) {
    normalized.push(`__extra__:${extraParts.map((p) => String(p ?? "")).join("|")}`);
  }
  return normalized.join("\n");
}

export function shouldNotifyViewForFeedVersion(viewLastVersion, cacheVersion) {
  return viewLastVersion !== cacheVersion;
}

export function isAgentTerminalState(state) {
  const norm = typeof state === "string" ? state.trim().toLowerCase() : "";
  return TERMINAL_AGENT_STATES.has(norm);
}

export function isJobTerminalState(state) {
  const norm = typeof state === "string" ? state.trim().toLowerCase() : "";
  return TERMINAL_JOB_STATES.has(norm);
}

export function shouldPollSettingsUpdateRun({
  activePage = "",
  runStatus = null,
  windowVisible = true,
  windowActive = true,
  now = Date.now(),
  lastPollAt = 0,
  idleIntervalMs = 3000,
} = {}) {
  if (!windowVisible || !windowActive) return false;
  if (runStatus === "running") return true;
  if (activePage !== "updates.stack" && activePage !== "updates.herdr") return false;
  return lastPollAt <= 0 || now - lastPollAt >= idleIntervalMs;
}
