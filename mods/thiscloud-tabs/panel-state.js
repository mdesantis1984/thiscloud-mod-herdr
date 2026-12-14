export const HERDR_PANEL_STATE_SCHEMA = "thiscloud.herdr-panel-state/v1";

/**
 * Resolves the desktop state file paths read by Pi / Gentle Shell sessions.
 */
export function resolveHerdrPanelStatePaths(homeDir, rootsOverrideRaw = null) {
  const cleanHome = typeof homeDir === "string" ? homeDir.replace(/\/+$/, "") : "";
  const roots = [];
  const pushRoot = (candidate) => {
    if (typeof candidate !== "string") return;
    const trimmed = candidate.trim().replace(/\/+$/, "");
    if (!trimmed) return;
    const expanded = trimmed.startsWith("~/") && cleanHome ? `${cleanHome}${trimmed.slice(1)}` : trimmed;
    if (!roots.includes(expanded)) roots.push(expanded);
  };

  if (typeof rootsOverrideRaw === "string" && rootsOverrideRaw.trim()) {
    try {
      const parsed = JSON.parse(rootsOverrideRaw);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.roots) ? parsed.roots : [];
      for (const item of list) pushRoot(item);
    } catch {
      // Ignore malformed override JSON and keep standard defaults.
    }
  }

  if (cleanHome) {
    pushRoot(`${cleanHome}/.gentle-shell/agent`);
    pushRoot(`${cleanHome}/.pi/agent`);
  }

  return roots.map((root) => `${root}/desktop/herdr-panel-state.json`);
}

export function isGentleShellPane(pane) {
  if (!pane || typeof pane !== "object") return false;
  const key = typeof pane.program?.key === "string" ? pane.program.key.toLowerCase() : "";
  const name = typeof pane.program?.name === "string" ? pane.program.name.toLowerCase() : "";
  return key === "gentle-shell" || key === "pi" || name.includes("gentle-shell") || name.includes("gentle shell");
}

/**
 * Builds the per-pane Herdr panel state snapshot published for live Gentle Shell TUI sessions.
 */
export function buildHerdrPanelState({
  activeSpaceId = null,
  activePanel = null,
  spacesList = [],
  panesList = [],
  savedPanelsMap = {},
  composerActive = false,
  railVisible = false,
  updatedAt = new Date().toISOString(),
} = {}) {
  const tabToSpace = new Map();
  if (Array.isArray(spacesList)) {
    for (const space of spacesList) {
      if (!space || typeof space.id !== "string") continue;
      const tabs = Array.isArray(space.tabs) ? space.tabs : [];
      for (const tab of tabs) {
        if (tab && typeof tab.id === "string") {
          tabToSpace.set(tab.id, space.id);
        }
      }
    }
  }

  const panelByPane = {};
  const panelByTerminal = {};
  const composerByTerminal = {};
  if (Array.isArray(panesList)) {
    for (const pane of panesList) {
      if (!pane) continue;
      const ownerSpace = typeof pane.tab === "string" ? tabToSpace.get(pane.tab) : undefined;
      let resolved = activePanel ?? null;
      if (ownerSpace && ownerSpace === activeSpaceId) {
        resolved = activePanel ?? null;
      } else if (railVisible) {
        resolved = "gentle-shell";
      } else if (ownerSpace && savedPanelsMap && Object.prototype.hasOwnProperty.call(savedPanelsMap, ownerSpace)) {
        const stored = savedPanelsMap[ownerSpace];
        resolved = typeof stored === "string" ? stored : null;
      }
      if (typeof pane.pane === "string" && pane.pane) {
        panelByPane[pane.pane] = resolved;
      }
      const termId = typeof pane.terminal === "string" && pane.terminal
        ? pane.terminal
        : typeof pane.shown === "string" && pane.shown
          ? pane.shown
          : null;
      if (termId) {
        panelByTerminal[termId] = resolved;
        composerByTerminal[termId] = resolved === "gentle-shell" && isGentleShellPane(pane);
      }
    }
  }

  const normalizedPanel = typeof activePanel === "string" && activePanel.trim() ? activePanel.trim() : null;
  return {
    schema: HERDR_PANEL_STATE_SCHEMA,
    activePanel: normalizedPanel,
    gentleShellActive: normalizedPanel === "gentle-shell",
    composerActive: normalizedPanel === "gentle-shell" && Boolean(composerActive),
    activeSpaceId: typeof activeSpaceId === "string" && activeSpaceId ? activeSpaceId : null,
    panelByPane,
    panelByTerminal,
    composerByTerminal,
    updatedAt,
  };
}
