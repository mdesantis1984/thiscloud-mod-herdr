import { readdir } from "fs/promises";
import { View, div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import {
  appHome,
  checking,
  closeOverlay,
  exec,
  focused,
  hc,
  home,
  openOverlay,
  panes,
  props,
  readTextFile,
  run,
  spaces,
  theme,
  watchFolder,
  window,
  writeTextFile,
} from "herdr";
import { dispatchCancelSubagent } from "./actions.js";
import { parseBridgeCompanion, parseDesktopSnapshot, resolveRoots } from "./feed.js";
import { matchSessionSnapshot, normalizePath } from "./matcher.js";
import { matchOddTaskFile } from "./cards/todos-model.js";
import { renderTodosCard } from "./cards/todos-view.js";
import { renderAgentsCard } from "./cards/agents-view.js";
import { renderChangesCard } from "./cards/changes-view.js";
import {
  INSPECTOR_SIZE_LIMITS,
  clampInspectorSize,
  computeResizedInspectorSize,
  formatAgentThreadMarkdown,
  parseAgyTranscript,
  parseGentleAgentTask,
  resolveAgentThreadPath,
} from "./cards/agent-thread.js";
import { renderAgentInspector } from "./cards/agent-inspector-view.js";

const PID_CACHE_TTL_MS = 5000;
const FALLBACK_POLL_MS = 2500;
const COPY_FEEDBACK_MS = 1500;
const COLLAPSE_STORAGE_KEY = "thiscloud.gentlePanel.collapsed.v1";
const INSPECTOR_SIZE_STORAGE_KEY = "thiscloud.agentInspector.size.v1";

function loadInspectorSize() {
  try {
    const raw = JSON.parse(localStorage.getItem(INSPECTOR_SIZE_STORAGE_KEY) ?? "null");
    if (raw && typeof raw === "object") {
      return clampInspectorSize(raw.width, raw.height);
    }
  } catch {}
  return {
    width: INSPECTOR_SIZE_LIMITS.defaultWidth,
    height: INSPECTOR_SIZE_LIMITS.defaultHeight,
  };
}

function saveInspectorSize(width, height) {
  if (checking()) return;
  try {
    localStorage.setItem(INSPECTOR_SIZE_STORAGE_KEY, JSON.stringify(clampInspectorSize(width, height)));
  } catch {}
}

function loadCollapsedState() {
  try {
    const raw = JSON.parse(localStorage.getItem(COLLAPSE_STORAGE_KEY) ?? "{}");
    if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  } catch {}
  return {};
}

function saveCollapsedState(state) {
  if (checking()) return;
  try {
    localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

function readFocusedContext() {
  const f = focused();
  const activeSpace = spaces().find((s) => s.active) ?? null;
  const activePane = f?.pane ? panes().find((p) => p.pane === f.pane) ?? null : null;
  const terminal = f?.shown ?? f?.terminal ?? activePane?.terminal ?? null;
  const cwd = activePane?.cwd ?? f?.cwd ?? activeSpace?.folder ?? null;
  const machine = f?.pane === null
    ? (terminal?.includes("/") ? terminal.split("/")[0] : null)
    : activeSpace?.machine ?? null;
  return {
    pane: f?.pane ?? null,
    terminal,
    cwd,
    machine,
    spaceName: activeSpace?.name ?? null,
  };
}

function shortFolder(cwd) {
  if (typeof cwd !== "string" || !cwd) return null;
  const parts = cwd.replace(/\/+$/, "").split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : cwd;
}

export default class ThiscloudGentlePanel extends View {
  init(_props, cx) {
    this.scroll = ScrollHandle.new();
    const inspectAgent = props()?.inspectAgent ?? null;
    if (inspectAgent) {
      const initialSize = loadInspectorSize();
      this.inspector = {
        agent: inspectAgent,
        rawText: null,
        thread: null,
        loading: true,
        copiedKind: null,
        copiedTimer: null,
        width: initialSize.width,
        height: initialSize.height,
        restoreSize: null,
        resize: null,
        focus: cx.focus_handle(),
      };
      this.inspector.focus.focus();
      if (!checking()) {
        this.loadInspectorThread(cx);
        cx.timer.every(1200, (cx) => {
          if (window()?.active === false) return;
          this.loadInspectorThread(cx);
        });
      }
      return;
    }

    this.collapsed = loadCollapsedState();
    this.snapshots = [];
    this.companions = new Map();
    this.terminalMeta = new Map();
    this.oddFileCache = new Map();
    this.agentLiveSteps = new Map();
    this.historyCache = new Map();
    this.historicalTasks = [];
    this.pidAlive = new Map();
    this.pidCheckedAt = 0;
    this.watchers = new Map();
    this.roots = resolveRoots(home());
    this.loading = false;
    this.lastTerminalKey = null;
    this.copiedKind = null;
    this.copiedTimer = null;
    this.copiedChangePath = null;
    this.copiedChangeTimer = null;
    this.changesShowAll = false;
    this.cancellingAgents = new Set();

    if (checking()) return;

    this.scheduleRefresh(cx, true);
    cx.timer.every(FALLBACK_POLL_MS, (cx) => {
      if (window()?.active === false) return;
      this.scheduleRefresh(cx, false);
    });
  }

  loadInspectorThread(cx) {
    const ins = this.inspector;
    if (!ins || ins.fetching) return;
    const threadPath = ins.agent?.threadPath;
    if (!threadPath) {
      ins.loading = false;
      cx.notify();
      return;
    }
    ins.fetching = true;
    cx.spawn(async (cx) => {
      try {
        const raw = await readTextFile(threadPath).catch(() => null);
        ins.rawText = typeof raw === "string" ? raw : null;
        ins.thread = raw
          ? (ins.agent.source === "agy" ? parseAgyTranscript(raw) : parseGentleAgentTask(raw))
          : null;
      } finally {
        ins.loading = false;
        ins.fetching = false;
        cx.notify();
      }
    });
  }

  handleInspectAgent(agent) {
    if (!agent) return;
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: "thiscloud-agent-inspector",
      props: {
        inspectAgent: {
          id: agent.id,
          source: agent.source,
          name: agent.name,
          typeName: agent.typeName ?? null,
          state: agent.state,
          step: agent.step ?? null,
          prompt: agent.prompt ?? null,
          metaText: agent.metaText ?? null,
          spendText: agent.spendText ?? null,
          threadPath: agent.threadPath ?? null,
        },
      },
    });
  }

  setInspectorCopied(kind, text, cx) {
    const ins = this.inspector;
    if (!ins || typeof text !== "string" || !text) return;
    cx.write_to_clipboard(text);
    ins.copiedKind = kind;
    ins.copiedTimer?.cancel?.();
    ins.copiedTimer = cx.timer.after(COPY_FEEDBACK_MS, (cx) => {
      if (ins.copiedKind === kind) {
        ins.copiedKind = null;
        ins.copiedTimer = null;
        cx.notify();
      }
    });
    cx.notify();
  }

  handleInspectorCopyMarkdown(cx) {
    const ins = this.inspector;
    if (!ins) return;
    const fullThread = ins.rawText
      ? (ins.agent.source === "agy"
          ? parseAgyTranscript(ins.rawText, { full: true })
          : parseGentleAgentTask(ins.rawText, { full: true }))
      : ins.thread;
    const markdown = formatAgentThreadMarkdown(ins.agent, fullThread);
    this.setInspectorCopied("markdown", markdown, cx);
  }

  handleInspectorToggleExpand(cx) {
    const ins = this.inspector;
    if (!ins) return;
    const isExpanded = Boolean(ins.restoreSize)
      || (ins.width >= INSPECTOR_SIZE_LIMITS.expandedWidth && ins.height >= INSPECTOR_SIZE_LIMITS.expandedHeight);
    if (isExpanded) {
      const target = ins.restoreSize ?? {
        width: INSPECTOR_SIZE_LIMITS.defaultWidth,
        height: INSPECTOR_SIZE_LIMITS.defaultHeight,
      };
      ins.width = target.width;
      ins.height = target.height;
      ins.restoreSize = null;
    } else {
      ins.restoreSize = { width: ins.width, height: ins.height };
      ins.width = INSPECTOR_SIZE_LIMITS.expandedWidth;
      ins.height = INSPECTOR_SIZE_LIMITS.expandedHeight;
    }
    saveInspectorSize(ins.width, ins.height);
    cx.notify();
  }

  handleInspectorResizeStart(axis, event, cx) {
    const ins = this.inspector;
    if (!ins || !event?.position) return;
    ins.resize = {
      axis,
      startX: event.position.x,
      startY: event.position.y,
      startWidth: ins.width,
      startHeight: ins.height,
    };
    ins.restoreSize = null;
    cx.notify();
  }

  handleInspectorResizeMove(event, cx) {
    const ins = this.inspector;
    if (!ins?.resize || !event?.position) return;
    const dx = event.position.x - ins.resize.startX;
    const dy = event.position.y - ins.resize.startY;
    const next = computeResizedInspectorSize(
      { width: ins.resize.startWidth, height: ins.resize.startHeight },
      dx,
      dy,
      ins.resize.axis,
    );
    if (next.width !== ins.width || next.height !== ins.height) {
      ins.width = next.width;
      ins.height = next.height;
      cx.notify();
    }
  }

  handleInspectorResizeEnd(cx) {
    const ins = this.inspector;
    if (!ins?.resize) return;
    ins.resize = null;
    saveInspectorSize(ins.width, ins.height);
    cx.notify();
  }

  toggleCard(cardId, cx) {
    this.collapsed = { ...this.collapsed, [cardId]: !this.collapsed[cardId] };
    saveCollapsedState(this.collapsed);
    cx.notify();
  }

  handleCopy(kind, text, cx) {
    if (typeof text !== "string" || !text) return;
    cx.write_to_clipboard(text);
    this.copiedKind = kind;
    this.copiedTimer?.cancel?.();
    this.copiedTimer = cx.timer.after(COPY_FEEDBACK_MS, (cx) => {
      if (this.copiedKind === kind) {
        this.copiedKind = null;
        this.copiedTimer = null;
        cx.notify();
      }
    });
    cx.notify();
  }

  handleCopyChangePath(relPath, cx) {
    if (typeof relPath !== "string" || !relPath) return;
    cx.write_to_clipboard(relPath);
    this.copiedChangePath = relPath;
    this.copiedChangeTimer?.cancel?.();
    this.copiedChangeTimer = cx.timer.after(COPY_FEEDBACK_MS, (cx) => {
      if (this.copiedChangePath === relPath) {
        this.copiedChangePath = null;
        this.copiedChangeTimer = null;
        cx.notify();
      }
    });
    cx.notify();
  }

  handleOpenChangesTab() {
    run("layout.select", { stack: "panel-body", child: "changes" });
    run("layout.show", { id: "panel" });
  }

  handleCancelAgent(snapshot, agentId, cx) {
    if (!snapshot || !agentId || this.cancellingAgents.has(agentId)) return;
    this.cancellingAgents.add(agentId);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await dispatchCancelSubagent(snapshot, agentId, writeTextFile);
      } finally {
        cx.timer.after(1500, (cx) => {
          this.cancellingAgents.delete(agentId);
          this.scheduleRefresh(cx, false);
          cx.notify();
        });
      }
    });
  }

  ensureWatchers(roots, cx) {
    const wanted = new Set();
    for (const root of roots) {
      wanted.add(`${root}/desktop/sessions`);
      wanted.add(`${root}/desktop/bridge`);
    }
    for (const [dir, handle] of this.watchers) {
      if (!wanted.has(dir)) {
        handle.cancel?.();
        this.watchers.delete(dir);
      }
    }
    for (const dir of wanted) {
      if (this.watchers.has(dir)) continue;
      const entry = { active: true, pending: null, cancel: () => { entry.active = false; entry.pending?.cancel?.(); } };
      this.watchers.set(dir, entry);
      cx.spawn(async (cx) => {
        try {
          while (entry.active && this.watchers.get(dir) === entry) {
            entry.pending = watchFolder(dir);
            const changed = await entry.pending;
            if (!entry.active || this.watchers.get(dir) !== entry) break;
            if (Array.isArray(changed) && changed.length > 0) {
              this.scheduleRefresh(cx, false);
            }
          }
        } catch {
          if (this.watchers.get(dir) === entry) this.watchers.delete(dir);
        }
      });
    }
  }

  async resolveAlivePids(pids) {
    const unique = [...new Set(pids.filter((p) => Number.isInteger(p) && p > 0))];
    if (!unique.length) return null;
    const now = Date.now();
    const needsCheck = now - this.pidCheckedAt >= PID_CACHE_TTL_MS || unique.some((p) => !this.pidAlive.has(p));
    if (!needsCheck) return this.pidAlive;

    try {
      const res = await exec("ps", ["-p", unique.join(","), "-o", "pid="], { timeout: 3000 });
      if (res.code === 0 || (res.code === 1 && !(res.stderr ?? "").trim())) {
        const alive = new Set(
          (res.stdout ?? "")
            .split(/\s+/)
            .map((tok) => Number.parseInt(tok, 10))
            .filter((n) => Number.isInteger(n) && n > 0),
        );
        this.pidAlive = new Map(unique.map((p) => [p, alive.has(p)]));
        this.pidCheckedAt = now;
        return this.pidAlive;
      }
    } catch {
      // Fail open if `ps` is unavailable: treat snapshots as live.
    }
    return null;
  }

  async fetchTerminalMeta(terminal) {
    if (!terminal || terminal.includes("/")) return null;
    try {
      const res = await hc(["get", terminal, "--json"]);
      if (res.code !== 0 || !res.stdout) return null;
      const info = JSON.parse(res.stdout);
      const meta = {
        terminalPid: typeof info?.pid === "number" ? info.pid : null,
        foregroundPid: typeof info?.foreground?.pid === "number" ? info.foreground.pid : null,
        cwd: typeof info?.foreground?.cwd === "string" ? info.foreground.cwd : (typeof info?.cwd === "string" ? info.cwd : null),
        fetchedAt: Date.now(),
      };
      this.terminalMeta.set(terminal, meta);
      return meta;
    } catch {
      return null;
    }
  }

  async resolveOddTaskFileForSnapshot(snapshot) {
    const cwd = snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? snapshot?.identity?.cwd;
    const items = snapshot?.todo?.items;
    if (!cwd || !Array.isArray(items) || !items.length) return null;

    const signature = `${cwd}|${items.map((i) => i?.title ?? "").join("|")}`;
    const cached = this.oddFileCache.get(snapshot.identity.sessionId);
    if (cached && cached.signature === signature) return cached.path;

    const oddDir = `${cwd.replace(/\/+$/, "")}/odd/tasks`;
    let names = [];
    try {
      names = (await readdir(oddDir)).filter((n) => n.endsWith(".md")).slice(0, 20);
    } catch {
      names = [];
    }

    const candidates = [];
    for (const name of names) {
      const fullPath = `${oddDir}/${name}`;
      const content = await readTextFile(fullPath).catch(() => null);
      if (typeof content === "string") candidates.push({ path: fullPath, content });
    }

    const matched = matchOddTaskFile(items, candidates);
    this.oddFileCache.set(snapshot.identity.sessionId, { signature, path: matched });
    return matched;
  }

  async loadHistoricalGentleTasks(snapshot, targetCwd) {
    const agentDir = snapshot?.identity?.agentDir;
    const sessionId = snapshot?.identity?.sessionId ?? "";
    const normCwd = normalizePath(snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? snapshot?.identity?.cwd ?? targetCwd ?? "");
    if (!agentDir || !normCwd) return [];

    const cacheKey = `${agentDir}|${normCwd}|${sessionId}`;
    const cached = this.historyCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 15_000) return cached.items;

    const tasksDir = `${agentDir.replace(/\/+$/, "")}/gentle-agents/tasks`;
    let names = [];
    try {
      names = (await readdir(tasksDir)).filter((n) => n.endsWith(".json")).sort().reverse().slice(0, 25);
    } catch {
      names = [];
    }

    const matched = [];
    for (const name of names) {
      const fullPath = `${tasksDir}/${name}`;
      const raw = await readTextFile(fullPath).catch(() => null);
      if (!raw) continue;
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        continue;
      }
      const task = parsed?.task;
      if (!task || typeof task.id !== "string") continue;
      const sameSession = sessionId && task.parentSessionId === sessionId;
      const sameCwd = normalizePath(task.cwd) === normCwd;
      if (!sameSession && !sameCwd) continue;
      const threadSummary = parseGentleAgentTask(raw);
      matched.push({
        id: task.id,
        agent: task.agent,
        label: task.label ?? task.explicitLabel ?? null,
        status: task.status,
        model: task.model ?? null,
        thinking: task.thinking ?? null,
        startedAt: task.startedAt ?? task.createdAt ?? null,
        endedAt: task.endedAt ?? null,
        prompt: threadSummary.prompt,
        currentStep: threadSummary.currentStep,
        threadPath: fullPath,
      });
      if (matched.length >= 6) break;
    }

    this.historyCache.set(cacheKey, { at: Date.now(), items: matched });
    return matched;
  }

  scheduleRefresh(cx, forceMeta) {
    if (this.loading) return;
    this.loading = true;
    const ctx = readFocusedContext();
    const homeDir = home();
    const appHomeDir = appHome();

    cx.spawn(async (cx) => {
      try {
        const rootsOverride = await readTextFile(`${appHomeDir}/gentle-shell-roots.json`).catch(() => null);
        const roots = resolveRoots(homeDir, rootsOverride);
        this.roots = roots;

        const loaded = [];
        const companions = new Map();

        for (const root of roots) {
          const sessionsDir = `${root}/desktop/sessions`;
          let files = [];
          try {
            files = (await readdir(sessionsDir)).filter((name) => name.endsWith(".json"));
          } catch {
            files = [];
          }
          for (const name of files) {
            const fullPath = `${sessionsDir}/${name}`;
            const raw = await readTextFile(fullPath).catch(() => null);
            const snap = parseDesktopSnapshot(raw);
            if (snap) {
              snap.sourcePath = fullPath;
              loaded.push(snap);
            }
          }

          const bridgeDir = `${root}/desktop/bridge`;
          let bridgeFiles = [];
          try {
            bridgeFiles = (await readdir(bridgeDir)).filter((name) => name.endsWith(".json"));
          } catch {
            bridgeFiles = [];
          }
          for (const name of bridgeFiles) {
            const raw = await readTextFile(`${bridgeDir}/${name}`).catch(() => null);
            const companion = parseBridgeCompanion(raw);
            if (companion) companions.set(companion.sessionId, companion);
          }
        }

        const pidMap = await this.resolveAlivePids([
          ...loaded.map((s) => s.identity?.pid),
          ...[...companions.values()].map((c) => c.pid),
        ]);
        const liveSnapshots = pidMap
          ? loaded.filter((s) => !Number.isInteger(s.identity?.pid) || pidMap.get(s.identity.pid) !== false)
          : loaded;
        if (pidMap) {
          for (const [sid, comp] of companions) {
            if (Number.isInteger(comp.pid) && pidMap.get(comp.pid) === false) {
              companions.delete(sid);
            }
          }
        }

        const existingMeta = ctx.terminal ? this.terminalMeta.get(ctx.terminal) : null;
        if (ctx.terminal && !ctx.machine && (forceMeta || !existingMeta || Date.now() - existingMeta.fetchedAt > 5000)) {
          await this.fetchTerminalMeta(ctx.terminal);
        }

        const meta = ctx.terminal ? this.terminalMeta.get(ctx.terminal) : null;
        const { snapshot: activeSnap } = matchSessionSnapshot(
          {
            pane: ctx.pane,
            terminal: ctx.terminal,
            terminalPid: meta?.terminalPid ?? null,
            foregroundPid: meta?.foregroundPid ?? null,
            cwd: meta?.cwd ?? ctx.cwd,
            realCwd: ctx.cwd,
          },
          liveSnapshots,
        );
        if (activeSnap) {
          await this.resolveOddTaskFileForSnapshot(activeSnap);
          const comp = companions.get(activeSnap.identity.sessionId) ?? null;
          const liveSteps = new Map();
          const agySubs = Array.isArray(comp?.subagents) ? comp.subagents : [];
          for (const sub of agySubs) {
            const tp = resolveAgentThreadPath({ source: "agy", ...sub }, activeSnap, homeDir);
            if (!tp) continue;
            const raw = await readTextFile(tp).catch(() => null);
            if (!raw) continue;
            const parsed = parseAgyTranscript(raw);
            if (parsed.currentStep || parsed.prompt) {
              liveSteps.set(sub.id, { currentStep: parsed.currentStep, prompt: parsed.prompt, stepCount: parsed.stepCount });
            }
          }
          const gentleItems = Array.isArray(activeSnap.agents?.items) ? activeSnap.agents.items : [];
          for (const ga of gentleItems) {
            const tp = resolveAgentThreadPath({ source: "gentle", id: ga.id }, activeSnap, homeDir);
            if (!tp) continue;
            const raw = await readTextFile(tp).catch(() => null);
            if (!raw) continue;
            const parsed = parseGentleAgentTask(raw);
            if (parsed.currentStep || parsed.prompt) {
              liveSteps.set(ga.id, { currentStep: parsed.currentStep, prompt: parsed.prompt, stepCount: parsed.stepCount });
            }
          }
          this.agentLiveSteps = liveSteps;
          this.historicalTasks = await this.loadHistoricalGentleTasks(activeSnap, ctx.cwd);
        } else {
          this.agentLiveSteps = new Map();
          this.historicalTasks = [];
        }

        this.snapshots = liveSnapshots;
        this.companions = companions;
        cx.timer.after(1, (cx) => {
          this.ensureWatchers(roots, cx);
          cx.notify();
        });
      } finally {
        this.loading = false;
      }
    });
  }

  renderStatusBadge(snapshot, t) {
    if (!snapshot) return null;
    const state = snapshot.activity?.state ?? "idle";
    const label = snapshot.activity?.label ?? (state === "working" ? "Working" : state === "blocked" ? "Blocked" : "Idle");
    const color = state === "working"
      ? (t.working ?? t.accent)
      : state === "blocked"
        ? (t.blocked ?? t.accent)
        : (t.done ?? t.muted);

    return h_flex()
      .gap(5)
      .items_center()
      .flex_none()
      .child(div().size(6).rounded_full().bg(color))
      .child(div().text_size(11).text_color(t.muted).child(label));
  }

  render(cx) {
    const t = theme();
    if (this.inspector) {
      const ins = this.inspector;
      const isExpanded = Boolean(ins.restoreSize)
        || (ins.width >= INSPECTOR_SIZE_LIMITS.expandedWidth && ins.height >= INSPECTOR_SIZE_LIMITS.expandedHeight);
      return renderAgentInspector({
        agent: ins.agent,
        thread: ins.thread,
        loading: ins.loading,
        copiedPath: ins.copiedKind === "path",
        copiedMarkdown: ins.copiedKind === "markdown",
        width: ins.width,
        height: ins.height,
        isExpanded,
        isResizing: Boolean(ins.resize),
        focusHandle: ins.focus,
        scroll: this.scroll,
        t,
        onCopyPath: (_e, cx) => {
          if (!ins.agent?.threadPath) return;
          this.setInspectorCopied("path", ins.agent.threadPath, cx);
        },
        onCopyMarkdown: (_e, cx) => this.handleInspectorCopyMarkdown(cx),
        onToggleExpand: (_e, cx) => this.handleInspectorToggleExpand(cx),
        onResizeStart: (axis, e, cx) => this.handleInspectorResizeStart(axis, e, cx),
        onResizeMove: (e, cx) => this.handleInspectorResizeMove(e, cx),
        onResizeEnd: (cx) => this.handleInspectorResizeEnd(cx),
        onClose: () => closeOverlay(props().overlay),
      });
    }

    const ctx = readFocusedContext();
    const termKey = `${ctx.pane ?? ""}|${ctx.terminal ?? ""}|${ctx.cwd ?? ""}`;
    if (!checking() && termKey !== this.lastTerminalKey) {
      this.lastTerminalKey = termKey;
      this.changesShowAll = false;
      cx.timer.after(1, (cx) => this.scheduleRefresh(cx, true));
    }

    const meta = ctx.terminal ? this.terminalMeta.get(ctx.terminal) : null;
    const target = {
      pane: ctx.pane,
      terminal: ctx.terminal,
      terminalPid: meta?.terminalPid ?? null,
      foregroundPid: meta?.foregroundPid ?? null,
      cwd: meta?.cwd ?? ctx.cwd,
      realCwd: ctx.cwd,
    };

    const { snapshot } = matchSessionSnapshot(target, this.snapshots);
    const companion = snapshot ? this.companions.get(snapshot.identity.sessionId) ?? null : null;
    const oddTaskFile = snapshot ? (this.oddFileCache.get(snapshot.identity.sessionId)?.path ?? null) : null;

    const projectLabel = shortFolder(snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? ctx.cwd) ?? ctx.spaceName ?? "Gentle Shell";
    const modelId = snapshot?.model?.id ?? null;
    const isAgyBridge = Boolean(snapshot?.isAgyBridge || companion?.provider === "agy-cli");

    const topHeader = h_flex()
      .id("gentle-panel-header")
      .w_full()
      .px(12)
      .py(9)
      .gap(8)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .child(div().text_size(12.5).font_semibold().text_color(t.foreground).flex_none().child("Gentle Shell"))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(projectLabel))
      .when(isAgyBridge, (el) =>
        el.child(
          div()
            .px(6)
            .py(1.5)
            .rounded(5)
            .bg(t.selected)
            .text_size(10.5)
            .font_medium()
            .text_color(t.accent)
            .flex_none()
            .child(modelId ? `agy-cli · ${modelId}` : "agy-cli"),
        ),
      )
      .when(Boolean(snapshot), (el) => el.child(this.renderStatusBadge(snapshot, t)));

    return v_flex()
      .id("thiscloud-gentle-panel")
      .size_full()
      .min_h(0)
      .bg(t.background)
      .child(topHeader)
      .child(
        v_flex()
          .id("gentle-panel-cards")
          .flex_1()
          .min_h(0)
          .w_full()
          .p(10)
          .gap(10)
          .overflow_y_scrollbar()
          .mode("hover")
          .track_scroll(this.scroll)
          .when(Boolean(ctx.machine), (el) =>
            el.child(
              div()
                .w_full()
                .px(10)
                .py(8)
                .rounded(8)
                .border(1)
                .border_color(t.border)
                .bg(t.chrome)
                .text_size(11.5)
                .text_color(t.muted)
                .child(`Remote space (${ctx.machine}): local desktop feeds apply to local sessions.`),
            ),
          )
          .child(
            renderTodosCard(snapshot, t, {
              collapsed: Boolean(this.collapsed.todos),
              copiedKind: this.copiedKind,
              oddTaskFile,
              projectLabel,
              onToggle: (_e, cx) => this.toggleCard("todos", cx),
              onCopy: (kind, text, cx) => this.handleCopy(kind, text, cx),
            }),
          )
          .child(
            renderAgentsCard(snapshot, companion, t, {
              collapsed: Boolean(this.collapsed.agents),
              cancellingIds: this.cancellingAgents,
              liveStepsById: this.agentLiveSteps,
              historicalTasks: this.historicalTasks,
              homeDir: home(),
              onToggle: (_e, cx) => this.toggleCard("agents", cx),
              onCancelAgent: (agentId, cx) => this.handleCancelAgent(snapshot, agentId, cx),
              onInspectAgent: (agent) => this.handleInspectAgent(agent),
            }),
          )
          .child(
            renderChangesCard(snapshot, t, {
              collapsed: Boolean(this.collapsed.changes),
              showAll: Boolean(this.changesShowAll),
              copiedPath: this.copiedChangePath,
              onToggle: (_e, cx) => this.toggleCard("changes", cx),
              onToggleShowAll: (_e, cx) => {
                this.changesShowAll = !this.changesShowAll;
                cx.notify();
              },
              onOpenChangesTab: () => this.handleOpenChangesTab(),
              onCopyFilePath: (relPath, cx) => this.handleCopyChangePath(relPath, cx),
            }),
          ),
      );
  }
}
