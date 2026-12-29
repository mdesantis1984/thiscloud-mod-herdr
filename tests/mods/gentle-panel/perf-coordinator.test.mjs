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
  DEFAULT_WATCHED_FALLBACK_POLL_MS,
  DEFAULT_FALLBACK_POLL_MS,
  computeFeedDigest,
  decideRefreshAction,
  isAgentTerminalState,
  isJobTerminalState,
  isLayoutNodeVisible,
  mergePidCache,
  parseCachedText,
  pruneRawFileCache,
  resolveEffectiveFallbackPollMs,
  shouldNotifyViewForFeedVersion,
  shouldPollReviewMode,
  shouldPollSettingsUpdateRun,
  shouldRefreshPidCache,
  shouldRunMascotTimer,
  shouldRunTranscribeTimer,
  shouldSeedComposerHistory,
} from "../../../mods/thiscloud-gentle-panel/core/perf-coordinator.js";
import { MASCOT_ACTIVE_FRAME_INTERVAL_MS } from "../../../mods/thiscloud-gentle-panel/features/composer/mascot-model.js";
import { VOICE_STATE_POLL_INTERVAL_MS } from "../../../mods/thiscloud-gentle-panel/features/voice/voice-isolation.js";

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

test("TMH-85 T1: shouldRunMascotTimer gates strictly on active + window visible/active + composer visible", () => {
  assert.equal(shouldRunMascotTimer({ active: false, windowVisible: true, windowActive: true, composerVisible: true }), false);
  assert.equal(shouldRunMascotTimer({ active: true, windowVisible: false, windowActive: true, composerVisible: true }), false);
  assert.equal(shouldRunMascotTimer({ active: true, windowVisible: true, windowActive: false, composerVisible: true }), false);
  assert.equal(shouldRunMascotTimer({ active: true, windowVisible: true, windowActive: true, composerVisible: false }), false);
  assert.equal(shouldRunMascotTimer({ active: true, windowVisible: true, windowActive: true, composerVisible: true }), true);
  assert.ok(MASCOT_ACTIVE_FRAME_INTERVAL_MS >= 500 && MASCOT_ACTIVE_FRAME_INTERVAL_MS <= 1000);
  assert.ok(VOICE_STATE_POLL_INTERVAL_MS >= 100 && VOICE_STATE_POLL_INTERVAL_MS <= 125);
});

test("TMH-85 T1: isLayoutNodeVisible detects hidden blocks and fails open when layout is absent", () => {
  const tree = {
    id: "root",
    children: [
      { id: "composer", hidden: true },
      { id: "panel", hidden: false },
      {
        id: "outer-hidden",
        hidden: true,
        children: [{ id: "nested-child", hidden: false }],
      },
    ],
  };
  assert.equal(isLayoutNodeVisible(tree, "composer"), false);
  assert.equal(isLayoutNodeVisible(tree, "panel"), true);
  assert.equal(isLayoutNodeVisible(tree, "nested-child"), false);
  assert.equal(isLayoutNodeVisible(tree, "missing-node"), true);
  assert.equal(isLayoutNodeVisible(null, "composer"), true);
});

test("TMH-85 T1: parseCachedText skips JSON re-parse on identical raw text and prunes dead entries", () => {
  const cache = new Map();
  let parseCalls = 0;
  const parser = (raw) => {
    parseCalls += 1;
    return JSON.parse(raw);
  };
  const first = parseCachedText(cache, "/a.json", '{"v":1}', parser);
  assert.equal(first.hit, false);
  assert.deepEqual(first.value, { v: 1 });
  assert.equal(parseCalls, 1);

  const second = parseCachedText(cache, "/a.json", '{"v":1}', parser);
  assert.equal(second.hit, true);
  assert.equal(second.value, first.value, "must reuse exact cached parsed object reference");
  assert.equal(parseCalls, 1, "must not re-parse unchanged bytes");

  const third = parseCachedText(cache, "/a.json", '{"v":2}', parser);
  assert.equal(third.hit, false);
  assert.deepEqual(third.value, { v: 2 });
  assert.equal(parseCalls, 2);

  parseCachedText(cache, "/b.json", '{"v":3}', parser);
  pruneRawFileCache(cache, new Set(["/a.json"]));
  assert.equal(cache.has("/a.json"), true);
  assert.equal(cache.has("/b.json"), false);
});

test("TMH-85 T1: modal/settings polling gates, watched fallback cadence, and feed version diffing", () => {
  assert.ok(DEFAULT_WATCHED_FALLBACK_POLL_MS >= 15_000);
  assert.equal(resolveEffectiveFallbackPollMs({ hasWatchers: true }), DEFAULT_WATCHED_FALLBACK_POLL_MS);
  assert.equal(resolveEffectiveFallbackPollMs({ hasWatchers: false }), DEFAULT_FALLBACK_POLL_MS);
  assert.equal(shouldNotifyViewForFeedVersion(5, 5), false);
  assert.equal(shouldNotifyViewForFeedVersion(4, 5), true);

  assert.equal(isAgentTerminalState("done"), true);
  assert.equal(isAgentTerminalState("failed"), true);
  assert.equal(isAgentTerminalState("cancelled"), true);
  assert.equal(isAgentTerminalState("running"), false);
  assert.equal(isJobTerminalState("done"), true);
  assert.equal(isJobTerminalState("stopped"), true);
  assert.equal(isJobTerminalState("running"), false);

  assert.equal(
    shouldPollSettingsUpdateRun({ activePage: "updates.herdr", runStatus: "running", windowVisible: false, windowActive: true, now: 5000, lastPollAt: 0 }),
    false,
  );
  assert.equal(
    shouldPollSettingsUpdateRun({ activePage: "general", runStatus: "running", windowVisible: true, windowActive: true, now: 5000, lastPollAt: 4500 }),
    true,
  );
  assert.equal(
    shouldPollSettingsUpdateRun({ activePage: "updates.herdr", runStatus: "done", windowVisible: true, windowActive: true, now: 5000, lastPollAt: 4000 }),
    false,
  );
  assert.equal(
    shouldPollSettingsUpdateRun({ activePage: "updates.herdr", runStatus: "done", windowVisible: true, windowActive: true, now: 8000, lastPollAt: 4000 }),
    true,
  );
  assert.equal(
    shouldPollSettingsUpdateRun({ activePage: "general", runStatus: "done", windowVisible: true, windowActive: true, now: 8000, lastPollAt: 0 }),
    false,
  );
});

test("TMH-85 T1 structural: inspector loaders skip cx.notify on unchanged raw text and mascotTimer is visibility-gated", () => {
  const mainSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../../../mods/thiscloud-gentle-panel/main.js"),
    "utf8",
  );
  const mascotStart = mainSrc.indexOf("  syncMascotTimer(isActive, cx) {");
  assert.ok(mascotStart > 0);
  assert.match(mainSrc.slice(mascotStart, mascotStart + 900), /shouldRunMascotTimer/);

  const inspStart = mainSrc.indexOf("  loadInspectorThread(cx) {");
  assert.ok(inspStart > 0);
  assert.match(mainSrc.slice(inspStart, inspStart + 1000), /nextRaw === ins\.rawText/);

  const mcpInspStart = mainSrc.indexOf("  refreshMcpInspectorState(cx) {");
  assert.ok(mcpInspStart > 0);
  assert.match(mainSrc.slice(mcpInspStart, mcpInspStart + 1200), /lastRawText/);
});

test("TMH-85 T2: computeFeedDigest is order-independent and detects single-byte changes across large payloads", () => {
  const bigA = `${"x".repeat(50_000)}tailA`;
  const bigB = `${"x".repeat(50_000)}tailB`;
  const d1 = computeFeedDigest([{ key: "a", raw: bigA }, { key: "b", raw: '{"ok":1}' }], ["meta1"]);
  const d2 = computeFeedDigest([{ key: "b", raw: '{"ok":1}' }, { key: "a", raw: bigA }], ["meta1"]);
  const d3 = computeFeedDigest([{ key: "a", raw: bigB }, { key: "b", raw: '{"ok":1}' }], ["meta1"]);
  const d4 = computeFeedDigest([{ key: "a", raw: bigA }, { key: "b", raw: '{"ok":1}' }], ["meta2"]);
  assert.equal(d1, d2);
  assert.notEqual(d1, d3);
  assert.notEqual(d1, d4);
});

test("TMH-85 T2 structural: SHARED_FEED_CACHE memoizes raw JSON parses, gates notify on feedDigest, and watches only existing dirs", () => {
  const mainSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../../../mods/thiscloud-gentle-panel/main.js"),
    "utf8",
  );
  assert.match(mainSrc, /rawFileCache:\s*new Map\(\)/);
  assert.match(mainSrc, /feedDigest:\s*""/);
  assert.match(mainSrc, /feedVersion:\s*0/);
  assert.match(mainSrc, /perfCounters:\s*\{/);
  assert.match(mainSrc, /parseCachedText\(/);
  assert.match(mainSrc, /computeFeedDigest\(/);
  assert.match(mainSrc, /resolveEffectiveFallbackPollMs\(/);

  const watchStart = mainSrc.indexOf("  ensureWatchers(roots, cx");
  assert.ok(watchStart > 0);
  const watchBlock = mainSrc.slice(watchStart, watchStart + 2600);
  assert.match(watchBlock, /readdir\(/, "ensureWatchers must probe directory existence before registering watchFolder");
  assert.match(watchBlock, /fromWatcher:\s*true,\s*source\b/, "watcher callback must tag which directory kind changed");
  assert.match(watchBlock, /liveRoots/, "ensureWatchers must only attach companion watchers to roots with live sessions");
});

test("TMH-86 T2 structural: composer mascot runs in isolated leaf View (cx.new), removes VSync .loop(), and never invalidates full composer", () => {
  const mainSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../../../mods/thiscloud-gentle-panel/main.js"),
    "utf8",
  );
  const viewSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js"),
    "utf8",
  );

  assert.match(mainSrc, /class ComposerMascotView extends View\b/, "ComposerMascotView leaf class must exist");
  assert.match(mainSrc, /cx\.new\(\s*ComposerMascotView\b/, "composer must retain ComposerMascotView via cx.new");
  assert.match(mainSrc, /mascotElement:\s*this\.composerMascotView/, "composer render must pass retained mascotElement");

  const mascotStart = mainSrc.indexOf("  syncMascotTimer(isActive, cx) {");
  assert.ok(mascotStart > 0);
  const mascotEnd = mainSrc.indexOf("  handleComposerMascotClick(", mascotStart);
  assert.ok(mascotEnd > mascotStart);
  const mascotBlock = mainSrc.slice(mascotStart, mascotEnd);
  assert.match(mascotBlock, /\b(?:innerCx|cx)\.notify\(\s*this\.composerMascotView\s*\)/, "mascot tick must notify only the leaf entity");
  assert.doesNotMatch(mascotBlock, /\b(?:innerCx|cx)\.notify\(\s*\)/, "mascot tick must never invalidate the full composer view");

  assert.doesNotMatch(viewSrc, /\.loop\s*\(/, "composer-view must not run continuous VSync .loop() animations");
  assert.match(viewSrc, /export function renderMascotAvatar\b/, "renderMascotAvatar must be exported for ComposerMascotView");
  assert.match(viewSrc, /mascotElement\s*\?\?\s*renderMascotAvatar\(/, "renderComposerBar must mount mascotElement when provided");

  const syncIdx = mainSrc.indexOf("const syncHandle = this.trackTimer(");
  assert.ok(syncIdx > 0, "mascotSyncTimer must be tracked");
  const syncBlock = mainSrc.slice(syncIdx, syncIdx + 420);
  assert.match(syncBlock, /this\._timers\?\.delete\(\s*syncHandle\s*\)/, "one-shot mascotSyncTimer must delete its handle from this._timers upon firing");
});
