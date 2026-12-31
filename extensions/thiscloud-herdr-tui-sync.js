// Dynamically suppresses Gentle Shell's duplicate TUI sidebar cards while the
// Herdr UI "Gentle Shell" side panel is active for this pane, and restores them
// immediately when the Herdr panel is closed or switched to another tab.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  listSessionTranscribeJobs,
  readTranscribeJobStatus,
  startBackgroundTranscriptionJob,
} from "./thiscloud-herdr-transcribe/runner.mjs";

export const HERDR_PANEL_STATE_SCHEMA = "thiscloud.herdr-panel-state/v1";
export const THISCLOUD_COMPOSER_SUBMIT_SCHEMA = "thiscloud.composer-submit/v1";
export const THISCLOUD_SET_PERMISSION_SCHEMA = "thiscloud.set-permission-mode/v1";
export const THISCLOUD_SET_THINKING_SCHEMA = "thiscloud.set-thinking-level/v1";
export const THISCLOUD_SET_MODEL_SCHEMA = "thiscloud.set-model/v1";
export const THISCLOUD_CLEAR_PROFILE_SCHEMA = "thiscloud.clear-profile/v1";
export const THISCLOUD_RELOAD_CREDENTIALS_SCHEMA = "thiscloud.reload-credentials/v1";
export const THISCLOUD_MODELS_CATALOG_SCHEMA = "thiscloud.models-catalog/v1";
export const THISCLOUD_EXTENSION_STATUSES_SCHEMA = "thiscloud.extension-statuses/v1";
export const THISCLOUD_COMMANDS_CATALOG_SCHEMA = "thiscloud.commands-catalog/v1";
export const THISCLOUD_PROMPT_HISTORY_SCHEMA = "thiscloud.prompt-history/v1";
export const THISCLOUD_SUBMIT_COMMAND_SCHEMA = "thiscloud.submit-command/v1";
const MAX_PROMPT_HISTORY_ITEMS = 200;
const PROMPT_ATTACHMENTS_BLOCK_RE = /^(?:>\s*)?Adjuntos referenciados por ID[^\n]*\n(?:- \[[^\n]*\n)+(?:Nota para audio\/video:[^\n]*\n)?\s*/i;
const PROMPT_GPUI_ATTACHED_FILES_RE = /^Attached files:\n(?:- [^\n]*\n)+\s*/i;
const PROMPT_HC_WRAPPER_RE = /^<hc\b[^>]*>[\s\S]*?<\/hc>\s*/i;
const PROMPT_HC_CONTROL_LINE_RE = /^<hc\b[^>]*>\s*\/[a-z0-9:_-]+[^\n]*\s*/i;
const HIDDEN_INTERNAL_COMMANDS = new Set(["gentle:desktop", "gentle-ui:event", "gentle:guide", "gentle:panel"]);
const MAX_COMMANDS_CATALOG_ITEMS = 2000;
const SUBMIT_COMMAND_CONTROL_CHAR_PATTERN = /[\u0000-\u0008\u000b-\u001f\u007f]/;
const GENTLE_YOLO_HOST_UI_CHANNEL = "gentle:yolo:host-ui";
const GENTLE_PROFILES_SERVICE_CHANNEL = "gentle:desktop:profiles-service";
const GENTLE_PROFILES_SERVICE_SCHEMA = "gentle-pi.desktop-profiles-service/v1";
const ALLOWED_PERMISSION_MODES = new Set(["normal", "auto", "yolo", "super-yolo"]);
const ALLOWED_THINKING_LEVELS = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const SIDEBAR_STATE_SYM = Symbol.for("gentle-pi.experimental-sidebar.state");
const SIDEBAR_CACHE_SYM = Symbol.for("gentle-pi.experimental-sidebar.cache");
const LAYOUT_NODE_SYM = Symbol.for("@earendil-works/pi-tui/layout-node");
const WRAPPED_PART_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-part");
const WRAPPED_COMPACT_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-compact");
const WRAPPED_STATUS_MODE_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-status-mode");
const WRAPPED_PARTS_SET_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-parts-set");
const WRAPPED_BELOW_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-below");
const WRAPPED_ABOVE_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-above");
const WRAPPED_STATUS_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-status");
const WRAPPED_CHAT_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-chat");
const WRAPPED_HEADER_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-header");
const WRAPPED_RESOURCES_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-resources");
const WRAPPED_EDITOR_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-editor");
const WRAPPED_PLAIN_EDITOR_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-plain-editor");
const WRAPPED_FOOTER_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-footer");
const PROGRAMMATIC_SLASH_COMMAND_RE = /^\/(?:reload|new|compact|quit|login|clear|exit|gentle:[a-z0-9_-]+(?:\s+[^\r\n]+)?)$/i;
const PROGRAMMATIC_SLASH_WINDOW_MS = 350;
const KITTY_CSI_U_RE = /^\x1b\[(\d+)(?::[0-9:]*)?(?:;(\d+)(?::\d+)?)?u$/;
const MODIFY_OTHER_KEYS_RE = /^\x1b\[27;(\d+);(\d+)~$/;
export const TERMINAL_CLEAR_SEQUENCE = "\x1b[2J\x1b[3J\x1b[H";
export const TERMINAL_CLEAR_ON_EXIT_SEQUENCE = "\x1b[2J\x1b[3J\x1b[H\x1b[?25h";
const WIDGET_KEY = "thiscloud-herdr-tui-sync";
const SUPPRESSED_CARD_KEYS = new Set(["todo", "jobs", "agents", "footer", "changes", "header", "statusbar"]);
const EMOTE_LINE_PATTERN = /\x1b_G|\u{10eeee}/u;
// Strip CSI (\x1b[...), OSC (\x1b]...\x07 or \x1b\\), APC/DCS/PM/SOS, and 2-byte ESC sequences.
const ANSI_ESCAPE_PATTERN = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[_P^X][^\x1b]*\x1b\\|\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[@-Z\\-_]/g;
const YOLO_BANNER_PATTERN = /(?:SUPER\s+YOLO|YOLO)\s+ON\b/i;
const YOLO_BANNER_CONT_PATTERN = /\bno\s+permission\s+prompts\b|private\s+paths\s+stay\s+blocked/i;
const DEV_BINARY_BOX_START_PATTERN = /╭[^\n]*gentle-ai\s*·\s*dev\s+binary\s+override/i;
const DEV_BINARY_BOX_END_PATTERN = /^\s*╰[─━═]+╯\s*$/;
const PACKAGE_UPDATES_HEADER_PATTERN = /^\s*Package\s+Updates\s+Available\s*$/i;
const HORIZONTAL_DIVIDER_PATTERN = /^\s*[─━═]{8,}\s*$/;
const PACKAGE_UPDATES_BODY_PATTERN = /^(?:Package\s+updates\s+are\s+available|Packages:|-\s+\S|Run\s+pi\s+update)/i;
const GENTLE_VIM_UNSUPPORTED_PATTERN = /^\s*Warning:\s+Gentle\s+Vim\s+unsupported\b/i;
const GENTLE_VIM_CONT_PATTERN = /^(?:ordinary\s+)?editing\s+remains\s+active\.?$/i;
const SAVED_MODEL_CONFIG_PATTERN = /^\s*el\s+Gentleman\s+applied\s+saved\s+model\s+config\b/i;
const SAVED_MODEL_CONFIG_CONT_PATTERN = /^(?:delegation\/review\s+assets\s+ready:|Global\s+delegation\/review|\d+\s+new\s+(?:agent|chain|support)|file\(s\)\.)/i;
const OPENCODE_REGISTERED_PATTERN = /^\s*pi-opencode-cli-bridge:\s+registered\s+\d+\s+OpenCode\s+CLI\s+model/i;
const OPENCODE_REGISTERED_CONT_PATTERN = /^(?:Use\s+\/model\s+and|pick\s+opencode-cli\.?)$/i;
const GENTLE_EMOTE_WARNING_PATTERN = /^\s*Warning:\s+\[gentle-emote\]\s+No\s+image\s+protocol\s+detected\b/i;
const SAFE_SLUG_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export const TUI_INBOX_WATCHED_FALLBACK_POLL_MS = 2500;
export const TUI_PANEL_STATE_WATCHED_POLL_MS = 5000;

export function resolveWatchedFallbackPollMs(hasWatcher, fallbackMs = 250, watchedMs = TUI_INBOX_WATCHED_FALLBACK_POLL_MS) {
  return hasWatcher ? watchedMs : fallbackMs;
}

const BANNER_CANDIDATE_RE = /╭|╰|yolo|permission|private|gentle-ai/i;
const STARTUP_NOISE_CANDIDATE_RE = /Package\s+Updates\s+Available|Gentle\s+Vim\s+unsupported|applied\s+saved\s+model\s+config|pi-opencode-cli-bridge:\s+registered|\[gentle-emote\]\s+No\s+image\s+protocol/i;

export function stripAnsi(line) {
  return typeof line === "string" ? line.replace(ANSI_ESCAPE_PATTERN, "") : "";
}

export function isYoloBannerLine(line) {
  const plain = stripAnsi(line).trim();
  if (!plain) return false;
  return YOLO_BANNER_PATTERN.test(plain) || YOLO_BANNER_CONT_PATTERN.test(plain);
}

export function filterYoloBannerLines(lines, { dropEmotes = false, dropBlank = false, dropStartupNoise = false } = {}) {
  if (!Array.isArray(lines) || lines.length === 0) return lines;
  if (!dropEmotes && !dropBlank) {
    let anyCandidate = false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (
        typeof line !== "string"
        || BANNER_CANDIDATE_RE.test(line)
        || (dropStartupNoise && STARTUP_NOISE_CANDIDATE_RE.test(line))
      ) {
        anyCandidate = true;
        break;
      }
    }
    if (!anyCandidate) return lines;
  }
  const out = [];
  let skipNextContinuation = false;
  let skippingDevBinaryBox = false;
  let skippingPackageUpdates = false;
  let startupContKind = null;
  let droppedAny = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (typeof line !== "string") {
      droppedAny = true;
      continue;
    }
    if (dropEmotes && EMOTE_LINE_PATTERN.test(line)) {
      droppedAny = true;
      continue;
    }
    const mightBeStartupNoise = dropStartupNoise && (
      skippingPackageUpdates
      || startupContKind !== null
      || STARTUP_NOISE_CANDIDATE_RE.test(line)
      || (i + 1 < lines.length && typeof lines[i + 1] === "string" && STARTUP_NOISE_CANDIDATE_RE.test(lines[i + 1]))
    );
    if (!skippingDevBinaryBox && !skipNextContinuation && !dropBlank && !mightBeStartupNoise && !BANNER_CANDIDATE_RE.test(line)) {
      out.push(line);
      continue;
    }
    const plain = stripAnsi(line);
    const trimmed = plain.trim();
    if (dropStartupNoise) {
      if (skippingPackageUpdates) {
        if (HORIZONTAL_DIVIDER_PATTERN.test(plain)) {
          skippingPackageUpdates = false;
          droppedAny = true;
          continue;
        }
        if (!trimmed || PACKAGE_UPDATES_BODY_PATTERN.test(trimmed)) {
          droppedAny = true;
          continue;
        }
        skippingPackageUpdates = false;
      }
      if (
        HORIZONTAL_DIVIDER_PATTERN.test(plain)
        && i + 1 < lines.length
        && typeof lines[i + 1] === "string"
        && PACKAGE_UPDATES_HEADER_PATTERN.test(stripAnsi(lines[i + 1]))
      ) {
        skippingPackageUpdates = true;
        droppedAny = true;
        continue;
      }
      if (PACKAGE_UPDATES_HEADER_PATTERN.test(plain)) {
        skippingPackageUpdates = true;
        droppedAny = true;
        continue;
      }
      if (startupContKind === "vim") {
        if (GENTLE_VIM_CONT_PATTERN.test(trimmed)) {
          startupContKind = null;
          droppedAny = true;
          continue;
        }
        startupContKind = null;
      } else if (startupContKind === "modelConfig") {
        if (SAVED_MODEL_CONFIG_CONT_PATTERN.test(trimmed)) {
          droppedAny = true;
          continue;
        }
        startupContKind = null;
      } else if (startupContKind === "opencode") {
        if (OPENCODE_REGISTERED_CONT_PATTERN.test(trimmed)) {
          startupContKind = null;
          droppedAny = true;
          continue;
        }
        startupContKind = null;
      }
      if (GENTLE_VIM_UNSUPPORTED_PATTERN.test(plain)) {
        startupContKind = "vim";
        droppedAny = true;
        continue;
      }
      if (SAVED_MODEL_CONFIG_PATTERN.test(plain)) {
        startupContKind = "modelConfig";
        droppedAny = true;
        continue;
      }
      if (OPENCODE_REGISTERED_PATTERN.test(plain)) {
        startupContKind = "opencode";
        droppedAny = true;
        continue;
      }
      if (GENTLE_EMOTE_WARNING_PATTERN.test(plain)) {
        droppedAny = true;
        continue;
      }
    }
    if (DEV_BINARY_BOX_START_PATTERN.test(plain)) {
      skippingDevBinaryBox = true;
      droppedAny = true;
      continue;
    }
    if (skippingDevBinaryBox) {
      droppedAny = true;
      if (DEV_BINARY_BOX_END_PATTERN.test(plain)) {
        skippingDevBinaryBox = false;
        skipNextContinuation = true;
        continue;
      }
      if (!trimmed) {
        skippingDevBinaryBox = false;
        continue;
      }
      continue;
    }
    if (YOLO_BANNER_PATTERN.test(plain)) {
      skipNextContinuation = true;
      droppedAny = true;
      continue;
    }
    if (YOLO_BANNER_CONT_PATTERN.test(plain)) {
      skipNextContinuation = false;
      droppedAny = true;
      continue;
    }
    if (skipNextContinuation) {
      skipNextContinuation = false;
      if (!trimmed) {
        droppedAny = true;
        continue;
      }
    }
    if (dropBlank && !trimmed) {
      droppedAny = true;
      continue;
    }
    out.push(line);
  }
  return droppedAny ? out : lines;
}

export function sessionSlugForInbox(sessionId) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return "";
  const trimmed = sessionId.trim();
  if (SAFE_SLUG_PATTERN.test(trimmed)) return trimmed;
  return crypto.createHash("sha256").update(trimmed).digest("hex");
}

function detectImageMime(buffer, fallbackPath = "", explicitMime = "") {
  if (Buffer.isBuffer(buffer) && buffer.length >= 12) {
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return "image/png";
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
    if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) return "image/gif";
    if (
      buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46
      && buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
    ) {
      return "image/webp";
    }
  }
  const cleanExplicit = typeof explicitMime === "string" ? explicitMime.trim().toLowerCase() : "";
  if (ALLOWED_IMAGE_MIMES.has(cleanExplicit)) return cleanExplicit;
  const ext = path.extname(String(fallbackPath || "")).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return null;
}

/**
 * Validates and loads a `thiscloud.composer-submit/v1` payload into Pi `sendUserMessage` content.
 */
export function buildMultimodalUserContent(payload) {
  if (!payload || typeof payload !== "object" || payload.schema !== THISCLOUD_COMPOSER_SUBMIT_SCHEMA) {
    return { ok: false, error: "invalid_schema" };
  }
  const text = typeof payload.text === "string" ? payload.text.trim() : "";
  const rawImages = Array.isArray(payload.images) ? payload.images : [];
  const imageBlocks = [];

  for (const item of rawImages.slice(0, 12)) {
    if (!item || typeof item !== "object") continue;
    let buf = null;
    if (typeof item.path === "string" && item.path.trim()) {
      const targetPath = path.resolve(item.path.trim());
      try {
        const stat = fs.statSync(targetPath);
        if (stat.isFile() && stat.size > 0 && stat.size <= MAX_IMAGE_BYTES) {
          buf = fs.readFileSync(targetPath);
        }
      } catch {
        // Fall through to inline base64 `item.data` when available (e.g. remote host fallback).
      }
    }
    if (!buf && typeof item.data === "string" && item.data.trim()) {
      try {
        const decoded = Buffer.from(item.data.trim(), "base64");
        if (decoded.length > 0 && decoded.length <= MAX_IMAGE_BYTES) {
          buf = decoded;
        }
      } catch {
        buf = null;
      }
    }
    if (!buf) continue;
    const mimeType = detectImageMime(buf, item.path ?? item.name ?? "", item.mimeType ?? "");
    if (!mimeType) continue;
    imageBlocks.push({
      type: "image",
      data: buf.toString("base64"),
      mimeType,
    });
  }

  if (!text && imageBlocks.length === 0) {
    return { ok: false, error: rawImages.length > 0 ? "images_unreadable" : "empty_payload" };
  }
  if (rawImages.length > 0 && imageBlocks.length === 0) {
    return { ok: false, error: "images_unreadable" };
  }
  if (imageBlocks.length === 0) {
    return { ok: true, content: text, imageCount: 0 };
  }
  const content = [];
  if (text) {
    content.push({ type: "text", text });
  }
  content.push(...imageBlocks);
  return { ok: true, content, imageCount: imageBlocks.length };
}

function consumeInboxJsonAction(filePath, preParsed = null) {
  if (preParsed && typeof preParsed === "object") {
    try {
      fs.unlinkSync(filePath);
    } catch {
      return { ok: false, error: "already_consumed" };
    }
    return { ok: true, parsed: preParsed };
  }
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return { ok: false, error: "read_failed" };
  }
  try {
    fs.unlinkSync(filePath);
  } catch {
    return { ok: false, error: "already_consumed" };
  }
  try {
    return { ok: true, parsed: JSON.parse(raw) };
  } catch {
    return { ok: false, error: "invalid_json" };
  }
}

export function processComposerSubmitFile(filePath, outboxDir, expectedSessionId, sendUserMessage, preParsed = null) {
  let parsed = preParsed && typeof preParsed === "object" ? preParsed : null;
  if (!parsed) {
    try {
      parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch (err) {
      try { fs.unlinkSync(filePath); } catch { /* ignore */ }
      return { ok: false, error: `parse_failed:${String(err?.message ?? err)}` };
    }
  }

  const actionId = typeof parsed?.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(parsed.id)
    ? parsed.id
    : path.basename(filePath, ".json");

  const writeReceipt = (receipt) => {
    if (!outboxDir || !actionId) return;
    try {
      fs.mkdirSync(outboxDir, { recursive: true });
      fs.writeFileSync(path.join(outboxDir, `${actionId}.json`), `${JSON.stringify(receipt)}\n`, "utf8");
    } catch {
      // Best-effort receipt write.
    }
  };

  try {
    fs.unlinkSync(filePath);
  } catch {
    // Already consumed by another tick.
    return { ok: false, error: "already_consumed" };
  }

  if (expectedSessionId && parsed?.sessionId && parsed.sessionId !== expectedSessionId) {
    const receipt = { ok: false, id: actionId, error: "session_mismatch" };
    writeReceipt(receipt);
    return receipt;
  }

  const built = buildMultimodalUserContent(parsed);
  if (!built.ok) {
    const receipt = { ok: false, id: actionId, error: built.error };
    writeReceipt(receipt);
    return receipt;
  }

  const deliverAs = parsed?.deliverAs === "followUp" ? "followUp" : "steer";
  try {
    sendUserMessage(built.content, { deliverAs, expandPromptTemplates: true });
    const receipt = { ok: true, id: actionId, result: { imageCount: built.imageCount, deliverAs } };
    writeReceipt(receipt);
    return receipt;
  } catch (err) {
    const receipt = { ok: false, id: actionId, error: String(err?.message ?? err ?? "send_failed") };
    writeReceipt(receipt);
    return receipt;
  }
}

function writeThiscloudOutboxReceipt(outboxDir, actionId, payload) {
  if (!outboxDir || !actionId) return;
  try {
    fs.mkdirSync(outboxDir, { recursive: true, mode: 0o700 });
    const target = path.join(outboxDir, `${actionId}.json`);
    const tmp = `${target}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify(payload)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, target);
  } catch {
    // Best-effort receipt.
  }
}

/**
 * Discovers Gentle Shell's live `YoloUiAdapter` over `pi.events` (`gentle:yolo:host-ui`),
 * the exact same owner interface used by `gentle-shell-gpui` and `gentle-desktop-feed.ts`.
 */
export function discoverGentleYoloAdapter(pi, context, timeoutMs = 150) {
  if (!pi?.events?.emit || !context) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
    }, timeoutMs);
    const respond = (adapter) => {
      if (!adapter || typeof adapter !== "object" || typeof adapter.setMode !== "function") return;
      if (settled) {
        try { adapter.dispose?.(); } catch { /* ignore */ }
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(adapter);
    };
    try {
      pi.events.emit(GENTLE_YOLO_HOST_UI_CHANNEL, { context, respond });
    } catch {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

/**
 * Consumes a `thiscloud.set-permission-mode/v1` inbox file, applies the requested mode
 * to the live Gentle Shell session + persists the global default via `YoloUiAdapter`,
 * and writes an atomic receipt to `outboxDir`.
 */
export async function processPermissionModeActionFile(
  filePath,
  outboxDir,
  expectedSessionId,
  applyPermissionMode,
  preParsed = null,
) {
  const consumed = consumeInboxJsonAction(filePath, preParsed);
  if (!consumed.ok) return consumed;
  const parsed = consumed.parsed;
  if (!parsed || parsed.schema !== THISCLOUD_SET_PERMISSION_SCHEMA) {
    return { ok: false, error: "invalid_schema" };
  }
  const actionId = typeof parsed.id === "string" && SAFE_SLUG_PATTERN.test(parsed.id) ? parsed.id : null;
  if (expectedSessionId && (typeof parsed.sessionId !== "string" || parsed.sessionId !== expectedSessionId)) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "session_mismatch", message: "La acción pertenece a otra sesión" },
    });
    return { ok: false, error: "session_mismatch" };
  }
  const mode = typeof parsed.mode === "string" ? parsed.mode.trim().toLowerCase().replace(/_/g, "-") : "";
  if (!ALLOWED_PERMISSION_MODES.has(mode)) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "invalid_mode", message: `Modo inválido: ${mode}` },
    });
    return { ok: false, error: "invalid_mode" };
  }
  const persist = parsed.persist !== false;
  try {
    const result = await applyPermissionMode(mode, persist);
    if (!result?.ok) {
      writeThiscloudOutboxReceipt(outboxDir, actionId, {
        ok: false,
        id: actionId,
        error: { code: result?.code || "apply_failed", message: result?.error || "No se pudo cambiar el modo" },
      });
      return { ok: false, error: result?.code || "apply_failed" };
    }
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: true,
      id: actionId,
      result,
    });
    return { ok: true, result };
  } catch (err) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "apply_exception", message: String(err?.message ?? err ?? "error") },
    });
    return { ok: false, error: "apply_exception" };
  }
}

/**
 * Consumes a `thiscloud.set-thinking-level/v1` inbox file, applies the requested
 * reasoning effort level via Pi's official `pi.setThinkingLevel(level)` API,
 * and writes an atomic `0600` receipt to `outboxDir`.
 */
export async function processThinkingLevelActionFile(
  filePath,
  outboxDir,
  expectedSessionId,
  applyThinkingLevel,
  preParsed = null,
) {
  const consumed = consumeInboxJsonAction(filePath, preParsed);
  if (!consumed.ok) return consumed;
  const parsed = consumed.parsed;
  if (!parsed || parsed.schema !== THISCLOUD_SET_THINKING_SCHEMA) {
    return { ok: false, error: "invalid_schema" };
  }
  const actionId = typeof parsed.id === "string" && SAFE_SLUG_PATTERN.test(parsed.id) ? parsed.id : null;
  if (expectedSessionId && (typeof parsed.sessionId !== "string" || parsed.sessionId !== expectedSessionId)) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "session_mismatch", message: "La acción pertenece a otra sesión" },
    });
    return { ok: false, error: "session_mismatch" };
  }
  const level = typeof parsed.level === "string" ? parsed.level.trim().toLowerCase() : "";
  if (!ALLOWED_THINKING_LEVELS.has(level)) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "invalid_level", message: `Nivel de esfuerzo inválido: ${level}` },
    });
    return { ok: false, error: "invalid_level" };
  }
  try {
    const result = await applyThinkingLevel(level);
    if (!result?.ok) {
      writeThiscloudOutboxReceipt(outboxDir, actionId, {
        ok: false,
        id: actionId,
        error: { code: result?.code || "apply_failed", message: result?.error || "No se pudo cambiar el esfuerzo" },
      });
      return { ok: false, error: result?.code || "apply_failed" };
    }
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: true,
      id: actionId,
      result,
    });
    return { ok: true, result };
  } catch (err) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "apply_exception", message: String(err?.message ?? err ?? "error") },
    });
    return { ok: false, error: "apply_exception" };
  }
}

/**
 * Discovers Gentle Shell's live `DesktopProfilesService` over `pi.events`
 * (`gentle:desktop:profiles-service`), used for session profile clear/apply.
 */
export function discoverGentleProfilesService(pi, context, timeoutMs = 150) {
  if (!pi?.events?.emit || !context) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
    }, timeoutMs);
    const respond = (service) => {
      if (
        !service
        || typeof service !== "object"
        || service.schema !== GENTLE_PROFILES_SERVICE_SCHEMA
        || typeof service.apply !== "function"
        || typeof service.dispose !== "function"
      ) {
        return;
      }
      if (settled) {
        try { service.dispose(); } catch { /* ignore */ }
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(service);
    };
    try {
      pi.events.emit(GENTLE_PROFILES_SERVICE_CHANNEL, { context, respond });
    } catch {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

/**
 * Builds the sanitized, authenticated model catalog snapshot for a live Pi session
 * using `ctx.modelRegistry.getAvailable()`.
 */
export function buildSessionModelsCatalog(sessionId, ctx) {
  const rawModels = (() => {
    try {
      const list = ctx?.modelRegistry?.getAvailable?.();
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  })();

  const seen = new Set();
  const models = [];
  for (const item of rawModels) {
    if (!item || typeof item !== "object") continue;
    const provider = typeof item.provider === "string" ? item.provider.trim() : "";
    const id = typeof item.id === "string" ? item.id.trim() : "";
    if (!provider || !id || provider.length > 128 || id.length > 256) continue;
    if (CONTROL_CHAR_PATTERN.test(provider) || CONTROL_CHAR_PATTERN.test(id)) continue;
    const key = `${provider}/${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 160) : id;
    const contextWindow = Number.isFinite(Number(item.contextWindow)) && Number(item.contextWindow) > 0
      ? Math.round(Number(item.contextWindow))
      : null;
    const maxTokens = Number.isFinite(Number(item.maxTokens)) && Number(item.maxTokens) > 0
      ? Math.round(Number(item.maxTokens))
      : null;
    models.push({
      provider,
      id,
      name,
      contextWindow,
      maxTokens,
      reasoning: Boolean(item.reasoning),
    });
    if (models.length >= 500) break;
  }

  const currentModel = ctx?.model && typeof ctx.model === "object" && typeof ctx.model.provider === "string" && typeof ctx.model.id === "string"
    ? {
        provider: ctx.model.provider.trim(),
        id: ctx.model.id.trim(),
        name: typeof ctx.model.name === "string" && ctx.model.name.trim() ? ctx.model.name.trim() : ctx.model.id.trim(),
      }
    : null;

  return {
    schema: THISCLOUD_MODELS_CATALOG_SCHEMA,
    sessionId: typeof sessionId === "string" ? sessionId.trim() : "",
    updatedAt: new Date().toISOString(),
    current: currentModel,
    models,
  };
}

/**
 * Atomically persists `<desktopDir>/thiscloud-models/<slug>.json` (`0700` dir, `0600` file).
 */
export function writeSessionModelsCatalog(desktopDir, sessionId, ctx) {
  const slug = sessionSlugForInbox(sessionId);
  if (!desktopDir || !slug) return false;
  try {
    const dir = path.join(desktopDir, "thiscloud-models");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const target = path.join(dir, `${slug}.json`);
    const tmp = `${target}.tmp.${process.pid}`;
    const payload = buildSessionModelsCatalog(sessionId, ctx);
    fs.writeFileSync(tmp, `${JSON.stringify(payload)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, target);
    return true;
  } catch {
    return false;
  }
}

export function removeSessionModelsCatalog(desktopDir, sessionId) {
  const slug = sessionSlugForInbox(sessionId);
  if (!desktopDir || !slug) return false;
  try {
    fs.unlinkSync(path.join(desktopDir, "thiscloud-models", `${slug}.json`));
    return true;
  } catch {
    return false;
  }
}

const EXCLUDED_EXTENSION_STATUS_KEYS = new Set([
  "gentle-fast",
  "gentle-mode",
  "gentle-yolo",
  "gentle-jobs",
  "gentle:fast",
  "gentle:mode",
  "gentle:yolo",
  "gentle:jobs",
  "mcp",
]);
const MCP_NAMESPACE_STATUS_PATTERN = /\b\d+\s+mcp\s+namespaces?\b/i;

/**
 * Extracts `[key, cleanText]` extension status tuples from Gentle Shell's `footer`
 * sidebar part digest (which serializes `[footerStatus.key(), ...]`, where `key()`
 * embeds `[...footerData.getExtensionStatuses()]`).
 */
export function extractExtensionStatusesFromFooterDigest(rawDigest) {
  if (typeof rawDigest !== "string" || !rawDigest.trim()) return [];
  try {
    const outer = JSON.parse(rawDigest);
    let inner = outer;
    if (Array.isArray(outer) && typeof outer[0] === "string" && outer[0].trim().startsWith("[")) {
      try {
        inner = JSON.parse(outer[0]);
      } catch {
        inner = outer;
      }
    }
    if (!Array.isArray(inner)) return [];
    const extractPairs = (val) => {
      if (!Array.isArray(val) || val.length === 0) return [];
      const pairs = [];
      for (const item of val) {
        if (Array.isArray(item) && item.length === 2 && typeof item[0] === "string" && typeof item[1] === "string") {
          pairs.push(item);
        }
      }
      return pairs.length === val.length ? pairs : [];
    };
    let rawPairs = extractPairs(inner[12]);
    if (rawPairs.length === 0) {
      for (const candidate of inner) {
        const found = extractPairs(candidate);
        if (found.length > 0) {
          rawPairs = found;
          break;
        }
      }
    }
    const cleaned = [];
    for (const [key, rawText] of rawPairs) {
      const cleanKey = key.trim();
      const cleanText = stripAnsi(rawText).replace(/\s+/g, " ").trim();
      if (!cleanKey || !cleanText) continue;
      cleaned.push([cleanKey, cleanText]);
    }
    return cleaned;
  } catch {
    return [];
  }
}

export function buildSessionStatusesSnapshot(sessionId, entries = []) {
  const statuses = [];
  const seen = new Set();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const key = Array.isArray(entry) ? String(entry[0] ?? "").trim() : String(entry?.key ?? "").trim();
    const rawText = Array.isArray(entry) ? String(entry[1] ?? "") : String(entry?.text ?? "");
    const text = stripAnsi(rawText).replace(/\s+/g, " ").trim();
    if (!key || !text) continue;
    const lowerKey = key.toLowerCase();
    if (EXCLUDED_EXTENSION_STATUS_KEYS.has(lowerKey)) continue;
    if (MCP_NAMESPACE_STATUS_PATTERN.test(text)) continue;
    if (seen.has(lowerKey)) continue;
    seen.add(lowerKey);
    statuses.push({ key, text });
  }
  return {
    schema: THISCLOUD_EXTENSION_STATUSES_SCHEMA,
    updatedAt: new Date().toISOString(),
    sessionId: typeof sessionId === "string" ? sessionId : null,
    pid: process.pid,
    statuses,
  };
}

/**
 * Atomically persists `<desktopDir>/thiscloud-statuses/<slug>.json` (`0700` dir, `0600` file).
 */
export function writeSessionStatusesSnapshot(desktopDir, sessionId, entries = []) {
  const slug = sessionSlugForInbox(sessionId);
  if (!desktopDir || !slug) return false;
  try {
    const dir = path.join(desktopDir, "thiscloud-statuses");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const target = path.join(dir, `${slug}.json`);
    const tmp = `${target}.tmp.${process.pid}`;
    const payload = buildSessionStatusesSnapshot(sessionId, entries);
    fs.writeFileSync(tmp, `${JSON.stringify(payload)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, target);
    return true;
  } catch {
    return false;
  }
}

export function removeSessionStatusesSnapshot(desktopDir, sessionId) {
  const slug = sessionSlugForInbox(sessionId);
  if (!desktopDir || !slug) return false;
  try {
    fs.unlinkSync(path.join(desktopDir, "thiscloud-statuses", `${slug}.json`));
    return true;
  } catch {
    return false;
  }
}

/**
 * Consumes a `thiscloud.set-model/v1` inbox file, validates provider/modelId & strict
 * sessionId, switches the live session model via `pi.setModel(model)`, and writes an
 * atomic `0600` receipt to `outboxDir`.
 */
export async function processSetModelActionFile(
  filePath,
  outboxDir,
  expectedSessionId,
  applyModel,
  preParsed = null,
) {
  const consumed = consumeInboxJsonAction(filePath, preParsed);
  if (!consumed.ok) return consumed;
  const parsed = consumed.parsed;
  if (!parsed || parsed.schema !== THISCLOUD_SET_MODEL_SCHEMA) {
    return { ok: false, error: "invalid_schema" };
  }
  const actionId = typeof parsed.id === "string" && SAFE_SLUG_PATTERN.test(parsed.id) ? parsed.id : null;
  if (expectedSessionId && (typeof parsed.sessionId !== "string" || parsed.sessionId !== expectedSessionId)) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "session_mismatch", message: "La acción pertenece a otra sesión" },
    });
    return { ok: false, error: "session_mismatch" };
  }
  const provider = typeof parsed.provider === "string" ? parsed.provider.trim() : "";
  const modelId = typeof parsed.modelId === "string" ? parsed.modelId.trim() : "";
  if (
    !provider
    || !modelId
    || provider.length > 128
    || modelId.length > 256
    || CONTROL_CHAR_PATTERN.test(provider)
    || CONTROL_CHAR_PATTERN.test(modelId)
    || provider.includes("..")
    || provider.includes("/")
    || provider.includes("\\")
  ) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "invalid_model", message: "Proveedor o identificador de modelo inválido" },
    });
    return { ok: false, error: "invalid_model" };
  }
  try {
    const result = await applyModel(provider, modelId);
    if (!result?.ok) {
      writeThiscloudOutboxReceipt(outboxDir, actionId, {
        ok: false,
        id: actionId,
        error: { code: result?.code || "apply_failed", message: result?.error || "No se pudo cambiar el modelo" },
      });
      return { ok: false, error: result?.code || "apply_failed" };
    }
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: true,
      id: actionId,
      result,
    });
    return { ok: true, result };
  } catch (err) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "apply_exception", message: String(err?.message ?? err ?? "error") },
    });
    return { ok: false, error: "apply_exception" };
  }
}

/**
 * Consumes a `thiscloud.clear-profile/v1` inbox file and clears the active session
 * profile binding via Gentle Shell's `gentle:desktop:profiles-service`.
 */
export async function processClearProfileActionFile(
  filePath,
  outboxDir,
  expectedSessionId,
  clearProfile,
  preParsed = null,
) {
  const consumed = consumeInboxJsonAction(filePath, preParsed);
  if (!consumed.ok) return consumed;
  const parsed = consumed.parsed;
  if (!parsed || parsed.schema !== THISCLOUD_CLEAR_PROFILE_SCHEMA) {
    return { ok: false, error: "invalid_schema" };
  }
  const actionId = typeof parsed.id === "string" && SAFE_SLUG_PATTERN.test(parsed.id) ? parsed.id : null;
  if (expectedSessionId && (typeof parsed.sessionId !== "string" || parsed.sessionId !== expectedSessionId)) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "session_mismatch", message: "La acción pertenece a otra sesión" },
    });
    return { ok: false, error: "session_mismatch" };
  }
  try {
    const result = await clearProfile();
    if (!result?.ok) {
      writeThiscloudOutboxReceipt(outboxDir, actionId, {
        ok: false,
        id: actionId,
        error: { code: result?.code || "clear_failed", message: result?.error || "No se pudo limpiar el perfil" },
      });
      return { ok: false, error: result?.code || "clear_failed" };
    }
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: true,
      id: actionId,
      result,
    });
    return { ok: true, result };
  } catch (err) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "clear_exception", message: String(err?.message ?? err ?? "error") },
    });
    return { ok: false, error: "clear_exception" };
  }
}

/**
 * Consumes a `thiscloud.reload-credentials/v1` inbox file, refreshes the session's
 * in-memory `modelRegistry` (`allowNetwork: false`) and re-exports the live models
 * catalog so newly signed-in or signed-out providers take effect without `/reload`.
 */
export async function processReloadCredentialsActionFile(
  filePath,
  outboxDir,
  expectedSessionId,
  reloadCredentials,
  preParsed = null,
) {
  const consumed = consumeInboxJsonAction(filePath, preParsed);
  if (!consumed.ok) return consumed;
  const parsed = consumed.parsed;
  if (!parsed || parsed.schema !== THISCLOUD_RELOAD_CREDENTIALS_SCHEMA) {
    return { ok: false, error: "invalid_schema" };
  }
  const actionId = typeof parsed.id === "string" && SAFE_SLUG_PATTERN.test(parsed.id) ? parsed.id : null;
  if (!expectedSessionId || typeof parsed.sessionId !== "string" || parsed.sessionId !== expectedSessionId) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "session_mismatch", message: "La acción pertenece a otra sesión" },
    });
    return { ok: false, error: "session_mismatch" };
  }
  try {
    const result = await reloadCredentials();
    if (!result?.ok) {
      writeThiscloudOutboxReceipt(outboxDir, actionId, {
        ok: false,
        id: actionId,
        error: { code: result?.code || "reload_failed", message: result?.error || "No se pudieron recargar las credenciales" },
      });
      return { ok: false, error: result?.code || "reload_failed" };
    }
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: true,
      id: actionId,
      result,
    });
    return { ok: true, result };
  } catch (err) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "reload_exception", message: String(err?.message ?? err ?? "error") },
    });
    return { ok: false, error: "reload_exception" };
  }
}

/**
 * Builds an uncapped (up to 2000) commands catalog from `pi.getCommands()`,
 * hiding internal-only plumbing commands matching `gentle-shell-gpui`.
 */
export function buildSessionCommandsCatalog(sessionId, rawCommands = [], pid = process.pid) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  const list = Array.isArray(rawCommands) ? rawCommands : [];
  const seen = new Set();
  const commands = [];
  for (const item of list) {
    if (commands.length >= MAX_COMMANDS_CATALOG_ITEMS) break;
    if (!item || typeof item !== "object") continue;
    const rawName = typeof item.name === "string" ? item.name.trim().replace(/^\/+/, "") : "";
    if (!rawName) continue;
    const norm = rawName.toLowerCase();
    if (HIDDEN_INTERNAL_COMMANDS.has(norm) || seen.has(norm)) continue;
    seen.add(norm);
    const description = typeof item.description === "string" ? stripAnsi(item.description).trim() : "";
    const source = typeof item.source === "string" && item.source.trim() ? item.source.trim() : "command";
    commands.push({
      name: rawName,
      description,
      source,
    });
  }
  return {
    schema: THISCLOUD_COMMANDS_CATALOG_SCHEMA,
    sessionId: sessionId.trim(),
    pid: Number.isInteger(pid) ? pid : process.pid,
    commands,
    updatedAt: new Date().toISOString(),
  };
}

export function writeSessionCommandsCatalog(desktopDir, sessionId, pi) {
  if (!desktopDir || !sessionId || typeof pi?.getCommands !== "function") return false;
  const slug = sessionSlugForInbox(sessionId);
  if (!slug) return false;
  let rawCommands = [];
  try {
    const res = pi.getCommands();
    if (Array.isArray(res)) rawCommands = res;
  } catch {
    return false;
  }
  const catalog = buildSessionCommandsCatalog(sessionId, rawCommands);
  if (!catalog) return false;
  try {
    const dir = path.join(desktopDir, "thiscloud-commands");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const target = path.join(dir, `${slug}.json`);
    const tmp = `${target}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify(catalog)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, target);
    return true;
  } catch {
    return false;
  }
}

export function removeSessionCommandsCatalog(desktopDir, sessionId) {
  if (!desktopDir || !sessionId) return;
  const slug = sessionSlugForInbox(sessionId);
  if (!slug) return;
  try {
    fs.unlinkSync(path.join(desktopDir, "thiscloud-commands", `${slug}.json`));
  } catch {
    // Ignore missing file.
  }
}

function stripPromptHistoryHeaders(raw) {
  if (typeof raw !== "string") return "";
  let text = raw.replace(/\r\n/g, "\n").trim();
  let prev = null;
  while (text && text !== prev) {
    prev = text;
    text = text
      .replace(PROMPT_HC_WRAPPER_RE, "")
      .replace(PROMPT_HC_CONTROL_LINE_RE, "")
      .replace(PROMPT_ATTACHMENTS_BLOCK_RE, "")
      .replace(PROMPT_GPUI_ATTACHED_FILES_RE, "")
      .trim();
  }
  return text;
}

export function buildSessionPromptHistory(sessionId, entries, limit = MAX_PROMPT_HISTORY_ITEMS) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  const list = Array.isArray(entries) ? entries : [];
  const cap = Number.isInteger(limit) && limit > 0 ? limit : MAX_PROMPT_HISTORY_ITEMS;
  const prompts = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    if (entry.type !== "message" || entry.message?.role !== "user") continue;
    const content = entry.message.content;
    let rawText = "";
    if (typeof content === "string") {
      rawText = content;
    } else if (Array.isArray(content)) {
      rawText = content
        .filter((part) => part && part.type === "text" && typeof part.text === "string")
        .map((part) => part.text)
        .join("\n");
    }
    const clean = stripPromptHistoryHeaders(rawText);
    if (!clean) continue;
    if (prompts.length > 0 && prompts[prompts.length - 1] === clean) continue;
    prompts.push(clean);
  }
  const sliced = prompts.length > cap ? prompts.slice(prompts.length - cap) : prompts;
  return {
    schema: THISCLOUD_PROMPT_HISTORY_SCHEMA,
    sessionId: sessionId.trim(),
    updatedAt: new Date().toISOString(),
    prompts: sliced,
  };
}

export function writeSessionPromptHistory(desktopDir, sessionId, ctx) {
  if (!desktopDir || !sessionId || !ctx?.sessionManager) return false;
  const slug = sessionSlugForInbox(sessionId);
  if (!slug) return false;
  let entries = [];
  try {
    if (typeof ctx.sessionManager.getBranch === "function") {
      entries = ctx.sessionManager.getBranch();
    } else if (typeof ctx.sessionManager.getEntries === "function") {
      entries = ctx.sessionManager.getEntries();
    }
  } catch {
    return false;
  }
  const payload = buildSessionPromptHistory(sessionId, entries);
  if (!payload) return false;
  try {
    const dir = path.join(desktopDir, "thiscloud-history");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const target = path.join(dir, `${slug}.json`);
    let existingPrompts = [];
    try {
      const prevRaw = fs.readFileSync(target, "utf8");
      const prevParsed = JSON.parse(prevRaw);
      if (
        prevParsed
        && typeof prevParsed === "object"
        && (!prevParsed.schema || prevParsed.schema === THISCLOUD_PROMPT_HISTORY_SCHEMA)
        && Array.isArray(prevParsed.prompts)
      ) {
        for (const item of prevParsed.prompts) {
          const clean = stripPromptHistoryHeaders(item);
          if (!clean) continue;
          if (existingPrompts.length > 0 && existingPrompts[existingPrompts.length - 1] === clean) continue;
          existingPrompts.push(clean);
        }
      }
    } catch {
      // Ignore missing or unreadable previous history file.
    }
    if (existingPrompts.length > 0) {
      const existingSet = new Set(existingPrompts);
      let lastKnownIdx = -1;
      for (let i = payload.prompts.length - 1; i >= 0; i -= 1) {
        if (existingSet.has(payload.prompts[i])) {
          lastKnownIdx = i;
          break;
        }
      }
      const tail = lastKnownIdx >= 0 ? payload.prompts.slice(lastKnownIdx + 1) : payload.prompts;
      const merged = existingPrompts.slice();
      for (const item of tail) {
        if (merged.length > 0 && merged[merged.length - 1] === item) continue;
        merged.push(item);
      }
      payload.prompts = merged.length > MAX_PROMPT_HISTORY_ITEMS
        ? merged.slice(merged.length - MAX_PROMPT_HISTORY_ITEMS)
        : merged;
    }
    const tmp = `${target}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify(payload)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, target);
    return true;
  } catch {
    return false;
  }
}

export function removeSessionPromptHistory(desktopDir, sessionId) {
  if (!desktopDir || !sessionId) return;
  const slug = sessionSlugForInbox(sessionId);
  if (!slug) return;
  try {
    fs.unlinkSync(path.join(desktopDir, "thiscloud-history", `${slug}.json`));
  } catch {
    // Ignore missing file.
  }
}

/**
 * Invokes Pi's active plain editor `onSubmit(text)` natively without going through
 * fragile PTY bracketed paste. Refuses when a dialog or selector currently occupies
 * `editorContainer` (`isPlainEditorContainer` is false).
 */
export function submitTextViaPiEditor(editorContainer, text) {
  if (typeof text !== "string" || !text.trim()) {
    return { ok: false, code: "empty_text", error: "Texto vacío" };
  }
  if (!editorContainer) {
    return { ok: false, code: "editor_not_hooked", error: "El editor de Pi aún no está enlazado" };
  }
  if (!isPlainEditorContainer(editorContainer)) {
    return { ok: false, code: "editor_not_active", error: "El editor de Pi no está activo (hay un diálogo abierto)" };
  }
  const editor = editorContainer.children[0];
  if (typeof editor?.onSubmit !== "function") {
    return { ok: false, code: "missing_submit_handler", error: "El editor de Pi no expone onSubmit" };
  }
  try {
    editor.onSubmit(text.trim());
    return { ok: true, method: "editor_onSubmit" };
  } catch (err) {
    return { ok: false, code: "submit_exception", error: String(err?.message ?? err ?? "submit_failed") };
  }
}

/**
 * Consumes a `thiscloud.submit-command/v1` inbox file, validates `sessionId` and
 * payload hygiene, executes `submitCommand(text)`, and writes an atomic `0600` receipt.
 */
export async function processSubmitCommandActionFile(
  filePath,
  outboxDir,
  expectedSessionId,
  submitCommand,
  preParsed = null,
) {
  const consumed = consumeInboxJsonAction(filePath, preParsed);
  if (!consumed.ok) return consumed;
  const parsed = consumed.parsed;
  if (!parsed || parsed.schema !== THISCLOUD_SUBMIT_COMMAND_SCHEMA) {
    return { ok: false, error: "invalid_schema" };
  }
  const actionId = typeof parsed.id === "string" && SAFE_SLUG_PATTERN.test(parsed.id) ? parsed.id : null;
  if (!expectedSessionId || typeof parsed.sessionId !== "string" || parsed.sessionId !== expectedSessionId) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "session_mismatch", message: "La acción pertenece a otra sesión" },
    });
    return { ok: false, error: "session_mismatch" };
  }
  const text = typeof parsed.text === "string" ? parsed.text.trim() : "";
  if (!text || text.length > 8000 || SUBMIT_COMMAND_CONTROL_CHAR_PATTERN.test(text)) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "invalid_text", message: "Comando inválido" },
    });
    return { ok: false, error: "invalid_text" };
  }
  try {
    const result = await submitCommand(text);
    if (!result?.ok) {
      writeThiscloudOutboxReceipt(outboxDir, actionId, {
        ok: false,
        id: actionId,
        error: { code: result?.code || "submit_failed", message: result?.error || "No se pudo ejecutar el comando" },
      });
      return { ok: false, error: result?.code || "submit_failed" };
    }
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: true,
      id: actionId,
      result,
    });
    return { ok: true, result };
  } catch (err) {
    writeThiscloudOutboxReceipt(outboxDir, actionId, {
      ok: false,
      id: actionId,
      error: { code: "submit_exception", message: String(err?.message ?? err ?? "error") },
    });
    return { ok: false, error: "submit_exception" };
  }
}

export function parseHerdrPanelState(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || parsed.schema !== HERDR_PANEL_STATE_SCHEMA) {
      return null;
    }
    const panelByPane = {};
    if (parsed.panelByPane && typeof parsed.panelByPane === "object" && !Array.isArray(parsed.panelByPane)) {
      for (const [k, v] of Object.entries(parsed.panelByPane)) {
        if (typeof k === "string" && k) {
          panelByPane[k] = typeof v === "string" ? v : null;
        }
      }
    }
    const panelByTerminal = {};
    if (parsed.panelByTerminal && typeof parsed.panelByTerminal === "object" && !Array.isArray(parsed.panelByTerminal)) {
      for (const [k, v] of Object.entries(parsed.panelByTerminal)) {
        if (typeof k === "string" && k) {
          panelByTerminal[k] = typeof v === "string" ? v : null;
        }
      }
    }
    const composerByTerminal = {};
    if (parsed.composerByTerminal && typeof parsed.composerByTerminal === "object" && !Array.isArray(parsed.composerByTerminal)) {
      for (const [k, v] of Object.entries(parsed.composerByTerminal)) {
        if (typeof k === "string" && k) {
          composerByTerminal[k] = Boolean(v);
        }
      }
    }
    return {
      schema: HERDR_PANEL_STATE_SCHEMA,
      appHome: typeof parsed.appHome === "string" && parsed.appHome.trim() ? parsed.appHome.trim() : null,
      activePanel: typeof parsed.activePanel === "string" ? parsed.activePanel : null,
      gentleShellActive: Boolean(parsed.gentleShellActive),
      composerActive: Boolean(parsed.composerActive),
      activeSpaceId: typeof parsed.activeSpaceId === "string" ? parsed.activeSpaceId : null,
      panelByPane,
      panelByTerminal,
      composerByTerminal,
      cleanSessionScreen: typeof parsed.cleanSessionScreen === "boolean" ? parsed.cleanSessionScreen : true,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : undefined,
    };
  } catch {
    return null;
  }
}

function isTempSandboxPath(dirPath) {
  if (typeof dirPath !== "string") return false;
  const trimmed = dirPath.trim().replace(/\\/g, "/");
  return (
    /^\/(?:private\/)?(?:tmp|var\/tmp|var\/folders\/[^/]+\/[^/]+\/T)(?:\/|$)/.test(trimmed)
    || /^[a-zA-Z]:\/(?:Users\/[^/]+\/AppData\/Local\/Temp|Windows\/Temp)(?:\/|$)/i.test(trimmed)
  );
}

/**
 * True when a `herdr-panel-state.json` snapshot was written by a temporary sandbox
 * Herdr instance (`/tmp/...` or `/var/tmp/...`) while this terminal belongs to a
 * live non-sandbox Herdr core socket, so live sessions never get unsuppressed by sandboxes.
 */
export function isForeignSandboxPanelState(state, env = process.env) {
  if (!state || !isTempSandboxPath(state.appHome)) return false;
  const sock = typeof env?.HC_TERMINAL_SOCKET === "string" ? env.HC_TERMINAL_SOCKET.trim() : "";
  if (!sock) return false;
  return !isTempSandboxPath(sock);
}

export function isRunningInsideHerdr(env = process.env) {
  if (env.GENTLE_PI_AGENTS_CHILD === "1") return false;
  return Boolean(
    (typeof env.HC_TERMINAL_ID === "string" && env.HC_TERMINAL_ID.trim())
    || (typeof env.HC_TERMINAL_SOCKET === "string" && env.HC_TERMINAL_SOCKET.trim())
    || env.HERDR_ENV === "1",
  );
}

export function isHerdrGentleShellPanelActive(state, env = process.env) {
  if (!state) return false;
  if (!isRunningInsideHerdr(env)) return false;
  const terminalId = typeof env.HC_TERMINAL_ID === "string" ? env.HC_TERMINAL_ID.trim() : "";
  if (terminalId && state.panelByTerminal && Object.prototype.hasOwnProperty.call(state.panelByTerminal, terminalId)) {
    return state.panelByTerminal[terminalId] === "gentle-shell";
  }
  const paneId = typeof env.HERDR_PANE_ID === "string" ? env.HERDR_PANE_ID.trim() : "";
  if (paneId && state.panelByPane && Object.prototype.hasOwnProperty.call(state.panelByPane, paneId)) {
    return state.panelByPane[paneId] === "gentle-shell";
  }
  return Boolean(state.gentleShellActive);
}

function resolveAgentDirFromModuleUrl(moduleUrl, fsImpl = fs) {
  if (typeof moduleUrl !== "string" || !moduleUrl.startsWith("file:")) return null;
  try {
    const filePath = fileURLToPath(moduleUrl);
    const extDir = path.dirname(filePath);
    if (path.basename(extDir).toLowerCase() !== "extensions") return null;
    const parentDir = path.dirname(extDir);
    if (!parentDir || parentDir === extDir) return null;
    // Skip source repository checkouts (`<repo>/extensions/...` with package.json + mods/).
    if (
      fsImpl.existsSync(path.join(parentDir, "package.json"))
      && fsImpl.existsSync(path.join(parentDir, "mods"))
    ) {
      return null;
    }
    return parentDir;
  } catch {
    return null;
  }
}

export function resolveAgentDir(env = process.env, fsImpl = fs, homeDir = os.homedir(), moduleUrl = import.meta.url) {
  const explicit = env?.PI_CODING_AGENT_DIR?.trim();
  if (explicit) return path.resolve(explicit);
  const fromModule = resolveAgentDirFromModuleUrl(moduleUrl, fsImpl);
  if (fromModule) return fromModule;
  const gentleDir = path.join(homeDir, ".gentle-shell", "agent");
  const vanillaDir = path.join(homeDir, ".pi", "agent");
  if (fsImpl.existsSync(gentleDir)) return gentleDir;
  if (fsImpl.existsSync(vanillaDir)) return vanillaDir;
  return gentleDir;
}

export const VANILLA_DESKTOP_FEED_SOURCE = "thiscloud-vanilla-pi";

/**
 * Returns true when Gentle Shell's native `gentle-desktop-feed` owns the session
 * snapshot so our vanilla-Pi fallback remains 100% dormant with zero double writes.
 */
export function isGentleDesktopFeedOwnerActive(desktopDir, sessionId, env = process.env, fsImpl = fs) {
  if (typeof env?.GENTLE_SHELL_HOME === "string" && env.GENTLE_SHELL_HOME.trim()) {
    return true;
  }
  if (!desktopDir || !sessionId) return false;
  const target = path.join(desktopDir, "sessions", `${sessionId}.json`);
  try {
    if (!fsImpl.existsSync(target)) return false;
    const parsed = JSON.parse(fsImpl.readFileSync(target, "utf8"));
    return parsed?.source !== VANILLA_DESKTOP_FEED_SOURCE;
  } catch {
    return true;
  }
}

export function buildVanillaDesktopFeedSnapshot(
  ctx,
  pi,
  { agentDir, working = false, streaming = false, nowIso = new Date().toISOString() } = {},
) {
  const sessionId = (() => {
    try { return ctx?.sessionManager?.getSessionId?.() ?? null; } catch { return null; }
  })();
  if (!sessionId) return null;
  const cwd = (() => {
    try { return ctx?.cwd || ctx?.sessionManager?.getCwd?.() || process.cwd(); } catch { return process.cwd(); }
  })();
  const sessionFile = (() => {
    try { return ctx?.sessionManager?.getSessionFile?.() ?? null; } catch { return null; }
  })();
  const modelObj = ctx?.model ?? null;
  const effort = (() => {
    try { return typeof pi?.getThinkingLevel === "function" ? pi.getThinkingLevel() : null; } catch { return null; }
  })();
  const usage = (() => {
    try { return typeof ctx?.getContextUsage === "function" ? ctx.getContextUsage() : null; } catch { return null; }
  })();

  let totalCost = 0;
  let todoRawTasks = [];
  try {
    const entries = ctx?.sessionManager?.getBranch?.() ?? [];
    for (const entry of entries) {
      const c = entry?.message?.usage?.cost?.total;
      if (typeof c === "number" && Number.isFinite(c)) totalCost += c;
      const msg = entry?.message;
      if (
        entry?.type === "message"
        && msg?.role === "toolResult"
        && msg?.toolName === "todo"
        && msg?.isError !== true
      ) {
        const details = msg.details;
        if (details && typeof details === "object") {
          if (Array.isArray(details.gentleTodo?.tasks)) {
            todoRawTasks = details.gentleTodo.tasks;
          } else if (Array.isArray(details.tasks)) {
            todoRawTasks = details.tasks;
          }
        }
      }
    }
  } catch {
    // Ignore unreadable branch entries.
  }

  const TERMINAL_VANILLA_TODO = new Set([
    "done",
    "completed",
    "complete",
    "cancelled",
    "canceled",
    "dropped",
    "skipped",
    "abandoned",
    "obsolete",
  ]);
  const todoItems = todoRawTasks
    .slice(0, 100)
    .filter((t) => t && typeof t === "object")
    .map((t, idx) => ({
      id: typeof t.id === "number" ? t.id : idx + 1,
      title: typeof t.title === "string" && t.title.trim()
        ? t.title.trim()
        : typeof t.subject === "string" && t.subject.trim()
          ? t.subject.trim()
          : "(untitled)",
      state: typeof t.state === "string" && t.state.trim()
        ? t.state.trim()
        : typeof t.status === "string" && t.status.trim()
          ? t.status.trim()
          : "pending",
      note: typeof t.note === "string" && t.note.trim() ? t.note.trim() : null,
    }));
  const todoDone = todoItems.filter((it) => {
    const st = it.state.toLowerCase();
    return st === "done" || st === "completed" || st === "complete";
  }).length;
  const todoOpen = todoItems.filter((it) => !TERMINAL_VANILLA_TODO.has(it.state.toLowerCase())).length;
  const todoCurrent = todoItems.find((it) => it.state.toLowerCase() === "in_progress")?.title ?? null;

  const contextWindow = usage && typeof usage === "object"
    ? (typeof usage.window === "number" && Number.isFinite(usage.window)
        ? usage.window
        : typeof usage.contextWindow === "number" && Number.isFinite(usage.contextWindow)
          ? usage.contextWindow
          : 0)
    : 0;

  return {
    schema: "gentle-shell.desktop-feed/v1",
    source: VANILLA_DESKTOP_FEED_SOURCE,
    updatedAt: nowIso,
    identity: {
      sessionId,
      cwd,
      agentDir: agentDir || resolveAgentDir(),
      pid: process.pid,
      sessionFile,
    },
    project: {
      cwd,
      name: path.basename(cwd) || cwd,
    },
    model: modelObj
      ? {
          provider: modelObj.provider ?? null,
          id: modelObj.id ?? null,
          name: modelObj.name ?? modelObj.id ?? null,
          effort: effort || null,
        }
      : null,
    context: usage && typeof usage === "object"
      ? {
          tokens: typeof usage.tokens === "number" ? usage.tokens : 0,
          window: contextWindow,
          percent: typeof usage.percent === "number" ? usage.percent : 0,
        }
      : { tokens: 0, window: 0, percent: 0 },
    cost: { total: Number(totalCost.toFixed(6)) },
    permission: { mode: "normal", detail: "Pi standalone" },
    activity: {
      state: working ? "working" : "idle",
      working: Boolean(working),
      streaming: Boolean(streaming),
      label: working ? "Working" : "Idle",
      agents: 0,
      jobs: 0,
    },
    agents: { items: [], active: 0 },
    todo: {
      items: todoItems,
      progress: { done: todoDone, total: todoItems.length, open: todoOpen },
      current: todoCurrent,
      truncated: todoRawTasks.length > 100,
    },
  };
}

export function writeVanillaDesktopFeedSnapshot(desktopDir, sessionId, snapshot, env = process.env, fsImpl = fs) {
  if (!desktopDir || !sessionId || !snapshot) return false;
  if (isGentleDesktopFeedOwnerActive(desktopDir, sessionId, env, fsImpl)) return false;
  const sessionsDir = path.join(desktopDir, "sessions");
  const target = path.join(sessionsDir, `${sessionId}.json`);
  try {
    fsImpl.mkdirSync(sessionsDir, { recursive: true, mode: 0o700 });
    const tmp = `${target}.tmp.${process.pid}.${Date.now()}`;
    fsImpl.writeFileSync(tmp, `${JSON.stringify(snapshot)}\n`, { encoding: "utf8", mode: 0o600 });
    try { fsImpl.chmodSync(tmp, 0o600); } catch { /* ignore */ }
    fsImpl.renameSync(tmp, target);
    return true;
  } catch {
    return false;
  }
}

export function removeVanillaDesktopFeedSnapshot(desktopDir, sessionId, fsImpl = fs) {
  if (!desktopDir || !sessionId) return false;
  const target = path.join(desktopDir, "sessions", `${sessionId}.json`);
  try {
    if (!fsImpl.existsSync(target)) return false;
    const parsed = JSON.parse(fsImpl.readFileSync(target, "utf8"));
    if (parsed?.source !== VANILLA_DESKTOP_FEED_SOURCE) return false;
    fsImpl.unlinkSync(target);
    return true;
  } catch {
    return false;
  }
}

export function isHerdrComposerActive(state, env = process.env) {
  if (!isHerdrGentleShellPanelActive(state, env)) return false;
  const terminalId = typeof env.HC_TERMINAL_ID === "string" ? env.HC_TERMINAL_ID.trim() : "";
  if (terminalId && state.composerByTerminal && Object.prototype.hasOwnProperty.call(state.composerByTerminal, terminalId)) {
    return Boolean(state.composerByTerminal[terminalId]);
  }
  return Boolean(state.composerActive);
}

/**
 * True only when Pi's editorContainer holds the normal prompt editor rather than
 * an interactive selector, ask_user_choice dialog, or confirmation prompt.
 */
export function isPlainEditorContainer(editor) {
  if (!isContainerLike(editor) || editor.children.length !== 1) return false;
  const child = editor.children[0];
  return Boolean(
    child
    && typeof child === "object"
    && typeof child.getText === "function"
    && typeof child.setText === "function",
  );
}

/**
 * Determines whether raw terminal input targeting the hidden plain TUI editor
 * should be blocked while the Herdr GPUI composer owns prompt input.
 * Blocks all clipboard paste shortcuts and stray typing/editing keys while
 * preserving TUI viewport navigation and control shortcuts (Ctrl+O, Ctrl+C, Esc, etc.).
 */
export function isBlockedSuppressedEditorInput(data) {
  if (typeof data !== "string" || data.length === 0) return false;
  // Explicit clipboard paste / yank / external-editor / history-recall / Alt+Enter triggers
  if (
    data === "\x16" // Ctrl+V
    || data === "\x19" // Ctrl+Y (yank)
    || data === "\x07" // Ctrl+G (external editor)
    || data === "\x1bv" // Alt+V
    || data === "\x1bV" // Alt+Shift+V
    || data === "\x1b\r" // Alt+Enter (follow-up submit)
    || data === "\x1b\n"
    || data === "\x1b[2;2~" // Shift+Insert
    || data === "\x1b[3~" // Delete
    || data === "\x1b[A" // Up arrow (history recall)
    || data === "\x1b[B" // Down arrow (history recall)
    || data === "\x1bOA" // App Up arrow
    || data === "\x1bOB" // App Down arrow
  ) {
    return true;
  }
  // Kitty keyboard protocol CSI-u sequences
  const kittyMatch = KITTY_CSI_U_RE.exec(data);
  if (kittyMatch) {
    const cp = Number(kittyMatch[1]);
    const modRaw = kittyMatch[2] ? Number(kittyMatch[2]) : 1;
    const modBits = Math.max(0, modRaw - 1);
    const hasNonShiftMod = (modBits & (2 | 4 | 8 | 16 | 32)) !== 0; // Alt/Ctrl/Super/Hyper/Meta
    // Block paste (v/V), yank (Ctrl+Y), external editor (Ctrl+G), Enter/Tab/Backspace
    if (
      cp === 86 || cp === 118 // v / V (any modifier or plain)
      || cp === 13 || cp === 9 || cp === 127 || cp === 8
      || ((cp === 121 || cp === 89 || cp === 103 || cp === 71) && (modBits & 4) !== 0)
    ) {
      return true;
    }
    // Block unmodified or Shift-only printable characters (cp >= 32)
    if (cp >= 32 && !hasNonShiftMod) {
      return true;
    }
    return false;
  }
  // xterm modifyOtherKeys sequences (\x1b[27;<mod>;<cp>~)
  const mokMatch = MODIFY_OTHER_KEYS_RE.exec(data);
  if (mokMatch) {
    const cp = Number(mokMatch[2]);
    if (cp === 86 || cp === 118 || cp === 13 || cp === 9 || cp === 127 || cp === 8) {
      return true;
    }
    return false;
  }
  // Allow standalone Escape and non-paste ANSI escape/CSI/mouse/focus sequences
  if (data.startsWith("\x1b")) {
    return false;
  }
  // Block editing control keys that mutate or submit the hidden draft
  if (data === "\r" || data === "\n" || data === "\t" || data === "\x7f" || data === "\x08") {
    return true;
  }
  // Allow low ASCII control chords (Ctrl+C, Ctrl+D, Ctrl+L, Ctrl+O, Ctrl+T, etc.)
  const code = data.charCodeAt(0);
  if (data.length === 1 && code < 0x20) {
    return false;
  }
  // Block all printable characters / multi-char text chunks
  return true;
}
function isContainerLike(value) {
  return Boolean(
    value
    && typeof value === "object"
    && Array.isArray(value.children),
  );
}

export function isCleanSessionScreenEnabled(state) {
  if (!state || typeof state !== "object") return true;
  return state.cleanSessionScreen !== false;
}

/**
 * Emits a cross-platform VT100/ConPTY screen + scrollback clear sequence
 * (equivalent to `clear` on Linux/macOS and `cls` on Windows Terminal/Ghostty)
 * without spawning external shell binaries. Only writes when stdout is a TTY.
 */
export function clearTerminalScreen({
  isTTY = Boolean(process.stdout?.isTTY),
  onExit = false,
  write = null,
} = {}) {
  if (!isTTY) return false;
  const seq = onExit ? TERMINAL_CLEAR_ON_EXIT_SEQUENCE : TERMINAL_CLEAR_SEQUENCE;
  try {
    if (typeof write === "function") {
      write(seq);
      return true;
    }
    if (onExit) {
      fs.writeSync(1, seq);
      return true;
    }
    if (typeof process.stdout?.write === "function") {
      process.stdout.write(seq);
      return true;
    }
  } catch {
    // Ignore closed/dead TTY write errors cleanly during shutdown.
  }
  return false;
}

/**
 * Coordinates clearing the terminal synchronously on process exit after `/quit`
 * (running after Pi stops its TUI and prints any resume hint), while safely
 * disarming on `/reload` or `/new` where `session_shutdown` does not exit.
 */
export function createExitScreenClearController({
  proc = process,
  isEnabled = () => true,
  isTTY = () => Boolean(process.stdout?.isTTY),
  write = null,
} = {}) {
  let armed = false;
  let registered = false;

  const onExit = () => {
    registered = false;
    if (!armed) return;
    armed = false;
    if (!isEnabled()) return;
    clearTerminalScreen({ isTTY: Boolean(isTTY()), onExit: true, write });
  };

  const arm = () => {
    armed = true;
    if (!registered && typeof proc?.once === "function") {
      registered = true;
      proc.once("exit", onExit);
    }
  };

  const disarm = () => {
    armed = false;
    if (registered && typeof proc?.off === "function") {
      proc.off("exit", onExit);
      registered = false;
    }
  };

  return {
    arm,
    disarm,
    isArmed: () => armed,
  };
}

export const AUTO_SCROLL_IDLE_RETURN_MS = 5 * 60_000;

/**
 * Supervises `TuiAltScreen` viewport scroll without fighting manual reading:
 * - Never forces scroll down while the user scrolls up or holds a text selection.
 * - Resets the idle clock on every scroll-offset change or active selection.
 * - Automatically calls `tui.scrollToBottom()` after `idleReturnMs` (default 5 min)
 *   of scroll inactivity while scrolled up.
 * - Snaps immediately to bottom when `scrollToBottomNow(tui)` is called on submit.
 */
export function createAutoScrollSupervisor({ idleReturnMs = AUTO_SCROLL_IDLE_RETURN_MS } = {}) {
  const thresholdMs = Number.isFinite(Number(idleReturnMs)) && Number(idleReturnMs) > 0
    ? Math.floor(Number(idleReturnMs))
    : AUTO_SCROLL_IDLE_RETURN_MS;
  let scrolledUpSince = null;
  let lastObservedOffset = null;
  let lastScrollActivityAt = null;

  const reset = () => {
    scrolledUpSince = null;
    lastObservedOffset = null;
    lastScrollActivityAt = null;
  };

  const readFollowing = (tui) => {
    if (!tui || typeof tui.scrollToBottom !== "function") return null;
    if (typeof tui.isFollowingOutput === "boolean") return tui.isFollowingOutput;
    try {
      const sv = tui.getPrimaryScrollView?.();
      if (typeof sv?.isFollowingEnd === "boolean") return sv.isFollowingEnd;
    } catch {
      // Ignore unavailable primary scroll view.
    }
    return null;
  };

  const readOffset = (tui) => {
    if (typeof tui?.scrollOffset === "number") return tui.scrollOffset;
    try {
      const sv = tui?.getPrimaryScrollView?.();
      if (typeof sv?.scrollTop === "number") return sv.scrollTop;
    } catch {
      // Ignore unavailable scroll offset.
    }
    return null;
  };

  const scrollToBottomNow = (tui) => {
    reset();
    if (!tui || typeof tui.scrollToBottom !== "function") return false;
    try {
      tui.scrollToBottom();
      return true;
    } catch {
      return false;
    }
  };

  const tick = (tui, now = Date.now()) => {
    const following = readFollowing(tui);
    if (following === null) {
      reset();
      return "unsupported";
    }
    if (following) {
      reset();
      return "following";
    }
    const offset = readOffset(tui);
    let hasSelection = false;
    try {
      hasSelection = typeof tui.hasActiveSelection === "function" && Boolean(tui.hasActiveSelection());
    } catch {
      hasSelection = false;
    }
    if (scrolledUpSince === null) {
      scrolledUpSince = now;
      lastScrollActivityAt = now;
      lastObservedOffset = offset;
      return "paused";
    }
    if (offset !== lastObservedOffset || hasSelection) {
      lastScrollActivityAt = now;
      lastObservedOffset = offset;
      return "paused";
    }
    if (now - lastScrollActivityAt >= thresholdMs) {
      scrollToBottomNow(tui);
      return "auto_returned";
    }
    return "paused";
  };

  return {
    tick,
    scrollToBottomNow,
    reset,
  };
}

export function createHerdrSidebarController() {
  let suppressed = false;
  let editorSuppressed = false;
  let cleanScreen = true;
  let currentTui = null;
  let currentAnchor = null;
  const autoScroll = createAutoScrollSupervisor();
  let hookedBelow = null;
  let hookedAbove = null;
  let hookedStatus = null;
  let hookedChats = [];
  let hookedHeader = null;
  let hookedResources = null;
  let hookedChatLeaf = null;
  let hookedEditor = null;
  let hookedPlainEditor = null;
  let pendingProgrammaticSlash = null;
  let hookedFooter = null;
  let hookedDockEntry = null;
  let hookedEditorEntry = null;
  let origDockMinSize = null;
  let origEditorMinSize = null;
  const wrappedParts = new Set();

  const wrapPart = (part) => {
    if (!part || typeof part.render !== "function" || part[WRAPPED_PART_SYM]) return;
    const origRender = part.render;
    const origDigest = typeof part.digest === "function" ? part.digest : undefined;
    part[WRAPPED_PART_SYM] = { origRender, origDigest };
    part.render = function wrappedRender(width) {
      return suppressed ? [] : origRender.call(this, width);
    };
    if (origDigest) {
      part.digest = function wrappedDigest() {
        return suppressed ? "__herdr_panel_suppressed__" : origDigest.call(this);
      };
    }
    wrappedParts.add(part);
  };

  const getState = (tui) => {
    const term = tui?.terminal;
    if (!term) return null;
    const st = term[SIDEBAR_STATE_SYM];
    return st && st.parts instanceof Map ? st : null;
  };

  const bumpCacheAndRender = (tui) => {
    const term = tui?.terminal;
    if (term) {
      const cache = term[SIDEBAR_CACHE_SYM];
      if (cache && typeof cache.revision === "number") {
        cache.revision += 1;
      }
    }
    tui?.requestRender?.();
  };

  const findRootContainers = (tui) => {
    const roots = tui?.children;
    if (!Array.isArray(roots) || !currentAnchor) {
      return { below: null, editor: null, above: null, status: null, footer: null, chats: [] };
    }
    const belowIdx = roots.findIndex((c) => isContainerLike(c) && c.children.includes(currentAnchor));
    if (belowIdx < 0) return { below: null, editor: null, above: null, status: null, footer: null, chats: [] };
    const below = roots[belowIdx];
    const editor = belowIdx > 0 && isContainerLike(roots[belowIdx - 1]) ? roots[belowIdx - 1] : null;
    const above = belowIdx > 1 && isContainerLike(roots[belowIdx - 2]) ? roots[belowIdx - 2] : null;
    const status = belowIdx > 2 && isContainerLike(roots[belowIdx - 3]) ? roots[belowIdx - 3] : null;
    const footer = belowIdx + 1 < roots.length && isContainerLike(roots[belowIdx + 1]) ? roots[belowIdx + 1] : null;
    const chats = [];
    for (let i = 0; i < Math.max(0, belowIdx - 3); i += 1) {
      if (isContainerLike(roots[i])) chats.push(roots[i]);
    }
    return { below, editor, above, status, footer, chats };
  };

  const findDockAndEditorEntries = (node, targetEditor, visited = new Set()) => {
    if (!node || typeof node !== "object" || visited.has(node)) return null;
    visited.add(node);
    const layoutInfo = typeof node[LAYOUT_NODE_SYM] === "function" ? node[LAYOUT_NODE_SYM]() : null;
    const entries = Array.isArray(layoutInfo?.entries)
      ? layoutInfo.entries
      : Array.isArray(node.entries)
        ? node.entries
        : null;
    if (!entries) return null;
    for (const entry of entries) {
      if (!entry || typeof entry !== "object") continue;
      const child = entry.component;
      if (!child || typeof child !== "object") continue;
      const childLayout = typeof child[LAYOUT_NODE_SYM] === "function" ? child[LAYOUT_NODE_SYM]() : null;
      const subEntries = Array.isArray(childLayout?.entries)
        ? childLayout.entries
        : Array.isArray(child.entries)
          ? child.entries
          : null;
      if (subEntries) {
        const editorEntry = subEntries.find((sub) => sub?.component === targetEditor);
        if (editorEntry) {
          return { dockEntry: entry, editorEntry };
        }
      }
      const deeper = findDockAndEditorEntries(child, targetEditor, visited);
      if (deeper) return deeper;
    }
    return null;
  };

  const syncFullscreenDockMinSize = (tui, editor) => {
    if (!tui?.layoutRoot || !editor) return;
    if (!hookedEditorEntry || hookedEditorEntry.component !== editor) {
      const found = findDockAndEditorEntries(tui.layoutRoot, editor);
      if (found) {
        hookedDockEntry = found.dockEntry;
        hookedEditorEntry = found.editorEntry;
        origDockMinSize = typeof found.dockEntry.minSize === "number" ? found.dockEntry.minSize : 1;
        origEditorMinSize = typeof found.editorEntry.minSize === "number" ? found.editorEntry.minSize : 3;
      }
    }
    if (!hookedDockEntry || !hookedEditorEntry) return;
    const collapseDock = editorSuppressed && isPlainEditorContainer(editor);
    const nextDockMin = collapseDock ? 0 : origDockMinSize;
    const nextEditorMin = collapseDock ? 0 : origEditorMinSize;
    if (hookedDockEntry.minSize !== nextDockMin || hookedEditorEntry.minSize !== nextEditorMin) {
      hookedDockEntry.minSize = nextDockMin;
      hookedEditorEntry.minSize = nextEditorMin;
      if (tui && "currentLayout" in tui) {
        tui.currentLayout = undefined;
      }
    }
  };

  const restorePlainEditor = (child) => {
    if (!child || !child[WRAPPED_PLAIN_EDITOR_SYM]) return;
    const saved = child[WRAPPED_PLAIN_EDITOR_SYM];
    if (saved.ownHandleInputDesc) Object.defineProperty(child, "handleInput", saved.ownHandleInputDesc);
    else delete child.handleInput;
    if (saved.ownHandlePasteDesc) Object.defineProperty(child, "handlePaste", saved.ownHandlePasteDesc);
    else delete child.handlePaste;
    if (saved.ownInsertTextDesc) Object.defineProperty(child, "insertTextAtCursor", saved.ownInsertTextDesc);
    else delete child.insertTextAtCursor;
    if (saved.ownOnPasteImageDesc) {
      Object.defineProperty(child, "onPasteImage", saved.ownOnPasteImageDesc);
    } else {
      delete child.onPasteImage;
    }
    if (saved.ownStartWatchdogDesc) {
      Object.defineProperty(child, "startWatchdog", saved.ownStartWatchdogDesc);
    } else {
      delete child.startWatchdog;
    }
    const shouldResume = Boolean(saved.watchdogSuppressed);
    delete child[WRAPPED_PLAIN_EDITOR_SYM];
    if (hookedPlainEditor === child) hookedPlainEditor = null;
    pendingProgrammaticSlash = null;
    if (shouldResume && !child.disposed && child.promptState === "working" && !child.watchdog && typeof child.startWatchdog === "function") {
      try {
        child.startWatchdog();
      } catch {
        // Ignore prompt watchdog restart errors on teardown.
      }
    }
  };

  const syncPlainEditorWatchdog = (child) => {
    const saved = child?.[WRAPPED_PLAIN_EDITOR_SYM];
    if (!saved) return;
    const hidden = typeof saved.isGuardActive === "function" ? saved.isGuardActive() : editorSuppressed;
    if (hidden) {
      if (child.watchdog || child.promptState === "working") {
        saved.watchdogSuppressed = true;
      }
      if (typeof child.stopWatchdog === "function") {
        try {
          child.stopWatchdog();
        } catch {
          // Ignore stop errors.
        }
      }
      return;
    }
    if (saved.watchdogSuppressed) {
      saved.watchdogSuppressed = false;
      if (!child.disposed && child.promptState === "working" && !child.watchdog && typeof child.startWatchdog === "function") {
        try {
          child.startWatchdog();
        } catch {
          // Ignore restart errors.
        }
      }
    }
  };

  const ensurePlainEditorHook = (editorContainer) => {
    if (!isPlainEditorContainer(editorContainer)) return;
    const child = editorContainer.children[0];
    if (hookedPlainEditor && hookedPlainEditor !== child) {
      restorePlainEditor(hookedPlainEditor);
    }
    if (child[WRAPPED_PLAIN_EDITOR_SYM]) {
      syncPlainEditorWatchdog(child);
      return;
    }

    const childProto = Object.getPrototypeOf(child);
    const ownHandleInputDesc = Object.getOwnPropertyDescriptor(child, "handleInput") ?? null;
    const ownHandlePasteDesc = Object.getOwnPropertyDescriptor(child, "handlePaste") ?? null;
    const ownInsertTextDesc = Object.getOwnPropertyDescriptor(child, "insertTextAtCursor") ?? null;
    const ownOnPasteImageDesc = Object.getOwnPropertyDescriptor(child, "onPasteImage") ?? null;
    const ownStartWatchdogDesc = Object.getOwnPropertyDescriptor(child, "startWatchdog") ?? null;

    const baseHandleInput =
      typeof child.handleInput === "function"
        ? child.handleInput
        : typeof childProto?.handleInput === "function"
          ? childProto.handleInput
          : null;
    const baseHandlePaste =
      typeof child.handlePaste === "function"
        ? child.handlePaste
        : typeof childProto?.handlePaste === "function"
          ? childProto.handlePaste
          : null;
    const baseInsertText =
      typeof child.insertTextAtCursor === "function"
        ? child.insertTextAtCursor
        : typeof childProto?.insertTextAtCursor === "function"
          ? childProto.insertTextAtCursor
          : null;
    const baseStartWatchdog =
      typeof child.startWatchdog === "function"
        ? child.startWatchdog
        : typeof childProto?.startWatchdog === "function"
          ? childProto.startWatchdog
          : null;

    let fallbackPasteImageValue =
      ownOnPasteImageDesc && !ownOnPasteImageDesc.get && !ownOnPasteImageDesc.set
        ? ownOnPasteImageDesc.value
        : undefined;

    const isGuardActive = () =>
      editorSuppressed
      && isPlainEditorContainer(editorContainer)
      && editorContainer.children[0] === child;

    child[WRAPPED_PLAIN_EDITOR_SYM] = {
      ownHandleInputDesc,
      ownHandlePasteDesc,
      ownInsertTextDesc,
      ownOnPasteImageDesc,
      ownStartWatchdogDesc,
      isGuardActive,
      watchdogSuppressed: false,
    };
    hookedPlainEditor = child;

    if (baseStartWatchdog) {
      child.startWatchdog = function wrappedPlainStartWatchdog(...args) {
        if (isGuardActive()) {
          const entry = this[WRAPPED_PLAIN_EDITOR_SYM];
          if (entry) entry.watchdogSuppressed = true;
          if (typeof this.stopWatchdog === "function") {
            try {
              this.stopWatchdog();
            } catch {
              // Ignore stop errors.
            }
          }
          return undefined;
        }
        return baseStartWatchdog.apply(this, args);
      };
    }
    syncPlainEditorWatchdog(child);

    Object.defineProperty(child, "onPasteImage", {
      configurable: true,
      enumerable: ownOnPasteImageDesc ? ownOnPasteImageDesc.enumerable : true,
      get() {
        if (isGuardActive()) return () => {};
        if (ownOnPasteImageDesc?.get) return ownOnPasteImageDesc.get.call(this);
        return fallbackPasteImageValue;
      },
      set(handler) {
        if (ownOnPasteImageDesc?.set) {
          ownOnPasteImageDesc.set.call(this, handler);
        } else {
          fallbackPasteImageValue = handler;
        }
      },
    });

    if (baseHandlePaste) {
      child.handlePaste = function wrappedPlainHandlePaste(payload) {
        if (isGuardActive()) {
          const text = typeof payload === "string" ? payload.trim() : "";
          if (text && !text.includes("\n") && !text.includes("\r") && PROGRAMMATIC_SLASH_COMMAND_RE.test(text)) {
            pendingProgrammaticSlash = { text, at: Date.now() };
          } else {
            pendingProgrammaticSlash = null;
          }
          return undefined;
        }
        return baseHandlePaste.call(this, payload);
      };
    }

    if (baseInsertText) {
      child.insertTextAtCursor = function wrappedPlainInsertText(chunk) {
        if (isGuardActive()) {
          return undefined;
        }
        return baseInsertText.call(this, chunk);
      };
    }

    if (baseHandleInput) {
      child.handleInput = function wrappedPlainHandleInput(data) {
        if (isGuardActive() && typeof data === "string" && data.length > 0) {
          if (
            (data === "\r" || data === "\n")
            && pendingProgrammaticSlash
            && Date.now() - pendingProgrammaticSlash.at <= PROGRAMMATIC_SLASH_WINDOW_MS
          ) {
            const cmd = pendingProgrammaticSlash.text;
            pendingProgrammaticSlash = null;
            submitTextViaPiEditor(editorContainer, cmd);
            return undefined;
          }
          if (this.isInPaste || data.includes("\x1b[200~")) {
            return baseHandleInput.call(this, data);
          }
          if (isBlockedSuppressedEditorInput(data)) {
            pendingProgrammaticSlash = null;
            return undefined;
          }
        }
        return baseHandleInput.call(this, data);
      };
    }
  };

  const ensureEditorHook = (editor) => {
    if (!editor) return;
    hookedEditor = editor;
    ensurePlainEditorHook(editor);
    syncFullscreenDockMinSize(currentTui, editor);
    const proto = Object.getPrototypeOf(editor);
    const protoRender = typeof proto?.render === "function" ? proto.render : null;
    const protoMouse = typeof proto?.handleMouse === "function" ? proto.handleMouse : null;

    if (!editor.render?.[WRAPPED_EDITOR_SYM]) {
      const ownRender = Object.prototype.hasOwnProperty.call(editor, "render") ? editor.render : null;
      const wrappedRender = function wrappedEditorRender(width) {
        ensurePlainEditorHook(this);
        syncFullscreenDockMinSize(currentTui, this);
        if (editorSuppressed && isPlainEditorContainer(this)) {
          return [];
        }
        if (suppressed && protoRender) {
          return protoRender.call(this, width);
        }
        return ownRender ? ownRender.call(this, width) : (protoRender ? protoRender.call(this, width) : []);
      };
      wrappedRender[WRAPPED_EDITOR_SYM] = { ownRender };
      editor.render = wrappedRender;
    }

    if (
      typeof editor.handleMouse === "function"
      && !editor.handleMouse?.[WRAPPED_EDITOR_SYM]
    ) {
      const ownMouse = Object.prototype.hasOwnProperty.call(editor, "handleMouse") ? editor.handleMouse : null;
      const wrappedMouse = function wrappedEditorMouse(event) {
        if (editorSuppressed && isPlainEditorContainer(this)) {
          return undefined;
        }
        if (suppressed && protoMouse) {
          return protoMouse.call(this, event);
        }
        return ownMouse ? ownMouse.call(this, event) : protoMouse?.call(this, event);
      };
      wrappedMouse[WRAPPED_EDITOR_SYM] = { ownMouse };
      editor.handleMouse = wrappedMouse;
    }
  };

  const ensureContainerHooks = (tui) => {
    const { below, editor, above, status, footer, chats } = findRootContainers(tui);

    if (below && !below[WRAPPED_BELOW_SYM]) {
      const ownRender = Object.prototype.hasOwnProperty.call(below, "render") ? below.render : undefined;
      const ownMouse = Object.prototype.hasOwnProperty.call(below, "handleMouse") ? below.handleMouse : undefined;
      const baseRender = below.render;
      const baseMouse = typeof below.handleMouse === "function" ? below.handleMouse : null;
      below[WRAPPED_BELOW_SYM] = { ownRender, ownMouse };
      below.render = function wrappedBelowRender(width) {
        ensureHooks(currentTui);
        return suppressed ? [] : baseRender.call(this, width);
      };
      if (baseMouse) {
        below.handleMouse = function wrappedBelowMouse(event) {
          return suppressed ? undefined : baseMouse.call(this, event);
        };
      }
      hookedBelow = below;
    }

    if (above && !above[WRAPPED_ABOVE_SYM]) {
      const ownRender = Object.prototype.hasOwnProperty.call(above, "render") ? above.render : undefined;
      const baseRender = above.render;
      above[WRAPPED_ABOVE_SYM] = { ownRender };
      above.render = function wrappedAboveRender(width) {
        const lines = baseRender.call(this, width);
        ensureEditorHook(editor ?? hookedEditor);
        if (!suppressed || !Array.isArray(lines)) return lines;
        return filterYoloBannerLines(lines, { dropEmotes: true, dropBlank: editorSuppressed, dropStartupNoise: cleanScreen });
      };
      hookedAbove = above;
    }

    if (status && !status[WRAPPED_STATUS_SYM]) {
      const ownRender = Object.prototype.hasOwnProperty.call(status, "render") ? status.render : undefined;
      const baseRender = status.render;
      status[WRAPPED_STATUS_SYM] = { ownRender };
      status.render = function wrappedStatusRender(width) {
        const lines = baseRender.call(this, width);
        if (!suppressed || !Array.isArray(lines)) return lines;
        return filterYoloBannerLines(lines, { dropBlank: editorSuppressed, dropStartupNoise: cleanScreen });
      };
      hookedStatus = status;
    }

    for (const chat of chats) {
      if (!chat || chat[WRAPPED_CHAT_SYM]) continue;
      const ownRender = Object.prototype.hasOwnProperty.call(chat, "render") ? chat.render : undefined;
      const baseRender = chat.render;
      let lastInputRef = null;
      let lastOutputRef = null;
      let lastSuppressedState = false;
      let lastCleanScreenState = false;
      chat[WRAPPED_CHAT_SYM] = { ownRender };
      chat.render = function wrappedChatRender(width) {
        const lines = baseRender.call(this, width);
        if (!suppressed || !Array.isArray(lines)) return lines;
        if (
          lines === lastInputRef
          && lastSuppressedState === suppressed
          && lastCleanScreenState === cleanScreen
          && lastOutputRef
        ) {
          return lastOutputRef;
        }
        const filtered = filterYoloBannerLines(lines, { dropBlank: false, dropStartupNoise: cleanScreen });
        lastInputRef = lines;
        lastOutputRef = filtered;
        lastSuppressedState = suppressed;
        lastCleanScreenState = cleanScreen;
        return filtered;
      };
      hookedChats.push(chat);
    }

    // Pi mounts documentContainer = [headerContainer, loadedResourcesContainer, chatContainer] at chats[0].
    const doc = chats[0];
    if (
      isContainerLike(doc)
      && doc.children.length >= 3
      && isContainerLike(doc.children[0])
      && isContainerLike(doc.children[1])
      && isContainerLike(doc.children[2])
    ) {
      const header = doc.children[0];
      const resources = doc.children[1];
      hookedChatLeaf = doc.children[2];

      if (!header[WRAPPED_HEADER_SYM] && typeof header.render === "function") {
        const ownRender = Object.prototype.hasOwnProperty.call(header, "render") ? header.render : undefined;
        const baseRender = header.render;
        header[WRAPPED_HEADER_SYM] = { ownRender };
        header.render = function wrappedHeaderRender(width) {
          return cleanScreen ? [] : baseRender.call(this, width);
        };
        hookedHeader = header;
      }

      if (!resources[WRAPPED_RESOURCES_SYM] && typeof resources.render === "function") {
        const ownRender = Object.prototype.hasOwnProperty.call(resources, "render") ? resources.render : undefined;
        const baseRender = resources.render;
        resources[WRAPPED_RESOURCES_SYM] = { ownRender };
        resources.render = function wrappedResourcesRender(width) {
          return cleanScreen ? [] : baseRender.call(this, width);
        };
        hookedResources = resources;
      }
    }

    if (footer && !footer[WRAPPED_FOOTER_SYM]) {
      const ownRender = Object.prototype.hasOwnProperty.call(footer, "render") ? footer.render : undefined;
      const baseRender = footer.render;
      footer[WRAPPED_FOOTER_SYM] = { ownRender };
      footer.render = function wrappedFooterRender(width) {
        return suppressed ? [] : baseRender.call(this, width);
      };
      hookedFooter = footer;
    }

    ensureEditorHook(editor);
  };

  const ensureHooks = (tui) => {
    if (!tui) return;
    currentTui = tui;
    ensureContainerHooks(tui);
    const state = getState(tui);
    if (!state) return;

    if (!state.parts[WRAPPED_PARTS_SET_SYM]) {
      const origSet = state.parts.set.bind(state.parts);
      state.parts[WRAPPED_PARTS_SET_SYM] = origSet;
      state.parts.set = function wrappedSet(key, value) {
        if (SUPPRESSED_CARD_KEYS.has(key)) {
          wrapPart(value);
        }
        return origSet(key, value);
      };
    }

    for (const [key, part] of state.parts.entries()) {
      if (SUPPRESSED_CARD_KEYS.has(key)) {
        wrapPart(part);
      }
    }

    const currentCompact = state.compactWork;
    if (!currentCompact || !Object.prototype.hasOwnProperty.call(currentCompact, WRAPPED_COMPACT_SYM)) {
      const origCompact = typeof currentCompact === "function" ? currentCompact : undefined;
      const wrappedCompact = () => suppressed || Boolean(origCompact?.());
      wrappedCompact[WRAPPED_COMPACT_SYM] = origCompact;
      state.compactWork = wrappedCompact;
    }

    // Silences Gentle Shell's `yoloBanner` widget at the source while Herdr displays the YOLO flame badge.
    const currentStatusMode = state.statusBarShowsMode;
    if (!currentStatusMode || !Object.prototype.hasOwnProperty.call(currentStatusMode, WRAPPED_STATUS_MODE_SYM)) {
      const origStatusMode = typeof currentStatusMode === "function" ? currentStatusMode : undefined;
      const wrappedStatusMode = () => suppressed || Boolean(origStatusMode?.());
      wrappedStatusMode[WRAPPED_STATUS_MODE_SYM] = origStatusMode;
      state.statusBarShowsMode = wrappedStatusMode;
    }
  };

  const setSuppressed = (next, nextEditorSuppressed = false) => {
    const normalized = Boolean(next);
    const normalizedEditor = normalized && Boolean(nextEditorSuppressed);
    const changed = normalized !== suppressed || normalizedEditor !== editorSuppressed;
    suppressed = normalized;
    editorSuppressed = normalizedEditor;
    ensureHooks(currentTui);
    if (hookedPlainEditor) {
      syncPlainEditorWatchdog(hookedPlainEditor);
    }
    if (changed) {
      bumpCacheAndRender(currentTui);
    }
  };

  const setCleanScreen = (next) => {
    const normalized = next !== false;
    const changed = normalized !== cleanScreen;
    cleanScreen = normalized;
    ensureHooks(currentTui);
    if (changed) {
      try {
        currentTui?.requestRender?.(true);
      } catch {
        bumpCacheAndRender(currentTui);
      }
    }
  };

  const clearSessionViewport = ({ isTTY, write, clearChat = false } = {}) => {
    ensureHooks(currentTui);
    if (clearChat && hookedChatLeaf) {
      try {
        if (typeof hookedChatLeaf.clear === "function") hookedChatLeaf.clear();
        else if (Array.isArray(hookedChatLeaf.children)) hookedChatLeaf.children.length = 0;
      } catch {
        // Ignore container clear errors.
      }
    }
    const cleared = clearTerminalScreen({ isTTY, write, onExit: false });
    try {
      currentTui?.requestRender?.(true);
    } catch {
      // Best-effort full repaint.
    }
    return cleared;
  };

  const attach = (tui, anchor = null) => {
    if (anchor) currentAnchor = anchor;
    ensureHooks(tui);
    queueMicrotask(() => {
      if (currentTui) {
        ensureHooks(currentTui);
        if (suppressed) bumpCacheAndRender(currentTui);
      }
    });
    if (suppressed) {
      bumpCacheAndRender(tui);
    }
  };

  const renderBottomBar = () => {
    ensureHooks(currentTui);
    return [];
  };

  const dispose = () => {
    suppressed = false;
    editorSuppressed = false;
    if (hookedBelow && hookedBelow[WRAPPED_BELOW_SYM]) {
      const { ownRender, ownMouse } = hookedBelow[WRAPPED_BELOW_SYM];
      if (ownRender) hookedBelow.render = ownRender;
      else delete hookedBelow.render;
      if (ownMouse) hookedBelow.handleMouse = ownMouse;
      else delete hookedBelow.handleMouse;
      delete hookedBelow[WRAPPED_BELOW_SYM];
      hookedBelow = null;
    }
    if (hookedAbove && hookedAbove[WRAPPED_ABOVE_SYM]) {
      const { ownRender } = hookedAbove[WRAPPED_ABOVE_SYM];
      if (ownRender) hookedAbove.render = ownRender;
      else delete hookedAbove.render;
      delete hookedAbove[WRAPPED_ABOVE_SYM];
      hookedAbove = null;
    }
    if (hookedStatus && hookedStatus[WRAPPED_STATUS_SYM]) {
      const { ownRender } = hookedStatus[WRAPPED_STATUS_SYM];
      if (ownRender) hookedStatus.render = ownRender;
      else delete hookedStatus.render;
      delete hookedStatus[WRAPPED_STATUS_SYM];
      hookedStatus = null;
    }
    for (const chat of hookedChats) {
      if (!chat || !chat[WRAPPED_CHAT_SYM]) continue;
      const { ownRender } = chat[WRAPPED_CHAT_SYM];
      if (ownRender) chat.render = ownRender;
      else delete chat.render;
      delete chat[WRAPPED_CHAT_SYM];
    }
    hookedChats = [];
    if (hookedHeader && hookedHeader[WRAPPED_HEADER_SYM]) {
      const { ownRender } = hookedHeader[WRAPPED_HEADER_SYM];
      if (ownRender) hookedHeader.render = ownRender;
      else delete hookedHeader.render;
      delete hookedHeader[WRAPPED_HEADER_SYM];
      hookedHeader = null;
    }
    if (hookedResources && hookedResources[WRAPPED_RESOURCES_SYM]) {
      const { ownRender } = hookedResources[WRAPPED_RESOURCES_SYM];
      if (ownRender) hookedResources.render = ownRender;
      else delete hookedResources.render;
      delete hookedResources[WRAPPED_RESOURCES_SYM];
      hookedResources = null;
    }
    hookedChatLeaf = null;
    if (hookedFooter && hookedFooter[WRAPPED_FOOTER_SYM]) {
      const { ownRender } = hookedFooter[WRAPPED_FOOTER_SYM];
      if (ownRender) hookedFooter.render = ownRender;
      else delete hookedFooter.render;
      delete hookedFooter[WRAPPED_FOOTER_SYM];
      hookedFooter = null;
    }
    if (hookedPlainEditor) {
      restorePlainEditor(hookedPlainEditor);
    }
    if (hookedEditor) {
      if (hookedEditor.render?.[WRAPPED_EDITOR_SYM]) {
        const saved = hookedEditor.render[WRAPPED_EDITOR_SYM];
        if (saved.ownRender) hookedEditor.render = saved.ownRender;
        else delete hookedEditor.render;
      }
      if (hookedEditor.handleMouse?.[WRAPPED_EDITOR_SYM]) {
        const saved = hookedEditor.handleMouse[WRAPPED_EDITOR_SYM];
        if (saved.ownMouse) hookedEditor.handleMouse = saved.ownMouse;
        else delete hookedEditor.handleMouse;
      }
      hookedEditor = null;
    }
    if (hookedDockEntry && origDockMinSize !== null) {
      hookedDockEntry.minSize = origDockMinSize;
      hookedDockEntry = null;
      origDockMinSize = null;
    }
    if (hookedEditorEntry && origEditorMinSize !== null) {
      hookedEditorEntry.minSize = origEditorMinSize;
      hookedEditorEntry = null;
      origEditorMinSize = null;
    }
    if (currentTui && "currentLayout" in currentTui) {
      currentTui.currentLayout = undefined;
    }
    const state = getState(currentTui);
    if (state) {
      if (state.parts[WRAPPED_PARTS_SET_SYM]) {
        state.parts.set = state.parts[WRAPPED_PARTS_SET_SYM];
        delete state.parts[WRAPPED_PARTS_SET_SYM];
      }
      if (state.compactWork && Object.prototype.hasOwnProperty.call(state.compactWork, WRAPPED_COMPACT_SYM)) {
        state.compactWork = state.compactWork[WRAPPED_COMPACT_SYM];
      }
      if (state.statusBarShowsMode && Object.prototype.hasOwnProperty.call(state.statusBarShowsMode, WRAPPED_STATUS_MODE_SYM)) {
        state.statusBarShowsMode = state.statusBarShowsMode[WRAPPED_STATUS_MODE_SYM];
      }
    }
    for (const part of wrappedParts) {
      const saved = part[WRAPPED_PART_SYM];
      if (!saved) continue;
      part.render = saved.origRender;
      if (saved.origDigest) part.digest = saved.origDigest;
      delete part[WRAPPED_PART_SYM];
    }
    wrappedParts.clear();
    autoScroll.reset();
    bumpCacheAndRender(currentTui);
    currentTui = null;
  };

  const readExtensionStatuses = () => {
    try {
      const parts = getState(currentTui)?.parts;
      if (!parts) return [];
      for (const key of ["header", "statusbar", "footer"]) {
        const part = parts.get(key);
        if (!part) continue;
        const digestFn = part[WRAPPED_PART_SYM]?.origDigest ?? part.digest;
        if (typeof digestFn !== "function") continue;
        const parsed = extractExtensionStatusesFromFooterDigest(digestFn.call(part));
        if (parsed.length > 0) return parsed;
      }
      return [];
    } catch {
      return [];
    }
  };

  const scrollToBottom = () => autoScroll.scrollToBottomNow(currentTui);

  const tickAutoScroll = (now = Date.now()) => autoScroll.tick(currentTui, now);

  const submitEditorCommand = (text) => {
    ensureHooks(currentTui);
    const res = submitTextViaPiEditor(hookedEditor, text);
    if (res.ok) {
      autoScroll.scrollToBottomNow(currentTui);
      try {
        currentTui?.requestRender?.();
      } catch {
        // Best-effort render.
      }
    }
    return res;
  };

  return {
    attach,
    setSuppressed,
    isSuppressed: () => suppressed,
    setCleanScreen,
    isCleanScreenEnabled: () => cleanScreen,
    clearSessionViewport,
    scrollToBottom,
    tickAutoScroll,
    renderBottomBar,
    readExtensionStatuses,
    submitEditorCommand,
    dispose,
  };
}

export function buildTranscriptionCompletionMessage(result) {
  if (!result || !result.ok) {
    return [
      `La transcripción en segundo plano de **${result?.label || "media"}** (\`${result?.sourcePath || ""}\`) falló:`,
      `> ${result?.error || "Error desconocido"}`,
    ].join("\n");
  }
  const text = typeof result.text === "string" && result.text.trim()
    ? result.text.trim()
    : "(Sin voz detectada en el archivo.)";
  const maxInline = 12_000;
  const body = text.length > maxInline
    ? `${text.slice(0, maxInline)}\n\n… *(truncado en mensaje; transcripción completa guardada en \`${result.outputPath}\`)*`
    : text;
  return [
    `Transcripción completada para **${result.label}** (\`${path.basename(result.sourcePath || "archivo")}\`):`,
    `- **Archivo transcrito:** \`${result.outputPath}\``,
    `- **Motor:** \`faster-whisper\` (${result.model || "large-v3"}, ${result.device || "auto"}) · idioma \`${result.language || "es"}\` · duración ${Math.round(result.durationSec || 0)}s · cómputo ${Number(result.elapsedSec || 0).toFixed(1)}s`,
    "",
    body,
  ].join("\n");
}

/**
 * Creates the native non-blocking transcription tools (`thiscloud_transcribe_media` &
 * `thiscloud_transcribe_status`) registered by `thiscloud-herdr-tui-sync.js`.
 */
export function createTranscriptionTools({
  getAgentDir,
  getSessionId,
  sendMessage,
  startJob = startBackgroundTranscriptionJob,
  readStatus = readTranscribeJobStatus,
  listJobs = listSessionTranscribeJobs,
}) {
  const transcribeMediaTool = {
    name: "thiscloud_transcribe_media",
    label: "Transcribir audio o video (GPU/local)",
    exposure: "direct",
    defaultActive: true,
    description:
      "Starts a non-blocking local audio or video transcription job using Thiscloud Mod Herdr's native faster-whisper (large-v3 GPU/CUDA with automatic CPU fallback) engine. Returns immediately with jobId, statusPath, and outputPath so the orchestrator can keep conversing freely while Herdr displays a live ETA indicator. When finished, the completed transcript is delivered back to the session automatically.",
    promptSnippet:
      "Transcribe attached audio or video files locally in the background (non-blocking, with live ETA in Herdr)",
    promptGuidelines: [
      "When the user asks to transcribe an attached [Audio N] or [Video N] (or any local audio/video file), call `thiscloud_transcribe_media` immediately.",
      "`thiscloud_transcribe_media` runs asynchronously in the background so you can reply immediately and keep chatting with the user without blocking; you will receive the finished transcript automatically via a follow-up message.",
      "Use `thiscloud_transcribe_status` only if the user asks for current progress or to re-read an already completed transcript.",
    ],
    parameters: {
      type: "object",
      properties: {
        filePath: {
          type: "string",
          description: "Absolute path to the audio or video file to transcribe.",
        },
        label: {
          type: "string",
          description: "Human label shown in Herdr ETA bar (e.g., 'Audio 1', 'Video 1').",
        },
        language: {
          type: "string",
          description: "BCP-47 language code (default 'es') or 'auto' for auto-detection.",
        },
        model: {
          type: "string",
          description: "Whisper model name (default 'large-v3').",
        },
        outputPath: {
          type: "string",
          description: "Optional custom output Markdown path for the transcript.",
        },
      },
      required: ["filePath"],
      additionalProperties: false,
    },
    async execute(_toolCallId, params) {
      const filePath = typeof params?.filePath === "string" ? params.filePath.trim() : "";
      if (!filePath) {
        return {
          content: [{ type: "text", text: "Error: `filePath` es requerido para transcribir." }],
          details: { ok: false, error: "missing_file_path" },
        };
      }
      const agentDir = getAgentDir();
      const sessionId = getSessionId() || "global";
      const started = startJob(
        {
          agentDir,
          sessionId,
          inputPath: filePath,
          outputPath: typeof params?.outputPath === "string" && params.outputPath.trim()
            ? params.outputPath.trim()
            : null,
          label: typeof params?.label === "string" && params.label.trim() ? params.label.trim() : null,
          language: typeof params?.language === "string" && params.language.trim() ? params.language.trim() : "es",
          model: typeof params?.model === "string" && params.model.trim() ? params.model.trim() : "large-v3",
        },
        {
          onComplete: (result) => {
            if (typeof sendMessage === "function") {
              try {
                sendMessage(
                  {
                    customType: "thiscloud-transcription-result",
                    content: buildTranscriptionCompletionMessage(result),
                    display: true,
                    details: result,
                  },
                  { triggerTurn: true, deliverAs: "followUp" },
                );
              } catch {
                // Ignore if session already closed.
              }
            }
          },
        },
      );

      if (!started?.ok) {
        return {
          content: [{ type: "text", text: `Error al iniciar la transcripción: ${started?.error || "desconocido"}` }],
          details: started || { ok: false },
        };
      }

      return {
        content: [
          {
            type: "text",
            text: [
              `Transcripción iniciada en segundo plano para **${started.label}** (job \`${started.jobId}\`).`,
              `- Estado y ETA en vivo: \`${started.statusPath}\``,
              `- Transcripción final: \`${started.outputPath}\``,
              "Podés responderle al usuario inmediatamente y seguir conversando; cuando termine llegará el resultado automáticamente.",
            ].join("\n"),
          },
        ],
        details: started,
      };
    },
  };

  const transcribeStatusTool = {
    name: "thiscloud_transcribe_status",
    label: "Estado de transcripciones",
    exposure: "direct",
    defaultActive: true,
    description:
      "Checks live progress, ETA, or final output path of active or recent background transcription jobs for this session.",
    promptSnippet: "Check progress/ETA or output of background audio/video transcription jobs",
    parameters: {
      type: "object",
      properties: {
        jobId: {
          type: "string",
          description: "Optional specific jobId to inspect; omit to list all session transcription jobs.",
        },
      },
      additionalProperties: false,
    },
    async execute(_toolCallId, params) {
      const agentDir = getAgentDir();
      const sessionId = getSessionId() || "global";
      const jobs = listJobs(agentDir, sessionId);
      const targetId = typeof params?.jobId === "string" && params.jobId.trim() ? params.jobId.trim() : null;
      const filtered = targetId ? jobs.filter((j) => j.jobId === targetId) : jobs;
      if (!filtered.length) {
        return {
          content: [{ type: "text", text: "No hay trabajos de transcripción registrados en esta sesión." }],
          details: { jobs: [] },
        };
      }
      const lines = filtered.map((j) => {
        const refreshed = j.statusPath ? readStatus(j.statusPath) || j : j;
        const eta = Number.isFinite(Number(refreshed.etaSec)) ? `, ETA ~${Math.round(Number(refreshed.etaSec))}s` : "";
        return `- [${refreshed.jobId}] ${refreshed.label}: ${refreshed.status} (${refreshed.percent ?? 0}%${eta}) -> ${refreshed.outputPath}`;
      });
      return {
        content: [{ type: "text", text: lines.join("\n") }],
        details: { jobs: filtered },
      };
    },
  };

  return [transcribeMediaTool, transcribeStatusTool];
}

export function removeEmptyDirSafe(dirPath) {
  if (!dirPath) return false;
  try {
    const entries = fs.readdirSync(dirPath);
    if (entries.length === 0) {
      fs.rmdirSync(dirPath);
      return true;
    }
  } catch {
    // Ignore missing or busy directories.
  }
  return false;
}

function isProcessAliveSafe(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === "EPERM");
  }
}

function collectLiveSessionSlugs(desktopDir) {
  const live = new Set();
  const sessionsDir = path.join(desktopDir, "sessions");
  let names;
  try {
    names = fs.readdirSync(sessionsDir);
  } catch {
    return live;
  }
  for (const name of names) {
    if (!name.endsWith(".json") || name.startsWith(".")) continue;
    const filePath = path.join(sessionsDir, name);
    try {
      const st = fs.lstatSync(filePath);
      if (st.isSymbolicLink() || !st.isFile() || st.size > 1048576) continue;
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      const pid = parsed?.identity?.pid;
      if (!isProcessAliveSafe(pid)) continue;
      const baseSlug = name.slice(0, -5);
      if (baseSlug) live.add(baseSlug);
      const sid = typeof parsed?.identity?.sessionId === "string" ? parsed.identity.sessionId.trim() : "";
      if (sid) {
        const slug = sessionSlugForInbox(sid);
        if (slug) live.add(slug);
      }
    } catch {
      // Ignore unreadable/corrupt snapshot files.
    }
  }
  return live;
}

const STALE_ORPHAN_DIR_MAX_AGE_MS = 10 * 60 * 1000;
const PER_SESSION_IPC_SUBDIRS = [
  "thiscloud-inbox",
  "thiscloud-outbox",
  "thiscloud-jobs-inbox",
  "thiscloud-jobs-outbox",
  "thiscloud-mcp-inbox",
  "thiscloud-mcp-outbox",
];

function isStaleNonEmptyDir(dirPath, cutoffMs) {
  try {
    const dirStat = fs.lstatSync(dirPath);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return false;
    if (dirStat.mtimeMs > cutoffMs) return false;
    const entries = fs.readdirSync(dirPath);
    for (const child of entries) {
      try {
        const cst = fs.lstatSync(path.join(dirPath, child));
        if (cst.mtimeMs > cutoffMs) return false;
      } catch {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Removes orphaned per-session directories under `desktop/thiscloud-{inbox,outbox}`,
 * `thiscloud-jobs-{inbox,outbox}`, `thiscloud-mcp-{inbox,outbox}`, and dead-PID snapshots
 * in `desktop/thiscloud-jobs/` (skipping `activeSlug` and any sibling live session in
 * `desktop/sessions/`) so closed sessions leave zero clutter without breaking concurrent sessions.
 */
export function sweepStaleComposerDirs(desktopDir, activeSlug = null, { maxAgeMs = STALE_ORPHAN_DIR_MAX_AGE_MS } = {}) {
  if (!desktopDir) return 0;
  const liveSlugs = collectLiveSessionSlugs(desktopDir);
  const nowMs = Date.now();
  const cutoffMs = nowMs - Math.max(0, Number(maxAgeMs) || STALE_ORPHAN_DIR_MAX_AGE_MS);
  let removed = 0;
  for (const sub of PER_SESSION_IPC_SUBDIRS) {
    const root = path.join(desktopDir, sub);
    let entries;
    try {
      entries = fs.readdirSync(root);
    } catch {
      continue;
    }
    for (const name of entries) {
      if ((activeSlug && name === activeSlug) || liveSlugs.has(name)) continue;
      const targetDir = path.join(root, name);
      if (removeEmptyDirSafe(targetDir)) {
        removed += 1;
        continue;
      }
      if (isStaleNonEmptyDir(targetDir, cutoffMs)) {
        try {
          fs.rmSync(targetDir, { recursive: true, force: true });
          removed += 1;
        } catch {
          // Ignore busy directories.
        }
      }
    }
  }
  // Sweep dead-PID snapshots under `desktop/thiscloud-jobs/*.json`.
  const jobsStateRoot = path.join(desktopDir, "thiscloud-jobs");
  try {
    for (const name of fs.readdirSync(jobsStateRoot)) {
      if (!name.endsWith(".json") || name.startsWith(".")) continue;
      const slug = name.slice(0, -5);
      if ((activeSlug && slug === activeSlug) || liveSlugs.has(slug)) continue;
      const filePath = path.join(jobsStateRoot, name);
      try {
        const st = fs.lstatSync(filePath);
        if (st.isSymbolicLink() || !st.isFile() || st.size > 1048576) continue;
        let dead = false;
        try {
          const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
          const pid = Number(parsed?.pid);
          if (Number.isInteger(pid) && pid > 0) {
            dead = !isProcessAliveSafe(pid);
          } else {
            dead = st.mtimeMs <= cutoffMs;
          }
        } catch {
          dead = st.mtimeMs <= cutoffMs;
        }
        if (dead) {
          fs.rmSync(filePath, { force: true });
          removed += 1;
        }
      } catch {
        // Ignore transient cleanup errors.
      }
    }
  } catch {
    // No thiscloud-jobs dir yet.
  }
  // Sweep stale provider login dirs and immediately unlink any stray response.json secret files.
  const providersRoot = path.join(desktopDir, "thiscloud-providers");
  try {
    const nowMs = Date.now();
    for (const name of fs.readdirSync(providersRoot)) {
      const runDir = path.join(providersRoot, name);
      try {
        const st = fs.statSync(runDir);
        if (!st.isDirectory()) continue;
        const statePath = path.join(runDir, "state.json");
        let stale = nowMs - st.mtimeMs > 15 * 60 * 1000;
        if (!stale && fs.existsSync(statePath)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
            if (parsed?.finished) stale = true;
          } catch {
            stale = true;
          }
        }
        if (stale) {
          const resp = path.join(runDir, "response.json");
          if (fs.existsSync(resp)) {
            try { fs.unlinkSync(resp); } catch { /* ignore */ }
          }
          fs.rmSync(runDir, { recursive: true, force: true });
          removed += 1;
        }
      } catch {
        // Ignore transient cleanup errors.
      }
    }
  } catch {
    // No providers dir yet.
  }
  return removed;
}

export default function thiscloudHerdrTuiSync(pi) {
  const agentDir = resolveAgentDir();
  let activeSessionId = null;
  let activeSessionCtx = null;

  // Register native non-blocking audio/video transcription tools unconditionally
  // so anyone installing Thiscloud Mod Herdr gets native local transcription out of the box.
  if (typeof pi?.registerTool === "function") {
    const tools = createTranscriptionTools({
      getAgentDir: () => agentDir,
      getSessionId: () => activeSessionId,
      sendMessage: typeof pi.sendMessage === "function" ? (msg, opts) => pi.sendMessage(msg, opts) : null,
    });
    for (const tool of tools) {
      pi.registerTool(tool);
    }
  }

  if (!isRunningInsideHerdr(process.env)) {
    pi.on?.("session_start", (_event, ctx) => {
      try {
        activeSessionId = ctx?.sessionManager?.getSessionId?.() ?? null;
      } catch {
        activeSessionId = null;
      }
    });
    return;
  }

  const desktopDir = path.join(agentDir, "desktop");
  const statePath = path.join(desktopDir, "herdr-panel-state.json");
  const controller = createHerdrSidebarController();
  const exitScreenClear = createExitScreenClearController({
    isEnabled: () => controller.isCleanScreenEnabled(),
  });

  let watcher = null;
  let pollTimer = null;
  let inboxWatcher = null;
  let inboxPollTimer = null;
  let startupClearTimer = null;
  let newSessionClearTimer = null;
  let sessionActivitySeen = false;
  let activeInboxDir = null;
  let activeOutboxDir = null;
  let lastMtimeMs = -1;
  let lastStatusesSig = "";
  let widgetGeneration = 0;
  const inFlightInbox = new Set();

  const syncExtensionStatuses = (force = false) => {
    if (!activeSessionId) return;
    const entries = controller.readExtensionStatuses?.() ?? [];
    const sig = JSON.stringify(entries);
    if (!force && sig === lastStatusesSig) return;
    lastStatusesSig = sig;
    writeSessionStatusesSnapshot(desktopDir, activeSessionId, entries);
  };

  const applyLivePermissionMode = async (mode, persist = true) => {
    const adapter = await discoverGentleYoloAdapter(pi, activeSessionCtx);
    if (!adapter) {
      return { ok: false, code: "adapter_unavailable", error: "Gentle Shell permission adapter no disponible" };
    }
    try {
      const applied = await adapter.setMode(mode);
      if (!applied) {
        return { ok: false, code: "denied", error: "No se pudo aplicar el modo en esta sesión" };
      }
      let persisted = false;
      if (persist && typeof adapter.saveDefault === "function") {
        try {
          persisted = Boolean(await adapter.saveDefault(mode));
        } catch {
          persisted = false;
        }
      }
      const snap = typeof adapter.readSnapshot === "function" ? await adapter.readSnapshot().catch(() => null) : null;
      return {
        ok: true,
        mode: snap?.mode ?? mode,
        defaultMode: snap?.defaultMode ?? (persisted ? mode : undefined),
        persisted,
      };
    } finally {
      try { adapter.dispose?.(); } catch { /* ignore */ }
    }
  };

  const applyLiveThinkingLevel = async (level) => {
    if (typeof pi?.setThinkingLevel !== "function") {
      return { ok: false, code: "unsupported", error: "pi.setThinkingLevel no disponible" };
    }
    pi.setThinkingLevel(level);
    const effective = typeof pi.getThinkingLevel === "function" ? pi.getThinkingLevel() : level;
    try {
      activeSessionCtx?.ui?.requestRender?.();
    } catch {
      // Best-effort UI refresh.
    }
    return {
      ok: true,
      requested: level,
      level: typeof effective === "string" && effective ? effective : level,
    };
  };

  const applyLiveModel = async (provider, modelId) => {
    if (typeof pi?.setModel !== "function") {
      return { ok: false, code: "unsupported", error: "pi.setModel no disponible" };
    }
    const registry = activeSessionCtx?.modelRegistry;
    let model = typeof registry?.find === "function" ? registry.find(provider, modelId) : null;
    if (!model && typeof registry?.getAvailable === "function") {
      try {
        const available = registry.getAvailable();
        if (Array.isArray(available)) {
          model = available.find((m) => m && m.provider === provider && m.id === modelId) ?? null;
        }
      } catch {
        model = null;
      }
    }
    if (!model) {
      return { ok: false, code: "model_not_found", error: `Modelo no disponible: ${provider}/${modelId}` };
    }
    const switched = await pi.setModel(model);
    if (!switched) {
      return { ok: false, code: "no_auth", error: `Sin credenciales válidas para ${provider}/${modelId}` };
    }
    if (activeSessionId) {
      writeSessionModelsCatalog(desktopDir, activeSessionId, activeSessionCtx);
    }
    try {
      activeSessionCtx?.ui?.requestRender?.();
    } catch {
      // Best-effort UI refresh.
    }
    return {
      ok: true,
      provider: model.provider,
      modelId: model.id,
      name: model.name || model.id,
    };
  };

  const applyClearSessionProfile = async () => {
    const service = await discoverGentleProfilesService(pi, activeSessionCtx);
    if (!service || typeof service.clear !== "function") {
      return { ok: false, code: "profiles_unavailable", error: "Servicio de perfiles no disponible en esta sesión" };
    }
    try {
      const res = await service.clear();
      const status = res?.status ?? "not_cleared";
      if (status !== "cleared" && status !== "unchanged") {
        return { ok: false, code: status, error: `No se pudo limpiar el perfil (${status})` };
      }
      if (activeSessionId) {
        writeSessionModelsCatalog(desktopDir, activeSessionId, activeSessionCtx);
      }
      return { ok: true, status };
    } finally {
      try { service.dispose(); } catch { /* ignore */ }
    }
  };

  const applyReloadCredentials = async () => {
    const registry = activeSessionCtx?.modelRegistry;
    if (typeof registry?.refresh === "function") {
      try {
        await registry.refresh({ allowNetwork: false });
      } catch {
        // Still rewrite catalog from current registry state.
      }
    }
    if (activeSessionId) {
      writeSessionModelsCatalog(desktopDir, activeSessionId, activeSessionCtx);
    }
    try {
      activeSessionCtx?.ui?.requestRender?.();
    } catch {
      // Best-effort UI refresh.
    }
    const availableCount = (() => {
      try {
        const list = registry?.getAvailable?.();
        return Array.isArray(list) ? list.length : 0;
      } catch {
        return 0;
      }
    })();
    return { ok: true, availableCount };
  };

  let permissionActionQueue = Promise.resolve();

  const drainComposerInbox = () => {
    if (!activeInboxDir) return;
    let entries;
    try {
      entries = fs.readdirSync(activeInboxDir);
    } catch (err) {
      if (err?.code === "ENOENT") {
        try {
          fs.mkdirSync(activeInboxDir, { recursive: true, mode: 0o700 });
          if (inboxWatcher) {
            try { inboxWatcher.close(); } catch { /* ignore */ }
            inboxWatcher = null;
          }
          inboxWatcher = fs.watch(activeInboxDir, () => drainComposerInbox());
          inboxWatcher.unref?.();
        } catch {
          inboxWatcher = null;
        }
      }
      return;
    }
    const jsonFiles = entries.filter((name) => name.endsWith(".json")).sort();
    for (const file of jsonFiles) {
      const fullPath = path.join(activeInboxDir, file);
      if (inFlightInbox.has(fullPath)) continue;
      let parsedPayload = null;
      let schema = null;
      try {
        parsedPayload = JSON.parse(fs.readFileSync(fullPath, "utf8"));
        schema = parsedPayload?.schema ?? null;
      } catch {
        // Let processor clean up invalid JSON.
      }
      if (schema === THISCLOUD_SET_PERMISSION_SCHEMA) {
        inFlightInbox.add(fullPath);
        const outboxDirSnapshot = activeOutboxDir;
        const sessionIdSnapshot = activeSessionId;
        permissionActionQueue = permissionActionQueue
          .then(() =>
            processPermissionModeActionFile(
              fullPath,
              outboxDirSnapshot,
              sessionIdSnapshot,
              applyLivePermissionMode,
              parsedPayload,
            ),
          )
          .catch(() => null)
          .finally(() => {
            inFlightInbox.delete(fullPath);
          });
        continue;
      }
      if (schema === THISCLOUD_SET_THINKING_SCHEMA) {
        inFlightInbox.add(fullPath);
        const outboxDirSnapshot = activeOutboxDir;
        const sessionIdSnapshot = activeSessionId;
        permissionActionQueue = permissionActionQueue
          .then(() =>
            processThinkingLevelActionFile(
              fullPath,
              outboxDirSnapshot,
              sessionIdSnapshot,
              applyLiveThinkingLevel,
              parsedPayload,
            ),
          )
          .catch(() => null)
          .finally(() => {
            inFlightInbox.delete(fullPath);
          });
        continue;
      }
      if (schema === THISCLOUD_SET_MODEL_SCHEMA) {
        inFlightInbox.add(fullPath);
        const outboxDirSnapshot = activeOutboxDir;
        const sessionIdSnapshot = activeSessionId;
        permissionActionQueue = permissionActionQueue
          .then(() =>
            processSetModelActionFile(
              fullPath,
              outboxDirSnapshot,
              sessionIdSnapshot,
              applyLiveModel,
              parsedPayload,
            ),
          )
          .catch(() => null)
          .finally(() => {
            inFlightInbox.delete(fullPath);
          });
        continue;
      }
      if (schema === THISCLOUD_CLEAR_PROFILE_SCHEMA) {
        inFlightInbox.add(fullPath);
        const outboxDirSnapshot = activeOutboxDir;
        const sessionIdSnapshot = activeSessionId;
        permissionActionQueue = permissionActionQueue
          .then(() =>
            processClearProfileActionFile(
              fullPath,
              outboxDirSnapshot,
              sessionIdSnapshot,
              applyClearSessionProfile,
              parsedPayload,
            ),
          )
          .catch(() => null)
          .finally(() => {
            inFlightInbox.delete(fullPath);
          });
        continue;
      }
      if (schema === THISCLOUD_RELOAD_CREDENTIALS_SCHEMA) {
        inFlightInbox.add(fullPath);
        const outboxDirSnapshot = activeOutboxDir;
        const sessionIdSnapshot = activeSessionId;
        permissionActionQueue = permissionActionQueue
          .then(() =>
            processReloadCredentialsActionFile(
              fullPath,
              outboxDirSnapshot,
              sessionIdSnapshot,
              applyReloadCredentials,
              parsedPayload,
            ),
          )
          .catch(() => null)
          .finally(() => {
            inFlightInbox.delete(fullPath);
          });
        continue;
      }
      if (schema === THISCLOUD_SUBMIT_COMMAND_SCHEMA) {
        inFlightInbox.add(fullPath);
        const outboxDirSnapshot = activeOutboxDir;
        const sessionIdSnapshot = activeSessionId;
        permissionActionQueue = permissionActionQueue
          .then(() =>
            processSubmitCommandActionFile(
              fullPath,
              outboxDirSnapshot,
              sessionIdSnapshot,
              (cmdText) => controller.submitEditorCommand(cmdText),
              parsedPayload,
            ),
          )
          .catch(() => null)
          .finally(() => {
            inFlightInbox.delete(fullPath);
          });
        continue;
      }
      if (typeof pi?.sendUserMessage !== "function") continue;
      const submitRes = processComposerSubmitFile(
        fullPath,
        activeOutboxDir,
        activeSessionId,
        (content, opts) => pi.sendUserMessage(content, opts),
        parsedPayload,
      );
      if (submitRes?.ok) {
        controller.scrollToBottom();
      }
    }
  };

  const stopComposerInbox = () => {
    if (inboxWatcher) {
      try { inboxWatcher.close(); } catch { /* ignore */ }
      inboxWatcher = null;
    }
    if (inboxPollTimer) {
      clearInterval(inboxPollTimer);
      inboxPollTimer = null;
    }
    if (activeSessionId) {
      removeSessionModelsCatalog(desktopDir, activeSessionId);
      removeSessionStatusesSnapshot(desktopDir, activeSessionId);
      removeSessionCommandsCatalog(desktopDir, activeSessionId);
      removeSessionPromptHistory(desktopDir, activeSessionId);
      removeVanillaDesktopFeedSnapshot(desktopDir, activeSessionId);
    }
    lastStatusesSig = "";
    removeEmptyDirSafe(activeInboxDir);
    removeEmptyDirSafe(activeOutboxDir);
    activeSessionId = null;
    activeInboxDir = null;
    activeOutboxDir = null;
  };

  const startComposerInbox = (sessionId) => {
    stopComposerInbox();
    const slug = sessionSlugForInbox(sessionId);
    if (!slug) return;
    sweepStaleComposerDirs(desktopDir, slug);
    activeSessionId = sessionId;
    activeInboxDir = path.join(desktopDir, "thiscloud-inbox", slug);
    activeOutboxDir = path.join(desktopDir, "thiscloud-outbox", slug);
    try {
      fs.mkdirSync(activeInboxDir, { recursive: true, mode: 0o700 });
      fs.mkdirSync(activeOutboxDir, { recursive: true, mode: 0o700 });
    } catch {
      return;
    }
    drainComposerInbox();
    try {
      inboxWatcher = fs.watch(activeInboxDir, () => drainComposerInbox());
      inboxWatcher.unref?.();
    } catch {
      inboxWatcher = null;
    }
    inboxPollTimer = setInterval(
      () => drainComposerInbox(),
      resolveWatchedFallbackPollMs(Boolean(inboxWatcher), 250, TUI_INBOX_WATCHED_FALLBACK_POLL_MS),
    );
    inboxPollTimer.unref?.();
  };

  const refreshFromDisk = (force = false) => {
    syncExtensionStatuses(false);
    try {
      const stat = fs.statSync(statePath);
      if (!force && stat.mtimeMs === lastMtimeMs) return;
      lastMtimeMs = stat.mtimeMs;
      const parsed = parseHerdrPanelState(fs.readFileSync(statePath, "utf8"));
      // Ignore momentary torn/empty reads during concurrent writeTextFile updates
      // and never let a foreign /tmp sandbox snapshot overwrite a live session's state.
      if (!parsed || isForeignSandboxPanelState(parsed)) return;
      controller.setSuppressed(
        isHerdrGentleShellPanelActive(parsed),
        isHerdrComposerActive(parsed),
      );
      controller.setCleanScreen(isCleanSessionScreenEnabled(parsed));
    } catch (err) {
      if (err?.code === "ENOENT" && (lastMtimeMs !== 0 || force)) {
        lastMtimeMs = 0;
        controller.setSuppressed(false, false);
        controller.setCleanScreen(true);
      }
    }
  };

  const startWatching = () => {
    refreshFromDisk(true);
    if (!watcher) {
      try {
        if (fs.existsSync(desktopDir)) {
          watcher = fs.watch(desktopDir, (_ev, filename) => {
            if (!filename || String(filename) === "herdr-panel-state.json") {
              refreshFromDisk(true);
            }
          });
          watcher.unref?.();
        }
      } catch {
        watcher = null;
      }
    }
    if (!pollTimer) {
      const diskPollIntervalMs = resolveWatchedFallbackPollMs(Boolean(watcher), 500, TUI_PANEL_STATE_WATCHED_POLL_MS);
      pollTimer = setInterval(() => {
        refreshFromDisk(false);
        controller.tickAutoScroll();
      }, diskPollIntervalMs);
      pollTimer.unref?.();
    }
  };

  const stopWatching = () => {
    if (watcher) {
      try {
        watcher.close();
      } catch {
        // Ignore close errors.
      }
      watcher = null;
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const syncVanillaDesktopFeed = (working = false, streaming = false) => {
    if (!activeSessionId || !activeSessionCtx) return;
    if (isGentleDesktopFeedOwnerActive(desktopDir, activeSessionId)) return;
    const snap = buildVanillaDesktopFeedSnapshot(activeSessionCtx, pi, {
      agentDir,
      working,
      streaming,
    });
    if (snap) {
      writeVanillaDesktopFeedSnapshot(desktopDir, activeSessionId, snap);
    }
  };

  const hasConversationMessages = (ctx) => {
    try {
      const entries = ctx?.sessionManager?.getBranch?.() ?? ctx?.sessionManager?.getEntries?.() ?? [];
      if (!Array.isArray(entries)) return false;
      return entries.some(
        (entry) => entry?.type === "message" && (entry.message?.role === "user" || entry.message?.role === "assistant"),
      );
    } catch {
      return false;
    }
  };

  const clearPendingScreenTimers = () => {
    if (startupClearTimer) {
      clearTimeout(startupClearTimer);
      startupClearTimer = null;
    }
    if (newSessionClearTimer) {
      clearTimeout(newSessionClearTimer);
      newSessionClearTimer = null;
    }
  };

  pi.on("session_start", (event, ctx) => {
    activeSessionCtx = ctx ?? null;
    exitScreenClear.disarm();
    clearPendingScreenTimers();
    sessionActivitySeen = false;
    const reason = typeof event?.reason === "string" ? event.reason : "startup";
    const isEmptySession = !hasConversationMessages(ctx);
    const sid = (() => {
      try { return ctx?.sessionManager?.getSessionId?.() ?? null; } catch { return null; }
    })();
    if (sid) {
      startComposerInbox(sid);
      writeSessionModelsCatalog(desktopDir, sid, ctx);
      writeSessionCommandsCatalog(desktopDir, sid, pi);
      writeSessionPromptHistory(desktopDir, sid, ctx);
      syncExtensionStatuses(true);
      const graceTimer = setTimeout(() => syncVanillaDesktopFeed(false, false), 250);
      graceTimer.unref?.();
      // CLI bridge extensions (e.g. pi-codex-bridge) may register provider models asynchronously
      // right after session_start; refresh the live models catalog in deferred passes.
      for (const delayMs of [600, 2500]) {
        const modelsRefreshTimer = setTimeout(() => {
          if (activeSessionId === sid && activeSessionCtx) {
            writeSessionModelsCatalog(desktopDir, sid, activeSessionCtx);
          }
        }, delayMs);
        modelsRefreshTimer.unref?.();
      }
    }
    if (!ctx?.hasUI || typeof ctx?.ui?.setWidget !== "function") return;
    const gen = ++widgetGeneration;
    ctx.ui.setWidget(
      WIDGET_KEY,
      (tui) => {
        const widget = {
          render() {
            return controller.renderBottomBar();
          },
          invalidate() {},
          dispose() {
            if (gen !== widgetGeneration) return;
            clearPendingScreenTimers();
            stopWatching();
            stopComposerInbox();
            controller.dispose();
          },
        };
        controller.attach(tui, widget);
        startWatching();
        refreshFromDisk(true);
        return widget;
      },
      { placement: "belowEditor" },
    );

    if (reason === "new") {
      newSessionClearTimer = setTimeout(() => {
        newSessionClearTimer = null;
        if (!controller.isCleanScreenEnabled()) return;
        controller.clearSessionViewport({ clearChat: !sessionActivitySeen });
      }, 40);
      newSessionClearTimer.unref?.();
    } else if (isEmptySession && (reason === "startup" || reason === "reload")) {
      startupClearTimer = setTimeout(() => {
        startupClearTimer = null;
        if (sessionActivitySeen || !controller.isCleanScreenEnabled()) return;
        controller.clearSessionViewport({ clearChat: true });
      }, 350);
      startupClearTimer.unref?.();
    }
  });

  pi.on("resources_discover", () => {
    if (activeSessionId) {
      writeSessionCommandsCatalog(desktopDir, activeSessionId, pi);
      if (activeSessionCtx) {
        writeSessionModelsCatalog(desktopDir, activeSessionId, activeSessionCtx);
      }
    }
  });

  pi.on("model_select", (_event, ctx) => {
    if (ctx) activeSessionCtx = ctx;
    if (activeSessionId) {
      writeSessionModelsCatalog(desktopDir, activeSessionId, activeSessionCtx);
      syncExtensionStatuses(false);
      syncVanillaDesktopFeed(false, false);
    }
  });

  pi.on?.("input", () => {
    sessionActivitySeen = true;
    clearPendingScreenTimers();
    controller.scrollToBottom();
  });

  pi.on?.("message_start", (event) => {
    if (event?.message?.role === "user") {
      controller.scrollToBottom();
    }
  });

  pi.on("turn_start", () => {
    sessionActivitySeen = true;
    clearPendingScreenTimers();
    if (activeSessionId && activeSessionCtx) {
      writeSessionPromptHistory(desktopDir, activeSessionId, activeSessionCtx);
    }
    syncExtensionStatuses(false);
    syncVanillaDesktopFeed(true, true);
  });

  pi.on("agent_end", () => {
    if (activeSessionId && activeSessionCtx) {
      writeSessionPromptHistory(desktopDir, activeSessionId, activeSessionCtx);
    }
    syncExtensionStatuses(false);
    syncVanillaDesktopFeed(false, false);
  });

  pi.on("session_shutdown", () => {
    clearPendingScreenTimers();
    exitScreenClear.arm();
    activeSessionCtx = null;
    stopWatching();
    stopComposerInbox();
    controller.dispose();
  });
}
