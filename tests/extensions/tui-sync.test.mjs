import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  CLEAN_SESSION_SCREEN_SHARED_KEY,
  HERDR_PANEL_STATE_SCHEMA,
  buildHerdrPanelState,
  resolveHerdrPanelStatePaths,
} from "../../mods/thiscloud-tabs/domain/panel-state.js";
import {
  THISCLOUD_CLEAR_PROFILE_SCHEMA,
  THISCLOUD_COMPOSER_SUBMIT_SCHEMA,
  THISCLOUD_MODELS_CATALOG_SCHEMA,
  THISCLOUD_RELOAD_CREDENTIALS_SCHEMA,
  THISCLOUD_SET_MODEL_SCHEMA,
  THISCLOUD_SET_PERMISSION_SCHEMA,
  THISCLOUD_SET_THINKING_SCHEMA,
  THISCLOUD_COMMANDS_CATALOG_SCHEMA,
  THISCLOUD_EXTENSION_STATUSES_SCHEMA,
  THISCLOUD_PROMPT_HISTORY_SCHEMA,
  THISCLOUD_SUBMIT_COMMAND_SCHEMA,
  VANILLA_DESKTOP_FEED_SOURCE,
  TERMINAL_CLEAR_SEQUENCE,
  TERMINAL_CLEAR_ON_EXIT_SEQUENCE,
  isCleanSessionScreenEnabled,
  clearTerminalScreen,
  createExitScreenClearController,
  isBlockedSuppressedEditorInput,
  buildMultimodalUserContent,
  buildSessionCommandsCatalog,
  buildSessionModelsCatalog,
  buildSessionPromptHistory,
  buildSessionStatusesSnapshot,
  buildTranscriptionCompletionMessage,
  buildVanillaDesktopFeedSnapshot,
  createHerdrSidebarController,
  createTranscriptionTools,
  discoverGentleProfilesService,
  extractExtensionStatusesFromFooterDigest,
  isGentleDesktopFeedOwnerActive,
  processSubmitCommandActionFile,
  removeSessionCommandsCatalog,
  removeSessionPromptHistory,
  removeSessionStatusesSnapshot,
  removeVanillaDesktopFeedSnapshot,
  submitTextViaPiEditor,
  writeSessionCommandsCatalog,
  writeSessionPromptHistory,
  writeSessionStatusesSnapshot,
  writeVanillaDesktopFeedSnapshot,
  discoverGentleYoloAdapter,
  filterYoloBannerLines,
  isHerdrComposerActive,
  isHerdrGentleShellPanelActive,
  isPlainEditorContainer,
  parseHerdrPanelState,
  processClearProfileActionFile,
  processComposerSubmitFile,
  processPermissionModeActionFile,
  processReloadCredentialsActionFile,
  processSetModelActionFile,
  processThinkingLevelActionFile,
  removeEmptyDirSafe,
  removeSessionModelsCatalog,
  stripAnsi,
  sweepStaleComposerDirs,
  writeSessionModelsCatalog,
} from "../../extensions/thiscloud-herdr-tui-sync.js";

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

  const multiPaths = resolveHerdrPanelStatePaths(
    "/home/test",
    JSON.stringify(["/opt/override/agent"]),
    JSON.stringify({
      home: "isolated",
      provisioned: {
        "/home/test/.gentle-shell/agent": { at: "2026-12-09T02:00:00.000Z" },
        "/home/test/.gentle-shell/profiles/old": { at: "2026-11-01T00:00:00.000Z" },
        "/home/test/.gentle-shell-work/agent": { at: "2026-12-09T04:00:00.000Z" },
        "relative/bad": { at: "2026-12-10T00:00:00.000Z" },
      },
    }),
  );
  assert.deepEqual(multiPaths, [
    "/opt/override/agent/desktop/herdr-panel-state.json",
    "/home/test/.gentle-shell/agent/desktop/herdr-panel-state.json",
    "/home/test/.pi/agent/desktop/herdr-panel-state.json",
    "/home/test/.gentle-shell-work/agent/desktop/herdr-panel-state.json",
    "/home/test/.gentle-shell/profiles/old/desktop/herdr-panel-state.json",
  ]);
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

test("thiscloud-herdr-tui-sync suppresses SUPER YOLO ON from statusBarShowsMode, chatContainer notify, OSC ANSI, and wrapped continuation lines", () => {
  class MockContainer {
    constructor(children = []) {
      this.children = children;
    }
    render(width) {
      return this.children.flatMap((c) => c.render(width));
    }
  }

  assert.equal(
    stripAnsi("\x1b]8;;https://example.com\x07\x1b[33m💥 SUPER YOLO ON\x1b[0m\x1b]8;;\x07"),
    "💥 SUPER YOLO ON",
  );
  assert.deepEqual(
    filterYoloBannerLines([
      "TPS 82.8 tok/s",
      "\x1b]8;;\x07\x1b[33m💥 SUPER YOLO ON\x1b[0m — no permission prompts;",
      "  private paths stay blocked",
      "",
      "\x1b[33m╭─ 🌹 gentle-ai · dev binary override · field-test only ──────╮\x1b[0m",
      "\x1b[33m│\x1b[0m /home/u/.pi/gentle-ai/main/gentle-ai · sha256:0068a87ad339674d \x1b[33m│\x1b[0m",
      "\x1b[33m╰──────────────────────────────────────────────────────────────╯\x1b[0m",
      "",
      "Normal chat response line",
    ]),
    ["TPS 82.8 tok/s", "", "Normal chat response line"],
  );

  const chatContainer = new MockContainer([
    {
      render: () => [
        "TPS 82.8 tok/s, out 42.020",
        "\x1b[33m💥 SUPER YOLO ON\x1b[0m — no permission prompts; private paths stay blocked",
        "",
        "Regular assistant output",
      ],
    },
  ]);
  const statusContainer = new MockContainer([{ render: () => [] }]);
  const widgetsAbove = new MockContainer([{ render: () => [] }]);
  const plainEditor = { getText: () => "", setText: () => {}, render: () => ["[editor]"] };
  const editorContainer = new MockContainer([plainEditor]);
  const anchor = { render: () => [], invalidate() {} };
  const widgetsBelow = new MockContainer([anchor]);
  const footerContainer = new MockContainer([{ render: () => [] }]);

  const state = {
    active: true,
    compactWork: () => false,
    statusBarShowsMode: () => false,
    parts: new Map(),
  };
  const tui = {
    children: [chatContainer, statusContainer, widgetsAbove, editorContainer, widgetsBelow, footerContainer],
    terminal: {
      [SIDEBAR_STATE_SYM]: state,
      [SIDEBAR_CACHE_SYM]: { revision: 1 },
    },
    requestRender() {},
  };

  const controller = createHerdrSidebarController();
  controller.attach(tui, anchor);
  controller.setSuppressed(true, true);

  assert.equal(state.statusBarShowsMode(), true);
  assert.deepEqual(chatContainer.render(120), [
    "TPS 82.8 tok/s, out 42.020",
    "Regular assistant output",
  ]);

  controller.setSuppressed(false, false);
  assert.equal(state.statusBarShowsMode(), false);
  assert.equal(chatContainer.render(120).length, 4);

  controller.dispose();
  assert.equal(state.statusBarShowsMode(), false);
});

test("TMH-89: filterYoloBannerLines strips late startup noise boxes/toasts when dropStartupNoise is true while keeping clean fast-path and normal dividers", () => {
  const cleanChat = [
    "Aquí tenés el resumen:",
    "────────────────────────────────────────",
    "1. Todo salió en verde.",
  ];
  // Zero-allocation fast-path on clean chat frames (even with normal horizontal rules)
  assert.strictEqual(filterYoloBannerLines(cleanChat, { dropStartupNoise: true }), cleanChat);

  const noisyLines = [
    "\x1b[33m────────────────────────────────────────────────────────\x1b[0m",
    " \x1b[1m\x1b[33mPackage Updates Available\x1b[0m",
    " Package updates are available. Run pi update --extensions",
    " \x1b[2mPackages:\x1b[0m",
    " - pi-opencode-cli-bridge",
    "\x1b[33m────────────────────────────────────────────────────────\x1b[0m",
    "Warning: Gentle Vim unsupported by this Pi editor layout/version; ordinary",
    "editing remains active.",
    "el Gentleman applied saved model config to 20 agent(s). Global",
    "delegation/review assets ready: 8 new agent(s), 1 new chain(s), 2 new support",
    "file(s).",
    "pi-opencode-cli-bridge: registered 10 OpenCode CLI model(s). Use /model and",
    "pick opencode-cli.",
    "Warning: [gentle-emote] No image protocol detected — using ASCII emotes.",
    "Respuesta normal del asistente",
  ];

  // With dropStartupNoise=false (default), startup notices are preserved
  assert.deepEqual(filterYoloBannerLines(noisyLines), noisyLines);

  // With dropStartupNoise=true, all late startup notices are cleanly stripped
  assert.deepEqual(
    filterYoloBannerLines(noisyLines, { dropStartupNoise: true }),
    ["Respuesta normal del asistente"],
  );

  // Controller honors cleanScreen toggle for chat & status containers
  const SIDEBAR_STATE_SYM = Symbol.for("gentle-pi.experimental-sidebar.state");
  const SIDEBAR_CACHE_SYM = Symbol.for("gentle-pi.experimental-sidebar.cache");
  class MockContainer {
    constructor(children = []) {
      this.children = children;
    }
    render(width) {
      return this.children.flatMap((c) => c.render(width));
    }
  }
  const chatContainer = new MockContainer([
    {
      render: () => [
        "────────────────────────────────────────",
        " Package Updates Available",
        " Package updates are available. Run pi update --extensions",
        " Packages:",
        " - pi-opencode-cli-bridge",
        "────────────────────────────────────────",
        "Mensaje real del chat",
      ],
    },
  ]);
  const statusContainer = new MockContainer([
    {
      render: () => [
        "Warning: Gentle Vim unsupported by this Pi editor layout/version; ordinary editing remains active.",
        "Estado real",
      ],
    },
  ]);
  const widgetsAbove = new MockContainer([{ render: () => [] }]);
  const plainEditor = { getText: () => "", setText: () => {}, render: () => ["[editor]"] };
  const editorContainer = new MockContainer([plainEditor]);
  const anchor = { render: () => [], invalidate() {} };
  const widgetsBelow = new MockContainer([anchor]);
  const footerContainer = new MockContainer([{ render: () => [] }]);
  const tui = {
    children: [chatContainer, statusContainer, widgetsAbove, editorContainer, widgetsBelow, footerContainer],
    terminal: {
      [SIDEBAR_STATE_SYM]: { active: true, compactWork: () => false, statusBarShowsMode: () => false, parts: new Map() },
      [SIDEBAR_CACHE_SYM]: { revision: 1 },
    },
    requestRender() {},
  };

  const controller = createHerdrSidebarController();
  controller.attach(tui, anchor);
  controller.setSuppressed(true, true);
  controller.setCleanScreen(true);

  assert.deepEqual(chatContainer.render(120), ["Mensaje real del chat"]);
  assert.deepEqual(statusContainer.render(120), ["Estado real"]);

  // Turning cleanScreen off restores startup notices
  controller.setCleanScreen(false);
  assert.equal(chatContainer.render(120).length, 7);
  assert.equal(statusContainer.render(120).length, 2);

  controller.dispose();
});

test("thiscloud-herdr-tui-sync processes thiscloud.composer-submit/v1 with real base64 image blocks and writes outbox receipt", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-composer-submit-test-"));
  try {
    const imgPath = path.join(tmp, "shot1.png");
    // Minimal valid PNG header bytes
    const fakePng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    fs.writeFileSync(imgPath, fakePng);

    const built = buildMultimodalUserContent({
      schema: THISCLOUD_COMPOSER_SUBMIT_SCHEMA,
      id: "sub_1",
      sessionId: "sess-1",
      text: "Adjuntos:\n- [Imagen 1: shot1.png]\n\nRevisá Imagen 1",
      images: [{ id: "Imagen 1", path: imgPath, mimeType: "image/png" }],
    });
    assert.equal(built.ok, true);
    assert.equal(built.imageCount, 1);
    assert.ok(Array.isArray(built.content));
    assert.equal(built.content[0].type, "text");
    assert.equal(built.content[1].type, "image");
    assert.equal(built.content[1].mimeType, "image/png");
    assert.equal(built.content[1].data, fakePng.toString("base64"));

    const inboxFile = path.join(tmp, "sub_2.json");
    const outboxDir = path.join(tmp, "outbox");
    fs.writeFileSync(
      inboxFile,
      JSON.stringify({
        schema: THISCLOUD_COMPOSER_SUBMIT_SCHEMA,
        id: "sub_2",
        sessionId: "sess-1",
        text: "Ver Imagen 1",
        images: [{ id: "Imagen 1", path: imgPath }],
      }),
    );

    const delivered = [];
    const receipt = processComposerSubmitFile(inboxFile, outboxDir, "sess-1", (content, opts) => {
      delivered.push({ content, opts });
    });
    assert.equal(receipt.ok, true);
    assert.equal(delivered.length, 1);
    assert.equal(delivered[0].opts.deliverAs, "steer");
    assert.equal(fs.existsSync(inboxFile), false);
    const savedReceipt = JSON.parse(fs.readFileSync(path.join(outboxDir, "sub_2.json"), "utf8"));
    assert.equal(savedReceipt.ok, true);
    assert.equal(savedReceipt.result.imageCount, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("thiscloud_transcribe_media starts non-blocking background job and delivers follow-up transcript on completion", async () => {
  const followUps = [];
  let capturedOnComplete = null;
  const tools = createTranscriptionTools({
    getAgentDir: () => "/mock/agent",
    getSessionId: () => "sess-42",
    sendMessage: (msg, opts) => followUps.push({ msg, opts }),
    startJob: (opts, hooks) => {
      capturedOnComplete = hooks.onComplete;
      return {
        ok: true,
        jobId: "tr_abc",
        label: opts.label || "Audio 1",
        mediaKind: "audio",
        sourcePath: opts.inputPath,
        outputPath: "/mock/agent/desktop/thiscloud-transcribe/sess-42/tr_abc-voz.transcript.md",
        statusPath: "/mock/agent/desktop/thiscloud-transcribe/sess-42/tr_abc.json",
      };
    },
    listJobs: () => [
      {
        jobId: "tr_abc",
        label: "Audio 1",
        status: "transcribing",
        percent: 62,
        etaSec: 9,
        outputPath: "/mock/agent/desktop/thiscloud-transcribe/sess-42/tr_abc-voz.transcript.md",
      },
    ],
  });

  const mediaTool = tools.find((t) => t.name === "thiscloud_transcribe_media");
  const statusTool = tools.find((t) => t.name === "thiscloud_transcribe_status");
  assert.ok(mediaTool);
  assert.ok(statusTool);
  assert.equal(mediaTool.exposure, "direct");
  assert.equal(mediaTool.defaultActive, true);
  assert.equal(statusTool.exposure, "direct");
  assert.equal(statusTool.defaultActive, true);

  // Returns immediately without waiting for transcription to finish
  const res = await mediaTool.execute("call-1", { filePath: "/mock/voz.m4a", label: "Audio 1" });
  assert.equal(res.details.ok, true);
  assert.equal(res.details.jobId, "tr_abc");
  assert.match(res.content[0].text, /segundo plano/i);
  assert.equal(followUps.length, 0);

  // Status tool reports live progress & ETA while running
  const st = await statusTool.execute("call-2", {});
  assert.match(st.content[0].text, /62%/);
  assert.match(st.content[0].text, /ETA ~9s/);

  // Completion callback sends followUp message automatically to orchestrator
  capturedOnComplete({
    ok: true,
    jobId: "tr_abc",
    label: "Audio 1",
    sourcePath: "/mock/voz.m4a",
    outputPath: "/mock/agent/desktop/thiscloud-transcribe/sess-42/tr_abc-voz.transcript.md",
    device: "cuda",
    model: "large-v3",
    language: "es",
    durationSec: 45,
    elapsedSec: 3.1,
    text: "Hola equipo, repasemos el sprint.",
  });
  assert.equal(followUps.length, 1);
  assert.equal(followUps[0].opts.triggerTurn, true);
  assert.equal(followUps[0].opts.deliverAs, "followUp");
  assert.match(followUps[0].msg.content, /Hola equipo, repasemos el sprint/);
  assert.match(buildTranscriptionCompletionMessage({ ok: false, label: "Video 1", error: "missing" }), /falló/);
});

test("sweepStaleComposerDirs removes empty orphaned inbox/outbox session dirs while keeping active and non-empty dirs", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-sweep-test-"));
  try {
    fs.mkdirSync(path.join(tmp, "thiscloud-inbox", "stale-empty"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "thiscloud-inbox", "active-sess"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "thiscloud-inbox", "non-empty"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "thiscloud-inbox", "non-empty", "msg.json"), "{}\n");
    fs.mkdirSync(path.join(tmp, "thiscloud-outbox", "stale-empty"), { recursive: true });

    const removed = sweepStaleComposerDirs(tmp, "active-sess");
    assert.equal(removed, 2);
    assert.equal(fs.existsSync(path.join(tmp, "thiscloud-inbox", "stale-empty")), false);
    assert.equal(fs.existsSync(path.join(tmp, "thiscloud-outbox", "stale-empty")), false);
    assert.equal(fs.existsSync(path.join(tmp, "thiscloud-inbox", "active-sess")), true);
    assert.equal(fs.existsSync(path.join(tmp, "thiscloud-inbox", "non-empty")), true);
    assert.equal(removeEmptyDirSafe(path.join(tmp, "thiscloud-inbox", "non-empty")), false);
    assert.equal(removeEmptyDirSafe(path.join(tmp, "thiscloud-inbox", "active-sess")), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("discoverGentleYoloAdapter and processPermissionModeActionFile switch live mode and persist default via gentle:yolo:host-ui", async () => {
  const fakeAdapter = {
    setMode: async () => true,
    saveDefault: async () => true,
    readSnapshot: async () => ({ yolo: "ON", mode: "super-yolo", defaultMode: "super-yolo" }),
    dispose: () => {},
  };
  const pi = {
    events: {
      emit(channel, req) {
        if (channel === "gentle:yolo:host-ui") req.respond(fakeAdapter);
      },
    },
  };
  const found = await discoverGentleYoloAdapter(pi, { cwd: "/mock/repo" });
  assert.equal(found, fakeAdapter);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-perm-action-"));
  try {
    const inboxFile = path.join(tmp, "act_perm_1.json");
    const outboxDir = path.join(tmp, "outbox");
    fs.writeFileSync(
      inboxFile,
      JSON.stringify({
        schema: THISCLOUD_SET_PERMISSION_SCHEMA,
        id: "act_perm_1",
        sessionId: "sess-99",
        mode: "super-yolo",
        persist: true,
      }),
    );
    const applied = [];
    const res = await processPermissionModeActionFile(inboxFile, outboxDir, "sess-99", async (mode, persist) => {
      applied.push({ mode, persist });
      return { ok: true, mode, defaultMode: mode, persisted: persist };
    });
    assert.equal(res.ok, true);
    assert.deepEqual(applied, [{ mode: "super-yolo", persist: true }]);
    assert.equal(fs.existsSync(inboxFile), false);
    const receipt = JSON.parse(fs.readFileSync(path.join(outboxDir, "act_perm_1.json"), "utf8"));
    assert.equal(receipt.ok, true);
    assert.equal(receipt.result.mode, "super-yolo");
    assert.equal(receipt.result.persisted, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("processPermissionModeActionFile and discoverGentleYoloAdapter enforce session scoping, allowlist, traversal containment, unlink races, and late-adapter disposal", async () => {
  // Timeout + late responder must dispose the late adapter cleanly.
  let lateDisposed = false;
  let capturedRespond = null;
  const slowPi = {
    events: {
      emit(channel, req) {
        if (channel === "gentle:yolo:host-ui") capturedRespond = req.respond;
      },
    },
  };
  const timedOut = await discoverGentleYoloAdapter(slowPi, { cwd: "/mock/repo" }, 15);
  assert.equal(timedOut, null);
  capturedRespond?.({
    setMode: async () => true,
    dispose: () => {
      lateDisposed = true;
    },
  });
  assert.equal(lateDisposed, true);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-perm-sec-"));
  try {
    const outboxDir = path.join(tmp, "outbox");
    const applied = [];
    const applyFn = async (mode, persist) => {
      applied.push({ mode, persist });
      return { ok: true, mode, defaultMode: mode, persisted: persist };
    };

    // 1. Missing sessionId must NOT bypass expectedSessionId scoping.
    const missingSidFile = path.join(tmp, "act_missing_sid.json");
    fs.writeFileSync(
      missingSidFile,
      JSON.stringify({ schema: THISCLOUD_SET_PERMISSION_SCHEMA, id: "act_missing_sid", mode: "super-yolo" }),
    );
    const missingSidRes = await processPermissionModeActionFile(missingSidFile, outboxDir, "sess-expected", applyFn);
    assert.equal(missingSidRes.ok, false);
    assert.equal(missingSidRes.error, "session_mismatch");
    assert.equal(fs.existsSync(missingSidFile), false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(outboxDir, "act_missing_sid.json"), "utf8")).error.code, "session_mismatch");

    // 2. Mismatched sessionId must be rejected.
    const wrongSidFile = path.join(tmp, "act_wrong_sid.json");
    fs.writeFileSync(
      wrongSidFile,
      JSON.stringify({ schema: THISCLOUD_SET_PERMISSION_SCHEMA, id: "act_wrong_sid", sessionId: "sess-other", mode: "yolo" }),
    );
    const wrongSidRes = await processPermissionModeActionFile(wrongSidFile, outboxDir, "sess-expected", applyFn);
    assert.equal(wrongSidRes.ok, false);
    assert.equal(wrongSidRes.error, "session_mismatch");

    // 3. Invalid mode rejected by allowlist.
    const badModeFile = path.join(tmp, "act_bad_mode.json");
    fs.writeFileSync(
      badModeFile,
      JSON.stringify({ schema: THISCLOUD_SET_PERMISSION_SCHEMA, id: "act_bad_mode", sessionId: "sess-expected", mode: "god-mode" }),
    );
    const badModeRes = await processPermissionModeActionFile(badModeFile, outboxDir, "sess-expected", applyFn);
    assert.equal(badModeRes.ok, false);
    assert.equal(badModeRes.error, "invalid_mode");

    // 4. Malformed JSON & wrong schema are cleaned up without executing applyFn.
    const badJsonFile = path.join(tmp, "act_bad_json.json");
    fs.writeFileSync(badJsonFile, "{broken");
    const badJsonRes = await processPermissionModeActionFile(badJsonFile, outboxDir, "sess-expected", applyFn);
    assert.equal(badJsonRes.ok, false);
    assert.equal(badJsonRes.error, "invalid_json");
    assert.equal(fs.existsSync(badJsonFile), false);

    const badSchemaFile = path.join(tmp, "act_bad_schema.json");
    fs.writeFileSync(badSchemaFile, JSON.stringify({ schema: "evil/v1", id: "act_bad_schema", sessionId: "sess-expected", mode: "yolo" }));
    const badSchemaRes = await processPermissionModeActionFile(badSchemaFile, outboxDir, "sess-expected", applyFn);
    assert.equal(badSchemaRes.ok, false);
    assert.equal(badSchemaRes.error, "invalid_schema");
    assert.equal(fs.existsSync(badSchemaFile), false);

    // 5. Path-traversal actionId must never write outside outboxDir.
    const travFile = path.join(tmp, "act_trav.json");
    fs.writeFileSync(
      travFile,
      JSON.stringify({ schema: THISCLOUD_SET_PERMISSION_SCHEMA, id: "../escape", sessionId: "sess-expected", mode: "invalid" }),
    );
    const travRes = await processPermissionModeActionFile(travFile, outboxDir, "sess-expected", applyFn);
    assert.equal(travRes.ok, false);
    assert.equal(fs.existsSync(path.join(tmp, "escape.json")), false);

    // 6. Missing file / concurrent consume race returns read_failed without applying.
    const raceRes = await processPermissionModeActionFile(path.join(tmp, "nonexistent.json"), outboxDir, "sess-expected", applyFn);
    assert.equal(raceRes.ok, false);
    assert.equal(raceRes.error, "read_failed");

    assert.equal(applied.length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("processThinkingLevelActionFile applies valid levels and rejects invalid level or session mismatch", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-think-action-"));
  try {
    const outboxDir = path.join(tmp, "outbox");
    const applied = [];
    const applyFn = async (level) => {
      applied.push(level);
      return { ok: true, requested: level, level };
    };

    const okFile = path.join(tmp, "act_think_1.json");
    fs.writeFileSync(
      okFile,
      JSON.stringify({ schema: THISCLOUD_SET_THINKING_SCHEMA, id: "act_think_1", sessionId: "sess-42", level: "xhigh" }),
    );
    const okRes = await processThinkingLevelActionFile(okFile, outboxDir, "sess-42", applyFn);
    assert.equal(okRes.ok, true);
    assert.deepEqual(applied, ["xhigh"]);
    const receipt = JSON.parse(fs.readFileSync(path.join(outboxDir, "act_think_1.json"), "utf8"));
    assert.equal(receipt.ok, true);
    assert.equal(receipt.result.level, "xhigh");

    const missingSid = path.join(tmp, "act_think_nosid.json");
    fs.writeFileSync(
      missingSid,
      JSON.stringify({ schema: THISCLOUD_SET_THINKING_SCHEMA, id: "act_think_nosid", level: "low" }),
    );
    const missingRes = await processThinkingLevelActionFile(missingSid, outboxDir, "sess-42", applyFn);
    assert.equal(missingRes.ok, false);
    assert.equal(missingRes.error, "session_mismatch");

    const badLevel = path.join(tmp, "act_think_bad.json");
    fs.writeFileSync(
      badLevel,
      JSON.stringify({ schema: THISCLOUD_SET_THINKING_SCHEMA, id: "act_think_bad", sessionId: "sess-42", level: "turbo" }),
    );
    const badRes = await processThinkingLevelActionFile(badLevel, outboxDir, "sess-42", applyFn);
    assert.equal(badRes.ok, false);
    assert.equal(badRes.error, "invalid_level");
    assert.deepEqual(applied, ["xhigh"]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("buildSessionModelsCatalog and writeSessionModelsCatalog export sanitized 0600 catalog and clean up on shutdown", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-models-cat-"));
  try {
    const ctx = {
      model: { provider: "agy-cli", id: "gemini-4-neon", name: "Gemini 4 Neon" },
      modelRegistry: {
        getAvailable: () => [
          { provider: "agy-cli", id: "gemini-4-neon", name: "Gemini 4 Neon", contextWindow: 1000000, reasoning: true },
          { provider: "agy-cli", id: "gemini-4-neon", name: "Duplicate", contextWindow: 1000000, reasoning: true },
          { provider: "claude-bridge", id: "claude-opus-5-5", name: "Claude Opus 5.5", contextWindow: 200000, reasoning: true },
          { provider: "evil\nprov", id: "bad-id", name: "Bad" },
        ],
      },
    };
    const cat = buildSessionModelsCatalog("sess-cat-1", ctx);
    assert.equal(cat.schema, THISCLOUD_MODELS_CATALOG_SCHEMA);
    assert.equal(cat.models.length, 2);
    assert.equal(cat.current.id, "gemini-4-neon");

    assert.equal(writeSessionModelsCatalog(tmp, "sess-cat-1", ctx), true);
    const outPath = path.join(tmp, "thiscloud-models", "sess-cat-1.json");
    assert.equal(fs.existsSync(outPath), true);
    assert.equal(fs.statSync(outPath).mode & 0o777, 0o600);
    const onDisk = JSON.parse(fs.readFileSync(outPath, "utf8"));
    assert.equal(onDisk.models.length, 2);

    assert.equal(removeSessionModelsCatalog(tmp, "sess-cat-1"), true);
    assert.equal(fs.existsSync(outPath), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("processSetModelActionFile switches models and enforces strict session scoping, provider validation, and fail-closed unlink", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-set-model-"));
  try {
    const outboxDir = path.join(tmp, "outbox");
    const calls = [];
    const applyModel = async (provider, modelId) => {
      calls.push({ provider, modelId });
      return { ok: true, provider, modelId, name: modelId };
    };

    // Valid switch
    const okFile = path.join(tmp, "act_m1.json");
    fs.writeFileSync(
      okFile,
      JSON.stringify({
        schema: THISCLOUD_SET_MODEL_SCHEMA,
        id: "act_m1",
        sessionId: "sess-1",
        provider: "agy-cli",
        modelId: "gemini-4-carbon",
      }),
    );
    const okRes = await processSetModelActionFile(okFile, outboxDir, "sess-1", applyModel);
    assert.equal(okRes.ok, true);
    assert.deepEqual(calls, [{ provider: "agy-cli", modelId: "gemini-4-carbon" }]);
    assert.equal(fs.existsSync(okFile), false);
    const receiptPath = path.join(outboxDir, "act_m1.json");
    assert.equal(fs.statSync(receiptPath).mode & 0o777, 0o600);
    assert.equal(JSON.parse(fs.readFileSync(receiptPath, "utf8")).result.modelId, "gemini-4-carbon");

    // Missing sessionId must NOT bypass expectedSessionId
    const noSidFile = path.join(tmp, "act_m_nosid.json");
    fs.writeFileSync(
      noSidFile,
      JSON.stringify({ schema: THISCLOUD_SET_MODEL_SCHEMA, id: "act_m_nosid", provider: "agy-cli", modelId: "gemini-4-neon" }),
    );
    const noSidRes = await processSetModelActionFile(noSidFile, outboxDir, "sess-1", applyModel);
    assert.equal(noSidRes.ok, false);
    assert.equal(noSidRes.error, "session_mismatch");
    assert.equal(fs.existsSync(noSidFile), false);

    // Traversal / slash provider must be rejected
    const badProvFile = path.join(tmp, "act_m_badprov.json");
    fs.writeFileSync(
      badProvFile,
      JSON.stringify({ schema: THISCLOUD_SET_MODEL_SCHEMA, id: "act_m_badprov", sessionId: "sess-1", provider: "../etc", modelId: "x" }),
    );
    const badProvRes = await processSetModelActionFile(badProvFile, outboxDir, "sess-1", applyModel);
    assert.equal(badProvRes.ok, false);
    assert.equal(badProvRes.error, "invalid_model");

    // Path traversal actionId must not write outside outboxDir
    const travIdFile = path.join(tmp, "act_m_travid.json");
    fs.writeFileSync(
      travIdFile,
      JSON.stringify({ schema: THISCLOUD_SET_MODEL_SCHEMA, id: "../escape", sessionId: "sess-1", provider: "agy-cli", modelId: "ok" }),
    );
    const travIdRes = await processSetModelActionFile(travIdFile, outboxDir, "sess-1", applyModel);
    assert.equal(travIdRes.ok, true);
    assert.equal(fs.existsSync(path.join(tmp, "escape.json")), false);

    assert.equal(calls.length, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("discoverGentleProfilesService and processClearProfileActionFile clear session profile safely and dispose late responders", async () => {
  let lateDisposed = false;
  let capturedRespond = null;
  const slowPi = {
    events: {
      emit(channel, req) {
        if (channel === "gentle:desktop:profiles-service") capturedRespond = req.respond;
      },
    },
  };
  const timedOut = await discoverGentleProfilesService(slowPi, { cwd: "/mock" }, 15);
  assert.equal(timedOut, null);
  capturedRespond?.({
    schema: "gentle-pi.desktop-profiles-service/v1",
    apply: async () => ({ status: "applied", notes: [] }),
    clear: async () => ({ status: "cleared" }),
    dispose: () => {
      lateDisposed = true;
    },
  });
  assert.equal(lateDisposed, true);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-clear-prof-"));
  try {
    const outboxDir = path.join(tmp, "outbox");
    const okFile = path.join(tmp, "act_clr_1.json");
    fs.writeFileSync(
      okFile,
      JSON.stringify({ schema: THISCLOUD_CLEAR_PROFILE_SCHEMA, id: "act_clr_1", sessionId: "sess-p1" }),
    );
    let cleared = 0;
    const res = await processClearProfileActionFile(okFile, outboxDir, "sess-p1", async () => {
      cleared += 1;
      return { ok: true, status: "cleared" };
    });
    assert.equal(res.ok, true);
    assert.equal(cleared, 1);

    const wrongSid = path.join(tmp, "act_clr_2.json");
    fs.writeFileSync(
      wrongSid,
      JSON.stringify({ schema: THISCLOUD_CLEAR_PROFILE_SCHEMA, id: "act_clr_2", sessionId: "sess-other" }),
    );
    const badRes = await processClearProfileActionFile(wrongSid, outboxDir, "sess-p1", async () => {
      cleared += 1;
      return { ok: true, status: "cleared" };
    });
    assert.equal(badRes.ok, false);
    assert.equal(badRes.error, "session_mismatch");
    assert.equal(cleared, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("processReloadCredentialsActionFile refreshes credentials with strict session scoping and fail-closed unlink", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-reload-cred-"));
  try {
    const outboxDir = path.join(tmp, "outbox");
    let reloaded = 0;
    const okFile = path.join(tmp, "act_rel_1.json");
    fs.writeFileSync(
      okFile,
      JSON.stringify({ schema: THISCLOUD_RELOAD_CREDENTIALS_SCHEMA, id: "act_rel_1", sessionId: "sess-r1" }),
    );
    const okRes = await processReloadCredentialsActionFile(okFile, outboxDir, "sess-r1", async () => {
      reloaded += 1;
      return { ok: true, availableCount: 86 };
    });
    assert.equal(okRes.ok, true);
    assert.equal(reloaded, 1);
    assert.equal(fs.existsSync(okFile), false);
    const receiptPath = path.join(outboxDir, "act_rel_1.json");
    assert.equal(fs.statSync(receiptPath).mode & 0o777, 0o600);
    assert.equal(JSON.parse(fs.readFileSync(receiptPath, "utf8")).result.availableCount, 86);

    const noSidFile = path.join(tmp, "act_rel_nosid.json");
    fs.writeFileSync(
      noSidFile,
      JSON.stringify({ schema: THISCLOUD_RELOAD_CREDENTIALS_SCHEMA, id: "act_rel_nosid" }),
    );
    const noSidRes = await processReloadCredentialsActionFile(noSidFile, outboxDir, "sess-r1", async () => {
      reloaded += 1;
      return { ok: true };
    });
    assert.equal(noSidRes.ok, false);
    assert.equal(noSidRes.error, "session_mismatch");
    assert.equal(reloaded, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("extractExtensionStatusesFromFooterDigest and writeSessionStatusesSnapshot export 0600 statuses and clean up on shutdown", () => {
  const innerKey = JSON.stringify([
    [1, 2, 3],
    0,
    "claude-opus-5-5",
    "claude-bridge",
    1000000,
    "medium",
    false,
    "main",
    "Claude-Plata",
    null,
    null,
    "/repo/work",
    [
      ["claude-account", "\u001b[32m● WORK · user@work.example\u001b[0m"],
      ["engram", "🧠 unknown · ready"],
      ["fff", "FFF indexed"],
      ["gentle-fast", "fast"],
      ["gentle:mode", "Permissions: NORMAL"],
      ["gentle:yolo", "💥 SUPER YOLO ON"],
      ["gentle:jobs", "1 job"],
      ["mcp", "4 MCP namespaces"],
    ],
  ]);
  const rawDigest = JSON.stringify([innerKey, [], "", ""]);
  const extracted = extractExtensionStatusesFromFooterDigest(rawDigest);
  assert.equal(extracted.length, 8);
  assert.deepEqual(extracted[0], ["claude-account", "● WORK · user@work.example"]);
  // Direct header/statusbar digest (footerStatus.key() without outer wrapper array)
  const directExtracted = extractExtensionStatusesFromFooterDigest(innerKey);
  assert.equal(directExtracted.length, 8);
  assert.deepEqual(directExtracted[0], ["claude-account", "● WORK · user@work.example"]);
  assert.deepEqual(extractExtensionStatusesFromFooterDigest("{bad"), []);

  const snap = buildSessionStatusesSnapshot("sess-work-1", extracted);
  assert.equal(snap.schema, THISCLOUD_EXTENSION_STATUSES_SCHEMA);
  assert.equal(snap.sessionId, "sess-work-1");
  assert.deepEqual(
    snap.statuses.map((s) => s.key),
    ["claude-account", "engram", "fff"],
  );
  assert.equal(snap.statuses[0].text, "● WORK · user@work.example");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-statuses-"));
  try {
    assert.equal(writeSessionStatusesSnapshot(tmp, "sess-work-1", extracted), true);
    const outFile = path.join(tmp, "thiscloud-statuses", "sess-work-1.json");
    assert.equal(fs.existsSync(outFile), true);
    assert.equal(fs.statSync(outFile).mode & 0o777, 0o600);
    const persisted = JSON.parse(fs.readFileSync(outFile, "utf8"));
    assert.equal(persisted.statuses.length, 3);

    removeSessionStatusesSnapshot(tmp, "sess-work-1");
    assert.equal(fs.existsSync(outFile), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("exporta todos los comandos de pi.getCommands() sin recorte de 200 y filtra comandos internos", () => {
  const fakeCommands = [];
  for (let i = 0; i < 245; i += 1) {
    fakeCommands.push({
      name: i === 0 ? "/engram" : `skill:tool-${i}`,
      description: `Skill ${i}`,
      source: i === 0 ? "extension" : "skill",
    });
  }
  fakeCommands.push(
    { name: "gentle:desktop", description: "internal", source: "extension" },
    { name: "gentle-ui:event", description: "internal", source: "extension" },
    { name: "gentle:guide", description: "internal", source: "extension" },
    { name: "gentle:panel", description: "internal", source: "extension" },
  );

  const catalog = buildSessionCommandsCatalog("sess-cmd-1", fakeCommands);
  assert.equal(catalog.schema, THISCLOUD_COMMANDS_CATALOG_SCHEMA);
  assert.equal(catalog.sessionId, "sess-cmd-1");
  assert.equal(catalog.commands.length, 245);
  assert.equal(catalog.commands[0].name, "engram");
  assert.equal(catalog.commands.some((c) => c.name === "gentle:desktop"), false);
  assert.equal(catalog.commands.some((c) => c.name === "gentle-ui:event"), false);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-cmds-"));
  try {
    const ok = writeSessionCommandsCatalog(tmp, "sess-cmd-1", { getCommands: () => fakeCommands });
    assert.equal(ok, true);
    const outFile = path.join(tmp, "thiscloud-commands", "sess-cmd-1.json");
    assert.equal(fs.existsSync(outFile), true);
    assert.equal(fs.statSync(outFile).mode & 0o777, 0o600);
    const persisted = JSON.parse(fs.readFileSync(outFile, "utf8"));
    assert.equal(persisted.commands.length, 245);

    removeSessionCommandsCatalog(tmp, "sess-cmd-1");
    assert.equal(fs.existsSync(outFile), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("submitTextViaPiEditor y processSubmitCommandActionFile ejecutan comandos via editor.onSubmit y bloquean si hay dialogo abierto", async () => {
  const submitted = [];
  const plainEditorChild = {
    getText: () => "",
    setText: () => {},
    onSubmit: (txt) => submitted.push(txt),
  };
  const plainContainer = { children: [plainEditorChild] };
  const okRes = submitTextViaPiEditor(plainContainer, "/reload");
  assert.equal(okRes.ok, true);
  assert.deepEqual(submitted, ["/reload"]);

  const dialogContainer = { children: [{ render: () => ["dialog"] }] };
  const blockedRes = submitTextViaPiEditor(dialogContainer, "/reload");
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.code, "editor_not_active");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-submit-cmd-"));
  try {
    const inboxFile = path.join(tmp, "act_cmd_1.json");
    const outboxDir = path.join(tmp, "outbox");
    fs.writeFileSync(
      inboxFile,
      JSON.stringify({
        schema: THISCLOUD_SUBMIT_COMMAND_SCHEMA,
        id: "act_cmd_1",
        sessionId: "sess-abc",
        text: "/compact mantener decisiones",
        createdAt: new Date().toISOString(),
      }),
      { mode: 0o600 },
    );
    const received = [];
    const res = await processSubmitCommandActionFile(inboxFile, outboxDir, "sess-abc", (txt) => {
      received.push(txt);
      return { ok: true, method: "editor_onSubmit" };
    });
    assert.equal(res.ok, true);
    assert.deepEqual(received, ["/compact mantener decisiones"]);
    assert.equal(fs.existsSync(inboxFile), false);
    const receiptPath = path.join(outboxDir, "act_cmd_1.json");
    assert.equal(fs.existsSync(receiptPath), true);
    assert.equal(fs.statSync(receiptPath).mode & 0o777, 0o600);
    assert.equal(JSON.parse(fs.readFileSync(receiptPath, "utf8")).ok, true);

    // Reject session mismatch
    const mismatchFile = path.join(tmp, "act_cmd_2.json");
    fs.writeFileSync(
      mismatchFile,
      JSON.stringify({
        schema: THISCLOUD_SUBMIT_COMMAND_SCHEMA,
        id: "act_cmd_2",
        sessionId: "other-session",
        text: "/reload",
      }),
      { mode: 0o600 },
    );
    const mismatchRes = await processSubmitCommandActionFile(mismatchFile, outboxDir, "sess-abc", () => ({ ok: true }));
    assert.equal(mismatchRes.ok, false);
    assert.equal(mismatchRes.error, "session_mismatch");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("writeSessionPromptHistory exporta historial compacto (0600) sin headers sinteticos y lo limpia al cerrar", () => {
  const entries = [
    { type: "message", message: { role: "user", content: "primer prompt" } },
    { type: "message", message: { role: "assistant", content: "ok" } },
    {
      type: "message",
      message: {
        role: "user",
        content: [
          {
            type: "text",
            text: "> Adjuntos referenciados por ID:\n- [Imagen 1] /tmp/x.png\n\nrevisar layout",
          },
          { type: "image", data: "abc", mimeType: "image/png" },
        ],
      },
    },
    { type: "message", message: { role: "user", content: "<hc>/reload" } },
    { type: "message", message: { role: "user", content: "revisar layout" } },
  ];
  const payload = buildSessionPromptHistory("sess-hist-1", entries);
  assert.equal(payload.schema, THISCLOUD_PROMPT_HISTORY_SCHEMA);
  assert.deepEqual(payload.prompts, ["primer prompt", "revisar layout"]);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-hist-export-"));
  try {
    const fakeCtx = { sessionManager: { getBranch: () => entries } };
    assert.equal(writeSessionPromptHistory(tmp, "sess-hist-1", fakeCtx), true);
    const outFile = path.join(tmp, "thiscloud-history", "sess-hist-1.json");
    assert.equal(fs.existsSync(outFile), true);
    assert.equal(fs.statSync(outFile).mode & 0o777, 0o600);
    const saved = JSON.parse(fs.readFileSync(outFile, "utf8"));
    assert.deepEqual(saved.prompts, ["primer prompt", "revisar layout"]);

    // Preserves composer-only commands (!shell / /slash) already persisted in the file when TUI sync rewrites.
    fs.writeFileSync(
      outFile,
      `${JSON.stringify({
        schema: THISCLOUD_PROMPT_HISTORY_SCHEMA,
        sessionId: "sess-hist-1",
        updatedAt: new Date().toISOString(),
        prompts: ["primer prompt", "!echo hola", "revisar layout", "!echo chao"],
      })}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
    const fakeCtxWithMore = {
      sessionManager: {
        getBranch: () => [
          ...entries,
          { type: "message", message: { role: "user", content: "ultimo prompt tui" } },
        ],
      },
    };
    assert.equal(writeSessionPromptHistory(tmp, "sess-hist-1", fakeCtxWithMore), true);
    const mergedSaved = JSON.parse(fs.readFileSync(outFile, "utf8"));
    assert.deepEqual(mergedSaved.prompts, [
      "primer prompt",
      "!echo hola",
      "revisar layout",
      "!echo chao",
      "ultimo prompt tui",
    ]);

    removeSessionPromptHistory(tmp, "sess-hist-1");
    assert.equal(fs.existsSync(outFile), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("TMH-32: vanilla Pi desktop-feed/v1 fallback writes 0600 snapshot in standalone Pi and stays dormant under Gentle Shell", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-vanilla-feed-"));
  try {
    const fakeCtx = {
      cwd: "/workspace/demo",
      model: { provider: "anthropic", id: "claude-sonnet-4-5", name: "Claude Sonnet" },
      getContextUsage: () => ({ tokens: 12000, contextWindow: 200000, percent: 6 }),
      sessionManager: {
        getSessionId: () => "sess-vanilla-1",
        getCwd: () => "/workspace/demo",
        getSessionFile: () => "/home/tester/.pi/agent/sessions/s1.jsonl",
        getBranch: () => [
          { message: { usage: { cost: { total: 0.042 } } } },
          {
            type: "message",
            message: {
              role: "toolResult",
              toolName: "todo",
              isError: false,
              details: {
                gentleTodo: {
                  tasks: [
                    { id: 1, title: "Setup schema", status: "done" },
                    { id: 2, title: "Wire parser", status: "in_progress", note: "adding tests" },
                    { id: 3, title: "Old plan", status: "dropped" },
                  ],
                  nextId: 4,
                  updatedTurn: 2,
                },
              },
            },
          },
        ],
      },
    };
    const fakePi = { getThinkingLevel: () => "medium" };

    // 1. Under Gentle Shell env (`GENTLE_SHELL_HOME` set), fallback stays 100% dormant
    assert.equal(isGentleDesktopFeedOwnerActive(tmp, "sess-vanilla-1", { GENTLE_SHELL_HOME: "/home/tester/.gentle-shell" }), true);
    const snap = buildVanillaDesktopFeedSnapshot(fakeCtx, fakePi, { agentDir: "/home/tester/.pi/agent", working: true });
    assert.equal(snap.schema, "gentle-shell.desktop-feed/v1");
    assert.equal(snap.source, VANILLA_DESKTOP_FEED_SOURCE);
    assert.equal(snap.project.cwd, "/workspace/demo");
    assert.equal(snap.project.name, "demo");
    assert.equal(snap.cost.total, 0.042);
    assert.equal(snap.context.window, 200000);
    assert.equal(snap.todo.items.length, 3);
    assert.deepEqual(snap.todo.progress, { done: 1, total: 3, open: 1 });
    assert.equal(snap.todo.current, "Wire parser");
    assert.equal(snap.todo.truncated, false);
    assert.equal(writeVanillaDesktopFeedSnapshot(tmp, "sess-vanilla-1", snap, { GENTLE_SHELL_HOME: "/home/tester/.gentle-shell" }), false);

    // 2. In standalone vanilla Pi, fallback writes atomic 0600 snapshot and cleans it up on shutdown
    assert.equal(writeVanillaDesktopFeedSnapshot(tmp, "sess-vanilla-1", snap, {}), true);
    const outPath = path.join(tmp, "sessions", "sess-vanilla-1.json");
    assert.equal(fs.existsSync(outPath), true);
    assert.equal(fs.statSync(outPath).mode & 0o777, 0o600);
    assert.equal(JSON.parse(fs.readFileSync(outPath, "utf8")).model.id, "claude-sonnet-4-5");
    assert.equal(removeVanillaDesktopFeedSnapshot(tmp, "sess-vanilla-1"), true);
    assert.equal(fs.existsSync(outPath), false);

    // 3. Never overwrites or removes a Gentle Shell owned snapshot (without source: thiscloud-vanilla-pi)
    fs.mkdirSync(path.join(tmp, "sessions"), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify({ schema: "gentle-shell.desktop-feed/v1", identity: { sessionId: "sess-vanilla-1" } }));
    assert.equal(isGentleDesktopFeedOwnerActive(tmp, "sess-vanilla-1", {}), true);
    assert.equal(writeVanillaDesktopFeedSnapshot(tmp, "sess-vanilla-1", snap, {}), false);
    assert.equal(removeVanillaDesktopFeedSnapshot(tmp, "sess-vanilla-1"), false);
    assert.equal(fs.existsSync(outPath), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("TMH-41: sandbox herdr-panel-state isolation blocks real-home writes and foreign sandbox overrides", async () => {
  const {
    buildHerdrPanelState,
    isTempSandboxPath,
    resolveHerdrPanelStatePaths,
  } = await import("../../mods/thiscloud-tabs/domain/panel-state.js");
  const {
    isForeignSandboxPanelState,
    parseHerdrPanelState,
  } = await import("../../extensions/thiscloud-herdr-tui-sync.js");

  const tmpBase = os.tmpdir();
  const varTmpBase = path.join(path.sep, "var", "tmp");
  const sandboxHerdrHome = path.join(tmpBase, "herdr-sandbox-99", "herdr-app");
  const sandboxAgentDir = path.join(tmpBase, "herdr-sandbox-99", "agent-tmp");
  const sandboxExclusiveDir = path.join(tmpBase, "sb", "agent-tmp");
  const sandboxSock = path.join(tmpBase, "herdr-sandbox-99", "run", "herdr-core", "default.sock");

  assert.equal(isTempSandboxPath(path.join(tmpBase, "herdr-sandbox-test", "herdr-app")), true);
  assert.equal(isTempSandboxPath(path.join(varTmpBase, "herdr-sandbox", "herdr-app")), true);
  assert.equal(isTempSandboxPath("/var/folders/ab/cdef1234/T/herdr-sandbox-1/herdr-app"), true);
  assert.equal(isTempSandboxPath("/private/var/folders/ab/cdef1234/T/herdr-sandbox-1/herdr-app"), true);
  assert.equal(isTempSandboxPath("C:\\Users\\tester\\AppData\\Local\\Temp\\herdr-sandbox-1\\herdr-app"), true);
  assert.equal(isTempSandboxPath("/home/user/.config/herdr-app"), false);

  const launcherCfg = JSON.stringify({
    provisioned: {
      "/home/user/.gentle-shell/agent": { at: "2026-12-15T16:00:00Z" },
      "/home/user/.gentle-shell-work/agent": { at: "2026-12-15T16:01:00Z" },
    },
  });

  // 1. Exclusive override returns ONLY the declared sandbox roots
  const exclusivePaths = resolveHerdrPanelStatePaths(
    "/home/user",
    JSON.stringify({ exclusive: true, roots: [sandboxExclusiveDir] }),
    launcherCfg,
    "/home/user/.config/herdr-app",
  );
  assert.deepEqual(exclusivePaths, [`${sandboxExclusiveDir}/desktop/herdr-panel-state.json`]);

  // 2. Even WITHOUT gentle-shell-roots.json, a temp appHome NEVER writes into real user home
  const tempWithoutOverride = resolveHerdrPanelStatePaths(
    "/home/user",
    null,
    launcherCfg,
    sandboxHerdrHome,
  );
  assert.deepEqual(tempWithoutOverride, []);

  const tempWithRootsList = resolveHerdrPanelStatePaths(
    "/home/user",
    JSON.stringify([sandboxAgentDir]),
    launcherCfg,
    sandboxHerdrHome,
  );
  assert.deepEqual(tempWithRootsList, [`${sandboxAgentDir}/desktop/herdr-panel-state.json`]);

  // 3. Normal live appHome still writes to all discovered homes
  const livePaths = resolveHerdrPanelStatePaths(
    "/home/user",
    null,
    launcherCfg,
    "/home/user/.config/herdr-app",
  );
  assert.ok(livePaths.includes("/home/user/.gentle-shell/agent/desktop/herdr-panel-state.json"));
  assert.ok(livePaths.includes("/home/user/.gentle-shell-work/agent/desktop/herdr-panel-state.json"));

  // 4. buildHerdrPanelState includes appHome and tui-sync rejects foreign sandbox state on live socket
  const sandboxPayload = buildHerdrPanelState({
    activePanel: "gentle-shell",
    composerActive: false,
    appHome: sandboxHerdrHome,
  });
  const parsedSandbox = parseHerdrPanelState(JSON.stringify(sandboxPayload));
  assert.equal(parsedSandbox.appHome, sandboxHerdrHome);
  assert.equal(
    isForeignSandboxPanelState(parsedSandbox, { HC_TERMINAL_SOCKET: "/run/user/1000/herdr-core/default.sock" }),
    true,
  );
  // Inside the same sandbox socket, sandbox state is accepted normally
  assert.equal(
    isForeignSandboxPanelState(parsedSandbox, { HC_TERMINAL_SOCKET: sandboxSock }),
    false,
  );
  // Live appHome state is accepted on live socket
  const livePayload = buildHerdrPanelState({
    activePanel: "gentle-shell",
    composerActive: true,
    appHome: "/home/user/.config/herdr-app",
  });
  const parsedLive = parseHerdrPanelState(JSON.stringify(livePayload));
  assert.equal(
    isForeignSandboxPanelState(parsedLive, { HC_TERMINAL_SOCKET: "/run/user/1000/herdr-core/default.sock" }),
    false,
  );
});

test("TMH-47 S6-S7: cleanSessionScreen suppresses startup header & loadedResources, clears /new viewport, and arms cross-platform exit clear on /quit", () => {
  // 1. Default cleanSessionScreen is true; explicit false disables it
  assert.equal(isCleanSessionScreenEnabled(null), true);
  assert.equal(isCleanSessionScreenEnabled({}), true);
  assert.equal(isCleanSessionScreenEnabled({ cleanSessionScreen: false }), false);

  const parsedDefault = parseHerdrPanelState(JSON.stringify({ schema: HERDR_PANEL_STATE_SCHEMA, activePanel: "gentle-shell" }));
  assert.equal(parsedDefault.cleanSessionScreen, true);
  const parsedOff = parseHerdrPanelState(JSON.stringify({ schema: HERDR_PANEL_STATE_SCHEMA, activePanel: "gentle-shell", cleanSessionScreen: false }));
  assert.equal(parsedOff.cleanSessionScreen, false);

  // 2. clearTerminalScreen writes cross-platform VT/ConPTY clear+scrollback sequence only for TTY
  const writes = [];
  assert.equal(clearTerminalScreen({ isTTY: false, write: (s) => writes.push(s) }), false);
  assert.deepEqual(writes, []);
  assert.equal(clearTerminalScreen({ isTTY: true, write: (s) => writes.push(s) }), true);
  assert.equal(clearTerminalScreen({ isTTY: true, onExit: true, write: (s) => writes.push(s) }), true);
  assert.deepEqual(writes, [TERMINAL_CLEAR_SEQUENCE, TERMINAL_CLEAR_ON_EXIT_SEQUENCE]);
  assert.equal(TERMINAL_CLEAR_SEQUENCE, "\x1b[2J\x1b[3J\x1b[H");
  assert.equal(TERMINAL_CLEAR_ON_EXIT_SEQUENCE, "\x1b[2J\x1b[3J\x1b[H\x1b[?25h");

  // 3. Controller suppresses headerContainer & loadedResourcesContainer while keeping chatContainer intact
  const headerContainer = { children: [{ render: () => ["GIT: On branch develop", "Tip: run /gentle:guide"] }], render: () => ["GIT: On branch develop", "Tip: run /gentle:guide"] };
  const loadedResourcesContainer = { children: [{ render: () => ["[Context]", "[Skills]", "[Extensions]"] }], render: () => ["[Context]", "[Skills]", "[Extensions]"] };
  const chatContainer = {
    children: [{ render: () => ["User: hola"] }],
    clear() { this.children = []; },
    render() { return this.children.flatMap((c) => c.render()); },
  };
  const documentContainer = {
    children: [headerContainer, loadedResourcesContainer, chatContainer],
    render(w) { return this.children.flatMap((c) => c.render(w)); },
  };
  const anchor = { render: () => [] };
  const pending = { children: [], render: () => [] };
  const status = { children: [], render: () => [] };
  const above = { children: [], render: () => [] };
  const editor = { children: [], render: () => [] };
  const below = { children: [anchor], render: () => [] };
  const footer = { children: [], render: () => [] };
  const renderCalls = [];
  const fakeTui = {
    children: [documentContainer, pending, status, above, editor, below, footer],
    requestRender(force = false) { renderCalls.push(force); },
  };

  const controller = createHerdrSidebarController();
  controller.attach(fakeTui, anchor);

  // Default cleanSessionScreen=true hides banner + loadedResources immediately, leaves chat intact
  assert.deepEqual(headerContainer.render(120), []);
  assert.deepEqual(loadedResourcesContainer.render(120), []);
  assert.deepEqual(chatContainer.render(120), ["User: hola"]);
  assert.deepEqual(documentContainer.render(120), ["User: hola"]);

  // Clearing viewport for /new wipes chatContainer, emits ANSI clear, and forces full TUI repaint
  const clearedWrites = [];
  assert.equal(controller.clearSessionViewport({ isTTY: true, write: (s) => clearedWrites.push(s), clearChat: true }), true);
  assert.deepEqual(chatContainer.children, []);
  assert.deepEqual(clearedWrites, [TERMINAL_CLEAR_SEQUENCE]);
  assert.equal(renderCalls.includes(true), true);

  // Toggling cleanSessionScreen=false restores header & loadedResources live
  controller.setCleanScreen(false);
  assert.deepEqual(headerContainer.render(120), ["GIT: On branch develop", "Tip: run /gentle:guide"]);
  assert.deepEqual(loadedResourcesContainer.render(120), ["[Context]", "[Skills]", "[Extensions]"]);

  // Re-enabling hides again; dispose cleanly unwraps
  controller.setCleanScreen(true);
  assert.deepEqual(headerContainer.render(120), []);
  controller.dispose();
  assert.deepEqual(headerContainer.render(120), ["GIT: On branch develop", "Tip: run /gentle:guide"]);
  assert.deepEqual(loadedResourcesContainer.render(120), ["[Context]", "[Skills]", "[Extensions]"]);

  // 4. Exit screen clear controller clears on /quit exit, and disarms cleanly on /reload
  const exitListeners = new Set();
  const fakeProc = {
    once(ev, fn) { if (ev === "exit") exitListeners.add(fn); },
    off(ev, fn) { if (ev === "exit") exitListeners.delete(fn); },
    emitExit() { for (const fn of [...exitListeners]) { exitListeners.delete(fn); fn(0); } },
  };
  const exitWrites = [];
  let cleanEnabled = true;
  const exitCtrl = createExitScreenClearController({
    proc: fakeProc,
    isEnabled: () => cleanEnabled,
    isTTY: () => true,
    write: (s) => exitWrites.push(s),
  });

  // Simulated /reload: session_shutdown arms, then session_start disarms -> no exit clear
  exitCtrl.arm();
  exitCtrl.disarm();
  fakeProc.emitExit();
  assert.deepEqual(exitWrites, []);

  // Simulated /quit with cleanScreen disabled -> no exit clear
  cleanEnabled = false;
  exitCtrl.arm();
  fakeProc.emitExit();
  assert.deepEqual(exitWrites, []);

  // Simulated /quit with cleanScreen enabled -> clears screen+scrollback+cursor once
  cleanEnabled = true;
  exitCtrl.arm();
  exitCtrl.arm(); // idempotent
  fakeProc.emitExit();
  assert.deepEqual(exitWrites, [TERMINAL_CLEAR_ON_EXIT_SEQUENCE]);

  // 5. buildHerdrPanelState publishes cleanSessionScreen (default true, honors false)
  const defaultPayload = buildHerdrPanelState({ activePanel: "gentle-shell" });
  assert.equal(defaultPayload.cleanSessionScreen, true);
  const offPayload = buildHerdrPanelState({ activePanel: "gentle-shell", cleanSessionScreen: false });
  assert.equal(offPayload.cleanSessionScreen, false);
  assert.equal(CLEAN_SESSION_SCREEN_SHARED_KEY, "thiscloud.session.cleanScreen.v1");
});

test("TMH-47 S12: processComposerSubmitFile forwards deliverAs followUp or steer to sendUserMessage and records it in receipt", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-followup-"));
  try {
    const outboxDir = path.join(tmp, "outbox");
    const calls = [];
    const sendUserMessage = (content, opts) => calls.push({ content, opts });

    const followUpFile = path.join(tmp, "act_fu_1.json");
    fs.writeFileSync(
      followUpFile,
      JSON.stringify({
        schema: THISCLOUD_COMPOSER_SUBMIT_SCHEMA,
        id: "act_fu_1",
        sessionId: "sess-1",
        text: "Cuando termines avisame",
        images: [],
        deliverAs: "followUp",
      }),
    );
    const resFu = processComposerSubmitFile(followUpFile, outboxDir, "sess-1", sendUserMessage);
    assert.equal(resFu.ok, true);
    assert.equal(resFu.result.deliverAs, "followUp");
    assert.deepEqual(calls[0], {
      content: "Cuando termines avisame",
      opts: { deliverAs: "followUp", expandPromptTemplates: true },
    });

    // Invalid or omitted deliverAs falls back safely to steer
    const steerFile = path.join(tmp, "act_st_1.json");
    fs.writeFileSync(
      steerFile,
      JSON.stringify({
        schema: THISCLOUD_COMPOSER_SUBMIT_SCHEMA,
        id: "act_st_1",
        sessionId: "sess-1",
        text: "Frena y revisa",
        images: [],
        deliverAs: "unknownMode",
      }),
    );
    const resSt = processComposerSubmitFile(steerFile, outboxDir, "sess-1", sendUserMessage);
    assert.equal(resSt.ok, true);
    assert.equal(resSt.result.deliverAs, "steer");
    assert.equal(calls[1].opts.deliverAs, "steer");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("TMH-50: isBlockedSuppressedEditorInput blocks paste shortcuts and stray text while preserving terminal controls", () => {
  // Paste shortcuts must always be blocked
  assert.equal(isBlockedSuppressedEditorInput("\x16"), true); // Ctrl+V
  assert.equal(isBlockedSuppressedEditorInput("\x1bv"), true); // Alt+V
  assert.equal(isBlockedSuppressedEditorInput("\x1bV"), true); // Alt+Shift+V
  assert.equal(isBlockedSuppressedEditorInput("\x1b[118;5u"), true); // Kitty Ctrl+V
  assert.equal(isBlockedSuppressedEditorInput("\x1b[118;3u"), true); // Kitty Alt+V
  assert.equal(isBlockedSuppressedEditorInput("\x1b[86;6u"), true); // Kitty Ctrl+Shift+V
  assert.equal(isBlockedSuppressedEditorInput("\x1b[118;6u"), true); // Kitty Ctrl+Shift+v
  assert.equal(isBlockedSuppressedEditorInput("\x1b[2;2~"), true); // Shift+Insert

  // Stray printable text / editing keys / Kitty CSI-u printable / history / yank must be blocked in suppressed TUI editor
  assert.equal(isBlockedSuppressedEditorInput("a"), true);
  assert.equal(isBlockedSuppressedEditorInput("hola"), true);
  assert.equal(isBlockedSuppressedEditorInput(" "), true);
  assert.equal(isBlockedSuppressedEditorInput("\r"), true);
  assert.equal(isBlockedSuppressedEditorInput("\x1b\r"), true); // Alt+Enter
  assert.equal(isBlockedSuppressedEditorInput("\x7f"), true);
  assert.equal(isBlockedSuppressedEditorInput("\x19"), true); // Ctrl+Y (yank)
  assert.equal(isBlockedSuppressedEditorInput("\x07"), true); // Ctrl+G (external editor)
  assert.equal(isBlockedSuppressedEditorInput("\x1b[97u"), true); // Kitty 'a'
  assert.equal(isBlockedSuppressedEditorInput("\x1b[65;2u"), true); // Kitty Shift+'A'
  assert.equal(isBlockedSuppressedEditorInput("\x1b[97:65;2u"), true); // Kitty shifted alternate
  assert.equal(isBlockedSuppressedEditorInput("\x1b[13u"), true); // Kitty Enter
  assert.equal(isBlockedSuppressedEditorInput("\x1b[13;3u"), true); // Kitty Alt+Enter
  assert.equal(isBlockedSuppressedEditorInput("\x1b[127u"), true); // Kitty Backspace
  assert.equal(isBlockedSuppressedEditorInput("\x1b[27;2;13~"), true); // modifyOtherKeys Shift+Enter
  assert.equal(isBlockedSuppressedEditorInput("\x1b[121;5u"), true); // Kitty Ctrl+Y
  assert.equal(isBlockedSuppressedEditorInput("\x1b[103;5u"), true); // Kitty Ctrl+G
  assert.equal(isBlockedSuppressedEditorInput("\x1b[A"), true); // Up arrow (history recall)
  assert.equal(isBlockedSuppressedEditorInput("\x1b[B"), true); // Down arrow (history recall)
  assert.equal(isBlockedSuppressedEditorInput("\x1bOA"), true); // App Up arrow
  assert.equal(isBlockedSuppressedEditorInput("\x1bOB"), true); // App Down arrow

  // Legitimate TUI controls & viewport navigation must remain allowed
  assert.equal(isBlockedSuppressedEditorInput("\x0f"), false); // Ctrl+O (expand tools)
  assert.equal(isBlockedSuppressedEditorInput("\x1b[111;5u"), false); // Kitty Ctrl+O
  assert.equal(isBlockedSuppressedEditorInput("\x14"), false); // Ctrl+T (thinking)
  assert.equal(isBlockedSuppressedEditorInput("\x03"), false); // Ctrl+C (interrupt)
  assert.equal(isBlockedSuppressedEditorInput("\x04"), false); // Ctrl+D
  assert.equal(isBlockedSuppressedEditorInput("\x0c"), false); // Ctrl+L
  assert.equal(isBlockedSuppressedEditorInput("\x1b"), false); // Escape
  assert.equal(isBlockedSuppressedEditorInput("\x1b[27u"), false); // Kitty Escape
  assert.equal(isBlockedSuppressedEditorInput("\x1b[5~"), false); // PageUp
  assert.equal(isBlockedSuppressedEditorInput("\x1b[6~"), false); // PageDown
  assert.equal(isBlockedSuppressedEditorInput("\x1b[1;5F"), false); // Ctrl+End
  assert.equal(isBlockedSuppressedEditorInput("\x1b[<64;10;20M"), false); // Mouse wheel
});

test("TMH-50: suppressed plain TUI editor blocks image paste, bracketed paste, direct insert, and stray typing while keeping dialogs, terminal shortcuts, hc send slash commands, and restore", () => {
  const createFakeGentleEditor = () => {
    const log = {
      pasteImageCalls: 0,
      pastedPayloads: [],
      insertedTexts: [],
      handledInputs: [],
      submitted: [],
    };
    let text = "";
    let piPasteHandler = () => {
      log.pasteImageCalls += 1;
      text += "[Image#1]";
    };

    const editor = {
      isInPaste: false,
      pasteBuffer: "",
      getText: () => text,
      setText: (v) => {
        text = String(v ?? "");
      },
      onSubmit: (v) => {
        log.submitted.push(v);
      },
      insertTextAtCursor(chunk) {
        log.insertedTexts.push(chunk);
        text += chunk;
      },
      handlePaste(payload) {
        log.pastedPayloads.push(payload);
        text += payload;
      },
      handleInput(data) {
        if (data === "\x16") {
          this.onPasteImage?.();
          return;
        }
        if (data.includes("\x1b[200~")) {
          this.isInPaste = true;
          this.pasteBuffer = "";
          data = data.replace("\x1b[200~", "");
        }
        if (this.isInPaste) {
          this.pasteBuffer += data;
          const endIndex = this.pasteBuffer.indexOf("\x1b[201~");
          if (endIndex !== -1) {
            const payload = this.pasteBuffer.slice(0, endIndex);
            if (payload.length > 0) this.handlePaste(payload);
            this.isInPaste = false;
            const remaining = this.pasteBuffer.slice(endIndex + 6);
            this.pasteBuffer = "";
            if (remaining.length > 0) this.handleInput(remaining);
          }
          return;
        }
        log.handledInputs.push(data);
        if (data.length === 1 && data >= " ") text += data;
      },
      log,
    };

    // Mimic Gentle Shell's configurable getter/setter property for onPasteImage
    Object.defineProperty(editor, "onPasteImage", {
      configurable: true,
      enumerable: true,
      get: () => (piPasteHandler ? () => piPasteHandler() : undefined),
      set: (fn) => {
        piPasteHandler = fn;
      },
    });
    return editor;
  };

  const plainEditor = createFakeGentleEditor();
  const editorContainer = {
    children: [plainEditor],
    render() {
      return ["editor-line"];
    },
    handleMouse() {
      return "mouse-handled";
    },
  };
  const anchor = { render: () => [] };
  const below = { children: [anchor], render: () => [] };
  const tui = {
    children: [editorContainer, below],
    requestRender() {},
  };

  const ctrl = createHerdrSidebarController();
  ctrl.attach(tui, anchor);
  ctrl.setSuppressed(true, true);

  // 1. Ctrl+V / Alt+V / direct onPasteImage must NEVER attach [Image#1]
  plainEditor.handleInput("\x16");
  plainEditor.handleInput("\x1bv");
  plainEditor.handleInput("\x1b[118;5u");
  plainEditor.onPasteImage?.();
  assert.equal(plainEditor.log.pasteImageCalls, 0);
  assert.equal(plainEditor.getText(), "");

  // 2. Single-chunk & multi-chunk bracketed paste (image paths and text) must be dropped cleanly
  plainEditor.handleInput("\x1b[200~/tmp/screenshot.png\x1b[201~");
  plainEditor.handleInput("\x1b[200~texto pegado ");
  plainEditor.handleInput("en dos chunks\x1b[201~");
  assert.deepEqual(plainEditor.log.pastedPayloads, []);
  assert.equal(plainEditor.isInPaste, false);
  assert.equal(plainEditor.getText(), "");

  // 3. Direct insertTextAtCursor (e.g., async clipboard callback) and stray typing are blocked
  plainEditor.insertTextAtCursor("[Image#1]");
  plainEditor.handleInput("a");
  plainEditor.handleInput("hola");
  plainEditor.handleInput("\r");
  assert.deepEqual(plainEditor.log.insertedTexts, []);
  assert.equal(plainEditor.getText(), "");

  // 4. Legitimate terminal shortcuts (Ctrl+O, Ctrl+C, Escape, PageUp) still reach the TUI
  plainEditor.handleInput("\x0f");
  plainEditor.handleInput("\x03");
  plainEditor.handleInput("\x1b");
  plainEditor.handleInput("\x1b[5~");
  assert.deepEqual(plainEditor.log.handledInputs, ["\x0f", "\x03", "\x1b", "\x1b[5~"]);

  // 5. Programmatic `hc send` slash command (`\x1b[200~/reload\x1b[201~` + `\r`) submits via onSubmit without polluting draft
  plainEditor.handleInput("\x1b[200~/reload\x1b[201~");
  assert.equal(plainEditor.getText(), "");
  assert.deepEqual(plainEditor.log.submitted, []);
  plainEditor.handleInput("\r");
  assert.deepEqual(plainEditor.log.submitted, ["/reload"]);
  assert.equal(plainEditor.getText(), "");

  // Same for `/new` sent in a single chunk with trailing `\r`
  plainEditor.handleInput("\x1b[200~/new\x1b[201~\r");
  assert.deepEqual(plainEditor.log.submitted, ["/reload", "/new"]);

  // Human pasting arbitrary text followed by Enter must NOT submit
  plainEditor.handleInput("\x1b[200~normal pasted text\x1b[201~");
  plainEditor.handleInput("\r");
  assert.deepEqual(plainEditor.log.submitted, ["/reload", "/new"]);

  // 6. When composer is turned OFF (editorSuppressed=false), pasting and typing work normally again
  ctrl.setSuppressed(true, false);
  plainEditor.handleInput("\x16");
  plainEditor.handleInput("\x1b[200~hello\x1b[201~");
  assert.equal(plainEditor.log.pasteImageCalls, 1);
  assert.deepEqual(plainEditor.log.pastedPayloads, ["hello"]);
  assert.equal(plainEditor.getText(), "[Image#1]hello");

  // 7. Re-enabling suppression hooks a newly swapped editor instance automatically on render()
  const swappedEditor = createFakeGentleEditor();
  editorContainer.children = [swappedEditor];
  ctrl.setSuppressed(true, true);
  editorContainer.render(80);
  swappedEditor.handleInput("\x16");
  swappedEditor.handleInput("\x1b[200~/tmp/another.png\x1b[201~");
  assert.equal(swappedEditor.log.pasteImageCalls, 0);
  assert.equal(swappedEditor.getText(), "");

  // 8. dispose() cleanly restores descriptors and methods on hooked plain editor
  ctrl.dispose();
  swappedEditor.handleInput("\x16");
  assert.equal(swappedEditor.log.pasteImageCalls, 1);
});

test("TMH-56: auto-scroll supervisor respects manual scroll-up, returns to bottom after 5 min idle, and snaps immediately on prompt/command submit", async () => {
  const syncMod = await import("../../extensions/thiscloud-herdr-tui-sync.js");
  assert.equal(syncMod.AUTO_SCROLL_IDLE_RETURN_MS, 5 * 60_000, "idle auto-return must be exactly 5 minutes (300_000 ms)");
  assert.equal(typeof syncMod.createAutoScrollSupervisor, "function", "createAutoScrollSupervisor must be exported");

  let following = true;
  let offset = 120;
  let selectionActive = false;
  let scrollBottomCalls = 0;
  const fakeAltTui = {
    get isFollowingOutput() {
      return following;
    },
    get scrollOffset() {
      return offset;
    },
    hasActiveSelection() {
      return selectionActive;
    },
    scrollToBottom() {
      scrollBottomCalls += 1;
      following = true;
      offset = 120;
    },
    requestRender() {},
  };

  const sup = syncMod.createAutoScrollSupervisor({ idleReturnMs: syncMod.AUTO_SCROLL_IDLE_RETURN_MS });

  // 1. Already at bottom -> stays following, zero redundant calls
  assert.equal(sup.tick(fakeAltTui, 1_000), "following");
  assert.equal(scrollBottomCalls, 0);

  // 2. User scrolls up with mouse wheel -> MUST NOT force down while reading
  following = false;
  offset = 45;
  assert.equal(sup.tick(fakeAltTui, 10_000), "paused");
  assert.equal(sup.tick(fakeAltTui, 10_000 + 299_999), "paused");
  assert.equal(scrollBottomCalls, 0);

  // 3. User moves scroll wheel again -> resets the 5-minute idle timer
  offset = 30;
  assert.equal(sup.tick(fakeAltTui, 10_000 + 299_999), "paused");
  assert.equal(sup.tick(fakeAltTui, 10_000 + 299_999 + 299_999), "paused");
  assert.equal(scrollBottomCalls, 0);

  // 4. Active text selection also postpones auto-return
  selectionActive = true;
  assert.equal(sup.tick(fakeAltTui, 10_000 + 299_999 + 300_000), "paused");
  assert.equal(scrollBottomCalls, 0);
  selectionActive = false;

  // 5. After 5 full minutes with no scroll movement or selection -> auto-returns to bottom!
  assert.equal(sup.tick(fakeAltTui, 10_000 + 299_999 + 300_000 + 300_000), "auto_returned");
  assert.equal(scrollBottomCalls, 1);
  assert.equal(following, true);

  // 6. Sending a prompt/command snaps immediately to bottom even 1s after scrolling up
  following = false;
  offset = 12;
  assert.equal(sup.tick(fakeAltTui, 1_000_000), "paused");
  assert.equal(sup.scrollToBottomNow(fakeAltTui), true);
  assert.equal(scrollBottomCalls, 2);
  assert.equal(following, true);

  // 7. Unsupported TuiMainScreen (no scrollToBottom) fails safe
  assert.equal(sup.tick({ requestRender() {} }, 1_001_000), "unsupported");
  assert.equal(sup.scrollToBottomNow({ requestRender() {} }), false);

  // 8. Controller integration: scrollToBottom() & submitEditorCommand() snap to bottom
  const submitted = [];
  const plainEditor = {
    getText: () => "",
    setText: () => {},
    onSubmit: (cmd) => submitted.push(cmd),
    handleInput() {},
  };
  const editorContainer = { children: [plainEditor], render: () => [] };
  const anchor = { render: () => [] };
  const below = { children: [anchor], render: () => [] };
  const ctrlTui = Object.assign(Object.create(Object.getPrototypeOf(fakeAltTui)), {
    children: [editorContainer, below],
    get isFollowingOutput() { return following; },
    get scrollOffset() { return offset; },
    hasActiveSelection: () => false,
    scrollToBottom() {
      scrollBottomCalls += 1;
      following = true;
      offset = 120;
    },
    requestRender() {},
  });
  const ctrl = createHerdrSidebarController();
  ctrl.attach(ctrlTui, anchor);
  following = false;
  offset = 20;
  const cmdRes = ctrl.submitEditorCommand("/status");
  assert.equal(cmdRes.ok, true);
  assert.deepEqual(submitted, ["/status"]);
  assert.equal(following, true, "submitEditorCommand must snap TUI scroll to bottom");
  assert.equal(scrollBottomCalls, 3);
  ctrl.dispose();

  // 9. Verify extension hooks user message_start + input (never assistant message_start or turn_start)
  //    and main.js calls terminal.scroll({ to: "bottom", terminal }) when composer delivers.
  const extSrc = fs.readFileSync(new URL("../../extensions/thiscloud-herdr-tui-sync.js", import.meta.url), "utf8");
  assert.match(extSrc, /pi\.on\?\.\("message_start"/);
  assert.match(extSrc, /event\?\.message\?\.role === "user"/);
  assert.match(extSrc, /tickAutoScroll/);

  const mainSrc = fs.readFileSync(new URL("../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /run\("terminal\.scroll",\s*\{\s*to:\s*"bottom",\s*terminal\s*\}\)/);
});

test("TMH-78 S3: buildMultimodalUserContent supports inline data, falls back from unreadable path to data, and fails loudly when all requested images fail", () => {
  const fakePng = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
  const b64 = fakePng.toString("base64");

  // 1. Inline data only (no local path — remote session contract)
  const inlineOnly = buildMultimodalUserContent({
    schema: THISCLOUD_COMPOSER_SUBMIT_SCHEMA,
    id: "sub_inline",
    sessionId: "sess-r1",
    text: "que ves en la imagen?",
    images: [{ id: "Imagen 1", name: "portapapeles.png", data: b64, mimeType: "image/png" }],
  });
  assert.equal(inlineOnly.ok, true);
  assert.equal(inlineOnly.imageCount, 1);
  assert.equal(inlineOnly.content[1].data, b64);
  assert.equal(inlineOnly.content[1].mimeType, "image/png");

  // 2. Unreadable local Windows path + inline data -> must fall back to inline data
  const pathFallback = buildMultimodalUserContent({
    schema: THISCLOUD_COMPOSER_SUBMIT_SCHEMA,
    id: "sub_fallback",
    sessionId: "sess-r1",
    text: "que ves en la imagen?",
    images: [{ id: "Imagen 1", path: "C:/Users/nonexistent/clip.png", data: b64, mimeType: "image/png" }],
  });
  assert.equal(pathFallback.ok, true);
  assert.equal(pathFallback.imageCount, 1);
  assert.equal(pathFallback.content[1].data, b64);

  // 3. Non-empty images array where ALL images are unreadable -> MUST fail loudly (never ok: true with imageCount: 0)
  const unreadable = buildMultimodalUserContent({
    schema: THISCLOUD_COMPOSER_SUBMIT_SCHEMA,
    id: "sub_missing",
    sessionId: "sess-r1",
    text: "Adjuntos:\n- [Imagen 1] portapapeles.png\n\nque ves?",
    images: [{ id: "Imagen 1", path: "C:/Users/nonexistent/clip.png", mimeType: "image/png" }],
  });
  assert.equal(unreadable.ok, false);
  assert.equal(unreadable.error, "images_unreadable");

  // 4. processComposerSubmitFile must NOT invoke sendUserMessage when images are unreadable and must write error receipt
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tmh78-unreadable-"));
  try {
    const inboxFile = path.join(tmp, "sub_bad.json");
    const outboxDir = path.join(tmp, "outbox");
    fs.writeFileSync(
      inboxFile,
      JSON.stringify({
        schema: THISCLOUD_COMPOSER_SUBMIT_SCHEMA,
        id: "sub_bad",
        sessionId: "sess-r1",
        text: "que ves?",
        images: [{ id: "Imagen 1", path: "/nonexistent/remote-path.png", mimeType: "image/png" }],
      }),
      "utf8",
    );
    let sent = 0;
    const receipt = processComposerSubmitFile(inboxFile, outboxDir, "sess-r1", () => {
      sent += 1;
    });
    assert.equal(receipt.ok, false);
    assert.equal(receipt.error, "images_unreadable");
    assert.equal(sent, 0, "must never deliver text-only when requested images could not be loaded");
    const saved = JSON.parse(fs.readFileSync(path.join(outboxDir, "sub_bad.json"), "utf8"));
    assert.equal(saved.ok, false);
    assert.equal(saved.error, "images_unreadable");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("TMH-78 S4: sweepStaleComposerDirs preserves empty inbox/outbox dirs of sibling live sessions and removes dead/orphaned ones", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tmh78-sweep-live-"));
  try {
    const sessionsDir = path.join(tmp, "sessions");
    fs.mkdirSync(sessionsDir, { recursive: true });
    fs.writeFileSync(
      path.join(sessionsDir, "sibling-live.json"),
      JSON.stringify({ identity: { sessionId: "sibling-live", pid: process.pid } }),
      "utf8",
    );
    fs.writeFileSync(
      path.join(sessionsDir, "sibling-dead.json"),
      JSON.stringify({ identity: { sessionId: "sibling-dead", pid: 99999999 } }),
      "utf8",
    );

    for (const slug of ["active-sess", "sibling-live", "sibling-dead", "orphan-none"]) {
      fs.mkdirSync(path.join(tmp, "thiscloud-inbox", slug), { recursive: true });
      fs.mkdirSync(path.join(tmp, "thiscloud-outbox", slug), { recursive: true });
    }

    const removed = sweepStaleComposerDirs(tmp, "active-sess");
    assert.equal(removed, 4, "must remove only dead + orphaned empty dirs (2 inbox + 2 outbox)");
    assert.equal(fs.existsSync(path.join(tmp, "thiscloud-inbox", "active-sess")), true);
    assert.equal(fs.existsSync(path.join(tmp, "thiscloud-inbox", "sibling-live")), true, "live sibling inbox must NEVER be deleted");
    assert.equal(fs.existsSync(path.join(tmp, "thiscloud-outbox", "sibling-live")), true, "live sibling outbox must NEVER be deleted");
    assert.equal(fs.existsSync(path.join(tmp, "thiscloud-inbox", "sibling-dead")), false);
    assert.equal(fs.existsSync(path.join(tmp, "thiscloud-inbox", "orphan-none")), false);

    // Self-heal seam in drainComposerInbox
    const extSrc = fs.readFileSync(new URL("../../extensions/thiscloud-herdr-tui-sync.js", import.meta.url), "utf8");
    assert.match(extSrc, /err\?\.code === "ENOENT"/, "drainComposerInbox must detect deleted activeInboxDir and self-heal");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("TMH-79 S4/S5: all 3 extensions derive agentDir from their own extensions/ install folder before falling back to ~/.gentle-shell/agent, and tui-sync refreshes models catalog for CLI bridges", async () => {
  const { pathToFileURL } = await import("node:url");
  const tuiMod = await import("../../extensions/thiscloud-herdr-tui-sync.js");
  const mcpMod = await import("../../extensions/thiscloud-herdr-mcp.js");
  const jobsMod = await import("../../extensions/thiscloud-herdr-jobs.js");

  assert.equal(typeof tuiMod.resolveAgentDir, "function");
  assert.equal(typeof mcpMod.resolveAgentDir, "function");
  assert.equal(typeof jobsMod.resolveDefaultAgentDir, "function");

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "tmh79-ext-homes-"));
  try {
    const gentleAgent = path.join(tmpHome, ".gentle-shell", "agent");
    const piAgent = path.join(tmpHome, ".pi", "agent");
    const piExtDir = path.join(piAgent, "extensions");
    fs.mkdirSync(gentleAgent, { recursive: true });
    fs.mkdirSync(piExtDir, { recursive: true });

    const tuiInstalledUrl = pathToFileURL(path.join(piExtDir, "thiscloud-herdr-tui-sync.js")).href;
    const mcpInstalledUrl = pathToFileURL(path.join(piExtDir, "thiscloud-herdr-mcp.js")).href;
    const jobsInstalledUrl = pathToFileURL(path.join(piExtDir, "thiscloud-herdr-jobs.js")).href;

    // Even when ~/.gentle-shell/agent ALSO exists on disk, an extension loaded from ~/.pi/agent/extensions/ MUST resolve ~/.pi/agent!
    assert.equal(tuiMod.resolveAgentDir({}, fs, tmpHome, tuiInstalledUrl), piAgent);
    assert.equal(mcpMod.resolveAgentDir({}, fs, tmpHome, mcpInstalledUrl), piAgent);
    assert.equal(jobsMod.resolveDefaultAgentDir({}, fs, tmpHome, jobsInstalledUrl), piAgent);

    // Explicit PI_CODING_AGENT_DIR still wins over module URL
    const customAgent = path.join(tmpHome, ".custom", "agent");
    assert.equal(tuiMod.resolveAgentDir({ PI_CODING_AGENT_DIR: customAgent }, fs, tmpHome, tuiInstalledUrl), customAgent);

    // Source repo checkout (extensions/ inside repo with package.json + mods/) must NOT treat repo root as agentDir
    const repoUrl = new URL("../../extensions/thiscloud-herdr-tui-sync.js", import.meta.url).href;
    assert.equal(tuiMod.resolveAgentDir({}, fs, tmpHome, repoUrl), gentleAgent);

    // S5: resources_discover + deferred timer must refresh writeSessionModelsCatalog for async CLI bridges (Codex CLI, etc.)
    const extSrc = fs.readFileSync(new URL("../../extensions/thiscloud-herdr-tui-sync.js", import.meta.url), "utf8");
    const resDiscMatch = extSrc.match(/pi\.on\("resources_discover",[\s\S]*?\}\);/);
    assert.ok(resDiscMatch, "expected resources_discover handler");
    assert.match(resDiscMatch[0], /writeSessionModelsCatalog/, "resources_discover must refresh models catalog for CLI bridges");
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
