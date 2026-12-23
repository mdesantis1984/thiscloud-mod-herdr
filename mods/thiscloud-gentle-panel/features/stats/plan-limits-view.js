import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveUiFontScaler } from "../settings/typography-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

function resolveToneColor(tone, t) {
  const warnColor = t.working ?? t.ansi3 ?? "#f59e0b";
  const dangerColor = t.blocked ?? t.ansi1 ?? "#f87171";
  if (tone === "danger") return dangerColor;
  if (tone === "warning") return warnColor;
  return t.foreground;
}

function renderPlanLimitRow(row, t, barWidthPx, sz) {
  const color = resolveToneColor(row.tone, t);
  const pct = Math.max(0, Math.min(100, Number(row.percent) || 0));
  const fillPx = pct > 0 ? Math.max(6, Math.round((pct / 100) * barWidthPx)) : 0;

  return v_flex()
    .w_full()
    .gap(5)
    .child(
      h_flex()
        .w_full()
        .gap(8)
        .items_center()
        .child(
          h_flex()
            .flex_1()
            .min_w(0)
            .gap(6)
            .items_center()
            .child(
              div()
                .flex_none()
                .text_size(sz(12.5))
                .text_color(t.muted)
                .child(row.label),
            )
            .when(Boolean(row.groupName), (el) =>
              el.child(
                div()
                  .min_w(0)
                  .truncate()
                  .text_size(sz(11))
                  .text_color(t.dim)
                  .child(`· ${row.groupName}`),
              ),
            ),
        )
        .when(Boolean(row.resetText), (el) =>
          el.child(
            div()
              .flex_none()
              .text_size(sz(10.5))
              .text_color(t.dim)
              .child(row.resetText),
          ),
        )
        .child(
          div()
            .flex_none()
            .text_size(sz(12.5))
            .font_medium()
            .text_color(color)
            .child(row.percentLabel),
        ),
    )
    .child(
      div()
        .w_full()
        .h(4)
        .rounded(2)
        .bg(t.raised ?? t.background)
        .border(1)
        .border_color(t.border)
        .overflow_hidden()
        .when(fillPx > 0, (track) =>
          track.child(div().h_full().w(fillPx).rounded(2).bg(color)),
        ),
    );
}

/**
 * Renders the pixel-faithful "Límites de uso del plan" popover matching `gentle-shell-gpui`
 * (`crates/app/src/features/session/view/plan_limits.rs`):
 * header with gauge icon, title, and "Ver todo →" link; window usage bars sorted shortest-first;
 * and bottom freshness status + optional manual "Actualizar" trigger.
 */
export function renderPlanLimitsPopover(planModel, t, { fonts = null, refreshing = false, onSeeAll, onRefresh } = {}) {
  const sz = resolveUiFontScaler(fonts);
  const pm = planModel ?? {};
  const rows = Array.isArray(pm.rows) ? pm.rows : [];
  const providers = Array.isArray(pm.providers) ? pm.providers : [];
  const barWidthPx = 366;
  const statusText = refreshing ? "actualizando…" : (pm.statusText || "");

  return v_flex()
    .id("thiscloud-composer-plan-limits-popover")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .w_full()
    .p(14)
    .gap(12)
    .rounded(14)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_md()
    // Header: gauge icon + title + "Ver todo →"
    .child(
      h_flex()
        .w_full()
        .gap(8)
        .items_center()
        .child(
          div()
            .flex_none()
            .text_color(t.muted)
            .child(svg("mods/thiscloud-gentle-panel/icons/gauge.svg").size(16)),
        )
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(sz(13.5))
            .font_semibold()
            .text_color(t.foreground)
            .child(pm.title || "Límites de uso del plan"),
        )
        .child(
          div()
            .id("composer-plan-see-all")
            .flex_none()
            .px(6)
            .py(2)
            .rounded(6)
            .text_size(sz(12))
            .text_color(t.muted)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onSeeAll?.(cx))
            .child("Ver todo →"),
        ),
    )
    // Single-provider window rows
    .when(rows.length > 0, (el) =>
      el.child(
        v_flex()
          .w_full()
          .gap(11)
          .children(rows.map((row) => renderPlanLimitRow(row, t, barWidthPx, sz))),
      ),
    )
    // Multi-provider mixed profile entries
    .when(providers.length > 0, (el) =>
      el.child(
        v_flex()
          .w_full()
          .gap(12)
          .children(
            providers.map((entry) =>
              v_flex()
                .w_full()
                .gap(5)
                .child(
                  h_flex()
                    .w_full()
                    .gap(8)
                    .items_center()
                    .child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .truncate()
                        .text_size(sz(12))
                        .font_semibold()
                        .text_color(t.foreground)
                        .child(entry.title),
                    )
                    .when(Boolean(entry.statusText), (rowEl) =>
                      rowEl.child(
                        div()
                          .flex_none()
                          .text_size(sz(11))
                          .text_color(t.dim)
                          .child(entry.statusText),
                      ),
                    ),
                )
                .child(renderPlanLimitRow(entry.row, t, barWidthPx, sz)),
            ),
          ),
      ),
    )
    // Empty fallback
    .when(rows.length === 0 && providers.length === 0, (el) =>
      el.child(
        div()
          .text_size(sz(12))
          .text_color(t.muted)
          .child("Sin datos de cuota reportados para este proveedor."),
      ),
    )
    // Footer: freshness status + Refresh button
    .child(
      h_flex()
        .w_full()
        .pt(2)
        .items_center()
        .justify_between()
        .child(
          div()
            .text_size(sz(12))
            .text_color(t.muted)
            .child(statusText || "actualizado"),
        )
        .child(
          div()
            .id("composer-plan-refresh-btn")
            .flex_none()
            .px(7)
            .py(2.5)
            .rounded(6)
            .text_size(sz(11.5))
            .text_color(refreshing ? t.dim : t.muted)
            .when(!refreshing, (btn) =>
              btn
                .cursor_pointer()
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onRefresh?.(cx)),
            )
            .child(refreshing ? "Actualizando…" : "Actualizar"),
        ),
    );
}
