import { div, svg } from "gpui-kit";
import { Scrollbar, h_flex, v_flex } from "gpui-base";
import { resolveUiFontScaler } from "../settings/typography-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

const MODE_META = {
  command: { title: "Comandos y skills", hint: "Enter ejecutar · Tab completar · ↑↓ navegar · Esc cerrar" },
  file: { title: "Archivos del workspace", hint: "Tab / Enter referenciar · ↑↓ navegar · Esc cerrar" },
  shell: { title: "Ejecutar en consola (!)", hint: "Enter ejecutar · Tab completar · Esc cerrar" },
};

/**
 * Renders the floating predictive autocomplete list for `/`, `@`, and `!`.
 * Intentionally does NOT steal keyboard focus so typing in the composer Textarea continues seamlessly.
 */
export function renderAutocompletePopup(acState, t, { fonts = null, onPick, scrollHandle = null } = {}) {
  const sz = resolveUiFontScaler(fonts);
  const items = Array.isArray(acState?.items) ? acState.items : [];
  const selectedIndex = typeof acState?.selectedIndex === "number" ? acState.selectedIndex : 0;
  const meta = MODE_META[acState?.mode] ?? MODE_META.command;
  const headerTitle = items.length > 8 ? `${meta.title} · ${items.length}` : meta.title;
  const rowMinH = Math.max(30, Math.round(sz(12.2) + 16));
  const listHeight = Math.min(256, Math.max(36, items.length * (rowMinH + 2) + 4));

  const rows = items.map((item, idx) => {
    const isSelected = idx === selectedIndex;
    return h_flex()
      .id(`ac-item-${idx}`)
      .w_full()
      .min_h(rowMinH)
      .flex_shrink_0()
      .px(8)
      .py(3)
      .gap(8)
      .items_center()
      .rounded(7)
      .cursor_pointer()
      .when(isSelected, (el) => el.bg(t.selected ?? t.hover))
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", stopMouseDown)
      .on_click((_e, cx) => onPick?.(item, cx))
      .when(Boolean(item.icon), (el) =>
        el.child(svg(item.icon).size(16).flex_none().text_color(item.iconColor ?? t.muted)),
      )
      .child(
        div()
          .flex_none()
          .max_w(220)
          .truncate()
          .text_size(sz(12.2))
          .font_medium()
          .text_color(isSelected ? t.foreground : (t.accent ?? t.foreground))
          .child(item.label),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(sz(11.2))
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
            .text_size(sz(9.5))
            .text_color(t.dim)
            .child(item.badge),
        ),
      );
  });

  const scrollBody = v_flex()
    .id("thiscloud-composer-ac-list")
    .size_full()
    .gap(2)
    .overflow_y_scroll()
    .when(Boolean(scrollHandle), (el) => el.track_scroll(scrollHandle))
    .children(rows);

  return v_flex()
    .id("thiscloud-composer-ac-popup")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .w_full()
    .p(6)
    .gap(4)
    .rounded(12)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_lg()
    .child(
      h_flex()
        .w_full()
        .flex_shrink_0()
        .px(8)
        .py(3)
        .items_center()
        .justify_between()
        .child(div().text_size(sz(10.5)).font_semibold().text_color(t.accent ?? t.foreground).child(headerTitle))
        .child(div().text_size(sz(10)).text_color(t.dim).child(meta.hint)),
    )
    .child(div().w_full().h(1).flex_shrink_0().bg(t.border))
    .child(
      v_flex()
        .relative()
        .w_full()
        .h(listHeight)
        .min_h(0)
        .child(scrollBody)
        .when(items.length > 8, (el) =>
          el.child(Scrollbar.vertical("thiscloud-composer-ac-list").mode("hover").absolute().inset_0()),
        ),
    );
}
