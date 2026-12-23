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
