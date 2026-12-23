import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFileSync } from "node:child_process";

import {
  buildHerdrPanelState,
  buildRemotePanelStateSyncCommand,
} from "../../../mods/thiscloud-tabs/domain/panel-state.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");

test("TMH-72 S1: core/host-transport.js parses machine prefixes, polls feeds in one Node RPC, and enforces private 0600 atomic writes", async () => {
  const mod = await import("../../../mods/thiscloud-gentle-panel/core/host-transport.js");

  assert.equal(mod.parseMachineFromAddress("192.168.71.2/t7"), "192.168.71.2");
  assert.equal(mod.parseMachineFromAddress("vps/p12"), "vps");
  assert.equal(mod.parseMachineFromAddress("t7"), null);
  assert.equal(mod.stripMachinePrefix("192.168.71.2/p12", "192.168.71.2"), "p12");
  assert.equal(mod.stripMachinePrefix("p12", null), "p12");

  // Pure-JS UTF-8 -> Base64 encoder (QuickJS has no Node Buffer global!)
  for (const sample of ["", "a", "ab", "abc", "Hola ñandú 🚀 café — línea\n2", JSON.stringify({ ok: true, icon: "🔥" })]) {
    assert.equal(mod.utf8ToBase64(sample), Buffer.from(sample, "utf8").toString("base64"));
  }

  // 1. End-to-end execution of buildRemoteFeedPollCommand against a real temp fake remote HOME
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), "tmh72-remote-home-"));
  try {
    const agentDir = path.join(fakeHome, ".gentle-shell", "agent");
    const sessionsDir = path.join(agentDir, "desktop", "sessions");
    const cmdsDir = path.join(agentDir, "desktop", "thiscloud-commands");
    fs.mkdirSync(sessionsDir, { recursive: true });
    fs.mkdirSync(cmdsDir, { recursive: true });

    const liveSnap = {
      schema: "gentle-shell.desktop-feed/v1",
      updatedAt: "2026-12-23T02:50:00.000Z",
      identity: {
        sessionId: "remote-sess-1",
        cwd: "/storage/repos/app",
        agentDir,
        pid: process.pid,
        herdr: { paneId: "p7" },
      },
      model: { provider: "openai-codex", id: "gpt-6.2-sol", effort: "high" },
      cost: { total: 0.068, subscription: true },
      activity: { state: "idle" },
    };
    const deadSnap = {
      schema: "gentle-shell.desktop-feed/v1",
      updatedAt: "2026-12-23T02:49:00.000Z",
      identity: {
        sessionId: "remote-dead-1",
        cwd: "/storage/repos/old",
        agentDir,
        pid: 99999999,
      },
    };
    fs.writeFileSync(path.join(sessionsDir, "remote-sess-1.json"), JSON.stringify(liveSnap), "utf8");
    fs.writeFileSync(path.join(sessionsDir, "remote-dead-1.json"), JSON.stringify(deadSnap), "utf8");
    fs.writeFileSync(
      path.join(cmdsDir, "remote-sess-1.json"),
      JSON.stringify({
        schema: "thiscloud.commands-catalog/v1",
        sessionId: "remote-sess-1",
        pid: process.pid,
        commands: [{ name: "reload", description: "Recargar" }],
      }),
      "utf8",
    );

    const pollCmd = mod.buildRemoteFeedPollCommand({ includeHeavy: true });
    assert.equal(pollCmd.command, "node");
    const stdout = execFileSync(pollCmd.command, pollCmd.args, {
      encoding: "utf8",
      env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome },
    });
    const parsed = mod.parseRemoteFeedPollOutput(stdout, "192.168.71.2");
    assert.equal(parsed.ok, true);
    assert.equal(parsed.machine, "192.168.71.2");
    assert.equal(parsed.snapshots.length, 1, "dead remote PID must be filtered out inside remote RPC");
    assert.equal(parsed.snapshots[0].identity.sessionId, "remote-sess-1");
    assert.equal(parsed.snapshots[0]._machine, "192.168.71.2");
    assert.equal(parsed.snapshots[0].model.id, "gpt-6.2-sol");
    assert.equal(parsed.commandsCatalogs.get("remote-sess-1")?.commands?.length, 1);

    // 2. Atomic private write MUST refuse missing inbox dir when requireParentDir=true
    const missingInboxFile = path.join(agentDir, "desktop", "inbox", "no-such-session", "a1.json");
    const failWriteCmd = mod.buildRemoteAtomicWriteCommand(missingInboxFile, '{"ok":true}\n', {
      requireParentDir: true,
      maxBytes: 16384,
    });
    assert.throws(() => execFileSync(failWriteCmd.command, failWriteCmd.args, { stdio: "pipe" }));
    assert.equal(fs.existsSync(path.dirname(missingInboxFile)), false, "must NEVER create missing inbox dir");

    // 3. Atomic private write succeeds with 0600 permissions when inbox dir exists
    const existingInbox = path.join(agentDir, "desktop", "inbox", "remote-sess-1");
    fs.mkdirSync(existingInbox, { recursive: true, mode: 0o700 });
    const targetFile = path.join(existingInbox, "act_1.json");
    const okWriteCmd = mod.buildRemoteAtomicWriteCommand(targetFile, '{"hello":"remote"}\n', {
      requireParentDir: true,
      maxBytes: 16384,
    });
    execFileSync(okWriteCmd.command, okWriteCmd.args, { encoding: "utf8" });
    assert.equal(fs.readFileSync(targetFile, "utf8"), '{"hello":"remote"}\n');
    const mode = fs.statSync(targetFile).mode & 0o777;
    assert.equal(mode, 0o600, "remote action file must be 0600");

    // 4. Atomic write refuses symlink target (desktop-feed.md security contract)
    const symlinkTarget = path.join(existingInbox, "link.json");
    fs.symlinkSync(targetFile, symlinkTarget);
    const linkWriteCmd = mod.buildRemoteAtomicWriteCommand(symlinkTarget, '{"evil":true}\n', {
      requireParentDir: true,
    });
    assert.throws(() => execFileSync(linkWriteCmd.command, linkWriteCmd.args, { stdio: "pipe" }));

    // 5. Atomic write refuses > 16 KiB payload on inbox (`too_large`)
    const oversizedCmd = mod.buildRemoteAtomicWriteCommand(
      path.join(existingInbox, "big.json"),
      "x".repeat(20_000),
      { requireParentDir: true, maxBytes: 16384 },
    );
    assert.throws(() => execFileSync(oversizedCmd.command, oversizedCmd.args, { stdio: "pipe" }));

    // 6. Atomic write honors `createOnly: true` (`expected === null`) and refuses to overwrite existing files
    const createOnlyCmd = mod.buildRemoteAtomicWriteCommand(targetFile, '{"overwrite":true}\n', {
      createOnly: true,
    });
    assert.throws(() => execFileSync(createOnlyCmd.command, createOnlyCmd.args, { stdio: "pipe" }));
    assert.equal(fs.readFileSync(targetFile, "utf8"), '{"hello":"remote"}\n', "existing file must remain untouched");

    // 7. Large (> 130 KiB) remote write splits base64 across argv chunks so Linux MAX_ARG_STRLEN never hits E2BIG
    const largePayload = `${"A".repeat(150_000)}\n`;
    const largeTarget = path.join(fakeHome, "large-remote-file.txt");
    const largeCmd = mod.buildRemoteAtomicWriteCommand(largeTarget, largePayload, { createOnly: false });
    assert.ok(largeCmd.args.length > 8, "base64 must be chunked across multiple argv slots");
    execFileSync(largeCmd.command, largeCmd.args, { encoding: "utf8" });
    assert.equal(fs.readFileSync(largeTarget, "utf8"), largePayload);

    // 8. Remote poll refuses symlinked snapshot files and normalizes transcribeBySession keyed by raw sessionId
    const realSecret = path.join(fakeHome, "secret.json");
    fs.writeFileSync(realSecret, JSON.stringify(liveSnap), "utf8");
    fs.symlinkSync(realSecret, path.join(sessionsDir, "symlink-snap.json"));
    const trDir = path.join(agentDir, "desktop", "thiscloud-transcribe", "remote-sess-1");
    fs.mkdirSync(trDir, { recursive: true });
    fs.writeFileSync(
      path.join(trDir, "job1.json"),
      JSON.stringify({
        schema: "thiscloud.transcribe-job/v1",
        jobId: "job1",
        sessionId: "remote-sess-1",
        fileName: "audio.ogg",
        status: "transcribing",
        percent: 42,
      }),
      "utf8",
    );
    const pollCmd2 = mod.buildRemoteFeedPollCommand({ includeHeavy: true });
    const stdout2 = execFileSync(pollCmd2.command, pollCmd2.args, {
      encoding: "utf8",
      env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome },
    });
    const parsed2 = mod.parseRemoteFeedPollOutput(stdout2, "192.168.71.2");
    assert.equal(parsed2.snapshots.length, 1, "symlinked snapshot file must be skipped");
    assert.equal(parsed2.transcribeBySession.get("remote-sess-1")?.length, 1);
    assert.equal(parsed2.transcribeBySession.get("remote-sess-1")[0].percent, 42);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test("TMH-72 S1/S3: createHostTransport routes local vs remote { on: machine } cleanly", async () => {
  const mod = await import("../../../mods/thiscloud-gentle-panel/core/host-transport.js");
  const calls = [];
  const transport = mod.createHostTransport({
    machine: "192.168.71.2",
    readTextFile: async (p, opts) => {
      calls.push({ fn: "read", p, opts });
      return '{"ok":true}';
    },
    writeTextFile: async () => {
      throw new Error("local writeTextFile must NOT be called for remote machine");
    },
    exec: async (cmd, args, opts) => {
      calls.push({ fn: "exec", cmd, args, opts });
      return { code: 0, stdout: "", stderr: "" };
    },
  });

  assert.equal(transport.isRemote, true);
  assert.equal(await transport.readText("/home/u/.gentle-shell/agent/models.json"), '{"ok":true}');
  assert.deepEqual(calls[0], {
    fn: "read",
    p: "/home/u/.gentle-shell/agent/models.json",
    opts: { on: "192.168.71.2" },
  });

  await transport.writeTextAtomic("/home/u/.gentle-shell/agent/desktop/inbox/s1/a1.json", '{"a":1}\n', {
    requireParentDir: true,
    maxBytes: 16384,
  });
  assert.equal(calls[1].fn, "exec");
  assert.equal(calls[1].cmd, "node");
  assert.equal(calls[1].opts.on, "192.168.71.2");
});

test("TMH-72 S2/S3: main.js enables remote fetchTerminalMeta, remote polling isolation, remote model catalog, and remote panel-state sync", () => {
  const mainSrc = fs.readFileSync(path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/main.js"), "utf8");
  assert.match(mainSrc, /buildRemoteFeedPollCommand/);
  assert.match(mainSrc, /createHostTransport/);
  assert.doesNotMatch(
    mainSrc,
    /if\s*\(\s*!terminal\s*\|\|\s*terminal\.includes\("\/"\)\s*\)\s*return\s+null/,
    "fetchTerminalMeta must support remote machine/terminal addresses",
  );

  // Remote panel-state sync in thiscloud-tabs writes atomically on remote machine with bare terminal IDs
  const payload = buildHerdrPanelState({
    activeSpaceId: "192.168.71.2/sp1",
    activePanel: "gentle-shell",
    spacesList: [{ id: "192.168.71.2/sp1", machine: "192.168.71.2", tabs: [{ id: "192.168.71.2/tb1" }] }],
    panesList: [
      {
        pane: "192.168.71.2/p9",
        tab: "192.168.71.2/tb1",
        terminal: "192.168.71.2/t4",
        app: "gentle-shell",
        program: { key: "gentle-shell", agent: true },
      },
    ],
    savedPanelsMap: { "192.168.71.2/sp1": "gentle-shell" },
    composerActive: true,
    railVisible: true,
    cleanSessionScreen: true,
    machineFilter: "192.168.71.2",
  });
  assert.equal(payload.panelByTerminal["t4"], "gentle-shell", "remote panel-state must include bare terminal ID for remote TUI");
  assert.equal(payload.composerByTerminal["t4"], true, "remote composer state must include bare terminal ID");
  assert.equal(payload.panelByPane["p9"], "gentle-shell", "remote panel-state must include bare pane ID");

  const syncCmd = buildRemotePanelStateSyncCommand(JSON.stringify(payload));
  assert.equal(syncCmd.command, "node");

  // Verify remote panel-state sync script expands ~/ in config.json, refuses symlinks, and writes atomically
  const fakeRemoteHome = fs.mkdtempSync(path.join(os.tmpdir(), "tmh72-panel-sync-"));
  try {
    const remoteAgentDir = path.join(fakeRemoteHome, ".gentle-shell", "agent");
    const customTildeDir = path.join(fakeRemoteHome, ".custom-gentle", "agent");
    fs.mkdirSync(remoteAgentDir, { recursive: true });
    fs.mkdirSync(customTildeDir, { recursive: true });
    fs.writeFileSync(
      path.join(fakeRemoteHome, ".gentle-shell", "config.json"),
      JSON.stringify({ home: "~/.custom-gentle/agent" }),
      "utf8",
    );
    execFileSync(syncCmd.command, syncCmd.args, {
      encoding: "utf8",
      env: { ...process.env, HOME: fakeRemoteHome, USERPROFILE: fakeRemoteHome },
    });
    const writtenPath = path.join(remoteAgentDir, "desktop", "herdr-panel-state.json");
    const tildeWrittenPath = path.join(customTildeDir, "desktop", "herdr-panel-state.json");
    assert.equal(fs.existsSync(writtenPath), true, "remote sync must write herdr-panel-state.json");
    assert.equal(fs.existsSync(tildeWrittenPath), true, "remote sync must expand ~/ in config.json");
    const written = JSON.parse(fs.readFileSync(writtenPath, "utf8"));
    assert.equal(written.composerByTerminal["t4"], true);
    assert.equal(written.panelByPane["p9"], "gentle-shell");
  } finally {
    fs.rmSync(fakeRemoteHome, { recursive: true, force: true });
  }

  // Verify strict per-machine isolation & inFlight dedup seams in main.js and thiscloud-tabs/main.js
  const tabsMainSrc = fs.readFileSync(path.join(REPO_ROOT, "mods/thiscloud-tabs/main.js"), "utf8");
  assert.match(tabsMainSrc, /lastRemotePanelStateSigByMachine/);
  assert.match(tabsMainSrc, /if\s*\(res\s*&&\s*res\.code\s*===\s*0\)/);
  assert.match(mainSrc, /getFeedBucketForMachine/);
  assert.match(mainSrc, /scheduleRemoteRefresh/);
  assert.match(mainSrc, /bucket\.pendingForce\s*=\s*true/);
  assert.match(mainSrc, /parseMachineFromAddress\(termId\)\s*!==\s*targetMachine/);
  assert.match(mainSrc, /buildNodeFindBundledGentleAiCommand/);
  assert.match(mainSrc, /machine:\s*settingsModal\.machine/);
  assert.match(mainSrc, /machine:\s*sm\.machine\s*\?\?\s*null/);
  assert.match(mainSrc, /const railFallbackMcp = ctx\.machine \? \[\] : this\.fallbackMcpServers/);
  assert.match(mainSrc, /liveStepsById:\s*ctx\.machine \? new Map\(\) : this\.agentLiveSteps/);
  assert.match(mainSrc, /historicalTasks:\s*ctx\.machine \? \[\] : this\.historicalTasks/);
  assert.doesNotMatch(mainSrc, /local desktop feeds apply to local sessions/);
});

test("TMH-72 S4: bundled Windows gentle-ai.exe paths from windows-enterprise-readiness.md are discovered with semver ordering & LOCALAPPDATA", async () => {
  const plat = await import("../../../mods/thiscloud-gentle-panel/core/platform-exec.js");
  const fakeWinHome = fs.mkdtempSync(path.join(os.tmpdir(), "tmh72-win-bundled-"));
  const fakeLocalAppData = fs.mkdtempSync(path.join(os.tmpdir(), "tmh72-win-localappdata-"));
  try {
    const oldExe = path.join(
      fakeLocalAppData,
      "gentle-shell",
      "versions",
      "9.9.9",
      "node_modules",
      "gentle-pi",
      ".gentle-ai",
      "1.2.3",
      "gentle-ai.exe",
    );
    const newExe = path.join(
      fakeLocalAppData,
      "gentle-shell",
      "versions",
      "10.0.1",
      "node_modules",
      "gentle-pi",
      ".gentle-ai",
      "1.10.0",
      "gentle-ai.exe",
    );
    fs.mkdirSync(path.dirname(oldExe), { recursive: true });
    fs.mkdirSync(path.dirname(newExe), { recursive: true });
    fs.writeFileSync(oldExe, "MZ", "utf8");
    fs.writeFileSync(newExe, "MZ", "utf8");

    const findCmd = plat.buildNodeFindBundledGentleAiCommand(fakeWinHome);
    assert.equal(findCmd.command, "node");
    const found = execFileSync(findCmd.command, findCmd.args, {
      encoding: "utf8",
      env: { ...process.env, LOCALAPPDATA: fakeLocalAppData },
    }).trim();
    assert.equal(
      found.replace(/\\/g, "/"),
      newExe.replace(/\\/g, "/"),
      "numeric semver ordering must pick 10.0.1 over 9.9.9 and honor LOCALAPPDATA",
    );
  } finally {
    fs.rmSync(fakeWinHome, { recursive: true, force: true });
    fs.rmSync(fakeLocalAppData, { recursive: true, force: true });
  }
});

test("TMH-78 S1: buildLocalImagesToBase64Command encodes local images cross-platform without leaking local paths", async () => {
  const plat = await import("../../../mods/thiscloud-gentle-panel/core/platform-exec.js");
  assert.equal(typeof plat.buildLocalImagesToBase64Command, "function");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tmh78-local-img-"));
  try {
    const pngPath = path.join(tmpDir, "clip.png");
    const fakePng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    fs.writeFileSync(pngPath, fakePng);
    const missingPath = path.join(tmpDir, "missing.png");

    const cmd = plat.buildLocalImagesToBase64Command([
      { id: "Imagen 1", name: "portapapeles.png", path: pngPath, mimeType: "image/png" },
      { id: "Imagen 2", name: "missing.png", path: missingPath, mimeType: "image/png" },
    ]);
    assert.equal(cmd.command, "node");
    const stdout = execFileSync(cmd.command, cmd.args, { encoding: "utf8" });
    const parsed = JSON.parse(stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.images.length, 1);
    assert.equal(parsed.images[0].id, "Imagen 1");
    assert.equal(parsed.images[0].name, "portapapeles.png");
    assert.equal(parsed.images[0].mimeType, "image/png");
    assert.equal(parsed.images[0].data, fakePng.toString("base64"));
    assert.equal("path" in parsed.images[0], false, "encoded remote image must omit unreachable local path");
    assert.equal(parsed.failed.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("TMH-78 S1: createHostTransport streams large (> 20 KiB base64) payloads via chunked atomic writes on POSIX remotes too", async () => {
  const mod = await import("../../../mods/thiscloud-gentle-panel/core/host-transport.js");
  const fakeRemote = fs.mkdtempSync(path.join(os.tmpdir(), "tmh78-remote-posix-"));
  try {
    const inboxDir = path.join(fakeRemote, ".gentle-shell", "agent", "desktop", "thiscloud-inbox", "sess-remote-1");
    fs.mkdirSync(inboxDir, { recursive: true, mode: 0o700 });
    const targetFile = path.join(inboxDir, "act_large_img.json");
    const largePayload = JSON.stringify({
      schema: "thiscloud.composer-submit/v1",
      id: "act_large_img",
      sessionId: "sess-remote-1",
      text: "que ves en la imagen?",
      images: [{ id: "Imagen 1", name: "portapapeles.png", mimeType: "image/png", data: "A".repeat(120_000) }],
    });

    const execCalls = [];
    const transport = mod.createHostTransport({
      machine: "debian-server",
      readTextFile: async () => "",
      writeTextFile: async () => {
        throw new Error("local writeTextFile must not be used for remote machine");
      },
      exec: async (cmd, args, opts) => {
        execCalls.push({ cmd, args, opts });
        const stdout = execFileSync(cmd, args, { encoding: "utf8" });
        return { code: 0, stdout, stderr: "" };
      },
    });

    await transport.writeTextFileCompat(targetFile, largePayload, null);
    assert.ok(
      execCalls.length >= 3,
      `large POSIX remote payload must stream across chunked temp writes + atomic rename, got ${execCalls.length} exec calls`,
    );
    assert.equal(fs.readFileSync(targetFile, "utf8"), largePayload);
    const mode = fs.statSync(targetFile).mode & 0o777;
    assert.equal(mode, 0o600, "chunked remote file must be 0600");

    // createOnly must still reject overwriting an existing target file on chunked POSIX writes
    await assert.rejects(
      () => transport.writeTextFileCompat(targetFile, largePayload, null),
      /already_exists|remote_rename_failed/i,
    );

    // Exact maxBytes (16384 bytes -> padded base64 ending in ==) must NOT falsely trigger too_large
    const exact16k = "B".repeat(16384);
    const exactTarget = path.join(inboxDir, "act_exact_16k.json");
    await transport.writeTextAtomic(exactTarget, exact16k, { maxBytes: 16384, expected: null });
    assert.equal(fs.readFileSync(exactTarget, "utf8").length, 16384);
    await assert.rejects(
      () => transport.writeTextAtomic(path.join(inboxDir, "act_over_16k.json"), `${exact16k}!`, { maxBytes: 16384, expected: null }),
      /too_large/,
    );

    // Symlink target must be rejected with unsafe_file on chunked write
    const symTarget = path.join(inboxDir, "act_symlink.json");
    fs.symlinkSync(exactTarget, symTarget);
    await assert.rejects(
      () => transport.writeTextAtomic(symTarget, largePayload, { expected: undefined }),
      /unsafe_file|remote_rename_failed/i,
    );

    // Missing parent dir with requireParentDir=true must fail with no_inbox and not create dir
    const missingDirFile = path.join(fakeRemote, ".gentle-shell", "agent", "desktop", "inbox", "missing-sess", "act_big.json");
    await assert.rejects(
      () => transport.writeTextAtomic(missingDirFile, exact16k, { requireParentDir: true, maxBytes: 16384, expected: null }),
      /no_inbox|remote_chunk_write_failed/i,
    );
    assert.equal(fs.existsSync(path.dirname(missingDirFile)), false);
  } finally {
    fs.rmSync(fakeRemote, { recursive: true, force: true });
  }
});
