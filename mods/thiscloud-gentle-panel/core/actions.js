import { createHash, randomBytes } from "crypto";

export const DESKTOP_ACTION_SCHEMA = "gentle-shell.desktop-action/v1";
export const THISCLOUD_COMPOSER_SUBMIT_SCHEMA = "thiscloud.composer-submit/v1";
export const THISCLOUD_SET_PERMISSION_SCHEMA = "thiscloud.set-permission-mode/v1";
export const THISCLOUD_SET_THINKING_SCHEMA = "thiscloud.set-thinking-level/v1";
export const THISCLOUD_SET_MODEL_SCHEMA = "thiscloud.set-model/v1";
export const THISCLOUD_CLEAR_PROFILE_SCHEMA = "thiscloud.clear-profile/v1";
export const THISCLOUD_RELOAD_CREDENTIALS_SCHEMA = "thiscloud.reload-credentials/v1";
export const THISCLOUD_MODELS_CATALOG_SCHEMA = "thiscloud.models-catalog/v1";
export const THISCLOUD_COMMANDS_CATALOG_SCHEMA = "thiscloud.commands-catalog/v1";
export const THISCLOUD_SUBMIT_COMMAND_SCHEMA = "thiscloud.submit-command/v1";
export const THISCLOUD_MCP_ACTION_SCHEMA = "thiscloud.mcp-action/v1";
export const THISCLOUD_JOBS_ACTION_SCHEMA = "thiscloud.jobs-action/v1";
const ALLOWED_JOBS_ACTION_KINDS = new Set([
  "inspect_output",
  "pause_job",
  "resume_job",
  "cancel_job",
  "rerun_job",
]);
const ALLOWED_MCP_ACTION_KINDS = new Set([
  "set_server",
  "set_global_enabled",
  "reset_server",
  "reset_all",
  "set_auto_enable_codemode",
  "reconnect",
  "reauth",
  "login",
  "logout",
  "refresh",
]);
const SAFE_SLUG_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

const SAFE_ACTION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

export function desktopSessionSlug(sessionId) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return "";
  const trimmed = sessionId.trim();
  if (SAFE_SLUG_PATTERN.test(trimmed)) return trimmed;
  return createHash("sha256").update(trimmed).digest("hex");
}

export function generateActionId() {
  return `act_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
}

export function buildCancelSubagentAction(sessionId, agentId, createdAtIso = new Date().toISOString(), actionId = generateActionId()) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  if (typeof agentId !== "string" || !agentId.trim()) return null;
  if (typeof actionId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(actionId)) return null;

  return {
    schema: DESKTOP_ACTION_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    kind: "cancel_subagent",
    args: { id: agentId.trim() },
    createdAt: createdAtIso,
  };
}

export function buildInboxActionPath(agentDir, sessionId, actionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug || typeof actionId !== "string" || !actionId.trim()) return null;
  const cleanDir = agentDir.replace(/[\\/]+$/, "");
  return `${cleanDir}/desktop/inbox/${slug}/${actionId.trim()}.json`;
}

export function buildOutboxActionPath(agentDir, sessionId, actionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug || typeof actionId !== "string" || !actionId.trim()) return null;
  const cleanDir = agentDir.replace(/[\\/]+$/, "");
  return `${cleanDir}/desktop/outbox/${slug}/${actionId.trim()}.json`;
}

/**
 * Returns a Herdr QuickJS-compatible async sleep helper (`cx.timer.after`), falling back
 * to `globalThis.setTimeout` in Node.js test environments without ever throwing when
 * `setTimeout` is unavailable in the Herdr shell.
 */
export function createHerdrSleep(cx) {
  if (typeof cx?.timer?.after === "function") {
    return (ms) =>
      new Promise((resolve) => {
        cx.timer.after(Math.max(0, Number(ms) || 0), () => resolve());
      });
  }
  return (ms) =>
    new Promise((resolve) => {
      if (typeof globalThis.setTimeout === "function") {
        try {
          globalThis.setTimeout(resolve, Math.max(0, Number(ms) || 0));
          return;
        } catch {
          // Herdr QuickJS throws if setTimeout is called without cx.timer.after.
        }
      }
      resolve();
    });
}

export async function waitForActionResult(
  outboxPath,
  readTextFile,
  { timeoutMs = 650, intervalMs = 80, sleepFn, cx } = {},
) {
  if (!outboxPath || typeof readTextFile !== "function") {
    return { ok: false, error: null, timedOut: true };
  }
  const sleep = typeof sleepFn === "function" ? sleepFn : createHerdrSleep(cx);
  const deadline = Date.now() + Math.max(0, timeoutMs);
  while (Date.now() <= deadline) {
    try {
      const raw = await readTextFile(outboxPath);
      if (typeof raw === "string" && raw.trim()) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && typeof parsed.ok === "boolean") {
          return {
            ok: parsed.ok === true,
            error: parsed.error ?? null,
            result: parsed.result ?? null,
            timedOut: false,
          };
        }
      }
    } catch {
      // File may not exist yet or still be written.
    }
    if (Date.now() >= deadline) break;
    await sleep(intervalMs);
  }
  return { ok: false, error: null, timedOut: true };
}

/**
 * Dispatches `cancel_subagent` to the Gentle Shell session's existing private inbox.
 * Never creates inbox directories (per desktop-feed.md: absent inbox = session rejects actions).
 */
export async function dispatchCancelSubagent(snapshot, agentId, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildCancelSubagentAction(sessionId, agentId);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildInboxActionPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildOutboxActionPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export function buildRefreshUsageAction(
  sessionId,
  provider = null,
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  if (typeof actionId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(actionId)) return null;
  const cleanProvider = typeof provider === "string" && provider.trim()
    ? provider.trim().slice(0, 128)
    : null;
  return {
    schema: DESKTOP_ACTION_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    kind: "refresh_usage",
    args: cleanProvider ? { provider: cleanProvider } : {},
    createdAt: createdAtIso,
  };
}

/**
 * Dispatches `refresh_usage` to the Gentle Shell session's existing private inbox.
 */
export async function dispatchRefreshUsage(snapshot, provider, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildRefreshUsageAction(sessionId, provider);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildInboxActionPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildOutboxActionPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export function buildSendPromptAction(
  sessionId,
  text,
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  if (typeof text !== "string" || !text.trim() || text.length > 4000) return null;
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(text)) return null;
  if (typeof actionId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(actionId)) return null;

  return {
    schema: DESKTOP_ACTION_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    kind: "send_prompt",
    args: { text },
    createdAt: createdAtIso,
  };
}

export async function dispatchSendPrompt(snapshot, text, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildSendPromptAction(sessionId, text);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildInboxActionPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildOutboxActionPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export function buildAbortTurnAction(
  sessionId,
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  if (typeof actionId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(actionId)) return null;

  return {
    schema: DESKTOP_ACTION_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    kind: "abort_turn",
    args: {},
    createdAt: createdAtIso,
  };
}

export function buildThiscloudInboxPath(agentDir, sessionId, actionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug || typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId.trim())) return null;
  const cleanDir = agentDir.replace(/[\\/]+$/, "");
  return `${cleanDir}/desktop/thiscloud-inbox/${slug}/${actionId.trim()}.json`;
}

export function buildThiscloudOutboxPath(agentDir, sessionId, actionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug || typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId.trim())) return null;
  const cleanDir = agentDir.replace(/[\\/]+$/, "");
  return `${cleanDir}/desktop/thiscloud-outbox/${slug}/${actionId.trim()}.json`;
}

export function buildThiscloudModelsCatalogPath(agentDir, sessionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug) return null;
  const cleanDir = agentDir.replace(/[\\/]+$/, "");
  return `${cleanDir}/desktop/thiscloud-models/${slug}.json`;
}

export function buildThiscloudCommandsCatalogPath(agentDir, sessionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug) return null;
  const cleanDir = agentDir.replace(/[\\/]+$/, "");
  return `${cleanDir}/desktop/thiscloud-commands/${slug}.json`;
}

export function buildThiscloudPromptHistoryPath(agentDir, sessionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug) return null;
  const cleanDir = agentDir.replace(/[\\/]+$/, "");
  return `${cleanDir}/desktop/thiscloud-history/${slug}.json`;
}

export function buildSubmitCommandAction(
  sessionId,
  text,
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  const cleanText = typeof text === "string" ? text.trim() : "";
  if (!cleanText || cleanText.length > 8000 || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(cleanText)) return null;
  if (typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId)) return null;
  return {
    schema: THISCLOUD_SUBMIT_COMMAND_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    text: cleanText,
    createdAt: createdAtIso,
  };
}

export async function dispatchSubmitCommand(snapshot, text, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildSubmitCommandAction(sessionId, text);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildThiscloudInboxPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildThiscloudOutboxPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export function buildMultimodalSubmitAction(
  sessionId,
  text,
  images = [],
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
  deliverAs = "steer",
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  const cleanText = typeof text === "string" ? text.trim() : "";
  const cleanImages = Array.isArray(images)
    ? images
        .filter((img) => {
          if (!img || typeof img !== "object") return false;
          const hasPath = typeof img.path === "string" && img.path.trim().length > 0;
          const hasData = typeof img.data === "string" && img.data.trim().length > 0;
          return hasPath || hasData;
        })
        .slice(0, 12)
        .map((img) => {
          const entry = {};
          if (typeof img.id === "string" && img.id) entry.id = img.id;
          if (typeof img.name === "string" && img.name) entry.name = img.name;
          if (typeof img.path === "string" && img.path.trim()) entry.path = img.path.trim();
          if (typeof img.data === "string" && img.data.trim()) entry.data = img.data.trim();
          if (typeof img.mimeType === "string" && img.mimeType.trim()) entry.mimeType = img.mimeType.trim();
          return entry;
        })
    : [];
  if (!cleanText && cleanImages.length === 0) return null;
  if (typeof actionId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(actionId)) return null;
  const normalizedDeliverAs = deliverAs === "followUp" ? "followUp" : "steer";
  return {
    schema: THISCLOUD_COMPOSER_SUBMIT_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    text: cleanText,
    images: cleanImages,
    deliverAs: normalizedDeliverAs,
    createdAt: createdAtIso,
  };
}

export async function dispatchMultimodalPrompt(snapshot, { text, images = [], deliverAs = "steer" }, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildMultimodalSubmitAction(sessionId, text, images, new Date().toISOString(), generateActionId(), deliverAs);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildThiscloudInboxPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildThiscloudOutboxPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export function buildSetPermissionModeAction(
  sessionId,
  mode,
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  const normalized = typeof mode === "string" ? mode.trim().toLowerCase().replace(/_/g, "-") : "";
  if (normalized !== "normal" && normalized !== "auto" && normalized !== "yolo" && normalized !== "super-yolo") {
    return null;
  }
  if (typeof actionId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(actionId)) return null;
  return {
    schema: DESKTOP_ACTION_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    kind: "set_permission_mode",
    args: { mode: normalized },
    createdAt: createdAtIso,
  };
}

export function buildThiscloudSetPermissionAction(
  sessionId,
  mode,
  persist = true,
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  const normalized = typeof mode === "string" ? mode.trim().toLowerCase().replace(/_/g, "-") : "";
  if (normalized !== "normal" && normalized !== "auto" && normalized !== "yolo" && normalized !== "super-yolo") {
    return null;
  }
  if (typeof actionId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(actionId)) return null;
  return {
    schema: THISCLOUD_SET_PERMISSION_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    mode: normalized,
    persist: persist !== false,
    createdAt: createdAtIso,
  };
}

export async function dispatchThiscloudSetPermissionMode(
  snapshot,
  mode,
  writeTextFile,
  { persist = true } = {},
) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildThiscloudSetPermissionAction(sessionId, mode, persist);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildThiscloudInboxPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildThiscloudOutboxPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export function buildThiscloudSetThinkingAction(
  sessionId,
  level,
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  const normalized = typeof level === "string" ? level.trim().toLowerCase() : "";
  if (
    normalized !== "off"
    && normalized !== "minimal"
    && normalized !== "low"
    && normalized !== "medium"
    && normalized !== "high"
    && normalized !== "xhigh"
    && normalized !== "max"
  ) {
    return null;
  }
  if (typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId)) return null;
  return {
    schema: THISCLOUD_SET_THINKING_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    level: normalized,
    createdAt: createdAtIso,
  };
}

export async function dispatchThiscloudSetThinkingLevel(snapshot, level, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildThiscloudSetThinkingAction(sessionId, level);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildThiscloudInboxPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildThiscloudOutboxPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export async function dispatchSetPermissionMode(snapshot, mode, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildSetPermissionModeAction(sessionId, mode);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildInboxActionPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildOutboxActionPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export async function dispatchAbortTurn(snapshot, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildAbortTurnAction(sessionId);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildInboxActionPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildOutboxActionPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export function buildThiscloudSetModelAction(
  sessionId,
  provider,
  modelId,
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  const cleanProvider = typeof provider === "string" ? provider.trim() : "";
  const cleanModelId = typeof modelId === "string" ? modelId.trim() : "";
  if (
    !cleanProvider
    || !cleanModelId
    || cleanProvider.length > 128
    || cleanModelId.length > 256
    || CONTROL_CHAR_PATTERN.test(cleanProvider)
    || CONTROL_CHAR_PATTERN.test(cleanModelId)
    || cleanProvider.includes("..")
    || cleanProvider.includes("/")
    || cleanProvider.includes("\\")
  ) {
    return null;
  }
  if (typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId)) return null;
  return {
    schema: THISCLOUD_SET_MODEL_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    provider: cleanProvider,
    modelId: cleanModelId,
    createdAt: createdAtIso,
  };
}

export async function dispatchThiscloudSetModel(snapshot, provider, modelId, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildThiscloudSetModelAction(sessionId, provider, modelId);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildThiscloudInboxPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildThiscloudOutboxPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export function buildApplyProfileAction(
  sessionId,
  name,
  confirmation = null,
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  const cleanName = typeof name === "string" ? name.trim() : "";
  if (!cleanName || cleanName.length > 128 || CONTROL_CHAR_PATTERN.test(cleanName)) return null;
  const cleanConf = typeof confirmation === "string" && confirmation.trim()
    ? confirmation.trim()
    : null;
  if (cleanConf && (cleanConf.length > 128 || CONTROL_CHAR_PATTERN.test(cleanConf))) return null;
  if (typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId)) return null;
  return {
    schema: DESKTOP_ACTION_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    kind: "apply_profile",
    args: cleanConf ? { name: cleanName, confirmation: cleanConf } : { name: cleanName },
    createdAt: createdAtIso,
  };
}

export async function dispatchApplyProfile(snapshot, name, writeTextFile, { confirmation = null } = {}) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildApplyProfileAction(sessionId, name, confirmation);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildInboxActionPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildOutboxActionPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export function buildThiscloudClearProfileAction(
  sessionId,
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  if (typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId)) return null;
  return {
    schema: THISCLOUD_CLEAR_PROFILE_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    createdAt: createdAtIso,
  };
}

export async function dispatchThiscloudClearProfile(snapshot, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildThiscloudClearProfileAction(sessionId);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildThiscloudInboxPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildThiscloudOutboxPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export function buildThiscloudReloadCredentialsAction(
  sessionId,
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  if (typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId)) return null;
  return {
    schema: THISCLOUD_RELOAD_CREDENTIALS_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    createdAt: createdAtIso,
  };
}

export async function dispatchThiscloudReloadCredentials(snapshot, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildThiscloudReloadCredentialsAction(sessionId);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildThiscloudInboxPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildThiscloudOutboxPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export function buildMcpInboxPath(agentDir, sessionId, actionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug || typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId.trim())) return null;
  const cleanDir = agentDir.replace(/[\\/]+$/, "");
  return `${cleanDir}/desktop/thiscloud-mcp-inbox/${slug}/${actionId.trim()}.json`;
}

export function buildMcpOutboxPath(agentDir, sessionId, actionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug || typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId.trim())) return null;
  const cleanDir = agentDir.replace(/[\\/]+$/, "");
  return `${cleanDir}/desktop/thiscloud-mcp-outbox/${slug}/${actionId.trim()}.json`;
}

export function resolveMcpActionTimeoutMs(kind) {
  const clean = typeof kind === "string" ? kind.trim() : "";
  if (clean === "reconnect" || clean === "refresh" || clean === "logout" || clean === "reauth") {
    return 20_000;
  }
  return 5_000;
}

export function buildThiscloudMcpAction(
  sessionId,
  kind,
  args = {},
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  if (typeof kind !== "string" || !ALLOWED_MCP_ACTION_KINDS.has(kind.trim())) return null;
  if (typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId)) return null;
  return {
    schema: THISCLOUD_MCP_ACTION_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    kind: kind.trim(),
    args: args && typeof args === "object" && !Array.isArray(args) ? args : {},
    createdAt: createdAtIso,
  };
}

/**
 * Dispatches an authenticated per-session MCP configuration or runtime action
 * to `thiscloud-herdr-mcp.js`'s dedicated private session inbox.
 */
export async function dispatchThiscloudMcpAction(snapshot, kind, args, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildThiscloudMcpAction(sessionId, kind, args);
  if (!action) {
    return { ok: false, reason: "invalid_action" };
  }
  const targetPath = buildMcpInboxPath(agentDir, sessionId, action.id);
  if (!targetPath) {
    return { ok: false, reason: "invalid_path" };
  }
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
    return {
      ok: true,
      id: action.id,
      path: targetPath,
      outboxPath: buildMcpOutboxPath(agentDir, sessionId, action.id),
    };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}

export function buildCancelJobAction(
  sessionId,
  jobId,
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  if (typeof jobId !== "string" || !jobId.trim()) return null;
  if (typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId)) return null;
  return {
    schema: DESKTOP_ACTION_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    kind: "cancel_job",
    args: { id: jobId.trim() },
    createdAt: createdAtIso,
  };
}

/**
 * Dispatches Gentle Shell's official `cancel_job` action on `desktop/inbox/<slug>`
 * and awaits the outbox receipt. Upstream-proof even if `thiscloud-herdr-jobs.js` is absent.
 */
export async function dispatchCancelJob(
  agentDir,
  sessionId,
  jobId,
  { writeTextFile, readTextFile, timeoutMs = 2500, intervalMs = 80, sleepFn, cx } = {},
) {
  if (!agentDir || !sessionId || !jobId || typeof writeTextFile !== "function") {
    return { ok: false, error: "missing_session_context", timedOut: false };
  }
  const action = buildCancelJobAction(sessionId, jobId);
  if (!action) return { ok: false, error: "invalid_action", timedOut: false };
  const targetPath = buildInboxActionPath(agentDir, sessionId, action.id);
  const outboxPath = buildOutboxActionPath(agentDir, sessionId, action.id);
  if (!targetPath || !outboxPath) return { ok: false, error: "invalid_path", timedOut: false };
  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
  } catch (err) {
    return { ok: false, error: String(err ?? "write_failed"), timedOut: false };
  }
  if (typeof readTextFile !== "function") {
    return { ok: true, id: action.id, path: targetPath, outboxPath, timedOut: false };
  }
  return waitForActionResult(outboxPath, readTextFile, { timeoutMs, intervalMs, sleepFn, cx });
}

export function buildJobsInboxPath(agentDir, sessionId, actionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug || typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId.trim())) return null;
  const cleanDir = agentDir.replace(/[\\/]+$/, "");
  return `${cleanDir}/desktop/thiscloud-jobs-inbox/${slug}/${actionId.trim()}.json`;
}

export function buildJobsOutboxPath(agentDir, sessionId, actionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug || typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId.trim())) return null;
  const cleanDir = agentDir.replace(/[\\/]+$/, "");
  return `${cleanDir}/desktop/thiscloud-jobs-outbox/${slug}/${actionId.trim()}.json`;
}

export function buildThiscloudJobsAction(
  sessionId,
  kind,
  args = {},
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  if (typeof kind !== "string" || !ALLOWED_JOBS_ACTION_KINDS.has(kind.trim())) return null;
  if (typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId)) return null;
  return {
    schema: THISCLOUD_JOBS_ACTION_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    kind: kind.trim(),
    args: args && typeof args === "object" && !Array.isArray(args) ? args : {},
    createdAt: createdAtIso,
  };
}

/**
 * Dispatches a Jobs Control Plane action (`pause_job`, `resume_job`, `cancel_job`,
 * `rerun_job`, `inspect_output`) to `thiscloud-herdr-jobs.js`.
 * If `cancel_job` for a `gentle-pi` job times out on the sidecar, automatically falls
 * back to Gentle Shell's official native `desktop/inbox` `cancel_job` action.
 */
export async function dispatchJobsAction(
  agentDir,
  sessionId,
  kind,
  args = {},
  { writeTextFile, readTextFile, timeoutMs = 2500, intervalMs = 60, sleepFn, cx } = {},
) {
  if (!agentDir || !sessionId || typeof writeTextFile !== "function") {
    return { ok: false, error: "missing_session_context", timedOut: false };
  }
  const action = buildThiscloudJobsAction(sessionId, kind, args);
  if (!action) return { ok: false, error: "invalid_action", timedOut: false };
  const targetPath = buildJobsInboxPath(agentDir, sessionId, action.id);
  const outboxPath = buildJobsOutboxPath(agentDir, sessionId, action.id);
  if (!targetPath || !outboxPath) return { ok: false, error: "invalid_path", timedOut: false };

  try {
    await writeTextFile(targetPath, `${JSON.stringify(action)}\n`, null);
  } catch (err) {
    return { ok: false, error: String(err ?? "write_failed"), timedOut: false };
  }

  if (typeof readTextFile !== "function") {
    return { ok: true, id: action.id, path: targetPath, outboxPath, timedOut: false };
  }

  const receipt = await waitForActionResult(outboxPath, readTextFile, { timeoutMs, intervalMs, sleepFn, cx });
  if (
    !receipt.ok &&
    (receipt.timedOut || receipt.error === "jobs_service_unavailable") &&
    kind === "cancel_job" &&
    (args?.source ?? "gentle-pi") === "gentle-pi" &&
    typeof args?.jobId === "string" &&
    args.jobId.trim()
  ) {
    return dispatchCancelJob(agentDir, sessionId, args.jobId.trim(), {
      writeTextFile,
      readTextFile,
      timeoutMs,
      intervalMs,
      sleepFn,
      cx,
    });
  }
  return receipt;
}
