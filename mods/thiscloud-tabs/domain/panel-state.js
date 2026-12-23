export const HERDR_PANEL_STATE_SCHEMA = "thiscloud.herdr-panel-state/v1";
export const CLEAN_SESSION_SCREEN_SHARED_KEY = "thiscloud.session.cleanScreen.v1";

function hasLayoutNodeId(node, targetId) {
  if (!node || typeof node !== "object") return false;
  if (node.id === targetId) return true;
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      if (hasLayoutNodeId(child, targetId)) return true;
    }
  }
  return false;
}

/**
 * Hides the legacy top-right "Gentle Shell" panel toggle button in `thiscloud-tabs`
 * when the layout already renders the permanent right `activity-rail` (whose top
 * button performs the exact same drawer toggle), eliminating the duplicate control.
 */
export function shouldHideTabbarPanelButton(layoutRoot, panelId) {
  if (panelId !== "gentle-shell") return false;
  return hasLayoutNodeId(layoutRoot, "activity-rail");
}

export function isTempSandboxPath(dirPath) {
  if (typeof dirPath !== "string") return false;
  const trimmed = dirPath.trim();
  return /^\/(?:private\/)?(?:tmp|var\/tmp)(?:\/|$)/.test(trimmed);
}

/**
 * Resolves the desktop state file paths read by Pi / Gentle Shell sessions.
 *
 * When `gentle-shell-roots.json` specifies `{ "exclusive": true, "roots": [...] }`,
 * only those roots are returned (never writing into the real user home).
 * Likewise, when `appHomeDir` lives under `/tmp` or `/var/tmp` (an isolated sandbox),
 * default real-home roots are skipped automatically unless `exclusive: false` is explicit.
 */
export function resolveHerdrPanelStatePaths(
  homeDir,
  rootsOverrideRaw = null,
  launcherConfigRaw = null,
  appHomeDir = null,
) {
  const cleanHome = typeof homeDir === "string" ? homeDir.trim().replace(/\\/g, "/").replace(/\/+$/, "") : "";
  const roots = [];
  const expandRoot = (candidate) => {
    if (typeof candidate !== "string") return null;
    let trimmed = candidate.trim().replace(/\\/g, "/");
    if (!trimmed) return null;
    if (trimmed !== "/" && !/^[a-zA-Z]:\/$/.test(trimmed)) {
      trimmed = trimmed.replace(/\/+$/, "");
    }
    if (trimmed === "~" && cleanHome) return cleanHome;
    if (trimmed.startsWith("~/") && cleanHome) return `${cleanHome}${trimmed.slice(1)}`;
    if (trimmed.startsWith("/") || /^[a-zA-Z]:\//.test(trimmed)) return trimmed;
    return null;
  };
  const pushRoot = (candidate) => {
    const expanded = expandRoot(candidate);
    if (expanded && !roots.includes(expanded)) roots.push(expanded);
  };

  let exclusiveOverride = null;
  if (typeof rootsOverrideRaw === "string" && rootsOverrideRaw.trim()) {
    try {
      const parsed = JSON.parse(rootsOverrideRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && typeof parsed.exclusive === "boolean") {
        exclusiveOverride = parsed.exclusive;
      }
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.roots) ? parsed.roots : [];
      for (const item of list) pushRoot(item);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && Array.isArray(parsed.homes)) {
        for (const homeEntry of parsed.homes) {
          if (homeEntry && typeof homeEntry === "object" && typeof homeEntry.path === "string") {
            pushRoot(homeEntry.path);
          }
        }
      }
    } catch {
      // Ignore malformed override JSON and keep standard defaults.
    }
  }

  const sandboxAppHome = isTempSandboxPath(appHomeDir);
  if (exclusiveOverride === true || (sandboxAppHome && exclusiveOverride !== false)) {
    return roots.map((root) => `${root}/desktop/herdr-panel-state.json`);
  }

  if (cleanHome) {
    pushRoot(`${cleanHome}/.gentle-shell/agent`);
    pushRoot(`${cleanHome}/.pi/agent`);
  }

  if (typeof launcherConfigRaw === "string" && launcherConfigRaw.trim()) {
    try {
      const parsed = JSON.parse(launcherConfigRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (typeof parsed.home === "string") pushRoot(parsed.home);
        if (parsed.provisioned && typeof parsed.provisioned === "object" && !Array.isArray(parsed.provisioned)) {
          const entries = Object.entries(parsed.provisioned).map(([dir, meta]) => ({
            dir,
            at: typeof meta?.at === "string" ? Date.parse(meta.at) || 0 : 0,
          }));
          entries.sort((a, b) => (b.at - a.at) || (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0));
          for (const entry of entries) pushRoot(entry.dir);
        }
      }
    } catch {
      // Ignore malformed launcher config JSON cleanly.
    }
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
  cleanSessionScreen = true,
  appHome = null,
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
  const normalizedAppHome = typeof appHome === "string" && appHome.trim() ? appHome.trim() : null;
  return {
    schema: HERDR_PANEL_STATE_SCHEMA,
    ...(normalizedAppHome ? { appHome: normalizedAppHome } : {}),
    activePanel: normalizedPanel,
    gentleShellActive: normalizedPanel === "gentle-shell",
    composerActive: normalizedPanel === "gentle-shell" && Boolean(composerActive),
    activeSpaceId: typeof activeSpaceId === "string" && activeSpaceId ? activeSpaceId : null,
    panelByPane,
    panelByTerminal,
    composerByTerminal,
    cleanSessionScreen: cleanSessionScreen !== false,
    updatedAt,
  };
}
