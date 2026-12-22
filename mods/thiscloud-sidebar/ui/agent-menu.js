import { div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { closeOverlay, props, run, setShared } from "herdr";
import { buildAgentMenuItems, resolveAgentCapabilities } from "../domain/agent-menu-model.js";

export const AGENT_MENU_ACTION_SHARED_KEY = "thiscloud.sidebar.agentAction.v1";

function renderMenuIcon(spec, size = 14) {
  if (typeof spec === "string" && spec.startsWith("local:")) {
    return svg(`mods/thiscloud-sidebar/icons/${spec.slice(6)}.svg`).size(size).flex_none();
  }
  const name = typeof spec === "string" && spec.startsWith("chrome:") ? spec.slice(7) : spec;
  return svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none();
}

export class AgentContextMenu {
  constructor(options, cx) {
    this.options = options ?? {};
    this.overlayId = options?.overlay ?? props()?.overlay ?? null;
    this.at = 0;
    this.scroll = ScrollHandle.new();
    this.focus = cx.focus_handle();
    this.focus.focus();
  }

  close() {
    this.scroll?.release?.();
    closeOverlay(this.overlayId ?? props()?.overlay);
  }

  execute(item) {
    if (!item) return;
    const caps = resolveAgentCapabilities(this.options);

    if (item.id === "new-session" || item.id === "duplicate" || item.id === "interrupt") {
      setShared(AGENT_MENU_ACTION_SHARED_KEY, {
        seq: Date.now() + Math.random(),
        action: item.id,
        command: caps.newSessionCommand,
        agent: this.options,
      });
      this.close();
      return;
    }

    if (item.id === "toggle-pin") {
      const address = this.options.address;
      const pinned = !this.options.pinned;
      this.close();
      if (address) run("terminal.pin", { terminal: address, pinned });
      return;
    }

    if (item.id === "rename-tab") {
      const tabId = this.options.tab;
      this.close();
      if (tabId) run("tab.rename", { id: tabId });
      return;
    }

    if (item.id === "close") {
      const strategy = caps.closeStrategy;
      this.close();
      if (strategy) run(strategy.command, strategy.args);
    }
  }

  render(t, sz) {
    const items = buildAgentMenuItems(this.options);
    if (this.at >= items.length) this.at = Math.max(0, items.length - 1);
    const headerLabel = [this.options.title, this.options.spaceName].filter(Boolean).join(" · ");

    return v_flex()
      .id("thiscloud-agent-menu")
      .track_focus(this.focus)
      .size_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(sz(12.5))
      .overflow_y_scrollbar()
      .mode("hover")
      .track_scroll(this.scroll)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          this.close();
        } else if (e.key === "up" || e.key === "down") {
          if (items.length > 0) {
            this.at = (this.at + (e.key === "down" ? 1 : items.length - 1)) % items.length;
            this.scroll.scroll_to_item(this.at);
          }
        } else if (e.key === "enter") {
          this.execute(items[this.at]);
        } else {
          return;
        }
        cx.stop_propagation();
        cx.notify();
      })
      .when(Boolean(headerLabel), (el) =>
        el
          .child(
            h_flex()
              .h(24)
              .px(8)
              .items_center()
              .flex_none()
              .text_size(sz(11))
              .font_medium()
              .text_color(t.dim)
              .child(div().min_w(0).truncate().child(headerLabel)),
          )
          .child(div().mx(7).my(3).h(1).bg(t.border)),
      )
      .children(
        items.flatMap((item, i) => {
          const textColor = item.danger ? t.blocked : t.foreground;
          const iconColor = item.danger ? t.blocked : t.muted;
          const row = h_flex()
            .id(`agent-menu-${item.id}`)
            .h(31)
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
              this.execute(item);
              cx.notify();
            })
            .child(renderMenuIcon(item.icon, 14).text_color(iconColor))
            .child(div().flex_1().min_w(0).truncate().child(item.label))
            .when(Boolean(item.hint), (el) =>
              el.child(div().flex_none().text_size(sz(11)).text_color(t.dim).child(item.hint)),
            );

          if (item.separated) {
            return [v_flex().flex_none().child(div().mx(7).my(4).h(1).bg(t.border)).child(row)];
          }
          return [row];
        }),
      );
  }
}
