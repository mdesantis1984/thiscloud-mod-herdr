import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  TUI_INBOX_WATCHED_FALLBACK_POLL_MS,
  TUI_PANEL_STATE_WATCHED_POLL_MS,
  filterYoloBannerLines,
  processComposerSubmitFile,
  processSubmitCommandActionFile,
  resolveWatchedFallbackPollMs,
} from "../../extensions/thiscloud-herdr-tui-sync.js";
import {
  JOBS_ACTIVE_POLL_INTERVAL_MS,
  JOBS_IDLE_POLL_INTERVAL_MS,
} from "../../extensions/thiscloud-herdr-jobs.js";
import {
  MCP_INBOX_WATCHED_POLL_INTERVAL_MS,
  MCP_STATUS_REFRESH_INTERVAL_MS,
} from "../../extensions/thiscloud-herdr-mcp.js";
import { shouldRefreshTerminalMetaOnSubmit } from "../../mods/thiscloud-gentle-panel/core/perf-coordinator.js";

test("P1 tui-sync: filterYoloBannerLines returns original array reference on clean chat frames and still strips banners", () => {
  const cleanLines = Array.from({ length: 400 }, (_, i) => `\x1b[36mAssistant line ${i}\x1b[0m: normal output text`);
  const fastResult = filterYoloBannerLines(cleanLines, { dropBlank: false });
  assert.equal(fastResult, cleanLines, "clean chat lines should take zero-copy fast path");

  const withBanner = [
    "\x1b[33m⚡ \x1b[1mYOLO\x1b[0m ON — auto-approving\x1b[0m",
    "no permission prompts · private paths stay blocked",
    "",
    "╭─ gentle-ai · dev binary override ─╮",
    "│ using local build                 │",
    "╰───────────────────────────────────╯",
    "Real chat message",
  ];
  const filtered = filterYoloBannerLines(withBanner, { dropBlank: false });
  assert.deepEqual(filtered, ["", "Real chat message"]);
  assert.deepEqual(filterYoloBannerLines(withBanner, { dropBlank: true }), ["Real chat message"]);
});

test("P1 tui-sync: inbox processors accept preParsed payload to avoid double readFileSync + JSON.parse", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tmh-p1-preparsed-"));
  const outboxDir = path.join(dir, "outbox");
  try {
    const submitFile = path.join(dir, "act-1.json");
    // Write marker that would fail JSON.parse if the processor re-read disk instead of using preParsed.
    fs.writeFileSync(submitFile, "NOT_JSON_SHOULD_NOT_BE_REPARSED", "utf8");
    const sent = [];
    const res = processComposerSubmitFile(
      submitFile,
      outboxDir,
      "sess-1",
      (content, opts) => sent.push({ content, opts }),
      { schema: "thiscloud.composer-submit/v1", id: "act-1", sessionId: "sess-1", text: "hola mundo", images: [] },
    );
    assert.equal(res.ok, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].content, "hola mundo");
    assert.equal(fs.existsSync(submitFile), false, "file must still be unlinked atomically");

    const cmdFile = path.join(dir, "cmd-1.json");
    fs.writeFileSync(cmdFile, "NOT_JSON_SHOULD_NOT_BE_REPARSED", "utf8");
    const cmds = [];
    const cmdRes = await processSubmitCommandActionFile(
      cmdFile,
      outboxDir,
      "sess-1",
      (text) => {
        cmds.push(text);
        return { ok: true };
      },
      { schema: "thiscloud.submit-command/v1", id: "cmd-1", sessionId: "sess-1", text: "/compact" },
    );
    assert.equal(cmdRes.ok, true);
    assert.deepEqual(cmds, ["/compact"]);
    assert.equal(fs.existsSync(cmdFile), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("P1 polling intervals: watched extensions back off to >=2000ms while preserving fast fallback without fs.watch", () => {
  assert.ok(TUI_INBOX_WATCHED_FALLBACK_POLL_MS >= 2000);
  assert.ok(TUI_PANEL_STATE_WATCHED_POLL_MS >= 2000);
  assert.equal(resolveWatchedFallbackPollMs(true, 250, 2500), 2500);
  assert.equal(resolveWatchedFallbackPollMs(false, 250, 2500), 250);

  assert.ok(JOBS_IDLE_POLL_INTERVAL_MS >= 2000);
  assert.ok(JOBS_ACTIVE_POLL_INTERVAL_MS <= 600);
  assert.ok(MCP_INBOX_WATCHED_POLL_INTERVAL_MS >= 2000);
  assert.ok(MCP_STATUS_REFRESH_INTERVAL_MS >= 15_000);
});

test("P1 composer submit: skips blocking fetchTerminalMeta when single snapshot uniquely owns cwd", () => {
  const singleSnap = { project: { cwd: "/repo/app" } };
  assert.equal(
    shouldRefreshTerminalMetaOnSubmit({
      terminal: "term-1",
      snapshot: singleSnap,
      matchBy: "cwd",
      snapshots: [singleSnap],
    }),
    false,
  );
  assert.equal(
    shouldRefreshTerminalMetaOnSubmit({
      terminal: "term-1",
      snapshot: singleSnap,
      matchBy: "cwd",
      snapshots: [singleSnap, { project: { cwd: "/repo/app" } }],
    }),
    true,
  );
  assert.equal(
    shouldRefreshTerminalMetaOnSubmit({
      terminal: "term-1",
      snapshot: null,
      matchBy: null,
      snapshots: [singleSnap],
    }),
    true,
  );
});

test("P1 structural: widget.render() does not invoke syncExtensionStatuses per frame", () => {
  const src = fs.readFileSync(
    path.resolve(import.meta.dirname, "../../extensions/thiscloud-herdr-tui-sync.js"),
    "utf8",
  );
  const idx = src.indexOf("const widget = {");
  assert.ok(idx > 0);
  const block = src.slice(idx, idx + 350);
  assert.doesNotMatch(block, /syncExtensionStatuses/);
});

test("TMH-85 T2 tui-sync: panel-state watcher never force-rewrites unchanged thiscloud-statuses and relaxes watched poll to >=5000ms", () => {
  assert.ok(
    TUI_PANEL_STATE_WATCHED_POLL_MS >= 5000,
    `expected TUI_PANEL_STATE_WATCHED_POLL_MS >= 5000, got ${TUI_PANEL_STATE_WATCHED_POLL_MS}`,
  );
  const src = fs.readFileSync(
    path.resolve(import.meta.dirname, "../../extensions/thiscloud-herdr-tui-sync.js"),
    "utf8",
  );
  const refreshIdx = src.indexOf("const refreshFromDisk =");
  assert.ok(refreshIdx > 0);
  const refreshBlock = src.slice(refreshIdx, refreshIdx + 420);
  assert.doesNotMatch(
    refreshBlock,
    /syncExtensionStatuses\(force\)/,
    "refreshFromDisk must never bypass sig deduplication by forwarding force=true into syncExtensionStatuses",
  );
  assert.match(refreshBlock, /syncExtensionStatuses\(false\)/);

  const watchIdx = src.indexOf("const startWatching = () => {");
  assert.ok(watchIdx > 0);
  const watchBlock = src.slice(watchIdx, watchIdx + 1200);
  assert.doesNotMatch(
    watchBlock,
    /watcher \? 1000 : 500/,
    "watched pollTimer must not wake up every 1000ms when fs.watch is active",
  );
});
