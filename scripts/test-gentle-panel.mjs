import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { resolveRoots, parseDesktopSnapshot, parseBridgeCompanion } from "../mods/thiscloud-gentle-panel/feed.js";
import { matchSessionSnapshot } from "../mods/thiscloud-gentle-panel/matcher.js";
import { buildTodosCardModel, buildTodoContentCopyText, resolveTodoCopyUrl, resolveDoneColor, matchOddTaskFile } from "../mods/thiscloud-gentle-panel/cards/todos-model.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

test("layout thiscloud-herdr clones main default structure and adds gentle-shell panel", () => {
  const layout = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "layouts/thiscloud-herdr.json"), "utf8"));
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
  assert.equal(model.counterText, "1/5");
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
    resolveTodoCopyUrl({ identity: { sessionId: "s-1" }, sourcePath: "/tmp/s-1.json" }, null),
    "/tmp/s-1.json",
  );
  assert.equal(resolveTodoCopyUrl(null, null), null);

  // Copy content formats readable Markdown checklist with progress and notes
  const content = buildTodoContentCopyText(model, "HakunaMatata");
  assert.match(content, /^# To Do \(1\/5\) — HakunaMatata/m);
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
