import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  STACK_UPDATE_RUN_SCHEMA,
  buildPlannedSteps,
  buildUpdaterEnv,
  checkActiveRunLock,
  computeRunProgressPercent,
  deriveFinalRunStatus,
  discoverExtraHomes,
  extractCommitShaFromVersion,
  parseUpdatedPackagesFromOutput,
  runStackUpdate,
  scrubLogLine,
} from "./herdr-stack-updater.mjs";

function makeTempWorkspace(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("pure helpers scrub secrets/ANSI, parse updated packages, compute progress, and derive final status", () => {
  assert.equal(scrubLogLine("\u001b[32mOK\u001b[0m Bearer supersecret12345"), "OK Bearer [redacted]");
  assert.equal(scrubLogLine("token=abc123456"), "token=[redacted]");
  assert.equal(extractCommitShaFromVersion("5.3.0-main.06493d3ba132"), "06493d3ba132");
  assert.equal(extractCommitShaFromVersion("3.7.3-main.b5356a1"), "b5356a1");
  assert.equal(extractCommitShaFromVersion("1.10.0"), null);

  const pkgs = parseUpdatedPackagesFromOutput(
    [
      "Updating npm:pi-btw...",
      "Updated 1 package:",
      "  npm:pi-btw 0.8.1 -> 0.10.1",
      "  git:github.com/org/ext 1.0.0 → 1.2.0",
    ].join("\n"),
    "work",
  );
  assert.deepEqual(pkgs, [
    { name: "npm:pi-btw", from: "0.8.1", to: "0.10.1", home: "work" },
    { name: "git:github.com/org/ext", from: "1.0.0", to: "1.2.0", home: "work" },
  ]);

  assert.equal(computeRunProgressPercent([]), 0);
  assert.equal(
    computeRunProgressPercent([
      { status: "ok" },
      { status: "running" },
      { status: "pending" },
      { status: "pending" },
    ]),
    36,
  );
  assert.equal(
    computeRunProgressPercent([
      { status: "ok" },
      { status: "failed" },
      { status: "skipped" },
    ]),
    100,
  );

  assert.equal(deriveFinalRunStatus([{ status: "ok" }, { status: "skipped" }]), "completed");
  assert.equal(deriveFinalRunStatus([{ status: "ok" }, { status: "failed" }]), "completed_with_errors");
  assert.equal(deriveFinalRunStatus([{ status: "failed" }, { status: "skipped" }]), "failed");
});

test("buildPlannedSteps builds deterministic steps for all, gentle-shell, and engram scopes", () => {
  const allSteps = buildPlannedSteps({
    scope: "all",
    extraHomes: ["/home/tester/.gentle-shell-work/agent"],
  });
  assert.deepEqual(
    allSteps.map((s) => s.id),
    [
      "engram-backup",
      "engram-build",
      "engram-restart",
      "gentle-shell-upgrade",
      "gentle-shell-update",
      "home-default-setup",
      "home-extra-0",
      "gentle-ai-sync",
      "finalize-versions",
    ],
  );
  assert.match(allSteps[6].label, /work/i);

  const shellOnly = buildPlannedSteps({ scope: "gentle-shell" });
  assert.equal(shellOnly.some((s) => s.id.startsWith("engram-")), false);
  assert.equal(shellOnly[0].id, "gentle-shell-upgrade");

  const engramOnly = buildPlannedSteps({ scope: "engram" });
  assert.deepEqual(
    engramOnly.map((s) => s.id),
    ["engram-backup", "engram-build", "engram-restart", "finalize-versions"],
  );
});

test("checkActiveRunLock blocks concurrent live PID and ignores dead or stale runs", () => {
  const dir = makeTempWorkspace("herdr-upd-lock-");
  try {
    const stateFile = path.join(dir, "current-run.json");
    const now = Date.now();
    fs.writeFileSync(
      stateFile,
      JSON.stringify({
        schema: STACK_UPDATE_RUN_SCHEMA,
        runId: "upd_live",
        pid: 999999,
        status: "running",
        startedAt: new Date(now - 5000).toISOString(),
        updatedAt: new Date(now - 1000).toISOString(),
      }),
    );

    const live = checkActiveRunLock(stateFile, now, (pid) => pid === 999999);
    assert.equal(live.locked, true);
    assert.equal(live.runId, "upd_live");

    const dead = checkActiveRunLock(stateFile, now, () => false);
    assert.equal(dead.locked, false);

    // Stale (>30min) is ignored even if PID check returns true
    const stale = checkActiveRunLock(stateFile, now + 35 * 60 * 1000, () => true);
    assert.equal(stale.locked, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("runStackUpdate executes full happy path, writes 0600 atomic JSON, parses packages & release notes", async () => {
  const dir = makeTempWorkspace("herdr-upd-happy-");
  try {
    const homeDir = path.join(dir, "home");
    const workTmp = path.join(dir, "worktmp");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    const extraHome = path.join(homeDir, ".gentle-shell-work", "agent");
    const fakeBinDir = path.join(dir, "bin");
    const fakeEngramBin = path.join(fakeBinDir, "engram");
    const jitiDir = path.join(homeDir, ".cache", "pi-tmp", "jiti");

    fs.mkdirSync(path.join(homeDir, ".engram"), { recursive: true });
    fs.mkdirSync(path.join(homeDir, ".gentle-shell", "agent"), { recursive: true });
    fs.mkdirSync(path.join(homeDir, ".pi", "gentle-ai"), { recursive: true });
    fs.mkdirSync(extraHome, { recursive: true });
    fs.mkdirSync(fakeBinDir, { recursive: true });
    fs.mkdirSync(jitiDir, { recursive: true });
    fs.mkdirSync(workTmp, { recursive: true });
    fs.writeFileSync(path.join(homeDir, ".engram", "engram.db"), "mock-sqlite");
    fs.writeFileSync(fakeEngramBin, "#!/bin/sh\necho ok\n", { mode: 0o755 });
    fs.writeFileSync(path.join(jitiDir, "stale.js"), "old");
    fs.writeFileSync(
      path.join(homeDir, ".gentle-shell", "config.json"),
      JSON.stringify({ provisioned: { [extraHome]: { ok: true } } }),
    );
    fs.writeFileSync(
      path.join(homeDir, ".pi", "gentle-ai", "channel.json"),
      JSON.stringify({ channel: "main", shellCommit: "25e0b0df1f88", gentleAiCommit: "450e10feaf35" }),
    );

    assert.deepEqual(discoverExtraHomes(homeDir), [extraHome]);

    let upgraded = false;
    const calls = [];
    const execCmd = async (cmd, args = [], opts = {}) => {
      calls.push([cmd, ...args].join(" "));
      if (cmd === "gentle-shell" && args[0] === "--version") {
        const ver = upgraded ? "5.3.0-main.06493d3ba132" : "5.2.1-main.25e0b0df1f88";
        return { code: 0, stdout: JSON.stringify({ gentleShell: ver, pi: "1.10.0" }) + "\n", stderr: "" };
      }
      if (cmd === "gentle-ai" && args[0] === "--version") {
        return { code: 0, stdout: "gentle-ai 5.1.0\n", stderr: "" };
      }
      if (cmd === "engram" && args[0] === "--version") {
        return { code: 0, stdout: upgraded ? "engram 3.7.3-main.b5356a1\n" : "engram 3.7.3-main.11521f4\n", stderr: "" };
      }
      if (cmd === "which" && args[0] === "engram") {
        return { code: 0, stdout: `${fakeEngramBin}\n`, stderr: "" };
      }
      if (cmd === "which" && args[0] === "sqlite3") {
        return { code: 0, stdout: "/usr/bin/sqlite3\n", stderr: "" };
      }
      if (cmd === "which" && args[0] === "gentle-ai") {
        return { code: 0, stdout: "/usr/bin/gentle-ai\n", stderr: "" };
      }
      if (cmd === "sqlite3" && String(args[1]).startsWith(".backup")) {
        return { code: 0, stdout: "", stderr: "" };
      }
      if (cmd === "sqlite3" && args[1] === "PRAGMA integrity_check;") {
        return { code: 0, stdout: "ok\n", stderr: "" };
      }
      if (cmd === "git" && args[0] === "clone") {
        fs.mkdirSync(path.join(args[args.length - 1], ".git"), { recursive: true });
        return { code: 0, stdout: "Cloned\n", stderr: "" };
      }
      if (cmd === "git" && args.includes("rev-parse")) {
        return { code: 0, stdout: "b5356a1\n", stderr: "" };
      }
      if (cmd === "git" && args.includes("describe")) {
        return { code: 0, stdout: "v3.7.3\n", stderr: "" };
      }
      if (cmd === "go" && args[0] === "build") {
        const outIdx = args.indexOf("-o");
        const outBin = args[outIdx + 1];
        fs.writeFileSync(outBin, "#!/bin/sh\necho engram 3.7.3-main.b5356a1\n", { mode: 0o755 });
        return { code: 0, stdout: "", stderr: "" };
      }
      if (cmd.includes("engram-main-")) {
        return { code: 0, stdout: "engram 3.7.3-main.b5356a1\n", stderr: "" };
      }
      if (cmd === "systemctl" && args.includes("list-unit-files")) {
        return { code: 0, stdout: "engram-serve.service enabled\n", stderr: "" };
      }
      if (cmd === "systemctl" && args.includes("restart")) {
        return { code: 0, stdout: "", stderr: "" };
      }
      if (cmd === "curl" && args.includes("http://127.0.0.1:7437/health")) {
        return { code: 0, stdout: '{"ok":true}', stderr: "" };
      }
      if (cmd === "curl" && args.some((a) => String(a).includes("api.github.com/repos/"))) {
        return {
          code: 0,
          stdout: JSON.stringify({
            ahead_by: 2,
            commits: [
              { sha: "aaaaaaa1111111", commit: { message: "fix: primer cambio\ncuerpo", author: { date: "2026-12-14T10:00:00Z" } } },
              { sha: "bbbbbbb2222222", commit: { message: "feat: segundo cambio", author: { date: "2026-12-15T01:00:00Z" } } },
            ],
          }),
          stderr: "",
        };
      }
      if (cmd === "gentle-shell" && args[0] === "upgrade") {
        upgraded = true;
        fs.writeFileSync(
          path.join(homeDir, ".pi", "gentle-ai", "channel.json"),
          JSON.stringify({ channel: "main", shellCommit: "06493d3ba132", gentleAiCommit: "16285a75b005" }),
        );
        opts.onOutput?.("Updated to the latest main: Gentle Shell 06493d3ba132, Gentle AI 16285a75b005.\n");
        return { code: 0, stdout: "Updated\n", stderr: "" };
      }
      if (cmd === "gentle-shell" && args.includes("--extensions")) {
        const out = "Updated 1 package:\n  npm:pi-btw 0.8.1 -> 0.10.1\n";
        opts.onOutput?.(out);
        return { code: 0, stdout: out, stderr: "" };
      }
      return { code: 0, stdout: "ok\n", stderr: "" };
    };

    const res = await runStackUpdate(
      { scope: "all", homeDir, tmpDir: workTmp, logDir, stateFile },
      { execCmd, sleep: async () => {} },
    );

    assert.equal(res.ok, true);
    assert.equal(res.status, "completed");
    assert.equal(res.exitCode, 0);
    assert.equal(res.state.percent, 100);
    assert.equal(res.state.failedSteps.length, 0);
    assert.equal(res.state.beforeVersions.gentleShell, "5.2.1-main.25e0b0df1f88");
    assert.equal(res.state.afterVersions.gentleShell, "5.3.0-main.06493d3ba132");
    assert.equal(res.state.packagesUpdated.length, 2);
    assert.equal(res.state.packagesUpdated[0].name, "npm:pi-btw");
    assert.equal(res.state.releaseNotes.gentleShell.commits.length, 2);
    assert.equal(res.state.releaseNotes.gentleShell.commits[0].subject, "feat: segundo cambio");
    assert.equal(fs.existsSync(jitiDir), false, "jiti cache must be cleared");
    assert.equal(fs.existsSync(stateFile), true);
    const mode = fs.statSync(stateFile).mode & 0o777;
    assert.equal(mode, 0o600);
    assert.equal(calls.some((c) => c.includes("gentle-shell upgrade --channel main")), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("runStackUpdate handles partial failure cleanly (backup fails -> skips build/restart, continues gentle-shell -> completed_with_errors)", async () => {
  const dir = makeTempWorkspace("herdr-upd-partial-");
  try {
    const homeDir = path.join(dir, "home");
    const workTmp = path.join(dir, "worktmp");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    const fakeBin = path.join(dir, "engram");
    fs.mkdirSync(path.join(homeDir, ".engram"), { recursive: true });
    fs.mkdirSync(workTmp, { recursive: true });
    fs.writeFileSync(path.join(homeDir, ".engram", "engram.db"), "mock-db");
    fs.writeFileSync(fakeBin, "#!/bin/sh\n", { mode: 0o755 });

    const execCmd = async (cmd, args = []) => {
      if (cmd === "which" && args[0] === "engram") return { code: 0, stdout: `${fakeBin}\n`, stderr: "" };
      if (cmd === "which" && args[0] === "sqlite3") return { code: 0, stdout: "/usr/bin/sqlite3\n", stderr: "" };
      if (cmd === "sqlite3" && String(args[1]).startsWith(".backup")) {
        return { code: 1, stdout: "", stderr: "Error: database is locked" };
      }
      if (cmd === "gentle-shell" && args[0] === "--version") {
        return { code: 0, stdout: '{"gentleShell":"5.3.0-main.06493d3ba132","pi":"1.10.0"}\n', stderr: "" };
      }
      if (cmd === "which" && args[0] === "gentle-ai") return { code: 1, stdout: "", stderr: "" };
      return { code: 0, stdout: "ok\n", stderr: "" };
    };

    const res = await runStackUpdate(
      { scope: "all", homeDir, tmpDir: workTmp, logDir, stateFile, extraHomes: [] },
      { execCmd, sleep: async () => {} },
    );

    assert.equal(res.ok, false);
    assert.equal(res.status, "completed_with_errors");
    assert.equal(res.exitCode, 1);
    const byId = Object.fromEntries(res.state.steps.map((s) => [s.id, s]));
    assert.equal(byId["engram-backup"].status, "failed");
    assert.match(byId["engram-backup"].errorSnippet, /database is locked/);
    assert.equal(byId["engram-build"].status, "skipped");
    assert.equal(byId["engram-restart"].status, "skipped");
    assert.equal(byId["gentle-shell-upgrade"].status, "ok");
    assert.equal(res.state.failedSteps.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("runStackUpdate refuses concurrent run with exitCode 42 when active lock is alive", async () => {
  const dir = makeTempWorkspace("herdr-upd-concurrent-");
  try {
    const stateFile = path.join(dir, "current-run.json");
    fs.writeFileSync(
      stateFile,
      JSON.stringify({
        schema: STACK_UPDATE_RUN_SCHEMA,
        runId: "upd_active",
        pid: 424242,
        status: "running",
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    );

    const res = await runStackUpdate(
      { scope: "all", homeDir: dir, tmpDir: dir, logDir: dir, stateFile },
      { isProcessAlive: (pid) => pid === 424242 },
    );
    assert.equal(res.ok, false);
    assert.equal(res.code, "already_running");
    assert.equal(res.exitCode, 42);
    assert.equal(res.activePid, 424242);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("buildUpdaterEnv enriches stripped GUI PATH with PNPM_HOME/bin, pnpm rc global-bin-dir, and user toolchains", () => {
  const dir = makeTempWorkspace("herdr-upd-env-");
  try {
    const homeDir = path.join(dir, "home");
    const pnpmHome = path.join(homeDir, ".local", "share", "pnpm");
    const pnpmBin = path.join(pnpmHome, "bin");
    const customPnpmBin = path.join(homeDir, "custom-pnpm-bin");
    const goBin = path.join(homeDir, "go", "bin");
    fs.mkdirSync(pnpmBin, { recursive: true });
    fs.mkdirSync(customPnpmBin, { recursive: true });
    fs.mkdirSync(goBin, { recursive: true });
    fs.mkdirSync(path.join(homeDir, ".config", "pnpm"), { recursive: true });
    fs.writeFileSync(
      path.join(homeDir, ".config", "pnpm", "rc"),
      "global-bin-dir=~/custom-pnpm-bin\n",
    );

    const enriched = buildUpdaterEnv({ PATH: "/usr/bin:/bin" }, homeDir);
    const parts = enriched.PATH.split(path.delimiter);
    assert.equal(enriched.PNPM_HOME, pnpmHome);
    assert.equal(parts.includes(pnpmBin), true, "PATH must include ~/.local/share/pnpm/bin");
    assert.equal(parts.includes(customPnpmBin), true, "PATH must include global-bin-dir from pnpm rc");
    assert.equal(parts.includes(goBin), true, "PATH must include ~/go/bin");
    // Must preserve original PATH entries first and avoid duplicates
    assert.equal(parts[0], "/usr/bin");
    assert.equal(new Set(parts).size, parts.length);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-36: runStackUpdate streams partial chunks and flushes live output while a step is running", async () => {
  const dir = makeTempWorkspace("herdr-upd-stream-");
  try {
    const stateFile = path.join(dir, "current-run.json");
    const logDir = path.join(dir, "logs");
    let midStepSnapshot = null;

    const res = await runStackUpdate(
      { scope: "gentle-shell", homeDir: dir, tmpDir: dir, logDir, stateFile, extraHomes: [] },
      {
        sleep: async () => {},
        execCmd: async (cmd, args, opts = {}) => {
          if (cmd === "gentle-shell" && args[0] === "--version") {
            return { code: 0, stdout: JSON.stringify({ gentleShell: "5.3.0-main.aaaa111", pi: "1.10.0" }), stderr: "" };
          }
          if (cmd === "gentle-ai" && args[0] === "--version") {
            return { code: 0, stdout: "gentle-ai 5.1.0\n", stderr: "" };
          }
          if (cmd === "engram" && args[0] === "--version") {
            return { code: 0, stdout: "engram 3.7.3-main.bbbb222\n", stderr: "" };
          }
          if (cmd === "gentle-shell" && args[0] === "upgrade") {
            // Emit split chunks quickly inside the throttle window, then pause >300ms so trailing flush must fire!
            opts.onOutput?.("Downloading package ");
            opts.onOutput?.("chunk-1\n");
            opts.onOutput?.("Installing streamed line 2\n");
            await new Promise((r) => setTimeout(r, 340));
            midStepSnapshot = JSON.parse(fs.readFileSync(stateFile, "utf8"));
            return { code: 0, stdout: "Updated OK\n", stderr: "" };
          }
          return { code: 0, stdout: "ok\n", stderr: "" };
        },
      },
    );

    assert.equal(res.ok, true);
    assert.ok(midStepSnapshot, "state file should be flushed while upgrade step is still running");
    assert.equal(midStepSnapshot.status, "running");
    assert.equal(
      midStepSnapshot.recentLogLines.some((l) => l.includes("Downloading package chunk-1")),
      true,
      "partial chunk must be assembled into a complete streamed line",
    );
    assert.equal(
      midStepSnapshot.recentLogLines.some((l) => l.includes("Installing streamed line 2")),
      true,
      "trailing-edge flush must persist lines emitted inside the throttle window",
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
