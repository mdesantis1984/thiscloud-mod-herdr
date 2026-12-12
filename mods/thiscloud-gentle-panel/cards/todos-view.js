import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { buildTodosCardModel } from "./todos-model.js";

/**
 * Renders Card 1 (`TODOS`) natively in GPUI, matching the Gentle Shell TUI sidebar card:
 *   ▾ TODOS                          ctrl+shift+t  0/6
 *     ◐ Active task title
 *       └ live progress note
 *     ○ Pending task...
 */
export function renderTodosCard(snapshot, t, { collapsed, onToggle }) {
  const model = buildTodosCardModel(snapshot);
  const activeColor = t.accent ?? "#e05697";
  const doneColor = t.done ?? t.muted;

  const header = h_flex()
    .id("card-todos-header")
    .w_full()
    .px(10)
    .py(7)
    .gap(6)
    .items_center()
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click(onToggle)
    .child(div().text_size(11).text_color(t.muted).flex_none().child(collapsed ? "▸" : "▾"))
    .child(div().text_size(11.5).font_semibold().text_color(t.foreground).child(model.title))
    .child(div().flex_1().h(1).mx(4).bg(t.border))
    .child(div().text_size(11).text_color(t.dim).flex_none().child(model.shortcutHint))
    .child(div().text_size(11.5).font_medium().text_color(t.foreground).flex_none().child(model.counterText));

  const renderItem = (item, idx) => {
    if (item.isActive) {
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
            .child(div().text_size(12).text_color(activeColor).flex_none().child(item.glyph))
            .child(div().flex_1().min_w(0).text_size(12.2).font_medium().text_color(activeColor).child(item.title)),
        )
        .when(Boolean(item.note), (el) =>
          el.child(
            h_flex()
              .w_full()
              .pl(14)
              .gap(5)
              .items_start()
              .child(div().text_size(11.5).text_color(t.dim).flex_none().child("└"))
              .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.muted).child(item.note)),
          ),
        );
    }

    return h_flex()
      .id(`todo-item-${item.id}-${idx}`)
      .w_full()
      .gap(6)
      .py(1.5)
      .items_center()
      .child(
        div()
          .text_size(11.5)
          .text_color(item.isDone ? doneColor : t.dim)
          .flex_none()
          .child(item.glyph),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(12)
          .text_color(item.isDone ? t.dim : t.muted)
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
      el.child(div().text_size(11.5).text_color(t.dim).py(2).child(model.emptyText)),
    )
    .when(model.items.length > 0, (el) => el.children(model.items.map(renderItem)))
    .when(model.truncated, (el) =>
      el.child(div().text_size(10.5).text_color(t.dim).pt(2).child("… list truncated")),
    );

  return v_flex()
    .id("card-todos")
    .w_full()
    .rounded(8)
    .border(1)
    .border_color(t.border)
    .bg(t.chrome)
    .overflow_hidden()
    .child(header)
    .when(!collapsed, (el) => el.child(body));
}
