import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  DEFAULT_FEED_MIN_INTERVAL_MS,
  DEFAULT_HEAVY_FEED_TTL_MS,
  DEFAULT_HISTORY_PASSIVE_TTL_MS,
  DEFAULT_PID_CACHE_TTL_MS,
  DEFAULT_REVIEW_MODE_TTL_MS,
  DEFAULT_TRAILING_DEBOUNCE_MS,
  decideRefreshAction,
  mergePidCache,
  shouldPollReviewMode,
  shouldRefreshPidCache,
  shouldRunTranscribeTimer,
  shouldSeedComposerHistory,
} from "../../../mods/thiscloud-gentle-panel/core/perf-coordinator.js";

test("P0 perf-coordinator: decideRefreshAction never bypasses inFlight even when includeHeavy or forceMeta is true", () => {
  const res = decideRefreshAction({
    now: 50_000,
    forceMeta: true,
    includeHeavy: true,
    inFlight: true,
    lastRefreshAt: 40_000,
    lastHeavyRefreshAt: 40_000,
  });
  assert.equal(res.action, "defer_in_flight");
});

test("P0 perf-coordinator: decideRefreshAction schedules trailing-edge debounce instead of dropping watcher updates", () => {
  const res = decideRefreshAction({
    now: 10_400,
    forceMeta: false,
    includeHeavy: true,
    fromWatcher: true,
    inFlight: false,
    lastRefreshAt: 10_000,
    lastHeavyRefreshAt: 5_000,
    minIntervalMs: DEFAULT_FEED_MIN_INTERVAL_MS,
    heavyTtlMs: DEFAULT_HEAVY_FEED_TTL_MS,
  });
  assert.equal(res.action, "debounce");
  assert.ok(res.delayMs >= DEFAULT_TRAILING_DEBOUNCE_MS);
  assert.ok(res.delayMs <= DEFAULT_FEED_MIN_INTERVAL_MS);
});

test("P0 perf-coordinator: decideRefreshAction syncs from cache for passive poll within minIntervalMs even if heavy TTL elapsed", () => {
  const res = decideRefreshAction({
    now: 10_400,
    forceMeta: false,
    includeHeavy: true,
    fromWatcher: false,
    inFlight: false,
    lastRefreshAt: 10_000,
    lastHeavyRefreshAt: 1_000,
  });
  assert.equal(res.action, "sync_from_cache");
});

test("P0 perf-coordinator: decideRefreshAction runs immediately when cooldown elapsed and computes includeHeavy", () => {
  const light = decideRefreshAction({
    now: 11_500,
    forceMeta: false,
    includeHeavy: false,
    inFlight: false,
    lastRefreshAt: 10_000,
    lastHeavyRefreshAt: 10_000,
  });
  assert.deepEqual(light, { action: "run", includeHeavy: false });

  const heavy = decideRefreshAction({
    now: 13_000,
    forceMeta: false,
    includeHeavy: true,
    inFlight: false,
    lastRefreshAt: 10_000,
    lastHeavyRefreshAt: 10_000,
  });
  assert.deepEqual(heavy, { action: "run", includeHeavy: true });
});

test("P0 perf-coordinator: shared PID cache reuses entries for 15s and merges extra PIDs without wiping", () => {
  assert.ok(DEFAULT_PID_CACHE_TTL_MS >= 15_000);
  const cache = new Map([[101, true], [102, false]]);
  assert.equal(
    shouldRefreshPidCache({ pids: [101, 102], cacheMap: cache, checkedAt: 10_000, now: 20_000 }),
    false,
  );
  assert.equal(
    shouldRefreshPidCache({ pids: [101, 103], cacheMap: cache, checkedAt: 10_000, now: 20_000 }),
    true,
  );
  assert.equal(
    shouldRefreshPidCache({ pids: [101], cacheMap: cache, checkedAt: 10_000, now: 26_000 }),
    true,
  );

  const merged = mergePidCache(cache, new Map([[103, true]]), { maxEntries: 64 });
  assert.equal(merged.get(101), true);
  assert.equal(merged.get(102), false);
  assert.equal(merged.get(103), true);
});

test("P0 perf-coordinator: review-mode and composer-history passive TTLs prevent per-render subprocess storms", () => {
  assert.ok(DEFAULT_REVIEW_MODE_TTL_MS >= 300_000);
  assert.equal(
    shouldPollReviewMode({ lastSyncAt: 10_000, now: 25_000, force: false, remoteHomePending: false }),
    false,
  );
  assert.equal(
    shouldPollReviewMode({ lastSyncAt: 10_000, now: 25_000, force: true, remoteHomePending: false }),
    true,
  );
  assert.equal(
    shouldPollReviewMode({ lastSyncAt: 10_000, now: 13_000, force: false, remoteHomePending: true }),
    true,
  );

  assert.ok(DEFAULT_HISTORY_PASSIVE_TTL_MS >= 30_000);
  assert.equal(
    shouldSeedComposerHistory({ lastSyncAt: 10_000, now: 20_000, force: false }),
    false,
  );
  assert.equal(
    shouldSeedComposerHistory({ lastSyncAt: 10_000, now: 45_000, force: false }),
    true,
  );
  assert.equal(
    shouldSeedComposerHistory({ lastSyncAt: 10_000, now: 10_500, force: true }),
    true,
  );
});

test("P0 perf-coordinator: transcribe polling timer only runs when active jobs exist and window is active", () => {
  assert.equal(shouldRunTranscribeTimer({ jobs: [], windowActive: true }), false);
  assert.equal(shouldRunTranscribeTimer({ jobs: [{ status: "done" }], windowActive: true }), false);
  assert.equal(shouldRunTranscribeTimer({ jobs: [{ status: "transcribing" }], windowActive: false }), false);
  assert.equal(shouldRunTranscribeTimer({ jobs: [{ status: "transcribing" }], windowActive: true }), true);
  assert.equal(shouldRunTranscribeTimer({ jobs: [{ status: "starting" }], windowActive: true }), true);
});

test("P0 structural: composerMode returns early in init() and shares centralized watcher/PID cache", () => {
  const mainPath = path.resolve(import.meta.dirname, "../../../mods/thiscloud-gentle-panel/main.js");
  const src = fs.readFileSync(mainPath, "utf8");
  const composerBlockStart = src.indexOf('this.composerMode = props()?.view === "composer";');
  const panelCollapsedIdx = src.indexOf("this.collapsed = loadCollapsedState();", composerBlockStart);
  assert.ok(composerBlockStart > 0 && panelCollapsedIdx > composerBlockStart);
  const between = src.slice(composerBlockStart, panelCollapsedIdx);
  assert.match(between, /\breturn;\s*\}/, "composerMode init block must return early before panel init");
  assert.match(src, /SHARED_FEED_CACHE\.pidAlive/, "PID liveness cache must be shared across views");
  assert.match(src, /SHARED_FEED_CACHE\.watchers/, "watchFolder handles must be centralized in SHARED_FEED_CACHE");
});
