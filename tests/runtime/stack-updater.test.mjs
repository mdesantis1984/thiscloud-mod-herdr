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
  checkExtensionPackageUpdates,
  compareSemver,
  computeRunProgressPercent,
  deriveFinalRunStatus,
  discoverExtraHomes,
  extractCommitShaFromVersion,
  parsePiPackageSource,
  parseUpdatedPackagesFromOutput,
  runStackUpdate,
  scrubLogLine,
} from "../../runtime/herdr-stack-updater.mjs";
import {
  DISMISSED_STACK_RUN_SHARED_KEY,
  buildStackUpdateRunViewModel,
  buildStackUpdatesViewModel,
  isStackUpdateRunVisible,
  markStackUpdateRunDismissedJson,
  parseExtensionPackageUpdatesJson,
  parseStackUpdateRunState,
  resolveLatestUpdateLogForProduct,
} from "../../mods/thiscloud-gentle-panel/features/settings/stack-updates-model.js";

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
      {
        execCmd,
        sleep: async () => {},
        resolveBinary: (bin) => {
          if (bin === "engram") return fakeEngramBin;
          if (bin === "sqlite3") return "/usr/bin/sqlite3";
          if (bin === "gentle-ai") return "/usr/bin/gentle-ai";
          if (bin === "go" || bin === "git") return `/usr/bin/${bin}`;
          return "";
        },
      },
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
      {
        execCmd,
        sleep: async () => {},
        resolveBinary: (bin) => {
          if (bin === "engram") return fakeBin;
          if (bin === "sqlite3") return "/usr/bin/sqlite3";
          return "";
        },
      },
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

test("TMH-43: buildPlannedSteps and stack-updates-model support thiscloud-mod scope", () => {
  const modSteps = buildPlannedSteps({ scope: "thiscloud-mod" });
  assert.deepEqual(
    modSteps.map((s) => s.id),
    ["mod-git-sync", "mod-install", "mod-herdr-check", "finalize-versions"],
  );

  const parsed = parseStackUpdateRunState(
    JSON.stringify({
      schema: STACK_UPDATE_RUN_SCHEMA,
      runId: "upd_mod_1",
      pid: 1234,
      scope: "thiscloud-mod",
      status: "completed",
      startedAt: "2026-12-15T20:00:00.000Z",
      finishedAt: "2026-12-15T20:00:08.000Z",
      percent: 100,
      beforeVersions: { thiscloudMod: "0.5.0 · 1530c66" },
      afterVersions: { thiscloudMod: "0.5.0 · 75d383a" },
      steps: modSteps.map((s) => ({ ...s, status: "ok", exitCode: 0 })),
      recentLogLines: ["installed mods/thiscloud-gentle-panel"],
    }),
  );
  assert.equal(parsed?.scope, "thiscloud-mod");

  const vm = buildStackUpdateRunViewModel(parsed);
  assert.equal(vm.scope, "thiscloud-mod");
  assert.match(vm.title, /Thiscloud Mod/i);
  assert.deepEqual(vm.versionDiffs, [
    {
      label: "Thiscloud Mod",
      before: "0.5.0 · 1530c66",
      after: "0.5.0 · 75d383a",
      changed: true,
    },
  ]);
});

test("TMH-43: runStackUpdate scope thiscloud-mod skips git pull cleanly when branch has no upstream and still installs/verifies", async () => {
  const dir = makeTempWorkspace("herdr-upd-mod-noupstream-");
  try {
    const repoRoot = path.join(dir, "repo");
    const targetDir = path.join(dir, "herdr-app");
    const stateFile = path.join(dir, "current-run.json");
    const logDir = path.join(dir, "logs");
    fs.mkdirSync(path.join(repoRoot, ".git"), { recursive: true });
    fs.mkdirSync(path.join(repoRoot, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, "package.json"), JSON.stringify({ version: "0.5.0" }));
    fs.writeFileSync(path.join(repoRoot, "scripts", "install.mjs"), "// stub\n");
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(
      path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"),
      JSON.stringify({ version: "0.5.0", commit: "1530c66", repoRoot }),
    );

    const calls = [];
    let installed = false;
    const res = await runStackUpdate(
      { scope: "thiscloud-mod", repoRoot, targetDir, homeDir: dir, tmpDir: dir, logDir, stateFile, extraHomes: [] },
      {
        sleep: async () => {},
        execCmd: async (cmd, args, opts = {}) => {
          calls.push([cmd, ...args]);
          if (cmd === "git" && args.includes("rev-parse") && args.includes("--is-inside-work-tree")) {
            return { code: 0, stdout: "true\n", stderr: "" };
          }
          if (cmd === "git" && args.includes("rev-parse") && args.includes("--abbrev-ref") && args.includes("HEAD")) {
            return { code: 0, stdout: "docs/readme-cover-and-showcase\n", stderr: "" };
          }
          if (cmd === "git" && args.includes("@{u}")) {
            return { code: 128, stdout: "", stderr: "fatal: no upstream configured for branch" };
          }
          if (cmd === "git" && args.includes("--short") && args.includes("HEAD")) {
            return { code: 0, stdout: installed ? "75d383a\n" : "1530c66\n", stderr: "" };
          }
          if (cmd === "git" && args.includes("pull")) {
            throw new Error("git pull must NOT run when branch has no upstream");
          }
          if (cmd === process.execPath && args.some((a) => a.endsWith("install.mjs"))) {
            installed = true;
            fs.writeFileSync(
              path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"),
              JSON.stringify({ version: "0.5.0", commit: "75d383a", repoRoot }),
            );
            opts.onOutput?.("installed mods/thiscloud-gentle-panel\n");
            return { code: 0, stdout: "installed\n", stderr: "" };
          }
          if (cmd === "herdr-app" && args[0] === "check") {
            opts.onOutput?.(`check passed: ${args[1]}\n`);
            return { code: 0, stdout: "check passed\n", stderr: "" };
          }
          return { code: 0, stdout: "", stderr: "" };
        },
      },
    );

    assert.equal(res.ok, true);
    assert.equal(res.status, "completed");
    assert.equal(res.state.scope, "thiscloud-mod");
    assert.equal(res.state.steps.find((s) => s.id === "mod-git-sync")?.status, "skipped");
    assert.equal(res.state.steps.find((s) => s.id === "mod-install")?.status, "ok");
    assert.equal(res.state.steps.find((s) => s.id === "mod-herdr-check")?.status, "ok");
    assert.equal(res.state.beforeVersions?.thiscloudMod, "0.5.0 · 1530c66");
    assert.equal(res.state.afterVersions?.thiscloudMod, "0.5.0 · 75d383a");
    assert.equal(calls.some((c) => c[0] === "git" && c.includes("pull")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-43: runStackUpdate scope thiscloud-mod runs git pull --ff-only when branch has clean upstream", async () => {
  const dir = makeTempWorkspace("herdr-upd-mod-pull-");
  try {
    const repoRoot = path.join(dir, "repo");
    const targetDir = path.join(dir, "herdr-app");
    const stateFile = path.join(dir, "current-run.json");
    const logDir = path.join(dir, "logs");
    fs.mkdirSync(path.join(repoRoot, ".git"), { recursive: true });
    fs.mkdirSync(path.join(repoRoot, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, "package.json"), JSON.stringify({ version: "0.5.0" }));
    fs.writeFileSync(path.join(repoRoot, "scripts", "install.mjs"), "// stub\n");
    fs.mkdirSync(targetDir, { recursive: true });

    let pulled = false;
    const res = await runStackUpdate(
      { scope: "thiscloud-mod", repoRoot, targetDir, homeDir: dir, tmpDir: dir, logDir, stateFile, extraHomes: [] },
      {
        sleep: async () => {},
        execCmd: async (cmd, args, opts = {}) => {
          if (cmd === "git" && args.includes("--is-inside-work-tree")) return { code: 0, stdout: "true\n", stderr: "" };
          if (cmd === "git" && args.includes("--abbrev-ref") && args.includes("HEAD")) return { code: 0, stdout: "develop\n", stderr: "" };
          if (cmd === "git" && args.includes("@{u}")) return { code: 0, stdout: "origin/develop\n", stderr: "" };
          if (cmd === "git" && args.includes("--porcelain")) return { code: 0, stdout: "", stderr: "" };
          if (cmd === "git" && args.includes("pull") && args.includes("--ff-only")) {
            pulled = true;
            opts.onOutput?.("Fast-forward\n");
            return { code: 0, stdout: "Fast-forward\n", stderr: "" };
          }
          if (cmd === "git" && args.includes("--short")) return { code: 0, stdout: pulled ? "abc9999\n" : "abc1111\n", stderr: "" };
          if (cmd === process.execPath && args.some((a) => a.endsWith("install.mjs"))) return { code: 0, stdout: "ok\n", stderr: "" };
          if (cmd === "herdr-app" && args[0] === "check") return { code: 0, stdout: "check passed\n", stderr: "" };
          return { code: 0, stdout: "", stderr: "" };
        },
      },
    );

    assert.equal(res.ok, true);
    assert.equal(pulled, true);
    assert.equal(res.state.steps.find((s) => s.id === "mod-git-sync")?.status, "ok");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-57: parsePiPackageSource and compareSemver mirror official Pi package rules", () => {
  assert.deepEqual(parsePiPackageSource("npm:pi-opencode-cli-bridge"), {
    type: "npm",
    source: "npm:pi-opencode-cli-bridge",
    name: "pi-opencode-cli-bridge",
    pinned: false,
  });
  assert.deepEqual(parsePiPackageSource("npm:pi-claude-bridge@0.13.3"), {
    type: "npm",
    source: "npm:pi-claude-bridge@0.13.3",
    name: "pi-claude-bridge",
    pinned: true,
  });
  assert.deepEqual(parsePiPackageSource({ source: "npm:@scope/pi-plugin" }), {
    type: "npm",
    source: "npm:@scope/pi-plugin",
    name: "@scope/pi-plugin",
    pinned: false,
  });
  assert.deepEqual(parsePiPackageSource("npm:@scope/pi-plugin@2.1.0"), {
    type: "npm",
    source: "npm:@scope/pi-plugin@2.1.0",
    name: "@scope/pi-plugin",
    pinned: true,
  });
  assert.deepEqual(parsePiPackageSource("git:github.com/oniricosistemas/mcp-sidebar"), {
    type: "git",
    source: "git:github.com/oniricosistemas/mcp-sidebar",
    name: "github.com/oniricosistemas/mcp-sidebar",
    host: "github.com",
    repoPath: "oniricosistemas/mcp-sidebar",
    pinned: false,
  });
  assert.equal(parsePiPackageSource("git:github.com/org/repo@v1.0.0").pinned, true);
  assert.equal(parsePiPackageSource("../../../../local/path").type, "local");
  assert.equal(parsePiPackageSource("/abs/local/ext").type, "local");

  assert.equal(compareSemver("0.2.31", "0.2.30") > 0, true);
  assert.equal(compareSemver("0.2.30", "0.2.30"), 0);
  assert.equal(compareSemver("0.2.29", "0.2.30") < 0, true);
  assert.equal(compareSemver("1.0.0", "1.0.0-beta.1") > 0, true);
});

test("TMH-57: checkExtensionPackageUpdates detects outdated npm and git packages across homes and skips pinned/local", async () => {
  const dir = makeTempWorkspace("herdr-ext-check-");
  try {
    const homeDir = path.join(dir, "home");
    const primary = path.join(homeDir, ".gentle-shell", "agent");
    const work = path.join(homeDir, ".gentle-shell-work", "agent");
    const vanillaPi = path.join(homeDir, ".pi", "agent");

    fs.mkdirSync(path.join(primary, "npm", "node_modules", "pi-opencode-cli-bridge"), { recursive: true });
    fs.mkdirSync(path.join(primary, "npm", "node_modules", "pi-web-access"), { recursive: true });
    fs.mkdirSync(path.join(primary, "npm", "node_modules", "pi-claude-bridge"), { recursive: true });
    fs.mkdirSync(path.join(primary, "git", "github.com", "oniricosistemas", "mcp-sidebar"), { recursive: true });
    fs.mkdirSync(path.join(work, "npm", "node_modules", "pi-opencode-cli-bridge"), { recursive: true });
    fs.mkdirSync(path.join(vanillaPi, "npm", "node_modules", "gentle-engram"), { recursive: true });

    fs.writeFileSync(
      path.join(homeDir, ".gentle-shell", "config.json"),
      JSON.stringify({ provisioned: { [primary]: {}, [work]: {} } }),
    );
    fs.writeFileSync(
      path.join(primary, "settings.json"),
      JSON.stringify({
        packages: [
          "npm:pi-opencode-cli-bridge",
          "npm:pi-web-access",
          "npm:pi-claude-bridge@0.13.3",
          "git:github.com/oniricosistemas/mcp-sidebar",
          "../../../../local/dev-plugin",
        ],
      }),
    );
    fs.writeFileSync(
      path.join(work, "settings.json"),
      JSON.stringify({ packages: ["npm:pi-opencode-cli-bridge"] }),
    );
    fs.writeFileSync(
      path.join(vanillaPi, "settings.json"),
      JSON.stringify({ packages: ["npm:gentle-engram@0.4.1"] }),
    );

    fs.writeFileSync(
      path.join(primary, "npm", "node_modules", "pi-opencode-cli-bridge", "package.json"),
      JSON.stringify({ name: "pi-opencode-cli-bridge", version: "0.2.30" }),
    );
    fs.writeFileSync(
      path.join(work, "npm", "node_modules", "pi-opencode-cli-bridge", "package.json"),
      JSON.stringify({ name: "pi-opencode-cli-bridge", version: "0.2.30" }),
    );
    fs.writeFileSync(
      path.join(primary, "npm", "node_modules", "pi-web-access", "package.json"),
      JSON.stringify({ name: "pi-web-access", version: "0.49.0" }),
    );
    fs.writeFileSync(
      path.join(primary, "npm", "node_modules", "pi-claude-bridge", "package.json"),
      JSON.stringify({ name: "pi-claude-bridge", version: "0.13.3" }),
    );
    fs.writeFileSync(
      path.join(vanillaPi, "npm", "node_modules", "gentle-engram", "package.json"),
      JSON.stringify({ name: "gentle-engram", version: "0.4.1" }),
    );

    let npmCalls = 0;
    const execCmd = async (cmd, args = []) => {
      if (cmd === "npm" && args[0] === "view") {
        npmCalls += 1;
        if (args[1] === "pi-opencode-cli-bridge") return { code: 0, stdout: '"0.2.31"\n', stderr: "" };
        if (args[1] === "pi-web-access") return { code: 0, stdout: '"0.49.0"\n', stderr: "" };
        throw new Error(`Unexpected npm view for pinned/unknown package: ${args[1]}`);
      }
      if (cmd === "git" && args[0] === "rev-parse" && args[1] === "HEAD") {
        return { code: 0, stdout: "1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n", stderr: "" };
      }
      if (cmd === "git" && args.includes("@{upstream}")) {
        return { code: 0, stdout: "origin/main\n", stderr: "" };
      }
      if (cmd === "git" && args[0] === "ls-remote") {
        return { code: 0, stdout: "2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\trefs/heads/main\n", stderr: "" };
      }
      return { code: 1, stdout: "", stderr: "" };
    };

    const result = await checkExtensionPackageUpdates({ homeDir }, { execCmd });
    assert.equal(npmCalls, 2, "must deduplicate npm view calls across homes and skip pinned packages");
    assert.equal(result.checkedCount, 3);
    assert.deepEqual(result.homesChecked, ["principal", "work"]);
    assert.equal(result.updates.length, 2);

    const npmUpd = result.updates.find((u) => u.name === "pi-opencode-cli-bridge");
    assert.deepEqual(npmUpd, {
      name: "pi-opencode-cli-bridge",
      source: "npm:pi-opencode-cli-bridge",
      type: "npm",
      installed: "0.2.30",
      latest: "0.2.31",
      homes: ["principal", "work"],
    });

    const gitUpd = result.updates.find((u) => u.name === "github.com/oniricosistemas/mcp-sidebar");
    assert.deepEqual(gitUpd, {
      name: "github.com/oniricosistemas/mcp-sidebar",
      source: "git:github.com/oniricosistemas/mcp-sidebar",
      type: "git",
      installed: "1111111",
      latest: "2222222",
      homes: ["principal"],
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-57: runStackUpdate scope extensions updates packages across homes, cleans jiti, and parses packagesUpdated", async () => {
  const dir = makeTempWorkspace("herdr-upd-ext-");
  try {
    const homeDir = path.join(dir, "home");
    const primary = path.join(homeDir, ".gentle-shell", "agent");
    const extraHome = path.join(homeDir, ".gentle-shell-work", "agent");
    const jitiDir = path.join(homeDir, ".cache", "pi-tmp", "jiti");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    fs.mkdirSync(primary, { recursive: true });
    fs.mkdirSync(extraHome, { recursive: true });
    fs.mkdirSync(jitiDir, { recursive: true });
    fs.writeFileSync(path.join(jitiDir, "stale.js"), "old");
    fs.writeFileSync(
      path.join(homeDir, ".gentle-shell", "config.json"),
      JSON.stringify({ provisioned: { [extraHome]: {} } }),
    );

    const planned = buildPlannedSteps({ scope: "extensions", extraHomes: [extraHome] });
    assert.deepEqual(
      planned.map((s) => s.id),
      ["home-default-extensions", "home-extra-0", "finalize-versions"],
    );

    const calls = [];
    const res = await runStackUpdate(
      { scope: "extensions", homeDir, tmpDir: dir, logDir, stateFile },
      {
        sleep: async () => {},
        execCmd: async (cmd, args = [], opts = {}) => {
          calls.push([cmd, ...args].join(" "));
          if (cmd === "gentle-shell" && args.includes("--extensions")) {
            const out = "Updated 1 package:\n  npm:pi-opencode-cli-bridge 0.2.30 -> 0.2.31\n";
            opts.onOutput?.(out);
            return { code: 0, stdout: out, stderr: "" };
          }
          if (cmd === "gentle-shell" && args[0] === "--version") {
            return { code: 0, stdout: JSON.stringify({ gentleShell: "5.4.0-main.6ed38f49ea2a", pi: "1.10.0" }) + "\n", stderr: "" };
          }
          return { code: 0, stdout: "", stderr: "" };
        },
      },
    );

    assert.equal(res.ok, true);
    assert.equal(res.status, "completed");
    assert.equal(res.state.scope, "extensions");
    assert.equal(calls.some((c) => c.includes("gentle-shell --isolated update --extensions")), true);
    assert.equal(calls.some((c) => c.includes(`gentle-shell --home ${extraHome} update --extensions`)), true);
    assert.equal(calls.some((c) => c.includes("upgrade --channel main")), false);
    assert.equal(fs.existsSync(jitiDir), false);
    assert.equal(res.state.packagesUpdated.length, 2);
    assert.equal(res.state.packagesUpdated[0].name, "npm:pi-opencode-cli-bridge");
    assert.equal(res.state.packagesUpdated[0].to, "0.2.31");

    const parsedRun = parseStackUpdateRunState(fs.readFileSync(stateFile, "utf8"));
    assert.equal(parsedRun.scope, "extensions");
    const runVm = buildStackUpdateRunViewModel(parsedRun);
    assert.match(runVm.title, /Extensiones de Pi/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-57: stack-updates-model surfaces outdated Pi extensions in rows, callout, and Activity Rail badge", () => {
  const parsed = parseExtensionPackageUpdatesJson(
    JSON.stringify({
      checkedAt: 1797860500000,
      checkedCount: 5,
      homesChecked: ["principal"],
      updates: [
        {
          name: "pi-opencode-cli-bridge",
          source: "npm:pi-opencode-cli-bridge",
          type: "npm",
          installed: "0.2.30",
          latest: "0.2.31",
          homes: ["principal"],
        },
      ],
    }),
  );
  assert.equal(parsed.checkedCount, 5);
  assert.equal(parsed.updates.length, 1);

  const vmOutdated = buildStackUpdatesViewModel({
    channel: "main",
    gentleShellVersion: "5.4.0-main.6ed38f49ea2a",
    piVersion: "1.10.0",
    shellCommit: "6ed38f49ea2a",
    latestShellSha: "6ed38f49ea2a0000000000000000000000000000",
    gentleAiCommit: "111111111111",
    latestGentleAiSha: "1111111111110000000000000000000000000000",
    engramCommit: "2222222",
    latestEngramSha: "2222222000000000000000000000000000000000",
    extensionUpdates: parsed.updates,
    extensionCheckedCount: parsed.checkedCount,
    checkedAt: 1797860500000,
  });

  assert.equal(vmOutdated.hasUpdates, true);
  assert.equal(vmOutdated.hasExtensionsUpdate, true);
  assert.equal(vmOutdated.hasShellOrAiUpdate, false);
  assert.equal(vmOutdated.hasEngramUpdate, false);
  assert.equal(vmOutdated.updateCount, 1);
  assert.equal(vmOutdated.primaryCommand, "pi update --extensions");
  assert.match(vmOutdated.headline, /pi-opencode-cli-bridge/);
  assert.equal(vmOutdated.railBadge.visible, true);
  assert.equal(vmOutdated.railBadge.count, 1);
  assert.match(vmOutdated.railBadge.tooltip, /pi-opencode-cli-bridge/);

  const extRow = vmOutdated.rows.find((r) => r.label === "Extensiones Pi");
  assert.ok(extRow, "must render Extensiones Pi row");
  assert.match(extRow.value, /pi-opencode-cli-bridge \(0\.2\.30 → 0\.2\.31\)/);
  assert.equal(extRow.badge?.label, "1 nueva");
  assert.equal(extRow.badge?.tone, "accent");

  const vmUpToDate = buildStackUpdatesViewModel({
    channel: "main",
    shellCommit: "6ed38f49ea2a",
    latestShellSha: "6ed38f49ea2a0000000000000000000000000000",
    gentleAiCommit: "111111111111",
    latestGentleAiSha: "1111111111110000000000000000000000000000",
    engramCommit: "2222222",
    latestEngramSha: "2222222000000000000000000000000000000000",
    extensionUpdates: [],
    extensionCheckedCount: 5,
    checkedAt: 1797860500000,
  });
  assert.equal(vmUpToDate.hasUpdates, false);
  assert.equal(vmUpToDate.hasExtensionsUpdate, false);
  const upRow = vmUpToDate.rows.find((r) => r.label === "Extensiones Pi");
  assert.equal(upRow?.badge?.label, "Al día");
  assert.match(upRow?.value ?? "", /5 paquetes/);

  const settingsViewSrc = fs.readFileSync(
    new URL("../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url),
    "utf8",
  );
  assert.match(settingsViewSrc, /settings-updates-run-extensions-btn/);
  assert.match(settingsViewSrc, /"extensions"/);

  const mainSrc = fs.readFileSync(new URL("../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /--check-extensions/);
  assert.match(mainSrc, /parseExtensionPackageUpdatesJson/);
});

test("TMH-65: dismissing a completed update run persists dismissedAt globally and hides banner across all sessions", () => {
  assert.equal(DISMISSED_STACK_RUN_SHARED_KEY, "thiscloud.stackUpdates.dismissedRunId.v1");

  const completedRaw = JSON.stringify({
    schema: STACK_UPDATE_RUN_SCHEMA,
    runId: "upd_done_1",
    scope: "all",
    status: "completed",
    startedAt: "2026-12-21T17:54:32.538Z",
    finishedAt: "2026-12-21T17:56:08.094Z",
    percent: 100,
    logPath: "/fixtures/update-logs/stack-update-20261221-175432.log",
    steps: [{ id: "engram-backup", label: "Engram backup", status: "ok" }],
  });

  // Undismissed completed run is visible initially
  const parsedBefore = parseStackUpdateRunState(completedRaw);
  assert.equal(parsedBefore.dismissedAt, null);
  const vmBefore = buildStackUpdateRunViewModel(parsedBefore);
  assert.equal(isStackUpdateRunVisible(vmBefore, null), true);
  assert.equal(isStackUpdateRunVisible(vmBefore, "upd_done_1"), false);

  // Marking dismissed in current-run.json hides it even with null localStorage/shared dismissedRunId
  const dismissedJson = markStackUpdateRunDismissedJson(completedRaw, "2026-12-22T14:00:00.000Z");
  assert.ok(dismissedJson, "must return updated JSON payload");
  const parsedAfter = parseStackUpdateRunState(dismissedJson);
  assert.equal(parsedAfter.dismissedAt, "2026-12-22T14:00:00.000Z");
  assert.equal(parsedAfter.logPath, "/fixtures/update-logs/stack-update-20261221-175432.log");
  const vmAfter = buildStackUpdateRunViewModel(parsedAfter);
  assert.equal(isStackUpdateRunVisible(vmAfter, null), false);

  // A running update is NEVER dismissed and remains visible
  const runningRaw = JSON.stringify({
    schema: STACK_UPDATE_RUN_SCHEMA,
    runId: "upd_run_2",
    scope: "all",
    status: "running",
    percent: 40,
    steps: [],
  });
  assert.equal(markStackUpdateRunDismissedJson(runningRaw), null);
  const vmRunning = buildStackUpdateRunViewModel(parseStackUpdateRunState(runningRaw));
  assert.equal(isStackUpdateRunVisible(vmRunning, "upd_run_2"), true);
});

test("TMH-65: resolveLatestUpdateLogForProduct resolves latest log per tool for Changelog even after banner dismissal", () => {
  const logsDir = "/fixtures/update-logs";
  const logFiles = [
    "stack-update-20261218-032809.log",
    "stack-update-20261221-175432.log",
    "stack-update-20261220-002548.log",
    "stack-update-20261222-101500-thiscloud-mod.log",
  ];
  const dismissedAllRun = {
    runId: "upd_done_1",
    scope: "all",
    status: "completed",
    dismissedAt: "2026-12-22T14:00:00.000Z",
    logPath: `${logsDir}/stack-update-20261221-175432.log`,
  };

  const gsLog = resolveLatestUpdateLogForProduct("gentle-shell", { currentRun: dismissedAllRun, logFiles, logsDir });
  assert.equal(gsLog?.path, `${logsDir}/stack-update-20261221-175432.log`);

  const engramLog = resolveLatestUpdateLogForProduct("engram", { currentRun: dismissedAllRun, logFiles, logsDir });
  assert.equal(engramLog?.path, `${logsDir}/stack-update-20261221-175432.log`);

  const modLog = resolveLatestUpdateLogForProduct("thiscloud-mod", { currentRun: dismissedAllRun, logFiles, logsDir });
  assert.equal(modLog?.path, `${logsDir}/stack-update-20261222-101500-thiscloud-mod.log`);

  // Herdr uses native updater (no local stack-update log)
  assert.equal(resolveLatestUpdateLogForProduct("herdr", { currentRun: dismissedAllRun, logFiles, logsDir }), null);

  // Static wiring checks in settings-modal-view.js and main.js
  const settingsViewSrc = fs.readFileSync(
    new URL("../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url),
    "utf8",
  );
  assert.match(settingsViewSrc, /isStackUpdateRunVisible\(/);
  assert.match(settingsViewSrc, /settings-changelog-open-last-log/);
  assert.match(settingsViewSrc, /resolveLatestUpdateLogForProduct\(/);

  const mainSrc = fs.readFileSync(new URL("../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /DISMISSED_STACK_RUN_SHARED_KEY/);
  assert.match(mainSrc, /markStackUpdateRunDismissedJson/);
});

test("TMH-74 S1: runStackUpdate retries gentle-shell upgrade on GitHub CDN lag and fails cleanly if target SHA is never reached", async () => {
  const dir = makeTempWorkspace("herdr-upd-cdn-");
  try {
    const homeDir = path.join(dir, "home");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    fs.mkdirSync(path.join(homeDir, ".pi", "gentle-ai"), { recursive: true });
    fs.writeFileSync(
      path.join(homeDir, ".pi", "gentle-ai", "channel.json"),
      JSON.stringify({
        channel: "main",
        shellCommit: "108b79e8395f42af306ca1448c658a9f66017ce0",
        gentleAiCommit: "f16046745c032d5a72f47ca55f1e217f1c93a31b",
      }),
    );

    const expectedAi = "1820831fbe7e17c525f9843122280b25b9a5e137";
    let upgradeAttempts = 0;
    const sleeps = [];
    const resRecovered = await runStackUpdate(
      {
        scope: "gentle-shell",
        homeDir,
        tmpDir: dir,
        logDir,
        stateFile,
        extraHomes: [],
        expectShellSha: "108b79e8395f42af306ca1448c658a9f66017ce0",
        expectGentleAiSha: expectedAi,
      },
      {
        sleep: async (ms) => {
          sleeps.push(ms);
        },
        execCmd: async (cmd, args = [], opts = {}) => {
          if (cmd === "gentle-shell" && args[0] === "--version") {
            return { code: 0, stdout: '{"gentleShell":"5.4.0-main.108b79e8395f","pi":"1.11.0"}\n', stderr: "" };
          }
          if (cmd === "gentle-shell" && args[0] === "upgrade") {
            upgradeAttempts += 1;
            if (upgradeAttempts === 1) {
              opts.onOutput?.("gentle-shell is already at the latest main: Gentle Shell 108b79e8395f, Gentle AI f16046745c03.\n");
              return { code: 0, stdout: "gentle-shell is already at the latest main\n", stderr: "" };
            }
            fs.writeFileSync(
              path.join(homeDir, ".pi", "gentle-ai", "channel.json"),
              JSON.stringify({
                channel: "main",
                shellCommit: "108b79e8395f42af306ca1448c658a9f66017ce0",
                gentleAiCommit: expectedAi,
              }),
            );
            opts.onOutput?.(`Updated to the latest main: Gentle Shell 108b79e8395f, Gentle AI ${expectedAi.slice(0, 12)}.\n`);
            return { code: 0, stdout: "Updated\n", stderr: "" };
          }
          if (cmd === "hc") return { code: 127, stdout: "", stderr: "not found" };
          return { code: 0, stdout: "ok\n", stderr: "" };
        },
      },
    );

    assert.equal(resRecovered.ok, true);
    assert.equal(upgradeAttempts, 2, "must retry gentle-shell upgrade when channel.json did not reach expected SHA");
    assert.ok(sleeps.length >= 1, "must back off before retrying across CDN window");

    // Now simulate persistent CDN lag across all retries: must NOT report green ok!
    fs.writeFileSync(
      path.join(homeDir, ".pi", "gentle-ai", "channel.json"),
      JSON.stringify({
        channel: "main",
        shellCommit: "108b79e8395f42af306ca1448c658a9f66017ce0",
        gentleAiCommit: "f16046745c032d5a72f47ca55f1e217f1c93a31b",
      }),
    );
    let stuckAttempts = 0;
    const resLagging = await runStackUpdate(
      {
        scope: "gentle-shell",
        homeDir,
        tmpDir: dir,
        logDir,
        stateFile,
        extraHomes: [],
        expectGentleAiSha: expectedAi,
      },
      {
        sleep: async () => {},
        cdnMaxRetries: 2,
        execCmd: async (cmd, args = [], opts = {}) => {
          if (cmd === "gentle-shell" && args[0] === "--version") {
            return { code: 0, stdout: '{"gentleShell":"5.4.0-main.108b79e8395f","pi":"1.11.0"}\n', stderr: "" };
          }
          if (cmd === "gentle-shell" && args[0] === "upgrade") {
            stuckAttempts += 1;
            opts.onOutput?.("gentle-shell is already at the latest main: Gentle Shell 108b79e8395f, Gentle AI f16046745c03.\n");
            return { code: 0, stdout: "already at the latest main\n", stderr: "" };
          }
          if (cmd === "hc") return { code: 127, stdout: "", stderr: "not found" };
          return { code: 0, stdout: "ok\n", stderr: "" };
        },
      },
    );

    assert.equal(stuckAttempts, 3, "initial try + 2 retries");
    assert.equal(resLagging.ok, false);
    const upgStep = resLagging.state.steps.find((s) => s.id === "gentle-shell-upgrade");
    assert.equal(upgStep?.status, "failed");
    assert.equal(upgStep?.exitCode, 75);
    assert.match(upgStep?.errorSnippet ?? "", /CDN|GitHub|1820831fbe7e/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-74 S4: engram-build resolves real latest semver tag from git ls-remote when shallow clone lacks tags", async () => {
  const mod = await import("../../runtime/herdr-stack-updater.mjs");
  assert.equal(typeof mod.parseLatestSemverTagFromLsRemote, "function");
  const tag = mod.parseLatestSemverTagFromLsRemote(
    [
      "aaa111\trefs/tags/v3.7.3",
      "bbb222\trefs/tags/v3.10.0-beta.1",
      "ccc333\trefs/tags/v3.9.0",
      "ddd444\trefs/tags/v3.8.0",
      "eee555\trefs/tags/gentle-engram-v0.10.0",
    ].join("\n"),
  );
  assert.equal(tag, "3.9.0");

  const dir = makeTempWorkspace("herdr-upd-engram-tag-");
  try {
    const homeDir = path.join(dir, "home");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    const fakeBin = path.join(dir, "engram");
    fs.mkdirSync(homeDir, { recursive: true });
    fs.writeFileSync(fakeBin, "#!/bin/sh\n", { mode: 0o755 });

    let builtLdflags = "";
    const res = await runStackUpdate(
      { scope: "engram", homeDir, tmpDir: dir, logDir, stateFile, extraHomes: [] },
      {
        sleep: async () => {},
        fetchFn: async () => ({ ok: true, status: 200 }),
        resolveBinary: (bin) => {
          if (bin === "engram") return fakeBin;
          if (bin === "go" || bin === "git") return `/usr/bin/${bin}`;
          return "";
        },
        execCmd: async (cmd, args = []) => {
          if (cmd === "which" && args[0] === "engram") return { code: 0, stdout: `${fakeBin}\n`, stderr: "" };
          if (cmd === "git" && args[0] === "clone") {
            fs.mkdirSync(path.join(args[args.length - 1], ".git"), { recursive: true });
            return { code: 0, stdout: "", stderr: "" };
          }
          if (cmd === "git" && args.includes("rev-parse")) return { code: 0, stdout: "fa4ed0b\n", stderr: "" };
          if (cmd === "git" && args.includes("describe")) {
            return { code: 128, stdout: "", stderr: "fatal: No names found, cannot describe anything." };
          }
          if (cmd === "git" && args.includes("ls-remote")) {
            return { code: 0, stdout: "111\trefs/tags/v3.8.0\n222\trefs/tags/v3.9.0\n", stderr: "" };
          }
          if (cmd === "go" && args[0] === "build") {
            builtLdflags = args[args.indexOf("-ldflags") + 1] ?? "";
            const outBin = args[args.indexOf("-o") + 1];
            fs.writeFileSync(outBin, "#!/bin/sh\n", { mode: 0o755 });
            return { code: 0, stdout: "", stderr: "" };
          }
          if (cmd.includes("engram-main-")) return { code: 0, stdout: "engram 3.9.0-main.fa4ed0b\n", stderr: "" };
          if (cmd === "systemctl") return { code: 1, stdout: "", stderr: "" };
          return { code: 0, stdout: "ok\n", stderr: "" };
        },
      },
    );

    assert.equal(res.ok, true);
    assert.match(builtLdflags, /main\.version=3\.9\.0-main\.fa4ed0b/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-74 S5: engram-backup uses native node:sqlite VACUUM INTO + integrity_check when sqlite3 CLI is absent (Windows)", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = makeTempWorkspace("herdr-upd-sqlite-win-");
  try {
    const homeDir = path.join(dir, "home");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    const fakeBin = path.join(dir, "engram.exe");
    const dbDir = path.join(homeDir, ".engram");
    const dbPath = path.join(dbDir, "engram.db");
    fs.mkdirSync(dbDir, { recursive: true });
    fs.writeFileSync(fakeBin, "MZ-mock-engram");

    // Create a real SQLite database using Node's built-in node:sqlite
    const db = new DatabaseSync(dbPath);
    db.exec("PRAGMA journal_mode = WAL; CREATE TABLE observations (id INTEGER PRIMARY KEY, title TEXT); INSERT INTO observations (title) VALUES ('hello-windows');");
    db.close();

    const res = await runStackUpdate(
      { scope: "engram", homeDir, tmpDir: dir, logDir, stateFile, extraHomes: [] },
      {
        platform: "win32",
        sleep: async () => {},
        fetchFn: async () => ({ ok: true, status: 200 }),
        resolveBinary: (bin) => {
          if (bin === "engram") return fakeBin;
          if (bin === "sqlite3") return "";
          if (bin === "go" || bin === "git") return `/mock/${bin}`;
          return "";
        },
        execCmd: async (cmd, args = []) => {
          if (cmd === "which" && args[0] === "engram") return { code: 0, stdout: `${fakeBin}\n`, stderr: "" };
          if (cmd === "which" && args[0] === "sqlite3") return { code: 1, stdout: "", stderr: "" };
          if (cmd === "git" && args[0] === "clone") {
            fs.mkdirSync(path.join(args[args.length - 1], ".git"), { recursive: true });
            return { code: 0, stdout: "", stderr: "" };
          }
          if (cmd === "git" && args.includes("rev-parse")) return { code: 0, stdout: "fa4ed0b\n", stderr: "" };
          if (cmd === "git" && args.includes("describe")) return { code: 0, stdout: "v3.9.0\n", stderr: "" };
          if (cmd === "go" && args[0] === "build") {
            const outBin = args[args.indexOf("-o") + 1];
            fs.writeFileSync(outBin, "MZ-new-engram");
            return { code: 0, stdout: "", stderr: "" };
          }
          if (cmd.includes("engram-main-")) return { code: 0, stdout: "engram 3.9.0-main.fa4ed0b\n", stderr: "" };
          return { code: 0, stdout: "ok\n", stderr: "" };
        },
      },
    );

    assert.equal(res.ok, true, `expected Windows native node:sqlite backup to succeed, got: ${JSON.stringify(res.state.failedSteps)}`);
    const bkStep = res.state.steps.find((s) => s.id === "engram-backup");
    assert.equal(bkStep?.status, "ok");
    assert.match(bkStep?.summary ?? "", /node:sqlite|verificado/i);

    const backupsRoot = path.join(homeDir, ".engram-backups");
    const stampDirs = fs.readdirSync(backupsRoot);
    assert.equal(stampDirs.length, 1);
    const backedUpDb = path.join(backupsRoot, stampDirs[0], "engram.db");
    assert.equal(fs.existsSync(backedUpDb), true);
    const verifyDb = new DatabaseSync(backedUpDb, { readOnly: true });
    const row = verifyDb.prepare("SELECT title FROM observations").get();
    verifyDb.close();
    assert.equal(row?.title, "hello-windows");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-74 S6: Windows engram binary swap handles locked .exe via .old rename, stops/restarts via engram CLI and uses native fetch healthcheck", async () => {
  const mod = await import("../../runtime/herdr-stack-updater.mjs");
  assert.equal(typeof mod.replaceBinarySafely, "function");

  // 1. Unit test replaceBinarySafely when Windows locks target .exe until it is moved to .old
  const ops = [];
  let targetMovedToOld = false;
  const fakeFs = {
    copyFileSync: (a, b) => ops.push(["copy", a, b]),
    chmodSync: (p, m) => ops.push(["chmod", p, m]),
    existsSync: (p) => (p === "C:\\bin\\engram.exe" && !targetMovedToOld) || p.endsWith(".new") || (p.endsWith(".old") && targetMovedToOld),
    rmSync: (p) => ops.push(["rm", p]),
    renameSync: (a, b) => {
      ops.push(["rename", a, b]);
      if (a === "C:\\bin\\engram.exe" && b === "C:\\bin\\engram.exe.old") {
        targetMovedToOld = true;
        return;
      }
      if (a.endsWith(".new") && b === "C:\\bin\\engram.exe" && !targetMovedToOld) {
        const err = new Error("EPERM: operation not permitted");
        err.code = "EPERM";
        throw err;
      }
    },
  };
  mod.replaceBinarySafely("C:\\tmp\\engram-main.exe", "C:\\bin\\engram.exe", {
    platform: "win32",
    fsImpl: fakeFs,
    sleepSync: () => {},
  });
  assert.equal(
    ops.some(([op, a, b]) => op === "rename" && a === "C:\\bin\\engram.exe" && b === "C:\\bin\\engram.exe.old"),
    true,
    "must rename locked Windows target .exe to .old before moving staged binary into place",
  );
  assert.equal(
    ops.some(([op, a, b]) => op === "rename" && a === "C:\\bin\\engram.exe.new" && b === "C:\\bin\\engram.exe"),
    true,
  );

  // 2. Integration test: Windows engram-restart uses engram CLI (never systemctl, never curl) + native fetchFn
  const dir = makeTempWorkspace("herdr-upd-win-restart-");
  try {
    const homeDir = path.join(dir, "home");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    const fakeBin = path.join(dir, "engram.exe");
    fs.mkdirSync(homeDir, { recursive: true });
    fs.writeFileSync(fakeBin, "MZ-old");

    const calls = [];
    let fetchHits = 0;
    const res = await runStackUpdate(
      { scope: "engram", homeDir, tmpDir: dir, logDir, stateFile, extraHomes: [] },
      {
        platform: "win32",
        sleep: async () => {},
        resolveBinary: (bin) => {
          if (bin === "engram") return fakeBin;
          if (bin === "go" || bin === "git") return `/mock/${bin}`;
          return "";
        },
        fetchFn: async (url) => {
          fetchHits += 1;
          assert.equal(url, "http://127.0.0.1:7437/health");
          return { ok: true, status: 200 };
        },
        execCmd: async (cmd, args = []) => {
          calls.push([cmd, ...args].join(" "));
          if (cmd === "which" && args[0] === "engram") return { code: 0, stdout: `${fakeBin}\n`, stderr: "" };
          if (cmd === "git" && args[0] === "clone") {
            fs.mkdirSync(path.join(args[args.length - 1], ".git"), { recursive: true });
            return { code: 0, stdout: "", stderr: "" };
          }
          if (cmd === "git" && args.includes("rev-parse")) return { code: 0, stdout: "fa4ed0b\n", stderr: "" };
          if (cmd === "git" && args.includes("describe")) return { code: 0, stdout: "v3.9.0\n", stderr: "" };
          if (cmd === "go" && args[0] === "build") {
            const outBin = args[args.indexOf("-o") + 1];
            fs.writeFileSync(outBin, "MZ-new");
            return { code: 0, stdout: "", stderr: "" };
          }
          if (cmd.includes("engram-main-")) return { code: 0, stdout: "engram 3.9.0-main.fa4ed0b\n", stderr: "" };
          if (cmd === "systemctl") throw new Error("systemctl must NEVER be called on Windows");
          if (cmd === "curl") throw new Error("curl must NEVER be called when fetchFn is available");
          if (args[0] === "ps") return { code: 0, stdout: "running (pid 1234) on port 7437\n", stderr: "" };
          return { code: 0, stdout: "ok\n", stderr: "" };
        },
      },
    );

    assert.equal(res.ok, true);
    assert.equal(calls.some((c) => c.includes(" stop")), true, "must stop engram daemon on Windows before swap");
    assert.equal(calls.some((c) => c.includes(" run -d") || c.includes(" restart")), true, "must restart engram daemon via engram CLI on Windows");
    assert.ok(fetchHits >= 1, "must verify health via native fetchFn");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-74 S7: Windows buildUpdaterEnv includes npm/pnpm/gentle-shell dirs, writeAtomicJson retries EBUSY, and silent long steps emit live heartbeat", async () => {
  const mod = await import("../../runtime/herdr-stack-updater.mjs");
  assert.equal(typeof mod.renameWithWindowsRetrySync, "function");

  // 1. Windows PATH enrichment
  const existingDirs = new Set([
    "C:\\Users\\pabeliz\\AppData\\Roaming\\npm",
    "C:\\Users\\pabeliz\\AppData\\Local\\pnpm",
    "C:\\Users\\pabeliz\\AppData\\Local\\gentle-shell\\bin",
    "C:\\Program Files\\Go\\bin",
  ]);
  const fakeFs = {
    existsSync: (p) => existingDirs.has(p),
    statSync: (p) => ({ isDirectory: () => existingDirs.has(p) }),
    readFileSync: () => "",
  };
  const winEnv = buildUpdaterEnv(
    {
      Path: "C:\\Windows\\System32",
      APPDATA: "C:\\Users\\pabeliz\\AppData\\Roaming",
      LOCALAPPDATA: "C:\\Users\\pabeliz\\AppData\\Local",
    },
    "C:\\Users\\pabeliz",
    fakeFs,
    "win32",
  );
  assert.match(winEnv.Path, /AppData\\Roaming\\npm/);
  assert.match(winEnv.Path, /AppData\\Local\\pnpm/);
  assert.match(winEnv.Path, /AppData\\Local\\gentle-shell\\bin/);
  assert.match(winEnv.Path, /Program Files\\Go\\bin/);

  // 2. renameWithWindowsRetrySync recovers from transient EBUSY
  let attempts = 0;
  mod.renameWithWindowsRetrySync("a.tmp", "a.json", {
    platform: "win32",
    sleepSync: () => {},
    fsImpl: {
      renameSync: () => {
        attempts += 1;
        if (attempts < 3) {
          const err = new Error("EBUSY");
          err.code = "EBUSY";
          throw err;
        }
      },
    },
  });
  assert.equal(attempts, 3);

  // 3. Silent long step emits live heartbeat lines instead of frozen 5-line log
  const dir = makeTempWorkspace("herdr-upd-heartbeat-");
  try {
    const stateFile = path.join(dir, "current-run.json");
    const logDir = path.join(dir, "logs");
    const res = await runStackUpdate(
      { scope: "gentle-shell", homeDir: dir, tmpDir: dir, logDir, stateFile, extraHomes: [] },
      {
        heartbeatIntervalMs: 35,
        sleep: async () => {},
        execCmd: async (cmd, args = []) => {
          if (cmd === "gentle-shell" && args[0] === "--version") {
            return { code: 0, stdout: '{"gentleShell":"5.4.0-main.108b79e8395f","pi":"1.11.0"}\n', stderr: "" };
          }
          if (cmd === "gentle-shell" && args[0] === "upgrade") {
            await new Promise((r) => setTimeout(r, 110));
            return { code: 0, stdout: "", stderr: "" };
          }
          if (cmd === "hc") return { code: 127, stdout: "", stderr: "" };
          return { code: 0, stdout: "ok\n", stderr: "" };
        },
      },
    );
    assert.equal(res.ok, true);
    assert.equal(
      res.state.recentLogLines.some((l) => /en curso|progreso|ejecutándose/i.test(l)),
      true,
      `expected live heartbeat line in recentLogLines, got: ${JSON.stringify(res.state.recentLogLines)}`,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-74 S8: finalize-versions safely sends /reload via hc ONLY to idle/done gentle-shell/pi sessions and never interrupts working sessions", async () => {
  const mod = await import("../../runtime/herdr-stack-updater.mjs");
  assert.equal(typeof mod.parseHcSessionsForSafeReload, "function");

  const parsed = mod.parseHcSessionsForSafeReload(
    JSON.stringify({
      terminals: [
        { address: "t2", agent: "bash", state: "live" },
        { address: "t2p", agent: "gentle-shell", state: "live", status: "idle", where: "HomeLab / 1" },
        { address: "t39", agent: "gentle-shell", state: "live", status: "done", where: "HomeLab / 2" },
        { address: "t3j", agent: "gentle-shell", state: "live", status: "working", where: "Suite / 1" },
        { address: "t40", agent: "pi", state: "live", status: "idle", where: "App / 1" },
        { address: "t41", agent: "gentle-shell", state: "finished", status: "done", where: "Old / 1" },
      ],
    }),
  );
  assert.deepEqual(
    parsed.eligible.map((s) => s.address),
    ["t2p", "t39", "t40"],
  );
  assert.deepEqual(
    parsed.skippedWorking.map((s) => s.address),
    ["t3j"],
  );

  // Integration inside runStackUpdate finalize-versions
  const dir = makeTempWorkspace("herdr-upd-reload-");
  try {
    const stateFile = path.join(dir, "current-run.json");
    const logDir = path.join(dir, "logs");
    const hcSent = [];
    const res = await runStackUpdate(
      { scope: "extensions", homeDir: dir, tmpDir: dir, logDir, stateFile, extraHomes: [] },
      {
        sleep: async () => {},
        execCmd: async (cmd, args = []) => {
          if (cmd === "hc" && args[0] === "ls") {
            return {
              code: 0,
              stdout: JSON.stringify({
                terminals: [
                  { address: "t2p", agent: "gentle-shell", state: "live", status: "idle", where: "HomeLab / 1" },
                  { address: "t3j", agent: "gentle-shell", state: "live", status: "working", where: "Suite / 1" },
                ],
              }),
              stderr: "",
            };
          }
          if (cmd === "hc" && args[0] === "send") {
            hcSent.push(args.slice(1));
            return { code: 0, stdout: "", stderr: "" };
          }
          return { code: 0, stdout: "ok\n", stderr: "" };
        },
      },
    );
    assert.equal(res.ok, true);
    assert.deepEqual(hcSent, [["t2p", "/reload"]]);
    assert.deepEqual(res.state.sessionsReloaded, { reloaded: ["t2p"], skippedWorking: ["t3j"] });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // Static wiring checks in mods/thiscloud-gentle-panel/main.js for S1, S2, S3
  const mainSrc = fs.readFileSync(new URL("../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /--expect-shell-sha/);
  assert.match(mainSrc, /--expect-ai-sha/);
  assert.match(mainSrc, /prioritizeGentleAiCandidates\(/);
  assert.match(mainSrc, /const latestCacheMap = loadGithubApiCache\(\)/);
});

test("TMH-74 verifier regressions: newer-than-UI commit succeeds, locked .old uses unique fallback + rollback, and Windows skips daemon restart when inactive", async () => {
  const mod = await import("../../runtime/herdr-stack-updater.mjs");

  // 1. S1 regression: advancing to an EVEN NEWER commit than UI snapshot must succeed without CDN exit 75
  const dir = makeTempWorkspace("herdr-upd-verifier-");
  try {
    const homeDir = path.join(dir, "home");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    fs.mkdirSync(path.join(homeDir, ".pi", "gentle-ai"), { recursive: true });
    fs.writeFileSync(
      path.join(homeDir, ".pi", "gentle-ai", "channel.json"),
      JSON.stringify({
        channel: "main",
        shellCommit: "108b79e8395f42af306ca1448c658a9f66017ce0",
        gentleAiCommit: "f16046745c032d5a72f47ca55f1e217f1c93a31b",
      }),
    );

    const newerOnMain = "e52db7c63debeabfb1c86c877719220ecd2ab5f8";
    let attempts = 0;
    const resNewer = await runStackUpdate(
      {
        scope: "gentle-shell",
        homeDir,
        tmpDir: dir,
        logDir,
        stateFile,
        extraHomes: [],
        expectGentleAiSha: "1820831fbe7e17c525f9843122280b25b9a5e137",
      },
      {
        sleep: async () => {},
        execCmd: async (cmd, args = []) => {
          if (cmd === "gentle-shell" && args[0] === "--version") {
            return { code: 0, stdout: '{"gentleShell":"5.4.0-main.108b79e8395f","pi":"1.11.0"}\n', stderr: "" };
          }
          if (cmd === "gentle-shell" && args[0] === "upgrade") {
            attempts += 1;
            fs.writeFileSync(
              path.join(homeDir, ".pi", "gentle-ai", "channel.json"),
              JSON.stringify({
                channel: "main",
                shellCommit: "108b79e8395f42af306ca1448c658a9f66017ce0",
                gentleAiCommit: newerOnMain,
              }),
            );
            return { code: 0, stdout: "Updated\n", stderr: "" };
          }
          if (cmd === "hc") return { code: 127, stdout: "", stderr: "" };
          return { code: 0, stdout: "ok\n", stderr: "" };
        },
      },
    );
    assert.equal(resNewer.ok, true);
    assert.equal(attempts, 1, "must NOT falsely retry when channel.json moved to an even newer commit");

    // 2. S6 regression: second Windows update when `.old` is still locked uses unique `.old.<pid>.<ts>`
    const ops = [];
    let movedToUniqueOld = null;
    mod.replaceBinarySafely("C:\\tmp\\new.exe", "C:\\bin\\engram.exe", {
      platform: "win32",
      sleepSync: () => {},
      fsImpl: {
        copyFileSync: () => {},
        chmodSync: () => {},
        existsSync: (p) => p === "C:\\bin\\engram.exe.old" || (p === "C:\\bin\\engram.exe" && !movedToUniqueOld) || p === "C:\\bin\\engram.exe.new",
        rmSync: (p) => {
          if (p === "C:\\bin\\engram.exe.old") {
            const err = new Error("EBUSY");
            err.code = "EBUSY";
            throw err;
          }
        },
        renameSync: (a, b) => {
          ops.push([a, b]);
          if (a === "C:\\bin\\engram.exe.new" && b === "C:\\bin\\engram.exe" && !movedToUniqueOld) {
            const err = new Error("EPERM");
            err.code = "EPERM";
            throw err;
          }
          if (a === "C:\\bin\\engram.exe" && b.startsWith("C:\\bin\\engram.exe.old.")) {
            movedToUniqueOld = b;
          }
        },
      },
    });
    assert.ok(movedToUniqueOld, "must pick a unique .old.<pid>.<ts> path when .old is locked");

    // 3. S6 regression: Windows stdio-only MCP user (no HTTP daemon running) must NOT spawn engram daemon
    const fakeBin = path.join(dir, "engram.exe");
    fs.writeFileSync(fakeBin, "MZ-old");
    const calls = [];
    const resNoDaemon = await runStackUpdate(
      { scope: "engram", homeDir, tmpDir: dir, logDir, stateFile, extraHomes: [] },
      {
        platform: "win32",
        sleep: async () => {},
        fetchFn: async () => ({ ok: false, status: 503 }),
        resolveBinary: (bin) => {
          if (bin === "engram") return fakeBin;
          if (bin === "go" || bin === "git") return `/mock/${bin}`;
          return "";
        },
        execCmd: async (cmd, args = []) => {
          calls.push([cmd, ...args].join(" "));
          if (cmd === "which" && args[0] === "engram") return { code: 0, stdout: `${fakeBin}\n`, stderr: "" };
          if (cmd === "git" && args[0] === "clone") {
            fs.mkdirSync(path.join(args[args.length - 1], ".git"), { recursive: true });
            return { code: 0, stdout: "", stderr: "" };
          }
          if (cmd === "git" && args.includes("rev-parse")) return { code: 0, stdout: "fa4ed0b\n", stderr: "" };
          if (cmd === "git" && args.includes("describe")) return { code: 0, stdout: "v3.9.0\n", stderr: "" };
          if (cmd === "go" && args[0] === "build") {
            fs.writeFileSync(args[args.indexOf("-o") + 1], "MZ-new");
            return { code: 0, stdout: "", stderr: "" };
          }
          if (cmd.includes("engram-main-")) return { code: 0, stdout: "engram 3.9.0-main.fa4ed0b\n", stderr: "" };
          if (args[0] === "ps") return { code: 0, stdout: "not running\n", stderr: "" };
          return { code: 0, stdout: "ok\n", stderr: "" };
        },
      },
    );
    assert.equal(resNoDaemon.ok, true);
    assert.equal(resNoDaemon.state.steps.find((s) => s.id === "engram-restart")?.status, "skipped");
    assert.equal(calls.some((c) => c.includes(" restart") || c.includes(" run -d")), false, "must NOT start daemon when none was running");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-75 S1/S2: adaptive strategy resolver, SHA-256 verification, URL trust guard, and multi-OS herdr-app discovery", async () => {
  const crypto = await import("node:crypto");
  const mod = await import("../../runtime/herdr-stack-updater.mjs");
  assert.equal(typeof mod.resolveThiscloudModReleaseAssetName, "function");
  assert.equal(typeof mod.parseSha256SumsText, "function");
  assert.equal(typeof mod.verifyFileSha256, "function");
  assert.equal(typeof mod.validateModReleaseUrl, "function");
  assert.equal(typeof mod.resolveThiscloudModUpdateStrategy, "function");
  assert.equal(typeof mod.resolveHerdrAppBinary, "function");

  assert.equal(mod.resolveThiscloudModReleaseAssetName("win32", "x64"), "thiscloud-mod-herdr-installer-windows-amd64.exe");
  assert.equal(mod.resolveThiscloudModReleaseAssetName("linux", "x64"), "thiscloud-mod-herdr-installer-linux-amd64");
  assert.equal(mod.resolveThiscloudModReleaseAssetName("linux", "arm64"), "thiscloud-mod-herdr-installer-linux-arm64");
  assert.equal(mod.resolveThiscloudModReleaseAssetName("darwin", "arm64"), "thiscloud-mod-herdr-installer-darwin-arm64");
  assert.equal(mod.resolveThiscloudModReleaseAssetName("darwin", "x64"), "thiscloud-mod-herdr-installer-darwin-amd64");
  assert.equal(mod.resolveThiscloudModReleaseAssetName("win32", "arm64"), null);

  const sums = mod.parseSha256SumsText(
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef  thiscloud-mod-herdr-installer-windows-amd64.exe\n"
      + "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210 *thiscloud-mod-herdr-installer-linux-amd64\n",
  );
  assert.equal(
    sums.get("thiscloud-mod-herdr-installer-windows-amd64.exe"),
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  );
  assert.equal(
    sums.get("thiscloud-mod-herdr-installer-linux-amd64"),
    "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210",
  );

  // URL trust guard (SSRF protection)
  assert.equal(mod.validateModReleaseUrl("https://api.github.com/repos/mdesantis1984/thiscloud-mod-herdr/releases/latest").ok, true);
  assert.equal(mod.validateModReleaseUrl("https://github.com/mdesantis1984/thiscloud-mod-herdr/releases/download/v0.11.2/SHA256SUMS.txt").ok, true);
  assert.equal(mod.validateModReleaseUrl("http://127.0.0.1:18080/releases/latest").ok, true);
  assert.equal(mod.validateModReleaseUrl("https://evil.example.com/payload.exe").ok, false);
  assert.equal(mod.validateModReleaseUrl("http://github.com/downgrade").ok, false);

  // Strategy selection for end user installed via native installer (no repoRoot)
  const stratEndUser = mod.resolveThiscloudModUpdateStrategy({
    repoRoot: null,
    manifest: { installedBy: "thiscloud-mod-herdr-installer", version: "0.11.2" },
    platform: "win32",
    arch: "x64",
    fsImpl: { existsSync: () => false },
  });
  assert.equal(stratEndUser.strategy, "github-release-binary");
  assert.equal(stratEndUser.assetName, "thiscloud-mod-herdr-installer-windows-amd64.exe");

  // Strategy selection when developer moved/deleted repoRoot
  const stratMovedRepo = mod.resolveThiscloudModUpdateStrategy({
    repoRoot: "C:\\deleted\\repo",
    manifest: { repoRoot: "C:\\deleted\\repo", version: "0.11.2" },
    platform: "win32",
    arch: "x64",
    fsImpl: { existsSync: () => false },
  });
  assert.equal(stratMovedRepo.strategy, "github-release-binary");
  assert.match(stratMovedRepo.reason, /no existe|github/i);

  // Strategy selection for exotic arch without prebuilt binary -> source archive
  const stratArm = mod.resolveThiscloudModUpdateStrategy({
    repoRoot: null,
    manifest: { installedBy: "thiscloud-mod-herdr-installer" },
    platform: "win32",
    arch: "arm64",
    fsImpl: { existsSync: () => false },
  });
  assert.equal(stratArm.strategy, "github-release-archive");

  // SHA-256 verification on real temp file
  const dir = makeTempWorkspace("herdr-upd-sha-");
  try {
    const sample = path.join(dir, "sample.bin");
    const content = Buffer.from("thiscloud-mod-binary-payload");
    fs.writeFileSync(sample, content);
    const expected = crypto.createHash("sha256").update(content).digest("hex");
    const okRes = mod.verifyFileSha256(sample, expected);
    assert.equal(okRes.ok, true);
    const badRes = mod.verifyFileSha256(sample, "0".repeat(64));
    assert.equal(badRes.ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // Multi-OS herdr-app binary resolution outside PATH
  const macHerdr = "/Applications/Herdr.app/Contents/MacOS/herdr-app";
  const resolvedMac = mod.resolveHerdrAppBinary({
    homeDir: "/Users/tester",
    env: { PATH: "/usr/bin" },
    platform: "darwin",
    fsImpl: {
      existsSync: (p) => p === macHerdr,
      statSync: (p) => ({ isFile: () => p === macHerdr }),
    },
  });
  assert.equal(resolvedMac, macHerdr);

  // Multi-OS buildUpdaterEnv includes Windows Scoop/Git/WindowsApps & macOS Homebrew/Herdr.app
  const winExtra = new Set([
    "C:\\Users\\pabeliz\\scoop\\shims",
    "C:\\Program Files\\Git\\cmd",
    "C:\\ProgramData\\chocolatey\\bin",
  ]);
  const winEnv = buildUpdaterEnv(
    { Path: "C:\\Windows\\System32" },
    "C:\\Users\\pabeliz",
    { existsSync: (p) => winExtra.has(p), statSync: (p) => ({ isDirectory: () => winExtra.has(p) }), readFileSync: () => "" },
    "win32",
  );
  assert.match(winEnv.Path, /scoop\\shims/);
  assert.match(winEnv.Path, /Git\\cmd/);
  assert.match(winEnv.Path, /chocolatey\\bin/);

  const macExtra = new Set(["/opt/homebrew/bin", "/Applications/Herdr.app/Contents/MacOS"]);
  const macEnv = buildUpdaterEnv(
    { PATH: "/usr/bin" },
    "/Users/tester",
    { existsSync: (p) => macExtra.has(p), statSync: (p) => ({ isDirectory: () => macExtra.has(p) }), readFileSync: () => "" },
    "darwin",
  );
  assert.match(macEnv.PATH, /\/opt\/homebrew\/bin/);
  assert.match(macEnv.PATH, /Herdr\.app\/Contents\/MacOS/);
});

test("TMH-75 S1/S3: end-user without repoRoot updates via verified GitHub Release binary, checks all 3 mods, and writes full diagnostic trace", async () => {
  const crypto = await import("node:crypto");
  const dir = makeTempWorkspace("herdr-upd-enduser-");
  try {
    const homeDir = path.join(dir, "home");
    const targetDir = path.join(homeDir, ".config", "herdr-app");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    fs.mkdirSync(targetDir, { recursive: true });
    // Exactly what native Go installer writes on Windows/Linux/macOS: NO repoRoot!
    fs.writeFileSync(
      path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"),
      JSON.stringify({
        name: "thiscloud-mod-herdr",
        version: "0.11.2",
        commit: "78b1ea7",
        installedBy: "thiscloud-mod-herdr-installer",
        target: targetDir,
      }),
    );

    const binaryBytes = Buffer.from("#!/bin/sh\necho 'installed v0.11.3'\n");
    const binarySha = crypto.createHash("sha256").update(binaryBytes).digest("hex");
    const assetName = "thiscloud-mod-herdr-installer-windows-amd64.exe";
    const releasePayload = {
      tag_name: "v0.11.3",
      tarball_url: "http://127.0.0.1:19999/tarball.tar.gz",
      assets: [
        { name: assetName, browser_download_url: `http://127.0.0.1:19999/download/${assetName}` },
        { name: "SHA256SUMS.txt", browser_download_url: "http://127.0.0.1:19999/download/SHA256SUMS.txt" },
      ],
    };

    const fetchFn = async (url) => {
      if (url.endsWith("/releases/latest")) {
        return { ok: true, status: 200, text: async () => JSON.stringify(releasePayload), json: async () => releasePayload };
      }
      if (url.endsWith("/SHA256SUMS.txt")) {
        return { ok: true, status: 200, text: async () => `${binarySha}  ${assetName}\n` };
      }
      if (url.endsWith(`/${assetName}`)) {
        return { ok: true, status: 200, arrayBuffer: async () => binaryBytes.buffer.slice(binaryBytes.byteOffset, binaryBytes.byteOffset + binaryBytes.byteLength) };
      }
      return { ok: false, status: 404, text: async () => "not found" };
    };

    const calls = [];
    const res = await runStackUpdate(
      {
        scope: "thiscloud-mod",
        homeDir,
        tmpDir: dir,
        logDir,
        stateFile,
        targetDir,
        extraHomes: [],
        modReleaseApiUrl: "http://127.0.0.1:19999/releases/latest",
      },
      {
        platform: "win32",
        arch: "x64",
        sleep: async () => {},
        fetchFn,
        execCmd: async (cmd, args = [], opts = {}) => {
          calls.push([cmd, ...args]);
          if (cmd.endsWith(assetName)) {
            assert.equal(args.includes("--skip-herdr"), true);
            // Default targetDir (~/.config/herdr-app) MUST omit --target so installer auto-discovers all Pi homes!
            assert.equal(args.includes("--target"), false);
            assert.equal(opts.env?.HERDR_APP_HOME, targetDir);
            fs.writeFileSync(
              path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"),
              JSON.stringify({
                name: "thiscloud-mod-herdr",
                version: "0.11.3",
                commit: "abc1234",
                installedBy: "thiscloud-mod-herdr-installer",
                target: targetDir,
              }),
            );
            opts.onOutput?.("[2/3] Thiscloud Mod Herdr v0.11.3 instalado\n");
            return { code: 0, stdout: "[2/3] Thiscloud Mod Herdr v0.11.3 instalado\n", stderr: "" };
          }
          if (cmd.includes("herdr-app") && args[0] === "check") {
            opts.onOutput?.(`check passed: ${args[1]}\n`);
            return { code: 0, stdout: `check passed: ${args[1]}\n`, stderr: "" };
          }
          if (cmd === "hc") return { code: 127, stdout: "", stderr: "" };
          return { code: 0, stdout: "", stderr: "" };
        },
      },
    );

    assert.equal(res.ok, true, `expected ok run, got: ${JSON.stringify(res.state.failedSteps)}`);
    assert.equal(res.state.afterVersions?.thiscloudModVersion, "0.11.3");

    // Must check all 3 mods (panel, tabs, sidebar)
    const checkedMods = calls.filter(([c, a]) => String(c).includes("herdr-app") && a === "check").map(([, , p]) => path.basename(p));
    assert.deepEqual(checkedMods, ["thiscloud-gentle-panel", "thiscloud-tabs", "thiscloud-sidebar"]);

    // Log MUST contain diagnostic header, strategy, command trace, step statuses, and footer
    const logText = fs.readFileSync(res.state.logPath, "utf8");
    assert.match(logText, /DIAGNOSTIC HEADER/);
    assert.match(logText, /strategy=github-release-binary/);
    assert.match(logText, /SHA-256/i);
    assert.match(logText, /\[CMD\]/);
    assert.match(logText, /\[OK\]/);
    assert.match(logText, /RUN SUMMARY/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-75 S1/S3: SHA-256 mismatch rejects binary without executing it and writes complete failure & skip trace to .log", async () => {
  const dir = makeTempWorkspace("herdr-upd-badsha-");
  try {
    const homeDir = path.join(dir, "home");
    const targetDir = path.join(homeDir, ".config", "herdr-app");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(
      path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"),
      JSON.stringify({ name: "thiscloud-mod-herdr", version: "0.11.2", installedBy: "thiscloud-mod-herdr-installer" }),
    );

    const binaryBytes = Buffer.from("tampered-binary");
    const assetName = "thiscloud-mod-herdr-installer-linux-amd64";
    const fetchFn = async (url) => {
      if (url.endsWith("/releases/latest")) {
        const payload = {
          tag_name: "v0.11.3",
          assets: [
            { name: assetName, browser_download_url: `http://127.0.0.1:19998/${assetName}` },
            { name: "SHA256SUMS.txt", browser_download_url: "http://127.0.0.1:19998/SHA256SUMS.txt" },
          ],
        };
        return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload };
      }
      if (url.endsWith("/SHA256SUMS.txt")) {
        return { ok: true, status: 200, text: async () => `${"a".repeat(64)}  ${assetName}\n` };
      }
      return { ok: true, status: 200, arrayBuffer: async () => binaryBytes.buffer.slice(binaryBytes.byteOffset, binaryBytes.byteOffset + binaryBytes.byteLength) };
    };

    let executedTampered = false;
    const res = await runStackUpdate(
      {
        scope: "thiscloud-mod",
        homeDir,
        tmpDir: dir,
        logDir,
        stateFile,
        targetDir,
        extraHomes: [],
        modReleaseApiUrl: "http://127.0.0.1:19998/releases/latest",
      },
      {
        platform: "linux",
        arch: "x64",
        sleep: async () => {},
        fetchFn,
        execCmd: async (cmd) => {
          if (cmd.includes(assetName)) executedTampered = true;
          return { code: 127, stdout: "", stderr: "" };
        },
      },
    );

    assert.equal(res.ok, false);
    assert.equal(executedTampered, false, "tampered binary must NEVER be executed");
    const logText = fs.readFileSync(res.state.logPath, "utf8");
    assert.match(logText, /\[FAILED\]/);
    assert.match(logText, /\[ERROR\].*SHA-256/i);
    assert.match(logText, /\[SKIPPED\].*mod-herdr-check/i);
    assert.match(logText, /RUN SUMMARY/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-75 S1/S3: offline / rate-limited GitHub release failure writes actionable diagnostic trace to .log (never blank)", async () => {
  const dir = makeTempWorkspace("herdr-upd-offline-");
  try {
    const homeDir = path.join(dir, "home");
    const targetDir = path.join(homeDir, ".config", "herdr-app");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(
      path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"),
      JSON.stringify({ name: "thiscloud-mod-herdr", version: "0.11.2", repoRoot: path.join(dir, "deleted-repo") }),
    );

    const res = await runStackUpdate(
      {
        scope: "thiscloud-mod",
        homeDir,
        tmpDir: dir,
        logDir,
        stateFile,
        targetDir,
        extraHomes: [],
        modReleaseApiUrl: "http://127.0.0.1:19997/releases/latest",
      },
      {
        platform: "win32",
        arch: "x64",
        sleep: async () => {},
        fetchFn: async () => ({ ok: false, status: 403, text: async () => "API rate limit exceeded" }),
        execCmd: async () => ({ code: 1, stdout: "", stderr: "rate limit" }),
      },
    );

    assert.equal(res.ok, false);
    const logText = fs.readFileSync(res.state.logPath, "utf8");
    assert.match(logText, /DIAGNOSTIC HEADER/);
    assert.match(logText, /deleted-repo/);
    assert.match(logText, /403|rate limit/i);
    assert.match(logText, /\[FAILED\]/);
    assert.match(logText, /\[SKIPPED\]/);
    assert.match(logText, /RUN SUMMARY/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-75 S2: engram-build emits actionable diagnostic when Go toolchain is missing on end-user host", async () => {
  const dir = makeTempWorkspace("herdr-upd-nogo-");
  try {
    const homeDir = path.join(dir, "home");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    const fakeBin = path.join(dir, "engram");
    fs.mkdirSync(homeDir, { recursive: true });
    fs.writeFileSync(fakeBin, "#!/bin/sh\necho ok\n", { mode: 0o755 });

    const res = await runStackUpdate(
      { scope: "engram", homeDir, tmpDir: dir, logDir, stateFile, extraHomes: [] },
      {
        platform: "linux",
        arch: "x64",
        sleep: async () => {},
        resolveBinary: (bin) => {
          if (bin === "engram") return fakeBin;
          if (bin === "git") return "/usr/bin/git";
          return "";
        },
        execCmd: async (cmd, args = []) => {
          if (cmd === "which" && args[0] === "engram") return { code: 0, stdout: `${fakeBin}\n`, stderr: "" };
          if (cmd === "which" && args[0] === "go") return { code: 1, stdout: "", stderr: "" };
          if (cmd === "which" && args[0] === "git") return { code: 0, stdout: "/usr/bin/git\n", stderr: "" };
          if (cmd === "which") return { code: 1, stdout: "", stderr: "" };
          if (cmd === "engram") return { code: 0, stdout: "engram 3.9.0\n", stderr: "" };
          return { code: 0, stdout: "", stderr: "" };
        },
      },
    );

    assert.equal(res.ok, false);
    const buildStep = res.state.steps.find((s) => s.id === "engram-build");
    assert.equal(buildStep?.status, "failed");
    assert.match(buildStep?.errorSnippet || "", /Go.*PATH|go\.dev/i);
    const logText = fs.readFileSync(res.state.logPath, "utf8");
    assert.match(logText, /\[ERROR\].*Go/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-75 S1: architecture without prebuilt binary falls back to github-release-archive tarball + tools/install.mjs", async () => {
  const dir = makeTempWorkspace("herdr-upd-archive-");
  try {
    const homeDir = path.join(dir, "home");
    const customTarget = path.join(dir, "custom-herdr-app");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    fs.mkdirSync(customTarget, { recursive: true });
    fs.writeFileSync(
      path.join(customTarget, ".thiscloud-mod-herdr-manifest.json"),
      JSON.stringify({ name: "thiscloud-mod-herdr", version: "0.11.2", installedBy: "thiscloud-mod-herdr-installer" }),
    );

    const fetchFn = async (url) => {
      if (url.endsWith("/releases/latest")) {
        const payload = {
          tag_name: "v0.11.3",
          tarball_url: "http://127.0.0.1:19996/v0.11.3.tar.gz",
          assets: [],
        };
        return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload };
      }
      const bytes = Buffer.from("mock-tarball-bytes");
      return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
    };

    const calls = [];
    const res = await runStackUpdate(
      {
        scope: "thiscloud-mod",
        homeDir,
        tmpDir: dir,
        logDir,
        stateFile,
        targetDir: customTarget,
        extraHomes: [],
        modReleaseApiUrl: "http://127.0.0.1:19996/releases/latest",
      },
      {
        platform: "win32",
        arch: "arm64",
        sleep: async () => {},
        fetchFn,
        execCmd: async (cmd, args = [], opts = {}) => {
          calls.push([cmd, ...args]);
          if (cmd === "tar" && args[0] === "-xzf") {
            const dest = args[args.indexOf("-C") + 1];
            const inner = path.join(dest, "thiscloud-mod-herdr-0.11.3", "tools");
            fs.mkdirSync(inner, { recursive: true });
            fs.writeFileSync(path.join(inner, "install.mjs"), "// extracted stub\n");
            return { code: 0, stdout: "", stderr: "" };
          }
          if (cmd === process.execPath && args[0]?.endsWith("install.mjs")) {
            assert.equal(args.includes("--target"), true, "custom target must pass --target");
            fs.writeFileSync(
              path.join(customTarget, ".thiscloud-mod-herdr-manifest.json"),
              JSON.stringify({ name: "thiscloud-mod-herdr", version: "0.11.3", commit: "fed9876" }),
            );
            opts.onOutput?.("installed from archive\n");
            return { code: 0, stdout: "installed from archive\n", stderr: "" };
          }
          if (String(cmd).includes("herdr-app") && args[0] === "check") return { code: 0, stdout: "ok\n", stderr: "" };
          if (cmd === "hc") return { code: 127, stdout: "", stderr: "" };
          return { code: 0, stdout: "", stderr: "" };
        },
      },
    );

    assert.equal(res.ok, true, `expected ok archive fallback, got: ${JSON.stringify(res.state.failedSteps)}`);
    assert.equal(res.state.modUpdateStrategy, "github-release-archive");
    assert.equal(res.state.afterVersions?.thiscloudModVersion, "0.11.3");
    assert.equal(calls.some(([c, a]) => c === "tar" && a === "-xzf"), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-75 S3: Settings UI exposes one-click diagnostic log copy and handles Windows log paths in openStackUpdateLog", () => {
  const viewSrc = fs.readFileSync(
    new URL("../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url),
    "utf8",
  );
  const mainSrc = fs.readFileSync(
    new URL("../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(viewSrc, /settings-updates-copy-log-btn/);
  assert.match(viewSrc, /onCopyUpdateLog/);
  assert.match(mainSrc, /copyStackUpdateLog\(/);
  assert.match(mainSrc, /onCopyUpdateLog:/);
  // openStackUpdateLog must handle Windows backslash separators (`C:\Users\...\stack-update.log`)
  const openFnMatch = mainSrc.match(/openStackUpdateLog\([\s\S]{0,400}/);
  assert.ok(openFnMatch, "openStackUpdateLog must exist");
  assert.match(openFnMatch[0], /lastIndexOf\("\\\\"\)|dirnameOfPath|\[\\\\\/\]/);
});

test("TMH-75 S6 (WinBoat catch): mod-herdr-check falls back to static ESM verification on headless display errors, but still fails on real JS errors", async () => {
  const crypto = await import("node:crypto");
  const mod = await import("../../runtime/herdr-stack-updater.mjs");
  assert.equal(typeof mod.isHeadlessHerdrCheckFailure, "function");
  assert.equal(mod.isHeadlessHerdrCheckFailure("cannot open windows while headless\ncheck failed: C:\\x"), true);
  assert.equal(mod.isHeadlessHerdrCheckFailure("ReferenceError: foo is not defined"), false);

  const dir = makeTempWorkspace("herdr-upd-headless-");
  try {
    const homeDir = path.join(dir, "home");
    const targetDir = path.join(homeDir, ".config", "herdr-app");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    for (const m of ["thiscloud-gentle-panel", "thiscloud-tabs", "thiscloud-sidebar"]) {
      fs.mkdirSync(path.join(targetDir, "mods", m), { recursive: true });
      fs.writeFileSync(path.join(targetDir, "mods", m, "main.js"), "export default { init() {}, render() { return null; } };\n");
    }
    fs.writeFileSync(
      path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"),
      JSON.stringify({ name: "thiscloud-mod-herdr", version: "0.11.2", installedBy: "thiscloud-mod-herdr-installer" }),
    );

    const binaryBytes = Buffer.from("ok-bin");
    const binarySha = crypto.createHash("sha256").update(binaryBytes).digest("hex");
    const assetName = "thiscloud-mod-herdr-installer-windows-amd64.exe";
    const fetchFn = async (url) => {
      if (url.endsWith("/releases/latest")) {
        const payload = {
          tag_name: "v0.11.3",
          assets: [
            { name: assetName, browser_download_url: `http://127.0.0.1:19995/${assetName}` },
            { name: "SHA256SUMS.txt", browser_download_url: "http://127.0.0.1:19995/SHA256SUMS.txt" },
          ],
        };
        return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload };
      }
      if (url.endsWith("/SHA256SUMS.txt")) return { ok: true, status: 200, text: async () => `${binarySha}  ${assetName}\n` };
      return { ok: true, status: 200, arrayBuffer: async () => binaryBytes.buffer.slice(binaryBytes.byteOffset, binaryBytes.byteOffset + binaryBytes.byteLength) };
    };

    const nodeCheckCalls = [];
    const res = await runStackUpdate(
      {
        scope: "thiscloud-mod",
        homeDir,
        tmpDir: dir,
        logDir,
        stateFile,
        targetDir,
        extraHomes: [],
        modReleaseApiUrl: "http://127.0.0.1:19995/releases/latest",
      },
      {
        platform: "win32",
        arch: "x64",
        sleep: async () => {},
        fetchFn,
        execCmd: async (cmd, args = []) => {
          if (String(cmd).endsWith(assetName)) return { code: 0, stdout: "ok\n", stderr: "" };
          if (String(cmd).includes("herdr-app") && args[0] === "check") {
            return { code: 1, stdout: "", stderr: "cannot open windows while headless\ncheck failed: panel\n" };
          }
          if (cmd === process.execPath && args[0] === "--check") {
            nodeCheckCalls.push(path.basename(path.dirname(args[1])));
            return { code: 0, stdout: "", stderr: "" };
          }
          if (cmd === "hc") return { code: 127, stdout: "", stderr: "" };
          return { code: 0, stdout: "", stderr: "" };
        },
      },
    );

    assert.equal(res.ok, true, `headless fallback must succeed, got: ${JSON.stringify(res.state.failedSteps)}`);
    assert.deepEqual(nodeCheckCalls, ["thiscloud-gentle-panel", "thiscloud-tabs", "thiscloud-sidebar"]);
    const logText = fs.readFileSync(res.state.logPath, "utf8");
    assert.match(logText, /headless/i);
    assert.match(logText, /node --check|validación estática/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-75 verifier regressions: scrubbed .log on disk, ENOENT not treated as headless, tracedExecCmd across all scopes, RUN SUMMARY sessions, and Windows Path+PATH merge", async () => {
  const mod = await import("../../runtime/herdr-stack-updater.mjs");

  // Defect #2: ENOENT from herdr-app check (e.g. missing imported JS file) must NOT be misclassified as headless.
  assert.equal(
    mod.isHeadlessHerdrCheckFailure("check failed: Error: ENOENT: no such file or directory, open '.../missing.js'"),
    false,
    "ENOENT inside herdr-app check output must NOT trigger headless fallback",
  );

  // Defect #4: buildUpdaterEnv must keep both Path and PATH entries on Windows even when extraEntries is empty,
  // and always use ':' for POSIX platforms.
  const winMerged = mod.buildUpdaterEnv(
    { Path: "C:\\Tools\\A", PATH: "C:\\Tools\\B" },
    "C:\\Users\\tester",
    { existsSync: () => false, statSync: () => ({ isDirectory: () => false }) },
    "win32",
  );
  const winPathKeys = Object.keys(winMerged).filter((k) => k.toLowerCase() === "path");
  assert.equal(winPathKeys.length, 1, "must collapse duplicate Windows Path/PATH keys");
  assert.ok(winMerged[winPathKeys[0]].includes("C:\\Tools\\A"), "must preserve primary Path entry");
  assert.ok(winMerged[winPathKeys[0]].includes("C:\\Tools\\B"), "must preserve secondary PATH entry when extraEntries is empty");

  const posixEnv = mod.buildUpdaterEnv(
    { PATH: "/usr/bin" },
    "/Users/tester",
    { existsSync: (p) => p === "/opt/homebrew/bin", statSync: () => ({ isDirectory: () => true }) },
    "darwin",
  );
  assert.equal(posixEnv.PATH, "/usr/bin:/opt/homebrew/bin");

  const dir = makeTempWorkspace("herdr-upd-verifier-");
  try {
    const homeDir = path.join(dir, "home");
    const targetDir = path.join(homeDir, ".config", "herdr-app");
    const logDir = path.join(homeDir, ".gentle-shell", "update-logs");
    const stateFile = path.join(logDir, "current-run.json");
    fs.mkdirSync(path.join(homeDir, ".gentle-shell", "agent"), { recursive: true });
    for (const m of ["thiscloud-gentle-panel", "thiscloud-tabs", "thiscloud-sidebar"]) {
      fs.mkdirSync(path.join(targetDir, "mods", m), { recursive: true });
      fs.writeFileSync(path.join(targetDir, "mods", m, "main.js"), "export default { init() {}, render() { return null; } };\n");
    }

    // Defect #1 & #3: non-mod scope (`gentle-shell`) must scrub secrets written to .log on disk,
    // emit [CMD]/[CMD END] traces, and report reloaded/skipped sessions in RUN SUMMARY.
    const res = await runStackUpdate(
      { scope: "gentle-shell", homeDir, tmpDir: dir, logDir, stateFile, extraHomes: [] },
      {
        sleep: async () => {},
        execCmd: async (cmd, args = [], opts = {}) => {
          if (cmd === "gentle-shell" && args[0] === "--version") {
            return { code: 0, stdout: '{"gentleShell":"5.4.0-main.aaaa111","pi":"1.11.0"}\n', stderr: "" };
          }
          if (cmd === "gentle-shell" && args[0] === "upgrade") {
            // Stream a secret split across chunks + ANSI escapes
            opts.onOutput?.("\u001b[31mAuthorization: Bearer superSecret");
            opts.onOutput?.("Token987654321 token=my_secret_val\n");
            return { code: 0, stdout: "ok\n", stderr: "" };
          }
          if (cmd === "hc" && args[0] === "ls") {
            return {
              code: 0,
              stdout: JSON.stringify({
                terminals: [
                  { address: "t1", agent: "gentle-shell", status: "idle" },
                  { address: "t2", agent: "gentle-shell", status: "working" },
                ],
              }),
              stderr: "",
            };
          }
          if (cmd === "hc" && args[0] === "send") return { code: 0, stdout: "ok\n", stderr: "" };
          return { code: 0, stdout: "ok\n", stderr: "" };
        },
      },
    );
    assert.equal(res.ok, true);
    const logText = fs.readFileSync(res.state.logPath, "utf8");
    assert.equal(logText.includes("superSecretToken987654321"), false, "raw Bearer secret must NEVER be written to .log on disk");
    assert.equal(logText.includes("my_secret_val"), false, "raw token= value must NEVER be written to .log on disk");
    assert.equal(logText.includes("\u001b["), false, "ANSI escape codes must be stripped from .log on disk");
    assert.match(logText, /Bearer \[redacted\]/);
    assert.match(logText, /token=\[redacted\]/);
    assert.match(logText, /\[CMD\] gentle-shell upgrade --channel main/);
    assert.match(logText, /\[CMD END\] exit=0/);
    assert.match(logText, /\[CMD\] hc ls --json/);
    assert.match(logText, /sessions=reloaded:t1 skippedWorking:t2/);

    // Defect #2 end-to-end: ENOENT from herdr-app check must fail mod-herdr-check (not pass via node --check).
    const repoDir = path.join(dir, "repo");
    fs.mkdirSync(path.join(repoDir, "tools"), { recursive: true });
    fs.writeFileSync(path.join(repoDir, "tools", "install.mjs"), "// mock installer\n");
    fs.writeFileSync(
      path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"),
      JSON.stringify({ name: "thiscloud-mod-herdr", version: "0.11.2", repoRoot: repoDir }),
    );
    const resEnoent = await runStackUpdate(
      { scope: "thiscloud-mod", homeDir, tmpDir: dir, logDir, stateFile, targetDir, repoRoot: repoDir, extraHomes: [] },
      {
        sleep: async () => {},
        execCmd: async (cmd, args = []) => {
          if (cmd === process.execPath && String(args[0] || "").endsWith("install.mjs")) return { code: 0, stdout: "installed\n", stderr: "" };
          if (String(cmd).includes("herdr-app") && args[0] === "check") {
            return { code: 1, stdout: "", stderr: "check failed: ENOENT: no such file or directory, open '.../missing.js'\n" };
          }
          if (cmd === "hc") return { code: 127, stdout: "", stderr: "" };
          return { code: 0, stdout: "ok\n", stderr: "" };
        },
      },
    );
    assert.equal(resEnoent.ok, false, "mod-herdr-check must FAIL when herdr-app check reports ENOENT");
    assert.equal(resEnoent.state.steps.find((s) => s.id === "mod-herdr-check")?.status, "failed");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("TMH-76 T1: verify-updater-matrix.mjs resolves platform binaries and macos-15 pre-release workflow satisfies security & pinning policy", async () => {
  const wfPath = new URL("../../.github/workflows/macos-prerelease-verify.yml", import.meta.url);
  assert.equal(fs.existsSync(wfPath), true, ".github/workflows/macos-prerelease-verify.yml must exist");
  const wfText = fs.readFileSync(wfPath, "utf8");
  assert.match(wfText, /runs-on:\s*macos-15/);
  assert.match(wfText, /workflow_dispatch:/);
  assert.match(wfText, /pull_request:/);
  assert.match(wfText, /permissions:\s*\n\s*contents:\s*read/);
  assert.match(wfText, /persist-credentials:\s*false/);
  assert.match(wfText, /node tools\/verify-updater-matrix\.mjs/);
  // Every GitHub Action must be pinned to a full 40-char commit SHA (zizmor / repo policy)
  const usesLines = wfText.match(/uses:\s*[^\n]+/g) || [];
  assert.ok(usesLines.length >= 3, "must configure checkout, node, and go actions");
  for (const line of usesLines) {
    assert.match(line, /@[0-9a-f]{40}\b/, `action must be SHA-pinned: ${line}`);
  }

  const matrixMod = await import("../../tools/verify-updater-matrix.mjs");
  assert.equal(typeof matrixMod.resolveDefaultBinaryPath, "function");
  assert.equal(typeof matrixMod.runUpdaterMatrixVerification, "function");

  assert.ok(
    matrixMod.resolveDefaultBinaryPath("/repo", "darwin", "arm64").endsWith("thiscloud-mod-herdr-installer-darwin-arm64"),
  );
  assert.ok(
    matrixMod.resolveDefaultBinaryPath("/repo", "linux", "x64").endsWith("thiscloud-mod-herdr-installer-linux-amd64"),
  );
  assert.ok(
    matrixMod.resolveDefaultBinaryPath("/repo", "win32", "x64").endsWith("thiscloud-mod-herdr-installer-windows-amd64.exe"),
  );
});

test("TMH-79 S1/S2: probeLocalStackVersions discovers bundled gentle-ai & Windows .cmd launcher, and stack-updates-model never lies with green Al dia when Gentle Shell is unverified", async () => {
  const updaterMod = await import("../../runtime/herdr-stack-updater.mjs");
  assert.equal(typeof updaterMod.probeLocalStackVersions, "function", "herdr-stack-updater.mjs must export probeLocalStackVersions");
  assert.equal(typeof updaterMod.resolveBundledGentleAiBinary, "function", "herdr-stack-updater.mjs must export resolveBundledGentleAiBinary");

  const tmpHome = makeTempWorkspace("tmh79-probe-home-");
  try {
    // Simulate self-contained gentle-shell with bundled gentle-ai under .local/lib/node_modules/gentle-pi/.gentle-ai/v5.4.0/
    const bundledAiDir = path.join(tmpHome, ".local", "lib", "node_modules", "gentle-pi", ".gentle-ai", "v5.4.0");
    const bundledAiBin = path.join(bundledAiDir, "gentle-ai");
    const binDir = path.join(tmpHome, ".local", "bin");
    const shellBin = path.join(binDir, "gentle-shell");
    fs.mkdirSync(bundledAiDir, { recursive: true });
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(bundledAiBin, "#!/bin/sh\necho gentle-ai v5.4.0\n", { mode: 0o755 });
    fs.writeFileSync(shellBin, "#!/bin/sh\n", { mode: 0o755 });

    const foundBundled = updaterMod.resolveBundledGentleAiBinary(tmpHome, { PATH: binDir }, "linux");
    assert.equal(foundBundled, bundledAiBin, "must discover bundled gentle-ai inside gentle-pi/.gentle-ai/");

    const probe = await updaterMod.probeLocalStackVersions({
      homeDir: tmpHome,
      env: { PATH: binDir },
      platform: "linux",
      execCmd: async (cmd, args) => {
        if (String(cmd).includes("gentle-shell") && args.includes("--json")) {
          return {
            code: 0,
            stdout: JSON.stringify({
              schema: "gentle-shell.version/v1",
              gentleShell: "5.6.0-main.1fdb69f489d0",
              pi: "1.12.0",
              home: { mode: "isolated", dir: path.join(tmpHome, ".gentle-shell", "agent") },
            }),
            stderr: "",
          };
        }
        if (String(cmd) === bundledAiBin) {
          return { code: 0, stdout: "gentle-ai 5.4.0\n", stderr: "" };
        }
        return { code: 1, stdout: "", stderr: "" };
      },
    });

    assert.equal(probe.schema, "thiscloud.stack-probe/v1");
    assert.equal(probe.gentleShell, "5.6.0-main.1fdb69f489d0");
    assert.equal(probe.pi, "1.12.0");
    assert.equal(probe.gentleAi, "5.4.0");
    assert.equal(probe.launcherPath, shellBin);
    assert.equal(probe.sources.gentleShell, "path");
    assert.equal(probe.sources.gentleAi, "bundled");
    assert.equal(probe.sources.engram, "missing");

    // S2: When Gentle Shell is unverified (null version + null commit), VM MUST flag shellUnverified/hasUnverifiedCore and NEVER claim "Todo el stack está al día"
    const vmUnverified = buildStackUpdatesViewModel({
      channel: "main",
      gentleShellVersion: null,
      gentleAiVersion: null,
      engramVersion: "3.9.0",
      latestShellSha: "a".repeat(40),
      latestGentleAiSha: "b".repeat(40),
      latestEngramSha: "0308b9c1afc1" + "0".repeat(28),
      extensionUpdates: [],
      extensionCheckedCount: 2,
      checkedAt: Date.now(),
    });
    assert.equal(vmUnverified.shellUnverified, true);
    assert.equal(vmUnverified.hasUnverifiedCore, true);
    assert.doesNotMatch(vmUnverified.headline, /Todo el stack está al día/i);

    // S2: When Gentle Shell IS verified and gentle-ai is bundled or missing (optional standalone), VM treats stack cleanly without alarming "sin verificar" on Gentle AI
    const vmBundled = buildStackUpdatesViewModel({
      channel: "main",
      gentleShellVersion: "5.6.0-main.1fdb69f489d0",
      piVersion: "1.12.0",
      gentleAiVersion: "5.4.0",
      gentleAiSource: "bundled",
      engramVersion: "3.9.0",
      shellCommit: "1fdb69f489d0",
      latestShellSha: "1fdb69f489d0" + "0".repeat(28),
      latestGentleAiSha: "b".repeat(40),
      latestEngramSha: "0308b9c1afc1" + "0".repeat(28),
      extensionUpdates: [],
      extensionCheckedCount: 2,
      checkedAt: Date.now(),
    });
    assert.equal(vmBundled.shellUnverified, false);
    assert.equal(vmBundled.hasUnverifiedCore, false);
    const aiRow = vmBundled.rows.find((r) => r.label === "Gentle AI");
    assert.match(aiRow.value, /incluido en Gentle Shell/i);
    assert.equal(aiRow.badge?.label, "Incluido");

    const vmMissingAiWithShell = buildStackUpdatesViewModel({
      channel: "main",
      gentleShellVersion: "5.6.0-main.1fdb69f489d0",
      piVersion: "1.12.0",
      gentleAiVersion: null,
      gentleAiSource: "missing",
      shellCommit: "1fdb69f489d0",
      latestShellSha: "1fdb69f489d0" + "0".repeat(28),
      checkedAt: Date.now(),
    });
    const aiRowOptional = vmMissingAiWithShell.rows.find((r) => r.label === "Gentle AI");
    assert.match(aiRowOptional.value, /incluido en Gentle Shell|opcional/i);
    assert.notEqual(aiRowOptional.value, "sin verificar");

    // S2 UI view check: settings-modal-view.js must check hasUnverifiedCore before showing Al día and mark Pi standalone as included when gentleInstalled
    const viewSrc = fs.readFileSync(new URL("../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url), "utf8");
    assert.match(viewSrc, /hasUnverifiedCore/, "settings-modal-view.js must guard green Al día badge/banner against unverified Gentle Shell");
    assert.match(viewSrc, /Incluido dentro de Gentle Shell/i, "Integrations view must explain Pi is already included inside Gentle Shell");

    // S1 Windows simulation (`win32` pathMod + `.cmd` shim + `Path` + `LOCALAPPDATA` bundled `gentle-ai.exe`)
    const fakeWinFiles = new Set([
      "C:\\Users\\sislo\\AppData\\Roaming\\npm\\gentle-shell.cmd",
      "C:\\Users\\sislo\\AppData\\Local\\gentle-shell\\versions\\5.6.0\\node_modules\\gentle-pi\\.gentle-ai\\v5.4.0\\gentle-ai.exe",
    ]);
    const fakeWinDirs = new Map([
      ["C:\\Users\\sislo\\AppData\\Roaming\\npm", []],
      ["C:\\Users\\sislo\\AppData\\Local\\gentle-shell\\versions", ["5.6.0"]],
      ["C:\\Users\\sislo\\AppData\\Local\\gentle-shell\\versions\\5.6.0\\node_modules\\gentle-pi\\.gentle-ai", ["v5.4.0"]],
    ]);
    const fakeWinFs = {
      existsSync: (p) => fakeWinFiles.has(p) || fakeWinDirs.has(p),
      statSync: (p) => {
        if (fakeWinFiles.has(p)) return { isFile: () => true, isDirectory: () => false };
        if (fakeWinDirs.has(p)) return { isFile: () => false, isDirectory: () => true };
        throw new Error(`ENOENT: ${p}`);
      },
      readdirSync: (p) => {
        const list = fakeWinDirs.get(p);
        if (!list) throw new Error(`ENOENT: ${p}`);
        return list.map((name) => ({ name, isDirectory: () => true }));
      },
      realpathSync: (p) => p,
      readFileSync: () => { throw new Error("ENOENT"); },
    };
    const winEnv = {
      Path: "C:\\Windows\\System32",
      PATHEXT: ".COM;.EXE;.BAT;.CMD",
      APPDATA: "C:\\Users\\sislo\\AppData\\Roaming",
      LOCALAPPDATA: "C:\\Users\\sislo\\AppData\\Local",
    };
    const winProbe = await updaterMod.probeLocalStackVersions({
      homeDir: "C:\\Users\\sislo",
      env: winEnv,
      platform: "win32",
      fsImpl: fakeWinFs,
      execCmd: async (cmd, args) => {
        if (String(cmd).endsWith("gentle-shell.cmd") && args.includes("--json")) {
          return { code: 0, stdout: '{"gentleShell":"5.6.0-main.1fdb69f489d0","pi":"1.12.0"}\n', stderr: "" };
        }
        if (String(cmd).endsWith("gentle-ai.exe")) {
          return { code: 0, stdout: "gentle-ai 5.4.0\n", stderr: "" };
        }
        return { code: 1, stdout: "", stderr: "" };
      },
    });
    assert.equal(winProbe.launcherPath, "C:\\Users\\sislo\\AppData\\Roaming\\npm\\gentle-shell.cmd");
    assert.equal(winProbe.gentleShell, "5.6.0-main.1fdb69f489d0");
    assert.equal(winProbe.pi, "1.12.0");
    assert.equal(winProbe.gentleAi, "5.4.0");
    assert.equal(winProbe.sources.gentleShell, "path");
    assert.equal(winProbe.sources.gentleAi, "bundled");
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test("TMH-82: cleanupPostUpdateRuntimeState clears jiti, sweeps dead desktop/ orphans, prunes >24h attachments, and safely shuts down idle voice_server", async () => {
  const net = await import("node:net");
  const updaterMod = await import("../../runtime/herdr-stack-updater.mjs");
  assert.equal(typeof updaterMod.cleanupPostUpdateRuntimeState, "function");
  assert.equal(typeof updaterMod.isSandboxTargetDir, "function");

  assert.equal(updaterMod.isSandboxTargetDir("/tmp/herdr-sandbox-test/herdr-app"), true);
  assert.equal(updaterMod.isSandboxTargetDir("/var/tmp/herdr-test"), true);
  assert.equal(updaterMod.isSandboxTargetDir("/home/user/.config/herdr-app"), false);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "tmh82-cleanup-"));
  const homeDir = path.join(tmpRoot, "home");
  const targetDir = path.join(homeDir, ".config", "herdr-app");
  const agentDir = path.join(homeDir, ".gentle-shell", "agent");
  const desktopDir = path.join(agentDir, "desktop");
  const runtimeDir = path.join(tmpRoot, "run");
  fs.mkdirSync(path.join(homeDir, ".cache", "pi-tmp", "jiti"), { recursive: true });
  fs.writeFileSync(path.join(homeDir, ".cache", "pi-tmp", "jiti", "stale.cjs"), "x", "utf8");

  // Live session (our own PID) vs dead session
  fs.mkdirSync(path.join(desktopDir, "sessions"), { recursive: true });
  fs.writeFileSync(
    path.join(desktopDir, "sessions", "live-s.json"),
    JSON.stringify({ identity: { sessionId: "live-s", pid: process.pid } }),
    "utf8",
  );
  for (const sub of ["thiscloud-inbox", "thiscloud-outbox", "thiscloud-jobs-inbox", "thiscloud-jobs-outbox", "thiscloud-mcp-inbox", "thiscloud-mcp-outbox"]) {
    fs.mkdirSync(path.join(desktopDir, sub, "live-s"), { recursive: true });
    fs.mkdirSync(path.join(desktopDir, sub, "dead-empty"), { recursive: true });
    const oldNonEmpty = path.join(desktopDir, sub, "dead-old");
    fs.mkdirSync(oldNonEmpty, { recursive: true });
    const rec = path.join(oldNonEmpty, "r.json");
    fs.writeFileSync(rec, "{}", "utf8");
    const old = new Date(Date.now() - 20 * 60_000);
    fs.utimesSync(rec, old, old);
    fs.utimesSync(oldNonEmpty, old, old);
  }
  fs.mkdirSync(path.join(desktopDir, "thiscloud-jobs"), { recursive: true });
  fs.writeFileSync(path.join(desktopDir, "thiscloud-jobs", "dead-j.json"), JSON.stringify({ pid: 99999999 }), "utf8");
  fs.writeFileSync(path.join(desktopDir, "thiscloud-jobs", "live-s.json"), JSON.stringify({ pid: process.pid }), "utf8");
  fs.mkdirSync(path.join(desktopDir, "thiscloud-mcp"), { recursive: true });
  fs.writeFileSync(path.join(desktopDir, "thiscloud-mcp", "dead-m.json"), JSON.stringify({ pid: 99999999 }), "utf8");
  const staleVoice = path.join(desktopDir, "herdr-voice-result-old.json");
  fs.writeFileSync(staleVoice, "{}", "utf8");
  const oldVoiceTs = new Date(Date.now() - 20 * 60_000);
  fs.utimesSync(staleVoice, oldVoiceTs, oldVoiceTs);

  // Composer attachments: 1 stale (>24h) + 1 fresh
  const attachDir = path.join(targetDir, "data", "thiscloud-composer-attachments");
  fs.mkdirSync(attachDir, { recursive: true });
  const oldAtt = path.join(attachDir, "old.png");
  const newAtt = path.join(attachDir, "new.png");
  fs.writeFileSync(oldAtt, "old", "utf8");
  fs.writeFileSync(newAtt, "new", "utf8");
  const twoDaysAgo = new Date(Date.now() - 48 * 3600_000);
  fs.utimesSync(oldAtt, twoDaysAgo, twoDaysAgo);

  // Mock 2 Unix voice sockets: one idle (accepts SERVER_SHUTDOWN -> shutdown), one busy (returns busy)
  const idleSockDir = path.join(runtimeDir, "pi-voice-parakeet");
  const busySockDir = path.join(runtimeDir, "pi-voice-whisper");
  fs.mkdirSync(idleSockDir, { recursive: true });
  fs.mkdirSync(busySockDir, { recursive: true });
  const idleSock = path.join(idleSockDir, "server.sock");
  const busySock = path.join(busySockDir, "server.sock");
  let idleReceivedOp = null;
  let busyReceivedOp = null;

  const idleSrv = net.createServer((conn) => {
    conn.write('{"kind":"ready"}\n');
    let buf = "";
    conn.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      if (buf.includes("\n")) {
        const msg = JSON.parse(buf.trim());
        idleReceivedOp = msg.op;
        conn.write('{"kind":"shutdown"}\n');
        conn.end();
      }
    });
  });
  const busySrv = net.createServer((conn) => {
    conn.write('{"kind":"ready"}\n');
    let buf = "";
    conn.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      if (buf.includes("\n")) {
        const msg = JSON.parse(buf.trim());
        busyReceivedOp = msg.op;
        conn.write('{"kind":"busy"}\n');
        conn.end();
      }
    });
  });

  try {
    await new Promise((resolve) => idleSrv.listen(idleSock, resolve));
    await new Promise((resolve) => busySrv.listen(busySock, resolve));

    const summary = await updaterMod.cleanupPostUpdateRuntimeState({
      homeDir,
      agentDirs: [agentDir],
      targetDir,
      runtimeDir,
      skipVoiceRestart: false,
    });

    assert.equal(summary.jitiCleared, true);
    assert.equal(fs.existsSync(path.join(homeDir, ".cache", "pi-tmp", "jiti")), false);
    assert.ok(summary.desktopSwept >= 15, `expected >= 15 desktop orphans swept, got ${summary.desktopSwept}`);
    assert.equal(fs.existsSync(path.join(desktopDir, "thiscloud-jobs-inbox", "live-s")), true);
    assert.equal(fs.existsSync(path.join(desktopDir, "thiscloud-jobs", "live-s.json")), true);
    assert.equal(fs.existsSync(path.join(desktopDir, "thiscloud-jobs", "dead-j.json")), false);
    assert.equal(fs.existsSync(path.join(desktopDir, "thiscloud-mcp", "dead-m.json")), false);
    assert.equal(fs.existsSync(staleVoice), false);
    assert.equal(summary.attachmentsPruned, 1);
    assert.equal(fs.existsSync(oldAtt), false);
    assert.equal(fs.existsSync(newAtt), true);
    assert.equal(idleReceivedOp, "SERVER_SHUTDOWN");
    assert.equal(busyReceivedOp, "SERVER_SHUTDOWN");
    assert.equal(summary.voiceStopped, 1);
    assert.equal(summary.voiceSkippedBusy, 1);

    // Windows platform safely skips Unix sockets
    const winSummary = await updaterMod.cleanupPostUpdateRuntimeState({
      homeDir,
      agentDirs: [agentDir],
      targetDir,
      runtimeDir,
      platform: "win32",
    });
    assert.equal(winSummary.voiceStopped, 0);
    assert.equal(winSummary.voiceSkippedBusy, 0);
  } finally {
    idleSrv.close();
    busySrv.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
