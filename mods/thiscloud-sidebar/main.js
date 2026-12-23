import { View, div, svg } from "gpui-kit";
import { Input, InputState, h_flex, v_flex, ScrollHandle } from "gpui-base";
import {
  agents,
  checking,
  layout,
  openOverlay,
  props,
  run,
  setShared,
  settings,
  shared,
  spaces,
  theme,
  window,
} from "herdr";
import { AgentList, groupedBySpace } from "./ui/agents.js";
import { AgentContextMenu } from "./ui/agent-menu.js";
import { SpaceContextMenu } from "./ui/space-menu.js";
import { SpaceList } from "./ui/spaces.js";
import {
  DEFAULT_SIDEBAR_WIDTH,
  SIDEBAR,
  expanded,
  findNode,
  rememberWidth,
  sidebarMode,
  toggleSidebar,
} from "./ui/sidebar.js";
import {
  HIDE_INACTIVE_SHARED_KEY,
  HIDE_INACTIVE_STORAGE_KEY,
  readHideInactivePreference,
} from "./domain/spaces-filter-model.js";
import { TYPOGRAPHY_PREFS_SHARED_KEY, resolveSidebarTypography } from "./ui/typography.js";

const chromeIcon = (name, size = 15) => svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none();
const localIcon = (name, size = 14) => svg(`mods/thiscloud-sidebar/icons/${name}.svg`).size(size).flex_none();

export default class ThiscloudSidebar extends View {
  init(_props, cx) {
    const options = props();
    if (options?.menu === "agent") {
      this.agentMenu = new AgentContextMenu(options, cx);
      return;
    }
    if (options?.menu === "space") {
      this.spaceMenu = new SpaceContextMenu(options, cx);
      return;
    }
    this.part = options?.part ?? "spaces";
    this.persist = !checking();
    this.storedHideInactive = null;
    try {
      this.storedHideInactive = localStorage.getItem(HIDE_INACTIVE_STORAGE_KEY);
    } catch {
      this.storedHideInactive = null;
    }
    if (this.part === "spaces") {
      this.spaces = new SpaceList(cx, this.persist);
      this.scroll = ScrollHandle.new();
      this.searchQuery = "";
      this.searchInput = InputState.new({ placeholder: "Buscar space..." });
      this.searchInput.on("change", (_e, innerCx) => {
        const next = this.searchInput.value();
        if (next !== this.searchQuery) {
          this.searchQuery = next;
          innerCx.notify();
        }
      });
      this.searchInput.on("submit", () => {
        const firstId = this.spaces?.firstVisibleSpaceId;
        if (firstId) run("space.select", { id: firstId });
      });
    } else if (this.part === "agents") {
      this.agents = new AgentList(cx, this.persist);
    }
    if (checking()) return;
    if (typeof shared(HIDE_INACTIVE_SHARED_KEY) !== "boolean") {
      setShared(HIDE_INACTIVE_SHARED_KEY, readHideInactivePreference(undefined, this.storedHideInactive));
    }
  }

  close() {
    this.spaces?.close?.();
    this.agents?.close?.();
  }

  clearSearch(cx) {
    if (!this.searchQuery && !this.searchInput?.value()) return;
    this.searchQuery = "";
    this.searchInput?.set_value("");
    cx?.notify();
  }

  hideInactive() {
    return readHideInactivePreference(shared(HIDE_INACTIVE_SHARED_KEY), this.storedHideInactive);
  }

  toggleHideInactive(cx) {
    const next = !this.hideInactive();
    this.storedHideInactive = JSON.stringify(next);
    setShared(HIDE_INACTIVE_SHARED_KEY, next);
    if (this.persist) {
      try {
        localStorage.setItem(HIDE_INACTIVE_STORAGE_KEY, this.storedHideInactive);
      } catch {}
    }
    cx?.notify();
  }

  button(t, id, iconEl, label, action, { active = false, size = 26 } = {}) {
    return h_flex()
      .id(id)
      .size(size)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(7)
      .when(active, (el) => el.bg(t.selected).text_color(t.accent))
      .when(!active, (el) => el.text_color(t.dim))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .cursor_pointer()
      .tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(action)
      .child(iconEl);
  }

  top(t, narrow, mac, sz) {
    const label = narrow
      ? "Expandir barra lateral"
      : sidebarMode() === "hide"
        ? "Ocultar barra lateral"
        : "Contraer barra lateral";
    const toggle = this.button(t, "thiscloud-sidebar-toggle", chromeIcon("sidebar", 15), label, toggleSidebar);
    const hasLights = mac && !window()?.fullscreen;
    if (narrow) {
      const rail = h_flex().size_full().justify_center();
      return hasLights && window()?.titlebar === "none" ? rail : rail.pt(11).items_center().child(toggle);
    }
    if (hasLights) {
      return h_flex().size_full().pt(11).pr(8).items_center().justify_end().child(toggle);
    }
    return h_flex()
      .size_full()
      .pt(11)
      .pl(12)
      .pr(8)
      .items_center()
      .justify_between()
      .child(div().text_size(sz(12)).font_medium().text_color(t.dim).child("Thiscloud"))
      .child(toggle);
  }

  agentsTitle(t) {
    const list = agents();
    const needs = groupedBySpace() ? list.filter((a) => a.status === "blocked").length : 0;
    return h_flex()
      .gap(6)
      .items_center()
      .child("Agents")
      .when(list.length > 0, (el) => el.child(div().text_color(t.dim).opacity(0.8).child(String(list.length))))
      .when(needs > 0, (el) =>
        el.child(div().text_color(t.blocked).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)),
      );
  }

  heading(t, title, sz) {
    return h_flex()
      .h(30)
      .flex_none()
      .px(8)
      .items_center()
      .justify_between()
      .text_size(sz(11.5))
      .font_medium()
      .text_color(t.dim)
      .child(title);
  }

  revealSpace() {
    if (this.spaces.activeAt >= 0) this.scroll.scroll_to_item(this.spaces.activeAt);
  }

  searchBox(t, sz, uiFont) {
    const hasQuery = Boolean(this.searchQuery);
    return h_flex()
      .id("thiscloud-spaces-search")
      .h(26)
      .flex_none()
      .mx(8)
      .mb(4)
      .px(7)
      .gap(5)
      .items_center()
      .rounded(6)
      .border(1)
      .border_color(hasQuery ? t.accent : t.border)
      .bg(t.background ?? t.input)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.searchQuery) {
          this.clearSearch(cx);
          cx.stop_propagation();
        }
      })
      .child(chromeIcon("search", 13).text_color(hasQuery ? t.accent : t.dim))
      .child(
        Input.new(this.searchInput)
          .flex_1()
          .min_w(0)
          .h_full()
          .text_size(sz(12))
          .font_family(uiFont),
      )
      .when(hasQuery, (el) =>
        el.child(
          h_flex()
            .id("thiscloud-spaces-search-clear")
            .size(18)
            .flex_none()
            .items_center()
            .justify_center()
            .rounded(4)
            .text_color(t.dim)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .cursor_pointer()
            .tooltip("Limpiar búsqueda")
            .on_click((_e, cx) => this.clearSearch(cx))
            .child(chromeIcon("x", 11)),
        ),
      );
  }

  spaceList(t, narrow, sz, uiFont) {
    const allSpaces = spaces();
    const allAgents = agents();
    const hideInactive = this.hideInactive();
    const query = narrow ? "" : this.searchQuery;
    const onToggleHideInactive = (cx) => this.toggleHideInactive(cx);
    const onClearSearch = (cx) => this.clearSearch(cx);
    const spaceRows = this.spaces.rows(t, narrow, allSpaces, allAgents, {
      hideInactive,
      query,
      onToggleHideInactive,
      onClearSearch,
      sz,
    });
    const active = allSpaces.find((s) => s.active)?.id;
    if (
      !query &&
      (active !== this.revealed ||
        this.spaces.activeAt !== this.revealedAt ||
        this.narrow !== narrow ||
        this.lastHideInactive !== hideInactive)
    ) {
      this.revealed = active;
      this.revealedAt = this.spaces.activeAt;
      this.narrow = narrow;
      this.lastHideInactive = hideInactive;
      this.revealSpace();
    }

    const filterLabel = hideInactive ? "Mostrar spaces inactivos" : "Ocultar spaces inactivos";
    const filterBtn = this.button(
      t,
      "thiscloud-toggle-inactive",
      localIcon(hideInactive ? "eye-off" : "eye", narrow ? 13 : 14),
      filterLabel,
      (_e, cx) => this.toggleHideInactive(cx),
      { active: hideInactive, size: narrow ? 20 : 26 },
    );
    const newBtn = this.button(
      t,
      "thiscloud-new-space",
      chromeIcon("plus", narrow ? 13 : 15),
      "Nuevo space",
      () => run("space.new"),
      { size: narrow ? 20 : 26 },
    );

    const actions = h_flex().flex_none().items_center().gap(narrow ? 1 : 2).child(filterBtn).child(newBtn);

    return v_flex()
      .size_full()
      .min_h(0)
      .text_size(sz(13))
      .child(
        this.heading(t, narrow ? "" : "Spaces", sz)
          .mt(1)
          .mx(narrow ? 0 : 8)
          .when(narrow, (el) => el.justify_center().px(0))
          .child(actions),
      )
      .when(!narrow, (el) => el.child(this.searchBox(t, sz, uiFont)))
      .child(
        v_flex()
          .id("thiscloud-spaces")
          .flex_1()
          .min_h(0)
          .px(narrow ? 0 : 8)
          .overflow_y_scrollbar()
          .mode("hover")
          .track_scroll(this.scroll)
          .on_size_change((_size, cx) => {
            if (this.searchQuery || this.spaces.activeAt < 0) return;
            this.revealSpace();
            cx.notify();
          })
          .children(spaceRows),
      );
  }

  agentList(t, narrow, sz) {
    const grouped = groupedBySpace();
    const sort = this.button(
      t,
      "thiscloud-agent-sort",
      chromeIcon(grouped ? "layers" : "clock", 15),
      `Ordenar agentes: ${grouped ? "Agrupados por space" : "Prioridad"}`,
      () => openOverlay({ mod: "agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }),
    );
    return v_flex()
      .size_full()
      .min_h(0)
      .text_size(sz(13))
      .when(!narrow, (el) => el.child(this.heading(t, this.agentsTitle(t), sz).mx(8).mt(6).child(sort)))
      .when(!narrow && agents().length === 0, (el) =>
        el.child(
          div()
            .px(16)
            .text_size(sz(12))
            .line_height("18px")
            .text_color(t.dim)
            .tooltip("Versiones viejas o agentes dentro de tmux pueden no reportar su estado.")
            .child("Los agentes aparecen acá apenas reportan su estado."),
        ),
      )
      .child(
        v_flex()
          .id("thiscloud-agents")
          .flex_1()
          .min_h(0)
          .px(narrow ? 0 : 8)
          .overflow_y_scrollbar()
          .mode("hover")
          .children(this.agents.rows(t, narrow, sz)),
      )
      .when(narrow, (el) =>
        el.child(
          h_flex()
            .h(28)
            .flex_none()
            .items_center()
            .justify_center()
            .child(
              div()
                .id("thiscloud-agents-expand")
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .tooltip("Expandir barra lateral")
                .cursor_pointer()
                .on_click(toggleSidebar)
                .child("»"),
            ),
        ),
      );
  }

  render() {
    const t = theme();
    const { uiFont, sz } = resolveSidebarTypography(shared(TYPOGRAPHY_PREFS_SHARED_KEY), settings());
    if (this.agentMenu) return this.agentMenu.render(t, sz).font_family(uiFont);
    if (this.spaceMenu) return this.spaceMenu.render(t, sz).font_family(uiFont);
    const root = layout();
    const node = findNode(root, SIDEBAR.id);
    const width = node?.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
    const narrow = !expanded(width);
    if (this.part === "top") rememberWidth(root, node);
    let content;
    switch (this.part) {
      case "top":
        content = this.top(t, narrow, window()?.platform === "macos", sz);
        break;
      case "agents":
        content = this.agents ? this.agentList(t, narrow, sz) : div().size_full();
        break;
      default:
        content = this.spaces ? this.spaceList(t, narrow, sz, uiFont) : div().size_full();
        break;
    }
    return content.font_family(uiFont);
  }
}
