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
