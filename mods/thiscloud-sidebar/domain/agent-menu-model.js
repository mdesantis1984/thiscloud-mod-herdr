/**
 * Pure capability, context-menu builder, and duplicate-launch resolver
 * for right-clicking live agents in `thiscloud-sidebar`.
 */

const SHELL_BINARIES = new Set(["bash", "zsh", "fish", "sh", "dash", "ksh", "nu", "pwsh"]);
const NODE_RUNNERS = new Set(["node", "nodejs", "bun", "deno", "tsx", "ts-node"]);
const GENERIC_PROGRAM_KEYS = new Set(["", "agent", "program", "shell", "terminal"]);

const FLAGS_WITH_VALUE_TO_STRIP = new Set(["--session", "--resume", "--session-id", "-r"]);
const BOOLEAN_FLAGS_TO_STRIP = new Set(["--continue", "-c"]);

function basenameOf(raw) {
  if (typeof raw !== "string") return "";
  const clean = raw.trim().replace(/[\\/]+$/, "");
  if (!clean) return "";
  const idx = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function normalizePath(p) {
  if (typeof p !== "string") return "";
  return p.trim().replace(/\/+$/, "");
}

export function normalizeAgentKind(agent) {
  const rawApp = String(agent?.app ?? "").trim().toLowerCase();
  const rawKey = String(agent?.programKey ?? agent?.program?.key ?? "").trim().toLowerCase();
  const rawName = String(agent?.programName ?? agent?.program?.name ?? "").trim().toLowerCase();
  const combined = `${rawApp} ${rawKey} ${rawName}`;
  if (combined.includes("gentle-shell") || combined.includes("gentle shell")) return "gentle-shell";
  if (rawApp === "claude-code" || rawKey === "claude" || combined.includes("claude")) return "claude";
  if (rawApp === "codex" || rawKey === "codex") return "codex";
  if (rawApp === "opencode" || rawKey === "opencode") return "opencode";
  if (rawApp === "gemini" || rawKey === "gemini") return "gemini";
  if (rawApp === "antigravity" || rawKey === "antigravity") return "antigravity";
  if (rawApp === "pi" || rawKey === "pi") return "pi";
  if (rawApp) return rawApp;
  if (rawKey && !GENERIC_PROGRAM_KEYS.has(rawKey)) return rawKey;
  return "agent";
}

export function resolveAgentCapabilities(agent = {}) {
  const kind = normalizeAgentKind(agent);
  const newSessionCommand = kind === "claude" ? "/clear" : "/new";
  const hasPane = typeof agent.pane === "string" && agent.pane.length > 0;
  const hasTab = typeof agent.tab === "string" && agent.tab.length > 0;
  const hasAddress = typeof agent.address === "string" && agent.address.length > 0;
  const tabPanes = Number(agent.tabPanes);

  let closeStrategy = null;
  if (hasPane && Number.isFinite(tabPanes) && tabPanes > 1) {
    closeStrategy = { command: "pane.close", args: { pane: agent.pane } };
  } else if (hasTab) {
    closeStrategy = { command: "tab.close", args: { id: agent.tab } };
  } else if (hasPane) {
    closeStrategy = { command: "pane.close", args: { pane: agent.pane } };
  } else if (hasAddress) {
    closeStrategy = { command: "terminal.kill", args: { terminal: agent.address } };
  }

  return {
    kind,
    canNewSession: hasAddress,
    newSessionCommand,
    canDuplicate: Boolean(agent.space || hasAddress),
    canInterrupt: hasAddress && agent.status === "working",
    canPin: hasAddress,
    canRenameTab: hasTab,
    canClose: Boolean(closeStrategy),
    closeStrategy,
  };
}

export function buildAgentMenuItems(agent = {}) {
  const caps = resolveAgentCapabilities(agent);
  const items = [];

  if (caps.canNewSession) {
    items.push({
      id: "new-session",
      label: "Nueva sesión aquí",
      hint: caps.newSessionCommand,
      icon: "local:refresh-cw",
      tooltip: `Envía ${caps.newSessionCommand} en esta misma terminal y limpia la pantalla`,
    });
  }

  if (caps.canDuplicate) {
    items.push({
      id: "duplicate",
      label: "Duplicar en nueva pestaña",
      hint: null,
      icon: "local:copy-content",
      tooltip: "Abre otra instancia del mismo agente en una pestaña nueva en el mismo directorio",
    });
  }

  if (caps.canInterrupt) {
    items.push({
      id: "interrupt",
      label: "Interrumpir",
      hint: null,
      icon: "local:stop",
      tooltip: "Detiene el turno actual del agente",
    });
  }

  if (caps.canPin) {
    items.push({
      id: "toggle-pin",
      label: agent.pinned ? "Desfijar" : "Fijar arriba",
      hint: null,
      icon: agent.pinned ? "chrome:pin-off" : "chrome:pin",
      separated: items.length > 0,
    });
  }

  if (caps.canRenameTab) {
    items.push({
      id: "rename-tab",
      label: "Renombrar pestaña",
      hint: null,
      icon: "chrome:square-pen",
      separated: !caps.canPin && items.length > 0,
    });
  }

  if (caps.canClose) {
    items.push({
      id: "close",
      label: "Cerrar agente",
      hint: null,
      icon: "chrome:x",
      danger: true,
      separated: items.length > 0,
    });
  }

  return items;
}

export function parseAgentProcessEnv(raw) {
  if (typeof raw !== "string" || !raw) {
    return { agentDir: null, gentleConfigHome: null };
  }
  const entries = raw.includes("\0") ? raw.split("\0") : raw.split(/\r?\n/);
  let agentDir = null;
  let gentleConfigHome = null;
  for (const line of entries) {
    if (!line) continue;
    if (line.startsWith("PI_CODING_AGENT_DIR=")) {
      const val = line.slice("PI_CODING_AGENT_DIR=".length).trim();
      if (val) agentDir = val;
    } else if (line.startsWith("GENTLE_PI_CONFIG_HOME=")) {
      const val = line.slice("GENTLE_PI_CONFIG_HOME=".length).trim();
      if (val) gentleConfigHome = val;
    }
  }
  return { agentDir, gentleConfigHome };
}

export function stripSessionFlags(argv) {
  if (!Array.isArray(argv) || argv.length === 0) return [];
  const cleaned = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i] ?? "");
    if (!arg) continue;
    if (BOOLEAN_FLAGS_TO_STRIP.has(arg)) continue;
    if (FLAGS_WITH_VALUE_TO_STRIP.has(arg)) {
      i += 1;
      continue;
    }
    if (
      arg.startsWith("--session=") ||
      arg.startsWith("--resume=") ||
      arg.startsWith("--session-id=")
    ) {
      continue;
    }
    cleaned.push(arg);
  }
  return cleaned;
}

function isPlainShellArgv(argv) {
  if (!Array.isArray(argv) || argv.length === 0) return true;
  const bin = basenameOf(argv[0]).replace(/^-/, "").toLowerCase();
  if (!SHELL_BINARIES.has(bin)) return false;
  // `bash -ic "gs-work"` is a wrapper launch, NOT a plain interactive shell.
  return argv.length === 1 || !argv.some((a) => /^-[a-z]*c$/i.test(String(a)));
}

function cleanForegroundArgv(argv) {
  if (!Array.isArray(argv) || argv.length === 0) return null;
  const stripped = stripSessionFlags(argv);
  if (stripped.length === 0) return null;
  const firstBin = basenameOf(stripped[0]).toLowerCase();
  if (NODE_RUNNERS.has(firstBin) && stripped.length >= 2) {
    const scriptName = basenameOf(stripped[1]);
    if (scriptName && !scriptName.endsWith(".js") && !scriptName.endsWith(".mjs") && !scriptName.endsWith(".cjs")) {
      return [scriptName, ...stripped.slice(2)];
    }
    return null;
  }
  if (isPlainShellArgv(stripped)) return null;
  return stripped;
}

function matchKnownAgent(knownAgentsList, kind, agent) {
  if (!Array.isArray(knownAgentsList) || knownAgentsList.length === 0) return null;
  const candidates = new Set(
    [kind, String(agent?.app ?? "").toLowerCase(), String(agent?.programKey ?? "").toLowerCase()].filter(Boolean),
  );
  const hit = knownAgentsList.find((entry) => {
    if (!entry || !Array.isArray(entry.run) || entry.run.length === 0) return false;
    const key = String(entry.key ?? "").toLowerCase();
    const runBin = basenameOf(entry.run[0]).toLowerCase();
    return candidates.has(key) || candidates.has(runBin);
  });
  return hit ? [...hit.run] : null;
}

/**
 * Resolves `{ space, folder, argv }` for opening a brand-new parallel instance
 * of the same agent in a new tab in the same directory.
 */
export function resolveDuplicateLaunchSpec({
  agent = {},
  terminalInfo = null,
  processEnv = null,
  discoveredHomes = [],
  knownAgentsList = [],
  paneCwd = null,
  spaceFolder = null,
} = {}) {
  const folder =
    terminalInfo?.foreground?.cwd ||
    terminalInfo?.cwd ||
    paneCwd ||
    spaceFolder ||
    null;
  const space = agent.space || terminalInfo?.labels?.["herdr.space"] || null;
  const kind = normalizeAgentKind(agent);
  const agentDir = normalizePath(processEnv?.agentDir);
  const gentleConfigHome = normalizePath(processEnv?.gentleConfigHome);

  // 1. Direct non-shell launch argv on the terminal itself (e.g. `bash -ic gs-personal` or `claude ...`)
  if (Array.isArray(terminalInfo?.argv) && !isPlainShellArgv(terminalInfo.argv)) {
    const cleaned = stripSessionFlags(terminalInfo.argv);
    if (cleaned.length > 0) {
      return { space, folder, argv: cleaned };
    }
  }

  // 2. Match multi-home Gentle Shell / Pi catalog using live PI_CODING_AGENT_DIR
  if (agentDir && (kind === "gentle-shell" || kind === "pi")) {
    const homes = Array.isArray(discoveredHomes) ? discoveredHomes : [];
    const matchedHome = homes.find(
      (h) => h && Array.isArray(h.run) && h.run.length > 0 && normalizePath(h.path) === agentDir,
    );
    if (matchedHome) {
      return { space, folder, argv: [...matchedHome.run] };
    }
    if (kind === "gentle-shell") {
      const argv = ["env", "-u", "PI_CODING_AGENT_DIR"];
      if (gentleConfigHome) argv.push(`GENTLE_PI_CONFIG_HOME=${gentleConfigHome}`);
      argv.push("gentle-shell", `--home=${agentDir}`);
      return { space, folder, argv };
    }
    return { space, folder, argv: ["env", `PI_CODING_AGENT_DIR=${agentDir}`, "pi"] };
  }

  // 3. Foreground process argv (stripping --session / --resume / -c)
  const fgArgv = cleanForegroundArgv(terminalInfo?.foreground?.argv);
  if (fgArgv && fgArgv.length > 0) {
    return { space, folder, argv: fgArgv };
  }

  // 4. Match Herdr knownAgents()
  const knownRun = matchKnownAgent(knownAgentsList, kind, agent);
  if (knownRun) {
    return { space, folder, argv: knownRun };
  }

  // 5. Safe fallback by detected kind
  if (kind === "gentle-shell") {
    return { space, folder, argv: ["gentle-shell"] };
  }
  if (kind && !GENERIC_PROGRAM_KEYS.has(kind)) {
    return { space, folder, argv: [kind] };
  }
  return { space, folder, argv: null };
}
