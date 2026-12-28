/**
 * Pure model and state-transition helpers for the Gentle GPUI-style right
 * Activity Rail (`42px`) and single-section drawer in `thiscloud-gentle-panel`.
 */

export const RAIL_STATE_SHARED_KEY = "thiscloud.rail.state.v1";
export const RAIL_SECTION_STORAGE_KEY = "thiscloud.rail.activeSection.v1";
export const DEFAULT_RAIL_SECTION = "files";

export const RAIL_SECTIONS = [
  {
    id: "files",
    label: "Archivos",
    icon: "mods/thiscloud-gentle-panel/icons/files-rail.svg",
    tooltip: "Explorador de archivos del proyecto",
  },
  {
    id: "changes",
    label: "Cambios",
    icon: "mods/thiscloud-gentle-panel/icons/git-branch.svg",
    tooltip: "Cambios Git, worktrees y Diff Inspector",
  },
  {
    id: "todos",
    label: "To Do",
    icon: "mods/thiscloud-gentle-panel/icons/list-todo.svg",
    tooltip: "Tareas activas y seguimiento ODD",
  },
  {
    id: "notes",
    label: "Notas",
    icon: "mods/thiscloud-gentle-panel/icons/sticky-note.svg",
    tooltip: "Notas tipo post-it con texto enriquecido básico",
  },
  {
    id: "agents",
    label: "Agentes",
    icon: "mods/thiscloud-gentle-panel/icons/users.svg",
    tooltip: "Subagentes en ejecución y actividad",
  },
  {
    id: "stats",
    label: "Estadísticas",
    icon: "mods/thiscloud-gentle-panel/icons/gauge.svg",
    tooltip: "Estadísticas, contexto, costo y cuotas",
  },
  {
    id: "integrations",
    label: "Integraciones",
    icon: "mods/thiscloud-gentle-panel/icons/plug.svg",
    tooltip: "Permisos, bridges y extensiones",
  },
  {
    id: "mcp",
    label: "MCP Servers",
    icon: "mods/thiscloud-gentle-panel/icons/server.svg",
    tooltip: "Servidores MCP activos y deshabilitados",
  },
  {
    id: "sessions",
    label: "Sesiones",
    icon: "mods/thiscloud-gentle-panel/icons/history.svg",
    tooltip: "Historial de sesiones de Gentle Shell",
  },
];

export const RAIL_UTILITY_ACTIONS = [
  {
    id: "profiles",
    label: "Perfiles",
    icon: "mods/thiscloud-gentle-panel/icons/sliders.svg",
    tooltip: "Perfiles y rutas de modelos",
  },
  {
    id: "providers",
    label: "Proveedores",
    icon: "mods/thiscloud-gentle-panel/icons/key.svg",
    tooltip: "Proveedores y credenciales (auth.json)",
  },
  {
    id: "usage",
    label: "Uso",
    icon: "mods/thiscloud-gentle-panel/icons/chart-pie.svg",
    tooltip: "Uso de suscripción y estadísticas locales",
  },
  {
    id: "settings",
    label: "Configuración",
    icon: "mods/thiscloud-gentle-panel/icons/settings.svg",
    tooltip: "Configuración de Gentle Shell y Thiscloud Herdr",
  },
];

const VALID_SECTION_IDS = new Set(RAIL_SECTIONS.map((s) => s.id));

export function normalizeRailSection(id) {
  if (typeof id === "string" && VALID_SECTION_IDS.has(id.trim())) {
    return id.trim();
  }
  return DEFAULT_RAIL_SECTION;
}

export function getRailSectionMeta(id) {
  const norm = normalizeRailSection(id);
  return RAIL_SECTIONS.find((s) => s.id === norm) ?? RAIL_SECTIONS[0];
}

/**
 * Pure Gentle GPUI / VS Code rail click reducer:
 * - Clicking the active section while the drawer is open collapses the drawer.
 * - Clicking any other section (or any section while collapsed) opens the drawer on that section.
 */
export function resolveRailSectionClick(currentSection, drawerOpen, clickedSection) {
  const target = normalizeRailSection(clickedSection);
  const current = normalizeRailSection(currentSection);
  if (drawerOpen && target === current) {
    return { section: current, open: false };
  }
  return { section: target, open: true };
}

/**
 * Computes compact indicator badges for the right Activity Rail from live
 * `desktop-feed/v1` snapshot and `thiscloud.bridge-feed/v1` companion payloads.
 */
export function buildRailBadges(
  snapshot,
  companion = null,
  fallbackMcp = [],
  mcpState = null,
  jobsState = null,
  transcribeJobs = [],
) {
  const changesCount = Array.isArray(snapshot?.changes?.files) ? snapshot.changes.files.length : 0;

  // Forward-compatible active todo count: prefer `todo.progress.open` emitted by gentle-pi
  // (automatically excludes `dropped` and any future terminal status), with item-level fallback.
  const TERMINAL_TODO_STATES = new Set([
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
  const todoItems = Array.isArray(snapshot?.todo?.items) ? snapshot.todo.items : [];
  const hasProgressOpen =
    typeof snapshot?.todo?.progress?.open === "number" && Number.isFinite(snapshot.todo.progress.open);
  const activeTodosCount = hasProgressOpen
    ? Math.max(0, Math.round(snapshot.todo.progress.open))
    : todoItems.filter((it) => {
        if (!it || typeof it !== "object") return false;
        const st = String(it.state ?? it.status ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
        return !TERMINAL_TODO_STATES.has(st);
      }).length;

  // Real desktop-feed/v1 agents use `agents.active` count and `items[].state`;
  // real bridge-feed/v1 companion uses `companion.state`, `companion.subagents[].state`, and `companion.activity?.active`.
  const isActiveAgentState = (val) => {
    const st = String(val ?? "").trim().toLowerCase();
    return st === "running" || st === "working" || st === "active" || st === "streaming" || st === "thinking";
  };
  const gentleActiveCount = typeof snapshot?.agents?.active === "number" && Number.isFinite(snapshot.agents.active)
    ? Math.max(0, Math.round(snapshot.agents.active))
    : 0;
  const gentleRunningItems = Array.isArray(snapshot?.agents?.items)
    ? snapshot.agents.items.filter((a) => a && isActiveAgentState(a.state ?? a.status)).length
    : 0;
  const compStateLower = String(companion?.state ?? "").trim().toLowerCase();
  const compIsIdle =
    compStateLower === "idle"
    || compStateLower === "done"
    || compStateLower === "completed"
    || compStateLower === "stopped"
    || compStateLower === "cancelled";
  const compRunningSubs = Array.isArray(companion?.subagents)
    ? companion.subagents.filter((s) => s && isActiveAgentState(s.state ?? s.status)).length
    : 0;
  // Plain bridge tool calls (`kind: "tool"`) are NOT subagents and must not light up the Agents rail badge.
  // Only count active bridge subagents when the companion is not explicitly idle/terminal.
  const compActiveSubagents = !compIsIdle && Array.isArray(companion?.activity?.active)
    ? companion.activity.active.filter((item) => item && item.kind === "subagent").length
    : 0;
  const runningAgentsTotal =
    Math.max(gentleActiveCount, gentleRunningItems)
    + compRunningSubs
    + (compRunningSubs === 0 ? compActiveSubagents : 0);

  // Active background jobs (`desktop-feed/v1`, enriched `thiscloud.jobs-state/v1`, and active `transcribe` jobs).
  const activeJobIds = new Set();
  if (Array.isArray(snapshot?.jobs?.running)) {
    for (const j of snapshot.jobs.running) {
      if (j && typeof j.id === "string" && j.id.trim()) activeJobIds.add(`gentle-pi:${j.id.trim()}`);
    }
  }
  if (Array.isArray(jobsState?.jobs)) {
    for (const j of jobsState.jobs) {
      if (!j || typeof j.id !== "string" || !j.id.trim()) continue;
      const st = String(j.status || "").toLowerCase();
      const key = `${j.source || "gentle-pi"}:${j.id.trim()}`;
      if (j.paused || st === "running" || st === "paused" || st === "starting" || st === "transcribing") {
        activeJobIds.add(key);
      } else {
        activeJobIds.delete(key);
      }
    }
  }
  if (Array.isArray(transcribeJobs)) {
    for (const tj of transcribeJobs) {
      if (!tj || typeof tj.jobId !== "string" || !tj.jobId.trim()) continue;
      const st = String(tj.status || "").toLowerCase();
      if (st !== "done" && st !== "error" && st !== "stopped") {
        activeJobIds.add(`transcribe:${tj.jobId.trim()}`);
      }
    }
  }
  const activeAgentsAndJobsTotal = runningAgentsTotal + activeJobIds.size;

  const liveMcp = Array.isArray(mcpState?.servers) ? mcpState.servers : [];
  const compMcp = Array.isArray(companion?.mcpServers) ? companion.mcpServers : [];
  const sourceMcp = liveMcp.length > 0 ? liveMcp : (compMcp.length > 0 ? compMcp : (Array.isArray(fallbackMcp) ? fallbackMcp : []));
  const activeMcpServers = sourceMcp.filter((m) => m && m.enabled !== false);
  const activeMcpCount = activeMcpServers.length;
  const hasMcpProblem = activeMcpServers.some((m) => m.state === "failed" || m.state === "error" || m.state === "needs-auth");

  return {
    changes: changesCount > 0 ? { count: changesCount, tone: "warning" } : null,
    todos: activeTodosCount > 0 ? { count: activeTodosCount, tone: "accent" } : null,
    agents: activeAgentsAndJobsTotal > 0 ? { count: activeAgentsAndJobsTotal, tone: "done" } : null,
    mcp: activeMcpCount > 0 ? { count: activeMcpCount, tone: hasMcpProblem ? "warning" : "done" } : null,
  };
}

export const HERDR_ZOOM_MIN = 0.5;
export const HERDR_ZOOM_MAX = 3;

/**
 * Normalizes Herdr's live `settings().zoom` scale factor into display percentage
 * and zoom boundary flags for the right Activity Rail indicator.
 */
export function formatRailZoomState(rawZoom) {
  const numeric = Number(rawZoom);
  const factor = Number.isFinite(numeric) && numeric > 0
    ? Math.min(HERDR_ZOOM_MAX, Math.max(HERDR_ZOOM_MIN, numeric))
    : 1;
  const percent = Math.round(factor * 100);
  const isDefault = percent === 100;
  return {
    factor,
    percent,
    label: `${percent}%`,
    isDefault,
    canZoomIn: factor < HERDR_ZOOM_MAX - 0.005,
    canZoomOut: factor > HERDR_ZOOM_MIN + 0.005,
    tooltip: isDefault
      ? "Zoom actual: 100% (proporción real 1:1)"
      : `Zoom actual: ${percent}% — clic para restablecer a 100%`,
  };
}
