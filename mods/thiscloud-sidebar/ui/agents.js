import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import {
  agents,
  checking,
  exec,
  focused,
  hc,
  home,
  knownAgents,
  layoutOptions,
  openOverlay,
  panes,
  run,
  setAgentOrder,
  setShared,
  settings,
  shared,
  spaces,
  terminals,
  window,
} from "herdr";
import {
  buildAgentMenuItems,
  parseAgentProcessEnv,
  resolveDuplicateLaunchSpec,
} from "../domain/agent-menu-model.js";
import { AGENT_MENU_ACTION_SHARED_KEY } from "./agent-menu.js";
import { NEW_MENU_HOMES_SHARED_KEY } from "../domain/space-menu-model.js";

const rank = { blocked: 4, done: 3, working: 2, idle: 1 };
const urgency = (status) => rank[status] ?? 0;
const sections = { blocked: "Needs you", done: "Done", working: "Working", idle: "Idle" };
export const groupedBySpace = () => shared("agents.sort") === "grouped";

const clean = (s) =>
  (s ?? "")
    .replace(
      /^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u,
      "",
    )
    .trim();

function labelsFor(list) {
  const leads = new Map();
  for (const pane of panes()) {
    if (!pane.terminal) continue;
    const lead = leads.get(pane.tab);
    if (!lead || (!lead.program?.agent && (pane.program?.agent || (!lead.focused && pane.focused)))) {
      leads.set(pane.tab, pane);
    }
  }
  const tabs = new Map(spaces().flatMap((s) => s.tabs).map((tab) => [tab.id, tab]));
  const counts = new Map();
  for (const a of list) counts.set(a.tab, (counts.get(a.tab) ?? 0) + 1);
  const labels = new Map();
  const seen = new Map();
  for (const a of list) {
    const tab = tabs.get(a.tab);
    const many = counts.get(a.tab) > 1;
    const lead = many ? a : leads.get(a.tab);
    const program = lead?.program?.name;
    const live = clean(lead?.title);
    const isPath = /^[~/]|^[A-Za-z]:\\/.test((lead?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
    const telling =
      live &&
      live !== (lead?.terminal ?? lead?.address) &&
      live !== program &&
      !isPath &&
      !live.includes("@") &&
      live.toLowerCase() !== lead?.program?.key;
    const label = tab
      ? (tab.name === program || !tab.named || many) && telling
        ? live
        : tab.name
      : a.title || a.program?.name || "";
    const detail = /^\d+$/.test(label) ? null : label;
    const key = JSON.stringify([a.space_name, detail]);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    labels.set(a.address, { label, detail, key });
  }
  for (const entry of labels.values()) {
    if (entry.detail === null && seen.get(entry.key) > 1) entry.detail = entry.label;
  }
  return labels;
}

function age(ms) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

function appIcon(program, size, t) {
  if (!program?.icon) return null;
  return program.tint
    ? svg(program.icon).size(size).flex_none().text_color(t.foreground)
    : image(program.icon).size(size).flex_none();
}

function mark(t, status, sz, compact = false) {
  if (status === "blocked") {
    return h_flex()
      .h(18)
      .px(compact ? 4 : 6)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(5)
      .bg(`${t.blocked}26`)
      .text_color(t.blocked)
      .text_size(sz(10.5))
      .font_semibold()
      .child(compact ? "!" : "Needs you");
  }
  const slot = h_flex().w(14).flex_none().items_center().justify_center();
  if (status === "working") {
    return slot.child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
  }
  const dot = div().size(7).rounded_full();
  if (status === "idle") return slot.child(dot.border(1.5).border_color(t.idle ?? t.dim));
  return status === "done" ? slot.child(dot.bg(t.done)) : slot;
}

function helperChoices() {
  try {
    const value = JSON.parse(localStorage.getItem("helpers.folded") ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
const saveHelperChoices = (choices) => localStorage.setItem("helpers.folded", JSON.stringify(choices));

function estimateMenuHeight(agentProps) {
  const items = buildAgentMenuItems(agentProps);
  const separators = items.filter((item) => item.separated).length;
  const rawHeight = 36 + items.length * 32 + separators * 9 + 18;
  const zoom = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
  const winH = Number(window()?.bounds?.height);
  const maxViewportH = Number.isFinite(winH) && winH > 120 ? Math.max(180, Math.floor(winH / zoom) - 24) : 520;
  return Math.min(maxViewportH, rawHeight);
}

export class AgentList {
  constructor(cx, persist) {
    this.persist = persist;
    this.cx = cx;
    this.lastHandledActionSeq = 0;
    this.idleOpen = localStorage.getItem("idle.open") === "true";
    this.folded = new Set();
    this.pendingPins = new Map();
    this.writingPins = new Set();
    this.restoringPins = new Set();
    try {
      this.changed = JSON.parse(localStorage.getItem("agents.changed") ?? "{}");
    } catch {
      this.changed = {};
    }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) {
      this.changed = {};
    }
    this._timers = [];
    if (checking()) return;
    if (persist) {
      this._timers.push(
        cx.timer.every(30000, (c) => {
          if (window()?.visible && agents().length) c.notify();
        }),
      );
    }
  }

  close() {
    for (const timer of this._timers ?? []) {
      timer?.cancel?.();
    }
    this._timers = [];
  }

  openAgentMenu(agent, displayTitle) {
    const tab = spaces()
      .flatMap((s) => s.tabs ?? [])
      .find((t) => t.id === agent.tab);
    const menuProps = {
      menu: "agent",
      address: agent.address,
      pane: agent.pane ?? null,
      tab: agent.tab ?? null,
      tabPanes: tab?.panes ?? 1,
      space: agent.space ?? null,
      spaceName: agent.space_name ?? null,
      app: agent.app ?? null,
      programKey: agent.program?.key ?? null,
      programName: agent.program?.name ?? null,
      status: agent.status ?? "idle",
      pinned: Boolean(agent.pinned),
      title: displayTitle || agent.tab_name || agent.title || agent.program?.name || agent.address,
    };
    openOverlay({
      mod: "thiscloud-sidebar",
      kind: "popup",
      width: 260,
      height: estimateMenuHeight(menuProps),
      props: menuProps,
    });
  }

  restorePins(all) {
    const stored = localStorage.getItem("agents.pendingPins");
    if (!stored) return;
    let pins;
    try {
      pins = JSON.parse(stored);
    } catch {
      return;
    }
    if (!Array.isArray(pins) || !pins.length) return;

    const live = new Map(
      all.filter((terminal) => terminal.state === "live").map((terminal) => [terminal.address, terminal]),
    );
    const pending = pins.filter((address) => {
      if (typeof address !== "string" || !address) return false;
      const terminal = live.get(address);
      if (!terminal || terminal.labels?.["herdr.pinned"]) {
        this.restoringPins.delete(address);
        return !terminal;
      }
      if (!this.restoringPins.has(address)) {
        this.restoringPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length !== pins.length) {
      localStorage.setItem("agents.pendingPins", JSON.stringify(pending));
    }
  }

  togglePin(agent, cx) {
    const request = this.pendingPins.get(agent.address);
    this.writePin(agent.address, !(request?.visible ? request.pinned : agent.pinned), cx);
  }

  writePin(address, pinned, cx) {
    const request = { pinned, accepted: false, visible: true };
    this.pendingPins.set(address, request);
    this.hovered = null;
    cx.notify();
    cx.timer.after(4000, (c) => {
      if (this.pendingPins.get(address) !== request) return;
      request.visible = false;
      if (request.accepted) this.pendingPins.delete(address);
      c.notify();
    });

    if (this.writingPins.has(address)) return;
    this.writingPins.add(address);
    cx.spawn(async (c) => {
      try {
        for (let next = this.pendingPins.get(address); next; next = this.pendingPins.get(address)) {
          let accepted = false;
          try {
            const result = await hc(["label", address, `herdr.pinned=${next.pinned ? "1" : ""}`]);
            accepted = result.code === 0;
          } catch {}
          if (this.pendingPins.get(address) !== next) continue;
          if (accepted && next.visible) next.accepted = true;
          else this.pendingPins.delete(address);
          c.notify();
          break;
        }
      } finally {
        this.writingPins.delete(address);
      }
    });
  }

  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const status = a.status === "done" ? "idle" : a.status;
      const previous = this.changed[a.address];
      if ((previous?.s ?? previous?.status) === status) continue;
      this.changed[a.address] = { s: status, at: now };
      dirty = true;
    }
    if (!dirty) return;
    const addresses = new Set(list.map((a) => a.address));
    for (const [address, entry] of Object.entries(this.changed)) {
      if (!addresses.has(address) && now - entry.at > 30 * 86400000) {
        delete this.changed[address];
      }
    }
    if (this.persist) {
      const choices = helperChoices();
      const stale = Object.keys(choices).filter((a) => !addresses.has(a) && !(a in this.changed));
      if (stale.length) {
        for (const a of stale) delete choices[a];
        saveHelperChoices(choices);
      }
      localStorage.setItem("agents.changed", JSON.stringify(this.changed));
    }
  }

  row(t, a, { label, detail }, members, now, byPriority, folded, forced, sz) {
    const toggle = (_e, cx) => {
      cx.stop_propagation();
      saveHelperChoices({ ...helperChoices(), [a.address]: !folded });
      cx.notify();
    };
    const duration = age(now - this.changed[a.address].at);
    const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
    const pic = appIcon(a.program, 15, t);
    const full = byPriority || a.pinned;
    const title = full ? a.space_name || label : detail ?? (/^\d+$/.test(label) ? a.program?.name || label : label);
    const helperStatus = members.reduce((top, kid) => (urgency(kid.status) > urgency(top) ? kid.status : top), null);
    return h_flex()
      .id(`agent-${a.address}`)
      .h(30)
      .px(8)
      .gap(7)
      .rounded(7)
      .flex_none()
      .items_center()
      .when(a.focused, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .cursor_pointer()
      .tooltip([a.space_name, detail, machine].filter(Boolean).join(" · "))
      .on_hover((over, cx) => {
        if (over) this.hovered = a.address;
        else if (this.hovered === a.address) this.hovered = null;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.openAgentMenu(a, detail || title);
      })
      .when(Boolean(pic), (el) =>
        el.child(
          div()
            .id(`agent-icon-${a.address}`)
            .flex_none()
            .child(pic)
            .when(members.length > 0 && !forced, (ic) => ic.on_click(toggle)),
        ),
      )
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .items_center()
          .gap(5)
          .child(
            div()
              .min_w(0)
              .max_w(full && detail ? 112 : 200)
              .truncate()
              .text_color(a.status === "idle" && !a.focused ? t.muted : t.foreground)
              .child(title),
          )
          .when(full && Boolean(detail), (sub) =>
            sub.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${detail}`)),
          ),
      )
      .when(Boolean(machine), (el) => el.child(div().text_size(sz(10)).text_color(t.dim).child(machine)))
      .when(members.length > 0, (el) =>
        el.child(
          h_flex()
            .id(`helper-fold-${a.address}`)
            .gap(2)
            .flex_none()
            .items_center()
            .text_size(sz(11.5))
            .text_color(folded ? t[helperStatus] ?? t.dim : t.dim)
            .when(!forced, (btn) =>
              btn
                .h(18)
                .px(3)
                .rounded(4)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_click(toggle)
                .tooltip(folded ? "Mostrar helpers" : "Ocultar helpers"),
            )
            .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11))
            .when(folded, (btn) => btn.child(String(members.length))),
        ),
      )
      .when(this.hovered === a.address, (el) =>
        el.child(
          div()
            .id(`pin-${a.address}`)
            .p(2)
            .rounded(4)
            .flex_none()
            .text_color(t.dim)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip(a.pinned ? "Desfijar" : "Fijar arriba")
            .on_click((_e, cx) => {
              cx.stop_propagation();
              this.togglePin(a, cx);
            })
            .child(svg(`mods/workspace-chrome/${a.pinned ? "pin-off" : "pin"}.svg`).size(13)),
        ),
      )
      .when(this.hovered !== a.address, (el) =>
        el.child(div().flex_none().text_size(sz(11.5)).text_color(t.dim).child(duration)),
      )
      .child(mark(t, a.status, sz, byPriority && !a.pinned));
  }

  subRow(t, parent, { terminal: k, status, lines }, shown, listed, byPriority, sz) {
    const pic = appIcon(k.program, 14, t);
    const label = k.name || k.template || k.program?.name || k.address;
    return h_flex()
      .id(`helper-${parent}-${k.address}`)
      .h(26)
      .pl(28)
      .pr(8)
      .rounded(7)
      .flex_none()
      .items_center()
      .when(k.address === shown, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .cursor_pointer()
      .on_click(() => run(listed.has(k.address) ? "pane.focus" : "terminal.peek", { terminal: k.address }))
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.openAgentMenu(
          {
            address: k.address,
            pane: null,
            tab: null,
            space: k.labels?.["herdr.space"] ?? null,
            space_name: null,
            app: k.report?.app ?? k.program?.key ?? null,
            program: k.program ?? null,
            status,
            pinned: Boolean(k.labels?.["herdr.pinned"]),
          },
          label,
        );
      })
      .children(
        lines.map((line) =>
          div()
            .self_start()
            .mt(-4)
            .w(9)
            .h(17)
            .mr(4)
            .flex_none()
            .when(Boolean(line), (el) => el.border_l(1.5).border_color(t.input))
            .when(line === "└" || line === "├", (el) => el.border_b(1.5).rounded_bl(6)),
        ),
      )
      .when(Boolean(pic), (el) => el.child(div().mr(8).child(pic)))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_color(k.address === shown ? t.foreground : t.muted)
          .child(label),
      )
      .child(mark(t, status, sz, byPriority));
  }

  consumeMenuAction() {
    const pending = shared(AGENT_MENU_ACTION_SHARED_KEY);
    if (!pending || typeof pending !== "object" || !pending.seq || pending.seq === this.lastHandledActionSeq) {
      return;
    }
    this.lastHandledActionSeq = pending.seq;
    setShared(AGENT_MENU_ACTION_SHARED_KEY, null);
    if (checking() || !this.cx) return;
    const { action, command, agent } = pending;
    if (!agent) return;

    if (action === "new-session") {
      this.cx.spawn(async (c) => {
        await this.runNewSession(c, agent, command || "/new");
      });
      return;
    }
    if (action === "duplicate") {
      this.cx.spawn(async () => {
        await this.runDuplicateAgent(agent);
      });
      return;
    }
    if (action === "interrupt" && agent.address) {
      this.cx.spawn(async () => {
        await hc(["interrupt", agent.address]).catch(() => null);
      });
    }
  }

  async readLocalProcessEnv(pid) {
    const num = Number(pid);
    if (!Number.isInteger(num) || num <= 0) return { agentDir: null, gentleConfigHome: null };
    const plat = window()?.platform;
    if ((plat && plat !== "linux") || (typeof home === "function" && !String(home() ?? "").startsWith("/"))) {
      return { agentDir: null, gentleConfigHome: null };
    }
    try {
      const res = await exec("sh", [
        "-c",
        'tr "\\0" "\\n" < "/proc/$1/environ" 2>/dev/null | grep -E "^(PI_CODING_AGENT_DIR|GENTLE_PI_CONFIG_HOME)=" || true',
        "_",
        String(num),
      ]);
      if (res.code === 0 && res.stdout) return parseAgentProcessEnv(res.stdout);
    } catch {}
    return { agentDir: null, gentleConfigHome: null };
  }

  async runNewSession(cx, agent, cmd) {
    const { address, pane, status } = agent;
    if (!address) return;
    if (pane) run("pane.focus", { pane });

    const deliver = async () => {
      let res = await hc(["send", "--force", address, cmd]).catch(() => null);
      if (!res || res.code !== 0) {
        await hc(["send", address, cmd]).catch(() => null);
      }
    };

    if (status === "working") {
      await hc(["interrupt", address]).catch(() => null);
      cx.timer.after(200, (c) => {
        c.spawn(async () => {
          await deliver();
        });
      });
      return;
    }
    await deliver();
  }

  async runDuplicateAgent(agent) {
    const { address, pane, space } = agent;
    const spaceObj = spaces().find((s) => s.id === space) ?? null;
    const paneObj = panes().find((p) => p.pane === pane || p.terminal === address) ?? null;
    const machine =
      spaceObj?.machine ?? (typeof address === "string" && address.includes("/") ? address.split("/")[0] : null);
    const where = machine ?? "";

    let terminalInfo = null;
    if (address) {
      try {
        const res = await hc(["get", address, "--json"]);
        if (res.code === 0 && res.stdout) terminalInfo = JSON.parse(res.stdout);
      } catch {}
    }

    const fgPid = terminalInfo?.foreground?.pid ?? null;
    const processEnv = !machine && fgPid ? await this.readLocalProcessEnv(fgPid) : null;
    const discoveredHomes = !machine ? (shared(NEW_MENU_HOMES_SHARED_KEY)?.[where] ?? []) : [];

    let knownList = [];
    try {
      knownList = (await knownAgents({ on: machine })) ?? [];
    } catch {}

    const spec = resolveDuplicateLaunchSpec({
      agent,
      terminalInfo,
      processEnv,
      discoveredHomes,
      knownAgentsList: knownList,
      paneCwd: paneObj?.cwd ?? null,
      spaceFolder: spaceObj?.folder ?? null,
    });

    const args = {};
    if (spec.space) args.space = spec.space;
    if (spec.folder) args.folder = spec.folder;
    if (Array.isArray(spec.argv) && spec.argv.length > 0) args.argv = spec.argv;
    run("tab.new", args);
  }

  rows(t, rail, sz) {
    this.consumeMenuAction();
    const all = terminals();
    if (this.persist) this.restorePins(all);
    const list = agents().map((agent) => {
      const request = this.pendingPins.get(agent.address);
      if (!request?.visible) return agent;
      if (request.accepted && agent.pinned === request.pinned) {
        this.pendingPins.delete(agent.address);
        return agent;
      }
      return { ...agent, pinned: request.pinned };
    });
    const listed = new Map(list.map((a) => [a.address, a.status]));
    const families = new Map();
    for (const k of all) {
      if (!k.parent || k.state !== "live") continue;
      if (!families.has(k.parent)) families.set(k.parent, []);
      families.get(k.parent).push(k);
    }
    const tree = (parent, lead = []) => {
      const members = families.get(parent) ?? [];
      return members.flatMap((k, i) => {
        const last = i === members.length - 1;
        const status =
          listed.get(k.address) ?? (k.status === "error" ? "blocked" : k.status === "done" ? "idle" : k.status);
        return [
          { terminal: k, status, lines: [...lead, last ? "└" : "├"] },
          ...tree(k.address, [...lead, last ? "" : "│"]),
        ];
      });
    };
    const helpers = new Map(list.map((a) => [a.address, tree(a.address)]));
    const nested = new Set([...helpers.values()].flatMap((ks) => ks.map((k) => k.terminal.address)));
    const statusOf = (a) =>
      [a.status, ...helpers.get(a.address).map((k) => (k.status === "done" ? "idle" : k.status))].reduce(
        (top, next) => (urgency(next) > urgency(top) ? next : top),
        null,
      );
    const now = Date.now();
    this.track(list, now);
    const top = list
      .filter((a) => rail || a.pinned || !nested.has(a.address))
      .map((a) => ({ agent: a, state: statusOf(a) }));
    const byPriority = !groupedBySpace();
    if (byPriority) {
      top.sort(
        (a, b) =>
          urgency(b.state) - urgency(a.state) ||
          this.changed[b.agent.address].at - this.changed[a.agent.address].at ||
          b.agent.seq - a.agent.seq,
      );
    }
    const pinned = top.filter((item) => item.agent.pinned);
    const rest = top.filter((item) => !item.agent.pinned);

    const ordered = [...pinned, ...rest];
    setAgentOrder(ordered.map(({ agent }) => agent.address));

    if (rail) {
      return ordered.map(({ agent: a }, i) =>
        h_flex()
          .flex_none()
          .justify_center()
          .child(
            h_flex()
              .id(`agent-${a.address}`)
              .w(36)
              .h(26)
              .px(1)
              .gap(3)
              .rounded(6)
              .flex_none()
              .items_center()
              .cursor_pointer()
              .when(a.focused, (el) => el.bg(t.selected))
              .hover((s) => s.bg(t.hover))
              .tooltip(`${a.space_name} · ${a.tab_name}`)
              .on_click(() => run("pane.focus", { pane: a.pane }))
              .on_mouse_down("right", (_e, cx) => {
                cx.stop_propagation();
                this.openAgentMenu(a, a.tab_name || a.space_name);
              })
              .child(
                h_flex()
                  .flex_1()
                  .min_w(0)
                  .justify_end()
                  .child(
                    appIcon(a.program, 15, t) ??
                      div()
                        .text_color(a.focused ? t.foreground : t.muted)
                        .child(String(i + 1)),
                  ),
              )
              .child(mark(t, a.status, sz, true)),
          ),
      );
    }

    const titles = labelsFor(ordered.map(({ agent }) => agent));
    const shown = focused()?.agent;
    const groups = pinned.length ? [{ id: "pinned", label: "Fijados", members: pinned }] : [];
    for (const item of rest) {
      const { agent, state } = item;
      const section = state ?? "idle";
      const id = byPriority ? `status-${section}` : `space-${agent.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(item);
      else {
        groups.push({
          id,
          label: byPriority ? sections[section] : agent.space_name,
          members: [item],
          state: byPriority ? section : null,
        });
      }
    }
    return groups.flatMap(({ id, label, members, state }) => {
      const idle = state === "idle";
      const open = idle ? this.idleOpen : !this.folded.has(id);
      const topStatus = members.reduce(
        (best, { agent }) => (urgency(agent.status) > urgency(best) ? agent.status : best),
        null,
      );
      const header = h_flex()
        .id(`agent-section-${id}`)
        .mt(4)
        .h(26)
        .px(8)
        .gap(7)
        .flex_none()
        .items_center()
        .text_size(sz(11.5))
        .text_color(idle ? t.muted : t[state] ?? t.dim)
        .child(div().font_medium().truncate().child(label))
        .when(byPriority || !open, (el) => el.child(div().text_color(t.dim).child(String(members.length))))
        .rounded(7)
        .hover((s) => s.bg(t.hover))
        .cursor_pointer()
        .on_click((_e, cx) => {
          if (idle) {
            this.idleOpen = !open;
            if (this.persist) localStorage.setItem("idle.open", String(this.idleOpen));
          } else if (open) this.folded.add(id);
          else this.folded.delete(id);
          cx.notify();
        })
        .child(div().flex_1())
        .when(!open && !byPriority && topStatus && topStatus !== "idle", (el) => el.child(mark(t, topStatus, sz, true)))
        .when(!open || idle, (el) =>
          el.child(
            svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`)
              .size(13)
              .text_color(t.dim),
          ),
        );
      const choices = helperChoices();
      return [
        header,
        ...(open
          ? members.flatMap(({ agent: a }) => {
              const kids = helpers.get(a.address);
              const forced = kids.some((k) => k.status === "blocked");
              const folded = (choices[a.address] ?? layoutOptions().helpers === "folded") && !forced;
              return [
                this.row(t, a, titles.get(a.address), kids, now, byPriority, folded, forced, sz),
                ...(folded ? [] : kids.map((k) => this.subRow(t, a.address, k, shown, listed, byPriority, sz))),
              ];
            })
          : []),
      ];
    });
  }
}
