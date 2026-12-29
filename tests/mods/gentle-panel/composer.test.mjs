import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  CONTEXT_POPOVER_DIMENSIONS,
  USAGE_POPOVER_WIDTH,
  buildComposerModel,
  buildUsagePopoverModel,
  computeUsagePopoverHeight,
  formatFriendlyModelName,
  isBlockingPendingQuestion,
  loadComposerDraft,
  normalizeComposerPrompt,
  parseLastAssistantUsage,
  parseSessionMessageBreakdown,
  readAutoCompactEnabled,
  resolveComposerDraftKey,
  resolveContextPopoverHeight,
  saveComposerDraft,
  toggleAutoCompactInSettings,
} from "../../../mods/thiscloud-gentle-panel/features/composer/composer-model.js";
import {
  DESKTOP_ACTION_SCHEMA,
  THISCLOUD_CLEAR_PROFILE_SCHEMA,
  THISCLOUD_COMMANDS_CATALOG_SCHEMA,
  THISCLOUD_COMPOSER_SUBMIT_SCHEMA,
  THISCLOUD_RELOAD_CREDENTIALS_SCHEMA,
  THISCLOUD_SET_MODEL_SCHEMA,
  THISCLOUD_SET_PERMISSION_SCHEMA,
  THISCLOUD_SET_THINKING_SCHEMA,
  THISCLOUD_SUBMIT_COMMAND_SCHEMA,
  buildApplyProfileAction,
  buildMultimodalSubmitAction,
  buildSubmitCommandAction,
  buildThiscloudClearProfileAction,
  buildThiscloudCommandsCatalogPath,
  buildThiscloudModelsCatalogPath,
  buildThiscloudPromptHistoryPath,
  buildThiscloudReloadCredentialsAction,
  buildThiscloudSetModelAction,
  buildThiscloudSetThinkingAction,
  createHerdrSleep,
  dispatchApplyProfile,
  dispatchSubmitCommand,
  dispatchThiscloudClearProfile,
  dispatchThiscloudReloadCredentials,
  dispatchThiscloudSetModel,
  dispatchThiscloudSetThinkingLevel,
  buildOutboxActionPath,
  buildSetPermissionModeAction,
  buildThiscloudInboxPath,
  buildThiscloudOutboxPath,
  buildThiscloudSetPermissionAction,
  dispatchMultimodalPrompt,
  dispatchSendPrompt,
  dispatchSetPermissionMode,
  dispatchThiscloudSetPermissionMode,
  waitForActionResult,
} from "../../../mods/thiscloud-gentle-panel/core/actions.js";
import {
  COMMANDS_CATALOG_SCHEMA,
  parseCommandsCatalogSnapshot,
} from "../../../mods/thiscloud-gentle-panel/core/feed.js";
import {
  PROMPT_HISTORY_LIMIT,
  THISCLOUD_PROMPT_HISTORY_SCHEMA,
  createPromptHistory,
  extractUserPromptsFromSessionJsonl,
  isBrowsingPromptHistory,
  leavePromptHistory,
  mergePromptHistory,
  moveCaretByLine,
  parseSessionPromptHistoryPayload,
  recallNewerPrompt,
  recallOlderPrompt,
  recordPrompt,
  seedPromptHistoryOnce,
  serializeSessionPromptHistoryPayload,
  shouldTriggerHistoryNavigation,
  stripSyntheticPromptHeaders,
} from "../../../mods/thiscloud-gentle-panel/features/composer/prompt-history-model.js";
import {
  buildFallbackModelsCatalog,
  buildModelPickerSections,
  filterModelsForPicker,
  formatContextWindowBadge,
  parseModelsCatalog,
} from "../../../mods/thiscloud-gentle-panel/features/providers/model-picker-model.js";
import {
  applyRouteToAllSubagentsInDoc,
  buildProfileRoleRows,
  createProfileInDoc,
  deleteProfileInDoc,
  duplicateProfileInDoc,
  isProfilesDocDirty,
  isValidProfileName,
  listProfileNames,
  parseProfilesDocument,
  renameProfileInDoc,
  resolveProfilesJsonPath,
  serializeProfilesDocument,
  setDefaultProfileInDoc,
  suggestDuplicateName,
  updateProfileRoleInDoc,
} from "../../../mods/thiscloud-gentle-panel/features/providers/profiles-modal-model.js";
import {
  buildProviderGroups,
  parseProvidersListOutput,
  providerInitial,
} from "../../../mods/thiscloud-gentle-panel/features/providers/providers-modal-model.js";
import {
  CLI_BRIDGE_AGY_ID,
  CLI_BRIDGE_AUTH_TYPE,
  buildAgyCliBridgeProvider,
  consumeResponseFileOnce,
  isAgyBridgeConfiguredInAgentDir,
  logoutAgyCliBridge,
  parseAgyLoginStatusOutput,
  readAgyTierFromBridgeFeeds,
  runAgyCliLoginFlow,
  sweepStaleProviderRuns,
  validateLoginFlowArgs,
} from "../../../mods/thiscloud-gentle-panel/features/providers/providers-helper.mjs";
import {
  PERMISSION_MODES,
  PERMISSION_MODE_SCHEMA,
  buildPermissionsPopoverModel,
  isPermissionModeEscalation,
  normalizePermissionMode,
  resolvePermissionModeVisual,
  resolvePermissionPolicyPath,
  serializePermissionModePolicy,
} from "../../../mods/thiscloud-gentle-panel/features/composer/permissions-model.js";
import {
  STACK_UPDATES_SHARED_KEY,
  STACK_UPDATE_RUN_SCHEMA,
  STACK_UPDATE_RUN_SHARED_KEY,
  buildReleaseNotesViewModel,
  buildStackUpdateRunViewModel,
  buildStackUpdatesViewModel,
  buildStackUpgradeScript,
  compareCommitSha,
  formatElapsedDuration,
  formatUtcTimestamp,
  isStackUpdatesCacheFresh,
  parseChannelStateJson,
  parseCliVersionLine,
  parseGentleShellVersionJson,
  parseGitHubCompareNotes,
  parseStackUpdateRunState,
} from "../../../mods/thiscloud-gentle-panel/features/settings/stack-updates-model.js";
import {
  FLOATING_WINDOW_PRESETS,
  clampFloatingWindowSize,
  computeAnchoredPopupAt,
  computeResizedFloatingWindowSize,
  computeToggledFloatingWindowSize,
  computeZoomAdjustedDelta,
  readHerdrZoom,
} from "../../../mods/thiscloud-gentle-panel/core/overlay-geometry.js";
import {
  buildPlanLimitsPopoverModel,
  formatPlanStatusText,
  formatResetClockLabel,
  formatWindowDisplayLabel,
  planLimitTone,
} from "../../../mods/thiscloud-gentle-panel/features/stats/plan-limits-model.js";
import {
  buildLocalStatsSummary,
  buildUsageSubscriptionCards,
  formatUsageProviderTitle,
  parseLocalSessionStats,
  subscriptionBarTone,
} from "../../../mods/thiscloud-gentle-panel/features/stats/usage-modal-model.js";
import { collectLocalStatsForDirs } from "../../../mods/thiscloud-gentle-panel/features/stats/local-stats-collector.mjs";
import {
  buildEffortPopoverModel,
  effortFillWidth,
  effortFraction,
  effortKnobLeft,
  effortStep,
  readHideThinkingBlock,
  toggleHideThinkingBlockInSettings,
} from "../../../mods/thiscloud-gentle-panel/features/composer/effort-model.js";
import {
  ATTACH_MENU_OPTIONS,
  appendComposerAttachments,
  buildFilteredFilePickerPlan,
  buildPromptWithAttachments,
  classifyAttachmentPath,
  isSupportedAttachmentForKind,
  removeComposerAttachment,
  shouldRestoreClearedComposerText,
} from "../../../mods/thiscloud-gentle-panel/features/composer/attachments-model.js";
import {
  TRANSCRIBE_JOB_SCHEMA,
  buildTranscriptionBannerModel,
  formatDurationClock,
  formatEtaRemaining,
  parseTranscribeJobState,
} from "../../../mods/thiscloud-gentle-panel/features/voice/transcription-model.js";
import {
  DEFAULT_TRANSCRIBE_SLICE,
  buildIsolatedTranscribeLaunch,
  buildTranscribeJobPaths,
  resolveTranscribeScriptPath,
} from "../../../extensions/thiscloud-herdr-transcribe/runner.mjs";
import {
  MASCOT_ACTIVE_FRAME_INTERVAL_MS,
  classifyMascotRole,
  collectActiveMascots,
  getMascotRoleFrameCount,
  getOrchestratorWorkFrameCount,
  resolveMascotState,
} from "../../../mods/thiscloud-gentle-panel/features/composer/mascot-model.js";
import {
  applyAutocompleteSuggestion,
  buildAutocompleteSuggestions,
  classifySlashCommandRoute,
  detectAutocompleteTrigger,
  extractSnapshotCommands,
  shouldSubmitSlashOnEnter,
} from "../../../mods/thiscloud-gentle-panel/features/composer/autocomplete-model.js";
import {
  accumulateVoiceStreamLines,
  isStatusVoicePreview,
  loadVoicePluginModules,
  normalizeVoiceLevelPayload,
  resolveVoiceBridgeTranscript,
  resolveVoicePluginDir,
} from "../../../runtime/herdr-voice-bridge.mjs";
import {
  DEFAULT_VOICE_WAVEFORM_STYLE,
  VOICE_WAVEFORM_STYLES,
  VOICE_WAVEFORM_STYLE_OPTIONS,
  VOICE_WAVEFORM_STYLE_STORAGE_KEY,
  buildWaveSamplePoints,
  expandSpectrumBars,
  loadVoiceWaveformStyle,
  normalizeAudioBands,
  normalizeVoiceWaveformStyle,
  perceptualBandEnergy,
  saveVoiceWaveformStyle,
  smoothAudioBands,
  updateVoiceAgcPeak,
} from "../../../mods/thiscloud-gentle-panel/features/voice/voice-waveform-model.js";
import {
  buildReviewConfirmationPrompt,
  buildReviewModeCliArgs,
  buildReviewModeViewModel,
  parseReviewModeCliOutput,
} from "../../../mods/thiscloud-gentle-panel/features/composer/review-mode-model.js";
import {
  DEFAULT_SETTINGS_PAGE,
  SETTINGS_CATEGORIES,
  VOICE_WAVEFORM_SHARED_KEY,
  buildGentleShellInfoRows,
  filterSettingsCategories,
  findSettingsPageMeta,
} from "../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-model.js";
import { RAIL_UTILITY_ACTIONS } from "../../../mods/thiscloud-gentle-panel/shell/rail-model.js";
import {
  DEFAULT_VOICE_SLICE,
  buildIsolatedVoiceLaunch,
  mergeVoiceTranscript,
  parseVoiceBridgeResult,
  sanitizeVoiceUnitId,
  shouldConsumeEnterForVoice,
  shouldIgnoreDuplicateVoiceToggle,
} from "../../../mods/thiscloud-gentle-panel/features/voice/voice-isolation.js";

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
      cwd: "/workspace/projects/demo-repo",
      agentDir: "/home/u/.gentle-shell/agent",
    },
    project: {
      name: "HomeLab",
      cwd: "/workspace/projects/demo-repo",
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
    identity: { sessionId: "01a2700c-d79f-7062-8247-e74cd67fd593", agentDir: "/mock/agent" },
  };
  const res = await dispatchSendPrompt(snapshot, "hola chat", async (target, content) => {
    writes.push({ target, content });
  });
  assert.equal(res.ok, true);
  assert.equal(res.outboxPath, buildOutboxActionPath("/mock/agent", snapshot.identity.sessionId, res.id));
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
  const themePath = path.resolve(import.meta.dirname, "../../../presets/themes/rosefall-pink.json");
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

  // Main working (no subagents) -> at least 5 distinct working poses cycling smoothly
  assert.ok(getOrchestratorWorkFrameCount() >= 5, "orchestrator must have >= 5 working movements");
  const workFrames = Array.from({ length: getOrchestratorWorkFrameCount() }, (_, i) =>
    resolveMascotState({ activity: { working: true, phaseLabel: "Pensando…" } }, null, { frameIndex: i }),
  );
  assert.equal(workFrames[0].active, true);
  assert.equal(workFrames[0].kind, "orchestrator");
  assert.equal(new Set(workFrames.map((f) => f.icon)).size, workFrames.length);

  // Parallel subagents -> rotates cleanly between explorer and verifier with distinct border beam colors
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
  const toolsState = resolveMascotState(
    { activity: { working: true } },
    { active: [{ name: "mcp_search", label: "Search" }] },
    { frameIndex: 0 },
  );
  assert.equal(first.kind, "explorer");
  assert.equal(first.count, 2);
  assert.match(first.label, /\(\+1\)$/);
  assert.equal(second.kind, "verifier");
  assert.equal(second.count, 2);
  assert.equal(toolsState.kind, "tools");
  // Every role has a distinct accentRole so switching subagents changes the border beam color
  assert.equal(new Set([workFrames[0].accentRole, first.accentRole, second.accentRole, toolsState.accentRole]).size, 4);

  // Real desktop-feed/v1 shape (`snapshot.agents.items`) and bridge-feed/v1 shape (`companion.activity.active`)
  const realFeedSnap = {
    activity: { working: true },
    agents: {
      active: 2,
      items: [
        { id: "g1", name: "gentle-ai-explore", state: "running", step: "Reading files" },
        { id: "g2", name: "gentle-ai-worker", state: "running", step: "Editing module" },
      ],
    },
  };
  const realMascots = collectActiveMascots(realFeedSnap, null);
  assert.equal(realMascots.length, 2);
  const rot0 = resolveMascotState(realFeedSnap, null, { frameIndex: 0, rotationTick: 0 });
  const rot1 = resolveMascotState(realFeedSnap, null, { frameIndex: 1, rotationTick: 1 });
  assert.equal(rot0.kind, "explorer");
  assert.equal(rot0.count, 2);
  assert.equal(rot1.kind, "worker");
  assert.equal(rot1.count, 2);

  const realBridgeTools = resolveMascotState(
    { activity: { working: true }, agents: { items: [], active: 0 } },
    { activity: { active: [{ id: "c1", kind: "tool", name: "Read README.md", toolKind: "read" }] } },
    { frameIndex: 0 },
  );
  assert.equal(realBridgeTools.kind, "tools");
  assert.equal(realBridgeTools.label, "Read README.md");

  // Composer view renders dedicated bottom-right numeric count badge for multi-agent rotation
  const composerSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js", import.meta.url),
    "utf8",
  );
  assert.match(composerSrc, /composer-mascot-count-badge/);

  // Verify every mascot PNG & border beam SVG referenced exists on disk
  const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
  for (const state of [idle, ...workFrames, first, second, toolsState]) {
    assert.equal(fs.existsSync(path.join(repoRoot, state.icon)), true, `missing ${state.icon}`);
    assert.equal(fs.existsSync(path.join(repoRoot, state.beamIcon)), true, `missing ${state.beamIcon}`);
  }
});

test("attachments-model classifies images/documents/videos, numbers sequentially, renumbers on delete, and builds unambiguous ID prompt", async () => {
  assert.equal(classifyAttachmentPath("/mock/shot.PNG"), "image");
  assert.equal(classifyAttachmentPath("/mock/demo.mp4"), "video");
  assert.equal(classifyAttachmentPath("/mock/spec.pdf"), "document");

  let list = appendComposerAttachments([], [
    { uid: "u1", sourcePath: "/mock/a.png", stagedAbsPath: "/staged/u1.png", previewRelPath: "data/thiscloud-composer-attachments/u1.png" },
    { uid: "u2", sourcePath: "/mock/b.jpg", stagedAbsPath: "/staged/u2.jpg", previewRelPath: "data/thiscloud-composer-attachments/u2.jpg" },
    { uid: "u3", sourcePath: "/staged/clip1.png", stagedAbsPath: "/staged/clip1.png", previewRelPath: "data/thiscloud-composer-attachments/clip1.png", fromClipboard: true, name: "portapapeles.png" },
    { uid: "u4", sourcePath: "/mock/report.pdf" },
    { uid: "u5", sourcePath: "/mock/walkthrough.mp4" },
  ]);
  assert.deepEqual(
    list.map((i) => i.label),
    ["Imagen 1", "Imagen 2", "Imagen 3", "Doc 1", "Video 1"],
  );

  // Removing Imagen 2 renumbers cleanly with no gaps
  list = removeComposerAttachment(list, "u2");
  assert.deepEqual(
    list.map((i) => i.label),
    ["Imagen 1", "Imagen 2", "Doc 1", "Video 1"],
  );

  const built = buildPromptWithAttachments("Compará Imagen 1 con Imagen 2 y revisá el video", list);
  assert.equal(built.hasAttachments, true);
  assert.equal(built.hasImages, true);
  assert.equal(built.images.length, 2);
  assert.equal(built.images[0].id, "Imagen 1");
  assert.equal(built.images[1].id, "Imagen 2");
  assert.match(built.text, /\[Imagen 1\] \/mock\/a\.png/);
  assert.match(built.text, /\[Imagen 2\] portapapeles\.png \(portapapeles\)/);
  assert.match(built.text, /\[Doc 1\] \/mock\/report\.pdf/);
  assert.match(built.text, /\[Video 1\] walkthrough\.mp4 — enlace\/ruta: file:\/\/\/mock\/walkthrough\.mp4/);
  assert.match(built.text, /Compará Imagen 1 con Imagen 2/);

  // Multimodal dispatch writes thiscloud.composer-submit/v1 into desktop/thiscloud-inbox
  const writes = [];
  const snapshot = { identity: { sessionId: "sess-multi", agentDir: "/mock/agent" } };
  const res = await dispatchMultimodalPrompt(snapshot, { text: built.text, images: built.images }, async (target, content) => {
    writes.push({ target, content });
  });
  assert.equal(res.ok, true);
  assert.equal(res.outboxPath, buildThiscloudOutboxPath("/mock/agent", "sess-multi", res.id));
  assert.equal(writes.length, 1);
  const parsed = JSON.parse(writes[0].content);
  assert.equal(parsed.schema, THISCLOUD_COMPOSER_SUBMIT_SCHEMA);
  assert.equal(parsed.images.length, 2);

  // Verify new composer icons exist on disk
  const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
  for (const icon of ["commands.svg", "paperclip.svg", "file-doc.svg", "video.svg", "mascots/avatar-border-beam.svg"]) {
    assert.equal(fs.existsSync(path.join(repoRoot, "mods/thiscloud-gentle-panel/icons", icon)), true, `missing ${icon}`);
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
    files: ["README.md", "mods/thiscloud-gentle-panel/features/composer/composer-view.js", "package.json"],
  });
  assert.equal(fileItems.length, 1);
  assert.equal(fileItems[0].insertText, "@mods/thiscloud-gentle-panel/features/composer/composer-view.js ");
  assert.equal(
    applyAutocompleteSuggestion("revisa @comp", fileTrigger, fileItems[0]),
    "revisa @mods/thiscloud-gentle-panel/features/composer/composer-view.js ",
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
      const mods = loadVoicePluginModules(resolved);
      assert.equal(typeof mods.Controller, "function");
      assert.equal(typeof mods.FallbackTransport, "function");
      assert.equal(typeof mods.capture, "function");
      assert.equal(typeof mods.resolvePvRecorder, "function");
    }
  }
});

test("voice-isolation launches voice bridge inside dedicated pi-voice.slice outside Herdr cgroup", () => {
  assert.equal(sanitizeVoiceUnitId("Take_123!@#"), "thiscloud-voice-take_123");
  const launch = buildIsolatedVoiceLaunch("/mock/bridge.mjs", ["--state", "/mock/s.json"], { takeId: "abc_99" });
  assert.equal(launch.command, "sh");
  assert.equal(launch.unitName, "thiscloud-voice-abc_99");
  assert.equal(launch.slice, DEFAULT_VOICE_SLICE);
  assert.equal(launch.args[0], "-c");
  assert.equal(launch.args[3], "thiscloud-voice-abc_99");
  assert.equal(launch.args[4], "pi-voice.slice");
  assert.equal(launch.args[5], "/mock/bridge.mjs");
  assert.deepEqual(launch.args.slice(6), ["--state", "/mock/s.json"]);

  // Live systemd cgroup check when running under Linux user systemd
  const runtimeDir = process.env.XDG_RUNTIME_DIR || "";
  if (runtimeDir && fs.existsSync(path.join(runtimeDir, "systemd", "private"))) {
    const probeLaunch = buildIsolatedVoiceLaunch("-e", ['console.log(require("fs").readFileSync("/proc/self/cgroup","utf8").trim())'], {
      takeId: `test_${process.pid}`,
    });
    const out = execFileSync(probeLaunch.command, probeLaunch.args, { encoding: "utf8" }).trim();
    assert.match(out, /pi-voice\.slice/);
    assert.doesNotMatch(out, /herdr/i);
  }
});

test("voice bridge transcript fallback, result parsing, merge, exec timeout contract, and error UI", () => {
  // 1. Status placeholders are never mistaken for spoken transcript
  assert.equal(isStatusVoicePreview("Preparando micrófono…"), true);
  assert.equal(isStatusVoicePreview("Escuchando…"), true);
  assert.equal(isStatusVoicePreview("Finalizando…"), true);
  assert.equal(isStatusVoicePreview("Transcribiendo…"), true);
  assert.equal(isStatusVoicePreview("Grabando · F8/Enter detener · /moonshine-cancel descartar"), true);
  assert.equal(isStatusVoicePreview("Hola esto es una prueba real"), false);

  // 2. Fallback to last spoken preview when finalText is empty and not cancelled
  assert.equal(
    resolveVoiceBridgeTranscript({ finalText: "texto final", lastSpokenPreview: "parcial", cancelled: false }),
    "texto final",
  );
  assert.equal(
    resolveVoiceBridgeTranscript({ finalText: "", lastSpokenPreview: "texto hablado en vivo", cancelled: false }),
    "texto hablado en vivo",
  );
  assert.equal(
    resolveVoiceBridgeTranscript({ finalText: "", lastSpokenPreview: "texto hablado en vivo", cancelled: true }),
    "",
  );
  assert.equal(
    resolveVoiceBridgeTranscript({ finalText: "", lastSpokenPreview: "Escuchando…", cancelled: false }),
    "",
  );

  // 3. Result parser handles noisy stdout, falls back to --result file, and preserves error
  assert.deepEqual(
    parseVoiceBridgeResult('warn line\n{"ok":true,"text":"hola desde stdout"}\ntrailing noise', null),
    { ok: true, text: "hola desde stdout", error: null },
  );
  assert.deepEqual(
    parseVoiceBridgeResult("", JSON.stringify({ ok: true, text: "hola desde result file" })),
    { ok: true, text: "hola desde result file", error: null },
  );
  assert.deepEqual(
    parseVoiceBridgeResult("", JSON.stringify({ ok: false, error: "Micrófono ocupado" })),
    { ok: false, text: "", error: "Micrófono ocupado" },
  );

  // 4. Transcript merge handles empty and existing composer text cleanly
  assert.equal(mergeVoiceTranscript("", "  revisa esta captura  "), "revisa esta captura");
  assert.equal(mergeVoiceTranscript("Mirate esto", "por favor"), "Mirate esto por favor");
  assert.equal(mergeVoiceTranscript("Mirate esto\n", "por favor"), "Mirate esto\npor favor");

  // 5. Contract: Herdr exec() in main.js must use `timeout` (never `timeout_ms`), and composer-view renders voice.error
  const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
  const mainSrc = fs.readFileSync(path.join(repoRoot, "mods/thiscloud-gentle-panel/main.js"), "utf8");
  assert.equal(/\btimeout_ms\s*:/.test(mainSrc), false, "main.js must use Herdr exec `timeout`, not `timeout_ms`");
  assert.match(mainSrc, /--result/);

  const composerViewSrc = fs.readFileSync(
    path.join(repoRoot, "mods/thiscloud-gentle-panel/features/composer/composer-view.js"),
    "utf8",
  );
  assert.match(composerViewSrc, /composer-voice-error-pill/);
});

test("clip attachment dropdown defines Imagen/Audio/Video with filtered file pickers, audio numbering, and transcriber icons", () => {
  assert.deepEqual(
    ATTACH_MENU_OPTIONS.map((o) => o.kind),
    ["image", "audio", "video"],
  );
  const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
  for (const opt of ATTACH_MENU_OPTIONS) {
    assert.equal(fs.existsSync(path.join(repoRoot, opt.icon)), true, `missing icon ${opt.icon}`);
  }

  assert.equal(classifyAttachmentPath("/mock/nota.m4a"), "audio");
  assert.equal(classifyAttachmentPath("/mock/reunion.OPUS"), "audio");
  assert.equal(classifyAttachmentPath("/mock/clip.mkv"), "video");
  assert.equal(classifyAttachmentPath("/mock/foto.webp"), "image");

  assert.equal(isSupportedAttachmentForKind("/mock/voz.mp3", "audio"), true);
  assert.equal(isSupportedAttachmentForKind("/mock/foto.png", "audio"), false);
  assert.equal(isSupportedAttachmentForKind("/mock/demo.mp4", "video"), true);
  assert.equal(isSupportedAttachmentForKind("/mock/voz.wav", "video"), false);
  assert.equal(isSupportedAttachmentForKind("/mock/foto.jpg", "image"), true);

  const audioPlan = buildFilteredFilePickerPlan("audio");
  assert.match(audioPlan.zenityFilter, /\*\.mp3/);
  assert.match(audioPlan.zenityFilter, /\*\.m4a/);
  assert.match(audioPlan.zenityFilter, /\*\.opus/);
  assert.match(audioPlan.zenityFilter, /\*\.flac/);
  assert.doesNotMatch(audioPlan.zenityFilter, /\*\.mp4/);

  const videoPlan = buildFilteredFilePickerPlan("video");
  assert.match(videoPlan.zenityFilter, /\*\.mp4/);
  assert.match(videoPlan.zenityFilter, /\*\.mkv/);
  assert.match(videoPlan.zenityFilter, /\*\.mov/);
  assert.doesNotMatch(videoPlan.zenityFilter, /\*\.mp3/);

  const imagePlan = buildFilteredFilePickerPlan("image");
  assert.match(imagePlan.zenityFilter, /\*\.png/);
  assert.match(imagePlan.zenityFilter, /\*\.webp/);

  const mixed = appendComposerAttachments([], [
    { uid: "i1", sourcePath: "/mock/screen.png", stagedAbsPath: "/staged/i1.png", previewRelPath: "data/i1.png" },
    { uid: "a1", sourcePath: "/mock/llamada.m4a" },
    { uid: "v1", sourcePath: "/mock/demo.mp4" },
  ]);
  assert.deepEqual(
    mixed.map((m) => m.label),
    ["Imagen 1", "Audio 1", "Video 1"],
  );

  const built = buildPromptWithAttachments("Transcribí Audio 1 y Video 1 usando Imagen 1 de contexto", mixed);
  assert.equal(built.hasAttachments, true);
  assert.equal(built.hasImages, true);
  assert.equal(built.hasTranscribableMedia, true);
  assert.match(built.text, /\[Audio 1\] llamada\.m4a/);
  assert.match(built.text, /thiscloud_transcribe_media/);
  assert.match(built.text, /NO uses Read sobre archivos de audio\/video/);
  assert.match(built.text, /\[Video 1\] demo\.mp4/);
});

test("isBlockingPendingQuestion ignores empty synthetic TUI prompts so multimodal image delivery is never bypassed", () => {
  assert.equal(isBlockingPendingQuestion(null), false);
  assert.equal(isBlockingPendingQuestion(undefined), false);
  assert.equal(
    isBlockingPendingQuestion({
      kind: "prompt",
      tool: null,
      toolCallId: null,
      question: "",
      header: null,
      options: [],
      questions: [{ question: "", header: null, options: [] }],
      promptKind: "custom",
      terminalOnly: true,
    }),
    false,
  );
  assert.equal(isBlockingPendingQuestion({ kind: "prompt", question: "¿Continuar?", options: [] }), true);
  assert.equal(isBlockingPendingQuestion({ kind: "choice", question: "", options: ["Sí", "No"] }), true);
  assert.equal(isBlockingPendingQuestion({ kind: "prompt", tool: "ask_user_choice", question: "" }), true);
});

test("transcription-model parses live progress/ETA jobs and runner builds isolated faster-whisper uv launch", () => {
  assert.equal(formatDurationClock(125), "2:05");
  assert.equal(formatDurationClock(3661), "1:01:01");
  assert.equal(formatEtaRemaining(14, "transcribing"), "~14s restantes");
  assert.equal(formatEtaRemaining(85, "transcribing"), "~1m 25s restantes");
  assert.equal(formatEtaRemaining(12, "loading_model"), "Cargando modelo · ~12s restantes");

  const now = Date.parse("2026-12-13T18:30:00.000Z");
  const activeJob = parseTranscribeJobState(
    JSON.stringify({
      schema: TRANSCRIBE_JOB_SCHEMA,
      jobId: "tr_1",
      sessionId: "sess-1",
      label: "Audio 1",
      fileName: "reunion.m4a",
      mediaKind: "audio",
      sourcePath: "/mock/reunion.m4a",
      outputPath: "/mock/reunion.transcript.md",
      status: "transcribing",
      device: "cuda",
      model: "large-v3",
      totalSec: 180,
      processedSec: 90,
      percent: 50,
      etaSec: 8,
      updatedAt: "2026-12-13T18:29:59.000Z",
    }),
  );
  const doneJob = parseTranscribeJobState(
    JSON.stringify({
      schema: TRANSCRIBE_JOB_SCHEMA,
      jobId: "tr_2",
      sessionId: "sess-1",
      label: "Video 1",
      fileName: "clip.mp4",
      mediaKind: "video",
      sourcePath: "/mock/clip.mp4",
      outputPath: "/mock/clip.transcript.md",
      status: "done",
      device: "cuda",
      totalSec: 60,
      processedSec: 60,
      percent: 100,
      etaSec: 0,
      finishedAt: "2026-12-13T18:29:50.000Z",
      updatedAt: "2026-12-13T18:29:50.000Z",
    }),
  );

  const banner = buildTranscriptionBannerModel([doneJob, activeJob], { nowMs: now });
  assert.equal(banner.hasVisible, true);
  assert.equal(banner.activeCount, 1);
  assert.equal(banner.jobs[0].jobId, "tr_1");
  assert.equal(banner.jobs[0].deviceBadge, "GPU");
  assert.equal(banner.jobs[0].timeRangeText, "1:30 / 3:00");
  assert.equal(banner.jobs[0].etaText, "~8s restantes");
  assert.equal(banner.jobs[1].isDone, true);

  const dismissed = buildTranscriptionBannerModel([doneJob], {
    nowMs: now,
    dismissedIds: new Set(["tr_2"]),
  });
  assert.equal(dismissed.hasVisible, false);

  const scriptPath = resolveTranscribeScriptPath();
  assert.equal(fs.existsSync(scriptPath), true);
  const paths = buildTranscribeJobPaths("/mock/agent", "sess-1", "tr_99", "/mock/audio.m4a");
  assert.match(paths.statusPath, /thiscloud-transcribe\/sess-1\/tr_99\.json$/);
  assert.match(paths.outputPath, /tr_99-audio\.transcript\.md$/);

  const launch = buildIsolatedTranscribeLaunch(scriptPath, {
    inputPath: "/mock/audio.m4a",
    outputPath: paths.outputPath,
    statusPath: paths.statusPath,
    jobId: "tr_99",
    sessionId: "sess-1",
    label: "Audio 1",
    mediaKind: "audio",
    includeCuda: true,
  });
  assert.equal(launch.command, "sh");
  assert.equal(launch.slice, DEFAULT_TRANSCRIBE_SLICE);
  assert.equal(launch.args.includes("faster-whisper"), true);
  assert.equal(launch.args.includes("av>=16,<17"), true);
  assert.equal(launch.args.includes("nvidia-cublas-cu12"), true);
  assert.equal(launch.args.includes("nvidia-cudnn-cu12>=9"), true);

  // CPU / macOS / ARM64 mode omits NVIDIA CUDA wheels cleanly
  const cpuLaunch = buildIsolatedTranscribeLaunch(scriptPath, {
    inputPath: "/mock/audio.m4a",
    outputPath: paths.outputPath,
    statusPath: paths.statusPath,
    jobId: "tr_100",
    sessionId: "sess-1",
    label: "Audio 1",
    mediaKind: "audio",
    includeCuda: false,
  });
  assert.equal(cpuLaunch.args.includes("faster-whisper"), true);
  assert.equal(cpuLaunch.args.includes("nvidia-cublas-cu12"), false);
  assert.equal(cpuLaunch.args.includes("nvidia-cudnn-cu12>=9"), false);
});

test("permissions-model and dispatchSetPermissionMode replicate Gentle GPUI PERMISOS and Gentle Shell policy", async () => {
  assert.deepEqual(
    PERMISSION_MODES.map((m) => m.id),
    ["normal", "auto", "yolo", "super-yolo"],
  );
  assert.equal(normalizePermissionMode("SUPER_YOLO"), "super-yolo");
  assert.equal(normalizePermissionMode("unknown"), "normal");

  const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
  for (const mode of PERMISSION_MODES) {
    assert.equal(fs.existsSync(path.join(repoRoot, mode.icon)), true, `missing icon ${mode.icon}`);
    const vis = resolvePermissionModeVisual(mode.id, {
      muted: "#a695a8",
      accent: "#e884b0",
      inProgress: "#e5c07b",
      blocked: "#e06c75",
    });
    assert.match(vis.tileBg, /^#[0-9a-fA-F]{8}$/);
  }

  const snap = {
    identity: { sessionId: "sess-perm", agentDir: "/mock/home/.gentle-shell/agent" },
    permission: { mode: "super-yolo", defaultMode: "super-yolo" },
  };
  const pm = buildPermissionsPopoverModel(snap);
  assert.equal(pm.currentId, "super-yolo");
  assert.equal(pm.activeRowId, "super-yolo");
  assert.equal(pm.footerText, "Se aplica ahora a esta conversación y a las nuevas.");

  const pendingPm = buildPermissionsPopoverModel(snap, { pendingMode: "normal" });
  assert.equal(pendingPm.pendingId, "normal");
  assert.equal(pendingPm.activeRowId, "normal");
  assert.match(pendingPm.footerText, /Cambiará a Normal al terminar el turno/);

  // Differing saved defaultMode on an idle session must NOT be shown as a pending mid-turn switch
  const divergedDefault = buildPermissionsPopoverModel({
    identity: { sessionId: "sess-perm", agentDir: "/mock/home/.gentle-shell/agent" },
    permission: { mode: "yolo", defaultMode: "super-yolo" },
  });
  assert.equal(divergedDefault.currentId, "yolo");
  assert.equal(divergedDefault.pendingId, null);
  assert.equal(divergedDefault.activeRowId, "yolo");
  assert.equal(divergedDefault.footerText, "Se aplica ahora a esta conversación y a las nuevas.");

  assert.equal(isPermissionModeEscalation("yolo", "super-yolo"), true);
  assert.equal(isPermissionModeEscalation("super-yolo", "yolo"), false);
  assert.equal(isPermissionModeEscalation("normal", "normal"), false);

  assert.equal(
    resolvePermissionPolicyPath("/mock/home/.gentle-shell/agent"),
    "/mock/home/.gentle-shell/gentle-ai/permission-mode.json",
  );
  const serialized = JSON.parse(serializePermissionModePolicy("super-yolo"));
  assert.deepEqual(serialized, { schema: PERMISSION_MODE_SCHEMA, mode: "super-yolo" });

  const action = buildSetPermissionModeAction("sess-perm", "super-yolo");
  assert.equal(action.kind, "set_permission_mode");
  assert.deepEqual(action.args, { mode: "super-yolo" });
  assert.equal(buildSetPermissionModeAction("sess-perm", "invalid"), null);

  const writes = [];
  const res = await dispatchSetPermissionMode(snap, "yolo", async (target, content) => {
    writes.push({ target, content });
  });
  assert.equal(res.ok, true);
  assert.equal(writes.length, 1);
  assert.equal(JSON.parse(writes[0].content).kind, "set_permission_mode");
  assert.deepEqual(JSON.parse(writes[0].content).args, { mode: "yolo" });

  const tcAction = buildThiscloudSetPermissionAction("sess-perm", "super-yolo", true);
  assert.equal(tcAction.schema, THISCLOUD_SET_PERMISSION_SCHEMA);
  assert.equal(tcAction.mode, "super-yolo");
  assert.equal(tcAction.persist, true);
  const tcWrites = [];
  const tcRes = await dispatchThiscloudSetPermissionMode(snap, "super-yolo", async (target, content) => {
    tcWrites.push({ target, content });
  });
  assert.equal(tcRes.ok, true);
  assert.match(tcRes.path, /thiscloud-inbox\/sess-perm\//);
  assert.match(tcRes.outboxPath, /thiscloud-outbox\/sess-perm\//);
  assert.equal(JSON.parse(tcWrites[0].content).mode, "super-yolo");

  // Negative & security cases for native permission IPC
  assert.equal(buildThiscloudSetPermissionAction("sess-perm", "invalid-mode", true), null);
  assert.equal(buildThiscloudSetPermissionAction("sess-perm", "yolo", true, "2026-12-13T00:00:00Z", "../evil"), null);
  assert.equal(buildThiscloudSetPermissionAction("", "yolo", true), null);
  const missingCtxRes = await dispatchThiscloudSetPermissionMode(null, "yolo", async () => {});
  assert.equal(missingCtxRes.ok, false);
  assert.equal(missingCtxRes.reason, "missing_session_context");
  const badModeDispatch = await dispatchThiscloudSetPermissionMode(snap, "invalid-mode", async () => {});
  assert.equal(badModeDispatch.ok, false);
  assert.equal(badModeDispatch.reason, "invalid_action");

  // Traversal sessionId must be hashed to a 64-hex SHA-256 slug, never interpolated raw
  const travSnap = {
    identity: { sessionId: "../../etc/passwd", agentDir: "/mock/home/.gentle-shell/agent" },
  };
  const travWrites = [];
  const travRes = await dispatchThiscloudSetPermissionMode(travSnap, "normal", async (target, content) => {
    travWrites.push({ target, content });
  });
  assert.equal(travRes.ok, true);
  assert.match(travRes.path, /\/desktop\/thiscloud-inbox\/[a-f0-9]{64}\/act_/);
  assert.doesNotMatch(travRes.path, /\.\./);
});

test("overlay-geometry scales anchored popups and floating resize deltas cleanly for any Herdr zoom level", () => {
  assert.equal(readHerdrZoom({ zoom: 0.9 }), 0.9);
  assert.equal(readHerdrZoom({ zoom: 0 }), 1);
  assert.equal(readHerdrZoom(null), 1);
  assert.equal(readHerdrZoom({ zoom: 10 }), 4);

  // PERMISOS popover: right-aligned and 10px above trigger at zoom 0.9
  const bounds = { x: 900, y: 1000, width: 30, height: 30 };
  const zoom = 0.9;
  const permAt = computeAnchoredPopupAt({
    event: { bounds },
    width: 340,
    height: 380,
    zoom,
    align: "right",
    placement: "above",
    gap: 10,
  });
  assert.equal(permAt.x + Math.round(340 * zoom), bounds.x + bounds.width);
  assert.equal(permAt.y + Math.round(380 * zoom), bounds.y - 10);

  // Attach popover: left-aligned and 10px above trigger at zoom 1.25
  const attachAt = computeAnchoredPopupAt({
    event: { bounds: { x: 400, y: 1000, width: 32, height: 32 } },
    width: 240,
    height: 204,
    zoom: 1.25,
    align: "left",
    placement: "above",
    gap: 10,
  });
  assert.equal(attachAt.x, 400);
  assert.equal(attachAt.y + Math.round(204 * 1.25), 1000 - 10);

  // Context menu below trigger at zoom 0.9
  const menuAt = computeAnchoredPopupAt({
    event: { bounds: { x: 1200, y: 120, width: 24, height: 24 } },
    width: 235,
    height: 200,
    zoom: 0.9,
    align: "right",
    placement: "below",
    gap: 6,
  });
  assert.equal(menuAt.x, Math.round(1200 + 24 - 235 * 0.9));
  assert.equal(menuAt.y, 120 + 24 + 6);

  // Missing event coordinates fall back cleanly to "pointer"
  assert.equal(computeAnchoredPopupAt({ event: null, width: 340, height: 380, zoom: 0.9 }), "pointer");

  // Floating window resize delta converts window px -> logical px 1:1
  const delta = computeZoomAdjustedDelta({ x: 190, y: 245 }, { x: 100, y: 200 }, 0.9);
  assert.equal(Math.round(delta.dx), 100);
  assert.equal(Math.round(delta.dy), 50);
});

test("all modal windows use floating kind: window geometry presets, resize clamping, and unique Herdr window keys", () => {
  const keys = new Set();
  for (const name of ["settings", "usage", "providers", "profiles"]) {
    const preset = FLOATING_WINDOW_PRESETS[name];
    assert.ok(preset, `missing floating preset ${name}`);
    assert.ok(preset.key.startsWith("thiscloud-"));
    assert.equal(keys.has(preset.key), false, `duplicate window key ${preset.key}`);
    keys.add(preset.key);
    assert.ok(preset.minWidth <= preset.defaultWidth && preset.defaultWidth <= preset.expandedWidth);
    assert.ok(preset.minHeight <= preset.defaultHeight && preset.defaultHeight <= preset.expandedHeight);
  }

  const p = FLOATING_WINDOW_PRESETS.settings;
  assert.deepEqual(clampFloatingWindowSize(100, 100, p), { width: p.minWidth, height: p.minHeight });
  assert.deepEqual(clampFloatingWindowSize(9999, 9999, p), { width: p.maxWidth, height: p.maxHeight });

  assert.deepEqual(
    computeResizedFloatingWindowSize({ width: 980, height: 680 }, 120, 80, "e", p),
    { width: 1100, height: 680 },
  );
  assert.deepEqual(
    computeResizedFloatingWindowSize({ width: 980, height: 680 }, 120, 80, "s", p),
    { width: 980, height: 760 },
  );
  assert.deepEqual(
    computeResizedFloatingWindowSize({ width: 980, height: 680 }, 120, 80, "se", p),
    { width: 1100, height: 760 },
  );

  const expanded = computeToggledFloatingWindowSize({ width: 980, height: 680, restoreSize: null }, p);
  assert.equal(expanded.width, p.expandedWidth);
  assert.equal(expanded.height, p.expandedHeight);
  assert.deepEqual(expanded.restoreSize, { width: 980, height: 680 });

  const restored = computeToggledFloatingWindowSize(expanded, p);
  assert.equal(restored.width, 980);
  assert.equal(restored.height, 680);
  assert.equal(restored.restoreSize, null);

  const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
  const mainSource = fs.readFileSync(path.join(repoRoot, "mods/thiscloud-gentle-panel/main.js"), "utf8");
  assert.doesNotMatch(mainSource, /kind:\s*"dialog"/);
  assert.match(mainSource, /key:\s*FLOATING_WINDOW_PRESETS\.settings\.key/);
  assert.match(mainSource, /key:\s*FLOATING_WINDOW_PRESETS\.usage\.key/);
  assert.match(mainSource, /key:\s*FLOATING_WINDOW_PRESETS\.providers\.key/);
  assert.match(mainSource, /key:\s*FLOATING_WINDOW_PRESETS\.profiles\.key/);
});

test("buildComposerModel extracts planLimits max usedPercent and reviewMode state for Gentle GPUI toolbar", () => {
  const model = buildComposerModel({
    model: { id: "gemini-4-neon", provider: "agy-cli", effort: "medium" },
    context: { percent: 12, tokens: 120_000, window: 1_000_000 },
    stats: { cost: 1.09 },
    changes: { files: [{ path: "a.js" }, { path: "b.js" }] },
    usage: {
      plan: "Antigravity CLI",
      limits: [
        { name: "Gemini", windows: [{ label: "Weekly", usedPercent: 4 }, { label: "5h", usedPercent: 19 }] },
        { name: "Claude", windows: [{ label: "5h", usedPercent: 12 }] },
      ],
    },
    review: { effective: "enabled" },
  });
  assert.equal(model.planLimits.hasWindows, true);
  assert.equal(model.planLimits.percent, 19);
  assert.equal(model.planLimits.percentLabel, "19%");
  assert.equal(model.planLimits.tone, "ok");
  assert.match(model.planLimits.tooltip, /19%/);
  assert.equal(model.reviewMode.enabled, true);
  assert.equal(model.costShort, "$ 1.09");
  assert.equal(model.changesCount, 2);

  const offModel = buildComposerModel({ usage: null, review: null });
  assert.equal(offModel.planLimits.hasWindows, false);
  assert.equal(offModel.reviewMode.enabled, false);
});

test("plan-limits-model sorts windows shortest-first, handles multi-group and multi-provider scopes, reset clocks, and 80/95 thresholds", () => {
  const nowMs = 1_800_000_000_000;
  assert.equal(formatWindowDisplayLabel("5h"), "5-hour limit");
  assert.equal(formatWindowDisplayLabel("Weekly"), "Weekly · all models");
  assert.equal(planLimitTone(79), "ok");
  assert.equal(planLimitTone(80), "warning");
  assert.equal(planLimitTone(95), "danger");
  assert.equal(planLimitTone(10, true), "danger");
  assert.equal(formatPlanStatusText("stale"), "desactualizado");
  assert.equal(formatPlanStatusText("pending"), "actualizando…");
  assert.equal(formatPlanStatusText("ok", nowMs - 180_000, nowMs), "actualizado hace 3 min");
  assert.equal(formatResetClockLabel(nowMs + 7_500_000, nowMs), "reinicia en 2h 5m");

  const single = buildPlanLimitsPopoverModel(
    {
      usage: {
        provider: "agy-cli",
        plan: "Antigravity CLI",
        status: "stale",
        fetchedAt: nowMs - 300_000,
        limits: [
          {
            name: "Gemini Models",
            limitReached: false,
            windows: [
              { label: "Weekly", usedPercent: 19, windowSeconds: 604800, resetAt: nowMs + 86_400_000 },
              { label: "5h", usedPercent: 2, windowSeconds: 18000, resetAt: nowMs + 3_600_000 },
            ],
          },
          {
            name: "Claude and GPT models",
            limitReached: false,
            windows: [
              { label: "Weekly", usedPercent: 0, windowSeconds: 604800, resetAt: null },
              { label: "5h", usedPercent: 0, windowSeconds: 18000, resetAt: null },
            ],
          },
        ],
      },
    },
    { nowMs },
  );
  assert.equal(single.hasData, true);
  assert.equal(single.title, "Límites de uso del plan · Antigravity CLI");
  assert.equal(single.percent, 19);
  assert.equal(single.triggerLabel, "19%");
  assert.equal(single.isStale, true);
  assert.equal(single.statusText, "desactualizado");
  assert.equal(single.rows.length, 4);
  // Shortest windows (5h) come before Weekly windows
  assert.equal(single.rows[0].label, "5-hour limit");
  assert.equal(single.rows[0].groupName, "Gemini Models");
  assert.equal(single.rows[0].percent, 2);
  assert.equal(single.rows[1].label, "5-hour limit");
  assert.equal(single.rows[1].groupName, "Claude and GPT models");
  assert.equal(single.rows[2].label, "Weekly · all models");
  assert.equal(single.rows[2].percent, 19);
  assert.equal(single.rows[3].label, "Weekly · all models");

  // Multi-provider profile orders most pressing first and adds +N badge
  const mixed = buildPlanLimitsPopoverModel(
    {
      usage: {
        providers: [
          {
            provider: "claude",
            plan: "max",
            status: "ok",
            fetchedAt: nowMs - 30_000,
            limits: [{ name: "All", windows: [{ label: "5h", usedPercent: 42, windowSeconds: 18000 }] }],
          },
          {
            provider: "agy-cli",
            plan: "Antigravity CLI",
            status: "ok",
            fetchedAt: nowMs - 30_000,
            limits: [{ name: "Gemini", windows: [{ label: "5h", usedPercent: 84, windowSeconds: 18000 }] }],
          },
        ],
      },
    },
    { nowMs },
  );
  assert.equal(mixed.percent, 84);
  assert.equal(mixed.tone, "warning");
  assert.equal(mixed.triggerLabel, "84% +1");
  assert.equal(mixed.providers.length, 2);
  assert.equal(mixed.providers[0].row.percent, 84);
});

test("usage-modal-model aggregates subscription cards across sessions and computes local stats by range", () => {
  const nowMs = 1_800_000_000_000;
  assert.equal(formatUsageProviderTitle("agy-cli"), "Agy Cli");
  assert.equal(formatUsageProviderTitle("claude-bridge"), "Claude Code · bridge");
  assert.equal(subscriptionBarTone(19), "done");
  assert.equal(subscriptionBarTone(55), "accent");
  assert.equal(subscriptionBarTone(82), "warning");
  assert.equal(subscriptionBarTone(96), "danger");

  const agySnap = {
    model: { provider: "agy-cli" },
    usage: {
      provider: "agy-cli",
      plan: "Antigravity CLI",
      status: "stale",
      fetchedAt: nowMs - 60_000,
      limits: [
        {
          name: "Gemini Models",
          windows: [
            { label: "Weekly", usedPercent: 19, resetAt: nowMs - 1000 },
            { label: "5h", usedPercent: 2, resetAt: nowMs + 3_600_000 },
          ],
        },
      ],
    },
  };
  const claudeSnap = {
    model: { provider: "claude-bridge" },
    usage: { provider: "claude-bridge", status: "unavailable", limits: [] },
  };
  const sub = buildUsageSubscriptionCards(agySnap, [agySnap, claudeSnap], { nowMs });
  assert.equal(sub.countLabel, "2 proveedores");
  assert.equal(sub.cards.length, 2);
  assert.equal(sub.cards[0].title, "Agy Cli");
  assert.equal(sub.cards[0].inUse, true);
  assert.equal(sub.cards[0].plan, "Antigravity CLI");
  assert.equal(sub.cards[0].statusChip.label, "desactualizado");
  assert.equal(sub.cards[0].limits[0].windows[0].percent, 19);
  assert.equal(sub.cards[1].title, "Claude Code · bridge");
  assert.equal(sub.cards[1].statusChip.label, "no disponible");
  assert.match(sub.cards[1].emptyMessage, /No hay uso de suscripción disponible/);

  const recentIso = new Date(nowMs - 2 * 86_400_000).toISOString();
  const oldIso = new Date(nowMs - 45 * 86_400_000).toISOString();
  const recRecent = parseLocalSessionStats(
    [
      JSON.stringify({ type: "session", cwd: "/mock/repo-a", timestamp: recentIso }),
      JSON.stringify({
        type: "message",
        timestamp: recentIso,
        message: { role: "assistant", model: "gemini-4-neon", usage: { input: 1000, output: 500, cacheRead: 200, cost: { total: 0.42 } } },
      }),
    ].join("\n"),
  );
  const recOld = parseLocalSessionStats(
    [
      JSON.stringify({ type: "session", cwd: "/mock/repo-b", timestamp: oldIso }),
      JSON.stringify({
        type: "message",
        timestamp: oldIso,
        message: { role: "assistant", model: "claude-sonnet-4", usage: { input: 5000, output: 1000, cost: { total: 1.5 } } },
      }),
    ].join("\n"),
  );
  const allStats = buildLocalStatsSummary([recRecent, recOld], "all", nowMs);
  assert.equal(allStats.sessions, 2);
  assert.equal(allStats.costLabel, "$ 1.92");
  assert.equal(allStats.models.length, 2);
  assert.equal(allStats.projects.length, 2);

  const weekStats = buildLocalStatsSummary([recRecent, recOld], "7d", nowMs);
  assert.equal(weekStats.sessions, 1);
  assert.equal(weekStats.costLabel, "$ 0.42");
  assert.equal(weekStats.projects[0].label, "repo-a");
});

test("local-stats-collector streams session JSONL files and computes exact totals, activeDays, 30-day buckets, models, providers, and projects", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-local-stats-"));
  try {
    const projDir = path.join(tmp, "proj-a");
    fs.mkdirSync(projDir, { recursive: true });
    const nowMs = Date.parse("2026-12-13T18:00:00.000Z");
    const day1 = "2026-12-12T15:00:00.000Z";
    const day2 = "2026-12-13T15:00:00.000Z";
    const oldDay = "2026-10-01T15:00:00.000Z";

    fs.writeFileSync(
      path.join(projDir, "s1.jsonl"),
      [
        JSON.stringify({ type: "session", id: "s1", cwd: "/mock/Thiscloud Center", timestamp: day1 }),
        JSON.stringify({
          type: "message",
          timestamp: day1,
          message: {
            role: "assistant",
            provider: "claude-bridge",
            model: "claude-opus-5-5",
            usage: { input: 1000, output: 500, cacheRead: 8500, cacheWrite: 0, totalTokens: 10000, cost: { total: 1.25 } },
          },
        }),
        JSON.stringify({
          type: "message",
          timestamp: day2,
          message: {
            role: "assistant",
            provider: "agy-cli",
            model: "gemini-4-neon",
            usage: { input: 2000, output: 1000, cacheRead: 0, cacheWrite: 0, totalTokens: 3000, cost: { total: 0 } },
          },
        }),
      ].join("\n"),
    );

    fs.writeFileSync(
      path.join(projDir, "s2.jsonl"),
      [
        JSON.stringify({ type: "session", id: "s2", cwd: "/mock/HomeLab", timestamp: oldDay }),
        JSON.stringify({
          type: "message",
          timestamp: oldDay,
          message: {
            role: "assistant",
            provider: "openai",
            model: "gpt-6.1-sol",
            usage: { input: 4000, output: 1000, totalTokens: 5000, cost: { total: 2.5 } },
          },
        }),
      ].join("\n"),
    );

    const out = await collectLocalStatsForDirs([tmp], nowMs);
    assert.equal(out.scannedFiles, 2);
    assert.equal(out.sourceLabel, "Desde Gentle Shell");
    assert.equal(out.ranges.all.sessions, 2);
    assert.equal(out.ranges.all.messages, 3);
    assert.equal(out.ranges.all.activeDays, 3);
    assert.equal(out.ranges.all.totalTokens, 18000);
    assert.equal(out.ranges.all.costLabel, "$3.75");
    assert.equal(out.ranges.all.last30Days.days.length, 30);
    assert.equal(out.ranges.all.models[0].model, "claude-opus-5-5");
    assert.equal(out.ranges.all.providers.length, 3);
    assert.equal(out.ranges.all.projects.length, 2);
    assert.equal(out.ranges.all.projects[0].project, "Thiscloud Center");

    assert.equal(out.ranges["7d"].sessions, 1);
    assert.equal(out.ranges["7d"].messages, 2);
    assert.equal(out.ranges["7d"].activeDays, 2);
    assert.equal(out.ranges["7d"].costLabel, "$1.25");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("effort-model and dispatchThiscloudSetThinkingLevel replicate Gentle GPUI ESFUERZO slider and settings toggle", async () => {
  const levels = ["low", "medium", "high", "xhigh"];
  assert.equal(effortFraction(levels, "low"), 0);
  assert.equal(effortFraction(levels, "xhigh"), 1);
  assert.equal(effortStep(levels, "medium", true), "high");
  assert.equal(effortStep(levels, "medium", false), "low");
  assert.equal(effortStep(levels, "low", false), "low");
  assert.equal(effortStep(levels, "xhigh", true), "xhigh");
  assert.ok(effortKnobLeft(1) > effortKnobLeft(0));
  assert.ok(effortFillWidth(1) > effortFillWidth(0));

  const medModel = buildEffortPopoverModel({ model: { effort: "medium" } });
  assert.equal(medModel.currentId, "medium");
  assert.equal(medModel.title, "Equilibrado");
  assert.equal(medModel.detail, "Lo piensa bien sin tardar");
  assert.match(medModel.icon, /bulb\.svg$/);
  assert.deepEqual(medModel.levels.map((l) => l.short), ["low", "med", "high", "xhigh"]);

  const highModel = buildEffortPopoverModel({ model: { effort: "high" } });
  assert.equal(highModel.title, "Pensamiento profundo");
  assert.match(highModel.icon, /atom\.svg$/);

  const xhighModel = buildEffortPopoverModel({ model: { effort: "xhigh" } });
  assert.equal(xhighModel.title, "Extra profundo");
  assert.match(xhighModel.icon, /zap\.svg$/);

  const lowModel = buildEffortPopoverModel({ model: { effort: "low" } });
  assert.equal(lowModel.title, "Pensamiento liviano");
  assert.match(lowModel.icon, /leaf\.svg$/);

  assert.equal(readHideThinkingBlock('{"theme":"Rose"}'), false);
  const hiddenRaw = toggleHideThinkingBlockInSettings('{"theme":"Rose"}', true);
  assert.equal(readHideThinkingBlock(hiddenRaw), true);
  assert.equal(JSON.parse(hiddenRaw).theme, "Rose");

  assert.equal(buildThiscloudSetThinkingAction("sess-1", "invalid"), null);
  assert.equal(buildThiscloudSetThinkingAction("sess-1", "high", "2026-12-13T00:00:00Z", "../bad"), null);
  const act = buildThiscloudSetThinkingAction("sess-1", "xhigh");
  assert.equal(act.schema, THISCLOUD_SET_THINKING_SCHEMA);
  assert.equal(act.level, "xhigh");

  const writes = [];
  const res = await dispatchThiscloudSetThinkingLevel(
    { identity: { sessionId: "sess-1", agentDir: "/mock/home/.gentle-shell/agent" } },
    "high",
    async (target, content) => writes.push({ target, content }),
  );
  assert.equal(res.ok, true);
  assert.match(res.path, /thiscloud-inbox\/sess-1\//);
  assert.equal(JSON.parse(writes[0].content).level, "high");
});

test("model-picker-model formats badges, pins active model first, filters by search terms, and builds fallback from live snapshot", () => {
  assert.equal(formatContextWindowBadge(1_000_000), "1M");
  assert.equal(formatContextWindowBadge(200_000), "200k");
  assert.equal(formatContextWindowBadge(128_000), "128k");
  assert.equal(formatContextWindowBadge(null), "");

  const parsed = parseModelsCatalog(
    JSON.stringify({
      sessionId: "sess-1",
      updatedAt: "2026-12-14T00:00:00Z",
      current: { provider: "agy-cli", id: "gemini-4-neon", name: "Gemini 4 Neon" },
      models: [
        { provider: "agent-bridge", id: "agent-bridge-free", name: "agent-bridge-free", contextWindow: 128000, reasoning: false },
        { provider: "agy-cli", id: "gemini-4-neon", name: "Gemini 4 Neon", contextWindow: 1000000, reasoning: true },
        { provider: "agy-cli", id: "gemini-4-carbon", name: "Gemini 4 Carbon", contextWindow: 1000000, reasoning: true },
        { provider: "claude-bridge", id: "claude-opus-5-5", name: "Claude Opus 5.5", contextWindow: 200000, reasoning: true },
      ],
    }),
  );
  assert.equal(parsed.models.length, 4);

  // Without query: active model pinned in its own top provider group, matching Gentle GPUI screenshot
  const grouped = buildModelPickerSections(parsed.models, {
    currentProvider: "agy-cli",
    currentModelId: "gemini-4-neon",
    query: "",
  });
  assert.equal(grouped.sections[0].pinned, true);
  assert.equal(grouped.sections[0].label, "AGY-CLI");
  assert.equal(grouped.sections[0].items.length, 1);
  assert.equal(grouped.sections[0].items[0].id, "gemini-4-neon");
  assert.equal(grouped.sections[0].items[0].isActive, true);
  assert.equal(grouped.sections[1].label, "AGENT-BRIDGE");
  assert.equal(grouped.sections[2].label, "AGY-CLI");
  assert.equal(grouped.sections[2].items[0].id, "gemini-4-carbon");
  assert.equal(grouped.flatItems.length, 4);
  assert.deepEqual(grouped.flatItems.map((i) => i.flatIndex), [0, 1, 2, 3]);

  // Search query filters across name, id, and provider
  const filtered = filterModelsForPicker(parsed.models, "opus claude");
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, "claude-opus-5-5");

  const fallback = buildFallbackModelsCatalog({
    model: { provider: "agy-cli", id: "gemini-4-neon", effort: "high" },
    context: { window: 1_000_000 },
    profiles: {
      items: [
        {
          name: "Claude-Plata",
          orchestrator: { model: "claude-bridge/claude-opus-5-5", thinking: "high" },
          roles: [{ agent: "voice-ai", model: "inherit", thinking: "inherit" }],
        },
      ],
    },
  });
  assert.equal(fallback.length, 2);
  assert.equal(fallback[0].qualifiedId, "agy-cli/gemini-4-neon");
  assert.equal(fallback[1].qualifiedId, "claude-bridge/claude-opus-5-5");
});

test("profiles-modal-model preserves unknown keys losslessly on profiles.json round-trip and validates profile CRUD", () => {
  assert.equal(
    resolveProfilesJsonPath("/home/user/.gentle-shell/agent"),
    "/home/user/.gentle-shell/gentle-ai/profiles.json",
  );
  assert.equal(isValidProfileName("Gemini-Custom"), true);
  assert.equal(isValidProfileName("__proto__"), false);
  assert.equal(isValidProfileName("bad/name"), false);
  assert.equal(parseProfilesDocument("{not-json").ok, false);

  const original = {
    kind: "gentle-pi.agent_model_profiles",
    version: 1,
    customTopKey: { keep: "exact" },
    profiles: {
      "Gemini-Plata": {
        orchestrator: { model: "agy-cli/gemini-4-neon", thinking: "high", customRoleFlag: 42 },
        "gentle-ai-worker": { model: "agy-cli/gemini-4-neon", thinking: "medium" },
      },
    },
    active: "Gemini-Plata",
    workflow: {
      "Gemini-Plata": { orchestratorMode: "organic", controlledEngineering: true },
    },
  };
  const parsed = parseProfilesDocument(JSON.stringify(original, null, 2));
  assert.equal(parsed.ok, true);
  const baseline = serializeProfilesDocument(parsed.doc);
  assert.equal(isProfilesDocDirty(baseline, parsed.doc), false);

  // Editing role thinking preserves customRoleFlag and customTopKey + workflow
  const updated = updateProfileRoleInDoc(parsed.doc, "Gemini-Plata", "orchestrator", { thinking: "medium" });
  assert.equal(isProfilesDocDirty(baseline, updated), true);
  const roundTripped = JSON.parse(serializeProfilesDocument(updated));
  assert.deepEqual(roundTripped.customTopKey, { keep: "exact" });
  assert.equal(roundTripped.profiles["Gemini-Plata"].orchestrator.customRoleFlag, 42);
  assert.equal(roundTripped.profiles["Gemini-Plata"].orchestrator.thinking, "medium");
  assert.deepEqual(roundTripped.workflow["Gemini-Plata"], { orchestratorMode: "organic", controlledEngineering: true });

  // Duplicate, apply to all subagents, set default, delete
  const dupName = suggestDuplicateName(updated, "Gemini-Plata");
  assert.equal(dupName, "Gemini-Plata-copia");
  const dupRes = duplicateProfileInDoc(updated, "Gemini-Plata", dupName);
  assert.equal(dupRes.ok, true);
  const allSub = applyRouteToAllSubagentsInDoc(dupRes.doc, dupName, { model: "agy-cli/gemini-4-carbon", thinking: "low" });
  const rows = buildProfileRoleRows(allSub, dupName);
  assert.equal(rows[0].role, "orchestrator");
  assert.equal(rows[0].model, "agy-cli/gemini-4-neon");
  assert.equal(rows.find((r) => r.role === "gentle-ai-worker").model, "agy-cli/gemini-4-carbon");
  assert.equal(rows.find((r) => r.role === "gentle-ai-worker").thinking, "low");

  const withDefault = setDefaultProfileInDoc(allSub, dupName);
  assert.equal(withDefault.active, dupName);

  const created = createProfileInDoc(withDefault, "Nuevo-Perfil", "openai/gpt-6-astra");
  assert.equal(created.ok, true);
  assert.equal(created.doc.profiles["Nuevo-Perfil"].orchestrator.model, "openai/gpt-6-astra");

  const deleted = deleteProfileInDoc(created.doc, dupName);
  assert.equal(deleted.ok, true);
  assert.equal(Boolean(deleted.doc.profiles[dupName]), false);
  assert.notEqual(deleted.doc.active, dupName);
});

test("model switching and profile apply/clear actions build valid payloads, reject traversal, and ship required SVG icons", async () => {
  const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
  assert.equal(fs.existsSync(path.join(repoRoot, "mods/thiscloud-gentle-panel/icons/star.svg")), true);
  assert.equal(fs.existsSync(path.join(repoRoot, "mods/thiscloud-gentle-panel/icons/layers.svg")), true);

  assert.equal(
    buildThiscloudModelsCatalogPath("/mock/agent", "sess-1"),
    "/mock/agent/desktop/thiscloud-models/sess-1.json",
  );
  assert.equal(buildThiscloudSetModelAction("sess-1", "../evil", "m"), null);
  assert.equal(buildThiscloudSetModelAction("sess-1", "agy-cli", "m\n1"), null);
  assert.equal(buildApplyProfileAction("sess-1", ""), null);

  const setModelAct = buildThiscloudSetModelAction("sess-1", "agy-cli", "gemini-4-carbon");
  assert.equal(setModelAct.schema, THISCLOUD_SET_MODEL_SCHEMA);
  assert.equal(setModelAct.provider, "agy-cli");
  assert.equal(setModelAct.modelId, "gemini-4-carbon");

  const applyProfAct = buildApplyProfileAction("sess-1", "Gemini-Plata", "tok_123");
  assert.equal(applyProfAct.schema, DESKTOP_ACTION_SCHEMA);
  assert.equal(applyProfAct.kind, "apply_profile");
  assert.deepEqual(applyProfAct.args, { name: "Gemini-Plata", confirmation: "tok_123" });

  const clearAct = buildThiscloudClearProfileAction("sess-1");
  assert.equal(clearAct.schema, THISCLOUD_CLEAR_PROFILE_SCHEMA);

  const snap = { identity: { sessionId: "sess-1", agentDir: "/mock/agent" } };
  const writes = [];
  const w = async (target, content) => writes.push({ target, content });
  const r1 = await dispatchThiscloudSetModel(snap, "agy-cli", "gemini-4-carbon", w);
  const r2 = await dispatchApplyProfile(snap, "Gemini-Plata", w);
  const r3 = await dispatchThiscloudClearProfile(snap, w);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r3.ok, true);
  assert.match(r1.path, /thiscloud-inbox\/sess-1\//);
  assert.match(r2.path, /desktop\/inbox\/sess-1\//);
  assert.match(r3.path, /thiscloud-inbox\/sess-1\//);
  assert.equal(JSON.parse(writes[1].content).kind, "apply_profile");
});

test("renameProfileInDoc preserves key order, workflow metadata, and default active pointer while rejecting conflicts", () => {
  const parsed = parseProfilesDocument(
    JSON.stringify({
      kind: "gentle-pi.agent_model_profiles",
      version: 1,
      profiles: {
        "OpenAI-Plata": { orchestrator: { model: "openai/gpt-6-astra", thinking: "high" } },
        "Gemini-Plata": { orchestrator: { model: "agy-cli/gemini-4-neon", thinking: "high", customTag: "keep" } },
        "Claude-Plata": { orchestrator: { model: "claude-bridge/claude-opus-5-5", thinking: "high" } },
      },
      active: "Gemini-Plata",
      workflow: {
        "Gemini-Plata": { orchestratorMode: "organic", controlledEngineering: true },
      },
    }),
  );
  assert.equal(parsed.ok, true);

  // Reject duplicate or unsafe names
  assert.equal(renameProfileInDoc(parsed.doc, "Gemini-Plata", "OpenAI-Plata").ok, false);
  assert.equal(renameProfileInDoc(parsed.doc, "Gemini-Plata", "__proto__").ok, false);
  assert.equal(renameProfileInDoc(parsed.doc, "Gemini-Plata", "bad/name").ok, false);

  // Rename preserves position, active pointer, workflow entry, and custom role keys
  const renamed = renameProfileInDoc(parsed.doc, "Gemini-Plata", "Gemini-Pro");
  assert.equal(renamed.ok, true);
  assert.equal(renamed.unchanged, false);
  assert.deepEqual(listProfileNames(renamed.doc), ["OpenAI-Plata", "Gemini-Pro", "Claude-Plata"]);
  assert.equal(renamed.doc.active, "Gemini-Pro");
  assert.equal(renamed.doc.profiles["Gemini-Pro"].orchestrator.customTag, "keep");
  assert.deepEqual(renamed.doc.workflow["Gemini-Pro"], { orchestratorMode: "organic", controlledEngineering: true });
  assert.equal(Boolean(renamed.doc.workflow["Gemini-Plata"]), false);

  // Unchanged name succeeds as no-op
  const same = renameProfileInDoc(renamed.doc, "Gemini-Pro", "Gemini-Pro");
  assert.equal(same.ok, true);
  assert.equal(same.unchanged, true);
});

test("providers-modal-model groups signed-in, subscriptions, and API keys cleanly and reload-credentials IPC validates payloads", async () => {
  const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
  assert.equal(fs.existsSync(path.join(repoRoot, "mods/thiscloud-gentle-panel/icons/key.svg")), true);
  assert.equal(fs.existsSync(path.join(repoRoot, "mods/thiscloud-gentle-panel/icons/log-in.svg")), true);
  assert.equal(fs.existsSync(path.join(repoRoot, "mods/thiscloud-gentle-panel/icons/log-out.svg")), true);
  assert.equal(fs.existsSync(path.join(repoRoot, "mods/thiscloud-gentle-panel/features/providers/providers-helper.mjs")), true);

  assert.equal(providerInitial("Anthropic"), "A");
  assert.equal(providerInitial("xAI"), "X");

  const sample = [
    { id: "anthropic", name: "Anthropic", configured: true, source: "stored", oauth: { label: "Anthropic (Claude Pro/Max)", subscription: true }, apiKey: { interactive: true } },
    { id: "openai", name: "OpenAI", configured: true, source: "environment", oauth: { label: "Sign in with ChatGPT", subscription: true }, apiKey: { interactive: true } },
    { id: "openrouter", name: "OpenRouter", configured: false, source: null, oauth: { label: "Sign in with OpenRouter", subscription: false }, apiKey: { interactive: true } },
    { id: "github-copilot", name: "GitHub Copilot", configured: false, source: null, oauth: { label: "GitHub Copilot", subscription: true }, apiKey: { interactive: true } },
    { id: "mistral", name: "Mistral", configured: false, source: null, oauth: null, apiKey: { interactive: false } },
  ];

  const { groups, totalMatching } = buildProviderGroups(sample, "");
  assert.equal(totalMatching, 5);
  assert.deepEqual(groups.map((g) => g.title), ["CON SESIÓN INICIADA", "SUSCRIPCIONES", "CLAVES DE API"]);
  assert.equal(groups[0].items[0].canLogout, true);
  assert.equal(groups[0].items[0].statusLabel, "con sesión");
  assert.equal(groups[0].items[1].canLogout, false);
  assert.equal(groups[0].items[1].statusLabel, "entorno");
  // Subscription=true sorted before subscription=false
  assert.equal(groups[1].items[0].id, "github-copilot");
  assert.equal(groups[1].items[1].id, "openrouter");

  const filtered = buildProviderGroups(sample, "copilot");
  assert.equal(filtered.totalMatching, 1);
  assert.equal(filtered.groups[0].items[0].id, "github-copilot");

  const parsedOut = parseProvidersListOutput('noise\n{"ok":true,"providers":[{"id":"anthropic"}]}\n');
  assert.equal(parsedOut.ok, true);
  assert.equal(parsedOut.providers.length, 1);

  const relAct = buildThiscloudReloadCredentialsAction("sess-1");
  assert.equal(relAct.schema, THISCLOUD_RELOAD_CREDENTIALS_SCHEMA);
  const writes = [];
  const res = await dispatchThiscloudReloadCredentials(
    { identity: { sessionId: "sess-1", agentDir: "/mock/agent" } },
    async (target, content) => writes.push({ target, content }),
  );
  assert.equal(res.ok, true);
  assert.match(res.path, /thiscloud-inbox\/sess-1\//);
  assert.equal(JSON.parse(writes[0].content).schema, THISCLOUD_RELOAD_CREDENTIALS_SCHEMA);
});

test("providers-helper security guards reject traversal/invalid args, unlink stray response.json fail-closed, and sweep stale runs", () => {
  assert.equal(validateLoginFlowArgs("/mock/agent", "../escape", "openai", "oauth").ok, false);
  assert.equal(validateLoginFlowArgs("/mock/agent", "prov_abc123", "../evil", "oauth").ok, false);
  assert.equal(validateLoginFlowArgs("/mock/agent", "prov_abc123", "openai", "shell").ok, false);
  const okArgs = validateLoginFlowArgs("/mock/agent", "prov_abc123", "openai", "api_key");
  assert.equal(okArgs.ok, true);
  assert.match(okArgs.runDir, /\/desktop\/thiscloud-providers\/prov_abc123$/);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-prov-sec-"));
  try {
    // 1. Fail-closed unlink even when activePrompt is null (stray late secret must not linger)
    const strayResp = path.join(tmp, "response.json");
    fs.writeFileSync(strayResp, JSON.stringify({ id: 1, value: "sk-secret-never-linger" }), { mode: 0o600 });
    const strayOutcome = consumeResponseFileOnce(strayResp, null);
    assert.equal(strayOutcome.consumed, true);
    assert.equal(strayOutcome.matched, false);
    assert.equal(fs.existsSync(strayResp), false);

    // 2. Active prompt consumes value and unlinks file immediately
    fs.writeFileSync(strayResp, JSON.stringify({ id: 7, value: "code-xyz" }), { mode: 0o600 });
    const matched = consumeResponseFileOnce(strayResp, { id: 7 });
    assert.equal(matched.consumed, true);
    assert.equal(matched.matched, true);
    assert.equal(matched.value, "code-xyz");
    assert.equal(fs.existsSync(strayResp), false);

    // 3. Stale/finished run sweep removes stray response.json and finished run dirs while keeping active run
    const agentDir = path.join(tmp, "agent");
    const finishedDir = path.join(agentDir, "desktop", "thiscloud-providers", "prov_done");
    const activeDir = path.join(agentDir, "desktop", "thiscloud-providers", "prov_active");
    fs.mkdirSync(finishedDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(activeDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(finishedDir, "state.json"), JSON.stringify({ finished: true }), { mode: 0o600 });
    fs.writeFileSync(path.join(finishedDir, "response.json"), JSON.stringify({ id: 1, value: "leak" }), { mode: 0o600 });
    fs.writeFileSync(path.join(activeDir, "state.json"), JSON.stringify({ finished: false }), { mode: 0o600 });

    const swept = sweepStaleProviderRuns(agentDir, "prov_active");
    assert.equal(swept, 1);
    assert.equal(fs.existsSync(finishedDir), false);
    assert.equal(fs.existsSync(activeDir), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("S1: comandos slash fusionan catalogo sin tope + builtins, filtran internos y enrutan nativo/prompt/editor", async () => {
  const parsedCatalog = parseCommandsCatalogSnapshot(
    JSON.stringify({
      schema: COMMANDS_CATALOG_SCHEMA,
      sessionId: "s-1",
      pid: 1234,
      commands: [
        { name: "engram", description: "Memoria persistente", source: "extension" },
        { name: "skill:custom-review", description: "Custom skill", source: "skill" },
        { name: "gentle:desktop", description: "hidden", source: "extension" },
        { name: "gentle-ui:event", description: "hidden", source: "extension" },
      ],
    }),
  );
  assert.equal(parsedCatalog.commands.length, 4);

  const merged = extractSnapshotCommands({
    thiscloudCommands: parsedCatalog.commands,
    commands: { items: [{ name: "mcp", description: "MCP servers", source: "extension" }] },
  });
  const names = new Set(merged.map((c) => c.name));
  assert.equal(names.has("engram"), true);
  assert.equal(names.has("skill:custom-review"), true);
  assert.equal(names.has("mcp"), true);
  assert.equal(names.has("compact"), true);
  assert.equal(names.has("reload"), true);
  assert.equal(names.has("gentle:desktop"), false);
  assert.equal(names.has("gentle-ui:event"), false);

  // Scrollable list returns more than 8 matches by default
  const triggerAll = detectAutocompleteTrigger("/");
  const suggestions = buildAutocompleteSuggestions(triggerAll, { commands: merged });
  assert.ok(suggestions.length > 12, `expected > 12 slash suggestions, got ${suggestions.length}`);

  // Route classification
  assert.deepEqual(classifySlashCommandRoute("/model", merged), {
    route: "native_screen",
    screen: "model_picker",
    command: "model",
    args: "",
  });
  assert.equal(classifySlashCommandRoute("/model sonnet", merged).route, "editor_command");
  assert.equal(classifySlashCommandRoute("/thinking", merged).screen, "effort");
  assert.equal(classifySlashCommandRoute("/resume", merged).screen, "sessions");
  assert.equal(classifySlashCommandRoute("/gentle:usage", merged).screen, "usage");
  assert.equal(classifySlashCommandRoute("/gentle:mode plan", merged).screen, "permission_mode");
  assert.equal(classifySlashCommandRoute("/gentle:mode plan", merged).mode, "plan");
  assert.equal(classifySlashCommandRoute("/skill:custom-review foo", merged).route, "prompt_template");
  assert.equal(classifySlashCommandRoute("/engram", merged).route, "editor_command");
  assert.equal(classifySlashCommandRoute("/compact keep auth", merged).route, "editor_command");
  assert.equal(classifySlashCommandRoute("!git status", merged).route, "editor_command");

  // Enter behavior: exact match or instant native screen executes immediately; partial completes
  const compactItem = suggestions.find((s) => s.label === "/compact");
  const modelItem = suggestions.find((s) => s.label === "/model");
  assert.equal(shouldSubmitSlashOnEnter("/compact", compactItem), true);
  assert.equal(shouldSubmitSlashOnEnter("/com", compactItem), false);
  assert.equal(shouldSubmitSlashOnEnter("/mod", modelItem), true);

  // Action builder & dispatcher
  const fixtureAgentDir = "/var/lib/thiscloud-test/agent";
  const action = buildSubmitCommandAction("s-1", "/reload", "2026-12-14T00:00:00Z", "act_test1");
  assert.equal(action.schema, THISCLOUD_SUBMIT_COMMAND_SCHEMA);
  assert.equal(action.text, "/reload");
  assert.equal(
    buildThiscloudCommandsCatalogPath(fixtureAgentDir, "s-1"),
    `${fixtureAgentDir}/desktop/thiscloud-commands/s-1.json`,
  );

  const writes = [];
  const res = await dispatchSubmitCommand(
    { identity: { sessionId: "s-1", agentDir: fixtureAgentDir } },
    "/engram",
    async (p, body) => writes.push({ p, body }),
  );
  assert.equal(res.ok, true);
  assert.equal(writes.length, 1);
  assert.equal(JSON.parse(writes[0].body).schema, THISCLOUD_SUBMIT_COMMAND_SCHEMA);
  assert.equal(JSON.parse(writes[0].body).text, "/engram");
});

test("S2: prompt-history-model navega con flecha arriba/abajo, preserva borrador, siembra desde .jsonl y respeta multilinea", () => {
  const hist = createPromptHistory();
  assert.equal(isBrowsingPromptHistory(hist), false);
  assert.deepEqual(recallOlderPrompt(hist, "borrador"), { handled: false, text: null });

  const jsonl = [
    JSON.stringify({ type: "message", message: { role: "user", content: "primer prompt" } }),
    JSON.stringify({ type: "message", message: { role: "assistant", content: "respuesta" } }),
    JSON.stringify({
      type: "message",
      message: {
        role: "user",
        content: [
          {
            type: "text",
            text: "> Adjuntos referenciados por ID (las imágenes adjuntas siguen exactamente este orden):\n- [Imagen 1] clip.png\n\nrevisa esta captura",
          },
          { type: "image", data: "abc", mimeType: "image/png" },
        ],
      },
    }),
    JSON.stringify({ type: "message", message: { role: "user", content: "   " } }),
    JSON.stringify({ type: "message", message: { role: "user", content: "revisa esta captura" } }),
  ].join("\n");

  const seeded = extractUserPromptsFromSessionJsonl(jsonl);
  assert.deepEqual(seeded, ["primer prompt", "revisa esta captura"]);

  seedPromptHistoryOnce(hist, seeded);
  assert.deepEqual(hist.entries, ["primer prompt", "revisa esta captura"]);
  // Second seed is a no-op
  seedPromptHistoryOnce(hist, ["otro"]);
  assert.deepEqual(hist.entries, ["primer prompt", "revisa esta captura"]);

  // Record dedupes consecutive & trims
  recordPrompt(hist, "revisa esta captura");
  assert.equal(hist.entries.length, 2);
  recordPrompt(hist, "  /compact  ");
  assert.equal(hist.entries.length, 3);
  assert.equal(hist.entries[2], "/compact");

  // Up walks older and saves draft; Down walks newer and restores draft
  assert.deepEqual(recallOlderPrompt(hist, "mi borrador actual"), { handled: true, text: "/compact" });
  assert.equal(isBrowsingPromptHistory(hist), true);
  assert.deepEqual(recallOlderPrompt(hist, "/compact"), { handled: true, text: "revisa esta captura" });
  assert.deepEqual(recallOlderPrompt(hist, "revisa esta captura"), { handled: true, text: "primer prompt" });
  // Already at oldest -> consumes key, stays put
  assert.deepEqual(recallOlderPrompt(hist, "primer prompt"), { handled: true, text: null });

  assert.deepEqual(recallNewerPrompt(hist), { handled: true, text: "revisa esta captura" });
  assert.deepEqual(recallNewerPrompt(hist), { handled: true, text: "/compact" });
  assert.deepEqual(recallNewerPrompt(hist), { handled: true, text: "mi borrador actual" });
  assert.equal(isBrowsingPromptHistory(hist), false);
  assert.deepEqual(recallNewerPrompt(hist), { handled: false, text: null });

  // Cap at PROMPT_HISTORY_LIMIT (200)
  const capped = createPromptHistory();
  for (let i = 0; i < PROMPT_HISTORY_LIMIT + 15; i += 1) {
    recordPrompt(capped, `msg-${i}`);
  }
  assert.equal(capped.entries.length, PROMPT_HISTORY_LIMIT);
  assert.equal(capped.entries[0], "msg-15");

  leavePromptHistory(hist);
  assert.equal(isBrowsingPromptHistory(hist), false);

  // Multiline & autocomplete guards
  const multi = "linea 1\nlinea 2";
  // Was on line 2 -> Textarea moved caret to line 1 -> MUST NOT trigger history
  assert.equal(
    shouldTriggerHistoryNavigation({
      direction: "up",
      value: multi,
      prevRange: { start: 12, end: 12 },
      currRange: { start: 4, end: 4 },
      browsing: false,
      acOpen: false,
      acMode: null,
      hasAttachments: false,
      modifiers: {},
    }),
    false,
  );
  // Was already on line 1 -> triggers history
  assert.equal(
    shouldTriggerHistoryNavigation({
      direction: "up",
      value: multi,
      prevRange: { start: 4, end: 4 },
      currRange: { start: 0, end: 0 },
      browsing: false,
      acOpen: false,
      acMode: null,
      hasAttachments: false,
      modifiers: {},
    }),
    true,
  );
  // Blocked when attachments exist
  assert.equal(
    shouldTriggerHistoryNavigation({
      direction: "up",
      value: "",
      prevRange: { start: 0, end: 0 },
      currRange: { start: 0, end: 0 },
      browsing: false,
      acOpen: false,
      acMode: null,
      hasAttachments: true,
      modifiers: {},
    }),
    false,
  );
  // Slash menu owns arrows when NOT browsing; history wins when already browsing
  assert.equal(
    shouldTriggerHistoryNavigation({
      direction: "up",
      value: "/com",
      prevRange: { start: 4, end: 4 },
      currRange: { start: 4, end: 4 },
      browsing: false,
      acOpen: true,
      acMode: "command",
      hasAttachments: false,
      modifiers: {},
    }),
    false,
  );
  assert.equal(
    shouldTriggerHistoryNavigation({
      direction: "up",
      value: "/compact",
      prevRange: { start: 8, end: 8 },
      currRange: { start: 8, end: 8 },
      browsing: true,
      acOpen: true,
      acMode: "command",
      hasAttachments: false,
      modifiers: {},
    }),
    true,
  );
  // @ file menu always wins even if browsing
  assert.equal(
    shouldTriggerHistoryNavigation({
      direction: "up",
      value: "hola @foo",
      prevRange: { start: 9, end: 9 },
      currRange: { start: 9, end: 9 },
      browsing: true,
      acOpen: true,
      acMode: "file",
      hasAttachments: false,
      modifiers: {},
    }),
    false,
  );
});

test("S3: Contexto popover usa umbrales GPUI 70/90, consejo dinamico y altura compacta vs expandida scrolleable", () => {
  assert.equal(CONTEXT_POPOVER_DIMENSIONS.width, 360);
  assert.ok(CONTEXT_POPOVER_DIMENSIONS.collapsedHeight < 330);
  assert.ok(CONTEXT_POPOVER_DIMENSIONS.expandedHeight >= 500);

  assert.equal(resolveContextPopoverHeight(false, 1080), CONTEXT_POPOVER_DIMENSIONS.collapsedHeight);
  assert.equal(resolveContextPopoverHeight(true, 1080), CONTEXT_POPOVER_DIMENSIONS.expandedHeight);
  assert.ok(resolveContextPopoverHeight(true, 700) <= Math.round(700 * 0.6));

  const mOk = buildComposerModel({ context: { percent: 68, tokens: 680_000, window: 1_000_000 } });
  assert.equal(mOk.context.tone, "ok");
  assert.match(mOk.context.advice, /Compactar resume la conversación/);

  const mWarn = buildComposerModel({ context: { percent: 72, tokens: 720_000, window: 1_000_000 } });
  assert.equal(mWarn.context.tone, "warning");
  assert.match(mWarn.context.advice, /se está llenando/i);

  const mDanger = buildComposerModel({ context: { percent: 91, tokens: 910_000, window: 1_000_000 } });
  assert.equal(mDanger.context.tone, "danger");
  assert.match(mDanger.context.advice, /casi llena/i);
});

test("S4: popover $ Uso muestra ultimo turno (Entrada, Salida, Lectura de cache) + Costo de la sesion estilo GPUI", () => {
  assert.equal(USAGE_POPOVER_WIDTH, 360);

  const jsonl = [
    JSON.stringify({
      type: "message",
      message: {
        role: "assistant",
        content: "primera",
        usage: { input: 100, output: 200, cacheRead: 300, cacheWrite: 50 },
      },
    }),
    JSON.stringify({
      type: "message",
      message: {
        role: "assistant",
        content: "segunda",
        usage: { input: 4300, output: 7600, cacheRead: 114700, cacheWrite: 900 },
      },
    }),
  ].join("\n");

  const lastUsage = parseLastAssistantUsage(jsonl);
  assert.deepEqual(lastUsage, { input: 4300, output: 7600, cacheRead: 114700, cacheWrite: 900 });
  assert.equal(parseLastAssistantUsage(""), null);

  const snap = {
    cost: { total: 1.09 },
    stats: { input: 10_000, output: 20_000, cacheRead: 300_000, cost: 1.09 },
  };
  const model = buildUsagePopoverModel(snap, { lastUsage });
  assert.equal(model.title, "Uso");
  assert.deepEqual(model.rows, [
    { id: "input", label: "Entrada", value: "4.3k" },
    { id: "output", label: "Salida", value: "7.6k" },
    { id: "cacheRead", label: "Lectura de caché", value: "114.7k" },
    { id: "cost", label: "Costo de la sesión", value: "$1.09" },
  ]);
  assert.ok(computeUsagePopoverHeight(model.rows.length) <= 200);

  // Fallback to snapshot.stats when lastUsage is not yet loaded
  const fallbackModel = buildUsagePopoverModel(snap, { lastUsage: null });
  assert.equal(fallbackModel.rows.length, 4);
  assert.equal(fallbackModel.rows[0].value, "10k");

  // Brand-new empty session still shows Costo de la sesion ($0.00)
  const emptyModel = buildUsagePopoverModel({ cost: { total: 0 }, stats: {} }, { lastUsage: null });
  assert.deepEqual(emptyModel.rows, [{ id: "cost", label: "Costo de la sesión", value: "$0.00" }]);
});

test("S2 regression: stripSyntheticPromptHeaders strips real buildPromptWithAttachments output (image/audio) and unclosed <hc>/reload, and main.js exits history browsing on manual edit", () => {
  const imgPayload = buildPromptWithAttachments("Revisá el header", [
    { kind: "image", sourcePath: "/var/lib/thiscloud-test/screen.png", name: "screen.png" },
  ]);
  assert.equal(stripSyntheticPromptHeaders(imgPayload.text), "Revisá el header");

  const audioPayload = buildPromptWithAttachments("Transcribí esto", [
    { kind: "audio", sourcePath: "/var/lib/thiscloud-test/voice.mp3", name: "voice.mp3" },
  ]);
  assert.equal(stripSyntheticPromptHeaders(audioPayload.text), "Transcribí esto");

  assert.equal(stripSyntheticPromptHeaders("<hc>/reload"), "");
  assert.equal(stripSyntheticPromptHeaders('<hc from="t1">/compact</hc>'), "");

  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(mainSrc, /\bleavePromptHistory\(/);
  assert.doesNotMatch(mainSrc, /\bcomposerSuppressAcOnce\b/);
});

test("TMH-19 T1 (S1): moveCaretByLine, caretUntouchedInHistory, parseSessionPromptHistoryPayload, GPUI action interception and >1MiB tail seeding", () => {
  // Logical multiline vertical caret movement preserves column and clamps to shorter lines
  const text = "hola mundo\nab\n1234567890";
  // Line 3 col 7 (offset 14 + 7 = 21) -> Up goes to line 2 end (offset 11 + 2 = 13)
  assert.deepEqual(moveCaretByLine(text, { start: 21, end: 21 }, "up"), {
    moved: true,
    range: { start: 13, end: 13 },
  });
  // Line 2 col 2 (offset 13) -> Up goes to line 1 col 2 (offset 2)
  assert.deepEqual(moveCaretByLine(text, { start: 13, end: 13 }, "up"), {
    moved: true,
    range: { start: 2, end: 2 },
  });
  // Already on line 1 -> Up reports moved: false
  assert.deepEqual(moveCaretByLine(text, { start: 2, end: 2 }, "up"), {
    moved: false,
    range: { start: 2, end: 2 },
  });
  // Line 1 col 5 (offset 5) -> Down goes to line 2 end (offset 13)
  assert.deepEqual(moveCaretByLine(text, { start: 5, end: 5 }, "down"), {
    moved: true,
    range: { start: 13, end: 13 },
  });
  // Already on last line -> Down reports moved: false
  assert.deepEqual(moveCaretByLine(text, { start: 16, end: 16 }, "down"), {
    moved: false,
    range: { start: 16, end: 16 },
  });

  // While browsing a recalled multiline prompt with untouched caret at end, Up/Down step history directly
  assert.equal(
    shouldTriggerHistoryNavigation({
      direction: "up",
      value: "linea 1\nlinea 2\nlinea 3",
      prevRange: { start: 23, end: 23 },
      currRange: { start: 23, end: 23 },
      browsing: true,
      caretUntouchedInHistory: true,
      acOpen: false,
      acMode: null,
      hasAttachments: false,
      modifiers: {},
    }),
    true,
  );

  // Parsing exported thiscloud-history payload
  const parsed = parseSessionPromptHistoryPayload(
    JSON.stringify({
      schema: THISCLOUD_PROMPT_HISTORY_SCHEMA,
      sessionId: "sess-1",
      prompts: [
        "  primer prompt  ",
        "<hc>/reload",
        "primer prompt",
        "segundo prompt",
      ],
    }),
  );
  assert.deepEqual(parsed, ["primer prompt", "segundo prompt"]);
  assert.deepEqual(parseSessionPromptHistoryPayload("{bad json"), []);

  // Source wiring: GPUI bind_keys + key_context + on_action + tail -c fallback for >1MiB sessions
  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js", import.meta.url),
    "utf8",
  );
  assert.equal(
    buildThiscloudPromptHistoryPath("/var/lib/thiscloud-test/agent", "sess-42"),
    "/var/lib/thiscloud-test/agent/desktop/thiscloud-history/sess-42.json",
  );
  assert.match(mainSrc, /bind_keys\(/);
  assert.match(mainSrc, /ThiscloudComposerInput > Input/);
  assert.doesNotMatch(mainSrc, /ThiscloudComposerInput && Input/);
  assert.match(mainSrc, /ThiscloudComposerAcOpen > Input/);
  assert.match(mainSrc, /ThiscloudComposerEscActive > Input/);
  assert.match(mainSrc, /thiscloud_composer_up/);
  assert.match(mainSrc, /thiscloud_composer_down/);
  assert.match(mainSrc, /buildThiscloudPromptHistoryPath\(/);
  assert.match(mainSrc, /(?:host\.writeTextFileCompat|writeTextFile)\(historyPath,\s*payload,\s*existingRaw\)/);
  assert.match(mainSrc, /buildNodeTailBytesCommand\(sessionFile,\s*786432\)/);
  assert.match(viewSrc, /\.key_context\(composerKeyContext\)/);
  assert.match(viewSrc, /"ThiscloudComposerAcOpen"/);
  assert.match(viewSrc, /"ThiscloudComposerEscActive"/);
  assert.match(viewSrc, /\.on_action\("thiscloud_composer_up"/);
  assert.match(viewSrc, /\.on_action\("thiscloud_composer_down"/);
});

test("TMH-19 T2 (S2): composer has comfortable height (>=176px), bounded multiline Textarea (no unbounded auto-grow), and overflow_hidden containment", () => {
  const layoutDoc = JSON.parse(
    fs.readFileSync(new URL("../../../presets/layouts/thiscloud-herdr.json", import.meta.url), "utf8"),
  );
  const findNode = (node, id) => {
    if (!node || typeof node !== "object") return null;
    if (node.id === id) return node;
    const kids = Array.isArray(node.children) ? node.children : [];
    for (const k of kids) {
      const hit = findNode(k, id);
      if (hit) return hit;
    }
    return null;
  };
  const composerNode = findNode(layoutDoc.root ?? layoutDoc, "composer");
  assert.ok(composerNode, "composer node must exist in layouts/thiscloud-herdr.json");
  assert.ok(
    typeof composerNode.size?.px === "number" && composerNode.size.px >= 176,
    `expected composer dock height >= 176px, got ${composerNode.size?.px}`,
  );

  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(mainSrc, /TextareaState\.new\(\{\s*placeholder:\s*"[^"]+",\s*rows:\s*(?:4|initialLayoutGeom\.effectiveRows)\s*\}\)/);
  assert.doesNotMatch(mainSrc, /composerInput\.set_auto_grow\(/);
  assert.match(mainSrc, /composerInput\.set_soft_wrap\(true\)/);

  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js", import.meta.url),
    "utf8",
  );
  // Card, Textarea wrapper, and Textarea itself must clip/bound height so text never overflows onto bottom controls
  assert.match(viewSrc, /id\("thiscloud-composer-card"\)[\s\S]*?\.overflow_hidden\(\)/);
  assert.match(
    viewSrc,
    /\.flex_1\(\)\s*\.w_full\(\)\s*\.min_w\(0\)\s*\.min_h\(0\)\s*\.overflow_hidden\(\)\s*\.key_context\(composerKeyContext\)/,
  );
  assert.match(
    viewSrc,
    /Textarea\.new\(textareaState\)[\s\S]*?\.h_full\(\)[\s\S]*?\.overflow_hidden\(\)/,
  );
});

test("TMH-19 T3 (S3, S4): cursor moves to end on voice dictation/focus return and attachment removal preserves composer text", () => {
  assert.equal(
    shouldRestoreClearedComposerText({
      nextText: "",
      preservedText: "revisá esta imagen",
      elapsedMs: 40,
    }),
    true,
  );
  assert.equal(
    shouldRestoreClearedComposerText({
      nextText: "otra cosa",
      preservedText: "revisá esta imagen",
      elapsedMs: 40,
    }),
    false,
  );
  assert.equal(
    shouldRestoreClearedComposerText({
      nextText: "",
      preservedText: "revisá esta imagen",
      elapsedMs: 500,
    }),
    false,
  );
  assert.equal(
    shouldRestoreClearedComposerText({
      nextText: "",
      preservedText: "",
      elapsedMs: 10,
    }),
    false,
  );

  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js", import.meta.url),
    "utf8",
  );
  assert.match(mainSrc, /\bmoveComposerCursorToEnd\(\)/);
  assert.match(mainSrc, /\bfocusComposerInputAtEnd\(/);
  // Focus event moves cursor to end when returning focus
  assert.match(mainSrc, /composerInput\.on\("focus",[\s\S]*?moveComposerCursorToEnd\(\)/);
  // Voice dictation start and completion both place cursor at end
  assert.match(mainSrc, /mergeVoiceTranscript\((?:existing|baseTextSnapshot),\s*parsed\.text\);[\s\S]*?focusComposerInputAtEnd\(/);
  // Attachment removal snapshots/preserves text and refocuses at end
  assert.match(
    mainSrc,
    /handleComposerRemoveAttachment\(uid,\s*cx\)\s*\{[\s\S]*?preservedText[\s\S]*?removeComposerAttachment[\s\S]*?focusComposerInputAtEnd\(/,
  );
  // removeBtn stops click propagation cleanly
  assert.match(
    viewSrc,
    /composer-att-remove-\$\{item\.uid\}[\s\S]*?\.on_click\(\(_e,\s*cx\)\s*=>\s*\{\s*cx\.stop_propagation\(\);\s*onRemoveAttachment\?\.\(item\.uid,\s*cx\);\s*\}\)/,
  );
});

test("TMH-19 T4 (S5): exclusive Herdr voice dictation lifecycle (F8/Enter stop -> show in input -> 2nd Enter submit) and global nextCommand() wiring", () => {
  // Recording/starting -> Enter stops recording instead of submitting
  assert.equal(shouldConsumeEnterForVoice({ voiceState: "starting", stopping: false, justCompletedAt: 0, now: 1000 }), "stop");
  assert.equal(shouldConsumeEnterForVoice({ voiceState: "recording", stopping: false, justCompletedAt: 0, now: 1000 }), "stop");
  // Already stopping/transcribing -> Enter is swallowed (never submits, never cancels)
  assert.equal(shouldConsumeEnterForVoice({ voiceState: "recording", stopping: true, justCompletedAt: 0, now: 1000 }), "swallow");
  assert.equal(shouldConsumeEnterForVoice({ voiceState: "stopping", stopping: true, justCompletedAt: 0, now: 1000 }), "swallow");
  assert.equal(shouldConsumeEnterForVoice({ voiceState: "transcribing", stopping: true, justCompletedAt: 0, now: 1000 }), "swallow");
  // Right after transcript lands (<350ms) -> swallow stray closing Enter so text stays visible in input
  assert.equal(shouldConsumeEnterForVoice({ voiceState: "idle", stopping: false, justCompletedAt: 900, now: 1050 }), "swallow");
  // After cooldown -> second Enter submits normally
  assert.equal(shouldConsumeEnterForVoice({ voiceState: "idle", stopping: false, justCompletedAt: 500, now: 1050 }), "pass");
  assert.equal(shouldConsumeEnterForVoice({ voiceState: "idle", stopping: false, justCompletedAt: 0, now: 1050 }), "pass");

  // Debounce prevents F8 double-toggle when both keys.json nextCommand and local keydown fire
  assert.equal(shouldIgnoreDuplicateVoiceToggle({ lastToggleAt: 1000, now: 1120 }), true);
  assert.equal(shouldIgnoreDuplicateVoiceToggle({ lastToggleAt: 1000, now: 1300 }), false);

  // Voice bridge status preview filter ignores transient engine switch notices
  assert.equal(isStatusVoicePreview("Cambiando a Whisper…"), true);
  assert.equal(isStatusVoicePreview("Cargando modelo…"), true);
  assert.equal(isStatusVoicePreview("hola mundo desde voz"), false);

  // Global nextCommand() loop wired ONLY inside composerMode with voice-toggle/voice-cancel
  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(mainSrc, /\bnextCommand\b/);
  assert.match(mainSrc, /cmd === "voice-toggle"/);
  assert.match(mainSrc, /shouldConsumeEnterForVoice\(/);
  assert.match(mainSrc, /shouldIgnoreDuplicateVoiceToggle\(/);
  assert.match(mainSrc, /justCompletedAt = Date\.now\(\)/);
});

test("TMH-20 (S6): waitForActionResult uses cx.timer.after (never Herdr-forbidden setTimeout) and handleComposerSubmit falls back safely on synthetic question_open", async () => {
  // Simulate Herdr QuickJS where setTimeout throws synchronously
  const realSetTimeout = globalThis.setTimeout;
  let timerCalls = 0;
  const fakeCx = {
    timer: {
      after(_ms, cb) {
        timerCalls += 1;
        queueMicrotask(cb);
      },
    },
  };
  let attempts = 0;
  try {
    globalThis.setTimeout = () => {
      throw new Error("`setTimeout` is not available in the shell: use cx.timer.after(ms, callback)");
    };
    const receipt = await waitForActionResult(
      "/var/lib/thiscloud-test/outbox/act_1.json",
      async () => {
        attempts += 1;
        if (attempts < 3) return null;
        return JSON.stringify({ ok: true, result: { queued: false } });
      },
      { timeoutMs: 500, intervalMs: 20, cx: fakeCx },
    );
    assert.equal(receipt.ok, true);
    assert.equal(attempts, 3);
    assert.ok(timerCalls >= 2, `expected cx.timer.after to be used, got ${timerCalls}`);

    // Direct createHerdrSleep(fakeCx) must also avoid setTimeout
    const sleep = createHerdrSleep(fakeCx);
    await sleep(10);
    assert.ok(timerCalls >= 3);
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }

  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  // Zero bare setTimeout/setInterval in Herdr QuickJS main.js
  assert.doesNotMatch(mainSrc, /\bsetTimeout\s*\(/);
  assert.doesNotMatch(mainSrc, /\bsetInterval\s*\(/);

  // Every waitForActionResult(...) call in main.js must pass cx or sleepFn
  const waitCalls = [...mainSrc.matchAll(/waitForActionResult\(([\s\S]*?)\);/g)];
  assert.ok(waitCalls.length >= 10, `expected >= 10 waitForActionResult calls, found ${waitCalls.length}`);
  for (const match of waitCalls) {
    assert.match(
      match[1],
      /\b(?:cx|sleepFn)\b/,
      `waitForActionResult call missing cx/sleepFn: ${match[0].slice(0, 140)}`,
    );
  }

  // handleComposerSubmit must catch unexpected errors (never drop user text) and fall back through
  // dispatchSubmitCommand + dispatchMultimodalPrompt when send_prompt rejects synthetic question_open
  const submitMatch = mainSrc.match(/handleComposerSubmit\(cx[^)]*\)\s*\{[\s\S]*?\n  \}\n\n  handleComposerStop/);
  assert.ok(submitMatch, "handleComposerSubmit block not found");
  const submitSrc = submitMatch[0];
  assert.match(submitSrc, /\}\s*catch\s*\{/);
  assert.match(submitSrc, /dispatchSubmitCommand\(snapshot,\s*finalPrompt,\s*(?:host\.writeTextFileCompat|writeTextFile)\)/);
  // Plain text fallback via dispatchSubmitCommand must not be gated exclusively on isSlashOrBang
  assert.doesNotMatch(
    submitSrc,
    /if\s*\(!delivered\s*&&\s*isSlashOrBang\s*&&\s*!hasPendingQuestion\s*&&\s*snapshot\s*&&\s*finalPrompt\)\s*\{\s*const cmdRes = await dispatchSubmitCommand/,
  );

  // Same-repo multi-instance isolation: handleComposerSubmit refreshes fetchTerminalMeta when match
  // is not yet PID/pane-exact, and resolveComposerSnapshot excludes other terminals' PIDs.
  assert.match(mainSrc, /\bcollectOtherTerminalPids\(/);
  assert.match(submitSrc, /await this\.fetchTerminalMeta\(ctx\.terminal\)/);
});

test("TMH-21 (S1): mergePromptHistory avoids seed lockout, preserves local tail & browsing index, and interceptedBeforeInput triggers at Home/End with EOF cursor", () => {
  const hist = createPromptHistory();
  // User submits one prompt before async disk seed arrives
  recordPrompt(hist, "prompt nuevo local");
  // Disk history arrives later with older session prompts
  const changed = mergePromptHistory(hist, ["prompt 1", "prompt 2"]);
  assert.equal(changed, true);
  assert.deepEqual(hist.entries, ["prompt 1", "prompt 2", "prompt nuevo local"]);

  // User starts browsing at "prompt 2"
  assert.deepEqual(recallOlderPrompt(hist, "borrador"), { handled: true, text: "prompt nuevo local" });
  assert.deepEqual(recallOlderPrompt(hist, "prompt nuevo local"), { handled: true, text: "prompt 2" });
  assert.equal(hist.index, 1);

  // Disk updates with a new prompt sent in TUI -> active browsing index remains anchored to "prompt 2"
  mergePromptHistory(hist, ["prompt 1", "prompt 2", "prompt nuevo local", "prompt desde tui"]);
  assert.deepEqual(hist.entries, ["prompt 1", "prompt 2", "prompt nuevo local", "prompt desde tui"]);
  assert.equal(hist.entries[hist.index], "prompt 2");

  // Serialize round-trip matches parseSessionPromptHistoryPayload
  const json = serializeSessionPromptHistoryPayload("sess-42", hist.entries);
  assert.deepEqual(parseSessionPromptHistoryPayload(json), hist.entries);

  // With GPUI on_action (interceptedBeforeInput: true), stale prevRange on line 2 does not block
  // Up when caret is actually on line 1 (e.g. after pressing Home/Left)
  assert.equal(
    shouldTriggerHistoryNavigation({
      direction: "up",
      value: "primera linea\nsegunda linea",
      prevRange: { start: 25, end: 25 },
      currRange: { start: 0, end: 0 },
      browsing: false,
      interceptedBeforeInput: true,
    }),
    true,
  );
  // Still does NOT trigger on line 2 so Up walks line-by-line first
  assert.equal(
    shouldTriggerHistoryNavigation({
      direction: "up",
      value: "primera linea\nsegunda linea",
      prevRange: { start: 25, end: 25 },
      currRange: { start: 20, end: 20 },
      browsing: false,
      interceptedBeforeInput: true,
    }),
    false,
  );
  // Down triggers on last line (End boundary) when browsing with moved caret
  assert.equal(
    shouldTriggerHistoryNavigation({
      direction: "down",
      value: "primera linea\nsegunda linea",
      prevRange: { start: 2, end: 2 },
      currRange: { start: 27, end: 27 },
      browsing: true,
      caretUntouchedInHistory: false,
      interceptedBeforeInput: true,
    }),
    true,
  );

  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js", import.meta.url),
    "utf8",
  );
  assert.match(mainSrc, /mergePromptHistory\(hist,\s*prompts\)/);
  assert.match(mainSrc, /persistComposerPromptHistory\(snapshot,\s*hist/);
  assert.match(mainSrc, /applyComposerHistoryText\(/);
  assert.match(mainSrc, /composerProgrammaticSet = true/);
  assert.match(mainSrc, /interceptedBeforeInput:\s*true/);
  assert.match(viewSrc, /\.id\("thiscloud-composer-input-wrap"\)/);
});

test("TMH-22 (S2): Tab and Escape are bound as GPUI composer actions so Tab autocompletes selected slash command", () => {
  const trigger = detectAutocompleteTrigger("/qui");
  assert.ok(trigger);
  assert.equal(trigger.mode, "command");
  const items = buildAutocompleteSuggestions(trigger, {
    commands: [
      { name: "quit", description: "Salir de la sesión", source: "builtin" },
      { name: "skill:dotnet-architect", description: "Arquitecto", source: "skill" },
    ],
  });
  assert.equal(items[0].label, "/quit");
  const applied = applyAutocompleteSuggestion("/qui", trigger, items[0]);
  assert.equal(applied, "/quit ");

  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js", import.meta.url),
    "utf8",
  );
  assert.match(mainSrc, /keystroke:\s*"tab",\s*action:\s*"thiscloud_composer_tab"/);
  assert.match(mainSrc, /keystroke:\s*"escape",\s*action:\s*"thiscloud_composer_escape"/);
  assert.match(mainSrc, /handleComposerTabKey\(cx\)/);
  assert.match(mainSrc, /handleComposerEscapeKey\(cx\)/);
  assert.match(viewSrc, /\.on_action\("thiscloud_composer_tab"/);
  assert.match(viewSrc, /\.on_action\("thiscloud_composer_escape"/);
});

test("TMH-23 (S3): borderless mascot ships 12 fluid RGBA orchestrator frames + 6-frame roles, removes box/border beam, and draws antenna electricity", () => {
  assert.equal(getOrchestratorWorkFrameCount(), 12);
  assert.ok(
    MASCOT_ACTIVE_FRAME_INTERVAL_MS >= 200 && MASCOT_ACTIVE_FRAME_INTERVAL_MS <= 260,
    `expected perf-gated interval 200..260ms, got ${MASCOT_ACTIVE_FRAME_INTERVAL_MS}`,
  );
  for (const role of ["explorer", "worker", "verifier", "tools"]) {
    assert.equal(getMascotRoleFrameCount(role), 6, `expected 6 fluid frames for ${role}`);
  }

  const repoRoot = path.resolve(import.meta.dirname, "..", "..", "..");
  const assertRgbaPng = (relPath) => {
    const abs = path.join(repoRoot, relPath);
    assert.equal(fs.existsSync(abs), true, `missing ${relPath}`);
    const buf = fs.readFileSync(abs);
    // PNG signature + IHDR color type byte at offset 25 === 6 (RGBA with alpha)
    assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `${relPath} must be PNG`);
    assert.equal(buf[25], 6, `${relPath} must be RGBA (color_type=6), got ${buf[25]}`);
  };

  const idle = resolveMascotState({ activity: { working: false, streaming: false, state: "idle" } }, null);
  assert.equal(idle.borderless, true);
  assert.equal(idle.electricArc, false);
  assertRgbaPng(idle.icon);

  const thinkIcons = new Set();
  for (let i = 0; i < 12; i += 1) {
    const st = resolveMascotState({ activity: { working: true, phaseLabel: "Pensando…" } }, null, { frameIndex: i });
    assert.equal(st.active, true);
    assert.equal(st.borderless, true);
    assert.equal(st.electricArc, true);
    assert.equal(st.frameIndex, i);
    thinkIcons.add(st.icon);
    assertRgbaPng(st.icon);
  }
  assert.equal(thinkIcons.size, 12);

  // Check role frames are all distinct transparent RGBA PNGs
  for (const [agent, expectedKind] of [
    [{ role: "research" }, "explorer"],
    [{ name: "worker-1" }, "worker"],
    [{ name: "jd-judge-a" }, "verifier"],
    [{ name: "codemode" }, "tools"],
  ]) {
    const roleIcons = new Set();
    for (let i = 0; i < 6; i += 1) {
      const st = resolveMascotState({ agents: [{ ...agent, status: "running" }] }, null, { frameIndex: i });
      assert.equal(st.kind, expectedKind);
      roleIcons.add(st.icon);
      assertRgbaPng(st.icon);
    }
    assert.equal(roleIcons.size, 6);
  }

  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js", import.meta.url),
    "utf8",
  );
  const mascotFn = viewSrc.match(/function renderMascotAvatar[\s\S]*?\n\}/)?.[0] ?? "";
  assert.ok(mascotFn.length > 0, "renderMascotAvatar not found");
  assert.doesNotMatch(mascotFn, /composer-mascot-border-beam/);
  assert.doesNotMatch(mascotFn, /avatar-border-beam\.svg/);
  assert.doesNotMatch(mascotFn, /#201420/);
  assert.match(mascotFn, /buildAntennaElectricPath\(/);
  assert.match(mascotFn, /paint_path\(/);
  // GPUI MotionEasing requires hyphenated values ("ease-in-out", never "ease_in_out")
  assert.doesNotMatch(viewSrc, /easing:\s*["']ease_(?:in|out|in_out)["']/);
  assert.match(mascotFn, /easing:\s*"ease-in-out"/);
});

test("TMH-24 (S4): voice bridge emits 8-band FFT + untruncated live spokenText, streams into input without duplication, and supports 3 configurable waveform styles with C (spectrum) default", () => {
  const fft = normalizeVoiceLevelPayload([0.1, 0.25, 0.6, 0.85, 0.72, 0.48, 0.3, 0.15]);
  assert.equal(fft.bands.length, 8);
  assert.equal(fft.bands[3], 0.85);
  assert.ok(fft.level > 0.6, `expected positive composite level, got ${fft.level}`);
  const scalar = normalizeVoiceLevelPayload(0.5);
  assert.equal(scalar.bands.length, 8);
  assert.equal(scalar.level, 0.5);

  const lines = new Map();
  assert.equal(accumulateVoiceStreamLines(lines, { kind: "partial", line: 0, text: "hola" }), "hola");
  assert.equal(accumulateVoiceStreamLines(lines, { kind: "final", line: 0, text: "hola mundo" }), "hola mundo");
  const longLine = "palabra ".repeat(110).trim();
  const full = accumulateVoiceStreamLines(lines, { kind: "partial", line: 1, text: longLine });
  assert.ok(full.length > 700, `expected untruncated >700 chars, got ${full.length}`);
  assert.equal(full.startsWith("hola mundo "), true);
  assert.equal(accumulateVoiceStreamLines(lines, { kind: "stopped", line: 2, text: "ignored" }), null);

  assert.equal(DEFAULT_VOICE_WAVEFORM_STYLE, "spectrum");
  assert.deepEqual(VOICE_WAVEFORM_STYLES, ["spectrum", "ribbon", "aurora"]);
  assert.equal(VOICE_WAVEFORM_STYLE_OPTIONS.length, 3);
  assert.equal(normalizeVoiceWaveformStyle(null), "spectrum");
  assert.equal(normalizeVoiceWaveformStyle("unknown"), "spectrum");
  assert.equal(normalizeVoiceWaveformStyle("ribbon"), "ribbon");
  assert.equal(normalizeVoiceWaveformStyle("AURORA"), "aurora");

  const mem = new Map();
  const fakeStorage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
  };
  assert.equal(loadVoiceWaveformStyle(fakeStorage), "spectrum");
  assert.equal(saveVoiceWaveformStyle("ribbon", fakeStorage), "ribbon");
  assert.equal(mem.get(VOICE_WAVEFORM_STYLE_STORAGE_KEY), "ribbon");
  assert.equal(loadVoiceWaveformStyle(fakeStorage), "ribbon");
  assert.equal(saveVoiceWaveformStyle("aurora", fakeStorage), "aurora");
  assert.equal(loadVoiceWaveformStyle(fakeStorage), "aurora");

  // Realistic low-amplitude 16kHz speech FFT RMS (0.004..0.03) must map into vivid perceptual 0.25..0.95 range
  assert.equal(perceptualBandEnergy(0.0005), 0);
  assert.ok(perceptualBandEnergy(0.008) > 0.30, `expected speech RMS 0.008 > 0.30, got ${perceptualBandEnergy(0.008)}`);
  assert.ok(perceptualBandEnergy(0.025) > 0.65, `expected speech RMS 0.025 > 0.65, got ${perceptualBandEnergy(0.025)}`);
  const agc = updateVoiceAgcPeak(0.045, [0.004, 0.012, 0.022, 0.018, 0.010, 0.006, 0.004, 0.002]);
  assert.ok(agc >= 0.025 && agc <= 0.05);

  const smoothed = smoothAudioBands([0, 0, 0, 0, 0, 0, 0, 0], [0.004, 0.012, 0.028, 0.022, 0.015, 0.009, 0.006, 0.003], { agcPeak: agc });
  assert.equal(smoothed.length, 8);
  assert.ok(smoothed[2] > 0.45, `expected vivid perceptual speech bar > 0.45, got ${smoothed[2]}`);
  const bars = expandSpectrumBars(smoothed, 56, 1.2, { recording: true });
  assert.equal(bars.length, 56);
  assert.ok(bars.every((v) => v >= 0 && v <= 1));
  assert.ok(Math.max(...bars) > 0.5);

  const ribbonPts = buildWaveSamplePoints(smoothed, { width: 620, height: 34, points: 46, phase: 0.9, bandBias: "balanced" });
  const auroraBass = buildWaveSamplePoints(smoothed, { width: 620, height: 34, points: 44, phase: 0.9, bandBias: "bass" });
  const auroraTreble = buildWaveSamplePoints(smoothed, { width: 620, height: 34, points: 44, phase: 0.9, phaseShift: 1.85, bandBias: "treble" });
  assert.equal(ribbonPts.length, 46);
  assert.equal(auroraBass.length, 44);
  assert.equal(auroraTreble.length, 44);
  assert.ok(ribbonPts.every((p) => p.y >= 2.5 && p.y <= 31.5));
  assert.deepEqual(normalizeAudioBands(null, 0), [0, 0, 0, 0, 0, 0, 0, 0]);

  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  const waveViewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/voice/voice-waveform-view.js", import.meta.url),
    "utf8",
  );
  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js", import.meta.url),
    "utf8",
  );
  assert.match(mainSrc, /const baseTextSnapshot = this\.composerInput\?\.value\?\.\(\)/);
  assert.match(mainSrc, /applyComposerVoiceStreamText\(v\.baseText,\s*spoken,\s*innerCx\)/);
  assert.match(mainSrc, /mergeVoiceTranscript\(baseTextSnapshot,\s*parsed\.text\)/);
  assert.match(mainSrc, /setVoiceWaveformStyle\(nextStyle/);
  assert.match(waveViewSrc, /function snapCoord/);
  assert.match(waveViewSrc, /function renderSpectrumGlow/);
  assert.match(waveViewSrc, /function renderNeonRibbon/);
  assert.match(waveViewSrc, /function renderAuroraDoble/);
  assert.match(waveViewSrc, /on_size_change\(/);
  assert.match(viewSrc, /renderVoiceWaveformStrip\(voice,\s*t,\s*\{[\s\S]*?style:\s*voiceWaveformStyle/);
  // Bottom voice preview pill must NOT duplicate live streaming text during recording
  assert.match(viewSrc, /\.when\(voiceActive && \(voice\?\.state === "starting" \|\| Boolean\(voice\?\.stopping\)\)/);
});

test("TMH-25 (S1): Gentle GPUI window kit & typography configure IBM Plex Sans + Lilex and ship required SVGs", () => {
  const layout = JSON.parse(
    fs.readFileSync(new URL("../../../presets/layouts/thiscloud-herdr.json", import.meta.url), "utf8"),
  );
  assert.equal(layout.ui_font, undefined, "layout must defer ui_font to settings.json / typography prefs");

  const kitSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/shared/ui/gentle-window-kit.js", import.meta.url),
    "utf8",
  );
  const typoSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/settings/typography-model.js", import.meta.url),
    "utf8",
  );
  assert.match(typoSrc, /"IBM Plex Sans"/);
  assert.match(typoSrc, /"Lilex"/);
  assert.match(kitSrc, /export function resolveGentleFontStack/);
  assert.match(kitSrc, /export function renderGentleWindowShell/);
  assert.match(kitSrc, /export function renderGentlePopoverShell/);
  assert.match(kitSrc, /export function renderGentleSurfaceCard/);
  assert.match(kitSrc, /export function renderGentleKeyValueRow/);
  assert.match(kitSrc, /export function renderGentleActionRow/);

  for (const icon of ["settings.svg", "x.svg", "chevron-down.svg", "chevron-right.svg"]) {
    const abs = path.resolve(import.meta.dirname, "../../../mods/thiscloud-gentle-panel/icons", icon);
    assert.equal(fs.existsSync(abs), true, `missing icon ${icon}`);
  }
});

test("TMH-26 (S2): Review Mode CLI args, parser, any-off-wins precedence, confirmation copy, and eye button popover wiring", () => {
  // Explicit --scope clone and --scope global are mandatory on mutations
  assert.deepEqual(
    buildReviewModeCliArgs("status", { cwd: "/repo" }),
    ["review", "mode", "status", "--cwd", "/repo", "--json"],
  );
  assert.deepEqual(
    buildReviewModeCliArgs("enable", { cwd: "/repo", scope: "clone" }),
    ["review", "mode", "enable", "--cwd", "/repo", "--scope", "clone", "--json"],
  );
  assert.deepEqual(
    buildReviewModeCliArgs("disable", { cwd: "/repo", scope: "global" }),
    ["review", "mode", "disable", "--cwd", "/repo", "--scope", "global", "--json"],
  );
  assert.deepEqual(
    buildReviewModeCliArgs("status", { cwd: null }),
    ["review", "mode", "status", "--global-only", "--json"],
  );

  // Parse real gentle-ai.review-mode/v1 JSON
  const parsedCloneOff = parseReviewModeCliOutput(
    JSON.stringify({
      schema: "gentle-ai.review-mode/v1",
      operation: "status",
      scope: "both",
      status: { global: "", clone_local: "off", effective: "off", source: "clone_local" },
    }),
  );
  assert.equal(parsedCloneOff.effective, "disabled");
  assert.equal(parsedCloneOff.clone, "disabled");
  assert.equal(parsedCloneOff.global, "unset");
  assert.equal(parsedCloneOff.source, "clone");

  const vmOff = buildReviewModeViewModel(parsedCloneOff, { hasRepo: true });
  assert.equal(vmOff.enabled, false);
  assert.equal(vmOff.eyebrow, "MODO DE REVISIÓN");
  assert.equal(vmOff.summary, "Desactivada para este repositorio.");
  assert.equal(vmOff.repoRow.actionLabel, "Activar");
  assert.equal(vmOff.repoRow.nextEnabled, true);
  assert.equal(vmOff.hint, "Gentle Shell te pide que confirmes antes de que cambie algo.");

  // Global off wins over clone enable
  const parsedGlobalOff = parseReviewModeCliOutput(
    JSON.stringify({
      status: { global: "off", clone_local: "off", effective: "off", source: "global" },
    }),
  );
  const vmGlobalOff = buildReviewModeViewModel(parsedGlobalOff, { hasRepo: true });
  assert.equal(vmGlobalOff.repoRow.blockedByGlobal, true);
  assert.match(buildReviewConfirmationPrompt("clone", true, { blockedByGlobal: true }), /prioridad/);
  assert.match(buildReviewConfirmationPrompt("global", false), /todos los repositorios/);

  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js", import.meta.url),
    "utf8",
  );
  assert.match(viewSrc, /onReviewModeClick\?\.\(e,\s*cx\)/);
});

test("TMH-27 (S3): Activity Rail gear button opens custom Configuración window with search, Gentle Shell info, and live voice waveform switcher", () => {
  const gear = RAIL_UTILITY_ACTIONS.find((a) => a.id === "settings");
  assert.ok(gear, "Activity Rail must expose bottom settings gear button");
  assert.equal(gear.icon, "mods/thiscloud-gentle-panel/icons/settings.svg");

  assert.ok(SETTINGS_CATEGORIES.length >= 4);
  const voiceSearch = filterSettingsCategories("onda");
  assert.equal(voiceSearch.length, 1);
  assert.equal(voiceSearch[0].items[0].id, "appearance.voice-wave");

  const meta = findSettingsPageMeta(DEFAULT_SETTINGS_PAGE);
  assert.equal(meta.breadcrumb, "General / Gentle Shell");

  const rows = buildGentleShellInfoRows({
    agentDir: "/home/u/.gentle-shell/agent",
    configDir: "/home/u/.gentle-shell/gentle-ai",
    launcherPath: "/home/u/.local/bin/gentle-shell",
    persona: "gentleman",
    modelsPresent: true,
    reviewSummary: "Revisión activada",
    repoCwd: "/repo",
  });
  assert.ok(rows.some((r) => r.label === "Inicio" && r.value.includes("/home/u/.gentle-shell/agent")));
  assert.ok(rows.some((r) => r.label === "Modelos" && /models\.json presente/.test(r.value)));

  assert.equal(VOICE_WAVEFORM_SHARED_KEY, "thiscloud.composer.voiceWaveformStyle.v1");
  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(mainSrc, /utilId === "settings"/);
  assert.match(mainSrc, /handleComposerOpenSettingsModal/);
  assert.match(mainSrc, /setShared\(VOICE_WAVEFORM_SHARED_KEY,\s*saved\)/);
  assert.match(mainSrc, /shared\(VOICE_WAVEFORM_SHARED_KEY\)/);
});

test("Voice dictation streaming auto-scrolls Textarea to EOF after GPUI soft-wrap layout", () => {
  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(mainSrc, /applyComposerVoiceStreamText\(baseText,\s*spokenText,\s*cx\s*=\s*null\)/);
  assert.match(mainSrc, /this\.moveComposerCursorToEnd\(cx,\s*nextValue\)/);
  assert.match(mainSrc, /this\.applyComposerVoiceStreamText\(v\.baseText,\s*spoken,\s*innerCx\)/);
  assert.match(mainSrc, /set_selected_range\?\.\(\{\s*start:\s*end\s*-\s*1,\s*end:\s*end\s*-\s*1\s*\}\)/);
  assert.match(mainSrc, /this\.composerInput\.set_rows\?\.\(geom\.effectiveRows\)/);
  assert.match(mainSrc, /this\.syncComposerLayoutRows\([^\n]*,\s*true\)/);
  assert.match(mainSrc, /this\.syncComposerLayoutRows\([^\n]*,\s*false\)/);
});

test("TMH-28 (1/2): stack-updates-model parses live versions/channel, detects newer main commits, and builds safe main upgrade script", () => {
  const shellVer = parseGentleShellVersionJson(
    '{"schema":"gentle-shell.version/v1","gentleShell":"5.2.1-main.25e0b0df1f88","pi":"1.10.0","home":{"mode":"isolated","dir":"/home/u/.gentle-shell/agent"}}\n',
  );
  assert.equal(shellVer.gentleShell, "5.2.1-main.25e0b0df1f88");
  assert.equal(shellVer.pi, "1.10.0");
  assert.equal(shellVer.commit, "25e0b0df1f88");

  const chan = parseChannelStateJson(
    '{"schema":"gentle-shell.channel/v1","channel":"main","shellCommit":"25e0b0df1f88d913ac459dd9c297b962eecb5369","gentleAiCommit":"450e10feaf35db8dc1828c3e126d5dc923b5dd8e"}',
  );
  assert.equal(chan.channel, "main");
  assert.equal(chan.shellCommit.slice(0, 12), "25e0b0df1f88");

  const engram = parseCliVersionLine("engram 3.7.3-main.11521f4\n", "engram");
  assert.equal(engram.version, "3.7.3-main.11521f4");
  assert.equal(engram.commit, "11521f4");

  assert.equal(compareCommitSha("11521f4", "11521f4abcde1234567890").hasUpdate, false);
  assert.equal(compareCommitSha("11521f4", "b5356a1b0679abcdef1234").hasUpdate, true);
  assert.equal(formatUtcTimestamp(Date.UTC(2026, 11, 14, 23, 49)), "2026-12-14 23:49 UTC");
  assert.equal(isStackUpdatesCacheFresh({ checkedAt: Date.now() - 1000 }), true);
  assert.equal(isStackUpdatesCacheFresh({ checkedAt: Date.now() - 40 * 60 * 1000 }), false);

  const vmOutdated = buildStackUpdatesViewModel({
    channel: "main",
    gentleShellVersion: "5.2.1-main.25e0b0df1f88",
    piVersion: "1.10.0",
    gentleAiVersion: "5.1.0",
    engramVersion: "3.7.3-main.11521f4",
    shellCommit: "25e0b0df1f88d913ac459dd9c297b962eecb5369",
    gentleAiCommit: "450e10feaf35db8dc1828c3e126d5dc923b5dd8e",
    engramCommit: "11521f4",
    latestShellSha: "06493d3ba1320000000000000000000000000000",
    latestGentleAiSha: "16285a75b0050000000000000000000000000000",
    latestEngramSha: "b5356a1b06790000000000000000000000000000",
    checkedAt: Date.UTC(2026, 11, 14, 23, 49),
  });
  assert.equal(vmOutdated.hasUpdates, true);
  assert.equal(vmOutdated.updateCount, 3);
  assert.equal(vmOutdated.railBadge.visible, true);
  assert.equal(vmOutdated.railBadge.count, 3);
  assert.match(vmOutdated.headline, /06493d3ba132/);

  const vmUpToDate = buildStackUpdatesViewModel({
    channel: "main",
    gentleShellVersion: "5.2.1-main.06493d3ba132",
    piVersion: "1.10.0",
    engramVersion: "3.7.3-main.b5356a1",
    shellCommit: "06493d3ba1320000000000000000000000000000",
    gentleAiCommit: "16285a75b0050000000000000000000000000000",
    engramCommit: "b5356a1",
    latestShellSha: "06493d3ba1320000000000000000000000000000",
    latestGentleAiSha: "16285a75b0050000000000000000000000000000",
    latestEngramSha: "b5356a1b06790000000000000000000000000000",
    checkedAt: Date.UTC(2026, 11, 14, 23, 49),
  });
  assert.equal(vmUpToDate.hasUpdates, false);
  assert.equal(vmUpToDate.railBadge.visible, false);

  const scriptAll = buildStackUpgradeScript({ scope: "all", extraHomes: ["/home/u/.gentle-shell-work/agent"] });
  assert.match(scriptAll, /gentle-shell upgrade --channel main/);
  assert.match(scriptAll, /PRAGMA integrity_check/);
  assert.match(scriptAll, /gentle-shell --home '\/home\/u\/\.gentle-shell-work\/agent' setup/);
  assert.match(scriptAll, /gentle-ai sync/);
  assert.match(scriptAll, /\.cache\/pi-tmp\/jiti/);

  const updatesMatches = filterSettingsCategories("engram");
  assert.equal(updatesMatches.length, 1);
  assert.equal(updatesMatches[0].items[0].id, "updates.stack");
  assert.equal(findSettingsPageMeta("updates.stack").breadcrumb, "Actualizaciones / Gentle Shell y Engram");
  assert.equal(STACK_UPDATES_SHARED_KEY, "thiscloud.stackUpdates.status.v1");
});

test("TMH-28 (2/2): Activity Rail renders updates badge above zoom and Settings modal wires Actualizaciones actions", () => {
  const railSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/shell/rail-view.js", import.meta.url),
    "utf8",
  );
  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url),
    "utf8",
  );
  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(railSrc, /id\("rail-updates-badge"\)[\s\S]*id\("rail-zoom-control"\)/);
  assert.match(viewSrc, /id:\s*"settings-stack-updates-card"/);
  assert.match(viewSrc, /id:\s*"settings-updates-run-all-btn"/);
  assert.match(mainSrc, /checkStackUpdates\(/);
  assert.match(mainSrc, /launchStackUpgrade\(/);
});

test("TMH-31 (S1, S2, S4): Antigravity CLI bridge detection, status, login/logout, Bridges CLI grouping, and search", async () => {
  // 1. validateLoginFlowArgs allows agy-cli ONLY with cli_bridge, rejects unknown CLI bridges and blocks agy-cli from auth.json flows
  assert.equal(validateLoginFlowArgs("/home/tester/.gentle-shell/agent", "prov_1234", CLI_BRIDGE_AGY_ID, CLI_BRIDGE_AUTH_TYPE).ok, true);
  assert.equal(validateLoginFlowArgs("/home/tester/.gentle-shell/agent", "prov_1234", "other-cli", CLI_BRIDGE_AUTH_TYPE).ok, false);
  assert.equal(validateLoginFlowArgs("/home/tester/.gentle-shell/agent", "prov_1234", CLI_BRIDGE_AGY_ID, "oauth").ok, false);
  assert.equal(validateLoginFlowArgs("/home/tester/.gentle-shell/agent", "prov_1234", CLI_BRIDGE_AGY_ID, "api_key").ok, false);

  // 2. parseAgyLoginStatusOutput handles signed-in, signed-out, and redacts any secret-like text
  const signedOut = parseAgyLoginStatusOutput("", "Error: not signed in; run 'agy login' to sign in", 1);
  assert.equal(signedOut.signedIn, false);
  assert.match(signedOut.statusDetail, /agy login/);

  const signedIn = parseAgyLoginStatusOutput("Signed in\nTier: Google AI Ultra\n", "", 0);
  assert.equal(signedIn.signedIn, true);
  assert.equal(signedIn.tier, "Google AI Ultra");

  // 3. Detection hides agy-cli when neither binary nor pi-bridge-cli-agy is present, and shows it when either exists
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-agy-bridge-"));
  try {
    const emptyAgent = path.join(tmpDir, "empty-agent");
    fs.mkdirSync(emptyAgent, { recursive: true });
    assert.equal(isAgyBridgeConfiguredInAgentDir(emptyAgent), false);
    assert.equal(buildAgyCliBridgeProvider(emptyAgent, { agyBin: null }), null);

    // Configured via settings.json without binary -> shown as missingBinary
    const configuredAgent = path.join(tmpDir, "configured-agent");
    fs.mkdirSync(path.join(configuredAgent, "desktop", "bridge"), { recursive: true });
    fs.writeFileSync(
      path.join(configuredAgent, "settings.json"),
      JSON.stringify({ packages: ["/opt/plugins/pi-bridge-cli-agy"] }),
    );
    fs.writeFileSync(
      path.join(configuredAgent, "desktop", "bridge", "sess-1.json"),
      JSON.stringify({
        schema: "thiscloud.bridge-feed/v1",
        integrations: [
          { id: "agy-account", kind: "account", label: "Antigravity CLI", state: "ready", detail: "Google AI Ultra" },
        ],
      }),
    );
    assert.equal(isAgyBridgeConfiguredInAgentDir(configuredAgent), true);
    assert.equal(readAgyTierFromBridgeFeeds(configuredAgent), "Google AI Ultra");

    const missingBinProv = buildAgyCliBridgeProvider(configuredAgent, { agyBin: null });
    assert.equal(missingBinProv.id, "agy-cli");
    assert.equal(missingBinProv.missingBinary, true);
    assert.equal(missingBinProv.cliBridge.canLogin, false);

    // Installed binary + signed in -> pulls live status + tier from bridge feed without touching auth.json
    const readyProv = buildAgyCliBridgeProvider(configuredAgent, {
      agyBin: "/mock/bin/agy",
      runStatus: () => ({ code: 0, stdout: "Signed in\n", stderr: "" }),
    });
    assert.equal(readyProv.configured, true);
    assert.equal(readyProv.tier, "Google AI Ultra");
    assert.equal(readyProv.cliBridge.canLogin, true);
    assert.equal(readyProv.cliBridge.canLogout, true);
    assert.equal(fs.existsSync(path.join(configuredAgent, "auth.json")), false, "must never create or touch auth.json");

    // 4. Separate BRIDGES CLI group + search matches "agy", "antigravity", and "google"
    const grouped = buildProviderGroups([
      { id: "openai", name: "OpenAI", configured: true, source: "stored", oauth: { label: "Codex" } },
      { id: "anthropic", name: "Anthropic", configured: false, oauth: { label: "Claude", subscription: true } },
      readyProv,
    ]);
    assert.deepEqual(grouped.groups.map((g) => g.key), ["signed_in", "cli_bridges", "subscriptions"]);
    const bridgeGroup = grouped.groups.find((g) => g.key === "cli_bridges");
    assert.equal(bridgeGroup.title, "BRIDGES CLI");
    assert.match(bridgeGroup.subtitle, /auth\.json/);
    assert.equal(bridgeGroup.items[0].statusLabel, "conectado");
    assert.match(bridgeGroup.items[0].detail, /Google AI Ultra/);

    for (const q of ["agy", "antigravity", "google"]) {
      const res = buildProviderGroups([readyProv], q);
      assert.equal(res.totalMatching, 1, `query "${q}" must match Antigravity CLI`);
      assert.equal(res.groups[0].key, "cli_bridges");
    }

    // 5. logoutAgyCliBridge calls official `agy logout` cleanly without touching auth.json
    let logoutCalledWith = null;
    const logoutOk = logoutAgyCliBridge({
      agyBin: "/mock/bin/agy",
      runLogout: (bin) => {
        logoutCalledWith = bin;
        return { code: 0, stdout: "Signed out\n", stderr: "" };
      },
    });
    assert.equal(logoutOk.ok, true);
    assert.equal(logoutCalledWith, "/mock/bin/agy");
    assert.equal(fs.existsSync(path.join(configuredAgent, "auth.json")), false);

    // 6. runAgyCliLoginFlow runs official `agy login`, captures authUrl, verifies with `agy login --status`, never touches auth.json
    const { EventEmitter } = await import("node:events");
    const fakeChild = Object.assign(new EventEmitter(), {
      pid: 0,
      exitCode: null,
      killed: false,
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill() { this.killed = true; },
    });
    const loginPromise = runAgyCliLoginFlow(configuredAgent, "prov_agy_ok", {
      agyBin: "/mock/bin/agy",
      spawnFn: (_bin, args) => {
        assert.deepEqual(args, ["login"]);
        queueMicrotask(() => {
          // Verify ANSI escape codes around URL are stripped cleanly before capture
          fakeChild.stdout.emit("data", Buffer.from("Open \u001b[4mhttps://accounts.google.com/o/oauth2/auth\u001b[0m to continue\n"));
          fakeChild.exitCode = 0;
          fakeChild.emit("close", 0);
        });
        return fakeChild;
      },
      runStatus: () => ({ code: 0 }),
    });
    const loginState = await loginPromise;
    assert.equal(loginState.ok, true);
    assert.equal(loginState.finished, true);
    assert.equal(loginState.authUrl.autoOpenedByCli, true);
    assert.equal(loginState.authUrl.url, "https://accounts.google.com/o/oauth2/auth");
    assert.equal(fs.existsSync(path.join(configuredAgent, "auth.json")), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 7. UI & main.js wiring checks
  const provViewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/providers/providers-modal-view.js", import.meta.url),
    "utf8",
  );
  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(provViewSrc, /provider-login-cli-/);
  assert.match(provViewSrc, /provider-logout-cli-/);
  assert.match(provViewSrc, /agy logout/);
  assert.match(mainSrc, /handleIntegrationQuickAction\(/);
  assert.match(mainSrc, /thiscloud\.bridgeAuth\.updated\.v1/);
});

test("TMH-30 (T2): stack-updates-model parses live run progress, errors, GitHub release notes, and rail updating state", () => {
  assert.equal(STACK_UPDATE_RUN_SHARED_KEY, "thiscloud.stackUpdates.run.v1");
  assert.equal(formatElapsedDuration(400), "<1s");
  assert.equal(formatElapsedDuration(14200), "14s");
  assert.equal(formatElapsedDuration(95000), "1m 35s");

  const compareNotes = parseGitHubCompareNotes(
    JSON.stringify({
      ahead_by: 2,
      commits: [
        { sha: "1111111aaaaaaaa", commit: { message: "fix(tui): evita parpadeo\nmas detalle", author: { date: "2026-12-14T12:00:00Z" } } },
        { sha: "2222222bbbbbbbb", commit: { message: "feat(mcp): modo codemode", author: { date: "2026-12-15T01:20:00Z" } } },
      ],
    }),
    "Gentleman-Programming/gentle-shell",
    "25e0b0df1f88",
    "06493d3ba132",
  );
  assert.equal(compareNotes.isDiff, true);
  assert.equal(compareNotes.aheadBy, 2);
  assert.equal(compareNotes.commits.length, 2);
  assert.equal(compareNotes.commits[0].sha, "2222222");
  assert.equal(compareNotes.commits[0].subject, "feat(mcp): modo codemode");
  assert.equal(compareNotes.commits[0].date, "2026-12-15");

  const runRaw = JSON.stringify({
    schema: STACK_UPDATE_RUN_SCHEMA,
    runId: "upd_1",
    pid: 1234,
    scope: "all",
    status: "running",
    startedAt: "2026-12-15T01:44:58.000Z",
    updatedAt: "2026-12-15T01:45:20.000Z",
    percent: 55,
    currentStepId: "gentle-shell-upgrade",
    currentStepLabel: "Gentle Shell + Gentle AI (main)",
    logPath: "/home/tester/.gentle-shell/update-logs/stack-update-test.log",
    steps: [
      { id: "engram-backup", label: "Engram: backup", component: "engram", status: "ok", durationMs: 2100 },
      { id: "gentle-shell-upgrade", label: "Gentle Shell + Gentle AI (main)", component: "gentle-shell", status: "running" },
      { id: "finalize-versions", label: "Verificar versiones", component: "pi", status: "pending" },
    ],
    recentLogLines: ["Backup SQLite OK", "Updating main..."],
  });
  const parsedRun = parseStackUpdateRunState(runRaw);
  assert.equal(parsedRun.status, "running");
  assert.equal(parsedRun.percent, 55);
  assert.equal(parsedRun.steps.length, 3);

  const runVm = buildStackUpdateRunViewModel(parsedRun, { now: Date.parse("2026-12-15T01:45:28.000Z") });
  assert.equal(runVm.isRunning, true);
  assert.equal(runVm.percent, 55);
  assert.equal(runVm.elapsedLabel, "30s");
  assert.equal(runVm.steps[0].durationLabel, "2s");

  // Rail badge switches to running state even when no pending updates exist yet
  const vmWhileRunning = buildStackUpdatesViewModel(null, { runState: parsedRun });
  assert.equal(vmWhileRunning.isRunning, true);
  assert.equal(vmWhileRunning.railBadge.visible, true);
  assert.equal(vmWhileRunning.railBadge.running, true);
  assert.equal(vmWhileRunning.railBadge.percent, 55);

  // Completed with errors exposes failedSteps, tone=warning, versionDiffs, and installed release notes
  const partialRun = parseStackUpdateRunState(
    JSON.stringify({
      schema: STACK_UPDATE_RUN_SCHEMA,
      runId: "upd_2",
      status: "completed_with_errors",
      startedAt: "2026-12-15T01:44:58.000Z",
      finishedAt: "2026-12-15T01:45:48.000Z",
      percent: 100,
      beforeVersions: { gentleShell: "5.2.1-main.25e0b0df1f88", pi: "1.10.0", engram: "3.7.3-main.11521f4" },
      afterVersions: { gentleShell: "5.3.0-main.06493d3ba132", pi: "1.10.0", engram: "3.7.3-main.11521f4" },
      packagesUpdated: [{ name: "npm:pi-btw", from: "0.8.1", to: "0.10.1", home: "work" }],
      releaseNotes: { gentleShell: compareNotes },
      steps: [
        { id: "engram-backup", label: "Engram: backup", component: "engram", status: "failed", exitCode: 1, errorSnippet: "database is locked" },
        { id: "gentle-shell-upgrade", label: "Gentle Shell", component: "gentle-shell", status: "ok", durationMs: 8000 },
      ],
    }),
  );
  const partialVm = buildStackUpdateRunViewModel(partialRun);
  assert.equal(partialVm.tone, "warning");
  assert.equal(partialVm.hasErrors, true);
  assert.equal(partialVm.failedSteps.length, 1);
  assert.equal(partialVm.versionDiffs.find((d) => d.label === "Gentle Shell").changed, true);
  assert.equal(partialVm.versionDiffs.find((d) => d.label === "Pi").changed, false);

  const notesVm = buildReleaseNotesViewModel({ releaseNotes: {} }, partialRun);
  assert.equal(notesVm.hasNotes, true);
  assert.equal(notesVm.sections[0].mode, "installed");
  assert.equal(notesVm.sections[0].badgeLabel, "Instalado");
  assert.equal(notesVm.sections[0].rangeLabel, "25e0b0df1f88 → 06493d3ba132");
  assert.equal(notesVm.packagesUpdated.length, 1);

  // Unchanged component with isDiff:false stays "Últimos cambios", never "Instalado"
  const recentOnlyVm = buildReleaseNotesViewModel(
    { releaseNotes: {} },
    { releaseNotes: { gentleAi: { ...compareNotes, isDiff: false, fromSha: null } } },
  );
  assert.equal(recentOnlyVm.sections[0].mode, "recent");
  assert.equal(recentOnlyVm.sections[0].badgeLabel, "Últimos cambios");

  // T3 UI & controller wiring contracts
  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url),
    "utf8",
  );
  const railSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/shell/rail-view.js", import.meta.url),
    "utf8",
  );
  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(viewSrc, /settings-updates-progress-card/);
  assert.match(viewSrc, /settings-updates-progress-track/);
  assert.match(viewSrc, /settings-updates-errors-box/);
  assert.match(viewSrc, /settings-updates-retry-btn/);
  assert.match(viewSrc, /settings-updates-open-log-btn/);
  assert.match(viewSrc, /settings-updates-dismiss-run-btn/);
  assert.doesNotMatch(viewSrc, /settings-updates-release-notes-card/);
  assert.match(railSrc, /stackUpdateBadge\?\.running/);
  assert.match(mainSrc, /pollStackUpdateRun\(/);
  assert.match(mainSrc, /openStackUpdateLog\(/);
  assert.match(mainSrc, /herdr-stack-updater\.mjs/);
  assert.match(mainSrc, /parseGitHubCompareNotes\(/);
});

test("TMH-33: bundled thiscloud-herdr-voice loads cleanly and resolveVoicePluginDir prioritizes ready bundled runtime", async () => {
  const { parseSetupVoiceArgs, isParakeetModelReady } = await import("../../../runtime/setup-voice.mjs");
  const bundledDir = path.resolve(import.meta.dirname, "..", "..", "..", "extensions", "thiscloud-herdr-voice");
  assert.equal(fs.existsSync(path.join(bundledDir, "controller.mjs")), true);
  assert.equal(fs.existsSync(path.join(bundledDir, "voice_server.py")), true);
  const bundledMods = loadVoicePluginModules(bundledDir);
  assert.equal(typeof bundledMods.Controller, "function");
  assert.equal(typeof bundledMods.FallbackTransport, "function");
  assert.equal(typeof bundledMods.capture, "function");
  assert.equal(typeof bundledMods.resolvePvRecorder, "function");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "thiscloud-voice-resolve-"));
  try {
    const deployedVoice = path.join(tmp, "deployed-voice");
    const legacyVoice = path.join(tmp, "legacy-voice-to-text");
    const agentDir = path.join(tmp, "agent");
    fs.mkdirSync(deployedVoice, { recursive: true });
    fs.mkdirSync(legacyVoice, { recursive: true });
    fs.mkdirSync(agentDir, { recursive: true });
    fs.writeFileSync(path.join(deployedVoice, "controller.mjs"), "export {};\n");
    fs.writeFileSync(path.join(legacyVoice, "controller.mjs"), "export {};\n");
    fs.writeFileSync(path.join(agentDir, "settings.json"), JSON.stringify({ packages: [legacyVoice] }));

    // Neither has pvrecorder -> prefers bundled deployedVoice first
    assert.equal(
      resolveVoicePluginDir(agentDir, null, { bundledDirs: [deployedVoice] }),
      fs.realpathSync(deployedVoice),
    );

    // Legacy has pvrecorder while bundled does not -> falls back to ready legacy without breaking existing users
    const legacyPv = path.join(legacyVoice, "node_modules", "@picovoice", "pvrecorder-node");
    fs.mkdirSync(legacyPv, { recursive: true });
    fs.writeFileSync(path.join(legacyPv, "package.json"), JSON.stringify({ version: "1.2.9" }));
    assert.equal(
      resolveVoicePluginDir(agentDir, null, { bundledDirs: [deployedVoice] }),
      fs.realpathSync(legacyVoice),
    );

    // Once bundled has pvrecorder -> prefers bundled over legacy
    const deployedPv = path.join(deployedVoice, "node_modules", "@picovoice", "pvrecorder-node");
    fs.mkdirSync(deployedPv, { recursive: true });
    fs.writeFileSync(path.join(deployedPv, "package.json"), JSON.stringify({ version: "1.2.9" }));
    assert.equal(
      resolveVoicePluginDir(agentDir, null, { bundledDirs: [deployedVoice] }),
      fs.realpathSync(deployedVoice),
    );

    // setup-voice.mjs arg parsing and model readiness helper
    const parsed = parseSetupVoiceArgs(
      ["--dry-run", "--skip-model", "--target", path.join(tmp, "herdr"), "--parakeet-home", path.join(tmp, "pk")],
      {},
      tmp,
    );
    assert.equal(parsed.dryRun, true);
    assert.equal(parsed.skipModel, true);
    assert.equal(isParakeetModelReady(path.join(tmp, "pk")), false);
    const modelDir = path.join(tmp, "pk", "models", "parakeet-tdt-0.6b-v3-int8");
    fs.mkdirSync(modelDir, { recursive: true });
    for (const f of ["encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"]) {
      fs.writeFileSync(path.join(modelDir, f), "ok");
    }
    assert.equal(isParakeetModelReady(path.join(tmp, "pk")), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("TMH-35 Unit 1: composer upward quick-actions menu defines Nueva sesión, Recargar, Configuración, Salir with valid icons and wiring", async () => {
  const { getComposerQuickMenuItems, resolveComposerQuickMenuItem } = await import(
    "../../../mods/thiscloud-gentle-panel/shell/quick-menu-model.js"
  );
  const items = getComposerQuickMenuItems();
  assert.deepEqual(
    items.map((i) => i.id),
    ["new-session", "reload", "settings", "quit"],
  );
  for (const item of items) {
    assert.equal(resolveComposerQuickMenuItem(item.id)?.label, item.label);
    const iconFile = path.resolve(import.meta.dirname, "..", "..", "..", item.icon);
    assert.equal(fs.existsSync(iconFile), true, `Missing icon ${item.icon}`);
  }
  assert.equal(resolveComposerQuickMenuItem("new-session").command, "/new");
  assert.equal(resolveComposerQuickMenuItem("reload").command, "/reload");
  assert.equal(resolveComposerQuickMenuItem("settings").action, "open-settings");
  assert.equal(resolveComposerQuickMenuItem("quit").command, "/quit");
  assert.equal(resolveComposerQuickMenuItem("unknown"), null);

  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js", import.meta.url),
    "utf8",
  );
  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(viewSrc, /composer-quick-menu-btn/);
  assert.match(viewSrc, /renderQuickMenuPopup/);
  assert.match(mainSrc, /handleComposerQuickMenuClick/);
  assert.match(mainSrc, /handleComposerPickQuickAction/);
  assert.match(mainSrc, /quickMenuPopover/);
});

test("TMH-35 Unit 2: live themes catalog ships all 9 JSON presets, filters by mode/query, and imports/exports Herdr & Gentle GPUI JSON", async () => {
  const {
    THEME_PRESETS,
    filterThemePresets,
    parseImportedThemeJson,
    applyThemeColorOverrides,
    serializeThemeForExport,
  } = await import("../../../mods/thiscloud-gentle-panel/features/settings/themes-model.js");
  const { SETTINGS_CATEGORIES, filterSettingsCategories } = await import(
    "../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-model.js"
  );

  assert.equal(THEME_PRESETS.length, 9);
  for (const preset of THEME_PRESETS) {
    const file = path.resolve(import.meta.dirname, "..", "..", "..", "presets", "themes", `${preset.id}.json`);
    assert.equal(fs.existsSync(file), true, `Missing theme file themes/${preset.id}.json`);
    const parsed = parseImportedThemeJson(fs.readFileSync(file, "utf8"));
    assert.equal(parsed.ok, true, `Theme ${preset.id} failed validation: ${parsed.error}`);
    assert.equal(parsed.format, "herdr");
  }

  assert.equal(filterThemePresets(THEME_PRESETS, { mode: "light" }).length, 3);
  assert.equal(filterThemePresets(THEME_PRESETS, { mode: "dark" }).length, 6);
  assert.equal(filterThemePresets(THEME_PRESETS, { query: "gentleman" }).length, 2);

  // Import Gentle GPUI / Pi vars JSON format
  const gentleParsed = parseImportedThemeJson(
    JSON.stringify({
      name: "Gentleman-Custom",
      vars: { bg: "#060407", bgPanel: "#100a0f", text: "#f6eff3", accent: "#ff4f9a", border: "#563040" },
      colors: { accent: "accent", border: "border" },
    }),
  );
  assert.equal(gentleParsed.ok, true);
  assert.equal(gentleParsed.format, "gentle-gpui");
  assert.equal(gentleParsed.theme.colors.accent, "#ff4f9a");

  // Reject invalid JSON safely
  assert.equal(parseImportedThemeJson("{broken").ok, false);
  assert.equal(parseImportedThemeJson("{}").ok, false);

  // Live accent override + export round-trip
  const overridden = applyThemeColorOverrides(gentleParsed.theme, { accent: "#6aa9ff" });
  assert.equal(overridden.colors.accent, "#6aa9ff");
  const exported = serializeThemeForExport(overridden, "Exported");
  const roundTrip = parseImportedThemeJson(exported);
  assert.equal(roundTrip.ok, true);
  assert.equal(roundTrip.theme.colors.accent, "#6aa9ff");

  // Settings navigation exposes `appearance.themes`
  const appearanceGroup = SETTINGS_CATEGORIES.find((g) => g.id === "appearance");
  assert.equal(appearanceGroup.items.some((i) => i.id === "appearance.themes"), true);
  assert.equal(filterSettingsCategories("paleta").length, 1);
});

test("TMH-35 Unit 3: reconstructed CHANGELOG.md and Thiscloud Center style changelog-model parse bundled & GitHub releases", async () => {
  const {
    CHANGELOG_PRODUCTS,
    THISCLOUD_MOD_CHANGELOG,
    parseGitHubReleasesToChangelog,
    buildChangelogViewModel,
  } = await import("../../../mods/thiscloud-gentle-panel/features/settings/changelog-model.js");
  const { SETTINGS_CATEGORIES } = await import("../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-model.js");

  const pkg = JSON.parse(fs.readFileSync(new URL("../../../package.json", import.meta.url), "utf8"));
  const changelogMd = fs.readFileSync(new URL("../../../CHANGELOG.md", import.meta.url), "utf8");
  assert.match(changelogMd, new RegExp(`## \\[${pkg.version.replace(/\./g, "\\.")}\\]`));
  assert.match(changelogMd, /## \[0\.10\.0\]/);
  assert.match(changelogMd, /## \[0\.9\.0\]/);
  assert.match(changelogMd, /## \[0\.8\.0\]/);
  assert.match(changelogMd, /## \[0\.7\.0\]/);
  assert.match(changelogMd, /## \[0\.6\.3\]/);
  assert.match(changelogMd, /## \[0\.6\.2\]/);
  assert.match(changelogMd, /## \[0\.6\.1\]/);
  assert.match(changelogMd, /## \[0\.6\.0\]/);
  assert.match(changelogMd, /## \[0\.5\.0\]/);
  assert.match(changelogMd, /## \[0\.1\.0\]/);
  assert.equal(THISCLOUD_MOD_CHANGELOG.length >= 13, true);
  assert.equal(THISCLOUD_MOD_CHANGELOG[0].version, pkg.version);
  for (const entry of THISCLOUD_MOD_CHANGELOG) {
    assert.equal(typeof entry.title === "string" && entry.title.trim().length > 0, true, `Release ${entry.version} must define a non-empty title`);
  }
  assert.equal(CHANGELOG_PRODUCTS.map((p) => p.id).includes("thiscloud-mod"), true);
  assert.equal(CHANGELOG_PRODUCTS.map((p) => p.id).includes("pi"), true);

  // Bundled Thiscloud Mod view model marks current running release and maps kind labels
  const modVm = buildChangelogViewModel({ productId: "thiscloud-mod" });
  assert.equal(modVm.runningVersion, pkg.version);
  assert.equal(modVm.releases[0].mark, "running");
  assert.ok(["Nuevo", "Corrección", "Cambio", "Quitado"].includes(modVm.releases[0].modules[0].items[0].kindLabel));
  const rel0110 = modVm.releases.find((r) => r.version === "0.11.0");
  assert.equal(rel0110?.modules[0].items[0].kindLabel, "Nuevo");
  const rel070 = modVm.releases.find((r) => r.version === "0.7.0");
  assert.equal(rel070?.modules[0].items[0].kindLabel, "Quitado");

  // GitHub releases parser + newer mark detection
  const parsedReleases = parseGitHubReleasesToChangelog(
    [
      {
        tag_name: "v1.11.0",
        name: "Pi 1.11.0",
        published_at: "2026-12-15T12:00:00Z",
        body: "- feat: add new streaming API\n- fix: prevent memory leak on reconnect\n",
      },
    ],
    "Pi",
  );
  assert.equal(parsedReleases.length, 1);
  assert.equal(parsedReleases[0].version, "1.11.0");
  assert.equal(parsedReleases[0].modules[0].items[0].kind, "added");
  assert.equal(parsedReleases[0].modules[0].items[1].kind, "fixed");

  const piVm = buildChangelogViewModel({
    productId: "pi",
    installedVersions: { pi: "1.10.0" },
    remoteByProduct: { pi: parsedReleases },
  });
  assert.equal(piVm.newerVersion, "1.11.0");
  assert.equal(piVm.releases[0].mark, "newer");

  // GitHub commits fallback parser
  const parsedCommits = parseGitHubReleasesToChangelog(
    [
      { sha: "abcdef123456", commit: { message: "security: tighten token handling", author: { date: "2026-12-15T10:00:00Z" } } },
    ],
    "Gentle Shell",
  );
  assert.equal(parsedCommits.length, 1);
  assert.equal(parsedCommits[0].modules[0].items[0].kind, "security");

  const updatesGroup = SETTINGS_CATEGORIES.find((g) => g.id === "updates");
  assert.equal(updatesGroup.items.some((i) => i.id === "updates.changelog"), true);
});

test("TMH-36: openStackUpdateLog avoids overlay width/height clipping, wires Escape + x.svg close, and streams EOF live", () => {
  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  const viewerSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/files/file-viewer-view.js", import.meta.url),
    "utf8",
  );
  const settingsViewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url),
    "utf8",
  );
  const modelSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/settings/stack-updates-model.js", import.meta.url),
    "utf8",
  );

  // 1. openStackUpdateLog MUST NOT pass width/height to openOverlay (caused right-side header clipping)
  const openLogMatch = mainSrc.match(/openStackUpdateLog\(logPath\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(openLogMatch, "openStackUpdateLog method should exist");
  assert.doesNotMatch(openLogMatch[0], /\bwidth\s*:/, "openOverlay must not set explicit width");
  assert.doesNotMatch(openLogMatch[0], /\bheight\s*:/, "openOverlay must not set explicit height");
  assert.match(openLogMatch[0], /followTail:\s*true/);
  assert.match(openLogMatch[0], /readOnlyLog:\s*true/);

  // 2. File viewer close button uses x.svg + Escape action binding for ThiscloudFileViewer (> Editor / Input)
  assert.match(viewerSrc, /id\("file-viewer-close"\)[\s\S]*?icons\/x\.svg/);
  assert.match(viewerSrc, /\.key_context\("ThiscloudFileViewer"\)/);
  assert.match(viewerSrc, /\.on_action\("thiscloud_file_viewer_close"/);
  assert.match(mainSrc, /context:\s*"ThiscloudFileViewer > Editor"/);
  assert.match(viewerSrc, /id:\s*"file-viewer-follow-tail"/);
  assert.match(viewerSrc, /id\("file-viewer-log-stream"\)[\s\S]*?\.overflow_y_scrollbar\(\)[\s\S]*?\.track_scroll\(logScroll\)/);
  assert.match(mainSrc, /scrollFileViewerLogToEof\(/);
  assert.match(mainSrc, /loadFileViewerLogStream\(/);

  // 3. Inline live update console streams up to 200 lines with ScrollHandle + EOF auto-scroll
  assert.match(modelSrc, /\.slice\(-200\)/);
  assert.match(settingsViewSrc, /id\("settings-updates-follow-eof-btn"\)/);
  assert.match(settingsViewSrc, /id\("settings-updates-live-log"\)[\s\S]*?\.overflow_y_scrollbar\(\)[\s\S]*?\.track_scroll\(updateLogScroll\)/);
  assert.doesNotMatch(settingsViewSrc, /recentLogLines\.slice\(-12\)/);
  assert.match(mainSrc, /scrollSettingsUpdateLogToEof\(/);
  assert.match(mainSrc, /sm\.updateLogScroll\.scroll_to_item/);
});

test("TMH-37: github-client-model parses gh auth status, ETag/304/rate-limit headers, cache TTL, and 60 vs 5.000 error notice", async () => {
  const {
    parseGhAuthStatus,
    parseHttpResponseWithHeaders,
    isGithubCacheFresh,
    upsertGithubCacheEntry,
    buildGithubErrorNotice,
  } = await import("../../../mods/thiscloud-gentle-panel/features/settings/github-client-model.js");

  const loggedIn = parseGhAuthStatus(
    "github.com\n  ✓ Logged in to github.com account mdesantis1984 (GH_TOKEN)\n",
    "",
    0,
  );
  assert.equal(loggedIn.ghInstalled, true);
  assert.equal(loggedIn.loggedIn, true);
  assert.equal(loggedIn.account, "mdesantis1984");
  assert.equal(loggedIn.rateLimitPerHour, 5000);

  const loggedOut = parseGhAuthStatus("", "You are not logged into any GitHub hosts.", 1);
  assert.equal(loggedOut.ghInstalled, true);
  assert.equal(loggedOut.loggedIn, false);
  assert.equal(loggedOut.rateLimitPerHour, 60);

  const missingGh = parseGhAuthStatus("", "ENOENT: gh not found", 127);
  assert.equal(missingGh.ghInstalled, false);
  assert.equal(missingGh.loggedIn, false);

  const resp200 = parseHttpResponseWithHeaders(
    'HTTP/2.0 200 OK\r\nEtag: W/"abc123"\r\nX-RateLimit-Limit: 5000\r\nX-RateLimit-Remaining: 4999\r\n\r\n[{"tag_name":"v1.0.0"}]',
  );
  assert.equal(resp200.status, 200);
  assert.equal(resp200.etag, 'W/"abc123"');
  assert.equal(resp200.rateLimitRemaining, 4999);
  assert.equal(resp200.isRateLimited, false);
  assert.equal(resp200.body, '[{"tag_name":"v1.0.0"}]');

  const resp304 = parseHttpResponseWithHeaders('HTTP/2.0 304 Not Modified\r\nEtag: "abc123"\r\n\r\n');
  assert.equal(resp304.status, 304);
  assert.equal(resp304.etag, '"abc123"');

  const resp403 = parseHttpResponseWithHeaders(
    'HTTP/1.1 301 Moved Permanently\r\nLocation: https://api.github.com/x\r\n\r\nHTTP/2.0 403 Forbidden\r\nX-RateLimit-Remaining: 0\r\nX-RateLimit-Reset: 1799999999\r\n\r\n{"message":"API rate limit exceeded"}',
  );
  assert.equal(resp403.status, 403);
  assert.equal(resp403.isRateLimited, true);
  assert.equal(resp403.rateLimitReset, 1799999999);

  const now = 1_700_000_000_000;
  const cache = upsertGithubCacheEntry({}, "k1", { etag: '"e1"', body: "[]", fetchedAt: now, source: "gh" }, 2);
  assert.equal(isGithubCacheFresh(cache.k1, 60_000, now + 30_000), true);
  assert.equal(isGithubCacheFresh(cache.k1, 60_000, now + 90_000), false);

  const notice = buildGithubErrorNotice({
    productLabel: "Gentle Shell",
    rateLimited: true,
    rateLimitReset: Math.floor((now + 12 * 60_000) / 1000),
    authStatus: loggedOut,
    nowMs: now,
  });
  assert.match(notice.title, /Gentle Shell/);
  assert.match(notice.reason, /60 por hora/);
  assert.match(notice.explanation, /60 requests/);
  assert.match(notice.explanation, /5\.000 requests/);
  assert.equal(notice.needsLogin, true);
  assert.equal(notice.ghInstalled, true);
});

test("TMH-37: Settings restyling splits Integrations and Herdr/Mod pages, adds dismiss X on finished update card, and wires gh api + ETag", async () => {
  const { SETTINGS_CATEGORIES } = await import("../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-model.js");
  const integrationsGroup = SETTINGS_CATEGORIES.find((g) => g.id === "integrations");
  assert.ok(integrationsGroup, "Integrations sidebar group should exist");
  assert.equal(integrationsGroup.items.some((i) => i.id === "integrations.install"), true);

  const updatesGroup = SETTINGS_CATEGORIES.find((g) => g.id === "updates");
  assert.equal(updatesGroup.items.some((i) => i.id === "updates.stack"), true);
  assert.equal(updatesGroup.items.some((i) => i.id === "updates.herdr"), true);
  assert.equal(updatesGroup.items.some((i) => i.id === "updates.changelog"), true);

  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url),
    "utf8",
  );
  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(viewSrc, /id\("settings-updates-dismiss-run-btn"\)/);
  assert.match(viewSrc, /id\("settings-updates-herdr-page"\)/);
  assert.match(viewSrc, /id\("settings-integrations-install-page"\)/);
  assert.match(viewSrc, /id\("settings-changelog-error-box"\)/);
  assert.match(viewSrc, /id:\s*"settings-changelog-error-login-btn"/);
  assert.match(viewSrc, /id:\s*"settings-module-github-cli"/);
  assert.match(mainSrc, /fetchGithubApi\(/);
  assert.match(mainSrc, /If-None-Match:/);
  assert.match(mainSrc, /probeGithubAuthStatus\(/);
  assert.match(mainSrc, /handleDismissStackUpdateRun\(/);
});

test("TMH-38: typography-model and resolveTypographyStack manage live UI/mono fonts, sizes, catalog filtering, and Settings pickers", async () => {
  const {
    DEFAULT_GENTLE_TYPOGRAPHY,
    normalizeTypographyPrefs,
    scaleTypographyMetrics,
    buildFontOptionsCatalog,
    resolveTypographyStack,
    UI_FONT_SIZE_LIMITS,
    MONO_FONT_SIZE_LIMITS,
  } = await import("../../../mods/thiscloud-gentle-panel/features/settings/typography-model.js");

  const clamped = normalizeTypographyPrefs({
    uiFont: "  Inter  ",
    monoFont: "JetBrains Mono",
    uiFontSize: 99,
    monoFontSize: 4,
  });
  assert.equal(clamped.uiFont, "Inter");
  assert.equal(clamped.monoFont, "JetBrains Mono");
  assert.equal(clamped.uiFontSize, UI_FONT_SIZE_LIMITS.max);
  assert.equal(clamped.monoFontSize, MONO_FONT_SIZE_LIMITS.min);

  const scaled = scaleTypographyMetrics(DEFAULT_GENTLE_TYPOGRAPHY, 16);
  assert.ok(scaled.pageTitle > DEFAULT_GENTLE_TYPOGRAPHY.pageTitle);
  assert.ok(scaled.kvValue > DEFAULT_GENTLE_TYPOGRAPHY.kvValue);

  const hostFonts = ["DejaVu Sans", "Inter", "IBM Plex Sans", "JetBrains Mono", "Lilex", "Ubuntu Mono", "Comic Neue"];
  const uiCatalog = buildFontOptionsCatalog(hostFonts, "ui", "");
  assert.equal(uiCatalog[0].name, "IBM Plex Sans");
  assert.equal(uiCatalog[1].name, "Inter");
  assert.equal(uiCatalog.some((f) => f.name === "JetBrains Mono"), false, "UI catalog should exclude mono fonts when unfiltered");

  const monoCatalog = buildFontOptionsCatalog(hostFonts, "mono", "");
  assert.equal(monoCatalog[0].name, "Lilex");
  assert.equal(monoCatalog[1].name, "JetBrains Mono");
  assert.equal(monoCatalog.some((f) => f.name === "Ubuntu Mono"), true);
  assert.equal(buildFontOptionsCatalog(hostFonts, "mono", "jet").length, 1);

  const resolved = resolveTypographyStack(hostFonts, {
    uiFont: "Inter",
    monoFont: "JetBrains Mono",
    uiFontSize: 16,
    monoFontSize: 18,
  });
  assert.equal(resolved.uiFont, "Inter");
  assert.equal(resolved.monoFont, "JetBrains Mono");
  assert.equal(resolved.uiFontSize, 16);
  assert.equal(resolved.monoFontSize, 18);
  assert.equal(resolved.isCustomUiFont, true);
  assert.equal(resolved.isCustomMonoFont, true);
  assert.ok(resolved.typeScale.cardTitle > DEFAULT_GENTLE_TYPOGRAPHY.cardTitle);

  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url),
    "utf8",
  );
  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  const layoutRaw = fs.readFileSync(
    new URL("../../../presets/layouts/thiscloud-herdr.json", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(layoutRaw, /"ui_font":\s*"IBM Plex Sans"/, "layout must not hardcode ui_font over settings.json");
  assert.match(viewSrc, /id:\s*"settings-ui-font-inc"/);
  assert.match(viewSrc, /id:\s*"settings-change-ui-font-btn"/);
  assert.match(viewSrc, /id:\s*"settings-change-mono-font-btn"/);
  assert.match(viewSrc, /id:\s*"settings-typography-reset-btn"/);
  assert.match(mainSrc, /handleUpdateTypographyPrefs\(/);
  assert.match(mainSrc, /handleAdjustUiFontSize\(/);
  assert.match(mainSrc, /handleResetTypographyPrefs\(/);
});

test("TMH-39: official third-party brand icons exist on disk, normalize cleanly, and wire into Integrations, Updates, Providers, and side-rail card", async () => {
  const { BRAND_ICONS, isRasterIconPath, resolveBrandIcon } = await import(
    "../../../mods/thiscloud-gentle-panel/shared/ui/brand-icons-model.js"
  );

  const attributionPath = new URL(
    "../../../mods/thiscloud-gentle-panel/icons/brands/ATTRIBUTION.md",
    import.meta.url,
  );
  const attributionText = fs.readFileSync(attributionPath, "utf8");

  // Every registered official brand asset exists on disk, is valid, and is documented
  const uniquePaths = new Set(Object.values(BRAND_ICONS).map((b) => b.path));
  assert.ok(uniquePaths.size >= 30, "expected >= 30 official brand icons");
  for (const relPath of uniquePaths) {
    const absPath = new URL(`../../../${relPath}`, import.meta.url);
    assert.equal(fs.existsSync(absPath), true, `missing brand icon: ${relPath}`);
    const fileName = relPath.split("/").pop();
    assert.ok(attributionText.includes(fileName), `missing attribution entry for ${fileName}`);
    const buf = fs.readFileSync(absPath);
    if (isRasterIconPath(relPath)) {
      // Valid PNG magic header
      assert.equal(buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), true, `invalid PNG: ${relPath}`);
    } else {
      const svgText = buf.toString("utf8");
      assert.match(svgText, /^<svg\b[^>]*viewBox="[^"]+"[^>]*fill="currentColor"/, `unnormalized SVG: ${relPath}`);
      assert.doesNotMatch(svgText, /height="1em"/, `1em height must be stripped for GPUI: ${relPath}`);
    }
  }

  // Integrations, ecosystem apps, and major AI providers resolve to official marks
  const expectedMappings = [
    ["gentle-stack", "gentle-shell.png"],
    ["gentle-shell", "gentle-shell.png"],
    ["engram", "engram.png"],
    ["pi-standalone", "pi.png"],
    ["pi", "pi.png"],
    ["herdr", "herdr.png"],
    ["github", "github.svg"],
    ["gh", "github.svg"],
    ["github-copilot", "github-copilot.svg"],
    ["agy-cli", "antigravity.png"],
    ["agy-account", "antigravity.png"],
    ["Antigravity CLI", "antigravity.png"],
    ["anthropic", "anthropic.svg"],
    ["openai", "openai.svg"],
    ["openai-codex", "openai.svg"],
    ["google", "google.svg"],
    ["google-ai-ultra", "google-gemini.svg"],
    ["xai", "xai.svg"],
    ["mistral", "mistral.svg"],
    ["deepseek", "deepseek.svg"],
    ["groq", "groq.svg"],
    ["openrouter", "openrouter.svg"],
    ["huggingface", "huggingface.svg"],
    ["nvidia", "nvidia.svg"],
    ["meta", "meta.svg"],
    ["vercel-ai-gateway", "vercel.svg"],
    ["cloudflare-workers-ai", "cloudflare.svg"],
    ["amazon-bedrock", "bedrock.svg"],
    ["azure", "azure.svg"],
    ["moonshotai", "moonshot.svg"],
    ["kimi-coding", "kimi.svg"],
    ["qwen-token-plan", "qwen.svg"],
    ["xiaomi-token-plan-ams", "xiaomi.svg"],
    ["minimax", "minimax.svg"],
    ["together", "together.svg"],
    ["fireworks", "fireworks.svg"],
    ["cerebras", "cerebras.svg"],
    ["zai-coding-cn", "zai.svg"],
  ];
  for (const [key, expectedFile] of expectedMappings) {
    const resolved = resolveBrandIcon(key);
    assert.ok(resolved, `expected official brand icon for ${key}`);
    assert.equal(resolved.path.endsWith(`/${expectedFile}`), true, `${key} -> expected ${expectedFile}, got ${resolved.path}`);
  }
  assert.equal(resolveBrandIcon("thiscloud-mod"), null);
  assert.equal(resolveBrandIcon("unknown-vendor-xyz"), null);

  // Views wire resolveBrandIcon + renderGentleIcon instead of generic icons / emoji
  const settingsViewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url),
    "utf8",
  );
  const providersViewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/providers/providers-modal-view.js", import.meta.url),
    "utf8",
  );
  const integrationsCardSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/integrations/integrations-view.js", import.meta.url),
    "utf8",
  );
  assert.match(settingsViewSrc, /resolveBrandIcon\("gentle-shell"\)/);
  assert.match(settingsViewSrc, /resolveBrandIcon\("pi"\)/);
  assert.match(settingsViewSrc, /resolveBrandIcon\("github"\)/);
  assert.match(settingsViewSrc, /resolveBrandIcon\("herdr"\)/);
  assert.match(providersViewSrc, /resolveBrandIcon\(providerId\)/);
  assert.match(providersViewSrc, /renderGentleIcon\(brand\.path/);
  assert.match(integrationsCardSrc, /resolveBrandIcon\(item\.id\)/);
  assert.doesNotMatch(integrationsCardSrc, /🧠/, "Engram row must use official logo, not emoji");
});

test("TMH-46 S3: buildComposerModel reads context.window ?? context.contextWindow and desktop-feed/v1 review.state", () => {
  const legacyCtxModel = buildComposerModel({
    context: { percent: 15, tokens: 30000, contextWindow: 200000 },
    review: { state: "reviewing", label: "Reviewing", scope: "HEAD" },
  });
  assert.equal(legacyCtxModel.context.windowTokens, 200000);
  assert.equal(legacyCtxModel.context.windowLabel, "200k");
  assert.equal(legacyCtxModel.reviewMode.enabled, true);

  const inactiveReviewModel = buildComposerModel({
    context: { percent: 10, tokens: 10000, window: 100000 },
    review: { state: "off", label: "Off", scope: "global" },
  });
  assert.equal(inactiveReviewModel.reviewMode.enabled, false);
});

test("TMH-40: changelog uses semver + stackUpdatesState consistency and resolves active main-channel gentle-ai binary", async () => {
  const {
    stripProductVersionPrefix,
    compareSemver,
    buildChangelogViewModel,
  } = await import("../../../mods/thiscloud-gentle-panel/features/settings/changelog-model.js");
  const { resolveActiveGentleAiBinary } = await import("../../../runtime/bootstrap.mjs");
  const { resolveActiveGentleAiBinary: resolveUpdaterGentleAi } = await import("../../../runtime/herdr-stack-updater.mjs");

  assert.equal(stripProductVersionPrefix("engram 3.7.3-main.b5356a1"), "3.7.3-main.b5356a1");
  assert.equal(
    stripProductVersionPrefix("gentle-ai 5.3.1-0.20261212221917-16285a75b005"),
    "5.3.1-0.20261212221917-16285a75b005",
  );
  assert.equal(compareSemver("3.7.2", "3.7.3-main.b5356a1"), -1);
  assert.equal(compareSemver("5.3.0", "5.3.1-0.20261212221917-16285a75b005"), -1);
  assert.equal(compareSemver("5.3.0", "5.3.0-main.c8048b4213e9"), 0);
  assert.equal(compareSemver("5.3.0", "5.1.0"), 1);

  // Engram on 3.7.3-main must NEVER mark older release 3.7.2 as newer (with or without stackUpdatesState)
  const engramVmNoState = buildChangelogViewModel({
    productId: "engram",
    installedVersions: { engram: "engram 3.7.3-main.b5356a1" },
    remoteByProduct: {
      engram: [{ version: "3.7.2", date: "2026-11-14", dateLabel: "14 nov 2026", title: "Engram v3.7.2", modules: [] }],
    },
  });
  assert.equal(engramVmNoState.runningVersion, "3.7.3-main.b5356a1");
  assert.equal(engramVmNoState.newerVersion, null);
  assert.equal(engramVmNoState.releases[0].mark, null);

  // Gentle AI up to date on main agrees 100% with Actualizaciones even if latest GitHub release is 5.3.0
  const aiUpToDateVm = buildChangelogViewModel({
    productId: "gentle-ai",
    installedVersions: { "gentle-ai": "gentle-ai 5.3.1-0.20261212221917-16285a75b005" },
    remoteByProduct: {
      "gentle-ai": [{ version: "5.3.0", date: "2026-12-10", dateLabel: "10 dic 2026", title: "v5.3.0", modules: [] }],
    },
    stackUpdatesState: {
      gentleAiCommit: "16285a75b0058a8adbd56e2a3d1b26292ead7a04",
      latestGentleAiSha: "16285a75b0058a8adbd56e2a3d1b26292ead7a04",
    },
  });
  assert.equal(aiUpToDateVm.runningVersion, "5.3.1-0.20261212221917-16285a75b005");
  assert.equal(aiUpToDateVm.channelUpToDate, true);
  assert.equal(aiUpToDateVm.newerVersion, null);
  assert.equal(aiUpToDateVm.releases[0].mark, null);

  // When main genuinely has a newer commit, Novedades surfaces the update consistently with Actualizaciones
  const aiOutdatedVm = buildChangelogViewModel({
    productId: "gentle-ai",
    installedVersions: { "gentle-ai": "5.3.1-0.20261212221917-16285a75b005" },
    remoteByProduct: {
      "gentle-ai": [{ version: "5.3.0", date: "2026-12-10", dateLabel: "10 dic 2026", title: "v5.3.0", modules: [] }],
    },
    stackUpdatesState: {
      gentleAiCommit: "16285a75b0058a8adbd56e2a3d1b26292ead7a04",
      latestGentleAiSha: "9999999999999999999999999999999999999999",
    },
  });
  assert.equal(aiOutdatedVm.channelUpToDate, false);
  assert.equal(aiOutdatedVm.newerVersion, "main (999999999999)");

  // Non-stack product (Pi) with real semver update still marks newer cleanly
  const piNewerVm = buildChangelogViewModel({
    productId: "pi",
    installedVersions: { pi: "1.9.0" },
    remoteByProduct: {
      pi: [{ version: "1.10.0", date: "2026-12-12", dateLabel: "12 dic 2026", title: "Pi v1.10.0", modules: [] }],
    },
  });
  assert.equal(piNewerVm.newerVersion, "1.10.0");
  assert.equal(piNewerVm.releases[0].mark, "newer");

  // Active main-channel gentle-ai binary resolution & path traversal guard
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "tmh40-home-"));
  try {
    const commit = "16285a75b0058a8adbd56e2a3d1b26292ead7a04";
    const binDir = path.join(tmpHome, ".pi", "gentle-ai", "main", "gentle-ai", commit);
    fs.mkdirSync(binDir, { recursive: true });
    const binPath = path.join(binDir, "gentle-ai");
    fs.writeFileSync(binPath, "#!/bin/sh\necho gentle-ai 5.3.1\n", { mode: 0o755 });
    fs.writeFileSync(
      path.join(tmpHome, ".pi", "gentle-ai", "channel.json"),
      JSON.stringify({ channel: "main", gentleAiCommit: commit }),
    );
    assert.equal(resolveActiveGentleAiBinary(tmpHome), binPath);
    assert.equal(resolveUpdaterGentleAi(tmpHome), binPath);

    // Malicious / non-hex commit falls back safely to PATH
    fs.writeFileSync(
      path.join(tmpHome, ".pi", "gentle-ai", "channel.json"),
      JSON.stringify({ channel: "main", gentleAiCommit: "../../etc/passwd" }),
    );
    assert.equal(resolveActiveGentleAiBinary(tmpHome), "gentle-ai");
    assert.equal(resolveUpdaterGentleAi(tmpHome), "gentle-ai");
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }

  // Wiring contract in main.js & settings-modal-view.js
  const mainSrc = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  const settingsSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-view.js", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(mainSrc, /\?\.local\?\.gentleAiVersion/, "main.js must read top-level stackUpdatesState.gentleAiVersion");
  assert.match(settingsSrc, /stackUpdatesState:\s*state\?\.stackUpdatesState/);
});

test("TMH-44: live UI font scaling helpers, tabs typography resolver, and zero hardcoded text_size in core shells", async () => {
  const {
    scaleUiFontSize,
    createUiFontScaler,
    resolveUiFontScaler,
    resolveTypographyStack,
    UI_FONT_SIZE_LIMITS,
  } = await import("../../../mods/thiscloud-gentle-panel/features/settings/typography-model.js");
  const { resolveTabsTypography } = await import("../../../mods/thiscloud-tabs/ui/typography.js");

  // Identity at 13 px baseline
  assert.equal(scaleUiFontSize(11.5, UI_FONT_SIZE_LIMITS.default), 11.5);
  assert.equal(scaleUiFontSize(13.2, 13), 13.2);
  // Proportional scaling with 0.5 px rounding and floor
  assert.equal(scaleUiFontSize(11.5, 16), 14);
  assert.equal(scaleUiFontSize(13, 20), 20);
  assert.equal(scaleUiFontSize(9.5, 10), 8);
  assert.equal(scaleUiFontSize(9.5, 10, { min: 7.5 }), 7.5);
  assert.equal(scaleUiFontSize("bad", 16), 16);

  const scaler16 = createUiFontScaler(16);
  assert.equal(scaler16(12), 15);
  assert.equal(resolveUiFontScaler({ sz: scaler16 })(12), 15);
  assert.equal(resolveUiFontScaler({ uiFontSize: 16 })(12), 15);
  assert.equal(resolveUiFontScaler(null)(12), 12);

  const stack16 = resolveTypographyStack(["Noto Sans", "Lilex"], { uiFont: "Noto Sans", uiFontSize: 16 });
  assert.equal(typeof stack16.sz, "function");
  assert.equal(stack16.sz(11.5), 14);
  assert.equal(stack16.sz(13), 16);

  // thiscloud-tabs typography resolver honors shared prefs over settings and scales sizes
  const tabsFromShared = resolveTabsTypography(
    { uiFont: "Noto Sans", uiFontSize: 16 },
    { ui_font: "IBM Plex Sans", ui_font_size: 13 },
  );
  assert.equal(tabsFromShared.uiFont, "Noto Sans");
  assert.equal(tabsFromShared.uiFontSize, 16);
  assert.equal(tabsFromShared.sz(12.5), 15.5);

  const tabsFallback = resolveTabsTypography(null, { ui_font: "Inter", ui_font_size: 15 });
  assert.equal(tabsFallback.uiFont, "Inter");
  assert.equal(tabsFallback.uiFontSize, 15);
  assert.equal(tabsFallback.sz(13), 15);

  // Static guard: NO mod view anywhere may hardcode raw numeric `.text_size(12)` literals
  const walkModJs = (dir) => {
    const out = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walkModJs(full));
      else if (ent.isFile() && ent.name.endsWith(".js")) out.push(full);
    }
    return out;
  };
  const { fileURLToPath } = await import("node:url");
  const modsRoot = fileURLToPath(new URL("../../../mods", import.meta.url));
  const modJsFiles = walkModJs(modsRoot);
  assert.ok(modJsFiles.length >= 25, "expected full mod JS surface to be audited");
  for (const absPath of modJsFiles) {
    const src = fs.readFileSync(absPath, "utf8");
    const rel = path.relative(modsRoot, absPath);
    assert.doesNotMatch(src, /\.text_size\(\s*\d+(?:\.\d+)?\s*\)/, `mods/${rel} must scale text_size via sz(...) or typeScale`);
  }
});

test("TMH-47 S11: composer drafts (text, attachments, selection) are isolated per terminal/tab across session switches", () => {
  const keyA = resolveComposerDraftKey({ terminal: "t2h", pane: "p1", cwd: "/repo/HomeLab" });
  const keyB = resolveComposerDraftKey({ terminal: "t2f", pane: "p2", cwd: "/repo/HomeLab" });
  const keyC = resolveComposerDraftKey({ terminal: "t2b", pane: "p3", cwd: "/repo/Thiscloud Center" });
  assert.notEqual(keyA, keyB, "two terminals sharing the same cwd must have distinct draft keys");
  assert.notEqual(keyA, keyC);
  assert.equal(resolveComposerDraftKey({ pane: "p9", cwd: "/workspace/sample" }), "pane:p9");
  assert.equal(resolveComposerDraftKey({ cwd: "/workspace/sample" }), "cwd:/workspace/sample");
  assert.equal(resolveComposerDraftKey({}), null);

  const drafts = new Map();
  const att = [{ id: "att-1", kind: "image", name: "ref.png" }];
  saveComposerDraft(drafts, keyA, { text: "Borrador de Luna Reyes", attachments: att, selectedRange: { start: 22, end: 22 } });
  // Mutating caller's array must not mutate stored draft
  att.push({ id: "att-2", kind: "image", name: "leak.png" });

  // Switching to tab C (empty) returns a clean empty draft
  const draftC = loadComposerDraft(drafts, keyC);
  assert.equal(draftC.text, "");
  assert.deepEqual(draftC.attachments, []);
  assert.deepEqual(draftC.selectedRange, { start: 0, end: 0 });

  // Switching back to tab A restores its exact draft & attachments
  const draftA = loadComposerDraft(drafts, keyA);
  assert.equal(draftA.text, "Borrador de Luna Reyes");
  assert.equal(draftA.attachments.length, 1);
  assert.equal(draftA.attachments[0].id, "att-1");
  assert.deepEqual(draftA.selectedRange, { start: 22, end: 22 });

  // Saving an empty draft cleans up the key
  saveComposerDraft(drafts, keyA, { text: "", attachments: [] });
  assert.equal(drafts.has(keyA), false);

  const mainSrc = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /resolveComposerDraftKey/);
  assert.match(mainSrc, /saveComposerDraft/);
  assert.match(mainSrc, /loadComposerDraft/);
  assert.match(mainSrc, /syncComposerDraftForContext/);

  // GPUI forbids mutating TextareaState (set_value / set_selected_range) synchronously during render().
  // syncComposerDraftForContext is invoked from render(), so widget mutations MUST be deferred via cx.timer.after(0, ...).
  const syncFnMatch = mainSrc.match(/syncComposerDraftForContext\([\s\S]*?\n  \}\n/);
  assert.ok(syncFnMatch, "expected syncComposerDraftForContext method in main.js");
  const syncFnBody = syncFnMatch[0];
  const timerIdx = syncFnBody.indexOf("timer.after(");
  assert.ok(timerIdx !== -1, "syncComposerDraftForContext must defer widget mutations via cx.timer.after(...)");
  const beforeTimer = syncFnBody.slice(0, timerIdx);
  assert.doesNotMatch(beforeTimer, /composerInput\.set_value\(/, "must not call set_value synchronously during render");
  assert.doesNotMatch(beforeTimer, /composerInput\.set_selected_range\(/, "must not call set_selected_range synchronously during render");
  assert.match(syncFnBody, /composerDraftApplySeq/, "must guard deferred draft sync against rapid tab switches");
  assert.match(syncFnBody, /set_selected_range\(\s*\{\s*start\b/, "Herdr set_selected_range expects a { start, end } object, not positional args");
});

test("TMH-47 S12: composer supports followUp queueing and steer sending while working without hiding stop button", () => {
  const fuAction = buildMultimodalSubmitAction("sess-1", "Seguimos luego", [], "2026-12-18T00:00:00Z", "act_fu1", "followUp");
  assert.ok(fuAction);
  assert.equal(fuAction.deliverAs, "followUp");

  const defAction = buildMultimodalSubmitAction("sess-1", "Ahora", [], "2026-12-18T00:00:00Z", "act_st1");
  assert.equal(defAction.deliverAs, "steer");

  const viewSrc = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js", import.meta.url), "utf8");
  assert.match(viewSrc, /composer-followup-btn/);
  assert.match(viewSrc, /composer-stop-btn/);
  assert.match(viewSrc, /onQueueFollowUp/);
  assert.match(viewSrc, /thiscloud_composer_followup/);
  assert.match(viewSrc, /compactWorkingActions/, "working+canSend must use compact toolbar spacing so +Cola, Send, and Stop never clip on narrow panes");
  assert.match(viewSrc, /!compactWorkingActions\s*&&\s*Boolean\(mascot\?\.active\)/, "must suppress redundant working pill when +Cola/Send/Stop trio is shown");

  const mainSrc = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /alt-enter/);
  assert.match(mainSrc, /thiscloud_composer_followup/);
  assert.match(mainSrc, /deliverAs:\s*"followUp"/);
});

test("Modal onClose regression: profilesModal and effortPopover never reference undefined sm / settingsModal", () => {
  const mainSrc = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  const renderIdx = mainSrc.indexOf("  render(cx) {");
  assert.ok(renderIdx !== -1, "expected render(cx) method in main.js");
  const renderSrc = mainSrc.slice(renderIdx);
  const extractBranch = (propName) => {
    const startRe = new RegExp(`if \\(this\\.${propName}\\) \\{[\\s\\S]*?\\n    \\}\\n`);
    const match = renderSrc.match(startRe);
    assert.ok(match, `expected render branch for this.${propName}`);
    return match[0];
  };

  for (const propName of [
    "profilesModal",
    "effortPopover",
    "providersModal",
    "planLimitsPopover",
    "usageModal",
    "contextPopover",
    "modelPickerPopover",
    "diffInspector",
    "fileViewer",
  ]) {
    const body = extractBranch(propName);
    assert.doesNotMatch(
      body,
      /\bsm\./,
      `this.${propName} render branch must never reference undefined 'sm.'`,
    );
    assert.doesNotMatch(
      body,
      /this\.settingsModal\s*=\s*null/,
      `this.${propName} render branch must never clear this.settingsModal`,
    );
  }

  const profilesBranch = extractBranch("profilesModal");
  assert.match(profilesBranch, /onClose:\s*\(\)\s*=>\s*\{[\s\S]*?closeOverlay\(props\(\)\.overlay\)/);
  const effortBranch = extractBranch("effortPopover");
  assert.match(effortBranch, /onClose:\s*\(\)\s*=>\s*\{?[\s\S]*?closeOverlay\(props\(\)\.overlay\)/);
});

test("TMH-51: Review Mode popover scales cleanly with uiFontSize, never clips bottom hint, and renders compact confirmation view", async () => {
  const reviewMod = await import("../../../mods/thiscloud-gentle-panel/features/composer/review-mode-model.js");
  assert.equal(typeof reviewMod.computeReviewPopoverSize, "function", "computeReviewPopoverSize must be exported");

  const sz13 = reviewMod.computeReviewPopoverSize({ uiFontSize: 13 });
  assert.ok(sz13.width >= 412, `expected width >= 412 at 13px, got ${sz13.width}`);
  assert.ok(sz13.height >= 306, `expected height >= 306 at 13px, got ${sz13.height}`);

  const sz14 = reviewMod.computeReviewPopoverSize({ uiFontSize: 14 });
  assert.ok(sz14.width > sz13.width, "width must scale up at 14px");
  assert.ok(sz14.height > sz13.height, "height must scale up at 14px");

  const sz18 = reviewMod.computeReviewPopoverSize({ uiFontSize: 18 });
  assert.ok(sz18.width <= 560 && sz18.height <= 460, "popover size must stay clamped at large font sizes");

  const kitSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/shared/ui/gentle-window-kit.js", import.meta.url),
    "utf8",
  );
  assert.match(kitSrc, /reviewPopover:\s*\{\s*width:\s*41[2-9]|reviewPopover:\s*\{\s*width:\s*4[2-9]\d/);
  assert.match(kitSrc, /renderGentlePillButton\(\s*\{[\s\S]*?onClick:\s*onAction,\s*\},\s*t,\s*fonts,/);

  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  assert.match(mainSrc, /computeReviewPopoverSize\(/);

  const viewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/composer/review-mode-view.js", import.meta.url),
    "utf8",
  );
  // Confirmation mode must replace scope rows rather than stacking 2 rows + confirm card past popup height
  assert.match(viewSrc, /if\s*\(pendingConfirm\)\s*\{[\s\S]*?review-mode-confirm-box/);
  assert.match(viewSrc, /const\s+rows\s*=\s*pendingConfirm\s*\?/);
});

test("TMH-58: voice Spectrum Glow renders pure GPUI Quads without paint_path/PathBuilder and composer-above-popup mounts only when hasAboveContent is true", () => {
  const waveViewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/voice/voice-waveform-view.js", import.meta.url),
    "utf8",
  );
  const composerViewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/composer/composer-view.js", import.meta.url),
    "utf8",
  );

  // Extract renderSpectrumGlow body
  const specStart = waveViewSrc.indexOf("function renderSpectrumGlow");
  const specEnd = waveViewSrc.indexOf("function renderNeonRibbon");
  assert.ok(specStart >= 0 && specEnd > specStart, "renderSpectrumGlow must exist before renderNeonRibbon");
  const specBody = waveViewSrc.slice(specStart, specEnd);

  // Spectrum Glow must use pure native GPUI Quads (zero paint_path / PathBuilder / overlapping haloPb)
  assert.doesNotMatch(specBody, /paint_path/, "renderSpectrumGlow must not invoke window.paint_path");
  assert.doesNotMatch(specBody, /PathBuilder/, "renderSpectrumGlow must not construct PathBuilder paths");
  assert.doesNotMatch(specBody, /linear_gradient/, "renderSpectrumGlow must not use Background.linear_gradient");
  assert.match(specBody, /composer-voice-waveform-spectrum/);
  assert.match(specBody, /voice-spec-bar-/);

  // Ribbon & Aurora must not mix Background.linear_gradient into paint_path on Wayland/Vulkan
  const curvesBody = waveViewSrc.slice(specEnd);
  assert.doesNotMatch(curvesBody, /linear_gradient/, "ribbon/aurora paint_path must use solid colors instead of linear_gradient");

  // `on_size_change` is only needed for path-based ribbon/aurora, never for responsive flex spectrum
  assert.match(
    waveViewSrc,
    /\.when\(resolvedStyle !== "spectrum" && typeof onWidthChange === "function"/,
    "on_size_change must be skipped for spectrum so layout width callbacks cannot churn dictation frames",
  );

  // `composer-above-popup` must only mount Popup.new when `hasAboveContent` is actually true
  const colStart = composerViewSrc.indexOf("const composerColumn = v_flex()");
  assert.ok(colStart >= 0, "composerColumn must exist in composer-view.js");
  const colBody = composerViewSrc.slice(colStart, colStart + 2000);
  assert.match(
    colBody,
    /\.when\(hasAboveContent,\s*\([a-zA-Z_$][\w$]*\)\s*=>[\s\S]*?Popup\.new\("composer-above-popup"/,
    "Popup.new('composer-above-popup') must only be mounted inside .when(hasAboveContent, ...)",
  );
});

test("TMH-59: handleComposerSubmit safely submits attachments with empty text without startsWith(null) crash or null rollback", () => {
  assert.equal(normalizeComposerPrompt(""), null);
  assert.equal(normalizeComposerPrompt("   "), null);

  const attPayload = buildPromptWithAttachments(null, [
    {
      uid: "att-1",
      kind: "image",
      name: "portapapeles.png",
      sourcePath: "/fixtures/portapapeles.png",
      stagedAbsPath: "/fixtures/portapapeles.png",
      mimeType: "image/png",
      fromClipboard: true,
    },
  ]);
  assert.equal(attPayload.hasAttachments, true);
  assert.equal(attPayload.images.length, 1);
  assert.ok(attPayload.text.includes("[Imagen 1]"));

  const mainSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url),
    "utf8",
  );
  const submitStart = mainSrc.indexOf("  handleComposerSubmit(cx, {");
  const submitEnd = mainSrc.indexOf("  handleComposerStop(cx)", submitStart);
  assert.ok(submitStart >= 0 && submitEnd > submitStart, "handleComposerSubmit must exist");
  const submitBody = mainSrc.slice(submitStart, submitEnd);

  // Must NEVER call prompt.startsWith directly when prompt can be null (attachment-only submit)
  assert.doesNotMatch(
    submitBody,
    /\bprompt\.startsWith\(/,
    "handleComposerSubmit must guard null prompt before calling startsWith()",
  );
  // Must normalize promptText = prompt ?? "" and never pass raw nullable prompt to set_value()
  assert.match(submitBody, /const\s+promptText\s*=\s*prompt\s*\?\?\s*""/);
  assert.match(submitBody, /promptText\.startsWith\("!"\)/);
  assert.doesNotMatch(
    submitBody,
    /this\.composerInput\.set_value\(prompt\)/,
    "rollback must never call set_value(null) when attachment-only submit fails",
  );
  assert.match(submitBody, /this\.composerInput\.set_value\(promptText\)/);
});

test("TMH-61: unified multi-home CLI bridge registry supports claude-bridge, opencode, codex, and agy-cli homogeneously", async () => {
  const helper = await import("../../../mods/thiscloud-gentle-panel/features/providers/providers-helper.mjs");
  const { resolveBrandIcon } = await import("../../../mods/thiscloud-gentle-panel/shared/ui/brand-icons-model.js");

  // 1. Validation accepts every supported CLI bridge ONLY with cli_bridge authType
  assert.equal(helper.CLI_BRIDGE_CLAUDE_ID, "claude-bridge");
  assert.equal(helper.CLI_BRIDGE_OPENCODE_ID, "opencode");
  assert.equal(helper.CLI_BRIDGE_CODEX_ID, "codex");
  for (const id of [helper.CLI_BRIDGE_AGY_ID, helper.CLI_BRIDGE_CLAUDE_ID, helper.CLI_BRIDGE_OPENCODE_ID, helper.CLI_BRIDGE_CODEX_ID]) {
    assert.equal(helper.validateLoginFlowArgs("/home/tester/.gentle-shell/agent", "prov_6100", id, CLI_BRIDGE_AUTH_TYPE).ok, true, `${id} must allow cli_bridge`);
    assert.equal(helper.validateLoginFlowArgs("/home/tester/.gentle-shell/agent", "prov_6100", id, "oauth").ok, false, `${id} must block auth.json oauth`);
    assert.equal(helper.validateLoginFlowArgs("/home/tester/.gentle-shell/agent", "prov_6100", id, "api_key").ok, false, `${id} must block auth.json api_key`);
  }
  assert.equal(helper.validateLoginFlowArgs("/home/tester/.gentle-shell/agent", "prov_6100", "other-cli", CLI_BRIDGE_AUTH_TYPE).ok, false);

  // 2. parseClaudeAuthStatusOutput parses loggedIn:true, loggedIn:false, and wrapper guard errors
  const claudeIn = helper.parseClaudeAuthStatusOutput(
    JSON.stringify({ loggedIn: true, email: "dev@company.com", orgName: "Acme", subscriptionType: "team" }),
    "",
    0,
  );
  assert.equal(claudeIn.signedIn, true);
  assert.match(claudeIn.tier, /dev@company\.com/);
  assert.match(claudeIn.tier, /Acme|team/i);

  const claudeOut = helper.parseClaudeAuthStatusOutput(
    JSON.stringify({ loggedIn: false, authMethod: "none" }),
    "",
    1,
  );
  assert.equal(claudeOut.signedIn, false);
  assert.match(claudeOut.statusDetail, /claude auth login/);

  const claudeWiringErr = helper.parseClaudeAuthStatusOutput("", "BLOCKED: CLAUDE_CONFIG_DIR mismatch for profile", 4);
  assert.equal(claudeWiringErr.signedIn, false);
  assert.match(claudeWiringErr.blockedReason, /CLAUDE_CONFIG_DIR/);

  // 3. Multi-home binary resolution reads <agentDir>/claude-bridge.json pathToClaudeCodeExecutable without hardcoding
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-multi-bridge-"));
  try {
    const workAgent = path.join(tmpDir, "work-agent");
    const mockBin = path.join(tmpDir, "mock-claude-work");
    fs.mkdirSync(workAgent, { recursive: true });
    fs.writeFileSync(mockBin, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    fs.writeFileSync(
      path.join(workAgent, "settings.json"),
      JSON.stringify({ packages: ["npm:pi-claude-bridge@0.13.3", "npm:pi-opencode-cli-bridge@1.0.0"] }),
    );
    fs.writeFileSync(
      path.join(workAgent, "claude-bridge.json"),
      JSON.stringify({ provider: { pathToClaudeCodeExecutable: mockBin } }),
    );

    const resolvedBin = helper.resolveClaudeBridgeBinary(workAgent, {}, tmpDir);
    assert.equal(resolvedBin, mockBin);

    let probedArgs = null;
    const claudeProv = helper.buildClaudeCliBridgeProvider(workAgent, {
      cwd: tmpDir,
      runStatus: (bin, args, opts) => {
        probedArgs = { bin, args, cwd: opts?.cwd };
        return { code: 1, stdout: JSON.stringify({ loggedIn: false, authMethod: "none" }), stderr: "" };
      },
    });
    assert.ok(claudeProv);
    assert.equal(claudeProv.id, "claude-bridge");
    assert.equal(claudeProv.configured, false);
    assert.equal(claudeProv.cliBridge.canLogin, true);
    assert.equal(claudeProv.cliBridge.loginCommand, "claude auth login");
    assert.equal(claudeProv.cliBridge.logoutCommand, "claude auth logout");
    assert.deepEqual(probedArgs, { bin: mockBin, args: ["auth", "status", "--json"], cwd: tmpDir });
    assert.equal(fs.existsSync(path.join(workAgent, "auth.json")), false);

    // 4. OpenCode CLI bridge detection & auth list parsing
    const ocSignedIn = helper.parseOpencodeAuthListOutput("Cloudflare AI Gateway  CLOUDFLARE_API_TOKEN  environment\n", "", 0);
    assert.equal(ocSignedIn.signedIn, true);
    const ocEmpty = helper.parseOpencodeAuthListOutput("", "", 0);
    assert.equal(ocEmpty.signedIn, false);
    assert.equal(ocEmpty.optionalAuth, true);

    const ocProv = helper.buildOpencodeCliBridgeProvider(workAgent, {
      opencodeBin: "/mock/bin/opencode",
      runStatus: () => ({ code: 0, stdout: "", stderr: "" }),
    });
    assert.ok(ocProv);
    assert.equal(ocProv.id, "opencode");
    assert.equal(ocProv.optionalAuth, true);
    assert.equal(ocProv.cliBridge.loginCommand, "opencode auth login");

    // 5. buildProviderGroups renders blocked CLI bridge with statusLabel "bloqueado" and statusKind "error"
    const grouped = buildProviderGroups([
      {
        ...claudeProv,
        blockedReason: "CLAUDE_CONFIG_DIR mismatch",
      },
    ]);
    const item = grouped.groups[0].items[0];
    assert.equal(item.statusKind, "error");
    assert.equal(item.statusLabel, "bloqueado");
    assert.equal(item.canLogin, true);

    // 6. logoutCliBridge dispatches claude-bridge using resolved binary + cwd
    let logoutCall = null;
    const logoutRes = helper.logoutCliBridge(workAgent, "claude-bridge", {
      cwd: tmpDir,
      runLogout: (bin, args, opts) => {
        logoutCall = { bin, args, cwd: opts?.cwd };
        return { code: 0, stdout: "Logged out\n", stderr: "" };
      },
    });
    assert.equal(logoutRes.ok, true);
    assert.deepEqual(logoutCall, { bin: mockBin, args: ["auth", "logout"], cwd: tmpDir });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 7. Official OpenCode brand icon exists, resolves, and is documented in ATTRIBUTION.md
  const ocIcon = resolveBrandIcon("opencode");
  assert.ok(ocIcon, "resolveBrandIcon('opencode') must resolve official brand icon");
  assert.equal(ocIcon.path.endsWith("/opencode.svg"), true);
  assert.equal(resolveBrandIcon("OpenCode CLI")?.path, ocIcon.path);
  assert.equal(
    fs.existsSync(new URL("../../../mods/thiscloud-gentle-panel/icons/brands/opencode.svg", import.meta.url)),
    true,
  );
  const attributionSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/icons/brands/ATTRIBUTION.md", import.meta.url),
    "utf8",
  );
  assert.match(attributionSrc, /opencode\.svg/);

  // 8. providers-modal-view has zero hardcoded "agy login" / "agy logout" strings
  const pvViewSrc = fs.readFileSync(
    new URL("../../../mods/thiscloud-gentle-panel/features/providers/providers-modal-view.js", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(pvViewSrc, /Ejecutar agy login/);
  assert.doesNotMatch(pvViewSrc, /Ejecutar agy logout/);
  assert.doesNotMatch(pvViewSrc, /Sesión oficial vía CLI \(agy login\)/);
  assert.doesNotMatch(pvViewSrc, /inicio de sesión oficial de Antigravity CLI/);
});

test("TMH-66 T2: evaluateGentleShellHealth treats models.json as optional and detects real health from settings.json, active model, or valid JSON", async () => {
  const settingsMod = await import("../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-model.js");
  assert.equal(typeof settingsMod.evaluateGentleShellHealth, "function");

  // 1. Isolated work home without models.json but valid settings.json + defaultProvider/defaultModel -> Operativo
  const workHealth = settingsMod.evaluateGentleShellHealth({
    settingsRaw: JSON.stringify({
      defaultProvider: "claude-bridge",
      defaultModel: "claude-opus-5-5",
    }),
    modelsRaw: null,
    modelsStoreRaw: "{}",
  });
  assert.equal(workHealth.healthOk, true);
  assert.match(workHealth.modelsSummary, /claude-bridge \/ claude-opus-5-5/);
  assert.match(workHealth.modelsSummary, /opcional/i);

  // 2. Active session model overrides default label and marks healthy even without models.json
  const activeHealth = settingsMod.evaluateGentleShellHealth({
    settingsRaw: JSON.stringify({ theme: "Gentleman-Sexy" }),
    modelsRaw: null,
    activeModel: { provider: "openai", id: "gpt-5.4" },
  });
  assert.equal(activeHealth.healthOk, true);
  assert.match(activeHealth.modelsSummary, /openai \/ gpt-5\.4/);

  // 3. Valid models.json with custom providers surfaces custom provider count
  const customModelsHealth = settingsMod.evaluateGentleShellHealth({
    settingsRaw: JSON.stringify({ defaultProvider: "anthropic", defaultModel: "claude-sonnet-5-5" }),
    modelsRaw: JSON.stringify({ providers: { localOllama: { baseUrl: "http://localhost:11434" } } }),
  });
  assert.equal(customModelsHealth.healthOk, true);
  assert.match(customModelsHealth.modelsSummary, /1 proveedor(?:es)? custom/);

  // 4. Corrupt models.json or corrupt settings.json MUST trigger Necesita atención (healthOk: false)
  const corruptModels = settingsMod.evaluateGentleShellHealth({
    settingsRaw: JSON.stringify({ defaultProvider: "openai", defaultModel: "gpt-5" }),
    modelsRaw: "{ broken json",
  });
  assert.equal(corruptModels.healthOk, false);
  assert.match(corruptModels.modelsSummary, /models\.json inválido/i);

  const corruptSettings = settingsMod.evaluateGentleShellHealth({
    settingsRaw: "{ bad settings",
    modelsRaw: null,
  });
  assert.equal(corruptSettings.healthOk, false);
  assert.match(corruptSettings.modelsSummary, /settings\.json inválido/i);

  // 5. Completely empty uninitialized home (no settings, no models.json, no active model) -> healthOk: false
  const emptyHome = settingsMod.evaluateGentleShellHealth({
    settingsRaw: null,
    modelsRaw: null,
    activeModel: null,
  });
  assert.equal(emptyHome.healthOk, false);

  // 6. buildGentleShellInfoRows prefers explicit modelsSummary when provided and main.js uses evaluateGentleShellHealth
  const rows = buildGentleShellInfoRows({
    agentDir: "/home/u/.gentle-shell-work/agent",
    modelsSummary: workHealth.modelsSummary,
  });
  assert.ok(rows.some((r) => r.label === "Modelos" && r.value.includes("claude-bridge / claude-opus-5-5")));

  const mainSrc = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  const loadStart = mainSrc.indexOf("  loadSettingsModalState(");
  const loadEnd = mainSrc.indexOf("  checkStackUpdates(", loadStart);
  assert.ok(loadStart > 0 && loadEnd > loadStart);
  const loadBody = mainSrc.slice(loadStart, loadEnd);
  assert.match(loadBody, /evaluateGentleShellHealth/);
  assert.doesNotMatch(loadBody, /sm\.healthOk\s*=\s*modelsPresent\s*;/);
});

test("TMH-66 T3: providers-helper treats all official CLI bridges symmetrically in list vs bridges mode", async () => {
  const helper = await import("../../../mods/thiscloud-gentle-panel/features/providers/providers-helper.mjs");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-sym-bridge-"));
  try {
    const cleanAgent = path.join(tmpDir, "clean-agent");
    fs.mkdirSync(cleanAgent, { recursive: true });
    fs.writeFileSync(path.join(cleanAgent, "settings.json"), JSON.stringify({ theme: "Gentleman-Sexy" }));

    const stubProbe = () => ({ code: 0, stdout: "Logged in using ChatGPT\n", stderr: "" });
    const mockBins = {
      agyBin: "/mock/agy",
      claudeBin: "/mock/claude",
      opencodeBin: "/mock/opencode",
      codexBin: "/mock/codex",
      runStatus: stubProbe,
    };

    // In `list` mode (`includeInstalledUnconfigured: true`), ALL installed official CLIs appear symmetrically (including Codex!)
    const allInList = helper.buildAllCliBridgeProviders(cleanAgent, {
      ...mockBins,
      includeInstalledUnconfigured: true,
    });
    assert.deepEqual(
      allInList.map((p) => p.id).sort(),
      ["agy-cli", "claude-bridge", "codex", "opencode"],
      "list mode must surface every installed official CLI bridge symmetrically without favoring agy-cli",
    );

    // In `bridges` mode (`includeInstalledUnconfigured: false`, default for Integrations alerts),
    // unconfigured CLIs do NOT leak false warnings into an isolated home (symmetrical across ALL bridges including agy-cli!)
    const inBridgesDefault = helper.buildAllCliBridgeProviders(cleanAgent, {
      whichFn: () => "/mock/bin",
      fs: {
        ...fs,
        existsSync: (p) => p === "/mock/bin" || fs.existsSync(p),
      },
      runStatus: stubProbe,
    });
    assert.deepEqual(
      inBridgesDefault,
      [],
      "bridges alert mode must only probe bridges configured for the active agentDir (including agy-cli symmetrically)",
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("TMH-69: mascot-model never reports tool calls as parallel subagent count and ignores ghost activity when idle", () => {
  const toolsWorking = resolveMascotState(
    { activity: { working: true } },
    {
      state: "working",
      subagents: [],
      activity: {
        active: [
          { id: "c1", kind: "tool", name: "Read src-tauri/Cargo.toml" },
          { id: "c2", kind: "tool", name: "npm test && npm run build" },
        ],
      },
    },
    { frameIndex: 0 },
  );
  assert.equal(toolsWorking.active, true);
  assert.equal(toolsWorking.kind, "tools");
  assert.equal(toolsWorking.count, 0, "tool calls must NOT set mascot.count > 0 (badge is strictly for parallel subagents)");

  // Ghost active tools when companion.state === "idle" and snapshot not working -> mascot MUST stay idle!
  const ghostToolsIdle = resolveMascotState(
    { activity: { working: false, streaming: false, state: "idle" } },
    {
      state: "idle",
      subagents: [],
      activity: {
        active: [
          { id: "c1", kind: "tool", name: "Read src-tauri/Cargo.toml" },
          { id: "c2", kind: "tool", name: "npm test" },
        ],
      },
    },
    { frameIndex: 0 },
  );
  assert.equal(ghostToolsIdle.active, false);
  assert.equal(ghostToolsIdle.count, 0);
});

test("TMH-78 S2/S5: buildMultimodalSubmitAction supports inline base64 data, Windows trailing backslash paths, and main.js blocks silent image-stripping fallback", () => {
  // 1. Inline base64 data without local path (remote sessions)
  const remoteAction = buildMultimodalSubmitAction(
    "sess-remote",
    "que ves en la imagen?",
    [{ id: "Imagen 1", name: "portapapeles.png", data: "iVBORw0KGgo=", mimeType: "image/png" }],
    "2026-12-23T19:00:00Z",
    "act_img_r1",
    "steer",
  );
  assert.ok(remoteAction, "buildMultimodalSubmitAction must accept inline base64 data without local path");
  assert.equal(remoteAction.images.length, 1);
  assert.equal(remoteAction.images[0].data, "iVBORw0KGgo=");
  assert.equal("path" in remoteAction.images[0], false, "remote base64 image must omit local path for legacy v0.11.x remote compatibility");

  // 2. Windows trailing backslash normalization in buildThiscloud*Path helpers
  const winAgentDir = "C:\\Users\\pabeliz\\.gentle-shell\\agent\\";
  assert.equal(
    buildThiscloudInboxPath(winAgentDir, "sess-1", "act_1"),
    "C:\\Users\\pabeliz\\.gentle-shell\\agent/desktop/thiscloud-inbox/sess-1/act_1.json",
  );
  assert.equal(
    buildThiscloudOutboxPath(winAgentDir, "sess-1", "act_1"),
    "C:\\Users\\pabeliz\\.gentle-shell\\agent/desktop/thiscloud-outbox/sess-1/act_1.json",
  );
  assert.equal(
    buildThiscloudModelsCatalogPath(winAgentDir, "sess-1"),
    "C:\\Users\\pabeliz\\.gentle-shell\\agent/desktop/thiscloud-models/sess-1.json",
  );
  assert.equal(
    buildThiscloudCommandsCatalogPath(winAgentDir, "sess-1"),
    "C:\\Users\\pabeliz\\.gentle-shell\\agent/desktop/thiscloud-commands/sess-1.json",
  );
  assert.equal(
    buildThiscloudPromptHistoryPath(winAgentDir, "sess-1"),
    "C:\\Users\\pabeliz\\.gentle-shell\\agent/desktop/thiscloud-history/sess-1.json",
  );

  // 3. main.js must inline base64 images when host.isRemote and NEVER fall back to text-only when payload.hasImages is true
  const mainSrc = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /buildLocalImagesToBase64Command/, "main.js must encode local images to base64 for remote sessions");
  assert.match(mainSrc, /!payload\.hasImages/, "main.js must guard text-only fallbacks so images are never silently stripped");
});

test("TMH-79 S5: unknown/unknown sentinel is filtered from model picker & settings health, and handleComposerPickModel surfaces clear failure notices", async () => {
  const pickerMod = await import("../../../mods/thiscloud-gentle-panel/features/providers/model-picker-model.js");
  const settingsMod = await import("../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-model.js");

  assert.equal(typeof pickerMod.isSentinelUnknownModel, "function");
  assert.equal(pickerMod.isSentinelUnknownModel("unknown", "unknown"), true);
  assert.equal(pickerMod.isSentinelUnknownModel("UNKNOWN", "gpt-5"), true);
  assert.equal(pickerMod.isSentinelUnknownModel("codex", "gpt-5.3-codex"), false);

  assert.equal(pickerMod.normalizeModelEntry({ provider: "unknown", id: "unknown" }), null);

  const fallback = buildFallbackModelsCatalog(
    { model: { provider: "unknown", id: "unknown" } },
    { profiles: { default: { orchestrator: { model: "openai-codex/gpt-6.3-astra", thinking: "high" } } } },
  );
  assert.equal(fallback.some((m) => m.provider.toLowerCase() === "unknown" || m.id.toLowerCase() === "unknown"), false);
  assert.equal(fallback.length, 1);

  const healthWithUnknown = settingsMod.evaluateGentleShellHealth({
    settingsRaw: JSON.stringify({ defaultProvider: "unknown", defaultModel: "unknown" }),
    activeModel: { provider: "unknown", id: "unknown" },
  });
  assert.doesNotMatch(healthWithUnknown.modelsSummary, /unknown\s*\/\s*unknown/i);
  assert.match(healthWithUnknown.modelsSummary, /Catálogo nativo|models\.json opcional/i);

  // Composer model pill & parseModelsCatalog must also sanitize sentinel unknown/unknown
  assert.equal(formatFriendlyModelName("unknown"), "Sin modelo");
  assert.equal(formatFriendlyModelName("UNKNOWN/unknown"), "Sin modelo");
  const vmUnknown = buildComposerModel({ model: { provider: "unknown", id: "unknown" } });
  assert.equal(vmUnknown.modelLabel, "Sin modelo");
  assert.equal(vmUnknown.provider, "");
  const parsedCatalog = pickerMod.parseModelsCatalog(
    JSON.stringify({
      sessionId: "s1",
      current: { provider: "unknown", id: "unknown", name: "Unknown" },
      models: [
        { provider: "unknown", id: "unknown" },
        { provider: "codex", id: "gpt-5.3-codex" },
      ],
    }),
  );
  assert.equal(parsedCatalog.current, null);
  assert.equal(parsedCatalog.models.length, 1);
  assert.equal(parsedCatalog.models[0].provider, "codex");

  const mainSrc = fs.readFileSync(new URL("../../../mods/thiscloud-gentle-panel/main.js", import.meta.url), "utf8");
  assert.match(mainSrc, /--probe-versions/, "checkStackUpdates must use cross-platform --probe-versions instead of raw exec('gentle-shell')");
  const pickIdx = mainSrc.indexOf("  handleComposerPickModel(");
  assert.ok(pickIdx !== -1);
  const pickBody = mainSrc.slice(pickIdx, pickIdx + 2200);
  assert.match(pickBody, /flashComposerDeliveryNotice/, "handleComposerPickModel must notify user when set_model fails instead of silently reverting to Unknown");
});
