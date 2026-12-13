// Dynamically suppresses Gentle Shell's duplicate TUI sidebar cards while the
// Herdr UI "Gentle Shell" side panel is active for this pane, and restores them
// immediately when the Herdr panel is closed or switched to another tab.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const HERDR_PANEL_STATE_SCHEMA = "thiscloud.herdr-panel-state/v1";
const SIDEBAR_STATE_SYM = Symbol.for("gentle-pi.experimental-sidebar.state");
const SIDEBAR_CACHE_SYM = Symbol.for("gentle-pi.experimental-sidebar.cache");
const WRAPPED_PART_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-part");
const WRAPPED_COMPACT_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-compact");
const WRAPPED_PARTS_SET_SYM = Symbol("thiscloud.herdr-tui-sync.wrapped-parts-set");
const WIDGET_KEY = "thiscloud-herdr-tui-sync";
const SUPPRESSED_CARD_KEYS = new Set(["todo", "jobs", "agents", "footer", "changes"]);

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
    return {
      schema: HERDR_PANEL_STATE_SCHEMA,
      activePanel: typeof parsed.activePanel === "string" ? parsed.activePanel : null,
      gentleShellActive: Boolean(parsed.gentleShellActive),
      activeSpaceId: typeof parsed.activeSpaceId === "string" ? parsed.activeSpaceId : null,
      panelByPane,
      panelByTerminal,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : undefined,
    };
  } catch {
    return null;
  }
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

function resolveAgentDir(env = process.env) {
  const explicit = env.PI_CODING_AGENT_DIR?.trim();
  if (explicit) return explicit;
  return path.join(os.homedir(), ".gentle-shell", "agent");
}

export function createHerdrSidebarController() {
  let suppressed = false;
  let currentTui = null;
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

  const ensureHooks = (tui) => {
    if (!tui) return;
    currentTui = tui;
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
  };

  const setSuppressed = (next) => {
    const normalized = Boolean(next);
    const changed = normalized !== suppressed;
    suppressed = normalized;
    ensureHooks(currentTui);
    if (changed) {
      bumpCacheAndRender(currentTui);
    }
  };

  const attach = (tui) => {
    ensureHooks(tui);
    if (suppressed) {
      bumpCacheAndRender(tui);
    }
  };

  const renderBottomBar = (width) => {
    ensureHooks(currentTui);
    if (!suppressed) return [];
    const state = getState(currentTui);
    const statusBar = state?.parts.get("statusbar");
    if (!statusBar || typeof statusBar.render !== "function") return [];
    try {
      return statusBar.render(width) ?? [];
    } catch {
      return [];
    }
  };

  const dispose = () => {
    suppressed = false;
    const state = getState(currentTui);
    if (state) {
      if (state.parts[WRAPPED_PARTS_SET_SYM]) {
        state.parts.set = state.parts[WRAPPED_PARTS_SET_SYM];
        delete state.parts[WRAPPED_PARTS_SET_SYM];
      }
      if (state.compactWork && Object.prototype.hasOwnProperty.call(state.compactWork, WRAPPED_COMPACT_SYM)) {
        state.compactWork = state.compactWork[WRAPPED_COMPACT_SYM];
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
    bumpCacheAndRender(currentTui);
    currentTui = null;
  };

  return {
    attach,
    setSuppressed,
    isSuppressed: () => suppressed,
    renderBottomBar,
    dispose,
  };
}

export default function thiscloudHerdrTuiSync(pi) {
  if (!isRunningInsideHerdr(process.env)) {
    return;
  }

  const agentDir = resolveAgentDir();
  const desktopDir = path.join(agentDir, "desktop");
  const statePath = path.join(desktopDir, "herdr-panel-state.json");
  const controller = createHerdrSidebarController();

  let watcher = null;
  let pollTimer = null;
  let lastMtimeMs = -1;

  const refreshFromDisk = (force = false) => {
    try {
      const stat = fs.statSync(statePath);
      if (!force && stat.mtimeMs === lastMtimeMs) return;
      lastMtimeMs = stat.mtimeMs;
      const parsed = parseHerdrPanelState(fs.readFileSync(statePath, "utf8"));
      controller.setSuppressed(isHerdrGentleShellPanelActive(parsed));
    } catch {
      if (lastMtimeMs !== 0 || force) {
        lastMtimeMs = 0;
        controller.setSuppressed(false);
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
      pollTimer = setInterval(() => refreshFromDisk(false), 500);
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

  pi.on("session_start", (_event, ctx) => {
    if (!ctx?.hasUI || typeof ctx?.ui?.setWidget !== "function") return;
    startWatching();
    ctx.ui.setWidget(
      WIDGET_KEY,
      (tui) => {
        controller.attach(tui);
        refreshFromDisk(true);
        return {
          render(width) {
            return controller.renderBottomBar(width);
          },
          invalidate() {},
          dispose() {
            stopWatching();
            controller.dispose();
          },
        };
      },
      { placement: "belowEditor" },
    );
  });

  pi.on("session_shutdown", () => {
    stopWatching();
    controller.dispose();
  });
}
