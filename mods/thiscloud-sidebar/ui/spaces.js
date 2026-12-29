// Workspace spaces for Thiscloud Sidebar:
// - Groups spaces into Active (has live agents) on top and Inactive below.
// - Deterministically sorts both groups alphabetically while keeping linked
//   worktrees attached to their parent checkout.
// - Allows minimizing/hiding the Inactive group without fighting Herdr space order.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  agents,
  spaces,
  machines,
  panes,
  run,
  openOverlay,
  exec,
  hc,
  shared,
  setShared,
  settings,
  watchFolder,
  window,
  checking,
  layoutOptions,
} from "herdr";
import {
  collectActiveSpaceIds,
  partitionAndSortSpaces,
  resolveSpaceGitFallbackMs,
  shouldWatchSpaceGitRepo,
} from "../domain/spaces-filter-model.js";

export function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

function spaceLocations(sp, ps) {
  const spaceByTab = new Map();
  const cwdBySpace = new Map();
  for (const s of sp) for (const tab of s.tabs ?? []) spaceByTab.set(tab.id, s.id);
  for (const pane of ps) {
    const id = spaceByTab.get(pane.tab);
    if (id && pane.cwd && !cwdBySpace.has(id)) cwdBySpace.set(id, pane.cwd);
  }
  const locations = sp.map((s) => {
    const machine = s.machine ?? null;
    const cwd = cwdBySpace.get(s.id) ?? s.folder;
    return { machine, cwd, key: JSON.stringify([machine, cwd]) };
  });
  return { spaceByTab, locations };
}

const RAIL_CELL = 32;
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};

const GIT_READ_FLAGS = ["--no-optional-locks"];
const AT_ONCE = 4;
const WATCH_DEBOUNCE_MS = 1000;

async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

export const PALETTE = [
  ["ansi6", "Cyan"],
  ["ansi3", "Yellow"],
  ["ansi4", "Blue"],
  ["ansi5", "Magenta"],
  ["ansi2", "Green"],
  ["ansi1", "Red"],
];
export const DEFAULT_COLOR = PALETTE[0][0];
const STRONG = {
  ansi6: "#1b8a7e",
  ansi3: "#c8653a",
  ansi4: "#3f74d9",
  ansi5: "#7461e0",
  ansi2: "#2f8f55",
  ansi1: "#c24f84",
};
const lettersOn = () => layoutOptions().space_marks === "letter";

const colorFill = (t, color) =>
  typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
    ? color
    : t[color ?? DEFAULT_COLOR] ?? t[DEFAULT_COLOR];

export const markFill = (t, color) => (lettersOn() && STRONG[color ?? DEFAULT_COLOR]) || colorFill(t, color);

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

const letterMark = (name, fill, size, textSize) =>
  h_flex()
    .size(size)
    .flex_none()
    .rounded(5)
    .bg(fill)
    .items_center()
    .justify_center()
    .text_size(textSize)
    .font_bold()
    .text_color(
      /^#[0-9a-f]{6}$/i.test(fill) && !Object.values(STRONG).includes(fill) && luminance(fill) > 0.18
        ? "#1b1b1b"
        : "#ffffff",
    )
    .child(EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?"));

function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

function tone(t, status) {
  return t[status] ?? t.unknown;
}

export async function coreMachines() {
  const result = await hc(["machine", "ls", "--json"]);
  return result.code === 0 ? (JSON.parse(result.stdout).machines ?? []).filter((m) => !m.temporary) : null;
}

export class SpaceList {
  constructor(cx, persist) {
    this.persist = persist;
    this.git = {};
    this.checked = {};
    this.unsure = new Set();
    this.pending = new Set();
    this.busy = {};
    this.ready = {};
    this.at = {};
    this.watching = new Map();
    this.watchDebounceTimers = new Map();
    this.watchableKeys = new Set();
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.activeAt = -1;
    this.firstVisibleSpaceId = null;
    this.machines = [];
    this.machinesLoaded = false;
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) {
        this.reconnecting = {};
      }
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch {
      this.reconnecting = {};
    }
    try {
      this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]"));
    } catch {
      this.folded = new Set();
    }
    this._timers = [];
    if (checking()) return;
    this.refreshMachines(cx);
    this._timers.push(
      cx.timer.every(30000, (c) => {
        if (window()?.visible && window()?.active !== false) this.refreshMachines(c);
      }),
    );
    this._timers.push(
      cx.timer.every(2000, (c) => {
        if (window()?.visible && window()?.active !== false) this.checkNew(c);
      }),
    );
  }

  close() {
    for (const timer of this._timers ?? []) {
      timer?.cancel?.();
    }
    this._timers = [];
    if (this.watchDebounceTimers) {
      for (const timer of this.watchDebounceTimers.values()) {
        timer?.cancel?.();
      }
      this.watchDebounceTimers.clear();
    }
    if (this.watching) {
      for (const pending of this.watching.values()) {
        pending?.cancel?.();
      }
      this.watching.clear();
    }
  }

  save(key, value) {
    if (this.persist) localStorage.setItem(key, JSON.stringify(value));
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    const ms = machines();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes(), ms);
    for (const key of this.watchableKeys ?? []) {
      const gitInfo = this.git[key];
      if (gitInfo?.repoPath && !this.watching.has(gitInfo.repoPath)) {
        const [on] = JSON.parse(key);
        if (!on) this.watch(gitInfo.repoPath, cx);
      }
    }
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id))) cx.notify();
  }

  due(now, sp, ps, ms) {
    const { spaceByTab, locations } = spaceLocations(sp, ps);
    const at = Object.fromEntries(sp.map((s, i) => [s.id, locations[i].key]));
    const placeByKey = new Map();
    for (const loc of locations) if (loc.cwd) placeByKey.set(loc.key, loc.machine);
    const keys = new Set(placeByKey.keys());
    for (const k of Object.keys(this.git)) {
      if (!keys.has(k)) {
        delete this.git[k];
        delete this.checked[k];
        this.unsure.delete(k);
      }
    }
    const activeSpaceId = sp.find((s) => s.active)?.id ?? null;
    const activeAgentSpaceIds = collectActiveSpaceIds(typeof agents === "function" ? agents() : [], sp);
    const watchableKeys = new Set();
    for (const s of sp) {
      const key = at[s.id];
      if (!key || !placeByKey.has(key)) continue;
      const machine = placeByKey.get(key);
      if (
        shouldWatchSpaceGitRepo({
          isLocal: !machine,
          isActiveSpace: s.id === activeSpaceId,
          hasActiveAgent: activeAgentSpaceIds.has(s.id),
        })
      ) {
        watchableKeys.add(key);
      }
    }
    this.watchableKeys = watchableKeys;

    const watchedRepos = new Set();
    for (const key of watchableKeys) {
      const repo = this.git[key]?.repo;
      if (repo) watchedRepos.add(repo);
    }
    for (const [repo, pending] of this.watching) {
      if (!watchedRepos.has(JSON.stringify([null, repo]))) {
        this.watching.delete(repo);
        pending.cancel();
      }
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) {
      if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    }
    this.at = at;
    const busy = {};
    for (const p of ps) {
      const space = spaceByTab.get(p.tab);
      if (!p.terminal || !space) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[space], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    const returned = new Set();
    for (const m of ms) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) returned.add(m.name);
      this.ready[m.name] = ready;
    }
    const active = window()?.active;
    const activeKey = activeSpaceId ? at[activeSpaceId] : null;
    for (const [key, machine] of placeByKey) {
      if (returned.has(machine)) due.add(key);
      const gitInfo = this.git[key];
      const isLocalWatched = Boolean(!machine && gitInfo?.repoPath && this.watching.has(gitInfo.repoPath));
      const fallbackMs = resolveSpaceGitFallbackMs({
        isActiveSpace: key === activeKey,
        isLocalWatched,
      });
      if (
        active &&
        (gitInfo || this.unsure.has(key)) &&
        !this.folded.has(machine) &&
        now - (this.checked[key] ?? 0) > fallbackMs
      ) {
        due.add(key);
      }
    }
    return due;
  }

  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async (c) => {
      try {
        const known = await coreMachines();
        if (known) {
          this.machines = known;
          this.machinesLoaded = true;
          let repaired = false;
          for (const machine of known) {
            if (machine.state !== "connected" || !Object.hasOwn(this.reconnecting, machine.name)) continue;
            if (this.reconnecting[machine.name].busy) continue;
            delete this.reconnecting[machine.name];
            repaired = true;
          }
          if (repaired) this.save("machines.reconnecting", this.reconnecting);
        }
      } catch {}
      c.notify();
    });
  }

  rebuilt(machine) {
    return (
      machine?.state === "unreachable" &&
      /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "")
    );
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = (this.reconnecting[name] ??= { machine, removed: false });
    state.busy = true;
    state.error = null;
    this.save("machines.reconnecting", this.reconnecting);
    cx.notify();
    cx.spawn(async (c) => {
      try {
        const ask = async (args) => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try {
              error = JSON.parse(r.stdout || r.stderr).error?.message;
            } catch {}
            throw new Error(error || r.stderr || r.stdout || "No se pudo conectar.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          this.save("machines.reconnecting", this.reconnecting);
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        this.save("machines.folded", [...this.folded]);
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      this.save("machines.reconnecting", this.reconnecting);
      this.refreshMachines(c);
      c.notify();
    });
  }

  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (c) => {
      while (this.pending.size) {
        const batch = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(
          Array.from({ length: Math.min(AT_ONCE, batch.length) }, async () => {
            while (next < batch.length) await this.check(batch[next++], c);
          }),
        );
      }
      this.refreshing = false;
      c.notify();
    });
  }

  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      const existing = this.git[key];
      let top = existing?.top ?? null;
      let repo = existing?.repoPath ?? null;
      if (!top || !repo) {
        const rev = await exec(
          "git",
          [...GIT_READ_FLAGS, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"],
          { cwd, on },
        );
        const revLines = (rev.stdout ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (rev.code !== 0 || revLines.length < 2) {
          if (!/not a git repository/i.test(rev.stderr ?? "")) {
            this.unsure.add(key);
            this.git[key] ??= null;
          } else {
            this.git[key] = null;
          }
          return;
        }
        [top, repo] = revLines;
      }
      const [branch, counts] = await both(
        exec("git", [...GIT_READ_FLAGS, "symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", [...GIT_READ_FLAGS, "rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] =
        counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = {
        name,
        branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)",
        ahead,
        behind,
        top,
        repoPath: repo,
        repo: JSON.stringify([on, repo]),
        linked: repo !== `${top}/.git`,
      };
      this.git[key] = info;
      if (!on && this.watchableKeys?.has(key)) this.watch(repo, cx);
    } catch {
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (c) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          if (!this.watchDebounceTimers.has(repo)) {
            const timer = c.timer.after(WATCH_DEBOUNCE_MS, (laterCx) => {
              this.watchDebounceTimers.delete(repo);
              const latestKeys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
              if (latestKeys.length) this.refreshGit(latestKeys, laterCx);
            });
            this.watchDebounceTimers.set(repo, timer);
          }
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  menu(w) {
    const zoom = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
    const winH = Number(window()?.bounds?.height);
    const maxViewportH = Number.isFinite(winH) && winH > 120 ? Math.max(220, Math.floor(winH / zoom) - 24) : 440;
    const height = Math.min(maxViewportH, 420);
    openOverlay({
      mod: "thiscloud-sidebar",
      kind: "popup",
      width: 276,
      height,
      props: { menu: "space", space: w.id },
    });
  }

  // Group linked worktrees immediately under their main checkout visually,
  // without issuing `space.move` RPCs that would fight Active/Inactive ordering.
  ordered(sp) {
    const { locations } = spaceLocations(sp, panes());
    const now = Date.now();
    const list = sp.map((w, i) => {
      const key = locations[i].key;
      if (!this.shown.has(w.id) && (key in this.git || now - (this.born[w.id] ??= now) > 1500)) {
        this.shown.add(w.id);
      }
      return { w, i, g: this.git[key] ?? null };
    });
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const worktrees = new Map();
    for (const r of list) {
      if (!nested(r)) continue;
      if (!worktrees.has(r.g.repo)) worktrees.set(r.g.repo, []);
      worktrees.get(r.g.repo).push({ ...r, tree: true });
    }
    const out = [];
    const placed = new Set();
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: false });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      for (const k of worktrees.get(r.g.repo) ?? []) out.push(k);
    }
    return out.filter((r) => this.shown.has(r.w.id));
  }

  renderPartition(
    rows,
    t,
    collapsed,
    colors,
    activeIds,
    { hideInactive, query = "", onToggleHideInactive, onClearSearch, sz, machineKey = "" },
  ) {
    const partitioned = partitionAndSortSpaces(rows, activeIds, { hideInactive, query });
    const effectiveHideInactive = !partitioned.isSearching && Boolean(hideInactive);
    const draw = (r) => {
      const fill = markFill(t, colors[r.w.id]);
      return collapsed ? this.compact(r, t, fill, sz) : this.row(r, t, fill, sz);
    };

    const children = [];
    let activeIndex = -1;
    let firstId = null;

    if (collapsed) {
      for (const r of partitioned.active) {
        if (!firstId) firstId = r.w.id;
        if (r.w.active && activeIndex < 0) activeIndex = children.length;
        children.push(draw(r));
      }
      if (!effectiveHideInactive && partitioned.visibleInactive.length > 0) {
        if (partitioned.activeCount > 0) {
          children.push(
            h_flex()
              .flex_none()
              .justify_center()
              .my(3)
              .child(div().w(18).h(1).bg(t.border)),
          );
        }
        for (const r of partitioned.visibleInactive) {
          if (!firstId) firstId = r.w.id;
          if (r.w.active && activeIndex < 0) activeIndex = children.length;
          children.push(draw(r));
        }
      }
      return { children, activeIndex, firstId };
    }

    const suffix = machineKey ? `-${machineKey}` : "";

    if (partitioned.isSearching && partitioned.activeCount === 0 && partitioned.inactiveCount === 0) {
      children.push(
        h_flex()
          .id(`thiscloud-search-empty${suffix}`)
          .h(28)
          .flex_none()
          .px(8)
          .mt(4)
          .gap(6)
          .items_center()
          .justify_between()
          .text_size(sz(11.5))
          .text_color(t.dim)
          .child("Sin resultados")
          .when(Boolean(onClearSearch), (el) =>
            el.child(
              div()
                .id(`thiscloud-search-clear-empty${suffix}`)
                .px(6)
                .py(2)
                .rounded(5)
                .cursor_pointer()
                .text_color(t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_click((_e, cx) => onClearSearch(cx))
                .child("Limpiar"),
            ),
          ),
      );
      return { children, activeIndex, firstId };
    }

    if (partitioned.activeCount > 0) {
      children.push(
        h_flex()
          .id(`thiscloud-active-header${suffix}`)
          .h(24)
          .flex_none()
          .px(8)
          .mt(2)
          .gap(6)
          .items_center()
          .text_size(sz(11))
          .font_medium()
          .text_color(t.dim)
          .child(div().size(6).rounded_full().flex_none().bg(t.ansi2))
          .child(div().child("Activos"))
          .child(div().text_color(t.dim).opacity(0.8).child(String(partitioned.activeCount))),
      );
      for (const r of partitioned.active) {
        if (!firstId) firstId = r.w.id;
        if (r.w.active && activeIndex < 0) activeIndex = children.length;
        children.push(draw(r));
      }
    } else if (effectiveHideInactive && partitioned.inactiveCount > 0) {
      children.push(
        h_flex()
          .id(`thiscloud-active-empty${suffix}`)
          .h(24)
          .flex_none()
          .px(8)
          .mt(2)
          .items_center()
          .text_size(sz(11.5))
          .text_color(t.dim)
          .child("Sin spaces activos"),
      );
    }

    if (partitioned.inactiveCount > 0) {
      const inactiveHeader = h_flex()
        .id(`thiscloud-inactive-toggle${suffix}`)
        .h(26)
        .flex_none()
        .px(8)
        .mt(partitioned.activeCount > 0 ? 6 : 2)
        .gap(6)
        .items_center()
        .rounded(6)
        .text_size(sz(11))
        .font_medium()
        .text_color(t.dim)
        .when(!partitioned.isSearching, (el) =>
          el
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip(effectiveHideInactive ? "Mostrar spaces inactivos" : "Minimizar spaces inactivos")
            .on_click((_e, cx) => onToggleHideInactive?.(cx)),
        )
        .child(
          svg(`mods/workspace-chrome/chevron-${effectiveHideInactive ? "right" : "down"}.svg`)
            .size(11)
            .flex_none(),
        )
        .child(div().child("Inactivos"))
        .child(div().text_color(t.dim).opacity(0.8).child(String(partitioned.inactiveCount)))
        .child(div().flex_1())
        .when(effectiveHideInactive, (el) =>
          el.child(div().text_size(sz(10.5)).text_color(t.dim).opacity(0.75).child("ocultos")),
        );

      children.push(inactiveHeader);
      if (!effectiveHideInactive) {
        for (const r of partitioned.visibleInactive) {
          if (!firstId) firstId = r.w.id;
          if (r.w.active && activeIndex < 0) activeIndex = children.length;
          children.push(draw(r));
        }
      }
    }

    return { children, activeIndex, firstId };
  }

  grouped(t, collapsed, sp, ms, colors, agentList, opts) {
    const rows = this.ordered(sp);
    const activeIds = collectActiveSpaceIds(agentList, sp);
    const { sz } = opts;

    this.activeAt = -1;
    this.firstVisibleSpaceId = null;
    let before = 0;
    const remote = [
      ...new Set([
        ...rows.map((r) => r.w.machine).filter(Boolean),
        ...this.machines.map((m) => m.name),
        ...Object.keys(this.reconnecting),
      ]),
    ].sort();
    const loading = (m) => {
      const mLayout = ms.find((k) => k.name === m)?.layout;
      return (
        mLayout === "loading" ||
        (!mLayout && this.machines.some((k) => k.name === m && k.state === "connected")) ||
        sp.some((s) => (s.machine ?? null) === m && !this.shown.has(s.id))
      );
    };
    const loadingRow = (m) =>
      h_flex()
        .id(`machine-loading-${m ?? "local"}`)
        .h(28)
        .flex_none()
        .px(collapsed ? 0 : 8)
        .items_center()
        .when(collapsed, (el) => el.justify_center())
        .text_size(sz(12))
        .text_color(t.dim)
        .child(collapsed ? "…" : "Cargando…");

    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      const { children, activeIndex, firstId } = this.renderPartition(rows, t, collapsed, colors, activeIds, opts);
      this.activeAt = activeIndex;
      this.firstVisibleSpaceId = firstId;
      return children;
    }

    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find((k) => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const iconEl = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div()
        .absolute()
        .right(-3)
        .bottom(-2)
        .size(6)
        .rounded(3)
        .border_1()
        .border_color(t.chrome)
        .bg(connected ? t.ansi2 : t.dim);
      const head = h_flex()
        .id(`machine-${m ?? "local"}`)
        .h(26)
        .flex_none()
        .px(collapsed ? 0 : 8)
        .gap(7)
        .items_center()
        .text_size(sz(11))
        .text_color(t.dim)
        .when(collapsed, (el) =>
          el
            .mt(4)
            .w(RAIL_CELL)
            .justify_center()
            .rounded(6)
            .tooltip(
              login
                ? `${m} requiere login: ejecutá ${login}.`
                : m
                  ? `${m} · ${connected ? "conectada" : (machine?.state ?? "inactiva").replace(/_/g, " ")}`
                  : "Esta computadora",
            ),
        )
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) {
            run("app.settings", { section: "machines" });
            return;
          }
          folded ? this.folded.delete(m) : this.folded.add(m);
          this.save("machines.folded", [...this.folded]);
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, (el) =>
          el.child(
            div()
              .id(`machine-logout-${m}`)
              .flex_none()
              .text_color(t.blocked)
              .tooltip("Los agentes se detienen al desconectar. Clic para corregir.")
              .on_click((_e, cx) => {
                cx.stop_propagation();
                openOverlay({ mod: "machine-add", kind: "dialog", width: 560 });
              })
              .child("⚠"),
          ),
        )
        .when(!collapsed, (el) => el.child(iconEl))
        .when(collapsed, (el) =>
          el.child(div().relative().flex_none().child(iconEl).when(Boolean(m), (box) => box.child(badge))),
        )
        .when(!collapsed, (el) =>
          el
            .child(div().flex_1().truncate().child(m ?? "Esta computadora"))
            .when(!connected && !rebuilt && !login, (sub) =>
              sub.child(div().flex_none().child((machine?.state ?? "inactiva").replace(/_/g, " "))),
            )
            .when(rebuilt, (sub) =>
              sub.child(
                h_flex()
                  .flex_none()
                  .gap(3)
                  .items_center()
                  .child(div().max_w(140).truncate().child(repair?.error || "reconstruida ·"))
                  .child(
                    div()
                      .id(`machine-connect-${m}`)
                      .text_color(repair?.error ? t.blocked : t.muted)
                      .hover((s) => s.text_color(t.foreground))
                      .tooltip(repair?.error || "Esta máquina fue reemplazada. Clic para reconectar.")
                      .on_click((_e, cx) => {
                        cx.stop_propagation();
                        this.reconnect(machine, cx);
                      })
                      .child(repair?.busy ? "Conectando…" : "Conectar"),
                  ),
              ),
            )
            .when(connected, (sub) =>
              sub.child(
                div()
                  .id(`machine-add-${m ?? "local"}`)
                  .flex_none()
                  .px(4)
                  .rounded(4)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    run("space.new", { machine: m ?? "" });
                  })
                  .child("+"),
              ),
            )
            .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
            .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()),
        );
      const empty = h_flex()
        .id(`machine-new-${m ?? "local"}`)
        .h(28)
        .flex_none()
        .px(collapsed ? 0 : 8)
        .gap(7)
        .items_center()
        .rounded(7)
        .text_size(sz(12))
        .text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, (el) =>
          el
            .w(RAIL_CELL)
            .rounded(6)
            .justify_center()
            .tooltip(`Nuevo space en ${m ?? "esta computadora"}`)
            .child(
              h_flex()
                .size(18)
                .rounded(5)
                .border_1()
                .border_color(t.dim)
                .items_center()
                .justify_center()
                .child(svg("mods/workspace-chrome/plus.svg").size(10)),
            ),
        )
        .when(!collapsed, (el) =>
          el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("Nuevo space ahí"),
        );

      if (!collapsed && rebuilt) {
        before += 1;
        return [head];
      }
      const cell = collapsed ? railCell : (el) => el;
      const guidance =
        !collapsed && login
          ? [
              v_flex()
                .px(8)
                .pb(6)
                .gap(3)
                .flex_none()
                .child(div().text_size(sz(11)).text_color(t.blocked).child("requiere login: ejecutá"))
                .child(
                  h_flex()
                    .gap(5)
                    .items_center()
                    .child(
                      div().flex_1().min_w(0).truncate().tooltip(login).text_size(sz(11)).text_color(t.muted).child(login),
                    )
                    .child(
                      div()
                        .id(`machine-login-copy-${m}`)
                        .flex_none()
                        .px(5)
                        .py(2)
                        .rounded(4)
                        .text_size(sz(11))
                        .text_color(t.foreground)
                        .bg(t.raised)
                        .cursor_pointer()
                        .hover((s) => s.bg(t.hover))
                        .on_click((_e, cx) => {
                          cx.stop_propagation();
                          cx.write_to_clipboard(login);
                          this.copiedLogin = login;
                          cx.notify();
                        })
                        .child(this.copiedLogin === login ? "Copiado" : "Copiar"),
                    ),
                ),
            ]
          : [];

      let body = [];
      let localActiveIndex = -1;
      if (!folded) {
        if (mine.length) {
          const part = this.renderPartition(mine, t, collapsed, colors, activeIds, {
            ...opts,
            machineKey: m ?? "local",
          });
          body = part.children;
          localActiveIndex = part.activeIndex;
          if (!this.firstVisibleSpaceId && part.firstId) this.firstVisibleSpaceId = part.firstId;
        } else {
          body = [loading(m) ? loadingRow(m) : cell(empty)];
        }
      }
      const items = [cell(head), ...guidance, ...body];
      if (localActiveIndex >= 0) this.activeAt = before + 1 + guidance.length + localActiveIndex;
      before += items.length;
      return items;
    });
  }

  gitTail(g, tree, name, t, sz) {
    const raw = g.branch ?? "detached";
    const fullName = name.toLowerCase();
    const emoji = EMOJI.exec(name)?.[0];
    const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
    const same = (a) => {
      const text = a.toLowerCase();
      return text === fullName || text === label;
    };
    const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
    const repo = tree || same(g.name) ? "" : g.name;
    const where = [repo, branch].filter(Boolean).join(" · ");
    return h_flex()
      .flex_auto()
      .min_w(where ? SIDE_MIN : 0)
      .gap(5)
      .justify_end()
      .items_center()
      .text_size(sz(11.5))
      .text_color(t.dim)
      .when(Boolean(where), (el) => el.child(div().min_w(0).max_w(110).truncate().tooltip(where).child(where)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().child(`↑${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().child(`↓${g.behind}`)));
  }

  row({ w, g, tree }, t, fill, sz) {
    const on = w.active;
    const emoji = EMOJI.exec(w.name)?.[0];
    const letters = lettersOn();
    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(tree ? 28 : 30)
      .flex_none()
      .justify_center()
      .rounded(7)
      .cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), (el) =>
            el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)),
          )
          .when(!tree && letters, (el) => el.child(letterMark(w.name, fill, 18, sz(10.5))))
          .when(!tree && !letters, (el) =>
            el.child(
              h_flex()
                .w(15)
                .flex_none()
                .items_center()
                .justify_center()
                .child(emoji ? div().text_size(sz(13)).child(emoji) : div().size(9).rounded(3).bg(fill)),
            ),
          )
          .child(
            div()
              .flex_initial()
              .min_w(SIDE_MIN)
              .truncate()
              .text_color(on ? t.foreground : t.muted)
              .child(emoji && !tree ? w.name.slice(emoji.length).trimStart() : w.name),
          )
          .child(g ? this.gitTail(g, tree, w.name, t, sz) : div().flex_1()),
      );
  }

  compact({ w }, t, fill, sz) {
    const emoji = EMOJI.exec(w.name)?.[0];
    return railCell(
      h_flex()
        .id(`space-${w.id}`)
        .relative()
        .w(RAIL_CELL)
        .h(26)
        .rounded(6)
        .justify_center()
        .items_center()
        .cursor_pointer()
        .when(w.active, (el) => el.bg(t.selected))
        .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click(() => run("space.select", { id: w.id }))
        .on_mouse_down("right", () => this.menu(w))
        .tooltip(w.name)
        .child(
          lettersOn()
            ? letterMark(w.name, fill, 18, sz(10.5))
            : emoji
              ? div().text_size(sz(14)).child(emoji)
              : div().size(12).rounded(4).bg(fill).opacity(w.active ? 1 : 0.75),
        )
        .child(div().absolute().right(2).text_size(sz(10)).text_color(tone(t, w.status)).child(glyph(w.status))),
    );
  }

  rows(t, collapsed, sp, agentList, opts) {
    const ms = machines();
    const colors = { ...(shared("space.colors") ?? {}) };
    let changed = false;
    if (
      sp.length &&
      this.machinesLoaded &&
      ms.length &&
      ms.every((m) => m.layout === "ready") &&
      this.machines.every((m) => m.state === "connected" && ms.some((slot) => slot.name === m.name))
    ) {
      const ids = new Set(sp.map((p) => p.id));
      for (const id of Object.keys(colors)) {
        if (ids.has(id)) continue;
        delete colors[id];
        changed = true;
      }
    }
    const counts = new Map(PALETTE.map(([token]) => [token, 0]));
    for (const color of Object.values(colors)) {
      if (counts.has(color)) counts.set(color, counts.get(color) + 1);
    }
    for (const p of sp) {
      if (colors[p.id] || p.name === "~") continue;
      let color = DEFAULT_COLOR;
      for (const [token, count] of counts) if (count < counts.get(color)) color = token;
      colors[p.id] = color;
      counts.set(color, counts.get(color) + 1);
      changed = true;
    }
    if (changed) setShared("space.colors", colors);
    return this.grouped(t, collapsed, sp, ms, colors, agentList, opts);
  }
}
