import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

const MODE_META = {
  command: { title: "Comandos y skills", hint: "Tab / Enter insertar · ↑↓ navegar · Esc cerrar" },
  file: { title: "Archivos del workspace", hint: "Tab / Enter referenciar · ↑↓ navegar · Esc cerrar" },
  shell: { title: "Ejecutar en consola (!)", hint: "Enter ejecutar · Tab completar · Esc cerrar" },
};

/**
 * Renders the floating predictive autocomplete list for `/`, `@`, and `!`.
 * Intentionally does NOT steal keyboard focus so typing in the composer Textarea continues seamlessly.
 */
export function renderAutocompletePopup(acState, t, { onPick }) {
  const items = Array.isArray(acState?.items) ? acState.items : [];
  const selectedIndex = typeof acState?.selectedIndex === "number" ? acState.selectedIndex : 0;
  const meta = MODE_META[acState?.mode] ?? MODE_META.command;

  return v_flex()
    .id("thiscloud-composer-ac-popup")
    .w_full()
    .p(6)
    .gap(3)
    .rounded(12)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_lg()
    .child(
      h_flex()
        .w_full()
        .px(8)
        .py(3)
        .items_center()
        .justify_between()
        .child(div().text_size(10.5).font_semibold().text_color(t.accent ?? t.foreground).child(meta.title))
        .child(div().text_size(10).text_color(t.dim).child(meta.hint)),
    )
    .child(div().w_full().h(1).bg(t.border))
    .children(
      items.map((item, idx) => {
        const isSelected = idx === selectedIndex;
        return h_flex()
          .id(`ac-item-${idx}`)
          .w_full()
          .h(30)
          .px(8)
          .gap(8)
          .items_center()
          .rounded(7)
          .cursor_pointer()
          .when(isSelected, (el) => el.bg(t.selected ?? t.hover))
          .hover((s) => s.bg(t.hover))
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => onPick?.(item, cx))
          .when(Boolean(item.icon), (el) =>
            el.child(svg(item.icon).size(15).flex_none().text_color(item.iconColor ?? t.muted)),
          )
          .child(
            div()
              .flex_none()
              .max_w(220)
              .truncate()
              .text_size(12.2)
              .font_medium()
              .text_color(isSelected ? t.foreground : (t.accent ?? t.foreground))
              .child(item.label),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(11.2)
              .text_color(t.muted)
              .child(item.description ?? ""),
          )
          .when(Boolean(item.badge), (el) =>
            el.child(
              div()
                .flex_none()
                .px(5)
                .py(1)
                .rounded(4)
                .bg(t.raised ?? t.background)
                .text_size(9.5)
                .text_color(t.dim)
                .child(item.badge),
            ),
          );
      }),
    );
}
