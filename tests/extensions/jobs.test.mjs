import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  THISCLOUD_JOBS_ACTION_SCHEMA,
  THISCLOUD_JOBS_NOTICE_TYPE,
  THISCLOUD_JOBS_STATE_SCHEMA,
  buildJobControlNotice,
  createThiscloudJobsExtension,
  detectNetworkBoundCommand,
  parseProcStat,
  readProcStat,
  validatePgidControlTarget,
} from "../../extensions/thiscloud-herdr-jobs.js";
import {
  TRANSCRIBE_JOB_SCHEMA,
  buildTranscribeJobPaths,
  cancelTranscriptionJob,
  pauseTranscriptionJob,
  readTranscriptionJobOutput,
  resumeTranscriptionJob,
} from "../../extensions/thiscloud-herdr-transcribe/runner.mjs";
import {
  JOBS_STATE_SCHEMA,
  parseJobsStateSnapshot,
} from "../../mods/thiscloud-gentle-panel/core/feed.js";
import {
  THISCLOUD_JOBS_ACTION_SCHEMA as PANEL_JOBS_ACTION_SCHEMA,
  buildCancelJobAction,
  buildJobsInboxPath,
  buildJobsOutboxPath,
  buildThiscloudJobsAction,
  dispatchCancelJob,
  dispatchJobsAction,
} from "../../mods/thiscloud-gentle-panel/core/actions.js";
import {
  buildJobsCardModel,
  clampJobInspectorSize,
  computeResizedJobInspectorSize,
  formatJobElapsed,
} from "../../mods/thiscloud-gentle-panel/features/jobs/jobs-model.js";
import { buildRailBadges } from "../../mods/thiscloud-gentle-panel/shell/rail-model.js";

async function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-jobs-test-"));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function spawnDetachedSleeper() {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000);"], {
    detached: true,
    stdio: "ignore",
  });
  return child;
}

function killChildHard(child) {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, "SIGCONT");
  } catch {
    // ignore
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      // ignore
    }
  }
}

test("parseProcStat parses comm with spaces and nested parentheses accurately", () => {
  const raw = "4210 (node (worker 1)) T 1000 4210 1000 0 -1 4194304 1 0 0 0 10 2 0 0 20 0 1 0 9876543 100 10 0";
  const parsed = parseProcStat(raw);
  assert.equal(parsed.pid, 4210);
  assert.equal(parsed.comm, "node (worker 1)");
  assert.equal(parsed.state, "T");
  assert.equal(parsed.ppid, 1000);
  assert.equal(parsed.pgrp, 4210);
  assert.equal(parsed.startTimeJiffies, "9876543");
});

test("detectNetworkBoundCommand flags remote HTTP/API/DB commands and leaves local CPU commands clean", () => {
  assert.equal(detectNetworkBoundCommand("curl -sf https://api.banco.local/v1/person"), true);
  assert.equal(detectNetworkBoundCommand("gh run watch 12345 --exit-status"), true);
  assert.equal(detectNetworkBoundCommand("psql postgres://host/db -c 'select 1'"), true);
  assert.equal(detectNetworkBoundCommand("npm test -- --watch=false"), false);
  assert.equal(detectNetworkBoundCommand("python3 scripts/train.py --epochs 5"), false);
  assert.equal(detectNetworkBoundCommand("cargo build --release"), false);
});

test("validatePgidControlTarget enforces PID-reuse immunity and never targets self/parent/non-leader", () => {
  const selfPid = 5000;
  const selfPpid = 4000;
  const okMeta = { pgid: 7100, startTimeJiffies: "123456" };
  const okStat = { pid: 7100, state: "S", ppid: 5000, pgrp: 7100, startTimeJiffies: "123456" };

  assert.equal(validatePgidControlTarget(okMeta, okStat, { selfPid, selfPpid }).ok, true);
  assert.equal(
    validatePgidControlTarget({ pgid: selfPid, startTimeJiffies: "1" }, { ...okStat, pid: selfPid, pgrp: selfPid, startTimeJiffies: "1" }, { selfPid, selfPpid }).ok,
    false,
  );
  assert.equal(
    validatePgidControlTarget({ pgid: selfPpid, startTimeJiffies: "1" }, { ...okStat, pid: selfPpid, pgrp: selfPpid, startTimeJiffies: "1" }, { selfPid, selfPpid }).ok,
    false,
  );
  assert.equal(
    validatePgidControlTarget(okMeta, { ...okStat, startTimeJiffies: "999999" }, { selfPid, selfPpid }).reason,
    "pid_reused",
  );
  assert.equal(
    validatePgidControlTarget(okMeta, { ...okStat, pgrp: 5000 }, { selfPid, selfPpid }).reason,
    "not_group_leader",
  );
  assert.equal(
    validatePgidControlTarget(okMeta, null, { selfPid, selfPpid }).reason,
    "process_gone",
  );
  // Fail closed when startTimeJiffies is missing/null (anti-PID-reuse invariant)
  assert.equal(
    validatePgidControlTarget({ pgid: 7100, startTimeJiffies: null }, okStat, { selfPid, selfPpid }).reason,
    "missing_start_time",
  );
  assert.equal(
    validatePgidControlTarget({ pgid: 7100, startTimeJiffies: "" }, okStat, { selfPid, selfPpid }).reason,
    "missing_start_time",
  );
  assert.equal(
    validatePgidControlTarget(okMeta, { ...okStat, pid: 7101 }, { selfPid, selfPpid }).reason,
    "pid_mismatch",
  );
});

test("buildJobControlNotice produces explicit agent-facing notices with caveats for pause/resume/cancel/rerun", () => {
  const pauseNotice = buildJobControlNotice({
    action: "pause",
    jobId: "job-7",
    source: "gentle-pi",
    label: "Person API suite",
    networkWarning: true,
    timeoutWarning: false,
  });
  assert.match(pauseNotice, /paused/i);
  assert.match(pauseNotice, /job-7/);
  assert.match(pauseNotice, /network|socket|timeout/i);

  const resumeNotice = buildJobControlNotice({
    action: "resume",
    jobId: "job-7",
    source: "gentle-pi",
    label: "Person API suite",
  });
  assert.match(resumeNotice, /resumed/i);
  assert.match(resumeNotice, /job-7/);

  const rerunNotice = buildJobControlNotice({
    action: "rerun",
    jobId: "job-7",
    source: "gentle-pi",
    label: "Person API suite",
    command: "npm test",
  });
  assert.match(rerunNotice, /rerun|re-run/i);
  assert.match(rerunNotice, /job-7/);
});

test("thiscloud-herdr-jobs tracks real detached Linux child PGID, pauses (SIGSTOP), resumes (SIGCONT), cancels safely, and notifies agent", { skip: process.platform !== "linux" ? "Requires Linux /proc/<pid>/stat" : false }, async () => {
  await withTempDir(async (tmp) => {
    const agentDir = path.join(tmp, "agent");
    const sessionId = "sess-jobs-e2e";
    const logPath = path.join(tmp, "job-1.log");
    fs.writeFileSync(logPath, "line 1\nline 2\nline 3\n", "utf8");

    const handlers = new Map();
    const sentMessages = [];
    let activeJob = null;
    let observer = null;
    let child = null;
    let serviceCancelledId = null;
    let stateAtCancelCall = null;

    const fakeService = {
      schema: "gentle-pi.desktop-jobs-service/v1",
      read() {
        return {
          sessionId,
          jobs: activeJob ? [activeJob] : [],
        };
      },
      async cancel(id) {
        serviceCancelledId = id;
        // Wait briefly for kernel SIGCONT delivery so we verify SIGCONT ran BEFORE service.cancel
        const stat = await waitForProcState(child.pid, (s) => s !== "T" && s !== "t", 250);
        stateAtCancelCall = stat?.state ?? null;
        if (activeJob && activeJob.id === id) {
          activeJob = { ...activeJob, status: "stopped", endedAt: Date.now() };
          killChildHard(child);
          observer?.(sessionId);
          return { kind: "ok", job: activeJob };
        }
        return { kind: "not_found" };
      },
      output(id) {
        if (activeJob && activeJob.id === id) {
          return {
            kind: "ok",
            view: { job: activeJob, output: ["line 1", "line 2"], truncated: false },
          };
        }
        return { kind: "not_found" };
      },
      observe(cb) {
        observer = cb;
        return () => {
          observer = null;
        };
      },
      dispose() {},
    };

    const pi = {
      on(event, fn) {
        handlers.set(event, fn);
      },
      events: {
        emit(channel, payload) {
          if (channel === "gentle:desktop:jobs-service") {
            payload.respond(fakeService);
          }
        },
      },
      sendMessage(message, options) {
        sentMessages.push({ message, options });
      },
    };

    const ctx = {
      cwd: tmp,
      sessionManager: { getSessionId: () => sessionId },
    };

    const ext = createThiscloudJobsExtension(pi, { agentDir, pollIntervalMs: 40 });
    try {
      await handlers.get("session_start")({}, ctx);

      // Simulate bash_background tool_call -> spawns detached child -> tool_result
      await handlers.get("tool_call")(
        {
          toolName: "bash_background",
          toolCallId: "tc-1",
          input: { command: "node -e 'setInterval(()=>{}, 1000)'", label: "Local worker" },
        },
        ctx,
      );

      child = spawnDetachedSleeper();
      activeJob = {
        id: "job-1",
        kind: "command",
        label: "Local worker",
        status: "running",
        startedAt: Date.now(),
        stopping: false,
      };

      await handlers.get("tool_result")(
        {
          toolName: "bash_background",
          toolCallId: "tc-1",
          isError: false,
          details: {
            gentleJobs: {
              jobId: "job-1",
              kind: "command",
              label: "Local worker",
              status: "running",
              outputPath: logPath,
            },
          },
        },
        ctx,
      );

      // Snapshot should include job-1 with pause capability enabled
      const stateFile = path.join(agentDir, "desktop", "thiscloud-jobs", `${sessionId}.json`);
      assert.equal(fs.existsSync(stateFile), true);
      const state1 = JSON.parse(fs.readFileSync(stateFile, "utf8"));
      assert.equal(state1.schema, THISCLOUD_JOBS_STATE_SCHEMA);
      assert.equal(state1.jobs.length, 1);
      assert.equal(state1.jobs[0].id, "job-1");
      assert.equal(state1.jobs[0].pgid, child.pid);
      assert.equal(state1.jobs[0].capabilities.pause, true);
      assert.equal(state1.jobs[0].capabilities.cancel, true);

      // Helper to dispatch action via inbox and wait for outbox receipt
      const sendInbox = async (actionObj) => {
        const inboxFile = buildJobsInboxPath(agentDir, sessionId, actionObj.id);
        const outboxFile = buildJobsOutboxPath(agentDir, sessionId, actionObj.id);
        fs.mkdirSync(path.dirname(inboxFile), { recursive: true });
        fs.writeFileSync(inboxFile, `${JSON.stringify(actionObj)}\n`, "utf8");
        const deadline = Date.now() + 2500;
        while (Date.now() < deadline) {
          if (fs.existsSync(outboxFile)) {
            return JSON.parse(fs.readFileSync(outboxFile, "utf8"));
          }
          await new Promise((r) => setTimeout(r, 25));
        }
        throw new Error(`Timed out waiting for outbox receipt for ${actionObj.kind}`);
      };

      // 1. Inspect output
      const inspectRes = await sendInbox(buildThiscloudJobsAction(sessionId, "inspect_output", { jobId: "job-1", source: "gentle-pi" }));
      assert.equal(inspectRes.ok, true);
      assert.match(inspectRes.result.outputText, /line 3/);
      assert.equal(inspectRes.result.outputPath, logPath);

      // 2. Pause via SIGSTOP
      const pauseRes = await sendInbox(buildThiscloudJobsAction(sessionId, "pause_job", { jobId: "job-1", source: "gentle-pi" }));
      assert.equal(pauseRes.ok, true);
      const statPaused = readProcStat(child.pid);
      assert.equal(statPaused.state, "T");
      assert.equal(sentMessages.length, 1);
      assert.equal(sentMessages[0].message.customType, THISCLOUD_JOBS_NOTICE_TYPE);
      assert.equal(sentMessages[0].options.deliverAs, "steer");
      assert.equal(sentMessages[0].options.triggerTurn, true);

      // 3. Resume via SIGCONT
      const resumeRes = await sendInbox(buildThiscloudJobsAction(sessionId, "resume_job", { jobId: "job-1", source: "gentle-pi" }));
      assert.equal(resumeRes.ok, true);
      const statResumed = readProcStat(child.pid);
      assert.notEqual(statResumed.state, "T");
      assert.equal(sentMessages.length, 2);

      // 4. Pause again, then Cancel -> must SIGCONT before service.cancel and not duplicate agent notice
      await sendInbox(buildThiscloudJobsAction(sessionId, "pause_job", { jobId: "job-1", source: "gentle-pi" }));
      const countBeforeCancel = sentMessages.length;
      const cancelRes = await sendInbox(buildThiscloudJobsAction(sessionId, "cancel_job", { jobId: "job-1", source: "gentle-pi" }));
      assert.equal(cancelRes.ok, true);
      assert.equal(serviceCancelledId, "job-1");
      assert.notEqual(stateAtCancelCall, "T");
      assert.equal(sentMessages.length, countBeforeCancel);

      // 5. Rerun via agent steer notice
      const rerunRes = await sendInbox(buildThiscloudJobsAction(sessionId, "rerun_job", { jobId: "job-1", source: "gentle-pi" }));
      assert.equal(rerunRes.ok, true);
      assert.equal(sentMessages.length, countBeforeCancel + 1);
      assert.match(sentMessages.at(-1).message.content, /job-1/);
    } finally {
      ext.dispose();
      killChildHard(child);
    }
  });
});

async function waitForProcState(pid, predicate, timeoutMs = 400) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = readProcStat(pid);
    if (last && predicate(last.state)) return last;
    await new Promise((r) => setTimeout(r, 15));
  }
  return last;
}

test("transcribe runner supports pause, resume, cancel and output reading on real detached worker", { skip: process.platform !== "linux" ? "Requires Linux /proc/<pid>/stat" : false }, async () => {
  await withTempDir(async (tmp) => {
    const agentDir = path.join(tmp, "agent");
    const sessionId = "sess-tr-1";
    const jobId = "tr_test_1";
    const sourceMediaPath = path.join(tmp, "demo.mp3");
    const paths = buildTranscribeJobPaths(agentDir, sessionId, jobId, sourceMediaPath);
    fs.mkdirSync(paths.jobsDir, { recursive: true });
    fs.writeFileSync(paths.outputPath, "# Transcripción\n\nHola mundo\n", "utf8");

    const child = spawnDetachedSleeper();
    try {
      const stat = readProcStat(child.pid);
      const state = {
        schema: TRANSCRIBE_JOB_SCHEMA,
        jobId,
        sessionId,
        label: "Audio (demo.mp3)",
        fileName: "demo.mp3",
        mediaKind: "audio",
        sourcePath: sourceMediaPath,
        outputPath: paths.outputPath,
        status: "transcribing",
        model: "large-v3",
        language: "es",
        percent: 42,
        totalSec: 120,
        processedSec: 50,
        etaSec: 30,
        pid: child.pid,
        pgid: child.pid,
        startTimeJiffies: stat.startTimeJiffies,
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        previewText: "Hola mundo",
      };
      fs.writeFileSync(paths.statusPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");

      const out = readTranscriptionJobOutput(paths.statusPath);
      assert.equal(out.ok, true);
      assert.match(out.outputText, /Hola mundo/);

      const paused = pauseTranscriptionJob(paths.statusPath);
      assert.equal(paused.ok, true);
      const statAfterPause = await waitForProcState(child.pid, (s) => s === "T" || s === "t");
      assert.equal(statAfterPause.state, "T");
      assert.equal(JSON.parse(fs.readFileSync(paths.statusPath, "utf8")).paused, true);

      const resumed = resumeTranscriptionJob(paths.statusPath);
      assert.equal(resumed.ok, true);
      const statAfterResume = await waitForProcState(child.pid, (s) => s !== "T" && s !== "t");
      assert.notEqual(statAfterResume.state, "T");
      assert.equal(JSON.parse(fs.readFileSync(paths.statusPath, "utf8")).paused, false);

      const cancelled = cancelTranscriptionJob(paths.statusPath);
      assert.equal(cancelled.ok, true);
      assert.equal(JSON.parse(fs.readFileSync(paths.statusPath, "utf8")).status, "stopped");
    } finally {
      killChildHard(child);
    }
  });
});

test("feed.js, actions.js, jobs-model.js and rail-model.js unify adapters, capabilities, fallback cancel, and active badge", async () => {
  // 1. feed.js parseJobsStateSnapshot
  assert.equal(JOBS_STATE_SCHEMA, THISCLOUD_JOBS_STATE_SCHEMA);
  const parsedFeed = parseJobsStateSnapshot(
    JSON.stringify({
      schema: JOBS_STATE_SCHEMA,
      sessionId: "sess-1",
      updatedAt: "2026-12-22T15:00:00Z",
      jobs: [{ id: "job-7", source: "gentle-pi", label: "Person API", status: "paused", paused: true, capabilities: { inspectOutput: true, pause: false, resume: true, cancel: true, rerun: true } }],
    }),
  );
  assert.equal(parsedFeed.jobs.length, 1);
  assert.equal(parsedFeed.jobs[0].paused, true);

  // 2. actions.js native cancel_job + custom jobs action + fallback
  assert.equal(PANEL_JOBS_ACTION_SCHEMA, THISCLOUD_JOBS_ACTION_SCHEMA);
  const cancelAct = buildCancelJobAction("sess-1", "job-7");
  assert.equal(cancelAct.kind, "cancel_job");
  assert.deepEqual(cancelAct.args, { id: "job-7" });

  const written = [];
  const resNative = await dispatchCancelJob("/agent", "sess-1", "job-7", {
    writeTextFile: async (p, content) => {
      written.push({ p, content });
    },
    readTextFile: async () => JSON.stringify({ ok: true, id: cancelAct.id }),
    sleepFn: async () => {},
  });
  assert.equal(resNative.ok, true);
  assert.match(written[0].p, /\/desktop\/inbox\/sess-1\//);

  // dispatchJobsAction falls back to native cancel_job when sidecar times out on gentle-pi cancel
  const pathsWritten = [];
  const resFallback = await dispatchJobsAction("/agent", "sess-1", "cancel_job", { jobId: "job-7", source: "gentle-pi" }, {
    timeoutMs: 10,
    intervalMs: 5,
    sleepFn: async () => {},
    writeTextFile: async (p) => {
      pathsWritten.push(p);
    },
    readTextFile: async (p) => {
      if (p.includes("/desktop/outbox/")) return JSON.stringify({ ok: true });
      throw new Error("ENOENT");
    },
  });
  assert.equal(resFallback.ok, true);
  assert.equal(pathsWritten.some((p) => p.includes("/desktop/thiscloud-jobs-inbox/")), true);
  assert.equal(pathsWritten.some((p) => p.includes("/desktop/inbox/")), true);

  // 3. jobs-model.js merges GentleJobsAdapter + TranscribeJobsAdapter + custom adapter
  const nowMs = 1_700_000_060_000;
  const snapshot = {
    identity: { sessionId: "sess-1" },
    jobs: {
      running: [
        { id: "job-7", label: "Person API", startedAt: nowMs - 45_000, elapsedMs: 45_000 },
        { id: "job-9", label: "Build dist", startedAt: nowMs - 10_000, elapsedMs: 10_000 },
      ],
      recent: [
        { id: "job-5", label: "Old check", status: "exited", startedAt: nowMs - 120_000, endedAt: nowMs - 90_000, exitCode: 0, elapsedMs: 30_000 },
      ],
    },
  };
  const transcribeJobs = [
    {
      jobId: "tr_1",
      label: "Audio (reunion.mp3)",
      status: "transcribing",
      percent: 65,
      etaSec: 20,
      startedAt: new Date(nowMs - 30_000).toISOString(),
      outputPath: "/fixtures/tr_1.transcript.md",
      pid: 9999,
    },
  ];
  const customAdapters = [
    () => [
      {
        id: "docker-1",
        source: "docker",
        sourceLabel: "docker",
        label: "Build image",
        status: "running",
        elapsedMs: 5000,
        capabilities: { inspectOutput: true, pause: false, resume: false, cancel: true, rerun: false },
      },
    ],
  ];

  const model = buildJobsCardModel(snapshot, parsedFeed, transcribeJobs, { nowMs, customAdapters });
  assert.equal(model.activeCount, 4); // job-7 paused + job-9 running + tr_1 transcribing + docker-1 running
  assert.equal(model.pausedCount, 1);
  assert.equal(model.recentCount, 1);
  assert.equal(model.jobs.length, 5);
  const j7 = model.jobs.find((j) => j.id === "job-7");
  assert.equal(j7.status, "paused");
  assert.equal(j7.capabilities.resume, true);
  assert.equal(j7.capabilities.cancel, true);
  const tr1 = model.jobs.find((j) => j.id === "tr_1");
  assert.equal(tr1.source, "transcribe");
  assert.equal(tr1.capabilities.pause, true);
  assert.equal(tr1.capabilities.cancel, true);
  assert.equal(formatJobElapsed(95_000), "1m 35s");

  // Inspector size helpers
  const clamped = clampJobInspectorSize(100, 100, 1200, 900);
  assert.ok(clamped.width >= 420 && clamped.height >= 320);
  const resized = computeResizedJobInspectorSize({ startW: 600, startH: 500, dx: 40, dy: 30, edge: "se", maxW: 1200, maxH: 900 });
  assert.equal(resized.width, 640);
  assert.equal(resized.height, 530);

  // 4. rail-model.js includes active jobs in agents badge even when 0 subagents
  const badges = buildRailBadges(snapshot, null, [], null, parsedFeed, transcribeJobs);
  assert.ok(badges.agents);
  assert.equal(badges.agents.count, 3); // 2 gentle jobs + 1 active transcribe job

  // 5. loading_model transcribe job stays active; terminal transcribe job with stale paused=true is NOT active
  const edgeModel = buildJobsCardModel(
    null,
    null,
    [
      { jobId: "tr_load", label: "Loading", status: "loading_model", pid: 4242 },
      { jobId: "tr_done", label: "Done stale", status: "done", paused: true, pid: 4243 },
    ],
    { nowMs },
  );
  assert.equal(edgeModel.activeCount, 1);
  assert.equal(edgeModel.jobs.find((j) => j.id === "tr_load").isActive, true);
  assert.equal(edgeModel.jobs.find((j) => j.id === "tr_load").statusText, "Cargando modelo");
  assert.equal(edgeModel.jobs.find((j) => j.id === "tr_done").isActive, false);
  const edgeBadges = buildRailBadges(null, null, [], null, null, [
    { jobId: "tr_load", status: "loading_model" },
    { jobId: "tr_done", status: "done", paused: true },
  ]);
  assert.equal(edgeBadges.agents.count, 1);

  // 6. dispatchJobsAction falls back to native cancel_job on jobs_service_unavailable error
  const unavailPaths = [];
  const resUnavail = await dispatchJobsAction("/agent", "sess-1", "cancel_job", { jobId: "job-7", source: "gentle-pi" }, {
    timeoutMs: 100,
    intervalMs: 5,
    sleepFn: async () => {},
    writeTextFile: async (p) => {
      unavailPaths.push(p);
    },
    readTextFile: async (p) => {
      if (p.includes("/desktop/thiscloud-jobs-outbox/")) return JSON.stringify({ ok: false, error: "jobs_service_unavailable" });
      if (p.includes("/desktop/outbox/")) return JSON.stringify({ ok: true });
      throw new Error("ENOENT");
    },
  });
  assert.equal(resUnavail.ok, true);
  assert.equal(unavailPaths.some((p) => p.includes("/desktop/inbox/")), true);
});

test("transcribe pause fails closed without startTimeJiffies and herdr-transcribe.py preserves runner pid/pgid/unitName", async () => {
  await withTempDir(async (tmp) => {
    const statusPath = path.join(tmp, "tr_guard.json");
    const child = spawnDetachedSleeper();
    try {
      // Missing startTimeJiffies must fail closed (never signal)
      fs.writeFileSync(
        statusPath,
        JSON.stringify({
          schema: TRANSCRIBE_JOB_SCHEMA,
          jobId: "tr_guard",
          pid: child.pid,
          pgid: child.pid,
          startTimeJiffies: null,
          status: "transcribing",
        }),
        "utf8",
      );
      const res = pauseTranscriptionJob(statusPath);
      assert.equal(res.ok, false);
      assert.equal(res.error, "process_not_running");

      // Python atomic_write_json must preserve runner pid, pgid, startTimeJiffies, unitName, paused
      const pySeed = {
        schema: TRANSCRIBE_JOB_SCHEMA,
        jobId: "tr_guard",
        pid: 424242,
        pgid: 424242,
        startTimeJiffies: "777888",
        unitName: "thiscloud-transcribe-tr_guard",
        paused: true,
        status: "loading_model",
      };
      fs.writeFileSync(statusPath, JSON.stringify(pySeed), "utf8");
      execFileSync(
        "python3",
        [
          "-c",
          `import importlib.util, sys
spec = importlib.util.spec_from_file_location("ht", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
mod.atomic_write_json(sys.argv[2], {"jobId": "tr_guard", "status": "transcribing", "percent": 50})`,
          path.resolve("extensions/thiscloud-herdr-transcribe/herdr-transcribe.py"),
          statusPath,
        ],
        { stdio: "pipe" },
      );
      const afterPy = JSON.parse(fs.readFileSync(statusPath, "utf8"));
      assert.equal(afterPy.pid, 424242);
      assert.equal(afterPy.pgid, 424242);
      assert.equal(afterPy.startTimeJiffies, "777888");
      assert.equal(afterPy.unitName, "thiscloud-transcribe-tr_guard");
      assert.equal(afterPy.paused, true);
      assert.equal(Number.isInteger(afterPy.workerPid) && afterPy.workerPid > 1, true);
      if (process.platform === "linux") {
        assert.match(String(afterPy.workerStartTimeJiffies), /^\d+$/);
      }
    } finally {
      killChildHard(child);
    }
  });
});

test("TMH-66 T1: jobs extension sets PYTHONUNBUFFERED=1 without overriding explicit env, retries delayed PGID capture, and emits live lastOutputLine", { skip: process.platform !== "linux" ? "Requires Linux /proc/<pid>/stat" : false }, async () => {
  await withTempDir(async (tmp) => {
    const agentDir = path.join(tmp, "agent");
    const sessionId = "sess-live-1";
    const logPath = path.join(tmp, "job-live.log");
    fs.writeFileSync(logPath, "Starting batch...\n\x1b[32m[3/9] Person API ok (200)\x1b[0m\n\n", "utf8");

    const envDefault = {};
    const envExplicit = { PYTHONUNBUFFERED: "0" };

    const handlers = new Map();
    let liveJobs = [
      { id: "job-live", kind: "command", label: "Live Python batch", status: "running", startedAt: Date.now() - 1000 },
    ];
    const mockService = {
      read: () => ({ jobs: liveJobs }),
      output: () => ({ kind: "ok", view: { job: liveJobs[0], output: ["fallback line"], truncated: false } }),
      cancel: async () => ({ kind: "ok" }),
      observe: () => () => {},
      dispose: () => {},
    };
    const pi = {
      events: {
        emit: (_ch, payload) => payload?.respond?.(mockService),
      },
      on: (event, fn) => handlers.set(event, fn),
      sendMessage: () => {},
    };

    const extExplicit = createThiscloudJobsExtension(pi, { agentDir, env: envExplicit, pollIntervalMs: 40 });
    assert.equal(envExplicit.PYTHONUNBUFFERED, "0", "must preserve explicit PYTHONUNBUFFERED value");
    extExplicit.dispose();

    const ext = createThiscloudJobsExtension(pi, { agentDir, env: envDefault, pollIntervalMs: 40 });
    assert.equal(envDefault.PYTHONUNBUFFERED, "1", "must default PYTHONUNBUFFERED=1 so piped Python flushes live");

    let child = null;
    try {
      const ctx = { cwd: tmp, sessionManager: { getSessionId: () => sessionId } };
      await handlers.get("session_start")({}, ctx);
      await handlers.get("tool_call")(
        { toolName: "bash_background", toolCallId: "tc-live", input: { command: "python3 batch.py", label: "Live Python batch" } },
        ctx,
      );
      // tool_result fires BEFORE child is spawned (mirrors Pi bash.js awaiting fsAccess before spawn)
      await handlers.get("tool_result")(
        { toolName: "bash_background", toolCallId: "tc-live", isError: false, details: { gentleJobs: { jobId: "job-live", kind: "command", label: "Live Python batch", outputPath: logPath } } },
        ctx,
      );

      // Spawn detached child ~35ms AFTER tool_result
      await new Promise((r) => setTimeout(r, 35));
      child = spawnDetachedSleeper();

      const stateFile = path.join(agentDir, "desktop", "thiscloud-jobs", `${sessionId}.json`);
      let captured = null;
      const deadline = Date.now() + 900;
      while (Date.now() < deadline) {
        if (fs.existsSync(stateFile)) {
          const snap = JSON.parse(fs.readFileSync(stateFile, "utf8"));
          const match = snap.jobs?.find((j) => j.id === "job-live");
          if (match && match.pgid === child.pid && match.capabilities?.pause === true) {
            captured = match;
            break;
          }
        }
        await new Promise((r) => setTimeout(r, 25));
      }

      assert.ok(captured, "delayed PGID capture retry must bind child PGID and enable pause capability");
      assert.equal(captured.pgid, child.pid);
      assert.equal(captured.lastOutputLine, "[3/9] Person API ok (200)");

      // jobs-model propagates live lastOutputLine (and transcribe previewText fallback)
      const cardModel = buildJobsCardModel(
        null,
        { jobs: [captured] },
        [{ jobId: "tr-live", label: "Audio live", status: "transcribing", previewText: "Transcribiendo minuto 2..." }],
      );
      const bashRow = cardModel.jobs.find((j) => j.id === "job-live");
      const trRow = cardModel.jobs.find((j) => j.id === "tr-live");
      assert.equal(bashRow?.lastOutputLine, "[3/9] Person API ok (200)");
      assert.equal(trRow?.lastOutputLine, "Transcribiendo minuto 2...");
    } finally {
      ext.dispose();
      killChildHard(child);
    }
  });
});

test("TMH-66 T1: JobInspector streams live even when unfocused, supports followTail auto-scroll, and Jobs card renders live lastOutputLine", () => {
  const mainSrc = fs.readFileSync(new URL("../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  const inspectStart = mainSrc.indexOf("const inspectJob = props()?.inspectJob");
  const inspectEnd = mainSrc.indexOf("const inspectChange = props()?.inspectChange", inspectStart);
  assert.ok(inspectStart > 0 && inspectEnd > inspectStart);
  const inspectBlock = mainSrc.slice(inspectStart, inspectEnd);
  assert.doesNotMatch(
    inspectBlock,
    /window\(\)\?\.active\s*===\s*false/,
    "JobInspector live stream timer must keep updating even when unfocused",
  );
  assert.match(inspectBlock, /followTail:\s*true/);

  const loadStart = mainSrc.indexOf("  loadJobInspectorOutput(");
  const loadEnd = mainSrc.indexOf("  handleJobInspectorAction(", loadStart);
  assert.ok(loadStart > 0 && loadEnd > loadStart);
  const loadBlock = mainSrc.slice(loadStart, loadEnd);
  assert.match(loadBlock, /scrollJobInspectorToEof|scroll_to_bottom/);

  const inspectorViewSrc = fs.readFileSync(
    new URL("../../mods/thiscloud-gentle-panel/features/jobs/job-inspector-view.js", import.meta.url),
    "utf8",
  );
  assert.match(inspectorViewSrc, /followTail/);
  assert.match(inspectorViewSrc, /onToggleFollowTail/);

  const jobsViewSrc = fs.readFileSync(
    new URL("../../mods/thiscloud-gentle-panel/features/jobs/jobs-view.js", import.meta.url),
    "utf8",
  );
  assert.match(jobsViewSrc, /job\.lastOutputLine/);
});
