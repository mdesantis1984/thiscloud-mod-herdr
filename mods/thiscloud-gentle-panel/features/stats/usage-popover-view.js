import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveUiFontScaler } from "../settings/typography-model.js";

/**
 * Renders the compact `$ Uso` popover opened by clicking the composer's cost pill,
 * matching `gentle-shell-gpui`'s `last-usage` chip popover:
 * header `$ Uso` + right-aligned rows (`Entrada`, `Salida`, `Lectura de caché`, `Costo de la sesión`).
 */
export function renderUsagePopover(model, t, { fonts = null, onClose } = {}) {
  const sz = resolveUiFontScaler(fonts);
  const rows = Array.isArray(model?.rows) ? model.rows : [];

  return v_flex()
    .id("thiscloud-usage-popover-root")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .size_full()
    .p(14)
    .gap(8)
    .rounded(14)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_lg()
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        onClose?.(cx);
      }
    })
    .child(
      h_flex()
        .w_full()
        .flex_shrink_0()
        .pb(2)
        .gap(7)
        .items_center()
        .child(div().text_size(sz(13.5)).font_medium().text_color(t.muted).child("$"))
        .child(div().flex_1().text_size(sz(13.5)).font_medium().text_color(t.foreground).child(model?.title ?? "Uso")),
    )
    .children(
      rows.map((row) =>
        h_flex()
          .id(`usage-popover-row-${row.id}`)
          .w_full()
          .flex_shrink_0()
          .min_h(22)
          .items_center()
          .justify_between()
          .gap(12)
          .child(div().flex_1().min_w(0).truncate().text_size(sz(12)).text_color(t.muted).child(row.label))
          .child(div().flex_none().text_size(sz(12)).font_medium().text_color(t.foreground).child(String(row.value))),
      ),
    );
}
