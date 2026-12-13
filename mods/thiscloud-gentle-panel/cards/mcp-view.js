import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "./todos-model.js";
import { buildMcpServersCardModel } from "./mcp-model.js";

/**
 * Renders Card 6 (`MCP Servers`) natively in GPUI, showing enabled/active MCP namespaces
 * with live status & tool counts (or transport) plus a collapsible section for disabled servers.
 */
export function renderMcpServersCard(
  companion,
  fallbackServers,
  t,
  { collapsed, showDisabled, onToggle, onToggleDisabled },
) {
  const model = buildMcpServersCardModel(companion, fallbackServers, { showDisabled });
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";
  const stop = (_e, cx) => cx.stop_propagation();

  const toneColor = (tone) => {
    if (tone === "done") return doneColor;
    if (tone === "working") return activeColor;
    if (tone === "blocked") return failColor;
    if (tone === "accent") return t.accent ?? t.foreground;
    return t.dim;
  };

  const header = h_flex()
    .id("card-mcp-header")
    .w_full()
    .px(10)
    .py(6)
    .gap(5)
    .items_center()
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click(onToggle)
    .child(div().text_size(11).text_color(t.muted).flex_none().child(collapsed ? "▸" : "▾"))
    .child(div().text_size(11.5).font_semibold().text_color(t.foreground).flex_none().child(model.title))
    .child(div().flex_1().h(1).mx(4).bg(t.border))
    .child(
      div()
        .text_size(11)
        .font_medium()
        .text_color(model.activeServers.length > 0 ? doneColor : t.muted)
        .flex_none()
        .child(model.countLabel),
    );

  const renderServerRow = (srv, idx, prefix) => {
    const color = toneColor(srv.tone);
    return h_flex()
      .id(`mcp-${prefix}-${idx}`)
      .w_full()
      .px(6)
      .py(3.5)
      .gap(6)
      .rounded(5)
      .items_center()
      .tooltip(srv.tooltipText)
      .child(div().size(6).rounded_full().bg(color).flex_none())
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(11.2)
          .font_medium()
          .text_color(srv.enabled ? t.foreground : t.dim)
          .child(srv.name),
      )
      .when(Boolean(srv.rightText), (el) =>
        el.child(
          div()
            .text_size(10.5)
            .text_color(srv.state === "error" ? failColor : t.muted)
            .flex_none()
            .child(srv.rightText),
        ),
      );
  };

  const body = v_flex()
    .w_full()
    .px(8)
    .pb(8)
    .pt(2)
    .gap(3)
    .when(model.activeServers.length === 0, (el) =>
      el.child(div().px(4).py(4).text_size(11.5).text_color(t.dim).child(model.emptyText || "No active MCP servers")),
    )
    .when(model.activeServers.length > 0, (el) =>
      el.children(model.activeServers.map((s, idx) => renderServerRow(s, idx, "active"))),
    )
    .when(model.disabledCount > 0, (el) =>
      el.child(
        v_flex()
          .w_full()
          .pt(3)
          .mt(2)
          .gap(2)
          .border_t(1)
          .border_color(t.border)
          .child(
            div()
              .id("mcp-toggle-disabled")
              .w_full()
              .px(6)
              .py(3)
              .rounded(5)
              .cursor_pointer()
              .text_size(10.5)
              .font_medium()
              .text_color(t.dim)
              .hover((s) => s.bg(t.hover).text_color(t.muted))
              .on_mouse_down("left", stop)
              .on_click(onToggleDisabled)
              .child(
                showDisabled
                  ? `Ocultar deshabilitados (${model.disabledCount}) ▴`
                  : `+ ${model.disabledCount} deshabilitados ▾`,
              ),
          )
          .when(model.visibleDisabled.length > 0, (box) =>
            box.children(model.visibleDisabled.map((s, idx) => renderServerRow(s, idx, "disabled"))),
          ),
      ),
    );

  return v_flex()
    .id("card-mcp-servers")
    .w_full()
    .rounded(10)
    .border(1)
    .border_color(t.border)
    .bg(t.background)
    .overflow_hidden()
    .child(header)
    .when(!collapsed, (el) => el.child(body));
}
