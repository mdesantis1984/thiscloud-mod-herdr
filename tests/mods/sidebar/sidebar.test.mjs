import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const SIDEBAR_DIR = path.join(REPO_ROOT, "mods", "thiscloud-sidebar");

function makeRow(id, name, { active = false, tree = false, repo = null, machine = null } = {}) {
  return {
    w: { id, name, active, machine, tabs: [{ id: `tab-${id}` }] },
    i: 0,
    g: repo ? { name: repo, branch: "develop", ahead: 0, behind: 0, repo, linked: tree } : null,
    tree,
  };
}

test("collectActiveSpaceIds extracts active spaces from agents() and falls back to tab membership", async () => {
  const { collectActiveSpaceIds } = await import("../../../mods/thiscloud-sidebar/domain/spaces-filter-model.js");

  const spaces = [
    { id: "sp-1", name: "Thiscloud Center", tabs: [{ id: "tab-a" }, { id: "tab-b" }] },
    { id: "sp-2", name: "HomeLab", tabs: [{ id: "tab-c" }] },
    { id: "sp-3", name: "MiPerfil", tabs: [{ id: "tab-d" }] },
  ];
  const agents = [
    { address: "t1", space: "sp-1", tab: "tab-a", status: "working" },
    { address: "t2", space: "sp-1", tab: "tab-b", status: "idle" },
    { address: "t3", tab: "tab-c", status: "blocked" },
    { address: "t4", space: "", tab: "unknown-tab", status: "idle" },
    null,
  ];

  const activeIds = collectActiveSpaceIds(agents, spaces);
  assert.deepEqual([...activeIds].sort(), ["sp-1", "sp-2"]);
  assert.equal(collectActiveSpaceIds(null, spaces).size, 0);
  assert.equal(collectActiveSpaceIds([], []).size, 0);
});

test("partitionAndSortSpaces always puts active spaces on top in deterministic alphabetical order and separates inactive spaces", async () => {
  const { partitionAndSortSpaces } = await import("../../../mods/thiscloud-sidebar/domain/spaces-filter-model.js");

  const rows = [
    makeRow("sp-z", "Youtube Studio"),
    makeRow("sp-h", "HomeLab"),
    makeRow("sp-a", "CamViewUniversal", { active: true }),
    makeRow("sp-c", "Thiscloud Center"),
    makeRow("sp-m", "MiPerfil"),
    makeRow("sp-l", "luna-reyes-studio"),
  ];
  const activeIds = new Set(["sp-c", "sp-a", "sp-h", "sp-l"]);

  const expanded = partitionAndSortSpaces(rows, activeIds, { hideInactive: false });
  assert.deepEqual(
    expanded.active.map((r) => r.w.name),
    ["CamViewUniversal", "HomeLab", "luna-reyes-studio", "Thiscloud Center"],
  );
  assert.deepEqual(
    expanded.inactive.map((r) => r.w.name),
    ["MiPerfil", "Youtube Studio"],
  );
  assert.deepEqual(
    expanded.visibleInactive.map((r) => r.w.name),
    ["MiPerfil", "Youtube Studio"],
  );
  assert.equal(expanded.activeCount, 4);
  assert.equal(expanded.inactiveCount, 2);

  const minimized = partitionAndSortSpaces(rows, activeIds, { hideInactive: true });
  assert.deepEqual(
    minimized.active.map((r) => r.w.name),
    ["CamViewUniversal", "HomeLab", "luna-reyes-studio", "Thiscloud Center"],
  );
  assert.equal(minimized.inactiveCount, 2);
  assert.deepEqual(minimized.visibleInactive, []);
});

test("partitionAndSortSpaces keeps linked worktrees attached to their parent checkout and promotes the cluster when any member is active", async () => {
  const { partitionAndSortSpaces } = await import("../../../mods/thiscloud-sidebar/domain/spaces-filter-model.js");

  const rows = [
    makeRow("sp-z", "Zeta"),
    makeRow("sp-main", "CamViewUniversal", { repo: "repo-camview" }),
    makeRow("sp-wt-b", "feat-b", { tree: true, repo: "repo-camview" }),
    makeRow("sp-wt-a", "feat-a", { tree: true, repo: "repo-camview" }),
    makeRow("sp-alpha", "Alpha"),
  ];

  // Only a nested worktree has an active agent: parent + sorted worktrees stay together in active group.
  const result = partitionAndSortSpaces(rows, new Set(["sp-wt-b"]), { hideInactive: true });
  assert.deepEqual(
    result.active.map((r) => r.w.id),
    ["sp-main", "sp-wt-a", "sp-wt-b"],
  );
  assert.deepEqual(
    result.inactive.map((r) => r.w.id),
    ["sp-alpha", "sp-z"],
  );
  assert.equal(result.activeCount, 3);
  assert.equal(result.inactiveCount, 2);
  assert.deepEqual(result.visibleInactive, []);
});

test("partitionAndSortSpaces handles zero active spaces and all active spaces cleanly", async () => {
  const { partitionAndSortSpaces } = await import("../../../mods/thiscloud-sidebar/domain/spaces-filter-model.js");

  const rows = [makeRow("sp-2", "Beta"), makeRow("sp-1", "Alpha")];
  const noneActive = partitionAndSortSpaces(rows, new Set(), { hideInactive: true });
  assert.equal(noneActive.activeCount, 0);
  assert.equal(noneActive.inactiveCount, 2);
  assert.deepEqual(noneActive.visibleInactive, []);

  const allActive = partitionAndSortSpaces(rows, new Set(["sp-1", "sp-2"]), { hideInactive: true });
  assert.deepEqual(allActive.active.map((r) => r.w.name), ["Alpha", "Beta"]);
  assert.equal(allActive.inactiveCount, 0);
  assert.deepEqual(allActive.visibleInactive, []);
});

test("hideInactive preference helpers normalize shared and stored values safely", async () => {
  const { readHideInactivePreference, normalizeHideInactiveValue } = await import(
    "../../../mods/thiscloud-sidebar/domain/spaces-filter-model.js"
  );

  assert.equal(normalizeHideInactiveValue(true), true);
  assert.equal(normalizeHideInactiveValue("true"), true);
  assert.equal(normalizeHideInactiveValue(false), false);
  assert.equal(normalizeHideInactiveValue("false"), false);
  assert.equal(normalizeHideInactiveValue("garbage"), false);

  assert.equal(readHideInactivePreference(true, "false"), true);
  assert.equal(readHideInactivePreference(undefined, "true"), true);
  assert.equal(readHideInactivePreference(undefined, "invalid-json"), false);
});

test("thiscloud-sidebar typography scales dynamically via shared prefs and host settings", async () => {
  const { resolveSidebarTypography } = await import("../../../mods/thiscloud-sidebar/ui/typography.js");

  const def = resolveSidebarTypography(null, null);
  assert.equal(def.uiFontSize, 13);
  assert.equal(def.sz(12), 12);

  const scaled = resolveSidebarTypography({ uiFont: "Inter", uiFontSize: 16 }, { ui_font_size: 13 });
  assert.equal(scaled.uiFont, "Inter");
  assert.equal(scaled.uiFontSize, 16);
  assert.ok(scaled.sz(12) > 12);
});

test("layout wires sidebar-top and spaces to thiscloud-sidebar, removes search bar, and satisfies static mod invariants", () => {
  const layout = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "presets", "layouts", "thiscloud-herdr.json"), "utf8"));
  const findNode = (node, id) => {
    if (!node) return null;
    if (node.id === id) return node;
    for (const child of node.children ?? []) {
      const hit = findNode(child, id);
      if (hit) return hit;
    }
    return null;
  };

  const top = findNode(layout, "sidebar-top");
  const spaces = findNode(layout, "spaces");
  const agents = findNode(layout, "agents");
  const foot = findNode(layout, "sidebar-footer");

  assert.equal(top?.content?.mod, "thiscloud-sidebar");
  assert.equal(top?.content?.props?.part, "top");
  assert.equal(spaces?.content?.mod, "thiscloud-sidebar");
  assert.equal(spaces?.content?.props?.part, "spaces");
  assert.equal(agents?.content?.mod, "thiscloud-sidebar");
  assert.equal(agents?.content?.props?.part, "agents");
  assert.equal(foot?.content?.mod, "sheet-side");

  // Mod manifest & icons
  const modJson = JSON.parse(fs.readFileSync(path.join(SIDEBAR_DIR, "mod.json"), "utf8"));
  assert.equal(modJson.place, "none");
  assert.equal(fs.existsSync(path.join(SIDEBAR_DIR, "icons", "eye.svg")), true);
  assert.equal(fs.existsSync(path.join(SIDEBAR_DIR, "icons", "eye-off.svg")), true);
  assert.equal(fs.existsSync(path.join(SIDEBAR_DIR, "icons", "refresh-cw.svg")), true);
  assert.equal(fs.existsSync(path.join(SIDEBAR_DIR, "icons", "copy-content.svg")), true);
  assert.equal(fs.existsSync(path.join(SIDEBAR_DIR, "icons", "stop.svg")), true);

  // Main view removes search bar completely and exposes active/inactive toggle
  const mainSrc = fs.readFileSync(path.join(SIDEBAR_DIR, "main.js"), "utf8");
  assert.doesNotMatch(mainSrc, /Search or run/i);
  assert.doesNotMatch(mainSrc, /sheet-search/);
  assert.doesNotMatch(mainSrc, /app\.palette/);
  assert.match(mainSrc, /thiscloud-toggle-inactive/);
  assert.match(mainSrc, /thiscloud-spaces-search/);
  assert.match(mainSrc, /menu === ["']space["']/);
  assert.match(mainSrc, /checking\(\)/);

  // Spaces renderer never spams space.move to fight active/inactive ordering and opens our space menu
  const spacesSrc = fs.readFileSync(path.join(SIDEBAR_DIR, "ui", "spaces.js"), "utf8");
  assert.doesNotMatch(spacesSrc, /run\(\s*["']space\.move["']/);
  assert.match(spacesSrc, /thiscloud-inactive-toggle/);
  assert.match(spacesSrc, /mod:\s*["']thiscloud-sidebar["']/);

  // Agents renderer wires right-click context menu on thiscloud-sidebar
  const agentsSrc = fs.readFileSync(path.join(SIDEBAR_DIR, "ui", "agents.js"), "utf8");
  assert.match(agentsSrc, /on_mouse_down\(\s*["']right["']/);
  assert.match(agentsSrc, /menu:\s*["']agent["']/);

  // Agent & Space context menus support keyboard nav and actions
  const menuSrc = fs.readFileSync(path.join(SIDEBAR_DIR, "ui", "agent-menu.js"), "utf8");
  assert.match(menuSrc, /thiscloud-agent-menu/);
  assert.match(menuSrc, /on_key_down/);

  const spaceMenuSrc = fs.readFileSync(path.join(SIDEBAR_DIR, "ui", "space-menu.js"), "utf8");
  assert.match(spaceMenuSrc, /thiscloud-space-menu/);
  assert.match(spaceMenuSrc, /on_key_down/);

  // Static invariants across every JS file in thiscloud-sidebar (root + domain/ + ui/)
  const jsFiles = [
    ...fs.readdirSync(SIDEBAR_DIR).filter((f) => f.endsWith(".js")),
    ...fs.readdirSync(path.join(SIDEBAR_DIR, "domain")).filter((f) => f.endsWith(".js")).map((f) => path.join("domain", f)),
    ...fs.readdirSync(path.join(SIDEBAR_DIR, "ui")).filter((f) => f.endsWith(".js")).map((f) => path.join("ui", f)),
  ];
  for (const name of jsFiles) {
    const src = fs.readFileSync(path.join(SIDEBAR_DIR, name), "utf8");
    assert.doesNotMatch(src, /\.text_size\(\s*\d+(?:\.\d+)?\s*\)/, `${name} must use sz(...) for text_size`);
    assert.doesNotMatch(src, /["']transparent["']/, `${name} must not use GPUI-invalid "transparent" color`);
  }
});

test("compareSpaceRows sorts case-insensitively without relying on ICU localeCompare sensitivity", async () => {
  const { compareSpaceRows } = await import("../../../mods/thiscloud-sidebar/domain/spaces-filter-model.js");
  // Uppercase 'T' must NEVER sort before lowercase 'l' (QuickJS C-locale regression)
  const list = [
    makeRow("sp-t", "Thiscloud Center"),
    makeRow("sp-l", "luna-reyes-studio"),
    makeRow("sp-h", "HomeLab"),
    makeRow("sp-c", "CamViewUniversal"),
  ];
  list.sort(compareSpaceRows);
  assert.deepEqual(
    list.map((r) => r.w.name),
    ["CamViewUniversal", "HomeLab", "luna-reyes-studio", "Thiscloud Center"],
  );
  // Natural numeric sort also holds
  const numbered = [makeRow("2", "app-10"), makeRow("1", "app-2"), makeRow("3", "App-1")];
  numbered.sort(compareSpaceRows);
  assert.deepEqual(numbered.map((r) => r.w.name), ["App-1", "app-2", "app-10"]);
});

test("resolveAgentCapabilities and buildAgentMenuItems adapt options to agent kind, status, pin state, and pane count", async () => {
  const { resolveAgentCapabilities, buildAgentMenuItems } = await import(
    "../../../mods/thiscloud-sidebar/domain/agent-menu-model.js"
  );

  // Idle Gentle Shell agent in single-pane tab
  const gsIdle = resolveAgentCapabilities({
    address: "t2b",
    app: "gentle-shell",
    programKey: "gentle-shell",
    status: "idle",
    pane: "p1",
    tab: "tab-1",
    space: "sp-1",
    pinned: false,
    tabPanes: 1,
  });
  assert.equal(gsIdle.canNewSession, true);
  assert.equal(gsIdle.newSessionCommand, "/new");
  assert.equal(gsIdle.canDuplicate, true);
  assert.equal(gsIdle.canInterrupt, false);
  assert.deepEqual(gsIdle.closeStrategy, { command: "tab.close", args: { id: "tab-1" } });

  const idleItems = buildAgentMenuItems({
    address: "t2b",
    app: "gentle-shell",
    programKey: "gentle-shell",
    status: "idle",
    pane: "p1",
    tab: "tab-1",
    space: "sp-1",
    pinned: false,
    tabPanes: 1,
  });
  assert.deepEqual(
    idleItems.map((i) => i.id),
    ["new-session", "duplicate", "toggle-pin", "rename-tab", "close"],
  );
  assert.equal(idleItems[0].hint, "/new");
  assert.equal(idleItems[2].label, "Fijar arriba");

  // Working Claude Code agent in split multi-pane tab, already pinned
  const claudeWorking = resolveAgentCapabilities({
    address: "t9",
    app: "claude-code",
    programKey: "claude",
    status: "working",
    pane: "p9",
    tab: "tab-9",
    space: "sp-9",
    pinned: true,
    tabPanes: 2,
  });
  assert.equal(claudeWorking.newSessionCommand, "/clear");
  assert.equal(claudeWorking.canInterrupt, true);
  assert.deepEqual(claudeWorking.closeStrategy, { command: "pane.close", args: { pane: "p9" } });

  const workingItems = buildAgentMenuItems({
    address: "t9",
    app: "claude-code",
    programKey: "claude",
    status: "working",
    pane: "p9",
    tab: "tab-9",
    space: "sp-9",
    pinned: true,
    tabPanes: 2,
  });
  assert.deepEqual(
    workingItems.map((i) => i.id),
    ["new-session", "duplicate", "interrupt", "toggle-pin", "rename-tab", "close"],
  );
  assert.equal(workingItems[0].hint, "/clear");
  assert.equal(workingItems[3].label, "Desfijar");

  // Detached sub-agent without pane/tab falls back to terminal.kill
  const subAgent = resolveAgentCapabilities({
    address: "t42",
    app: "pi",
    status: "working",
    pane: null,
    tab: null,
    space: null,
  });
  assert.deepEqual(subAgent.closeStrategy, { command: "terminal.kill", args: { terminal: "t42" } });
});

test("resolveDuplicateLaunchSpec preserves exact multi-home, strips session flags, and resolves cwd cleanly", async () => {
  const { resolveDuplicateLaunchSpec, parseAgentProcessEnv } = await import(
    "../../../mods/thiscloud-sidebar/domain/agent-menu-model.js"
  );

  // Parse NUL- or newline-delimited /proc environ
  const parsed = parseAgentProcessEnv(
    "PATH=/usr/bin\0PI_CODING_AGENT_DIR=/home/dev/.gentle-shell-work/agent\0GENTLE_PI_CONFIG_HOME=/home/dev/.gentle-ai-work\0",
  );
  assert.deepEqual(parsed, {
    agentDir: "/home/dev/.gentle-shell-work/agent",
    gentleConfigHome: "/home/dev/.gentle-ai-work",
  });

  // 1. Exact match in discoveredHomes uses its configured launch wrapper
  const fromCatalog = resolveDuplicateLaunchSpec({
    agent: { space: "sp-1", app: "gentle-shell", programKey: "gentle-shell" },
    terminalInfo: {
      argv: ["/bin/bash"],
      cwd: "/workspace/repo-a",
      foreground: {
        argv: ["node", "/usr/local/bin/gentle-shell", "--session", "01a2874b"],
        cwd: "/workspace/repo-a/sub",
        pid: 5688,
      },
    },
    processEnv: { agentDir: "/home/dev/.gentle-shell-work/agent", gentleConfigHome: "/home/dev/.gentle-ai-work" },
    discoveredHomes: [
      {
        runtime: "gentle-shell",
        path: "/home/dev/.gentle-shell-work/agent",
        run: ["bash", "-ic", "gs-work"],
      },
    ],
    paneCwd: "/workspace/repo-a",
    spaceFolder: "/workspace/repo-a",
  });
  assert.deepEqual(fromCatalog, {
    space: "sp-1",
    folder: "/workspace/repo-a/sub",
    argv: ["bash", "-ic", "gs-work"],
  });

  // 2. Without discoveredHomes cache, preserves multi-home via env + --home=
  const fromEnvOnly = resolveDuplicateLaunchSpec({
    agent: { space: "sp-1", app: "gentle-shell", programKey: "gentle-shell" },
    terminalInfo: {
      argv: ["/bin/bash"],
      foreground: {
        argv: ["node", "/home/dev/.local/bin/gentle-shell", "--session", "abc"],
        cwd: "/workspace/repo-b",
      },
    },
    processEnv: { agentDir: "/home/dev/.gentle-shell-work/agent", gentleConfigHome: "/home/dev/.gentle-ai-work" },
    discoveredHomes: [],
    paneCwd: "/workspace/repo-b",
    spaceFolder: "/workspace/repo-b",
  });
  assert.deepEqual(fromEnvOnly, {
    space: "sp-1",
    folder: "/workspace/repo-b",
    argv: [
      "env",
      "-u",
      "PI_CODING_AGENT_DIR",
      "GENTLE_PI_CONFIG_HOME=/home/dev/.gentle-ai-work",
      "gentle-shell",
      "--home=/home/dev/.gentle-shell-work/agent",
    ],
  });

  // 3. Direct wrapper launch in terminal.argv is preserved directly
  const fromDirectWrapper = resolveDuplicateLaunchSpec({
    agent: { space: "sp-2", app: "gentle-shell", programKey: "gentle-shell" },
    terminalInfo: { argv: ["bash", "-ic", "gs-personal"], cwd: "/workspace/app" },
    paneCwd: "/workspace/app",
    spaceFolder: "/workspace/app",
  });
  assert.deepEqual(fromDirectWrapper, {
    space: "sp-2",
    folder: "/workspace/app",
    argv: ["bash", "-ic", "gs-personal"],
  });

  // 4. Vanilla Pi with custom PI_CODING_AGENT_DIR
  const fromVanillaPi = resolveDuplicateLaunchSpec({
    agent: { space: "sp-3", app: "pi", programKey: "pi" },
    terminalInfo: { argv: ["/bin/bash"], cwd: "/workspace/pi-app" },
    processEnv: { agentDir: "/home/dev/.pi/agent", gentleConfigHome: null },
    discoveredHomes: [],
  });
  assert.deepEqual(fromVanillaPi, {
    space: "sp-3",
    folder: "/workspace/pi-app",
    argv: ["env", "PI_CODING_AGENT_DIR=/home/dev/.pi/agent", "pi"],
  });

  // 5. Third-party agent (Claude Code) strips --resume/--continue and falls back to knownAgents
  const fromClaude = resolveDuplicateLaunchSpec({
    agent: { space: "sp-4", app: "claude-code", programKey: "claude" },
    terminalInfo: {
      argv: ["claude", "--resume", "sess-999", "--model", "opus"],
      cwd: "/workspace/claude-app",
    },
    knownAgentsList: [{ key: "claude", run: ["claude"], installed: true }],
  });
  assert.deepEqual(fromClaude, {
    space: "sp-4",
    folder: "/workspace/claude-app",
    argv: ["claude", "--model", "opus"],
  });
});

test("partitionAndSortSpaces filters active and inactive spaces by search query even when hideInactive is true", async () => {
  const { partitionAndSortSpaces } = await import("../../../mods/thiscloud-sidebar/domain/spaces-filter-model.js");

  const rows = [
    makeRow("sp-1", "Thiscloud Center", { repo: "Thiscloud Center" }),
    makeRow("sp-2", "HomeLab", { repo: "HomeLab" }),
    makeRow("sp-3", "MiPerfil", { repo: "MiPerfil" }),
    makeRow("sp-4", "Thiscloud Commerce", { repo: "Thiscloud Commerce" }),
    makeRow("sp-5", "PlayVideoFree"),
  ];
  const activeIds = new Set(["sp-1", "sp-2"]);

  // Searching "thiscloud" while hideInactive=true surfaces BOTH active and inactive matches
  const res = partitionAndSortSpaces(rows, activeIds, { hideInactive: true, query: "thiscloud" });
  assert.equal(res.isSearching, true);
  assert.deepEqual(res.active.map((r) => r.w.name), ["Thiscloud Center"]);
  assert.deepEqual(res.inactive.map((r) => r.w.name), ["Thiscloud Commerce"]);
  assert.deepEqual(res.visibleInactive.map((r) => r.w.name), ["Thiscloud Commerce"]);

  // Searching an inactive-only space "miperfil" while hideInactive=true shows it immediately
  const inactiveHit = partitionAndSortSpaces(rows, activeIds, { hideInactive: true, query: "MIPE" });
  assert.equal(inactiveHit.isSearching, true);
  assert.equal(inactiveHit.activeCount, 0);
  assert.deepEqual(inactiveHit.visibleInactive.map((r) => r.w.name), ["MiPerfil"]);

  // Searching a nonexistent name returns 0 results cleanly
  const miss = partitionAndSortSpaces(rows, activeIds, { hideInactive: true, query: "zzzz-nope" });
  assert.equal(miss.isSearching, true);
  assert.equal(miss.activeCount, 0);
  assert.equal(miss.inactiveCount, 0);
  assert.deepEqual(miss.visibleInactive, []);
});

test("space-menu-model builds context-aware menu items for inactive and active spaces with multi-home launch options", async () => {
  const {
    buildSpaceLaunchOptions,
    resolveDefaultSpaceLaunch,
    buildSpaceMenuItems,
    discoverQuickHomesFromConfig,
  } = await import("../../../mods/thiscloud-sidebar/domain/space-menu-model.js");

  const homes = [
    { key: "gentle-shell:/home/u/.gentle-shell/agent", name: "Gentle Shell (personal)", runtime: "gentle-shell", run: ["bash", "-ic", "gs-personal"] },
    { key: "gentle-shell:/home/u/.gentle-shell-work/agent", name: "Gentle Shell (work)", runtime: "gentle-shell", run: ["bash", "-ic", "gs-work"] },
  ];
  const knownAgents = [
    { key: "pi", name: "Pi", run: ["pi"], installed: true },
    { key: "claude", name: "Claude Code", run: ["claude"], installed: true },
    { key: "cursor", name: "Cursor", run: ["cursor-agent"], installed: false },
  ];

  const options = buildSpaceLaunchOptions({ homes, knownAgentsList: knownAgents });
  assert.deepEqual(
    options.map((o) => o.name),
    ["Gentle Shell (personal)", "Gentle Shell (work)", "Pi", "Claude Code"],
  );
  const def = resolveDefaultSpaceLaunch(options);
  assert.equal(def.name, "Gentle Shell (personal)");
  assert.deepEqual(def.run, ["bash", "-ic", "gs-personal"]);

  // Inactive space menu: 1-click Nueva sesión + Elegir agente + Nueva terminal + Space actions
  const inactiveItems = buildSpaceMenuItems({
    space: { id: "sp-3", name: "MiPerfil" },
    activeAgent: null,
    git: "main",
    launchOptions: options,
  });
  assert.deepEqual(
    inactiveItems.map((i) => i.id),
    ["new-session", "pick-agent", "new-terminal", "rename", "worktree-new", "worktree-open", "color", "close"],
  );
  assert.equal(inactiveItems[0].hint, "Gentle Shell (personal)");

  // Active space menu: same core actions as Agents (/new + Duplicar) + Elegir agente + Space actions
  const activeItems = buildSpaceMenuItems({
    space: { id: "sp-1", name: "Thiscloud Center" },
    activeAgent: { address: "t2b", app: "gentle-shell", status: "idle", pane: "p1", tab: "tb1", space: "sp-1" },
    git: "linked",
    launchOptions: options,
  });
  assert.deepEqual(
    activeItems.map((i) => i.id),
    [
      "new-session-here",
      "duplicate-agent",
      "pick-agent",
      "new-terminal",
      "rename",
      "worktree-new",
      "worktree-open",
      "worktree-remove",
      "color",
      "close",
    ],
  );
  assert.equal(activeItems[0].hint, "/new");

  // Fallback quick discovery from ~/.gentle-shell/config.json when cache is empty
  const quickHomes = discoverQuickHomesFromConfig({
    homeDir: "/home/dev",
    launcherConfigRaw: JSON.stringify({
      home: "isolated",
      provisioned: {
        "/home/dev/.gentle-shell/agent": { at: "2026-12-09T02:00:00Z" },
        "/home/dev/.gentle-shell-work/agent": { at: "2026-12-09T04:00:00Z" },
      },
    }),
  });
  assert.equal(quickHomes.length, 2);
  assert.equal(quickHomes[0].name, "Gentle Shell (personal)");
  assert.equal(quickHomes[1].name, "Gentle Shell (work)");
  assert.deepEqual(quickHomes[1].run, [
    "env",
    "-u",
    "PI_CODING_AGENT_DIR",
    "gentle-shell",
    "--home=/home/dev/.gentle-shell-work/agent",
  ]);
});

test("thiscloud-sidebar shares the exact NEW_MENU_HOMES_SHARED_KEY published by thiscloud-tabs", async () => {
  const tabsModel = await import("../../../mods/thiscloud-tabs/domain/new-menu-model.js");
  const sidebarModel = await import("../../../mods/thiscloud-sidebar/domain/space-menu-model.js");

  assert.equal(sidebarModel.NEW_MENU_HOMES_SHARED_KEY, tabsModel.NEW_MENU_HOMES_SHARED_KEY);
  assert.equal(sidebarModel.NEW_MENU_HOMES_SHARED_KEY, "thiscloud.new-menu.homes.v1");

  for (const filename of ["domain/space-menu-model.js", "ui/space-menu.js", "ui/agents.js"]) {
    const src = fs.readFileSync(path.join(SIDEBAR_DIR, filename), "utf8");
    assert.doesNotMatch(src, /thiscloud\.newMenu\.homes\.v1/, `${filename} must not use camelCase shared key`);
  }
  const spaceMenuSrc = fs.readFileSync(path.join(SIDEBAR_DIR, "ui/space-menu.js"), "utf8");
  const agentsSrc = fs.readFileSync(path.join(SIDEBAR_DIR, "ui/agents.js"), "utf8");
  assert.match(spaceMenuSrc, /NEW_MENU_HOMES_SHARED_KEY[\s\S]*from\s+["']\.\.\/domain\/space-menu-model\.js["']/);
  assert.match(agentsSrc, /NEW_MENU_HOMES_SHARED_KEY[\s\S]*from\s+["']\.\.\/domain\/space-menu-model\.js["']/);
});
