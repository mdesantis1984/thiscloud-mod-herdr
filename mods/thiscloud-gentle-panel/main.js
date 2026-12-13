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
import { dispatchCancelSubagent, dispatchRefreshUsage } from "./actions.js";
import { parseBridgeCompanion, parseDesktopSnapshot, resolveRoots } from "./feed.js";
import { matchSessionSnapshot, normalizePath } from "./matcher.js";
import { matchOddTaskFile } from "./cards/todos-model.js";
import { renderTodosCard } from "./cards/todos-view.js";
import { renderAgentsCard } from "./cards/agents-view.js";
import { renderChangesCard } from "./cards/changes-view.js";
import { renderStatsCard } from "./cards/stats-view.js";
import { renderIntegrationsCard } from "./cards/integrations-view.js";
import { parseMcpConfigFallback } from "./cards/mcp-model.js";
import { renderMcpServersCard } from "./cards/mcp-view.js";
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
import {
  DIFF_INSPECTOR_SIZE_LIMITS,
  buildUntrackedDiffModel,
  clampDiffInspectorSize,
  computeResizedDiffSize,
  parseAheadBehind,
  parseGitHubRemote,
  parsePorcelainStageState,
  parseUnifiedDiff,
} from "./cards/diff-parser.js";
import { renderDiffInspector } from "./cards/diff-inspector-view.js";

const PID_CACHE_TTL_MS = 5000;
const FALLBACK_POLL_MS = 2500;
const COPY_FEEDBACK_MS = 1500;
const MAX_UNTRACKED_DIFF_BYTES = 512 * 1024;
const GIT_READ_FLAGS = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const COLLAPSE_STORAGE_KEY = "thiscloud.gentlePanel.collapsed.v1";
const INSPECTOR_SIZE_STORAGE_KEY = "thiscloud.agentInspector.size.v1";
const DIFF_INSPECTOR_SIZE_STORAGE_KEY = "thiscloud.diffInspector.size.v1";

function loadDiffInspectorSize() {
  try {
    const raw = JSON.parse(localStorage.getItem(DIFF_INSPECTOR_SIZE_STORAGE_KEY) ?? "null");
    if (raw && typeof raw === "object") {
      return clampDiffInspectorSize(raw.width, raw.height);
    }
  } catch {}
  return {
    width: DIFF_INSPECTOR_SIZE_LIMITS.defaultWidth,
    height: DIFF_INSPECTOR_SIZE_LIMITS.defaultHeight,
  };
}

function saveDiffInspectorSize(width, height) {
  if (checking()) return;
  try {
    localStorage.setItem(DIFF_INSPECTOR_SIZE_STORAGE_KEY, JSON.stringify(clampDiffInspectorSize(width, height)));
  } catch {}
}

function formatByteSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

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

    const inspectChange = props()?.inspectChange ?? null;
    if (inspectChange) {
      const initialSize = loadDiffInspectorSize();
      this.diffInspector = {
        cwd: inspectChange.cwd ?? null,
        branch: inspectChange.branch ?? null,
        files: Array.isArray(inspectChange.files) ? inspectChange.files : [],
        selectedPath: inspectChange.selectedPath ?? inspectChange.files?.[0]?.path ?? null,
        treeFilter: "all",
        collapsedDirs: new Set(),
        viewMode: "split",
        repoContext: { github: null, syncLabel: null, pr: null },
        diffCache: new Map(),
        copiedKind: null,
        copiedTimer: null,
        width: initialSize.width,
        height: initialSize.height,
        restoreSize: null,
        resize: null,
        focus: cx.focus_handle(),
        treeScroll: ScrollHandle.new(),
        diffScroll: ScrollHandle.new(),
      };
      this.diffInspector.focus.focus();
      if (!checking()) {
        this.loadDiffRepoContext(cx);
        if (this.diffInspector.selectedPath) {
          this.loadDiffForPath(this.diffInspector.selectedPath, cx);
        }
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
    this.mcpShowDisabled = false;
    this.mcpFallbackCache = new Map();
    this.fallbackMcpServers = [];
    this.refreshingUsage = false;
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

  handleInspectChange(snapshot, file) {
    const cwd = snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? snapshot?.identity?.cwd ?? null;
    const files = Array.isArray(snapshot?.changes?.files)
      ? snapshot.changes.files.map((f) => ({
          path: f.path,
          status: f.status,
          added: f.added ?? null,
          deleted: f.deleted ?? null,
        }))
      : [];
    if (!cwd || !files.length) return;
    openOverlay({
      mod: "thiscloud-gentle-panel",
      kind: "window",
      frame: "none",
      key: "thiscloud-diff-inspector",
      props: {
        inspectChange: {
          cwd,
          branch: snapshot?.project?.branch ?? null,
          files,
          selectedPath: file?.path ?? files[0].path,
        },
      },
    });
  }

  loadDiffRepoContext(cx) {
    const di = this.diffInspector;
    if (!di || !di.cwd) return;
    const cwd = di.cwd;

    cx.spawn(async (cx) => {
      try {
        const [remoteRes, syncRes] = await Promise.all([
          exec("git", [...GIT_READ_FLAGS, "remote", "get-url", "origin"], { cwd, timeout: 3000 }).catch(() => null),
          exec("git", [...GIT_READ_FLAGS, "rev-list", "--left-right", "--count", "@{u}...HEAD"], { cwd, timeout: 3000 }).catch(() => null),
        ]);
        const github = remoteRes?.code === 0 ? parseGitHubRemote(remoteRes.stdout ?? "") : null;
        const aheadBehind = syncRes?.code === 0 ? parseAheadBehind(syncRes.stdout ?? "") : null;
        di.repoContext = {
          ...di.repoContext,
          github,
          syncLabel: aheadBehind ? aheadBehind.label : "solo local",
        };
        cx.notify();

        if (github) {
          const prRes = await exec("gh", ["pr", "view", "--json", "number,state,url,title"], { cwd, timeout: 4500 }).catch(() => null);
          if (prRes?.code === 0 && (prRes.stdout ?? "").trim()) {
            try {
              const prData = JSON.parse(prRes.stdout);
              if (prData && typeof prData.number === "number" && typeof prData.url === "string" && prData.url.startsWith("https://")) {
                di.repoContext = {
                  ...di.repoContext,
                  pr: {
                    number: prData.number,
                    state: typeof prData.state === "string" ? prData.state : "OPEN",
                    url: prData.url,
                    title: typeof prData.title === "string" ? prData.title : "",
                  },
                };
                cx.notify();
              }
            } catch {}
          }
        }
      } catch {
        // Fail-silent: banner context is optional enrichment.
      }
    });
  }

  loadDiffForPath(relPath, cx) {
    const di = this.diffInspector;
    if (!di || !relPath || !di.cwd) return;
    const existing = di.diffCache.get(relPath);
    if (existing && (existing.loading || existing.loaded)) return;

    const entry = { loading: true, loaded: false, error: null, notice: null, stageState: null, lastCommit: null, parsed: null };
    di.diffCache.set(relPath, entry);
    cx.notify();

    const cwd = di.cwd;
    const fileMeta = di.files.find((f) => f.path === relPath) ?? null;

    cx.spawn(async (cx) => {
      try {
        const statusRes = await exec("git", [...GIT_READ_FLAGS, "status", "--porcelain=v1", "--", relPath], { cwd, timeout: 4000 }).catch(() => null);
        const statusLine = statusRes?.code === 0 ? (statusRes.stdout ?? "").split("\n").find((l) => l.length >= 2) ?? "" : "";
        const stageState = parsePorcelainStageState(statusLine) ?? fileMeta?.status ?? null;
        entry.stageState = stageState;

        const isUntracked = stageState === "untracked" || fileMeta?.status === "untracked";
        if (isUntracked) {
          const absPath = `${cwd.replace(/\/+$/, "")}/${relPath.replace(/^\/+/, "")}`;
          const sizeRes = await exec("stat", ["-c", "%s", absPath], { timeout: 2000 }).catch(() => null);
          const byteSize = sizeRes?.code === 0 ? Number.parseInt((sizeRes.stdout ?? "").trim(), 10) : NaN;
          const hasSize = Number.isFinite(byteSize) && byteSize >= 0;
          if (hasSize && byteSize > MAX_UNTRACKED_DIFF_BYTES) {
            entry.parsed = { isBinary: true, added: 0, deleted: 0, truncated: false, sideBySide: [], unified: [], rawDiff: "" };
            entry.notice = `Archivo nuevo de ${formatByteSize(byteSize)} (supera el límite de vista previa de 512 KiB).`;
          } else {
            const raw = await readTextFile(absPath).catch(() => null);
            if (raw === null) {
              entry.parsed = { isBinary: true, added: 0, deleted: 0, truncated: false, sideBySide: [], unified: [], rawDiff: "" };
              entry.notice = hasSize
                ? `No se pudo leer como texto UTF-8 (${formatByteSize(byteSize)}).`
                : "No se pudo leer el archivo nuevo desde disco.";
            } else {
              entry.parsed = buildUntrackedDiffModel(raw, relPath);
              if (entry.parsed.isBinary) {
                entry.notice = hasSize ? `Archivo binario (${formatByteSize(byteSize)}).` : "Archivo binario detectado.";
              }
            }
          }
        } else {
          let diffRes = await exec("git", [...GIT_READ_FLAGS, "diff", "--no-color", "HEAD", "--", relPath], { cwd, timeout: 6000 }).catch(() => null);
          if (!diffRes || diffRes.code !== 0) {
            diffRes = await exec("git", [...GIT_READ_FLAGS, "diff", "--no-color", "--", relPath], { cwd, timeout: 6000 }).catch(() => null);
          }
          if (!diffRes || diffRes.code !== 0) {
            entry.error = "No se pudo ejecutar git diff para este archivo.";
          } else {
            entry.parsed = parseUnifiedDiff(diffRes.stdout ?? "");
            if (!entry.parsed.isBinary && entry.parsed.sideBySide.length === 0) {
              entry.notice = "Sin cambios textuales respecto a HEAD (puede ser solo cambio de permisos o renombrado sin ediciones).";
            }
          }

          const logRes = await exec("git", [...GIT_READ_FLAGS, "log", "-1", "--format=%h · %cr · %s", "--", relPath], { cwd, timeout: 4000 }).catch(() => null);
          if (logRes?.code === 0 && (logRes.stdout ?? "").trim()) {
            entry.lastCommit = logRes.stdout.trim();
          }
        }
      } catch {
        entry.error = "Error inesperado leyendo el diff de este archivo.";
      } finally {
        entry.loading = false;
        entry.loaded = true;
        cx.notify();
      }
    });
  }

  setDiffCopied(kind, text, cx) {
    const di = this.diffInspector;
    if (!di || typeof text !== "string" || !text) return;
    cx.write_to_clipboard(text);
    di.copiedKind = kind;
    di.copiedTimer?.cancel?.();
    di.copiedTimer = cx.timer.after(COPY_FEEDBACK_MS, (cx) => {
      if (di.copiedKind === kind) {
        di.copiedKind = null;
        di.copiedTimer = null;
        cx.notify();
      }
    });
    cx.notify();
  }

  handleDiffToggleExpand(cx) {
    const di = this.diffInspector;
    if (!di) return;
    const isExpanded = Boolean(di.restoreSize)
      || (di.width >= DIFF_INSPECTOR_SIZE_LIMITS.expandedWidth && di.height >= DIFF_INSPECTOR_SIZE_LIMITS.expandedHeight);
    if (isExpanded) {
      const target = di.restoreSize ?? {
        width: DIFF_INSPECTOR_SIZE_LIMITS.defaultWidth,
        height: DIFF_INSPECTOR_SIZE_LIMITS.defaultHeight,
      };
      di.width = target.width;
      di.height = target.height;
      di.restoreSize = null;
    } else {
      di.restoreSize = { width: di.width, height: di.height };
      di.width = DIFF_INSPECTOR_SIZE_LIMITS.expandedWidth;
      di.height = DIFF_INSPECTOR_SIZE_LIMITS.expandedHeight;
    }
    saveDiffInspectorSize(di.width, di.height);
    cx.notify();
  }

  handleDiffResizeStart(axis, event, cx) {
    const di = this.diffInspector;
    if (!di || !event?.position) return;
    di.resize = {
      axis,
      startX: event.position.x,
      startY: event.position.y,
      startWidth: di.width,
      startHeight: di.height,
    };
    di.restoreSize = null;
    cx.notify();
  }

  handleDiffResizeMove(event, cx) {
    const di = this.diffInspector;
    if (!di?.resize || !event?.position) return;
    const dx = event.position.x - di.resize.startX;
    const dy = event.position.y - di.resize.startY;
    const next = computeResizedDiffSize(
      { width: di.resize.startWidth, height: di.resize.startHeight },
      dx,
      dy,
      di.resize.axis,
    );
    if (next.width !== di.width || next.height !== di.height) {
      di.width = next.width;
      di.height = next.height;
      cx.notify();
    }
  }

  handleDiffResizeEnd(cx) {
    const di = this.diffInspector;
    if (!di?.resize) return;
    di.resize = null;
    saveDiffInspectorSize(di.width, di.height);
    cx.notify();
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

  handleRefreshUsage(snapshot, provider, cx) {
    if (!snapshot || this.refreshingUsage) return;
    this.refreshingUsage = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await dispatchRefreshUsage(snapshot, provider, writeTextFile);
      } finally {
        cx.timer.after(2200, (cx) => {
          this.refreshingUsage = false;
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

  async loadFallbackMcpServers(snapshot, targetCwd) {
    const agentDir = snapshot?.identity?.agentDir;
    const cwd = snapshot?.project?.cwd ?? snapshot?.identity?.realCwd ?? snapshot?.identity?.cwd ?? targetCwd ?? "";
    if (!agentDir) return [];
    const cacheKey = `${agentDir}|${cwd}`;
    const cached = this.mcpFallbackCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 15_000) return cached.items;

    const [globalRaw, projectRaw] = await Promise.all([
      readTextFile(`${agentDir.replace(/\/+$/, "")}/mcp.json`).catch(() => null),
      cwd ? readTextFile(`${cwd.replace(/\/+$/, "")}/.pi/mcp.json`).catch(() => null) : Promise.resolve(null),
    ]);
    const items = parseMcpConfigFallback(globalRaw, projectRaw);
    this.mcpFallbackCache.set(cacheKey, { at: Date.now(), items });
    return items;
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
          this.fallbackMcpServers = await this.loadFallbackMcpServers(activeSnap, ctx.cwd);
        } else {
          this.agentLiveSteps = new Map();
          this.historicalTasks = [];
          this.fallbackMcpServers = [];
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

    if (this.diffInspector) {
      const di = this.diffInspector;
      const diffState = di.selectedPath ? (di.diffCache.get(di.selectedPath) ?? null) : null;
      const isExpanded = Boolean(di.restoreSize)
        || (di.width >= DIFF_INSPECTOR_SIZE_LIMITS.expandedWidth && di.height >= DIFF_INSPECTOR_SIZE_LIMITS.expandedHeight);
      return renderDiffInspector({
        cwd: di.cwd,
        files: di.files,
        selectedPath: di.selectedPath,
        branch: di.branch,
        repoContext: di.repoContext,
        treeFilter: di.treeFilter,
        collapsedDirs: di.collapsedDirs,
        viewMode: di.viewMode,
        diffState,
        copiedKind: di.copiedKind,
        width: di.width,
        height: di.height,
        isExpanded,
        isResizing: Boolean(di.resize),
        focusHandle: di.focus,
        treeScroll: di.treeScroll,
        diffScroll: di.diffScroll,
        t,
        onSelectFile: (relPath, cx) => {
          di.selectedPath = relPath;
          this.loadDiffForPath(relPath, cx);
          cx.notify();
        },
        onToggleDir: (dirKey, cx) => {
          const next = new Set(di.collapsedDirs);
          if (next.has(dirKey)) next.delete(dirKey);
          else next.add(dirKey);
          di.collapsedDirs = next;
          cx.notify();
        },
        onSetFilter: (filter, cx) => {
          di.treeFilter = filter;
          cx.notify();
        },
        onSetViewMode: (mode, cx) => {
          di.viewMode = mode;
          cx.notify();
        },
        onCopyPath: (_e, cx) => {
          if (!di.selectedPath) return;
          this.setDiffCopied("path", di.selectedPath, cx);
        },
        onCopyAbsPath: (absPath, cx) => {
          if (!absPath) return;
          this.setDiffCopied("absPath", absPath, cx);
        },
        onCopyDiff: (_e, cx) => {
          const rawDiff = diffState?.parsed?.rawDiff;
          if (!rawDiff) return;
          this.setDiffCopied("diff", rawDiff, cx);
        },
        onOpenUrl: (url, cx) => {
          if (typeof url === "string" && url.startsWith("https://")) {
            cx.open_url(url);
          }
        },
        onOpenFolder: (dir) => {
          if (typeof dir === "string" && dir.startsWith("/")) {
            exec("xdg-open", [dir]).catch(() => {});
          }
        },
        onToggleExpand: (_e, cx) => this.handleDiffToggleExpand(cx),
        onResizeStart: (axis, e, cx) => this.handleDiffResizeStart(axis, e, cx),
        onResizeMove: (e, cx) => this.handleDiffResizeMove(e, cx),
        onResizeEnd: (cx) => this.handleDiffResizeEnd(cx),
        onClose: () => closeOverlay(props().overlay),
      });
    }

    const ctx = readFocusedContext();
    const termKey = `${ctx.pane ?? ""}|${ctx.terminal ?? ""}|${ctx.cwd ?? ""}`;
    if (!checking() && termKey !== this.lastTerminalKey) {
      this.lastTerminalKey = termKey;
      this.changesShowAll = false;
      this.mcpShowDisabled = false;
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
              onInspectFile: (file) => this.handleInspectChange(snapshot, file),
              onCopyFilePath: (relPath, cx) => this.handleCopyChangePath(relPath, cx),
            }),
          )
          .child(
            renderStatsCard(snapshot, t, {
              collapsed: Boolean(this.collapsed.stats),
              refreshingUsage: Boolean(this.refreshingUsage),
              onToggle: (_e, cx) => this.toggleCard("stats", cx),
              onRefreshUsage: (provider, cx) => this.handleRefreshUsage(snapshot, provider, cx),
            }),
          )
          .child(
            renderIntegrationsCard(snapshot, companion, t, {
              collapsed: Boolean(this.collapsed.integrations),
              onToggle: (_e, cx) => this.toggleCard("integrations", cx),
            }),
          )
          .child(
            renderMcpServersCard(companion, this.fallbackMcpServers, t, {
              collapsed: Boolean(this.collapsed.mcp),
              showDisabled: Boolean(this.mcpShowDisabled),
              onToggle: (_e, cx) => this.toggleCard("mcp", cx),
              onToggleDisabled: (_e, cx) => {
                this.mcpShowDisabled = !this.mcpShowDisabled;
                cx.notify();
              },
            }),
          ),
      );
  }
}
