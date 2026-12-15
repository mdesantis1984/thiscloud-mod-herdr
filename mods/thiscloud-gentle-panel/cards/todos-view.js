import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { buildTodoContentCopyText, buildTodosCardModel, resolveDoneColor } from "./todos-model.js";
import { resolveUiFontScaler } from "../composer/typography-model.js";

/**
 * Renders Card 1 (`To Do`) natively in GPUI:
 *   ▾ To Do  ──────────────────────────  4/6  [url] [copy]
 *     ✓ Completed task (green)
 *     ◐ Active task (accent)
 *       └ live progress note
 *     ○ Pending task
 */
export function renderTodosCard(snapshot, t, { fonts = null, collapsed, copiedKind, oddTaskFile, projectLabel, onToggle, onCopy }) {
  const sz = resolveUiFontScaler(fonts);
  const model = buildTodosCardModel(snapshot, { oddTaskFile });
  const activeColor = t.accent ?? "#e05697";
  const doneColor = resolveDoneColor(t);

  const stop = (_e, cx) => cx.stop_propagation();

  const urlTooltip = copiedKind === "url" ? "URL copiada" : "Copiar URL del To Do";
  const contentTooltip = copiedKind === "content" ? "Contenido copiado" : "Copiar contenido del To Do";
  const canCopyUrl = Boolean(model.copyUrl);
  const canCopyContent = model.hasSession && model.items.length > 0;

  const actionButton = ({ id, icon, tooltip, enabled, isCopied, onClick }) =>
    div()
      .id(id)
      .size(22)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(5)
      .accessibility_label(tooltip)
      .tooltip(tooltip)
      .text_color(isCopied ? doneColor : enabled ? t.muted : t.dim)
      .when(enabled, (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(t.selected).text_color(isCopied ? doneColor : t.foreground))
          .on_mouse_down("left", stop)
          .on_click((e, cx) => {
            cx.stop_propagation();
            onClick(e, cx);
          }),
      )
      .when(!enabled, (el) => el.opacity(0.4).on_mouse_down("left", stop).on_click(stop))
      .child(svg(isCopied ? "mods/thiscloud-gentle-panel/icons/check.svg" : icon).size(17));

  const header = h_flex()
    .id("card-todos-header")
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
    .child(div().text_size(sz(11.5)).font_medium().text_color(t.foreground).flex_none().mr(2).child(model.counterText))
    .child(
      actionButton({
        id: "todo-copy-url",
        icon: "mods/thiscloud-gentle-panel/icons/copy-link.svg",
        tooltip: urlTooltip,
        enabled: canCopyUrl,
        isCopied: copiedKind === "url",
        onClick: (_e, cx) => onCopy("url", model.copyUrl, cx),
      }),
    )
    .child(
      actionButton({
        id: "todo-copy-content",
        icon: "mods/thiscloud-gentle-panel/icons/copy-content.svg",
        tooltip: contentTooltip,
        enabled: canCopyContent,
        isCopied: copiedKind === "content",
        onClick: (_e, cx) => onCopy("content", buildTodoContentCopyText(model, projectLabel), cx),
      }),
    );

  const renderItem = (item, idx) => {
    if (item.isActive || item.isBlocked) {
      const highlightColor = item.isBlocked ? (t.blocked ?? "#f59e0b") : activeColor;
      return v_flex()
        .id(`todo-item-${item.id}-${idx}`)
        .w_full()
        .gap(2)
        .py(2)
        .child(
          h_flex()
            .w_full()
            .gap(6)
            .items_start()
            .child(div().text_size(sz(12)).text_color(highlightColor).flex_none().child(item.glyph))
            .child(div().flex_1().min_w(0).text_size(sz(12.2)).font_medium().text_color(highlightColor).child(item.title)),
        )
        .when(Boolean(item.note), (el) =>
          el.child(
            h_flex()
              .w_full()
              .pl(14)
              .gap(5)
              .items_start()
              .child(div().text_size(sz(11.5)).text_color(t.dim).flex_none().child("└"))
              .child(div().flex_1().min_w(0).text_size(sz(11.5)).text_color(t.muted).child(item.note)),
          ),
        );
    }

    if (item.isCompleted) {
      return h_flex()
        .id(`todo-item-${item.id}-${idx}`)
        .w_full()
        .gap(6)
        .py(1.5)
        .items_center()
        .child(div().text_size(sz(12)).font_semibold().text_color(doneColor).flex_none().child(item.glyph))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(sz(12))
            .text_color(doneColor)
            .child(item.title),
        );
    }

    return h_flex()
      .id(`todo-item-${item.id}-${idx}`)
      .w_full()
      .gap(6)
      .py(1.5)
      .items_center()
      .child(div().text_size(sz(11.5)).text_color(t.dim).flex_none().child(item.glyph))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(sz(12))
          .text_color(item.isCancelled ? t.dim : t.muted)
          .child(item.title),
      );
  };

  const body = v_flex()
    .w_full()
    .px(10)
    .pt(2)
    .pb(9)
    .gap(3)
    .when(model.items.length === 0, (el) =>
      el.child(div().text_size(sz(11.5)).text_color(t.dim).py(2).child(model.emptyText)),
    )
    .when(model.items.length > 0, (el) => el.children(model.items.map(renderItem)))
    .when(model.truncated, (el) =>
      el.child(div().text_size(sz(10.5)).text_color(t.dim).pt(2).child("… list truncated")),
    );

  return v_flex()
    .id("card-todos")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .w_full()
    .rounded(8)
    .border(1)
    .border_color(t.border)
    .bg(t.chrome)
    .overflow_hidden()
    .child(header)
    .when(!collapsed, (el) => el.child(body));
}
