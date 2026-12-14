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
    tooltip: "Permisos, Antigravity CLI y Engram",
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
 * Computes compact indicator badges for the right Activity Rail from live session state.
 */
export function buildRailBadges(snapshot, companion = null, fallbackMcp = []) {
  const changesCount = Array.isArray(snapshot?.changes?.files) ? snapshot.changes.files.length : 0;
  const todoItems = Array.isArray(snapshot?.todo?.items) ? snapshot.todo.items : [];
  const activeTodosCount = todoItems.filter((it) => it && it.status !== "completed" && it.status !== "done").length;

  const runningAgents = Array.isArray(snapshot?.agents?.items)
    ? snapshot.agents.items.filter((a) => a && (a.status === "running" || a.status === "working")).length
    : 0;
  const bridgeActive = Boolean(companion?.streaming || companion?.active);

  const compMcp = Array.isArray(companion?.mcpServers) ? companion.mcpServers : [];
  const activeMcpCount = compMcp.length > 0
    ? compMcp.filter((m) => m && m.enabled !== false).length
    : (Array.isArray(fallbackMcp) ? fallbackMcp.filter((m) => m && m.enabled !== false).length : 0);

  return {
    changes: changesCount > 0 ? { count: changesCount, tone: "warning" } : null,
    todos: activeTodosCount > 0 ? { count: activeTodosCount, tone: "accent" } : null,
    agents: runningAgents > 0 || bridgeActive ? { count: Math.max(1, runningAgents), tone: "done" } : null,
    mcp: activeMcpCount > 0 ? { count: activeMcpCount, tone: "done" } : null,
  };
}
