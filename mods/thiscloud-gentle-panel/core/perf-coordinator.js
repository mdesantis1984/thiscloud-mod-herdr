export const DEFAULT_PID_CACHE_TTL_MS = 15_000;
export const DEFAULT_FEED_MIN_INTERVAL_MS = 1100;
export const DEFAULT_HEAVY_FEED_TTL_MS = 2500;
export const DEFAULT_TRAILING_DEBOUNCE_MS = 150;
export const DEFAULT_REVIEW_MODE_TTL_MS = 300_000;
export const DEFAULT_HISTORY_PASSIVE_TTL_MS = 30_000;
export const DEFAULT_FALLBACK_POLL_MS = 3000;

const ACTIVE_TRANSCRIBE_STATUSES = new Set(["starting", "loading_model", "transcribing"]);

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
