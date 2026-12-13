import { createHash, randomBytes } from "crypto";

export const DESKTOP_ACTION_SCHEMA = "gentle-shell.desktop-action/v1";
export const THISCLOUD_COMPOSER_SUBMIT_SCHEMA = "thiscloud.composer-submit/v1";
export const THISCLOUD_SET_PERMISSION_SCHEMA = "thiscloud.set-permission-mode/v1";
export const THISCLOUD_SET_THINKING_SCHEMA = "thiscloud.set-thinking-level/v1";
const SAFE_SLUG_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

const SAFE_ACTION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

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
  const cleanDir = agentDir.replace(/\/+$/, "");
  return `${cleanDir}/desktop/inbox/${slug}/${actionId.trim()}.json`;
}

export function buildOutboxActionPath(agentDir, sessionId, actionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug || typeof actionId !== "string" || !actionId.trim()) return null;
  const cleanDir = agentDir.replace(/\/+$/, "");
  return `${cleanDir}/desktop/outbox/${slug}/${actionId.trim()}.json`;
}

export async function waitForActionResult(
  outboxPath,
  readTextFile,
  { timeoutMs = 650, intervalMs = 80, sleepFn = (ms) => new Promise((r) => setTimeout(r, ms)) } = {},
) {
  if (!outboxPath || typeof readTextFile !== "function") {
    return { ok: false, error: null, timedOut: true };
  }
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
    await sleepFn(intervalMs);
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
  const cleanDir = agentDir.replace(/\/+$/, "");
  return `${cleanDir}/desktop/thiscloud-inbox/${slug}/${actionId.trim()}.json`;
}

export function buildThiscloudOutboxPath(agentDir, sessionId, actionId) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const slug = desktopSessionSlug(sessionId);
  if (!slug || typeof actionId !== "string" || !SAFE_ACTION_ID_PATTERN.test(actionId.trim())) return null;
  const cleanDir = agentDir.replace(/\/+$/, "");
  return `${cleanDir}/desktop/thiscloud-outbox/${slug}/${actionId.trim()}.json`;
}

export function buildMultimodalSubmitAction(
  sessionId,
  text,
  images = [],
  createdAtIso = new Date().toISOString(),
  actionId = generateActionId(),
) {
  if (typeof sessionId !== "string" || !sessionId.trim()) return null;
  const cleanText = typeof text === "string" ? text.trim() : "";
  const cleanImages = Array.isArray(images)
    ? images
        .filter((img) => img && typeof img === "object" && typeof img.path === "string" && img.path.trim())
        .slice(0, 12)
        .map((img) => ({
          id: typeof img.id === "string" ? img.id : undefined,
          name: typeof img.name === "string" ? img.name : undefined,
          path: img.path.trim(),
          mimeType: typeof img.mimeType === "string" ? img.mimeType : undefined,
        }))
    : [];
  if (!cleanText && cleanImages.length === 0) return null;
  if (typeof actionId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(actionId)) return null;
  return {
    schema: THISCLOUD_COMPOSER_SUBMIT_SCHEMA,
    id: actionId,
    sessionId: sessionId.trim(),
    text: cleanText,
    images: cleanImages,
    createdAt: createdAtIso,
  };
}

export async function dispatchMultimodalPrompt(snapshot, { text, images = [] }, writeTextFile) {
  const sessionId = snapshot?.identity?.sessionId;
  const agentDir = snapshot?.identity?.agentDir;
  if (!sessionId || !agentDir || typeof writeTextFile !== "function") {
    return { ok: false, reason: "missing_session_context" };
  }
  const action = buildMultimodalSubmitAction(sessionId, text, images);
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
