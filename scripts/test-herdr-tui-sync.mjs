import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  HERDR_PANEL_STATE_SCHEMA,
  buildHerdrPanelState,
  resolveHerdrPanelStatePaths,
} from "../mods/thiscloud-tabs/panel-state.js";
import {
  createHerdrSidebarController,
  isHerdrComposerActive,
  isHerdrGentleShellPanelActive,
  isPlainEditorContainer,
  parseHerdrPanelState,
} from "../extensions/thiscloud-herdr-tui-sync.js";

const SIDEBAR_STATE_SYM = Symbol.for("gentle-pi.experimental-sidebar.state");
const SIDEBAR_CACHE_SYM = Symbol.for("gentle-pi.experimental-sidebar.cache");

test("panel-state.js builds accurate per-pane Herdr panel state across spaces", () => {
  const state = buildHerdrPanelState({
    activeSpaceId: "space-a",
    activePanel: "gentle-shell",
    spacesList: [
      { id: "space-a", tabs: [{ id: "tab-1" }, { id: "tab-2" }] },
      { id: "space-b", tabs: [{ id: "tab-3" }] },
    ],
    panesList: [
      { pane: "pane-1", tab: "tab-1", terminal: "t13" },
      { pane: "pane-2", tab: "tab-2", terminal: "t1q" },
      { pane: "pane-3", tab: "tab-3", terminal: "t20" },
    ],
    savedPanelsMap: { "space-a": "files", "space-b": "changes" },
    updatedAt: "2026-12-13T16:00:00.000Z",
  });

  assert.equal(state.schema, HERDR_PANEL_STATE_SCHEMA);
  assert.equal(state.activePanel, "gentle-shell");
  assert.equal(state.gentleShellActive, true);
  assert.deepEqual(state.panelByPane, {
    "pane-1": "gentle-shell",
    "pane-2": "gentle-shell",
    "pane-3": "changes",
  });
  assert.deepEqual(state.panelByTerminal, {
    t13: "gentle-shell",
    t1q: "gentle-shell",
    t20: "changes",
  });

  const paths = resolveHerdrPanelStatePaths("/home/test");
  assert.equal(paths[0], "/home/test/.gentle-shell/agent/desktop/herdr-panel-state.json");
});

test("thiscloud-herdr-tui-sync resolves per-pane Gentle Shell panel state safely", () => {
  const raw = JSON.stringify({
    schema: HERDR_PANEL_STATE_SCHEMA,
    activePanel: "gentle-shell",
    gentleShellActive: true,
    panelByPane: {
      "pane-gs": "gentle-shell",
      "pane-files": "files",
      "pane-closed": null,
    },
    panelByTerminal: {
      t13: "gentle-shell",
      t20: "files",
    },
  });
  const parsed = parseHerdrPanelState(raw);
  assert.ok(parsed);

  // Disabled outside Herdr or inside subagent children
  assert.equal(isHerdrGentleShellPanelActive(parsed, { HERDR_ENV: "0", HERDR_PANE_ID: "pane-gs" }), false);
  assert.equal(
    isHerdrGentleShellPanelActive(parsed, { HC_TERMINAL_ID: "t13", GENTLE_PI_AGENTS_CHILD: "1" }),
    false,
  );

  // Exact per-terminal (Herdr HC_TERMINAL_ID) and per-pane matching
  assert.equal(isHerdrGentleShellPanelActive(parsed, { HC_TERMINAL_ID: "t13" }), true);
  assert.equal(isHerdrGentleShellPanelActive(parsed, { HC_TERMINAL_ID: "t20" }), false);
  assert.equal(isHerdrGentleShellPanelActive(parsed, { HERDR_ENV: "1", HERDR_PANE_ID: "pane-gs" }), true);
  assert.equal(isHerdrGentleShellPanelActive(parsed, { HERDR_ENV: "1", HERDR_PANE_ID: "pane-files" }), false);
  assert.equal(isHerdrGentleShellPanelActive(parsed, { HERDR_ENV: "1", HERDR_PANE_ID: "pane-closed" }), false);

  // Unknown pane falls back to active window gentleShellActive
  assert.equal(isHerdrGentleShellPanelActive(parsed, { HERDR_ENV: "1", HERDR_PANE_ID: "pane-other" }), true);
  assert.equal(parseHerdrPanelState("{invalid"), null);
  assert.equal(isHerdrGentleShellPanelActive(null, { HERDR_ENV: "1", HERDR_PANE_ID: "pane-gs" }), false);
});

test("createHerdrSidebarController suppresses all TUI cards when Gentle Shell panel is active and restores cleanly when closed", () => {
  let renderCalls = 0;
  const parts = new Map([
    ["todo", { render: () => ["TODO CARD"], digest: () => "todo-1", invalidate() {} }],
    ["jobs", { render: () => ["JOBS CARD"], digest: () => "jobs-1", invalidate() {} }],
    ["agents", { render: () => ["AGENTS CARD"], digest: () => "agents-1", invalidate() {} }],
    ["footer", { render: () => ["STATS + INTEGRATIONS + MCP"], digest: () => "footer-1", invalidate() {} }],
    ["statusbar", { render: () => ["bottom status bar"], digest: () => "bar-1", invalidate() {} }],
  ]);
  const state = {
    active: true,
    compactWork: () => false,
    parts,
  };
  const cache = { revision: 1 };
  const tui = {
    terminal: {
      [SIDEBAR_STATE_SYM]: state,
      [SIDEBAR_CACHE_SYM]: cache,
    },
    requestRender() {
      renderCalls += 1;
    },
  };

  const controller = createHerdrSidebarController();
  controller.attach(tui);
  controller.setSuppressed(true);

  assert.equal(renderCalls, 1);
  assert.equal(cache.revision, 2);
  assert.deepEqual(parts.get("todo").render(40), []);
  assert.deepEqual(parts.get("jobs").render(40), []);
  assert.deepEqual(parts.get("agents").render(40), []);
  assert.deepEqual(parts.get("footer").render(40), []);
  assert.equal(state.compactWork(), true);
  assert.deepEqual(controller.renderBottomBar(120), []);

  // Late-registered changes widget is suppressed immediately too
  const changesPart = { render: () => ["CHANGES CARD"], invalidate() {} };
  parts.set("changes", changesPart);
  assert.deepEqual(parts.get("changes").render(40), []);
  assert.deepEqual(changesPart.render(40), []);

  // Closing the Herdr Gentle Shell panel restores every TUI card immediately
  controller.setSuppressed(false);
  assert.equal(renderCalls, 2);
  assert.equal(cache.revision, 3);
  assert.deepEqual(parts.get("todo").render(40), ["TODO CARD"]);
  assert.deepEqual(parts.get("agents").render(40), ["AGENTS CARD"]);
  assert.deepEqual(parts.get("footer").render(40), ["STATS + INTEGRATIONS + MCP"]);
  assert.deepEqual(parts.get("changes").render(40), ["CHANGES CARD"]);
  assert.equal(state.compactWork(), false);
  assert.deepEqual(controller.renderBottomBar(120), []);

  // Dispose unwraps cleanly
  controller.dispose();
  assert.deepEqual(parts.get("footer").render(40), ["STATS + INTEGRATIONS + MCP"]);
  assert.equal(state.compactWork(), false);
});

test("createHerdrSidebarController suppresses below-editor status bar and gentle-emote editor gutter while active and restores both when closed", () => {
  class MockContainer {
    constructor(children = []) {
      this.children = children;
    }
    render(width) {
      return this.children.flatMap((c) => c.render(width));
    }
    handleMouse(ev) {
      return { handled: true, x: ev.x };
    }
  }

  const anchor = { render: () => [], invalidate() {} };
  const belowHeader = { render: () => ["✿ Gentle Shell ⟡ gemini-4-neon · high · ctx 25%"] };
  const editorInner = { render: (w) => [`[input width=${w}]`] };
  const emoteFallback = { render: () => [" \u{10eeee}\u{10eeee} avatar"] };
  const normalAbove = { render: () => ["image attachment preview"] };

  const widgetsAbove = new MockContainer([emoteFallback, normalAbove]);
  const editorContainer = new MockContainer([editorInner]);
  const widgetsBelow = new MockContainer([belowHeader, anchor]);

  const state = {
    active: true,
    compactWork: () => false,
    parts: new Map([
      ["header", { render: () => ["top header"], digest: () => "h1" }],
      ["statusbar", { render: () => ["bottom status"], digest: () => "s1" }],
    ]),
  };
  const cache = { revision: 1 };
  const tui = {
    children: [widgetsAbove, editorContainer, widgetsBelow],
    terminal: {
      [SIDEBAR_STATE_SYM]: state,
      [SIDEBAR_CACHE_SYM]: cache,
    },
    requestRender() {},
  };

  const controller = createHerdrSidebarController();
  controller.attach(tui, anchor);
  controller.setSuppressed(true);

  // Simulate gentle-emote installing its avatar gutter onto editorContainer after attach()
  const baseRender = editorContainer.render;
  editorContainer.render = function emoteGutterRender(width) {
    return baseRender.call(this, width - 12).map((line) => `AVATAR | ${line}`);
  };

  // Trigger hook sync via belowEditor render pass
  assert.deepEqual(widgetsBelow.render(120), []);
  assert.deepEqual(state.parts.get("header").render(120), []);
  assert.deepEqual(state.parts.get("statusbar").render(120), []);
  assert.deepEqual(editorContainer.render(120), ["[input width=120]"]);
  assert.deepEqual(widgetsAbove.render(120), ["image attachment preview"]);

  // Closing the Herdr panel restores the below-editor bar, avatar gutter, and header/statusbar
  controller.setSuppressed(false);
  assert.deepEqual(widgetsBelow.render(120), ["✿ Gentle Shell ⟡ gemini-4-neon · high · ctx 25%"]);
  assert.deepEqual(state.parts.get("header").render(120), ["top header"]);
  assert.deepEqual(state.parts.get("statusbar").render(120), ["bottom status"]);
  assert.deepEqual(editorContainer.render(120), ["AVATAR | [input width=108]"]);
  assert.deepEqual(widgetsAbove.render(120), [" \u{10eeee}\u{10eeee} avatar", "image attachment preview"]);

  controller.dispose();
  assert.deepEqual(editorContainer.render(120), ["AVATAR | [input width=108]"]);
  assert.deepEqual(widgetsBelow.render(120), ["✿ Gentle Shell ⟡ gemini-4-neon · high · ctx 25%"]);
});

test("createHerdrSidebarController hides plain TUI editor when Herdr composer is active while preserving interactive dialogs", () => {
  class MockContainer {
    constructor(children = []) {
      this.children = children;
    }
    render(width) {
      return this.children.flatMap((c) => c.render(width));
    }
  }

  const plainEditor = {
    getText: () => "",
    setText: () => {},
    render: (w) => [`[plain editor ${w}]`],
  };
  const askDialog = {
    render: (w) => [`[ask_user_choice dialog ${w}]`],
  };
  const anchor = { render: () => [], invalidate() {} };
  const statusContainer = new MockContainer([
    { render: () => ["\x1b[33m💥 SUPER YOLO ON\x1b[0m — no permission prompts; private paths stay blocked", "\x1b[0m   "] },
  ]);
  const widgetsAbove = new MockContainer([
    { render: () => ["", "\x1b[1m💥 SUPER YOLO ON\x1b[0m — no permission prompts; private paths stay blocked"] },
  ]);
  const editorContainer = new MockContainer([plainEditor]);
  const widgetsBelow = new MockContainer([anchor]);
  const footerContainer = new MockContainer([{ render: () => ["footer status"] }]);

  const dockEditorEntry = { component: editorContainer, shrink: 1, minSize: 3 };
  const dock = { entries: [dockEditorEntry] };
  const dockEntry = { component: dock, basis: "auto", grow: 0, shrink: 1, minSize: 1 };

  const tui = {
    children: [statusContainer, widgetsAbove, editorContainer, widgetsBelow, footerContainer],
    layoutRoot: { entries: [{ component: {}, minSize: 1 }, dockEntry] },
    currentLayout: { cached: true },
    terminal: {
      [SIDEBAR_STATE_SYM]: { active: true, compactWork: () => false, parts: new Map() },
      [SIDEBAR_CACHE_SYM]: { revision: 1 },
    },
    requestRender() {},
  };

  assert.equal(isPlainEditorContainer(editorContainer), true);

  const controller = createHerdrSidebarController();
  controller.attach(tui, anchor);
  controller.setSuppressed(true, true);

  // Plain TUI input box, footer, spacer, ANSI YOLO banner, and fullscreen dock minSize are collapsed when Herdr composer is active
  assert.deepEqual(editorContainer.render(120), []);
  assert.deepEqual(footerContainer.render(120), []);
  assert.deepEqual(widgetsAbove.render(120), []);
  assert.deepEqual(statusContainer.render(120), []);
  assert.equal(dockEditorEntry.minSize, 0);
  assert.equal(dockEntry.minSize, 0);

  // Interactive ask_user_choice / confirmation dialog swaps into editorContainer -> MUST render and restore minSize
  editorContainer.children = [askDialog];
  assert.equal(isPlainEditorContainer(editorContainer), false);
  assert.deepEqual(editorContainer.render(120), ["[ask_user_choice dialog 120]"]);
  assert.equal(dockEditorEntry.minSize, 3);
  assert.equal(dockEntry.minSize, 1);

  // Back to plain editor -> hidden again; closing composer restores plain editor and dock minSize
  editorContainer.children = [plainEditor];
  assert.deepEqual(editorContainer.render(120), []);
  assert.equal(dockEditorEntry.minSize, 0);
  controller.setSuppressed(false, false);
  assert.deepEqual(editorContainer.render(120), ["[plain editor 120]"]);
  assert.deepEqual(footerContainer.render(120), ["footer status"]);
  assert.equal(dockEditorEntry.minSize, 3);
  assert.equal(dockEntry.minSize, 1);

  const parsed = parseHerdrPanelState(
    JSON.stringify({
      schema: HERDR_PANEL_STATE_SCHEMA,
      activePanel: "gentle-shell",
      gentleShellActive: true,
      composerActive: true,
      panelByTerminal: { t13: "gentle-shell", t1: "gentle-shell" },
      composerByTerminal: { t13: true, t1: false },
    }),
  );
  assert.equal(isHerdrComposerActive(parsed, { HC_TERMINAL_ID: "t13" }), true);
  assert.equal(isHerdrComposerActive(parsed, { HC_TERMINAL_ID: "t1" }), false);
});

test("thiscloud-herdr-tui-sync reads live state file from disk cleanly", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-tui-sync-test-"));
  try {
    const filePath = path.join(tmp, "desktop", "herdr-panel-state.json");
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        schema: HERDR_PANEL_STATE_SCHEMA,
        activePanel: "gentle-shell",
        gentleShellActive: true,
        panelByPane: { p1: "gentle-shell" },
      }),
    );
    const parsed = parseHerdrPanelState(fs.readFileSync(filePath, "utf8"));
    assert.equal(isHerdrGentleShellPanelActive(parsed, { HERDR_ENV: "1", HERDR_PANE_ID: "p1" }), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
