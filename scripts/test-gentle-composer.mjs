import test from "node:test";
import assert from "node:assert/strict";

import {
  buildComposerModel,
  formatFriendlyModelName,
  normalizeComposerPrompt,
  parseSessionMessageBreakdown,
  readAutoCompactEnabled,
  toggleAutoCompactInSettings,
} from "../mods/thiscloud-gentle-panel/composer/composer-model.js";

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
