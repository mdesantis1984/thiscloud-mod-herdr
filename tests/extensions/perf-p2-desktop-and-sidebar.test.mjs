import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { sweepStaleComposerDirs } from "../../extensions/thiscloud-herdr-tui-sync.js";
import { createThiscloudJobsExtension, pruneDeadJobsStateFiles } from "../../extensions/thiscloud-herdr-jobs.js";
import { createThiscloudMcpExtension } from "../../extensions/thiscloud-herdr-mcp.js";
import {
  SPACE_GIT_ACTIVE_UNWATCHED_MS,
  SPACE_GIT_ACTIVE_WATCHED_MS,
  SPACE_GIT_INACTIVE_UNWATCHED_MS,
  SPACE_GIT_INACTIVE_WATCHED_MS,
  resolveSpaceGitFallbackMs,
  shouldWatchSpaceGitRepo,
} from "../../mods/thiscloud-sidebar/domain/spaces-filter-model.js";

test("P2 desktop hygiene: sweepStaleComposerDirs cleans orphaned inbox/outbox dirs and dead jobs snapshots while preserving live sessions", () => {
  const desktopDir = fs.mkdtempSync(path.join(os.tmpdir(), "tmh-p2-sweep-"));
  try {
    const sessionsDir = path.join(desktopDir, "sessions");
    fs.mkdirSync(sessionsDir, { recursive: true });
    // Live session using our own current PID
    fs.writeFileSync(
      path.join(sessionsDir, "live-sess.json"),
      JSON.stringify({ identity: { sessionId: "live-sess", pid: process.pid } }),
      "utf8",
    );
    // Dead session with non-existent high PID
    fs.writeFileSync(
      path.join(sessionsDir, "dead-sess.json"),
      JSON.stringify({ identity: { sessionId: "dead-sess", pid: 99999999 } }),
      "utf8",
    );

    const roots = [
      "thiscloud-inbox",
      "thiscloud-outbox",
      "thiscloud-jobs-inbox",
      "thiscloud-jobs-outbox",
      "thiscloud-mcp-inbox",
      "thiscloud-mcp-outbox",
    ];
    for (const sub of roots) {
      fs.mkdirSync(path.join(desktopDir, sub, "live-sess"), { recursive: true });
      fs.mkdirSync(path.join(desktopDir, sub, "active-sess"), { recursive: true });
      fs.mkdirSync(path.join(desktopDir, sub, "dead-empty"), { recursive: true });
      const deadNonEmpty = path.join(desktopDir, sub, "dead-old-receipts");
      fs.mkdirSync(deadNonEmpty, { recursive: true });
      const receipt = path.join(deadNonEmpty, "r1.json");
      fs.writeFileSync(receipt, '{"ok":true}\n', "utf8");
      const oldDate = new Date(Date.now() - 20 * 60_000);
      fs.utimesSync(receipt, oldDate, oldDate);
      fs.utimesSync(deadNonEmpty, oldDate, oldDate);

      const deadFresh = path.join(desktopDir, sub, "dead-fresh-receipts");
      fs.mkdirSync(deadFresh, { recursive: true });
      fs.writeFileSync(path.join(deadFresh, "r2.json"), '{"ok":true}\n', "utf8");
    }

    const jobsDir = path.join(desktopDir, "thiscloud-jobs");
    fs.mkdirSync(jobsDir, { recursive: true });
    fs.writeFileSync(path.join(jobsDir, "live-sess.json"), JSON.stringify({ pid: process.pid }), "utf8");
    fs.writeFileSync(path.join(jobsDir, "dead-sess.json"), JSON.stringify({ pid: 99999999 }), "utf8");

    const removed = sweepStaleComposerDirs(desktopDir, "active-sess", { maxAgeMs: 10 * 60_000 });
    assert.ok(removed >= 13, `expected >= 13 swept entries, got ${removed}`);

    for (const sub of roots) {
      assert.equal(fs.existsSync(path.join(desktopDir, sub, "live-sess")), true, `${sub}/live-sess must stay`);
      assert.equal(fs.existsSync(path.join(desktopDir, sub, "active-sess")), true, `${sub}/active-sess must stay`);
      assert.equal(fs.existsSync(path.join(desktopDir, sub, "dead-empty")), false, `${sub}/dead-empty must be swept`);
      assert.equal(fs.existsSync(path.join(desktopDir, sub, "dead-old-receipts")), false, `${sub}/dead-old-receipts must be swept`);
      assert.equal(fs.existsSync(path.join(desktopDir, sub, "dead-fresh-receipts")), true, `${sub}/dead-fresh-receipts younger than maxAgeMs must stay`);
    }
    assert.equal(fs.existsSync(path.join(jobsDir, "live-sess.json")), true);
    assert.equal(fs.existsSync(path.join(jobsDir, "dead-sess.json")), false);
  } finally {
    fs.rmSync(desktopDir, { recursive: true, force: true });
  }
});

test("P2 jobs extension: pruneDeadJobsStateFiles and session_shutdown clean own state and inbox/outbox dirs", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "tmh-p2-jobs-"));
  try {
    const desktopDir = path.join(agentDir, "desktop");
    const stateDir = path.join(desktopDir, "thiscloud-jobs");
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(stateDir, "stale.json"), JSON.stringify({ pid: 99999999 }), "utf8");
    fs.writeFileSync(path.join(stateDir, "alive.json"), JSON.stringify({ pid: process.pid }), "utf8");

    const pruned = pruneDeadJobsStateFiles(stateDir, { currentSessionId: "s-cur" });
    assert.equal(pruned, 1);
    assert.equal(fs.existsSync(path.join(stateDir, "stale.json")), false);
    assert.equal(fs.existsSync(path.join(stateDir, "alive.json")), true);

    const handlers = new Map();
    const pi = {
      on(ev, fn) {
        handlers.set(ev, fn);
      },
      events: {
        emit(_channel, payload) {
          payload?.respond?.({ list: () => [], read: () => ({ kind: "not_found" }), cancel: () => ({ kind: "not_found" }), observe: () => () => {}, dispose() {} });
        },
      },
      sendMessage() {},
    };
    const ext = createThiscloudJobsExtension(pi, { agentDir, pollIntervalMs: 100 });
    await handlers.get("session_start")({}, { sessionManager: { getSessionId: () => "sess-jobs-clean" } });
    assert.equal(fs.existsSync(path.join(desktopDir, "thiscloud-jobs-inbox", "sess-jobs-clean")), true);
    assert.equal(fs.existsSync(path.join(desktopDir, "thiscloud-jobs-outbox", "sess-jobs-clean")), true);
    assert.equal(fs.existsSync(path.join(stateDir, "sess-jobs-clean.json")), true);

    handlers.get("session_shutdown")();
    ext.dispose();
    assert.equal(fs.existsSync(path.join(desktopDir, "thiscloud-jobs-inbox", "sess-jobs-clean")), false);
    assert.equal(fs.existsSync(path.join(desktopDir, "thiscloud-jobs-outbox", "sess-jobs-clean")), false);
    assert.equal(fs.existsSync(path.join(stateDir, "sess-jobs-clean.json")), false);
  } finally {
    fs.rmSync(agentDir, { recursive: true, force: true });
  }
});

test("P2 mcp extension: session_shutdown removes own thiscloud-mcp-inbox and thiscloud-mcp-outbox dirs", async () => {
  const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "tmh-p2-mcp-"));
  const homeDir = path.join(agentDir, "home");
  fs.mkdirSync(homeDir, { recursive: true });
  try {
    const handlers = new Map();
    const pi = {
      on(ev, fn) {
        const list = handlers.get(ev) ?? [];
        list.push(fn);
        handlers.set(ev, list);
      },
      registerTool() {},
      registerCommand() {},
      getActiveTools: () => [],
      setActiveTools() {},
    };
    createThiscloudMcpExtension(pi, {
      agentDir,
      homeDir,
      createMcpExtension: () => () => {},
    });
    for (const fn of handlers.get("session_start") ?? []) {
      await fn({}, { cwd: homeDir, isProjectTrusted: () => false, sessionManager: { getSessionId: () => "sess-mcp-clean", getBranch: () => [] } });
    }
    const desktopDir = path.join(agentDir, "desktop");
    assert.equal(fs.existsSync(path.join(desktopDir, "thiscloud-mcp-inbox", "sess-mcp-clean")), true);
    assert.equal(fs.existsSync(path.join(desktopDir, "thiscloud-mcp-outbox", "sess-mcp-clean")), true);

    for (const fn of handlers.get("session_shutdown") ?? []) {
      fn();
    }
    assert.equal(fs.existsSync(path.join(desktopDir, "thiscloud-mcp-inbox", "sess-mcp-clean")), false);
    assert.equal(fs.existsSync(path.join(desktopDir, "thiscloud-mcp-outbox", "sess-mcp-clean")), false);
  } finally {
    fs.rmSync(agentDir, { recursive: true, force: true });
  }
});

test("P2 sidebar git throttling: resolves longer fallback TTLs for watched and inactive spaces", () => {
  assert.equal(resolveSpaceGitFallbackMs({ isActiveSpace: true, isLocalWatched: true }), SPACE_GIT_ACTIVE_WATCHED_MS);
  assert.equal(resolveSpaceGitFallbackMs({ isActiveSpace: true, isLocalWatched: false }), SPACE_GIT_ACTIVE_UNWATCHED_MS);
  assert.equal(resolveSpaceGitFallbackMs({ isActiveSpace: false, isLocalWatched: true }), SPACE_GIT_INACTIVE_WATCHED_MS);
  assert.equal(resolveSpaceGitFallbackMs({ isActiveSpace: false, isLocalWatched: false }), SPACE_GIT_INACTIVE_UNWATCHED_MS);
  assert.ok(SPACE_GIT_INACTIVE_WATCHED_MS >= 300_000);
  assert.ok(SPACE_GIT_ACTIVE_WATCHED_MS >= 120_000);
});

test("P2 sidebar structural: spaces.js relaxes 250ms timer, uses --no-optional-locks, combines rev-parse, and debounces git watch", () => {
  const src = fs.readFileSync(
    path.resolve(import.meta.dirname, "../../mods/thiscloud-sidebar/ui/spaces.js"),
    "utf8",
  );
  assert.doesNotMatch(src, /cx\.timer\.every\(250,/);
  assert.match(src, /--no-optional-locks/);
  assert.match(src, /--show-toplevel",\s*"--git-common-dir"/);
  assert.match(src, /resolveSpaceGitFallbackMs/);
  assert.match(src, /shouldWatchSpaceGitRepo/);
});

test("TMH-85: shouldWatchSpaceGitRepo limits git inotify watchers to active or agent-backed local spaces", () => {
  assert.equal(shouldWatchSpaceGitRepo({ isLocal: false, isActiveSpace: true, hasActiveAgent: true }), false);
  assert.equal(shouldWatchSpaceGitRepo({ isLocal: true, isActiveSpace: false, hasActiveAgent: false }), false);
  assert.equal(shouldWatchSpaceGitRepo({ isLocal: true, isActiveSpace: true, hasActiveAgent: false }), true);
  assert.equal(shouldWatchSpaceGitRepo({ isLocal: true, isActiveSpace: false, hasActiveAgent: true }), true);
});

test("TMH-85: sidebar agents and tabbar avoid continuous VSync .spin() loops that pin GPUI main thread", () => {
  const agentsSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../../mods/thiscloud-sidebar/ui/agents.js"),
    "utf8",
  );
  const tabsSrc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../../mods/thiscloud-tabs/main.js"),
    "utf8",
  );
  assert.doesNotMatch(agentsSrc, /\.spin\(/, "sidebar agents list must not run continuous VSync .spin() redraw loops");
  assert.doesNotMatch(tabsSrc, /\.spin\(/, "tabbar must not run continuous VSync .spin() redraw loops");
});
