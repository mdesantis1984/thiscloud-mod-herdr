import { readdir } from "fs/promises";
import { View, div, svg, image, PathBuilder, Background } from "gpui-kit";
import { Button, Input, InputState, h_flex, v_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, checking, exec, knownAgents, keys, run, openOverlay, closeOverlay, props, theme, window, shared, setShared, layout, settings, home, appHome, readTextFile, writeTextFile } from "herdr";
import { SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, railWidth, sidebarMode, sidebarWidthKey, resizeSidebar, rememberWidth, toggleSidebar, hideSidebar, showSidebar } from "./ui/sidebar.js";
import { CLEAN_SESSION_SCREEN_SHARED_KEY, buildHerdrPanelState, buildRemotePanelStateSyncCommand, computePanelSyncInputSignature, isGentleShellPane, resolveHerdrPanelStatePaths, shouldHideTabbarPanelButton } from "./domain/panel-state.js";
import { TYPOGRAPHY_PREFS_SHARED_KEY, resolveTabsTypography } from "./ui/typography.js";
import {
  NEW_MENU_HOMES_SHARED_KEY,
  collectCandidateHomePaths,
  buildWrapperCandidates,
  buildWrapperProbeCommand,
  parseWrapperProbeOutput,
  buildAgentHomesCatalog,
  mergeNewMenuAgents,
  upsertCustomHomeInRootsJson,
  removeCustomHomeFromRootsJson,
} from "./domain/new-menu-model.js";
import {
  computeProgramInkTheme,
  formatPaneFolder,
  isPaneHeaderProps,
  resolvePaneDisplayName,
} from "./domain/pane-header.js";

const KNOWN_AGENTS_SHARED_KEY = "new-menu.agents";

function formatShortcut(keysText, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = (text) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

  return (keysText ?? "").split(/\p{White_Space}+/u).filter(Boolean).map((stroke) => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i += 1;
      } else {
        return stroke;
      }
    }
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find((mod) => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const labelText = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter((mod) => held.has(mod)).map((mod) => labels[mod]), labelText].join(mac ? "" : " ");
  }).join(", ");
}

function globalShortcut(actionName) {
  const binding = keys().find((b) => b.section === "global" && b.action === actionName);
  return formatShortcut(binding?.keys, window()?.platform === "macos");
}

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
const TAB_HEIGHT = 35;

const PANEL_DEFS = [
  { id: "gentle-shell", label: "Gentle Shell", icon: "mods/thiscloud-tabs/gentle-shell.svg", width: 112 },
];

function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

function inkOn(hex) {
  const lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  const [r, g, b] = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16)));
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? "#000000" : "#ffffff";
}

function mix(background, foreground, weight) {
  return "#" + [1, 3, 5].map(i => {
    const base = parseInt(background.slice(i, i + 2), 16);
    const ink = parseInt(foreground.slice(i, i + 2), 16);
    return Math.round(base + (ink - base) * weight).toString(16).padStart(2, "0");
  }).join("");
}

function shownPanel(panel, body) {
  return panel && !panel.hidden ? body?.active ?? null : null;
}

let CACHED_SAVED_PANELS_RAW = null;
let CACHED_SAVED_PANELS_OBJ = {};

function savedPanels() {
  try {
    const raw = localStorage.getItem("panels") ?? "{}";
    if (raw === CACHED_SAVED_PANELS_RAW) return CACHED_SAVED_PANELS_OBJ;
    const panels = JSON.parse(raw);
    if (panels && typeof panels === "object" && !Array.isArray(panels)) {
      CACHED_SAVED_PANELS_RAW = raw;
      CACHED_SAVED_PANELS_OBJ = panels;
      return panels;
    }
  } catch {}
  return {};
}

function resolveEnabledPanels() {
  return shared("thiscloud.panels.gentle-shell") === false ? [] : ["gentle-shell"];
}

export default class ThiscloudTabs extends View {
  init(_props, cx) {
    if (isPaneHeaderProps(props())) {
      this.paneHeaderMode = true;
      this.paneHovered = false;
      return;
    }
    if (props()?.newMenu) {
      const machine = spaces().find((s) => s.active)?.machine ?? null;
      const where = machine ?? "";
      this.newMenu = {
        machine,
        where,
        agents: shared(KNOWN_AGENTS_SHARED_KEY)?.[where] ?? [],
        homes: machine ? [] : (shared(NEW_MENU_HOMES_SHARED_KEY)?.[where] ?? []),
        failed: false,
        adding: false,
        runtime: "gentle-shell",
        error: null,
        saving: false,
        pathInput: InputState.new({ placeholder: "~/.gentle-shell-work/agent" }),
        labelInput: InputState.new({ placeholder: "Nombre (opcional, ej. Trabajo)" }),
        commandInput: InputState.new({ placeholder: "Comando/alias (opcional, ej. gs-work)" }),
        focus: cx.focus_handle(),
      };
      this.newMenu.focus.focus();
      if (!checking()) {
        this.refreshNewMenu(cx);
      }
      return;
    }
    if (props()?.hidden) {
      this.menu = { ids: props().hidden, at: 0, focus: cx.focus_handle(), scroll: ScrollHandle.new() };
      this.menu.focus.focus();
      return;
    }
    this.pressed = null;
    this.measuring = null;
    this.pendingTimer = null;
    this.scroll = ScrollHandle.new();
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    this.shown = [];
    this.widths = new Map();
    this.edges = { left: [], right: [] };
    this.lastPanelStateSig = null;
    if (!checking()) {
      this.warmUpNewMenuHomes(cx);
    }
  }

  close() {
    this.measuring?.cancel?.();
    this.measuring = null;
    this.pendingTimer?.cancel?.();
    this.pendingTimer = null;
  }

  measure(cx) {
    if (!this.shown.length || this.measuring) return;
    this.measuring = cx.timer.after(30, cx => {
      this.measuring = null;
      const next = this.hidden(), key = e => `${e.left}|${e.right}`;
      if (key(next) !== key(this.edges)) { this.edges = next; cx.notify(); }
    });
  }

  hidden() {
    const off = this.scroll.offset().x, view = this.scroll.viewport_size().width;
    const left = [], right = [];
    if (view <= 0) return { left, right };
    let x = 0;
    for (const { id } of this.shown) {
      const w = this.widths.get(id);
      if (w === undefined) return this.edges;
      if (x < off - 1) left.unshift(id);
      else if (x + w > off + view + 1) right.push(id);
      x += w;
    }
    return { left, right };
  }

  savePanel(space, value) {
    const panels = savedPanels();
    if (checking() || panels[space] === value) return;
    const next = { ...panels, [space]: value };
    const raw = JSON.stringify(next);
    CACHED_SAVED_PANELS_RAW = raw;
    CACHED_SAVED_PANELS_OBJ = next;
    localStorage.setItem("panels", raw);
  }

  showPanel(value, cx) {
    const pending = { want: value };
    this.pending = pending;
    this.pendingTimer?.cancel?.();
    this.pendingTimer = cx.timer.after(1000, cx => {
      this.pendingTimer = null;
      if (this.pending !== pending) return;
      this.pending = null;
      cx.notify();
    });
    if (value) {
      run("layout.select", { stack: "panel-body", child: value });
      run("layout.show", { id: "panel" });
    } else {
      run("layout.hide", { id: "panel" });
    }
  }

  choosePanel(space, value, cx) {
    if (space) this.savePanel(space.id, value);
    this.showPanel(value, cx);
    const allPanes = panes();
    const activeTabId = space?.tabs?.find((t) => t.active)?.id;
    const onTab = allPanes.filter((p) => p.tab === activeTabId);
    const activePane = onTab.find((p) => p.active || p.focused) ?? onTab[0] ?? null;
    const railNode = findNode(layout(), "activity-rail");
    const railVisible = Boolean(railNode && !railNode.hidden && resolveEnabledPanels().includes("gentle-shell"));
    const effectivePanel = value === "gentle-shell" || railVisible ? "gentle-shell" : value;
    const composerOn = effectivePanel === "gentle-shell" && isGentleShellPane(activePane);
    run(composerOn ? "layout.show" : "layout.hide", { id: "composer" });
    this.publishPanelState(space, effectivePanel, allPanes, composerOn, cx, railVisible);
  }

  publishPanelState(space, activePanel, allPanes, composerActive, cx, railVisible = false) {
    if (checking()) return;
    const allSpaces = spaces();
    const effectivePanes = allPanes ?? panes();
    const savedMap = savedPanels();
    const cleanScreen = shared(CLEAN_SESSION_SCREEN_SHARED_KEY) !== false;
    const fastInputSig = computePanelSyncInputSignature({
      activeSpaceId: space?.id ?? null,
      activePanel,
      composerActive: Boolean(composerActive),
      railVisible: Boolean(railVisible),
      cleanSessionScreen: cleanScreen,
      savedPanelsMap: savedMap,
      spacesList: allSpaces,
      panesList: effectivePanes,
    });
    if (fastInputSig === this.lastPanelSyncInputSig) return;
    this.lastPanelSyncInputSig = fastInputSig;
    const homeDir = home();
    const appHomeDir = appHome();
    const payload = buildHerdrPanelState({
      activeSpaceId: space?.id ?? null,
      activePanel,
      spacesList: allSpaces,
      panesList: effectivePanes,
      savedPanelsMap: savedMap,
      composerActive: Boolean(composerActive),
      railVisible: Boolean(railVisible),
      cleanSessionScreen: cleanScreen,
      appHome: appHomeDir,
    });
    const remoteMachines = [...new Set(
      (Array.isArray(allSpaces) ? allSpaces : [])
        .map((s) => (typeof s?.machine === "string" && s.machine.trim() ? s.machine.trim() : null))
        .filter(Boolean),
    )];
    const remotePayloads = remoteMachines.map((machine) => ({
      machine,
      payload: buildHerdrPanelState({
        activeSpaceId: space?.id ?? null,
        activePanel,
        spacesList: allSpaces,
        panesList: effectivePanes,
        savedPanelsMap: savedMap,
        composerActive: Boolean(composerActive),
        railVisible: Boolean(railVisible),
        cleanSessionScreen: cleanScreen,
        machineFilter: machine,
      }),
    }));
    const localSig = JSON.stringify({
      activePanel: payload.activePanel,
      gentleShellActive: payload.gentleShellActive,
      composerActive: payload.composerActive,
      activeSpaceId: payload.activeSpaceId,
      panelByPane: payload.panelByPane,
      panelByTerminal: payload.panelByTerminal,
      composerByTerminal: payload.composerByTerminal,
      cleanSessionScreen: payload.cleanSessionScreen,
    });
    const localChanged = localSig !== this.lastPanelStateSig;
    if (!(this.lastRemotePanelStateSigByMachine instanceof Map)) {
      this.lastRemotePanelStateSigByMachine = new Map();
    }
    if (!(this.remotePanelSyncInFlight instanceof Set)) {
      this.remotePanelSyncInFlight = new Set();
    }
    const dirtyRemotes = [];
    for (const item of remotePayloads) {
      const rSig = JSON.stringify({
        activePanel: item.payload.activePanel,
        composerActive: item.payload.composerActive,
        panelByPane: item.payload.panelByPane,
        panelByTerminal: item.payload.panelByTerminal,
        composerByTerminal: item.payload.composerByTerminal,
        cleanSessionScreen: item.payload.cleanSessionScreen,
      });
      if (
        this.lastRemotePanelStateSigByMachine.get(item.machine) !== rSig
        && !this.remotePanelSyncInFlight.has(item.machine)
      ) {
        dirtyRemotes.push({ machine: item.machine, payload: item.payload, sig: rSig });
      }
    }
    if (!localChanged && dirtyRemotes.length === 0) return;
    if (localChanged) this.lastPanelStateSig = localSig;

    const serialized = `${JSON.stringify(payload)}\n`;
    cx.spawn(async () => {
      const tasks = [];
      if (localChanged) {
        tasks.push((async () => {
          const cleanHome = typeof homeDir === "string" ? homeDir.replace(/[\\/]+$/, "") : "";
          const [rootsOverride, launcherConfig] = await Promise.all([
            readTextFile(`${appHomeDir}/gentle-shell-roots.json`).catch(() => null),
            cleanHome ? readTextFile(`${cleanHome}/.gentle-shell/config.json`).catch(() => null) : null,
          ]);
          const targets = resolveHerdrPanelStatePaths(homeDir, rootsOverride, launcherConfig, appHomeDir);
          await Promise.all(
            targets.map(async (target) => {
              const agentRoot = target.replace(/\/desktop\/herdr-panel-state\.json$/, "");
              let exists = false;
              try {
                await readdir(agentRoot);
                exists = true;
              } catch {
                exists = false;
              }
              if (!exists) return;
              for (let attempt = 0; attempt < 2; attempt += 1) {
                let current = null;
                try {
                  current = await readTextFile(target);
                } catch {
                  current = null;
                }
                try {
                  await writeTextFile(target, serialized, current);
                  return;
                } catch {
                  // Retry once if another writer updated the snapshot concurrently.
                }
              }
            }),
          );
        })());
      }
      for (const { machine, payload: rp, sig: rSig } of dirtyRemotes) {
        this.remotePanelSyncInFlight.add(machine);
        tasks.push((async () => {
          try {
            const cmd = buildRemotePanelStateSyncCommand(`${JSON.stringify(rp)}\n`);
            const res = await exec(cmd.command, cmd.args, { on: machine, timeout: 5000 }).catch(() => null);
            if (res && res.code === 0) {
              this.lastRemotePanelStateSigByMachine.set(machine, rSig);
            }
          } finally {
            this.remotePanelSyncInFlight.delete(machine);
          }
        })());
      }
      await Promise.all(tasks);
    });
  }

  syncSidebar(sidebar) {
    const previous = this.sidebarMode;
    const mode = this.sidebarMode = sidebarMode();
    if (!sidebar) return;

    const width = sidebar.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
    if (mode === "hide" && !expanded(width) && (previous === "rail" || sidebar.hidden)) {
      if (previous === "rail" && !sidebar.hidden) hideSidebar();
      const remembered = shared(sidebarWidthKey());
      resizeSidebar(expanded(remembered) ? remembered : DEFAULT_SIDEBAR_WIDTH);
    } else if (mode === "rail" && previous === "hide" && sidebar.hidden) {
      resizeSidebar(railWidth());
      showSidebar();
    }
  }

  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  syncPanel(space, panel, body, enabled, cx) {
    if (!space || !panel) return;
    const now = shownPanel(panel, body);
    const stored = savedPanels()[space.id];
    if (space.id !== this.space) {
      const switching = this.space !== undefined;
      this.space = space.id;
      this.pending = null;
      const want = enabled.includes(stored) ? stored : null;
      if (switching && want !== now) {
        this.showPanel(want, cx);
        return;
      }
    }
    if (this.pending && this.pending.want !== now) return;
    this.pending = null;
    if (now && !enabled.includes(now) && enabled.includes("gentle-shell")) {
      this.showPanel("gentle-shell", cx);
      return;
    }
    if (now !== null || typeof stored !== "string" || enabled.includes(stored)) {
      this.savePanel(space.id, now);
    }
    const allPanes = panes();
    const activeTabId = space?.tabs?.find((t) => t.active)?.id;
    const onTab = allPanes.filter((p) => p.tab === activeTabId);
    const activePane = onTab.find((p) => p.active || p.focused) ?? onTab[0] ?? null;
    const railNode = findNode(layout(), "activity-rail");
    const railVisible = Boolean(railNode && !railNode.hidden && enabled.includes("gentle-shell"));
    const effectivePanel = now === "gentle-shell" || railVisible ? "gentle-shell" : now;
    const composerOn = effectivePanel === "gentle-shell" && isGentleShellPane(activePane);
    const composerNode = findNode(layout(), "composer");
    if (composerNode && Boolean(composerNode.hidden) === composerOn) {
      run(composerOn ? "layout.show" : "layout.hide", { id: "composer" });
    }
    this.publishPanelState(space, effectivePanel, allPanes, composerOn, cx, railVisible);
  }

  async discoverLocalAgentHomes(knownAgentsList = []) {
    const homeDir = home();
    const appHomeDir = appHome();
    const cleanHome = typeof homeDir === "string" ? homeDir.replace(/\/+$/, "") : "";
    const [rootsOverrideRaw, launcherConfigRaw, homeDirEntries] = await Promise.all([
      readTextFile(`${appHomeDir}/gentle-shell-roots.json`).catch(() => null),
      cleanHome ? readTextFile(`${cleanHome}/.gentle-shell/config.json`).catch(() => null) : null,
      cleanHome ? readdir(cleanHome).catch(() => []) : [],
    ]);

    const candidates = collectCandidateHomePaths({
      homeDir: cleanHome,
      launcherConfigRaw,
      rootsOverrideRaw,
      homeDirEntries,
    });

    const existingDirs = new Set();
    const existingGentleAiDirs = new Set();
    await Promise.all(
      candidates.map(async (c) => {
        try {
          await readdir(c.path);
          existingDirs.add(c.path);
        } catch {
          // Directory does not exist or is unreadable.
        }
        if (c.gentleAiDir) {
          try {
            await readdir(c.gentleAiDir);
            existingGentleAiDirs.add(c.gentleAiDir);
          } catch {
            // Optional gentle-ai companion dir absent.
          }
        }
      }),
    );

    const wrapperCandidates = [...new Set(candidates.flatMap((c) => buildWrapperCandidates(c)))];
    const isWindowsHost = /^[a-zA-Z]:[\\/]/.test(String(cleanHome ?? "")) || window()?.platform === "windows";
    const probe = buildWrapperProbeCommand(wrapperCandidates, { isWindows: isWindowsHost });
    let probeRes = null;
    try {
      probeRes = await exec(probe.command, probe.args, { timeout: 3000 });
    } catch {
      probeRes = null;
    }
    const parsedProbe = parseWrapperProbeOutput(probeRes?.stdout ?? "");
    const gentleShellInstalled = parsedProbe.gentleShellInstalled;
    const piInstalled = parsedProbe.piInstalled || knownAgentsList.some((a) => a?.key === "pi" && a?.installed);
    const shellBin = parsedProbe.shellBin;
    const shellWrappers = parsedProbe.shellWrappers;

    return buildAgentHomesCatalog({
      homeDir: cleanHome,
      launcherConfigRaw,
      rootsOverrideRaw,
      homeDirEntries,
      existingDirs,
      existingGentleAiDirs,
      installedBinaries: { gentleShell: gentleShellInstalled, pi: piInstalled },
      shellWrappers,
      shellBin,
    });
  }

  warmUpNewMenuHomes(cx) {
    if (checking()) return;
    const existing = shared(NEW_MENU_HOMES_SHARED_KEY)?.[""];
    if (Array.isArray(existing) && existing.length > 0) return;
    cx.spawn(async () => {
      try {
        const known = shared(KNOWN_AGENTS_SHARED_KEY)?.[""] ?? [];
        const homes = await this.discoverLocalAgentHomes(Array.isArray(known) ? known : []);
        if (Array.isArray(homes) && homes.length > 0) {
          setShared(NEW_MENU_HOMES_SHARED_KEY, { ...(shared(NEW_MENU_HOMES_SHARED_KEY) ?? {}), "": homes });
        }
      } catch {
        // Non-fatal cold-start warm-up failure.
      }
    });
  }

  refreshNewMenu(cx) {
    const nm = this.newMenu;
    if (!nm || checking()) return;

    cx.spawn(async (innerCx) => {
      try {
        const fetchedAgents = await knownAgents({ on: nm.machine });
        nm.agents = Array.isArray(fetchedAgents) ? fetchedAgents : [];
        nm.failed = false;
        setShared(KNOWN_AGENTS_SHARED_KEY, { ...(shared(KNOWN_AGENTS_SHARED_KEY) ?? {}), [nm.where]: nm.agents });
      } catch {
        nm.failed = true;
      }
      innerCx.notify();

      if (nm.machine) {
        nm.homes = [];
        innerCx.notify();
        return;
      }

      try {
        const homes = await this.discoverLocalAgentHomes(nm.agents);
        nm.homes = homes;
        setShared(NEW_MENU_HOMES_SHARED_KEY, { ...(shared(NEW_MENU_HOMES_SHARED_KEY) ?? {}), [nm.where]: homes });
        innerCx.notify();
      } catch {
        // Keep cached homes if discovery hits an unexpected error.
      }
    });
  }

  saveCustomNewMenuHome(cx) {
    const nm = this.newMenu;
    if (!nm || nm.saving || checking()) return;
    const homeDir = home();
    const rootsPath = `${appHome()}/gentle-shell-roots.json`;
    const input = {
      path: nm.pathInput.get_value(),
      label: nm.labelInput.get_value(),
      command: nm.commandInput.get_value(),
      runtime: nm.runtime,
    };
    nm.saving = true;
    nm.error = null;
    cx.notify();

    cx.spawn(async (innerCx) => {
      try {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const current = await readTextFile(rootsPath).catch(() => null);
          const updated = upsertCustomHomeInRootsJson(current, input, homeDir);
          if (!updated.ok) {
            nm.error = updated.error;
            nm.saving = false;
            innerCx.notify();
            return;
          }
          try {
            await writeTextFile(rootsPath, updated.json, current);
            nm.adding = false;
            nm.saving = false;
            nm.error = null;
            nm.pathInput.set_value("");
            nm.labelInput.set_value("");
            nm.commandInput.set_value("");
            nm.focus.focus();
            this.refreshNewMenu(innerCx);
            innerCx.notify();
            return;
          } catch {
            // Retry once on CAS conflict.
          }
        }
        nm.error = "No se pudo guardar en gentle-shell-roots.json.";
      } finally {
        nm.saving = false;
        innerCx.notify();
      }
    });
  }

  removeCustomNewMenuHome(targetPath, cx) {
    const nm = this.newMenu;
    if (!nm || checking() || !targetPath) return;
    const homeDir = home();
    const rootsPath = `${appHome()}/gentle-shell-roots.json`;
    cx.spawn(async (innerCx) => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const current = await readTextFile(rootsPath).catch(() => null);
        const updated = removeCustomHomeFromRootsJson(current, targetPath, homeDir);
        if (!updated.ok) return;
        try {
          await writeTextFile(rootsPath, updated.json, current);
          this.refreshNewMenu(innerCx);
          return;
        } catch {
          // Retry once on CAS conflict.
        }
      }
    });
  }

  renderNewMenu(t, typo, cx) {
    const nm = this.newMenu;
    const sz = typo.sz;
    const space = spaces().find((s) => s.active);
    const close = () => closeOverlay(props().overlay);
    const startAgent = (agent) => run("tab.new", { space: space?.id, argv: agent.run });
    const merged = mergeNewMenuAgents(nm.homes, nm.agents);
    const installed = merged.installed;
    const choices = nm.failed && nm.homes.length === 0 ? installed : merged.choices;

    const row = (id, icon, name, action, hint = "", enabled = true, extra = {}) =>
      h_flex()
        .id(id)
        .h(31)
        .px(9)
        .gap(10)
        .rounded(7)
        .items_center()
        .flex_none()
        .text_color(enabled ? t.foreground : t.dim)
        .when(Boolean(extra.tooltip), (el) => el.tooltip(extra.tooltip))
        .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.selected)))
        .on_click(() => {
          if (enabled) {
            close();
            action();
          }
        })
        .child(icon)
        .child(div().flex_1().min_w(0).truncate().child(name))
        .when(Boolean(extra.onRemove), (el) =>
          el.child(
            div()
              .id(`${id}-rm`)
              .size(18)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(4)
              .text_size(sz(11))
              .text_color(t.dim)
              .cursor_pointer()
              .tooltip("Quitar home personalizado")
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_mouse_down("left", (_e, innerCx) => innerCx.stop_propagation())
              .on_click((_e, innerCx) => {
                innerCx.stop_propagation();
                extra.onRemove(innerCx);
              })
              .child("×"),
          ),
        )
        .child(div().flex_none().text_size(sz(11)).text_color(t.dim).child(hint));

    if (nm.adding) {
      const runtimePill = (value, labelText) => {
        const active = nm.runtime === value;
        return div()
          .id(`add-home-rt-${value}`)
          .px(8)
          .py(3)
          .rounded(6)
          .cursor_pointer()
          .text_size(sz(11.5))
          .font_medium()
          .bg(active ? t.selected : t.raised)
          .text_color(active ? t.foreground : t.muted)
          .hover((s) => s.bg(t.selected).text_color(t.foreground))
          .on_click((_e, innerCx) => {
            nm.runtime = value;
            innerCx.notify();
          })
          .child(labelText);
      };

      const field = (id, labelText, inputState) =>
        v_flex()
          .gap(3)
          .child(div().text_size(sz(11)).text_color(t.muted).child(labelText))
          .child(
            h_flex()
              .id(id)
              .h(28)
              .px(7)
              .rounded(6)
              .border(1)
              .border_color(t.border)
              .bg(t.background)
              .items_center()
              .child(
                Input.new(inputState)
                  .flex_1()
                  .min_w(0)
                  .when(Boolean(typo.uiFont), (el) => el.font_family(typo.uiFont))
                  .text_size(sz(12)),
              ),
          );

      return v_flex()
        .id("new-menu-add-home")
        .w_full()
        .bg(t.popover)
        .p(10)
        .gap(8)
        .when(Boolean(typo.uiFont), (el) => el.font_family(typo.uiFont))
        .text_size(sz(12.5))
        .on_key_down((e, innerCx) => {
          if (e.key === "escape") {
            nm.adding = false;
            nm.error = null;
            nm.focus.focus();
            innerCx.stop_propagation();
            innerCx.notify();
          } else if (e.key === "enter") {
            innerCx.stop_propagation();
            this.saveCustomNewMenuHome(innerCx);
          }
        })
        .child(
          h_flex()
            .items_center()
            .justify_between()
            .child(div().font_semibold().text_size(sz(12.5)).text_color(t.foreground).child("Agregar home de agente"))
            .child(
              div()
                .id("add-home-back")
                .px(6)
                .py(2)
                .rounded(5)
                .cursor_pointer()
                .text_size(sz(11))
                .text_color(t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_click((_e, innerCx) => {
                  nm.adding = false;
                  nm.error = null;
                  nm.focus.focus();
                  innerCx.notify();
                })
                .child("Volver"),
            ),
        )
        .child(
          h_flex()
            .gap(6)
            .child(runtimePill("gentle-shell", "Gentle Shell"))
            .child(runtimePill("pi", "Pi")),
        )
        .child(field("add-home-path", "Ruta del directorio agent", nm.pathInput))
        .child(field("add-home-label", "Nombre visible (opcional)", nm.labelInput))
        .child(field("add-home-cmd", "Comando o alias de shell (opcional)", nm.commandInput))
        .when(Boolean(nm.error), (el) =>
          el.child(div().text_size(sz(11)).text_color(t.blocked ?? t.accent).child(nm.error)),
        )
        .child(
          h_flex()
            .gap(6)
            .justify_end()
            .pt(2)
            .child(
              div()
                .id("add-home-cancel")
                .px(10)
                .py(5)
                .rounded(6)
                .cursor_pointer()
                .text_size(sz(12))
                .bg(t.raised)
                .text_color(t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_click((_e, innerCx) => {
                  nm.adding = false;
                  nm.error = null;
                  nm.focus.focus();
                  innerCx.notify();
                })
                .child("Cancelar"),
            )
            .child(
              div()
                .id("add-home-save")
                .px(10)
                .py(5)
                .rounded(6)
                .cursor_pointer()
                .text_size(sz(12))
                .font_medium()
                .bg(t.selected)
                .text_color(t.foreground)
                .hover((s) => s.bg(t.accent).text_color(inkOn(t.accent ?? "#e05697")))
                .on_click((_e, innerCx) => this.saveCustomNewMenuHome(innerCx))
                .child(nm.saving ? "Guardando…" : "Guardar"),
            ),
        );
    }

    const menuHeight = Math.min(520, 198 + Math.max(1, choices.length + (nm.failed && choices.length === 0 ? 1 : 0)) * 31);

    return v_flex()
      .min_h(0)
      .w_full()
      .h(menuHeight)
      .bg(t.popover)
      .p(5)
      .when(Boolean(typo.uiFont), (el) => el.font_family(typo.uiFont))
      .text_size(sz(12.8))
      .id("new-menu")
      .track_focus(nm.focus)
      .on_key_down((e, innerCx) => {
        if (e.key === "escape") {
          close();
          innerCx.stop_propagation();
          return;
        }
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        const agent = /^[1-9]$/.test(e.key) ? installed[Number(e.key) - 1] : null;
        if (!agent) return;
        close();
        startAgent(agent);
      })
      .child(
        row(
          "terminal",
          svg("icons/shell.svg").size(14),
          "Terminal",
          () => run("tab.new", { space: space?.id }),
          globalShortcut("tab.new"),
        ),
      )
      .child(
        h_flex()
          .px(9)
          .pt(8)
          .pb(4)
          .items_center()
          .justify_between()
          .child(div().text_size(sz(11)).text_color(t.dim).child("Start an agent"))
          .when(!nm.machine, (el) =>
            el.child(
              div()
                .id("new-menu-add-home-btn")
                .px(6)
                .py(1)
                .rounded(5)
                .cursor_pointer()
                .text_size(sz(10.5))
                .text_color(t.muted)
                .hover((s) => s.bg(t.selected).text_color(t.foreground))
                .tooltip("Agregar un home personalizado de Gentle Shell o Pi")
                .on_click((_e, innerCx) => {
                  nm.adding = true;
                  nm.error = null;
                  innerCx.notify();
                })
                .child("+ Home"),
            ),
          ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .children(
            choices.map((a, i) =>
              row(
                `agent-${i}-${a.key}`,
                a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14),
                a.name,
                () => startAgent(a),
                a.installed ? (i < 9 ? String(i + 1) : "") : "not installed",
                a.installed,
                {
                  tooltip: a.hintPath
                    ? `${a.name} · ${a.hintPath}${a.wrapper ? ` (${a.wrapper})` : ""}`
                    : null,
                  onRemove: a.isCustom ? (innerCx) => this.removeCustomNewMenuHome(a.path, innerCx) : null,
                },
              ),
            ),
          )
          .when(nm.failed && choices.length === 0, (el) =>
            el.child(div().px(9).py(6).text_color(t.dim).child("Could not check installed agents")),
          )
          .when(!nm.failed && choices.length === 0, (el) =>
            el.child(div().px(9).py(6).text_color(t.dim).child("Checking installed agents…")),
          ),
      )
      .child(div().h(1).mx(4).my(5).bg(t.border))
      .child(row("space", div().w(14).child("+"), "New space", () => run("space.new"), globalShortcut("space.new")))
      .child(
        row(
          "worktree",
          svg("mods/workspace-chrome/branch.svg").size(14),
          "New worktree…",
          () => openOverlay({ mod: "worktree", kind: "dialog", width: 460, height: 280, props: { space: space?.id, folder: panes().find((p) => p.focused)?.cwd, action: "new" } }),
          "",
          Boolean(space),
        ),
      )
      .child(
        row(
          "worktree-open",
          svg("mods/workspace-chrome/branch.svg").size(14),
          "Open worktree…",
          () => openOverlay({ mod: "worktree", kind: "dialog", width: 560, height: 480, props: { space: space?.id, folder: panes().find((p) => p.focused)?.cwd, action: "open" } }),
          "",
          Boolean(space),
        ),
      );
  }

  renderMenu(t, typo) {
    const close = () => closeOverlay(props().overlay);
    const allPanes = panes();
    const tabs = (spaces().find(s => s.active)?.tabs ?? []).filter(tab => this.menu.ids.includes(tab.id));
    const pick = tab => { close(); run("tab.select", { id: tab.id }); };
    const sz = typo.sz;
    return v_flex().id("hidden-tabs").track_focus(this.menu.focus).w_full().min_h(0).p(5).bg(t.popover)
      .when(Boolean(typo.uiFont), el => el.font_family(typo.uiFont))
      .text_size(sz(12.8))
      .when(tabs.length > 9, el => el.h(300).overflow_y_scrollbar().mode("hover").track_scroll(this.menu.scroll))
      .on_key_down((e, cx) => {
        if (e.key === "escape") close();
        else if ((e.key === "up" || e.key === "down") && tabs.length) {
          this.menu.at = (this.menu.at + (e.key === "down" ? 1 : tabs.length - 1)) % tabs.length;
          if (tabs.length > 9) this.menu.scroll.scroll_to_item(this.menu.at);
        }
        else if (e.key === "enter") { if (tabs[this.menu.at]) pick(tabs[this.menu.at]); }
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(tabs.map((tab, i) => {
        const lead = allPanes.find(p => p.tab === tab.id && p.program?.agent) ?? allPanes.find(p => p.tab === tab.id);
        const program = lead?.program;
        return h_flex().id(`hidden-tab-${tab.id}`).h(31).px(8).gap(9).rounded(7).items_center().flex_none()
          .text_color(t.foreground).when(i === this.menu.at, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).cursor_pointer()
          .on_click(() => pick(tab))
          .child(div().size(16).flex_none().when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(16).text_color(t.muted) : image(program.icon).size(16))))
          .child(div().flex_1().min_w(0).truncate().child(label(tab, lead)))
          .when(tab.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working)))
          .when(tab.status === "blocked" || tab.status === "done", el => el.child(div().size(6).rounded(3).flex_none().bg(t[tab.status])));
      }));
  }

  paneHeaderButton(t, id, iconName, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/pane/${iconName}.svg`).size(14));
  }

  renderPaneHeader(base, typo) {
    const pane = props()?.pane;
    const all = panes();
    const p = all.find((item) => item.pane === pane);
    if (!p) return div();
    const background = p.program_background;
    const t = background ? computeProgramInkTheme(base, background) : base;
    const name = resolvePaneDisplayName(p);
    const pic = p.program?.icon
      ? (p.program.tint
        ? svg(p.program.icon).size(14).flex_none().text_color(p.focused ? t.foreground : t.dim)
        : image(p.program.icon).w(14).h(14).flex_none())
      : null;
    const st = p.status;
    const folderLabel = formatPaneFolder(p.cwd, home());
    const sz = typo.sz;
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(14)
      .gap(8)
      .items_center()
      .when(Boolean(typo.uiFont), (el) => el.font_family(typo.uiFont))
      .when(!background, (el) => el.bg(t.background))
      .text_size(sz(12.5))
      .on_hover((hovered, cx) => {
        this.paneHovered = hovered;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(div().flex_none().opacity(p.focused || background ? 1 : 0.6).child(pic)))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(p.focused ? t.foreground : t.muted).child(name))
      .when(p.zoomed, (el) =>
        el.child(
          h_flex()
            .id(`ph-zoomed-${pane}`)
            .flex_none()
            .h(20)
            .px(7)
            .gap(5)
            .items_center()
            .rounded(6)
            .bg(t.accent + "24")
            .text_size(sz(11))
            .font_medium()
            .text_color(t.accent)
            .cursor_pointer()
            .hover((s) => s.bg(t.accent + "38"))
            .tooltip("Show all panes")
            .on_click((_e, cx) => {
              cx.stop_propagation();
              run("pane.zoom", { pane });
            })
            .child(svg("mods/pane/unzoom.svg").size(12))
            .child(`Zoomed · ${all.filter((o) => o.tab === p.tab).length} panes`),
        ),
      )
      .child(div().flex_1().truncate().text_color(t.dim).child(p.branch ? `${folderLabel} · ${p.branch}` : folderLabel))
      .when(st === "working", (el) =>
        el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working)),
      )
      .when(st === "blocked", (el) =>
        el.child(
          div()
            .flex_none()
            .px(6)
            .h(18)
            .flex()
            .items_center()
            .rounded(5)
            .bg(t.blocked + "26")
            .text_size(sz(10.5))
            .font_semibold()
            .text_color(t.blocked)
            .child("Needs you"),
        ),
      )
      .when(st === "done", (el) => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.paneHovered, (el) =>
        el
          .child(this.paneHeaderButton(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
          .child(this.paneHeaderButton(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
          .child(this.paneHeaderButton(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
          .child(this.paneHeaderButton(t, `ph-x-${pane}`, "close", "pane.close", { pane })),
      );
  }

  render(cx) {
    const t = theme();
    const typo = resolveTabsTypography(shared(TYPOGRAPHY_PREFS_SHARED_KEY), settings());
    const sz = typo.sz;
    if (this.paneHeaderMode || isPaneHeaderProps(props())) return this.renderPaneHeader(t, typo);
    if (this.newMenu) return this.renderNewMenu(t, typo, cx);
    if (this.menu) return this.renderMenu(t, typo);
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    const allPanes = panes();
    const root = layout(), sidebar = findNode(root, SIDEBAR.id), w = window();
    rememberWidth(root, sidebar);
    this.syncSidebar(sidebar);
    const leftMargin = findNode(root, "sheet-left-margin");
    if (leftMargin && Boolean(leftMargin.hidden) === Boolean(sidebar?.hidden))
      run(sidebar?.hidden ? "layout.show" : "layout.hide", { id: "sheet-left-margin" });
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(0, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 0;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const enabled = resolveEnabledPanels();
    const activePanels = PANEL_DEFS.filter(p => enabled.includes(p.id) && !shouldHideTabbarPanelButton(root, p.id));
    const windows = w?.platform === "windows";
    const rowWidth = (this.rowWidth ?? Infinity) / settings().zoom;
    const captions = w?.buttons ? 3 * (windows ? 28 : 22) + 2 * 8 + 16 : 0;
    const restore = sidebar?.hidden ? 28 : 0;
    const compact = rowWidth - Math.max(11, lightsPadding) - 12 - captions - restore - 28 < 90;
    const left = Math.max(compact ? 4 : 11, lightsPadding);
    const right = compact ? 4 : 12;
    const captionWidth = w?.buttons && compact ? 3 * 20 + 2 * 4 : captions;
    const tabRoom = rowWidth - left - right - restore - captionWidth - 28;
    const panelWidths = activePanels.reduce((sum, p) => sum + p.width, 0);
    const iconWidths = activePanels.length * 32;
    const panelLabels = tabRoom >= 110 + panelWidths;
    const panelIcons = panelLabels || tabRoom >= 110 + iconWidths;
    const tabWidth = tabRoom - (panelLabels ? panelWidths : panelIcons ? iconWidths : 0);
    const narrowTab = tabWidth < 145;

    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, icon, label, action, round = false, size = round ? 22 : 28) => div().id(id).size(size).flex_none().flex().items_center().justify_center()
      .rounded(round ? size / 2 : 6).when(round, el => el.bg(t.raised)).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .accessibility_label(label).tooltip(label).on_mouse_down("left", stop).on_click(action).child(icon);

    const onSheet = allPanes.filter(p => p.tab === selected);
    const sheetColor = (onSheet.find(p => p.zoomed) ?? (onSheet.length === 1 ? onSheet[0] : null))?.program_background ?? null;
    const sheetInk = sheetColor && inkOn(sheetColor);
    const closeInk = sheetColor && mix(sheetColor, sheetInk, 0.78);
    const foot = side => svg(`mods/thiscloud-tabs/foot-${side}.svg`).size(9).absolute().bottom(0).text_color(sheetColor ?? t.background);

    const item = (c, i) => {
      const lead = allPanes.find(p => p.tab === c.id && p.program?.agent) ?? allPanes.find(p => p.tab === c.id);
      const program = lead?.program;
      const name = label(c, lead);
      const programSheet = c.active && sheetColor;
      const ink = c.active ? sheetInk ?? t.foreground : t.muted;
      const squeeze = c.active && narrowTab;
      const tab = h_flex().id(`tab-${c.id}`).h(TAB_HEIGHT).px(squeeze ? 4 : 13).gap(squeeze ? 4 : 7).rounded_t(9).items_center().flex_none().text_size(sz(12.5))
        .when(c.active, el => el.bg(sheetColor ?? t.background).font_medium()
          .when(Number.isFinite(tabWidth), tab => tab.max_w(Math.max(0, tabWidth - (compact ? 0 : 18))).tooltip(name)))
        .when(!programSheet, el => el.hover(s => s.bg(t.hover)))
        .text_color(ink)
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = c.id; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from && from !== c.id && shown.some(tab => tab.id === from)) run("tab.move", { id: from, index: i + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(div().flex_none().opacity(c.active ? 1 : 0.6)
          .child(program.tint ? svg(program.icon).size(16).text_color(ink) : image(program.icon).size(16))))
        .child(div().min_w(0).max_w(170).truncate().child(name))
        .when(!squeeze && Boolean(c.zoomed), el => el.child(svg("mods/pane/unzoom.svg").size(12).flex_none().text_color(t.accent)))
        .when(!squeeze && c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working)))
        .when(!squeeze && (c.status === "blocked" || c.status === "done"), el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active && !squeeze, el => el.child(div().id(`close-${c.id}`).flex_none().text_color(closeInk ?? t.dim).hover(s => s.text_color(ink))
          .accessibility_label("Close tab").tooltip("Close tab")
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
      return h_flex().id(`tab-slot-${c.id}`).relative().h(TAB_HEIGHT).items_start().flex_none()
        .when(c.active && !compact, el => el.px(9))
        .on_size_change((size, cx) => {
          this.widths.set(c.id, size.width / settings().zoom);
          if (i <= active) { this.scroll.scroll_to_item(active); cx.notify(); }
          this.measure(cx);
        })
        .child(tab)
        .when(c.active && !compact, el => el.child(foot("left").left(0)))
        .when(c.active && !compact, el => el.child(foot("right").right(0)));
    };

    this.shown = shown;
    const ids = new Set(shown.map(tab => tab.id));
    for (const id of this.widths.keys()) if (!ids.has(id)) this.widths.delete(id);
    if (!shown.length) {
      this.measuring?.cancel();
      this.measuring = null;
      this.edges = { left: [], right: [] };
    }
    const shape = `${[...ids]}|${selected}|${this.rowWidth}`;
    if (shape !== this.shape) { this.shape = shape; this.measure(cx); }
    const hiddenLeft = this.edges.left.filter(id => ids.has(id)), hiddenRight = this.edges.right.filter(id => ids.has(id));

    const more = (side, hidden) => div().h(TAB_HEIGHT).self_end().flex_none().flex().items_center().when(side === "left", el => el.mr(4)).when(side === "right", el => el.ml(4).mr(6))
      .child(h_flex().id(`more-${side}`).h(22).px(7).items_center().rounded(11).text_size(sz(11.5)).font_medium()
        .bg(t.raised).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
        .accessibility_label(`${hidden.length} more tabs`).tooltip(`${hidden.length} more`)
        .on_mouse_down("left", stop).on_click(() => openOverlay({ mod: "thiscloud-tabs", kind: "popup", width: 220,
          height: Math.min(310, hidden.length * 31 + 10), props: { hidden } }))
        .child(side === "left" ? `‹ ${hidden.length}` : `${hidden.length} ›`));

    const rect = PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
    const fade = side => div().absolute().top(0).h_full().w(36).when(side === "left", el => el.left(0)).when(side === "right", el => el.right(0))
      .child(globalThis.window.paint_path(rect, Background.linear_gradient(side === "left" ? 270 : 90, `${t.chrome}00`, t.chrome)).absolute().top(0).left(0).size_full());

    const panel = findNode(root, "panel"), body = findNode(root, "panel-body");
    this.syncPanel(space, panel, body, enabled, cx);

    const panelButton = ({ id, label: btnLabel, icon }) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(28).px(9).gap(6).flex_none().items_center().rounded(7)
        .accessibility_label(btnLabel).when(!panelLabels, el => el.tooltip(btnLabel))
        .text_size(sz(12.5)).when(on, el => el.bg(t.selected)).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click((_e, cx) => this.choosePanel(space, on ? null : id, cx)).child(svg(icon).size(18)).when(panelLabels, el => el.child(btnLabel));
    };

    const windowIcon = name => svg(`mods/tabs/win-${name}.svg`).size(windows && !compact ? 16 : 14);
    const captionSize = compact ? 20 : windows ? 28 : 22;

    return h_flex().id("sheet-tab-row").relative().size_full().min_w(0).pl(left).pr(right)
      .when(Boolean(typo.uiFont), el => el.font_family(typo.uiFont))
      .text_size(typo.uiFontSize)
      .on_size_change(({ width }, cx) => {
        if (width === this.rowWidth) return;
        this.rowWidth = width;
        cx.notify();
      })
      .on_window_mouse_move(e => { if (e.pressed_button !== "left") this.pressed = null; })
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel((e, cx) => { this.wheel(e); this.measure(cx); })
      .when(Boolean(sidebar?.hidden), el => el.child(h_flex().h(TAB_HEIGHT).self_end().flex_none().items_center()
        .child(Button.new("restore-sidebar").size(28).flex_none().flex().items_center().justify_center().rounded(6)
          .text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).focus(s => s.bg(t.selected))
          .accessibility_label("Show sidebar").tooltip("Show sidebar").on_mouse_down("left", stop)
          .on_click(toggleSidebar).child(svg("mods/workspace-chrome/sidebar.svg").size(18)))))
      .when(hiddenLeft.length > 0, el => el.child(more("left", hiddenLeft)))
      .child(div().relative().flex_initial().min_w(0).h_full()
        .child(h_flex().id("tab-scroll").h_full().items_end().overflow_x_scroll().track_scroll(this.scroll)
          .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } this.measure(cx); })
          .children(shown.map(item)))
        .when(hiddenLeft.length > 0, el => el.child(fade("left")))
        .when(hiddenRight.length > 0, el => el.child(fade("right"))))
      .when(hiddenRight.length > 0, el => el.child(more("right", hiddenRight)))
      .child(div().h(TAB_HEIGHT).self_end().flex_none().flex().items_center()
        .child(button("tab-new", svg("mods/workspace-chrome/plus.svg").size(18), "New tab", () => openOverlay({ mod: "thiscloud-tabs", kind: "popup", width: 278, height: 520, props: { newMenu: true } }))))
      .child(div().flex_1())
      .child(h_flex().h(TAB_HEIGHT).self_end().flex_none().items_center()
        .children(panelIcons ? activePanels.map(panelButton) : [])
        .when(w?.buttons, el => el.child(h_flex().ml(compact ? 0 : 16).gap(compact ? 4 : 8).flex_none()
          .child(button("minimize", windowIcon("min"), "Minimize", () => run("window.minimize"), !windows, captionSize))
          .child(button("maximize", windowIcon(w.maximized ? "restore" : "max"), w.maximized ? "Restore" : "Maximize", () => run("window.maximize"), !windows, captionSize))
          .child(button("close-window", windowIcon("close"), "Close window", () => run("window.close"), !windows, captionSize)))));
  }
}
