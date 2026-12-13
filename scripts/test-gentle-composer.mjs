import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  buildComposerModel,
  formatFriendlyModelName,
  normalizeComposerPrompt,
  parseSessionMessageBreakdown,
  readAutoCompactEnabled,
  toggleAutoCompactInSettings,
} from "../mods/thiscloud-gentle-panel/composer/composer-model.js";
import {
  buildOutboxActionPath,
  dispatchSendPrompt,
  waitForActionResult,
} from "../mods/thiscloud-gentle-panel/actions.js";
import {
  classifyMascotRole,
  collectActiveMascots,
  resolveMascotState,
} from "../mods/thiscloud-gentle-panel/composer/mascot-model.js";
import {
  applyAutocompleteSuggestion,
  buildAutocompleteSuggestions,
  detectAutocompleteTrigger,
  extractSnapshotCommands,
} from "../mods/thiscloud-gentle-panel/composer/autocomplete-model.js";
import { resolveVoicePluginDir } from "../scripts/herdr-voice-bridge.mjs";

test("parseSessionMessageBreakdown counts user, assistant, toolResult, and total messages accurately and extracts session title", () => {
  const jsonl = [
    JSON.stringify({ type: "session", id: "s1" }),
    JSON.stringify({ type: "message", message: { role: "system", content: "sys" } }),
    JSON.stringify({ type: "message", message: { role: "user", content: [{ type: "text", text: "<hc>/reload" }] } }),
    JSON.stringify({ type: "message", message: { role: "user", content: [{ type: "text", text: "Verificá la limpieza de herdr" }] } }),
    JSON.stringify({ type: "message", message: { role: "assistant", content: [{ type: "text", text: "ok" }] } }),
    JSON.stringify({ type: "message", message: { role: "toolResult", toolName: "bash", content: [] } }),
    JSON.stringify({ type: "message", message: { role: "toolResult", toolName: "read", content: [] } }),
    JSON.stringify({ type: "session_info", name: "Verificación de limpieza de herdr" }),
    "{malformed-line",
  ].join("\n");

  const b = parseSessionMessageBreakdown(jsonl);
  assert.equal(b.totalMessages, 6);
  assert.equal(b.userMessages, 2);
  assert.equal(b.assistantMessages, 1);
  assert.equal(b.toolResults, 2);
  assert.equal(b.sessionTitle, "Verificación de limpieza de herdr");
});

test("buildComposerModel builds faithful #1 Contexto, Totales, Desglose, and Información de la sesión view model", () => {
  assert.equal(formatFriendlyModelName("gemini-4-neon"), "Gemini 4 Neon");
  assert.equal(formatFriendlyModelName("claude-opus-5-5"), "Claude Opus 5.5");

  const snap = {
    identity: {
      sessionId: "01a25b0b-bb2e-75b0-82d3-1c58d8c1d7e8",
      sessionFile: "/home/u/.gentle-shell/agent/sessions/homelab/s.jsonl",
      sessionName: null,
      cwd: "/mnt/MDS_DOC/Proyectos/ThisCloudServices/03-Repo/HomeLab",
      agentDir: "/home/u/.gentle-shell/agent",
    },
    project: {
      name: "HomeLab",
      cwd: "/mnt/MDS_DOC/Proyectos/ThisCloudServices/03-Repo/HomeLab",
    },
    context: { percent: 12.6559, tokens: 126559, window: 1000000 },
    cost: { total: 1.0929602, subscription: false },
    stats: {
      turns: 43,
      toolCalls: 44,
      toolErrors: 2,
      cost: 1.0929602,
      input: 428982,
      output: 28258,
      cacheRead: 1801108,
      cacheWrite: 108810,
    },
    model: { id: "gemini-4-neon", provider: "agy-cli", effort: "medium" },
    permission: { mode: "super-yolo", yolo: true, detail: "no permission prompts" },
    changes: { files: Array.from({ length: 31 }, (_, i) => ({ path: `f${i}.ts` })) },
    activity: { state: "idle" },
  };

  const model = buildComposerModel(snap, {
    messageBreakdown: {
      totalMessages: 92,
      userMessages: 4,
      assistantMessages: 43,
      toolResults: 44,
      sessionTitle: "Verificación de limpieza de herdr",
    },
    machine: null,
    autoCompactEnabled: true,
  });

  assert.equal(model.context.percentRounded, 13);
  assert.equal(model.context.percentLabel, "13%");
  assert.equal(model.context.usedLabel, "126.6k");
  assert.equal(model.context.windowLabel, "1M");
  assert.equal(model.context.tone, "ok");
  assert.equal(model.costShort, "$ 1.09");
  assert.equal(model.totals.totalTokens, 2367158);
  assert.equal(model.totals.costUsd, "$1.0930");
  assert.equal(model.totals.totalMessages, 92);
  assert.equal(model.totals.toolCalls, 44);
  assert.deepEqual(model.tokenBreakdown, {
    input: 428982,
    output: 28258,
    cacheRead: 1801108,
    cacheWrite: 108810,
  });
  assert.deepEqual(model.messageBreakdown, {
    user: 4,
    assistant: 43,
    toolResults: 44,
  });
  assert.equal(model.modelLabel, "Gemini 4 Neon");
  assert.equal(model.effortLabel, "medium");
  assert.equal(model.changesCount, 31);
  assert.equal(model.isSuperYolo, true);
  assert.equal(model.sessionInfo.conversation, "Verificación de limpieza de herdr");
  assert.equal(model.sessionInfo.backend, "Esta computadora");
  assert.equal(model.sessionInfo.model, "agy-cli / Gemini 4 Neon");
  assert.equal(model.sessionInfo.effort, "medium");
  assert.equal(model.sessionInfo.sessionId, "01a25b0b-bb2e-75b0-82d3-1c58d8c1d7e8");
  assert.equal(model.sessionInfo.sessionFile, "/home/u/.gentle-shell/agent/sessions/homelab/s.jsonl");
  assert.equal(model.autoCompactEnabled, true);
});

test("settings.json compaction.enabled reader and toggle preserve unrelated settings", () => {
  const original = JSON.stringify(
    {
      defaultModel: "gemini-4-neon",
      compaction: {
        modelOverrides: { "claude-bridge/claude-opus-5-5": { reserveTokens: 700000 } },
      },
    },
    null,
    2,
  );
  assert.equal(readAutoCompactEnabled(original), true);

  const disabledRaw = toggleAutoCompactInSettings(original, false);
  assert.equal(readAutoCompactEnabled(disabledRaw), false);
  const parsedDisabled = JSON.parse(disabledRaw);
  assert.equal(parsedDisabled.defaultModel, "gemini-4-neon");
  assert.equal(parsedDisabled.compaction.enabled, false);
  assert.deepEqual(parsedDisabled.compaction.modelOverrides, {
    "claude-bridge/claude-opus-5-5": { reserveTokens: 700000 },
  });

  const reEnabledRaw = toggleAutoCompactInSettings(disabledRaw, true);
  assert.equal(readAutoCompactEnabled(reEnabledRaw), true);
  assert.equal(normalizeComposerPrompt("  \n  hola mundo \n  "), "hola mundo");
  assert.equal(normalizeComposerPrompt("   \n  "), null);
});

test("dispatchSendPrompt returns outboxPath and waitForActionResult detects rejected actions for hc send fallback", async () => {
  const writes = [];
  const snapshot = {
    identity: { sessionId: "01a2700c-d79f-7062-8247-e74cd67fd593", agentDir: "/tmp/agent" },
  };
  const res = await dispatchSendPrompt(snapshot, "hola chat", async (target, content) => {
    writes.push({ target, content });
  });
  assert.equal(res.ok, true);
  assert.equal(res.outboxPath, buildOutboxActionPath("/tmp/agent", snapshot.identity.sessionId, res.id));
  assert.equal(writes.length, 1);

  const rejected = await waitForActionResult(
    res.outboxPath,
    async () => JSON.stringify({ ok: false, error: { code: "question_open", message: "Answer first" } }),
    { timeoutMs: 100, intervalMs: 10 },
  );
  assert.equal(rejected.ok, false);
  assert.equal(rejected.timedOut, false);
  assert.equal(rejected.error.code, "question_open");

  const accepted = await waitForActionResult(
    res.outboxPath,
    async () => JSON.stringify({ ok: true, result: { queued: false } }),
    { timeoutMs: 100, intervalMs: 10 },
  );
  assert.equal(accepted.ok, true);
  assert.equal(accepted.timedOut, false);
});

test("rosefall-pink theme matches official Gentle-Shell / Gentle-gpui palette tokens", () => {
  const themePath = path.resolve(import.meta.dirname, "../themes/rosefall-pink.json");
  const parsed = JSON.parse(fs.readFileSync(themePath, "utf8"));
  assert.equal(parsed.background, "#1a101a");
  assert.equal(parsed.foreground, "#f7eaf0");
  assert.equal(parsed.colors.accent, "#f4a1b5");
  assert.equal(Array.isArray(parsed.ansi), true);
  assert.equal(parsed.ansi.length, 16);
});

test("mascot-model classifies subagents, rotates parallel mascots, stays idle with zero animation, and references existing SVGs", () => {
  assert.equal(classifyMascotRole({ role: "Codebase Researcher", typeName: "research" }), "explorer");
  assert.equal(classifyMascotRole({ name: "gentle-ai-worker" }), "worker");
  assert.equal(classifyMascotRole({ name: "jd-judge-a", role: "Adversarial Reviewer" }), "verifier");
  assert.equal(classifyMascotRole({ name: "codemode" }), "tools");
  assert.equal(classifyMascotRole({ name: "main" }), "orchestrator");

  // Idle -> active: false
  const idle = resolveMascotState({ activity: { working: false, streaming: false, state: "idle" } }, null);
  assert.equal(idle.active, false);
  assert.equal(idle.kind, "orchestrator");
  assert.equal(idle.isImage, true);
  assert.match(idle.icon, /mascot-orchestrator-idle\.png$/);

  // Main working (no subagents) -> orchestrator work/idle PNG alternation
  const workingA = resolveMascotState({ activity: { working: true, phaseLabel: "Pensando…" } }, null, { frameIndex: 0 });
  const workingB = resolveMascotState({ activity: { working: true, phaseLabel: "Pensando…" } }, null, { frameIndex: 1 });
  assert.equal(workingA.active, true);
  assert.equal(workingA.kind, "orchestrator");
  assert.notEqual(workingA.icon, workingB.icon);

  // Parallel subagents -> rotates cleanly between explorer and verifier
  const snap = {
    activity: { working: true },
    agents: [{ id: "a1", name: "gentle-ai-explore", status: "running", task: "Map files" }],
  };
  const companion = {
    subagents: [{ id: "b1", role: "Security Verifier", status: "running", currentStep: "Check diff" }],
  };
  assert.equal(collectActiveMascots(snap, companion).length, 2);

  const first = resolveMascotState(snap, companion, { frameIndex: 0, rotationTick: 0 });
  const second = resolveMascotState(snap, companion, { frameIndex: 1, rotationTick: 1 });
  assert.equal(first.kind, "explorer");
  assert.equal(first.count, 2);
  assert.match(first.label, /\(\+1\)$/);
  assert.equal(second.kind, "verifier");
  assert.equal(second.count, 2);

  // Verify every mascot PNG & ring SVG referenced exists on disk
  const repoRoot = path.resolve(import.meta.dirname, "..");
  for (const state of [idle, workingA, workingB, first, second]) {
    assert.equal(fs.existsSync(path.join(repoRoot, state.icon)), true, `missing ${state.icon}`);
    assert.equal(fs.existsSync(path.join(repoRoot, state.ringIcon)), true, `missing ${state.ringIcon}`);
  }
});

test("autocomplete-model detects /, @, ! triggers, ranks suggestions, and applies replacements cleanly", () => {
  const cmdTrigger = detectAutocompleteTrigger("/comp");
  assert.deepEqual(cmdTrigger, { mode: "command", query: "comp", replaceStart: 0, replaceEnd: 5 });

  const commands = extractSnapshotCommands({
    commands: {
      items: [
        { name: "compact", description: "Manually compact the session context", source: "builtin", terminal: true },
        { name: "gentle:mode", description: "Switch permission mode", source: "extension", terminal: true },
        { name: "reload", description: "Reload extensions", source: "builtin", terminal: true },
      ],
    },
  });
  const cmdItems = buildAutocompleteSuggestions(cmdTrigger, { commands });
  assert.equal(cmdItems.length, 1);
  assert.equal(cmdItems[0].label, "/compact");
  assert.equal(applyAutocompleteSuggestion("/comp", cmdTrigger, cmdItems[0]), "/compact ");

  const fileTrigger = detectAutocompleteTrigger("revisa @comp");
  assert.deepEqual(fileTrigger, { mode: "file", query: "comp", replaceStart: 7, replaceEnd: 12 });
  const fileItems = buildAutocompleteSuggestions(fileTrigger, {
    files: ["README.md", "mods/thiscloud-gentle-panel/composer/composer-view.js", "package.json"],
  });
  assert.equal(fileItems.length, 1);
  assert.equal(fileItems[0].insertText, "@mods/thiscloud-gentle-panel/composer/composer-view.js ");
  assert.equal(
    applyAutocompleteSuggestion("revisa @comp", fileTrigger, fileItems[0]),
    "revisa @mods/thiscloud-gentle-panel/composer/composer-view.js ",
  );

  const shellTrigger = detectAutocompleteTrigger("!git");
  assert.deepEqual(shellTrigger, { mode: "shell", query: "git", replaceStart: 0, replaceEnd: 4 });
  const shellItems = buildAutocompleteSuggestions(shellTrigger, { shellHistory: ["git status -sb"] });
  assert.equal(shellItems[0].label, "!git status -sb");
  assert.equal(shellItems[0].badge, "hist");

  assert.equal(detectAutocompleteTrigger("hola mundo normal"), null);
});

test("herdr-voice-bridge resolves local PI Voice To Text package from settings.json", () => {
  const realAgentDir = path.join(process.env.HOME || "", ".gentle-shell", "agent");
  if (fs.existsSync(path.join(realAgentDir, "settings.json"))) {
    const resolved = resolveVoicePluginDir(realAgentDir);
    if (resolved) {
      assert.equal(fs.existsSync(path.join(resolved, "controller.mjs")), true);
    }
  }
});
