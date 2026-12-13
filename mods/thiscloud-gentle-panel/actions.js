import { createHash, randomBytes } from "crypto";

export const DESKTOP_ACTION_SCHEMA = "gentle-shell.desktop-action/v1";
const SAFE_SLUG_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function desktopSessionSlug(sessionId) {
  if (typeof sessionId !== "string" || !sessionId) return "";
  if (SAFE_SLUG_PATTERN.test(sessionId)) return sessionId;
  return createHash("sha256").update(sessionId).digest("hex");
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
    return { ok: true, id: action.id, path: targetPath };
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
    return { ok: true, id: action.id, path: targetPath };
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
    return { ok: true, id: action.id, path: targetPath };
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
    return { ok: true, id: action.id, path: targetPath };
  } catch (err) {
    return { ok: false, reason: String(err ?? "write_failed") };
  }
}
