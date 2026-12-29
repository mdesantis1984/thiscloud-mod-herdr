import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  EXTENSION_STATUSES_SCHEMA,
  MCP_STATE_SCHEMA,
  parseBridgeCompanion,
  parseDesktopSnapshot,
  parseExtensionStatusesSnapshot,
  parseMcpStateSnapshot,
  resolveRoots,
} from "../../../mods/thiscloud-gentle-panel/core/feed.js";
import { matchSessionSnapshot } from "../../../mods/thiscloud-gentle-panel/core/matcher.js";
import { buildTodosCardModel, buildTodoContentCopyText, resolveTodoCopyUrl, resolveDoneColor, matchOddTaskFile } from "../../../mods/thiscloud-gentle-panel/features/todos/todos-model.js";
import { buildAgentsCardModel, matchesSessionHistoricalTask } from "../../../mods/thiscloud-gentle-panel/features/agents/agents-model.js";
import { buildChangesCardModel } from "../../../mods/thiscloud-gentle-panel/features/changes/changes-model.js";
import { buildChangesTree, flattenChangesTree } from "../../../mods/thiscloud-gentle-panel/features/changes/changes-tree.js";
import {
  parseUnifiedDiff,
  buildUntrackedDiffModel,
  parsePorcelainStageState,
  parseGitHubRemote,
  buildGitHubBlobUrl,
  parseAheadBehind,
  resolveParentDir,
  summarizeRepoChanges,
  clampDiffInspectorSize,
  computeResizedDiffSize,
} from "../../../mods/thiscloud-gentle-panel/features/changes/diff-parser.js";
import {
  parseAgyTranscript,
  parseGentleAgentTask,
  resolveAgentThreadPath,
  formatAgentThreadMarkdown,
  clampInspectorSize,
  computeResizedInspectorSize,
} from "../../../mods/thiscloud-gentle-panel/features/agents/agent-thread.js";
import {
  desktopSessionSlug,
  buildCancelSubagentAction,
  buildRefreshUsageAction,
  buildInboxActionPath,
  buildThiscloudMcpAction,
  buildMcpInboxPath,
  THISCLOUD_MCP_ACTION_SCHEMA,
} from "../../../mods/thiscloud-gentle-panel/core/actions.js";
import { buildStatsCardModel } from "../../../mods/thiscloud-gentle-panel/features/stats/stats-model.js";
import { buildIntegrationsCardModel } from "../../../mods/thiscloud-gentle-panel/features/integrations/integrations-model.js";
import {
  MCP_SCOPE_MODES,
  buildMcpServersCardModel,
  buildMcpInspectorModel,
  parseMcpConfigFallback,
  validateTimeoutInput,
  validateToolExposurePattern,
} from "../../../mods/thiscloud-gentle-panel/features/mcp/mcp-model.js";
import { resolveFileIcon, resolveEditorLanguage } from "../../../mods/thiscloud-gentle-panel/features/files/file-icons.js";
import {
  propagateGitMarks,
  validateEntryName,
  computeDuplicateName,
  buildFilesTreeRows,
} from "../../../mods/thiscloud-gentle-panel/features/files/files-model.js";
import {
  encodeSessionDirSlug,
  parseSessionSummary,
  buildSessionRenameRecord,
  filterAndSortSessions,
  buildResumeSessionArgv,
  buildNewSessionArgv,
  canTrashSession,
  formatSessionsCountBadge,
  clampSessionsModalSize,
  computeResizedSessionsModalSize,
} from "../../../mods/thiscloud-gentle-panel/features/sessions/sessions-model.js";
import {
  DEFAULT_RAIL_SECTION,
  RAIL_SECTIONS,
  RAIL_UTILITY_ACTIONS,
  buildRailBadges,
  formatRailZoomState,
  getRailSectionMeta,
  normalizeRailSection,
  resolveRailSectionClick,
} from "../../../mods/thiscloud-gentle-panel/shell/rail-model.js";
import {
  classifyViewerFile,
  computeFittedImageSize,
  formatSourceText,
  nextImageZoomFactor,
} from "../../../mods/thiscloud-gentle-panel/features/files/file-viewer-model.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");

test("layout thiscloud-herdr clones main default structure and adds gentle-shell panel", () => {
  const layout = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "presets/layouts/thiscloud-herdr.json"), "utf8"));
  assert.equal(layout.cloned_from?.name, "main");
  const find = (node, id) => {
    if (node?.id === id) return node;
    for (const c of node?.children ?? []) {
      const hit = find(c, id);
      if (hit) return hit;
    }
    return null;
  };
  const tabs = find(layout, "tabs");
  assert.equal(tabs?.content?.mod, "thiscloud-tabs");
  const body = find(layout, "panel-body");
  assert.equal(body?.type, "stack");
  const ids = body.children.map((c) => c.id);
  assert.deepEqual(ids, ["files", "changes", "gentle-shell"]);
  assert.equal(body.children[2].content.mod, "thiscloud-gentle-panel");
  const rail = find(layout, "activity-rail");
  assert.equal(rail?.size?.px, 42);
  assert.equal(rail?.content?.mod, "thiscloud-gentle-panel");
  assert.equal(rail?.content?.props?.view, "rail");
});

test("rail-model maps all 9 Gentle Shell sections, 4 bottom utilities, click toggle reducer, badges, and SVG icons", () => {
  assert.deepEqual(
    RAIL_SECTIONS.map((s) => s.id),
    ["files", "changes", "todos", "notes", "agents", "stats", "integrations", "mcp", "sessions"],
  );
  assert.deepEqual(
    RAIL_UTILITY_ACTIONS.map((u) => u.id),
    ["profiles", "providers", "usage", "settings"],
  );
  for (const item of [...RAIL_SECTIONS, ...RAIL_UTILITY_ACTIONS]) {
    assert.equal(fs.existsSync(path.join(REPO_ROOT, item.icon)), true, `missing icon ${item.icon}`);
  }
  assert.equal(fs.existsSync(path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/icons/panel-right-open.svg")), true);
  assert.equal(fs.existsSync(path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/icons/panel-right-close.svg")), true);

  assert.equal(normalizeRailSection("unknown"), DEFAULT_RAIL_SECTION);
  assert.equal(normalizeRailSection("changes"), "changes");
  assert.equal(getRailSectionMeta("mcp").label, "MCP Servers");

  // Click active while open collapses drawer; click another switches & opens; click while collapsed opens
  assert.deepEqual(resolveRailSectionClick("files", true, "files"), { section: "files", open: false });
  assert.deepEqual(resolveRailSectionClick("files", true, "changes"), { section: "changes", open: true });
  assert.deepEqual(resolveRailSectionClick("files", false, "files"), { section: "files", open: true });

  // Verify real desktop-feed/v1 (`state`, `agents.active`) and bridge-feed/v1 (`activity.active`, `subagents[].state`) schemas
  const badges = buildRailBadges(
    {
      changes: { files: [{ path: "a.js" }, { path: "b.js" }] },
      todo: {
        items: [
          { state: "in_progress" },
          { state: "done" },
          { state: "cancelled" },
        ],
      },
      agents: { active: 0, items: [{ state: "running" }, { state: "done" }] },
    },
    {
      state: "idle",
      activity: { active: [], recent: [] },
      subagents: [{ state: "running" }, { state: "completed" }],
      mcpServers: [{ name: "engram", enabled: true }, { name: "off", enabled: false }],
    },
  );
  assert.deepEqual(badges.changes, { count: 2, tone: "warning" });
  assert.deepEqual(badges.todos, { count: 1, tone: "accent" });
  assert.deepEqual(badges.agents, { count: 2, tone: "done" });
  assert.deepEqual(badges.mcp, { count: 1, tone: "done" });

  // Completed/cancelled todos & idle agents (including real empty Array `activity.active: []`) yield null badges
  const idleBadges = buildRailBadges(
    {
      changes: { files: [] },
      todo: { items: [{ state: "done" }, { state: "completed" }, { state: "cancelled" }] },
      agents: { active: 0, items: [{ state: "done" }] },
    },
    { state: "idle", activity: { active: [], recent: [] }, subagents: [], mcpServers: [] },
  );
  assert.equal(idleBadges.changes, null);
  assert.equal(idleBadges.todos, null);
  assert.equal(idleBadges.agents, null);
  assert.equal(idleBadges.mcp, null);

  // Plain bridge tool calls (`kind: "tool"`) must NOT inflate the Agents rail badge (only real subagents or active jobs do)
  const activeToolBadges = buildRailBadges(
    { agents: { active: 0, items: [] } },
    { state: "working", activity: { active: [{ id: "call-1", kind: "tool" }, { id: "call-2", kind: "tool" }], recent: [] }, subagents: [] },
  );
  assert.equal(activeToolBadges.agents, null);

  // Real bridge subagents in `activity.active` (`kind: "subagent"`) DO trigger the Agents rail badge while active
  const activeSubBadges = buildRailBadges(
    { agents: { active: 0, items: [] } },
    { state: "working", activity: { active: [{ id: "sub-1", kind: "subagent" }], recent: [] }, subagents: [] },
  );
  assert.deepEqual(activeSubBadges.agents, { count: 1, tone: "done" });

  // Stale/ghost `activity.active` when companion.state === "idle" must yield null Agents badge
  const staleIdleBadges = buildRailBadges(
    { agents: { active: 0, items: [] } },
    { state: "idle", activity: { active: [{ id: "sub-stale", kind: "subagent" }], recent: [] }, subagents: [] },
  );
  assert.equal(staleIdleBadges.agents, null);
});

test("rail-model formats live Herdr zoom percentage and boundary flags for the Activity Rail", () => {
  const z90 = formatRailZoomState(0.9);
  assert.equal(z90.factor, 0.9);
  assert.equal(z90.percent, 90);
  assert.equal(z90.label, "90%");
  assert.equal(z90.isDefault, false);
  assert.equal(z90.canZoomIn, true);
  assert.equal(z90.canZoomOut, true);
  assert.match(z90.tooltip, /90%/);
  assert.match(z90.tooltip, /100%/);

  const z100 = formatRailZoomState(1);
  assert.equal(z100.percent, 100);
  assert.equal(z100.label, "100%");
  assert.equal(z100.isDefault, true);
  assert.equal(z100.canZoomIn, true);
  assert.equal(z100.canZoomOut, true);

  const zMin = formatRailZoomState(0.5);
  assert.equal(zMin.percent, 50);
  assert.equal(zMin.canZoomOut, false);
  assert.equal(zMin.canZoomIn, true);

  const zMax = formatRailZoomState(3);
  assert.equal(zMax.percent, 300);
  assert.equal(zMax.canZoomIn, false);
  assert.equal(zMax.canZoomOut, true);

  const fallback = formatRailZoomState(undefined);
  assert.equal(fallback.percent, 100);
  assert.equal(fallback.label, "100%");
  assert.equal(fallback.isDefault, true);

  const mainSource = fs.readFileSync(path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/main.js"), "utf8");
  assert.match(mainSource, /app\.zoom_in/);
  assert.match(mainSource, /app\.zoom_out/);
  assert.match(mainSource, /app\.zoom_reset/);
});

test("resolveRoots returns default roots, expands ~/, ignores invalid entries and caps at 8", () => {
  const roots = resolveRoots(
    "/home/user",
    JSON.stringify({
      roots: [
        "~/custom/agent",
        "/opt/extra/agent/",
        "relative/ignored",
        "/home/user/.gentle-shell/agent",
        "/a1", "/a2", "/a3", "/a4", "/a5", "/a6", "/a7",
      ],
    }),
  );
  assert.equal(roots[0], "/home/user/.gentle-shell/agent");
  assert.equal(roots[1], "/home/user/.pi/agent");
  assert.equal(roots[2], "/home/user/custom/agent");
  assert.equal(roots[3], "/opt/extra/agent");
  assert.ok(!roots.includes("relative/ignored"));
  assert.equal(roots.length, 8);
});

test("resolveRoots discovers provisioned homes and path-based home from gentle-shell launcher config.json", () => {
  const launcherConfig = JSON.stringify({
    home: "~/custom-default/agent/",
    provisioned: {
      "/home/user/.gentle-shell/agent": { at: "2026-12-09T02:00:00.000Z" },
      "/home/user/.gentle-shell/profiles/older": { at: "2026-11-10T21:00:00.000Z" },
      "/home/user/.gentle-shell-work/agent": { at: "2026-12-09T04:00:00.000Z" },
      "relative/ignored": { at: "2026-12-10T00:00:00.000Z" },
    },
  });
  const roots = resolveRoots("/home/user", JSON.stringify(["/opt/override/agent"]), launcherConfig);
  assert.deepEqual(roots, [
    "/home/user/.gentle-shell/agent",
    "/home/user/.pi/agent",
    "/opt/override/agent",
    "/home/user/custom-default/agent",
    "/home/user/.gentle-shell-work/agent",
    "/home/user/.gentle-shell/profiles/older",
  ]);

  // Mode keywords like "isolated" or "link" and malformed JSON are ignored safely.
  const keywordRoots = resolveRoots(
    "/home/user",
    null,
    JSON.stringify({ home: "isolated", provisioned: { "/srv/work/agent": { at: "2026-12-09T00:00:00.000Z" } } }),
  );
  assert.deepEqual(keywordRoots, [
    "/home/user/.gentle-shell/agent",
    "/home/user/.pi/agent",
    "/srv/work/agent",
  ]);
  assert.deepEqual(resolveRoots("/home/user", null, "{broken-json"), [
    "/home/user/.gentle-shell/agent",
    "/home/user/.pi/agent",
  ]);
});

test("parseDesktopSnapshot validates schema and detects agy-cli provider", () => {
  assert.equal(parseDesktopSnapshot("{invalid"), null);
  assert.equal(parseDesktopSnapshot(JSON.stringify({ schema: "other/v1", identity: { sessionId: "x" } })), null);
  assert.equal(parseDesktopSnapshot(JSON.stringify({ schema: "gentle-shell.desktop-feed/v1" })), null);

  const parsed = parseDesktopSnapshot(
    JSON.stringify({
      schema: "gentle-shell.desktop-feed/v1",
      updatedAt: "2026-12-12T20:00:00.000Z",
      identity: {
        sessionId: "sess-1",
        cwd: "/repo/app",
        realCwd: "/repo/app",
        pid: 2295380,
        ppid: 2295348,
        ancestors: [25392, 4192],
        mode: "tui",
        agentDir: "/home/user/.gentle-shell/agent",
        herdr: null,
      },
      model: { id: "gemini-4-neon", provider: "agy-cli", effort: "high", profile: { name: "Gemini-Plata", tier: "standard" } },
      activity: { state: "working", streaming: true, label: "Working" },
      todo: { items: [], progress: { done: 0, total: 0, open: 0 }, current: null, truncated: false },
    }),
  );
  assert.ok(parsed);
  assert.equal(parsed.identity.sessionId, "sess-1");
  assert.equal(parsed.isAgyBridge, true);
  assert.equal(parsed.model.id, "gemini-4-neon");
});

test("parseBridgeCompanion parses optional thiscloud.bridge-feed/v1 and fails safely", () => {
  assert.equal(parseBridgeCompanion(null), null);
  assert.equal(parseBridgeCompanion(JSON.stringify({ schema: "wrong" })), null);
  const companion = parseBridgeCompanion(
    JSON.stringify({
      schema: "thiscloud.bridge-feed/v1",
      sessionId: "sess-1",
      provider: "agy-cli",
      activity: { tool: "read_file", detail: "src/index.ts" },
      integrations: [{ kind: "engram", label: "hakunamatata" }],
      mcpServers: [{ name: "sourcerudder", toolCount: 30 }],
      updatedAt: "2026-12-12T20:00:01.000Z",
    }),
  );
  assert.equal(companion?.sessionId, "sess-1");
  assert.equal(companion?.provider, "agy-cli");
  assert.equal(companion?.mcpServers?.[0]?.toolCount, 30);
});

test("matchSessionSnapshot matches deterministically by paneId, foregroundPid, terminalPid, and exact cwd", () => {
  const s1 = {
    updatedAt: "2026-12-12T19:00:00.000Z",
    identity: {
      sessionId: "same-cwd-old",
      cwd: "/repo/HakunaMatata",
      realCwd: "/repo/HakunaMatata",
      pid: 1002,
      ppid: 1001,
      ancestors: [1000],
      mode: "tui",
      herdr: null,
    },
  };
  const s2 = {
    updatedAt: "2026-12-12T20:00:00.000Z",
    identity: {
      sessionId: "same-cwd-target",
      cwd: "/repo/HakunaMatata",
      realCwd: "/repo/HakunaMatata",
      pid: 2295380,
      ppid: 2295348,
      ancestors: [25392, 4192],
      mode: "tui",
      herdr: null,
    },
  };
  const sPane = {
    updatedAt: "2026-12-12T18:00:00.000Z",
    identity: {
      sessionId: "pane-match",
      cwd: "/repo/Other",
      realCwd: "/repo/Other",
      pid: 9999,
      ppid: 9998,
      ancestors: [],
      mode: "tui",
      herdr: { paneId: "p-exact" },
    },
  };

  assert.equal(
    matchSessionSnapshot({ pane: "p-exact", terminalPid: 25392, foregroundPid: 2295348, cwd: "/repo/HakunaMatata" }, [s1, s2, sPane]).matchBy,
    "paneId",
  );

  const byFg = matchSessionSnapshot({ pane: "p-2", terminalPid: 1000, foregroundPid: 2295348, cwd: "/repo/HakunaMatata" }, [s1, s2]);
  assert.equal(byFg.matchBy, "foregroundPid");
  assert.equal(byFg.snapshot.identity.sessionId, "same-cwd-target");

  const byTerm = matchSessionSnapshot({ pane: "p-2", terminalPid: 1000, foregroundPid: null, cwd: "/repo/HakunaMatata" }, [s1, s2]);
  assert.equal(byTerm.matchBy, "terminalPid");
  assert.equal(byTerm.snapshot.identity.sessionId, "same-cwd-old");

  const byCwd = matchSessionSnapshot({ pane: "p-3", terminalPid: 7777, foregroundPid: 7778, cwd: "/repo/HakunaMatata/" }, [s1, s2]);
  assert.equal(byCwd.matchBy, "cwd");
  assert.equal(byCwd.snapshot.identity.sessionId, "same-cwd-target");

  const noPrefixMatch = matchSessionSnapshot({ pane: "p-4", terminalPid: 7777, foregroundPid: 7778, cwd: "/repo/HakunaMatata-v2" }, [s1, s2]);
  assert.equal(noPrefixMatch.snapshot, null);
  assert.equal(noPrefixMatch.matchBy, null);

  // Two instances in the same repository: when another terminal owns s2's PIDs (excludeTerminalPids),
  // a brand-new sibling terminal in the same cwd MUST NOT hijack s2 via cwd fallback.
  const noHijack = matchSessionSnapshot(
    {
      pane: "p-sibling",
      terminalPid: 1204640,
      foregroundPid: 1207890,
      cwd: "/repo/HakunaMatata",
      excludeTerminalPids: [1000, 1001, 25392, 2295348],
    },
    [s1, s2],
  );
  assert.equal(noHijack.snapshot, null);
  assert.equal(noHijack.matchBy, null);
});

test("TMH-46 S3: buildStatsCardModel accepts both canonical context.window and legacy context.contextWindow", () => {
  const legacyContextSnap = {
    identity: { sessionId: "s-legacy-ctx" },
    context: { percent: 25, tokens: 50000, contextWindow: 200000 },
    stats: { turns: 1, toolCalls: 2, toolErrors: 0, cost: 0.01, input: 1000, output: 200, cacheRead: 0, cacheWrite: 0, cacheHitRate: 0, durationMs: 1000, models: [] },
  };
  const stats = buildStatsCardModel(legacyContextSnap);
  assert.ok(stats.context, "expected context bar to render when only contextWindow is provided");
  assert.equal(stats.context.percent, 25);
  assert.match(stats.context.label, /200k/);
});

test("TMH-46 S2: main.js enforces excludeTerminalPids on every matchSessionSnapshot call and watches all desktop telemetry dirs", () => {
  const mainSource = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSource, /buildMatchTarget\s*\(/, "main.js must centralize snapshot matching target in buildMatchTarget()");

  const callRegex = /matchSessionSnapshot\s*\(([\s\S]*?)\)\s*;/g;
  const calls = [...mainSource.matchAll(callRegex)];
  assert.ok(calls.length >= 4, `expected at least 4 matchSessionSnapshot call sites, found ${calls.length}`);
  for (const match of calls) {
    const body = match[1];
    assert.ok(
      body.includes("buildMatchTarget(") || body.includes("excludeTerminalPids"),
      `matchSessionSnapshot call missing multi-terminal PID isolation:\n${body.slice(0, 200)}`,
    );
  }

  const watcherBlock = mainSource.match(/ensureWatchers\s*\([^)]*\)\s*\{[\s\S]*?for\s*\(const root of roots\)\s*\{([\s\S]*?)\n    \}/);
  assert.ok(watcherBlock, "ensureWatchers(roots, cx) loop must exist");
  for (const sub of ["desktop/sessions", "desktop/bridge", "desktop/thiscloud-mcp", "desktop/thiscloud-statuses", "desktop/thiscloud-commands"]) {
    assert.ok(watcherBlock[1].includes(sub), `ensureWatchers must watch ${sub}`);
  }
});

test("TMH-46 S1: forward-compatible desktop-feed v1.x, dropped todos, planned denominator, and rail open count", () => {
  // 1. parseDesktopSnapshot accepts minor forward-compatible v1.x and preserves additive statuses/integrations
  const minorSnap = parseDesktopSnapshot(
    JSON.stringify({
      schema: "gentle-shell.desktop-feed/v1.2",
      updatedAt: "2026-12-18T03:00:00.000Z",
      identity: { sessionId: "sess-v12", cwd: "/repo" },
      statuses: [{ key: "engram", text: "🧠 repo · ready" }],
      integrations: [{ id: "native-int", kind: "account", label: "Native", detail: "Pro", state: "ready" }],
      todo: {
        items: [
          { id: 1, title: "Done task", state: "done", note: null },
          { id: 2, title: "Dropped task", state: "dropped", note: null },
          { id: 3, title: "Legacy status task", status: "in_progress", note: "working" },
        ],
        progress: { done: 1, total: 3, open: 1 },
        current: "Legacy status task",
        truncated: false,
      },
    }),
  );
  assert.ok(minorSnap);
  assert.equal(minorSnap.schema, "gentle-shell.desktop-feed/v1.2");
  assert.equal(Array.isArray(minorSnap.statuses), true);
  assert.equal(Array.isArray(minorSnap.integrations), true);
  assert.equal(parseDesktopSnapshot(JSON.stringify({ schema: "gentle-shell.desktop-feed/v2", identity: { sessionId: "x" } })), null);

  // 2. buildTodosCardModel maps dropped/abandoned/obsolete to cancelled and excludes them from planned denominator
  const model = buildTodosCardModel(minorSnap);
  assert.equal(model.done, 1);
  assert.equal(model.total, 2);
  assert.equal(model.open, 1);
  assert.equal(model.counterText, "1/2");
  assert.equal(model.items[1].state, "cancelled");
  assert.equal(model.items[1].isCancelled, true);
  assert.equal(model.items[1].glyph, "×");
  assert.equal(model.items[2].state, "in_progress");
  assert.equal(model.items[2].isActive, true);

  // 3. When all remaining tasks are done and one is dropped, counter is 2/2 and rail badge is null
  const allDoneWithDropped = {
    identity: { sessionId: "sess-done" },
    todo: {
      items: [
        { id: 1, title: "A", state: "done" },
        { id: 2, title: "B", state: "done" },
        { id: 3, title: "C", state: "dropped" },
      ],
      progress: { done: 2, total: 3, open: 0 },
    },
  };
  assert.equal(buildTodosCardModel(allDoneWithDropped).counterText, "2/2");
  assert.equal(buildRailBadges(allDoneWithDropped).todos, null);

  // 4. Forward-compatible unknown future terminal status trusts progress.open === 0 for rail badge
  const futureTerminalSnap = {
    identity: { sessionId: "sess-future" },
    todo: {
      items: [
        { id: 1, title: "A", state: "done" },
        { id: 2, title: "B", state: "superseded_future_status" },
      ],
      progress: { done: 1, total: 2, open: 0 },
    },
  };
  assert.equal(buildRailBadges(futureTerminalSnap).todos, null);
  assert.equal(buildTodosCardModel(futureTerminalSnap).counterText, "1/1");

  // 5. Fallback without progress object still excludes dropped/skipped/abandoned/obsolete
  const noProgressDropped = {
    identity: { sessionId: "sess-noprogress" },
    todo: {
      items: [
        { id: 1, title: "A", state: "dropped" },
        { id: 2, title: "B", state: "skipped" },
        { id: 3, title: "C", state: "abandoned" },
      ],
    },
  };
  assert.equal(buildRailBadges(noProgressDropped).todos, null);
  assert.equal(buildTodosCardModel(noProgressDropped).counterText, "0/0");
});

test("buildTodosCardModel uses 'To Do' title, omits shortcutHint, formats copy payloads and green completed state", () => {
  const emptyNoSession = buildTodosCardModel(null);
  assert.equal(emptyNoSession.title, "To Do");
  assert.equal(emptyNoSession.shortcutHint, undefined);
  assert.equal(emptyNoSession.counterText, "0/0");
  assert.equal(emptyNoSession.hasSession, false);
  assert.equal(emptyNoSession.items.length, 0);

  const snapshot = {
    identity: {
      sessionId: "s-1",
      sessionFile: "/home/user/.gentle-shell/agent/sessions/proj/s-1.jsonl",
      realCwd: "/repo/HakunaMatata",
    },
    sourcePath: "/home/user/.gentle-shell/agent/desktop/sessions/s-1.json",
    todo: {
      items: [
        { id: 1, title: "M0: Done task", state: "done", note: null },
        {
          id: 19,
          title: "M1: Generalized payment connectors store, schema & gateway RBAC",
          state: "in_progress",
          note: "starting backend connectors store, encryption, schema, and gateway proxy/RBAC",
        },
        { id: 20, title: "M2: Mercado Pago Checkout Pro", state: "pending", note: null },
        { id: 21, title: "M3: Cancelled item", state: "cancelled", note: null },
        { id: 22, title: "M4: Blocked item", state: "blocked", note: "Waiting on user decision" },
      ],
      progress: { done: 1, total: 5, open: 3 },
      current: "M1: Generalized payment connectors store, schema & gateway RBAC",
      truncated: false,
    },
  };

  const model = buildTodosCardModel(snapshot, { oddTaskFile: "/repo/HakunaMatata/odd/tasks/hakuna-mp.md" });

  assert.equal(model.title, "To Do");
  assert.equal(model.shortcutHint, undefined);
  assert.equal(model.hasSession, true);
  assert.equal(model.counterText, "1/4");
  assert.equal(model.items[0].glyph, "✓");
  assert.equal(model.items[0].isCompleted, true);
  assert.equal(model.items[1].glyph, "◐");
  assert.equal(model.items[1].isActive, true);
  assert.equal(model.items[1].note, "starting backend connectors store, encryption, schema, and gateway proxy/RBAC");
  assert.equal(model.items[2].glyph, "○");
  assert.equal(model.items[2].isCompleted, false);
  assert.equal(model.items[3].glyph, "×");
  assert.equal(model.items[3].isCompleted, false);
  assert.equal(model.items[4].glyph, "⊘");
  assert.equal(model.items[4].isBlocked, true);
  assert.equal(model.items[4].note, "Waiting on user decision");

  // Copy URL prioritizes matched ODD task file, falls back to sessionFile, then snapshot sourcePath
  assert.equal(model.copyUrl, "/repo/HakunaMatata/odd/tasks/hakuna-mp.md");
  assert.equal(resolveTodoCopyUrl(snapshot, null), "/home/user/.gentle-shell/agent/sessions/proj/s-1.jsonl");
  assert.equal(
    resolveTodoCopyUrl({ identity: { sessionId: "s-1" }, sourcePath: "/mock/s-1.json" }, null),
    "/mock/s-1.json",
  );
  assert.equal(resolveTodoCopyUrl(null, null), null);

  // Copy content formats readable Markdown checklist with progress and notes
  const content = buildTodoContentCopyText(model, "HakunaMatata");
  assert.match(content, /^# To Do \(1\/4\) — HakunaMatata/m);
  assert.match(content, /^- \[x\] M0: Done task$/m);
  assert.match(content, /^- \[ \] \[in_progress\] M1: Generalized payment connectors store, schema & gateway RBAC$/m);
  assert.match(content, /^  - starting backend connectors store, encryption, schema, and gateway proxy\/RBAC$/m);
  assert.match(content, /^- \[ \] M2: Mercado Pago Checkout Pro$/m);
  assert.match(content, /^- \[ \] \[blocked\] M4: Blocked item$/m);
  assert.match(content, /^  - Waiting on user decision$/m);

  // Completed color is unmistakably green on both dark and light themes
  assert.equal(resolveDoneColor({ background: "#141418" }), "#4ade80");
  assert.equal(resolveDoneColor({ background: "#fafafa" }), "#15803d");

  // ODD task file matcher only returns files matching actual todo content
  assert.equal(
    matchOddTaskFile(
      snapshot.todo.items,
      [
        { path: "/repo/HakunaMatata/odd/tasks/unrelated.md", content: "# Other feature\nUnrelated tasks" },
        { path: "/repo/HakunaMatata/odd/tasks/hakuna-mp.md", content: "- M2: Mercado Pago Checkout Pro\n- M1: Generalized payment connectors store" },
      ],
    ),
    "/repo/HakunaMatata/odd/tasks/hakuna-mp.md",
  );
  assert.equal(
    matchOddTaskFile(snapshot.todo.items, [{ path: "/repo/odd/tasks/nope.md", content: "nothing matches" }]),
    null,
  );
});

test("buildAgentsCardModel renders idle empty state, Gentle Shell subagents, and live pi-bridge-cli-agy streaming", () => {
  const idle = buildAgentsCardModel(null, null, { nowMs: 1_700_000_010_000 });
  assert.equal(idle.title, "Agents");
  assert.equal(idle.statusLabel, "idle");
  assert.equal(idle.emptyText, "none running · /gentle:agents");
  assert.equal(idle.agents.length, 0);
  assert.equal(idle.bridgeActive.length, 0);

  const snapshot = {
    identity: { sessionId: "sess-ag", agentDir: "/home/user/.gentle-shell/agent" },
    agents: {
      items: [
        {
          id: "sub-run-1",
          name: "explorer",
          role: null,
          state: "running",
          step: "reading src/provider.ts",
          model: "agy-cli/gemini-4-neon",
          thinking: "high",
          spend: { tokens: 12400, cost: 0 },
        },
        {
          id: "sub-done-2",
          name: "verifier",
          role: null,
          state: "done",
          step: "completed",
          model: "agy-cli/gemini-4-neon",
          thinking: "medium",
          spend: { tokens: 772678, cost: 0.3637 },
        },
        {
          id: "sub-fail-3",
          name: "gentle-ai-worker",
          role: null,
          state: "failed",
          step: "failed",
          model: "claude-bridge/claude-sonnet-5-5",
          thinking: "high",
          spend: { tokens: 45000, cost: 0.12 },
        },
      ],
      active: 1,
      spend: { runs: 3, tokens: 830078, cost: 0.4837 },
    },
  };

  const companion = {
    schema: "thiscloud.bridge-feed/v1",
    sessionId: "sess-ag",
    provider: "agy-cli",
    state: "working",
    activity: {
      active: [
        { id: "tc1", kind: "subagent", name: "Subagent: Codebase Researcher", toolKind: "other", startedAtMs: 1_700_000_005_000 },
        { id: "tc2", kind: "tool", name: "Read src/index.ts", toolKind: "read", startedAtMs: 1_700_000_008_000 },
      ],
      recent: [
        { id: "tc0", kind: "tool", name: "Run npm test", status: "completed", durationMs: 420 },
      ],
    },
  };

  const model = buildAgentsCardModel(snapshot, companion, { nowMs: 1_700_000_010_000 });
  assert.equal(model.statusLabel, "2 running · 1 tool");
  assert.equal(model.agents.length, 3);
  assert.equal(model.agents[0].isRunning, true);
  assert.equal(model.agents[0].canCancel, true);
  assert.equal(model.agents[0].spendText, "12.4k · $0.00");
  assert.equal(model.agents[1].isCompleted, true);
  assert.equal(model.agents[1].glyph, "✓");
  assert.equal(model.agents[1].spendText, "772.7k · $0.36");
  assert.equal(model.agents[2].isFailed, true);
  assert.equal(model.agents[2].glyph, "✗");
  assert.equal(model.bridgeActive.length, 2);
  assert.equal(model.bridgeActive[0].kind, "subagent");
  assert.equal(model.bridgeActive[0].elapsedText, "5s");
  assert.equal(model.bridgeRecent.length, 1);
  assert.equal(model.bridgeRecent[0].durationText, "0.4s");

  // Native agy subagents from companion.subagents[] surface directly in the Agents card
  const agyOnly = buildAgentsCardModel(
    { identity: { sessionId: "sess-agy" }, agents: { items: [], active: 0 } },
    {
      schema: "thiscloud.bridge-feed/v1",
      sessionId: "sess-agy",
      provider: "agy-cli",
      state: "working",
      subagents: [
        { id: "bad-file", name: "File ../../../home/u/.gentle-shell/foo.md", typeName: null, state: "completed", startedAtMs: 1_700_000_000_000, durationMs: 10 },
        { id: "sub-1", name: "Security Verifier", typeName: "research", state: "running", startedAtMs: 1_700_000_002_000, durationMs: null },
        { id: "sub-2", name: "Codebase Explorer", typeName: "research", state: "completed", startedAtMs: 1_700_000_000_000, durationMs: 3200 },
      ],
      activity: { active: [], recent: [{ id: "e1", name: "MCP Tool ask_user_choice", status: "completed", durationMs: 10 }] },
    },
    {
      nowMs: 1_700_000_010_000,
      historicalTasks: [
        { id: "mxko-1", agent: "gentle-ai-verify", label: "Verify mDNS", status: "completed", model: "agy-cli/gemini-4-neon", thinking: "low", startedAt: 1000, endedAt: 4500, threadPath: "/mock/mxko-1.json" },
      ],
    },
  );
  assert.equal(agyOnly.statusLabel, "1 running");
  assert.equal(agyOnly.agents.length, 3);
  assert.equal(agyOnly.agents.some((a) => a.name.startsWith("File ")), false);
  assert.equal(agyOnly.bridgeRecent.length, 0);
  assert.equal(agyOnly.agents[0].source, "agy");
  assert.equal(agyOnly.agents[0].name, "Security Verifier");
  assert.equal(agyOnly.agents[0].isRunning, true);
  assert.equal(agyOnly.agents[0].metaText, "agy · research");
  assert.equal(agyOnly.agents[0].spendText, "8s");
  assert.equal(agyOnly.agents[1].isCompleted, true);
  assert.equal(agyOnly.agents[1].glyph, "✓");
  assert.equal(agyOnly.agents[1].spendText, "3.2s");
  assert.equal(agyOnly.agents[2].source, "gentle");
  assert.equal(agyOnly.agents[2].name, "Verify mDNS");
  assert.equal(agyOnly.agents[2].threadPath, "/mock/mxko-1.json");

  // Historical gentle-agents tasks must strictly match the active sessionId, never leak across sessions via cwd
  assert.equal(
    matchesSessionHistoricalTask({ id: "t-old", parentSessionId: "sess-old", cwd: "/repo/CamView" }, "sess-new"),
    false,
  );
  assert.equal(
    matchesSessionHistoricalTask({ id: "t-same", parentSessionId: "sess-new", cwd: "/repo/CamView" }, "sess-new"),
    true,
  );
  assert.equal(
    matchesSessionHistoricalTask({ id: "t-missing", cwd: "/repo/CamView" }, "sess-new"),
    false,
  );
  assert.equal(
    matchesSessionHistoricalTask({ id: "t-same", parentSessionId: "sess-new", cwd: "/repo/CamView" }, ""),
    false,
  );

  const scopedSession = buildAgentsCardModel(
    { identity: { sessionId: "sess-new" }, agents: { items: [], active: 0 } },
    { schema: "thiscloud.bridge-feed/v1", sessionId: "sess-new", provider: "agy-cli", state: "idle", subagents: [], activity: { active: [], recent: [] } },
    {
      historicalTasks: [
        { id: "old-1", parentSessionId: "sess-old", agent: "gentle-ai-verify", label: "Verify T11-A5", status: "completed" },
        { id: "cur-1", parentSessionId: "sess-new", agent: "gentle-ai-worker", label: "Current task", status: "completed" },
      ],
    },
  );
  assert.equal(scopedSession.agents.length, 1);
  assert.equal(scopedSession.agents[0].id, "cur-1");
});

test("actions.js builds valid gentle-shell.desktop-action/v1 cancel_subagent payloads and safe inbox paths", () => {
  assert.equal(desktopSessionSlug("sess_123-ok"), "sess_123-ok");
  assert.match(desktopSessionSlug("bad/session:id"), /^[0-9a-f]{64}$/);

  const action = buildCancelSubagentAction("sess-1", "sub-run-1", "2026-12-12T20:40:00.000Z", "act_1");
  assert.deepEqual(action, {
    schema: "gentle-shell.desktop-action/v1",
    id: "act_1",
    sessionId: "sess-1",
    kind: "cancel_subagent",
    args: { id: "sub-run-1" },
    createdAt: "2026-12-12T20:40:00.000Z",
  });
  assert.equal(buildCancelSubagentAction("", "sub-1", "2026-12-12T20:40:00.000Z", "act_1"), null);
  assert.equal(buildCancelSubagentAction("sess-1", "", "2026-12-12T20:40:00.000Z", "act_1"), null);

  assert.equal(
    buildInboxActionPath("/home/user/.gentle-shell/agent", "sess-1", "act_1"),
    "/home/user/.gentle-shell/agent/desktop/inbox/sess-1/act_1.json",
  );
});

test("agent-thread.js parses live agy transcript.jsonl and gentle-agents task JSON with currentStep and bounded items", () => {
  const agyJsonl = [
    JSON.stringify({ step_index: 0, source: "SYSTEM", type: "SYSTEM_MESSAGE", status: "DONE", content: "Huge system prompt" }),
    JSON.stringify({
      step_index: 1,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      model: "gemini-4-neon-high",
      tool_calls: [{ name: "run_command", arguments: JSON.stringify({ toolSummary: "Check Proxmox ZFS pools", CommandLine: "ssh root@pve zpool list" }) }],
      content: "",
    }),
    JSON.stringify({
      step_index: 2,
      source: "MODEL",
      type: "GENERIC",
      status: "RUNNING",
      content: "Created At: 2026-12-12T23:09:07-03:00\nTool is running as a background task",
    }),
    JSON.stringify({
      step_index: 3,
      source: "MODEL",
      type: "PLANNER_RESPONSE",
      status: "DONE",
      content: "Inspecting backup retention across nas-zfs.",
    }),
  ].join("\n");

  const agyThread = parseAgyTranscript(agyJsonl);
  assert.equal(agyThread.stepCount, 4);
  assert.equal(agyThread.model, "gemini-4-neon-high");
  assert.equal(agyThread.items.length, 2);
  assert.equal(agyThread.items[0].kind, "tool");
  assert.equal(agyThread.items[0].name, "run_command");
  assert.equal(agyThread.items[0].detail, "Check Proxmox ZFS pools");
  assert.equal(agyThread.items[0].running, true);
  assert.equal(agyThread.items[1].kind, "text");
  assert.match(agyThread.items[1].text, /backup retention/);
  assert.equal(agyThread.currentStep, "run_command · Check Proxmox ZFS pools");

  const gentleJson = JSON.stringify({
    task: { id: "task-1", agent: "gentle-ai-explore", status: "running", task: "Inspect auth middleware" },
    thread: {
      items: [
        { kind: "tool", name: "grep", args: "authMiddleware", running: true, isError: false, output: "" },
        { kind: "text", text: "Found middleware in src/auth.ts" },
      ],
    },
  });
  const gentleThread = parseGentleAgentTask(gentleJson);
  assert.equal(gentleThread.prompt, "Inspect auth middleware");
  assert.equal(gentleThread.items.length, 2);
  assert.equal(gentleThread.currentStep, "grep · authMiddleware");

  assert.equal(
    resolveAgentThreadPath({ source: "agy", conversationId: "abc-123", transcriptPath: null }, null, "/home/u"),
    "/home/u/.gemini/antigravity-cli/brain/abc-123/.system_generated/logs/transcript.jsonl",
  );
  assert.equal(
    resolveAgentThreadPath({ source: "gentle", id: "mxg7-1" }, { identity: { agentDir: "/home/u/.gentle-shell/agent" } }, "/home/u"),
    "/home/u/.gentle-shell/agent/gentle-agents/tasks/mxg7-1.json",
  );
});

test("agent-thread.js exports full untruncated history as valid Markdown (.md) with safe code fences", () => {
  const longPrompt = "Investigate profile loading ".repeat(30).trim();
  const longOutput = "line\n```bash\necho hi\n```\n" + "x".repeat(600);
  const gentleJson = JSON.stringify({
    task: {
      id: "task-md-1",
      agent: "gentle-ai-explore",
      model: "agy-cli/gemini-4-hydrogen",
      status: "completed",
      task: longPrompt,
    },
    thread: {
      items: [
        { kind: "thinking", text: "Need to inspect shell rc files without touching secrets." },
        { kind: "tool", name: "read", args: { path: "/home/u/.bashrc" }, running: false, isError: false, output: longOutput },
        { kind: "text", text: "Final findings:\n- `work-profile` sets `PI_CODING_AGENT_DIR`." },
      ],
    },
  });

  const fullThread = parseGentleAgentTask(gentleJson, { full: true });
  assert.equal(fullThread.prompt, longPrompt);
  assert.equal(fullThread.items.length, 3);
  assert.equal(fullThread.items[1].output, longOutput);

  const md = formatAgentThreadMarkdown(
    {
      name: "validate work-profile source",
      source: "gentle",
      metaText: "gentle-ai-explore · gemini-4-hydrogen · low",
      state: "completed",
      spendText: "55s",
      threadPath: "/home/u/.gentle-shell/agent/gentle-agents/tasks/task-md-1.json",
    },
    fullThread,
  );

  assert.match(md, /^# validate work-profile source\n/);
  assert.match(md, /- \*\*Status:\*\* Completed/);
  assert.match(md, /- \*\*Source \/ Model:\*\* gentle-ai-explore · gemini-4-hydrogen · low/);
  assert.match(md, /- \*\*Steps:\*\* 3/);
  assert.match(md, /- \*\*Thread File:\*\* `\/home\/u\/\.gentle-shell\/agent\/gentle-agents\/tasks\/task-md-1\.json`/);
  assert.match(md, /## Assigned Task\n\nInvestigate profile loading/);
  assert.ok(md.includes(longPrompt), "full prompt must not be truncated in markdown export");
  assert.match(md, /### 1\. Thinking\n\n> Need to inspect shell rc files without touching secrets\./);
  assert.match(md, /### 2\. Tool: `read` — `u\/\.bashrc` \(✓\)/);
  assert.ok(md.includes("~~~~text\n" + longOutput + "\n~~~~"), "code fence must escalate when output contains triple backticks");
  assert.match(md, /### 3\. Response\n\nFinal findings:\n- `work-profile` sets `PI_CODING_AGENT_DIR`\./);

  // Full agy transcript parsing preserves more than 40 items without truncation
  const manyLines = Array.from({ length: 45 }, (_, idx) =>
    JSON.stringify({ step_index: idx, type: "PLANNER_RESPONSE", content: `Step content ${idx}` }),
  ).join("\n");
  assert.equal(parseAgyTranscript(manyLines).items.length, 40);
  assert.equal(parseAgyTranscript(manyLines, { full: true }).items.length, 45);
});

test("agent-thread.js clamps and computes floating inspector resize geometry", () => {
  assert.deepEqual(clampInspectorSize(100, 100), { width: 480, height: 340 });
  assert.deepEqual(clampInspectorSize(5000, 5000), { width: 1600, height: 1000 });
  assert.deepEqual(clampInspectorSize(900, 620), { width: 900, height: 620 });

  assert.deepEqual(computeResizedInspectorSize({ width: 780, height: 560 }, 120, 80, "e"), { width: 900, height: 560 });
  assert.deepEqual(computeResizedInspectorSize({ width: 780, height: 560 }, 120, 80, "s"), { width: 780, height: 640 });
  assert.deepEqual(computeResizedInspectorSize({ width: 780, height: 560 }, 120, 80, "se"), { width: 900, height: 640 });
  assert.deepEqual(computeResizedInspectorSize({ width: 500, height: 360 }, -100, -100, "se"), { width: 480, height: 340 });
});

test("buildChangesCardModel formats clean, pre-scan, dirty files, tracked-first priority, worktrees, and expand cap", () => {
  const empty = buildChangesCardModel(null);
  assert.equal(empty.title, "Changes");
  assert.equal(empty.statusLabel, "idle");
  assert.equal(empty.emptyText, "No active session");

  const scanning = buildChangesCardModel({ project: { branch: "main" }, changes: null });
  assert.equal(scanning.statusLabel, "scanning");
  assert.equal(scanning.branch, "main");
  assert.equal(scanning.isScanning, true);

  const clean = buildChangesCardModel({
    project: { branch: "feat/herdr-gentle-panel" },
    changes: { files: [], summary: { files: 0, added: 0, deleted: 0 }, worktrees: [], truncated: false },
  });
  assert.equal(clean.statusLabel, "clean");
  assert.equal(clean.isClean, true);
  assert.equal(clean.totalFiles, 0);

  const files = [
    { path: "assets/logo.png", status: "untracked", added: null, deleted: null },
    { path: "docs/a.md", status: "untracked", added: 10, deleted: 0 },
    { path: "docs/b.md", status: "untracked", added: 20, deleted: 0 },
    { path: "docs/c.md", status: "untracked", added: 30, deleted: 0 },
    { path: "docs/d.md", status: "untracked", added: 40, deleted: 0 },
    { path: "docs/e.md", status: "untracked", added: 50, deleted: 0 },
    { path: "src/app.js", status: "modified", added: 42, deleted: 7 },
    { path: "src/old.js", status: "deleted", added: 0, deleted: 15 },
  ];
  const dirty = buildChangesCardModel(
    {
      project: { branch: "feature/demo-driver" },
      changes: {
        files,
        summary: { files: 8, added: 192, deleted: 22 },
        worktrees: [{ root: "/repo/.worktrees/hotfix-auth", branch: "fix/auth", files: 3 }],
        truncated: true,
      },
    },
    { showAll: false },
  );

  assert.equal(dirty.statusLabel, "8 files");
  assert.equal(dirty.isClean, false);
  assert.equal(dirty.addedText, "+192");
  assert.equal(dirty.deletedText, "-22");
  assert.equal(dirty.visibleFiles.length, 6);
  assert.equal(dirty.hiddenCount, 2);
  // Tracked modified/deleted files must surface before untracked files
  assert.equal(dirty.visibleFiles[0].path, "src/app.js");
  assert.equal(dirty.visibleFiles[0].badge, "M");
  assert.equal(dirty.visibleFiles[0].addedText, "+42");
  assert.equal(dirty.visibleFiles[0].deletedText, "-7");
  assert.equal(dirty.visibleFiles[1].path, "src/old.js");
  assert.equal(dirty.visibleFiles[1].badge, "D");
  assert.equal(dirty.visibleFiles[2].path, "assets/logo.png");
  assert.equal(dirty.visibleFiles[2].badge, "?");
  assert.equal(dirty.visibleFiles[2].isBinaryOrUncounted, true);
  assert.equal(dirty.worktrees.length, 1);
  assert.equal(dirty.worktrees[0].label, "fix/auth");
  assert.equal(dirty.worktrees[0].name, "hotfix-auth");
  assert.equal(dirty.worktrees[0].filesLabel, "3 files");
  assert.equal(dirty.truncated, true);

  const expanded = buildChangesCardModel(
    { project: { branch: "main" }, changes: { files, summary: { files: 8, added: 192, deleted: 22 }, worktrees: [], truncated: false } },
    { showAll: true },
  );
  assert.equal(expanded.visibleFiles.length, 8);
  assert.equal(expanded.hiddenCount, 0);
});

test("changes-tree.js compresses single-child folders, filters tracked/untracked, and flattens with collapse support", () => {
  const files = [
    { path: "infra-demo/runbooks/header-auth.md", status: "modified", added: 6, deleted: 0 },
    { path: "docs/img/a.png", status: "untracked", added: null, deleted: null },
    { path: "docs/img/b.png", status: "untracked", added: null, deleted: null },
    { path: "README.md", status: "modified", added: 2, deleted: 1 },
  ];

  const allTree = buildChangesTree(files, { filter: "all" });
  // Folders first, compressed single-child path "infra-demo/runbooks" and "docs/img", then root files
  assert.equal(allTree.counts.all, 4);
  assert.equal(allTree.counts.tracked, 2);
  assert.equal(allTree.counts.untracked, 2);
  assert.equal(allTree.nodes.length, 3);
  assert.equal(allTree.nodes[0].kind, "dir");
  assert.equal(allTree.nodes[0].label, "infra-demo/runbooks");
  assert.equal(allTree.nodes[0].fileCount, 1);
  assert.equal(allTree.nodes[1].kind, "dir");
  assert.equal(allTree.nodes[1].label, "docs/img");
  assert.equal(allTree.nodes[1].fileCount, 2);
  assert.equal(allTree.nodes[2].kind, "file");
  assert.equal(allTree.nodes[2].name, "README.md");

  const flatOpen = flattenChangesTree(allTree.nodes, new Set());
  assert.equal(flatOpen.length, 6);
  const flatCollapsed = flattenChangesTree(allTree.nodes, new Set([allTree.nodes[1].key]));
  assert.equal(flatCollapsed.length, 4);

  const trackedOnly = buildChangesTree(files, { filter: "tracked" });
  assert.equal(trackedOnly.nodes.length, 2);
  assert.equal(trackedOnly.nodes.some((n) => n.label === "docs/img"), false);
});

test("diff-parser.js aligns side-by-side pairs, handles unified rows, untracked files, binaries, and porcelain stage state", () => {
  const sampleDiff = [
    "diff --git a/src/app.js b/src/app.js",
    "index 1111111..2222222 100644",
    "--- a/src/app.js",
    "+++ b/src/app.js",
    "@@ -10,4 +10,5 @@ function greet() {",
    " const a = 1;",
    "-const b = 2;",
    "-const c = 3;",
    "+const b = 20;",
    "+const c = 30;",
    "+const d = 40;",
    " return a + b;",
  ].join("\n");

  const parsed = parseUnifiedDiff(sampleDiff);
  assert.equal(parsed.isBinary, false);
  assert.equal(parsed.added, 3);
  assert.equal(parsed.deleted, 2);
  // Side-by-side: hunk + context + 2 paired changes + 1 pure add + context = 6 rows
  assert.equal(parsed.sideBySide.length, 6);
  assert.equal(parsed.sideBySide[0].kind, "hunk");
  assert.equal(parsed.sideBySide[1].kind, "context");
  assert.equal(parsed.sideBySide[1].left.lineNo, 10);
  assert.equal(parsed.sideBySide[1].right.lineNo, 10);
  assert.equal(parsed.sideBySide[2].kind, "change");
  assert.equal(parsed.sideBySide[2].left.text, "const b = 2;");
  assert.equal(parsed.sideBySide[2].right.text, "const b = 20;");
  assert.equal(parsed.sideBySide[4].kind, "add");
  assert.equal(parsed.sideBySide[4].left, null);
  assert.equal(parsed.sideBySide[4].right.lineNo, 13);
  assert.equal(parsed.sideBySide[4].right.text, "const d = 40;");
  assert.equal(parsed.unified.length, 8);

  const binParsed = parseUnifiedDiff("Binary files a/img.png and b/img.png differ\n");
  assert.equal(binParsed.isBinary, true);

  const untracked = buildUntrackedDiffModel("hello\nworld\n", "docs/new.txt");
  assert.equal(untracked.added, 2);
  assert.equal(untracked.deleted, 0);
  assert.equal(untracked.sideBySide.length, 3); // hunk + 2 lines
  assert.equal(untracked.sideBySide[1].left, null);
  assert.equal(untracked.sideBySide[1].right.lineNo, 1);
  assert.equal(untracked.sideBySide[1].right.text, "hello");
  assert.match(untracked.rawDiff, /^\-\-\- \/dev\/null\n\+\+\+ b\/docs\/new\.txt\n@@ -0,0 \+1,2 @@\n\+hello\n\+world\n$/);

  assert.equal(parsePorcelainStageState("?? foo.md"), "untracked");
  assert.equal(parsePorcelainStageState("M  foo.md"), "staged");
  assert.equal(parsePorcelainStageState(" M foo.md"), "unstaged");
  assert.equal(parsePorcelainStageState("MM foo.md"), "staged + unstaged");
  assert.equal(parsePorcelainStageState("A  foo.md"), "staged");
  assert.equal(parsePorcelainStageState(" D foo.md"), "deleted");

  assert.deepEqual(clampDiffInspectorSize(200, 200), { width: 700, height: 420 });
  assert.deepEqual(computeResizedDiffSize({ width: 1060, height: 680 }, 100, -50, "se"), { width: 1160, height: 630 });
});

test("diff-parser.js parses GitHub remotes, blob URLs, ahead/behind sync, parent dir, and repo summary", () => {
  assert.deepEqual(parseGitHubRemote("git@github.com:example-org/demo-repo.git"), {
    owner: "example-org",
    repo: "demo-repo",
    slug: "example-org/demo-repo",
    webUrl: "https://github.com/example-org/demo-repo",
  });
  assert.deepEqual(parseGitHubRemote("https://user:token@github.com/example-org/thiscloud-mod-herdr.git"), {
    owner: "example-org",
    repo: "thiscloud-mod-herdr",
    slug: "example-org/thiscloud-mod-herdr",
    webUrl: "https://github.com/example-org/thiscloud-mod-herdr",
  });
  assert.deepEqual(parseGitHubRemote("ssh://git@github.com/foo/bar"), {
    owner: "foo",
    repo: "bar",
    slug: "foo/bar",
    webUrl: "https://github.com/foo/bar",
  });
  assert.equal(parseGitHubRemote("https://gitlab.com/foo/bar.git"), null);

  const remote = parseGitHubRemote("git@github.com:example-org/demo-repo.git");
  assert.equal(
    buildGitHubBlobUrl(remote, "feature/demo-driver", "infra-demo/runbooks/my file.md"),
    "https://github.com/example-org/demo-repo/blob/feature/demo-driver/infra-demo/runbooks/my%20file.md",
  );
  assert.equal(buildGitHubBlobUrl(null, "main", "README.md"), null);

  assert.deepEqual(parseAheadBehind("0\t0\n"), { behind: 0, ahead: 0, label: "al día" });
  assert.deepEqual(parseAheadBehind("2\t5\n"), { behind: 2, ahead: 5, label: "↑5 ↓2" });
  assert.deepEqual(parseAheadBehind("0\t3\n"), { behind: 0, ahead: 3, label: "↑3" });
  assert.equal(parseAheadBehind(""), null);

  assert.equal(resolveParentDir("/workspace/repo/infra-demo/runbooks/doc.md"), "/workspace/repo/infra-demo/runbooks");
  assert.equal(resolveParentDir("/README.md"), "/");

  assert.deepEqual(
    summarizeRepoChanges([
      { path: "a.js", added: 10, deleted: 2 },
      { path: "b.png", added: null, deleted: null },
      { path: "c.js", added: 5, deleted: 0 },
    ]),
    { fileCount: 3, added: 15, deleted: 2 },
  );
});

test("buildStatsCardModel formats session metrics, context bar, model breakdown, agy-cli usage windows, and refresh_usage action", () => {
  const empty = buildStatsCardModel(null);
  assert.equal(empty.title, "Stats");
  assert.equal(empty.costHeader, "$0.000");
  assert.equal(empty.hasStats, false);

  const nowMs = 1_797_130_900_000;
  const snapshot = {
    model: { id: "gemini-4-neon", provider: "agy-cli", effort: "high", profile: { name: "Gemini-Plata", tier: null } },
    context: { percent: 36.4, tokens: 364_000, window: 1_000_000 },
    cost: { total: 0.0, subscription: true },
    stats: {
      turns: 19,
      toolCalls: 93,
      toolErrors: 1,
      cost: 0,
      input: 1_400_000,
      output: 547_000,
      cacheRead: 7_700_000,
      cacheWrite: 120_000,
      cacheHitRate: 0.85,
      durationMs: 36_840_000, // 10h14m
      models: [
        { model: "gemini-4-neon", turns: 19, tokens: 9_600_000, cost: 0 },
      ],
    },
    usage: {
      provider: "agy-cli",
      status: "ok",
      plan: "Antigravity CLI",
      fetchedAt: nowMs - 30_000,
      note: null,
      limits: [
        {
          name: "Gemini Models",
          limitReached: false,
          windows: [
            { label: "Weekly", usedPercent: 17, windowSeconds: 604800, resetAt: nowMs + 52_800_000 },
            { label: "5h", usedPercent: 9, windowSeconds: 18000, resetAt: nowMs + 6_500_000 },
          ],
        },
        {
          name: "Claude and GPT models",
          limitReached: false,
          windows: [
            { label: "Weekly", usedPercent: 0, windowSeconds: 604800, resetAt: null },
          ],
        },
      ],
    },
  };

  const model = buildStatsCardModel(snapshot, { nowMs });
  assert.equal(model.hasStats, true);
  assert.equal(model.costHeader, "$0.000");
  assert.equal(model.profileName, "Gemini-Plata");
  assert.equal(model.effort, "high");
  assert.equal(model.turnsDurationText, "19 turns · 10h14m");
  assert.equal(model.tokensText, "in 1.4M · out 547k");
  assert.equal(model.cacheText, "85% hit · 7.7M read");
  assert.equal(model.cacheTone, "done");
  assert.equal(model.toolsText, "93 calls");
  assert.equal(model.toolErrorsText, "1 failed");
  assert.equal(model.context.percent, 36);
  assert.equal(model.context.label, "36% · 364k / 1.0M");
  assert.equal(model.models.length, 1);
  assert.equal(model.models[0].name, "gemini-4-neon");
  assert.equal(model.models[0].metaText, "19 turns · 9.6M · $0.000");
  assert.equal(model.usage.provider, "agy-cli");
  assert.equal(model.usage.plan, "Antigravity CLI");
  assert.equal(model.usage.limits.length, 2);
  assert.equal(model.usage.limits[0].windows[0].label, "Weekly");
  assert.equal(model.usage.limits[0].windows[0].usedPercent, 17);
  assert.match(model.usage.limits[0].windows[0].resetText, /14h/);
  assert.equal(model.usage.limits[0].windows[1].label, "5h");
  assert.match(model.usage.limits[0].windows[1].resetText, /1h/);

  const refreshAct = buildRefreshUsageAction("sess-1", "agy-cli", "2026-12-13T00:40:00.000Z", "act_u1");
  assert.deepEqual(refreshAct, {
    schema: "gentle-shell.desktop-action/v1",
    id: "act_u1",
    sessionId: "sess-1",
    kind: "refresh_usage",
    args: { provider: "agy-cli" },
    createdAt: "2026-12-13T00:40:00.000Z",
  });
});

test("buildIntegrationsCardModel combines permissions, account/bridge, and Engram with strict zero-duplication of MCP", () => {
  const empty = buildIntegrationsCardModel(null, null);
  assert.equal(empty.title, "Integrations");
  assert.equal(empty.countLabel, "0");
  assert.equal(empty.items.length, 0);

  const snapshot = {
    permission: {
      mode: "super-yolo",
      defaultMode: "normal",
      yolo: true,
      detail: "no permission prompts; private paths stay blocked",
    },
    model: { provider: "agy-cli" },
  };
  const companion = {
    integrations: [
      { id: "agy-account", kind: "account", label: "Antigravity CLI", detail: "Google AI Ultra", state: "ready" },
      { id: "engram", kind: "engram", label: "Engram", detail: "homelab · ready", state: "ready" },
      // Defensive: any stray MCP namespace summary must be filtered out to avoid duplicating MCP Servers card
      { id: "stray-mcp", kind: "other", label: "MCP", detail: "3 MCP namespaces", state: "ready" },
    ],
  };

  const model = buildIntegrationsCardModel(snapshot, companion);
  assert.equal(model.countLabel, "3");
  assert.equal(model.items.length, 3);
  assert.equal(model.items[0].kind, "permission");
  assert.equal(model.items[0].badge, "SUPER-YOLO");
  assert.match(model.items[0].detail, /private paths stay blocked/);
  assert.equal(model.items[1].kind, "account");
  assert.equal(model.items[1].detail, "Google AI Ultra");
  assert.equal(model.items[2].kind, "engram");
  assert.equal(model.items[2].detail, "homelab · ready");
  assert.equal(model.items.some((i) => /mcp namespaces/i.test(`${i.label} ${i.detail}`)), false);

  // Non-companion session (e.g. work profile with claude-bridge): Pi extensionStatuses provide WORK account, Engram, FFF
  const parsedStatuses = parseExtensionStatusesSnapshot(
    JSON.stringify({
      schema: EXTENSION_STATUSES_SCHEMA,
      sessionId: "sess-work",
      pid: 1234,
      statuses: [
        { key: "claude-account", text: "● WORK · user@company.example" },
        { key: "engram", text: "🧠 unknown · ready" },
        { key: "fff", text: "FFF indexed" },
        { key: "mcp", text: "4 MCP namespaces" },
      ],
    }),
  );
  assert.equal(parsedStatuses?.sessionId, "sess-work");
  assert.equal(parseExtensionStatusesSnapshot("{broken"), null);

  const workModel = buildIntegrationsCardModel(
    { permission: { mode: "normal", detail: "standard" }, model: { provider: "claude-bridge" } },
    null,
    parsedStatuses.statuses,
  );
  assert.equal(workModel.items.some((i) => i.kind === "account" && i.label === "WORK" && i.detail === "user@company.example"), true);
  assert.equal(workModel.items.some((i) => i.kind === "engram" && i.detail === "unknown · ready"), true);
  assert.equal(workModel.items.some((i) => i.label === "FFF" && i.detail === "indexed"), true);
  assert.equal(workModel.items.some((i) => /mcp namespaces/i.test(`${i.label} ${i.detail}`)), false);

  // Blocked claude-account status renders with blocked tone; Engram is deduplicated when both companion and statuses report it
  const mixedModel = buildIntegrationsCardModel(
    snapshot,
    companion,
    [
      { key: "claude-account", text: "✗ CLAUDE BLOCKED · WORK" },
      { key: "engram", text: "🧠 homelab · ready" },
      { key: "gentle:mode", text: "Permissions: SUPER-YOLO" },
      { key: "gentle:yolo", text: "💥 SUPER YOLO ON" },
    ],
  );
  const blockedAccount = mixedModel.items.find((i) => i.id === "ext:claude-account");
  assert.equal(blockedAccount?.tone, "blocked");
  assert.equal(mixedModel.items.filter((i) => i.kind === "engram").length, 1);
  assert.equal(mixedModel.items.some((i) => i.id === "ext:gentle:mode" || i.id === "ext:gentle:yolo"), false);
});

test("buildMcpServersCardModel renders live companion MCP servers, falls back to mcp.json, and separates disabled servers", () => {
  const fallback = parseMcpConfigFallback(
    JSON.stringify({
      mcpServers: {
        sourcerudder: { url: "https://example.com/mcp", exposure: "codemode" },
        playwright: { command: "npx", enabled: false, exposure: "codemode" },
      },
    }),
    JSON.stringify({
      mcpServers: {
        playwright: { enabled: true },
      },
    }),
  );
  assert.equal(fallback.length, 2);
  assert.equal(fallback.every((s) => s.enabled), true);

  const fromCompanion = buildMcpServersCardModel(
    {
      mcpServers: [
        { name: "sourcerudder", enabled: true, state: "ready", transport: "http", tools: 30, exposure: "codemode", errorKind: null },
        { name: "thiscloudCenter", enabled: true, state: "ready", transport: "http", tools: 199, exposure: "codemode", errorKind: null },
        { name: "brokenSrv", enabled: true, state: "error", transport: "stdio", tools: null, exposure: "codemode", errorKind: "timeout" },
        { name: "dbeaver", enabled: false, state: "disabled", transport: "stdio", tools: null, exposure: "codemode", errorKind: null },
      ],
    },
    fallback,
    { showDisabled: false },
  );

  assert.equal(fromCompanion.title, "MCP Servers");
  assert.equal(fromCompanion.countLabel, "3 active");
  assert.equal(fromCompanion.activeServers.length, 3);
  assert.equal(fromCompanion.activeServers[0].name, "sourcerudder");
  assert.equal(fromCompanion.activeServers[0].rightText, "30 tools");
  assert.equal(fromCompanion.activeServers[1].name, "thiscloudCenter");
  assert.equal(fromCompanion.activeServers[1].rightText, "199 tools");
  assert.equal(fromCompanion.activeServers[2].state, "error");
  assert.equal(fromCompanion.activeServers[2].rightText, "error · timeout");
  assert.equal(fromCompanion.disabledCount, 1);
  assert.equal(fromCompanion.visibleDisabled.length, 0);

  const expanded = buildMcpServersCardModel(null, fallback, { showDisabled: true });
  assert.equal(expanded.activeServers.length, 2);
  assert.equal(expanded.activeServers[0].rightText, "stdio");
});

test("file-icons.js maps extensions, tool filenames, and semantic folders to distinct icons and brand colors", () => {
  const ts = resolveFileIcon("index.ts", false);
  assert.equal(ts.color, "#3178c6");
  assert.equal(ts.badge, "TS");

  const docker = resolveFileIcon("docker-compose.yml", false);
  assert.equal(docker.icon, "mods/thiscloud-gentle-panel/icons/files/docker.svg");
  assert.equal(docker.color, "#2496ed");

  const git = resolveFileIcon(".gitignore", false);
  assert.equal(git.icon, "mods/thiscloud-gentle-panel/icons/files/git.svg");
  assert.equal(git.color, "#f05032");

  const pkg = resolveFileIcon("package.json", false);
  assert.equal(pkg.icon, "mods/thiscloud-gentle-panel/icons/files/package.svg");
  assert.equal(pkg.color, "#4ade80");

  const md = resolveFileIcon("README.md", false);
  assert.equal(md.icon, "mods/thiscloud-gentle-panel/icons/files/markdown.svg");
  assert.equal(md.color, "#38bdf8");

  const ghDir = resolveFileIcon(".github", true, false);
  assert.equal(ghDir.color, "#a78bfa");
  const openDocsDir = resolveFileIcon("docs", true, true);
  assert.equal(openDocsDir.icon, "mods/thiscloud-gentle-panel/icons/files/folder-open.svg");
  assert.equal(openDocsDir.color, "#38bdf8");

  assert.equal(resolveEditorLanguage("src/app.tsx"), "js");
  assert.equal(resolveEditorLanguage("Dockerfile"), "bash");
  assert.equal(resolveEditorLanguage("config.toml"), "yaml");
});

test("files-model.js propagates git marks to ancestor folders, respects gitignore toggle, searches, and validates file ops", () => {
  const { fileMarks, dirMarks } = propagateGitMarks([
    { path: "src/cards/files.js", status: "modified" },
    { path: "docs/new.md", status: "untracked" },
  ]);
  assert.equal(fileMarks.get("src/cards/files.js"), "modified");
  assert.equal(dirMarks.has("src"), true);
  assert.equal(dirMarks.has("src/cards"), true);
  assert.equal(dirMarks.has("docs"), true);
  assert.equal(dirMarks.has("other"), false);

  const entriesByDir = new Map([
    ["", [
      { name: "src", dir: true },
      { name: "node_modules", dir: true },
      { name: ".gitignore", dir: false },
      { name: "README.md", dir: false },
    ]],
    ["src", [
      { name: "app.ts", dir: false },
    ]],
  ]);
  const ignoredPaths = new Set(["node_modules"]);

  const hiddenIgnored = buildFilesTreeRows({
    entriesByDir,
    expandedDirs: new Set(["src"]),
    ignoredPaths,
    showIgnored: false,
    fileMarks,
    dirMarks,
    searchQuery: "",
    allIndexedFiles: [],
  });
  assert.equal(hiddenIgnored.some((r) => r.path === "node_modules"), false);
  assert.equal(hiddenIgnored[0].path, "src");
  assert.equal(hiddenIgnored[0].dirty, true);
  assert.equal(hiddenIgnored[1].path, "src/app.ts");
  assert.equal(hiddenIgnored[1].depth, 1);

  const withIgnored = buildFilesTreeRows({
    entriesByDir,
    expandedDirs: new Set(),
    ignoredPaths,
    showIgnored: true,
    fileMarks,
    dirMarks,
    searchQuery: "",
    allIndexedFiles: [],
  });
  const nm = withIgnored.find((r) => r.path === "node_modules");
  assert.ok(nm);
  assert.equal(nm.ignored, true);

  const searchRows = buildFilesTreeRows({
    entriesByDir,
    expandedDirs: new Set(),
    ignoredPaths,
    showIgnored: false,
    fileMarks,
    dirMarks,
    searchQuery: "files.js",
    allIndexedFiles: ["README.md", "src/cards/files.js", "src/app.ts"],
  });
  assert.equal(searchRows.length, 1);
  assert.equal(searchRows[0].path, "src/cards/files.js");
  assert.equal(searchRows[0].isSearchResult, true);

  assert.equal(validateEntryName("src/utils/new.ts").ok, true);
  assert.equal(validateEntryName("../escape.txt").ok, false);
  assert.equal(validateEntryName("/abs.txt").ok, false);
  assert.equal(validateEntryName("   ").ok, false);

  const existing = new Set(["src/app.ts", "src/app copy.ts"]);
  assert.equal(computeDuplicateName("src/app.ts", existing), "src/app copy 2.ts");
  assert.equal(computeDuplicateName("docs", new Set(["docs"])), "docs copy");
});

test("sessions-model.js encodes workspace slugs, parses JSONL session summaries, renames via session_info, filters, and builds resume argv", () => {
  assert.equal(
    encodeSessionDirSlug("/workspace/projects/demo-repo"),
    "--workspace-projects-demo-repo--",
  );

  const jsonl = [
    JSON.stringify({ type: "session", version: 3, id: "sess-abc-1", timestamp: "2026-12-12T10:00:00.000Z", cwd: "/repo/HomeLab" }),
    JSON.stringify({
      type: "message",
      id: "m1",
      parentId: null,
      timestamp: "2026-12-12T10:01:00.000Z",
      message: { role: "user", content: [{ type: "text", text: "Auditar discos de Proxmox" }] },
    }),
    JSON.stringify({ type: "session_info", id: "si1", parentId: "m1", timestamp: "2026-12-12T10:05:00.000Z", name: "Nombre viejo" }),
    JSON.stringify({ type: "session_info", id: "si2", parentId: "si1", timestamp: "2026-12-12T10:09:00.000Z", name: "Auditoría Proxmox NVMe" }),
  ].join("\n");

  const summary = parseSessionSummary(jsonl, "/home/u/.gentle-shell/agent/sessions/--repo-HomeLab--/2026-12-12_sess-abc-1.jsonl", {
    nowMs: Date.parse("2026-12-12T12:09:00.000Z"),
  });
  assert.equal(summary.id, "sess-abc-1");
  assert.equal(summary.cwd, "/repo/HomeLab");
  assert.equal(summary.name, "Auditoría Proxmox NVMe");
  assert.equal(summary.displayTitle, "Auditoría Proxmox NVMe");
  assert.equal(summary.firstPrompt, "Auditar discos de Proxmox");
  assert.equal(summary.lastEntryId, "si2");
  assert.equal(summary.messageCount, 1);
  assert.equal(summary.projectLabel, "HomeLab");
  assert.equal(summary.timeLabel, "hace 2h");

  const renameRec = buildSessionRenameRecord("Nuevo título", "si2", "2026-12-13T01:40:00.000Z", "ren001");
  assert.deepEqual(renameRec, {
    type: "session_info",
    id: "ren001",
    parentId: "si2",
    timestamp: "2026-12-13T01:40:00.000Z",
    name: "Nuevo título",
  });
  assert.equal(buildSessionRenameRecord("   ", "si2"), null);

  const sorted = filterAndSortSessions(
    [
      summary,
      {
        ...summary,
        id: "sess-active",
        name: null,
        displayTitle: "Revisar firewall demo-node",
        firstPrompt: "Revisar firewall demo-node",
        updatedAtMs: Date.parse("2026-12-12T09:00:00.000Z"),
      },
    ],
    { query: "", activeSessionId: "sess-active" },
  );
  assert.equal(sorted[0].id, "sess-active");
  assert.equal(sorted[0].isActive, true);
  assert.equal(sorted[1].id, "sess-abc-1");

  const filtered = filterAndSortSessions(sorted, { query: "nvme", activeSessionId: "sess-active" });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, "sess-abc-1");

  assert.deepEqual(buildResumeSessionArgv("/mock/s.jsonl", "resume"), ["gentle-shell", "--session", "/mock/s.jsonl"]);
  assert.deepEqual(buildResumeSessionArgv("/mock/s.jsonl", "fork"), ["gentle-shell", "--fork", "/mock/s.jsonl"]);
});

test("sessions-model.js skips synthetic <hc>/reload prompts, guards live sessions from trash, formats 50+ badge, and clamps modal size", () => {
  const jsonlWithReload = [
    JSON.stringify({ type: "session", version: 3, id: "sess-rel", timestamp: "2026-12-12T10:00:00.000Z", cwd: "/repo/HomeLab" }),
    JSON.stringify({
      type: "message",
      id: "m1",
      timestamp: "2026-12-12T10:00:05.000Z",
      message: { role: "user", content: [{ type: "text", text: '<hc from="t1y">/reload</hc>' }] },
    }),
    JSON.stringify({
      type: "message",
      id: "m2",
      timestamp: "2026-12-12T10:01:00.000Z",
      message: { role: "user", content: [{ type: "text", text: "Revisar backups semanales de Proxmox" }] },
    }),
  ].join("\n");

  const summary = parseSessionSummary(jsonlWithReload, "/mock/sess-rel.jsonl");
  assert.equal(summary.firstPrompt, "Revisar backups semanales de Proxmox");
  assert.equal(summary.displayTitle, "Revisar backups semanales de Proxmox");

  const liveSet = new Set(["sess-live-1"]);
  assert.equal(canTrashSession({ id: "sess-live-1", isActive: false }, liveSet).allowed, false);
  assert.equal(canTrashSession({ id: "sess-other", isActive: true }, liveSet).allowed, false);
  assert.equal(canTrashSession({ id: "sess-idle", isActive: false }, liveSet).allowed, true);

  assert.equal(formatSessionsCountBadge(50, true), "50+");
  assert.equal(formatSessionsCountBadge(12, false), "12");
  assert.deepEqual(buildNewSessionArgv(), ["gentle-shell"]);

  assert.deepEqual(clampSessionsModalSize(300, 200), { width: 620, height: 420 });
  assert.deepEqual(computeResizedSessionsModalSize({ width: 820, height: 620 }, 80, 40, "se"), { width: 900, height: 660 });
});

test("file-viewer-model classifies images/svg/markdown/html/code, fits image aspect ratio, and formats JSON/XML/JS/Markdown/Python", () => {
  // Classification & default view mode
  const md = classifyViewerFile("docs/AGENTS.md");
  assert.equal(md.kind, "markdown");
  assert.equal(md.canPreview, true);
  assert.equal(md.canEdit, true);
  assert.equal(md.defaultMode, "preview");

  const png = classifyViewerFile("assets/hero.PNG");
  assert.equal(png.kind, "image");
  assert.equal(png.canPreview, true);
  assert.equal(png.canEdit, false);
  assert.equal(png.defaultMode, "preview");

  const svgFile = classifyViewerFile("icons/logo.svg");
  assert.equal(svgFile.kind, "svg");
  assert.equal(svgFile.canPreview, true);
  assert.equal(svgFile.canEdit, true);
  assert.equal(svgFile.defaultMode, "preview");

  const html = classifyViewerFile("index.html");
  assert.equal(html.kind, "html");
  assert.equal(html.canPreview, true);
  assert.equal(html.canEdit, true);
  assert.equal(html.defaultMode, "raw");

  const js = classifyViewerFile("src/app.ts");
  assert.equal(js.kind, "code");
  assert.equal(js.canPreview, false);
  assert.equal(js.canEdit, true);
  assert.equal(js.defaultMode, "raw");

  // Aspect-ratio-accurate image fitting & zoom stepping
  const fitLandscape = computeFittedImageSize({
    imageWidth: 1600,
    imageHeight: 800,
    viewportWidth: 800,
    viewportHeight: 600,
    zoomMode: "fit",
  });
  assert.equal(fitLandscape.width, 800);
  assert.equal(fitLandscape.height, 400);

  const fitSmall = computeFittedImageSize({
    imageWidth: 200,
    imageHeight: 100,
    viewportWidth: 800,
    viewportHeight: 600,
    zoomMode: "fit",
  });
  assert.equal(fitSmall.width, 200);
  assert.equal(fitSmall.height, 100);

  const scaled = computeFittedImageSize({
    imageWidth: 400,
    imageHeight: 200,
    viewportWidth: 800,
    viewportHeight: 600,
    zoomMode: "custom",
    zoomFactor: 1.5,
  });
  assert.equal(scaled.width, 600);
  assert.equal(scaled.height, 300);

  assert.equal(nextImageZoomFactor(1, "in"), 1.25);
  assert.equal(nextImageZoomFactor(1, "out"), 0.75);

  // JSON formatting & invalid JSON safety
  const jsonOk = formatSourceText('{"b":1,"a":[2,3]}', "json", "cfg.json");
  assert.equal(jsonOk.ok, true);
  assert.equal(jsonOk.changed, true);
  assert.equal(jsonOk.text, '{\n  "b": 1,\n  "a": [\n    2,\n    3\n  ]\n}\n');

  const jsonBad = formatSourceText("{bad json", "json", "cfg.json");
  assert.equal(jsonBad.ok, false);
  assert.match(jsonBad.error, /JSON/i);

  // Brace language indentation (JS/TS/CSS)
  const jsFmt = formatSourceText("function hi() {\nconst x = '{not a brace}';\nif (x) {\nreturn x;\n}\n}", "javascript", "a.js");
  assert.equal(jsFmt.ok, true);
  assert.equal(
    jsFmt.text,
    "function hi() {\n  const x = '{not a brace}';\n  if (x) {\n    return x;\n  }\n}\n",
  );

  // XML / HTML / SVG indentation
  const xmlFmt = formatSourceText("<root><item id=\"1\"><name>A</name></item></root>", "xml", "doc.xml");
  assert.equal(xmlFmt.ok, true);
  assert.equal(xmlFmt.text, "<root>\n  <item id=\"1\">\n    <name>A</name>\n  </item>\n</root>\n");

  // Markdown normalization (heading spacing, blank line collapse, trailing spaces)
  const mdFmt = formatSourceText("##Title   \r\n\r\n\r\n\r\nLine 1  \r\nLine 2   \r\n", "markdown", "README.md");
  assert.equal(mdFmt.ok, true);
  assert.equal(mdFmt.text, "## Title\n\nLine 1  \nLine 2\n");

  // Python preserves semantic indentation while stripping trailing spaces & CRLF
  const pyFmt = formatSourceText("def f():  \r\n    return 1   \r\n", "python", "a.py");
  assert.equal(pyFmt.ok, true);
  assert.equal(pyFmt.text, "def f():\n    return 1\n");
});

test("parseMcpStateSnapshot, buildThiscloudMcpAction, buildMcpServersCardModel (live) and buildMcpInspectorModel support full per-session Pi MCP config", () => {
  const live = parseMcpStateSnapshot(
    JSON.stringify({
      schema: MCP_STATE_SCHEMA,
      sessionId: "sess_live_1",
      autoEnableCodemode: false,
      defaultAutoEnableCodemode: true,
      codemodeActive: false,
      toolSearchActive: true,
      resourceToolsActive: true,
      sessionOverrideCount: 2,
      servers: [
        {
          name: "thiscloudCenter",
          transport: "http",
          enabled: true,
          defaultEnabled: true,
          hasSessionOverride: true,
          overrideFields: ["exposure", "toolExposure"],
          state: "connected",
          exposure: "deferred",
          defaultExposure: "codemode",
          toolExposure: { "delete_*": "hidden", todo_tasks_list: "direct" },
          timeout: 120,
          protocol: "2026-07-28",
          description: "Thiscloud Center",
          hasResources: true,
          usesOAuth: false,
          sourceScope: "global",
          sourceLabel: "Global",
          toolCount: 2,
          tools: [
            { name: "todo_tasks_list", description: "List tasks", effectiveExposure: "direct", isToolOverride: true },
            { name: "delete_task", description: "Delete task", effectiveExposure: "hidden", isToolOverride: true, matchedPattern: "delete_*" },
          ],
        },
        {
          name: "jira-work",
          transport: "http",
          enabled: false,
          defaultEnabled: false,
          hasSessionOverride: false,
          state: "disabled",
          exposure: "codemode",
          usesOAuth: true,
          sourceScope: "catalog",
          sourceLabel: "Home: work",
          tools: [],
        },
      ],
    }),
  );
  assert.ok(live);
  assert.equal(live.autoEnableCodemode, false);
  assert.equal(live.servers.length, 2);

  const cardModel = buildMcpServersCardModel(null, [], { mcpState: live, showDisabled: true });
  assert.equal(cardModel.hasLiveControl, true);
  assert.equal(cardModel.totalActiveCount, 1);
  assert.equal(cardModel.totalDisabledCount, 1);
  assert.equal(cardModel.sessionOverrideCount, 2);
  assert.equal(cardModel.activeServers[0].hasSessionOverride, true);
  assert.equal(cardModel.activeServers[0].toolOverrideCount, 2);
  assert.equal(cardModel.visibleDisabled[0].sourceLabel, "Home: work");

  const inspector = buildMcpInspectorModel(cardModel.activeServers[0], { toolSearch: "delete" });
  assert.equal(inspector.allToolsCount, 2);
  assert.equal(inspector.filteredTools.length, 1);
  assert.equal(inspector.filteredTools[0].name, "delete_task");
  assert.equal(inspector.rules.length, 2);

  assert.equal(validateToolExposurePattern("get_*").ok, true);
  assert.equal(validateToolExposurePattern("bad pattern").ok, false);
  assert.equal(validateTimeoutInput("120").value, 120);
  assert.equal(validateTimeoutInput("0").ok, false);

  const act = buildThiscloudMcpAction("sess_live_1", "set_server", { name: "jira-work", patch: { enabled: true } });
  assert.equal(act.schema, THISCLOUD_MCP_ACTION_SCHEMA);
  assert.match(buildMcpInboxPath("/home/tester/.gentle-shell/agent", "sess_live_1", act.id), /thiscloud-mcp-inbox\/sess_live_1\//);

  const badges = buildRailBadges({}, null, [], live);
  assert.deepEqual(badges.mcp, { count: 1, tone: "done" });
});

test("TMH-31 (S3): INTEGRATIONS card exposes quick Iniciar sesión action when agy-account is degraded and hides it when ready", () => {
  const degradedModel = buildIntegrationsCardModel(
    { identity: { sessionId: "s-agy" }, usage: { plan: "Google AI Ultra" } },
    {
      integrations: [
        {
          id: "agy-account",
          kind: "account",
          label: "Antigravity CLI",
          state: "degraded",
          detail: "Authentication required (agy login)",
        },
      ],
    },
  );
  const agyDegraded = degradedModel.items.find((i) => i.id === "agy-account");
  assert.ok(agyDegraded);
  assert.equal(agyDegraded.tone, "working");
  assert.equal(agyDegraded.detail, "Authentication required (agy login)");
  assert.deepEqual(agyDegraded.quickAction, {
    id: "agy-login",
    label: "Iniciar sesión",
    providerId: "agy-cli",
    providerName: "Antigravity CLI",
    authType: "cli_bridge",
  });

  const readyModel = buildIntegrationsCardModel(
    { identity: { sessionId: "s-agy" }, usage: { plan: "Google AI Ultra" } },
    {
      integrations: [
        {
          id: "agy-account",
          kind: "account",
          label: "Antigravity CLI",
          state: "ready",
          detail: "agy-cli",
        },
      ],
    },
  );
  const agyReady = readyModel.items.find((i) => i.id === "agy-account");
  assert.ok(agyReady);
  assert.equal(agyReady.tone, "done");
  assert.equal(agyReady.detail, "Google AI Ultra");
  assert.equal(agyReady.quickAction, null);

  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/integrations/integrations-view.js", import.meta.url),
    "utf8",
  );
  assert.match(viewSrc, /integration-action-/);
  assert.match(viewSrc, /onQuickAction\(action,\s*cx\)/);
});

test("TMH-47 S10: MCP Esta sesión | Global scope mode, action whitelist, snapshot passthrough, and view wiring", () => {
  assert.deepEqual(
    MCP_SCOPE_MODES.map((m) => m.id),
    ["session", "global"],
  );

  // 1. Action builder accepts set_global_enabled
  const action = buildThiscloudMcpAction("sess_1", "set_global_enabled", { name: "shakers", enabled: false });
  assert.ok(action, "buildThiscloudMcpAction must allow set_global_enabled");
  assert.equal(action.kind, "set_global_enabled");

  // 2. parseMcpStateSnapshot preserves inGlobalConfig & globalEnabled
  const live = parseMcpStateSnapshot(
    JSON.stringify({
      schema: "thiscloud.mcp-state/v1",
      sessionId: "sess_1",
      servers: [
        {
          name: "shakers",
          enabled: true,
          defaultEnabled: true,
          inGlobalConfig: true,
          globalEnabled: true,
          sourceScope: "global",
          sourceLabel: "Global",
          state: "connected",
          toolCount: 38,
        },
        {
          name: "playwright",
          enabled: true,
          defaultEnabled: false,
          inGlobalConfig: true,
          globalEnabled: false,
          hasSessionOverride: true,
          sourceScope: "global",
          sourceLabel: "Global",
          state: "connected",
          toolCount: 33,
        },
        {
          name: "localOnly",
          enabled: true,
          defaultEnabled: true,
          inGlobalConfig: false,
          globalEnabled: false,
          sourceScope: "project",
          sourceLabel: "Proyecto",
          state: "connected",
          toolCount: 5,
        },
      ],
    }),
  );
  assert.equal(live.servers.find((s) => s.name === "shakers").inGlobalConfig, true);
  assert.equal(live.servers.find((s) => s.name === "shakers").globalEnabled, true);
  assert.equal(live.servers.find((s) => s.name === "playwright").globalEnabled, false);
  assert.equal(live.servers.find((s) => s.name === "localOnly").inGlobalConfig, false);

  // 3. Session mode shows all 3 active servers; playwright keeps globalEnabled: false metadata
  const sessionModel = buildMcpServersCardModel(null, [], { mcpState: live, scopeMode: "session" });
  assert.equal(sessionModel.scopeMode, "session");
  assert.equal(sessionModel.activeServers.length, 3);
  assert.equal(sessionModel.activeServers.find((s) => s.name === "playwright").globalEnabled, false);
  assert.equal(sessionModel.globalTotalCount, 2);
  assert.equal(sessionModel.globalEnabledCount, 1);

  // 4. Global mode shows ONLY inGlobalConfig servers, partitioned by globalEnabled with disabled visible immediately
  const globalModel = buildMcpServersCardModel(null, [], { mcpState: live, scopeMode: "global" });
  assert.equal(globalModel.scopeMode, "global");
  assert.deepEqual(globalModel.activeServers.map((s) => s.name), ["shakers"]);
  assert.deepEqual(globalModel.visibleDisabled.map((s) => s.name), ["playwright"]);
  assert.equal(globalModel.allServers.some((s) => s.name === "localOnly"), false);
  assert.equal(globalModel.countLabel, "1 global");

  // 5. UI & main.js wiring
  const mcpViewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/mcp/mcp-view.js", import.meta.url),
    "utf8",
  );
  assert.match(mcpViewSrc, /mcp-scope-\$\{mode\.id\}/);
  assert.match(mcpViewSrc, /mcp-global-scope-banner/);
  assert.match(mcpViewSrc, /onToggleServerGlobal/);
  assert.doesNotMatch(mcpViewSrc, /\.(?:bg|border_color)\(\s*[^)]*["']transparent["']/, "GPUI rejects CSS 'transparent' color strings");
  assert.doesNotMatch(mcpViewSrc, /\.text_size\(\s*\d+(?:\.\d+)?\s*\)/);

  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(mainSrc, /set_global_enabled/);
});

test("TMH-61: Integrations card exposes homogeneous log-in icon action for ANY blocked/unauthenticated CLI bridge", () => {
  // 1. claude-account extension in blocked state gets homogeneous bridge-login quickAction
  const claudeBlockedModel = buildIntegrationsCardModel(
    { identity: { sessionId: "s-work", cwd: "/work/repo" } },
    null,
    [{ key: "claude-account", text: "✗ CLAUDE BLOCKED · WORK" }],
  );
  const claudeBlocked = claudeBlockedModel.items.find((i) => i.id === "ext:claude-account");
  assert.ok(claudeBlocked);
  assert.equal(claudeBlocked.tone, "blocked");
  assert.deepEqual(claudeBlocked.quickAction, {
    id: "bridge-login",
    label: "Iniciar sesión",
    providerId: "claude-bridge",
    providerName: "Claude Code CLI",
    authType: "cli_bridge",
  });

  // 2. claude-account in healthy state hides quickAction
  const claudeHealthyModel = buildIntegrationsCardModel(
    { identity: { sessionId: "s-work" } },
    null,
    [{ key: "claude-account", text: "● WORK · dev@company.com" }],
  );
  const claudeHealthy = claudeHealthyModel.items.find((i) => i.id === "ext:claude-account");
  assert.ok(claudeHealthy);
  assert.equal(claudeHealthy.tone, "done");
  assert.equal(claudeHealthy.quickAction ?? null, null);

  // 3. Probed unauthenticated CLI bridge (even without claude-account-guard extension) surfaces quickAction and deduplicates
  const probedModel = buildIntegrationsCardModel(
    { identity: { sessionId: "s-vanilla" } },
    null,
    [],
    [
      {
        id: "claude-bridge",
        name: "Claude Code CLI",
        kind: "cli_bridge",
        configured: false,
        missingBinary: false,
        statusDetail: "Requiere inicio de sesión (claude auth login)",
        cliBridge: { canLogin: true, canLogout: false, loginCommand: "claude auth login" },
      },
      {
        id: "opencode",
        name: "OpenCode CLI",
        kind: "cli_bridge",
        configured: false,
        missingBinary: false,
        optionalAuth: true,
        statusDetail: "Modelos gratuitos activos",
        cliBridge: { canLogin: true, canLogout: false, loginCommand: "opencode auth login" },
      },
    ],
  );
  const claudeProbed = probedModel.items.find((i) => i.id === "claude-bridge");
  assert.ok(claudeProbed, "unauthenticated probed claude-bridge should appear in Integrations");
  assert.equal(claudeProbed.quickAction?.providerId, "claude-bridge");
  assert.equal(claudeProbed.quickAction?.authType, "cli_bridge");
  // OpenCode with optionalAuth must not create a false warning row in Integrations
  assert.equal(probedModel.items.some((i) => i.id === "opencode"), false);

  // Deduplication: when ext:claude-account already exists, probed claude-bridge must NOT duplicate it
  const dedupedModel = buildIntegrationsCardModel(
    { identity: { sessionId: "s-work" } },
    null,
    [{ key: "claude-account", text: "✗ CLAUDE BLOCKED · WORK" }],
    [
      {
        id: "claude-bridge",
        name: "Claude Code CLI",
        kind: "cli_bridge",
        configured: false,
        missingBinary: false,
        cliBridge: { canLogin: true, canLogout: false },
      },
    ],
  );
  assert.equal(
    dedupedModel.items.filter((i) => i.id === "ext:claude-account" || i.id === "claude-bridge").length,
    1,
    "must not duplicate claude bridge when extension status is already present",
  );

  // 4. Generic companion degraded/blocked bridge (e.g. opencode or codex) also gets quickAction
  const companionBlocked = buildIntegrationsCardModel(
    { identity: { sessionId: "s-oc" } },
    {
      integrations: [
        {
          id: "codex-account",
          kind: "account",
          label: "Codex CLI",
          state: "blocked",
          detail: "Not logged in",
        },
      ],
    },
  );
  const codexRow = companionBlocked.items.find((i) => i.id === "codex-account");
  assert.ok(codexRow);
  assert.equal(codexRow.tone, "blocked");
  assert.equal(codexRow.quickAction?.providerId, "codex");
  assert.equal(codexRow.quickAction?.authType, "cli_bridge");

  // 5. integrations-view renders compact log-in.svg icon button and main.js dispatches ANY cli_bridge quickAction
  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/integrations/integrations-view.js", import.meta.url),
    "utf8",
  );
  assert.match(viewSrc, /mods\/thiscloud-gentle-panel\/icons\/log-in\.svg/);
  assert.match(viewSrc, /item\.tone\s*===\s*["']blocked["']\s*\?\s*blockedColor/);

  const panelMainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  const qaStart = panelMainSrc.indexOf("  handleIntegrationQuickAction(");
  const qaEnd = panelMainSrc.indexOf("  resolveProvidersHelperPath(", qaStart);
  assert.ok(qaStart > 0 && qaEnd > qaStart);
  const qaBody = panelMainSrc.slice(qaStart, qaEnd);
  assert.doesNotMatch(qaBody, /action\.id\s*!==\s*["']agy-login["']/, "must not hardcode agy-login only");
  assert.match(qaBody, /cli_bridge/);
});

test("TMH-63: MCP UI exposes inline quick reconnect/login icons, reauth action, generous reconnect timeout, and immediate post-action state refresh", async () => {
  const actionsMod = await import("../../../mods/thiscloud-gentle-panel/core/actions.js");
  assert.equal(typeof actionsMod.resolveMcpActionTimeoutMs, "function");
  assert.ok(actionsMod.resolveMcpActionTimeoutMs("reconnect") >= 15000, "reconnect timeout must allow slow stdio/npx handshakes");
  assert.ok(actionsMod.resolveMcpActionTimeoutMs("refresh") >= 15000, "refresh timeout must allow multi-server reconnect");
  assert.ok(actionsMod.resolveMcpActionTimeoutMs("reauth") >= 15000);
  assert.ok(actionsMod.buildThiscloudMcpAction("sess_1", "reauth", { name: "oauth-srv" }), "buildThiscloudMcpAction must allow reauth");

  const mcpViewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/mcp/mcp-view.js", import.meta.url),
    "utf8",
  );
  assert.match(mcpViewSrc, /mcp-quick-reconnect-/);
  assert.match(mcpViewSrc, /mods\/thiscloud-gentle-panel\/icons\/refresh-cw\.svg/);
  assert.match(mcpViewSrc, /mcp-quick-login-/);
  assert.match(mcpViewSrc, /mods\/thiscloud-gentle-panel\/icons\/log-in\.svg/);
  assert.match(mcpViewSrc, /mcp-reauth-/);

  const panelMainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  const start = panelMainSrc.indexOf("  handleMcpAction(");
  const end = panelMainSrc.indexOf("  scheduleRefresh(", start);
  assert.ok(start > 0 && end > start);
  const body = panelMainSrc.slice(start, end);
  assert.match(body, /resolveMcpActionTimeoutMs\(kind\)/, "handleMcpAction must use per-kind timeout instead of 3200ms");
  assert.match(body, /SHARED_FEED_CACHE\.lastMcpRefreshAt\s*=\s*0/, "handleMcpAction must bypass 1800ms MCP refresh throttle");
  assert.match(body, /this\.scheduleRefresh\(innerCx,\s*true\)/, "handleMcpAction must force immediate refresh");
});

test("TMH-66 T3: Integrations offers agnostic 1-click sign-in fallback for any unknown bridge or native Pi provider, and removes agy-cli visual coupling", () => {
  // 1. Unknown third-party bridge (e.g. custom-gemini-bridge or future provider) in blocked/unauthenticated state gets agnostic open-provider-login action
  const customBlocked = buildIntegrationsCardModel(
    { identity: { sessionId: "s-custom" } },
    {
      integrations: [
        {
          id: "acme-bridge-account",
          kind: "account",
          label: "Acme Bridge",
          providerId: "openai",
          state: "unauthenticated",
          detail: "Authentication required",
        },
      ],
    },
  );
  const acmeRow = customBlocked.items.find((i) => i.id === "acme-bridge-account");
  assert.ok(acmeRow);
  assert.equal(acmeRow.tone, "working");
  assert.deepEqual(acmeRow.quickAction, {
    id: "open-provider-login",
    label: "Iniciar sesión",
    providerId: "openai",
    providerName: "Acme Bridge",
    authType: "provider_modal",
    searchQuery: "openai",
  });

  // 2. Declarative oauth/api_key authType from bridge-feed/v1 passes straight through
  const declarativeOauth = buildIntegrationsCardModel(
    { identity: { sessionId: "s-oauth" } },
    {
      integrations: [
        {
          id: "openai-codex-account",
          kind: "account",
          label: "OpenAI Codex",
          providerId: "openai-codex",
          authType: "oauth",
          state: "blocked",
          detail: "Token expired",
        },
      ],
    },
  );
  const oauthRow = declarativeOauth.items.find((i) => i.id === "openai-codex-account");
  assert.ok(oauthRow);
  assert.equal(oauthRow.quickAction?.providerId, "openai-codex");
  assert.equal(oauthRow.quickAction?.authType, "oauth");

  // 3. Unknown Pi extension status reporting auth failure also gets generic provider_modal login action
  const extAuthErr = buildIntegrationsCardModel(
    { identity: { sessionId: "s-ext" } },
    null,
    [{ key: "gemini-bridge", text: "✗ Gemini CLI · Authentication required" }],
  );
  const extRow = extAuthErr.items.find((i) => i.id === "ext:gemini-bridge");
  assert.ok(extRow);
  assert.equal(extRow.quickAction?.id, "open-provider-login");
  assert.equal(extRow.quickAction?.authType, "provider_modal");

  // 4. Non-auth warning/error extensions (like FFF or generic linter) must NOT show a bogus sign-in button
  const nonAuthErr = buildIntegrationsCardModel(
    { identity: { sessionId: "s-fff" } },
    null,
    [{ key: "fff", text: "✗ FFF index failed" }],
  );
  const fffRow = nonAuthErr.items.find((i) => i.id === "ext:fff");
  assert.ok(fffRow);
  assert.equal(fffRow.quickAction ?? null, null);

  // 5. Rail tooltip is agnostic (no hardcoded "Antigravity CLI")
  const railSrc = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/shell/rail-model.js", import.meta.url), "utf8");
  assert.doesNotMatch(railSrc, /Antigravity CLI/);

  // 6. Header model pill in main.js is agnostic (not gated exclusively on isAgyBridge) and handleIntegrationQuickAction supports open-provider-login + initialQuery
  const panelMainSrc = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.doesNotMatch(panelMainSrc, /\.when\(isAgyBridge\s*&&\s*activeSection\s*!==\s*["']files["']/);
  assert.match(panelMainSrc, /open-provider-login/);
  assert.match(panelMainSrc, /initialQuery/);
});

test("TMH-67: computeContextMenuHeight & computeAnchoredPopupAt prevent clipping on Files menu and every anchored popup", async () => {
  const geom = await import("../../../mods/thiscloud-gentle-panel/core/overlay-geometry.js");
  assert.equal(typeof geom.computeContextMenuHeight, "function");

  // 1. Typical 10-item + 3-separator Files row menu (exact repro where 'Mover a la papelera' clipped)
  const fileItems = [
    { id: "open", label: "Abrir en editor flotante" },
    { id: "open-external", label: "Abrir con app del sistema" },
    { separator: true },
    { id: "copy-rel", label: "Copiar ruta relativa" },
    { id: "copy-abs", label: "Copiar ruta absoluta" },
    { id: "reveal", label: "Mostrar en explorador" },
    { separator: true },
    { id: "rename", label: "Renombrar" },
    { id: "duplicate", label: "Duplicar" },
    { id: "cut", label: "Cortar" },
    { id: "copy", label: "Copiar" },
    { id: "paste", label: "Pegar", disabled: true },
    { separator: true },
    { id: "trash", label: "Mover a la papelera", danger: true },
  ];
  const sizedDefault = geom.computeContextMenuHeight(fileItems, { fonts: { uiFontSize: 13 } });
  const sizedLargeFont = geom.computeContextMenuHeight(fileItems, { fonts: { uiFontSize: 16 } });
  // Must exceed old buggy 325px estimate and accommodate exact rowHeight + separators + gaps + padding/border
  const expectedMinDefault = 10 * sizedDefault.rowHeight + 3 * 9 + 13 * 1 + 12;
  assert.ok(sizedDefault.height >= expectedMinDefault, `height ${sizedDefault.height} must cover exact rendered height >= ${expectedMinDefault}`);
  assert.ok(sizedLargeFont.height > sizedDefault.height, "larger UI font must scale context menu height proportionally");
  assert.equal(sizedDefault.needsScroll, false);

  // 2. Viewport clamping on short window triggers needsScroll and never exceeds available viewport height
  const shortViewport = geom.computeContextMenuHeight(fileItems, {
    fonts: { uiFontSize: 14 },
    viewportHeight: 300,
    zoom: 1,
  });
  assert.ok(shortViewport.height <= 276, `must clamp to viewport height (${shortViewport.height})`);
  assert.equal(shortViewport.needsScroll, true);

  // 3. computeAnchoredPopupAt flips below -> above and clamps x/y inside windowBounds so bottom items never clip off-screen
  const flipped = geom.computeAnchoredPopupAt({
    event: { bounds: { x: 1180, y: 700, width: 220, height: 24 } },
    width: 235,
    height: 390,
    zoom: 1,
    align: "right",
    placement: "below",
    gap: 4,
    minMargin: 8,
    windowBounds: { width: 1440, height: 860 },
  });
  assert.ok(flipped.y + 390 <= 860 - 8, `flipped popup bottom (${flipped.y + 390}) must fit inside window height 860`);
  assert.ok(flipped.y >= 8, "flipped popup top must respect minMargin");
  assert.ok(flipped.x + 235 <= 1440 - 8, "popup right edge must stay inside window width");

  // 4. renderFilesPopupMenu uses size_full + overflow_y_scrollbar + deterministic row height, and openFilesMenuPopup uses computeContextMenuHeight
  const filesViewSrc = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/features/files/files-view.js", import.meta.url), "utf8");
  const fmStart = filesViewSrc.indexOf("export function renderFilesPopupMenu(");
  assert.ok(fmStart > 0);
  const fmBody = filesViewSrc.slice(fmStart);
  assert.match(fmBody, /overflow_y_scrollbar|overflow_y_scroll/);
  assert.match(fmBody, /size_full\(\)|h_full\(\)/);

  const mainSrc = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  const openStart = mainSrc.indexOf("  openFilesMenuPopup(");
  const openEnd = mainSrc.indexOf("  openFilesDotsMenu(", openStart);
  assert.ok(openStart > 0 && openEnd > openStart);
  const openBody = mainSrc.slice(openStart, openEnd);
  assert.match(openBody, /computeContextMenuHeight/);
  assert.match(openBody, /windowBounds/);

  // 5. Sidebar context menus (AgentContextMenu & SpaceContextMenu) also enforce scroll safety & viewport clamping
  const agentMenuSrc = fs.readFileSync(new URL("../../../mods/thiscloud-sidebar/ui/agent-menu.js", import.meta.url), "utf8");
  assert.match(agentMenuSrc, /overflow_y_scrollbar|overflow_y_scroll/);
  assert.match(agentMenuSrc, /size_full\(\)|h_full\(\)/);

  const spaceMenuSrc = fs.readFileSync(new URL("../../../mods/thiscloud-sidebar/ui/space-menu.js", import.meta.url), "utf8");
  assert.match(spaceMenuSrc, /size_full\(\)|h_full\(\)/);
});

test("TMH-69: Agents card distinguishes tool calls from running subagents and ignores ghost bridge activity when idle", () => {
  const toolsOnly = buildAgentsCardModel(
    { identity: { sessionId: "s-tools" }, agents: { active: 0, items: [{ id: "done-1", name: "gentle-ai-verify", state: "done" }] } },
    {
      provider: "agy-cli",
      state: "working",
      subagents: [],
      activity: {
        active: [
          { id: "c1", kind: "tool", name: "Read src-tauri/Cargo.toml", toolKind: "edit", startedAtMs: 1000 },
          { id: "c2", kind: "tool", name: "npm test && npm run build", toolKind: "execute", startedAtMs: 2000 },
        ],
        recent: [],
      },
    },
    { nowMs: 10_000 },
  );
  assert.equal(toolsOnly.runningCount, 0, "tool calls must not increment runningCount");
  assert.equal(toolsOnly.statusLabel, "2 tools", "header must say '2 tools', never ambiguous '2 agy'");
  assert.equal(toolsOnly.bridgeActive.length, 2);

  // When companion reports idle, leftover ghost entries in activity.active must be ignored cleanly
  const ghostIdle = buildAgentsCardModel(
    { identity: { sessionId: "s-ghost" }, agents: { active: 0, items: [] } },
    {
      provider: "agy-cli",
      state: "idle",
      subagents: [],
      activity: {
        active: [{ id: "c1", kind: "tool", name: "Read Cargo.toml", startedAtMs: 1000 }],
        recent: [],
      },
    },
    { nowMs: 90_000 },
  );
  assert.equal(ghostIdle.runningCount, 0);
  assert.equal(ghostIdle.bridgeActive.length, 0);
  assert.equal(ghostIdle.statusLabel, "idle");
});

test("TMH-85 T3: Agents card reflects active working turn between bridge tools without adding polling or inflating subagent counts", () => {
  const thinkingBetweenTools = buildAgentsCardModel(
    {
      identity: { sessionId: "s-think" },
      activity: { state: "working", working: true, streaming: true, label: "Working" },
      agents: { active: 0, items: [] },
    },
    {
      provider: "agy-cli",
      state: "idle",
      subagents: [],
      activity: { active: [], recent: [{ id: "r1", kind: "tool", name: "Read main.js", status: "done", durationMs: 120 }] },
    },
    { nowMs: 20_000 },
  );
  assert.equal(thinkingBetweenTools.runningCount, 0);
  assert.equal(thinkingBetweenTools.bridgeActive.length, 0);
  assert.equal(thinkingBetweenTools.statusLabel, "working");
  assert.equal(thinkingBetweenTools.isActive, true);

  const doneTurn = buildAgentsCardModel(
    {
      identity: { sessionId: "s-done" },
      activity: { state: "idle", working: false, streaming: false, label: "Idle" },
      agents: { active: 0, items: [] },
    },
    { provider: "agy-cli", state: "idle", subagents: [], activity: { active: [], recent: [] } },
    { nowMs: 20_000 },
  );
  assert.equal(doneTurn.statusLabel, "idle");
  assert.equal(doneTurn.isActive, false);
});
