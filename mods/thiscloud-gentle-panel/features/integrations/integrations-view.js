import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { buildIntegrationsCardModel } from "./integrations-model.js";
import { renderGentleIcon } from "../../shared/ui/gentle-window-kit.js";
import { resolveBrandIcon } from "../../shared/ui/brand-icons-model.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

/**
 * Renders Card 5 (`Integrations`) natively in GPUI: permissions, active account/bridge,
 * and Engram memory status, with zero duplication of `MCP Servers`.
 */
export function renderIntegrationsCard(
  snapshot,
  companion,
  t,
  { fonts = null, collapsed, onToggle, extensionStatuses = null, cliBridges = null, onQuickAction = null },
) {
  const sz = resolveUiFontScaler(fonts);
  const model = buildIntegrationsCardModel(snapshot, companion, extensionStatuses, cliBridges);
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const blockedColor = t.blocked ?? t.ansi1 ?? "#f87171";

  const toneColor = (tone) => {
    if (tone === "done") return doneColor;
    if (tone === "blocked") return blockedColor;
    if (tone === "working") return activeColor;
    if (tone === "accent") return t.accent ?? t.foreground;
    return t.muted;
  };

  const header = h_flex()
    .id("card-integrations-header")
    .w_full()
    .px(10)
    .py(6)
    .gap(5)
    .items_center()
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click(onToggle)
    .child(div().text_size(sz(11)).text_color(t.muted).flex_none().child(collapsed ? "▸" : "▾"))
    .child(div().text_size(sz(11.5)).font_semibold().text_color(t.foreground).flex_none().child(model.title))
    .child(div().flex_1().h(1).mx(4).bg(t.border))
    .child(div().text_size(sz(11)).font_medium().text_color(t.muted).flex_none().child(model.countLabel));

  const renderItem = (item, idx) => {
    const color = toneColor(item.tone);
    if (item.kind === "permission") {
      return v_flex()
        .id(`integration-row-${idx}`)
        .w_full()
        .px(6)
        .py(4)
        .gap(2.5)
        .rounded(6)
        .bg(t.chrome)
        .child(
          h_flex()
            .w_full()
            .gap(6)
            .items_center()
            .child(div().size(6).rounded_full().bg(color).flex_none())
            .child(div().text_size(sz(11)).font_medium().text_color(t.muted).flex_none().child("permissions"))
            .child(div().flex_1())
            .when(Boolean(item.badge), (el) =>
              el.child(
                div()
                  .px(5)
                  .py(1)
                  .rounded(4)
                  .bg(t.selected)
                  .text_size(sz(9.8, 7.5))
                  .font_semibold()
                  .text_color(color)
                  .flex_none()
                  .child(item.badge),
              ),
            ),
        )
        .when(Boolean(item.detail), (el) =>
          el.child(div().pl(12).text_size(sz(10.8)).text_color(t.dim).child(item.detail)),
        );
    }

    const brand = resolveBrandIcon(item.id) ?? resolveBrandIcon(item.providerId) ?? resolveBrandIcon(item.kind) ?? resolveBrandIcon(item.label);
    const action = item.quickAction ?? null;
    const actionColor = item.tone === "blocked" ? blockedColor : (t.accent ?? activeColor);
    const detailColor = item.kind === "engram"
      ? doneColor
      : item.tone === "blocked"
        ? blockedColor
        : (action ? activeColor : t.muted);
    return h_flex()
      .id(`integration-row-${idx}`)
      .w_full()
      .px(6)
      .py(3.5)
      .gap(6)
      .rounded(6)
      .items_center()
      .when(Boolean(brand), (el) =>
        el.child(
          div()
            .size(16)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .text_color(color)
            .child(renderGentleIcon(brand.path, 13, 15)),
        ),
      )
      .when(!brand, (el) => el.child(div().size(6).rounded_full().bg(color).flex_none()))
      .child(div().text_size(sz(11.2)).font_medium().text_color(t.foreground).flex_none().child(item.label))
      .when(Boolean(item.detail), (el) =>
        el.child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(sz(11))
            .text_color(detailColor)
            .tooltip(item.detail)
            .child(item.detail),
        ),
      )
      .when(!item.detail && Boolean(action), (el) => el.child(div().flex_1()))
      .when(Boolean(action && typeof onQuickAction === "function"), (el) =>
        el.child(
          div()
            .id(`integration-action-${item.id}`)
            .size(22)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(6)
            .border(1)
            .border_color(actionColor)
            .bg(t.raised ?? t.chrome)
            .cursor_pointer()
            .text_color(actionColor)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip(`Iniciar sesión en ${action.providerName || item.label}`)
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onQuickAction(action, cx))
            .child(svg("mods/thiscloud-gentle-panel/icons/log-in.svg").size(12.5)),
        ),
      );
  };

  const body = v_flex()
    .w_full()
    .px(8)
    .pb(8)
    .pt(2)
    .gap(4)
    .when(model.items.length === 0, (el) =>
      el.child(div().px(4).py(4).text_size(sz(11.5)).text_color(t.dim).child(model.emptyText || "No active integrations")),
    )
    .when(model.items.length > 0, (el) => el.children(model.items.map(renderItem)));

  return v_flex()
    .id("card-integrations")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .w_full()
    .rounded(10)
    .border(1)
    .border_color(t.border)
    .bg(t.background)
    .overflow_hidden()
    .child(header)
    .when(!collapsed, (el) => el.child(body));
}
