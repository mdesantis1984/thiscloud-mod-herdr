import fs from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

import {
  GENTLE_SHELL_ICON,
  PI_ICON,
  expandHomePath,
  compactHomePath,
  collectCandidateHomePaths,
  buildWrapperCandidates,
  buildWrapperProbeCommand,
  parseWrapperProbeOutput,
  buildAgentHomesCatalog,
  mergeNewMenuAgents,
  upsertCustomHomeInRootsJson,
  removeCustomHomeFromRootsJson,
} from "../../../mods/thiscloud-tabs/domain/new-menu-model.js";

test("TMH-47 S1: expandHomePath & compactHomePath normalize safely and reject traversal/control chars", () => {
  assert.equal(expandHomePath("~/.gentle-shell-work/agent/", "/home/alice"), "/home/alice/.gentle-shell-work/agent");
  assert.equal(expandHomePath("/opt/agents/acme/agent", "/home/alice"), "/opt/agents/acme/agent");
  assert.equal(expandHomePath("relative/path", "/home/alice"), null);
  assert.equal(expandHomePath("~/../etc/passwd", "/home/alice"), null);
  assert.equal(expandHomePath("/home/alice/bad\npath", "/home/alice"), null);

  assert.equal(compactHomePath("/home/alice/.gentle-shell/agent", "/home/alice"), "~/.gentle-shell");
  assert.equal(compactHomePath("/home/alice/.gentle-shell-work/agent", "/home/alice"), "~/.gentle-shell-work");
  assert.equal(compactHomePath("/opt/custom/agent", "/home/alice"), "/opt/custom");
});

test("TMH-47 S1-S2: discovers multi-home Gentle Shell & extra Pi homes generically, skips deleted dirs, and resolves wrappers or direct --home", () => {
  const launcherConfigRaw = JSON.stringify({
    provisioned: {
      "/home/alice/.gentle-shell/agent": { gentleAi: "5.3.1", gentlePi: "5.4.0", at: "2026-12-17T13:49:09Z" },
      "/home/alice/.gentle-shell-work/agent": { gentleAi: "5.3.1", gentlePi: "5.4.0", at: "2026-12-17T13:49:14Z" },
      "/home/alice/.gentle-shell/profiles/deleted-old": { gentleAi: "4.4.0", gentlePi: "4.7.0", at: "2026-11-10T21:24:24Z" },
    },
  });

  const candidates = collectCandidateHomePaths({
    homeDir: "/home/alice",
    launcherConfigRaw,
    rootsOverrideRaw: null,
    homeDirEntries: [".gentle-shell", ".gentle-shell-work", ".gentle-shell-acme", ".pi", ".pi-lab", ".bashrc"],
  });
  assert.equal(candidates.some((c) => c.path === "/home/alice/.gentle-shell/agent"), true);
  assert.equal(candidates.some((c) => c.path === "/home/alice/.gentle-shell-work/agent"), true);
  assert.equal(candidates.some((c) => c.path === "/home/alice/.gentle-shell-acme/agent"), true);
  assert.equal(candidates.some((c) => c.path === "/home/alice/.pi-lab/agent"), true);

  // Wrapper candidates are purely derived from path slugs
  assert.deepEqual(buildWrapperCandidates({ path: "/home/alice/.gentle-shell/agent", runtime: "gentle-shell", slug: "default" }), [
    "gs-personal",
    "gs-default",
  ]);
  assert.deepEqual(buildWrapperCandidates({ path: "/home/alice/.gentle-shell-work/agent", runtime: "gentle-shell", slug: "work" }), [
    "gs-work",
  ]);
  assert.deepEqual(buildWrapperCandidates({ path: "/home/alice/.pi-lab/agent", runtime: "pi", slug: "lab" }), [
    "pi-lab",
  ]);

  const existingDirs = new Set([
    "/home/alice/.gentle-shell/agent",
    "/home/alice/.gentle-shell-work/agent",
    "/home/alice/.gentle-shell-acme/agent",
    "/home/alice/.pi/agent",
    "/home/alice/.pi-lab/agent",
  ]);
  const existingGentleAiDirs = new Set([
    "/home/alice/.gentle-shell/gentle-ai",
    "/home/alice/.gentle-shell-work/gentle-ai",
  ]);

  // Case A: User has gs-personal & gs-work wrappers, while acme & pi-lab have no wrappers
  const catalogWithWrappers = buildAgentHomesCatalog({
    homeDir: "/home/alice",
    launcherConfigRaw,
    rootsOverrideRaw: null,
    homeDirEntries: [".gentle-shell", ".gentle-shell-work", ".gentle-shell-acme", ".pi", ".pi-lab"],
    existingDirs,
    existingGentleAiDirs,
    installedBinaries: { gentleShell: true, pi: true },
    shellWrappers: new Map([
      ["gs-personal", "function"],
      ["gs-work", "function"],
    ]),
    shellBin: "/bin/bash",
  });

  // Deleted profile is omitted; vanilla ~/.pi/agent is not duplicated
  assert.equal(catalogWithWrappers.some((e) => e.path.includes("deleted-old")), false);
  assert.equal(catalogWithWrappers.some((e) => e.path === "/home/alice/.pi/agent"), false);

  const personal = catalogWithWrappers.find((e) => e.path === "/home/alice/.gentle-shell/agent");
  const work = catalogWithWrappers.find((e) => e.path === "/home/alice/.gentle-shell-work/agent");
  const acme = catalogWithWrappers.find((e) => e.path === "/home/alice/.gentle-shell-acme/agent");
  const piLab = catalogWithWrappers.find((e) => e.path === "/home/alice/.pi-lab/agent");

  assert.equal(personal.name, "Gentle Shell · Personal");
  assert.equal(personal.icon, GENTLE_SHELL_ICON);
  assert.deepEqual(personal.run, ["/bin/bash", "-ic", "gs-personal"]);

  assert.equal(work.name, "Gentle Shell · Work");
  assert.deepEqual(work.run, ["/bin/bash", "-ic", "gs-work"]);

  assert.equal(acme.name, "Gentle Shell · Acme");
  assert.deepEqual(acme.run, ["env", "-u", "PI_CODING_AGENT_DIR", "gentle-shell", "--home=/home/alice/.gentle-shell-acme/agent"]);
  assert.equal(
    acme.run.some((tok) => /(?:^|\/)agent$/.test(tok) && !tok.startsWith("-") && !tok.includes("=")),
    false,
    "direct argv must not expose a bare .../agent token that Herdr matches as Cursor",
  );

  assert.equal(piLab.name, "Pi · Lab");
  assert.equal(piLab.icon, PI_ICON);
  assert.deepEqual(piLab.run, ["env", "PI_CODING_AGENT_DIR=/home/alice/.pi-lab/agent", "pi"]);

  // Case B: Generic user with NO shell wrappers gets Default + Work with direct gentle-shell --home + GENTLE_PI_CONFIG_HOME
  const catalogGeneric = buildAgentHomesCatalog({
    homeDir: "/home/alice",
    launcherConfigRaw,
    rootsOverrideRaw: null,
    homeDirEntries: [".gentle-shell", ".gentle-shell-work"],
    existingDirs: new Set(["/home/alice/.gentle-shell/agent", "/home/alice/.gentle-shell-work/agent"]),
    existingGentleAiDirs,
    installedBinaries: { gentleShell: true, pi: false },
    shellWrappers: new Map(),
    shellBin: "/bin/zsh",
  });
  const defHome = catalogGeneric.find((e) => e.path === "/home/alice/.gentle-shell/agent");
  const workDirect = catalogGeneric.find((e) => e.path === "/home/alice/.gentle-shell-work/agent");
  assert.equal(defHome.name, "Gentle Shell · Default");
  assert.deepEqual(defHome.run, [
    "env",
    "-u",
    "PI_CODING_AGENT_DIR",
    "GENTLE_PI_CONFIG_HOME=/home/alice/.gentle-shell/gentle-ai",
    "gentle-shell",
    "--isolated",
  ]);
  assert.equal(workDirect.name, "Gentle Shell · Work");
  assert.deepEqual(workDirect.run, [
    "env",
    "-u",
    "PI_CODING_AGENT_DIR",
    "GENTLE_PI_CONFIG_HOME=/home/alice/.gentle-shell-work/gentle-ai",
    "gentle-shell",
    "--home=/home/alice/.gentle-shell-work/agent",
  ]);

  // Case C: Single Gentle Shell home displays simply "Gentle Shell"
  const singleHome = buildAgentHomesCatalog({
    homeDir: "/home/bob",
    launcherConfigRaw: null,
    rootsOverrideRaw: null,
    homeDirEntries: [".gentle-shell"],
    existingDirs: new Set(["/home/bob/.gentle-shell/agent"]),
    existingGentleAiDirs: new Set(),
    installedBinaries: { gentleShell: true, pi: true },
    shellWrappers: new Map(),
    shellBin: "bash",
  });
  assert.equal(singleHome.length, 1);
  assert.equal(singleHome[0].name, "Gentle Shell");
  assert.deepEqual(singleHome[0].run, ["env", "-u", "PI_CODING_AGENT_DIR", "gentle-shell", "--isolated"]);
});

test("TMH-47 S1-S3: mergeNewMenuAgents orders Gentle Shell multi-homes first and preserves knownAgents", () => {
  const discovered = [
    { key: "gs:personal", name: "Gentle Shell · Personal", icon: GENTLE_SHELL_ICON, tint: false, run: ["bash", "-ic", "gs-personal"], installed: true, homePath: "/h/.gentle-shell/agent", hintPath: "~/.gentle-shell" },
    { key: "gs:work", name: "Gentle Shell · Work", icon: GENTLE_SHELL_ICON, tint: false, run: ["bash", "-ic", "gs-work"], installed: true, homePath: "/h/.gentle-shell-work/agent", hintPath: "~/.gentle-shell-work" },
  ];
  const known = [
    { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: false, run: ["claude"], installed: true },
    { key: "pi", name: "Pi", icon: "icons/pi.svg", tint: true, run: ["pi"], installed: true },
    { key: "cursor", name: "Cursor", icon: "icons/cursor.svg", tint: false, run: ["cursor-agent"], installed: false },
    { key: "copilot", name: "Copilot", icon: "icons/copilot.svg", tint: false, run: ["copilot"], installed: false },
    { key: "extra", name: "Extra", icon: "icons/extra.svg", tint: false, run: ["extra"], installed: false },
  ];

  const merged = mergeNewMenuAgents(discovered, known);
  assert.deepEqual(
    merged.installed.map((a) => a.name),
    ["Gentle Shell · Personal", "Gentle Shell · Work", "Claude Code", "Pi"],
  );
  assert.equal(merged.notInstalled.length, 2);
  assert.equal(merged.choices.length, 6);
});

test("TMH-47 S3: upsertCustomHomeInRootsJson and removeCustomHomeFromRootsJson keep roots[] and homes[] synced losslessly", () => {
  const initial = JSON.stringify({ exclusive: false, roots: ["/home/alice/.gentle-shell-existing/agent"] });
  const added = upsertCustomHomeInRootsJson(
    initial,
    { path: "~/.gentle-shell-cliente/agent", label: "Cliente ACME", command: "gs-cliente", runtime: "gentle-shell" },
    "/home/alice",
  );
  assert.equal(added.ok, true);
  const parsed = JSON.parse(added.json);
  assert.equal(parsed.exclusive, false);
  assert.equal(parsed.roots.includes("/home/alice/.gentle-shell-existing/agent"), true);
  assert.equal(parsed.roots.includes("/home/alice/.gentle-shell-cliente/agent"), true);
  assert.equal(parsed.homes.length, 1);
  assert.deepEqual(parsed.homes[0], {
    path: "/home/alice/.gentle-shell-cliente/agent",
    label: "Cliente ACME",
    command: "gs-cliente",
    runtime: "gentle-shell",
  });

  // Rejects invalid path or control characters in command
  assert.equal(upsertCustomHomeInRootsJson(added.json, { path: "relative/nope" }, "/home/alice").ok, false);
  assert.equal(upsertCustomHomeInRootsJson(added.json, { path: "~/.gentle-shell-x/agent", command: "gs-x\nrm -rf" }, "/home/alice").ok, false);

  // Remove cleanly removes from both homes[] and roots[] while preserving existing roots
  const removed = removeCustomHomeFromRootsJson(added.json, "/home/alice/.gentle-shell-cliente/agent", "/home/alice");
  assert.equal(removed.ok, true);
  const parsedAfter = JSON.parse(removed.json);
  assert.deepEqual(parsedAfter.roots, ["/home/alice/.gentle-shell-existing/agent"]);
  assert.deepEqual(parsedAfter.homes, []);
});

test("TMH-47 S3: thiscloud-tabs opens its own multi-home new-menu overlay without mutating stock new-menu", () => {
  const src = fs.readFileSync(new URL("../../../mods/thiscloud-tabs/main.js", import.meta.url), "utf8");
  assert.match(src, /props:\s*\{\s*newMenu:\s*true\s*\}/, "tab-new '+' button must open thiscloud-tabs newMenu overlay");
  assert.doesNotMatch(src, /mod:\s*["']new-menu["']/, "must not delegate '+' button to stock new-menu mod");
  assert.match(src, /buildAgentHomesCatalog/);
  assert.match(src, /mergeNewMenuAgents/);
  assert.match(src, /upsertCustomHomeInRootsJson/);
  assert.match(src, /removeCustomHomeFromRootsJson/);
  assert.doesNotMatch(src, /\.text_size\(\s*\d+(?:\.\d+)?\s*\)/, "thiscloud-tabs must scale all text_size() via typo.sz(...)");
});

test("TMH-47 S4: feed.js resolveRoots and panel-state.js resolveHerdrPanelStatePaths also honor homes[].path entries", async () => {
  const { resolveRoots } = await import("../../../mods/thiscloud-gentle-panel/core/feed.js");
  const { resolveHerdrPanelStatePaths } = await import("../../../mods/thiscloud-tabs/domain/panel-state.js");

  const homesOnlyJson = JSON.stringify({
    homes: [
      { path: "~/.gentle-shell-acme/agent", label: "ACME", runtime: "gentle-shell" },
    ],
  });
  const roots = resolveRoots("/home/alice", homesOnlyJson, null);
  assert.equal(roots.includes("/home/alice/.gentle-shell-acme/agent"), true);

  const statePaths = resolveHerdrPanelStatePaths("/home/alice", homesOnlyJson, null, "/home/alice/.config/herdr-app");
  assert.equal(statePaths.includes("/home/alice/.gentle-shell-acme/agent/desktop/herdr-panel-state.json"), true);
});

test("TMH-47 S2: buildWrapperProbeCommand & parseWrapperProbeOutput are cross-shell, exit-0 safe, and resilient to rc noise", () => {
  const probe = buildWrapperProbeCommand(["gs-personal", "gs-default", "gs-work", "bad;rm"]);
  assert.equal(probe.command, "sh");
  assert.equal(probe.args[0], "-c");
  // Filters unsafe candidate names and passes only validated positional arguments
  assert.deepEqual(probe.args.slice(3), ["gs-personal", "gs-default", "gs-work"]);
  assert.match(probe.args[1], /; true\s*$/, "probe script must terminate with exit 0 even when the last wrapper is absent");
  assert.match(probe.args[1], /type "\$w"/, "probe script must use POSIX type for bash and zsh compatibility");

  const parsed = parseWrapperProbeOutput([
    "bash: cannot set terminal process group",
    "BIN:gentle-shell",
    "BIN:pi",
    "SHELL:/bin/zsh",
    "WRAP:gs-personal=1",
    "WRAP:gs-work=1",
  ].join("\n"));
  assert.equal(parsed.gentleShellInstalled, true);
  assert.equal(parsed.piInstalled, true);
  assert.equal(parsed.shellBin, "/bin/zsh");
  assert.equal(parsed.shellWrappers.get("gs-personal"), "1");
  assert.equal(parsed.shellWrappers.get("gs-work"), "1");
  assert.equal(parsed.shellWrappers.has("gs-default"), false);

  const tabsSrc = fs.readFileSync(new URL("../../../mods/thiscloud-tabs/main.js", import.meta.url), "utf8");
  assert.match(tabsSrc, /buildWrapperProbeCommand/);
  assert.match(tabsSrc, /parseWrapperProbeOutput/);
});

test("TMH-62: thiscloud-tabs warms up NEW_MENU_HOMES_SHARED_KEY on tab bar init (guarded by checking())", () => {
  const tabsSrc = fs.readFileSync(new URL("../../../mods/thiscloud-tabs/main.js", import.meta.url), "utf8");
  assert.match(tabsSrc, /if\s*\(!checking\(\)\)\s*\{\s*this\.warmUpNewMenuHomes\(cx\)/);
  assert.match(tabsSrc, /warmUpNewMenuHomes\(cx\)/);
  assert.match(tabsSrc, /discoverLocalAgentHomes\(/);
});
