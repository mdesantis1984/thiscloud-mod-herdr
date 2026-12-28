const MASCOT_ICON_BASE = "mods/thiscloud-gentle-panel/icons/mascots";
export const MASCOT_BORDER_BEAM_ICON = `${MASCOT_ICON_BASE}/avatar-border-beam.svg`;
export const MASCOT_ACTIVE_FRAME_INTERVAL_MS = 120;

function numberedFrames(prefix, count, firstOverride = null) {
  const out = [];
  for (let i = 1; i <= count; i += 1) {
    if (i === 1 && firstOverride) {
      out.push(`${MASCOT_ICON_BASE}/${firstOverride}`);
    } else {
      out.push(`${MASCOT_ICON_BASE}/${prefix}-${String(i).padStart(2, "0")}.png`);
    }
  }
  return out;
}

const MASCOT_DEFS = {
  orchestrator: {
    title: "Orquestador",
    accentRole: "accent",
    isImage: true,
    idleIcon: `${MASCOT_ICON_BASE}/mascot-orchestrator-idle.png`,
    idleFrames: numberedFrames("mascot-orchestrator-idle", 6, "mascot-orchestrator-idle.png"),
    frames: numberedFrames("mascot-orchestrator-think", 12),
  },
  explorer: {
    title: "Explorer",
    accentRole: "info",
    isImage: true,
    idleIcon: `${MASCOT_ICON_BASE}/mascot-explorer.png`,
    frames: numberedFrames("mascot-explorer", 6, "mascot-explorer.png"),
  },
  worker: {
    title: "Worker",
    accentRole: "warning",
    isImage: true,
    idleIcon: `${MASCOT_ICON_BASE}/mascot-worker.png`,
    frames: numberedFrames("mascot-worker", 6, "mascot-worker.png"),
  },
  verifier: {
    title: "Verifier",
    accentRole: "done",
    isImage: true,
    idleIcon: `${MASCOT_ICON_BASE}/mascot-verifier.png`,
    frames: numberedFrames("mascot-verifier", 6, "mascot-verifier.png"),
  },
  tools: {
    title: "Herramientas",
    accentRole: "tools",
    isImage: true,
    idleIcon: `${MASCOT_ICON_BASE}/mascot-tools.png`,
    frames: numberedFrames("mascot-tools", 6, "mascot-tools.png"),
  },
};

export function getOrchestratorWorkFrameCount() {
  return MASCOT_DEFS.orchestrator.frames.length;
}

export function getMascotRoleFrameCount(role = "orchestrator") {
  return MASCOT_DEFS[role]?.frames?.length ?? 0;
}

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Classifies a running subagent into one of our minimalist robot mascot roles.
 */
export function classifyMascotRole(agent) {
  const haystack = [
    agent?.role,
    agent?.typeName,
    agent?.agent,
    agent?.name,
    agent?.label,
    agent?.title,
  ]
    .filter((v) => typeof v === "string" && v.trim())
    .join(" ")
    .toLowerCase();

  if (!haystack) return "orchestrator";
  if (/(verify|verif|judge|review|audit|security|sec|test|qa|check)/i.test(haystack)) {
    return "verifier";
  }
  if (/(explore|research|scout|search|map|read|discover|analyze|investigat)/i.test(haystack)) {
    return "explorer";
  }
  if (/(mcp|tool|bash|shell|terminal|codemode|browser|playwright)/i.test(haystack)) {
    return "tools";
  }
  if (/(worker|fix|coder|\bcode\b|implement|build|write|edit|refactor|migrate|patch|dev)/i.test(haystack)) {
    return "worker";
  }
  return "orchestrator";
}

function isRunningStatus(status) {
  const normalized = cleanText(status).toLowerCase();
  return normalized === "running" || normalized === "working" || normalized === "active" || normalized === "in_progress";
}

/**
 * Collects all currently active subagents from both Gentle Shell (`snapshot.agents`)
 * and `pi-bridge-cli-agy` companion feed (`companion.subagents`).
 */
export function collectActiveMascots(snapshot, companion) {
  const active = [];
  const seen = new Set();

  const gentleAgents = Array.isArray(snapshot?.agents?.items)
    ? snapshot.agents.items
    : Array.isArray(snapshot?.agents)
      ? snapshot.agents
      : [];
  for (const agent of gentleAgents) {
    if (!agent || !isRunningStatus(agent.status ?? agent.state)) continue;
    const id = cleanText(agent.id) || cleanText(agent.name) || cleanText(agent.agent);
    if (id && seen.has(`g:${id}`)) continue;
    if (id) seen.add(`g:${id}`);
    const kind = classifyMascotRole(agent);
    const label = cleanText(agent.name) || cleanText(agent.agent) || MASCOT_DEFS[kind].title;
    const detail = cleanText(agent.task) || cleanText(agent.currentStep) || cleanText(agent.step) || null;
    active.push({
      id: id || `g:${active.length}`,
      kind,
      label,
      detail,
      source: "gentle",
      agent,
    });
  }

  const bridgeSubagents = Array.isArray(companion?.subagents) ? companion.subagents : [];
  for (const sub of bridgeSubagents) {
    if (!sub || !isRunningStatus(sub.status ?? sub.state)) continue;
    const id = cleanText(sub.id) || cleanText(sub.conversationId) || cleanText(sub.role);
    if (id && seen.has(`b:${id}`)) continue;
    if (id) seen.add(`b:${id}`);
    const kind = classifyMascotRole(sub);
    const label = cleanText(sub.role) || cleanText(sub.typeName) || cleanText(sub.label) || MASCOT_DEFS[kind].title;
    const detail = cleanText(sub.currentStep) || cleanText(sub.prompt) || null;
    active.push({
      id: id || `b:${active.length}`,
      kind,
      label,
      detail,
      source: "bridge",
      agent: sub,
    });
  }

  return active;
}

function isCompanionIdleState(companion) {
  const st = cleanText(companion?.state).toLowerCase();
  return st === "idle" || st === "done" || st === "completed" || st === "stopped" || st === "cancelled";
}

function pickMascotFrame(def, frameIndex) {
  const frames = Array.isArray(def?.frames) && def.frames.length > 0 ? def.frames : [def?.idleIcon];
  const slot = Math.abs(Math.floor(frameIndex)) % frames.length;
  return frames[slot] ?? def?.idleIcon;
}

/**
 * Resolves the live AI Mascot avatar view model for the left side of the Herdr composer.
 * Zero animations run when `active === false` (idle).
 */
export function resolveMascotState(snapshot, companion, { frameIndex = 0, rotationTick = 0 } = {}) {
  const activeSubagents = collectActiveMascots(snapshot, companion);

  if (activeSubagents.length > 0) {
    const idx = Math.abs(Math.floor(rotationTick)) % activeSubagents.length;
    const current = activeSubagents[idx];
    const def = MASCOT_DEFS[current.kind] ?? MASCOT_DEFS.orchestrator;
    const countSuffix = activeSubagents.length > 1 ? ` (+${activeSubagents.length - 1})` : "";
    const detailText = current.detail ? ` — ${current.detail.slice(0, 72)}` : "";
    return {
      active: true,
      borderless: true,
      electricArc: true,
      frameIndex,
      kind: current.kind,
      isImage: Boolean(def.isImage),
      icon: pickMascotFrame(def, frameIndex),
      beamIcon: MASCOT_BORDER_BEAM_ICON,
      accentRole: def.accentRole,
      roleTitle: def.title,
      label: `${current.label}${countSuffix}`,
      detail: current.detail,
      count: activeSubagents.length,
      agentRef: current.agent,
      tooltip: `${current.label}${countSuffix}${detailText}`,
    };
  }

  const companionIdle = isCompanionIdleState(companion);
  const activeTools = companionIdle
    ? []
    : Array.isArray(companion?.activity?.active)
      ? companion.activity.active.filter(Boolean)
      : Array.isArray(companion?.active)
        ? companion.active.filter(Boolean)
        : [];
  if (activeTools.length > 0) {
    const tool = activeTools[Math.abs(Math.floor(rotationTick)) % activeTools.length];
    const def = MASCOT_DEFS.tools;
    const toolLabel = cleanText(tool.label) || cleanText(tool.name) || cleanText(tool.tool) || "Herramienta";
    return {
      active: true,
      borderless: true,
      electricArc: true,
      frameIndex,
      kind: "tools",
      isImage: Boolean(def.isImage),
      icon: pickMascotFrame(def, frameIndex),
      beamIcon: MASCOT_BORDER_BEAM_ICON,
      accentRole: def.accentRole,
      roleTitle: def.title,
      label: toolLabel,
      detail: cleanText(tool.detail) || null,
      // Numeric badge on the avatar is reserved strictly for parallel subagents, never plain tool calls.
      count: 0,
      agentRef: null,
      tooltip: `Ejecutando: ${toolLabel}`,
    };
  }

  const activity = snapshot?.activity ?? {};
  const isWorking = Boolean(
    activity.working
    || activity.streaming
    || activity.state === "working"
    || (typeof activity.agents === "number" && activity.agents > 0),
  );

  if (isWorking) {
    const def = MASCOT_DEFS.orchestrator;
    const statusLabel = cleanText(activity.phaseLabel) || cleanText(activity.label) || "Trabajando…";
    return {
      active: true,
      borderless: true,
      electricArc: true,
      frameIndex,
      kind: "orchestrator",
      isImage: Boolean(def.isImage),
      icon: pickMascotFrame(def, frameIndex),
      beamIcon: MASCOT_BORDER_BEAM_ICON,
      accentRole: def.accentRole,
      roleTitle: def.title,
      label: statusLabel === "Idle" ? "Trabajando…" : statusLabel,
      detail: null,
      count: 0,
      agentRef: null,
      tooltip: `Agente activo: ${statusLabel === "Idle" ? "Trabajando…" : statusLabel}`,
    };
  }

  const def = MASCOT_DEFS.orchestrator;
  return {
    active: false,
    borderless: true,
    electricArc: false,
    frameIndex: 0,
    kind: "orchestrator",
    isImage: Boolean(def.isImage),
    icon: def.idleIcon,
    beamIcon: MASCOT_BORDER_BEAM_ICON,
    accentRole: "muted",
    roleTitle: def.title,
    label: "Listo",
    detail: null,
    count: 0,
    agentRef: null,
    tooltip: "Agente en reposo · Clic para ver Agents",
  };
}
