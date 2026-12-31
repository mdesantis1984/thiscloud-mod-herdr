import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
const INSTALL_SCRIPT = path.join(REPO_ROOT, "tools/install.mjs");

function runInstall(args, envOverrides = {}) {
  return execFileSync(process.execPath, [INSTALL_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: { ...process.env, ...envOverrides },
  });
}

test("install.mjs --dry-run writes nothing; install copies layout and mods without touching shipped files; --uninstall cleans up", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mod-herdr-test-"));
  try {
    // Seed a fake shipped file that must never be touched
    fs.mkdirSync(path.join(tmp, "layouts"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "layouts/main.json"), '{"shipped":true}\n');

    const dry = runInstall(["--dry-run", "--target", tmp]);
    assert.match(dry, /thiscloud-herdr\.json/);
    assert.equal(fs.existsSync(path.join(tmp, "layouts/thiscloud-herdr.json")), false);

    runInstall(["--target", tmp, "--agent-dir", path.join(tmp, "agent")]);
    assert.equal(fs.existsSync(path.join(tmp, "layouts/thiscloud-herdr.json")), true);
    assert.equal(fs.existsSync(path.join(tmp, "themes/rosefall-pink.json")), true);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-tabs/main.js")), true);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-sidebar/main.js")), true);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel/main.js")), true);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel/herdr-voice-bridge.mjs")), true);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel/herdr-stack-updater.mjs")), true);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel/transcribe/runner.mjs")), true);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel/transcribe/herdr-transcribe.py")), true);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel/features/todos/todos-view.js")), true);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-tui-sync.js")), true);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-mcp.js")), true);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-jobs.js")), true);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-transcribe/herdr-transcribe.py")), true);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-transcribe/runner.mjs")), true);
    assert.equal(fs.readFileSync(path.join(tmp, "layouts/main.json"), "utf8"), '{"shipped":true}\n');

    const status = runInstall(["--status", "--target", tmp, "--agent-dir", path.join(tmp, "agent")]);
    assert.match(status, /installed/i);

    runInstall(["--uninstall", "--target", tmp, "--agent-dir", path.join(tmp, "agent")]);
    assert.equal(fs.existsSync(path.join(tmp, "layouts/thiscloud-herdr.json")), false);
    assert.equal(fs.existsSync(path.join(tmp, "themes/rosefall-pink.json")), false);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-tabs")), false);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-sidebar")), false);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel")), false);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-tui-sync.js")), false);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-mcp.js")), false);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-jobs.js")), false);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-transcribe")), false);
    assert.equal(fs.readFileSync(path.join(tmp, "layouts/main.json"), "utf8"), '{"shipped":true}\n');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("install.mjs auto-discovers all existing provisioned Gentle Shell homes from config.json and skips deleted ones", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mod-herdr-multihome-"));
  try {
    const fakeHome = path.join(tmp, "home");
    const herdrHome = path.join(tmp, "herdr-app");
    const personalAgent = path.join(fakeHome, ".gentle-shell", "agent");
    const workAgent = path.join(fakeHome, ".gentle-shell-work", "agent");
    const deletedAgent = path.join(fakeHome, ".gentle-shell", "profiles", "deleted-old");

    fs.mkdirSync(personalAgent, { recursive: true });
    fs.mkdirSync(workAgent, { recursive: true });
    fs.mkdirSync(herdrHome, { recursive: true });
    fs.writeFileSync(
      path.join(fakeHome, ".gentle-shell", "config.json"),
      JSON.stringify({
        home: "isolated",
        provisioned: {
          [personalAgent]: { at: "2026-12-09T02:00:00.000Z" },
          [workAgent]: { at: "2026-12-09T04:00:00.000Z" },
          [deletedAgent]: { at: "2026-11-10T21:00:00.000Z" },
        },
      }),
    );

    const env = { HOME: fakeHome, HERDR_APP_HOME: herdrHome, PI_CODING_AGENT_DIR: "" };
    runInstall([], env);

    assert.equal(fs.existsSync(path.join(personalAgent, "extensions/thiscloud-herdr-tui-sync.js")), true);
    assert.equal(fs.existsSync(path.join(personalAgent, "extensions/thiscloud-herdr-transcribe/herdr-transcribe.py")), true);
    assert.equal(fs.existsSync(path.join(workAgent, "extensions/thiscloud-herdr-tui-sync.js")), true);
    assert.equal(fs.existsSync(path.join(workAgent, "extensions/thiscloud-herdr-transcribe/herdr-transcribe.py")), true);
    // Deleted stale home must never be recreated on disk
    assert.equal(fs.existsSync(deletedAgent), false);

    const manifest = JSON.parse(fs.readFileSync(path.join(herdrHome, ".thiscloud-mod-herdr-manifest.json"), "utf8"));
    assert.deepEqual(manifest.agentDirs, [personalAgent, workAgent]);

    const status = runInstall(["--status"], env);
    assert.match(status, new RegExp(personalAgent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(status, new RegExp(workAgent.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

    runInstall(["--uninstall"], env);
    assert.equal(fs.existsSync(path.join(personalAgent, "extensions/thiscloud-herdr-tui-sync.js")), false);
    assert.equal(fs.existsSync(path.join(workAgent, "extensions/thiscloud-herdr-tui-sync.js")), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("install.mjs supports repeatable --agent-dir overrides", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mod-herdr-repeat-"));
  try {
    const target = path.join(tmp, "herdr");
    const dirA = path.join(tmp, "agent-a");
    const dirB = path.join(tmp, "agent-b");

    runInstall(["--target", target, "--agent-dir", dirA, "--agent-dir", dirB]);
    assert.equal(fs.existsSync(path.join(dirA, "extensions/thiscloud-herdr-tui-sync.js")), true);
    assert.equal(fs.existsSync(path.join(dirB, "extensions/thiscloud-herdr-tui-sync.js")), true);

    runInstall(["--uninstall", "--target", target, "--agent-dir", dirA, "--agent-dir", dirB]);
    assert.equal(fs.existsSync(path.join(dirA, "extensions/thiscloud-herdr-tui-sync.js")), false);
    assert.equal(fs.existsSync(path.join(dirB, "extensions/thiscloud-herdr-tui-sync.js")), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("install.mjs --uninstall ignores relative/repo-root manifest agentDirs and preserves relative PI_CODING_AGENT_DIR", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mod-herdr-safety-"));
  try {
    const fakeHome = path.join(tmp, "home");
    const target = path.join(tmp, "herdr");
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(target, { recursive: true });

    // Relative "." or REPO_ROOT in manifest must never be targeted for deletion by --uninstall
    fs.writeFileSync(
      path.join(target, ".thiscloud-mod-herdr-manifest.json"),
      JSON.stringify({ name: "thiscloud-mod-herdr", agentDirs: [".", REPO_ROOT] }),
    );
    const uninstallDry = runInstall(["--uninstall", "--dry-run", "--target", target], {
      HOME: fakeHome,
      PI_CODING_AGENT_DIR: "",
    });
    assert.doesNotMatch(
      uninstallDry,
      new RegExp(path.join(REPO_ROOT, "extensions").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );

    // Explicit relative PI_CODING_AGENT_DIR must not be silently dropped
    const relDry = runInstall(["--dry-run"], {
      HOME: fakeHome,
      HERDR_APP_HOME: target,
      PI_CODING_AGENT_DIR: "./custom-rel-agent",
    });
    const expectedRel = path.resolve(REPO_ROOT, "./custom-rel-agent", "extensions", "thiscloud-herdr-tui-sync.js");
    assert.match(relDry, new RegExp(expectedRel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("install.mjs merges layout:thiscloud-herdr F8 voice binding into keys.json preserving user keys and cleanly removes only managed binding on --uninstall", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mod-herdr-keys-"));
  try {
    const keysPath = path.join(tmp, "keys.json");
    fs.writeFileSync(
      keysPath,
      JSON.stringify(
        {
          global: { f2: "tab.rename", "ctrl-shift-p": "app.palette" },
          terminal: { "ctrl-v": "terminal.paste_image" },
          "layout:thiscloud-herdr": { "alt-x": "custom.action" },
        },
        null,
        2,
      ) + "\n",
    );

    runInstall(["--target", tmp, "--agent-dir", path.join(tmp, "agent")]);
    const installed = JSON.parse(fs.readFileSync(keysPath, "utf8"));
    assert.equal(installed["layout:thiscloud-herdr"].f8, "thiscloud-gentle-panel.voice-toggle");
    assert.equal(installed["layout:thiscloud-herdr"]["alt-x"], "custom.action");
    assert.equal(installed.global.f2, "tab.rename");
    assert.equal(installed.terminal["ctrl-v"], "terminal.paste_image");

    const status = runInstall(["--status", "--target", tmp, "--agent-dir", path.join(tmp, "agent")]);
    assert.match(status, /keys\.json.*f8.*ok/i);

    runInstall(["--uninstall", "--target", tmp, "--agent-dir", path.join(tmp, "agent")]);
    const afterUninstall = JSON.parse(fs.readFileSync(keysPath, "utf8"));
    assert.equal(afterUninstall["layout:thiscloud-herdr"]?.f8, undefined);
    assert.equal(afterUninstall["layout:thiscloud-herdr"]["alt-x"], "custom.action");
    assert.equal(afterUninstall.global.f2, "tab.rename");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("install.mjs safely adds -builtin:mcp to existing agent settings.json and removes it on --uninstall without overriding explicit +builtin:mcp", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mod-herdr-mcp-optout-"));
  try {
    const agentA = path.join(tmp, "agent-a");
    const agentB = path.join(tmp, "agent-b");
    fs.mkdirSync(agentA, { recursive: true });
    fs.mkdirSync(agentB, { recursive: true });
    const settingsA = path.join(agentA, "settings.json");
    const settingsB = path.join(agentB, "settings.json");
    fs.writeFileSync(settingsA, JSON.stringify({ extensions: ["-builtin:codemode"] }, null, 2) + "\n");
    fs.writeFileSync(settingsB, JSON.stringify({ extensions: ["+builtin:mcp"] }, null, 2) + "\n");

    runInstall(["--target", path.join(tmp, "herdr"), "--agent-dir", agentA, "--agent-dir", agentB]);
    const parsedA = JSON.parse(fs.readFileSync(settingsA, "utf8"));
    const parsedB = JSON.parse(fs.readFileSync(settingsB, "utf8"));
    assert.deepEqual(parsedA.extensions, ["-builtin:codemode", "-builtin:mcp"]);
    assert.deepEqual(parsedB.extensions, ["+builtin:mcp"]);

    runInstall(["--uninstall", "--target", path.join(tmp, "herdr"), "--agent-dir", agentA, "--agent-dir", agentB]);
    const afterA = JSON.parse(fs.readFileSync(settingsA, "utf8"));
    const afterB = JSON.parse(fs.readFileSync(settingsB, "utf8"));
    assert.deepEqual(afterA.extensions, ["-builtin:codemode"]);
    assert.deepEqual(afterB.extensions, ["+builtin:mcp"]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("TMH-32: install.mjs auto-discovers vanilla Pi (~/.pi/agent) when Gentle Shell is not installed", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mod-herdr-vanilla-pi-"));
  try {
    const fakeHome = path.join(tmp, "home");
    const vanillaAgent = path.join(fakeHome, ".pi", "agent");
    fs.mkdirSync(vanillaAgent, { recursive: true });

    const out = runInstall([], { HOME: fakeHome, PI_CODING_AGENT_DIR: "" });
    assert.match(out, /\/\.pi\/agent\/extensions\/thiscloud-herdr-tui-sync\.js/);
    assert.equal(fs.existsSync(path.join(vanillaAgent, "extensions", "thiscloud-herdr-tui-sync.js")), true);
    assert.equal(fs.existsSync(path.join(vanillaAgent, "extensions", "thiscloud-herdr-mcp.js")), true);
    assert.equal(fs.existsSync(path.join(fakeHome, ".gentle-shell", "agent")), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("TMH-33: install.mjs deploys bundled voice runtime preserving node_modules and cleans it on --uninstall", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mod-herdr-voice-"));
  try {
    const target = path.join(tmp, "herdr");
    const agent = path.join(tmp, "agent");
    fs.mkdirSync(agent, { recursive: true });

    runInstall(["--target", target, "--agent-dir", agent]);
    const voiceDir = path.join(target, "data", "thiscloud-herdr-voice");
    assert.equal(fs.existsSync(path.join(voiceDir, "controller.mjs")), true);
    assert.equal(fs.existsSync(path.join(voiceDir, "voice_server.py")), true);

    // Simulate installed pvrecorder in node_modules and verify reinstall preserves it
    const pvDir = path.join(voiceDir, "node_modules", "@picovoice", "pvrecorder-node");
    fs.mkdirSync(pvDir, { recursive: true });
    fs.writeFileSync(path.join(pvDir, "package.json"), JSON.stringify({ version: "1.2.9" }));

    runInstall(["--target", target, "--agent-dir", agent]);
    assert.equal(fs.existsSync(path.join(pvDir, "package.json")), true);

    const statusOut = runInstall(["--status", "--target", target, "--agent-dir", agent]);
    assert.match(statusOut, /voice runtime .*ok \(pvrecorder ready\)/);

    runInstall(["--uninstall", "--target", target, "--agent-dir", agent]);
    assert.equal(fs.existsSync(voiceDir), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("TMH-35 Unit 4: bootstrap.mjs supports dual profiles (pi / gentle), --status --json, and manifest tracks version/commit", async () => {
  const { parseBootstrapArgs, buildBootstrapPlan, collectUnifiedVersionInventory } = await import("../../runtime/bootstrap.mjs");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mod-herdr-bootstrap-"));
  try {
    const target = path.join(tmp, "herdr");
    const agent = path.join(tmp, "agent");
    fs.mkdirSync(agent, { recursive: true });
    runInstall(["--target", target, "--agent-dir", agent]);

    const manifest = JSON.parse(fs.readFileSync(path.join(target, ".thiscloud-mod-herdr-manifest.json"), "utf8"));
    assert.equal(typeof manifest.version, "string");
    assert.equal(manifest.themes.length, 9);
    assert.equal(fs.existsSync(path.join(target, "mods", "thiscloud-gentle-panel", "herdr-bootstrap.mjs")), true);

    const inv = collectUnifiedVersionInventory(target);
    assert.equal(inv.schema, "thiscloud.version-inventory/v1");
    assert.equal(inv.thiscloudMod.installed, true);

    const piOpts = parseBootstrapArgs(["--profile", "pi", "--with-voice", "--dry-run", "--target", target], {}, tmp);
    const piSteps = buildBootstrapPlan(piOpts, { herdr: { installed: true }, gentleShell: { installed: false } });
    assert.equal(piSteps.some((s) => s.id === "install-pi"), true);
    assert.equal(piSteps.some((s) => s.id === "install-thiscloud-mod"), true);
    assert.equal(piSteps.some((s) => s.id === "setup-voice"), true);

    const gentleOpts = parseBootstrapArgs(["--profile", "gentle", "--update-mod", "--dry-run", "--target", target], {}, tmp);
    const gentleSteps = buildBootstrapPlan(gentleOpts, { herdr: { installed: false }, gentleShell: { installed: true } });
    assert.equal(gentleSteps.some((s) => s.id === "herdr-check"), true);
    assert.equal(gentleSteps.some((s) => s.id === "update-mod-git"), true);
    assert.equal(gentleSteps.some((s) => s.id === "upgrade-gentle-stack"), true);

    assert.throws(() => parseBootstrapArgs(["--profile", "invalid"], {}, tmp), /--profile must be/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("TMH-43: probeGitPullReadiness distinguishes no_upstream, dirty, and clean tracked repos", async () => {
  const { probeGitPullReadiness } = await import("../../runtime/bootstrap.mjs");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mod-herdr-gitready-"));
  try {
    const bare = path.join(tmp, "remote.git");
    const repo = path.join(tmp, "local");
    execFileSync("git", ["init", "--bare", "-q", bare]);
    execFileSync("git", ["init", "-q", "-b", "main", repo]);
    execFileSync("git", ["-C", repo, "config", "user.name", "Test"]);
    execFileSync("git", ["-C", repo, "config", "user.email", "test@example.com"]);
    fs.writeFileSync(path.join(repo, "README.md"), "hi\n");
    execFileSync("git", ["-C", repo, "add", "."]);
    execFileSync("git", ["-C", repo, "commit", "-q", "-m", "init"]);

    assert.deepEqual(probeGitPullReadiness(repo), { ready: false, reason: "no_upstream" });

    execFileSync("git", ["-C", repo, "remote", "add", "origin", bare]);
    execFileSync("git", ["-C", repo, "push", "-q", "-u", "origin", "main"]);
    assert.deepEqual(probeGitPullReadiness(repo), { ready: true, reason: null });

    fs.writeFileSync(path.join(repo, "README.md"), "modified\n");
    assert.deepEqual(probeGitPullReadiness(repo), { ready: false, reason: "dirty" });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("TMH-77 S1/S2/S3: cross-platform Windows .cmd/.exe runner, setup-voice packaging, providers-helper Windows discovery, and local-space routing", async () => {
  const updater = await import("../../runtime/herdr-stack-updater.mjs");
  assert.equal(typeof updater.prepareCrossPlatformSpawn, "function");
  assert.equal(typeof updater.execCommandSync, "function");

  // 1. Windows .cmd shim wrapping (npm.cmd, gentle-shell.cmd, pi.cmd) via cmd.exe /d /s /c
  const winShim = updater.prepareCrossPlatformSpawn("npm", ["install", "-g", "@earendil-works/pi-coding-agent"], {
    platform: "win32",
    env: { Path: "C:\\Program Files\\nodejs", ComSpec: "C:\\Windows\\System32\\cmd.exe" },
    fsImpl: {
      existsSync: (p) => p === "C:\\Program Files\\nodejs\\npm.cmd",
      statSync: (p) => ({ isFile: () => p === "C:\\Program Files\\nodejs\\npm.cmd" }),
    },
  });
  assert.equal(winShim.cmd, "C:\\Windows\\System32\\cmd.exe");
  assert.deepEqual(winShim.args.slice(0, 3), ["/d", "/s", "/c"]);
  assert.match(winShim.args[3], /npm\.cmd/i);
  assert.match(winShim.args[3], /@earendil-works\/pi-coding-agent/);
  assert.equal(winShim.windowsVerbatimArguments, true);

  // Native .exe runs directly without cmd.exe wrapper
  const winExe = updater.prepareCrossPlatformSpawn("herdr-app", ["--version"], {
    platform: "win32",
    env: { Path: "C:\\Tools" },
    fsImpl: {
      existsSync: (p) => p === "C:\\Tools\\herdr-app.exe",
      statSync: (p) => ({ isFile: () => p === "C:\\Tools\\herdr-app.exe" }),
    },
  });
  assert.equal(winExe.cmd, "C:\\Tools\\herdr-app.exe");
  assert.deepEqual(winExe.args, ["--version"]);
  assert.equal(winExe.windowsVerbatimArguments, false);

  // 2. bootstrap.mjs resolves gentle-ai.exe on Windows
  const bootstrap = await import("../../runtime/bootstrap.mjs");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mod-herdr-tmh77-"));
  try {
    const sha = "a".repeat(40);
    const exeDir = path.join(tmp, ".pi", "gentle-ai", "main", "gentle-ai", sha);
    fs.mkdirSync(exeDir, { recursive: true });
    const exePath = path.join(exeDir, "gentle-ai.exe");
    fs.writeFileSync(exePath, "MZ", "utf8");
    fs.writeFileSync(path.join(tmp, ".pi", "gentle-ai", "channel.json"), JSON.stringify({ gentleAiCommit: sha }), "utf8");
    assert.equal(bootstrap.resolveActiveGentleAiBinary(tmp, "win32"), exePath);

    // 3. tools/install.mjs packages setup-voice.mjs alongside herdr-bootstrap.mjs
    const target = path.join(tmp, "herdr");
    const agent = path.join(tmp, "agent");
    fs.mkdirSync(agent, { recursive: true });
    runInstall(["--target", target, "--agent-dir", agent]);
    assert.equal(fs.existsSync(path.join(target, "mods", "thiscloud-gentle-panel", "setup-voice.mjs")), true);

    // 4. setup-voice.mjs resolves platform-aware venv python path
    const setupVoice = await import("../../runtime/setup-voice.mjs");
    assert.equal(typeof setupVoice.resolveVenvPythonPath, "function");
    assert.ok(setupVoice.resolveVenvPythonPath("C:\\Users\\u\\.gentle-shell\\voice-parakeet", "win32").endsWith("Scripts\\python.exe"));
    assert.ok(setupVoice.resolveVenvPythonPath("/home/u/.gentle-shell/voice-parakeet", "linux").endsWith("bin/python"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // 5. providers-helper.mjs resolves Windows CLI binaries without `which`
  const providers = await import("../../mods/thiscloud-gentle-panel/features/providers/providers-helper.mjs");
  const foundWinAgy = providers.resolveCliBinary(
    "agy",
    { Path: "C:\\Users\\pabeliz\\AppData\\Roaming\\npm" },
    "C:\\Users\\pabeliz",
    {
      platform: "win32",
      fs: {
        existsSync: (p) => p === "C:\\Users\\pabeliz\\AppData\\Roaming\\npm\\agy.cmd",
        statSync: (p) => ({ isFile: () => p === "C:\\Users\\pabeliz\\AppData\\Roaming\\npm\\agy.cmd" }),
      },
    },
  );
  assert.equal(foundWinAgy, "C:\\Users\\pabeliz\\AppData\\Roaming\\npm\\agy.cmd");

  // 6. Local-host Settings actions MUST target a local space even when triggered from a remote space
  const hostTransport = await import("../../mods/thiscloud-gentle-panel/core/host-transport.js");
  assert.equal(typeof hostTransport.resolveLocalHostTabAction, "function");

  const fromRemoteWithLocal = hostTransport.resolveLocalHostTabAction({
    spaces: [
      { id: "sp-remote", machine: "debian-server", name: "LaObra" },
      { id: "sp-local", machine: null, name: "Local", folder: "C:\\Users\\pabeliz\\Proyectos" },
    ],
    activeSpaceId: "sp-remote",
    name: "Instalar Thiscloud + Gentle",
    argv: ["node", "C:\\Users\\pabeliz\\.config\\herdr-app\\mods\\thiscloud-gentle-panel\\herdr-bootstrap.mjs"],
    fallbackFolder: "C:\\Users\\pabeliz",
  });
  assert.equal(fromRemoteWithLocal.command, "tab.new");
  assert.equal(fromRemoteWithLocal.args.space, "sp-local");
  assert.equal(fromRemoteWithLocal.args.folder, "C:\\Users\\pabeliz\\Proyectos");
  assert.equal(fromRemoteWithLocal.args.focus, true);

  const fromRemoteNoLocal = hostTransport.resolveLocalHostTabAction({
    spaces: [{ id: "sp-remote", machine: "debian-server", name: "LaObra" }],
    activeSpaceId: "sp-remote",
    name: "Instalar Thiscloud + Gentle",
    argv: ["node", "C:\\Users\\pabeliz\\.config\\herdr-app\\mods\\thiscloud-gentle-panel\\herdr-bootstrap.mjs"],
    fallbackFolder: "C:\\Users\\pabeliz",
  });
  assert.equal(fromRemoteNoLocal.command, "space.new");
  assert.equal(fromRemoteNoLocal.args.machine, "");
  assert.equal(fromRemoteNoLocal.args.folder, "C:\\Users\\pabeliz");

  // 7. Verifier regressions: bundled Windows gentle-ai.exe discovery & cmd.exe quoting hardening
  const bundledTmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-mod-herdr-bundled-"));
  try {
    const bundledExe = path.join(
      bundledTmp,
      "AppData",
      "Local",
      "gentle-shell",
      "versions",
      "5.4.0",
      "node_modules",
      "gentle-pi",
      ".gentle-ai",
      "win32-x64",
      "gentle-ai.exe",
    );
    fs.mkdirSync(path.dirname(bundledExe), { recursive: true });
    fs.writeFileSync(bundledExe, "MZ", "utf8");
    const detectedBundled = bootstrap.resolveActiveGentleAiBinary(bundledTmp, "win32", {
      LOCALAPPDATA: path.join(bundledTmp, "AppData", "Local"),
    });
    assert.equal(detectedBundled, bundledExe);
  } finally {
    fs.rmSync(bundledTmp, { recursive: true, force: true });
  }

  // Trailing backslash and control-char hardening in Windows cmd.exe quoting
  const winHardened = updater.prepareCrossPlatformSpawn("npm", ["C:\\", "bad\r\ninject", "100%PATH%"], {
    platform: "win32",
    env: { Path: "C:\\Tools", ComSpec: "C:\\Windows\\System32\\cmd.exe" },
    fsImpl: {
      existsSync: (p) => p === "C:\\Tools\\npm.cmd",
      statSync: (p) => ({ isFile: () => p === "C:\\Tools\\npm.cmd" }),
    },
  });
  assert.equal(winHardened.args[3].includes("\r"), false, "CR must be stripped from cmd.exe command line");
  assert.equal(winHardened.args[3].includes("\n"), false, "LF must be stripped from cmd.exe command line");
  assert.ok(winHardened.args[3].includes('"C:\\\\"'), `trailing backslash must be doubled, got: ${winHardened.args[3]}`);
  assert.equal(winHardened.args[3].includes("%PATH%"), false, "%VAR% must be neutralized for cmd.exe /c");

  const mainSrc = fs.readFileSync(new URL("../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /resolveLocalHostTabAction/);
});

test("TMH-87 S4: setup-voice TinyASR multiplatform args/readiness, installer staging, build-release exclusion, and Settings UI wiring", async () => {
  const setupVoice = await import("../../runtime/setup-voice.mjs");
  assert.equal(typeof setupVoice.TINYASR_UPSTREAM_REV, "string");
  assert.match(setupVoice.TINYASR_UPSTREAM_REV, /^[0-9a-f]{40}$/);
  assert.ok(Array.isArray(setupVoice.TINYASR_MODEL_FILES) && setupVoice.TINYASR_MODEL_FILES.includes("en-es-it-pt.tzf.gz"));

  const defaultOpts = setupVoice.parseSetupVoiceArgs([], {}, "/home/tester");
  assert.equal(defaultOpts.engine, "tinyasr");
  assert.equal(defaultOpts.tinyasrHome, path.resolve("/home/tester/.gentle-shell/voice-tinyasr"));

  const allOpts = setupVoice.parseSetupVoiceArgs(["--engine", "all", "--tinyasr-home", "/tmp/ta"], {}, "/home/tester");
  assert.equal(allOpts.engine, "all");
  assert.equal(allOpts.tinyasrHome, path.resolve("/tmp/ta"));

  assert.ok(setupVoice.resolveTinyAsrBinaryPath("/tmp/ta", "linux").endsWith("bin/thiscloud-tinyasr"));
  assert.ok(setupVoice.resolveTinyAsrBinaryPath("C:\\ta", "win32").endsWith("bin\\thiscloud-tinyasr.exe"));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-tinyasr-setup-"));
  try {
    const tinyHome = path.join(tmp, "voice-tinyasr");
    assert.equal(setupVoice.isTinyAsrReady(tinyHome, "linux"), false);
    fs.mkdirSync(path.join(tinyHome, "bin"), { recursive: true });
    fs.mkdirSync(path.join(tinyHome, "models"), { recursive: true });
    fs.writeFileSync(path.join(tinyHome, "bin", "thiscloud-tinyasr"), "");
    fs.writeFileSync(path.join(tinyHome, "models", "en-es-it-pt.tzf"), "");
    fs.writeFileSync(path.join(tinyHome, "models", "silero_vad.onnx"), "");
    assert.equal(setupVoice.isTinyAsrReady(tinyHome, "linux"), true);

    // install.mjs stages extensions/thiscloud-tinyasr without target/ or vendor/
    const target = path.join(tmp, "herdr-app");
    const agent = path.join(tmp, "agent");
    fs.mkdirSync(agent, { recursive: true });
    execFileSync("node", ["tools/install.mjs", "--target", target, "--agent-dir", agent], {
      cwd: path.resolve("."),
      stdio: "pipe",
    });
    assert.equal(fs.existsSync(path.join(target, "data", "thiscloud-tinyasr", "Cargo.toml")), true);
    assert.equal(fs.existsSync(path.join(target, "data", "thiscloud-tinyasr", "src", "main.rs")), true);
    assert.equal(fs.existsSync(path.join(target, "data", "thiscloud-tinyasr", "target")), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // build-release.mjs excludes Rust target & vendor directories
  const releaseSrc = fs.readFileSync(new URL("../../tools/build-release.mjs", import.meta.url), "utf8");
  assert.match(releaseSrc, /"target"/);
  assert.match(releaseSrc, /"vendor"/);

  // Settings UI renders voice engine & language selector card wired to main.js using valid GPUI methods & theme tokens
  const settingsViewSrc = fs.readFileSync(
    new URL("../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url),
    "utf8",
  );
  assert.match(settingsViewSrc, /settings-voice-engine-card/);
  assert.match(settingsViewSrc, /onUpdateVoiceSettings/);
  assert.doesNotMatch(settingsViewSrc, /\.font_weight\(\s*["']/, "GPUI font_weight expects numeric weight; use .font_semibold()/.font_medium()");
  assert.doesNotMatch(settingsViewSrc, /\bt\.(?:surfaceAlt|fg|success)\b/, "Settings UI must use valid Herdr theme tokens (t.selected/t.foreground/t.done)");
  assert.match(settingsViewSrc, /settings-voice-lang-\$\{opt\.id\}[\s\S]*?variant:\s*selected\s*\?\s*"primary"\s*:\s*"ghost"/);

  const mainSrc = fs.readFileSync(new URL("../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /loadVoiceSettingsForSettings/);
  assert.match(mainSrc, /saveVoiceSettingsForSettings/);
  assert.match(mainSrc, /onUpdateVoiceSettings/);

  // Go standalone installer must extract extensions/thiscloud-tinyasr into data/thiscloud-tinyasr
  const goInstallSrc = fs.readFileSync(new URL("../../installer/mod_install.go", import.meta.url), "utf8");
  assert.match(goInstallSrc, /thiscloud-tinyasr/);

  // setup-voice.mjs cleans temporary Rust build/ dir after installing the binary
  const setupVoiceSrc = fs.readFileSync(new URL("../../runtime/setup-voice.mjs", import.meta.url), "utf8");
  assert.match(setupVoiceSrc, /finally\s*\{\s*fs\.rmSync\(buildDir/);
});
