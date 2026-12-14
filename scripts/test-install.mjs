import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const INSTALL_SCRIPT = path.join(REPO_ROOT, "scripts/install.mjs");

function runInstall(args) {
  return execFileSync(process.execPath, [INSTALL_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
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
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel/main.js")), true);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel/herdr-voice-bridge.mjs")), true);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel/transcribe/runner.mjs")), true);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel/transcribe/herdr-transcribe.py")), true);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel/cards/todos-view.js")), true);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-tui-sync.js")), true);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-transcribe/herdr-transcribe.py")), true);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-transcribe/runner.mjs")), true);
    assert.equal(fs.readFileSync(path.join(tmp, "layouts/main.json"), "utf8"), '{"shipped":true}\n');

    const status = runInstall(["--status", "--target", tmp, "--agent-dir", path.join(tmp, "agent")]);
    assert.match(status, /installed/i);

    runInstall(["--uninstall", "--target", tmp, "--agent-dir", path.join(tmp, "agent")]);
    assert.equal(fs.existsSync(path.join(tmp, "layouts/thiscloud-herdr.json")), false);
    assert.equal(fs.existsSync(path.join(tmp, "themes/rosefall-pink.json")), false);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-tabs")), false);
    assert.equal(fs.existsSync(path.join(tmp, "mods/thiscloud-gentle-panel")), false);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-tui-sync.js")), false);
    assert.equal(fs.existsSync(path.join(tmp, "agent/extensions/thiscloud-herdr-transcribe")), false);
    assert.equal(fs.readFileSync(path.join(tmp, "layouts/main.json"), "utf8"), '{"shipped":true}\n');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
