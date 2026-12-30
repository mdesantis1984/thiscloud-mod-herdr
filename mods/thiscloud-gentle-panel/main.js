import { randomBytes } from "crypto";
import { readdir } from "fs/promises";
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, InputState, EditorState, TextareaState } from "gpui-base";
import {
  appHome,
  checking,
  closeOverlay,
  exec,
  focused,
  fonts,
  hc,
  home,
  layout,
  nextCommand,
  openOverlay,
  panes,
  pickFiles,
  props,
  readTextFile,
  run,
  setShared,
  settings,
  shared,
  spaces,
  theme,
  watchFolder,
  window,
  writeTextFile,
} from "herdr";
import {
  buildThiscloudModelsCatalogPath,
  buildThiscloudPromptHistoryPath,
  createHerdrSleep,
  desktopSessionSlug,
  dispatchApplyProfile,
  dispatchCancelSubagent,
  dispatchJobsAction,
  dispatchRefreshUsage,
  dispatchSendPrompt,
  dispatchSubmitCommand,
  dispatchMultimodalPrompt,
  dispatchSetPermissionMode,
  dispatchThiscloudClearProfile,
  dispatchThiscloudMcpAction,
  dispatchThiscloudReloadCredentials,
  dispatchThiscloudSetModel,
  dispatchThiscloudSetPermissionMode,
  dispatchThiscloudSetThinkingLevel,
  dispatchAbortTurn,
  resolveMcpActionTimeoutMs,
  waitForActionResult,
} from "./core/actions.js";
import {
  appendComposerAttachments,
  basenameOfPath,
  buildFilteredFilePickerPlan,
  buildPromptWithAttachments,
  classifyAttachmentPath,
  isSupportedAttachmentForKind,
  removeComposerAttachment,
  shouldRestoreClearedComposerText,
} from "./features/composer/attachments-model.js";
import {
  buildTranscriptionBannerModel,
  parseTranscribeJobState,
} from "./features/voice/transcription-model.js";
import {
  buildPermissionsPopoverModel,
  getPermissionModeMeta,
  isPermissionModeEscalation,
  normalizePermissionMode,
  resolvePermissionPolicyPath,
  serializePermissionModePolicy,
} from "./features/composer/permissions-model.js";
import {
  VOICE_EXEC_TIMEOUT_MS,
  VOICE_STATE_POLL_INTERVAL_MS,
  buildIsolatedVoiceLaunch,
  formatVoiceBridgeStderrError,
  mergeVoiceTranscript,
  parseVoiceBridgeResult,
  shouldConsumeEnterForVoice,
  shouldIgnoreDuplicateVoiceToggle,
} from "./features/voice/voice-isolation.js";
import {
  CONTEXT_POPOVER_DIMENSIONS,
  USAGE_POPOVER_WIDTH,
  buildComposerModel,
  buildUsagePopoverModel,
  computeUsagePopoverHeight,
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
} from "./features/composer/composer-model.js";
import {
  renderAttachMenuPopup,
  renderQuickMenuPopup,
  renderComposerBar,
  renderMascotAvatar,
  renderPermissionsPopover,
} from "./features/composer/composer-view.js";
import { resolveComposerQuickMenuItem } from "./shell/quick-menu-model.js";
import { MASCOT_ACTIVE_FRAME_INTERVAL_MS, resolveMascotState } from "./features/composer/mascot-model.js";
import {
  DEFAULT_VOICE_WAVEFORM_STYLE,
  loadVoiceWaveformStyle,
  normalizeAudioBands,
  normalizeVoiceWaveformStyle,
  saveVoiceWaveformStyle,
  smoothAudioBands,
  updateVoiceAgcPeak,
} from "./features/voice/voice-waveform-model.js";
import {
  VOICE_REPLACEMENTS_SHARED_KEY,
  mergeSuggestedVoiceReplacements,
  parseVoiceReplacementsTsv,
  removeVoiceReplacementRule,
  resolveVoiceReplacementsPath,
  serializeVoiceReplacementsTsv,
  upsertVoiceReplacementRule,
} from "./features/voice/voice-replacements-model.js";
import {
  DEFAULT_VOICE_SETTINGS,
  normalizeVoiceSettings,
  parseVoiceSettingsJson,
  resolveVoiceSettingsPath,
  serializeVoiceSettingsJson,
} from "./features/voice/voice-settings-model.js";
import {
  GENTLE_WINDOW_SIZES,
  resolveGentleFontStack,
} from "./shared/ui/gentle-window-kit.js";
import {
  REVIEW_MODE_SHARED_KEY,
  buildReviewModeCliArgs,
  buildReviewModeViewModel,
  computeReviewPopoverSize,
  parseReviewModeCliOutput,
} from "./features/composer/review-mode-model.js";
import { renderReviewModePopover } from "./features/composer/review-mode-view.js";
import {
  CLEAN_SESSION_SCREEN_SHARED_KEY,
  DEFAULT_SETTINGS_PAGE,
  VOICE_WAVEFORM_SHARED_KEY,
  buildGentleShellInfoRows,
  evaluateGentleShellHealth,
} from "./features/settings/settings-modal-model.js";
import {
  DISMISSED_STACK_RUN_SHARED_KEY,
  STACK_UPDATES_SHARED_KEY,
  STACK_UPDATES_STORAGE_KEY,
  STACK_UPDATES_TTL_MS,
  STACK_UPDATE_REPOS,
  STACK_UPDATE_RUN_SHARED_KEY,
  buildStackUpdatesViewModel,
  compareCommitSha,
  isStackUpdatesCacheFresh,
  markStackUpdateRunDismissedJson,
  normalizeFullSha,
  parseChannelStateJson,
  parseCliVersionLine,
  parseExtensionPackageUpdatesJson,
  parseGentleShellVersionJson,
  parseGitHubCompareNotes,
  parseStackUpdateRunState,
} from "./features/settings/stack-updates-model.js";
import {
  buildClipboardImageCommand,
  buildDetachedNodeCommand,
  buildLinuxFilteredFilePickerCommand,
  buildLocalImagesToBase64Command,
  buildMoveToTrashCommand,
  buildNodeAlivePidsCommand,
  buildNodeAppendLineCommand,
  buildNodeFileSizeCommand,
  buildNodeFindBundledGentleAiCommand,
  buildNodeFindFilesCommand,
  buildNodeHeadTailBytesCommand,
  buildNodeListDirCommand,
  buildNodeMkdirCommand,
  buildNodePruneOldFilesCommand,
  buildNodeRecentJsonlCommand,
  buildNodeRemoveCommand,
  buildNodeStageImageCommand,
  buildNodeTailBytesCommand,
  buildOpenExternalCommand,
  formatMissingGentleAiError,
  isAbsoluteCrossPlatformPath,
  isBinaryNotFoundError,
  isMacHost,
  isWindowsHost,
  isWindowsPath,
  prioritizeGentleAiCandidates,
  resolveGentleAiBinaryCandidates,
} from "./core/platform-exec.js";
import {
  buildRemoteFeedPollCommand,
  createHostTransport,
  parseMachineFromAddress,
  parseRemoteFeedPollOutput,
  resolveLocalHostTabAction,
  stripMachinePrefix,
} from "./core/host-transport.js";
import {
  COMPOSER_LAYOUT_SHARED_KEY,
  COMPOSER_OVERLAY_POPUP_SHARED_KEY,
  applyComposerPasteText,
  loadComposerLayoutPrefs,
  normalizeComposerLayoutPrefs,
  resolveComposerShellLayout,
  saveComposerLayoutPrefs,
} from "./features/composer/composer-layout-model.js";
import { renderSettingsModal } from "./features/settings/settings-modal-view.js";
import {
  CHANGELOG_PRODUCTS,
  parseGitHubReleasesToChangelog,
} from "./features/settings/changelog-model.js";
import {
  GITHUB_API_CACHE_STORAGE_KEY,
  GITHUB_AUTH_TTL_MS,
  GITHUB_CHANGELOG_CACHE_TTL_MS,
  buildGithubErrorNotice,
  isGithubCacheFresh,
  parseGhAuthStatus,
  parseHttpResponseWithHeaders,
  upsertGithubCacheEntry,
} from "./features/settings/github-client-model.js";
import {
  ACTIVE_THEME_SHARED_KEY,
  CUSTOM_THEME_ID,
  applyThemeColorOverrides,
  isValidHexColor,
  parseImportedThemeJson,
  serializeThemeForExport,
} from "./features/settings/themes-model.js";
import {
  MONO_FONT_SIZE_LIMITS,
  TYPOGRAPHY_PREFS_SHARED_KEY,
  TYPOGRAPHY_PREFS_STORAGE_KEY,
  UI_FONT_SIZE_LIMITS,
  clampMonoFontSize,
  clampUiFontSize,
  normalizeTypographyPrefs,
} from "./features/settings/typography-model.js";
import { renderContextPopover } from "./features/composer/context-popover-view.js";
import { renderUsagePopover } from "./features/stats/usage-popover-view.js";
import { buildPlanLimitsPopoverModel } from "./features/stats/plan-limits-model.js";
import { renderPlanLimitsPopover } from "./features/stats/plan-limits-view.js";
import {
  buildEffortPopoverModel,
  effortStep,
  normalizeEffortLevel,
  readHideThinkingBlock,
  toggleHideThinkingBlockInSettings,
} from "./features/composer/effort-model.js";
import { renderEffortPopover } from "./features/composer/effort-view.js";
import {
  buildLocalStatsSummary,
  buildUsageSubscriptionCards,
  parseLocalSessionStats,
} from "./features/stats/usage-modal-model.js";
import { renderUsageModal } from "./features/stats/usage-modal-view.js";
import {
  buildFallbackModelsCatalog,
  buildModelPickerSections,
  parseModelsCatalog,
} from "./features/providers/model-picker-model.js";
import { renderModelPickerPopover } from "./features/providers/model-picker-view.js";
import {
  applyRouteToAllSubagentsInDoc,
  createProfileInDoc,
  deleteProfileInDoc,
  duplicateProfileInDoc,
  isProfilesDocDirty,
  listProfileNames,
  parseProfilesDocument,
  renameProfileInDoc,
  resolveProfilesJsonPath,
  serializeProfilesDocument,
  setDefaultProfileInDoc,
  suggestDuplicateName,
  updateProfileRoleInDoc,
} from "./features/providers/profiles-modal-model.js";
import { renderProfilesModal } from "./features/providers/profiles-modal-view.js";
import { parseCliBridgesOutput, parseProvidersListOutput } from "./features/providers/providers-modal-model.js";
import { renderProvidersModal } from "./features/providers/providers-modal-view.js";
import {
  RAIL_SECTION_STORAGE_KEY,
  RAIL_STATE_SHARED_KEY,
  buildRailBadges,
  getRailSectionMeta,
  normalizeRailSection,
  resolveRailSectionClick,
} from "./shell/rail-model.js";
import { renderActivityRail } from "./shell/rail-view.js";
import {
  applyAutocompleteSuggestion,
  buildAutocompleteSuggestions,
  classifySlashCommandRoute,
  detectAutocompleteTrigger,
  extractSnapshotCommands,
  shouldSubmitSlashOnEnter,
} from "./features/composer/autocomplete-model.js";
import {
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
} from "./features/composer/prompt-history-model.js";
import {
  parseBridgeCompanion,
  parseCommandsCatalogSnapshot,
  parseDesktopSnapshot,
  parseExtensionStatusesSnapshot,
  parseJobsStateSnapshot,
  parseMcpStateSnapshot,
  resolveRoots,
} from "./core/feed.js";
import { matchSessionSnapshot, normalizePath } from "./core/matcher.js";
import { matchOddTaskFile } from "./features/todos/todos-model.js";
import { renderTodosCard } from "./features/todos/todos-view.js";
import {
  DEFAULT_NOTE_COLOR,
  NOTES_SHARED_KEY,
  NOTES_STORAGE_KEY,
  adoptLegacyUnscopedNotes,
  applyBlockListFormat,
  applyInlineFormat,
  buildNotesExportFilename,
  createNote,
  deleteNote,
  filterAndSortNotes,
  formatNotesExportMarkdown,
  mergeNotesStores,
  normalizeNoteColor,
  normalizeNoteFontColor,
  normalizeNoteFontSize,
  normalizeNotesStore,
  pasteTextIntoNote,
  resolveNoteScope,
  resolveNotesDiskDir,
  resolveNotesDiskFilePath,
  resolveNotesExportDir,
  stripRichTextToPlain,
  togglePinNote,
  upsertNote,
} from "./features/notes/notes-model.js";
import { renderNotesCard } from "./features/notes/notes-view.js";
import { matchesSessionHistoricalTask } from "./features/agents/agents-model.js";
import { renderAgentsCard } from "./features/agents/agents-view.js";
import {
  JOB_INSPECTOR_SIZE_LIMITS,
  clampJobInspectorSize,
  computeResizedJobInspectorSize,
  normalizeTranscribeJobs,
} from "./features/jobs/jobs-model.js";
import { renderJobsCard } from "./features/jobs/jobs-view.js";
import { renderJobInspector } from "./features/jobs/job-inspector-view.js";
import { renderChangesCard } from "./features/changes/changes-view.js";
import { renderStatsCard } from "./features/stats/stats-view.js";
import { renderIntegrationsCard } from "./features/integrations/integrations-view.js";
import {
  buildMcpServersCardModel,
  parseMcpConfigFallback,
  validateTimeoutInput,
  validateToolExposurePattern,
} from "./features/mcp/mcp-model.js";
import { renderMcpServersCard } from "./features/mcp/mcp-view.js";
import { renderMcpInspectorWindow } from "./features/mcp/mcp-inspector-view.js";
import { resolveEditorLanguage } from "./features/files/file-icons.js";
import {
  FILE_VIEWER_SIZE_LIMITS,
  clampFileViewerSize,
  computeDuplicateName,
  computeResizedFileViewerSize,
  validateEntryName,
} from "./features/files/files-model.js";
import { renderFilesCard, renderFilesPopupMenu } from "./features/files/files-view.js";
import { renderFileViewer } from "./features/files/file-viewer-view.js";
import {
  SESSIONS_MODAL_SIZE_LIMITS,
  buildNewSessionArgv,
  buildResumeSessionArgv,
  buildSessionRenameRecord,
  canTrashSession,
  clampSessionsModalSize,
  computeResizedSessionsModalSize,
  encodeSessionDirSlug,
  filterAndSortSessions,
  parseSessionSummary,
} from "./features/sessions/sessions-model.js";
import { renderSessionsCard, renderSessionsModal } from "./features/sessions/sessions-view.js";
import {
  copyEntry,
  createFileOrFolder,
  detectInstalledEditors,
  findIgnoredPaths,
  indexWorkspaceFiles,
  joinRootPath,
  listDirectory,
  moveEntryToTrash,
  renameEntry,
} from "./features/files/files-ops.js";
import {
  INSPECTOR_SIZE_LIMITS,
  clampInspectorSize,
  computeResizedInspectorSize,
  formatAgentThreadMarkdown,
  parseAgyTranscript,
  parseGentleAgentTask,
  resolveAgentThreadPath,
} from "./features/agents/agent-thread.js";
import { renderAgentInspector } from "./features/agents/agent-inspector-view.js";
import {
  DIFF_INSPECTOR_SIZE_LIMITS,
  buildUntrackedDiffModel,
  clampDiffInspectorSize,
  computeResizedDiffSize,
  parseAheadBehind,
  parseGitHubRemote,
  parsePorcelainStageState,
  parseUnifiedDiff,
} from "./features/changes/diff-parser.js";
import { renderDiffInspector } from "./features/changes/diff-inspector-view.js";
import {
  FILE_VIEWER_SOFT_WRAP_STORAGE_KEY,
  MAX_VIEWER_IMAGE_BYTES,
  classifyViewerFile,
  formatSourceText,
  nextImageZoomFactor,
} from "./features/files/file-viewer-model.js";
import {
  DEFAULT_FALLBACK_POLL_MS,
  DEFAULT_FEED_MIN_INTERVAL_MS,
  DEFAULT_HEAVY_FEED_TTL_MS,
  DEFAULT_MATCHED_META_TTL_MS,
  DEFAULT_PID_CACHE_TTL_MS,
  DEFAULT_ROOTS_CACHE_TTL_MS,
  DEFAULT_TRAILING_DEBOUNCE_MS,
  DEFAULT_WATCHED_FALLBACK_POLL_MS,
  DEFAULT_WATCHED_HEAVY_FEED_TTL_MS,
  computeFeedDigest,
  decideRefreshAction,
  isAgentTerminalState,
  isJobTerminalState,
  isLayoutNodeVisible,
  mergePidCache,
  parseCachedText,
  pruneRawFileCache,
  resolveEffectiveFallbackPollMs,
  shouldNotifyViewForFeedVersion,
  shouldPollReviewMode,
  shouldPollSettingsUpdateRun,
  shouldRefreshPidCache,
  shouldRefreshTerminalMetaOnSubmit,
  shouldRunMascotTimer,
  shouldRunTranscribeTimer,
  shouldSeedComposerHistory,
} from "./core/perf-coordinator.js";
import {
  FLOATING_WINDOW_PRESETS,
  clampFloatingWindowSize,
  computeAnchoredPopupAt,
  computeContextMenuHeight,
  computeResizedFloatingWindowSize,
  computeToggledFloatingWindowSize,
  computeZoomAdjustedDelta,
  isFloatingWindowExpanded,
  readHerdrZoom,
} from "./core/overlay-geometry.js";

const PID_CACHE_TTL_MS = DEFAULT_PID_CACHE_TTL_MS;
const FALLBACK_POLL_MS = DEFAULT_FALLBACK_POLL_MS;
const COPY_FEEDBACK_MS = 1500;
const MAX_UNTRACKED_DIFF_BYTES = 512 * 1024;
const GIT_READ_FLAGS = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const COLLAPSE_STORAGE_KEY = "thiscloud.gentlePanel.collapsed.v1";
const INSPECTOR_SIZE_STORAGE_KEY = "thiscloud.agentInspector.size.v1";
const JOB_INSPECTOR_SIZE_STORAGE_KEY = "thiscloud.jobInspector.size.v1";
const DIFF_INSPECTOR_SIZE_STORAGE_KEY = "thiscloud.diffInspector.size.v1";
const FILE_VIEWER_SIZE_STORAGE_KEY = "thiscloud.fileViewer.size.v1";
const SESSIONS_MODAL_SIZE_STORAGE_KEY = "thiscloud.sessionsModal.size.v1";
const SHOW_IGNORED_STORAGE_KEY = "thiscloud.files.showIgnored.v1";
const SESSIONS_PAGE_SIZE = 50;
const MAX_VIEWER_FILE_BYTES = 512 * 1024;
const FILES_MENU_HANDLERS = (globalThis[Symbol.for("thiscloud.filesMenuHandlers.v1")] ??= new Map());
const COMPOSER_POPUP_ACTION_KEY = "thiscloud.composer.popupAction.v1";
const GITHUB_AUTH_SHARED_KEY = "thiscloud.githubAuthStatus.v1";
const DISMISSED_STACK_RUN_STORAGE_KEY = "thiscloud.stackUpdates.dismissedRunId.v1";
const SETTINGS_HOT_RELOAD_PAGE_STORAGE_KEY = "thiscloud.settingsModal.activePage.v1";

function loadSettingsReloadPage() {
  try {
    const raw = localStorage.getItem(SETTINGS_HOT_RELOAD_PAGE_STORAGE_KEY);
    return typeof raw === "string" && raw.trim() ? raw.trim() : null;
  } catch {}
  return null;
}

function saveSettingsReloadPage(pageId) {
  if (checking()) return;
  try {
    if (pageId) localStorage.setItem(SETTINGS_HOT_RELOAD_PAGE_STORAGE_KEY, String(pageId));
    else localStorage.removeItem(SETTINGS_HOT_RELOAD_PAGE_STORAGE_KEY);
  } catch {}
}

function loadGithubApiCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(GITHUB_API_CACHE_STORAGE_KEY) ?? "null");
    if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  } catch {}
  return {};
}

function saveGithubApiCache(cacheMap) {
  if (checking()) return;
  try {
    localStorage.setItem(GITHUB_API_CACHE_STORAGE_KEY, JSON.stringify(cacheMap ?? {}));
  } catch {}
}

function loadDismissedStackRunId() {
  try {
    const raw = localStorage.getItem(DISMISSED_STACK_RUN_STORAGE_KEY);
    return typeof raw === "string" && raw.trim() ? raw.trim() : null;
  } catch {}
  return null;
}

function saveDismissedStackRunId(runId) {
  if (checking()) return;
  try {
    if (runId) localStorage.setItem(DISMISSED_STACK_RUN_STORAGE_KEY, String(runId));
    else localStorage.removeItem(DISMISSED_STACK_RUN_STORAGE_KEY);
  } catch {}
}

function loadTypographyPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(TYPOGRAPHY_PREFS_STORAGE_KEY) ?? "null");
    if (raw && typeof raw === "object") return normalizeTypographyPrefs(raw);
  } catch {}
  return normalizeTypographyPrefs(null);
}

function saveTypographyPrefs(prefs) {
  const normalized = normalizeTypographyPrefs({ ...(prefs ?? {}), updatedAt: Date.now() });
  if (!checking()) {
    try {
      localStorage.setItem(TYPOGRAPHY_PREFS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {}
  }
  return normalized;
}

function loadFloatingWindowSize(preset) {
  try {
    const raw = JSON.parse(localStorage.getItem(preset.storageKey) ?? "null");
    if (raw && typeof raw === "object") return clampFloatingWindowSize(raw.width, raw.height, preset);
  } catch {}
  return { width: preset.defaultWidth, height: preset.defaultHeight };
}

function saveFloatingWindowSize(preset, width, height) {
  if (checking()) return;
  try {
    localStorage.setItem(preset.storageKey, JSON.stringify(clampFloatingWindowSize(width, height, preset)));
  } catch {}
}

function loadSessionsModalSize() {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSIONS_MODAL_SIZE_STORAGE_KEY) ?? "null");
    if (raw && typeof raw === "object") return clampSessionsModalSize(raw.width, raw.height);
  } catch {}
  return { width: SESSIONS_MODAL_SIZE_LIMITS.defaultWidth, height: SESSIONS_MODAL_SIZE_LIMITS.defaultHeight };
}

function saveSessionsModalSize(width, height) {
  if (checking()) return;
  try {
    localStorage.setItem(SESSIONS_MODAL_SIZE_STORAGE_KEY, JSON.stringify(clampSessionsModalSize(width, height)));
  } catch {}
}

function loadFileViewerSize() {
  try {
    const raw = JSON.parse(localStorage.getItem(FILE_VIEWER_SIZE_STORAGE_KEY) ?? "null");
    if (raw && typeof raw === "object") return clampFileViewerSize(raw.width, raw.height);
  } catch {}
  return { width: FILE_VIEWER_SIZE_LIMITS.defaultWidth, height: FILE_VIEWER_SIZE_LIMITS.defaultHeight };
}

function saveFileViewerSize(width, height) {
  if (checking()) return;
  try {
    localStorage.setItem(FILE_VIEWER_SIZE_STORAGE_KEY, JSON.stringify(clampFileViewerSize(width, height)));
  } catch {}
}

function loadFileViewerSoftWrap() {
  try {
    const raw = localStorage.getItem(FILE_VIEWER_SOFT_WRAP_STORAGE_KEY);
    if (raw === "false") return false;
    if (raw === "true") return true;
  } catch {}
  return true;
}

function saveFileViewerSoftWrap(enabled) {
  if (checking()) return;
  try {
    localStorage.setItem(FILE_VIEWER_SOFT_WRAP_STORAGE_KEY, enabled ? "true" : "false");
  } catch {}
}

const FILE_VIEWER_PREVIEWS_REL_DIR = "mods/thiscloud-gentle-panel/.viewer-previews";
const STAGE_IMAGE_PREVIEW_SCRIPT = [
  "const fs = require('fs');",
  "const path = require('path');",
  "const [src, destDir, relDir, maxBytesRaw] = process.argv.slice(1);",
  "const maxBytes = Number(maxBytesRaw) || 26214400;",
  "try {",
  "  const st = fs.statSync(src);",
  "  if (!st.isFile()) { console.log(JSON.stringify({ ok: false, error: 'La ruta no es un archivo regular.' })); process.exit(0); }",
  "  if (st.size > maxBytes) { console.log(JSON.stringify({ ok: false, error: 'Imagen demasiado grande (supera 25 MiB). Usá «Externo ↗» para abrirla.' })); process.exit(0); }",
  "  fs.mkdirSync(destDir, { recursive: true, mode: 0o700 });",
  "  const cutoff = Date.now() - 3600000;",
  "  for (const name of fs.readdirSync(destDir)) {",
  "    try { const p = path.join(destDir, name); if (fs.statSync(p).mtimeMs < cutoff) fs.unlinkSync(p); } catch {}",
  "  }",
  "  const rawExt = path.extname(src).toLowerCase();",
  "  const safeExt = /^\\.(png|jpe?g|webp|gif|bmp|ico|svg)$/.test(rawExt) ? rawExt : '.png';",
  "  const fileName = 'fv-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + safeExt;",
  "  const dest = path.join(destDir, fileName);",
  "  fs.copyFileSync(src, dest);",
  "  try { fs.chmodSync(dest, 0o600); } catch {}",
  "  const buf = fs.readFileSync(src);",
  "  let width = 0, height = 0;",
  "  if (safeExt === '.png' && buf.length >= 24 && buf.toString('ascii', 1, 4) === 'PNG') {",
  "    width = buf.readUInt32BE(16); height = buf.readUInt32BE(20);",
  "  } else if (safeExt === '.gif' && buf.length >= 10 && buf.toString('ascii', 0, 3) === 'GIF') {",
  "    width = buf.readUInt16LE(6); height = buf.readUInt16LE(8);",
  "  } else if (safeExt === '.bmp' && buf.length >= 26 && buf.toString('ascii', 0, 2) === 'BM') {",
  "    width = Math.abs(buf.readInt32LE(18)); height = Math.abs(buf.readInt32LE(22));",
  "  } else if ((safeExt === '.jpg' || safeExt === '.jpeg') && buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {",
  "    let o = 2;",
  "    while (o + 9 < buf.length) {",
  "      if (buf[o] !== 0xff) { o += 1; continue; }",
  "      const m = buf[o + 1];",
  "      if (m === 0xc0 || m === 0xc1 || m === 0xc2) { height = buf.readUInt16BE(o + 5); width = buf.readUInt16BE(o + 7); break; }",
  "      if (m === 0xd8 || m === 0xd9 || m === 0x01) { o += 2; continue; }",
  "      const len = buf.readUInt16BE(o + 2); if (len < 2) break; o += 2 + len;",
  "    }",
  "  } else if (safeExt === '.webp' && buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {",
  "    const chunk = buf.toString('ascii', 12, 16);",
  "    if (chunk === 'VP8X') { width = 1 + buf.readUIntLE(24, 3); height = 1 + buf.readUIntLE(27, 3); }",
  "    else if (chunk === 'VP8 ') { width = buf.readUInt16LE(26) & 0x3fff; height = buf.readUInt16LE(28) & 0x3fff; }",
  "    else if (chunk === 'VP8L') { const bits = buf.readUInt32LE(21); width = (bits & 0x3fff) + 1; height = ((bits >> 14) & 0x3fff) + 1; }",
  "  } else if (safeExt === '.ico' && buf.length >= 8) {",
  "    width = buf[6] || 256; height = buf[7] || 256;",
  "  } else if (safeExt === '.svg') {",
  "    const head = buf.toString('utf8', 0, Math.min(buf.length, 4096));",
  "    const vb = head.match(/viewBox\\s*=\\s*[\"']\\s*[\\d.-]+\\s+[\\d.-]+\\s+([\\d.]+)\\s+([\\d.]+)/i);",
  "    const mw = head.match(/\\bwidth\\s*=\\s*[\"']\\s*([\\d.]+)/i);",
  "    const mh = head.match(/\\bheight\\s*=\\s*[\"']\\s*([\\d.]+)/i);",
  "    width = Math.round(Number(mw?.[1] || vb?.[1] || 0)); height = Math.round(Number(mh?.[1] || vb?.[2] || 0));",
  "  }",
  "  console.log(JSON.stringify({ ok: true, stagedAbsPath: dest, relPath: relDir + '/' + fileName, byteSize: st.size, width, height }));",
  "} catch (e) {",
  "  console.log(JSON.stringify({ ok: false, error: String(e && e.message || e) }));",
  "}",
].join("\n");

function loadShowIgnoredState() {
  try {
    return localStorage.getItem(SHOW_IGNORED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function saveShowIgnoredState(val) {
  if (checking()) return;
  try {
    localStorage.setItem(SHOW_IGNORED_STORAGE_KEY, val ? "true" : "false");
  } catch {}
}

const CLEAN_SESSION_SCREEN_STORAGE_KEY = "thiscloud-clean-session-screen-v1";

function loadCleanSessionScreenPref() {
  try {
    const raw = localStorage.getItem(CLEAN_SESSION_SCREEN_STORAGE_KEY);
    if (raw === "false") return false;
  } catch {}
  return true;
}

function saveCleanSessionScreenPref(val) {
  if (checking()) return;
  try {
    localStorage.setItem(CLEAN_SESSION_SCREEN_STORAGE_KEY, val ? "true" : "false");
  } catch {}
}

function loadDiffInspectorSize() {
  try {
    const raw = JSON.parse(localStorage.getItem(DIFF_INSPECTOR_SIZE_STORAGE_KEY) ?? "null");
    if (raw && typeof raw === "object") {
      return clampDiffInspectorSize(raw.width, raw.height);
    }
  } catch {}
  return {
    width: DIFF_INSPECTOR_SIZE_LIMITS.defaultWidth,
    height: DIFF_INSPECTOR_SIZE_LIMITS.defaultHeight,
  };
}

function saveDiffInspectorSize(width, height) {
  if (checking()) return;
  try {
    localStorage.setItem(DIFF_INSPECTOR_SIZE_STORAGE_KEY, JSON.stringify(clampDiffInspectorSize(width, height)));
  } catch {}
}

function formatByteSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

function loadInspectorSize() {
  try {
    const raw = JSON.parse(localStorage.getItem(INSPECTOR_SIZE_STORAGE_KEY) ?? "null");
    if (raw && typeof raw === "object") {
      return clampInspectorSize(raw.width, raw.height);
    }
  } catch {}
  return {
    width: INSPECTOR_SIZE_LIMITS.defaultWidth,
    height: INSPECTOR_SIZE_LIMITS.defaultHeight,
  };
}

function saveInspectorSize(width, height) {
  if (checking()) return;
  try {
    localStorage.setItem(INSPECTOR_SIZE_STORAGE_KEY, JSON.stringify(clampInspectorSize(width, height)));
  } catch {}
}

function loadJobInspectorSize() {
  try {
    const raw = JSON.parse(localStorage.getItem(JOB_INSPECTOR_SIZE_STORAGE_KEY) ?? "null");
    if (raw && typeof raw === "object") {
      return clampJobInspectorSize(raw.width, raw.height);
    }
  } catch {}
  return {
    width: JOB_INSPECTOR_SIZE_LIMITS.defaultWidth,
    height: JOB_INSPECTOR_SIZE_LIMITS.defaultHeight,
  };
}

function saveJobInspectorSize(width, height) {
  if (checking()) return;
  try {
    localStorage.setItem(JOB_INSPECTOR_SIZE_STORAGE_KEY, JSON.stringify(clampJobInspectorSize(width, height)));
  } catch {}
}

function loadCollapsedState() {
  try {
    const raw = JSON.parse(localStorage.getItem(COLLAPSE_STORAGE_KEY) ?? "{}");
    if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  } catch {}
  return {};
}

function saveCollapsedState(state) {
  if (checking()) return;
  try {
    localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

function loadNotesStoreLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(NOTES_STORAGE_KEY) ?? "null");
    return normalizeNotesStore(raw);
  } catch {
    return normalizeNotesStore(null);
  }
}

function saveNotesStoreLocal(storeInput) {
  if (checking()) return;
  try {
    const store = normalizeNotesStore(storeInput);
    localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(store));
    setShared(NOTES_SHARED_KEY, { notes: store.notes, deletedIds: store.deletedIds, t: Date.now() });
  } catch {}
}

function readFocusedContext() {
  const f = focused();
  const activeSpace = spaces().find((s) => s.active) ?? null;
  const activePane = f?.pane ? panes().find((p) => p.pane === f.pane) ?? null : null;
  const terminal = f?.shown ?? f?.terminal ?? activePane?.terminal ?? null;
  const cwd = activePane?.cwd ?? f?.cwd ?? activeSpace?.folder ?? null;
  const machine = f?.pane === null
    ? (terminal?.includes("/") ? terminal.split("/")[0] : null)
    : activeSpace?.machine ?? null;
  const activeTab = Array.isArray(activeSpace?.tabs)
    ? activeSpace.tabs.find((tb) => tb && (tb.id === f?.tab || tb.active)) ?? null
    : null;
  return {
    pane: f?.pane ?? null,
    terminal,
    cwd,
    machine,
    spaceId: activeSpace?.id ?? f?.space ?? null,
    spaceName: activeSpace?.name ?? null,
    tabId: f?.tab ?? activeTab?.id ?? null,
    tabTitle: activeTab?.name ?? activeTab?.title ?? activePane?.title ?? null,
  };
}

const SHARED_FEED_CACHE = {
  snapshots: [],
  companions: new Map(),
  extensionStatuses: new Map(),
  cliBridgeProbes: new Map(),
  commandsCatalogs: new Map(),
  mcpStates: new Map(),
  jobsStates: new Map(),
  transcribeBySession: new Map(),
  terminalMeta: new Map(),
  optimisticPermission: new Map(),
  optimisticEffort: new Map(),
  optimisticModel: new Map(),
  optimisticProfile: new Map(),
  remoteByMachine: new Map(),
  reviewModeByCwd: new Map(),
  reviewModeLoadingCwds: new Set(),
  lastReviewModeSyncAtByCwd: new Map(),
  pidAlive: new Map(),
  pidCheckedAt: 0,
  pidInFlight: null,
  watchers: new Map(),
  watcherOwner: null,
  subscribers: new Map(),
  pollOwner: null,
  pollTimer: null,
  pollIntervalMs: 0,
  trailingTimer: null,
  pendingTrailing: false,
  pendingForceMeta: false,
  pendingIncludeHeavy: false,
  pendingSource: null,
  localStats: null,
  rawFileCache: new Map(),
  liveStepCache: new Map(),
  rootsCache: null,
  rootsCachedAt: 0,
  feedDigest: "",
  lightDigest: "",
  heavyDigest: "",
  feedVersion: 0,
  perfCounters: {
    refreshRuns: 0,
    notifyCount: 0,
    skippedNotifyCount: 0,
    sessionParses: 0,
    sessionCacheHits: 0,
    bridgeParses: 0,
    bridgeCacheHits: 0,
    statusParses: 0,
    statusCacheHits: 0,
    commandParses: 0,
    commandCacheHits: 0,
    mcpParses: 0,
    mcpCacheHits: 0,
    jobsParses: 0,
    jobsCacheHits: 0,
  },
  lastRefreshAt: 0,
  lastMcpRefreshAt: 0,
  inFlight: false,
};

const HEAVY_WATCHER_SOURCES = new Set(["mcp", "jobs", "transcribe"]);

// Stage attachments under `<appHome>/data/...` (NOT inside `mods/<name>/`) so writing
// a pasted/picked thumbnail NEVER triggers Herdr's mod directory hot-reload!
const COMPOSER_ATTACHMENTS_REL_DIR = "data/thiscloud-composer-attachments";
function loadStackUpdatesCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(STACK_UPDATES_STORAGE_KEY) ?? "null");
    if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  } catch {}
  return null;
}

function saveStackUpdatesCache(state) {
  if (checking() || !state || typeof state !== "object") return;
  try {
    localStorage.setItem(STACK_UPDATES_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

let COMPOSER_ACTION_KEYS_BOUND = false;
let FILE_VIEWER_KEYS_BOUND = false;

function makeAttachmentUid() {
  return `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function safeExtForImage(filePath) {
  const clean = typeof filePath === "string" ? filePath.split("?")[0].split("#")[0] : "";
  const dot = clean.lastIndexOf(".");
  if (dot < 0) return ".png";
  const ext = clean.slice(dot).toLowerCase();
  if (/^\.(png|jpe?g|webp|gif|bmp|svg)$/.test(ext)) return ext === ".jpeg" ? ".jpg" : ext;
  return ".png";
}

function shortFolder(cwd) {
  if (typeof cwd !== "string" || !cwd) return null;
  const parts = cwd.replace(/[\\/]+$/, "").split(/[\\/]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : cwd;
}

function findLayoutNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const hit = findLayoutNode(child, id);
      if (hit) return hit;
    }
  }
  return null;
}

function readSavedRailSection() {
  try {
    return normalizeRailSection(localStorage.getItem(RAIL_SECTION_STORAGE_KEY));
  } catch {
    return "files";
  }
}

function saveRailSection(sectionId) {
  const norm = normalizeRailSection(sectionId);
  try {
    localStorage.setItem(RAIL_SECTION_STORAGE_KEY, norm);
  } catch {
    // Ignore storage unavailability during checks.
  }
  return norm;
}

const COMPOSER_MASCOT_BINDINGS = new Map();

class ComposerMascotView extends View {
  init(initialProps) {
    this.instanceId = typeof initialProps?.instanceId === "string" ? initialProps.instanceId : "";
  }

  render() {
    const binding = COMPOSER_MASCOT_BINDINGS.get(this.instanceId);
    if (!binding) return div().w(108).h_full().flex_none();
    const mascot = resolveMascotState(binding.snapshot, binding.companion, {
      frameIndex: binding.frameIndex ?? 0,
      rotationTick: binding.rotationTick ?? 0,
    });
    return renderMascotAvatar(
      mascot,
      binding.t,
      undefined,
      undefined,
      binding.onMascotClick,
      binding.fonts,
    );
  }
}

export default class ThiscloudGentlePanel extends View {
  trackTimer(handle) {
    if (!handle) return handle;
    if (!this._timers) this._timers = new Set();
    if (this._closed) {
      handle.cancel?.();
      return null;
    }
    this._timers.add(handle);
    return handle;
  }

  cancelTimer(handle) {
    if (!handle) return null;
    this._timers?.delete(handle);
    handle.cancel?.();
    return null;
  }

  syncFieldsFromSharedFeed() {
    this.snapshots = SHARED_FEED_CACHE.snapshots;
    this.companions = SHARED_FEED_CACHE.companions;
    this.extensionStatuses = SHARED_FEED_CACHE.extensionStatuses;
    this.commandsCatalogs = SHARED_FEED_CACHE.commandsCatalogs;
    this.mcpStates = SHARED_FEED_CACHE.mcpStates;
    this.jobsStates = SHARED_FEED_CACHE.jobsStates;
    this.transcribeBySession = SHARED_FEED_CACHE.transcribeBySession;
    this.terminalMeta = SHARED_FEED_CACHE.terminalMeta;
  }

  hasNonComposerSubscriber() {
    for (const view of SHARED_FEED_CACHE.subscribers.keys()) {
      if (view && !view._closed && !view.composerMode) return true;
    }
    return false;
  }

  notifyAllFeedSubscribers({ force = false } = {}) {
    const version = SHARED_FEED_CACHE.feedVersion;
    for (const [view, subCx] of [...SHARED_FEED_CACHE.subscribers.entries()]) {
      if (!view || view._closed) {
        SHARED_FEED_CACHE.subscribers.delete(view);
        continue;
      }
      view.syncFieldsFromSharedFeed();
      if (!force && !shouldNotifyViewForFeedVersion(view._lastFeedVersion, version)) {
        continue;
      }
      view._lastFeedVersion = version;
      SHARED_FEED_CACHE.perfCounters.notifyCount += 1;
      try {
        subCx?.notify?.();
      } catch {}
    }
  }

  hasReadyWatchers() {
    for (const entry of SHARED_FEED_CACHE.watchers.values()) {
      if (entry && entry.active && entry.ready) return true;
    }
    return false;
  }

  ensureSharedPollCoordinator() {
    if (checking()) return;
    const desiredPollMs = resolveEffectiveFallbackPollMs({
      hasWatchers: this.hasReadyWatchers(),
      watchedMs: DEFAULT_WATCHED_FALLBACK_POLL_MS,
      unwatchedMs: FALLBACK_POLL_MS,
    });
    if (
      SHARED_FEED_CACHE.pollOwner
      && !SHARED_FEED_CACHE.pollOwner._closed
      && SHARED_FEED_CACHE.pollTimer
      && SHARED_FEED_CACHE.pollIntervalMs === desiredPollMs
    ) {
      return;
    }
    if (SHARED_FEED_CACHE.pollTimer) {
      SHARED_FEED_CACHE.pollTimer.cancel?.();
      SHARED_FEED_CACHE.pollTimer = null;
    }
    SHARED_FEED_CACHE.pollOwner = null;
    SHARED_FEED_CACHE.pollIntervalMs = 0;
    let chosenView = null;
    let chosenCx = null;
    for (const [view, subCx] of SHARED_FEED_CACHE.subscribers) {
      if (!view || view._closed || !subCx) continue;
      chosenView = view;
      chosenCx = subCx;
      if (!view.composerMode) break;
    }
    if (!chosenView || !chosenCx) return;
    SHARED_FEED_CACHE.pollOwner = chosenView;
    SHARED_FEED_CACHE.pollIntervalMs = desiredPollMs;
    SHARED_FEED_CACHE.pollTimer = chosenCx.timer.every(desiredPollMs, (tickCx) => {
      if (chosenView._closed) {
        SHARED_FEED_CACHE.pollTimer?.cancel?.();
        SHARED_FEED_CACHE.pollTimer = null;
        SHARED_FEED_CACHE.pollOwner = null;
        SHARED_FEED_CACHE.pollIntervalMs = 0;
        this.ensureSharedPollCoordinator();
        return;
      }
      if (window()?.visible === false || window()?.active === false) return;
      chosenView.scheduleRefresh(tickCx, false);
    });
  }

  registerFeedSubscriber(cx) {
    if (checking() || !cx) return;
    SHARED_FEED_CACHE.subscribers.set(this, cx);
    this.ensureSharedPollCoordinator();
  }

  unregisterFeedSubscriber() {
    SHARED_FEED_CACHE.subscribers.delete(this);
    if (SHARED_FEED_CACHE.pollOwner === this) {
      SHARED_FEED_CACHE.pollTimer?.cancel?.();
      SHARED_FEED_CACHE.pollTimer = null;
      SHARED_FEED_CACHE.pollOwner = null;
      this.ensureSharedPollCoordinator();
    }
    if (SHARED_FEED_CACHE.watcherOwner === this) {
      for (const handle of SHARED_FEED_CACHE.watchers.values()) {
        handle?.cancel?.();
      }
      SHARED_FEED_CACHE.watchers.clear();
      SHARED_FEED_CACHE.watcherOwner = null;
      for (const [nextView, nextCx] of SHARED_FEED_CACHE.subscribers) {
        if (nextView && !nextView._closed && nextCx && Array.isArray(nextView.roots) && nextView.roots.length > 0) {
          nextView.ensureWatchers(nextView.roots, nextCx);
          break;
        }
      }
    }
    if (SHARED_FEED_CACHE.subscribers.size === 0 && SHARED_FEED_CACHE.trailingTimer) {
      SHARED_FEED_CACHE.trailingTimer.cancel?.();
      SHARED_FEED_CACHE.trailingTimer = null;
      SHARED_FEED_CACHE.pendingTrailing = false;
      SHARED_FEED_CACHE.pendingForceMeta = false;
      SHARED_FEED_CACHE.pendingIncludeHeavy = false;
      SHARED_FEED_CACHE.pendingSource = null;
    }
  }

  close() {
    this._closed = true;
    this.unregisterFeedSubscriber();
    if (this._composerOverlayToken && shared(COMPOSER_OVERLAY_POPUP_SHARED_KEY) === this._composerOverlayToken) {
      setShared(COMPOSER_OVERLAY_POPUP_SHARED_KEY, null);
    }
    this.stopVoiceStatePolling();
    this.stopProvidersModalPolling();
    if (this.voice?.errorTimer) {
      this.voice.errorTimer = this.cancelTimer(this.voice.errorTimer);
    }
    if (this.transcribePollTimer) {
      this.transcribePollTimer = this.cancelTimer(this.transcribePollTimer);
    }
    if (this.mascotTimer) {
      this.mascotTimer = this.cancelTimer(this.mascotTimer);
    }
    if (this.mascotSyncTimer) {
      this.mascotSyncTimer = this.cancelTimer(this.mascotSyncTimer);
    }
    if (this.mascotInstanceId) {
      COMPOSER_MASCOT_BINDINGS.delete(this.mascotInstanceId);
    }
    if (this.composerMascotView) {
      try {
        this.composerMascotView.release?.();
      } catch {
        // Ignore already-released entity handle on shutdown.
      }
      this.composerMascotView = null;
    }
    if (this.composerScrollTimer) {
      this.composerScrollTimer = this.cancelTimer(this.composerScrollTimer);
    }
    if (this.composerDeliveryNoticeTimer) {
      this.composerDeliveryNoticeTimer = this.cancelTimer(this.composerDeliveryNoticeTimer);
    }
    if (this.fileViewer) {
      this.fileViewer.logTailTimer = this.cancelTimer(this.fileViewer.logTailTimer);
      this.fileViewer.logScrollTimer = this.cancelTimer(this.fileViewer.logScrollTimer);
      this.fileViewer.formatTimer = this.cancelTimer(this.fileViewer.formatTimer);
      this.fileViewer.savedTimer = this.cancelTimer(this.fileViewer.savedTimer);
      this.fileViewer.copiedTimer = this.cancelTimer(this.fileViewer.copiedTimer);
    }
    if (this.settingsModal?.updateLogScrollTimer) {
      this.settingsModal.updateLogScrollTimer = this.cancelTimer(this.settingsModal.updateLogScrollTimer);
    }
    if (this.contextPopover) {
      this.contextPopover.compactTimer = this.cancelTimer(this.contextPopover.compactTimer);
      this.contextPopover.copiedTimer = this.cancelTimer(this.contextPopover.copiedTimer);
    }
    if (this.inspector?.copiedTimer) {
      this.inspector.copiedTimer = this.cancelTimer(this.inspector.copiedTimer);
    }
    if (this.filesMenu?.scroll) {
      this.filesMenu.scroll.release?.();
    }
    if (this.jobInspector?.copiedTimer) {
      this.jobInspector.copiedTimer = this.cancelTimer(this.jobInspector.copiedTimer);
    }
    if (this.jobInspector?.noticeTimer) {
      this.jobInspector.noticeTimer = this.cancelTimer(this.jobInspector.noticeTimer);
    }
    if (this.jobInspector?.scrollTimer) {
      this.jobInspector.scrollTimer = this.cancelTimer(this.jobInspector.scrollTimer);
    }
    if (this.diffInspector?.copiedTimer) {
      this.diffInspector.copiedTimer = this.cancelTimer(this.diffInspector.copiedTimer);
    }
    if (this.copiedTimer) {
      this.copiedTimer = this.cancelTimer(this.copiedTimer);
    }
    if (this.copiedChangeTimer) {
      this.copiedChangeTimer = this.cancelTimer(this.copiedChangeTimer);
    }
    if (this.filesCopiedTimer) {
      this.filesCopiedTimer = this.cancelTimer(this.filesCopiedTimer);
    }
    if (this.sessionsCopiedTimer) {
      this.sessionsCopiedTimer = this.cancelTimer(this.sessionsCopiedTimer);
    }
    if (this.sessionsModal?.copiedTimer) {
      this.sessionsModal.copiedTimer = this.cancelTimer(this.sessionsModal.copiedTimer);
    }
    if (this._timers) {
      for (const timer of this._timers) {
        timer?.cancel?.();
      }
      this._timers.clear();
    }
    if (this.watchers) {
      for (const handle of this.watchers.values()) {
        handle?.cancel?.();
      }
      this.watchers.clear();
    }
  }

  init(_props, cx) {
    this._closed = false;
    this._timers = new Set();
    this.scroll = ScrollHandle.new();

    const initProps = props() ?? {};
    const isComposerPopupOverlay = Boolean(
      initProps.permissionsPopover
        || initProps.attachMenuPopover
        || initProps.quickMenuPopover
        || initProps.planLimitsPopover
        || initProps.effortPopover
        || initProps.modelPickerPopover
        || initProps.contextPopover
        || initProps.usagePopover
        || initProps.reviewPopover,
    );
    if (isComposerPopupOverlay) {
      this._composerOverlayToken = String(
        initProps.overlay || `ov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      );
      if (!checking()) {
        setShared(COMPOSER_OVERLAY_POPUP_SHARED_KEY, this._composerOverlayToken);
      }
    }

    const permissionsPopover = props()?.permissionsPopover ?? null;
    if (permissionsPopover) {
      this.permissionsPopover = {
        permissionsModel: permissionsPopover.permissionsModel ?? null,
        originId: permissionsPopover.originId ?? null,
      };
      return;
    }

    const attachMenuPopover = props()?.attachMenuPopover ?? null;
    if (attachMenuPopover) {
      this.attachMenuPopover = {
        open: true,
        originId: attachMenuPopover.originId ?? null,
      };
      return;
    }

    const quickMenuPopover = props()?.quickMenuPopover ?? null;
    if (quickMenuPopover) {
      this.quickMenuPopover = {
        open: true,
        originId: quickMenuPopover.originId ?? null,
      };
      return;
    }

    const planLimitsPopover = props()?.planLimitsPopover ?? null;
    if (planLimitsPopover) {
      this.planLimitsPopover = {
        planModel: planLimitsPopover.planModel ?? null,
        snapshotPath: planLimitsPopover.snapshotPath ?? null,
        machine: planLimitsPopover.machine ?? null,
        originId: planLimitsPopover.originId ?? null,
        refreshing: Boolean(planLimitsPopover.refreshing),
      };
      if (!checking() && this.planLimitsPopover.refreshing && this.planLimitsPopover.snapshotPath) {
        this.schedulePlanLimitsPopoverReload(cx, 1200);
      }
      return;
    }

    const effortPopover = props()?.effortPopover ?? null;
    if (effortPopover) {
      const epMachine = effortPopover.machine ?? effortPopover.snapshot?._machine ?? null;
      this.effortPopover = {
        snapshot: effortPopover.snapshot ?? null,
        machine: epMachine,
        currentLevel: normalizeEffortLevel(effortPopover.currentLevel ?? effortPopover.snapshot?.model?.effort ?? "medium"),
        thinkingShown: effortPopover.thinkingShown !== false,
        settingsPath: effortPopover.settingsPath ?? null,
        originId: effortPopover.originId ?? null,
        focus: cx.focus_handle(),
      };
      this.effortPopover.focus.focus();
      if (!checking() && this.effortPopover.settingsPath) {
        const sp = this.effortPopover.settingsPath;
        const host = this.getHostTransport(epMachine);
        cx.spawn(async (innerCx) => {
          const raw = await host.readText(sp).catch(() => null);
          if (raw !== null && this.effortPopover) {
            this.effortPopover.thinkingShown = !readHideThinkingBlock(raw);
            innerCx.notify();
          }
        });
      }
      return;
    }

    const usageModal = props()?.usageModal ?? null;
    if (usageModal) {
      const umMachine = usageModal.machine ?? usageModal.activeSnapshot?._machine ?? null;
      const modalAgentDir = (usageModal.agentDir ?? (umMachine ? "" : `${home()}/.gentle-shell/agent`)).replace(/\/+$/, "");
      const cachedStats =
        !umMachine &&
        SHARED_FEED_CACHE.localStats &&
        SHARED_FEED_CACHE.localStats.agentDir === modalAgentDir &&
        Date.now() - SHARED_FEED_CACHE.localStats.at < 120_000
          ? SHARED_FEED_CACHE.localStats
          : null;
      this.usageModal = {
        tab: usageModal.tab === "stats" ? "stats" : "subscription",
        machine: umMachine,
        activeSnapshot: usageModal.activeSnapshot ?? null,
        snapshots: Array.isArray(usageModal.snapshots) ? usageModal.snapshots : [],
        agentDir: modalAgentDir,
        statsRange: "all",
        chartMetric: "tokens",
        statsByRange: cachedStats ? cachedStats.ranges : null,
        statsSourceLabel: cachedStats?.sourceLabel ?? "Desde Gentle Shell",
        statsRecords: null,
        statsLoading: false,
        refreshing: false,
        scroll: ScrollHandle.new(),
        focus: cx.focus_handle(),
        ...loadFloatingWindowSize(FLOATING_WINDOW_PRESETS.usage),
        restoreSize: null,
        resize: null,
      };
      this.usageModal.focus.focus();
      if (!checking()) {
        this.reloadUsageModalSnapshots(cx);
      }
      return;
    }

    const modelPickerPopover = props()?.modelPickerPopover ?? null;
    if (modelPickerPopover) {
      const searchInput = InputState.new({ placeholder: "Buscar modelos..." });
      const snap = modelPickerPopover.snapshot ?? null;
      const mpMachine = modelPickerPopover.machine ?? snap?._machine ?? null;
      const mpHomeDir = typeof modelPickerPopover.homeDir === "string" ? modelPickerPopover.homeDir : "";
      this.modelPickerPopover = {
        snapshot: snap,
        machine: mpMachine,
        homeDir: mpHomeDir,
        agentDir: modelPickerPopover.agentDir ?? snap?.identity?.agentDir ?? (mpMachine ? "" : `${home()}/.gentle-shell/agent`),
        sessionId: snap?.identity?.sessionId ?? null,
        currentProvider: modelPickerPopover.currentProvider ?? snap?.model?.provider ?? "",
        currentModelId: modelPickerPopover.currentModelId ?? snap?.model?.id ?? "",
        activeProfileName: modelPickerPopover.activeProfileName ?? snap?.model?.profile?.name ?? snap?.profiles?.active ?? null,
        originId: modelPickerPopover.originId ?? null,
        query: "",
        selectedIndex: 0,
        models: buildFallbackModelsCatalog(snap),
        isFallbackCatalog: true,
        statusMessage: null,
        searchInput,
        scroll: ScrollHandle.new(),
      };
      searchInput.on("change", (_e, innerCx) => {
        if (!this.modelPickerPopover) return;
        const next = searchInput.value();
        if (next !== this.modelPickerPopover.query) {
          this.modelPickerPopover.query = next;
          this.modelPickerPopover.selectedIndex = 0;
          innerCx.notify();
        }
      });
      searchInput.on("submit", () => {
        const mp = this.modelPickerPopover;
        if (!mp) return;
        const { flatItems } = buildModelPickerSections(mp.models, {
          currentProvider: mp.currentProvider,
          currentModelId: mp.currentModelId,
          query: mp.query,
        });
        const picked = flatItems[Math.max(0, Math.min(flatItems.length - 1, mp.selectedIndex))];
        if (!picked) return;
        setShared(COMPOSER_POPUP_ACTION_KEY, {
          t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          originId: mp.originId ?? null,
          type: "pick-model",
          provider: picked.provider,
          modelId: picked.id,
        });
        closeOverlay(props().overlay);
      });
      searchInput.focus();
      if (!checking()) {
        this.loadModelPickerCatalog(cx);
      }
      return;
    }

    const profilesModal = props()?.profilesModal ?? null;
    if (profilesModal) {
      const snap = profilesModal.snapshot ?? null;
      const pmMachine = profilesModal.machine ?? snap?._machine ?? null;
      const pmHomeDir = typeof profilesModal.homeDir === "string" ? profilesModal.homeDir : "";
      const agentDir = profilesModal.agentDir ?? snap?.identity?.agentDir ?? (pmMachine ? "" : `${home()}/.gentle-shell/agent`);
      const nameInput = InputState.new({ placeholder: "Nombre del perfil (ej. Gemini-Custom)" });
      const modelFilterInput = InputState.new({ placeholder: "Filtrar modelos..." });
      this.profilesModal = {
        snapshot: snap,
        machine: pmMachine,
        homeDir: pmHomeDir,
        agentDir,
        profilesPath: resolveProfilesJsonPath(agentDir, pmMachine ? pmHomeDir : home()),
        originId: profilesModal.originId ?? null,
        doc: null,
        rawFileText: null,
        baselineSerialized: "",
        selectedProfile: snap?.model?.profile?.name ?? snap?.profiles?.active ?? snap?.profiles?.default ?? null,
        sessionProfileName: snap?.model?.profile?.name ?? snap?.profiles?.active ?? null,
        availableModels: buildFallbackModelsCatalog(snap),
        sidebarMode: null,
        nameInput,
        confirmDeleteName: null,
        editingCell: null,
        modelFilterInput,
        modelFilterQuery: "",
        pendingConfirmation: null,
        isSaving: false,
        isApplying: false,
        statusMessage: null,
        statusTone: "muted",
        errorMessage: null,
        sidebarScroll: ScrollHandle.new(),
        tableScroll: ScrollHandle.new(),
        focus: cx.focus_handle(),
        ...loadFloatingWindowSize(FLOATING_WINDOW_PRESETS.profiles),
        restoreSize: null,
        resize: null,
      };
      this.profilesModal.focus.focus();
      modelFilterInput.on("change", (_e, innerCx) => {
        if (!this.profilesModal) return;
        const next = modelFilterInput.value();
        if (next !== this.profilesModal.modelFilterQuery) {
          this.profilesModal.modelFilterQuery = next;
          innerCx.notify();
        }
      });
      nameInput.on("submit", (_e, innerCx) => this.confirmProfilesNameForm(innerCx));
      if (!checking()) {
        this.loadProfilesModalData(cx);
      }
      return;
    }

    const providersModal = props()?.providersModal ?? null;
    if (providersModal) {
      const snap = providersModal.snapshot ?? null;
      const agentDir = providersModal.agentDir ?? snap?.identity?.agentDir ?? `${home()}/.gentle-shell/agent`;
      const cwd = providersModal.cwd ?? snap?.project?.cwd ?? snap?.identity?.realCwd ?? snap?.identity?.cwd ?? null;
      const searchInput = InputState.new({ placeholder: "Buscar proveedores" });
      const initialQuery = typeof providersModal.initialQuery === "string" ? providersModal.initialQuery.trim() : "";
      if (initialQuery) searchInput.set_value(initialQuery);
      const answerInput = InputState.new({ placeholder: "" });
      this.providersModal = {
        snapshot: snap,
        agentDir,
        cwd,
        originId: providersModal.originId ?? null,
        providers: [],
        query: initialQuery,
        loading: true,
        busyProvider: null,
        errorMessage: null,
        statusMessage: null,
        statusTone: "muted",
        confirmLogoutProvider: null,
        flow: null,
        openedAuthUrl: null,
        lastPromptId: null,
        pollTimer: null,
        searchInput,
        answerInput,
        scroll: ScrollHandle.new(),
        focus: cx.focus_handle(),
        ...loadFloatingWindowSize(FLOATING_WINDOW_PRESETS.providers),
        restoreSize: null,
        resize: null,
      };
      searchInput.on("change", (_e, innerCx) => {
        if (!this.providersModal) return;
        const next = searchInput.value();
        if (next !== this.providersModal.query) {
          this.providersModal.query = next;
          innerCx.notify();
        }
      });
      answerInput.on("submit", (_e, innerCx) => {
        const promptId = this.providersModal?.flow?.prompt?.id;
        if (promptId) this.submitProvidersModalAnswer(promptId, innerCx);
      });
      searchInput.focus();
      if (!checking()) {
        this.loadProvidersModalList(cx);
        const autoLogin = providersModal.autoStartLogin ?? null;
        if (autoLogin?.id) {
          cx.timer.after(10, (innerCx) => {
            this.startProvidersModalLogin(autoLogin, autoLogin.authType || "cli_bridge", innerCx);
          });
        }
      }
      return;
    }

    const contextPopover = props()?.contextPopover ?? null;
    if (contextPopover) {
      this.contextPopover = {
        snapshot: contextPopover.snapshot ?? null,
        terminal: contextPopover.terminal ?? null,
        machine: contextPopover.machine ?? null,
        anchorEvent: contextPopover.anchorEvent ?? null,
        messageBreakdown: contextPopover.messageBreakdown ?? null,
        autoCompactEnabled: typeof contextPopover.autoCompactEnabled === "boolean"
          ? contextPopover.autoCompactEnabled
          : true,
        savingAutoCompact: false,
        sessionInfoOpen: Boolean(contextPopover.sessionInfoOpen),
        compactSent: false,
        compactTimer: null,
        copiedField: null,
        copiedTimer: null,
        scroll: ScrollHandle.new(),
      };
      if (!checking()) {
        this.loadContextPopoverDetails(cx);
      }
      return;
    }

    const usagePopover = props()?.usagePopover ?? null;
    if (usagePopover) {
      this.usagePopover = {
        snapshot: usagePopover.snapshot ?? null,
        machine: usagePopover.machine ?? usagePopover.snapshot?._machine ?? null,
        lastUsage: usagePopover.lastUsage ?? null,
      };
      if (!checking()) {
        this.loadUsagePopoverDetails(cx);
      }
      return;
    }

    const inspectAgent = props()?.inspectAgent ?? null;
    if (inspectAgent) {
      const initialSize = loadInspectorSize();
      this.inspector = {
        agent: inspectAgent,
        rawText: null,
        thread: null,
        loading: true,
        copiedKind: null,
        copiedTimer: null,
        width: initialSize.width,
        height: initialSize.height,
        restoreSize: null,
        resize: null,
        focus: cx.focus_handle(),
      };
      this.inspector.focus.focus();
      if (!checking()) {
        this.loadInspectorThread(cx);
        if (!isAgentTerminalState(inspectAgent?.state)) {
          this.inspector.pollTimer = this.trackTimer(cx.timer.every(1200, (cx) => {
            if (this._closed || !this.inspector || window()?.visible === false || window()?.active === false) return;
            if (isAgentTerminalState(this.inspector.thread?.status ?? this.inspector.agent?.state)) {
              this.inspector.pollTimer = this.cancelTimer(this.inspector.pollTimer);
              return;
            }
            this.loadInspectorThread(cx);
          }));
        }
      }
      return;
    }

    const inspectJob = props()?.inspectJob ?? null;
    if (inspectJob) {
      const initialSize = loadJobInspectorSize();
      this.jobInspector = {
        job: inspectJob.job,
        machine: inspectJob.machine ?? null,
        agentDir: inspectJob.agentDir ?? null,
        sessionId: inspectJob.sessionId ?? null,
        outputText: "",
        outputPath: inspectJob.job?.outputPath ?? null,
        truncated: false,
        loading: true,
        followTail: true,
        outputPollInFlight: false,
        outputLastKey: "",
        scrollTimer: null,
        actionPending: false,
        actionNotice: null,
        noticeTimer: null,
        copiedKind: null,
        copiedTimer: null,
        width: initialSize.width,
        height: initialSize.height,
        restoreSize: null,
        resize: null,
        focus: cx.focus_handle(),
      };
      this.jobInspector.focus.focus();
      if (!checking()) {
        this.loadJobInspectorOutput(cx);
        if (!isJobTerminalState(inspectJob?.job?.status)) {
          this.ensureJobInspectorPolling(cx);
        }
      }
      return;
    }

    const inspectChange = props()?.inspectChange ?? null;
    if (inspectChange) {
      const initialSize = loadDiffInspectorSize();
      this.diffInspector = {
        cwd: inspectChange.cwd ?? null,
        machine: inspectChange.machine ?? null,
        branch: inspectChange.branch ?? null,
        files: Array.isArray(inspectChange.files) ? inspectChange.files : [],
        selectedPath: inspectChange.selectedPath ?? inspectChange.files?.[0]?.path ?? null,
        treeFilter: "all",
        collapsedDirs: new Set(),
        viewMode: "split",
        repoContext: { github: null, syncLabel: null, pr: null },
        diffCache: new Map(),
        copiedKind: null,
        copiedTimer: null,
        width: initialSize.width,
        height: initialSize.height,
        restoreSize: null,
        resize: null,
        focus: cx.focus_handle(),
        treeScroll: ScrollHandle.new(),
        diffScroll: ScrollHandle.new(),
      };
      this.diffInspector.focus.focus();
      if (!checking()) {
        this.loadDiffRepoContext(cx);
        if (this.diffInspector.selectedPath) {
          this.loadDiffForPath(this.diffInspector.selectedPath, cx);
        }
      }
      return;
    }

    const inspectFile = props()?.inspectFile ?? null;
    if (inspectFile) {
      this.gentleFonts = this.resolveHostFonts();
      const initialSize = loadFileViewerSize();
      const fileKind = classifyViewerFile(inspectFile.relPath ?? "");
      const isLogStream = Boolean(inspectFile.followTail || inspectFile.readOnlyLog);
      this.fileViewer = {
        cwd: inspectFile.cwd ?? null,
        machine: inspectFile.machine ?? null,
        relPath: inspectFile.relPath ?? "",
        absPath: inspectFile.absPath ?? joinRootPath(inspectFile.cwd, inspectFile.relPath),
        branch: inspectFile.branch ?? null,
        changeFiles: Array.isArray(inspectFile.changeFiles) ? inspectFile.changeFiles : [],
        hasGitChange: Boolean(inspectFile.hasGitChange),
        language: resolveEditorLanguage(inspectFile.relPath ?? ""),
        fileKind,
        isLogStream,
        followTail: isLogStream ? inspectFile.followTail !== false : false,
        logLines: [],
        logRawText: "",
        logLastKey: "",
        logScroll: ScrollHandle.new(),
        logTailTimer: null,
        logScrollTimer: null,
        logPollInFlight: false,
        viewMode: fileKind.defaultMode,
        softWrap: loadFileViewerSoftWrap(),
        editorState: null,
        originalText: "",
        imagePreview: null,
        imageZoomMode: "fit",
        imageZoomFactor: 1,
        imageBackdrop: "dark",
        dirty: false,
        saving: false,
        savedNotice: false,
        savedTimer: null,
        formatNotice: null,
        formatTimer: null,
        loading: true,
        error: null,
        copiedKind: null,
        copiedTimer: null,
        width: initialSize.width,
        height: initialSize.height,
        restoreSize: null,
        resize: null,
        focus: cx.focus_handle(),
      };
      this.fileViewer.focus.focus();
      if (!checking() && !FILE_VIEWER_KEYS_BOUND && typeof cx?.bind_keys === "function") {
        try {
          cx.bind_keys([
            { keystroke: "escape", action: "thiscloud_file_viewer_close", context: "ThiscloudFileViewer" },
            { keystroke: "escape", action: "thiscloud_file_viewer_close", context: "ThiscloudFileViewer > Input" },
            { keystroke: "escape", action: "thiscloud_file_viewer_close", context: "ThiscloudFileViewer > Editor" },
          ]);
          FILE_VIEWER_KEYS_BOUND = true;
        } catch (err) {
          console.error("[thiscloud-gentle-panel] fileViewer bind_keys failed:", err);
        }
      }
      if (!checking()) {
        if (isLogStream) {
          this.loadFileViewerLogStream(cx, { initial: true });
          this.fileViewer.logTailTimer = this.trackTimer(cx.timer.every(450, (innerCx) => {
            if (this._closed || !this.fileViewer?.isLogStream || window()?.visible === false) return;
            this.loadFileViewerLogStream(innerCx);
          }));
        } else {
          this.loadFileViewerContent(cx);
        }
      }
      return;
    }

    const filesMenu = props()?.filesMenu ?? null;
    if (filesMenu) {
      this.filesMenu = {
        menuId: filesMenu.menuId,
        items: Array.isArray(filesMenu.items) ? filesMenu.items : [],
        rowHeight: filesMenu.rowHeight ?? null,
        scroll: ScrollHandle.new(),
        focus: cx.focus_handle(),
      };
      this.filesMenu.focus.focus();
      return;
    }

    const inspectMcp = props()?.inspectMcp ?? null;
    if (inspectMcp) {
      this.gentleFonts = this.resolveHostFonts();
      const toolSearchInput = InputState.new({ placeholder: "Buscar tool por nombre, descripción o modo…" });
      const rulePatternInput = InputState.new({ placeholder: "ej. get_*, delete_* o nombre exacto" });
      const timeoutInput = InputState.new({ placeholder: "60" });
      const descriptionInput = InputState.new({ placeholder: "Descripción en una oración para prompt / codemode" });
      this.mcpInspectorModal = {
        snapshot: inspectMcp.snapshot ?? null,
        machine: inspectMcp.machine ?? inspectMcp.snapshot?._machine ?? null,
        sessionId: inspectMcp.sessionId ?? inspectMcp.snapshot?.identity?.sessionId ?? null,
        agentDir: inspectMcp.agentDir ?? inspectMcp.snapshot?.identity?.agentDir ?? null,
        serverName: inspectMcp.serverName ?? null,
        mcpState: inspectMcp.mcpState ?? null,
        fallbackServers: Array.isArray(inspectMcp.fallbackServers) ? inspectMcp.fallbackServers : [],
        companion: inspectMcp.companion ?? null,
        toolSearch: "",
        toolSearchInput,
        rulePatternInput,
        timeoutInput,
        descriptionInput,
        newRuleExposure: "direct",
        busy: false,
        statusMessage: null,
        errorMessage: null,
        width: 820,
        height: 620,
        fonts: this.gentleFonts,
        focus: cx.focus_handle(),
        sidebarScroll: ScrollHandle.new(),
        contentScroll: ScrollHandle.new(),
        syncedServerKey: null,
      };
      toolSearchInput.on("change", (_e, innerCx) => {
        const next = toolSearchInput.value();
        if (next !== this.mcpInspectorModal.toolSearch) {
          this.mcpInspectorModal.toolSearch = next;
          innerCx.notify();
        }
      });
      this.syncMcpInspectorInputs(this.mcpInspectorModal);
      this.mcpInspectorModal.focus.focus();
      if (!checking()) {
        this.refreshMcpInspectorState(cx);
        this.trackTimer(cx.timer.every(1500, (innerCx) => {
          if (this._closed || window()?.visible === false || window()?.active === false) return;
          this.refreshMcpInspectorState(innerCx);
        }));
      }
      return;
    }

    const inspectSessions = props()?.inspectSessions ?? null;
    if (inspectSessions) {
      const initialSize = loadSessionsModalSize();
      const searchInput = InputState.new({ placeholder: "Busca por nombre, primer mensaje o ruta" });
      const renameInput = InputState.new({ placeholder: "Nuevo nombre de sesión" });
      this.sessionsModal = {
        agentDir: inspectSessions.agentDir ?? null,
        cwd: inspectSessions.cwd ?? null,
        machine: inspectSessions.machine ?? null,
        activeSessionId: inspectSessions.activeSessionId ?? null,
        liveSessionIds: new Set(Array.isArray(inspectSessions.liveSessionIds) ? inspectSessions.liveSessionIds : []),
        scope: inspectSessions.scope === "all" ? "all" : "project",
        limit: SESSIONS_PAGE_SIZE,
        hasMore: false,
        sessions: [],
        loading: true,
        error: null,
        searchQuery: "",
        searchInput,
        renamingSession: null,
        renameError: null,
        renameInput,
        confirmingTrash: null,
        copiedId: null,
        copiedTimer: null,
        width: initialSize.width,
        height: initialSize.height,
        restoreSize: null,
        resize: null,
        focus: cx.focus_handle(),
        listScroll: ScrollHandle.new(),
      };
      searchInput.on("change", (_e, cx) => {
        const next = searchInput.value();
        if (next !== this.sessionsModal.searchQuery) {
          this.sessionsModal.searchQuery = next;
          cx.notify();
        }
      });
      searchInput.on("submit", (_e, cx) => this.openFirstSessionMatch(this.sessionsModal, cx));
      renameInput.on("submit", (_e, cx) => this.confirmModalRenameSession(cx));
      searchInput.focus();
      if (!checking()) {
        this.loadModalSessions(cx);
      }
      return;
    }

    const reviewModePopup = props()?.reviewModePopup ?? null;
    if (reviewModePopup) {
      this.gentleFonts = this.resolveHostFonts();
      this.reviewModePopup = {
        cwd: reviewModePopup.cwd ?? null,
        machine: reviewModePopup.machine ?? null,
        state: reviewModePopup.initialState ?? null,
        loading: !reviewModePopup.initialState,
        busy: false,
        error: null,
        pendingConfirm: null,
      };
      if (!checking()) {
        this.refreshReviewModePopup(cx);
      }
      return;
    }

    const settingsModal = props()?.settingsModal ?? null;
    if (settingsModal) {
      this.gentleFonts = this.resolveHostFonts();
      const searchInputState = InputState.new({ placeholder: "Buscar un ajuste…" });
      const themeSearchInputState = InputState.new({ placeholder: "Buscar temas…" });
      const themeAccentInputState = InputState.new({ placeholder: "#f4a1b5" });
      const fontSearchInputState = InputState.new({ placeholder: "Buscar fuente instalada…" });
      const voiceReplFromInput = InputState.new({ placeholder: "Cuando escucha… ej. Disclose Center" });
      const voiceReplToInput = InputState.new({ placeholder: "Reemplazar por… ej. Thiscloud Center" });
      const voiceReplTestInput = InputState.new({ placeholder: "Escribí una frase para probar los reemplazos en vivo…" });
      const sharedWave = shared(VOICE_WAVEFORM_SHARED_KEY);
      const sharedComposerLayout = shared(COMPOSER_LAYOUT_SHARED_KEY);
      const initialComposerLayout = sharedComposerLayout
        ? normalizeComposerLayoutPrefs(sharedComposerLayout)
        : loadComposerLayoutPrefs();
      if (!checking() && sharedComposerLayout === undefined) {
        setShared(COMPOSER_LAYOUT_SHARED_KEY, initialComposerLayout);
      }
      const cleanSessionScreen = shared(CLEAN_SESSION_SCREEN_SHARED_KEY) ?? loadCleanSessionScreenPref();
      if (!checking() && shared(CLEAN_SESSION_SCREEN_SHARED_KEY) === undefined) {
        setShared(CLEAN_SESSION_SCREEN_SHARED_KEY, cleanSessionScreen !== false);
      }
      const cachedUpdates = shared(STACK_UPDATES_SHARED_KEY) ?? loadStackUpdatesCache();
      const currentSettings = settings() ?? {};
      const activeThemeId = shared(ACTIVE_THEME_SHARED_KEY) ?? currentSettings.theme ?? "rosefall-pink";
      const restoredSettingsPage = loadSettingsReloadPage();
      const resolvedSettingsPage = restoredSettingsPage ?? settingsModal.initialPage ?? DEFAULT_SETTINGS_PAGE;
      saveSettingsReloadPage(resolvedSettingsPage);
      this.settingsModal = {
        machine: settingsModal.machine ?? settingsModal.snapshot?._machine ?? null,
        agentDir: settingsModal.agentDir ?? ((settingsModal.machine ?? settingsModal.snapshot?._machine) ? "" : `${home()}/.gentle-shell/agent`),
        cwd: settingsModal.cwd ?? null,
        snapshot: settingsModal.snapshot ?? null,
        activePage: resolvedSettingsPage,
        expandedGroups: { general: true, appearance: true, agents: true, models: false, integrations: true, updates: true },
        searchQuery: "",
        searchInputState,
        activeThemeId,
        themeSearchQuery: "",
        themeSearchInputState,
        themeModeFilter: "all",
        themeAccentInputState,
        themeStatusMsg: null,
        themeErrorMsg: null,
        openFontPicker: null,
        fontSearchQuery: "",
        fontSearchInputState,
        fontListScroll: ScrollHandle.new(),
        availableFonts: (() => {
          try {
            return typeof fonts === "function" ? fonts() : [];
          } catch {
            return [];
          }
        })(),
        typographyStatusMsg: null,
        voiceWaveformStyle: sharedWave ? normalizeVoiceWaveformStyle(sharedWave) : loadVoiceWaveformStyle(),
        voiceSettings: { ...DEFAULT_VOICE_SETTINGS },
        voiceSettingsStatus: null,
        voiceSettingsBusy: false,
        composerLayout: initialComposerLayout,
        voiceReplacements: Array.isArray(shared(VOICE_REPLACEMENTS_SHARED_KEY)) ? shared(VOICE_REPLACEMENTS_SHARED_KEY) : [],
        voiceReplacementsFromInput: voiceReplFromInput,
        voiceReplacementsToInput: voiceReplToInput,
        voiceReplacementsTestInput: voiceReplTestInput,
        voiceReplacementsTestValue: "",
        voiceReplacementsStatus: null,
        voiceReplacementsError: null,
        voiceReplacementsBusy: false,
        previewPhase: 1.4,
        infoRows: [],
        healthOk: true,
        reviewState: settingsModal.initialReviewState ?? null,
        reviewLoading: !settingsModal.initialReviewState,
        reviewBusy: false,
        reviewError: null,
        reviewPendingConfirm: null,
        stackUpdatesState: cachedUpdates,
        stackUpdatesChecking: false,
        stackUpdatesError: null,
        stackUpgradePending: null,
        stackUpgradeLaunched: null,
        stackUpdateRun: shared(STACK_UPDATE_RUN_SHARED_KEY) ?? null,
        dismissedStackRunId: shared(DISMISSED_STACK_RUN_SHARED_KEY) ?? loadDismissedStackRunId(),
        updateLogFiles: [],
        updateLogsDir: `${home()}/.gentle-shell/update-logs`,
        stackUpdateLogExpanded: restoredSettingsPage === "updates.herdr" || restoredSettingsPage === "updates.stack" ? true : null,
        updateLogScroll: ScrollHandle.new(),
        updateLogFollowEof: true,
        lastUpdateLogSig: "",
        updateLogScrollTimer: null,
        changelogProductId: "thiscloud-mod",
        remoteChangelogs: {},
        changelogMetaByProduct: {},
        changelogLoading: false,
        changelogError: null,
        githubAuth: shared(GITHUB_AUTH_SHARED_KEY) ?? null,
        githubAuthNotice: null,
        herdrVersion: null,
        versionInventory: null,
        profileActionNotice: null,
        focus: cx.focus_handle(),
        ...loadFloatingWindowSize(FLOATING_WINDOW_PRESETS.settings),
        restoreSize: null,
        resize: null,
      };
      this.settingsModal.focus.focus();
      searchInputState.on("change", (_e, innerCx) => {
        const next = searchInputState.value() ?? "";
        if (next !== this.settingsModal.searchQuery) {
          this.settingsModal.searchQuery = next;
          innerCx.notify();
        }
      });
      themeSearchInputState.on("change", (_e, innerCx) => {
        const next = themeSearchInputState.value() ?? "";
        if (next !== this.settingsModal.themeSearchQuery) {
          this.settingsModal.themeSearchQuery = next;
          innerCx.notify();
        }
      });
      fontSearchInputState.on("change", (_e, innerCx) => {
        const next = fontSearchInputState.value() ?? "";
        if (next !== this.settingsModal.fontSearchQuery) {
          this.settingsModal.fontSearchQuery = next;
          innerCx.notify();
        }
      });
      voiceReplTestInput.on("change", (_e, innerCx) => {
        const next = voiceReplTestInput.value() ?? "";
        if (next !== this.settingsModal.voiceReplacementsTestValue) {
          this.settingsModal.voiceReplacementsTestValue = next;
          innerCx.notify();
        }
      });
      if (!checking()) {
        this.loadVoiceReplacementsForSettings(cx);
        this.loadVoiceSettingsForSettings(cx);
        this.loadSettingsModalState(cx);
        this.loadVersionInventory(cx);
        this.probeGithubAuthStatus(cx);
        this.pollStackUpdateRun(cx);
        this.loadUpdateLogFiles(cx);
        this.trackTimer(cx.timer.every(400, (innerCx) => {
          const sm = this.settingsModal;
          if (this._closed || !sm) return;
          const activeRun = shared(STACK_UPDATE_RUN_SHARED_KEY) ?? sm.stackUpdateRun;
          const now = Date.now();
          if (
            shouldPollSettingsUpdateRun({
              activePage: sm.activePage,
              runStatus: activeRun?.status ?? null,
              windowVisible: window()?.visible !== false,
              windowActive: window()?.active !== false,
              now,
              lastPollAt: sm.lastStackRunPollAt ?? 0,
              idleIntervalMs: 3000,
            })
          ) {
            sm.lastStackRunPollAt = now;
            this.pollStackUpdateRun(innerCx);
          }
        }));
      }
      return;
    }

    this.railMode = props()?.view === "rail";
    if (this.railMode) {
      this.snapshots = SHARED_FEED_CACHE.snapshots;
      this.companions = SHARED_FEED_CACHE.companions;
      this.mcpStates = SHARED_FEED_CACHE.mcpStates;
      this.jobsStates = SHARED_FEED_CACHE.jobsStates;
      this.transcribeBySession = SHARED_FEED_CACHE.transcribeBySession;
      this.terminalMeta = SHARED_FEED_CACHE.terminalMeta;
      this.fallbackMcpServers = [];
      this.roots = [];
      this.watchers = new Map();
      this.pidAlive = new Map();
      this.pidCheckedAt = 0;
      this.oddFileCache = new Map();
      this.historyCache = new Map();
      this.mcpFallbackCache = new Map();
      this.lastSnapshotByTerminal = new Map();
      this.lastTerminalKey = "";
      this.loading = false;
      this.railUpdatePollTick = 0;
      if (!checking()) {
        this.registerFeedSubscriber(cx);
        this.scheduleRefresh(cx, true);
        this.pollStackUpdateRun(cx);
        this.trackTimer(cx.timer.every(5000, (innerCx) => {
          if (this._closed || window()?.visible === false || window()?.active === false) return;
          this.railUpdatePollTick = (this.railUpdatePollTick ?? 0) + 1;
          const runNow = shared(STACK_UPDATE_RUN_SHARED_KEY);
          if (runNow?.status === "running" || this.railUpdatePollTick % 12 === 0) {
            this.pollStackUpdateRun(innerCx);
          }
        }));
        cx.timer.after(2500, (innerCx) => {
          if (this._closed) return;
          this.checkStackUpdates(innerCx, { force: false });
        });
        this.trackTimer(cx.timer.every(STACK_UPDATES_TTL_MS, (innerCx) => {
          if (this._closed) return;
          this.checkStackUpdates(innerCx, { force: true });
        }));
      }
      return;
    }

    this.composerMode = props()?.view === "composer";
    if (this.composerMode) {
      this.composerText = "";
      this.composerDraftsByKey = new Map();
      this.activeComposerDraftKey = null;
      this.composerDraftApplySeq = 0;
      this.composerDraftPendingWidgetSync = false;
      this.composerDeliveryNotice = null;
      this.composerDeliveryNoticeTimer = null;
      this.composerFocused = false;
      this.composerSending = false;
      this.mascotFrame = 0;
      this.mascotTick = 0;
      this.mascotRotation = 0;
      this.mascotTimer = null;
      this.mascotSyncTimer = null;
      this.lastMascotBindingSig = "";
      this.lastSnapshotByTerminal = new Map();
      this.composerAc = { open: false, trigger: null, items: [], selectedIndex: 0 };
      this.composerAcScroll = ScrollHandle.new();
      this.composerAttachments = [];
      this.composerAttachMenuOpen = false;
      this.composerPermissionsMenuOpen = false;
      this.composerPendingPermissionMode = null;
      this.composerPermissionStatusNote = null;
      this.composerThinkingShown = true;
      this.composerOriginId = `comp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      this.mascotInstanceId = this.composerOriginId;
      this.composerMascotView = typeof cx?.new === "function"
        ? cx.new(ComposerMascotView, { instanceId: this.mascotInstanceId })
        : null;
      this.lastComposerPopupActionToken = shared(COMPOSER_POPUP_ACTION_KEY)?.t ?? null;
      this.transcribeJobs = [];
      this.transcribeSessionKey = null;
      this.transcribePollTimer = null;
      this.transcribeFastMode = false;
      this.dismissedTranscribeIds = new Set();
      this.composerShellHistory = [];
      this.composerPromptHistoryBySession = new Map();
      this.composerHistorySeededFiles = new Set();
      this.composerHistorySeedingKeys = new Set();
      this.composerHistoryLastSyncAt = new Map();
      this.composerHistoryCaretUntouched = false;
      this.composerProgrammaticSet = false;
      this.composerPendingUpRecall = null;
      this.composerPreservedRemoval = null;
      this.composerScrollTimer = null;
      this.composerLastRange = { start: 0, end: 0 };
      if (!checking() && !COMPOSER_ACTION_KEYS_BOUND && typeof cx?.bind_keys === "function") {
        try {
          const isMac = isMacHost({ platform: window()?.platform, homeDir: home() });
          cx.bind_keys([
            { keystroke: "up", action: "thiscloud_composer_up", context: "ThiscloudComposerInput > Input" },
            { keystroke: "down", action: "thiscloud_composer_down", context: "ThiscloudComposerInput > Input" },
            { keystroke: "tab", action: "thiscloud_composer_tab", context: "ThiscloudComposerAcOpen > Input" },
            { keystroke: "escape", action: "thiscloud_composer_escape", context: "ThiscloudComposerEscActive > Input" },
            { keystroke: "alt-enter", action: "thiscloud_composer_followup", context: "ThiscloudComposerInput > Input" },
            { keystroke: "ctrl-v", action: "thiscloud_composer_paste", context: "ThiscloudComposerInput > Input" },
            ...(isMac ? [{ keystroke: "cmd-v", action: "thiscloud_composer_paste", context: "ThiscloudComposerInput > Input" }] : []),
            { keystroke: "up", action: "thiscloud_composer_up", context: "ThiscloudComposerInput" },
            { keystroke: "down", action: "thiscloud_composer_down", context: "ThiscloudComposerInput" },
            { keystroke: "tab", action: "thiscloud_composer_tab", context: "ThiscloudComposerAcOpen" },
            { keystroke: "escape", action: "thiscloud_composer_escape", context: "ThiscloudComposerEscActive" },
            { keystroke: "alt-enter", action: "thiscloud_composer_followup", context: "ThiscloudComposerInput" },
            { keystroke: "ctrl-v", action: "thiscloud_composer_paste", context: "ThiscloudComposerInput" },
            ...(isMac ? [{ keystroke: "cmd-v", action: "thiscloud_composer_paste", context: "ThiscloudComposerInput" }] : []),
          ]);
          COMPOSER_ACTION_KEYS_BOUND = true;
        } catch (err) {
          console.error("[thiscloud-gentle-panel] bind_keys failed:", err);
        }
      }
      this.composerFilesRoot = null;
      this.composerFilesList = [];
      this.composerFilesLoading = false;
      this.voiceWaveformStyle = loadVoiceWaveformStyle();
      const sharedCompLayout = shared(COMPOSER_LAYOUT_SHARED_KEY);
      this.composerLayout = sharedCompLayout
        ? normalizeComposerLayoutPrefs(sharedCompLayout)
        : loadComposerLayoutPrefs();
      if (!checking() && sharedCompLayout === undefined) {
        setShared(COMPOSER_LAYOUT_SHARED_KEY, this.composerLayout);
      }
      if (!checking() && shared(CLEAN_SESSION_SCREEN_SHARED_KEY) === undefined) {
        setShared(CLEAN_SESSION_SCREEN_SHARED_KEY, loadCleanSessionScreenPref());
      }
      this.voiceWaveformWidth = 620;
      this.reviewModeByCwd = SHARED_FEED_CACHE.reviewModeByCwd;
      this.reviewModeLoadingCwds = SHARED_FEED_CACHE.reviewModeLoadingCwds;
      this.lastReviewModeSyncAtByCwd = SHARED_FEED_CACHE.lastReviewModeSyncAtByCwd;
      this.gentleFonts = this.resolveHostFonts();
      this.voice = {
        state: "idle",
        level: 0,
        bands: [0, 0, 0, 0, 0, 0, 0, 0],
        agcPeak: 0.045,
        phase: 0,
        preview: "",
        baseText: "",
        lastStreamedText: "",
        error: null,
        takeId: null,
        stopFile: null,
        cancelFile: null,
        stateFile: null,
        pollTimer: null,
        pollInFlight: false,
        lastStateRaw: null,
        lastToggleAt: 0,
        justCompletedAt: 0,
      };
      if (!checking() && typeof nextCommand === "function") {
        cx.spawn(async (innerCx) => {
          for (;;) {
            if (this._closed) break;
            let cmd;
            try {
              cmd = String(await nextCommand());
            } catch {
              break;
            }
            if (this._closed) break;
            if (cmd === "voice-toggle") {
              this.handleComposerVoiceToggle(innerCx);
            } else if (cmd === "voice-cancel") {
              this.handleComposerVoiceCancel(innerCx);
            }
          }
        });
      }
      const initialLayoutGeom = resolveComposerShellLayout(this.composerLayout, { voiceActive: false });
      this.composerAppliedRows = initialLayoutGeom.effectiveRows;
      this.composerInput = TextareaState.new({ placeholder: "¿Qué cocinamos?", rows: initialLayoutGeom.effectiveRows });
      this.composerInput.set_soft_wrap(true);
      this.composerInput.on("change", (_e, cx) => {
        if (this.composerProgrammaticSet) return;
        const next = this.composerInput.value() ?? "";
        this.composerPendingUpRecall = null;
        if (
          this.composerPreservedRemoval
          && shouldRestoreClearedComposerText({
            nextText: next,
            preservedText: this.composerPreservedRemoval.text,
            elapsedMs: Date.now() - this.composerPreservedRemoval.at,
          })
        ) {
          const restored = this.composerPreservedRemoval.text;
          this.composerPreservedRemoval = null;
          this.composerText = restored;
          this.composerInput.set_value(restored);
          this.moveComposerCursorToEnd();
          cx.notify();
          return;
        }
        if (next.length > 0) {
          this.composerPreservedRemoval = null;
        }
        this.syncComposerCursorRange();
        if (next !== this.composerText) {
          this.composerText = next;
          this.composerHistoryCaretUntouched = false;
          const snap = this.resolveComposerSnapshot(readFocusedContext(), cx);
          leavePromptHistory(this.getComposerPromptHistory(snap));
          this.updateComposerAutocomplete(next, cx);
          cx.notify();
        }
      });
      this.composerInput.on("paste_other", (_e, cx) => {
        this.handleComposerPasteImage(cx);
      });
      this.composerInput.on("focus", (_e, cx) => {
        const wasFocused = this.composerFocused;
        this.composerFocused = true;
        if (!wasFocused) {
          this.moveComposerCursorToEnd();
          cx?.timer?.after?.(15, () => {
            if (this.composerFocused) this.moveComposerCursorToEnd();
          });
        } else {
          this.syncComposerCursorRange();
        }
        cx.notify();
      });
      this.composerInput.on("blur", (_e, cx) => {
        this.composerFocused = false;
        cx.notify();
      });
      this.composerInput.on("submit", (e, cx) => {
        if (e?.shift) return;
        const voiceEnter = shouldConsumeEnterForVoice({
          voiceState: this.voice?.state,
          stopping: Boolean(this.voice?.stopping),
          justCompletedAt: this.voice?.justCompletedAt ?? 0,
          now: Date.now(),
        });
        if (voiceEnter === "stop") {
          this.handleComposerVoiceToggle(cx);
          return;
        }
        if (voiceEnter === "swallow") {
          return;
        }
        if (this.composerAc?.open && !e?.secondary) {
          this.handleComposerAutocompleteKey("enter", cx);
          return;
        }
        this.handleComposerSubmit(cx);
      });
      this.collapsed = loadCollapsedState();
      this.syncFieldsFromSharedFeed();
      this.roots = resolveRoots(home());
      this.loading = false;
      this.lastTerminalKey = null;
      this.watchers = new Map();
      if (!checking()) {
        this.cleanupOldStagedAttachments(cx);
        this.registerFeedSubscriber(cx);
        this.scheduleRefresh(cx, true);
      }
      return;
    }

    this.collapsed = loadCollapsedState();
    this.snapshots = SHARED_FEED_CACHE.snapshots;
    this.companions = SHARED_FEED_CACHE.companions;
    this.extensionStatuses = SHARED_FEED_CACHE.extensionStatuses;
    this.commandsCatalogs = SHARED_FEED_CACHE.commandsCatalogs;
    this.mcpStates = SHARED_FEED_CACHE.mcpStates;
    this.jobsStates = SHARED_FEED_CACHE.jobsStates;
    this.transcribeBySession = SHARED_FEED_CACHE.transcribeBySession;
    this.terminalMeta = SHARED_FEED_CACHE.terminalMeta;
    this.oddFileCache = new Map();
    this.agentLiveSteps = new Map();
    this.historyCache = new Map();
    this.historicalTasks = [];
    this.pidAlive = new Map();
    this.pidCheckedAt = 0;
    this.watchers = new Map();
    this.roots = resolveRoots(home());
    this.loading = false;
    this.lastTerminalKey = null;
    this.copiedKind = null;
    this.copiedTimer = null;
    this.copiedChangePath = null;
    this.copiedChangeTimer = null;
    this.changesShowAll = false;
    this.mcpShowDisabled = false;
    this.mcpFilter = "all";
    this.mcpScopeMode = "session";
    this.mcpSearch = "";
    this.mcpSearchInput = InputState.new({ placeholder: "Buscar servidor MCP…" });
    this.mcpSearchInput.on("change", (_e, innerCx) => {
      const next = this.mcpSearchInput.value();
      if (next !== this.mcpSearch) {
        this.mcpSearch = next;
        innerCx.notify();
      }
    });
    this.mcpExpandedServer = null;
    this.mcpBusyServer = null;
    this.mcpStatusMessage = null;
    this.mcpErrorMessage = null;
    this.mcpFallbackCache = new Map();
    this.fallbackMcpServers = [];
    this.refreshingUsage = false;
    this.cancellingAgents = new Set();
    this.jobPendingActions = new Map();

    // Card 7 (`Files`) state
    this.filesRoot = null;
    this.filesMachine = null;
    this.filesKey = null;
    this.filesEntries = new Map();
    this.filesExpanded = new Set();
    this.filesIgnored = new Set();
    this.filesShowIgnored = loadShowIgnoredState();
    this.filesLoading = false;
    this.filesError = null;
    this.filesIndex = [];
    this.filesSearchQuery = "";
    this.filesSearchInput = InputState.new({ placeholder: "Buscar archivos" });
    this.filesSearchInput.on("change", (_e, cx) => {
      const next = this.filesSearchInput.value();
      if (next !== this.filesSearchQuery) {
        this.filesSearchQuery = next;
        if (next.trim() && this.filesIndex.length === 0 && this.filesRoot) {
          this.loadFilesIndex(this.filesRoot, cx);
        }
        cx.notify();
      }
    });
    this.filesInlineOp = null;
    this.filesInlineError = null;
    this.filesInlineInput = InputState.new({ placeholder: "nombre-archivo.ts" });
    this.filesInlineInput.on("submit", (_e, cx) => this.confirmFilesInlineOp(cx));
    this.filesClipboard = null;
    this.filesCopiedPath = null;
    this.filesCopiedTimer = null;
    this.filesTreeScroll = ScrollHandle.new();
    this.installedEditors = [];

    // Card 8 (`Sessions`) state
    this.sessionsKey = null;
    this.sessionsList = [];
    this.sessionsHasMore = false;
    this.sessionsScope = "project";
    this.sessionsLoading = false;
    this.sessionsError = null;
    this.sessionsSearchQuery = "";
    this.sessionsSearchInput = InputState.new({ placeholder: "Buscar sesiones" });
    this.sessionsSearchInput.on("change", (_e, cx) => {
      const next = this.sessionsSearchInput.value();
      if (next !== this.sessionsSearchQuery) {
        this.sessionsSearchQuery = next;
        cx.notify();
      }
    });
    this.sessionsSearchInput.on("submit", (_e, cx) => {
      const matched = filterAndSortSessions(this.sessionsList, { query: this.sessionsSearchQuery });
      const first = matched.find((s) => !s.isActive) ?? matched[0];
      if (first) this.handleResumeSession(first, "resume");
      cx.notify();
    });
    this.renamingSession = null;
    this.renameSessionError = null;
    this.renameSessionInput = InputState.new({ placeholder: "Nuevo nombre de sesión" });
    this.renameSessionInput.on("submit", (_e, cx) => this.confirmRenameSession(cx));
    this.confirmingTrashSession = null;
    this.sessionsCopiedId = null;
    this.sessionsCopiedTimer = null;
    this.sessionsListScroll = ScrollHandle.new();

    // Notes (Post-it) card state (localStorage fast cache + durable `<appHome>/data/thiscloud-notes/notes.json` disk backing)
    const initialNotesStore = loadNotesStoreLocal();
    this.notesList = initialNotesStore.notes;
    this.notesDeletedIds = initialNotesStore.deletedIds;
    this.notesLastSharedToken = shared(NOTES_SHARED_KEY)?.t ?? null;
    this.notesSelectedId = null;
    this.notesSearchQuery = "";
    this.notesColorFilter = "all";
    this.notesConfirmDeleteId = null;
    this.notesCopiedId = null;
    this.notesCopiedTimer = null;
    this.notesPastedId = null;
    this.notesPastedTimer = null;
    this.notesExporting = false;
    this.notesExportNotice = null;
    this.notesDiskWriteTimer = null;
    this.notesDiskWriting = false;
    this.notesDiskDirty = false;
    this.notesLastScopeKey = null;
    this.notesLastBodyRange = null;
    this._syncingNoteInputs = false;
    this.notesSearchInput = InputState.new({ placeholder: "Buscar notas…" });
    this.notesSearchInput.on("change", (_e, innerCx) => {
      const next = this.notesSearchInput.value();
      if (next !== this.notesSearchQuery) {
        this.notesSearchQuery = next;
        innerCx.notify();
      }
    });
    this.notesTitleInput = InputState.new({ placeholder: "Título de la nota…" });
    this.notesTitleInput.on("change", (_e, innerCx) => {
      if (this._syncingNoteInputs || !this.notesSelectedId) return;
      const nextTitle = this.notesTitleInput.value();
      this.updateActiveNotePatch({ title: nextTitle }, innerCx);
    });
    this.notesTitleInput.on("submit", () => {
      try {
        this.notesBodyInput?.focus?.();
      } catch {}
    });
    this.notesBodyInput = TextareaState.new({
      placeholder: "Escribí tu nota…",
      rows: 4,
    });
    this.notesBodyInput.set_auto_grow?.(4, 12);
    this.notesBodyInput.on("change", (_e, innerCx) => {
      if (this._syncingNoteInputs || !this.notesSelectedId) return;
      const nextContent = this.notesBodyInput.value();
      try {
        const r = this.notesBodyInput.selected_range?.();
        if (r && Number.isFinite(r.start) && Number.isFinite(r.end)) {
          this.notesLastBodyRange = { start: r.start, end: r.end };
        }
      } catch {}
      this.updateActiveNotePatch({ content: nextContent }, innerCx);
    });
    this.notesBodyInput.on("blur", () => {
      try {
        const r = this.notesBodyInput.selected_range?.();
        if (r && Number.isFinite(r.start) && Number.isFinite(r.end)) {
          this.notesLastBodyRange = { start: r.start, end: r.end };
        }
      } catch {}
    });
    this.notesListScroll = ScrollHandle.new();

    if (checking()) return;

    this.hydrateNotesFromDisk(cx);
    this.registerFeedSubscriber(cx);
    this.scheduleRefresh(cx, true);
    if (!this.composerMode) {
      this.detectEditorsOnce(cx);
    }
  }

  loadUsagePopoverDetails(cx) {
    const up = this.usagePopover;
    if (!up) return;
    const sessionFile = up.snapshot?.identity?.sessionFile ?? null;
    if (!sessionFile) return;
    const host = this.getHostTransport(up.machine ?? up.snapshot?._machine ?? null);
    cx.spawn(async (innerCx) => {
      const jsonlRaw = await host.readText(sessionFile).catch(() => null);
      if (!jsonlRaw || !this.usagePopover) return;
      const parsed = parseLastAssistantUsage(jsonlRaw);
      if (parsed) {
        this.usagePopover.lastUsage = parsed;
        innerCx.notify();
      }
    });
  }

  loadContextPopoverDetails(cx) {
    const cp = this.contextPopover;
    if (!cp) return;
    const snap = cp.snapshot;
    const host = this.getHostTransport(cp.machine ?? snap?._machine ?? null);
    const sessionFile = snap?.identity?.sessionFile ?? null;
    const agentDir = snap?.identity?.agentDir ?? (host.isRemote ? "" : `${home()}/.gentle-shell/agent`);
    const settingsPath = agentDir ? `${agentDir.replace(/\/+$/, "")}/settings.json` : null;
    cx.spawn(async (cx) => {
      const [jsonlRaw, settingsRaw] = await Promise.all([
        sessionFile ? host.readText(sessionFile).catch(() => null) : Promise.resolve(null),
        settingsPath ? host.readText(settingsPath).catch(() => null) : Promise.resolve(null),
      ]);
      if (jsonlRaw) {
        cp.messageBreakdown = parseSessionMessageBreakdown(jsonlRaw);
      }
      cp.autoCompactEnabled = readAutoCompactEnabled(settingsRaw);
      cx.notify();
    });
  }

  handleContextCompactNow(cx) {
    const cp = this.contextPopover;
    if (!cp || !cp.terminal) return;
    cp.compactSent = true;
    cp.compactTimer?.cancel?.();
    cp.compactTimer = cx.timer.after(2200, (cx) => {
      if (!this.contextPopover) return;
      this.contextPopover.compactSent = false;
      this.contextPopover.compactTimer = null;
      cx.notify();
    });
    cx.notify();
    const targetTerminal = cp.terminal;
    const snap = cp.snapshot;
    const host = this.getHostTransport(cp.machine ?? snap?._machine ?? null);
    cx.spawn(async (innerCx) => {
      if (snap) {
        const res = await dispatchSubmitCommand(snap, "/compact", host.writeTextFileCompat);
        if (res.ok && res.outboxPath) {
          const receipt = await waitForActionResult(res.outboxPath, host.readText, {
            timeoutMs: 1200,
            intervalMs: 60,
            cx: innerCx,
          });
          if (receipt?.ok) return;
        }
      }
      if (!targetTerminal) return;
      const r = await hc(["keys", targetTerminal, "/", "c", "o", "m", "p", "a", "c", "t", "enter"]).catch(() => null);
      if (!r || r.code !== 0) {
        await hc(["send", targetTerminal, "/compact"]).catch(() => {});
      }
    });
  }

  handleContextToggleAutoCompact(nextEnabled, cx) {
    const cp = this.contextPopover;
    if (!cp || cp.savingAutoCompact) return;
    const host = this.getHostTransport(cp.machine ?? cp.snapshot?._machine ?? null);
    const agentDir = cp.snapshot?.identity?.agentDir ?? (host.isRemote ? "" : `${home()}/.gentle-shell/agent`);
    if (!agentDir) return;
    const settingsPath = `${agentDir.replace(/\/+$/, "")}/settings.json`;
    cp.savingAutoCompact = true;
    cp.autoCompactEnabled = Boolean(nextEnabled);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const raw = await host.readText(settingsPath).catch(() => null);
        const updated = toggleAutoCompactInSettings(raw, nextEnabled);
        await host.writeTextFileCompat(settingsPath, updated, raw);
      } catch {
        // Re-read real value if write failed.
        const raw = await host.readText(settingsPath).catch(() => null);
        cp.autoCompactEnabled = readAutoCompactEnabled(raw);
      } finally {
        cp.savingAutoCompact = false;
        cx.notify();
      }
    });
  }

  handleContextCopyField(fieldId, value, cx) {
    const cp = this.contextPopover;
    if (!cp || !value) return;
    cx.write_to_clipboard(String(value));
    cp.copiedField = fieldId;
    cp.copiedTimer?.cancel?.();
    cp.copiedTimer = cx.timer.after(1500, (cx) => {
      if (!this.contextPopover) return;
      this.contextPopover.copiedField = null;
      this.contextPopover.copiedTimer = null;
      cx.notify();
    });
    cx.notify();
  }

  getHostTransport(machine = null) {
    return createHostTransport({
      machine: typeof machine === "string" && machine.trim() ? machine.trim() : null,
      readTextFile,
      writeTextFile,
      exec,
    });
  }

  getFeedBucketForMachine(machine = null) {
    const host = typeof machine === "string" && machine.trim() ? machine.trim() : null;
    if (!host) {
      return {
        machine: null,
        homeDir: home(),
        roots: this.roots,
        snapshots: this.snapshots,
        companions: this.companions,
        extensionStatuses: this.extensionStatuses,
        commandsCatalogs: this.commandsCatalogs,
        mcpStates: this.mcpStates,
        jobsStates: this.jobsStates,
        transcribeBySession: this.transcribeBySession,
        error: null,
      };
    }
    const existing = SHARED_FEED_CACHE.remoteByMachine.get(host);
    if (existing) return existing;
    return {
      machine: host,
      homeDir: "",
      roots: [],
      snapshots: [],
      companions: new Map(),
      extensionStatuses: new Map(),
      commandsCatalogs: new Map(),
      mcpStates: new Map(),
      jobsStates: new Map(),
      transcribeBySession: new Map(),
      lastRefreshAt: 0,
      hasHeavy: false,
      inFlight: false,
      digest: "",
      error: null,
    };
  }

  collectOtherTerminalPids(activeTerminal, machine = null) {
    const other = new Set();
    if (!this.terminalMeta) return other;
    const targetMachine = machine ?? parseMachineFromAddress(activeTerminal);
    for (const [termId, meta] of this.terminalMeta.entries()) {
      if (termId === activeTerminal || !meta) continue;
      if (parseMachineFromAddress(termId) !== targetMachine) continue;
      if (Number.isInteger(meta.terminalPid) && meta.terminalPid > 0) other.add(meta.terminalPid);
      if (Number.isInteger(meta.foregroundPid) && meta.foregroundPid > 0) other.add(meta.foregroundPid);
    }
    return other;
  }

  buildMatchTarget(ctx, meta = null) {
    const machine = ctx?.machine ?? null;
    const resolvedMeta = meta ?? (ctx.terminal ? this.terminalMeta.get(ctx.terminal) : null);
    return {
      pane: stripMachinePrefix(ctx.pane, machine),
      terminal: stripMachinePrefix(ctx.terminal, machine),
      terminalPid: resolvedMeta?.terminalPid ?? null,
      foregroundPid: resolvedMeta?.foregroundPid ?? null,
      cwd: resolvedMeta?.cwd ?? ctx.cwd,
      realCwd: ctx.cwd,
      excludeTerminalPids: this.collectOtherTerminalPids(ctx.terminal, machine),
    };
  }

  syncComposerDraftForContext(ctx, cx) {
    if (!this.composerMode || !this.composerInput) return;
    if (!(this.composerDraftsByKey instanceof Map)) {
      this.composerDraftsByKey = new Map();
    }
    const nextKey = resolveComposerDraftKey(ctx);
    if (!nextKey) return;
    const prevKey = this.activeComposerDraftKey;
    if (!prevKey) {
      this.activeComposerDraftKey = nextKey;
      return;
    }
    if (prevKey === nextKey) return;

    const currentText = this.composerDraftPendingWidgetSync
      ? (this.composerText ?? "")
      : (this.composerInput.value() ?? this.composerText ?? "");
    saveComposerDraft(this.composerDraftsByKey, prevKey, {
      text: currentText,
      attachments: this.composerAttachments,
      selectedRange: this.composerLastRange,
    });

    const restored = loadComposerDraft(this.composerDraftsByKey, nextKey);
    this.activeComposerDraftKey = nextKey;
    this.composerText = restored.text;
    this.composerAttachments = restored.attachments;
    this.composerLastRange = restored.selectedRange;
    this.closeComposerAutocomplete();
    this.composerAttachMenuOpen = false;
    this.composerPermissionsMenuOpen = false;
    this.composerPendingUpRecall = null;
    this.composerPreservedRemoval = null;
    this.composerHistoryCaretUntouched = false;

    const applySeq = (this.composerDraftApplySeq = (this.composerDraftApplySeq ?? 0) + 1);
    this.composerDraftPendingWidgetSync = true;
    if (cx?.timer?.after && !checking()) {
      cx.timer.after(0, (innerCx) => {
        if (this.composerDraftApplySeq !== applySeq) return;
        this.composerDraftPendingWidgetSync = false;
        if (!this.composerInput) return;
        this.composerProgrammaticSet = true;
        try {
          this.composerInput.set_value(restored.text);
          if (typeof this.composerInput.set_selected_range === "function") {
            const maxLen = restored.text.length;
            const start = Math.max(0, Math.min(maxLen, Number(restored.selectedRange?.start ?? maxLen) || 0));
            const end = Math.max(start, Math.min(maxLen, Number(restored.selectedRange?.end ?? start) || start));
            try {
              this.composerInput.set_selected_range({ start, end });
            } catch {
              // Ignore unavailable textarea range during teardown.
            }
          }
        } finally {
          this.composerProgrammaticSet = false;
        }
        innerCx?.notify?.();
      });
    }
  }

  resolveComposerMatch(ctx) {
    const bucket = this.getFeedBucketForMachine(ctx?.machine ?? null);
    return matchSessionSnapshot(this.buildMatchTarget(ctx), bucket.snapshots);
  }

  resolveComposerSnapshot(ctx, cx) {
    const { snapshot } = this.resolveComposerMatch(ctx);
    const now = Date.now();
    if (snapshot && ctx.terminal) {
      this.lastSnapshotByTerminal?.set(ctx.terminal, { snapshot, at: now });
      this.ensureComposerHistorySeeded(snapshot, cx);
      return snapshot;
    }
    if (snapshot) {
      this.ensureComposerHistorySeeded(snapshot, cx);
      return snapshot;
    }
    if (ctx.terminal && this.lastSnapshotByTerminal) {
      const cached = this.lastSnapshotByTerminal.get(ctx.terminal);
      if (cached && now - cached.at < 15_000) {
        if (cx && !this.loading) this.scheduleRefresh(cx, true);
        return cached.snapshot;
      }
    }
    return snapshot;
  }

  ensureComposerFilesIndex(root, cx, machine = null) {
    const indexKey = `${machine ?? "local"}|${root ?? ""}`;
    if (!root || (this.composerFilesKey === indexKey && (this.composerFilesList.length > 0 || this.composerFilesLoading))) {
      return;
    }
    const host = this.getHostTransport(machine);
    this.composerFilesRoot = root;
    this.composerFilesKey = indexKey;
    this.composerFilesLoading = true;
    cx.spawn(async (cx) => {
      try {
        const res = await host.execCmd("git", ["-C", root, "ls-files", "--cached", "--others", "--exclude-standard"], {
          timeout: 4000,
        }).catch(() => null);
        if (res && res.code === 0 && typeof res.stdout === "string") {
          this.composerFilesList = res.stdout
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean)
            .slice(0, 4000);
        } else {
          const findCmd = buildNodeFindFilesCommand(root, 4);
          const findRes = await host.execCmd(findCmd.command, findCmd.args, {
            timeout: 4000,
          }).catch(() => null);
          this.composerFilesList = findRes?.stdout
            ? findRes.stdout
                .split("\n")
                .map((l) => l.trim())
                .filter(Boolean)
                .slice(0, 2000)
            : [];
        }
      } finally {
        this.composerFilesLoading = false;
        if (this.composerText && detectAutocompleteTrigger(this.composerText)?.mode === "file") {
          this.updateComposerAutocomplete(this.composerText, cx);
        }
      }
    });
  }

  getPlatformEnv() {
    const plat = window()?.platform ?? null;
    const h = typeof home === "function" ? home() : "";
    const ah = typeof appHome === "function" ? appHome() : "";
    return {
      isWindows: isWindowsHost({ platform: plat, homeDir: h, appHomeDir: ah }),
      isMac: isMacHost({ platform: plat, homeDir: h }),
    };
  }

  openExternalPath(targetPath) {
    if (typeof targetPath !== "string" || !targetPath.trim()) return;
    const cmd = buildOpenExternalCommand(targetPath, this.getPlatformEnv());
    exec(cmd.command, cmd.args).catch(() => {});
  }

  syncComposerLayoutRows(prefs, voiceActive = false) {
    const geom = resolveComposerShellLayout(prefs, { voiceActive });
    if (this.composerInput && this.composerAppliedRows !== geom.effectiveRows) {
      this.composerAppliedRows = geom.effectiveRows;
      this.composerInput.set_rows?.(geom.effectiveRows);
    }
    return geom;
  }

  cleanupOldStagedAttachments(cx) {
    const dir = `${appHome().replace(/[\\/]+$/, "")}/${COMPOSER_ATTACHMENTS_REL_DIR}`;
    const pruneCmd = buildNodePruneOldFilesCommand(dir, 360);
    cx.spawn(async () => {
      await exec(pruneCmd.command, pruneCmd.args, {
        timeout: 3000,
      }).catch(() => {});
    });
  }

  stageComposerAttachmentPaths(paths, cx) {
    const list = Array.isArray(paths)
      ? paths.filter((p) => typeof p === "string" && p.trim()).map((p) => p.trim())
      : [];
    if (!list.length) return;
    const destDir = `${appHome().replace(/[\\/]+$/, "")}/${COMPOSER_ATTACHMENTS_REL_DIR}`;

    cx.spawn(async (innerCx) => {
      const ready = [];
      for (const srcPath of list) {
        const kind = classifyAttachmentPath(srcPath);
        const uid = makeAttachmentUid();
        if (kind === "image") {
          const ext = safeExtForImage(srcPath);
          const stagedFile = `${uid}${ext}`;
          const stagedAbsPath = `${destDir}/${stagedFile}`;
          const previewRelPath = `${COMPOSER_ATTACHMENTS_REL_DIR}/${stagedFile}`;
          const stageCmd = buildNodeStageImageCommand(srcPath, destDir, stagedAbsPath);
          const res = await exec(stageCmd.command, stageCmd.args, { timeout: 4000 }).catch(() => null);
          if (res && res.code === 0) {
            ready.push({
              uid,
              kind: "image",
              name: basenameOfPath(srcPath),
              sourcePath: srcPath,
              stagedAbsPath,
              previewRelPath,
              fromClipboard: false,
            });
          } else {
            ready.push({
              uid,
              kind: "image",
              name: basenameOfPath(srcPath),
              sourcePath: srcPath,
              fromClipboard: false,
            });
          }
        } else {
          ready.push({
            uid,
            kind,
            name: basenameOfPath(srcPath),
            sourcePath: srcPath,
            fromClipboard: false,
          });
        }
      }
      if (ready.length > 0) {
        this.composerAttachments = appendComposerAttachments(this.composerAttachments, ready);
        this.focusComposerInputAtEnd(innerCx);
        innerCx.notify();
      }
    });
  }

  handleComposerAttachClick(event) {
    if (this.composerAc?.open) this.closeComposerAutocomplete();
    const width = 240;
    const height = 240;
    const at = computeAnchoredPopupAt({
      event,
      width,
      height,
      zoom: readHerdrZoom(settings()),
      align: "left",
      placement: "above",
      gap: 10,
      windowBounds: window()?.bounds ?? null,
    });
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "popup",
      frame: "none",
      width,
      height,
      at,
      props: { attachMenuPopover: { open: true, originId: this.composerOriginId } },
    });
  }

  handleComposerQuickMenuClick(event) {
    if (this.composerAc?.open) this.closeComposerAutocomplete();
    const width = 268;
    const height = 248;
    const at = computeAnchoredPopupAt({
      event,
      width,
      height,
      zoom: readHerdrZoom(settings()),
      align: "right",
      placement: "above",
      gap: 10,
      windowBounds: window()?.bounds ?? null,
    });
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "popup",
      frame: "none",
      width,
      height,
      at,
      props: { quickMenuPopover: { open: true, originId: this.composerOriginId } },
    });
  }

  handleComposerPickQuickAction(actionId, cx) {
    const item = resolveComposerQuickMenuItem(actionId);
    if (!item) return;
    const ctx = readFocusedContext();
    const snapshot = this.resolveComposerSnapshot(ctx, cx);
    if (item.action === "open-settings") {
      this.handleComposerOpenSettingsModal(snapshot, ctx);
      return;
    }
    if (item.action === "submit-command" && item.command) {
      const cmd = item.command;
      const targetTerminal = ctx?.terminal ?? null;
      const host = this.getHostTransport(ctx?.machine ?? snapshot?._machine ?? null);
      cx.spawn(async (innerCx) => {
        let delivered = false;
        if (snapshot) {
          const res = await dispatchSubmitCommand(snapshot, cmd, host.writeTextFileCompat);
          if (res.ok && res.outboxPath) {
            const receipt = await waitForActionResult(res.outboxPath, host.readText, {
              timeoutMs: 1200,
              intervalMs: 60,
              cx: innerCx,
            });
            if (receipt?.ok) delivered = true;
          }
        }
        if (!delivered && targetTerminal) {
          await hc(["send", targetTerminal, cmd]).catch(() => {});
        }
        this.scheduleRefresh(innerCx, true);
      });
    }
  }

  handleComposerCloseAttachMenu(cx) {
    if (!this.composerAttachMenuOpen) return;
    this.composerAttachMenuOpen = false;
    cx.notify();
  }

  handleComposerPermissionsClick(snapshot, event) {
    if (this.composerAc?.open) this.closeComposerAutocomplete();
    const sid = snapshot?.identity?.sessionId ?? null;
    const optimistic = sid ? SHARED_FEED_CACHE.optimisticPermission.get(sid) : null;
    const effectiveSnapshot =
      optimistic && Date.now() - optimistic.at < 8000 && snapshot
        ? { ...snapshot, permission: { ...(snapshot.permission ?? {}), mode: optimistic.mode } }
        : snapshot;
    const permissionsModel = buildPermissionsPopoverModel(effectiveSnapshot, {
      pendingMode: this.composerPendingPermissionMode,
      statusNote: this.composerPermissionStatusNote,
    });

    const width = 340;
    const height = 440;
    const at = computeAnchoredPopupAt({
      event,
      width,
      height,
      zoom: readHerdrZoom(settings()),
      align: "right",
      placement: "above",
      gap: 10,
      windowBounds: window()?.bounds ?? null,
    });
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "popup",
      frame: "none",
      width,
      height,
      at,
      props: { permissionsPopover: { permissionsModel, originId: this.composerOriginId } },
    });
  }

  schedulePlanLimitsPopoverReload(cx, delayMs = 1000) {
    const pp = this.planLimitsPopover;
    if (!pp?.snapshotPath) return;
    cx.timer.after(delayMs, (tCx) => {
      const active = this.planLimitsPopover;
      if (!active?.snapshotPath) return;
      tCx.spawn(async (innerCx) => {
        try {
          const host = this.getHostTransport(active.machine ?? null);
          const raw = await host.readText(active.snapshotPath).catch(() => null);
          const snap = raw ? parseDesktopSnapshot(raw) : null;
          if (snap) {
            if (active.machine) snap._machine = active.machine;
            active.planModel = buildPlanLimitsPopoverModel(snap);
            active.refreshing = false;
            innerCx.notify();
            return;
          }
        } catch {
          // Ignore transient read errors while snapshot rewrites.
        }
        active.refreshing = false;
        innerCx.notify();
      });
    });
  }

  handleComposerPlanLimitsClick(snapshot, event, cx) {
    if (!snapshot) return;
    if (this.composerAc?.open) this.closeComposerAutocomplete();
    const planModel = buildPlanLimitsPopoverModel(snapshot);
    const itemCount = Math.max(1, planModel.rows.length || planModel.providers.length);
    const width = 396;
    const height = Math.min(480, Math.max(196, 124 + itemCount * 48));
    const at = computeAnchoredPopupAt({
      event,
      width,
      height,
      zoom: readHerdrZoom(settings()),
      align: "left",
      placement: "above",
      gap: 10,
      windowBounds: window()?.bounds ?? null,
    });
    const machine = snapshot?._machine ?? readFocusedContext()?.machine ?? null;
    const sid = snapshot?.identity?.sessionId ?? null;
    const agentDir = snapshot?.identity?.agentDir ?? (machine ? "" : `${home()}/.gentle-shell/agent`);
    const snapshotPath = sid && agentDir ? `${agentDir.replace(/\/+$/, "")}/desktop/sessions/${sid}.json` : null;

    if (planModel.isStale) {
      this.handleComposerRefreshPlanUsage(snapshot, planModel.providerId, cx);
    }

    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "popup",
      frame: "none",
      width,
      height,
      at,
      props: {
        planLimitsPopover: {
          planModel,
          snapshotPath,
          machine,
          originId: this.composerOriginId,
          refreshing: planModel.isStale,
        },
      },
    });
  }

  handleComposerRefreshPlanUsage(snapshot, providerId, cx) {
    if (!snapshot || this.refreshingUsage) return;
    this.refreshingUsage = true;
    const host = this.getHostTransport(snapshot?._machine ?? readFocusedContext()?.machine ?? null);
    cx.spawn(async (innerCx) => {
      try {
        await dispatchRefreshUsage(snapshot, providerId ?? snapshot?.usage?.provider ?? null, host.writeTextFileCompat);
      } finally {
        innerCx.timer.after(600, (tCx) => this.scheduleRefresh(tCx, true));
        innerCx.timer.after(1800, (tCx) => {
          this.refreshingUsage = false;
          this.scheduleRefresh(tCx, true);
          tCx.notify();
        });
      }
    });
  }

  reloadUsageModalSnapshots(cx) {
    const um = this.usageModal;
    if (!um) return;
    const host = this.getHostTransport(um.machine ?? um.activeSnapshot?._machine ?? null);
    cx.spawn(async (innerCx) => {
      try {
        let parsed = [];
        if (host.isRemote) {
          const pollCmd = buildRemoteFeedPollCommand({ includeHeavy: false });
          const res = await host.execCmd(pollCmd.command, pollCmd.args, { timeout: 6500 }).catch(() => null);
          const polled = res?.code === 0 ? parseRemoteFeedPollOutput(res.stdout, host.machine) : null;
          if (polled?.ok) parsed = polled.snapshots;
        } else if (um.agentDir) {
          const sessionsDir = `${um.agentDir.replace(/\/+$/, "")}/desktop/sessions`;
          const files = await readdir(sessionsDir).catch(() => []);
          const jsonFiles = files.filter((f) => f.endsWith(".json")).slice(0, 64);
          for (const name of jsonFiles) {
            const raw = await readTextFile(`${sessionsDir}/${name}`).catch(() => null);
            const snap = raw ? parseDesktopSnapshot(raw) : null;
            if (snap) parsed.push(snap);
          }
        }
        if (parsed.length > 0) {
          um.snapshots = parsed;
          const activeId = um.activeSnapshot?.identity?.sessionId;
          if (activeId) {
            const freshActive = parsed.find((s) => s.identity?.sessionId === activeId);
            if (freshActive) um.activeSnapshot = freshActive;
          }
        }
      } finally {
        um.refreshing = false;
        innerCx.notify();
      }
    });
  }

  loadUsageModalLocalStats(cx, force = false) {
    const um = this.usageModal;
    if (!um || um.statsLoading) return;
    if (!force && um.statsByRange) return;
    um.statsLoading = true;
    cx.notify();

    const collectorScript = `${appHome().replace(/\/+$/, "")}/mods/thiscloud-gentle-panel/features/stats/local-stats-collector.mjs`;
    const primarySessions = `${um.agentDir.replace(/\/+$/, "")}/sessions`;
    const legacySessions = `${home().replace(/\/+$/, "")}/.pi/agent/sessions`;
    const dirs = primarySessions === legacySessions ? [primarySessions] : [primarySessions, legacySessions];

    cx.spawn(async (innerCx) => {
      try {
        const res = await exec("node", [collectorScript, ...dirs], { timeout: 30_000 }).catch(() => null);
        if (res && res.code === 0 && typeof res.stdout === "string" && res.stdout.trim()) {
          const parsed = JSON.parse(res.stdout);
          if (parsed?.ranges?.all) {
            um.statsByRange = parsed.ranges;
            um.statsSourceLabel = parsed.sourceLabel || "Desde Gentle Shell";
            SHARED_FEED_CACHE.localStats = {
              at: Date.now(),
              agentDir: (um.agentDir || "").replace(/\/+$/, ""),
              ranges: parsed.ranges,
              sourceLabel: um.statsSourceLabel,
            };
            return;
          }
        }
        // Fallback: bounded direct read if Node worker is unavailable.
        const subdirs = await readdir(primarySessions).catch(() => []);
        const candidates = [];
        for (const sub of subdirs.slice(0, 80)) {
          if (!sub || sub.startsWith(".")) continue;
          const fullSub = `${primarySessions}/${sub}`;
          const files = await readdir(fullSub).catch(() => []);
          for (const f of files) {
            if (f.endsWith(".jsonl")) {
              candidates.push({ file: `${fullSub}/${f}`, dirSlug: sub });
            }
          }
        }
        candidates.sort((a, b) => b.file.localeCompare(a.file));
        const records = [];
        for (const item of candidates.slice(0, 120)) {
          const raw = await readTextFile(item.file).catch(() => null);
          if (!raw) continue;
          const rec = parseLocalSessionStats(raw, item.dirSlug);
          if (rec.messages > 0 || rec.input > 0 || rec.output > 0 || rec.cost > 0) {
            records.push(rec);
          }
        }
        um.statsRecords = records;
      } finally {
        um.statsLoading = false;
        um.refreshing = false;
        innerCx.notify();
      }
    });
  }

  handleUsageModalRefresh(cx) {
    const um = this.usageModal;
    if (!um || um.refreshing) return;
    um.refreshing = true;
    cx.notify();
    if (um.tab === "stats") {
      this.loadUsageModalLocalStats(cx, true);
      return;
    }
    cx.spawn(async (innerCx) => {
      try {
        const targets = [];
        if (um.activeSnapshot) targets.push(um.activeSnapshot);
        for (const s of um.snapshots) {
          if (s && s !== um.activeSnapshot) targets.push(s);
        }
        const seenSessions = new Set();
        for (const snap of targets) {
          const sid = snap?.identity?.sessionId;
          if (!sid || seenSessions.has(sid)) continue;
          seenSessions.add(sid);
          const provider = snap?.usage?.provider ?? snap?.model?.provider ?? null;
          await dispatchRefreshUsage(snap, provider, writeTextFile).catch(() => {});
        }
      } finally {
        innerCx.timer.after(1200, (tCx) => this.reloadUsageModalSnapshots(tCx));
      }
    });
  }

  resolveHostFonts() {
    let hostFonts = [];
    try {
      hostFonts = typeof fonts === "function" ? fonts() : [];
    } catch {
      hostFonts = [];
    }
    let prefs = null;
    try {
      const sh = shared(TYPOGRAPHY_PREFS_SHARED_KEY);
      prefs = sh && typeof sh === "object" ? normalizeTypographyPrefs(sh) : loadTypographyPrefs();
    } catch {
      prefs = loadTypographyPrefs();
    }
    try {
      const cur = typeof settings === "function" ? settings() : null;
      if (cur && typeof cur === "object") {
        if (prefs.updatedAt === 0 && typeof cur.font_size === "number" && Number.isFinite(cur.font_size)) {
          prefs.monoFontSize = clampMonoFontSize(cur.font_size);
        }
        if (prefs.updatedAt === 0 && typeof cur.ui_font_size === "number" && Number.isFinite(cur.ui_font_size)) {
          prefs.uiFontSize = clampUiFontSize(cur.ui_font_size);
        }
      }
    } catch {}
    return resolveGentleFontStack(hostFonts, prefs);
  }

  async execGentleAi(args, opts = {}) {
    const machine = typeof opts?.machine === "string" && opts.machine.trim() ? opts.machine.trim() : null;
    const { machine: _ignoredMachine, ...execBaseOpts } = opts ?? {};
    const host = this.getHostTransport(machine);
    if (host.isRemote) {
      const bucket = this.getFeedBucketForMachine(machine);
      const remoteHome = bucket.homeDir || "";
      const channelRaw = remoteHome
        ? await host.readText(`${remoteHome}/.pi/gentle-ai/channel.json`).catch(() => null)
        : null;
      const channelInfo = parseChannelStateJson(channelRaw);
      const candidates = remoteHome
        ? resolveGentleAiBinaryCandidates({
            homeDir: remoteHome,
            channelCommit: channelInfo?.gentleAiCommit ?? null,
            isWindows: isWindowsPath(remoteHome),
          })
        : ["gentle-ai"];
      let lastErr = null;
      for (const bin of candidates) {
        try {
          return await host.execCmd(bin, args, execBaseOpts);
        } catch (err) {
          lastErr = err;
          if (!isBinaryNotFoundError(err)) throw err;
        }
      }
      throw new Error(formatMissingGentleAiError(lastErr));
    }

    const isWindows = this.getPlatformEnv().isWindows;
    const channelRaw = await readTextFile(`${home()}/.pi/gentle-ai/channel.json`).catch(() => null);
    const channelInfo = parseChannelStateJson(channelRaw);
    const candidates = prioritizeGentleAiCandidates(
      resolveGentleAiBinaryCandidates({
        homeDir: home(),
        channelCommit: channelInfo?.gentleAiCommit ?? null,
        isWindows,
      }),
      this._resolvedGentleAiBin,
      channelInfo?.gentleAiCommit ?? null,
    );
    let lastErr = null;
    for (const bin of candidates) {
      try {
        const res = await exec(bin, args, execBaseOpts);
        this._resolvedGentleAiBin = bin;
        return res;
      } catch (err) {
        lastErr = err;
        if (!isBinaryNotFoundError(err)) {
          throw err;
        }
      }
    }
    // Windows bundled Gentle Shell ships gentle-ai.exe under %LOCALAPPDATA%\gentle-shell\versions\...
    if (isWindows && !this._probedBundledWindowsGentleAi) {
      this._probedBundledWindowsGentleAi = true;
      const findCmd = buildNodeFindBundledGentleAiCommand(home());
      const foundRes = await exec(findCmd.command, findCmd.args, { timeout: 3000 }).catch(() => null);
      const bundledPath = foundRes?.code === 0 ? (foundRes.stdout ?? "").trim() : "";
      if (bundledPath) {
        try {
          const res = await exec(bundledPath, args, execBaseOpts);
          this._resolvedGentleAiBin = bundledPath;
          return res;
        } catch (err) {
          lastErr = err;
          if (!isBinaryNotFoundError(err)) throw err;
        }
      }
    }
    throw new Error(formatMissingGentleAiError(lastErr));
  }

  async queryGentleAiReviewMode(operation, { cwd = null, scope = null, machine = null } = {}) {
    const args = buildReviewModeCliArgs(operation, { cwd, scope });
    const res = await this.execGentleAi(args, {
      ...(cwd ? { cwd } : {}),
      ...(machine ? { machine } : {}),
      timeout: 15_000,
    });
    const parsed = parseReviewModeCliOutput(res?.stdout ?? "");
    if (!parsed) {
      const errText = (res?.stderr || res?.stdout || "").trim().slice(0, 180);
      throw new Error(errText || `gentle-ai review mode ${operation} falló (código ${res?.code ?? "?"})`);
    }
    return parsed;
  }

  ensureComposerReviewModeLoaded(cwd, cx, { force = false, machine = null } = {}) {
    if (checking() || !cx) return;
    const key = `${machine ?? "local"}|${cwd || "__global__"}`;
    const last = this.lastReviewModeSyncAtByCwd?.get(key) ?? 0;
    const remoteHomePending = Boolean(machine && !this.getFeedBucketForMachine(machine)?.homeDir);
    if (!shouldPollReviewMode({ lastSyncAt: last, now: Date.now(), force, remoteHomePending })) return;
    if (this.reviewModeLoadingCwds?.has(key)) return;
    this.reviewModeLoadingCwds?.add(key);
    cx.spawn(async (innerCx) => {
      try {
        const state = await this.queryGentleAiReviewMode("status", { cwd: cwd || null, machine });
        this.reviewModeByCwd?.set(key, state);
        this.lastReviewModeSyncAtByCwd?.set(key, Date.now());
        innerCx.notify();
      } catch {
        this.lastReviewModeSyncAtByCwd?.set(key, Date.now());
      } finally {
        this.reviewModeLoadingCwds?.delete(key);
      }
    });
  }

  resolveEffectiveReviewState(cwd, machine = null) {
    const key = `${machine ?? "local"}|${cwd || "__global__"}`;
    const local = this.reviewModeByCwd?.get(key) ?? null;
    const sharedEntry = shared(REVIEW_MODE_SHARED_KEY);
    if (
      sharedEntry
      && sharedEntry.state
      && (sharedEntry.machine ?? null) === (machine ?? null)
      && (sharedEntry.cwd === (cwd || null) || sharedEntry.scope === "global")
      && (!local || (sharedEntry.t ?? 0) >= (local.updatedAt ?? 0))
    ) {
      return sharedEntry.state;
    }
    return local;
  }

  handleComposerReviewModeClick(snapshot, ctx, event) {
    const machine = ctx?.machine ?? snapshot?._machine ?? null;
    const cwd = snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? ctx?.cwd ?? null;
    const initialState = this.resolveEffectiveReviewState(cwd, machine);
    const { width, height } = computeReviewPopoverSize({ uiFontSize: this.gentleFonts?.uiFontSize ?? 13 });
    const at = computeAnchoredPopupAt({
      event,
      width,
      height,
      zoom: readHerdrZoom(settings()),
      align: "right",
      placement: "above",
      gap: 10,
      windowBounds: window()?.bounds ?? null,
    });
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "popup",
      frame: "none",
      width,
      height,
      at,
      props: {
        reviewModePopup: {
          cwd,
          machine,
          initialState,
        },
      },
    });
  }

  refreshReviewModePopup(cx) {
    const rp = this.reviewModePopup;
    if (!rp || checking()) return;
    rp.loading = true;
    rp.error = null;
    cx.notify();
    cx.spawn(async (innerCx) => {
      try {
        const state = await this.queryGentleAiReviewMode("status", { cwd: rp.cwd, machine: rp.machine ?? null });
        rp.state = state;
        rp.error = null;
        setShared(REVIEW_MODE_SHARED_KEY, { cwd: rp.cwd, machine: rp.machine ?? null, scope: "status", state, t: Date.now() });
      } catch (err) {
        rp.error = String(err?.message ?? err ?? "No se pudo consultar gentle-ai");
      } finally {
        rp.loading = false;
        innerCx.notify();
      }
    });
  }

  applyReviewModeToggle(targetObj, scope, nextEnabled, cx) {
    if (!targetObj || targetObj.busy || checking()) return;
    targetObj.busy = true;
    targetObj.error = null;
    cx.notify();
    cx.spawn(async (innerCx) => {
      try {
        const op = nextEnabled ? "enable" : "disable";
        const state = await this.queryGentleAiReviewMode(op, {
          cwd: targetObj.cwd,
          scope,
          machine: targetObj.machine ?? null,
        });
        targetObj.state = state;
        targetObj.pendingConfirm = null;
        targetObj.error = null;
        setShared(REVIEW_MODE_SHARED_KEY, {
          cwd: targetObj.cwd,
          machine: targetObj.machine ?? null,
          scope,
          state,
          t: Date.now(),
        });
      } catch (err) {
        targetObj.error = String(err?.message ?? err ?? "Error al actualizar modo de revisión");
      } finally {
        targetObj.busy = false;
        innerCx.notify();
      }
    });
  }

  handleComposerOpenSettingsModal(snapshot, ctx = null, initialPage = DEFAULT_SETTINGS_PAGE) {
    const resolvedCtx = ctx ?? readFocusedContext();
    const activeSnap = snapshot ?? this.resolveComposerSnapshot(resolvedCtx, null);
    const machine = activeSnap?._machine ?? resolvedCtx?.machine ?? null;
    const agentDir = activeSnap?.identity?.agentDir ?? (machine ? "" : `${home()}/.gentle-shell/agent`);
    const cwd = activeSnap?.project?.cwd ?? activeSnap?.identity?.realCwd ?? resolvedCtx?.cwd ?? null;
    saveSettingsReloadPage(null);
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: FLOATING_WINDOW_PRESETS.settings.key,
      props: {
        settingsModal: {
          agentDir,
          cwd,
          machine,
          snapshot: activeSnap ?? null,
          initialPage,
          initialReviewState: this.resolveEffectiveReviewState(cwd, machine),
        },
      },
    });
  }

  async writeJsonFileCas(filePath, content) {
    const existing = await readTextFile(filePath).catch(() => null);
    try {
      await writeTextFile(filePath, content, existing ?? null);
    } catch {
      const latest = await readTextFile(filePath).catch(() => null);
      await writeTextFile(filePath, content, latest ?? null);
    }
  }

  handleSelectHerdrTheme(themeId, cx) {
    const sm = this.settingsModal;
    if (!sm || typeof themeId !== "string" || !themeId.trim()) return;
    const cleanId = themeId.trim();
    sm.activeThemeId = cleanId;
    sm.themeErrorMsg = null;
    sm.themeStatusMsg = `Tema «${cleanId}» aplicado en vivo.`;
    setShared(ACTIVE_THEME_SHARED_KEY, cleanId);
    run("app.theme", { name: cleanId });
    cx.notify();
  }

  handleApplyLiveAccentColor(hexRaw, cx) {
    const sm = this.settingsModal;
    if (!sm) return;
    if (!isValidHexColor(hexRaw)) {
      sm.themeErrorMsg = "Ingresá un color hexadecimal válido (ej. #f4a1b5).";
      sm.themeStatusMsg = null;
      cx.notify();
      return;
    }
    const baseId = sm.activeThemeId || "rosefall-pink";
    sm.themeErrorMsg = null;
    cx.spawn(async (innerCx) => {
      try {
        const basePath = `${appHome()}/themes/${baseId}.json`;
        const rawBase = await readTextFile(basePath).catch(() => null);
        const parsedBase = rawBase ? JSON.parse(rawBase) : {};
        const nextTheme = applyThemeColorOverrides(parsedBase, { accent: hexRaw });
        const customPath = `${appHome()}/themes/${CUSTOM_THEME_ID}.json`;
        await this.writeJsonFileCas(customPath, `${JSON.stringify(nextTheme, null, 2)}\n`);
        sm.activeThemeId = CUSTOM_THEME_ID;
        sm.themeStatusMsg = `Acento ${hexRaw.trim().toLowerCase()} aplicado en vivo (${CUSTOM_THEME_ID}).`;
        setShared(ACTIVE_THEME_SHARED_KEY, CUSTOM_THEME_ID);
        run("app.theme", { name: CUSTOM_THEME_ID });
      } catch (err) {
        sm.themeErrorMsg = `No se pudo aplicar el color en vivo: ${err?.message ?? err}`;
      }
      innerCx.notify();
    });
  }

  handleImportThemeJson(cx) {
    const sm = this.settingsModal;
    if (!sm || checking()) return;
    cx.spawn(async (innerCx) => {
      try {
        const files = await pickFiles({ title: "Importar tema JSON (Herdr o Gentle GPUI)", multiple: false });
        const filePath = Array.isArray(files) && files.length > 0 ? files[0] : null;
        if (!filePath) return;
        const raw = await readTextFile(filePath);
        const parsed = parseImportedThemeJson(raw);
        if (!parsed.ok) {
          sm.themeErrorMsg = parsed.error;
          sm.themeStatusMsg = null;
          innerCx.notify();
          return;
        }
        const customPath = `${appHome()}/themes/${CUSTOM_THEME_ID}.json`;
        await this.writeJsonFileCas(customPath, `${JSON.stringify(parsed.theme, null, 2)}\n`);
        sm.activeThemeId = CUSTOM_THEME_ID;
        sm.themeErrorMsg = null;
        sm.themeStatusMsg = `Tema «${parsed.name}» (${parsed.format}) importado y aplicado en vivo.`;
        setShared(ACTIVE_THEME_SHARED_KEY, CUSTOM_THEME_ID);
        run("app.theme", { name: CUSTOM_THEME_ID });
      } catch (err) {
        sm.themeErrorMsg = `No se pudo importar el tema: ${err?.message ?? err}`;
        sm.themeStatusMsg = null;
      }
      innerCx.notify();
    });
  }

  handleExportThemeJson(cx) {
    const sm = this.settingsModal;
    if (!sm || checking()) return;
    const activeId = sm.activeThemeId || "rosefall-pink";
    cx.spawn(async (innerCx) => {
      try {
        const srcPath = `${appHome()}/themes/${activeId}.json`;
        const raw = await readTextFile(srcPath).catch(() => null);
        const parsed = raw ? JSON.parse(raw) : {};
        const exported = serializeThemeForExport(parsed, activeId);
        const outPath = `${appHome()}/themes/thiscloud-export.json`;
        await this.writeJsonFileCas(outPath, exported);
        sm.themeErrorMsg = null;
        sm.themeStatusMsg = `Tema exportado en ${outPath}`;
      } catch (err) {
        sm.themeErrorMsg = `No se pudo exportar el tema: ${err?.message ?? err}`;
        sm.themeStatusMsg = null;
      }
      innerCx.notify();
    });
  }

  handleUpdateTypographyPrefs(patch, cx, statusMessage = null) {
    if (checking()) return;
    const currentPrefs = (() => {
      const sh = shared(TYPOGRAPHY_PREFS_SHARED_KEY);
      return sh && typeof sh === "object" ? normalizeTypographyPrefs(sh) : loadTypographyPrefs();
    })();
    const nextPrefs = saveTypographyPrefs({ ...currentPrefs, ...(patch ?? {}) });
    setShared(TYPOGRAPHY_PREFS_SHARED_KEY, nextPrefs);
    this.gentleFonts = this.resolveHostFonts();
    if (this.settingsModal) {
      if (statusMessage !== null) this.settingsModal.typographyStatusMsg = statusMessage;
      cx?.notify?.();
    }
    cx.spawn(async (innerCx) => {
      try {
        const settingsPath = `${appHome()}/settings.json`;
        const raw = await readTextFile(settingsPath).catch(() => "{}");
        const doc = raw && raw.trim() ? JSON.parse(raw) : {};
        if (nextPrefs.uiFont) doc.ui_font = nextPrefs.uiFont;
        else delete doc.ui_font;
        doc.ui_font_size = nextPrefs.uiFontSize;
        if (nextPrefs.monoFont) doc.font_family = nextPrefs.monoFont;
        else delete doc.font_family;
        doc.font_size = nextPrefs.monoFontSize;
        await this.writeJsonFileCas(settingsPath, `${JSON.stringify(doc, null, 2)}\n`);
      } catch {
        // Ignore settings write error cleanly.
      }
      this.gentleFonts = this.resolveHostFonts();
      innerCx.notify();
    });
  }

  handleAdjustUiFontSize(delta, cx) {
    const live = this.resolveHostFonts();
    const nextSize = clampUiFontSize((live.uiFontSize ?? UI_FONT_SIZE_LIMITS.default) + delta);
    this.handleUpdateTypographyPrefs({ uiFontSize: nextSize }, cx, `Tamaño de interfaz actualizado a ${nextSize} px.`);
  }

  handleAdjustTerminalFontSize(delta, cx) {
    const live = this.resolveHostFonts();
    const curSettings = typeof settings === "function" ? settings() : null;
    const baseSize = typeof curSettings?.font_size === "number" && Number.isFinite(curSettings.font_size)
      ? Math.round(curSettings.font_size)
      : (live.monoFontSize ?? MONO_FONT_SIZE_LIMITS.default);
    const nextSize = clampMonoFontSize(baseSize + delta);
    this.handleUpdateTypographyPrefs({ monoFontSize: nextSize }, cx, `Tamaño monospace / terminal actualizado a ${nextSize} px.`);
  }

  handleResetTypographyPrefs(cx) {
    if (checking()) return;
    run("app.zoom_reset");
    if (this.settingsModal) {
      this.settingsModal.openFontPicker = null;
      this.settingsModal.fontSearchQuery = "";
      this.settingsModal.fontSearchInputState?.set_value?.("");
    }
    this.handleUpdateTypographyPrefs(
      {
        uiFont: null,
        monoFont: null,
        uiFontSize: UI_FONT_SIZE_LIMITS.default,
        monoFontSize: MONO_FONT_SIZE_LIMITS.default,
      },
      cx,
      "Tipografía restablecida a los valores por defecto (IBM Plex Sans 13 px + Lilex 15 px).",
    );
  }

  loadVersionInventory(cx) {
    const sm = this.settingsModal;
    if (!sm || checking()) return;
    cx.spawn(async (innerCx) => {
      try {
        const scriptPath = `${appHome()}/mods/thiscloud-gentle-panel/herdr-bootstrap.mjs`;
        const res = await exec("node", [scriptPath, "--status", "--json", "--target", appHome()], { timeoutMs: 8000 }).catch(() => null);
        if (res?.code === 0 && res.stdout && this.settingsModal) {
          const inv = JSON.parse(res.stdout);
          this.settingsModal.versionInventory = inv;
          if (inv?.herdr?.version) this.settingsModal.herdrVersion = inv.herdr.version;
          innerCx.notify();
        }
      } catch {
        // Ignore probe failures cleanly.
      }
    });
  }

  launchLocalHostTab({ name, argv }) {
    const allSpaces = typeof spaces === "function" ? spaces() : [];
    const activeSpaceId = typeof focused === "function" ? (focused()?.space ?? null) : null;
    const fallbackFolder = typeof home === "function" ? home() : "";
    const action = resolveLocalHostTabAction({
      spaces: allSpaces,
      activeSpaceId,
      name,
      argv,
      fallbackFolder,
    });
    run(action.command, action.args);
    return action;
  }

  handleLaunchInstallProfile(profile, cx) {
    const sm = this.settingsModal;
    if (!sm || (profile !== "pi" && profile !== "gentle")) return;
    const repoRoot = sm.versionInventory?.thiscloudMod?.repoRoot;
    const scriptPath = repoRoot
      ? `${repoRoot}/runtime/bootstrap.mjs`
      : `${appHome()}/mods/thiscloud-gentle-panel/herdr-bootstrap.mjs`;
    const argv = ["node", scriptPath, "--profile", profile, "--update-mod", "--target", appHome()];
    if (repoRoot) argv.push("--repo-root", repoRoot);
    this.launchLocalHostTab({
      name: profile === "pi" ? "Instalar Thiscloud + Pi" : "Instalar Thiscloud + Gentle",
      argv,
    });
    sm.profileActionNotice = `Pestaña local abierta para instalar/actualizar el perfil «${profile === "pi" ? "Thiscloud Mod + Pi" : "Thiscloud Mod + Gentle Stack"}».`;
    cx.notify();
  }

  handleUpdateThiscloudMod(cx) {
    const sm = this.settingsModal;
    if (!sm || checking()) return;
    const repoRoot = sm.versionInventory?.thiscloudMod?.repoRoot ?? null;
    saveSettingsReloadPage("updates.herdr");
    sm.profileActionNotice = null;
    sm.stackUpdatesError = null;
    this.launchStackUpgrade("thiscloud-mod", cx, {
      repoRoot,
      targetDir: appHome(),
    });
  }

  handleSetupVoiceOffline(cx) {
    const sm = this.settingsModal;
    if (!sm || checking()) return;
    const repoRoot = sm.versionInventory?.thiscloudMod?.repoRoot;
    const voiceScript = repoRoot
      ? `${repoRoot}/runtime/setup-voice.mjs`
      : `${appHome()}/mods/thiscloud-gentle-panel/setup-voice.mjs`;
    this.launchLocalHostTab({
      name: "Configurar voz offline",
      argv: ["node", voiceScript, "--target", appHome()],
    });
    sm.profileActionNotice = "Pestaña local «Configurar voz offline» abierta en Herdr.";
    cx.notify();
  }

  probeGithubAuthStatus(cx, { force = false } = {}) {
    if (checking()) return Promise.resolve(null);
    const cached = shared(GITHUB_AUTH_SHARED_KEY) ?? this.settingsModal?.githubAuth ?? null;
    if (!force && cached && Number.isFinite(cached.checkedAt) && Date.now() - cached.checkedAt < GITHUB_AUTH_TTL_MS) {
      if (this.settingsModal && this.settingsModal.githubAuth !== cached) {
        this.settingsModal.githubAuth = cached;
        cx?.notify?.();
      }
      return Promise.resolve(cached);
    }
    return new Promise((resolve) => {
      cx.spawn(async (innerCx) => {
        let status = null;
        try {
          const res = await exec("gh", ["auth", "status"], { timeout: 5000 }).catch(() => null);
          status = parseGhAuthStatus(res?.stdout ?? "", res?.stderr ?? "", typeof res?.code === "number" ? res.code : 127);
        } catch {
          status = parseGhAuthStatus("", "not found", 127);
        }
        setShared(GITHUB_AUTH_SHARED_KEY, status);
        if (this.settingsModal) {
          this.settingsModal.githubAuth = status;
          innerCx.notify();
        }
        resolve(status);
      });
    });
  }

  handleLaunchGithubLogin(cx) {
    const sm = this.settingsModal;
    if (!sm || checking()) return;
    this.launchLocalHostTab({
      name: "Iniciar sesión en GitHub",
      argv: ["gh", "auth", "login", "--web", "-h", "github.com"],
    });
    sm.githubAuthNotice = "Pestaña local «Iniciar sesión en GitHub» abierta. Completá el login en el navegador y presioná «Verificar sesión» para pasar a 5.000 req/h.";
    cx.notify();
  }

  async fetchGithubApi(endpoint, { accept = "application/vnd.github+json", force = false, ttlMs = GITHUB_CHANGELOG_CACHE_TTL_MS, authStatus = null } = {}) {
    const cacheKey = `${accept}|${endpoint}`;
    const cacheMap = loadGithubApiCache();
    const cachedEntry = cacheMap[cacheKey] ?? null;

    if (!force && isGithubCacheFresh(cachedEntry, ttlMs)) {
      return {
        ok: true,
        body: cachedEntry.body,
        fromCache: true,
        notModified: false,
        stale: false,
        source: cachedEntry.source ?? "cache",
        rateLimited: false,
        rateLimitReset: null,
        status: 200,
      };
    }

    const etag = cachedEntry?.etag ?? null;
    const tryGhFirst = authStatus ? Boolean(authStatus.loggedIn) : true;
    let parsedResp = null;
    let usedSource = "anonymous";

    if (tryGhFirst) {
      const ghArgs = ["api", "-i", "-H", `Accept: ${accept}`];
      if (etag) ghArgs.push("-H", `If-None-Match: ${etag}`);
      ghArgs.push(endpoint);
      const ghRes = await exec("gh", ghArgs, { timeout: 9000 }).catch(() => null);
      if (ghRes && typeof ghRes.stdout === "string" && /^HTTP\/\d/i.test(ghRes.stdout.trimStart())) {
        const candidate = parseHttpResponseWithHeaders(ghRes.stdout);
        if (candidate.status !== 401) {
          parsedResp = candidate;
          usedSource = "gh";
        }
      }
    }

    if (!parsedResp) {
      const curlArgs = [
        "-sS",
        "-L",
        "-i",
        "--max-time",
        "7",
        "-H",
        `Accept: ${accept}`,
        "-H",
        "User-Agent: thiscloud-mod-herdr",
      ];
      if (etag) curlArgs.push("-H", `If-None-Match: ${etag}`);
      curlArgs.push(`https://api.github.com/${endpoint}`);
      const curlRes = await exec("curl", curlArgs, { timeout: 9000 }).catch(() => null);
      if (curlRes && typeof curlRes.stdout === "string" && curlRes.stdout.length > 0) {
        parsedResp = parseHttpResponseWithHeaders(curlRes.stdout);
        usedSource = "anonymous";
      }
    }

    if (parsedResp?.status === 304 && cachedEntry?.body) {
      const latestCacheMap = loadGithubApiCache();
      const refreshed = upsertGithubCacheEntry(latestCacheMap, cacheKey, {
        ...cachedEntry,
        etag: parsedResp.etag || cachedEntry.etag,
        fetchedAt: Date.now(),
        source: usedSource,
      });
      saveGithubApiCache(refreshed);
      return {
        ok: true,
        body: cachedEntry.body,
        fromCache: true,
        notModified: true,
        stale: false,
        source: usedSource,
        rateLimited: false,
        rateLimitReset: parsedResp.rateLimitReset,
        status: 304,
      };
    }

    if (parsedResp && parsedResp.status >= 200 && parsedResp.status < 300 && parsedResp.body) {
      const latestCacheMap = loadGithubApiCache();
      const nextCache = upsertGithubCacheEntry(latestCacheMap, cacheKey, {
        etag: parsedResp.etag,
        body: parsedResp.body,
        fetchedAt: Date.now(),
        source: usedSource,
      });
      saveGithubApiCache(nextCache);
      return {
        ok: true,
        body: parsedResp.body,
        fromCache: false,
        notModified: false,
        stale: false,
        source: usedSource,
        rateLimited: false,
        rateLimitReset: parsedResp.rateLimitReset,
        status: parsedResp.status,
      };
    }

    if (cachedEntry?.body) {
      return {
        ok: true,
        body: cachedEntry.body,
        fromCache: true,
        notModified: false,
        stale: true,
        source: cachedEntry.source ?? usedSource,
        rateLimited: Boolean(parsedResp?.isRateLimited),
        rateLimitReset: parsedResp?.rateLimitReset ?? null,
        status: parsedResp?.status ?? 0,
      };
    }

    return {
      ok: false,
      body: "",
      fromCache: false,
      notModified: false,
      stale: false,
      source: usedSource,
      rateLimited: Boolean(parsedResp?.isRateLimited),
      rateLimitReset: parsedResp?.rateLimitReset ?? null,
      status: parsedResp?.status ?? 0,
    };
  }

  handleDismissStackUpdateRun(cx) {
    const sm = this.settingsModal;
    if (!sm) return;
    const activeRun = shared(STACK_UPDATE_RUN_SHARED_KEY) ?? sm.stackUpdateRun;
    if (activeRun?.runId && activeRun.status !== "running") {
      const dismissedAt = new Date().toISOString();
      sm.dismissedStackRunId = activeRun.runId;
      setShared(DISMISSED_STACK_RUN_SHARED_KEY, activeRun.runId);
      saveDismissedStackRunId(activeRun.runId);
      const updatedRun = { ...activeRun, dismissedAt };
      sm.stackUpdateRun = updatedRun;
      setShared(STACK_UPDATE_RUN_SHARED_KEY, updatedRun);
      cx.notify();

      if (!checking()) {
        const statePath = `${home()}/.gentle-shell/update-logs/current-run.json`;
        cx.spawn(async () => {
          for (let attempt = 0; attempt < 2; attempt += 1) {
            const raw = await readTextFile(statePath).catch(() => null);
            const nextJson = markStackUpdateRunDismissedJson(raw, dismissedAt);
            if (!nextJson) return;
            try {
              await writeTextFile(statePath, nextJson, raw);
              return;
            } catch {
              // Retry once on CAS conflict.
            }
          }
        });
      }
    }
  }

  loadUpdateLogFiles(cx) {
    if (checking() || !this.settingsModal) return;
    const logsDir = `${home()}/.gentle-shell/update-logs`;
    cx.spawn(async (innerCx) => {
      try {
        const entries = await readdir(logsDir);
        const files = entries
          .filter((name) => typeof name === "string" && name.endsWith(".log"))
          .sort((a, b) => (b > a ? 1 : b < a ? -1 : 0))
          .slice(0, 40);
        if (!this._closed && this.settingsModal) {
          this.settingsModal.updateLogsDir = logsDir;
          this.settingsModal.updateLogFiles = files;
          innerCx.notify();
        }
      } catch {
        // Ignore missing update-logs folder cleanly.
      }
    });
  }

  loadProductChangelog(productId, cx, { force = false } = {}) {
    const sm = this.settingsModal;
    if (!sm || checking()) return;
    const prod = CHANGELOG_PRODUCTS.find((p) => p.id === productId);
    if (!prod || prod.apiKind !== "github-releases-or-commits" || !prod.repo) {
      sm.changelogLoading = false;
      sm.changelogError = null;
      cx.notify();
      return;
    }
    if (!force && Array.isArray(sm.remoteChangelogs?.[prod.id]) && sm.remoteChangelogs[prod.id].length > 0) {
      sm.changelogLoading = false;
      sm.changelogError = null;
      cx.notify();
      return;
    }
    sm.changelogLoading = true;
    sm.changelogError = null;
    cx.notify();
    cx.spawn(async (innerCx) => {
      try {
        const authStatus = await this.probeGithubAuthStatus(innerCx);
        let parsed = [];
        let lastResp = null;
        const relResp = await this.fetchGithubApi(`repos/${prod.repo}/releases?per_page=6`, {
          force,
          ttlMs: GITHUB_CHANGELOG_CACHE_TTL_MS,
          authStatus,
        });
        lastResp = relResp;
        if (relResp.ok && relResp.body) {
          parsed = parseGitHubReleasesToChangelog(relResp.body, prod.label);
        }
        if (parsed.length === 0 && !relResp.rateLimited) {
          const comResp = await this.fetchGithubApi(`repos/${prod.repo}/commits?per_page=15`, {
            force,
            ttlMs: GITHUB_CHANGELOG_CACHE_TTL_MS,
            authStatus,
          });
          lastResp = comResp;
          if (comResp.ok && comResp.body) {
            parsed = parseGitHubReleasesToChangelog(comResp.body, prod.label);
          }
        }
        if (this.settingsModal) {
          if (parsed.length > 0) {
            this.settingsModal.remoteChangelogs = {
              ...(this.settingsModal.remoteChangelogs ?? {}),
              [prod.id]: parsed,
            };
            this.settingsModal.changelogMetaByProduct = {
              ...(this.settingsModal.changelogMetaByProduct ?? {}),
              [prod.id]: {
                fromCache: Boolean(lastResp?.fromCache),
                notModified: Boolean(lastResp?.notModified),
                stale: Boolean(lastResp?.stale),
                source: lastResp?.source ?? (authStatus?.loggedIn ? "gh" : "anonymous"),
                checkedAt: Date.now(),
              },
            };
            this.settingsModal.changelogError = null;
          } else {
            this.settingsModal.changelogError = buildGithubErrorNotice({
              productLabel: prod.label,
              rateLimited: Boolean(lastResp?.rateLimited),
              rateLimitReset: lastResp?.rateLimitReset ?? null,
              authStatus,
            });
          }
          this.settingsModal.changelogLoading = false;
        }
      } catch (err) {
        if (this.settingsModal) {
          this.settingsModal.changelogLoading = false;
          this.settingsModal.changelogError = buildGithubErrorNotice({
            productLabel: prod.label,
            rateLimited: false,
            authStatus: this.settingsModal.githubAuth,
            rawError: `Error al consultar GitHub: ${err?.message ?? err}`,
          });
        }
      }
      innerCx.notify();
    });
  }

  loadVoiceSettingsForSettings(cx) {
    const sm = this.settingsModal;
    if (!sm || checking()) return;
    const settingsPath = resolveVoiceSettingsPath(appHome());
    if (!settingsPath) return;
    cx.spawn(async (innerCx) => {
      try {
        const raw = await readTextFile(settingsPath).catch(() => null);
        const parsed = parseVoiceSettingsJson(raw ?? "");
        if (this.settingsModal) {
          this.settingsModal.voiceSettings = parsed;
          innerCx.notify();
        }
      } catch {
        // Non-fatal: missing settings file uses defaults.
      }
    });
  }

  saveVoiceSettingsForSettings(nextSettings, cx) {
    const sm = this.settingsModal;
    if (!sm || sm.voiceSettingsBusy || checking()) return;
    const settingsPath = resolveVoiceSettingsPath(appHome());
    if (!settingsPath) return;
    const normalized = normalizeVoiceSettings(nextSettings);
    sm.voiceSettings = normalized;
    sm.voiceSettingsBusy = true;
    sm.voiceSettingsStatus = null;
    cx.notify();
    const serialized = serializeVoiceSettingsJson(normalized);
    cx.spawn(async (innerCx) => {
      try {
        let saved = false;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const current = await readTextFile(settingsPath).catch(() => null);
          try {
            await writeTextFile(settingsPath, serialized, current);
            saved = true;
            break;
          } catch {
            // Retry once on CAS conflict.
          }
        }
        if (!saved) {
          throw new Error("No se pudo guardar la configuración de voz.");
        }
        if (this.settingsModal) {
          this.settingsModal.voiceSettings = normalized;
          this.settingsModal.voiceSettingsStatus = `Guardado (${normalized.dictationEngine} · adjuntos: ${normalized.transcribeEngine} · idioma: ${normalized.language}).`;
        }
      } catch {
        if (this.settingsModal) {
          this.settingsModal.voiceSettingsStatus = "No se pudo guardar la configuración de voz.";
        }
      } finally {
        if (this.settingsModal) {
          this.settingsModal.voiceSettingsBusy = false;
          innerCx.notify();
        }
      }
    });
  }

  loadVoiceReplacementsForSettings(cx) {
    const sm = this.settingsModal;
    if (!sm || checking()) return;
    const tsvPath = resolveVoiceReplacementsPath(appHome());
    if (!tsvPath) return;
    cx.spawn(async (innerCx) => {
      try {
        const raw = await readTextFile(tsvPath).catch(() => null);
        const parsed = parseVoiceReplacementsTsv(raw ?? "");
        if (this.settingsModal) {
          this.settingsModal.voiceReplacements = parsed;
          setShared(VOICE_REPLACEMENTS_SHARED_KEY, parsed);
          innerCx.notify();
        }
      } catch {
        // Non-fatal: missing TSV simply starts empty.
      }
    });
  }

  saveVoiceReplacementsForSettings(nextRules, statusLabel, cx) {
    const sm = this.settingsModal;
    if (!sm || sm.voiceReplacementsBusy || checking()) return;
    const tsvPath = resolveVoiceReplacementsPath(appHome());
    if (!tsvPath) return;
    sm.voiceReplacementsBusy = true;
    sm.voiceReplacementsError = null;
    sm.voiceReplacementsStatus = null;
    cx.notify();
    const serialized = serializeVoiceReplacementsTsv(nextRules);
    cx.spawn(async (innerCx) => {
      try {
        let saved = false;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const current = await readTextFile(tsvPath).catch(() => null);
          try {
            await writeTextFile(tsvPath, serialized, current);
            saved = true;
            break;
          } catch {
            // Retry once on CAS conflict.
          }
        }
        if (!saved) {
          throw new Error("No se pudo guardar el diccionario de reemplazos.");
        }
        if (this.settingsModal) {
          this.settingsModal.voiceReplacements = nextRules;
          this.settingsModal.voiceReplacementsStatus = statusLabel;
          this.settingsModal.voiceReplacementsError = null;
          setShared(VOICE_REPLACEMENTS_SHARED_KEY, nextRules);
        }
      } catch (err) {
        if (this.settingsModal) {
          this.settingsModal.voiceReplacementsError = String(err?.message ?? err ?? "Error al guardar");
        }
      } finally {
        if (this.settingsModal) {
          this.settingsModal.voiceReplacementsBusy = false;
          innerCx.notify();
        }
      }
    });
  }

  loadSettingsModalState(cx, { skipUpdateCheck = false } = {}) {
    const sm = this.settingsModal;
    if (!sm || checking()) return;
    sm.reviewLoading = true;
    cx.notify();
    cx.spawn(async (innerCx) => {
      const host = this.getHostTransport(sm.machine ?? sm.snapshot?._machine ?? null);
      const baseHome = sm.agentDir ? sm.agentDir.replace(/[\\/]agent[\\/]?$/, "") : "";
      const configDir = baseHome ? `${baseHome}/gentle-ai` : "";
      const remoteHome = host.isRemote ? (this.getFeedBucketForMachine(host.machine)?.homeDir || "") : home();
      const cachedLauncher = !host.isRemote
        ? (this.resolvedLocalLauncherPath ?? (shared(STACK_UPDATES_SHARED_KEY) ?? sm.stackUpdatesState)?.launcherPath ?? null)
        : null;
      const launcherPath = cachedLauncher
        || (host.isRemote && remoteHome ? `${remoteHome.replace(/[\\/]+$/, "")}/.local/bin/gentle-shell` : "gentle-shell");
      let persona = "gentleman";
      const [settingsRaw, modelsRaw, modelsStoreRaw, gentleCfgRaw] = await Promise.all([
        sm.agentDir ? host.readText(`${sm.agentDir}/settings.json`).catch(() => null) : Promise.resolve(null),
        sm.agentDir ? host.readText(`${sm.agentDir}/models.json`).catch(() => null) : Promise.resolve(null),
        sm.agentDir ? host.readText(`${sm.agentDir}/models-store.json`).catch(() => null) : Promise.resolve(null),
        configDir ? host.readText(`${configDir}/config.json`).catch(() => null) : Promise.resolve(null),
      ]);
      const health = evaluateGentleShellHealth({
        settingsRaw,
        modelsRaw,
        modelsStoreRaw,
        activeModel: sm.snapshot?.model ?? null,
      });
      try {
        if (gentleCfgRaw) {
          const parsedCfg = JSON.parse(gentleCfgRaw);
          if (typeof parsedCfg?.persona === "string" && parsedCfg.persona.trim()) {
            persona = parsedCfg.persona.trim();
          }
        }
      } catch {}
      let reviewState = sm.reviewState;
      try {
        reviewState = await this.queryGentleAiReviewMode("status", { cwd: sm.cwd, machine: sm.machine ?? null });
        sm.reviewState = reviewState;
        sm.reviewError = null;
        setShared(REVIEW_MODE_SHARED_KEY, { cwd: sm.cwd, machine: sm.machine ?? null, scope: "status", state: reviewState, t: Date.now() });
      } catch (err) {
        sm.reviewError = String(err?.message ?? err ?? "No se pudo leer modo de revisión");
      } finally {
        sm.reviewLoading = false;
      }
      const reviewVm = buildReviewModeViewModel(reviewState, { hasRepo: Boolean(sm.cwd) });
      sm.infoRows = buildGentleShellInfoRows({
        agentDir: sm.agentDir,
        configDir,
        launcherPath,
        persona,
        modelsPresent: health.modelsPresent,
        modelsSummary: health.modelsSummary,
        reviewSummary: reviewVm.chipLabel,
        repoCwd: sm.cwd ?? "",
      });
      sm.healthOk = health.healthOk;
      innerCx.notify();
    });
    if (!skipUpdateCheck) {
      this.checkStackUpdates(cx, {
        force:
          !isStackUpdatesCacheFresh(sm.stackUpdatesState)
          || !sm.stackUpdatesState?.releaseNotes
          || !Array.isArray(sm.stackUpdatesState?.extensionUpdates)
          || !sm.stackUpdatesState?.gentleShellSource,
      });
    }
  }

  checkStackUpdates(cx, { force = false } = {}) {
    if (checking() || this.stackUpdatesCheckInFlight) return;
    const cached = shared(STACK_UPDATES_SHARED_KEY) ?? loadStackUpdatesCache();
    if (!force && isStackUpdatesCacheFresh(cached) && cached?.releaseNotes && Array.isArray(cached?.extensionUpdates) && cached?.gentleShellSource) {
      if (this.settingsModal) {
        this.settingsModal.stackUpdatesState = cached;
        this.settingsModal.stackUpdatesChecking = false;
        this.settingsModal.stackUpdatesError = null;
        cx?.notify?.();
      }
      return;
    }
    this.stackUpdatesCheckInFlight = true;
    if (this.settingsModal) {
      this.settingsModal.stackUpdatesChecking = true;
      this.settingsModal.stackUpdatesError = null;
      cx?.notify?.();
    }
    const fetchMainSha = async (repo, authStatus) => {
      try {
        const res = await this.fetchGithubApi(`repos/${repo}/commits/main`, {
          accept: "application/vnd.github.sha",
          force,
          ttlMs: STACK_UPDATES_TTL_MS,
          authStatus,
        });
        if (res.ok && res.body) {
          return normalizeFullSha(res.body);
        }
      } catch {
        // Ignore network errors cleanly.
      }
      return null;
    };

    const fetchRepoNotes = async (repo, installedSha, latestSha, fallbackNotes = null, authStatus = null) => {
      if (!latestSha) return fallbackNotes;
      const cmp = compareCommitSha(installedSha, latestSha);
      const endpoint = cmp.hasUpdate && installedSha
        ? `repos/${repo}/compare/${encodeURIComponent(installedSha)}...${encodeURIComponent(latestSha)}`
        : `repos/${repo}/commits?sha=main&per_page=6`;
      try {
        const res = await this.fetchGithubApi(endpoint, {
          accept: "application/vnd.github+json",
          force,
          ttlMs: STACK_UPDATES_TTL_MS,
          authStatus,
        });
        if (res.ok && res.body) {
          const parsed = parseGitHubCompareNotes(
            res.body,
            repo,
            cmp.hasUpdate ? installedSha : null,
            latestSha,
          );
          if (parsed) return parsed;
        }
      } catch {
        // Ignore transient GitHub errors cleanly.
      }
      return fallbackNotes;
    };

    cx.spawn(async (innerCx) => {
      try {
        const authStatus = await this.probeGithubAuthStatus(innerCx);
        const updaterScript = `${appHome()}/mods/thiscloud-gentle-panel/herdr-stack-updater.mjs`;
        const [
          channelRaw,
          localProbeRes,
          latestShellSha,
          latestGentleAiSha,
          latestEngramSha,
          extCheckRes,
        ] = await Promise.all([
          readTextFile(`${home()}/.pi/gentle-ai/channel.json`).catch(() => null),
          exec("node", [updaterScript, "--probe-versions"], { timeout: 12_000 }).catch(() => null),
          fetchMainSha(STACK_UPDATE_REPOS.gentleShell, authStatus),
          fetchMainSha(STACK_UPDATE_REPOS.gentleAi, authStatus),
          fetchMainSha(STACK_UPDATE_REPOS.engram, authStatus),
          exec("node", [updaterScript, "--check-extensions"], { timeout: 20_000 }).catch(() => null),
        ]);

        const channelInfo = parseChannelStateJson(channelRaw);
        let localProbe = null;
        if (localProbeRes?.code === 0 && typeof localProbeRes.stdout === "string") {
          for (const line of localProbeRes.stdout.trim().split(/\r?\n/).reverse()) {
            const t = line.trim();
            if (!t.startsWith("{")) continue;
            try {
              const parsed = JSON.parse(t);
              if (parsed?.schema === "thiscloud.stack-probe/v1") {
                localProbe = parsed;
                break;
              }
            } catch {
              // Keep scanning lines.
            }
          }
        }
        const shellInfo = localProbe?.gentleShell || localProbe?.pi
          ? {
              gentleShell: localProbe.gentleShell || null,
              pi: localProbe.pi || null,
              commit: localProbe.shellCommit || null,
            }
          : null;
        const gentleAiInfo = localProbe?.gentleAi
          ? {
              version: localProbe.gentleAi,
              commit: localProbe.gentleAiCommit || null,
            }
          : null;
        const engramInfo = localProbe?.engram
          ? {
              version: localProbe.engram,
              commit: localProbe.engramCommit || null,
            }
          : null;
        const extInfo = extCheckRes?.code === 0 ? parseExtensionPackageUpdatesJson(extCheckRes.stdout) : null;
        if (localProbe?.launcherPath) {
          this.resolvedLocalLauncherPath = localProbe.launcherPath;
          if (this.settingsModal && !this.settingsModal.machine && Array.isArray(this.settingsModal.infoRows)) {
            this.settingsModal.infoRows = this.settingsModal.infoRows.map((row) =>
              row?.label === "Lanzador" ? { ...row, value: localProbe.launcherPath } : row,
            );
          }
        }

        const resolvedShellCommit = channelInfo.shellCommit ?? shellInfo?.commit ?? cached?.shellCommit ?? null;
        const resolvedGentleAiCommit = channelInfo.gentleAiCommit ?? gentleAiInfo?.commit ?? cached?.gentleAiCommit ?? null;
        const resolvedEngramCommit = engramInfo?.commit ?? cached?.engramCommit ?? null;
        const resolvedLatestShell = latestShellSha ?? cached?.latestShellSha ?? null;
        const resolvedLatestAi = latestGentleAiSha ?? cached?.latestGentleAiSha ?? null;
        const resolvedLatestEngram = latestEngramSha ?? cached?.latestEngramSha ?? null;

        const [shellNotes, aiNotes, engramNotes] = await Promise.all([
          fetchRepoNotes(STACK_UPDATE_REPOS.gentleShell, resolvedShellCommit, resolvedLatestShell, cached?.releaseNotes?.gentleShell ?? null, authStatus),
          fetchRepoNotes(STACK_UPDATE_REPOS.gentleAi, resolvedGentleAiCommit, resolvedLatestAi, cached?.releaseNotes?.gentleAi ?? null, authStatus),
          fetchRepoNotes(STACK_UPDATE_REPOS.engram, resolvedEngramCommit, resolvedLatestEngram, cached?.releaseNotes?.engram ?? null, authStatus),
        ]);

        const nextState = {
          channel: localProbe?.channel ?? channelInfo.channel,
          gentleShellVersion: shellInfo?.gentleShell ?? cached?.gentleShellVersion ?? null,
          piVersion: shellInfo?.pi ?? cached?.piVersion ?? null,
          gentleAiVersion: gentleAiInfo?.version ?? cached?.gentleAiVersion ?? null,
          engramVersion: engramInfo?.version ?? cached?.engramVersion ?? null,
          gentleShellSource: localProbe?.sources?.gentleShell ?? cached?.gentleShellSource ?? null,
          gentleAiSource: localProbe?.sources?.gentleAi ?? cached?.gentleAiSource ?? null,
          engramSource: localProbe?.sources?.engram ?? cached?.engramSource ?? null,
          launcherPath: localProbe?.launcherPath ?? cached?.launcherPath ?? null,
          shellCommit: resolvedShellCommit,
          gentleAiCommit: resolvedGentleAiCommit,
          engramCommit: resolvedEngramCommit,
          latestShellSha: resolvedLatestShell,
          latestGentleAiSha: resolvedLatestAi,
          latestEngramSha: resolvedLatestEngram,
          extensionUpdates: extInfo ? extInfo.updates : (Array.isArray(cached?.extensionUpdates) ? cached.extensionUpdates : []),
          extensionCheckedCount: extInfo ? extInfo.checkedCount : (cached?.extensionCheckedCount ?? 0),
          extensionHomesChecked: extInfo ? extInfo.homesChecked : (Array.isArray(cached?.extensionHomesChecked) ? cached.extensionHomesChecked : []),
          releaseNotes: {
            gentleShell: shellNotes,
            gentleAi: aiNotes,
            engram: engramNotes,
          },
          checkedAt: Date.now(),
        };

        const networkFailed = !latestShellSha && !latestGentleAiSha && !latestEngramSha;
        saveStackUpdatesCache(nextState);
        setShared(STACK_UPDATES_SHARED_KEY, nextState);
        if (this.settingsModal) {
          this.settingsModal.stackUpdatesState = nextState;
          this.settingsModal.stackUpdatesError = networkFailed
            ? "No se pudo consultar GitHub (sin red o límite de tasa)."
            : null;
        }
      } catch (err) {
        if (this.settingsModal) {
          this.settingsModal.stackUpdatesError = String(err?.message ?? err ?? "Error al buscar actualizaciones");
        }
      } finally {
        this.stackUpdatesCheckInFlight = false;
        if (this.settingsModal) {
          this.settingsModal.stackUpdatesChecking = false;
        }
        innerCx.notify();
      }
    });
  }

  pollStackUpdateRun(cx) {
    if (checking() || this.stackUpdatePollInFlight) return;
    this.stackUpdatePollInFlight = true;
    const statePath = `${home()}/.gentle-shell/update-logs/current-run.json`;
    const refreshedRunKey = "thiscloud.stackUpdates.refreshedRunId.v1";

    cx.spawn(async (innerCx) => {
      try {
        const raw = await readTextFile(statePath).catch(() => null);
        if (typeof raw === "string" && raw === this.lastStackUpdateRunRaw) {
          return;
        }
        this.lastStackUpdateRunRaw = typeof raw === "string" ? raw : null;
        const parsed = parseStackUpdateRunState(raw);
        const prevShared = shared(STACK_UPDATE_RUN_SHARED_KEY);
        if (!parsed) {
          if (this.settingsModal && this.settingsModal.stackUpdateRun) {
            this.settingsModal.stackUpdateRun = null;
            innerCx.notify();
          }
          return;
        }

        const prevLastLine = prevShared?.recentLogLines?.[prevShared.recentLogLines.length - 1] ?? "";
        const nextLastLine = parsed.recentLogLines?.[parsed.recentLogLines.length - 1] ?? "";
        const prevKey = prevShared
          ? `${prevShared.runId}|${prevShared.status}|${prevShared.percent}|${prevShared.updatedAt}|${prevShared.dismissedAt ?? ""}|${prevShared.recentLogLines?.length ?? 0}|${prevLastLine}`
          : "";
        const nextKey = `${parsed.runId}|${parsed.status}|${parsed.percent}|${parsed.updatedAt}|${parsed.dismissedAt ?? ""}|${parsed.recentLogLines?.length ?? 0}|${nextLastLine}`;

        if (parsed.status === "running") {
          this.stackUpdateObservedRunningId = parsed.runId ?? "__running__";
          setShared("thiscloud.stackUpdates.activeRunId.v1", parsed.runId ?? "__running__");
        }

        const wasObservedRunning = Boolean(
          this.stackUpdateObservedRunningId
          || shared("thiscloud.stackUpdates.activeRunId.v1"),
        );

        if (prevKey !== nextKey) {
          setShared(STACK_UPDATE_RUN_SHARED_KEY, parsed);
        }
        if (this.settingsModal) {
          const sm = this.settingsModal;
          const smPrev = sm.stackUpdateRun;
          const smPrevLast = smPrev?.recentLogLines?.[smPrev.recentLogLines.length - 1] ?? "";
          const smChanged = !smPrev
            || smPrev.runId !== parsed.runId
            || smPrev.status !== parsed.status
            || smPrev.percent !== parsed.percent
            || smPrev.updatedAt !== parsed.updatedAt
            || (smPrev.dismissedAt ?? null) !== (parsed.dismissedAt ?? null)
            || (smPrev.recentLogLines?.length ?? 0) !== (parsed.recentLogLines?.length ?? 0)
            || smPrevLast !== nextLastLine;
          const nextLogSig = `${parsed.runId ?? ""}|${parsed.recentLogLines?.length ?? 0}|${nextLastLine}`;
          const logChanged = nextLogSig !== sm.lastUpdateLogSig;
          if (smChanged) {
            sm.stackUpdateRun = parsed;
            sm.stackUpgradeLaunched = null;
            innerCx.notify();
          }
          if (logChanged && (parsed.recentLogLines?.length ?? 0) > 0) {
            sm.lastUpdateLogSig = nextLogSig;
            if (sm.updateLogFollowEof !== false) {
              this.scrollSettingsUpdateLogToEof(innerCx);
            }
          }
        } else if (prevKey !== nextKey) {
          innerCx.notify();
        }

        // Auto-refresh full versions, GitHub state, release notes & Activity Rail badge when run finishes
        const preLaunchRunId = shared("thiscloud.stackUpdates.preLaunchRunId.v1");
        const isStalePreLaunch = (this.stackUpdateObservedRunningId === "__launching__"
          || shared("thiscloud.stackUpdates.activeRunId.v1") === "__launching__")
          && Boolean(preLaunchRunId)
          && parsed.runId === preLaunchRunId;

        if (
          parsed.status !== "running"
          && parsed.runId
          && wasObservedRunning
          && !isStalePreLaunch
          && shared(refreshedRunKey) !== parsed.runId
        ) {
          setShared(refreshedRunKey, parsed.runId);
          setShared("thiscloud.stackUpdates.activeRunId.v1", null);
          setShared("thiscloud.stackUpdates.preLaunchRunId.v1", null);
          this.stackUpdateObservedRunningId = null;
          this.checkStackUpdates(innerCx, { force: true });
          if (this.settingsModal) {
            this.loadVersionInventory(innerCx);
            this.loadUpdateLogFiles(innerCx);
            this.loadSettingsModalState(innerCx, { skipUpdateCheck: true });
          }
        }
      } finally {
        this.stackUpdatePollInFlight = false;
      }
    });
  }

  scrollSettingsUpdateLogToEof(cx) {
    const sm = this.settingsModal;
    if (!sm || sm.updateLogFollowEof === false || !sm.updateLogScroll) return;
    const activeRun = shared(STACK_UPDATE_RUN_SHARED_KEY) ?? sm.stackUpdateRun;
    const lines = Array.isArray(activeRun?.recentLogLines) ? activeRun.recentLogLines : [];
    if (lines.length === 0) return;
    const lastIdx = lines.length - 1;
    try {
      sm.updateLogScroll.scroll_to_item?.(lastIdx);
    } catch {
      // Ignore if handle was released.
    }
    if (checking() || !cx?.timer?.after) return;
    sm.updateLogScrollTimer?.cancel?.();
    sm.updateLogScrollTimer = cx.timer.after(30, (innerCx) => {
      const curSm = this.settingsModal;
      if (!curSm || curSm.updateLogFollowEof === false || !curSm.updateLogScroll) return;
      curSm.updateLogScrollTimer = null;
      const curRun = shared(STACK_UPDATE_RUN_SHARED_KEY) ?? curSm.stackUpdateRun;
      const curLines = Array.isArray(curRun?.recentLogLines) ? curRun.recentLogLines : [];
      if (curLines.length === 0) return;
      try {
        curSm.updateLogScroll.scroll_to_item?.(curLines.length - 1);
      } catch {
        // Ignore if handle was released.
      }
      innerCx.notify();
    });
  }

  openStackUpdateLog(logPath) {
    if (!logPath || typeof logPath !== "string") return;
    const dirIdx = Math.max(logPath.lastIndexOf("/"), logPath.lastIndexOf("\\"));
    const dir = dirIdx > 0 ? logPath.slice(0, dirIdx) : `${home()}/.gentle-shell/update-logs`;
    const file = basenameOfPath(logPath);
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: "thiscloud-file-viewer",
      props: {
        inspectFile: {
          cwd: dir,
          relPath: file,
          absPath: logPath,
          branch: null,
          changeFiles: [],
          hasGitChange: false,
          followTail: true,
          readOnlyLog: true,
        },
      },
    });
  }

  copyStackUpdateLog(logPath, fallbackLines, cx) {
    const sm = this.settingsModal;
    if (!sm || checking()) return;
    const fallbackText = Array.isArray(fallbackLines) ? fallbackLines.join("\n") : "";
    cx.spawn(async (innerCx) => {
      let text = null;
      if (typeof logPath === "string" && logPath.trim()) {
        text = await readTextFile(logPath.trim()).catch(() => null);
      }
      const payload = (typeof text === "string" && text.trim()) ? text : fallbackText;
      if (!payload) return;
      innerCx.write_to_clipboard(payload);
      if (this.settingsModal === sm) {
        sm.updateLogCopied = true;
        innerCx.notify();
        innerCx.timer.after(2200, (laterCx) => {
          if (this.settingsModal === sm && sm.updateLogCopied) {
            sm.updateLogCopied = false;
            laterCx.notify();
          }
        });
      }
    });
  }

  launchStackUpgrade(scope, cx, opts = {}) {
    if (checking()) return;
    const sm = this.settingsModal;
    const isModScope = scope === "thiscloud-mod";
    const isExtensionsScope = scope === "extensions";
    const currentRun = shared(STACK_UPDATE_RUN_SHARED_KEY) ?? sm?.stackUpdateRun ?? null;
    if (currentRun?.status === "running") {
      if (sm) {
        sm.stackUpgradePending = null;
        sm.stackUpgradeLaunched = isModScope
          ? "Ya hay una actualización en curso."
          : "Ya hay una actualización del stack en curso.";
        cx.notify();
      }
      return;
    }

    if (sm) {
      sm.stackUpgradePending = null;
      sm.stackUpdatesError = null;
      sm.stackUpdateLogExpanded = true;
      sm.stackUpgradeLaunched = isModScope
        ? "Iniciando actualización de Thiscloud Mod en segundo plano…"
        : isExtensionsScope
          ? "Iniciando actualización de extensiones de Pi en segundo plano…"
          : "Iniciando actualización del stack en segundo plano…";
      cx.notify();
    }

    cx.spawn(async (innerCx) => {
      const logDir = `${home()}/.gentle-shell/update-logs`;
      const repoRoot = isModScope ? (opts.repoRoot ?? sm?.versionInventory?.thiscloudMod?.repoRoot ?? null) : null;
      const targetDir = isModScope ? (opts.targetDir ?? appHome()) : null;
      const updaterScript = `${appHome()}/mods/thiscloud-gentle-panel/herdr-stack-updater.mjs`;
      const rawNotes = !isModScope
        ? (shared(STACK_UPDATES_SHARED_KEY) ?? sm?.stackUpdatesState)?.releaseNotes ?? null
        : null;
      const diffNotes = rawNotes && typeof rawNotes === "object"
        ? Object.fromEntries(Object.entries(rawNotes).filter(([, v]) => v && v.isDiff && Array.isArray(v.commits) && v.commits.length > 0))
        : null;
      let notesPath = "";
      if (diffNotes && Object.keys(diffNotes).length > 0) {
        const candidate = `${logDir}/prefetched-notes-${Date.now()}.json`;
        try {
          const mkCmd = buildNodeMkdirCommand(logDir);
          await exec(mkCmd.command, mkCmd.args, { timeout: 3000 }).catch(() => null);
          await writeTextFile(candidate, JSON.stringify(diffNotes), null);
          notesPath = candidate;
        } catch {
          notesPath = "";
        }
      }

      setShared("thiscloud.stackUpdates.preLaunchRunId.v1", currentRun?.runId ?? null);
      this.stackUpdateObservedRunningId = "__launching__";
      setShared("thiscloud.stackUpdates.activeRunId.v1", "__launching__");

      const scriptArgs = ["--scope", scope];
      if (!isModScope && !isExtensionsScope) {
        const stackState = shared(STACK_UPDATES_SHARED_KEY) ?? sm?.stackUpdatesState ?? null;
        if (typeof stackState?.latestShellSha === "string" && /^[0-9a-f]{7,40}$/i.test(stackState.latestShellSha)) {
          scriptArgs.push("--expect-shell-sha", stackState.latestShellSha);
        }
        if (typeof stackState?.latestGentleAiSha === "string" && /^[0-9a-f]{7,40}$/i.test(stackState.latestGentleAiSha)) {
          scriptArgs.push("--expect-ai-sha", stackState.latestGentleAiSha);
        }
      }
      if (notesPath) scriptArgs.push("--notes-file", notesPath);
      if (targetDir) scriptArgs.push("--target", targetDir);
      if (repoRoot) scriptArgs.push("--repo-root", repoRoot);
      const detachedCmd = buildDetachedNodeCommand(updaterScript, scriptArgs);

      try {
        const mkLogCmd = buildNodeMkdirCommand(logDir);
        await exec(mkLogCmd.command, mkLogCmd.args, { timeout: 3000 }).catch(() => null);
        const res = await exec(detachedCmd.command, detachedCmd.args, { timeout: 6000 });
        if (res && res.code !== 0) {
          if (this.settingsModal) {
            this.settingsModal.stackUpdatesError = `No se pudo iniciar el actualizador (exit ${res.code}).`;
            this.settingsModal.stackUpgradeLaunched = null;
          }
          setShared("thiscloud.stackUpdates.activeRunId.v1", null);
          this.stackUpdateObservedRunningId = null;
        } else {
          innerCx.timer.after(350, (pollCx) => this.pollStackUpdateRun(pollCx));
          innerCx.timer.after(1100, (pollCx) => this.pollStackUpdateRun(pollCx));
        }
      } catch (err) {
        if (this.settingsModal) {
          this.settingsModal.stackUpdatesError = `No se pudo iniciar el actualizador: ${String(err?.message ?? err)}`;
          this.settingsModal.stackUpgradeLaunched = null;
        }
        setShared("thiscloud.stackUpdates.activeRunId.v1", null);
        this.stackUpdateObservedRunningId = null;
      }
      innerCx.notify();
    });
  }

  handleComposerOpenUsageModal(snapshot, tab = "subscription") {
    const ctx = readFocusedContext();
    const activeSnap = snapshot ?? this.resolveComposerSnapshot(ctx, null);
    const machine = activeSnap?._machine ?? ctx?.machine ?? null;
    const feedBucket = this.getFeedBucketForMachine(machine);
    const agentDir = activeSnap?.identity?.agentDir
      ?? (machine ? (feedBucket.roots?.[0] ?? "") : `${home()}/.gentle-shell/agent`);
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: FLOATING_WINDOW_PRESETS.usage.key,
      props: {
        usageModal: {
          tab: tab === "stats" ? "stats" : "subscription",
          machine,
          activeSnapshot: activeSnap ?? null,
          snapshots: feedBucket.snapshots,
          agentDir,
        },
      },
    });
  }

  handleComposerModelClick(snapshot, event) {
    if (this.composerAc?.open) this.closeComposerAutocomplete();
    const sid = snapshot?.identity?.sessionId ?? null;
    const optModel = sid ? SHARED_FEED_CACHE.optimisticModel.get(sid) : null;
    const rawCurrentProvider = (optModel && Date.now() - optModel.at < 8000 ? optModel.provider : null)
      ?? snapshot?.model?.provider
      ?? "";
    const rawCurrentModelId = (optModel && Date.now() - optModel.at < 8000 ? optModel.id : null)
      ?? snapshot?.model?.id
      ?? "";
    const currentProvider = String(rawCurrentProvider).trim().toLowerCase() === "unknown" ? "" : rawCurrentProvider;
    const currentModelId = String(rawCurrentModelId).trim().toLowerCase() === "unknown" ? "" : rawCurrentModelId;
    const optProfile = sid ? SHARED_FEED_CACHE.optimisticProfile.get(sid) : null;
    const activeProfileName = (optProfile && Date.now() - optProfile.at < 8000 ? optProfile.name : undefined)
      ?? snapshot?.model?.profile?.name
      ?? snapshot?.profiles?.active
      ?? null;
    const ctx = readFocusedContext();
    const machine = snapshot?._machine ?? ctx?.machine ?? null;
    const remoteBucket = machine ? this.getFeedBucketForMachine(machine) : null;
    const agentDir = snapshot?.identity?.agentDir
      ?? (machine ? (remoteBucket?.roots?.[0] ?? "") : `${home()}/.gentle-shell/agent`);
    const width = 380;
    const height = 468;
    const at = computeAnchoredPopupAt({
      event,
      width,
      height,
      zoom: readHerdrZoom(settings()),
      align: "left",
      placement: "above",
      gap: 10,
      windowBounds: window()?.bounds ?? null,
    });
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "popup",
      frame: "none",
      width,
      height,
      at,
      props: {
        modelPickerPopover: {
          snapshot: snapshot ?? null,
          machine,
          homeDir: machine ? (remoteBucket?.homeDir ?? "") : home(),
          agentDir,
          currentProvider,
          currentModelId,
          activeProfileName,
          originId: this.composerOriginId,
        },
      },
    });
  }

  loadModelPickerCatalog(cx) {
    const mp = this.modelPickerPopover;
    if (!mp) return;
    const host = this.getHostTransport(mp.machine ?? mp.snapshot?._machine ?? null);
    const catalogPath = mp.sessionId && mp.agentDir
      ? buildThiscloudModelsCatalogPath(mp.agentDir, mp.sessionId)
      : null;
    // Strict machine isolation: NEVER resolve local Windows home() profiles for a remote space.
    const profilesPath = resolveProfilesJsonPath(mp.agentDir, host.isRemote ? (mp.homeDir || "") : home());
    cx.spawn(async (innerCx) => {
      try {
        let loadedLive = false;
        if (catalogPath) {
          const raw = await host.readText(catalogPath).catch(() => null);
          const parsed = raw ? parseModelsCatalog(raw) : null;
          if (parsed && parsed.models.length > 0 && this.modelPickerPopover) {
            this.modelPickerPopover.models = parsed.models;
            this.modelPickerPopover.isFallbackCatalog = false;
            if (parsed.current?.provider && parsed.current?.id) {
              this.modelPickerPopover.currentProvider = parsed.current.provider;
              this.modelPickerPopover.currentModelId = parsed.current.id;
            }
            loadedLive = true;
          }
        }
        if (!loadedLive && profilesPath && this.modelPickerPopover) {
          const rawProf = await host.readText(profilesPath).catch(() => null);
          const parsedProf = rawProf ? parseProfilesDocument(rawProf) : null;
          const fallback = buildFallbackModelsCatalog(mp.snapshot, parsedProf?.ok ? parsedProf.doc : null);
          if (fallback.length > 0 && this.modelPickerPopover) {
            this.modelPickerPopover.models = fallback;
            this.modelPickerPopover.isFallbackCatalog = true;
          }
        }
      } finally {
        innerCx.notify();
      }
    });
  }

  handleComposerPickModel(provider, modelId, cx, options = {}) {
    const fromRender = Boolean(options?.fromRender);
    const cleanProvider = typeof provider === "string" ? provider.trim() : "";
    const cleanModelId = typeof modelId === "string" ? modelId.trim() : "";
    if (!cleanProvider || !cleanModelId) return;
    const ctx = readFocusedContext();
    const snapshot = this.resolveComposerSnapshot(ctx, cx);
    const sid = snapshot?.identity?.sessionId ?? null;
    if (sid) {
      SHARED_FEED_CACHE.optimisticModel.set(sid, {
        provider: cleanProvider,
        id: cleanModelId,
        at: Date.now(),
      });
    }
    if (!fromRender) cx.notify();
    if (!snapshot) return;
    const host = this.getHostTransport(ctx?.machine ?? snapshot?._machine ?? null);
    cx.spawn(async (innerCx) => {
      try {
        const res = await dispatchThiscloudSetModel(snapshot, cleanProvider, cleanModelId, host.writeTextFileCompat);
        if (res.ok && res.outboxPath) {
          const receipt = await waitForActionResult(res.outboxPath, host.readText, {
            timeoutMs: host.isRemote ? 3000 : 1800,
            intervalMs: 60,
            cx: innerCx,
          });
          if (receipt?.ok && receipt.result?.provider && receipt.result?.modelId && sid) {
            SHARED_FEED_CACHE.optimisticModel.set(sid, {
              provider: receipt.result.provider,
              id: receipt.result.modelId,
              at: Date.now(),
            });
          } else {
            if (sid) SHARED_FEED_CACHE.optimisticModel.delete(sid);
            const errMsg = typeof receipt?.error === "string" && receipt.error.trim()
              ? receipt.error.trim()
              : (receipt?.error?.message
                || `La sesión no confirmó el cambio a ${cleanProvider}/${cleanModelId} (ejecutá /reload)`);
            this.flashComposerDeliveryNotice(errMsg, innerCx);
          }
        } else {
          if (sid) SHARED_FEED_CACHE.optimisticModel.delete(sid);
          this.flashComposerDeliveryNotice(
            `No se pudo enviar el cambio de modelo a la sesión (ejecutá /reload)`,
            innerCx,
          );
        }
        this.scheduleRefresh(innerCx, true);
        innerCx.timer.after(500, (tCx) => this.scheduleRefresh(tCx, true));
      } finally {
        innerCx.notify();
      }
    });
  }

  handleComposerLoginProvider(cx) {
    const ctx = readFocusedContext();
    const terminal = ctx?.terminal;
    if (!terminal) return;
    cx.spawn(async () => {
      const r = await hc(["keys", terminal, "/", "l", "o", "g", "i", "n", "enter"]).catch(() => null);
      if (!r || r.code !== 0) {
        await hc(["send", terminal, "/login"]).catch(() => {});
      }
    });
  }

  handleComposerOpenProvidersModal(snapshot, { autoStartLogin = null, initialQuery = "" } = {}) {
    const focusedCtx = readFocusedContext();
    const activeSnap = snapshot ?? this.resolveComposerSnapshot(focusedCtx, null);
    const agentDir = activeSnap?.identity?.agentDir ?? `${home()}/.gentle-shell/agent`;
    const cwd = activeSnap?.project?.cwd ?? activeSnap?.identity?.realCwd ?? activeSnap?.identity?.cwd ?? focusedCtx?.cwd ?? null;
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: FLOATING_WINDOW_PRESETS.providers.key,
      props: {
        providersModal: {
          snapshot: activeSnap ?? null,
          agentDir,
          cwd,
          originId: this.composerOriginId,
          autoStartLogin,
          initialQuery: typeof initialQuery === "string" ? initialQuery.trim() : "",
        },
      },
    });
  }

  handleIntegrationQuickAction(snapshot, action) {
    if (!action || typeof action !== "object") return;
    if (action.id === "open-provider-login" || action.authType === "provider_modal") {
      this.handleComposerOpenProvidersModal(snapshot, {
        initialQuery: action.searchQuery || action.providerId || action.providerName || "",
      });
      return;
    }
    const isSupportedAction = action.authType === "cli_bridge"
      || action.id === "bridge-login"
      || action.id === "agy-login"
      || action.authType === "oauth"
      || action.authType === "api_key";
    if (!isSupportedAction) return;
    const providerId = typeof action.providerId === "string" && action.providerId.trim()
      ? action.providerId.trim()
      : (action.id === "agy-login" ? "agy-cli" : null);
    if (!providerId) return;
    this.handleComposerOpenProvidersModal(snapshot, {
      autoStartLogin: {
        id: providerId,
        name: action.providerName || providerId,
        authType: action.authType || "cli_bridge",
      },
    });
  }

  resolveProvidersHelperPath() {
    return `${appHome().replace(/\/+$/, "")}/mods/thiscloud-gentle-panel/features/providers/providers-helper.mjs`;
  }

  ensureCliBridgesProbed(agentDir, cwd, cx, { force = false } = {}) {
    if (checking() || !agentDir) return [];
    const key = `${agentDir}|${cwd || ""}`;
    const cache = SHARED_FEED_CACHE.cliBridgeProbes;
    const existing = cache.get(key);
    const now = Date.now();
    const fresh = existing && !existing.inFlight && now - existing.fetchedAt < 20_000;
    if (!force && (fresh || existing?.inFlight)) {
      return existing?.bridges ?? [];
    }
    cache.set(key, {
      bridges: existing?.bridges ?? [],
      fetchedAt: existing?.fetchedAt ?? 0,
      inFlight: true,
    });
    const helper = this.resolveProvidersHelperPath();
    const args = [helper, "bridges", agentDir];
    if (typeof cwd === "string" && cwd.trim()) args.push("--cwd", cwd.trim());
    cx.spawn(async (innerCx) => {
      try {
        const res = await exec("node", args).catch(() => ({ code: 1, stdout: "", stderr: "" }));
        const parsed = parseCliBridgesOutput(res?.stdout ?? "");
        cache.set(key, {
          bridges: parsed.ok ? parsed.bridges : (existing?.bridges ?? []),
          fetchedAt: Date.now(),
          inFlight: false,
        });
      } catch {
        cache.set(key, {
          bridges: existing?.bridges ?? [],
          fetchedAt: Date.now(),
          inFlight: false,
        });
      } finally {
        innerCx.notify();
      }
    });
    return existing?.bridges ?? [];
  }

  loadProvidersModalList(cx) {
    const pv = this.providersModal;
    if (!pv) return;
    pv.loading = true;
    pv.errorMessage = null;
    cx.notify();
    const helper = this.resolveProvidersHelperPath();
    const agentDir = pv.agentDir;
    const args = [helper, "list", agentDir];
    if (typeof pv.cwd === "string" && pv.cwd.trim()) args.push("--cwd", pv.cwd.trim());
    cx.spawn(async (innerCx) => {
      try {
        const res = await exec("node", args).catch((err) => ({
          code: 1,
          stdout: "",
          stderr: String(err?.message ?? err),
        }));
        if (!this.providersModal) return;
        const parsed = parseProvidersListOutput(res?.stdout ?? "");
        if (parsed.ok) {
          this.providersModal.providers = parsed.providers;
          this.providersModal.errorMessage = null;
        } else {
          this.providersModal.errorMessage = parsed.error || (res?.stderr || "Error al consultar proveedores");
        }
      } finally {
        if (this.providersModal) this.providersModal.loading = false;
        innerCx.notify();
      }
    });
  }

  reloadSessionCredentialsAfterAuthChange(cx) {
    const pv = this.providersModal;
    if (!pv) return;
    if (pv.snapshot) {
      const host = this.getHostTransport(pv.snapshot?._machine ?? null);
      cx.spawn(async (innerCx) => {
        const dispatch = await dispatchThiscloudReloadCredentials(pv.snapshot, host.writeTextFileCompat).catch(() => null);
        if (dispatch?.ok && dispatch.outboxPath) {
          await waitForActionResult(dispatch.outboxPath, host.readText, {
            timeoutMs: 2000,
            intervalMs: 70,
            cx: innerCx,
          }).catch(() => null);
        }
        setShared(COMPOSER_POPUP_ACTION_KEY, {
          t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          originId: pv.originId ?? null,
          type: "credentials-reloaded",
        });
      });
    }
  }

  stopProvidersModalPolling() {
    if (this.providersModal?.pollTimer) {
      this.providersModal.pollTimer = this.cancelTimer(this.providersModal.pollTimer);
    }
  }

  cleanupProvidersRunDir(runDir, cx) {
    if (!runDir || !runDir.replace(/\\/g, "/").includes("/desktop/thiscloud-providers/")) return;
    const rmCmd = buildNodeRemoveCommand(runDir);
    cx.spawn(async () => {
      await exec(rmCmd.command, rmCmd.args).catch(() => {});
    });
  }

  startProvidersModalLogin(provider, authType, cx) {
    const pv = this.providersModal;
    if (!pv || !provider?.id || pv.flow) return;
    const runId = `prov_${Date.now().toString(36)}_${randomBytes(6).toString("hex")}`;
    const cleanAgent = pv.agentDir.replace(/\/+$/, "");
    const runDir = `${cleanAgent}/desktop/thiscloud-providers/${runId}`;
    const helper = this.resolveProvidersHelperPath();
    pv.confirmLogoutProvider = null;
    pv.statusMessage = null;
    pv.openedAuthUrl = null;
    pv.lastPromptId = null;
    pv.answerInput.set_value("");
    pv.answerInput.set_masked(authType === "api_key");
    pv.focus?.focus?.();
    pv.flow = {
      runId,
      runDir,
      statePath: `${runDir}/state.json`,
      responsePath: `${runDir}/response.json`,
      cancelPath: `${runDir}/cancel.flag`,
      provider: provider.id,
      providerName: provider.name || provider.id,
      cliLoginCommand: provider.cliBridge?.loginCommand || null,
      authType,
      status: "starting",
      log: [],
      authUrl: null,
      device: null,
      prompt: null,
      finished: false,
      ok: false,
      error: null,
    };
    cx.notify();

    cx.spawn(async (innerCx) => {
      try {
        const cwdArg = typeof pv.cwd === "string" && pv.cwd.trim() ? pv.cwd.trim() : "";
        const loginArgs = ["login", pv.agentDir, runId, provider.id, authType];
        if (cwdArg) loginArgs.push("--cwd", cwdArg);
        const detachedCmd = buildDetachedNodeCommand(helper, loginArgs);
        await exec(detachedCmd.command, detachedCmd.args);
      } catch (err) {
        if (this.providersModal?.flow?.runId === runId) {
          this.providersModal.flow.finished = true;
          this.providersModal.flow.ok = false;
          this.providersModal.flow.error = String(err?.message ?? err ?? "No se pudo iniciar el helper de login");
          innerCx.notify();
        }
        return;
      }
      if (!this.providersModal || this.providersModal.flow?.runId !== runId) return;
      this.stopProvidersModalPolling();
      this.providersModal.pollTimer = this.trackTimer(
        innerCx.timer.every(250, (tCx) => this.pollProvidersModalFlow(tCx)),
      );
    });
  }

  pollProvidersModalFlow(cx) {
    const pv = this.providersModal;
    const flow = pv?.flow;
    if (!pv || !flow) {
      this.stopProvidersModalPolling();
      return;
    }
    const statePath = flow.statePath;
    const runId = flow.runId;
    cx.spawn(async (innerCx) => {
      const raw = await readTextFile(statePath).catch(() => null);
      if (!raw || !this.providersModal?.flow || this.providersModal.flow.runId !== runId) return;
      let next;
      try {
        next = JSON.parse(raw);
      } catch {
        return;
      }
      const cur = this.providersModal.flow;
      cur.status = next.status ?? cur.status;
      if (typeof next.providerName === "string" && next.providerName.trim()) cur.providerName = next.providerName;
      if (typeof next.cliLoginCommand === "string" && next.cliLoginCommand.trim()) cur.cliLoginCommand = next.cliLoginCommand;
      cur.log = Array.isArray(next.log) ? next.log : cur.log;
      cur.authUrl = next.authUrl ?? null;
      cur.device = next.device ?? null;
      cur.prompt = next.prompt ?? null;
      cur.finished = Boolean(next.finished);
      cur.ok = Boolean(next.ok);
      cur.error = next.error ?? null;

      if (cur.authUrl?.url && cur.authUrl.url !== this.providersModal.openedAuthUrl) {
        if (/^https?:\/\//i.test(cur.authUrl.url)) {
          this.providersModal.openedAuthUrl = cur.authUrl.url;
          if (!cur.authUrl.autoOpenedByCli) {
            innerCx.open_url(cur.authUrl.url);
          }
        }
      }
      if (cur.prompt && cur.prompt.id !== this.providersModal.lastPromptId) {
        this.providersModal.lastPromptId = cur.prompt.id;
        if (cur.prompt.type !== "select") {
          this.providersModal.answerInput.set_value("");
          this.providersModal.answerInput.set_masked(cur.prompt.type === "secret");
          this.providersModal.answerInput.focus();
        }
      }
      if (cur.finished) {
        this.stopProvidersModalPolling();
        this.cleanupProvidersRunDir(cur.runDir, innerCx);
        if (cur.ok) {
          if (cur.authType === "cli_bridge") {
            SHARED_FEED_CACHE.cliBridgeProbes.clear();
            setShared("thiscloud.bridgeAuth.updated.v1", { provider: cur.provider, t: Date.now() });
          }
          this.reloadSessionCredentialsAfterAuthChange(innerCx);
          this.loadProvidersModalList(innerCx);
        }
      }
      innerCx.notify();
    });
  }

  submitProvidersModalAnswer(promptId, cx, explicitValue = null) {
    const pv = this.providersModal;
    const flow = pv?.flow;
    if (!pv || !flow || flow.finished || !promptId) return;
    const value = explicitValue !== null ? String(explicitValue) : (pv.answerInput?.value?.() ?? "");
    const responsePath = flow.responsePath;
    const runId = flow.runId;
    pv.answerInput?.set_value?.("");
    flow.prompt = null;
    cx.notify();
    const isWin = this.getPlatformEnv().isWindows;
    cx.spawn(async () => {
      const rmResp = buildNodeRemoveCommand(responsePath);
      try {
        await writeTextFile(responsePath, `${JSON.stringify({ id: promptId, value })}\n`, null);
        if (!isWin) {
          await exec("chmod", ["600", "--", responsePath]).catch(() => {});
        }
        const stillLive = this.providersModal?.flow?.runId === runId && !this.providersModal.flow.finished;
        if (!stillLive) {
          await exec(rmResp.command, rmResp.args).catch(() => {});
        }
      } catch {
        await exec(rmResp.command, rmResp.args).catch(() => {});
      }
    });
  }

  cancelProvidersModalFlow(cx) {
    const pv = this.providersModal;
    const flow = pv?.flow;
    this.stopProvidersModalPolling();
    if (!pv) return;
    if (flow?.cancelPath) {
      const cancelPath = flow.cancelPath;
      const responsePath = flow.responsePath;
      const runDir = flow.runDir;
      cx.spawn(async (innerCx) => {
        const rmResp = buildNodeRemoveCommand(responsePath);
        const rmDir = buildNodeRemoveCommand(runDir);
        await exec(rmResp.command, rmResp.args).catch(() => {});
        await writeTextFile(cancelPath, "cancel\n", null).catch(() => {});
        await createHerdrSleep(innerCx)(350);
        await exec(rmDir.command, rmDir.args).catch(() => {});
      });
    }
    pv.flow = null;
    pv.openedAuthUrl = null;
    pv.lastPromptId = null;
    pv.searchInput?.focus?.();
    cx.notify();
  }

  logoutProvidersModalProvider(provider, cx) {
    const pv = this.providersModal;
    if (!pv || !provider?.id || pv.busyProvider) return;
    pv.confirmLogoutProvider = null;
    pv.busyProvider = provider.id;
    pv.statusMessage = `Cerrando sesión en ${provider.name}…`;
    pv.statusTone = "muted";
    cx.notify();
    const helper = this.resolveProvidersHelperPath();
    const agentDir = pv.agentDir;
    const logoutArgs = [helper, "logout", agentDir, provider.id];
    if (typeof pv.cwd === "string" && pv.cwd.trim()) logoutArgs.push("--cwd", pv.cwd.trim());
    cx.spawn(async (innerCx) => {
      try {
        const res = await exec("node", logoutArgs).catch((err) => ({
          code: 1,
          stdout: "",
          stderr: String(err?.message ?? err),
        }));
        if (!this.providersModal) return;
        const parsed = parseProvidersListOutput(res?.stdout ?? "");
        if (parsed.ok) {
          this.providersModal.statusMessage = `Sesión cerrada en ${provider.name}.`;
          this.providersModal.statusTone = "success";
          if (provider.kind === "cli_bridge") {
            SHARED_FEED_CACHE.cliBridgeProbes.clear();
            setShared("thiscloud.bridgeAuth.updated.v1", { provider: provider.id, t: Date.now() });
          }
          this.reloadSessionCredentialsAfterAuthChange(innerCx);
          this.loadProvidersModalList(innerCx);
        } else {
          this.providersModal.statusMessage = parsed.error || "No se pudo cerrar la sesión.";
          this.providersModal.statusTone = "error";
        }
      } finally {
        if (this.providersModal) this.providersModal.busyProvider = null;
        innerCx.notify();
      }
    });
  }

  handleComposerOpenProfilesModal(snapshot) {
    const ctx = readFocusedContext();
    const activeSnap = snapshot ?? this.resolveComposerSnapshot(ctx, null);
    const machine = activeSnap?._machine ?? ctx?.machine ?? null;
    const remoteBucket = machine ? this.getFeedBucketForMachine(machine) : null;
    const agentDir = activeSnap?.identity?.agentDir
      ?? (machine ? (remoteBucket?.roots?.[0] ?? "") : `${home()}/.gentle-shell/agent`);
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: FLOATING_WINDOW_PRESETS.profiles.key,
      props: {
        profilesModal: {
          snapshot: activeSnap ?? null,
          machine,
          homeDir: machine ? (remoteBucket?.homeDir ?? "") : home(),
          agentDir,
          originId: this.composerOriginId,
        },
      },
    });
  }

  loadProfilesModalData(cx) {
    const pm = this.profilesModal;
    if (!pm) return;
    const host = this.getHostTransport(pm.machine ?? pm.snapshot?._machine ?? null);
    const profilesPath = pm.profilesPath;
    const sid = pm.snapshot?.identity?.sessionId ?? null;
    const catalogPath = sid && pm.agentDir ? buildThiscloudModelsCatalogPath(pm.agentDir, sid) : null;
    cx.spawn(async (innerCx) => {
      try {
        const rawProfiles = profilesPath ? await host.readText(profilesPath).catch(() => null) : null;
        const parsed = parseProfilesDocument(rawProfiles ?? "");
        if (!parsed.ok) {
          if (this.profilesModal) {
            this.profilesModal.doc = null;
            this.profilesModal.statusMessage = null;
            this.profilesModal.statusTone = "error";
            this.profilesModal.errorMessage = parsed.error || "Error al analizar profiles.json";
          }
          return;
        }
        const serialized = serializeProfilesDocument(parsed.doc);
        let liveModels = [];
        if (catalogPath) {
          const rawCat = await host.readText(catalogPath).catch(() => null);
          const parsedCat = rawCat ? parseModelsCatalog(rawCat) : null;
          if (parsedCat?.models?.length) liveModels = parsedCat.models;
        }
        const fallbackModels = buildFallbackModelsCatalog(pm.snapshot, parsed.doc);
        const merged = [];
        const seen = new Set();
        for (const m of [...liveModels, ...fallbackModels]) {
          if (!m?.qualifiedId || seen.has(m.qualifiedId)) continue;
          seen.add(m.qualifiedId);
          merged.push(m);
        }
        if (this.profilesModal) {
          this.profilesModal.doc = parsed.doc;
          this.profilesModal.rawFileText = rawProfiles;
          this.profilesModal.baselineSerialized = serialized;
          this.profilesModal.availableModels = merged;
          this.profilesModal.errorMessage = null;
          const names = listProfileNames(parsed.doc);
          if (!this.profilesModal.selectedProfile || !names.includes(this.profilesModal.selectedProfile)) {
            this.profilesModal.selectedProfile = parsed.doc.active && names.includes(parsed.doc.active)
              ? parsed.doc.active
              : (names[0] ?? null);
          }
        }
      } finally {
        innerCx.notify();
      }
    });
  }

  confirmProfilesNameForm(cx) {
    const pm = this.profilesModal;
    if (!pm || !pm.doc || !pm.sidebarMode) return;
    const rawName = pm.nameInput?.value?.() ?? "";
    const mode = pm.sidebarMode;
    const prevSelected = pm.selectedProfile;
    let result;
    if (mode === "rename" && prevSelected) {
      result = renameProfileInDoc(pm.doc, prevSelected, rawName);
    } else if (mode === "duplicate" && prevSelected) {
      result = duplicateProfileInDoc(pm.doc, prevSelected, rawName);
    } else {
      const seedModel = pm.snapshot?.model?.provider && pm.snapshot?.model?.id
        ? `${pm.snapshot.model.provider}/${pm.snapshot.model.id}`
        : "";
      result = createProfileInDoc(pm.doc, rawName, seedModel);
    }
    if (!result.ok) {
      pm.statusMessage = result.error;
      pm.statusTone = "error";
      cx.notify();
      return;
    }
    pm.doc = result.doc;
    pm.selectedProfile = result.name;
    pm.sidebarMode = null;
    pm.editingCell = null;
    pm.statusMessage = mode === "rename"
      ? (result.unchanged
          ? "El nombre no cambió."
          : `Perfil renombrado a "${result.name}" (recordá Guardar).`)
      : `Perfil "${result.name}" creado (recordá Guardar).`;
    pm.statusTone = result.unchanged ? "muted" : "success";
    cx.notify();
  }

  async writeProfilesModalDocToDisk() {
    const pm = this.profilesModal;
    if (!pm || !pm.doc || !pm.profilesPath) {
      return { ok: false, error: "Sin documento de perfiles cargado" };
    }
    let serialized;
    try {
      serialized = serializeProfilesDocument(pm.doc);
    } catch (err) {
      return { ok: false, error: String(err?.message ?? err) };
    }
    const host = this.getHostTransport(pm.machine ?? pm.snapshot?._machine ?? null);
    try {
      await host.writeTextFileCompat(pm.profilesPath, serialized, pm.rawFileText);
      if (!host.isRemote && !this.getPlatformEnv().isWindows) {
        await exec("chmod", ["600", "--", pm.profilesPath]).catch(() => {});
      }
      pm.rawFileText = serialized;
      pm.baselineSerialized = serialized;
      return { ok: true };
    } catch (err) {
      return { ok: false, error: `Error al guardar profiles.json: ${String(err?.message ?? err)}` };
    }
  }

  handleProfilesModalSave(cx) {
    const pm = this.profilesModal;
    if (!pm || !pm.doc || pm.isSaving || pm.isApplying) return;
    pm.isSaving = true;
    pm.statusMessage = "Guardando profiles.json…";
    pm.statusTone = "muted";
    cx.notify();
    cx.spawn(async (innerCx) => {
      try {
        const res = await this.writeProfilesModalDocToDisk();
        if (this.profilesModal) {
          this.profilesModal.statusMessage = res.ok
            ? "Guardado en profiles.json (0600)."
            : res.error;
          this.profilesModal.statusTone = res.ok ? "success" : "error";
        }
      } finally {
        if (this.profilesModal) this.profilesModal.isSaving = false;
        innerCx.notify();
      }
    });
  }

  handleProfilesModalSetDefault(profileName, cx) {
    const pm = this.profilesModal;
    if (!pm || !pm.doc || !profileName || pm.isSaving || pm.isApplying) return;
    pm.doc = setDefaultProfileInDoc(pm.doc, profileName);
    pm.isSaving = true;
    pm.statusMessage = `Marcando "${profileName}" como predeterminado…`;
    pm.statusTone = "muted";
    cx.notify();
    cx.spawn(async (innerCx) => {
      try {
        const res = await this.writeProfilesModalDocToDisk();
        if (this.profilesModal) {
          this.profilesModal.statusMessage = res.ok
            ? `"${profileName}" guardado como predeterminado para nuevas sesiones.`
            : res.error;
          this.profilesModal.statusTone = res.ok ? "success" : "error";
        }
      } finally {
        if (this.profilesModal) this.profilesModal.isSaving = false;
        innerCx.notify();
      }
    });
  }

  handleProfilesModalUseInSession(profileName, cx, { confirmation = null } = {}) {
    const pm = this.profilesModal;
    if (!pm || !pm.doc || !profileName || pm.isApplying || pm.isSaving) return;
    pm.isApplying = true;
    pm.pendingConfirmation = null;
    pm.statusMessage = `Aplicando "${profileName}" en esta sesión…`;
    pm.statusTone = "muted";
    cx.notify();
    cx.spawn(async (innerCx) => {
      try {
        if (isProfilesDocDirty(pm.baselineSerialized, pm.doc)) {
          pm.isSaving = true;
          const saved = await this.writeProfilesModalDocToDisk();
          pm.isSaving = false;
          if (!saved.ok) {
            if (this.profilesModal) {
              this.profilesModal.statusMessage = saved.error;
              this.profilesModal.statusTone = "error";
            }
            return;
          }
        }
        if (!pm.snapshot) {
          if (this.profilesModal) {
            this.profilesModal.statusMessage = "Guardado, pero no hay sesión activa vinculada para aplicar.";
            this.profilesModal.statusTone = "warning";
          }
          return;
        }
        const host = this.getHostTransport(pm.machine ?? pm.snapshot?._machine ?? null);
        const dispatch = await dispatchApplyProfile(pm.snapshot, profileName, host.writeTextFileCompat, { confirmation });
        if (!dispatch.ok) {
          if (this.profilesModal) {
            this.profilesModal.statusMessage = `No se pudo enviar apply_profile: ${dispatch.reason}`;
            this.profilesModal.statusTone = "error";
          }
          return;
        }
        const receipt = await waitForActionResult(dispatch.outboxPath, host.readText, {
          timeoutMs: 3000,
          intervalMs: 80,
          cx: innerCx,
        });
        if (!this.profilesModal) return;
        const resultStatus = receipt?.result?.status ?? null;
        const confToken = receipt?.result?.confirmation ?? receipt?.result?.confirmationToken ?? receipt?.error?.confirmation ?? null;
        if (resultStatus === "confirmation_required" || receipt?.error?.code === "confirmation_required") {
          if (confToken) {
            this.profilesModal.pendingConfirmation = {
              profileName,
              title: receipt?.result?.title ?? receipt?.error?.title ?? "Confirmar aplicación del perfil",
              message: receipt?.result?.message ?? receipt?.error?.message ?? "Gentle Shell requiere confirmación explícita.",
              confirmation: confToken,
            };
            this.profilesModal.statusMessage = "Confirmá la aplicación en el aviso superior.";
            this.profilesModal.statusTone = "warning";
          } else {
            this.profilesModal.statusMessage = receipt?.result?.message ?? "Gentle Shell requiere confirmación adicional en la TUI.";
            this.profilesModal.statusTone = "warning";
          }
          return;
        }
        const appliedOk = Boolean(receipt?.ok) && (!resultStatus || resultStatus === "applied" || resultStatus === "unchanged");
        if (appliedOk) {
          this.profilesModal.sessionProfileName = profileName;
          this.profilesModal.statusMessage = `Perfil "${profileName}" aplicado a esta sesión.`;
          this.profilesModal.statusTone = "success";
          const orchModel = pm.doc?.profiles?.[profileName]?.orchestrator?.model ?? "";
          setShared(COMPOSER_POPUP_ACTION_KEY, {
            t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            originId: pm.originId ?? null,
            type: "profile-applied",
            profileName,
            orchestratorModel: orchModel,
          });
        } else {
          const msg = receipt?.error?.message
            ?? (resultStatus ? `No se pudo aplicar el perfil (${resultStatus})` : null)
            ?? (receipt?.timedOut ? "Tiempo de espera agotado esperando respuesta de Gentle Shell" : "No se pudo aplicar el perfil");
          this.profilesModal.statusMessage = msg;
          this.profilesModal.statusTone = "error";
        }
      } finally {
        if (this.profilesModal) {
          this.profilesModal.isSaving = false;
          this.profilesModal.isApplying = false;
        }
        innerCx.notify();
      }
    });
  }

  handleProfilesModalClearSession(cx) {
    const pm = this.profilesModal;
    if (!pm || !pm.snapshot || pm.isApplying) return;
    pm.isApplying = true;
    pm.statusMessage = "Limpiando perfil de esta sesión…";
    pm.statusTone = "muted";
    cx.notify();
    cx.spawn(async (innerCx) => {
      try {
        const host = this.getHostTransport(pm.machine ?? pm.snapshot?._machine ?? null);
        const dispatch = await dispatchThiscloudClearProfile(pm.snapshot, host.writeTextFileCompat);
        if (!dispatch.ok) {
          if (this.profilesModal) {
            this.profilesModal.statusMessage = `No se pudo limpiar: ${dispatch.reason}`;
            this.profilesModal.statusTone = "error";
          }
          return;
        }
        const receipt = await waitForActionResult(dispatch.outboxPath, host.readText, {
          timeoutMs: 2000,
          intervalMs: 70,
          cx: innerCx,
        });
        if (!this.profilesModal) return;
        if (receipt?.ok) {
          this.profilesModal.sessionProfileName = null;
          this.profilesModal.statusMessage = "Perfil desvinculado de esta sesión.";
          this.profilesModal.statusTone = "success";
          setShared(COMPOSER_POPUP_ACTION_KEY, {
            t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            originId: pm.originId ?? null,
            type: "profile-cleared",
          });
        } else {
          this.profilesModal.statusMessage = receipt?.error?.message ?? "No se pudo limpiar el perfil de esta sesión.";
          this.profilesModal.statusTone = "error";
        }
      } finally {
        if (this.profilesModal) this.profilesModal.isApplying = false;
        innerCx.notify();
      }
    });
  }

  handleComposerEffortClick(snapshot, event) {
    if (this.composerAc?.open) this.closeComposerAutocomplete();
    const sid = snapshot?.identity?.sessionId ?? null;
    const optimistic = sid ? SHARED_FEED_CACHE.optimisticEffort.get(sid) : null;
    const currentLevel = normalizeEffortLevel(
      (optimistic && Date.now() - optimistic.at < 8000 ? optimistic.level : null)
        ?? snapshot?.model?.effort
        ?? "medium",
    );
    const machine = snapshot?._machine ?? readFocusedContext()?.machine ?? null;
    const agentDir = snapshot?.identity?.agentDir ?? (machine ? "" : `${home()}/.gentle-shell/agent`);
    const settingsPath = agentDir ? `${agentDir.replace(/\/+$/, "")}/settings.json` : null;
    const width = 320;
    const height = 316;
    const at = computeAnchoredPopupAt({
      event,
      width,
      height,
      zoom: readHerdrZoom(settings()),
      align: "left",
      placement: "above",
      gap: 10,
      windowBounds: window()?.bounds ?? null,
    });
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "popup",
      frame: "none",
      width,
      height,
      at,
      props: {
        effortPopover: {
          snapshot: snapshot ?? null,
          machine,
          currentLevel,
          thinkingShown: this.composerThinkingShown !== false,
          settingsPath,
          originId: this.composerOriginId,
        },
      },
    });
  }

  handleComposerSetThinkingLevel(levelId, cx, options = {}) {
    const fromRender = Boolean(options?.fromRender);
    const level = normalizeEffortLevel(levelId);
    const ctx = readFocusedContext();
    const snapshot = this.resolveComposerSnapshot(ctx, cx);
    const sid = snapshot?.identity?.sessionId ?? null;
    if (sid) {
      SHARED_FEED_CACHE.optimisticEffort.set(sid, { level, at: Date.now() });
    }
    if (!fromRender) cx.notify();

    if (!snapshot) return;
    const host = this.getHostTransport(ctx?.machine ?? snapshot?._machine ?? null);
    cx.spawn(async (innerCx) => {
      try {
        const res = await dispatchThiscloudSetThinkingLevel(snapshot, level, host.writeTextFileCompat);
        if (res.ok && res.outboxPath) {
          const receipt = await waitForActionResult(res.outboxPath, host.readText, {
            timeoutMs: 1200,
            intervalMs: 50,
            cx: innerCx,
          });
          if (receipt?.ok && typeof receipt.result?.level === "string" && sid) {
            SHARED_FEED_CACHE.optimisticEffort.set(sid, {
              level: normalizeEffortLevel(receipt.result.level),
              at: Date.now(),
            });
          } else if (!receipt?.ok && sid) {
            SHARED_FEED_CACHE.optimisticEffort.delete(sid);
          }
        }
        this.scheduleRefresh(innerCx, true);
        innerCx.timer.after(450, (tCx) => this.scheduleRefresh(tCx, true));
      } finally {
        innerCx.notify();
      }
    });
  }

  handleComposerSetThinkingShown(shown, cx, options = {}) {
    const fromRender = Boolean(options?.fromRender);
    const nextShown = Boolean(shown);
    const desiredHide = !nextShown;
    const ctx = readFocusedContext();
    const snapshot = this.resolveComposerSnapshot(ctx, cx);
    const host = this.getHostTransport(ctx?.machine ?? snapshot?._machine ?? null);
    const agentDir = snapshot?.identity?.agentDir ?? (host.isRemote ? "" : `${home()}/.gentle-shell/agent`);
    const settingsPath = agentDir ? `${agentDir.replace(/\/+$/, "")}/settings.json` : null;
    const terminal = ctx.terminal;

    this.composerThinkingShown = nextShown;
    if (!fromRender) cx.notify();

    cx.spawn(async (innerCx) => {
      try {
        const raw = settingsPath ? await host.readText(settingsPath).catch(() => null) : null;
        const currentHide = readHideThinkingBlock(raw);
        if (settingsPath && currentHide === desiredHide) return;

        // Prefer Pi's live keybinding (`ctrl+t` = `app.thinking.toggle`), which updates
        // both visible assistant thinking blocks in the TUI and `settings.json` atomically.
        let toggledLive = false;
        if (terminal) {
          const r = await hc(["keys", terminal, "ctrl+t"]).catch(() => null);
          if (r && r.code === 0) toggledLive = true;
        }
        if (!toggledLive && settingsPath) {
          const updated = toggleHideThinkingBlockInSettings(raw, desiredHide);
          await host.writeTextFileCompat(settingsPath, updated, raw).catch(() => {});
        }
      } finally {
        innerCx.notify();
      }
    });
  }

  handleComposerClosePermissionsMenu(cx) {
    if (!this.composerPermissionsMenuOpen) return;
    this.composerPermissionsMenuOpen = false;
    cx.notify();
  }

  handleComposerPickPermissionMode(modeId, cx, options = {}) {
    const fromRender = Boolean(options?.fromRender);
    const mode = normalizePermissionMode(modeId);
    const ctx = readFocusedContext();
    const snapshot = this.resolveComposerSnapshot(ctx, cx);
    const sid = snapshot?.identity?.sessionId ?? null;
    const agentDir = snapshot?.identity?.agentDir ?? `${home()}/.gentle-shell/agent`;
    const terminal = ctx.terminal;
    const optimisticPrev = sid ? SHARED_FEED_CACHE.optimisticPermission.get(sid) : null;
    const currentMode = normalizePermissionMode(
      (optimisticPrev && Date.now() - optimisticPrev.at < 8000 ? optimisticPrev.mode : null)
        ?? snapshot?.permission?.mode
        ?? (snapshot?.permission?.yolo ? "yolo" : "normal"),
    );
    const isEscalation = isPermissionModeEscalation(currentMode, mode);
    const isWorking = Boolean(
      snapshot?.activity?.state === "working"
        || snapshot?.activity?.working
        || snapshot?.status === "working"
        || snapshot?.state === "working"
        || snapshot?.isWorking,
    );

    this.composerPermissionsMenuOpen = false;
    this.composerPermissionStatusNote = null;

    if (isEscalation && isWorking) {
      this.composerPendingPermissionMode = mode;
      this.composerPermissionStatusNote = `Cambiará a ${getPermissionModeMeta(mode).label} al terminar el turno.`;
      if (!fromRender) cx.notify();
    } else {
      // Optimistically update the icon immediately so the user sees instant visual feedback.
      if (sid) {
        SHARED_FEED_CACHE.optimisticPermission.set(sid, { mode, at: Date.now() });
      }
      this.composerPendingPermissionMode = null;
      if (!fromRender) cx.notify();
    }

    const host = this.getHostTransport(ctx?.machine ?? snapshot?._machine ?? null);
    cx.spawn(async (innerCx) => {
      try {
        let appliedLive = false;
        let persistedByAdapter = false;
        let busyEscalation = isEscalation && isWorking;

        // 1. Primary path (<50ms): native `thiscloud.set-permission-mode/v1` handled directly
        //    inside Pi by `thiscloud-herdr-tui-sync.js` via Gentle Shell's `gentle:yolo:host-ui`
        //    YoloUiAdapter (`adapter.setMode(mode)` + `adapter.saveDefault(mode)`).
        if (!busyEscalation && snapshot) {
          const directRes = await dispatchThiscloudSetPermissionMode(snapshot, mode, host.writeTextFileCompat, { persist: true });
          if (directRes.ok && directRes.outboxPath) {
            const receipt = await waitForActionResult(directRes.outboxPath, host.readText, {
              timeoutMs: 1200,
              intervalMs: 50,
              cx: innerCx,
            });
            if (receipt?.ok) {
              appliedLive = true;
              persistedByAdapter = Boolean(receipt.result?.persisted);
            }
          }
        }

        // 2. Fallback for sessions that haven't reloaded the extension yet:
        //    - Downgrades: Gentle Shell desktop-action `set_permission_mode`.
        //    - Escalations while idle: `hc send --force <terminal> "/gentle:mode <mode>"`.
        if (!appliedLive && !busyEscalation) {
          if (isEscalation && terminal) {
            let r = await hc(["send", "--force", terminal, `/gentle:mode ${mode}`]).catch(() => null);
            if (!r || r.code !== 0) {
              r = await hc(["send", terminal, `/gentle:mode ${mode}`]).catch(() => null);
            }
            if (r && r.code === 0) {
              appliedLive = true;
            }
          } else if (snapshot) {
            const res = await dispatchSetPermissionMode(snapshot, mode, host.writeTextFileCompat);
            if (res.ok && res.outboxPath) {
              const receipt = await waitForActionResult(res.outboxPath, host.readText, {
                timeoutMs: 2000,
                intervalMs: 80,
                cx: innerCx,
              });
              if (receipt?.ok) {
                appliedLive = true;
              } else if (receipt?.error?.code === "escalation_while_busy") {
                busyEscalation = true;
                this.composerPermissionStatusNote = `Cambiará a ${getPermissionModeMeta(mode).label} al terminar el turno.`;
              }
            }
          }
        }

        // 3. Persist default mode if adapter didn't already persist it (`<configHome>/gentle-ai/permission-mode.json`, 0600).
        if (!persistedByAdapter && (!host.isRemote || snapshot?.identity?.agentDir)) {
          const policyPath = resolvePermissionPolicyPath(agentDir);
          if (policyPath) {
            const existing = await host.readText(policyPath).catch(() => null);
            let canWrite = existing === null;
            if (existing !== null) {
              try {
                const parsed = JSON.parse(existing);
                if (parsed && parsed.schema === "gentle-pi.permission-mode/v1" && typeof parsed.mode === "string") {
                  canWrite = true;
                }
              } catch {
                canWrite = false;
              }
            }
            if (canWrite) {
              const body = serializePermissionModePolicy(mode);
              await host.writeTextFileCompat(policyPath, body, existing).catch(() => {});
              if (!host.isRemote && !this.getPlatformEnv().isWindows) {
                await exec("chmod", ["600", policyPath], { timeout: 2000 }).catch(() => {});
              }
            }
          }
        }

        if (!appliedLive && !busyEscalation && sid) {
          SHARED_FEED_CACHE.optimisticPermission.delete(sid);
        }
        if (!busyEscalation) {
          this.composerPendingPermissionMode = null;
          this.composerPermissionStatusNote = null;
        }
        this.scheduleRefresh(innerCx, true);
        innerCx.timer.after(450, (tCx) => this.scheduleRefresh(tCx, true));
      } finally {
        this.focusComposerInputAtEnd(innerCx);
        innerCx.notify();
      }
    });
  }

  handleComposerAttachPickKind(kind, cx, options = {}) {
    const fromRender = Boolean(options?.fromRender);
    this.composerAttachMenuOpen = false;
    if (!fromRender) cx.notify();
    const plan = buildFilteredFilePickerPlan(kind);

    const platEnv = this.getPlatformEnv();
    cx.spawn(async (innerCx) => {
      try {
        let picked = null;
        // On Linux prefer native filtered picker (`zenity` -> `kdialog`); on Windows/macOS use Herdr's native OS picker directly.
        let res = null;
        if (!platEnv.isWindows && !platEnv.isMac) {
          const pickerCmd = buildLinuxFilteredFilePickerCommand(plan);
          res = await exec(pickerCmd.command, pickerCmd.args, { timeout: 180_000 }).catch(() => null);
        }

        if (res && res.code === 0 && typeof res.stdout === "string") {
          picked = res.stdout
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean);
        } else if (!res || res.code === 127) {
          // Fallback to Herdr built-in picker if neither zenity nor kdialog is installed,
          // then filter by the category's supported extensions.
          const fallback = await pickFiles({ prompt: plan.title, multiple: true }).catch(() => null);
          if (Array.isArray(fallback)) {
            picked = fallback.filter((p) => isSupportedAttachmentForKind(p, kind));
          }
        }

        if (Array.isArray(picked) && picked.length > 0) {
          this.stageComposerAttachmentPaths(picked, innerCx);
        }
      } catch {
        // Ignore picker cancellation / errors.
      } finally {
        this.focusComposerInputAtEnd(innerCx);
        innerCx.notify();
      }
    });
  }

  ensureComposerTranscribePolling(snapshot, cx) {
    if (checking()) return;
    const sessionId = snapshot?.identity?.sessionId ?? null;
    const agentDir = snapshot?.identity?.agentDir ?? `${home()}/.gentle-shell/agent`;
    const key = sessionId ? `${agentDir}|${sessionId}` : null;
    if (key !== this.transcribeSessionKey) {
      this.transcribeSessionKey = key;
      this.transcribeJobs = [];
      this.refreshComposerTranscribeJobs(agentDir, sessionId, cx, snapshot?._machine ?? null);
    } else if (sessionId && !snapshot?._machine && SHARED_FEED_CACHE.transcribeBySession?.has(sessionId)) {
      const sharedJobs = SHARED_FEED_CACHE.transcribeBySession.get(sessionId) ?? [];
      if (sharedJobs !== this._lastSharedTranscribeJobs) {
        this._lastSharedTranscribeJobs = sharedJobs;
        this.transcribeJobs = sharedJobs;
      }
    }
    const wantsTimer = shouldRunTranscribeTimer({
      jobs: this.transcribeJobs,
      windowActive: window()?.active !== false,
    });
    if (!wantsTimer) {
      if (this.transcribePollTimer) {
        this.transcribePollTimer = this.cancelTimer(this.transcribePollTimer);
        this.transcribeFastMode = false;
      }
      return;
    }
    if (!this.transcribePollTimer || !this.transcribeFastMode) {
      this.transcribePollTimer = this.cancelTimer(this.transcribePollTimer);
      this.transcribeFastMode = true;
      this.transcribePollTimer = this.trackTimer(cx.timer.every(600, (pollCx) => {
        if (this._closed || window()?.active === false) {
          this.transcribePollTimer = this.cancelTimer(this.transcribePollTimer);
          this.transcribeFastMode = false;
          return;
        }
        const curCtx = readFocusedContext();
        const curSnap = this.resolveComposerSnapshot(curCtx, pollCx);
        const curMachine = curCtx?.machine ?? curSnap?._machine ?? null;
        const curSid = curSnap?.identity?.sessionId ?? null;
        const curAgentDir = curSnap?.identity?.agentDir ?? (curMachine ? "" : `${home()}/.gentle-shell/agent`);
        this.refreshComposerTranscribeJobs(curAgentDir, curSid, pollCx, curMachine);
      }));
    }
  }

  refreshComposerTranscribeJobs(agentDir, sessionId, cx, machine = null) {
    if (!sessionId) return;
    if (machine) {
      const remoteJobs = this.getFeedBucketForMachine(machine).transcribeBySession?.get(sessionId) ?? [];
      const prevSig = JSON.stringify(this.transcribeJobs.map((j) => [j.jobId, j.status, j.percent, j.etaSec, j.updatedAt]));
      const nextSig = JSON.stringify(remoteJobs.map((j) => [j.jobId, j.status, j.percent, j.etaSec, j.updatedAt]));
      if (prevSig !== nextSig) {
        this.transcribeJobs = remoteJobs;
        cx.notify();
      }
      return;
    }
    if (!agentDir) return;
    const safeSlug = String(sessionId).trim().replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    if (!safeSlug) return;
    const jobsDir = `${agentDir.replace(/\/+$/, "")}/desktop/thiscloud-transcribe/${safeSlug}`;
    cx.spawn(async (innerCx) => {
      let names;
      try {
        names = await readdir(jobsDir);
      } catch {
        if (this.transcribeJobs.length > 0) {
          this.transcribeJobs = [];
          innerCx.notify();
        }
        return;
      }
      const jsonNames = names.filter((n) => n.endsWith(".json")).sort();
      const loaded = [];
      for (const name of jsonNames) {
        const raw = await readTextFile(`${jobsDir}/${name}`).catch(() => null);
        const parsed = parseTranscribeJobState(raw);
        if (parsed) loaded.push(parsed);
      }
      const prevSig = JSON.stringify(this.transcribeJobs.map((j) => [j.jobId, j.status, j.percent, j.etaSec, j.updatedAt]));
      const nextSig = JSON.stringify(loaded.map((j) => [j.jobId, j.status, j.percent, j.etaSec, j.updatedAt]));
      if (prevSig !== nextSig) {
        this.transcribeJobs = loaded;
        innerCx.notify();
      }
    });
  }

  handleDismissTranscribeJob(jobId, cx) {
    if (!jobId) return;
    this.dismissedTranscribeIds.add(jobId);
    cx.notify();
  }

  handleCopyTranscribeOutput(outputPath, cx) {
    if (!outputPath) return;
    cx.write_to_clipboard(String(outputPath));
    cx.notify();
  }

  handleTranscribeAttachment(item, cx) {
    if (!item?.sourcePath) return;
    const ctx = readFocusedContext();
    const snapshot = this.resolveComposerSnapshot(ctx, cx);
    const agentDir = snapshot?.identity?.agentDir ?? `${home()}/.gentle-shell/agent`;
    const sessionId = snapshot?.identity?.sessionId ?? "global";
    const runnerPath = `${appHome().replace(/\/+$/, "")}/mods/thiscloud-gentle-panel/transcribe/runner.mjs`;
    const replacementsFile = resolveVoiceReplacementsPath(appHome());
    cx.spawn(async (innerCx) => {
      const runnerArgs = [
        runnerPath,
        "--start",
        "--agent-dir",
        agentDir,
        "--session-id",
        sessionId,
        "--input",
        item.sourcePath,
        "--label",
        item.label || item.name || "Media",
      ];
      if (replacementsFile) {
        runnerArgs.push("--replacements", replacementsFile);
      }
      await exec(
        "node",
        runnerArgs,
        { timeout: 10_000 },
      ).catch(() => null);
      this.refreshComposerTranscribeJobs(agentDir, sessionId, innerCx);
    });
  }

  handleComposerPasteAction(cx) {
    if (!this.composerInput) return;
    const clipText = typeof cx?.read_from_clipboard === "function" ? cx.read_from_clipboard() : undefined;
    if (typeof clipText === "string" && clipText.length > 0) {
      const liveText = this.composerInput.value?.() ?? this.composerText ?? "";
      const liveRange = this.composerInput.selected_range?.() ?? this.composerLastRange ?? {
        start: liveText.length,
        end: liveText.length,
      };
      const { nextText, nextCursor } = applyComposerPasteText(liveText, liveRange, clipText);
      this.composerPendingUpRecall = null;
      this.composerPreservedRemoval = null;
      this.composerHistoryCaretUntouched = false;
      this.composerProgrammaticSet = true;
      try {
        this.composerText = nextText;
        this.composerInput.set_value(nextText);
        this.composerInput.set_selected_range?.({ start: nextCursor, end: nextCursor });
        this.composerLastRange = { start: nextCursor, end: nextCursor };
      } finally {
        this.composerProgrammaticSet = false;
      }
      if (nextCursor === nextText.length) {
        this.moveComposerCursorToEnd(cx, nextText);
      }
      const snap = this.resolveComposerSnapshot(readFocusedContext(), cx);
      leavePromptHistory(this.getComposerPromptHistory(snap));
      this.updateComposerAutocomplete(nextText, cx);
      cx.notify();
      return;
    }
    this.handleComposerPasteImage(cx);
  }

  handleComposerPasteImage(cx) {
    const destDir = `${appHome().replace(/[\\/]+$/, "")}/${COMPOSER_ATTACHMENTS_REL_DIR}`;
    const uid = makeAttachmentUid();
    const clipCmd = buildClipboardImageCommand(destDir, uid, this.getPlatformEnv());

    cx.spawn(async (innerCx) => {
      const res = await exec(clipCmd.command, clipCmd.args, { timeout: 8000 }).catch(() => null);
      const line = typeof res?.stdout === "string" ? res.stdout.trim().split(/\r?\n/)[0] : "";
      if (!res || res.code !== 0 || !line) return;
      const [mimeType, stagedAbsPath, stagedFile] = line.split("|");
      if (!stagedAbsPath || !stagedFile) return;
      const ext = stagedFile.includes(".") ? stagedFile.slice(stagedFile.lastIndexOf(".")) : ".png";
      this.composerAttachments = appendComposerAttachments(this.composerAttachments, [
        {
          uid,
          kind: "image",
          name: `portapapeles${ext}`,
          sourcePath: stagedAbsPath,
          stagedAbsPath,
          previewRelPath: `${COMPOSER_ATTACHMENTS_REL_DIR}/${stagedFile}`,
          mimeType,
          fromClipboard: true,
        },
      ]);
      this.focusComposerInputAtEnd(innerCx);
      innerCx.notify();
    });
  }

  moveComposerCursorToEnd(cx = null, expectedText = null) {
    if (!this.composerInput) return;
    const targetText = typeof expectedText === "string"
      ? expectedText
      : (this.composerInput.value?.() ?? this.composerText ?? "");
    const end = targetText.length;
    const applyEnd = (nudge = false) => {
      if (!this.composerInput) return false;
      const live = this.composerInput.value?.() ?? "";
      if (live !== targetText) return false;
      try {
        if (nudge && end > 0) {
          this.composerInput.set_selected_range?.({ start: end - 1, end: end - 1 });
        }
        this.composerInput.set_selected_range?.({ start: end, end });
      } catch {
        // Ignore unavailable textarea range.
      }
      this.composerLastRange = { start: end, end };
      return true;
    };
    applyEnd(false);
    if (cx?.timer?.after) {
      this.composerScrollTimer?.cancel?.();
      this.composerScrollTimer = cx.timer.after(24, (dCx) => {
        this.composerScrollTimer = null;
        if (applyEnd(true)) {
          dCx?.notify?.();
        }
      });
    }
  }

  focusComposerInputAtEnd(cx = null) {
    if (!this.composerInput) return;
    this.composerInput.focus?.();
    this.moveComposerCursorToEnd(cx);
  }

  handleComposerRemoveAttachment(uid, cx) {
    const preservedText = this.composerInput?.value?.() || this.composerText || "";
    this.composerPreservedRemoval = preservedText
      ? { text: preservedText, at: Date.now() }
      : null;
    this.composerAttachments = removeComposerAttachment(this.composerAttachments, uid);
    if (preservedText) {
      this.composerText = preservedText;
      if (this.composerInput && (this.composerInput.value?.() ?? "") !== preservedText) {
        this.composerInput.set_value(preservedText);
      }
    }
    this.focusComposerInputAtEnd(cx);
    if (preservedText) {
      cx?.timer?.after?.(30, (tCx) => {
        if (
          this.composerInput
          && this.composerPreservedRemoval?.text === preservedText
          && (this.composerInput.value?.() ?? "") === ""
        ) {
          this.composerText = preservedText;
          this.composerInput.set_value(preservedText);
          this.moveComposerCursorToEnd();
          tCx.notify();
        }
      });
    }
    cx.notify();
  }

  closeComposerAutocomplete() {
    this.composerAc = { open: false, trigger: null, items: [], selectedIndex: 0 };
  }

  updateComposerAutocomplete(text, cx) {
    const trigger = detectAutocompleteTrigger(text);
    if (!trigger) {
      if (this.composerAc?.open) {
        this.closeComposerAutocomplete();
        cx?.notify?.();
      }
      return;
    }
    const ctx = readFocusedContext();
    const snapshot = this.resolveComposerSnapshot(ctx, cx);
    const root = snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? ctx.cwd ?? null;
    const filesKey = `${ctx.machine ?? "local"}|${root ?? ""}`;
    if (trigger.mode === "file" && root) {
      this.ensureComposerFilesIndex(root, cx, ctx.machine ?? null);
    }
    const items = buildAutocompleteSuggestions(trigger, {
      commands: extractSnapshotCommands(snapshot),
      files: this.composerFilesKey === filesKey ? this.composerFilesList : [],
      shellHistory: this.composerShellHistory,
      limit: trigger.mode === "command" ? 400 : 8,
    });
    if (!items.length) {
      if (this.composerAc?.open) {
        this.closeComposerAutocomplete();
        cx?.notify?.();
      }
      return;
    }

    const prevSelected = this.composerAc?.selectedIndex ?? 0;
    const selectedIndex = Math.max(0, Math.min(items.length - 1, prevSelected));
    this.composerAc = { open: true, trigger, items, selectedIndex };
    cx?.notify?.();
  }

  acceptComposerAutocomplete(item, cx, { forceInsert = false } = {}) {
    if (!item || !this.composerInput || !this.composerAc?.trigger) return;
    if (!forceInsert && item.kind === "command" && item.instantExecute) {
      this.closeComposerAutocomplete();
      this.composerInput.set_value(item.label);
      this.composerText = item.label;
      this.handleComposerSubmit(cx);
      return;
    }
    const nextText = applyAutocompleteSuggestion(this.composerInput.value(), this.composerAc.trigger, item);
    this.closeComposerAutocomplete();
    this.composerProgrammaticSet = true;
    try {
      this.composerText = nextText;
      this.composerInput.set_value(nextText);
    } finally {
      this.composerProgrammaticSet = false;
    }
    this.focusComposerInputAtEnd(cx);
    cx?.notify?.();
  }

  handleComposerTabKey(cx) {
    const ac = this.composerAc;
    if (ac?.open && Array.isArray(ac.items) && ac.items.length > 0) {
      this.handleComposerAutocompleteKey("tab", cx);
    }
  }

  handleComposerEscapeKey(cx) {
    if (this.composerPermissionsMenuOpen) {
      this.handleComposerClosePermissionsMenu(cx);
      return;
    }
    if (this.composerAttachMenuOpen) {
      this.handleComposerCloseAttachMenu(cx);
      return;
    }
    const voiceActive = Boolean(this.voice && this.voice.state && this.voice.state !== "idle" && this.voice.state !== "error");
    if (voiceActive) {
      this.handleComposerVoiceCancel(cx);
      return;
    }
    if (this.composerAc?.open) {
      this.handleComposerAutocompleteKey("escape", cx);
    }
  }

  handleComposerAutocompleteKey(key, cx) {
    const ac = this.composerAc;
    if (!ac?.open || !ac.items.length) return;
    if (key === "escape") {
      this.closeComposerAutocomplete();
      cx.notify();
      return;
    }
    if (key === "down" || key === "up") {
      const len = ac.items.length;
      ac.selectedIndex = (ac.selectedIndex + (key === "down" ? 1 : len - 1)) % len;
      this.composerAcScroll?.scroll_to_item?.(ac.selectedIndex);
      cx.notify();
      return;
    }
    const picked = ac.items[ac.selectedIndex] ?? ac.items[0];
    if (!picked) return;
    if (key === "tab") {
      this.acceptComposerAutocomplete(picked, cx, { forceInsert: true });
      return;
    }
    if (key === "enter") {
      const raw = this.composerInput?.value?.() ?? this.composerText ?? "";
      if (ac.trigger?.mode === "command" && shouldSubmitSlashOnEnter(raw, picked)) {
        this.closeComposerAutocomplete();
        this.composerInput?.set_value?.(picked.label);
        this.composerText = picked.label;
        this.handleComposerSubmit(cx);
        return;
      }
      if (ac.trigger?.mode === "shell" && raw.trim() === picked.label) {
        this.closeComposerAutocomplete();
        this.handleComposerSubmit(cx);
        return;
      }
      this.acceptComposerAutocomplete(picked, cx, { forceInsert: true });
    }
  }

  stopVoiceStatePolling() {
    if (this.voice?.pollTimer) {
      this.voice.pollTimer = this.cancelTimer(this.voice.pollTimer);
    }
    if (this.voice) {
      this.voice.pollInFlight = false;
      this.voice.lastStateRaw = null;
    }
  }

  setVoiceWaveformStyle(nextStyle, cx = null) {
    this.voiceWaveformStyle = saveVoiceWaveformStyle(nextStyle);
    cx?.notify?.();
    return this.voiceWaveformStyle;
  }

  applyComposerVoiceStreamText(baseText, spokenText, cx = null) {
    if (!this.composerInput) return;
    const nextValue = mergeVoiceTranscript(baseText ?? "", spokenText ?? "");
    if (nextValue === (this.composerInput.value?.() ?? this.composerText ?? "")) return;
    this.composerProgrammaticSet = true;
    try {
      this.composerText = nextValue;
      this.composerInput.set_value(nextValue);
    } finally {
      this.composerProgrammaticSet = false;
    }
    this.moveComposerCursorToEnd(cx, nextValue);
  }

  handleComposerVoiceCancel(cx) {
    const v = this.voice;
    if (!v || v.state === "idle") return;
    const cancelFile = v.cancelFile;
    const baseText = typeof v.baseText === "string" ? v.baseText : null;
    this.stopVoiceStatePolling();
    v.state = "idle";
    v.stopping = false;
    v.preview = "";
    v.level = 0;
    v.bands = [0, 0, 0, 0, 0, 0, 0, 0];
    v.agcPeak = 0.045;
    v.phase = 0;
    v.lastStreamedText = "";
    v.baseText = "";
    if (baseText !== null && this.composerInput) {
      this.composerProgrammaticSet = true;
      try {
        this.composerText = baseText;
        this.composerInput.set_value(baseText);
      } finally {
        this.composerProgrammaticSet = false;
      }
    }
    this.syncComposerLayoutRows(shared(COMPOSER_LAYOUT_SHARED_KEY) ?? this.composerLayout, false);
    this.focusComposerInputAtEnd(cx);
    cx.notify();
    if (cancelFile) {
      cx.spawn(async () => {
        await writeTextFile(cancelFile, "cancel\n", null).catch(() => {});
      });
    }
  }

  handleComposerVoiceToggle(cx) {
    const v = this.voice;
    if (!v) return;
    const now = Date.now();
    if (shouldIgnoreDuplicateVoiceToggle({ lastToggleAt: v.lastToggleAt ?? 0, now })) {
      return;
    }
    v.lastToggleAt = now;
    // Second press while active -> stop recording and transcribe (guard duplicate clicks while stopping).
    if (v.state !== "idle" && v.state !== "error") {
      this.focusComposerInputAtEnd(cx);
      if (v.stopping) return;
      v.stopping = true;
      v.preview = "Transcribiendo…";
      cx.notify();
      const stopFile = v.stopFile;
      if (stopFile) {
        cx.spawn(async () => {
          await writeTextFile(stopFile, "stop\n", null).catch(() => {});
        });
      }
      return;
    }

    const ctx = readFocusedContext();
    const snapshot = this.resolveComposerSnapshot(ctx, cx);
    const agentDir = snapshot?.identity?.agentDir ?? `${home()}/.gentle-shell/agent`;
    const desktopDir = `${agentDir.replace(/\/+$/, "")}/desktop`;
    const takeId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const stateFile = `${desktopDir}/herdr-voice-state.json`;
    const stopFile = `${desktopDir}/herdr-voice-stop-${takeId}`;
    const cancelFile = `${desktopDir}/herdr-voice-cancel-${takeId}`;
    const resultFile = `${desktopDir}/herdr-voice-result-${takeId}.json`;
    const bridgeScript = `${appHome()}/mods/thiscloud-gentle-panel/herdr-voice-bridge.mjs`;

    const baseTextSnapshot = this.composerInput?.value?.() ?? this.composerText ?? "";
    v.state = "starting";
    v.stopping = false;
    v.justCompletedAt = 0;
    v.level = 0;
    v.bands = [0, 0, 0, 0, 0, 0, 0, 0];
    v.agcPeak = 0.045;
    v.phase = 0;
    v.baseText = baseTextSnapshot;
    v.lastStreamedText = "";
    v.preview = "Preparando micrófono…";
    v.error = null;
    v.errorTimer?.cancel?.();
    v.errorTimer = null;
    v.takeId = takeId;
    v.stateFile = stateFile;
    v.stopFile = stopFile;
    v.cancelFile = cancelFile;
    v.resultFile = resultFile;
    this.syncComposerLayoutRows(shared(COMPOSER_LAYOUT_SHARED_KEY) ?? this.composerLayout, true);
    this.focusComposerInputAtEnd(cx);
    cx.notify();

    this.stopVoiceStatePolling();
    v.pollInFlight = false;
    v.lastStateRaw = null;
    v.pollTimer = this.trackTimer(cx.timer.every(VOICE_STATE_POLL_INTERVAL_MS, (pollCx) => {
      if (this._closed || v.takeId !== takeId || v.state === "idle" || v.state === "error") {
        this.stopVoiceStatePolling();
        return;
      }
      if (window()?.visible === false) return;
      v.phase = (v.phase + 0.55) % 1000;
      if (v.pollInFlight) return;
      v.pollInFlight = true;
      pollCx.spawn(async (innerCx) => {
        try {
          const raw = await readTextFile(stateFile).catch(() => null);
          if (this._closed || !raw || v.takeId !== takeId) return;
          if (raw === v.lastStateRaw) return;
          v.lastStateRaw = raw;
          try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
              if (typeof parsed.state === "string" && parsed.state !== "idle") v.state = parsed.state;
              if (typeof parsed.level === "number") v.level = parsed.level;
              const rawBands = Array.isArray(parsed.bands)
                ? parsed.bands
                : normalizeAudioBands(null, typeof parsed.level === "number" ? parsed.level : 0);
              v.agcPeak = updateVoiceAgcPeak(v.agcPeak, rawBands);
              v.bands = smoothAudioBands(v.bands, rawBands, { agcPeak: v.agcPeak });
              if (typeof parsed.preview === "string" && parsed.preview) v.preview = parsed.preview;
              const spoken = typeof parsed.spokenText === "string" ? parsed.spokenText.trim() : "";
              if (spoken && spoken !== v.lastStreamedText) {
                v.lastStreamedText = spoken;
                this.applyComposerVoiceStreamText(v.baseText, spoken, innerCx);
              }
              innerCx.notify();
            }
          } catch {
            // Ignore partial reads.
          }
        } finally {
          v.pollInFlight = false;
        }
      });
    }));

    const showVoiceError = (msg, errCx) => {
      v.error = msg;
      v.errorTimer?.cancel?.();
      v.errorTimer = errCx.timer.after(6500, (tCx) => {
        if (this.voice && this.voice.error === msg) {
          this.voice.error = null;
          this.voice.errorTimer = null;
          tCx.notify();
        }
      });
    };

    cx.spawn(async (innerCx) => {
      try {
        const replacementsFile = resolveVoiceReplacementsPath(appHome());
        const settingsFile = resolveVoiceSettingsPath(appHome());
        const bridgeArgs = [
          "--state",
          stateFile,
          "--stop",
          stopFile,
          "--cancel",
          cancelFile,
          "--result",
          resultFile,
          "--agent-dir",
          agentDir,
        ];
        if (replacementsFile) {
          bridgeArgs.push("--replacements", replacementsFile);
        }
        if (settingsFile) {
          bridgeArgs.push("--settings", settingsFile);
        }
        const launch = buildIsolatedVoiceLaunch(
          bridgeScript,
          bridgeArgs,
          { takeId },
        );
        const res = await exec(launch.command, launch.args, { timeout: VOICE_EXEC_TIMEOUT_MS });
        const resultRaw = await readTextFile(resultFile).catch(() => null);
        const rmResult = buildNodeRemoveCommand(resultFile);
        await exec(rmResult.command, rmResult.args, { timeout: 2000 }).catch(() => {});
        const parsed = parseVoiceBridgeResult(res?.stdout, resultRaw);
        if (parsed.ok && parsed.text && this.composerInput) {
          const nextValue = mergeVoiceTranscript(baseTextSnapshot, parsed.text);
          this.composerProgrammaticSet = true;
          try {
            this.composerText = nextValue;
            this.composerInput.set_value(nextValue);
          } finally {
            this.composerProgrammaticSet = false;
          }
          v.error = null;
          v.justCompletedAt = Date.now();
          this.focusComposerInputAtEnd(innerCx);
          innerCx.notify();
        } else if (parsed.error) {
          console.error("[thiscloud-gentle-panel] voice bridge reported error:", {
            code: res?.code ?? null,
            error: parsed.error,
            stderr: typeof res?.stderr === "string" ? res.stderr.slice(0, 600) : "",
          });
          showVoiceError(parsed.error, innerCx);
        } else if (res && res.code !== 0) {
          const detail = formatVoiceBridgeStderrError(res?.stderr, res.code);
          console.error("[thiscloud-gentle-panel] voice bridge failed:", {
            code: res.code,
            detail,
            stderr: typeof res?.stderr === "string" ? res.stderr.slice(0, 600) : "",
          });
          showVoiceError(detail, innerCx);
        }
      } catch (err) {
        const rmResult = buildNodeRemoveCommand(resultFile);
        await exec(rmResult.command, rmResult.args, { timeout: 2000 }).catch(() => {});
        showVoiceError(String(err?.message ?? err ?? "Error de voz"), innerCx);
      } finally {
        if (v.takeId === takeId) {
          this.stopVoiceStatePolling();
          v.state = "idle";
          v.stopping = false;
          v.level = 0;
          v.bands = [0, 0, 0, 0, 0, 0, 0, 0];
          v.phase = 0;
          v.preview = "";
          v.baseText = "";
          v.lastStreamedText = "";
          v.takeId = null;
          v.stopFile = null;
          v.cancelFile = null;
          v.resultFile = null;
          this.syncComposerLayoutRows(shared(COMPOSER_LAYOUT_SHARED_KEY) ?? this.composerLayout, false);
          this.moveComposerCursorToEnd(innerCx);
          innerCx.notify();
        }
      }
    });
  }

  syncComposerCursorRange(options = {}) {
    if (options?.userNavigated) {
      this.composerHistoryCaretUntouched = false;
    }
    if (!this.composerInput?.selected_range) return;
    try {
      const r = this.composerInput.selected_range();
      if (r && typeof r.start === "number" && typeof r.end === "number") {
        this.composerLastRange = { start: r.start, end: r.end };
      }
    } catch {
      // Ignore unavailable range.
    }
  }

  getComposerHistoryKey(snapshot) {
    return snapshot?.identity?.sessionId || snapshot?.identity?.sessionFile || "__default__";
  }

  getComposerPromptHistory(snapshot) {
    if (!this.composerPromptHistoryBySession) {
      this.composerPromptHistoryBySession = new Map();
    }
    const key = this.getComposerHistoryKey(snapshot);
    let hist = this.composerPromptHistoryBySession.get(key);
    if (!hist) {
      hist = createPromptHistory();
      this.composerPromptHistoryBySession.set(key, hist);
    }
    return hist;
  }

  persistComposerPromptHistory(snapshot, hist, cx) {
    const sessionId = snapshot?.identity?.sessionId ?? null;
    const agentDir = snapshot?.identity?.agentDir ?? null;
    if (!sessionId || !agentDir || !hist || !Array.isArray(hist.entries) || hist.entries.length === 0 || !cx || checking()) {
      return;
    }
    const historyPath = buildThiscloudPromptHistoryPath(agentDir, sessionId);
    if (!historyPath) return;
    const host = this.getHostTransport(snapshot?._machine ?? null);
    const localEntries = hist.entries.slice();
    cx.spawn(async () => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const existingRaw = await host.readText(historyPath).catch(() => null);
        const existingPrompts = existingRaw ? parseSessionPromptHistoryPayload(existingRaw) : [];
        const mergedHist = createPromptHistory(localEntries);
        if (existingPrompts.length > 0) {
          mergePromptHistory(mergedHist, existingPrompts);
        }
        const payload = `${serializeSessionPromptHistoryPayload(sessionId, mergedHist.entries)}\n`;
        try {
          await host.writeTextFileCompat(historyPath, payload, existingRaw);
          return;
        } catch {
          // Retry once on CAS conflict (e.g. concurrent TUI sync write).
        }
      }
    });
  }

  applyComposerHistoryText(text, hist, cx) {
    if (!this.composerInput || typeof text !== "string") return;
    if (this.composerAc?.open) this.closeComposerAutocomplete();
    this.composerProgrammaticSet = true;
    try {
      this.composerText = text;
      this.composerInput.set_value(text);
    } finally {
      this.composerProgrammaticSet = false;
    }
    const end = text.length;
    const browsingAfter = isBrowsingPromptHistory(hist);
    this.moveComposerCursorToEnd(cx, text);
    this.composerHistoryCaretUntouched = browsingAfter;
    cx?.timer?.after?.(30, () => {
      if (this.composerInput && (this.composerInput.value?.() ?? "") === text && browsingAfter) {
        this.composerHistoryCaretUntouched = true;
      }
    });
    cx?.notify?.();
  }

  ensureComposerHistorySeeded(snapshot, cx, { force = false, recallOnLoad = false } = {}) {
    const sessionFile = snapshot?.identity?.sessionFile ?? null;
    const sessionId = snapshot?.identity?.sessionId ?? null;
    const agentDir = snapshot?.identity?.agentDir ?? null;
    if ((!sessionFile && !sessionId) || !cx || checking()) return;
    const key = this.getComposerHistoryKey(snapshot);
    const seedKey = `${key}::${sessionFile ?? ""}`;
    const now = Date.now();
    const lastSyncAt = this.composerHistoryLastSyncAt?.get(seedKey) ?? 0;
    if (!shouldSeedComposerHistory({ lastSyncAt, now, force })) return;
    if (this.composerHistorySeedingKeys?.has(seedKey)) return;
    const hist = this.getComposerPromptHistory(snapshot);
    this.composerHistorySeedingKeys?.add(seedKey);
    const historyPath = agentDir && sessionId
      ? buildThiscloudPromptHistoryPath(agentDir, sessionId)
      : null;
    const host = this.getHostTransport(snapshot?._machine ?? null);
    cx.spawn(async (innerCx) => {
      try {
        let prompts = [];
        if (historyPath) {
          const histRaw = await host.readText(historyPath).catch(() => null);
          if (histRaw) {
            prompts = parseSessionPromptHistoryPayload(histRaw);
          }
        }
        if (prompts.length === 0 && sessionFile) {
          let raw = await host.readText(sessionFile).catch(() => null);
          if (!raw) {
            // Herdr caps readTextFile at 1 MiB while active Pi .jsonl sessions routinely
            // grow to tens of megabytes; read the last 768 KiB tail safely.
            const tailCmd = buildNodeTailBytesCommand(sessionFile, 786432);
            const tailRes = await host.execCmd(tailCmd.command, tailCmd.args, { timeout: 2500 }).catch(() => null);
            if (tailRes && tailRes.code === 0 && typeof tailRes.stdout === "string" && tailRes.stdout.length > 0) {
              raw = tailRes.stdout;
            }
          }
          if (raw) {
            prompts = extractUserPromptsFromSessionJsonl(raw);
          }
        }
        this.composerHistoryLastSyncAt?.set(seedKey, Date.now());
        if (prompts.length > 0) {
          mergePromptHistory(hist, prompts);
          this.composerHistorySeededFiles?.add(seedKey);
          const pending = this.composerPendingUpRecall;
          if (
            recallOnLoad
            && pending
            && pending.key === key
            && Date.now() - pending.at < 2000
            && (this.composerInput?.value?.() ?? this.composerText ?? "") === pending.value
          ) {
            this.composerPendingUpRecall = null;
            const recalled = recallOlderPrompt(hist, pending.value);
            if (recalled.handled && typeof recalled.text === "string") {
              this.applyComposerHistoryText(recalled.text, hist, innerCx);
            }
          }
        }
      } finally {
        this.composerHistorySeedingKeys?.delete(seedKey);
      }
    });
  }

  handleComposerVerticalKey(direction, cx) {
    if (!this.composerInput) return;
    const ctx = readFocusedContext();
    const snapshot = this.resolveComposerSnapshot(ctx, cx);
    const hist = this.getComposerPromptHistory(snapshot);
    const acOpen = Boolean(this.composerAc?.open && Array.isArray(this.composerAc.items) && this.composerAc.items.length > 0);
    const acMode = this.composerAc?.trigger?.mode ?? null;
    const acOwnsArrows = acMode === "file" || !isBrowsingPromptHistory(hist);
    if (acOpen && acOwnsArrows) {
      this.handleComposerAutocompleteKey(direction, cx);
      return;
    }
    if (this.handleComposerHistoryKey(direction, {}, cx, { interceptedBeforeInput: true })) {
      return;
    }
    const value = this.composerInput.value() ?? this.composerText ?? "";
    let currRange = this.composerLastRange;
    try {
      const r = this.composerInput.selected_range?.();
      if (r && typeof r.start === "number" && typeof r.end === "number") {
        currRange = { start: r.start, end: r.end };
      }
    } catch {
      // Fall back to last known range.
    }
    const moved = moveCaretByLine(value, currRange, direction);
    if (moved.moved) {
      this.composerHistoryCaretUntouched = false;
      this.composerInput.set_selected_range?.(moved.range);
      this.composerLastRange = moved.range;
      cx.notify();
    }
  }

  handleComposerHistoryKey(direction, modifiers, cx, options = {}) {
    if (!this.composerInput) return false;
    const ctx = readFocusedContext();
    const snapshot = this.resolveComposerSnapshot(ctx, cx);
    const hist = this.getComposerPromptHistory(snapshot);
    const key = this.getComposerHistoryKey(snapshot);
    const browsing = isBrowsingPromptHistory(hist);
    const value = this.composerInput.value() ?? this.composerText ?? "";
    let currRange = this.composerLastRange;
    try {
      const r = this.composerInput.selected_range?.();
      if (r && typeof r.start === "number" && typeof r.end === "number") {
        currRange = { start: r.start, end: r.end };
      }
    } catch {
      // Fall back to last known range.
    }
    const allowed = shouldTriggerHistoryNavigation({
      direction,
      value,
      prevRange: this.composerLastRange,
      currRange,
      browsing,
      caretUntouchedInHistory: Boolean(this.composerHistoryCaretUntouched),
      interceptedBeforeInput: Boolean(options?.interceptedBeforeInput),
      acOpen: Boolean(this.composerAc?.open),
      acMode: this.composerAc?.trigger?.mode ?? null,
      hasAttachments: Array.isArray(this.composerAttachments) && this.composerAttachments.length > 0,
      modifiers,
    });
    if (!allowed) {
      this.composerLastRange = currRange;
      return false;
    }
    if (direction === "up" && hist.entries.length === 0) {
      this.composerPendingUpRecall = { key, value, at: Date.now() };
      this.ensureComposerHistorySeeded(snapshot, cx, { force: true, recallOnLoad: true });
      this.composerLastRange = currRange;
      return false;
    }
    this.ensureComposerHistorySeeded(snapshot, cx);
    const res = direction === "up"
      ? recallOlderPrompt(hist, value)
      : recallNewerPrompt(hist);
    if (!res.handled) {
      this.composerLastRange = currRange;
      return false;
    }
    if (typeof res.text === "string") {
      this.applyComposerHistoryText(res.text, hist, cx);
    }
    return true;
  }

  resolveComposerTerminal(ctx, snapshot) {
    if (ctx?.terminal) return ctx.terminal;
    const snapPid = snapshot?.identity?.pid;
    const snapCwd = normalizePath(snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? snapshot?.identity?.cwd ?? "");
    for (const [termId, meta] of this.terminalMeta.entries()) {
      if (Number.isInteger(snapPid) && (meta?.foregroundPid === snapPid || meta?.terminalPid === snapPid)) {
        return termId;
      }
    }
    if (snapCwd) {
      for (const [termId, meta] of this.terminalMeta.entries()) {
        if (normalizePath(meta?.cwd ?? "") === snapCwd) return termId;
      }
    }
    return null;
  }

  executeNativeSlashScreen(routeInfo, snapshot, cx) {
    if (!routeInfo || routeInfo.route !== "native_screen") return false;
    switch (routeInfo.screen) {
      case "model_picker":
        this.handleComposerModelClick(snapshot, null);
        return true;
      case "effort":
        this.handleComposerEffortClick(snapshot, null);
        return true;
      case "usage":
        this.handleComposerOpenUsageModal(snapshot, routeInfo.command === "gentle:stats" ? "stats" : "subscription");
        return true;
      case "profiles":
        this.handleComposerOpenProfilesModal(snapshot);
        return true;
      case "providers":
        this.handleComposerOpenProvidersModal(snapshot);
        return true;
      case "permission_mode":
        if (routeInfo.mode) {
          this.handleComposerPickPermissionMode(routeInfo.mode, cx);
        } else {
          this.handleComposerPermissionsClick(snapshot, null);
        }
        return true;
      case "sessions":
      case "changes":
      case "agents":
        saveRailSection(routeInfo.screen);
        setShared(RAIL_STATE_SHARED_KEY, { section: routeInfo.screen, open: true, t: Date.now() });
        run("layout.select", { stack: "panel-body", child: "gentle-shell" });
        run("layout.show", { id: "panel" });
        return true;
      default:
        return false;
    }
  }

  flashComposerDeliveryNotice(text, cx) {
    this.composerDeliveryNotice = text || null;
    this.composerDeliveryNoticeTimer?.cancel?.();
    this.composerDeliveryNoticeTimer = null;
    if (text && cx && !checking()) {
      this.composerDeliveryNoticeTimer = cx.timer.after(2600, (innerCx) => {
        this.composerDeliveryNotice = null;
        this.composerDeliveryNoticeTimer = null;
        innerCx.notify();
      });
    }
    cx?.notify?.();
  }

  handleComposerSubmit(cx, { deliverAs = "steer" } = {}) {
    if (!this.composerMode || !this.composerInput || this.composerSending) return;
    const requestedDeliverAs = deliverAs === "followUp" ? "followUp" : "steer";
    const voiceEnter = shouldConsumeEnterForVoice({
      voiceState: this.voice?.state,
      stopping: Boolean(this.voice?.stopping),
      justCompletedAt: this.voice?.justCompletedAt ?? 0,
      now: Date.now(),
    });
    if (voiceEnter === "stop") {
      this.handleComposerVoiceToggle(cx);
      return;
    }
    if (voiceEnter === "swallow") {
      return;
    }
    if (this.composerAc?.open) this.closeComposerAutocomplete();
    const rawText = this.composerInput.value() || this.composerText || "";
    const prompt = normalizeComposerPrompt(rawText);
    const promptText = prompt ?? "";
    const pendingAttachments = Array.isArray(this.composerAttachments) ? this.composerAttachments.slice() : [];
    if (!prompt && pendingAttachments.length === 0) return;

    if (promptText.startsWith("!")) {
      const cmd = promptText.slice(1).trim();
      if (cmd) {
        this.composerShellHistory = [cmd, ...this.composerShellHistory.filter((c) => c !== cmd)].slice(0, 20);
      }
    }

    const payload = buildPromptWithAttachments(promptText, pendingAttachments);
    const finalPrompt = payload.text || promptText;
    if (!finalPrompt && payload.images.length === 0) return;

    const ctx = readFocusedContext();
    const initialMatch = this.resolveComposerMatch(ctx);
    let snapshot = initialMatch.snapshot ?? this.resolveComposerSnapshot(ctx, cx);
    let matchBy = initialMatch.matchBy;
    if (prompt) {
      const hist = this.getComposerPromptHistory(snapshot);
      recordPrompt(hist, prompt);
      this.persistComposerPromptHistory(snapshot, hist, cx);
    }
    const terminal = this.resolveComposerTerminal(ctx, snapshot);
    const isSlashOrBang = !payload.hasAttachments && Boolean(finalPrompt) && (finalPrompt.startsWith("/") || finalPrompt.startsWith("!"));
    const initialHasPendingQuestion = isBlockingPendingQuestion(snapshot?.pendingQuestion);
    const initialCommandRoute = isSlashOrBang && !initialHasPendingQuestion
      ? classifySlashCommandRoute(finalPrompt, extractSnapshotCommands(snapshot))
      : null;

    this.composerDraftApplySeq = (this.composerDraftApplySeq ?? 0) + 1;
    this.composerDraftPendingWidgetSync = false;
    this.composerInput.set_value("");
    this.composerText = "";
    this.composerLastRange = { start: 0, end: 0 };
    this.composerAttachments = [];
    if (this.activeComposerDraftKey && this.composerDraftsByKey instanceof Map) {
      this.composerDraftsByKey.delete(this.activeComposerDraftKey);
    }
    this.composerAttachMenuOpen = false;
    this.composerPermissionsMenuOpen = false;

    if (initialCommandRoute?.route === "native_screen" && this.executeNativeSlashScreen(initialCommandRoute, snapshot, cx)) {
      cx.notify();
      return;
    }

    this.composerSending = true;
    cx.notify();

    cx.spawn(async (innerCx) => {
      let delivered = false;
      let imageDeliveryError = null;
      try {
        // When two instances share the same repository cwd (or a new terminal just started
        // gentle-shell), refresh terminal PID metadata before dispatching so we bind to the
        // exact focused terminal's session instead of falling back to a sibling instance.
        if (
          shouldRefreshTerminalMetaOnSubmit({
            terminal: ctx.terminal,
            snapshot,
            matchBy,
            snapshots: this.getFeedBucketForMachine(ctx.machine)?.snapshots ?? this.snapshots,
          })
        ) {
          await this.fetchTerminalMeta(ctx.terminal);
          const refreshed = this.resolveComposerMatch(ctx);
          if (refreshed.snapshot) {
            snapshot = refreshed.snapshot;
            matchBy = refreshed.matchBy;
            if (prompt) {
              const refreshedHist = this.getComposerPromptHistory(snapshot);
              recordPrompt(refreshedHist, prompt);
              this.persistComposerPromptHistory(snapshot, refreshedHist, innerCx);
            }
          }
        }
        const host = this.getHostTransport(ctx?.machine ?? snapshot?._machine ?? null);
        const hasPendingQuestion = isBlockingPendingQuestion(snapshot?.pendingQuestion);
        const isWorkingNow = snapshot?.activity?.state === "working";
        const commandRoute = isSlashOrBang && !hasPendingQuestion
          ? classifySlashCommandRoute(finalPrompt, extractSnapshotCommands(snapshot))
          : null;
        const preferDirectInbox =
          payload.hasAttachments
          || requestedDeliverAs === "followUp"
          || (isWorkingNow && (!isSlashOrBang || commandRoute?.route === "prompt_template"));
        if (preferDirectInbox && !hasPendingQuestion && snapshot) {
          let imagesToSend = payload.images;
          let imagesReady = true;
          if (payload.hasImages && host.isRemote) {
            const encCmd = buildLocalImagesToBase64Command(payload.images);
            const encRes = await exec(encCmd.command, encCmd.args, { timeout: 15_000 }).catch(() => null);
            let encParsed = null;
            try {
              encParsed = encRes && encRes.code === 0 ? JSON.parse(String(encRes.stdout || "")) : null;
            } catch {
              encParsed = null;
            }
            if (
              !encParsed?.ok
              || !Array.isArray(encParsed.images)
              || encParsed.images.length !== payload.images.length
            ) {
              imagesReady = false;
              imageDeliveryError = "No se pudieron codificar las imágenes locales para el host remoto";
            } else {
              imagesToSend = encParsed.images;
            }
          }
          if (imagesReady) {
            const multiRes = await dispatchMultimodalPrompt(
              snapshot,
              { text: finalPrompt, images: imagesToSend, deliverAs: requestedDeliverAs },
              host.writeTextFileCompat,
            );
            if (multiRes.ok && multiRes.outboxPath) {
              const receipt = await waitForActionResult(multiRes.outboxPath, host.readText, {
                timeoutMs: host.isRemote ? 3500 : 1200,
                intervalMs: host.isRemote ? 100 : 60,
                cx: innerCx,
              });
              if (receipt.ok) {
                delivered = true;
                if (requestedDeliverAs === "followUp") {
                  this.flashComposerDeliveryNotice("Encolado (follow-up)", innerCx);
                } else if (isWorkingNow) {
                  this.flashComposerDeliveryNotice("Enviado al orquestador", innerCx);
                }
              } else if (payload.hasImages) {
                imageDeliveryError = receipt?.error === "images_unreadable"
                  ? "El agente no pudo leer la imagen adjunta"
                  : (host.isRemote
                    ? "La sesión remota no confirmó la recepción de la imagen"
                    : "La sesión no confirmó la recepción de la imagen");
              }
            } else if (payload.hasImages) {
              imageDeliveryError = host.isRemote
                ? "No se pudo transferir la imagen al host remoto"
                : "No se pudo escribir la imagen en el inbox de la sesión";
            }
          }
        }
        if (
          !delivered
          && !payload.hasImages
          && !hasPendingQuestion
          && snapshot
          && finalPrompt
          && (!isSlashOrBang || commandRoute?.route === "prompt_template")
        ) {
          const res = await dispatchSendPrompt(snapshot, finalPrompt, host.writeTextFileCompat);
          if (res.ok && res.outboxPath) {
            const receipt = await waitForActionResult(res.outboxPath, host.readText, {
              timeoutMs: host.isRemote ? 1500 : 500,
              intervalMs: host.isRemote ? 80 : 30,
              cx: innerCx,
            });
            if (receipt.ok) {
              delivered = true;
            }
          }
        }
        let blockedByOpenDialog = false;
        if (!delivered && !payload.hasImages && !hasPendingQuestion && snapshot && finalPrompt) {
          // Handles both slash/bang commands AND plain/voice prompts when gentle-pi's
          // `send_prompt` rejects a brand-new session's synthetic empty `pendingQuestion`
          // with `question_open`, while still refusing if a real modal occupies the editor.
          const cmdRes = await dispatchSubmitCommand(snapshot, finalPrompt, host.writeTextFileCompat);
          if (cmdRes.ok && cmdRes.outboxPath) {
            const receipt = await waitForActionResult(cmdRes.outboxPath, host.readText, {
              timeoutMs: host.isRemote ? 1500 : 600,
              intervalMs: host.isRemote ? 80 : 35,
              cx: innerCx,
            });
            if (receipt.ok) {
              delivered = true;
            } else if (receipt.error?.code === "editor_not_active") {
              blockedByOpenDialog = true;
            }
          }
        }
        if (!delivered && !payload.hasImages && !blockedByOpenDialog && !isSlashOrBang && !hasPendingQuestion && snapshot && finalPrompt) {
          // Direct Pi `sendUserMessage` fallback via `thiscloud-inbox` if editorContainer
          // was not yet hooked on a brand-new session.
          const directRes = await dispatchMultimodalPrompt(
            snapshot,
            { text: finalPrompt, images: [] },
            host.writeTextFileCompat,
          );
          if (directRes.ok && directRes.outboxPath) {
            const receipt = await waitForActionResult(directRes.outboxPath, host.readText, {
              timeoutMs: host.isRemote ? 1500 : 600,
              intervalMs: host.isRemote ? 80 : 35,
              cx: innerCx,
            });
            if (receipt.ok) {
              delivered = true;
            }
          }
        }
        if (!delivered && !payload.hasImages && !blockedByOpenDialog && isSlashOrBang && terminal && finalPrompt && /^[\x20-\x7e]{1,120}$/.test(finalPrompt)) {
          const keyTokens = Array.from(finalPrompt).map((ch) => (ch === " " ? "space" : ch));
          const rk = await hc(["keys", terminal, ...keyTokens, "enter"]).catch(() => null);
          if (rk && rk.code === 0) {
            delivered = true;
          }
        }
        if (!delivered && !payload.hasImages && !blockedByOpenDialog && terminal && finalPrompt) {
          let r = await hc(["send", terminal, finalPrompt]).catch(() => null);
          if (!r || r.code !== 0) {
            r = await hc(["send", "--force", terminal, finalPrompt]).catch(() => null);
          }
          if (r && r.code === 0) {
            delivered = true;
          }
        }
      } catch {
        delivered = false;
      } finally {
        if (delivered && terminal) {
          run("terminal.scroll", { to: "bottom", terminal });
        }
        if (!delivered && this.composerInput) {
          this.composerText = promptText;
          this.composerInput.set_value(promptText);
          this.composerAttachments = pendingAttachments;
          this.focusComposerInputAtEnd(innerCx);
          if (payload.hasImages) {
            const fallbackErr = imageDeliveryError || (
              !snapshot
                ? "No hay una sesión de agente conectada para recibir la imagen"
                : "No se pudo entregar la imagen al agente"
            );
            this.flashComposerDeliveryNotice(fallbackErr, innerCx);
          }
        }
        this.composerSending = false;
        innerCx.notify();
      }
    });
  }

  handleComposerStop(cx) {
    const ctx = readFocusedContext();
    const { snapshot } = this.resolveComposerMatch(ctx);
    const terminal = ctx.terminal;
    const host = this.getHostTransport(ctx?.machine ?? snapshot?._machine ?? null);
    cx.spawn(async () => {
      if (snapshot) {
        const res = await dispatchAbortTurn(snapshot, host.writeTextFileCompat);
        if (res.ok) return;
      }
      if (terminal) {
        await hc(["interrupt", terminal]).catch(() => {});
      }
    });
  }

  syncMascotTimer(isActive, cx) {
    if (checking()) return;
    const canRun = () =>
      shouldRunMascotTimer({
        active: Boolean(isActive),
        windowVisible: window()?.visible !== false,
        windowActive: window()?.active !== false,
        composerVisible: isLayoutNodeVisible(typeof layout === "function" ? layout() : null, "composer"),
      });
    if (!canRun()) {
      if (this.mascotTimer) {
        this.mascotTimer = this.cancelTimer(this.mascotTimer);
      }
      this.mascotFrame = 0;
      const binding = this.mascotInstanceId ? COMPOSER_MASCOT_BINDINGS.get(this.mascotInstanceId) : null;
      if (binding) binding.frameIndex = 0;
      return;
    }
    if (!this.mascotTimer) {
      this.mascotTimer = this.trackTimer(cx.timer.every(MASCOT_ACTIVE_FRAME_INTERVAL_MS, (innerCx) => {
        if (
          this._closed
          || !shouldRunMascotTimer({
            active: true,
            windowVisible: window()?.visible !== false,
            windowActive: window()?.active !== false,
            composerVisible: isLayoutNodeVisible(typeof layout === "function" ? layout() : null, "composer"),
          })
        ) {
          this.mascotTimer = this.cancelTimer(this.mascotTimer);
          this.mascotFrame = 0;
          const binding = this.mascotInstanceId ? COMPOSER_MASCOT_BINDINGS.get(this.mascotInstanceId) : null;
          if (binding) binding.frameIndex = 0;
          return;
        }
        this.mascotFrame = (this.mascotFrame + 1) % 120;
        this.mascotTick += 1;
        if (this.mascotTick % 8 === 0) {
          this.mascotRotation += 1;
        }
        const binding = this.mascotInstanceId ? COMPOSER_MASCOT_BINDINGS.get(this.mascotInstanceId) : null;
        if (binding) {
          binding.frameIndex = this.mascotFrame;
          binding.rotationTick = this.mascotRotation;
        }
        if (this.composerMascotView) {
          innerCx.notify(this.composerMascotView);
        }
      }));
    }
  }

  handleComposerMascotClick(mascot, snapshot) {
    if (mascot?.agentRef) {
      this.handleInspectAgent(mascot.agentRef);
      return;
    }
    saveRailSection("agents");
    setShared(RAIL_STATE_SHARED_KEY, { section: "agents", open: true, t: Date.now() });
    run("layout.select", { stack: "panel-body", child: "gentle-shell" });
    run("layout.show", { id: "panel" });
    if (snapshot && this.collapsed?.agents) {
      this.collapsed.agents = false;
    }
  }

  openContextPopover(snapshot, ctx, event, options = {}) {
    if (!snapshot) return;
    const expanded = Boolean(options?.sessionInfoOpen);
    const width = CONTEXT_POPOVER_DIMENSIONS.width;
    const height = resolveContextPopoverHeight(expanded, window()?.height);
    const anchorEvent = event?.position
      ? { position: { x: event.position.x, y: event.position.y } }
      : options?.anchorEvent ?? null;
    const at = computeAnchoredPopupAt({
      event: anchorEvent,
      width,
      height,
      zoom: readHerdrZoom(settings()),
      align: "center",
      placement: "above",
      gap: 10,
      windowBounds: window()?.bounds ?? null,
    });
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "popup",
      frame: "none",
      width,
      height,
      at,
      props: {
        contextPopover: {
          snapshot,
          terminal: ctx?.terminal ?? null,
          machine: ctx?.machine ?? null,
          anchorEvent,
          sessionInfoOpen: expanded,
          messageBreakdown: options?.messageBreakdown ?? null,
          autoCompactEnabled: typeof options?.autoCompactEnabled === "boolean"
            ? options.autoCompactEnabled
            : undefined,
        },
      },
    });
  }

  openUsagePopover(snapshot, event) {
    if (!snapshot) return;
    const previewModel = buildUsagePopoverModel(snapshot);
    const expectedRows = previewModel.rows.length > 1 || (snapshot?.context?.tokens ?? 0) > 0
      ? Math.max(4, previewModel.rows.length)
      : previewModel.rows.length;
    const width = USAGE_POPOVER_WIDTH;
    const height = computeUsagePopoverHeight(expectedRows);
    const at = computeAnchoredPopupAt({
      event,
      width,
      height,
      zoom: readHerdrZoom(settings()),
      align: "right",
      placement: "above",
      gap: 10,
      windowBounds: window()?.bounds ?? null,
    });
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "popup",
      frame: "none",
      width,
      height,
      at,
      props: {
        usagePopover: {
          snapshot,
          machine: snapshot?._machine ?? readFocusedContext()?.machine ?? null,
        },
      },
    });
  }

  loadInspectorThread(cx) {
    const ins = this.inspector;
    if (!ins || ins.fetching) return;
    const threadPath = ins.agent?.threadPath;
    if (!threadPath) {
      ins.loading = false;
      cx.notify();
      return;
    }
    ins.fetching = true;
    cx.spawn(async (cx) => {
      let changed = false;
      try {
        const raw = await readTextFile(threadPath).catch(() => null);
        const nextRaw = typeof raw === "string" ? raw : null;
        if (nextRaw === ins.rawText && !ins.loading) {
          return;
        }
        changed = true;
        ins.rawText = nextRaw;
        ins.thread = nextRaw
          ? (ins.agent.source === "agy" ? parseAgyTranscript(nextRaw) : parseGentleAgentTask(nextRaw))
          : null;
      } finally {
        const wasLoading = ins.loading;
        ins.loading = false;
        ins.fetching = false;
        if (changed || wasLoading) {
          cx.notify();
        }
      }
    });
  }

  handleInspectAgent(agent) {
    if (!agent) return;
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: "thiscloud-agent-inspector",
      props: {
        inspectAgent: {
          id: agent.id,
          source: agent.source,
          name: agent.name,
          typeName: agent.typeName ?? null,
          state: agent.state,
          step: agent.step ?? null,
          prompt: agent.prompt ?? null,
          metaText: agent.metaText ?? null,
          spendText: agent.spendText ?? null,
          threadPath: agent.threadPath ?? null,
        },
      },
    });
  }

  setInspectorCopied(kind, text, cx) {
    const ins = this.inspector;
    if (!ins || typeof text !== "string" || !text) return;
    cx.write_to_clipboard(text);
    ins.copiedKind = kind;
    ins.copiedTimer?.cancel?.();
    ins.copiedTimer = cx.timer.after(COPY_FEEDBACK_MS, (cx) => {
      if (ins.copiedKind === kind) {
        ins.copiedKind = null;
        ins.copiedTimer = null;
        cx.notify();
      }
    });
    cx.notify();
  }

  handleInspectorCopyMarkdown(cx) {
    const ins = this.inspector;
    if (!ins) return;
    const fullThread = ins.rawText
      ? (ins.agent.source === "agy"
          ? parseAgyTranscript(ins.rawText, { full: true })
          : parseGentleAgentTask(ins.rawText, { full: true }))
      : ins.thread;
    const markdown = formatAgentThreadMarkdown(ins.agent, fullThread);
    this.setInspectorCopied("markdown", markdown, cx);
  }

  handleInspectorToggleExpand(cx) {
    const ins = this.inspector;
    if (!ins) return;
    const isExpanded = Boolean(ins.restoreSize)
      || (ins.width >= INSPECTOR_SIZE_LIMITS.expandedWidth && ins.height >= INSPECTOR_SIZE_LIMITS.expandedHeight);
    if (isExpanded) {
      const target = ins.restoreSize ?? {
        width: INSPECTOR_SIZE_LIMITS.defaultWidth,
        height: INSPECTOR_SIZE_LIMITS.defaultHeight,
      };
      ins.width = target.width;
      ins.height = target.height;
      ins.restoreSize = null;
    } else {
      ins.restoreSize = { width: ins.width, height: ins.height };
      ins.width = INSPECTOR_SIZE_LIMITS.expandedWidth;
      ins.height = INSPECTOR_SIZE_LIMITS.expandedHeight;
    }
    saveInspectorSize(ins.width, ins.height);
    cx.notify();
  }

  handleInspectorResizeStart(axis, event, cx) {
    const ins = this.inspector;
    if (!ins || !event?.position) return;
    ins.resize = {
      axis,
      startX: event.position.x,
      startY: event.position.y,
      startWidth: ins.width,
      startHeight: ins.height,
    };
    ins.restoreSize = null;
    cx.notify();
  }

  handleInspectorResizeMove(event, cx) {
    const ins = this.inspector;
    if (!ins?.resize || !event?.position) return;
    const { dx, dy } = computeZoomAdjustedDelta(
      event.position,
      { x: ins.resize.startX, y: ins.resize.startY },
      readHerdrZoom(settings()),
    );
    const next = computeResizedInspectorSize(
      { width: ins.resize.startWidth, height: ins.resize.startHeight },
      dx,
      dy,
      ins.resize.axis,
    );
    if (next.width !== ins.width || next.height !== ins.height) {
      ins.width = next.width;
      ins.height = next.height;
      cx.notify();
    }
  }

  handleInspectorResizeEnd(cx) {
    const ins = this.inspector;
    if (!ins?.resize) return;
    ins.resize = null;
    saveInspectorSize(ins.width, ins.height);
    cx.notify();
  }

  toggleCard(cardId, cx) {
    this.collapsed = { ...this.collapsed, [cardId]: !this.collapsed[cardId] };
    saveCollapsedState(this.collapsed);
    cx.notify();
  }

  handleCopy(kind, text, cx) {
    if (typeof text !== "string" || !text) return;
    cx.write_to_clipboard(text);
    this.copiedKind = kind;
    this.copiedTimer?.cancel?.();
    this.copiedTimer = cx.timer.after(COPY_FEEDBACK_MS, (cx) => {
      if (this.copiedKind === kind) {
        this.copiedKind = null;
        this.copiedTimer = null;
        cx.notify();
      }
    });
    cx.notify();
  }

  handleCopyChangePath(relPath, cx) {
    if (typeof relPath !== "string" || !relPath) return;
    cx.write_to_clipboard(relPath);
    this.copiedChangePath = relPath;
    this.copiedChangeTimer?.cancel?.();
    this.copiedChangeTimer = cx.timer.after(COPY_FEEDBACK_MS, (cx) => {
      if (this.copiedChangePath === relPath) {
        this.copiedChangePath = null;
        this.copiedChangeTimer = null;
        cx.notify();
      }
    });
    cx.notify();
  }

  handleOpenChangesTab() {
    run("layout.select", { stack: "panel-body", child: "changes" });
    run("layout.show", { id: "panel" });
  }

  handleInspectChange(snapshot, file) {
    const cwd = snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? snapshot?.identity?.cwd ?? null;
    const files = Array.isArray(snapshot?.changes?.files)
      ? snapshot.changes.files.map((f) => ({
          path: f.path,
          status: f.status,
          added: f.added ?? null,
          deleted: f.deleted ?? null,
        }))
      : [];
    if (!cwd || !files.length) return;
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: "thiscloud-diff-inspector",
      props: {
        inspectChange: {
          cwd,
          machine: snapshot?._machine ?? readFocusedContext()?.machine ?? null,
          branch: snapshot?.project?.branch ?? null,
          files,
          selectedPath: file?.path ?? files[0].path,
        },
      },
    });
  }

  loadDiffRepoContext(cx) {
    const di = this.diffInspector;
    if (!di || !di.cwd) return;
    const cwd = di.cwd;
    const host = this.getHostTransport(di.machine ?? null);

    cx.spawn(async (cx) => {
      try {
        const [remoteRes, syncRes] = await Promise.all([
          host.execCmd("git", [...GIT_READ_FLAGS, "remote", "get-url", "origin"], { cwd, timeout: 3000 }).catch(() => null),
          host.execCmd("git", [...GIT_READ_FLAGS, "rev-list", "--left-right", "--count", "@{u}...HEAD"], { cwd, timeout: 3000 }).catch(() => null),
        ]);
        const github = remoteRes?.code === 0 ? parseGitHubRemote(remoteRes.stdout ?? "") : null;
        const aheadBehind = syncRes?.code === 0 ? parseAheadBehind(syncRes.stdout ?? "") : null;
        di.repoContext = {
          ...di.repoContext,
          github,
          syncLabel: aheadBehind ? aheadBehind.label : "solo local",
        };
        cx.notify();

        if (github) {
          const prRes = await host.execCmd("gh", ["pr", "view", "--json", "number,state,url,title"], { cwd, timeout: 4500 }).catch(() => null);
          if (prRes?.code === 0 && (prRes.stdout ?? "").trim()) {
            try {
              const prData = JSON.parse(prRes.stdout);
              if (prData && typeof prData.number === "number" && typeof prData.url === "string" && prData.url.startsWith("https://")) {
                di.repoContext = {
                  ...di.repoContext,
                  pr: {
                    number: prData.number,
                    state: typeof prData.state === "string" ? prData.state : "OPEN",
                    url: prData.url,
                    title: typeof prData.title === "string" ? prData.title : "",
                  },
                };
                cx.notify();
              }
            } catch {}
          }
        }
      } catch {
        // Fail-silent: banner context is optional enrichment.
      }
    });
  }

  loadDiffForPath(relPath, cx) {
    const di = this.diffInspector;
    if (!di || !relPath || !di.cwd) return;
    const existing = di.diffCache.get(relPath);
    if (existing && (existing.loading || existing.loaded)) return;

    const entry = { loading: true, loaded: false, error: null, notice: null, stageState: null, lastCommit: null, parsed: null };
    di.diffCache.set(relPath, entry);
    cx.notify();

    const cwd = di.cwd;
    const host = this.getHostTransport(di.machine ?? null);
    const fileMeta = di.files.find((f) => f.path === relPath) ?? null;

    cx.spawn(async (cx) => {
      try {
        const statusRes = await host.execCmd("git", [...GIT_READ_FLAGS, "status", "--porcelain=v1", "--", relPath], { cwd, timeout: 4000 }).catch(() => null);
        const statusLine = statusRes?.code === 0 ? (statusRes.stdout ?? "").split("\n").find((l) => l.length >= 2) ?? "" : "";
        const stageState = parsePorcelainStageState(statusLine) ?? fileMeta?.status ?? null;
        entry.stageState = stageState;

        const isUntracked = stageState === "untracked" || fileMeta?.status === "untracked";
        if (isUntracked) {
          const absPath = `${cwd.replace(/[\\/]+$/, "")}/${relPath.replace(/^[\\/]+/, "")}`;
          const sizeCmd = buildNodeFileSizeCommand(absPath);
          const sizeRes = await host.execCmd(sizeCmd.command, sizeCmd.args, { timeout: 2000 }).catch(() => null);
          const byteSize = sizeRes?.code === 0 ? Number.parseInt((sizeRes.stdout ?? "").trim(), 10) : NaN;
          const hasSize = Number.isFinite(byteSize) && byteSize >= 0;
          if (hasSize && byteSize > MAX_UNTRACKED_DIFF_BYTES) {
            entry.parsed = { isBinary: true, added: 0, deleted: 0, truncated: false, sideBySide: [], unified: [], rawDiff: "" };
            entry.notice = `Archivo nuevo de ${formatByteSize(byteSize)} (supera el límite de vista previa de 512 KiB).`;
          } else {
            const raw = await host.readText(absPath).catch(() => null);
            if (raw === null) {
              entry.parsed = { isBinary: true, added: 0, deleted: 0, truncated: false, sideBySide: [], unified: [], rawDiff: "" };
              entry.notice = hasSize
                ? `No se pudo leer como texto UTF-8 (${formatByteSize(byteSize)}).`
                : "No se pudo leer el archivo nuevo desde disco.";
            } else {
              entry.parsed = buildUntrackedDiffModel(raw, relPath);
              if (entry.parsed.isBinary) {
                entry.notice = hasSize ? `Archivo binario (${formatByteSize(byteSize)}).` : "Archivo binario detectado.";
              }
            }
          }
        } else {
          let diffRes = await host.execCmd("git", [...GIT_READ_FLAGS, "diff", "--no-color", "HEAD", "--", relPath], { cwd, timeout: 6000 }).catch(() => null);
          if (!diffRes || diffRes.code !== 0) {
            diffRes = await host.execCmd("git", [...GIT_READ_FLAGS, "diff", "--no-color", "--", relPath], { cwd, timeout: 6000 }).catch(() => null);
          }
          if (!diffRes || diffRes.code !== 0) {
            entry.error = "No se pudo ejecutar git diff para este archivo.";
          } else {
            entry.parsed = parseUnifiedDiff(diffRes.stdout ?? "");
            if (!entry.parsed.isBinary && entry.parsed.sideBySide.length === 0) {
              entry.notice = "Sin cambios textuales respecto a HEAD (puede ser solo cambio de permisos o renombrado sin ediciones).";
            }
          }

          const logRes = await host.execCmd("git", [...GIT_READ_FLAGS, "log", "-1", "--format=%h · %cr · %s", "--", relPath], { cwd, timeout: 4000 }).catch(() => null);
          if (logRes?.code === 0 && (logRes.stdout ?? "").trim()) {
            entry.lastCommit = logRes.stdout.trim();
          }
        }
      } catch {
        entry.error = "Error inesperado leyendo el diff de este archivo.";
      } finally {
        entry.loading = false;
        entry.loaded = true;
        cx.notify();
      }
    });
  }

  setDiffCopied(kind, text, cx) {
    const di = this.diffInspector;
    if (!di || typeof text !== "string" || !text) return;
    cx.write_to_clipboard(text);
    di.copiedKind = kind;
    di.copiedTimer?.cancel?.();
    di.copiedTimer = cx.timer.after(COPY_FEEDBACK_MS, (cx) => {
      if (di.copiedKind === kind) {
        di.copiedKind = null;
        di.copiedTimer = null;
        cx.notify();
      }
    });
    cx.notify();
  }

  handleDiffToggleExpand(cx) {
    const di = this.diffInspector;
    if (!di) return;
    const isExpanded = Boolean(di.restoreSize)
      || (di.width >= DIFF_INSPECTOR_SIZE_LIMITS.expandedWidth && di.height >= DIFF_INSPECTOR_SIZE_LIMITS.expandedHeight);
    if (isExpanded) {
      const target = di.restoreSize ?? {
        width: DIFF_INSPECTOR_SIZE_LIMITS.defaultWidth,
        height: DIFF_INSPECTOR_SIZE_LIMITS.defaultHeight,
      };
      di.width = target.width;
      di.height = target.height;
      di.restoreSize = null;
    } else {
      di.restoreSize = { width: di.width, height: di.height };
      di.width = DIFF_INSPECTOR_SIZE_LIMITS.expandedWidth;
      di.height = DIFF_INSPECTOR_SIZE_LIMITS.expandedHeight;
    }
    saveDiffInspectorSize(di.width, di.height);
    cx.notify();
  }

  handleDiffResizeStart(axis, event, cx) {
    const di = this.diffInspector;
    if (!di || !event?.position) return;
    di.resize = {
      axis,
      startX: event.position.x,
      startY: event.position.y,
      startWidth: di.width,
      startHeight: di.height,
    };
    di.restoreSize = null;
    cx.notify();
  }

  handleDiffResizeMove(event, cx) {
    const di = this.diffInspector;
    if (!di?.resize || !event?.position) return;
    const { dx, dy } = computeZoomAdjustedDelta(
      event.position,
      { x: di.resize.startX, y: di.resize.startY },
      readHerdrZoom(settings()),
    );
    const next = computeResizedDiffSize(
      { width: di.resize.startWidth, height: di.resize.startHeight },
      dx,
      dy,
      di.resize.axis,
    );
    if (next.width !== di.width || next.height !== di.height) {
      di.width = next.width;
      di.height = next.height;
      cx.notify();
    }
  }

  handleDiffResizeEnd(cx) {
    const di = this.diffInspector;
    if (!di?.resize) return;
    di.resize = null;
    saveDiffInspectorSize(di.width, di.height);
    cx.notify();
  }

  // ---- Floating File Viewer & Editor methods ----

  async stageFileViewerImagePreview(absPath) {
    const destDir = `${appHome().replace(/[\\/]+$/, "")}/${FILE_VIEWER_PREVIEWS_REL_DIR}`;
    const res = await exec(
      "node",
      ["-e", STAGE_IMAGE_PREVIEW_SCRIPT, absPath, destDir, FILE_VIEWER_PREVIEWS_REL_DIR, String(MAX_VIEWER_IMAGE_BYTES)],
      { timeout: 6000 },
    ).catch(() => null);
    if (!res || res.code !== 0 || typeof res.stdout !== "string") {
      return { ok: false, error: "No se pudo preparar la vista previa de la imagen." };
    }
    try {
      const parsed = JSON.parse(res.stdout.trim());
      if (parsed?.ok) {
        return {
          ok: true,
          stagedAbsPath: parsed.stagedAbsPath,
          relPath: parsed.relPath,
          width: parsed.width || 0,
          height: parsed.height || 0,
          byteSize: parsed.byteSize || 0,
          sizeLabel: formatByteSize(parsed.byteSize || 0),
        };
      }
      return { ok: false, error: parsed?.error || "No se pudo cargar la imagen." };
    } catch {
      return { ok: false, error: "Error al leer los metadatos de la imagen." };
    }
  }

  cleanupFileViewerPreview(fv) {
    const staged = fv?.imagePreview?.stagedAbsPath;
    if (!staged) return;
    fv.imagePreview = null;
    const rmStaged = buildNodeRemoveCommand(staged);
    exec(rmStaged.command, rmStaged.args, { timeout: 2000 }).catch(() => {});
  }

  scrollFileViewerLogToEof(cx) {
    const fv = this.fileViewer;
    if (!fv || !fv.isLogStream || !fv.followTail || !fv.logScroll) return;
    const count = Array.isArray(fv.logLines) ? fv.logLines.length : 0;
    if (count === 0) return;
    const lastIdx = count - 1;
    try {
      fv.logScroll.scroll_to_item?.(lastIdx);
    } catch {
      // Ignore if handle was released.
    }
    if (checking() || !cx?.timer?.after) return;
    fv.logScrollTimer?.cancel?.();
    fv.logScrollTimer = cx.timer.after(30, (innerCx) => {
      const curFv = this.fileViewer;
      if (!curFv || !curFv.isLogStream || !curFv.followTail || !curFv.logScroll) return;
      curFv.logScrollTimer = null;
      const curCount = Array.isArray(curFv.logLines) ? curFv.logLines.length : 0;
      if (curCount === 0) return;
      try {
        curFv.logScroll.scroll_to_item?.(curCount - 1);
      } catch {
        // Ignore if handle was released.
      }
      innerCx.notify();
    });
  }

  loadFileViewerLogStream(cx, { initial = false } = {}) {
    const fv = this.fileViewer;
    if (!fv || !fv.absPath || fv.logPollInFlight) return;
    fv.logPollInFlight = true;
    const host = this.getHostTransport(fv.machine ?? null);
    cx.spawn(async (innerCx) => {
      try {
        const sizeCmd = buildNodeFileSizeCommand(fv.absPath);
        const sizeRes = await host.execCmd(sizeCmd.command, sizeCmd.args, { timeout: 2000 }).catch(() => null);
        const byteSize = sizeRes?.code === 0 ? Number.parseInt((sizeRes.stdout ?? "").trim(), 10) : NaN;
        let text = null;
        if (Number.isFinite(byteSize) && byteSize > MAX_VIEWER_FILE_BYTES) {
          const tailCmd = buildNodeTailBytesCommand(fv.absPath, MAX_VIEWER_FILE_BYTES);
          const tailRes = await host.execCmd(tailCmd.command, tailCmd.args, { timeout: 3000 }).catch(() => null);
          if (tailRes?.code === 0) {
            text = tailRes.stdout ?? "";
          }
        } else {
          text = await host.readText(fv.absPath).catch(() => null);
        }
        if (text === null) {
          if (initial) {
            fv.error = "No se pudo leer este log todavía (puede no existir o estar bloqueado).";
          }
          return;
        }
        const normalized = text.replace(/\r/g, "");
        const lines = normalized.split("\n");
        if (lines.length > 0 && lines[lines.length - 1] === "") {
          lines.pop();
        }
        const lastLine = lines.length > 0 ? lines[lines.length - 1] : "";
        const nextKey = `${Number.isFinite(byteSize) ? byteSize : normalized.length}|${lines.length}|${lastLine}`;
        if (initial || nextKey !== fv.logLastKey) {
          fv.logLastKey = nextKey;
          fv.logRawText = normalized;
          fv.originalText = normalized;
          fv.logLines = lines;
          fv.error = null;
          fv.loading = false;
          innerCx.notify();
          if (fv.followTail && lines.length > 0) {
            this.scrollFileViewerLogToEof(innerCx);
          }
        } else if (fv.loading) {
          fv.loading = false;
          innerCx.notify();
        }
      } catch {
        if (initial) {
          fv.error = "Error al abrir este log.";
          fv.loading = false;
          innerCx.notify();
        }
      } finally {
        fv.logPollInFlight = false;
      }
    });
  }

  loadFileViewerContent(cx) {
    const fv = this.fileViewer;
    if (!fv || !fv.absPath) return;
    const fileKind = fv.fileKind ?? classifyViewerFile(fv.relPath ?? "");
    fv.fileKind = fileKind;
    const host = this.getHostTransport(fv.machine ?? null);
    cx.spawn(async (cx) => {
      try {
        if (fileKind.kind === "image") {
          if (host.isRemote) {
            fv.error = `Vista previa de imágenes remotas (${host.machine}) aún no soportada en el visor flotante.`;
            return;
          }
          const staged = await this.stageFileViewerImagePreview(fv.absPath);
          if (!staged.ok) {
            fv.error = staged.error;
            return;
          }
          fv.imagePreview = staged;
          return;
        }

        const sizeCmd = buildNodeFileSizeCommand(fv.absPath);
        const sizeRes = await host.execCmd(sizeCmd.command, sizeCmd.args, { timeout: 2000 }).catch(() => null);
        const byteSize = sizeRes?.code === 0 ? Number.parseInt((sizeRes.stdout ?? "").trim(), 10) : NaN;
        if (Number.isFinite(byteSize) && byteSize > MAX_VIEWER_FILE_BYTES) {
          fv.error = `Archivo de ${formatByteSize(byteSize)} (supera el límite de 512 KiB). Usá «Externo ↗» para abrirlo.`;
          return;
        }
        const text = await host.readText(fv.absPath).catch(() => null);
        if (text === null) {
          fv.error = "No se pudo leer este archivo como texto UTF-8 (puede ser binario o no existir).";
          return;
        }
        if (text.includes("\0")) {
          fv.error = "Archivo binario detectado. Usá «Externo ↗» para abrirlo con la app del sistema.";
          return;
        }

        if (fileKind.kind === "svg" && !host.isRemote) {
          const staged = await this.stageFileViewerImagePreview(fv.absPath);
          if (staged.ok) {
            fv.imagePreview = staged;
          } else {
            fv.viewMode = "raw";
          }
        } else if (fileKind.kind === "svg") {
          fv.viewMode = "raw";
        }

        const t = theme();
        fv.originalText = text;
        fv.editorState?.release?.();
        fv.editorState = EditorState.new({
          language: fv.language,
          readonly: false,
          soft_wrap: Boolean(fv.softWrap),
          value: text,
          syntax: {
            keyword: t.ansi5,
            string: t.ansi2,
            comment: t.dim,
            function: t.ansi4,
            type: t.ansi3,
            number: t.ansi1,
            constant: t.ansi6,
            heading: t.accent ?? t.ansi5,
            strong: t.foreground,
            emphasis: t.ansi3,
            code: t.ansi2,
            quote: t.muted,
            list: t.accent ?? t.ansi5,
            link: t.ansi4,
          },
        });
        fv.editorState.on("change", (_e, cx) => {
          const nextDirty = fv.editorState.value() !== fv.originalText;
          if (nextDirty !== fv.dirty) {
            fv.dirty = nextDirty;
            cx.notify();
          }
        });
      } catch {
        fv.error = "Error al abrir este archivo.";
      } finally {
        fv.loading = false;
        cx.notify();
      }
    });
  }

  showFileViewerFormatNotice(text, tone, cx) {
    const fv = this.fileViewer;
    if (!fv) return;
    fv.formatNotice = { text, tone };
    fv.formatTimer?.cancel?.();
    fv.formatTimer = cx.timer.after(2400, (innerCx) => {
      fv.formatNotice = null;
      fv.formatTimer = null;
      innerCx.notify();
    });
    cx.notify();
  }

  handleFileViewerToggleSoftWrap(cx) {
    const fv = this.fileViewer;
    if (!fv) return;
    fv.softWrap = !fv.softWrap;
    saveFileViewerSoftWrap(fv.softWrap);
    fv.editorState?.set_soft_wrap?.(fv.softWrap);
    cx.notify();
  }

  handleFileViewerFormatCode(cx) {
    const fv = this.fileViewer;
    if (!fv?.editorState) return;
    const current = fv.editorState.value();
    const res = formatSourceText(current, fv.language, fv.relPath);
    if (!res.ok) {
      this.showFileViewerFormatNotice(res.error || "No se pudo formatear", "error", cx);
      return;
    }
    if (!res.changed) {
      this.showFileViewerFormatNotice("Ya formateado", "ok", cx);
      return;
    }
    fv.editorState.set_value(res.text);
    fv.dirty = res.text !== fv.originalText;
    this.showFileViewerFormatNotice("Formateado ✓", "ok", cx);
  }

  handleFileViewerImageZoom(action, cx) {
    const fv = this.fileViewer;
    if (!fv) return;
    if (action === "fit") {
      fv.imageZoomMode = "fit";
      fv.imageZoomFactor = 1;
    } else if (action === "actual") {
      fv.imageZoomMode = "custom";
      fv.imageZoomFactor = 1;
    } else if (action === "in" || action === "out") {
      const base = fv.imageZoomMode === "fit" ? 1 : fv.imageZoomFactor;
      fv.imageZoomMode = "custom";
      fv.imageZoomFactor = nextImageZoomFactor(base, action);
    }
    cx.notify();
  }

  handleFileViewerSave(cx) {
    const fv = this.fileViewer;
    if (!fv || !fv.editorState || fv.saving || !fv.dirty) return;
    const nextValue = fv.editorState.value();
    const host = this.getHostTransport(fv.machine ?? null);
    fv.saving = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await host.writeTextFileCompat(fv.absPath, nextValue, fv.originalText ?? undefined);
        fv.originalText = nextValue;
        fv.dirty = false;
        if (fv.fileKind?.kind === "svg" && !host.isRemote) {
          const prevStaged = fv.imagePreview?.stagedAbsPath;
          const restaged = await this.stageFileViewerImagePreview(fv.absPath);
          if (restaged.ok) {
            fv.imagePreview = restaged;
            if (prevStaged && prevStaged !== restaged.stagedAbsPath) {
              const rmPrev = buildNodeRemoveCommand(prevStaged);
              exec(rmPrev.command, rmPrev.args, { timeout: 2000 }).catch(() => {});
            }
          }
        }
        fv.savedNotice = true;
        fv.savedTimer?.cancel?.();
        fv.savedTimer = cx.timer.after(1800, (cx) => {
          fv.savedNotice = false;
          fv.savedTimer = null;
          cx.notify();
        });
      } catch {
        fv.error = "No se pudo guardar el archivo en disco.";
      } finally {
        fv.saving = false;
        cx.notify();
      }
    });
  }

  setFileViewerCopied(kind, text, cx) {
    const fv = this.fileViewer;
    if (!fv || typeof text !== "string" || !text) return;
    cx.write_to_clipboard(text);
    fv.copiedKind = kind;
    fv.copiedTimer?.cancel?.();
    fv.copiedTimer = cx.timer.after(COPY_FEEDBACK_MS, (cx) => {
      if (fv.copiedKind === kind) {
        fv.copiedKind = null;
        fv.copiedTimer = null;
        cx.notify();
      }
    });
    cx.notify();
  }

  handleFileViewerToggleExpand(cx) {
    const fv = this.fileViewer;
    if (!fv) return;
    const isExpanded = Boolean(fv.restoreSize)
      || (fv.width >= FILE_VIEWER_SIZE_LIMITS.expandedWidth && fv.height >= FILE_VIEWER_SIZE_LIMITS.expandedHeight);
    if (isExpanded) {
      const target = fv.restoreSize ?? {
        width: FILE_VIEWER_SIZE_LIMITS.defaultWidth,
        height: FILE_VIEWER_SIZE_LIMITS.defaultHeight,
      };
      fv.width = target.width;
      fv.height = target.height;
      fv.restoreSize = null;
    } else {
      fv.restoreSize = { width: fv.width, height: fv.height };
      fv.width = FILE_VIEWER_SIZE_LIMITS.expandedWidth;
      fv.height = FILE_VIEWER_SIZE_LIMITS.expandedHeight;
    }
    saveFileViewerSize(fv.width, fv.height);
    cx.notify();
  }

  handleFileViewerResizeStart(axis, event, cx) {
    const fv = this.fileViewer;
    if (!fv || !event?.position) return;
    fv.resize = {
      axis,
      startX: event.position.x,
      startY: event.position.y,
      startWidth: fv.width,
      startHeight: fv.height,
    };
    fv.restoreSize = null;
    cx.notify();
  }

  handleFileViewerResizeMove(event, cx) {
    const fv = this.fileViewer;
    if (!fv?.resize || !event?.position) return;
    const { dx, dy } = computeZoomAdjustedDelta(
      event.position,
      { x: fv.resize.startX, y: fv.resize.startY },
      readHerdrZoom(settings()),
    );
    const next = computeResizedFileViewerSize(
      { width: fv.resize.startWidth, height: fv.resize.startHeight },
      dx,
      dy,
      fv.resize.axis,
    );
    if (next.width !== fv.width || next.height !== fv.height) {
      fv.width = next.width;
      fv.height = next.height;
      cx.notify();
    }
  }

  handleFileViewerResizeEnd(cx) {
    const fv = this.fileViewer;
    if (!fv?.resize) return;
    fv.resize = null;
    saveFileViewerSize(fv.width, fv.height);
    cx.notify();
  }

  // ---- Card 7 (`Files`) methods ----

  detectEditorsOnce(cx) {
    cx.spawn(async (cx) => {
      const found = await detectInstalledEditors(exec);
      this.installedEditors = found;
      cx.notify();
    });
  }

  loadFilesRoot(root, cx, machine = null) {
    if (!root) return;
    const hostMachine = typeof machine === "string" && machine.trim() ? machine.trim() : null;
    this.filesRoot = root;
    this.filesMachine = hostMachine;
    this.filesKey = `${hostMachine ?? "local"}|${root}`;
    this.filesEntries = new Map();
    this.filesExpanded = new Set();
    this.filesIgnored = new Set();
    this.filesIndex = [];
    this.filesError = null;
    this.filesInlineOp = null;
    this.filesInlineError = null;
    this.refreshFilesTree(cx);
  }

  refreshFilesTree(cx) {
    const root = this.filesRoot;
    if (!root) return;
    const machine = this.filesMachine ?? null;
    const key = `${machine ?? "local"}|${root}`;
    const host = this.getHostTransport(machine);
    this.filesLoading = true;
    const dirsToLoad = ["", ...this.filesExpanded];
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const nextEntries = new Map();
        const allPaths = [];
        for (const relDir of dirsToLoad) {
          if (this.filesKey !== key) return;
          const absDir = joinRootPath(root, relDir);
          const list = await listDirectory(host.execCmd, absDir).catch(() => null);
          if (!list) continue;
          nextEntries.set(relDir, list);
          for (const item of list) {
            allPaths.push(relDir ? `${relDir}/${item.name}` : item.name);
          }
        }
        const ignored = await findIgnoredPaths(host.execCmd, root, allPaths);
        if (this.filesKey !== key) return;
        this.filesEntries = nextEntries;
        this.filesIgnored = ignored;
        this.filesError = null;
        if (this.filesSearchQuery.trim()) {
          this.filesIndex = await indexWorkspaceFiles(host.execCmd, root, this.filesShowIgnored);
        }
      } catch (err) {
        if (this.filesKey === key) this.filesError = String(err?.message ?? err ?? "Error leyendo carpeta");
      } finally {
        if (this.filesKey === key) this.filesLoading = false;
        cx.notify();
      }
    });
  }

  loadFilesIndex(root, cx) {
    if (!root) return;
    const machine = this.filesMachine ?? null;
    const key = `${machine ?? "local"}|${root}`;
    const host = this.getHostTransport(machine);
    cx.spawn(async (cx) => {
      const list = await indexWorkspaceFiles(host.execCmd, root, this.filesShowIgnored);
      if (this.filesKey === key) {
        this.filesIndex = list;
        cx.notify();
      }
    });
  }

  toggleFilesDir(relDir, cx) {
    const root = this.filesRoot;
    if (!root || !relDir) return;
    const machine = this.filesMachine ?? null;
    const key = `${machine ?? "local"}|${root}`;
    const host = this.getHostTransport(machine);
    if (this.filesExpanded.has(relDir)) {
      const next = new Set();
      for (const d of this.filesExpanded) {
        if (d !== relDir && !d.startsWith(`${relDir}/`)) next.add(d);
      }
      this.filesExpanded = next;
      cx.notify();
      return;
    }
    this.filesExpanded = new Set([...this.filesExpanded, relDir]);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const list = await listDirectory(host.execCmd, joinRootPath(root, relDir));
        if (this.filesKey !== key) return;
        const nextEntries = new Map(this.filesEntries);
        nextEntries.set(relDir, list);
        this.filesEntries = nextEntries;
        const relPaths = list.map((item) => `${relDir}/${item.name}`);
        const ignored = await findIgnoredPaths(host.execCmd, root, relPaths);
        if (this.filesKey !== key) return;
        if (ignored.size > 0) {
          this.filesIgnored = new Set([...this.filesIgnored, ...ignored]);
        }
      } catch (err) {
        if (this.filesKey === key) this.filesError = String(err?.message ?? err);
      } finally {
        cx.notify();
      }
    });
  }

  openFileInViewer(snapshot, relPath) {
    const root = this.filesRoot;
    if (!root || !relPath) return;
    const changeFiles = Array.isArray(snapshot?.changes?.files)
      ? snapshot.changes.files.map((f) => ({ path: f.path, status: f.status, added: f.added ?? null, deleted: f.deleted ?? null }))
      : [];
    const hasGitChange = changeFiles.some((f) => f.path === relPath);
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: "thiscloud-file-viewer",
      props: {
        inspectFile: {
          cwd: root,
          machine: this.filesMachine ?? snapshot?._machine ?? null,
          relPath,
          absPath: joinRootPath(root, relPath),
          branch: snapshot?.project?.branch ?? null,
          changeFiles,
          hasGitChange,
        },
      },
    });
  }

  startFilesInlineOp(kind, dirOrFrom, cx) {
    this.filesInlineError = null;
    if (kind === "rename") {
      const base = dirOrFrom.split("/").pop() || dirOrFrom;
      this.filesInlineOp = { kind: "rename", from: dirOrFrom };
      this.filesInlineInput.set_value(base);
    } else {
      this.filesInlineOp = { kind, dir: dirOrFrom || "" };
      this.filesInlineInput.set_value("");
    }
    this.filesInlineInput.focus();
    cx.notify();
  }

  confirmFilesInlineOp(cx) {
    const op = this.filesInlineOp;
    const root = this.filesRoot;
    if (!op || !root) return;
    const raw = this.filesInlineInput.value();
    const check = validateEntryName(raw);
    if (!check.ok) {
      this.filesInlineError = check.error;
      cx.notify();
      return;
    }

    this.filesInlineOp = null;
    this.filesInlineError = null;
    cx.notify();

    const host = this.getHostTransport(this.filesMachine ?? null);
    cx.spawn(async (cx) => {
      try {
        if (op.kind === "rename") {
          const parent = op.from.includes("/") ? op.from.slice(0, op.from.lastIndexOf("/")) : "";
          const toRel = check.value.includes("/") ? check.value : (parent ? `${parent}/${check.value}` : check.value);
          await renameEntry(host.execCmd, root, op.from, toRel);
        } else {
          const targetRel = op.dir ? `${op.dir}/${check.value}` : check.value;
          await createFileOrFolder(host.execCmd, host.writeTextFileCompat, root, targetRel, op.kind === "new-folder");
          if (op.dir) this.filesExpanded = new Set([...this.filesExpanded, op.dir]);
        }
        this.refreshFilesTree(cx);
      } catch (err) {
        this.filesError = String(err?.message ?? err ?? "Error en operación de archivo");
        cx.notify();
      }
    });
  }

  setFilesCopiedPath(relPath, textToCopy, cx) {
    if (!textToCopy) return;
    cx.write_to_clipboard(textToCopy);
    this.filesCopiedPath = relPath;
    this.filesCopiedTimer?.cancel?.();
    this.filesCopiedTimer = cx.timer.after(COPY_FEEDBACK_MS, (cx) => {
      if (this.filesCopiedPath === relPath) {
        this.filesCopiedPath = null;
        this.filesCopiedTimer = null;
        cx.notify();
      }
    });
    cx.notify();
  }

  openFilesMenuPopup(items, onPick, anchorOrPosition) {
    const menuId = `fm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    FILES_MENU_HANDLERS.set(menuId, onPick);
    const width = 244;
    const zoom = readHerdrZoom(settings());
    const winBounds = window()?.bounds ?? null;
    const sized = computeContextMenuHeight(items, {
      fonts: this.resolveHostFonts(),
      viewportHeight: winBounds?.height ?? null,
      zoom,
    });
    const height = sized.height;
    let atPosition = null;
    if (anchorOrPosition && typeof anchorOrPosition === "object" && "event" in anchorOrPosition) {
      atPosition = computeAnchoredPopupAt({
        event: anchorOrPosition.event,
        width,
        height,
        zoom,
        align: anchorOrPosition.align ?? "right",
        placement: anchorOrPosition.placement ?? "below",
        gap: anchorOrPosition.gap ?? 4,
        minMargin: anchorOrPosition.minMargin ?? 8,
        windowBounds: winBounds,
      });
    } else if (anchorOrPosition) {
      atPosition = anchorOrPosition;
    }
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "popup",
      frame: "none",
      width,
      height,
      ...(atPosition ? { at: atPosition } : {}),
      props: {
        filesMenu: { menuId, items, rowHeight: sized.rowHeight },
      },
    });
  }

  openFilesDotsMenu(event, cx) {
    const root = this.filesRoot;
    if (!root) return;
    const items = [
      { id: "toggle-ignored", label: "Mostrar archivos ignorados", checked: this.filesShowIgnored },
      { id: "collapse-all", label: "Colapsar todo", disabled: this.filesExpanded.size === 0 },
      { id: "refresh", label: "Actualizar árbol" },
      { separator: true },
      { id: "open-folder", label: "Abrir carpeta en explorador" },
    ];
    for (const ed of this.installedEditors) {
      items.push({ id: `editor:${ed.bin}`, label: `Abrir en ${ed.label}` });
    }
    this.openFilesMenuPopup(items, (item, menuCx) => {
      if (item.id === "toggle-ignored") {
        this.filesShowIgnored = !this.filesShowIgnored;
        saveShowIgnoredState(this.filesShowIgnored);
        this.refreshFilesTree(cx);
      } else if (item.id === "collapse-all") {
        this.filesExpanded = new Set();
        cx.notify();
      } else if (item.id === "refresh") {
        this.refreshFilesTree(cx);
      } else if (item.id === "open-folder") {
        this.openExternalPath(root);
      } else if (item.id.startsWith("editor:")) {
        const bin = item.id.slice("editor:".length);
        exec(bin, [root]).catch(() => {});
      }
      menuCx.notify?.();
    }, { event, align: "right", placement: "below", gap: 6, minMargin: 8 });
  }

  openFilesRowContextMenu(snapshot, row, event, cx) {
    const root = this.filesRoot;
    if (!root || !row) return;
    const absPath = joinRootPath(root, row.path);
    const targetDir = row.dir ? row.path : (row.dirLabel || "");
    const hasPaste = Boolean(this.filesClipboard?.path);
    const items = [
      ...(row.dir
        ? [
            { id: "new-file", label: "Archivo nuevo aquí" },
            { id: "new-folder", label: "Carpeta nueva aquí" },
          ]
        : [
            { id: "open", label: "Abrir en editor flotante" },
            { id: "open-external", label: "Abrir con app del sistema" },
            ...(row.dirty ? [{ id: "open-diff", label: "Ver diff" }] : []),
          ]),
      { separator: true },
      { id: "copy-rel", label: "Copiar ruta relativa" },
      { id: "copy-abs", label: "Copiar ruta absoluta" },
      { id: "reveal", label: "Mostrar en explorador" },
      { separator: true },
      { id: "rename", label: "Renombrar" },
      { id: "duplicate", label: "Duplicar" },
      { id: "cut", label: "Cortar" },
      { id: "copy", label: "Copiar" },
      { id: "paste", label: hasPaste ? `Pegar (${this.filesClipboard.path.split("/").pop()})` : "Pegar", disabled: !hasPaste },
      { separator: true },
      { id: "trash", label: "Mover a la papelera", danger: true },
    ];

    this.openFilesMenuPopup(items, (item, menuCx) => {
      if (item.id === "open") {
        this.openFileInViewer(snapshot, row.path);
      } else if (item.id === "open-external") {
        this.openExternalPath(absPath);
      } else if (item.id === "open-diff") {
        this.handleInspectChange(snapshot, { path: row.path });
      } else if (item.id === "copy-rel") {
        this.setFilesCopiedPath(row.path, row.path, cx);
      } else if (item.id === "copy-abs") {
        this.setFilesCopiedPath(row.path, absPath, cx);
      } else if (item.id === "reveal") {
        const dirToOpen = row.dir ? absPath : joinRootPath(root, row.dirLabel || "");
        this.openExternalPath(dirToOpen);
      } else if (item.id === "new-file") {
        this.startFilesInlineOp("new-file", targetDir, cx);
      } else if (item.id === "new-folder") {
        this.startFilesInlineOp("new-folder", targetDir, cx);
      } else if (item.id === "rename") {
        this.startFilesInlineOp("rename", row.path, cx);
      } else if (item.id === "duplicate") {
        const siblings = new Set((this.filesEntries.get(row.dirLabel || "") ?? []).map((e) => (row.dirLabel ? `${row.dirLabel}/${e.name}` : e.name)));
        const destRel = computeDuplicateName(row.path, siblings);
        const host = this.getHostTransport(this.filesMachine ?? null);
        cx.spawn(async (cx) => {
          try {
            await copyEntry(host.execCmd, root, row.path, destRel);
            this.refreshFilesTree(cx);
          } catch (err) {
            this.filesError = String(err?.message ?? err);
            cx.notify();
          }
        });
      } else if (item.id === "cut") {
        this.filesClipboard = { mode: "cut", path: row.path };
        cx.notify();
      } else if (item.id === "copy") {
        this.filesClipboard = { mode: "copy", path: row.path };
        cx.notify();
      } else if (item.id === "paste" && this.filesClipboard?.path) {
        const clip = this.filesClipboard;
        const baseName = clip.path.split("/").pop();
        const destBase = targetDir ? `${targetDir}/${baseName}` : baseName;
        const siblings = new Set((this.filesEntries.get(targetDir) ?? []).map((e) => (targetDir ? `${targetDir}/${e.name}` : e.name)));
        const destRel = siblings.has(destBase) ? computeDuplicateName(destBase, siblings) : destBase;
        const host = this.getHostTransport(this.filesMachine ?? null);
        cx.spawn(async (cx) => {
          try {
            if (clip.mode === "cut") {
              await renameEntry(host.execCmd, root, clip.path, destRel);
              this.filesClipboard = null;
            } else {
              await copyEntry(host.execCmd, root, clip.path, destRel);
            }
            this.refreshFilesTree(cx);
          } catch (err) {
            this.filesError = String(err?.message ?? err);
            cx.notify();
          }
        });
      } else if (item.id === "trash") {
        const host = this.getHostTransport(this.filesMachine ?? null);
        cx.spawn(async (cx) => {
          try {
            await moveEntryToTrash(host.execCmd, root, row.path);
            this.refreshFilesTree(cx);
          } catch (err) {
            this.filesError = String(err?.message ?? err);
            cx.notify();
          }
        });
      }
      menuCx.notify?.();
    }, { event, align: "right", placement: "below", gap: 4, minMargin: 8 });
  }

  // ---- Card 8 (`Sessions`) & Floating `Sesiones` Modal methods ----

  async fetchSessionFiles(agentDir, cwd, scope, limit, machine = null) {
    const host = this.getHostTransport(machine);
    const baseRoot = agentDir || (host.isRemote ? this.getFeedBucketForMachine(machine).roots?.[0] : (this.roots?.[0] || `${home()}/.gentle-shell/agent`));
    if (!baseRoot) return { items: [], hasMore: false };
    const sessionsBase = `${baseRoot.replace(/\/+$/, "")}/sessions`;
    const candidateFiles = [];
    let hasMore = false;

    if (scope === "project" && cwd) {
      const slug = encodeSessionDirSlug(cwd);
      if (slug) {
        const dir = `${sessionsBase}/${slug}`;
        let names = [];
        if (host.isRemote) {
          const listCmd = buildNodeListDirCommand(dir);
          const listRes = await host.execCmd(listCmd.command, listCmd.args, { timeout: 4000 }).catch(() => null);
          if (listRes?.code === 0 && listRes.stdout) {
            const fields = listRes.stdout.split("\0");
            for (let i = 0; i + 1 < fields.length; i += 2) {
              if (fields[i] === "f" && fields[i + 1]?.endsWith(".jsonl")) names.push(fields[i + 1]);
            }
            names.sort().reverse();
          }
        } else {
          names = (await readdir(dir).catch(() => [])).filter((x) => x.endsWith(".jsonl")).sort().reverse();
        }
        hasMore = names.length > limit;
        for (const n of names.slice(0, limit)) {
          candidateFiles.push(`${dir}/${n}`);
        }
      }
    } else {
      const recentCmd = buildNodeRecentJsonlCommand(sessionsBase, limit + 1);
      const res = await host.execCmd(recentCmd.command, recentCmd.args, { timeout: 5000 }).catch(() => null);
      if (res?.code === 0 && res.stdout) {
        const all = res.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
        hasMore = all.length > limit;
        for (const line of all.slice(0, limit)) {
          candidateFiles.push(line);
        }
      }
    }

    const parsed = [];
    const nowMs = Date.now();
    for (const filePath of candidateFiles) {
      let raw = await host.readText(filePath).catch(() => null);
      if (!raw) {
        // Fallback for >1 MiB JSONL sessions exceeding Herdr's readTextFile cap: read bounded head + tail
        const sliceCmd = buildNodeHeadTailBytesCommand(filePath, 65536);
        const sliceRes = await host.execCmd(sliceCmd.command, sliceCmd.args, { timeout: 3000 }).catch(() => null);
        if (sliceRes?.code === 0 && sliceRes.stdout) {
          raw = sliceRes.stdout;
        }
      }
      if (!raw) continue;
      const summary = parseSessionSummary(raw, filePath, { nowMs });
      if (summary) parsed.push(summary);
    }
    return { items: parsed, hasMore };
  }

  loadSessionsList(agentDir, cwd, scope, cx, machine = null) {
    const hostMachine = typeof machine === "string" && machine.trim() ? machine.trim() : null;
    const baseRoot = agentDir || (hostMachine ? this.getFeedBucketForMachine(hostMachine).roots?.[0] : (this.roots?.[0] || `${home()}/.gentle-shell/agent`));
    if (!baseRoot) return;
    const reqKey = `${hostMachine ?? "local"}|${baseRoot.replace(/\/+$/, "")}/sessions|${cwd || ""}|${scope}`;
    this.sessionsKey = reqKey;
    this.sessionsLoading = true;
    this.sessionsError = null;
    cx.notify();

    cx.spawn(async (cx) => {
      try {
        const { items, hasMore } = await this.fetchSessionFiles(baseRoot, cwd, scope, SESSIONS_PAGE_SIZE, hostMachine);
        if (this.sessionsKey === reqKey) {
          this.sessionsList = items;
          this.sessionsHasMore = hasMore;
          this.sessionsError = null;
        }
      } catch (err) {
        if (this.sessionsKey === reqKey) {
          this.sessionsError = String(err?.message ?? err ?? "Error leyendo sesiones");
        }
      } finally {
        if (this.sessionsKey === reqKey) {
          this.sessionsLoading = false;
          cx.notify();
        }
      }
    });
  }

  loadModalSessions(cx) {
    const sm = this.sessionsModal;
    if (!sm) return;
    const reqToken = `${sm.scope}|${sm.limit}|${Date.now()}`;
    sm.reqToken = reqToken;
    sm.loading = true;
    sm.error = null;
    cx.notify();

    cx.spawn(async (cx) => {
      try {
        const { items, hasMore } = await this.fetchSessionFiles(sm.agentDir, sm.cwd, sm.scope, sm.limit, sm.machine ?? null);
        if (sm.reqToken === reqToken) {
          sm.sessions = items;
          sm.hasMore = hasMore;
          sm.error = null;
        }
      } catch (err) {
        if (sm.reqToken === reqToken) {
          sm.error = String(err?.message ?? err ?? "Error leyendo sesiones");
        }
      } finally {
        if (sm.reqToken === reqToken) {
          sm.loading = false;
          cx.notify();
        }
      }
    });
  }

  openSessionsModal(agentDir, cwd, activeSessionId, machine = null) {
    const hostMachine = typeof machine === "string" && machine.trim() ? machine.trim() : null;
    const liveIds = this.getFeedBucketForMachine(hostMachine).snapshots.map((s) => s.identity?.sessionId).filter(Boolean);
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: "thiscloud-sessions-modal",
      props: {
        inspectSessions: {
          agentDir,
          cwd,
          machine: hostMachine,
          activeSessionId,
          liveSessionIds: liveIds,
          scope: this.sessionsScope,
        },
      },
    });
  }

  resolveSessionCliBin(hintPath = "", machine = null) {
    const p = typeof hintPath === "string" ? hintPath : "";
    if (p.includes("/.pi/agent/")) return "pi";
    const roots = machine ? this.getFeedBucketForMachine(machine).roots : this.roots;
    const firstRoot = roots?.[0] ?? "";
    if (firstRoot.endsWith("/.pi/agent")) return "pi";
    return "gentle-shell";
  }

  handleNewSession(folder, machine = null) {
    const argv = buildNewSessionArgv(this.resolveSessionCliBin("", machine));
    run("tab.new", {
      ...(folder ? { folder } : {}),
      argv,
      focus: true,
    });
  }

  openFirstSessionMatch(sm, cx) {
    if (!sm) return;
    const matched = filterAndSortSessions(sm.sessions, {
      query: sm.searchQuery,
      activeSessionId: sm.activeSessionId,
    });
    const first = matched.find((s) => !s.isActive) ?? matched[0];
    if (first && !first.isActive) {
      this.handleResumeSession(first, "resume", sm.machine ?? null);
      closeOverlay(props().overlay);
    }
    cx.notify();
  }

  handleResumeSession(session, mode, machine = null) {
    if (!session?.filePath) return;
    const argv = buildResumeSessionArgv(session.filePath, mode, this.resolveSessionCliBin(session.filePath, machine));
    if (!argv) return;
    const tabTitle = (session.displayTitle || session.shortId || "Gentle Shell").slice(0, 48);
    run("tab.new", {
      name: mode === "fork" ? `Fork · ${tabTitle}` : tabTitle,
      ...(session.cwd ? { folder: session.cwd } : {}),
      argv,
      focus: true,
    });
  }

  async trashSessionFile(session, liveSessionIds, machine = null) {
    const guard = canTrashSession(session, liveSessionIds);
    if (!guard.allowed) {
      throw new Error(guard.reason || "Sesión protegida");
    }
    const host = this.getHostTransport(machine);
    const platOpts = host.isRemote
      ? { isWindows: isWindowsPath(session.filePath), isMac: false }
      : this.getPlatformEnv();
    const trashCmd = buildMoveToTrashCommand(session.filePath, platOpts);
    const res = await host.execCmd(trashCmd.command, trashCmd.args, { timeout: 5000 });
    if (res.code !== 0) {
      throw new Error((res.stderr || "").trim() || "No se pudo mover la sesión a la papelera");
    }
  }

  confirmTrashSession(session, liveSessionIds, cx, machine = null) {
    this.confirmingTrashSession = null;
    cx.notify();
    const hostMachine = machine ?? readFocusedContext()?.machine ?? null;
    cx.spawn(async (cx) => {
      try {
        await this.trashSessionFile(session, liveSessionIds, hostMachine);
        this.sessionsList = this.sessionsList.filter((s) => s.id !== session.id);
        this.sessionsError = null;
      } catch (err) {
        this.sessionsError = String(err?.message ?? err ?? "Error moviendo sesión a la papelera");
      } finally {
        cx.notify();
      }
    });
  }

  confirmModalTrashSession(session, cx) {
    const sm = this.sessionsModal;
    if (!sm || !session) return;
    sm.confirmingTrash = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await this.trashSessionFile(session, sm.liveSessionIds, sm.machine ?? null);
        sm.sessions = sm.sessions.filter((s) => s.id !== session.id);
        sm.error = null;
      } catch (err) {
        sm.error = String(err?.message ?? err ?? "Error moviendo sesión a la papelera");
      } finally {
        cx.notify();
      }
    });
  }

  confirmModalRenameSession(cx) {
    const sm = this.sessionsModal;
    const sess = sm?.renamingSession;
    if (!sm || !sess || !sess.filePath) return;
    const record = buildSessionRenameRecord(sm.renameInput.value(), sess.lastEntryId);
    if (!record) {
      sm.renameError = "Ingresá un nombre válido";
      cx.notify();
      return;
    }
    sm.renamingSession = null;
    sm.renameError = null;
    cx.notify();
    const host = this.getHostTransport(sm.machine ?? null);
    cx.spawn(async (cx) => {
      try {
        const appendCmd = buildNodeAppendLineCommand(sess.filePath, JSON.stringify(record));
        const res = await host.execCmd(appendCmd.command, appendCmd.args, { timeout: 4000 });
        if (res.code !== 0) throw new Error((res.stderr || "").trim() || "No se pudo guardar el nombre");
        sm.sessions = sm.sessions.map((s) =>
          s.id === sess.id
            ? { ...s, name: record.name, isNamed: true, displayTitle: record.name, lastEntryId: record.id }
            : s,
        );
        sm.error = null;
      } catch (err) {
        sm.error = String(err?.message ?? err ?? "Error renombrando sesión");
      } finally {
        cx.notify();
      }
    });
  }

  handleFloatingWindowToggleExpand(winState, preset, cx) {
    if (!winState || !preset) return;
    const next = computeToggledFloatingWindowSize(winState, preset);
    winState.width = next.width;
    winState.height = next.height;
    winState.restoreSize = next.restoreSize;
    saveFloatingWindowSize(preset, winState.width, winState.height);
    cx.notify();
  }

  handleFloatingWindowResizeStart(winState, axis, event, cx) {
    if (!winState || !event?.position) return;
    winState.resize = {
      axis,
      startX: event.position.x,
      startY: event.position.y,
      startWidth: winState.width,
      startHeight: winState.height,
    };
    winState.restoreSize = null;
    cx.notify();
  }

  handleFloatingWindowResizeMove(winState, preset, event, cx) {
    if (!winState?.resize || !preset || !event?.position) return;
    const { dx, dy } = computeZoomAdjustedDelta(
      event.position,
      { x: winState.resize.startX, y: winState.resize.startY },
      readHerdrZoom(settings()),
    );
    const next = computeResizedFloatingWindowSize(
      { width: winState.resize.startWidth, height: winState.resize.startHeight },
      dx,
      dy,
      winState.resize.axis,
      preset,
    );
    if (next.width !== winState.width || next.height !== winState.height) {
      winState.width = next.width;
      winState.height = next.height;
      cx.notify();
    }
  }

  handleFloatingWindowResizeEnd(winState, preset, cx) {
    if (!winState?.resize || !preset) return;
    winState.resize = null;
    saveFloatingWindowSize(preset, winState.width, winState.height);
    cx.notify();
  }

  handleSessionsModalToggleExpand(cx) {
    const sm = this.sessionsModal;
    if (!sm) return;
    const isExpanded = Boolean(sm.restoreSize)
      || (sm.width >= SESSIONS_MODAL_SIZE_LIMITS.expandedWidth && sm.height >= SESSIONS_MODAL_SIZE_LIMITS.expandedHeight);
    if (isExpanded) {
      const target = sm.restoreSize ?? {
        width: SESSIONS_MODAL_SIZE_LIMITS.defaultWidth,
        height: SESSIONS_MODAL_SIZE_LIMITS.defaultHeight,
      };
      sm.width = target.width;
      sm.height = target.height;
      sm.restoreSize = null;
    } else {
      sm.restoreSize = { width: sm.width, height: sm.height };
      sm.width = SESSIONS_MODAL_SIZE_LIMITS.expandedWidth;
      sm.height = SESSIONS_MODAL_SIZE_LIMITS.expandedHeight;
    }
    saveSessionsModalSize(sm.width, sm.height);
    cx.notify();
  }

  handleSessionsModalResizeStart(axis, event, cx) {
    const sm = this.sessionsModal;
    if (!sm || !event?.position) return;
    sm.resize = {
      axis,
      startX: event.position.x,
      startY: event.position.y,
      startWidth: sm.width,
      startHeight: sm.height,
    };
    sm.restoreSize = null;
    cx.notify();
  }

  handleSessionsModalResizeMove(event, cx) {
    const sm = this.sessionsModal;
    if (!sm?.resize || !event?.position) return;
    const { dx, dy } = computeZoomAdjustedDelta(
      event.position,
      { x: sm.resize.startX, y: sm.resize.startY },
      readHerdrZoom(settings()),
    );
    const next = computeResizedSessionsModalSize(
      { width: sm.resize.startWidth, height: sm.resize.startHeight },
      dx,
      dy,
      sm.resize.axis,
    );
    if (next.width !== sm.width || next.height !== sm.height) {
      sm.width = next.width;
      sm.height = next.height;
      cx.notify();
    }
  }

  handleSessionsModalResizeEnd(cx) {
    const sm = this.sessionsModal;
    if (!sm?.resize) return;
    sm.resize = null;
    saveSessionsModalSize(sm.width, sm.height);
    cx.notify();
  }

  startRenameSession(session, cx) {
    if (!session) return;
    this.confirmingTrashSession = null;
    this.renamingSession = session;
    this.renameSessionError = null;
    this.renameSessionInput.set_value(session.name || session.displayTitle || "");
    this.renameSessionInput.focus();
    cx.notify();
  }

  confirmRenameSession(cx) {
    const sess = this.renamingSession;
    if (!sess || !sess.filePath) return;
    const newName = this.renameSessionInput.value();
    const record = buildSessionRenameRecord(newName, sess.lastEntryId);
    if (!record) {
      this.renameSessionError = "Ingresá un nombre válido";
      cx.notify();
      return;
    }

    this.renamingSession = null;
    this.renameSessionError = null;
    cx.notify();

    const host = this.getHostTransport(readFocusedContext()?.machine ?? null);
    cx.spawn(async (cx) => {
      try {
        const appendCmd = buildNodeAppendLineCommand(sess.filePath, JSON.stringify(record));
        const res = await host.execCmd(appendCmd.command, appendCmd.args, { timeout: 4000 });
        if (res.code !== 0) {
          throw new Error((res.stderr || "").trim() || "No se pudo guardar el nombre");
        }
        // Update in-memory list immediately for snappy feedback
        this.sessionsList = this.sessionsList.map((s) =>
          s.id === sess.id
            ? { ...s, name: record.name, isNamed: true, displayTitle: record.name, lastEntryId: record.id }
            : s,
        );
        this.sessionsError = null;
      } catch (err) {
        this.sessionsError = String(err?.message ?? err ?? "Error renombrando sesión");
      } finally {
        cx.notify();
      }
    });
  }

  setSessionCopied(sessionId, text, cx) {
    if (!text) return;
    cx.write_to_clipboard(text);
    this.sessionsCopiedId = sessionId;
    this.sessionsCopiedTimer?.cancel?.();
    this.sessionsCopiedTimer = cx.timer.after(COPY_FEEDBACK_MS, (cx) => {
      if (this.sessionsCopiedId === sessionId) {
        this.sessionsCopiedId = null;
        this.sessionsCopiedTimer = null;
        cx.notify();
      }
    });
    cx.notify();
  }

  openSessionContextMenu(session, event, cx, modalRef = null) {
    if (!session) return;
    const hostMachine = modalRef ? (modalRef.machine ?? null) : (readFocusedContext()?.machine ?? null);
    const liveIds = modalRef
      ? modalRef.liveSessionIds
      : new Set(this.getFeedBucketForMachine(hostMachine).snapshots.map((s) => s.identity?.sessionId).filter(Boolean));
    const trashCheck = canTrashSession(session, liveIds);
    const items = [
      { id: "resume", label: "Reanudar en nueva pestaña", disabled: session.isActive },
      { id: "fork", label: "Forkear en nueva pestaña" },
      { separator: true },
      { id: "rename", label: "Renombrar sesión" },
      { separator: true },
      { id: "copy-id", label: "Copiar ID de sesión" },
      { id: "copy-path", label: "Copiar ruta del archivo .jsonl" },
      { separator: true },
      { id: "trash", label: "Mover a la papelera", danger: true, disabled: !trashCheck.allowed },
    ];
    this.openFilesMenuPopup(items, (item, menuCx) => {
      if (item.id === "resume") this.handleResumeSession(session, "resume", hostMachine);
      else if (item.id === "fork") this.handleResumeSession(session, "fork", hostMachine);
      else if (item.id === "rename") {
        if (modalRef) {
          modalRef.confirmingTrash = null;
          modalRef.renamingSession = session;
          modalRef.renameError = null;
          modalRef.renameInput.set_value(session.name || session.displayTitle || "");
          modalRef.renameInput.focus();
          cx.notify();
        } else {
          this.startRenameSession(session, cx);
        }
      } else if (item.id === "trash" && trashCheck.allowed) {
        if (modalRef) {
          modalRef.renamingSession = null;
          modalRef.confirmingTrash = session;
          cx.notify();
        } else {
          this.renamingSession = null;
          this.confirmingTrashSession = session;
          cx.notify();
        }
      } else if (item.id === "copy-id") this.setSessionCopied(session.id, session.id, cx);
      else if (item.id === "copy-path") this.setSessionCopied(session.id, session.filePath, cx);
      menuCx.notify?.();
    }, { event, align: "right", placement: "below", gap: 4, minMargin: 8 });
  }

  handleCancelAgent(snapshot, agentId, cx) {
    if (!snapshot || !agentId || this.cancellingAgents.has(agentId)) return;
    this.cancellingAgents.add(agentId);
    const host = this.getHostTransport(snapshot?._machine ?? readFocusedContext()?.machine ?? null);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await dispatchCancelSubagent(snapshot, agentId, host.writeTextFileCompat);
      } finally {
        cx.timer.after(1500, (cx) => {
          this.cancellingAgents.delete(agentId);
          this.scheduleRefresh(cx, false);
          cx.notify();
        });
      }
    });
  }

  handleJobAction(snapshot, job, kind, cx) {
    const agentDir = snapshot?.identity?.agentDir;
    const sessionId = snapshot?.identity?.sessionId;
    if (!agentDir || !sessionId || !job?.id) return;
    const key = `${job.source || "gentle-pi"}:${job.id}`;
    if (this.jobPendingActions.has(key)) return;
    const host = this.getHostTransport(snapshot?._machine ?? readFocusedContext()?.machine ?? null);
    this.jobPendingActions.set(key, kind);
    cx.notify();
    cx.spawn(async (innerCx) => {
      try {
        await dispatchJobsAction(
          agentDir,
          sessionId,
          kind,
          { jobId: job.id, source: job.source || "gentle-pi" },
          { writeTextFile: host.writeTextFileCompat, readTextFile: host.readText, timeoutMs: 3000, intervalMs: 60, cx: innerCx },
        );
      } finally {
        innerCx.timer.after(350, (refreshCx) => {
          this.jobPendingActions.delete(key);
          this.scheduleRefresh(refreshCx, true);
          refreshCx.notify();
        });
      }
    });
  }

  handleInspectJob(snapshot, job) {
    if (!job?.id) return;
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: "thiscloud-job-inspector",
      props: {
        inspectJob: {
          machine: snapshot?._machine ?? readFocusedContext()?.machine ?? null,
          agentDir: snapshot?.identity?.agentDir ?? null,
          sessionId: snapshot?.identity?.sessionId ?? null,
          job: {
            id: job.id,
            source: job.source || "gentle-pi",
            sourceLabel: job.sourceLabel || job.source || "bash",
            kind: job.kind || "command",
            label: job.label || job.id,
            status: job.status || "running",
            paused: Boolean(job.paused),
            exitCode: job.exitCode ?? null,
            outputPath: job.outputPath ?? null,
            networkWarning: Boolean(job.networkWarning),
            timeoutWarning: Boolean(job.timeoutWarning),
            capabilities: job.capabilities || {
              inspectOutput: true,
              pause: false,
              resume: false,
              cancel: Boolean(job.isActive),
              rerun: true,
            },
          },
        },
      },
    });
  }

  scrollJobInspectorToEof(cx) {
    const ji = this.jobInspector;
    if (!ji || !ji.followTail || !this.scroll) return;
    try {
      this.scroll.scroll_to_bottom?.();
    } catch {
      // Ignore if handle was released.
    }
    if (checking() || !cx?.timer?.after) return;
    ji.scrollTimer?.cancel?.();
    ji.scrollTimer = cx.timer.after(30, () => {
      const cur = this.jobInspector;
      if (!cur || !cur.followTail || !this.scroll) return;
      cur.scrollTimer = null;
      try {
        this.scroll.scroll_to_bottom?.();
      } catch {
        // Ignore if handle was released.
      }
    });
  }

  loadJobInspectorOutput(cx, { silent = false } = {}) {
    const ji = this.jobInspector;
    if (!ji || !ji.agentDir || !ji.sessionId || !ji.job?.id) {
      if (ji) {
        ji.loading = false;
        cx.notify();
      }
      return;
    }
    if (ji.outputPollInFlight) return;
    ji.outputPollInFlight = true;
    if (!silent) {
      ji.loading = true;
      cx.notify();
    }
    const host = this.getHostTransport(ji.machine ?? null);
    cx.spawn(async (innerCx) => {
      try {
        let nextOutputText = null;
        let nextOutputPath = this.jobInspector?.outputPath || ji.job?.outputPath || null;
        let nextTruncated = Boolean(this.jobInspector?.truncated);

        // Fast direct live stream path when outputPath is already known on silent ticks.
        if (silent && nextOutputPath && (ji.job.source || "gentle-pi") !== "transcribe") {
          const directRaw = await host.readText(nextOutputPath).catch(() => null);
          if (typeof directRaw === "string") {
            const clean = directRaw.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r/g, "");
            const lines = clean.split("\n");
            if (lines.length > 240) {
              nextTruncated = true;
              nextOutputText = lines.slice(-240).join("\n");
            } else {
              nextTruncated = false;
              nextOutputText = clean;
            }
          }
        }

        if (nextOutputText === null) {
          const res = await dispatchJobsAction(
            ji.agentDir,
            ji.sessionId,
            "inspect_output",
            { jobId: ji.job.id, source: ji.job.source || "gentle-pi" },
            { writeTextFile: host.writeTextFileCompat, readTextFile: host.readText, timeoutMs: 2200, intervalMs: 60, cx: innerCx },
          );
          if (this._closed || !this.jobInspector) return;
          if (res.ok && res.result) {
            nextOutputText = typeof res.result.outputText === "string"
              ? res.result.outputText.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r/g, "")
              : "";
            if (res.result.outputPath) nextOutputPath = res.result.outputPath;
            nextTruncated = Boolean(res.result.truncated);
            if (res.result.status) {
              this.jobInspector.job = {
                ...this.jobInspector.job,
                status: res.result.status,
                paused: res.result.status === "paused",
              };
            }
          } else if (nextOutputPath) {
            const fallbackRaw = await host.readText(nextOutputPath).catch(() => null);
            if (typeof fallbackRaw === "string") {
              nextOutputText = fallbackRaw.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r/g, "");
            }
          }
        }
        if (this._closed || !this.jobInspector) return;

        // Also refresh live job capabilities from thiscloud-jobs/<slug>.json or transcribe status JSON.
        let prevStatusKey = `${this.jobInspector.job?.status || ""}|${this.jobInspector.job?.paused ? 1 : 0}|${JSON.stringify(this.jobInspector.job?.capabilities || {})}`;
        if ((ji.job.source || "gentle-pi") === "transcribe") {
          const safeTrSlug = String(ji.sessionId).trim().replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "global";
          const safeJobId = String(ji.job.id).trim().replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
          const trRaw = await host.readText(`${ji.agentDir.replace(/\/+$/, "")}/desktop/thiscloud-transcribe/${safeTrSlug}/${safeJobId}.json`).catch(() => null);
          const parsedTr = parseTranscribeJobState(trRaw);
          if (parsedTr && this.jobInspector) {
            const [normalizedTr] = normalizeTranscribeJobs([parsedTr]);
            if (normalizedTr) {
              this.jobInspector.job = { ...this.jobInspector.job, ...normalizedTr };
              if (normalizedTr.outputPath) nextOutputPath = normalizedTr.outputPath;
            }
          }
        } else {
          const slug = desktopSessionSlug(ji.sessionId);
          const stateRaw = slug ? await host.readText(`${ji.agentDir.replace(/\/+$/, "")}/desktop/thiscloud-jobs/${slug}.json`).catch(() => null) : null;
          const parsedState = parseJobsStateSnapshot(stateRaw);
          const liveMatch = parsedState?.jobs?.find((entry) => entry.id === ji.job.id && entry.source === (ji.job.source || "gentle-pi"));
          if (liveMatch && this.jobInspector) {
            this.jobInspector.job = { ...this.jobInspector.job, ...liveMatch };
            if (liveMatch.outputPath) nextOutputPath = liveMatch.outputPath;
          }
        }
        if (this._closed || !this.jobInspector) return;

        const nextStatusKey = `${this.jobInspector.job?.status || ""}|${this.jobInspector.job?.paused ? 1 : 0}|${JSON.stringify(this.jobInspector.job?.capabilities || {})}`;
        const resolvedText = typeof nextOutputText === "string" ? nextOutputText : this.jobInspector.outputText;
        const nextOutKey = `${resolvedText.length}|${resolvedText.slice(-160)}|${nextTruncated ? 1 : 0}|${nextOutputPath || ""}`;
        const outputChanged = nextOutKey !== this.jobInspector.outputLastKey;
        if (outputChanged || nextStatusKey !== prevStatusKey || this.jobInspector.loading) {
          this.jobInspector.outputLastKey = nextOutKey;
          this.jobInspector.outputText = resolvedText;
          this.jobInspector.outputPath = nextOutputPath;
          this.jobInspector.truncated = nextTruncated;
          this.jobInspector.loading = false;
          innerCx.notify();
          if (outputChanged && this.jobInspector.followTail && resolvedText) {
            this.scrollJobInspectorToEof(innerCx);
          }
        }
      } finally {
        if (!this._closed && this.jobInspector) {
          this.jobInspector.outputPollInFlight = false;
          if (this.jobInspector.loading) {
            this.jobInspector.loading = false;
            innerCx.notify();
          }
        }
      }
    });
  }

  handleJobInspectorAction(kind, cx) {
    const ji = this.jobInspector;
    if (!ji || ji.actionPending || !ji.agentDir || !ji.sessionId || !ji.job?.id) return;
    ji.actionPending = true;
    ji.actionNotice = null;
    cx.notify();
    const host = this.getHostTransport(ji.machine ?? null);
    cx.spawn(async (innerCx) => {
      try {
        const res = await dispatchJobsAction(
          ji.agentDir,
          ji.sessionId,
          kind,
          { jobId: ji.job.id, source: ji.job.source || "gentle-pi" },
          { writeTextFile: host.writeTextFileCompat, readTextFile: host.readText, timeoutMs: 3000, intervalMs: 60, cx: innerCx },
        );
        if (this._closed || !this.jobInspector) return;
        const labels = {
          pause_job: "Job pausado (SIGSTOP) y agente notificado.",
          resume_job: "Job reanudado (SIGCONT) y agente notificado.",
          cancel_job: "Cancelación enviada y agente notificado.",
          rerun_job: ji.job.source === "transcribe" ? "Transcripción relanzada y agente notificado." : "Solicitud de relanzado enviada al agente.",
        };
        this.jobInspector.actionNotice = res.ok
          ? (labels[kind] || "Acción aplicada.")
          : `No se pudo completar (${res.error || "timeout"}).`;
        this.jobInspector.noticeTimer?.cancel?.();
        this.jobInspector.noticeTimer = innerCx.timer.after(4000, (tCx) => {
          if (this.jobInspector) {
            this.jobInspector.actionNotice = null;
            this.jobInspector.noticeTimer = null;
            tCx.notify();
          }
        });
      } finally {
        if (!this._closed && this.jobInspector) {
          this.jobInspector.actionPending = false;
          if (kind === "rerun_job" || kind === "resume_job") {
            this.ensureJobInspectorPolling(innerCx);
          }
          this.loadJobInspectorOutput(innerCx, { silent: true });
          innerCx.notify();
        }
      }
    });
  }

  setJobInspectorCopied(kind, text, cx) {
    const ji = this.jobInspector;
    if (!ji || typeof text !== "string" || !text) return;
    cx.write_to_clipboard(text);
    ji.copiedKind = kind;
    ji.copiedTimer?.cancel?.();
    ji.copiedTimer = cx.timer.after(COPY_FEEDBACK_MS, (innerCx) => {
      if (ji.copiedKind === kind) {
        ji.copiedKind = null;
        ji.copiedTimer = null;
        innerCx.notify();
      }
    });
    cx.notify();
  }

  handleJobInspectorToggleExpand(cx) {
    const ji = this.jobInspector;
    if (!ji) return;
    if (ji.restoreSize) {
      ji.width = ji.restoreSize.width;
      ji.height = ji.restoreSize.height;
      ji.restoreSize = null;
    } else {
      ji.restoreSize = { width: ji.width, height: ji.height };
      const maxW = Math.max(920, (window()?.bounds?.width ?? 1280) - 48);
      const maxH = Math.max(660, (window()?.bounds?.height ?? 860) - 48);
      const next = clampJobInspectorSize(maxW, maxH, maxW + 36, maxH + 36);
      ji.width = next.width;
      ji.height = next.height;
    }
    saveJobInspectorSize(ji.width, ji.height);
    cx.notify();
  }

  handleJobInspectorResizeStart(edge, e, cx) {
    const ji = this.jobInspector;
    if (!ji) return;
    ji.resize = {
      edge,
      startX: e?.x ?? e?.position?.x ?? 0,
      startY: e?.y ?? e?.position?.y ?? 0,
      startW: ji.width,
      startH: ji.height,
    };
    cx.notify();
  }

  handleJobInspectorResizeMove(e, cx) {
    const ji = this.jobInspector;
    if (!ji?.resize) return;
    const curX = e?.x ?? e?.position?.x ?? ji.resize.startX;
    const curY = e?.y ?? e?.position?.y ?? ji.resize.startY;
    const zoom = readHerdrZoom(settings());
    const dx = computeZoomAdjustedDelta(curX - ji.resize.startX, zoom);
    const dy = computeZoomAdjustedDelta(curY - ji.resize.startY, zoom);
    const next = computeResizedJobInspectorSize({
      startW: ji.resize.startW,
      startH: ji.resize.startH,
      dx,
      dy,
      edge: ji.resize.edge,
    });
    ji.width = next.width;
    ji.height = next.height;
    ji.restoreSize = null;
    cx.notify();
  }

  handleJobInspectorResizeEnd(cx) {
    const ji = this.jobInspector;
    if (!ji?.resize) return;
    ji.resize = null;
    saveJobInspectorSize(ji.width, ji.height);
    cx.notify();
  }

  handleRefreshUsage(snapshot, provider, cx) {
    if (!snapshot || this.refreshingUsage) return;
    this.refreshingUsage = true;
    const host = this.getHostTransport(snapshot?._machine ?? readFocusedContext()?.machine ?? null);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await dispatchRefreshUsage(snapshot, provider, host.writeTextFileCompat);
      } finally {
        cx.timer.after(2200, (cx) => {
          this.refreshingUsage = false;
          this.scheduleRefresh(cx, false);
          cx.notify();
        });
      }
    });
  }

  ensureJobInspectorPolling(cx) {
    if (checking() || this._closed || !this.jobInspector || this.jobInspector.pollTimer) return;
    this.jobInspector.pollTimer = this.trackTimer(cx.timer.every(500, (innerCx) => {
      if (this._closed || !this.jobInspector || window()?.visible === false) return;
      if (isJobTerminalState(this.jobInspector.job?.status)) {
        this.jobInspector.pollTimer = this.cancelTimer(this.jobInspector.pollTimer);
        return;
      }
      this.loadJobInspectorOutput(innerCx, { silent: true });
    }));
  }

  ensureWatchers(roots, cx, liveRoots = null) {
    if (SHARED_FEED_CACHE.watcherOwner && !SHARED_FEED_CACHE.watcherOwner._closed && SHARED_FEED_CACHE.watcherOwner !== this) {
      return;
    }
    SHARED_FEED_CACHE.watcherOwner = this;
    const activeRootsSet = liveRoots instanceof Set ? liveRoots : null;
    const wanted = new Map();
    for (const root of roots) {
      wanted.set(`${root}/desktop/sessions`, "sessions");
      if (!activeRootsSet || activeRootsSet.has(root)) {
        wanted.set(`${root}/desktop/bridge`, "bridge");
        wanted.set(`${root}/desktop/thiscloud-mcp`, "mcp");
        wanted.set(`${root}/desktop/thiscloud-jobs`, "jobs");
        wanted.set(`${root}/desktop/thiscloud-transcribe`, "transcribe");
        wanted.set(`${root}/desktop/thiscloud-statuses`, "statuses");
        wanted.set(`${root}/desktop/thiscloud-commands`, "commands");
      }
    }
    for (const [dir, handle] of SHARED_FEED_CACHE.watchers) {
      if (!wanted.has(dir)) {
        handle.cancel?.();
        SHARED_FEED_CACHE.watchers.delete(dir);
      }
    }
    for (const [dir, source] of wanted.entries()) {
      if (SHARED_FEED_CACHE.watchers.has(dir)) continue;
      const entry = { active: true, ready: false, pending: null, cancel: () => { entry.active = false; entry.pending?.cancel?.(); } };
      SHARED_FEED_CACHE.watchers.set(dir, entry);
      cx.spawn(async (innerCx) => {
        try {
          // Only allocate an inotify FD when the directory actually exists on disk.
          const probe = await readdir(dir).catch(() => null);
          if (!Array.isArray(probe) || !entry.active || this._closed || SHARED_FEED_CACHE.watchers.get(dir) !== entry) {
            if (SHARED_FEED_CACHE.watchers.get(dir) === entry) SHARED_FEED_CACHE.watchers.delete(dir);
            this.ensureSharedPollCoordinator();
            return;
          }
          entry.ready = true;
          this.ensureSharedPollCoordinator();
          while (entry.active && !this._closed && SHARED_FEED_CACHE.watchers.get(dir) === entry) {
            entry.pending = watchFolder(dir);
            const changed = await entry.pending;
            if (!entry.active || this._closed || SHARED_FEED_CACHE.watchers.get(dir) !== entry) break;
            if (Array.isArray(changed) && changed.length > 0) {
              this.scheduleRefresh(innerCx, false, { fromWatcher: true, source });
            }
          }
        } catch {
          if (SHARED_FEED_CACHE.watchers.get(dir) === entry) SHARED_FEED_CACHE.watchers.delete(dir);
          this.ensureSharedPollCoordinator();
        }
      });
    }
    this.ensureSharedPollCoordinator();
  }

  async resolveAlivePids(pids) {
    const unique = [...new Set(pids.filter((p) => Number.isInteger(p) && p > 0))];
    if (!unique.length) return null;
    const now = Date.now();
    if (
      !shouldRefreshPidCache({
        pids: unique,
        cacheMap: SHARED_FEED_CACHE.pidAlive,
        checkedAt: SHARED_FEED_CACHE.pidCheckedAt,
        now,
        ttlMs: PID_CACHE_TTL_MS,
      })
    ) {
      return SHARED_FEED_CACHE.pidAlive;
    }

    if (SHARED_FEED_CACHE.pidInFlight) {
      await SHARED_FEED_CACHE.pidInFlight;
      if (
        !shouldRefreshPidCache({
          pids: unique,
          cacheMap: SHARED_FEED_CACHE.pidAlive,
          checkedAt: SHARED_FEED_CACHE.pidCheckedAt,
          now: Date.now(),
          ttlMs: PID_CACHE_TTL_MS,
        })
      ) {
        return SHARED_FEED_CACHE.pidAlive;
      }
    }

    const toCheck = now - SHARED_FEED_CACHE.pidCheckedAt >= PID_CACHE_TTL_MS
      ? unique
      : unique.filter((p) => !SHARED_FEED_CACHE.pidAlive.has(p));
    if (!toCheck.length) return SHARED_FEED_CACHE.pidAlive;

    const runCheck = (async () => {
      try {
        const aliveCmd = buildNodeAlivePidsCommand(toCheck);
        const res = await exec(aliveCmd.command, aliveCmd.args, { timeout: 3000 });
        if (res.code === 0) {
          const alive = new Set(
            (res.stdout ?? "")
              .split(/\s+/)
              .map((tok) => Number.parseInt(tok, 10))
              .filter((n) => Number.isInteger(n) && n > 0),
          );
          const fresh = new Map(toCheck.map((p) => [p, alive.has(p)]));
          if (now - SHARED_FEED_CACHE.pidCheckedAt >= PID_CACHE_TTL_MS) {
            SHARED_FEED_CACHE.pidAlive = fresh;
            SHARED_FEED_CACHE.pidCheckedAt = Date.now();
          } else {
            SHARED_FEED_CACHE.pidAlive = mergePidCache(SHARED_FEED_CACHE.pidAlive, fresh);
            if (SHARED_FEED_CACHE.pidCheckedAt <= 0) SHARED_FEED_CACHE.pidCheckedAt = Date.now();
          }
          return SHARED_FEED_CACHE.pidAlive;
        }
      } catch {
        // Fail open if process liveness check is unavailable: treat snapshots as live.
      }
      return null;
    })();

    SHARED_FEED_CACHE.pidInFlight = runCheck;
    try {
      return await runCheck;
    } finally {
      if (SHARED_FEED_CACHE.pidInFlight === runCheck) {
        SHARED_FEED_CACHE.pidInFlight = null;
      }
    }
  }

  async fetchTerminalMeta(terminal) {
    if (!terminal) return null;
    try {
      const res = await hc(["get", terminal, "--json"]);
      if (res.code !== 0 || !res.stdout) return null;
      const info = JSON.parse(res.stdout);
      const meta = {
        terminalPid: typeof info?.pid === "number" ? info.pid : null,
        foregroundPid: typeof info?.foreground?.pid === "number" ? info.foreground.pid : null,
        cwd: typeof info?.foreground?.cwd === "string" ? info.foreground.cwd : (typeof info?.cwd === "string" ? info.cwd : null),
        fetchedAt: Date.now(),
      };
      this.terminalMeta.set(terminal, meta);
      return meta;
    } catch {
      return null;
    }
  }

  async resolveOddTaskFileForSnapshot(snapshot) {
    const cwd = snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? snapshot?.identity?.cwd;
    const items = snapshot?.todo?.items;
    if (!cwd || !Array.isArray(items) || !items.length) return null;

    const signature = `${cwd}|${items.map((i) => i?.title ?? "").join("|")}`;
    const cached = this.oddFileCache.get(snapshot.identity.sessionId);
    if (cached && cached.signature === signature) return cached.path;

    const oddDir = `${cwd.replace(/\/+$/, "")}/odd/tasks`;
    let names = [];
    try {
      names = (await readdir(oddDir)).filter((n) => n.endsWith(".md")).slice(0, 20);
    } catch {
      names = [];
    }

    const candidates = [];
    for (const name of names) {
      const fullPath = `${oddDir}/${name}`;
      const content = await readTextFile(fullPath).catch(() => null);
      if (typeof content === "string") candidates.push({ path: fullPath, content });
    }

    const matched = matchOddTaskFile(items, candidates);
    this.oddFileCache.set(snapshot.identity.sessionId, { signature, path: matched });
    return matched;
  }

  async loadHistoricalGentleTasks(snapshot) {
    const agentDir = snapshot?.identity?.agentDir;
    const sessionId = typeof snapshot?.identity?.sessionId === "string"
      ? snapshot.identity.sessionId.trim()
      : "";
    if (!agentDir || !sessionId) return [];

    const cacheKey = `${agentDir}|${sessionId}`;
    const cached = this.historyCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 15_000) return cached.items;

    const tasksDir = `${agentDir.replace(/\/+$/, "")}/gentle-agents/tasks`;
    let names = [];
    try {
      names = (await readdir(tasksDir)).filter((n) => n.endsWith(".json")).sort().reverse().slice(0, 60);
    } catch {
      names = [];
    }

    const matched = [];
    for (const name of names) {
      const fullPath = `${tasksDir}/${name}`;
      const raw = await readTextFile(fullPath).catch(() => null);
      if (!raw) continue;
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
      const task = parsed?.task;
      if (!task || typeof task.id !== "string") continue;
      if (!matchesSessionHistoricalTask(task, sessionId)) continue;
      const threadSummary = parseGentleAgentTask(raw);
      matched.push({
        id: task.id,
        parentSessionId: task.parentSessionId,
        agent: task.agent,
        label: task.label ?? task.explicitLabel ?? null,
        status: task.status,
        model: task.model ?? null,
        thinking: task.thinking ?? null,
        startedAt: task.startedAt ?? task.createdAt ?? null,
        endedAt: task.endedAt ?? null,
        prompt: threadSummary.prompt,
        currentStep: threadSummary.currentStep,
        threadPath: fullPath,
      });
      if (matched.length >= 6) break;
    }

    this.historyCache.set(cacheKey, { at: Date.now(), items: matched });
    return matched;
  }

  async loadFallbackMcpServers(snapshot, targetCwd) {
    const agentDir = snapshot?.identity?.agentDir;
    const cwd = snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? snapshot?.identity?.cwd ?? targetCwd ?? "";
    if (!agentDir) return [];
    const cleanAgentDir = agentDir.replace(/\/+$/, "");
    const otherRoots = (Array.isArray(this.roots) ? this.roots : [])
      .map((r) => String(r || "").replace(/\/+$/, ""))
      .filter((r) => r && r !== cleanAgentDir);
    const cacheKey = `${cleanAgentDir}|${cwd}|${otherRoots.join(",")}`;
    const cached = this.mcpFallbackCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 15_000) return cached.items;

    const [globalRaw, projectRaw, ...otherRaws] = await Promise.all([
      readTextFile(`${cleanAgentDir}/mcp.json`).catch(() => null),
      cwd ? readTextFile(`${cwd.replace(/\/+$/, "")}/.pi/mcp.json`).catch(() => null) : Promise.resolve(null),
      ...otherRoots.map((root) =>
        readTextFile(`${root}/mcp.json`)
          .then((rawJson) => ({ rawJson, sourceLabel: root.includes("gentle-shell-work") ? "Home: work" : "Catálogo" }))
          .catch(() => null),
      ),
    ]);
    const items = parseMcpConfigFallback(globalRaw, projectRaw, otherRaws.filter(Boolean));
    this.mcpFallbackCache.set(cacheKey, { at: Date.now(), items });
    return items;
  }

  getMcpInspectorServers(modal) {
    const built = buildMcpServersCardModel(modal.companion, modal.fallbackServers, {
      mcpState: modal.mcpState,
      showDisabled: true,
    });
    return built.allServers;
  }

  syncMcpInspectorInputs(modal) {
    if (!modal) return;
    const allServers = this.getMcpInspectorServers(modal);
    const srv = allServers.find((s) => s.name === modal.serverName) ?? allServers[0] ?? null;
    if (!srv) return;
    if (!modal.serverName) modal.serverName = srv.name;
    const key = `${srv.name}|${srv.timeout}|${srv.description}`;
    if (modal.syncedServerKey === key) return;
    modal.syncedServerKey = key;
    modal.timeoutInput.set_value(String(srv.timeout ?? 60));
    modal.descriptionInput.set_value(srv.description ?? "");
  }

  refreshMcpInspectorState(cx) {
    const modal = this.mcpInspectorModal;
    if (!modal || !modal.agentDir || !modal.sessionId) return;
    const machine = modal.machine ?? modal.snapshot?._machine ?? null;
    const host = this.getHostTransport(machine);
    const mcpMap = machine
      ? this.getFeedBucketForMachine(machine).mcpStates
      : SHARED_FEED_CACHE.mcpStates;
    const slug = desktopSessionSlug(modal.sessionId);
    const cached = mcpMap?.get(modal.sessionId) ?? null;
    if (cached && cached.updatedAt !== modal.mcpState?.updatedAt) {
      modal.mcpState = cached;
      this.syncMcpInspectorInputs(modal);
      cx.notify();
    }
    if (!slug) return;
    const statePath = `${modal.agentDir.replace(/\/+$/, "")}/desktop/thiscloud-mcp/${slug}.json`;
    cx.spawn(async (innerCx) => {
      const raw = await host.readText(statePath).catch(() => null);
      if (typeof raw !== "string" || raw === modal.lastRawText) return;
      const parsed = parseMcpStateSnapshot(raw);
      if (parsed && this.mcpInspectorModal === modal) {
        modal.lastRawText = raw;
        modal.mcpState = parsed;
        if (mcpMap) mcpMap.set(parsed.sessionId, parsed);
        this.syncMcpInspectorInputs(modal);
        innerCx.notify();
      }
    });
  }

  openMcpInspectorModal(snapshot, server, companion, mcpState) {
    if (!snapshot) return;
    const machine = snapshot?._machine ?? readFocusedContext()?.machine ?? null;
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: "thiscloud-mcp-inspector",
      props: {
        inspectMcp: {
          snapshot,
          machine,
          sessionId: snapshot.identity?.sessionId ?? null,
          agentDir: snapshot.identity?.agentDir ?? null,
          serverName: server?.name ?? null,
          mcpState: mcpState ?? null,
          fallbackServers: machine ? [] : (this.fallbackMcpServers ?? []),
          companion: companion ?? null,
        },
      },
    });
  }

  handleMcpAction(snapshot, kind, args, cx, { serverName = null, successText = null, modal = null } = {}) {
    if (!snapshot) return;
    if (modal) {
      modal.busy = true;
      modal.errorMessage = null;
      modal.statusMessage = null;
    } else {
      this.mcpBusyServer = serverName;
      this.mcpErrorMessage = null;
      this.mcpStatusMessage = null;
    }
    cx.notify();

    const host = this.getHostTransport(snapshot?._machine ?? readFocusedContext()?.machine ?? null);
    cx.spawn(async (innerCx) => {
      try {
        const dispatched = await dispatchThiscloudMcpAction(snapshot, kind, args, host.writeTextFileCompat);
        if (!dispatched.ok) {
          const msg = `No se pudo enviar la acción MCP (${dispatched.reason || "error"}).`;
          if (modal) modal.errorMessage = msg;
          else this.mcpErrorMessage = msg;
          return;
        }
        const receipt = await waitForActionResult(dispatched.outboxPath, host.readText, {
          timeoutMs: resolveMcpActionTimeoutMs(kind),
          intervalMs: 60,
          cx: innerCx,
        });
        if (!receipt.ok && !receipt.timedOut) {
          const msg = receipt.error?.message || "No se pudo aplicar el cambio MCP en esta sesión.";
          if (modal) modal.errorMessage = msg;
          else this.mcpErrorMessage = msg;
        } else if (receipt.timedOut) {
          const msg = "La sesión no respondió a tiempo. Probá /reload si la extensión MCP no estaba cargada.";
          if (modal) modal.errorMessage = msg;
          else this.mcpErrorMessage = msg;
        } else {
          const msg = receipt.result?.message || successText || "Cambio aplicado en esta sesión.";
          if (modal) modal.statusMessage = msg;
          else this.mcpStatusMessage = msg;
        }
      } catch (err) {
        const msg = String(err?.message ?? err ?? "Error aplicando configuración MCP");
        if (modal) modal.errorMessage = msg;
        else this.mcpErrorMessage = msg;
      } finally {
        if (modal) {
          modal.busy = false;
          this.refreshMcpInspectorState(innerCx);
        } else {
          this.mcpBusyServer = null;
          SHARED_FEED_CACHE.lastMcpRefreshAt = 0;
          this.scheduleRefresh(innerCx, true);
        }
        innerCx.notify();
        innerCx.timer.after(2600, (laterCx) => {
          if (modal) {
            modal.statusMessage = null;
          } else {
            this.mcpStatusMessage = null;
          }
          laterCx.notify();
        });
      }
    });
  }

  scheduleRemoteRefresh(ctx, cx, forceMeta = false) {
    const machine = typeof ctx?.machine === "string" && ctx.machine.trim() ? ctx.machine.trim() : null;
    if (!machine || this._closed) return;
    if (!forceMeta && window()?.visible === false) return;

    let bucket = SHARED_FEED_CACHE.remoteByMachine.get(machine);
    if (!bucket) {
      bucket = {
        machine,
        homeDir: "",
        roots: [],
        snapshots: [],
        companions: new Map(),
        extensionStatuses: new Map(),
        commandsCatalogs: new Map(),
        mcpStates: new Map(),
        jobsStates: new Map(),
        transcribeBySession: new Map(),
        lastRefreshAt: 0,
        hasHeavy: false,
        inFlight: false,
        digest: "",
        error: null,
      };
      SHARED_FEED_CACHE.remoteByMachine.set(machine, bucket);
    }

    const now = Date.now();
    const includeHeavy = !this.composerMode;
    if (bucket.inFlight) {
      if (forceMeta || (includeHeavy && !bucket.hasHeavy)) {
        bucket.pendingForce = true;
        bucket.pendingHeavy = Boolean(bucket.pendingHeavy || includeHeavy);
      }
      return;
    }
    if (
      !forceMeta
      && bucket.lastRefreshAt > 0
      && now - bucket.lastRefreshAt < 2200
      && (!includeHeavy || bucket.hasHeavy)
    ) {
      return;
    }

    bucket.inFlight = true;
    bucket.pendingForce = false;
    const runHeavy = Boolean(includeHeavy || bucket.pendingHeavy);
    bucket.pendingHeavy = false;
    const targetTerminal = ctx.terminal ?? null;
    const existingMeta = targetTerminal ? this.terminalMeta.get(targetTerminal) : null;
    const needMeta = Boolean(targetTerminal && (forceMeta || !existingMeta || now - existingMeta.fetchedAt > 3000));

    cx.spawn(async (innerCx) => {
      try {
        const pollCmd = buildRemoteFeedPollCommand({ includeHeavy: runHeavy });
        const [pollRes] = await Promise.all([
          exec(pollCmd.command, pollCmd.args, { on: machine, timeout: 6500 }).catch((err) => ({
            code: 1,
            stdout: "",
            stderr: String(err?.message ?? err ?? "remote_exec_failed"),
          })),
          needMeta ? this.fetchTerminalMeta(targetTerminal).catch(() => null) : Promise.resolve(null),
        ]);

        const parsed = pollRes?.code === 0 ? parseRemoteFeedPollOutput(pollRes.stdout, machine) : null;
        if (parsed?.ok) {
          bucket.homeDir = parsed.homeDir;
          bucket.roots = parsed.roots;
          bucket.snapshots = parsed.snapshots;
          bucket.companions = parsed.companions;
          bucket.extensionStatuses = parsed.extensionStatuses;
          bucket.commandsCatalogs = parsed.commandsCatalogs;
          if (runHeavy) {
            bucket.mcpStates = parsed.mcpStates;
            bucket.jobsStates = parsed.jobsStates;
            bucket.transcribeBySession = parsed.transcribeBySession;
            bucket.hasHeavy = true;
          }
          bucket.digest = parsed.digest;
          bucket.error = null;
        } else {
          bucket.error = (pollRes?.stderr || "").trim() || "remote_poll_failed";
        }
        bucket.lastRefreshAt = Date.now();
      } finally {
        bucket.inFlight = false;
        innerCx.notify();
        if (bucket.pendingForce && !this._closed) {
          bucket.pendingForce = false;
          innerCx.timer.after(250, (laterCx) => {
            const latestCtx = readFocusedContext();
            if (latestCtx.machine === machine) {
              this.scheduleRemoteRefresh(latestCtx, laterCx, true);
            }
          });
        }
      }
    });
  }

  scheduleRefresh(cx, forceMeta, { fromWatcher = false, source = null } = {}) {
    if (this._closed) return;
    const ctx = readFocusedContext();
    if (ctx.machine) {
      this.scheduleRemoteRefresh(ctx, cx, Boolean(forceMeta));
      return;
    }
    const now = Date.now();
    const hasNonComposer = !this.composerMode || this.hasNonComposerSubscriber();
    const isHeavyWatcher = Boolean(fromWatcher && source && HEAVY_WATCHER_SOURCES.has(source));
    const isLightOnlyWatcher = Boolean(fromWatcher && source && !HEAVY_WATCHER_SOURCES.has(source));
    const wantsHeavy = hasNonComposer && (!isLightOnlyWatcher || SHARED_FEED_CACHE.lastMcpRefreshAt === 0);
    const hasWatchers = this.hasReadyWatchers();
    const effectiveHeavyTtlMs = hasWatchers ? DEFAULT_WATCHED_HEAVY_FEED_TTL_MS : DEFAULT_HEAVY_FEED_TTL_MS;
    const decision = decideRefreshAction({
      now,
      forceMeta: Boolean(forceMeta),
      includeHeavy: wantsHeavy,
      fromWatcher: Boolean(fromWatcher),
      inFlight: Boolean(SHARED_FEED_CACHE.inFlight || this.loading),
      lastRefreshAt: SHARED_FEED_CACHE.lastRefreshAt,
      lastHeavyRefreshAt: isHeavyWatcher ? 0 : SHARED_FEED_CACHE.lastMcpRefreshAt,
      minIntervalMs: DEFAULT_FEED_MIN_INTERVAL_MS,
      heavyTtlMs: effectiveHeavyTtlMs,
      trailingDebounceMs: DEFAULT_TRAILING_DEBOUNCE_MS,
    });

    if (decision.action === "defer_in_flight") {
      if (fromWatcher || forceMeta) {
        SHARED_FEED_CACHE.pendingTrailing = true;
        if (forceMeta) SHARED_FEED_CACHE.pendingForceMeta = true;
        if (isHeavyWatcher) {
          SHARED_FEED_CACHE.pendingSource = source;
        } else if (source && !SHARED_FEED_CACHE.pendingSource) {
          SHARED_FEED_CACHE.pendingSource = source;
        }
      }
      this.syncFieldsFromSharedFeed();
      if (shouldNotifyViewForFeedVersion(this._lastFeedVersion, SHARED_FEED_CACHE.feedVersion)) {
        this._lastFeedVersion = SHARED_FEED_CACHE.feedVersion;
        SHARED_FEED_CACHE.perfCounters.notifyCount += 1;
        cx.notify();
      }
      return;
    }
    if (decision.action === "debounce") {
      if (isHeavyWatcher) {
        SHARED_FEED_CACHE.pendingSource = source;
      } else if (source && !SHARED_FEED_CACHE.pendingSource) {
        SHARED_FEED_CACHE.pendingSource = source;
      }
      if (!SHARED_FEED_CACHE.trailingTimer) {
        SHARED_FEED_CACHE.trailingTimer = cx.timer.after(decision.delayMs, (laterCx) => {
          SHARED_FEED_CACHE.trailingTimer = null;
          const queuedSource = SHARED_FEED_CACHE.pendingSource;
          SHARED_FEED_CACHE.pendingSource = null;
          if (!this._closed) {
            this.scheduleRefresh(laterCx, false, { fromWatcher: true, source: queuedSource });
          }
        });
      }
      return;
    }
    if (decision.action === "sync_from_cache") {
      this.syncFieldsFromSharedFeed();
      if (shouldNotifyViewForFeedVersion(this._lastFeedVersion, SHARED_FEED_CACHE.feedVersion)) {
        this._lastFeedVersion = SHARED_FEED_CACHE.feedVersion;
        SHARED_FEED_CACHE.perfCounters.notifyCount += 1;
        cx.notify();
      }
      return;
    }

    const includeHeavy = Boolean(decision.includeHeavy || isHeavyWatcher);
    if (SHARED_FEED_CACHE.trailingTimer) {
      SHARED_FEED_CACHE.trailingTimer.cancel?.();
      SHARED_FEED_CACHE.trailingTimer = null;
    }
    this.loading = true;
    SHARED_FEED_CACHE.inFlight = true;
    SHARED_FEED_CACHE.perfCounters.refreshRuns += 1;
    const homeDir = home();
    const appHomeDir = appHome();

    cx.spawn(async (cx) => {
      try {
        const cleanHome = typeof homeDir === "string" ? homeDir.replace(/\/+$/, "") : "";
        let roots = SHARED_FEED_CACHE.rootsCache;
        if (
          forceMeta
          || !Array.isArray(roots)
          || roots.length === 0
          || Date.now() - SHARED_FEED_CACHE.rootsCachedAt >= DEFAULT_ROOTS_CACHE_TTL_MS
        ) {
          const [rootsOverride, launcherConfig] = await Promise.all([
            readTextFile(`${appHomeDir}/gentle-shell-roots.json`).catch(() => null),
            cleanHome ? readTextFile(`${cleanHome}/.gentle-shell/config.json`).catch(() => null) : null,
          ]);
          roots = resolveRoots(homeDir, rootsOverride, launcherConfig);
          SHARED_FEED_CACHE.rootsCache = roots;
          SHARED_FEED_CACHE.rootsCachedAt = Date.now();
        }
        this.roots = roots;

        const rawCache = SHARED_FEED_CACHE.rawFileCache;
        const counters = SHARED_FEED_CACHE.perfCounters;
        const lightDigestEntries = [];
        const heavyDigestEntries = [];
        const seenCacheKeys = new Set();

        const loaded = [];
        for (const root of roots) {
          const sessionsDir = `${root}/desktop/sessions`;
          let files = [];
          try {
            files = (await readdir(sessionsDir)).filter((name) => name.endsWith(".json"));
          } catch {
            files = [];
          }
          for (const name of files) {
            const fullPath = `${sessionsDir}/${name}`;
            const raw = await readTextFile(fullPath).catch(() => null);
            if (typeof raw !== "string") continue;
            seenCacheKeys.add(fullPath);
            lightDigestEntries.push({ key: fullPath, raw });
            const cached = parseCachedText(rawCache, fullPath, raw, (txt) => {
              const parsed = parseDesktopSnapshot(txt);
              if (parsed) {
                parsed.sourcePath = fullPath;
                parsed._fileName = name;
              }
              return parsed;
            });
            if (cached.hit) counters.sessionCacheHits += 1;
            else counters.sessionParses += 1;
            if (cached.value) {
              loaded.push(cached.value);
            }
          }
        }

        const pidMap = await this.resolveAlivePids(loaded.map((s) => s.identity?.pid));
        const liveSnapshots = pidMap
          ? loaded.filter((s) => !Number.isInteger(s.identity?.pid) || pidMap.get(s.identity.pid) !== false)
          : loaded;

        // Only read companion/status/commands/MCP JSON files belonging to LIVE sessions so
        // stale historical files (e.g. 200 KB MCP schemas) never churn QuickJS memory.
        const liveSessionFiles = new Set();
        for (const snap of liveSnapshots) {
          if (snap._fileName) liveSessionFiles.add(snap._fileName);
          const sid = snap?.identity?.sessionId;
          if (typeof sid === "string" && sid.trim()) {
            const slug = sid.trim().replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
            if (slug) liveSessionFiles.add(`${slug}.json`);
          }
        }

        const companions = new Map();
        const extensionStatuses = new Map();
        const commandsCatalogs = new Map();
        const mcpStates = includeHeavy ? new Map() : new Map(SHARED_FEED_CACHE.mcpStates);
        const jobsStates = includeHeavy ? new Map() : new Map(SHARED_FEED_CACHE.jobsStates);
        const transcribeBySession = includeHeavy ? new Map() : new Map(SHARED_FEED_CACHE.transcribeBySession);

        if (liveSessionFiles.size > 0) {
          for (const root of roots) {
            const bridgeDir = `${root}/desktop/bridge`;
            let bridgeFiles = [];
            try {
              bridgeFiles = (await readdir(bridgeDir)).filter((name) => liveSessionFiles.has(name));
            } catch {
              bridgeFiles = [];
            }
            for (const name of bridgeFiles) {
              const fullPath = `${bridgeDir}/${name}`;
              const raw = await readTextFile(fullPath).catch(() => null);
              if (typeof raw !== "string") continue;
              seenCacheKeys.add(fullPath);
              lightDigestEntries.push({ key: fullPath, raw });
              const cached = parseCachedText(rawCache, fullPath, raw, parseBridgeCompanion);
              if (cached.hit) counters.bridgeCacheHits += 1;
              else counters.bridgeParses += 1;
              if (cached.value) companions.set(cached.value.sessionId, cached.value);
            }

            const statusesDir = `${root}/desktop/thiscloud-statuses`;
            let statusFiles = [];
            try {
              statusFiles = (await readdir(statusesDir)).filter((name) => liveSessionFiles.has(name));
            } catch {
              statusFiles = [];
            }
            for (const name of statusFiles) {
              const fullPath = `${statusesDir}/${name}`;
              const raw = await readTextFile(fullPath).catch(() => null);
              if (typeof raw !== "string") continue;
              seenCacheKeys.add(fullPath);
              lightDigestEntries.push({ key: fullPath, raw });
              const cached = parseCachedText(rawCache, fullPath, raw, parseExtensionStatusesSnapshot);
              if (cached.hit) counters.statusCacheHits += 1;
              else counters.statusParses += 1;
              if (cached.value) extensionStatuses.set(cached.value.sessionId, cached.value);
            }

            const commandsDir = `${root}/desktop/thiscloud-commands`;
            let commandFiles = [];
            try {
              commandFiles = (await readdir(commandsDir)).filter((name) => liveSessionFiles.has(name));
            } catch {
              commandFiles = [];
            }
            for (const name of commandFiles) {
              const fullPath = `${commandsDir}/${name}`;
              const raw = await readTextFile(fullPath).catch(() => null);
              if (typeof raw !== "string") continue;
              seenCacheKeys.add(fullPath);
              lightDigestEntries.push({ key: fullPath, raw });
              const cached = parseCachedText(rawCache, fullPath, raw, parseCommandsCatalogSnapshot);
              if (cached.hit) counters.commandCacheHits += 1;
              else counters.commandParses += 1;
              if (cached.value) commandsCatalogs.set(cached.value.sessionId, cached.value);
            }

            if (includeHeavy) {
              const mcpStateDir = `${root}/desktop/thiscloud-mcp`;
              let mcpFiles = [];
              try {
                mcpFiles = (await readdir(mcpStateDir)).filter((name) => liveSessionFiles.has(name));
              } catch {
                mcpFiles = [];
              }
              for (const name of mcpFiles) {
                const fullPath = `${mcpStateDir}/${name}`;
                const raw = await readTextFile(fullPath).catch(() => null);
                if (typeof raw !== "string") continue;
                seenCacheKeys.add(fullPath);
                heavyDigestEntries.push({ key: fullPath, raw });
                const cached = parseCachedText(rawCache, fullPath, raw, parseMcpStateSnapshot);
                if (cached.hit) counters.mcpCacheHits += 1;
                else counters.mcpParses += 1;
                if (cached.value) mcpStates.set(cached.value.sessionId, cached.value);
              }

              const jobsStateDir = `${root}/desktop/thiscloud-jobs`;
              let jobFiles = [];
              try {
                jobFiles = (await readdir(jobsStateDir)).filter((name) => liveSessionFiles.has(name));
              } catch {
                jobFiles = [];
              }
              for (const name of jobFiles) {
                const fullPath = `${jobsStateDir}/${name}`;
                const raw = await readTextFile(fullPath).catch(() => null);
                if (typeof raw !== "string") continue;
                seenCacheKeys.add(fullPath);
                heavyDigestEntries.push({ key: fullPath, raw });
                const cached = parseCachedText(rawCache, fullPath, raw, parseJobsStateSnapshot);
                if (cached.hit) counters.jobsCacheHits += 1;
                else counters.jobsParses += 1;
                if (cached.value) jobsStates.set(cached.value.sessionId, cached.value);
              }
            }
          }
        }

        const extraPids = [
          ...[...companions.values()].map((c) => c.pid),
          ...[...extensionStatuses.values()].map((e) => e.pid),
          ...[...commandsCatalogs.values()].map((c) => c.pid),
          ...(includeHeavy ? [...mcpStates.values()].map((m) => m.pid) : []),
        ];
        const extraPidMap = extraPids.length ? await this.resolveAlivePids(extraPids) : pidMap;
        if (extraPidMap) {
          for (const [sid, comp] of companions) {
            if (Number.isInteger(comp.pid) && extraPidMap.get(comp.pid) === false) {
              companions.delete(sid);
            }
          }
          for (const [sid, entry] of extensionStatuses) {
            if (Number.isInteger(entry.pid) && extraPidMap.get(entry.pid) === false) {
              extensionStatuses.delete(sid);
            }
          }
          for (const [sid, entry] of commandsCatalogs) {
            if (Number.isInteger(entry.pid) && extraPidMap.get(entry.pid) === false) {
              commandsCatalogs.delete(sid);
            }
          }
          if (includeHeavy) {
            for (const [sid, entry] of mcpStates) {
              if (Number.isInteger(entry.pid) && extraPidMap.get(entry.pid) === false) {
                mcpStates.delete(sid);
              }
            }
          }
        }
        for (const snap of liveSnapshots) {
          const sid = snap?.identity?.sessionId;
          const cat = sid ? commandsCatalogs.get(sid) : null;
          snap.thiscloudCommands = cat && Array.isArray(cat.commands) ? cat.commands : undefined;
        }

        const existingMeta = ctx.terminal ? this.terminalMeta.get(ctx.terminal) : null;
        const preMatch = ctx.terminal
          ? matchSessionSnapshot(this.buildMatchTarget(ctx, existingMeta), liveSnapshots)
          : { snapshot: null, matchBy: null };
        const metaTtlMs = !preMatch.snapshot || preMatch.matchBy === "cwd" ? 1500 : DEFAULT_MATCHED_META_TTL_MS;
        if (ctx.terminal && !ctx.machine && (forceMeta || !existingMeta || Date.now() - existingMeta.fetchedAt > metaTtlMs)) {
          await this.fetchTerminalMeta(ctx.terminal);
        }

        const meta = ctx.terminal ? this.terminalMeta.get(ctx.terminal) : null;
        const { snapshot: activeSnap } = matchSessionSnapshot(this.buildMatchTarget(ctx, meta), liveSnapshots);
        let liveStepsSig = "";
        if (activeSnap && !this.composerMode && !this.railMode) {
          await this.resolveOddTaskFileForSnapshot(activeSnap);
          const activeRailSection = normalizeRailSection(shared(RAIL_STATE_SHARED_KEY)?.section ?? readSavedRailSection());
          const panelVisible = isLayoutNodeVisible(typeof layout === "function" ? layout() : null, "panel");
          const shouldScanAgentThreads = panelVisible && activeRailSection === "agents" && !this.collapsed?.agents;
          if (shouldScanAgentThreads) {
            const comp = companions.get(activeSnap.identity.sessionId) ?? null;
            const liveSteps = new Map();
            const liveStepKeys = new Set();
            const agySubs = Array.isArray(comp?.subagents) ? comp.subagents : [];
            for (const sub of agySubs) {
              const tp = resolveAgentThreadPath({ source: "agy", ...sub }, activeSnap, homeDir);
              if (!tp) continue;
              const raw = await readTextFile(tp).catch(() => null);
              if (typeof raw !== "string") continue;
              liveStepKeys.add(tp);
              const cached = parseCachedText(SHARED_FEED_CACHE.liveStepCache, tp, raw, parseAgyTranscript);
              const parsed = cached.value;
              if (parsed && (parsed.currentStep || parsed.prompt)) {
                liveSteps.set(sub.id, { currentStep: parsed.currentStep, prompt: parsed.prompt, stepCount: parsed.stepCount });
              }
            }
            const gentleItems = Array.isArray(activeSnap.agents?.items) ? activeSnap.agents.items : [];
            for (const ga of gentleItems) {
              const tp = resolveAgentThreadPath({ source: "gentle", id: ga.id }, activeSnap, homeDir);
              if (!tp) continue;
              const raw = await readTextFile(tp).catch(() => null);
              if (typeof raw !== "string") continue;
              liveStepKeys.add(tp);
              const cached = parseCachedText(SHARED_FEED_CACHE.liveStepCache, tp, raw, parseGentleAgentTask);
              const parsed = cached.value;
              if (parsed && (parsed.currentStep || parsed.prompt)) {
                liveSteps.set(ga.id, { currentStep: parsed.currentStep, prompt: parsed.prompt, stepCount: parsed.stepCount });
              }
            }
            pruneRawFileCache(SHARED_FEED_CACHE.liveStepCache, liveStepKeys, { maxEntries: 64 });
            this.agentLiveSteps = liveSteps;
            liveStepsSig = [...liveSteps.entries()].map(([k, v]) => `${k}:${v.stepCount ?? 0}:${v.currentStep ?? ""}`).join("|");
          }
          this.historicalTasks = await this.loadHistoricalGentleTasks(activeSnap);
          this.fallbackMcpServers = await this.loadFallbackMcpServers(activeSnap, ctx.cwd);
        } else if (activeSnap && this.railMode) {
          this.fallbackMcpServers = await this.loadFallbackMcpServers(activeSnap, ctx.cwd);
        } else {
          this.agentLiveSteps = new Map();
          this.historicalTasks = [];
          this.fallbackMcpServers = [];
        }

        this.snapshots = liveSnapshots;
        this.companions = companions;
        this.extensionStatuses = extensionStatuses;
        this.commandsCatalogs = commandsCatalogs;
        this.mcpStates = mcpStates;
        this.jobsStates = jobsStates;
        if (activeSnap && includeHeavy) {
          const trSid = activeSnap.identity?.sessionId;
          const trAgentDir = activeSnap.identity?.agentDir;
          if (trSid && trAgentDir) {
            const safeSlug = String(trSid).trim().replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80) || "global";
            const trDir = `${trAgentDir.replace(/\/+$/, "")}/desktop/thiscloud-transcribe/${safeSlug}`;
            let trEntries = [];
            try {
              trEntries = (await readdir(trDir)).filter((name) => name.endsWith(".json"));
            } catch {
              trEntries = [];
            }
            const trJobs = [];
            for (const name of trEntries) {
              const fullPath = `${trDir}/${name}`;
              const raw = await readTextFile(fullPath).catch(() => null);
              if (typeof raw !== "string") continue;
              seenCacheKeys.add(fullPath);
              heavyDigestEntries.push({ key: fullPath, raw });
              const cached = parseCachedText(rawCache, fullPath, raw, parseTranscribeJobState);
              if (cached.value) trJobs.push(cached.value);
            }
            transcribeBySession.set(trSid, trJobs);
          }
        }
        if (includeHeavy) {
          pruneRawFileCache(rawCache, seenCacheKeys, { maxEntries: 256 });
        }
        this.transcribeBySession = transcribeBySession;
        SHARED_FEED_CACHE.snapshots = liveSnapshots;
        SHARED_FEED_CACHE.companions = companions;
        SHARED_FEED_CACHE.extensionStatuses = extensionStatuses;
        SHARED_FEED_CACHE.commandsCatalogs = commandsCatalogs;
        if (includeHeavy) {
          SHARED_FEED_CACHE.mcpStates = mcpStates;
          SHARED_FEED_CACHE.jobsStates = jobsStates;
          SHARED_FEED_CACHE.transcribeBySession = transcribeBySession;
          SHARED_FEED_CACHE.lastMcpRefreshAt = Date.now();
        }
        SHARED_FEED_CACHE.terminalMeta = this.terminalMeta;
        SHARED_FEED_CACHE.lastRefreshAt = Date.now();

        const nextLightDigest = computeFeedDigest(lightDigestEntries, [
          ctx.terminal ?? "",
          meta?.foregroundPid ?? "",
          meta?.cwd ?? "",
          activeSnap?.identity?.sessionId ?? "",
          liveSnapshots.length,
          companions.size,
          extensionStatuses.size,
          this.historicalTasks?.length ?? 0,
          this.fallbackMcpServers?.length ?? 0,
          liveStepsSig,
        ]);
        const nextHeavyDigest = includeHeavy
          ? computeFeedDigest(heavyDigestEntries, [mcpStates.size, jobsStates.size, transcribeBySession.size])
          : SHARED_FEED_CACHE.heavyDigest;
        const lightChanged = nextLightDigest !== SHARED_FEED_CACHE.lightDigest;
        const heavyChanged = includeHeavy && nextHeavyDigest !== SHARED_FEED_CACHE.heavyDigest;
        const feedChanged = SHARED_FEED_CACHE.feedVersion === 0 || lightChanged || heavyChanged;
        if (feedChanged) {
          SHARED_FEED_CACHE.lightDigest = nextLightDigest;
          if (includeHeavy) SHARED_FEED_CACHE.heavyDigest = nextHeavyDigest;
          SHARED_FEED_CACHE.feedDigest = `${SHARED_FEED_CACHE.lightDigest}\n---\n${SHARED_FEED_CACHE.heavyDigest}`;
          SHARED_FEED_CACHE.feedVersion += 1;
        } else {
          counters.skippedNotifyCount += 1;
        }

        const liveRoots = new Set();
        for (const snap of liveSnapshots) {
          const srcPath = typeof snap?.sourcePath === "string" ? snap.sourcePath : "";
          const markerIdx = srcPath.indexOf("/desktop/sessions/");
          if (markerIdx > 0) {
            liveRoots.add(srcPath.slice(0, markerIdx));
          } else if (typeof snap?.identity?.agentDir === "string" && snap.identity.agentDir.trim()) {
            liveRoots.add(snap.identity.agentDir.trim().replace(/\/+$/, ""));
          }
        }

        cx.timer.after(1, (innerCx) => {
          if (this._closed) return;
          this.ensureWatchers(roots, innerCx, liveRoots);
          this.notifyAllFeedSubscribers({ force: false });
        });
      } finally {
        SHARED_FEED_CACHE.inFlight = false;
        this.loading = false;
        if (SHARED_FEED_CACHE.pendingTrailing && !this._closed && !SHARED_FEED_CACHE.trailingTimer) {
          const retryForce = SHARED_FEED_CACHE.pendingForceMeta;
          const retrySource = SHARED_FEED_CACHE.pendingSource;
          SHARED_FEED_CACHE.pendingTrailing = false;
          SHARED_FEED_CACHE.pendingForceMeta = false;
          SHARED_FEED_CACHE.pendingIncludeHeavy = false;
          SHARED_FEED_CACHE.pendingSource = null;
          SHARED_FEED_CACHE.trailingTimer = cx.timer.after(DEFAULT_TRAILING_DEBOUNCE_MS, (laterCx) => {
            SHARED_FEED_CACHE.trailingTimer = null;
            if (!this._closed) {
              this.scheduleRefresh(laterCx, retryForce, { fromWatcher: true, source: retrySource });
            }
          });
        }
      }
    });
  }

  persistNotes(nextNotes, { deletedIds = this.notesDeletedIds, immediate = true, cx = null } = {}) {
    const store = normalizeNotesStore({ notes: nextNotes, deletedIds });
    this.notesList = store.notes;
    this.notesDeletedIds = store.deletedIds;
    saveNotesStoreLocal(store);
    this.notesLastSharedToken = shared(NOTES_SHARED_KEY)?.t ?? this.notesLastSharedToken;
    this.scheduleNotesDiskFlush({ immediate, cx });
  }

  hydrateNotesFromDisk(cx) {
    if (checking()) return;
    const diskPath = resolveNotesDiskFilePath(typeof appHome === "function" ? appHome() : "");
    if (!diskPath) return;
    cx?.spawn?.(async (innerCx) => {
      try {
        const raw = await readTextFile(diskPath).catch(() => null);
        if (raw === null) {
          if (this.notesList.length > 0) {
            this.scheduleNotesDiskFlush({ immediate: true, cx: innerCx });
          }
          return;
        }
        const diskStore = normalizeNotesStore(JSON.parse(raw));
        const localStore = normalizeNotesStore({ notes: this.notesList, deletedIds: this.notesDeletedIds });
        const merged = mergeNotesStores(localStore, diskStore);
        const changed = JSON.stringify(merged.notes) !== JSON.stringify(localStore.notes)
          || JSON.stringify(merged.deletedIds) !== JSON.stringify(localStore.deletedIds);
        this.notesList = merged.notes;
        this.notesDeletedIds = merged.deletedIds;
        saveNotesStoreLocal(merged);
        this.notesLastSharedToken = shared(NOTES_SHARED_KEY)?.t ?? this.notesLastSharedToken;
        if (JSON.stringify(merged.notes) !== JSON.stringify(diskStore.notes)
          || JSON.stringify(merged.deletedIds) !== JSON.stringify(diskStore.deletedIds)) {
          this.scheduleNotesDiskFlush({ immediate: true, cx: innerCx });
        }
        if (changed) {
          innerCx.notify();
        }
      } catch {}
    });
  }

  scheduleNotesDiskFlush({ immediate = false, cx = null } = {}) {
    if (checking()) return;
    this.notesDiskDirty = true;
    if (immediate || !cx?.timer?.after) {
      this.flushNotesToDisk();
      return;
    }
    this.notesDiskWriteTimer = cx.timer.after(280, () => {
      this.flushNotesToDisk();
    });
  }

  async flushNotesToDisk() {
    if (checking() || this.notesDiskWriting) return;
    const ah = typeof appHome === "function" ? appHome() : "";
    const diskDir = resolveNotesDiskDir(ah);
    const diskPath = resolveNotesDiskFilePath(ah);
    if (!diskDir || !diskPath) return;

    this.notesDiskWriting = true;
    try {
      while (this.notesDiskDirty) {
        this.notesDiskDirty = false;
        const mkdirCmd = buildNodeMkdirCommand(diskDir);
        await exec(mkdirCmd.command, mkdirCmd.args).catch(() => {});

        for (let attempt = 0; attempt < 3; attempt += 1) {
          const existingRaw = await readTextFile(diskPath).catch(() => null);
          let diskStore = null;
          if (typeof existingRaw === "string" && existingRaw.trim()) {
            try {
              diskStore = normalizeNotesStore(JSON.parse(existingRaw));
            } catch {}
          }
          const localStore = normalizeNotesStore({
            notes: this.notesList,
            deletedIds: this.notesDeletedIds,
          });
          const merged = diskStore ? mergeNotesStores(localStore, diskStore) : localStore;
          const payload = `${JSON.stringify(merged, null, 2)}\n`;
          try {
            await writeTextFile(diskPath, payload, existingRaw ?? null);
            break;
          } catch {
            if (attempt === 2) break;
          }
        }
      }
    } finally {
      this.notesDiskWriting = false;
    }
  }

  async resolvePreferredNotesExportDir() {
    const ah = typeof appHome === "function" ? appHome() : "";
    const h = typeof home === "function" ? home() : "";
    const fallbackDir = resolveNotesExportDir(ah);
    if (h) {
      try {
        const probe = await exec("node", [
          "-e",
          "const fs=require('node:fs'),p=require('node:path');const h=process.argv[1];for(const n of ['Descargas','Downloads','Desktop','Escritorio']){const d=p.join(h,n);try{if(fs.statSync(d).isDirectory()){console.log(d);process.exit(0)}}catch{}}process.exit(0)",
          h,
        ]);
        const found = String(probe?.stdout ?? "").trim();
        if (found) return found.replace(/\\/g, "/").replace(/\/+$/, "");
      } catch {}
    }
    return fallbackDir;
  }

  resolveActiveNoteScope(ctx, snapshot) {
    const resolvedCtx = ctx ?? readFocusedContext();
    const cwd = snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? snapshot?.identity?.cwd ?? resolvedCtx?.cwd ?? null;
    const sessionId = snapshot?.identity?.sessionId ?? null;
    const agentLabel = resolvedCtx?.tabTitle
      || snapshot?.identity?.sessionName
      || resolvedCtx?.terminal
      || (sessionId ? sessionId.slice(0, 8) : "Agente");
    return resolveNoteScope({
      spaceId: resolvedCtx?.spaceId ?? null,
      spaceName: resolvedCtx?.spaceName ?? null,
      machine: resolvedCtx?.machine ?? snapshot?._machine ?? null,
      cwd,
      terminal: resolvedCtx?.terminal ?? null,
      tabId: resolvedCtx?.tabId ?? null,
      sessionId,
      agentLabel,
    });
  }

  handleExportAllNotes(cx, scope = null) {
    if (checking() || this.notesExporting) return;
    const scopedNotes = filterAndSortNotes(this.notesList, { scope });
    if (scopedNotes.length === 0) return;

    this.notesExporting = true;
    this.notesExportNotice = null;
    cx?.notify?.();
    const snapshotNotes = [...scopedNotes];
    cx?.spawn?.(async (innerCx) => {
      try {
        const now = Date.now();
        const markdown = formatNotesExportMarkdown(snapshotNotes, { exportedAt: now, scope });
        const filename = buildNotesExportFilename(new Date(now));
        const exportDir = await this.resolvePreferredNotesExportDir();
        if (!exportDir) throw new Error("No se pudo resolver la carpeta de exportación.");
        const mkdirCmd = buildNodeMkdirCommand(exportDir);
        await exec(mkdirCmd.command, mkdirCmd.args);
        const exportPath = `${exportDir}/${filename}`;
        await writeTextFile(exportPath, markdown, null);
        this.notesExportNotice = {
          ok: true,
          count: snapshotNotes.length,
          filename,
          path: exportPath,
          markdown,
          copied: false,
        };
      } catch (err) {
        this.notesExportNotice = {
          ok: false,
          error: `Error al exportar: ${err?.message ?? String(err)}`,
        };
      } finally {
        this.notesExporting = false;
        innerCx.notify();
      }
    });
  }

  handleOpenExportedNotesFile(filePath) {
    if (checking() || !filePath) return;
    const cmd = buildOpenExternalCommand(filePath, this.getPlatformEnv());
    exec(cmd.command, cmd.args).catch(() => {});
  }

  handleCopyExportedNotesMarkdown(cx) {
    const md = this.notesExportNotice?.markdown;
    if (!md) return;
    try {
      cx?.write_to_clipboard?.(md);
    } catch {}
    this.notesExportNotice = { ...this.notesExportNotice, copied: true };
    cx?.notify?.();
  }

  syncNoteInputsFromNote(note) {
    this._syncingNoteInputs = true;
    try {
      this.notesTitleInput?.set_value(note?.title ?? "");
      this.notesBodyInput?.set_value(note?.content ?? "");
      const end = (note?.content ?? "").length;
      this.notesLastBodyRange = { start: end, end };
    } finally {
      this._syncingNoteInputs = false;
    }
  }

  activateNoteInline(noteId, focusTarget = "body", cx) {
    const note = this.notesList.find((n) => n && n.id === noteId) ?? null;
    if (!note) return;
    const switched = this.notesSelectedId !== note.id;
    this.notesSelectedId = note.id;
    this.notesConfirmDeleteId = null;
    if (switched) {
      this.syncNoteInputsFromNote(note);
    }
    cx?.notify?.();
    if (!checking()) {
      cx?.timer?.after?.(20, () => {
        try {
          if (focusTarget === "title") {
            this.notesTitleInput?.focus?.();
          } else {
            this.notesBodyInput?.focus?.();
          }
        } catch {}
      });
    }
  }

  deactivateNoteInline(cx) {
    if (!this.notesSelectedId) return;
    this.notesSelectedId = null;
    this.notesConfirmDeleteId = null;
    try {
      this.notesTitleInput?.blur?.();
      this.notesBodyInput?.blur?.();
    } catch {}
    this.scheduleNotesDiskFlush({ immediate: true, cx });
    cx?.notify?.();
  }

  handleCreateNote(cx, scope = null) {
    const initialColor = this.notesColorFilter && this.notesColorFilter !== "all"
      ? normalizeNoteColor(this.notesColorFilter)
      : DEFAULT_NOTE_COLOR;
    const created = createNote({
      title: "",
      content: "",
      color: initialColor,
      scope,
    });
    const nextNotes = upsertNote(this.notesList, created, created.updatedAt);
    this.persistNotes(nextNotes, { immediate: true, cx });
    this.notesSelectedId = created.id;
    this.notesConfirmDeleteId = null;
    this.syncNoteInputsFromNote(created);
    cx?.notify?.();
    if (!checking()) {
      cx?.timer?.after?.(24, () => {
        try {
          this.notesTitleInput?.focus?.();
        } catch {}
      });
    }
  }

  updateActiveNotePatch(patch, cx, { immediate = false } = {}) {
    if (!this.notesSelectedId) return;
    const current = this.notesList.find((n) => n && n.id === this.notesSelectedId);
    if (!current) return;
    const merged = { ...current, ...patch };
    const nextNotes = upsertNote(this.notesList, merged, Date.now());
    this.persistNotes(nextNotes, { immediate, cx });
    cx?.notify?.();
  }

  handleTogglePinNote(noteId, cx) {
    const nextNotes = togglePinNote(this.notesList, noteId, Date.now());
    this.persistNotes(nextNotes, { immediate: true, cx });
    cx?.notify?.();
  }

  handlePasteIntoNote(noteId, cx) {
    const target = this.notesList.find((n) => n && n.id === noteId);
    if (!target) return;
    let clip = "";
    try {
      clip = cx?.read_from_clipboard?.() ?? "";
    } catch {}
    const isEditing = this.notesSelectedId === noteId;
    const currentText = isEditing ? (this.notesBodyInput?.value?.() ?? target.content ?? "") : (target.content ?? "");
    const range = isEditing ? this.readActiveNoteBodyRange(currentText) : null;
    const pasted = pasteTextIntoNote(currentText, range, clip, { isEditing });
    if (!pasted.changed) return;

    if (isEditing) {
      this.applyTransformedNoteBody(pasted.text, pasted.range, cx);
    } else {
      const nextNotes = upsertNote(this.notesList, { ...target, content: pasted.text }, Date.now());
      this.persistNotes(nextNotes, { immediate: true, cx });
      cx?.notify?.();
    }

    this.notesPastedId = noteId;
    cx?.notify?.();
    if (!checking()) {
      this.notesPastedTimer = cx?.timer?.after?.(1400, (innerCx) => {
        if (this.notesPastedId === noteId) {
          this.notesPastedId = null;
          innerCx.notify();
        }
      });
    }
  }

  handleDeleteNote(noteId, cx) {
    const nextNotes = deleteNote(this.notesList, noteId);
    const nextDeleted = { ...(this.notesDeletedIds ?? {}), [noteId]: Date.now() };
    this.persistNotes(nextNotes, { deletedIds: nextDeleted, immediate: true, cx });
    if (this.notesSelectedId === noteId) {
      this.notesSelectedId = null;
    }
    this.notesConfirmDeleteId = null;
    cx?.notify?.();
  }

  handleCopyNote(note, cx) {
    if (!note) return;
    const title = note.title?.trim() ? `${note.title.trim()}\n\n` : "";
    const plain = `${title}${stripRichTextToPlain(note.content ?? "")}`.trim();
    try {
      cx?.write_to_clipboard?.(plain);
    } catch {}
    this.notesCopiedId = note.id;
    cx?.notify?.();
    if (!checking()) {
      this.notesCopiedTimer = cx?.timer?.after?.(1600, (innerCx) => {
        if (this.notesCopiedId === note.id) {
          this.notesCopiedId = null;
          innerCx.notify();
        }
      });
    }
  }

  readActiveNoteBodyRange(currentText) {
    try {
      const r = this.notesBodyInput?.selected_range?.();
      if (r && Number.isFinite(r.start) && Number.isFinite(r.end)) {
        return { start: r.start, end: r.end };
      }
    } catch {}
    if (this.notesLastBodyRange) return this.notesLastBodyRange;
    const len = (currentText ?? "").length;
    return { start: len, end: len };
  }

  applyTransformedNoteBody(nextText, nextRange, cx) {
    this._syncingNoteInputs = true;
    try {
      this.notesBodyInput?.set_value(nextText);
      this.notesLastBodyRange = nextRange;
    } finally {
      this._syncingNoteInputs = false;
    }
    this.updateActiveNotePatch({ content: nextText }, cx);
    if (!checking()) {
      cx?.timer?.after?.(24, () => {
        try {
          this.notesBodyInput?.focus?.();
          this.notesBodyInput?.set_selected_range?.(nextRange);
        } catch {}
      });
    }
  }

  handleApplyNoteInlineFormat(format, cx) {
    if (!this.notesSelectedId) return;
    const note = this.notesList.find((n) => n && n.id === this.notesSelectedId);
    if (!note) return;
    const text = this.notesBodyInput?.value?.() ?? note.content ?? "";
    const range = this.readActiveNoteBodyRange(text);
    const hasSelection = range.end > range.start;

    // Color or size with no text selected updates the note's default style cleanly
    if (!hasSelection && format?.kind === "color") {
      this.updateActiveNotePatch({ fontColor: normalizeNoteFontColor(format.value) }, cx);
      return;
    }
    if (!hasSelection && format?.kind === "size") {
      this.updateActiveNotePatch({ fontSize: normalizeNoteFontSize(format.value) }, cx);
      return;
    }

    const res = applyInlineFormat(text, range, format);
    this.applyTransformedNoteBody(res.text, res.range, cx);
  }

  handleApplyNoteListFormat(kind, cx) {
    if (!this.notesSelectedId) return;
    const note = this.notesList.find((n) => n && n.id === this.notesSelectedId);
    if (!note) return;
    const text = this.notesBodyInput?.value?.() ?? note.content ?? "";
    const range = this.readActiveNoteBodyRange(text);
    const res = applyBlockListFormat(text, range, kind);
    this.applyTransformedNoteBody(res.text, res.range, cx);
  }

  renderStatusBadge(snapshot, t, fonts = null) {
    if (!snapshot) return null;
    const sz = fonts?.sz ?? ((px) => px);
    const state = snapshot.activity?.state ?? "idle";
    const label = snapshot.activity?.label ?? (state === "working" ? "Working" : state === "blocked" ? "Blocked" : "Idle");
    const color = state === "working"
      ? (t.working ?? t.accent)
      : state === "blocked"
        ? (t.blocked ?? t.accent)
        : (t.done ?? t.muted);

    return h_flex()
      .gap(5)
      .items_center()
      .flex_none()
      .child(div().size(6).rounded_full().bg(color))
      .child(div().text_size(sz(11)).text_color(t.muted).child(label));
  }

  render(cx) {
    const t = theme();
    const liveFonts = this.resolveHostFonts();
    this.gentleFonts = liveFonts;
    const sz = liveFonts.sz;
    if (this.permissionsPopover) {
      const pp = this.permissionsPopover;
      return v_flex()
        .size_full()
        .justify_end()
        .font_family(liveFonts.uiFont)
        .text_size(liveFonts.uiFontSize)
        .child(
          renderPermissionsPopover(pp.permissionsModel, t, {
            fonts: liveFonts,
            onPickMode: (modeId) => {
              setShared(COMPOSER_POPUP_ACTION_KEY, {
                t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                originId: pp.originId ?? null,
                type: "pick-permission",
                modeId,
              });
              closeOverlay(props().overlay);
            },
          }),
        );
    }

    if (this.attachMenuPopover) {
      const ap = this.attachMenuPopover;
      const doneColor = t.done ?? "#4ade80";
      const warnColor = t.inProgress ?? "#e5c07b";
      return v_flex()
        .size_full()
        .justify_end()
        .font_family(liveFonts.uiFont)
        .text_size(liveFonts.uiFontSize)
        .child(
          renderAttachMenuPopup(t, doneColor, warnColor, {
            fonts: liveFonts,
            onPickKind: (kind) => {
              setShared(COMPOSER_POPUP_ACTION_KEY, {
                t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                originId: ap.originId ?? null,
                type: "pick-attach",
                kind,
              });
              closeOverlay(props().overlay);
            },
          }),
        );
    }

    if (this.quickMenuPopover) {
      const qp = this.quickMenuPopover;
      const doneColor = t.done ?? "#4ade80";
      const warnColor = t.inProgress ?? "#e5c07b";
      const dangerColor = t.blocked ?? "#e06c75";
      return v_flex()
        .size_full()
        .justify_end()
        .font_family(liveFonts.uiFont)
        .text_size(liveFonts.uiFontSize)
        .child(
          renderQuickMenuPopup(t, doneColor, warnColor, dangerColor, {
            fonts: liveFonts,
            onPickAction: (actionId) => {
              setShared(COMPOSER_POPUP_ACTION_KEY, {
                t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                originId: qp.originId ?? null,
                type: "pick-quick-action",
                actionId,
              });
              closeOverlay(props().overlay);
            },
          }),
        );
    }

    if (this.usageModal) {
      const um = this.usageModal;
      const subscription = buildUsageSubscriptionCards(um.activeSnapshot, um.snapshots, {
        refreshing: Boolean(um.refreshing && um.tab === "subscription"),
      });
      const localStats = um.statsByRange?.[um.statsRange]
        ?? buildLocalStatsSummary(um.statsRecords ?? [], um.statsRange);
      return renderUsageModal({
        tab: um.tab,
        subscription,
        localStats,
        statsRange: um.statsRange,
        chartMetric: um.chartMetric,
        statsSourceLabel: um.statsSourceLabel || "Desde Gentle Shell",
        statsLoading: Boolean(um.statsLoading),
        refreshing: Boolean(um.refreshing),
        scrollHandle: um.scroll,
        width: um.width,
        height: um.height,
        isExpanded: isFloatingWindowExpanded(um, FLOATING_WINDOW_PRESETS.usage),
        isResizing: Boolean(um.resize),
        focusHandle: um.focus,
        t,
        fonts: liveFonts,
        onSetTab: (nextTab, innerCx) => {
          if (um.tab === nextTab) return;
          um.tab = nextTab;
          if (nextTab === "stats") {
            this.loadUsageModalLocalStats(innerCx, false);
          }
          innerCx.notify();
        },
        onSetStatsRange: (nextRange, innerCx) => {
          if (um.statsRange === nextRange) return;
          um.statsRange = nextRange;
          innerCx.notify();
        },
        onSetChartMetric: (nextMetric, innerCx) => {
          if (um.chartMetric === nextMetric) return;
          um.chartMetric = nextMetric;
          innerCx.notify();
        },
        onRefresh: (innerCx) => this.handleUsageModalRefresh(innerCx),
        onToggleExpand: (_e, innerCx) => this.handleFloatingWindowToggleExpand(um, FLOATING_WINDOW_PRESETS.usage, innerCx),
        onResizeStart: (axis, e, innerCx) => this.handleFloatingWindowResizeStart(um, axis, e, innerCx),
        onResizeMove: (e, innerCx) => this.handleFloatingWindowResizeMove(um, FLOATING_WINDOW_PRESETS.usage, e, innerCx),
        onResizeEnd: (innerCx) => this.handleFloatingWindowResizeEnd(um, FLOATING_WINDOW_PRESETS.usage, innerCx),
        onClose: () => closeOverlay(props().overlay),
      });
    }

    if (this.modelPickerPopover) {
      const mp = this.modelPickerPopover;
      const { sections, flatItems } = buildModelPickerSections(mp.models, {
        currentProvider: mp.currentProvider,
        currentModelId: mp.currentModelId,
        query: mp.query,
      });
      if (flatItems.length > 0 && mp.selectedIndex >= flatItems.length) {
        mp.selectedIndex = flatItems.length - 1;
      }
      return v_flex()
        .size_full()
        .justify_end()
        .font_family(liveFonts.uiFont)
        .text_size(liveFonts.uiFontSize)
        .child(
          renderModelPickerPopover(
            {
              sections,
              flatItems,
              selectedIndex: mp.selectedIndex,
              activeProfileName: mp.activeProfileName,
              searchInputState: mp.searchInput,
              scrollHandle: mp.scroll,
              statusMessage: mp.statusMessage,
              isFallbackCatalog: mp.isFallbackCatalog,
              fonts: liveFonts,
            },
            t,
            {
              onPickModel: (item) => {
                setShared(COMPOSER_POPUP_ACTION_KEY, {
                  t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                  originId: mp.originId ?? null,
                  type: "pick-model",
                  provider: item.provider,
                  modelId: item.id,
                });
                closeOverlay(props().overlay);
              },
              onOpenProfiles: () => {
                setShared(COMPOSER_POPUP_ACTION_KEY, {
                  t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                  originId: mp.originId ?? null,
                  type: "open-profiles-modal",
                });
                closeOverlay(props().overlay);
              },
              onLoginProvider: () => {
                setShared(COMPOSER_POPUP_ACTION_KEY, {
                  t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                  originId: mp.originId ?? null,
                  type: "login-provider",
                });
                closeOverlay(props().overlay);
              },
              onKeyDown: (e, innerCx) => {
                const key = typeof e?.key === "string" ? e.key.toLowerCase() : "";
                if (key === "escape") {
                  innerCx.stop_propagation();
                  closeOverlay(props().overlay);
                  return;
                }
                if (key === "down" && flatItems.length > 0) {
                  innerCx.stop_propagation();
                  mp.selectedIndex = (mp.selectedIndex + 1) % flatItems.length;
                  innerCx.notify();
                  return;
                }
                if (key === "up" && flatItems.length > 0) {
                  innerCx.stop_propagation();
                  mp.selectedIndex = (mp.selectedIndex - 1 + flatItems.length) % flatItems.length;
                  innerCx.notify();
                  return;
                }
                if (key === "enter" && flatItems.length > 0) {
                  innerCx.stop_propagation();
                  const picked = flatItems[Math.max(0, Math.min(flatItems.length - 1, mp.selectedIndex))];
                  if (picked) {
                    setShared(COMPOSER_POPUP_ACTION_KEY, {
                      t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                      originId: mp.originId ?? null,
                      type: "pick-model",
                      provider: picked.provider,
                      modelId: picked.id,
                    });
                    closeOverlay(props().overlay);
                  }
                }
              },
            },
          ),
        );
    }

    if (this.profilesModal) {
      const pm = this.profilesModal;
      const dirty = isProfilesDocDirty(pm.baselineSerialized, pm.doc);
      return renderProfilesModal(
        {
          doc: pm.doc,
          selectedProfile: pm.selectedProfile,
          sessionProfileName: pm.sessionProfileName,
          availableModels: pm.availableModels,
          isDirty: dirty,
          isSaving: Boolean(pm.isSaving),
          isApplying: Boolean(pm.isApplying),
          statusMessage: pm.statusMessage,
          statusTone: pm.statusTone,
          errorMessage: pm.errorMessage,
          fonts: liveFonts,
          sidebarMode: pm.sidebarMode,
          nameInputState: pm.nameInput,
          confirmDeleteName: pm.confirmDeleteName,
          editingCell: pm.editingCell,
          modelFilterInputState: pm.modelFilterInput,
          modelFilterQuery: pm.modelFilterQuery,
          pendingConfirmation: pm.pendingConfirmation,
          sidebarScrollHandle: pm.sidebarScroll,
          tableScrollHandle: pm.tableScroll,
          focusHandle: pm.focus,
          width: pm.width,
          height: pm.height,
          isExpanded: isFloatingWindowExpanded(pm, FLOATING_WINDOW_PRESETS.profiles),
          isResizing: Boolean(pm.resize),
        },
        t,
        {
          onSelectProfile: (name, innerCx) => {
            pm.selectedProfile = name;
            pm.sidebarMode = null;
            pm.editingCell = null;
            pm.confirmDeleteName = null;
            pm.pendingConfirmation = null;
            innerCx.notify();
          },
          onStartNew: (innerCx) => {
            pm.sidebarMode = "new";
            pm.confirmDeleteName = null;
            pm.nameInput.set_value("");
            pm.nameInput.focus();
            innerCx.notify();
          },
          onStartDuplicate: (sourceName, innerCx) => {
            if (!pm.doc || !sourceName) return;
            pm.sidebarMode = "duplicate";
            pm.confirmDeleteName = null;
            pm.nameInput.set_value(suggestDuplicateName(pm.doc, sourceName));
            pm.nameInput.focus();
            innerCx.notify();
          },
          onStartRename: (sourceName, innerCx) => {
            if (!pm.doc || !sourceName) return;
            pm.selectedProfile = sourceName;
            pm.sidebarMode = "rename";
            pm.confirmDeleteName = null;
            pm.editingCell = null;
            pm.nameInput.set_value(sourceName);
            pm.nameInput.focus();
            innerCx.notify();
          },
          onConfirmNameForm: (innerCx) => this.confirmProfilesNameForm(innerCx),
          onCancelNameForm: (innerCx) => {
            pm.sidebarMode = null;
            innerCx.notify();
          },
          onRequestDelete: (name, innerCx) => {
            pm.confirmDeleteName = name;
            pm.sidebarMode = null;
            innerCx.notify();
          },
          onConfirmDelete: (name, innerCx) => {
            if (!pm.doc) return;
            const res = deleteProfileInDoc(pm.doc, name);
            if (res.ok) {
              pm.doc = res.doc;
              const remaining = listProfileNames(pm.doc);
              pm.selectedProfile = remaining[0] ?? null;
              pm.statusMessage = `Perfil "${name}" eliminado (recordá Guardar).`;
              pm.statusTone = "warning";
            }
            pm.confirmDeleteName = null;
            pm.editingCell = null;
            innerCx.notify();
          },
          onCancelDelete: (innerCx) => {
            pm.confirmDeleteName = null;
            innerCx.notify();
          },
          onToggleCellEditor: (role, kind, innerCx) => {
            if (pm.editingCell?.role === role && pm.editingCell?.kind === kind) {
              pm.editingCell = null;
            } else {
              pm.editingCell = { role, kind };
              if (kind === "model") {
                pm.modelFilterQuery = "";
                pm.modelFilterInput.set_value("");
                pm.modelFilterInput.focus();
              }
            }
            innerCx.notify();
          },
          onPickRoleModel: (profileName, role, qualifiedModel, innerCx) => {
            if (!pm.doc) return;
            pm.doc = updateProfileRoleInDoc(pm.doc, profileName, role, { model: qualifiedModel });
            pm.editingCell = null;
            innerCx.notify();
          },
          onApplyModelToAllSubagents: (profileName, qualifiedModel, innerCx) => {
            if (!pm.doc) return;
            pm.doc = applyRouteToAllSubagentsInDoc(pm.doc, profileName, { model: qualifiedModel });
            pm.editingCell = null;
            pm.statusMessage = `Modelo aplicado a todos los subagentes de "${profileName}".`;
            pm.statusTone = "success";
            innerCx.notify();
          },
          onPickRoleEffort: (profileName, role, thinking, innerCx) => {
            if (!pm.doc) return;
            pm.doc = updateProfileRoleInDoc(pm.doc, profileName, role, { thinking });
            pm.editingCell = null;
            innerCx.notify();
          },
          onApplyEffortToAllSubagents: (profileName, thinking, innerCx) => {
            if (!pm.doc) return;
            pm.doc = applyRouteToAllSubagentsInDoc(pm.doc, profileName, { thinking });
            pm.editingCell = null;
            pm.statusMessage = `Esfuerzo aplicado a todos los subagentes de "${profileName}".`;
            pm.statusTone = "success";
            innerCx.notify();
          },
          onClearSessionProfile: (innerCx) => this.handleProfilesModalClearSession(innerCx),
          onSave: (innerCx) => this.handleProfilesModalSave(innerCx),
          onSetDefault: (profileName, innerCx) => this.handleProfilesModalSetDefault(profileName, innerCx),
          onUseInSession: (profileName, innerCx) => this.handleProfilesModalUseInSession(profileName, innerCx),
          onConfirmPendingApply: (pending, innerCx) =>
            this.handleProfilesModalUseInSession(pending.profileName, innerCx, {
              confirmation: pending.confirmation,
            }),
          onDismissPendingApply: (innerCx) => {
            pm.pendingConfirmation = null;
            innerCx.notify();
          },
          onRefresh: (innerCx) => {
            pm.statusMessage = "Recargado desde disco.";
            pm.statusTone = "muted";
            this.loadProfilesModalData(innerCx);
          },
          onKeyDown: (e, innerCx) => {
            const key = typeof e?.key === "string" ? e.key.toLowerCase() : "";
            if (key !== "escape") return;
            if (pm.editingCell) {
              innerCx.stop_propagation();
              pm.editingCell = null;
              innerCx.notify();
            } else if (pm.sidebarMode) {
              innerCx.stop_propagation();
              pm.sidebarMode = null;
              innerCx.notify();
            } else if (pm.confirmDeleteName) {
              innerCx.stop_propagation();
              pm.confirmDeleteName = null;
              innerCx.notify();
            } else if (pm.pendingConfirmation) {
              innerCx.stop_propagation();
              pm.pendingConfirmation = null;
              innerCx.notify();
            } else {
              innerCx.stop_propagation();
              closeOverlay(props().overlay);
            }
          },
          onToggleExpand: (_e, innerCx) => this.handleFloatingWindowToggleExpand(pm, FLOATING_WINDOW_PRESETS.profiles, innerCx),
          onResizeStart: (axis, e, innerCx) => this.handleFloatingWindowResizeStart(pm, axis, e, innerCx),
          onResizeMove: (e, innerCx) => this.handleFloatingWindowResizeMove(pm, FLOATING_WINDOW_PRESETS.profiles, e, innerCx),
          onResizeEnd: (innerCx) => this.handleFloatingWindowResizeEnd(pm, FLOATING_WINDOW_PRESETS.profiles, innerCx),
          onClose: () => {
            pm.sidebarScroll?.release?.();
            pm.tableScroll?.release?.();
            this.profilesModal = null;
            closeOverlay(props().overlay);
          },
        },
      );
    }

    if (this.providersModal) {
      const pv = this.providersModal;
      return renderProvidersModal(
        {
          providers: pv.providers,
          query: pv.query,
          loading: Boolean(pv.loading),
          busyProvider: pv.busyProvider,
          errorMessage: pv.errorMessage,
          statusMessage: pv.statusMessage,
          statusTone: pv.statusTone,
          confirmLogoutProvider: pv.confirmLogoutProvider,
          flow: pv.flow,
          searchInputState: pv.searchInput,
          answerInputState: pv.answerInput,
          scrollHandle: pv.scroll,
          focusHandle: pv.focus,
          width: pv.width,
          height: pv.height,
          isExpanded: isFloatingWindowExpanded(pv, FLOATING_WINDOW_PRESETS.providers),
          isResizing: Boolean(pv.resize),
          fonts: liveFonts,
        },
        t,
        {
          onStartLogin: (provider, authType, innerCx) => this.startProvidersModalLogin(provider, authType, innerCx),
          onRequestLogout: (provider, innerCx) => {
            pv.confirmLogoutProvider = provider;
            innerCx.notify();
          },
          onConfirmLogout: (provider, innerCx) => this.logoutProvidersModalProvider(provider, innerCx),
          onCancelLogout: (innerCx) => {
            pv.confirmLogoutProvider = null;
            innerCx.notify();
          },
          onSubmitAnswer: (promptId, innerCx) => this.submitProvidersModalAnswer(promptId, innerCx),
          onSelectOption: (promptId, optId, innerCx) => this.submitProvidersModalAnswer(promptId, innerCx, optId),
          onOpenUrl: (url, innerCx) => {
            if (typeof url === "string" && /^https?:\/\//i.test(url)) innerCx.open_url(url);
          },
          onCopyCode: (code, innerCx) => {
            if (typeof code === "string" && code) {
              innerCx.write_to_clipboard(code);
              pv.statusMessage = "Código copiado al portapapeles.";
              pv.statusTone = "success";
              innerCx.notify();
            }
          },
          onCancelFlow: (innerCx) => this.cancelProvidersModalFlow(innerCx),
          onBackToList: (innerCx) => {
            this.stopProvidersModalPolling();
            if (pv.flow?.runDir) this.cleanupProvidersRunDir(pv.flow.runDir, innerCx);
            pv.flow = null;
            pv.openedAuthUrl = null;
            pv.lastPromptId = null;
            pv.searchInput?.focus?.();
            innerCx.notify();
          },
          onRefresh: (innerCx) => this.loadProvidersModalList(innerCx),
          onKeyDown: (e, innerCx) => {
            const key = typeof e?.key === "string" ? e.key.toLowerCase() : "";
            if (key !== "escape") return;
            if (pv.flow) {
              innerCx.stop_propagation();
              this.cancelProvidersModalFlow(innerCx);
            } else if (pv.confirmLogoutProvider) {
              innerCx.stop_propagation();
              pv.confirmLogoutProvider = null;
              innerCx.notify();
            } else {
              innerCx.stop_propagation();
              closeOverlay(props().overlay);
            }
          },
          onToggleExpand: (_e, innerCx) => this.handleFloatingWindowToggleExpand(pv, FLOATING_WINDOW_PRESETS.providers, innerCx),
          onResizeStart: (axis, e, innerCx) => this.handleFloatingWindowResizeStart(pv, axis, e, innerCx),
          onResizeMove: (e, innerCx) => this.handleFloatingWindowResizeMove(pv, FLOATING_WINDOW_PRESETS.providers, e, innerCx),
          onResizeEnd: (innerCx) => this.handleFloatingWindowResizeEnd(pv, FLOATING_WINDOW_PRESETS.providers, innerCx),
          onClose: (innerCx) => {
            if (pv.flow && !pv.flow.finished) this.cancelProvidersModalFlow(innerCx);
            else {
              this.stopProvidersModalPolling();
              if (pv.flow?.runDir) this.cleanupProvidersRunDir(pv.flow.runDir, innerCx);
            }
            closeOverlay(props().overlay);
          },
        },
      );
    }

    if (this.effortPopover) {
      const ep = this.effortPopover;
      const effortModel = buildEffortPopoverModel(ep.snapshot, {
        levelOverride: ep.currentLevel,
        thinkingShown: ep.thinkingShown,
      });
      const emitLevel = (nextLevel, innerCx) => {
        const normalized = normalizeEffortLevel(nextLevel);
        if (ep.currentLevel === normalized) return;
        ep.currentLevel = normalized;
        setShared(COMPOSER_POPUP_ACTION_KEY, {
          t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          originId: ep.originId ?? null,
          type: "pick-effort",
          level: normalized,
        });
        innerCx.notify();
      };
      return v_flex()
        .size_full()
        .justify_end()
        .font_family(liveFonts.uiFont)
        .text_size(liveFonts.uiFontSize)
        .child(
          renderEffortPopover(effortModel, t, {
            focusHandle: ep.focus,
            fonts: liveFonts,
            onSelectLevel: (levelId, innerCx) => emitLevel(levelId, innerCx),
            onStepLevel: (up, innerCx) => {
              const ids = effortModel.levels.map((l) => l.id);
              const next = effortStep(ids, ep.currentLevel, up);
              if (next) emitLevel(next, innerCx);
            },
            onToggleThinkingShown: (shown, innerCx) => {
              if (ep.thinkingShown === Boolean(shown)) return;
              ep.thinkingShown = Boolean(shown);
              setShared(COMPOSER_POPUP_ACTION_KEY, {
                t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                originId: ep.originId ?? null,
                type: "toggle-thinking-shown",
                shown: Boolean(shown),
              });
              innerCx.notify();
            },
            onClose: () => {
              this.effortPopover = null;
              closeOverlay(props().overlay);
            },
          }),
        );
    }

    if (this.planLimitsPopover) {
      const pp = this.planLimitsPopover;
      return v_flex()
        .size_full()
        .justify_end()
        .font_family(liveFonts.uiFont)
        .text_size(liveFonts.uiFontSize)
        .child(
          renderPlanLimitsPopover(pp.planModel, t, {
            refreshing: Boolean(pp.refreshing),
            fonts: liveFonts,
            onSeeAll: () => {
              setShared(COMPOSER_POPUP_ACTION_KEY, {
                t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                originId: pp.originId ?? null,
                type: "plan-see-all",
              });
              closeOverlay(props().overlay);
            },
            onRefresh: (innerCx) => {
              pp.refreshing = true;
              setShared(COMPOSER_POPUP_ACTION_KEY, {
                t: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                originId: pp.originId ?? null,
                type: "plan-refresh",
                providerId: pp.planModel?.providerId ?? null,
              });
              this.schedulePlanLimitsPopoverReload(innerCx, 1200);
              innerCx.notify();
            },
          }),
        );
    }

    if (this.reviewModePopup) {
      const rp = this.reviewModePopup;
      const vm = buildReviewModeViewModel(rp.state, {
        hasRepo: Boolean(rp.cwd),
        loading: rp.loading,
        error: rp.error,
      });
      return renderReviewModePopover(vm, t, {
        fonts: this.gentleFonts,
        pendingConfirm: rp.pendingConfirm,
        busy: rp.busy,
        onRequestToggle: (scope, nextEnabled, blockedByGlobal, innerCx) => {
          rp.pendingConfirm = { scope, nextEnabled, blockedByGlobal };
          innerCx.notify();
        },
        onCancelConfirm: (innerCx) => {
          rp.pendingConfirm = null;
          innerCx.notify();
        },
        onConfirmToggle: (scope, nextEnabled, innerCx) => {
          this.applyReviewModeToggle(rp, scope, nextEnabled, innerCx);
        },
      });
    }

    if (this.settingsModal) {
      const sm = this.settingsModal;
      this.gentleFonts = this.resolveHostFonts();
      const reviewVm = buildReviewModeViewModel(sm.reviewState, {
        hasRepo: Boolean(sm.cwd),
        loading: sm.reviewLoading,
        error: sm.reviewError,
      });
      const curSettings = settings() ?? {};
      const zoomPercent = Math.round((readHerdrZoom(curSettings) || 1) * 100);
      const terminalFontSize = this.gentleFonts?.monoFontSize
        ?? (typeof curSettings.font_size === "number" ? Math.round(curSettings.font_size) : 15);
      const uiFontSize = this.gentleFonts?.uiFontSize ?? UI_FONT_SIZE_LIMITS.default;
      return renderSettingsModal(
        {
          activePage: sm.activePage,
          expandedGroups: sm.expandedGroups,
          searchQuery: sm.searchQuery,
          searchInputState: sm.searchInputState,
          activeThemeId: shared(ACTIVE_THEME_SHARED_KEY) ?? sm.activeThemeId ?? "rosefall-pink",
          themeSearchQuery: sm.themeSearchQuery ?? "",
          themeSearchInputState: sm.themeSearchInputState ?? null,
          themeModeFilter: sm.themeModeFilter ?? "all",
          themeAccentInputState: sm.themeAccentInputState ?? null,
          themeStatusMsg: sm.themeStatusMsg ?? null,
          themeErrorMsg: sm.themeErrorMsg ?? null,
          availableFonts: sm.availableFonts ?? [],
          openFontPicker: sm.openFontPicker ?? null,
          fontSearchQuery: sm.fontSearchQuery ?? "",
          fontSearchInputState: sm.fontSearchInputState ?? null,
          fontListScroll: sm.fontListScroll ?? null,
          typographyStatusMsg: sm.typographyStatusMsg ?? null,
          zoomPercent,
          uiFontSize,
          terminalFontSize,
          voiceWaveformStyle: sm.voiceWaveformStyle,
          voiceSettings: sm.voiceSettings ?? DEFAULT_VOICE_SETTINGS,
          voiceSettingsStatus: sm.voiceSettingsStatus ?? null,
          voiceSettingsBusy: Boolean(sm.voiceSettingsBusy),
          composerLayout: shared(COMPOSER_LAYOUT_SHARED_KEY) ?? sm.composerLayout ?? loadComposerLayoutPrefs(),
          voiceReplacements: sm.voiceReplacements ?? [],
          voiceReplacementsFromInput: sm.voiceReplacementsFromInput ?? null,
          voiceReplacementsToInput: sm.voiceReplacementsToInput ?? null,
          voiceReplacementsTestInput: sm.voiceReplacementsTestInput ?? null,
          voiceReplacementsTestValue: sm.voiceReplacementsTestValue ?? "",
          voiceReplacementsStatus: sm.voiceReplacementsStatus ?? null,
          voiceReplacementsError: sm.voiceReplacementsError ?? null,
          voiceReplacementsBusy: Boolean(sm.voiceReplacementsBusy),
          previewPhase: sm.previewPhase,
          infoRows: sm.infoRows,
          healthOk: sm.healthOk,
          cleanSessionScreen: shared(CLEAN_SESSION_SCREEN_SHARED_KEY) !== false,
          reviewModeViewModel: reviewVm,
          reviewPendingConfirm: sm.reviewPendingConfirm,
          reviewBusy: sm.reviewBusy,
          stackUpdatesState: shared(STACK_UPDATES_SHARED_KEY) ?? sm.stackUpdatesState,
          stackUpdatesChecking: sm.stackUpdatesChecking,
          stackUpdatesError: sm.stackUpdatesError,
          stackUpgradePending: sm.stackUpgradePending,
          stackUpgradeLaunched: sm.stackUpgradeLaunched,
          stackUpdateRun: shared(STACK_UPDATE_RUN_SHARED_KEY) ?? sm.stackUpdateRun,
          dismissedStackRunId: shared(DISMISSED_STACK_RUN_SHARED_KEY) ?? sm.dismissedStackRunId ?? null,
          updateLogFiles: sm.updateLogFiles ?? [],
          updateLogsDir: sm.updateLogsDir ?? `${home()}/.gentle-shell/update-logs`,
          stackUpdateLogExpanded: sm.stackUpdateLogExpanded,
          updateLogScroll: sm.updateLogScroll,
          updateLogFollowEof: sm.updateLogFollowEof !== false,
          githubAuth: shared(GITHUB_AUTH_SHARED_KEY) ?? sm.githubAuth ?? null,
          githubAuthNotice: sm.githubAuthNotice ?? null,
          versionInventory: sm.versionInventory ?? null,
          profileActionNotice: sm.profileActionNotice ?? null,
          changelogProductId: sm.changelogProductId ?? "thiscloud-mod",
          changelogMetaByProduct: sm.changelogMetaByProduct ?? {},
          installedVersions: {
            "thiscloud-mod": sm.versionInventory?.thiscloudMod?.version ?? "0.12.0",
            "gentle-shell": (shared(STACK_UPDATES_SHARED_KEY) ?? sm.stackUpdatesState)?.gentleShellVersion ?? sm.versionInventory?.gentleShell?.version ?? null,
            "gentle-ai": (shared(STACK_UPDATES_SHARED_KEY) ?? sm.stackUpdatesState)?.gentleAiVersion ?? sm.versionInventory?.gentleAi?.version ?? null,
            engram: (shared(STACK_UPDATES_SHARED_KEY) ?? sm.stackUpdatesState)?.engramVersion ?? sm.versionInventory?.engram?.version ?? null,
            pi: (shared(STACK_UPDATES_SHARED_KEY) ?? sm.stackUpdatesState)?.piVersion ?? sm.versionInventory?.pi?.version ?? null,
            herdr: sm.herdrVersion ?? sm.versionInventory?.herdr?.version ?? null,
          },
          remoteChangelogs: sm.remoteChangelogs ?? {},
          changelogLoading: Boolean(sm.changelogLoading),
          changelogError: sm.changelogError ?? null,
          width: sm.width,
          height: sm.height,
          isExpanded: isFloatingWindowExpanded(sm, FLOATING_WINDOW_PRESETS.settings),
          isResizing: Boolean(sm.resize),
          focusHandle: sm.focus,
        },
        t,
        {
          fonts: this.gentleFonts,
          onKeyDown: (e, innerCx) => {
            const key = typeof e?.key === "string" ? e.key.toLowerCase() : "";
            if (key !== "escape") return;
            innerCx.stop_propagation();
            if (sm.reviewPendingConfirm) {
              sm.reviewPendingConfirm = null;
              innerCx.notify();
            } else if (sm.stackUpgradePending) {
              sm.stackUpgradePending = null;
              innerCx.notify();
            } else if (sm.openFontPicker) {
              sm.openFontPicker = null;
              sm.fontSearchQuery = "";
              sm.fontSearchInputState?.set_value?.("");
              innerCx.notify();
            } else {
              sm.updateLogScrollTimer?.cancel?.();
              sm.updateLogScroll?.release?.();
              sm.fontListScroll?.release?.();
              saveSettingsReloadPage(null);
              this.settingsModal = null;
              closeOverlay(props().overlay);
            }
          },
          onToggleExpand: (_e, innerCx) => this.handleFloatingWindowToggleExpand(sm, FLOATING_WINDOW_PRESETS.settings, innerCx),
          onResizeStart: (axis, e, innerCx) => this.handleFloatingWindowResizeStart(sm, axis, e, innerCx),
          onResizeMove: (e, innerCx) => this.handleFloatingWindowResizeMove(sm, FLOATING_WINDOW_PRESETS.settings, e, innerCx),
          onResizeEnd: (innerCx) => this.handleFloatingWindowResizeEnd(sm, FLOATING_WINDOW_PRESETS.settings, innerCx),
          onToggleGroup: (groupId, innerCx) => {
            sm.expandedGroups[groupId] = sm.expandedGroups[groupId] === false;
            innerCx.notify();
          },
          onSelectPage: (pageId, innerCx) => {
            sm.activePage = pageId;
            saveSettingsReloadPage(pageId);
            sm.reviewPendingConfirm = null;
            sm.stackUpgradePending = null;
            if (pageId === "updates.stack") {
              this.pollStackUpdateRun(innerCx);
              this.scrollSettingsUpdateLogToEof(innerCx);
              this.loadVersionInventory(innerCx);
              if (
                !isStackUpdatesCacheFresh(sm.stackUpdatesState)
                || !sm.stackUpdatesState?.releaseNotes
                || !Array.isArray(sm.stackUpdatesState?.extensionUpdates)
              ) {
                this.checkStackUpdates(innerCx, { force: true });
              }
            } else if (pageId === "updates.herdr") {
              this.pollStackUpdateRun(innerCx);
              this.scrollSettingsUpdateLogToEof(innerCx);
              this.loadVersionInventory(innerCx);
              this.probeGithubAuthStatus(innerCx);
            } else if (pageId === "integrations.install") {
              this.loadVersionInventory(innerCx);
              this.probeGithubAuthStatus(innerCx);
            } else if (pageId === "updates.changelog") {
              this.loadVersionInventory(innerCx);
              this.probeGithubAuthStatus(innerCx);
              this.loadProductChangelog(sm.changelogProductId ?? "thiscloud-mod", innerCx);
            }
            innerCx.notify();
          },
          onRefresh: (_e, innerCx) => {
            this.loadSettingsModalState(innerCx);
            this.loadVoiceReplacementsForSettings(innerCx);
            this.loadVoiceSettingsForSettings(innerCx);
            if (sm.activePage === "updates.stack") {
              this.pollStackUpdateRun(innerCx);
              this.checkStackUpdates(innerCx, { force: true });
            } else if (sm.activePage === "updates.herdr") {
              this.pollStackUpdateRun(innerCx);
              this.loadVersionInventory(innerCx);
            }
          },
          onClose: () => {
            sm.updateLogScrollTimer?.cancel?.();
            sm.updateLogScroll?.release?.();
            sm.fontListScroll?.release?.();
            saveSettingsReloadPage(null);
            this.settingsModal = null;
            closeOverlay(props().overlay);
          },
          onSelectTheme: (themeId, innerCx) => this.handleSelectHerdrTheme(themeId, innerCx),
          onUpdateVoiceSettings: (nextSettings, innerCx) => this.saveVoiceSettingsForSettings(nextSettings, innerCx),
          onAddVoiceReplacement: (innerCx) => {
            const from = sm.voiceReplacementsFromInput?.value?.() ?? "";
            const to = sm.voiceReplacementsToInput?.value?.() ?? "";
            const res = upsertVoiceReplacementRule(sm.voiceReplacements ?? [], from, to);
            if (!res.ok) {
              sm.voiceReplacementsError = res.error;
              sm.voiceReplacementsStatus = null;
              innerCx.notify();
              return;
            }
            sm.voiceReplacementsFromInput?.set_value?.("");
            sm.voiceReplacementsToInput?.set_value?.("");
            this.saveVoiceReplacementsForSettings(
              res.rules,
              res.updated ? `Regla actualizada: «${from.trim()}» → «${to.trim()}».` : `Regla agregada: «${from.trim()}» → «${to.trim()}».`,
              innerCx,
            );
          },
          onRemoveVoiceReplacement: (from, innerCx) => {
            const next = removeVoiceReplacementRule(sm.voiceReplacements ?? [], from);
            this.saveVoiceReplacementsForSettings(next, `Regla eliminada: «${from}».`, innerCx);
          },
          onMergeSuggestedVoiceReplacements: (innerCx) => {
            const res = mergeSuggestedVoiceReplacements(sm.voiceReplacements ?? []);
            if (res.addedCount === 0) {
              sm.voiceReplacementsStatus = "Todas las sugerencias dev/IA ya estaban cargadas.";
              sm.voiceReplacementsError = null;
              innerCx.notify();
              return;
            }
            this.saveVoiceReplacementsForSettings(
              res.rules,
              `Se cargaron ${res.addedCount} reglas sugeridas dev/IA.`,
              innerCx,
            );
          },
          onSetThemeModeFilter: (mode, innerCx) => {
            sm.themeModeFilter = mode;
            innerCx.notify();
          },
          onPickAccentSwatch: (hex, innerCx) => {
            sm.themeAccentInputState?.set_value?.(hex);
            this.handleApplyLiveAccentColor(hex, innerCx);
          },
          onApplyCustomAccent: (innerCx) => {
            const hex = sm.themeAccentInputState?.value?.() ?? "";
            this.handleApplyLiveAccentColor(hex, innerCx);
          },
          onImportTheme: (innerCx) => this.handleImportThemeJson(innerCx),
          onExportTheme: (innerCx) => this.handleExportThemeJson(innerCx),
          onResetDefaultTheme: (innerCx) => this.handleSelectHerdrTheme("rosefall-pink", innerCx),
          onZoomOut: (innerCx) => { run("app.zoom_out"); innerCx.notify(); },
          onZoomReset: (innerCx) => { run("app.zoom_reset"); innerCx.notify(); },
          onZoomIn: (innerCx) => { run("app.zoom_in"); innerCx.notify(); },
          onUiFontSizeDecrease: (innerCx) => this.handleAdjustUiFontSize(-1, innerCx),
          onUiFontSizeIncrease: (innerCx) => this.handleAdjustUiFontSize(1, innerCx),
          onFontSizeDecrease: (innerCx) => this.handleAdjustTerminalFontSize(-1, innerCx),
          onFontSizeIncrease: (innerCx) => this.handleAdjustTerminalFontSize(1, innerCx),
          onToggleFontPicker: (kind, innerCx) => {
            const next = sm.openFontPicker === kind ? null : kind;
            sm.openFontPicker = next;
            sm.fontSearchQuery = "";
            sm.fontSearchInputState?.set_value?.("");
            if (next) {
              try {
                const liveList = typeof fonts === "function" ? fonts() : [];
                if (Array.isArray(liveList) && liveList.length > 0) sm.availableFonts = liveList;
              } catch {}
              sm.fontSearchInputState?.focus?.();
            }
            innerCx.notify();
          },
          onSelectUiFont: (fontName, innerCx) => {
            sm.openFontPicker = null;
            sm.fontSearchQuery = "";
            sm.fontSearchInputState?.set_value?.("");
            this.handleUpdateTypographyPrefs({ uiFont: fontName }, innerCx, `Fuente de interfaz cambiada a ${fontName}.`);
          },
          onSelectMonoFont: (fontName, innerCx) => {
            sm.openFontPicker = null;
            sm.fontSearchQuery = "";
            sm.fontSearchInputState?.set_value?.("");
            this.handleUpdateTypographyPrefs({ monoFont: fontName }, innerCx, `Fuente monospace cambiada a ${fontName}.`);
          },
          onResetTypography: (innerCx) => this.handleResetTypographyPrefs(innerCx),
          onCheckStackUpdates: (innerCx) => {
            this.loadVersionInventory(innerCx);
            this.checkStackUpdates(innerCx, { force: true });
          },
          onLaunchInstallProfile: (profile, innerCx) => this.handleLaunchInstallProfile(profile, innerCx),
          onUpdateThiscloudMod: (innerCx) => this.handleUpdateThiscloudMod(innerCx),
          onSetupVoiceOffline: (innerCx) => this.handleSetupVoiceOffline(innerCx),
          onCheckHerdrUpdates: () => run("app.check_updates"),
          onLaunchGithubLogin: (innerCx) => this.handleLaunchGithubLogin(innerCx),
          onVerifyGithubAuth: (innerCx) => {
            sm.githubAuthNotice = null;
            this.probeGithubAuthStatus(innerCx, { force: true }).then((st) => {
              if (st?.loggedIn && sm.activePage === "updates.changelog") {
                this.loadProductChangelog(sm.changelogProductId ?? "thiscloud-mod", innerCx, { force: true });
              } else if (st?.loggedIn && sm.activePage === "updates.stack") {
                this.checkStackUpdates(innerCx, { force: true });
              }
            });
          },
          onDismissUpdateRun: (innerCx) => this.handleDismissStackUpdateRun(innerCx),
          onOpenChangelog: (innerCx) => {
            sm.activePage = "updates.changelog";
            saveSettingsReloadPage("updates.changelog");
            this.loadVersionInventory(innerCx);
            this.probeGithubAuthStatus(innerCx);
            this.loadUpdateLogFiles(innerCx);
            this.loadProductChangelog(sm.changelogProductId ?? "thiscloud-mod", innerCx);
            innerCx.notify();
          },
          onSelectChangelogProduct: (prodId, innerCx) => {
            sm.changelogProductId = prodId;
            this.loadProductChangelog(prodId, innerCx);
          },
          onRefreshChangelog: (prodId, innerCx) => this.loadProductChangelog(prodId, innerCx, { force: true }),
          onOpenHerdrWhatsNew: () => run("app.whats_new"),
          onGoToUpdates: (innerCx) => {
            sm.activePage = "updates.stack";
            saveSettingsReloadPage("updates.stack");
            this.pollStackUpdateRun(innerCx);
            innerCx.notify();
          },
          onRequestStackUpgrade: (scope, innerCx) => {
            sm.stackUpgradePending = { scope };
            sm.stackUpgradeLaunched = null;
            innerCx.notify();
          },
          onCancelStackUpgrade: (innerCx) => {
            sm.stackUpgradePending = null;
            innerCx.notify();
          },
          onConfirmStackUpgrade: (scope, innerCx) => this.launchStackUpgrade(scope, innerCx),
          onRetryStackUpgrade: (scope, innerCx) => {
            if (scope === "thiscloud-mod") {
              this.handleUpdateThiscloudMod(innerCx);
            } else {
              this.launchStackUpgrade(scope || "all", innerCx);
            }
          },
          onOpenUpdateLog: (logPath) => this.openStackUpdateLog(logPath),
          onCopyUpdateLog: (logPath, fallbackLines, innerCx) => this.copyStackUpdateLog(logPath, fallbackLines, innerCx),
          onToggleUpdateLog: (innerCx) => {
            const activeRun = shared(STACK_UPDATE_RUN_SHARED_KEY) ?? sm.stackUpdateRun;
            const current = sm.stackUpdateLogExpanded === null
              ? Boolean(activeRun && (activeRun.status === "running" || activeRun.status === "failed" || activeRun.status === "completed_with_errors"))
              : Boolean(sm.stackUpdateLogExpanded);
            sm.stackUpdateLogExpanded = !current;
            innerCx.notify();
            if (sm.stackUpdateLogExpanded && sm.updateLogFollowEof !== false) {
              this.scrollSettingsUpdateLogToEof(innerCx);
            }
          },
          onToggleUpdateLogFollowEof: (innerCx) => {
            sm.updateLogFollowEof = sm.updateLogFollowEof === false;
            innerCx.notify();
            if (sm.updateLogFollowEof) {
              this.scrollSettingsUpdateLogToEof(innerCx);
            }
          },
          onSelectVoiceWaveformStyle: (styleId, innerCx) => {
            const saved = saveVoiceWaveformStyle(styleId);
            sm.voiceWaveformStyle = saved;
            setShared(VOICE_WAVEFORM_SHARED_KEY, saved);
            innerCx.notify();
          },
          onUpdateComposerLayout: (nextPrefs, innerCx) => {
            const saved = saveComposerLayoutPrefs(nextPrefs);
            sm.composerLayout = saved;
            this.composerLayout = saved;
            setShared(COMPOSER_LAYOUT_SHARED_KEY, saved);
            innerCx.notify();
          },
          onToggleCleanSessionScreen: (next, innerCx) => {
            const enabled = next !== false;
            saveCleanSessionScreenPref(enabled);
            setShared(CLEAN_SESSION_SCREEN_SHARED_KEY, enabled);
            innerCx.notify();
          },
          onRequestReviewToggle: (scope, nextEnabled, blockedByGlobal, innerCx) => {
            sm.reviewPendingConfirm = { scope, nextEnabled, blockedByGlobal };
            innerCx.notify();
          },
          onCancelReviewConfirm: (innerCx) => {
            sm.reviewPendingConfirm = null;
            innerCx.notify();
          },
          onConfirmReviewToggle: (scope, nextEnabled, innerCx) => {
            const proxy = {
              cwd: sm.cwd,
              machine: sm.machine ?? null,
              get state() { return sm.reviewState; },
              set state(v) { sm.reviewState = v; },
              get busy() { return sm.reviewBusy; },
              set busy(v) { sm.reviewBusy = v; },
              get error() { return sm.reviewError; },
              set error(v) { sm.reviewError = v; },
              get pendingConfirm() { return sm.reviewPendingConfirm; },
              set pendingConfirm(v) { sm.reviewPendingConfirm = v; },
            };
            this.applyReviewModeToggle(proxy, scope, nextEnabled, innerCx);
          },
          onOpenProfiles: () => {
            const ov = props()?.overlay;
            this.handleComposerOpenProfilesModal(sm.snapshot);
            if (ov) closeOverlay(ov);
          },
          onOpenProviders: () => {
            const ov = props()?.overlay;
            this.handleComposerOpenProvidersModal(sm.snapshot);
            if (ov) closeOverlay(ov);
          },
          onOpenUsage: () => {
            const ov = props()?.overlay;
            this.handleComposerOpenUsageModal(sm.snapshot);
            if (ov) closeOverlay(ov);
          },
        },
      );
    }

    if (this.usagePopover) {
      const up = this.usagePopover;
      const usageModel = buildUsagePopoverModel(up.snapshot, { lastUsage: up.lastUsage });
      return renderUsagePopover(usageModel, t, {
        fonts: liveFonts,
        onClose: () => closeOverlay(props().overlay),
      });
    }

    if (this.contextPopover) {
      const cp = this.contextPopover;
      const model = buildComposerModel(cp.snapshot, {
        messageBreakdown: cp.messageBreakdown,
        machine: cp.machine,
        autoCompactEnabled: cp.autoCompactEnabled,
      });
      return renderContextPopover(model, t, {
        fonts: liveFonts,
        scrollHandle: cp.scroll,
        sessionInfoOpen: cp.sessionInfoOpen,
        compactSent: cp.compactSent,
        copiedField: cp.copiedField,
        savingAutoCompact: cp.savingAutoCompact,
        onToggleSessionInfo: () => {
          const nextExpanded = !cp.sessionInfoOpen;
          const currentOverlay = props()?.overlay;
          this.openContextPopover(
            cp.snapshot,
            { terminal: cp.terminal, machine: cp.machine },
            null,
            {
              anchorEvent: cp.anchorEvent,
              sessionInfoOpen: nextExpanded,
              messageBreakdown: cp.messageBreakdown,
              autoCompactEnabled: cp.autoCompactEnabled,
            },
          );
          if (currentOverlay) closeOverlay(currentOverlay);
        },
        onCompactNow: (cx) => this.handleContextCompactNow(cx),
        onToggleAutoCompact: (next, cx) => this.handleContextToggleAutoCompact(next, cx),
        onCopyField: (id, value, cx) => this.handleContextCopyField(id, value, cx),
        onClose: () => closeOverlay(props().overlay),
      });
    }

    if (this.mcpInspectorModal) {
      const modal = this.mcpInspectorModal;
      const allServers = this.getMcpInspectorServers(modal);
      modal.hasLiveControl = Boolean(modal.mcpState && Array.isArray(modal.mcpState.servers));
      modal.autoEnableCodemode = modal.mcpState ? modal.mcpState.autoEnableCodemode !== false : true;
      return renderMcpInspectorWindow(modal, allServers, t, {
        fonts: liveFonts,
        onSelectServer: (name, innerCx) => {
          modal.serverName = name;
          modal.syncedServerKey = null;
          modal.errorMessage = null;
          modal.statusMessage = null;
          this.syncMcpInspectorInputs(modal);
          innerCx.notify();
        },
        onToggleEnabled: (srv, enabled, innerCx) => {
          this.handleMcpAction(
            modal.snapshot,
            "set_server",
            { name: srv.name, patch: { enabled } },
            innerCx,
            {
              serverName: srv.name,
              successText: enabled ? `${srv.name} habilitado en esta sesión.` : `${srv.name} deshabilitado en esta sesión.`,
              modal,
            },
          );
        },
        onSelectExposure: (srv, exposure, innerCx) => {
          this.handleMcpAction(
            modal.snapshot,
            "set_server",
            { name: srv.name, patch: { exposure } },
            innerCx,
            {
              serverName: srv.name,
              successText: `Exposición de ${srv.name} cambiada a ${exposure} en esta sesión.`,
              modal,
            },
          );
        },
        onSelectProtocol: (srv, protocol, innerCx) => {
          this.handleMcpAction(
            modal.snapshot,
            "set_server",
            { name: srv.name, patch: { protocol } },
            innerCx,
            {
              serverName: srv.name,
              successText: `Protocolo de ${srv.name} ajustado a ${protocol}.`,
              modal,
            },
          );
        },
        onApplyTimeout: (srv, rawVal, innerCx) => {
          const v = validateTimeoutInput(rawVal);
          if (!v.ok) {
            modal.errorMessage = v.error;
            innerCx.notify();
            return;
          }
          modal.timeoutInput.set_value(String(v.value));
          this.handleMcpAction(
            modal.snapshot,
            "set_server",
            { name: srv.name, patch: { timeout: v.value } },
            innerCx,
            {
              serverName: srv.name,
              successText: `Timeout de ${srv.name} ajustado a ${v.value}s.`,
              modal,
            },
          );
        },
        onApplyDescription: (srv, rawDesc, innerCx) => {
          this.handleMcpAction(
            modal.snapshot,
            "set_server",
            { name: srv.name, patch: { description: String(rawDesc ?? "").trim() } },
            innerCx,
            {
              serverName: srv.name,
              successText: `Descripción de ${srv.name} actualizada para esta sesión.`,
              modal,
            },
          );
        },
        onSelectNewRuleExposure: (exp, innerCx) => {
          modal.newRuleExposure = exp;
          innerCx.notify();
        },
        onAddToolRule: (srv, rawPattern, exposure, innerCx) => {
          const check = validateToolExposurePattern(rawPattern);
          if (!check.ok) {
            modal.errorMessage = check.error;
            innerCx.notify();
            return;
          }
          const nextMap = { ...(srv.toolExposure ?? {}), [check.pattern]: exposure };
          modal.rulePatternInput.set_value("");
          this.handleMcpAction(
            modal.snapshot,
            "set_server",
            { name: srv.name, patch: { toolExposure: nextMap } },
            innerCx,
            {
              serverName: srv.name,
              successText: `Regla ${check.pattern} → ${exposure} agregada en esta sesión.`,
              modal,
            },
          );
        },
        onUpdateToolRule: (srv, pattern, exposure, innerCx) => {
          const nextMap = { ...(srv.toolExposure ?? {}), [pattern]: exposure };
          this.handleMcpAction(
            modal.snapshot,
            "set_server",
            { name: srv.name, patch: { toolExposure: nextMap } },
            innerCx,
            {
              serverName: srv.name,
              successText: `Regla ${pattern} actualizada a ${exposure}.`,
              modal,
            },
          );
        },
        onRemoveToolRule: (srv, pattern, innerCx) => {
          const nextMap = { ...(srv.toolExposure ?? {}) };
          delete nextMap[pattern];
          this.handleMcpAction(
            modal.snapshot,
            "set_server",
            { name: srv.name, patch: { toolExposure: nextMap } },
            innerCx,
            {
              serverName: srv.name,
              successText: `Regla ${pattern} eliminada.`,
              modal,
            },
          );
        },
        onSetSingleToolExposure: (srv, toolName, exposureOrNull, innerCx) => {
          const nextMap = { ...(srv.toolExposure ?? {}) };
          if (exposureOrNull === null) delete nextMap[toolName];
          else nextMap[toolName] = exposureOrNull;
          this.handleMcpAction(
            modal.snapshot,
            "set_server",
            { name: srv.name, patch: { toolExposure: nextMap } },
            innerCx,
            {
              serverName: srv.name,
              successText: exposureOrNull === null
                ? `${toolName} ahora hereda la exposición del servidor.`
                : `${toolName} → ${exposureOrNull} en esta sesión.`,
              modal,
            },
          );
        },
        onReconnect: (srv, innerCx) => {
          this.handleMcpAction(modal.snapshot, "reconnect", { name: srv.name }, innerCx, {
            serverName: srv.name,
            successText: `Reconexión solicitada para ${srv.name}.`,
            modal,
          });
        },
        onLogin: (srv, innerCx) => {
          this.handleMcpAction(modal.snapshot, "login", { name: srv.name }, innerCx, {
            serverName: srv.name,
            successText: `Inicio de sesión OAuth abierto para ${srv.name}.`,
            modal,
          });
        },
        onLogout: (srv, innerCx) => {
          this.handleMcpAction(modal.snapshot, "logout", { name: srv.name }, innerCx, {
            serverName: srv.name,
            successText: `Sesión OAuth cerrada para ${srv.name}.`,
            modal,
          });
        },
        onResetServer: (srv, innerCx) => {
          this.handleMcpAction(modal.snapshot, "reset_server", { name: srv.name }, innerCx, {
            serverName: srv.name,
            successText: `${srv.name} restablecido a sus defaults.`,
            modal,
          });
        },
        onToggleAutoCodemode: (nextVal, innerCx) => {
          this.handleMcpAction(modal.snapshot, "set_auto_enable_codemode", { value: nextVal }, innerCx, {
            successText: `autoEnableCodemode ${nextVal ? "activado" : "desactivado"} para esta sesión.`,
            modal,
          });
        },
        onRefresh: (innerCx) => {
          this.handleMcpAction(modal.snapshot, "refresh", {}, innerCx, {
            successText: "Catálogo y estado MCP actualizados.",
            modal,
          });
        },
        onClose: () => closeOverlay(props().overlay),
      });
    }

    if (this.railMode) {
      const ctx = readFocusedContext();
      const termKey = `${ctx.pane ?? ""}|${ctx.terminal ?? ""}|${ctx.cwd ?? ""}`;
      if (!checking() && termKey !== this.lastTerminalKey) {
        this.lastTerminalKey = termKey;
        cx.timer.after(1, (innerCx) => this.scheduleRefresh(innerCx, true));
      }
      const feedBucket = this.getFeedBucketForMachine(ctx.machine);
      const { snapshot } = matchSessionSnapshot(this.buildMatchTarget(ctx), feedBucket.snapshots);
      const companion = snapshot ? (feedBucket.companions.get(snapshot.identity.sessionId) ?? null) : null;
      const railMcpState = snapshot ? (feedBucket.mcpStates?.get(snapshot.identity.sessionId) ?? null) : null;
      const railJobsState = snapshot ? (feedBucket.jobsStates?.get(snapshot.identity.sessionId) ?? null) : null;
      const railTranscribeJobs = snapshot ? (feedBucket.transcribeBySession?.get(snapshot.identity.sessionId) ?? []) : [];
      const panelNode = findLayoutNode(layout(), "panel");
      const drawerOpen = Boolean(panelNode && !panelNode.hidden);
      const railShared = shared(RAIL_STATE_SHARED_KEY);
      const activeSection = normalizeRailSection(railShared?.section ?? readSavedRailSection());
      const railFallbackMcp = ctx.machine ? [] : this.fallbackMcpServers;
      const badges = buildRailBadges(snapshot, companion, railFallbackMcp, railMcpState, railJobsState, railTranscribeJobs);
      const currentZoom = readHerdrZoom(settings());
      const stackUpdatesState = shared(STACK_UPDATES_SHARED_KEY) ?? loadStackUpdatesCache();
      const stackUpdateRun = shared(STACK_UPDATE_RUN_SHARED_KEY) ?? null;
      const stackUpdateBadge = buildStackUpdatesViewModel(stackUpdatesState, { runState: stackUpdateRun }).railBadge;

      return renderActivityRail(
        { activeSection, drawerOpen, badges, zoom: currentZoom, stackUpdateBadge, fonts: liveFonts },
        t,
        {
          onOpenUpdates: () => this.handleComposerOpenSettingsModal(snapshot, ctx, "updates.stack"),
          onToggleDrawer: () => {
            if (drawerOpen) {
              setShared(RAIL_STATE_SHARED_KEY, { section: activeSection, open: false, t: Date.now() });
              run("layout.hide", { id: "panel" });
            } else {
              const sec = saveRailSection(activeSection);
              setShared(RAIL_STATE_SHARED_KEY, { section: sec, open: true, t: Date.now() });
              run("layout.select", { stack: "panel-body", child: "gentle-shell" });
              run("layout.show", { id: "panel" });
            }
          },
          onSelectSection: (sectionId) => {
            const next = resolveRailSectionClick(activeSection, drawerOpen, sectionId);
            saveRailSection(next.section);
            setShared(RAIL_STATE_SHARED_KEY, { section: next.section, open: next.open, t: Date.now() });
            if (next.open) {
              run("layout.select", { stack: "panel-body", child: "gentle-shell" });
              run("layout.show", { id: "panel" });
            } else {
              run("layout.hide", { id: "panel" });
            }
          },
          onUtilityAction: (utilId) => {
            if (utilId === "profiles") {
              this.handleComposerOpenProfilesModal(snapshot);
            } else if (utilId === "providers") {
              this.handleComposerOpenProvidersModal(snapshot);
            } else if (utilId === "usage") {
              this.handleComposerOpenUsageModal(snapshot);
            } else if (utilId === "settings") {
              this.handleComposerOpenSettingsModal(snapshot, ctx);
            }
          },
          onZoomIn: () => run("app.zoom_in"),
          onZoomOut: () => run("app.zoom_out"),
          onZoomReset: () => run("app.zoom_reset"),
        },
      );
    }

    if (this.composerMode) {
      const popupAction = shared(COMPOSER_POPUP_ACTION_KEY);
      if (
        !checking()
        && popupAction?.t
        && popupAction.t !== this.lastComposerPopupActionToken
        && (!popupAction.originId || popupAction.originId === this.composerOriginId)
      ) {
        this.lastComposerPopupActionToken = popupAction.t;
        if (popupAction.type === "pick-permission" && popupAction.modeId) {
          this.handleComposerPickPermissionMode(popupAction.modeId, cx, { fromRender: true });
        } else if (popupAction.type === "pick-attach" && popupAction.kind) {
          this.handleComposerAttachPickKind(popupAction.kind, cx, { fromRender: true });
        } else if (popupAction.type === "pick-quick-action" && popupAction.actionId) {
          this.handleComposerPickQuickAction(popupAction.actionId, cx);
        } else if (popupAction.type === "plan-see-all") {
          const snapNow = this.resolveComposerSnapshot(readFocusedContext(), cx);
          this.handleComposerOpenUsageModal(snapNow);
        } else if (popupAction.type === "plan-refresh") {
          const snapNow = this.resolveComposerSnapshot(readFocusedContext(), cx);
          this.handleComposerRefreshPlanUsage(snapNow, popupAction.providerId ?? null, cx);
        } else if (popupAction.type === "pick-effort" && popupAction.level) {
          this.handleComposerSetThinkingLevel(popupAction.level, cx, { fromRender: true });
        } else if (popupAction.type === "toggle-thinking-shown" && typeof popupAction.shown === "boolean") {
          this.handleComposerSetThinkingShown(popupAction.shown, cx, { fromRender: true });
        } else if (popupAction.type === "pick-model" && popupAction.provider && popupAction.modelId) {
          this.handleComposerPickModel(popupAction.provider, popupAction.modelId, cx, { fromRender: true });
        } else if (popupAction.type === "open-profiles-modal") {
          const snapNow = this.resolveComposerSnapshot(readFocusedContext(), cx);
          this.handleComposerOpenProfilesModal(snapNow);
        } else if (popupAction.type === "login-provider") {
          const snapNow = this.resolveComposerSnapshot(readFocusedContext(), cx);
          this.handleComposerOpenProvidersModal(snapNow);
        } else if (popupAction.type === "credentials-reloaded") {
          this.scheduleRefresh(cx, true);
        } else if (popupAction.type === "profile-applied" && popupAction.profileName) {
          const snapNow = this.resolveComposerSnapshot(readFocusedContext(), cx);
          const sidNow = snapNow?.identity?.sessionId ?? null;
          if (sidNow) {
            SHARED_FEED_CACHE.optimisticProfile.set(sidNow, { name: popupAction.profileName, at: Date.now() });
          }
          this.scheduleRefresh(cx, true);
        } else if (popupAction.type === "profile-cleared") {
          const snapNow = this.resolveComposerSnapshot(readFocusedContext(), cx);
          const sidNow = snapNow?.identity?.sessionId ?? null;
          if (sidNow) {
            SHARED_FEED_CACHE.optimisticProfile.set(sidNow, { name: null, at: Date.now() });
          }
          this.scheduleRefresh(cx, true);
        }
      }
      const ctx = readFocusedContext();
      const termKey = `${ctx.pane ?? ""}|${ctx.terminal ?? ""}|${ctx.cwd ?? ""}`;
      if (!checking() && termKey !== this.lastTerminalKey) {
        this.lastTerminalKey = termKey;
        this.syncComposerDraftForContext(ctx, cx);
        this.scheduleRefresh(cx, true);
      }
      const snapshot = this.resolveComposerSnapshot(ctx, cx);
      const sid = snapshot?.identity?.sessionId ?? null;
      let effectiveSnapshot = snapshot;
      const optModel = sid ? SHARED_FEED_CACHE.optimisticModel.get(sid) : null;
      if (optModel && effectiveSnapshot) {
        const liveProvider = effectiveSnapshot?.model?.provider ?? "";
        const liveId = effectiveSnapshot?.model?.id ?? "";
        if (
          (liveProvider === optModel.provider && liveId === optModel.id)
          || Date.now() - optModel.at > 8000
        ) {
          SHARED_FEED_CACHE.optimisticModel.delete(sid);
        } else {
          effectiveSnapshot = {
            ...effectiveSnapshot,
            model: {
              ...(effectiveSnapshot.model ?? {}),
              provider: optModel.provider,
              id: optModel.id,
            },
          };
        }
      }
      const composerBucket = this.getFeedBucketForMachine(ctx.machine);
      const companion = snapshot?.identity?.sessionId
        ? composerBucket.companions.get(snapshot.identity.sessionId) ?? null
        : null;
      const model = buildComposerModel(effectiveSnapshot, { machine: ctx.machine });
      const mascot = resolveMascotState(snapshot, companion, {
        frameIndex: this.mascotFrame,
        rotationTick: this.mascotRotation,
      });
      if (this.mascotInstanceId) {
        COMPOSER_MASCOT_BINDINGS.set(this.mascotInstanceId, {
          snapshot,
          companion,
          t,
          fonts: liveFonts,
          frameIndex: this.mascotFrame,
          rotationTick: this.mascotRotation,
          onMascotClick: (m) => this.handleComposerMascotClick(m, snapshot),
        });
        const mascotBindingSig = [
          mascot.active ? 1 : 0,
          mascot.kind ?? "",
          mascot.roleTitle ?? "",
          mascot.count ?? 0,
          mascot.label ?? "",
          t?.background ?? "",
          t?.accent ?? "",
          liveFonts?.uiFontSize ?? "",
        ].join("|");
        if (this.composerMascotView && mascotBindingSig !== this.lastMascotBindingSig) {
          this.lastMascotBindingSig = mascotBindingSig;
          if (!checking() && !this.mascotSyncTimer && typeof cx?.timer?.after === "function") {
            const syncHandle = this.trackTimer(cx.timer.after(0, (innerCx) => {
              this._timers?.delete(syncHandle);
              if (this.mascotSyncTimer === syncHandle) {
                this.mascotSyncTimer = null;
              }
              if (!this._closed && this.composerMascotView) {
                innerCx.notify(this.composerMascotView);
              }
            }));
            this.mascotSyncTimer = syncHandle;
          }
        }
      }
      this.syncMascotTimer(mascot.active, cx);
      this.ensureComposerTranscribePolling(snapshot, cx);
      const transcriptionBanner = buildTranscriptionBannerModel(this.transcribeJobs, {
        dismissedIds: this.dismissedTranscribeIds,
      });
      const optimistic = sid ? SHARED_FEED_CACHE.optimisticPermission.get(sid) : null;
      if (optimistic && effectiveSnapshot) {
        const liveMode = normalizePermissionMode(
          effectiveSnapshot?.permission?.mode ?? (effectiveSnapshot?.permission?.yolo ? "yolo" : "normal"),
        );
        if (liveMode === optimistic.mode || Date.now() - optimistic.at > 8000) {
          SHARED_FEED_CACHE.optimisticPermission.delete(sid);
        } else {
          effectiveSnapshot = {
            ...effectiveSnapshot,
            permission: { ...(effectiveSnapshot.permission ?? {}), mode: optimistic.mode },
          };
        }
      }
      const permissionsModel = buildPermissionsPopoverModel(effectiveSnapshot, {
        pendingMode: this.composerPendingPermissionMode,
        statusNote: this.composerPermissionStatusNote,
      });
      const optimisticEff = sid ? SHARED_FEED_CACHE.optimisticEffort.get(sid) : null;
      let effectiveEffortLevel = snapshot?.model?.effort ?? "medium";
      if (optimisticEff && snapshot) {
        const liveEff = normalizeEffortLevel(snapshot?.model?.effort ?? "medium");
        if (liveEff === optimisticEff.level || Date.now() - optimisticEff.at > 8000) {
          SHARED_FEED_CACHE.optimisticEffort.delete(sid);
        } else {
          effectiveEffortLevel = optimisticEff.level;
        }
      }
      const effortModel = buildEffortPopoverModel(snapshot, {
        levelOverride: effectiveEffortLevel,
        thinkingShown: this.composerThinkingShown !== false,
      });
      const activeRepoCwd = snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? ctx?.cwd ?? null;
      this.ensureComposerReviewModeLoaded(activeRepoCwd, cx, { machine: ctx.machine ?? null });
      const reviewModeState = this.resolveEffectiveReviewState(activeRepoCwd, ctx.machine ?? null);
      const reviewModeModel = buildReviewModeViewModel(reviewModeState, {
        hasRepo: Boolean(activeRepoCwd),
        loading: !reviewModeState,
      });
      const sharedWaveStyle = shared(VOICE_WAVEFORM_SHARED_KEY);
      const effectiveVoiceWaveStyle = sharedWaveStyle
        ? normalizeVoiceWaveformStyle(sharedWaveStyle)
        : (this.voiceWaveformStyle ?? DEFAULT_VOICE_WAVEFORM_STYLE);
      const sharedCompLayout = shared(COMPOSER_LAYOUT_SHARED_KEY);
      const effectiveComposerLayout = sharedCompLayout
        ? normalizeComposerLayoutPrefs(sharedCompLayout)
        : normalizeComposerLayoutPrefs(this.composerLayout);
      const voiceActiveNow = Boolean(this.voice?.state && this.voice.state !== "idle" && this.voice.state !== "error");
      const desiredLayoutGeom = resolveComposerShellLayout(effectiveComposerLayout, { voiceActive: voiceActiveNow });
      if (!checking() && this.composerInput && this.composerAppliedRows !== desiredLayoutGeom.effectiveRows) {
        this.composerAppliedRows = desiredLayoutGeom.effectiveRows;
        cx?.timer?.after?.(0, () => {
          this.composerInput?.set_rows?.(desiredLayoutGeom.effectiveRows);
        });
      }
      return renderComposerBar(model, t, {
        fonts: liveFonts,
        mascot,
        mascotElement: this.composerMascotView,
        composerLayout: effectiveComposerLayout,
        overlayPopupOpen: Boolean(shared(COMPOSER_OVERLAY_POPUP_SHARED_KEY)),
        voice: this.voice,
        voiceWaveformStyle: effectiveVoiceWaveStyle,
        voiceWaveformWidth: this.voiceWaveformWidth ?? 620,
        onVoiceWaveformWidthChange: (winWidth, innerCx) => {
          const zoom = readHerdrZoom(settings());
          const innerW = Math.max(180, Math.round(winWidth / zoom) - 126);
          if (Math.abs(innerW - (this.voiceWaveformWidth ?? 620)) >= 4) {
            this.voiceWaveformWidth = innerW;
            innerCx?.notify?.();
          }
        },
        autocomplete: this.composerAc,
        autocompleteScroll: this.composerAcScroll,
        attachments: this.composerAttachments,
        attachMenuOpen: this.composerAttachMenuOpen,
        permissionsModel,
        permissionsMenuOpen: this.composerPermissionsMenuOpen,
        reviewModeModel,
        effortModel,
        transcriptionBanner,
        textareaState: this.composerInput,
        hasText: Boolean(this.composerText && this.composerText.trim().length > 0),
        focused: this.composerFocused,
        sending: this.composerSending,
        deliveryNotice: this.composerDeliveryNotice,
        onSubmit: (cx) => this.handleComposerSubmit(cx, { deliverAs: "steer" }),
        onQueueFollowUp: (cx) => this.handleComposerSubmit(cx, { deliverAs: "followUp" }),
        onStop: (cx) => this.handleComposerStop(cx),
        onOpenContextPopover: (e) => this.openContextPopover(snapshot, ctx, e),
        onOpenUsagePopover: (e) => this.openUsagePopover(snapshot, e),
        onOpenPlanLimits: (e, innerCx) => this.handleComposerPlanLimitsClick(snapshot, e, innerCx),
        onOpenEffort: (e) => this.handleComposerEffortClick(snapshot, e),
        onOpenModelPicker: (e) => this.handleComposerModelClick(snapshot, e),
        onOpenQuickMenu: (e) => this.handleComposerQuickMenuClick(e),
        onOpenChanges: () => {
          const firstFile = snapshot?.changes?.files?.[0] ?? null;
          if (snapshot && firstFile) {
            this.handleInspectChange(snapshot, firstFile);
          } else {
            saveRailSection("changes");
            setShared(RAIL_STATE_SHARED_KEY, { section: "changes", open: true, t: Date.now() });
            run("layout.select", { stack: "panel-body", child: "gentle-shell" });
            run("layout.show", { id: "panel" });
          }
        },
        onPlusClick: (cx) => {
          this.composerAttachMenuOpen = false;
          this.composerPermissionsMenuOpen = false;
          if (this.composerInput) {
            if (this.composerAc?.open && this.composerText.trim() === "/") {
              this.closeComposerAutocomplete();
              this.composerText = "";
              this.composerInput.set_value("");
            } else {
              this.composerText = "/";
              this.composerInput.set_value("/");
              this.updateComposerAutocomplete("/", cx);
            }
            this.focusComposerInputAtEnd(cx);
            cx.notify();
          }
        },
        onAttachClick: (e) => this.handleComposerAttachClick(e),
        onAttachPickKind: (kind, cx) => this.handleComposerAttachPickKind(kind, cx),
        onCloseAttachMenu: (cx) => this.handleComposerCloseAttachMenu(cx),
        onPermissionsClick: (e) => this.handleComposerPermissionsClick(snapshot, e),
        onPickPermissionMode: (modeId, cx) => this.handleComposerPickPermissionMode(modeId, cx),
        onClosePermissionsMenu: (cx) => this.handleComposerClosePermissionsMenu(cx),
        onReviewModeClick: (e) => this.handleComposerReviewModeClick(snapshot, ctx, e),
        onRemoveAttachment: (uid, cx) => this.handleComposerRemoveAttachment(uid, cx),
        onTranscribeAttachment: (item, cx) => this.handleTranscribeAttachment(item, cx),
        onDismissTranscribe: (jobId, cx) => this.handleDismissTranscribeJob(jobId, cx),
        onCopyTranscribeOutput: (outPath, cx) => this.handleCopyTranscribeOutput(outPath, cx),
        onDropPaths: (paths, cx) => this.stageComposerAttachmentPaths(paths, cx),
        onAutocompletePick: (item, cx) => this.acceptComposerAutocomplete(item, cx),
        onMascotClick: (m) => this.handleComposerMascotClick(m, snapshot),
        onVoiceToggle: (cx) => this.handleComposerVoiceToggle(cx),
        onVoiceCancel: (cx) => this.handleComposerVoiceCancel(cx),
        onAutocompleteKey: (key, cx) => this.handleComposerAutocompleteKey(key, cx),
        isBrowsingHistory: isBrowsingPromptHistory(this.getComposerPromptHistory(snapshot)),
        onHistoryKey: (dir, mod, cx) => this.handleComposerHistoryKey(dir, mod, cx),
        onVerticalKey: (dir, cx) => this.handleComposerVerticalKey(dir, cx),
        onTabKey: (cx) => this.handleComposerTabKey(cx),
        onEscapeKey: (cx) => this.handleComposerEscapeKey(cx),
        onPasteAction: (cx) => this.handleComposerPasteAction(cx),
        onSyncCursorRange: (_cx, opts) => this.syncComposerCursorRange(opts),
      })
        .font_family(liveFonts.uiFont)
        .text_size(liveFonts.uiFontSize);
    }

    if (this.inspector) {
      const ins = this.inspector;
      const isExpanded = Boolean(ins.restoreSize)
        || (ins.width >= INSPECTOR_SIZE_LIMITS.expandedWidth && ins.height >= INSPECTOR_SIZE_LIMITS.expandedHeight);
      return renderAgentInspector({
        agent: ins.agent,
        thread: ins.thread,
        loading: ins.loading,
        copiedPath: ins.copiedKind === "path",
        copiedMarkdown: ins.copiedKind === "markdown",
        width: ins.width,
        height: ins.height,
        isExpanded,
        isResizing: Boolean(ins.resize),
        focusHandle: ins.focus,
        scroll: this.scroll,
        t,
        fonts: liveFonts,
        onCopyPath: (_e, cx) => {
          if (!ins.agent?.threadPath) return;
          this.setInspectorCopied("path", ins.agent.threadPath, cx);
        },
        onCopyMarkdown: (_e, cx) => this.handleInspectorCopyMarkdown(cx),
        onToggleExpand: (_e, cx) => this.handleInspectorToggleExpand(cx),
        onResizeStart: (axis, e, cx) => this.handleInspectorResizeStart(axis, e, cx),
        onResizeMove: (e, cx) => this.handleInspectorResizeMove(e, cx),
        onResizeEnd: (cx) => this.handleInspectorResizeEnd(cx),
        onClose: () => closeOverlay(props().overlay),
      });
    }

    if (this.jobInspector) {
      const ji = this.jobInspector;
      return renderJobInspector({
        job: ji.job,
        outputText: ji.outputText,
        outputPath: ji.outputPath,
        truncated: ji.truncated,
        loading: ji.loading,
        followTail: ji.followTail !== false,
        actionPending: ji.actionPending,
        actionNotice: ji.actionNotice,
        copiedPath: ji.copiedKind === "path",
        copiedOutput: ji.copiedKind === "output",
        width: ji.width,
        height: ji.height,
        isExpanded: Boolean(ji.restoreSize),
        isResizing: Boolean(ji.resize),
        focusHandle: ji.focus,
        scroll: this.scroll,
        t,
        fonts: liveFonts,
        onRefresh: (innerCx) => this.loadJobInspectorOutput(innerCx),
        onToggleFollowTail: (innerCx) => {
          ji.followTail = !ji.followTail;
          innerCx.notify();
          if (ji.followTail) this.scrollJobInspectorToEof(innerCx);
        },
        onPause: (innerCx) => this.handleJobInspectorAction("pause_job", innerCx),
        onResume: (innerCx) => this.handleJobInspectorAction("resume_job", innerCx),
        onCancel: (innerCx) => this.handleJobInspectorAction("cancel_job", innerCx),
        onRerun: (innerCx) => this.handleJobInspectorAction("rerun_job", innerCx),
        onCopyPath: (innerCx) => {
          const p = ji.outputPath || ji.job?.outputPath;
          if (p) this.setJobInspectorCopied("path", p, innerCx);
        },
        onCopyOutput: (innerCx) => {
          if (ji.outputText) this.setJobInspectorCopied("output", ji.outputText, innerCx);
        },
        onToggleExpand: (innerCx) => this.handleJobInspectorToggleExpand(innerCx),
        onResizeStart: (edge, e, innerCx) => this.handleJobInspectorResizeStart(edge, e, innerCx),
        onResizeMove: (e, innerCx) => this.handleJobInspectorResizeMove(e, innerCx),
        onResizeEnd: (innerCx) => this.handleJobInspectorResizeEnd(innerCx),
        onClose: () => closeOverlay(props().overlay),
      });
    }

    if (this.diffInspector) {
      const di = this.diffInspector;
      const diffState = di.selectedPath ? (di.diffCache.get(di.selectedPath) ?? null) : null;
      const isExpanded = Boolean(di.restoreSize)
        || (di.width >= DIFF_INSPECTOR_SIZE_LIMITS.expandedWidth && di.height >= DIFF_INSPECTOR_SIZE_LIMITS.expandedHeight);
      return renderDiffInspector({
        cwd: di.cwd,
        files: di.files,
        selectedPath: di.selectedPath,
        branch: di.branch,
        repoContext: di.repoContext,
        treeFilter: di.treeFilter,
        collapsedDirs: di.collapsedDirs,
        viewMode: di.viewMode,
        diffState,
        copiedKind: di.copiedKind,
        width: di.width,
        height: di.height,
        isExpanded,
        isResizing: Boolean(di.resize),
        focusHandle: di.focus,
        treeScroll: di.treeScroll,
        diffScroll: di.diffScroll,
        t,
        fonts: liveFonts,
        onSelectFile: (relPath, cx) => {
          di.selectedPath = relPath;
          this.loadDiffForPath(relPath, cx);
          cx.notify();
        },
        onToggleDir: (dirKey, cx) => {
          const next = new Set(di.collapsedDirs);
          if (next.has(dirKey)) next.delete(dirKey);
          else next.add(dirKey);
          di.collapsedDirs = next;
          cx.notify();
        },
        onSetFilter: (filter, cx) => {
          di.treeFilter = filter;
          cx.notify();
        },
        onSetViewMode: (mode, cx) => {
          di.viewMode = mode;
          cx.notify();
        },
        onCopyPath: (_e, cx) => {
          if (!di.selectedPath) return;
          this.setDiffCopied("path", di.selectedPath, cx);
        },
        onCopyAbsPath: (absPath, cx) => {
          if (!absPath) return;
          this.setDiffCopied("absPath", absPath, cx);
        },
        onCopyDiff: (_e, cx) => {
          const rawDiff = diffState?.parsed?.rawDiff;
          if (!rawDiff) return;
          this.setDiffCopied("diff", rawDiff, cx);
        },
        onOpenUrl: (url, cx) => {
          if (typeof url === "string" && url.startsWith("https://")) {
            cx.open_url(url);
          }
        },
        onOpenFolder: (dir) => {
          if (typeof dir === "string" && isAbsoluteCrossPlatformPath(dir)) {
            this.openExternalPath(dir);
          }
        },
        onToggleExpand: (_e, cx) => this.handleDiffToggleExpand(cx),
        onResizeStart: (axis, e, cx) => this.handleDiffResizeStart(axis, e, cx),
        onResizeMove: (e, cx) => this.handleDiffResizeMove(e, cx),
        onResizeEnd: (cx) => this.handleDiffResizeEnd(cx),
        onClose: () => closeOverlay(props().overlay),
      });
    }

    if (this.fileViewer) {
      const fv = this.fileViewer;
      this.gentleFonts = this.resolveHostFonts();
      const isExpanded = Boolean(fv.restoreSize)
        || (fv.width >= FILE_VIEWER_SIZE_LIMITS.expandedWidth && fv.height >= FILE_VIEWER_SIZE_LIMITS.expandedHeight);
      const rawFont = fv.editorState || fv.isLogStream ? settings() : null;
      const font = rawFont
        ? {
            ...rawFont,
            font_family: this.gentleFonts?.monoFont ?? rawFont.font_family,
            font_size: this.gentleFonts?.monoFontSize ?? rawFont.font_size,
          }
        : null;
      return renderFileViewer({
        relPath: fv.relPath,
        absPath: fv.absPath,
        language: fv.language,
        fileKind: fv.fileKind,
        isLogStream: Boolean(fv.isLogStream),
        followTail: Boolean(fv.followTail),
        logLines: fv.logLines,
        logScroll: fv.logScroll,
        viewMode: fv.viewMode,
        softWrap: fv.softWrap,
        editorState: fv.editorState,
        previewText: fv.originalText,
        imagePreview: fv.imagePreview,
        imageZoomMode: fv.imageZoomMode,
        imageZoomFactor: fv.imageZoomFactor,
        imageBackdrop: fv.imageBackdrop,
        font,
        fonts: this.gentleFonts,
        loading: fv.loading,
        error: fv.error,
        dirty: fv.dirty,
        saving: fv.saving,
        savedNotice: fv.savedNotice,
        formatNotice: fv.formatNotice,
        hasGitChange: fv.hasGitChange,
        copiedKind: fv.copiedKind,
        width: fv.width,
        height: fv.height,
        isExpanded,
        isResizing: Boolean(fv.resize),
        focusHandle: fv.focus,
        t,
        onSetViewMode: (nextMode, innerCx) => {
          if (fv.viewMode === nextMode) return;
          fv.viewMode = nextMode;
          innerCx.notify();
        },
        onToggleSoftWrap: (innerCx) => this.handleFileViewerToggleSoftWrap(innerCx),
        onToggleFollowTail: (innerCx) => {
          fv.followTail = !fv.followTail;
          innerCx.notify();
          if (fv.followTail) {
            this.scrollFileViewerLogToEof(innerCx);
          }
        },
        onFormatCode: (innerCx) => this.handleFileViewerFormatCode(innerCx),
        onImageZoom: (action, innerCx) => this.handleFileViewerImageZoom(action, innerCx),
        onToggleImageBackdrop: (innerCx) => {
          fv.imageBackdrop = fv.imageBackdrop === "light" ? "dark" : "light";
          innerCx.notify();
        },
        onOpenLink: (url, innerCx) => {
          if (typeof url === "string" && /^https?:\/\//i.test(url)) innerCx.open_url(url);
        },
        onSave: (_e, cx) => this.handleFileViewerSave(cx),
        onOpenDiff: () => {
          openOverlay({
            mod: "thiscloud-gentle-panel",
            kind: "window",
            frame: "none",
            key: "thiscloud-diff-inspector",
            props: {
              inspectChange: {
                cwd: fv.cwd,
                branch: fv.branch,
                files: fv.changeFiles,
                selectedPath: fv.relPath,
              },
            },
          });
        },
        onCopyPath: (_e, cx) => this.setFileViewerCopied("path", fv.absPath, cx),
        onCopyContent: (_e, cx) => {
          const val = fv.isLogStream ? fv.logRawText : fv.editorState?.value?.();
          if (typeof val === "string") this.setFileViewerCopied("content", val, cx);
        },
        onOpenExternal: () => {
          if (fv.absPath) this.openExternalPath(fv.absPath);
        },
        onToggleExpand: (_e, cx) => this.handleFileViewerToggleExpand(cx),
        onResizeStart: (axis, e, cx) => this.handleFileViewerResizeStart(axis, e, cx),
        onResizeMove: (e, cx) => this.handleFileViewerResizeMove(e, cx),
        onResizeEnd: (cx) => this.handleFileViewerResizeEnd(cx),
        onClose: () => {
          fv.logTailTimer?.cancel?.();
          fv.logScrollTimer?.cancel?.();
          fv.logScroll?.release?.();
          this.cleanupFileViewerPreview(fv);
          fv.editorState?.release?.();
          this.fileViewer = null;
          closeOverlay(props().overlay);
        },
      });
    }

    if (this.filesMenu) {
      const fm = this.filesMenu;
      const overlayId = props().overlay;
      return renderFilesPopupMenu({
        items: fm.items,
        focusHandle: fm.focus,
        scroll: fm.scroll,
        rowHeight: fm.rowHeight,
        t,
        fonts: liveFonts,
        onPick: (item, cx) => {
          const handler = FILES_MENU_HANDLERS.get(fm.menuId);
          FILES_MENU_HANDLERS.delete(fm.menuId);
          fm.scroll?.release?.();
          closeOverlay(overlayId);
          handler?.(item, cx);
        },
        onClose: () => {
          FILES_MENU_HANDLERS.delete(fm.menuId);
          fm.scroll?.release?.();
          closeOverlay(overlayId);
        },
      });
    }

    if (this.sessionsModal) {
      const sm = this.sessionsModal;
      const isExpanded = Boolean(sm.restoreSize)
        || (sm.width >= SESSIONS_MODAL_SIZE_LIMITS.expandedWidth && sm.height >= SESSIONS_MODAL_SIZE_LIMITS.expandedHeight);
      return renderSessionsModal({
        cwd: sm.cwd,
        sessions: sm.sessions,
        hasMore: sm.hasMore,
        activeSessionId: sm.activeSessionId,
        liveSessionIds: sm.liveSessionIds,
        scope: sm.scope,
        loading: sm.loading,
        error: sm.error,
        searchInput: sm.searchInput,
        searchQuery: sm.searchQuery,
        renamingSession: sm.renamingSession,
        renameInput: sm.renameInput,
        renameError: sm.renameError,
        confirmingTrash: sm.confirmingTrash,
        copiedId: sm.copiedId,
        width: sm.width,
        height: sm.height,
        isExpanded,
        isResizing: Boolean(sm.resize),
        focusHandle: sm.focus,
        listScroll: sm.listScroll,
        t,
        fonts: liveFonts,
        onSetScope: (nextScope, cx) => {
          if (sm.scope === nextScope) return;
          sm.scope = nextScope;
          sm.limit = SESSIONS_PAGE_SIZE;
          this.loadModalSessions(cx);
        },
        onRefresh: (cx) => this.loadModalSessions(cx),
        onClearSearch: (_e, cx) => {
          sm.searchInput.set_value("");
          sm.searchQuery = "";
          cx.notify();
        },
        onLoadOlder: (cx) => {
          sm.limit += SESSIONS_PAGE_SIZE;
          this.loadModalSessions(cx);
        },
        onNewSession: () => {
          this.handleNewSession(sm.cwd, sm.machine ?? null);
          closeOverlay(props().overlay);
        },
        onResumeSession: (sess, mode) => {
          this.handleResumeSession(sess, mode, sm.machine ?? null);
          closeOverlay(props().overlay);
        },
        onStartRename: (sess, cx) => {
          sm.confirmingTrash = null;
          sm.renamingSession = sess;
          sm.renameError = null;
          sm.renameInput.set_value(sess.name || sess.displayTitle || "");
          sm.renameInput.focus();
          cx.notify();
        },
        onConfirmRename: (cx) => this.confirmModalRenameSession(cx),
        onCancelRename: (cx) => {
          sm.renamingSession = null;
          sm.renameError = null;
          cx.notify();
        },
        onRequestTrash: (sess, cx) => {
          sm.renamingSession = null;
          sm.confirmingTrash = sess;
          cx.notify();
        },
        onConfirmTrash: (sess, cx) => this.confirmModalTrashSession(sess, cx),
        onCancelTrash: (cx) => {
          sm.confirmingTrash = null;
          cx.notify();
        },
        onOpenSessionMenu: (sess, e, cx) => this.openSessionContextMenu(sess, e, cx, sm),
        onToggleExpand: (_e, cx) => this.handleSessionsModalToggleExpand(cx),
        onResizeStart: (axis, e, cx) => this.handleSessionsModalResizeStart(axis, e, cx),
        onResizeMove: (e, cx) => this.handleSessionsModalResizeMove(e, cx),
        onResizeEnd: (cx) => this.handleSessionsModalResizeEnd(cx),
        onClose: () => closeOverlay(props().overlay),
      });
    }

    const ctx = readFocusedContext();
    const termKey = `${ctx.pane ?? ""}|${ctx.terminal ?? ""}|${ctx.cwd ?? ""}`;
    if (!checking() && termKey !== this.lastTerminalKey) {
      this.lastTerminalKey = termKey;
      this.changesShowAll = false;
      this.mcpShowDisabled = false;
      this.mcpExpandedServer = null;
      this.mcpErrorMessage = null;
      this.mcpStatusMessage = null;
      cx.timer.after(1, (cx) => this.scheduleRefresh(cx, true));
    }

    const meta = ctx.terminal ? this.terminalMeta.get(ctx.terminal) : null;
    const feedBucket = this.getFeedBucketForMachine(ctx.machine);
    const { snapshot } = matchSessionSnapshot(this.buildMatchTarget(ctx, meta), feedBucket.snapshots);
    const companion = snapshot ? feedBucket.companions.get(snapshot.identity.sessionId) ?? null : null;
    const oddTaskFile = snapshot && !ctx.machine ? (this.oddFileCache.get(snapshot.identity.sessionId)?.path ?? null) : null;
    const activeFilesRoot = snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? meta?.cwd ?? ctx.cwd ?? null;
    const expectedFilesKey = activeFilesRoot ? `${ctx.machine ?? "local"}|${activeFilesRoot}` : null;
    if (!checking() && expectedFilesKey && expectedFilesKey !== this.filesKey) {
      const nextRoot = activeFilesRoot;
      const nextMachine = ctx.machine ?? null;
      cx.timer.after(1, (cx) => {
        if (this.filesKey !== expectedFilesKey) this.loadFilesRoot(nextRoot, cx, nextMachine);
      });
    }
    const activeAgentDir = snapshot?.identity?.agentDir ?? feedBucket.roots?.[0] ?? (ctx.machine ? null : `${home()}/.gentle-shell/agent`);
    const expectedSessionsKey = activeAgentDir
      ? `${ctx.machine ?? "local"}|${activeAgentDir.replace(/\/+$/, "")}/sessions|${activeFilesRoot || ""}|${this.sessionsScope}`
      : null;
    if (!checking() && expectedSessionsKey && expectedSessionsKey !== this.sessionsKey) {
      const nextDir = activeAgentDir;
      const nextCwd = activeFilesRoot;
      const nextScope = this.sessionsScope;
      const nextMachine = ctx.machine ?? null;
      cx.timer.after(1, (cx) => {
        if (this.sessionsKey !== expectedSessionsKey) {
          this.loadSessionsList(nextDir, nextCwd, nextScope, cx, nextMachine);
        }
      });
    }

    const projectLabel = shortFolder(snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? ctx.cwd) ?? ctx.spaceName ?? "Gentle Shell";
    const modelId = snapshot?.model?.id ?? null;
    const headerModelBadge = modelId || companion?.provider || null;
    const railShared = shared(RAIL_STATE_SHARED_KEY);
    const activeSection = normalizeRailSection(railShared?.section ?? readSavedRailSection());
    const sectionMeta = getRailSectionMeta(activeSection);
    const branchName = snapshot?.project?.branch ?? snapshot?.changes?.branch ?? null;
    const changesCount = Array.isArray(snapshot?.changes?.files) ? snapshot.changes.files.length : 0;

    const topHeader = h_flex()
      .id("gentle-panel-header")
      .w_full()
      .flex_none()
      .px(12)
      .py(8)
      .gap(8)
      .items_center()
      .border_b_1()
      .border_color(t.border)
      .child(
        div()
          .flex_none()
          .text_color(t.accent ?? t.muted)
          .child(svg(sectionMeta.icon).size(15)),
      )
      .child(div().text_size(sz(12.5)).font_semibold().text_color(t.foreground).flex_none().child(sectionMeta.label))
      .child(div().flex_1().min_w(0).truncate().text_size(sz(11.5)).text_color(t.muted).child(projectLabel))
      .when(Boolean(headerModelBadge) && activeSection !== "files", (el) =>
        el.child(
          div()
            .px(6)
            .py(1.5)
            .rounded(5)
            .bg(t.selected)
            .text_size(sz(10))
            .font_medium()
            .text_color(t.accent)
            .flex_none()
            .child(headerModelBadge),
        ),
      )
      .when(Boolean(snapshot), (el) => el.child(this.renderStatusBadge(snapshot, t, liveFonts)));

    const renderActiveSectionContent = () => {
      if (activeSection === "files") {
        return renderFilesCard({
          fonts: liveFonts,
          rootLabel: shortFolder(activeFilesRoot),
          hasRoot: Boolean(activeFilesRoot),
          loading: this.filesLoading,
          error: this.filesError,
          entriesByDir: this.filesEntries,
          expandedDirs: this.filesExpanded,
          ignoredPaths: this.filesIgnored,
          showIgnored: this.filesShowIgnored,
          changeFiles: snapshot?.changes?.files ?? [],
          searchInput: this.filesSearchInput,
          searchQuery: this.filesSearchQuery,
          allIndexedFiles: this.filesIndex,
          inlineOp: this.filesInlineOp,
          inlineInput: this.filesInlineInput,
          inlineError: this.filesInlineError,
          clipboard: this.filesClipboard,
          copiedPath: this.filesCopiedPath,
          collapsed: false,
          fullHeight: true,
          treeScroll: this.filesTreeScroll,
          t,
          onToggle: () => {},
          onStartNewFile: (_e, cx) => this.startFilesInlineOp("new-file", "", cx),
          onStartNewFolder: (_e, cx) => this.startFilesInlineOp("new-folder", "", cx),
          onOpenDotsMenu: (e, cx) => this.openFilesDotsMenu(e, cx),
          onClearSearch: (_e, cx) => {
            this.filesSearchInput.set_value("");
            this.filesSearchQuery = "";
            cx.notify();
          },
          onConfirmInline: (cx) => this.confirmFilesInlineOp(cx),
          onCancelInline: (cx) => {
            this.filesInlineOp = null;
            this.filesInlineError = null;
            cx.notify();
          },
          onToggleDir: (relDir, cx) => this.toggleFilesDir(relDir, cx),
          onOpenFile: (relPath) => this.openFileInViewer(snapshot, relPath),
          onOpenRowMenu: (row, e, cx) => this.openFilesRowContextMenu(snapshot, row, e, cx),
        });
      }

      if (activeSection === "sessions") {
        return renderSessionsCard({
          fonts: liveFonts,
          sessions: this.sessionsList,
          hasMore: this.sessionsHasMore,
          activeSessionId: snapshot?.identity?.sessionId ?? null,
          liveSessionIds: new Set(feedBucket.snapshots.map((s) => s.identity?.sessionId).filter(Boolean)),
          scope: this.sessionsScope,
          loading: this.sessionsLoading,
          error: this.sessionsError,
          searchInput: this.sessionsSearchInput,
          searchQuery: this.sessionsSearchQuery,
          renamingSession: this.renamingSession,
          renameInput: this.renameSessionInput,
          renameError: this.renameSessionError,
          confirmingTrash: this.confirmingTrashSession,
          copiedId: this.sessionsCopiedId,
          collapsed: false,
          fullHeight: true,
          listScroll: this.sessionsListScroll,
          t,
          onToggle: () => {},
          onNewSession: () => this.handleNewSession(activeFilesRoot, ctx.machine ?? null),
          onOpenModal: () => this.openSessionsModal(activeAgentDir, activeFilesRoot, snapshot?.identity?.sessionId ?? null, ctx.machine ?? null),
          onRefresh: (cx) => this.loadSessionsList(activeAgentDir, activeFilesRoot, this.sessionsScope, cx, ctx.machine ?? null),
          onSetScope: (nextScope, cx) => {
            if (this.sessionsScope === nextScope) return;
            this.sessionsScope = nextScope;
            this.loadSessionsList(activeAgentDir, activeFilesRoot, nextScope, cx, ctx.machine ?? null);
          },
          onClearSearch: (_e, cx) => {
            this.sessionsSearchInput.set_value("");
            this.sessionsSearchQuery = "";
            cx.notify();
          },
          onResumeSession: (sess, mode) => this.handleResumeSession(sess, mode, ctx.machine ?? null),
          onStartRename: (sess, cx) => this.startRenameSession(sess, cx),
          onConfirmRename: (cx) => this.confirmRenameSession(cx),
          onCancelRename: (cx) => {
            this.renamingSession = null;
            this.renameSessionError = null;
            cx.notify();
          },
          onRequestTrash: (sess, cx) => {
            this.renamingSession = null;
            this.confirmingTrashSession = sess;
            cx.notify();
          },
          onConfirmTrash: (sess, cx) =>
            this.confirmTrashSession(sess, new Set(feedBucket.snapshots.map((s) => s.identity?.sessionId).filter(Boolean)), cx, ctx.machine ?? null),
          onCancelTrash: (cx) => {
            this.confirmingTrashSession = null;
            cx.notify();
          },
          onOpenSessionMenu: (sess, e, cx) => this.openSessionContextMenu(sess, e, cx),
        });
      }

      if (activeSection === "notes") {
        const sharedNotes = shared(NOTES_SHARED_KEY);
        if (sharedNotes?.t && sharedNotes.t !== this.notesLastSharedToken && Array.isArray(sharedNotes.notes)) {
          this.notesLastSharedToken = sharedNotes.t;
          this.notesList = sharedNotes.notes;
          if (sharedNotes.deletedIds && typeof sharedNotes.deletedIds === "object") {
            this.notesDeletedIds = sharedNotes.deletedIds;
          }
        }
        const activeNoteScope = this.resolveActiveNoteScope(ctx, snapshot);
        if (this.notesLastScopeKey !== activeNoteScope.scopeKey) {
          if (this.notesLastScopeKey !== null && this.notesSelectedId) {
            this.notesSelectedId = null;
            this.notesConfirmDeleteId = null;
            this.scheduleNotesDiskFlush({ immediate: true });
          }
          this.notesExportNotice = null;
          this.notesLastScopeKey = activeNoteScope.scopeKey;
        }
        if (!checking() && activeNoteScope.workspaceKey !== "global") {
          const adopted = adoptLegacyUnscopedNotes(this.notesList, activeNoteScope);
          if (adopted.changed) {
            this.persistNotes(adopted.notes, { immediate: true });
          }
        }
        return renderNotesCard({
          notes: this.notesList,
          activeScope: activeNoteScope,
          selectedNoteId: this.notesSelectedId,
          searchInput: this.notesSearchInput,
          searchQuery: this.notesSearchQuery,
          colorFilter: this.notesColorFilter,
          titleInput: this.notesTitleInput,
          bodyInput: this.notesBodyInput,
          listScroll: this.notesListScroll,
          confirmDeleteId: this.notesConfirmDeleteId,
          copiedId: this.notesCopiedId,
          pastedId: this.notesPastedId,
          exportNotice: this.notesExportNotice,
          exporting: this.notesExporting,
          fonts: liveFonts,
          t,
          onCreateNote: (innerCx) => this.handleCreateNote(innerCx, activeNoteScope),
          onExportNotes: (innerCx) => this.handleExportAllNotes(innerCx, activeNoteScope),
          onOpenExportedFile: (filePath) => this.handleOpenExportedNotesFile(filePath),
          onCopyExportedMarkdown: (innerCx) => this.handleCopyExportedNotesMarkdown(innerCx),
          onDismissExportNotice: (innerCx) => {
            this.notesExportNotice = null;
            innerCx.notify();
          },
          onActivateNote: (noteId, focusTarget, innerCx) => this.activateNoteInline(noteId, focusTarget, innerCx),
          onDeactivateNote: (innerCx) => this.deactivateNoteInline(innerCx),
          onClearSearch: (innerCx) => {
            this.notesSearchInput.set_value("");
            this.notesSearchQuery = "";
            innerCx.notify();
          },
          onSetColorFilter: (nextFilter, innerCx) => {
            this.notesColorFilter = nextFilter;
            innerCx.notify();
          },
          onTogglePin: (noteId, innerCx) => this.handleTogglePinNote(noteId, innerCx),
          onCopyNote: (note, innerCx) => this.handleCopyNote(note, innerCx),
          onPasteNote: (noteId, innerCx) => this.handlePasteIntoNote(noteId, innerCx),
          onRequestDelete: (noteId, innerCx) => {
            this.notesConfirmDeleteId = this.notesConfirmDeleteId === noteId ? null : noteId;
            innerCx.notify();
          },
          onConfirmDelete: (noteId, innerCx) => this.handleDeleteNote(noteId, innerCx),
          onCancelDelete: (innerCx) => {
            this.notesConfirmDeleteId = null;
            innerCx.notify();
          },
          onChangePostitColor: (colorId, innerCx) => {
            this.updateActiveNotePatch({ color: normalizeNoteColor(colorId) }, innerCx, { immediate: true });
          },
          onApplyInlineFormat: (format, innerCx) => this.handleApplyNoteInlineFormat(format, innerCx),
          onApplyListFormat: (kind, innerCx) => this.handleApplyNoteListFormat(kind, innerCx),
        });
      }

      let cardEl;
      if (activeSection === "todos") {
        cardEl = renderTodosCard(snapshot, t, {
          fonts: liveFonts,
          collapsed: false,
          copiedKind: this.copiedKind,
          oddTaskFile,
          projectLabel,
          onToggle: () => {},
          onCopy: (kind, text, cx) => this.handleCopy(kind, text, cx),
        });
      } else if (activeSection === "agents") {
        const sid = snapshot?.identity?.sessionId;
        const activeJobsState = sid ? (feedBucket.jobsStates?.get(sid) ?? null) : null;
        const activeTranscribeJobs = sid ? (feedBucket.transcribeBySession?.get(sid) ?? []) : [];
        cardEl = v_flex()
          .w_full()
          .gap(10)
          .child(
            renderAgentsCard(snapshot, companion, t, {
              fonts: liveFonts,
              collapsed: Boolean(this.collapsed?.agents),
              cancellingIds: this.cancellingAgents,
              liveStepsById: ctx.machine ? new Map() : this.agentLiveSteps,
              historicalTasks: ctx.machine ? [] : this.historicalTasks,
              homeDir: feedBucket.homeDir || home(),
              onToggle: (_e, innerCx) => {
                this.collapsed = { ...(this.collapsed || {}), agents: !this.collapsed?.agents };
                saveCollapsedState(this.collapsed);
                innerCx.notify();
              },
              onCancelAgent: (agentId, innerCx) => this.handleCancelAgent(snapshot, agentId, innerCx),
              onInspectAgent: (agent) => this.handleInspectAgent(agent),
            }),
          )
          .child(
            renderJobsCard(snapshot, activeJobsState, activeTranscribeJobs, t, {
              fonts: liveFonts,
              collapsed: Boolean(this.collapsed?.jobs),
              pendingActionsById: this.jobPendingActions,
              onToggle: (_e, innerCx) => {
                this.collapsed = { ...(this.collapsed || {}), jobs: !this.collapsed?.jobs };
                saveCollapsedState(this.collapsed);
                innerCx.notify();
              },
              onInspectJob: (job) => this.handleInspectJob(snapshot, job),
              onPauseJob: (job, innerCx) => this.handleJobAction(snapshot, job, "pause_job", innerCx),
              onResumeJob: (job, innerCx) => this.handleJobAction(snapshot, job, "resume_job", innerCx),
              onCancelJob: (job, innerCx) => this.handleJobAction(snapshot, job, "cancel_job", innerCx),
              onRerunJob: (job, innerCx) => this.handleJobAction(snapshot, job, "rerun_job", innerCx),
            }),
          );
      } else if (activeSection === "changes") {
        cardEl = renderChangesCard(snapshot, t, {
          fonts: liveFonts,
          collapsed: false,
          showAll: Boolean(this.changesShowAll),
          copiedPath: this.copiedChangePath,
          onToggle: () => {},
          onToggleShowAll: (_e, cx) => {
            this.changesShowAll = !this.changesShowAll;
            cx.notify();
          },
          onOpenChangesTab: () => this.handleOpenChangesTab(),
          onInspectFile: (file) => this.handleInspectChange(snapshot, file),
          onCopyFilePath: (relPath, cx) => this.handleCopyChangePath(relPath, cx),
        });
      } else if (activeSection === "stats") {
        cardEl = renderStatsCard(snapshot, t, {
          fonts: liveFonts,
          collapsed: false,
          refreshingUsage: Boolean(this.refreshingUsage),
          onToggle: () => {},
          onRefreshUsage: (provider, cx) => this.handleRefreshUsage(snapshot, provider, cx),
        });
      } else if (activeSection === "integrations") {
        const bridgeAuthEvt = shared("thiscloud.bridgeAuth.updated.v1");
        let forceBridgeProbe = false;
        if (!checking() && bridgeAuthEvt?.t && bridgeAuthEvt.t !== this.lastBridgeAuthRefreshToken) {
          this.lastBridgeAuthRefreshToken = bridgeAuthEvt.t;
          forceBridgeProbe = true;
          SHARED_FEED_CACHE.cliBridgeProbes.clear();
          cx.timer.after(20, (innerCx) => this.scheduleRefresh(innerCx, true));
        }
        const extStatuses = snapshot?.identity?.sessionId
          ? feedBucket.extensionStatuses?.get(snapshot.identity.sessionId)?.statuses ?? null
          : null;
        const probeAgentDir = snapshot?.identity?.agentDir ?? activeAgentDir ?? null;
        const probeCwd = snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? snapshot?.identity?.cwd ?? ctx?.cwd ?? null;
        const cliBridges = probeAgentDir
          ? this.ensureCliBridgesProbed(probeAgentDir, probeCwd, cx, { force: forceBridgeProbe })
          : null;
        cardEl = renderIntegrationsCard(snapshot, companion, t, {
          fonts: liveFonts,
          collapsed: false,
          onToggle: () => {},
          extensionStatuses: extStatuses,
          cliBridges,
          onQuickAction: (action) => this.handleIntegrationQuickAction(snapshot, action),
        });
      } else {
        const mcpState = snapshot?.identity?.sessionId
          ? (feedBucket.mcpStates?.get(snapshot.identity.sessionId) ?? null)
          : null;
        cardEl = renderMcpServersCard(companion, ctx.machine ? [] : this.fallbackMcpServers, t, {
          fonts: liveFonts,
          collapsed: false,
          showDisabled: Boolean(this.mcpShowDisabled),
          mcpState,
          scopeMode: this.mcpScopeMode ?? "session",
          filter: this.mcpFilter,
          search: this.mcpSearch,
          searchInput: this.mcpSearchInput,
          expandedServer: this.mcpExpandedServer,
          busyServer: this.mcpBusyServer,
          statusMessage: this.mcpStatusMessage,
          errorMessage: this.mcpErrorMessage,
          onToggle: () => {},
          onToggleDisabled: (_e, innerCx) => {
            this.mcpShowDisabled = !this.mcpShowDisabled;
            innerCx.notify();
          },
          onSelectScopeMode: (nextMode, innerCx) => {
            this.mcpScopeMode = nextMode === "global" ? "global" : "session";
            if (this.mcpScopeMode === "global" && this.mcpFilter === "overrides") {
              this.mcpFilter = "all";
            }
            innerCx.notify();
          },
          onSelectFilter: (nextFilter, innerCx) => {
            this.mcpFilter = nextFilter;
            innerCx.notify();
          },
          onToggleExpandServer: (serverName, innerCx) => {
            this.mcpExpandedServer = this.mcpExpandedServer === serverName ? null : serverName;
            innerCx.notify();
          },
          onToggleServerEnabled: (srv, enabled, innerCx) => {
            this.handleMcpAction(snapshot, "set_server", { name: srv.name, patch: { enabled } }, innerCx, {
              serverName: srv.name,
              successText: enabled ? `${srv.name} habilitado en esta sesión.` : `${srv.name} deshabilitado en esta sesión.`,
            });
          },
          onToggleServerGlobal: (srv, enabled, innerCx) => {
            this.handleMcpAction(snapshot, "set_global_enabled", { name: srv.name, enabled }, innerCx, {
              serverName: srv.name,
              successText: enabled
                ? `${srv.name} activado globalmente en mcp.json.`
                : `${srv.name} quitado del inicio global (disponible por sesión).`,
            });
          },
          onSetServerExposure: (srv, exposure, innerCx) => {
            this.handleMcpAction(snapshot, "set_server", { name: srv.name, patch: { exposure } }, innerCx, {
              serverName: srv.name,
              successText: `Exposición de ${srv.name} → ${exposure}.`,
            });
          },
          onReconnectServer: (srv, innerCx) => {
            this.handleMcpAction(snapshot, "reconnect", { name: srv.name }, innerCx, {
              serverName: srv.name,
              successText: `${srv.name} reconectado sin caché.`,
            });
          },
          onReauthServer: (srv, innerCx) => {
            this.handleMcpAction(snapshot, "reauth", { name: srv.name }, innerCx, {
              serverName: srv.name,
              successText: `Caché OAuth limpiado; iniciando sesión en ${srv.name}…`,
            });
          },
          onLoginServer: (srv, innerCx) => {
            this.handleMcpAction(snapshot, "login", { name: srv.name }, innerCx, {
              serverName: srv.name,
              successText: `Login OAuth iniciado para ${srv.name}.`,
            });
          },
          onLogoutServer: (srv, innerCx) => {
            this.handleMcpAction(snapshot, "logout", { name: srv.name }, innerCx, {
              serverName: srv.name,
              successText: `OAuth cerrado para ${srv.name}.`,
            });
          },
          onResetServer: (srv, innerCx) => {
            this.handleMcpAction(snapshot, "reset_server", { name: srv.name }, innerCx, {
              serverName: srv.name,
              successText: `${srv.name} restablecido a defaults.`,
            });
          },
          onResetAll: (innerCx) => {
            this.handleMcpAction(snapshot, "reset_all", {}, innerCx, {
              successText: "Todos los overrides MCP de esta sesión fueron restablecidos.",
            });
          },
          onToggleAutoCodemode: (nextVal, innerCx) => {
            this.handleMcpAction(snapshot, "set_auto_enable_codemode", { value: nextVal }, innerCx, {
              successText: `Auto-codemode ${nextVal ? "activado" : "desactivado"} en esta sesión.`,
            });
          },
          onRefresh: (_e, innerCx) => {
            this.handleMcpAction(snapshot, "refresh", {}, innerCx, {
              successText: "Catálogo MCP actualizado.",
            });
          },
          onOpenInspector: (srv) => {
            this.openMcpInspectorModal(snapshot, srv, companion, mcpState);
          },
        });
      }

      return v_flex()
        .id("gentle-panel-cards")
        .flex_1()
        .min_h(0)
        .w_full()
        .p(10)
        .gap(10)
        .overflow_y_scrollbar()
        .mode("hover")
        .track_scroll(this.scroll)
        .when(Boolean(ctx.machine), (el) =>
          el.child(
            div()
              .w_full()
              .px(10)
              .py(7)
              .rounded(8)
              .border(1)
              .border_color(t.border)
              .bg(t.chrome)
              .text_size(sz(11))
              .text_color(snapshot ? t.accent : t.muted)
              .child(
                snapshot
                  ? `Host remoto conectado · ${ctx.machine}`
                  : (feedBucket.error
                      ? `Host remoto (${ctx.machine}): sin respuesta del feed (${feedBucket.error})`
                      : `Host remoto (${ctx.machine}): esperando sesión activa de Gentle Shell…`),
              ),
          ),
        )
        .child(cardEl);
    };

    const warnColor = t.working ?? t.ansi3 ?? "#f59e0b";
    const bottomGitFooter = h_flex()
      .id("gentle-panel-git-footer")
      .w_full()
      .min_h(34)
      .py(5)
      .flex_none()
      .px(12)
      .gap(8)
      .items_center()
      .border_t_1()
      .border_color(t.border)
      .bg(t.chrome ?? t.background)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(changesCount > 0 ? `${changesCount} archivos modificados — abrir Cambios` : "Ver estado de Git")
      .on_mouse_down("left", (_e, innerCx) => innerCx.stop_propagation())
      .on_click(() => {
        saveRailSection("changes");
        setShared(RAIL_STATE_SHARED_KEY, { section: "changes", open: true, t: Date.now() });
      })
      .child(
        div()
          .flex_none()
          .text_color(t.muted)
          .child(svg("mods/thiscloud-gentle-panel/icons/git-branch.svg").size(14)),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(sz(11.5))
          .text_color(t.muted)
          .child(branchName || projectLabel),
      )
      .when(changesCount > 0, (el) =>
        el.child(
          div()
            .flex_none()
            .text_size(sz(11.5))
            .font_medium()
            .text_color(warnColor)
            .child(`±${changesCount}`),
        ),
      );

    return v_flex()
      .id("thiscloud-gentle-panel")
      .size_full()
      .min_h(0)
      .bg(t.background)
      .font_family(liveFonts.uiFont)
      .text_size(liveFonts.uiFontSize)
      .when(activeSection !== "files", (el) => el.child(topHeader))
      .child(renderActiveSectionContent())
      .when(Boolean(branchName || changesCount > 0), (el) => el.child(bottomGitFooter));
  }
}
