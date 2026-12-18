import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import {
  agents,
  appHome,
  checking,
  closeOverlay,
  exec,
  home,
  knownAgents,
  openOverlay,
  panes,
  props,
  readTextFile,
  run,
  setShared,
  shared,
  spaces,
} from "herdr";
import { DEFAULT_COLOR, PALETTE, markFill, place } from "./spaces.js";
import { AGENT_MENU_ACTION_SHARED_KEY } from "./agent-menu.js";
import { resolveAgentCapabilities } from "./agent-menu-model.js";
import {
  buildSpaceLaunchOptions,
  buildSpaceMenuItems,
  discoverQuickHomesFromConfig,
  resolveDefaultSpaceLaunch,
} from "./space-menu-model.js";

const NEW_MENU_HOMES_SHARED_KEY = "thiscloud.newMenu.homes.v1";
const KNOWN_AGENTS_SHARED_KEY = "new-menu.agents";

function renderMenuIcon(spec, size = 14) {
  if (typeof spec === "string" && spec.startsWith("local:")) {
    return svg(`mods/thiscloud-sidebar/icons/${spec.slice(6)}.svg`).size(size).flex_none();
  }
  const name = typeof spec === "string" && spec.startsWith("chrome:") ? spec.slice(7) : spec;
  return svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none();
}

function renderLaunchIcon(opt, t) {
  if (opt?.icon) {
    return opt.tint
      ? svg(opt.icon).size(13).flex_none().text_color(t.foreground)
      : image(opt.icon).size(13).flex_none();
  }
  return svg("mods/workspace-chrome/terminal.svg").size(13).flex_none().text_color(t.muted);
}

export class SpaceContextMenu {
  constructor(options, cx) {
    this.options = options ?? {};
    this.overlayId = options?.overlay ?? props()?.overlay ?? null;
    this.at = 0;
    this.pickingAgent = false;
    this.colors = false;
    this.colorAt = -1;
    this.git = null;
    this.scroll = ScrollHandle.new();
    this.focus = cx.focus_handle();
    this.focus.focus();

    const space = this.space();
    const machine = space?.machine ?? null;
    const where = machine ?? "";
    this.homes = machine ? [] : (shared(NEW_MENU_HOMES_SHARED_KEY)?.[where] ?? []);
    this.knownAgentsList = shared(KNOWN_AGENTS_SHARED_KEY)?.[where] ?? [];

    if (checking()) return;
    this.loadContext(cx, space, machine, where);
  }

  space() {
    return spaces().find((s) => s.id === this.options.space) ?? null;
  }

  activeAgent(space) {
    if (!space) return null;
    const list = agents().filter((a) => a.space === space.id);
    if (!list.length) return null;
    return list.find((a) => a.focused) ?? list[0];
  }

  spaceCwd(space) {
    if (!space) return null;
    return place(space, panes()) || space.folder || null;
  }

  close() {
    closeOverlay(this.overlayId ?? props()?.overlay);
  }

  loadContext(cx, space, machine, where) {
    const cwd = this.spaceCwd(space);
    cx.spawn(async (innerCx) => {
      if (cwd) {
        try {
          const [top, common] = await Promise.all([
            exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on: machine }),
            exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on: machine }),
          ]);
          if (top.code === 0 && common.code === 0) {
            this.git =
              common.stdout.replace(/\n$/, "") === `${top.stdout.replace(/\n$/, "")}/.git` ? "main" : "linked";
            innerCx.notify();
          }
        } catch {}
      }

      try {
        const fetched = await knownAgents({ on: machine });
        if (Array.isArray(fetched) && fetched.length > 0) {
          this.knownAgentsList = fetched;
          setShared(KNOWN_AGENTS_SHARED_KEY, { ...(shared(KNOWN_AGENTS_SHARED_KEY) ?? {}), [where]: fetched });
          innerCx.notify();
        }
      } catch {}

      if (!machine && this.homes.length === 0) {
        try {
          const homeDir = home();
          const appHomeDir = appHome();
          const cleanHome = typeof homeDir === "string" ? homeDir.replace(/\/+$/, "") : "";
          const [launcherConfigRaw, rootsOverrideRaw] = await Promise.all([
            cleanHome ? readTextFile(`${cleanHome}/.gentle-shell/config.json`).catch(() => null) : null,
            appHomeDir ? readTextFile(`${appHomeDir}/gentle-shell-roots.json`).catch(() => null) : null,
          ]);
          const fallbackHomes = discoverQuickHomesFromConfig({
            homeDir: cleanHome,
            launcherConfigRaw,
            rootsOverrideRaw,
          });
          if (fallbackHomes.length > 0) {
            this.homes = fallbackHomes;
            innerCx.notify();
          }
        } catch {}
      }
    });
  }

  launchInSpace(argv) {
    const space = this.space();
    if (!space) {
      this.close();
      return;
    }
    const folder = this.spaceCwd(space);
    const args = { space: space.id };
    if (folder) args.folder = folder;
    if (Array.isArray(argv) && argv.length > 0) args.argv = argv;
    this.close();
    run("tab.new", args);
  }

  chooseColor(token) {
    const id = this.options.space;
    if (spaces().some((s) => s.id === id)) {
      setShared("space.colors", { ...(shared("space.colors") ?? {}), [id]: token });
    }
    this.close();
  }

  execute(item, space, activeAgent, launchOptions) {
    if (!item || !space) return;
    if (item.id === "new-session") {
      const def = resolveDefaultSpaceLaunch(launchOptions);
      this.launchInSpace(def.run);
      return;
    }
    if (item.id === "new-session-here" && activeAgent) {
      const caps = resolveAgentCapabilities(activeAgent);
      setShared(AGENT_MENU_ACTION_SHARED_KEY, {
        seq: Date.now() + Math.random(),
        action: "new-session",
        command: caps.newSessionCommand,
        agent: activeAgent,
      });
      this.close();
      return;
    }
    if (item.id === "duplicate-agent" && activeAgent) {
      setShared(AGENT_MENU_ACTION_SHARED_KEY, {
        seq: Date.now() + Math.random(),
        action: "duplicate",
        agent: activeAgent,
      });
      this.close();
      return;
    }
    if (item.id === "pick-agent") {
      this.pickingAgent = !this.pickingAgent;
      if (this.pickingAgent) this.colors = false;
      return;
    }
    if (item.id === "new-terminal") {
      this.launchInSpace(null);
      return;
    }
    if (item.id === "rename") {
      this.close();
      run("space.rename", { id: space.id });
      return;
    }
    if (item.id === "worktree-new" || item.id === "worktree-open" || item.id === "worktree-remove") {
      const action = item.id.slice("worktree-".length);
      this.close();
      openOverlay({
        mod: "worktree",
        kind: "dialog",
        ...(action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }),
        props: { space: space.id, action },
      });
      return;
    }
    if (item.id === "color") {
      this.colors = !this.colors;
      this.colorAt = -1;
      if (this.colors) this.pickingAgent = false;
      return;
    }
    if (item.id === "close") {
      this.close();
      run("space.close", { id: space.id });
    }
  }

  render(t, sz) {
    const space = this.space();
    if (!space) return v_flex().id("thiscloud-space-menu").w_full().p(5).bg(t.popover);
    const activeAgent = this.activeAgent(space);
    const launchOptions = buildSpaceLaunchOptions({
      homes: this.homes,
      knownAgentsList: this.knownAgentsList,
    });
    const items = buildSpaceMenuItems({
      space,
      activeAgent,
      git: this.git,
      launchOptions,
    });
    if (this.at >= items.length) this.at = Math.max(0, items.length - 1);
    const selectedColor = shared("space.colors")?.[space.id] ?? DEFAULT_COLOR;

    return v_flex()
      .id("thiscloud-space-menu")
      .track_focus(this.focus)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(sz(12.5))
      .overflow_y_scrollbar()
      .mode("hover")
      .track_scroll(this.scroll)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          if (this.colors) {
            this.colors = false;
            this.colorAt = -1;
          } else if (this.pickingAgent) {
            this.pickingAgent = false;
          } else {
            this.close();
          }
        } else if (e.key === "up" || e.key === "down") {
          this.colorAt = -1;
          if (items.length > 0) {
            this.at = (this.at + (e.key === "down" ? 1 : items.length - 1)) % items.length;
            this.scroll.scroll_to_item(this.at);
          }
        } else if (this.colors && (e.key === "left" || e.key === "right")) {
          const count = PALETTE.length;
          this.colorAt =
            this.colorAt < 0
              ? e.key === "right"
                ? 0
                : count - 1
              : (this.colorAt + (e.key === "right" ? 1 : count - 1)) % count;
        } else if (e.key === "enter") {
          if (this.colors && this.colorAt >= 0) this.chooseColor(PALETTE[this.colorAt][0]);
          else this.execute(items[this.at], space, activeAgent, launchOptions);
        } else {
          return;
        }
        cx.stop_propagation();
        cx.notify();
      })
      .child(
        h_flex()
          .h(24)
          .px(8)
          .gap(6)
          .items_center()
          .flex_none()
          .text_size(sz(11))
          .font_medium()
          .text_color(t.dim)
          .child(div().size(6).rounded_full().flex_none().bg(activeAgent ? t.ansi2 : t.dim))
          .child(div().flex_1().min_w(0).truncate().child(space.name))
          .child(div().flex_none().text_size(sz(10.5)).text_color(activeAgent ? t.ansi2 : t.dim).child(activeAgent ? "Activo" : "Inactivo")),
      )
      .child(div().mx(7).my(3).h(1).bg(t.border))
      .children(
        items.flatMap((item, i) => {
          const isPickAgent = item.id === "pick-agent";
          const isColor = item.id === "color";
          const expandedNow = (isPickAgent && this.pickingAgent) || (isColor && this.colors);
          const textColor = item.danger ? t.blocked : t.foreground;
          const iconColor = item.danger ? t.blocked : t.muted;

          const row = h_flex()
            .id(`space-menu-${item.id}`)
            .h(30)
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .flex_none()
            .text_color(textColor)
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .cursor_pointer()
            .when(Boolean(item.tooltip), (el) => el.tooltip(item.tooltip))
            .on_hover((over, cx) => {
              if (over && this.at !== i) {
                this.at = i;
                cx.notify();
              }
            })
            .on_click((_e, cx) => {
              this.at = i;
              this.execute(item, space, activeAgent, launchOptions);
              cx.notify();
            })
            .child(renderMenuIcon(item.icon, 14).text_color(iconColor))
            .child(div().flex_1().min_w(0).truncate().child(item.label))
            .when(Boolean(item.hint), (el) =>
              el.child(div().max_w(115).truncate().text_size(sz(10.5)).text_color(t.dim).child(item.hint)),
            )
            .when(Boolean(item.expandable), (el) =>
              el.child(renderMenuIcon(`chrome:chevron-${expandedNow ? "down" : "right"}`, 11).text_color(t.dim)),
            );

          const out = item.separated
            ? [v_flex().flex_none().child(div().mx(7).my(4).h(1).bg(t.border)).child(row)]
            : [row];

          if (isPickAgent && this.pickingAgent) {
            const optionsToRender = launchOptions.length > 0 ? launchOptions : [resolveDefaultSpaceLaunch([])];
            out.push(
              v_flex()
                .flex_none()
                .pl(14)
                .pr(4)
                .py(2)
                .gap(2)
                .children(
                  optionsToRender.map((opt, idx) =>
                    h_flex()
                      .id(`space-launch-${idx}`)
                      .h(27)
                      .px(8)
                      .gap(8)
                      .rounded(6)
                      .items_center()
                      .flex_none()
                      .text_size(sz(12))
                      .text_color(t.foreground)
                      .hover((s) => s.bg(t.hover))
                      .cursor_pointer()
                      .on_click(() => this.launchInSpace(opt.run))
                      .child(renderLaunchIcon(opt, t))
                      .child(div().flex_1().min_w(0).truncate().child(opt.name)),
                  ),
                ),
            );
          }

          if (isColor && this.colors) {
            out.push(
              h_flex()
                .h(33)
                .px(6)
                .gap(3)
                .items_center()
                .flex_none()
                .children(
                  PALETTE.map(([token, name], j) =>
                    h_flex()
                      .id(`swatch-${token}`)
                      .size(28)
                      .items_center()
                      .justify_center()
                      .rounded(5)
                      .tooltip(name)
                      .cursor_pointer()
                      .hover((s) => s.bg(t.hover))
                      .when(j === this.colorAt, (el) => el.bg(t.selected))
                      .on_click(() => this.chooseColor(token))
                      .child(
                        h_flex()
                          .size(16)
                          .items_center()
                          .justify_center()
                          .rounded(4)
                          .bg(markFill(t, token))
                          .when(token === selectedColor, (el) =>
                            el.child(renderMenuIcon("chrome:check", 11).text_color(t.chrome)),
                          ),
                      ),
                  ),
                ),
            );
          }

          return out;
        }),
      );
  }
}
