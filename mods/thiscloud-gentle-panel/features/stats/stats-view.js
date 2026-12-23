import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { buildStatsCardModel } from "./stats-model.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

/**
 * Renders Card 4 (`Stats` + `agy-cli` quota) natively in GPUI, fed by Gentle Shell `desktop-feed/v1`.
 */
export function renderStatsCard(
  snapshot,
  t,
  { fonts = null, collapsed, refreshingUsage, onToggle, onRefreshUsage },
) {
  const sz = resolveUiFontScaler(fonts);
  const labelW = Math.round(50 * (fonts?.uiScale ?? 1));
  const model = buildStatsCardModel(snapshot);
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";
  const stop = (_e, cx) => cx.stop_propagation();

  const toneColor = (tone) => {
    if (tone === "done") return doneColor;
    if (tone === "working") return activeColor;
    if (tone === "blocked") return failColor;
    if (tone === "accent") return t.accent ?? t.foreground;
    return t.muted;
  };

  const header = h_flex()
    .id("card-stats-header")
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
    .child(div().text_size(sz(11)).font_medium().text_color(t.foreground).flex_none().child(model.costHeader));

  const metricRow = (label, valueEl, rightEl = null) =>
    h_flex()
      .w_full()
      .px(4)
      .py(1.5)
      .gap(6)
      .items_center()
      .child(div().w(labelW).flex_none().text_size(sz(11)).text_color(t.dim).child(label))
      .child(valueEl)
      .when(Boolean(rightEl), (el) => el.child(div().flex_1()).child(rightEl));

  const renderProgressBar = (percent, color) => {
    const pct = Math.min(100, Math.max(0, Math.round(percent)));
    return div()
      .w_full()
      .h(4)
      .rounded(2)
      .bg(t.chrome)
      .overflow_hidden()
      .child(
        div()
          .h_full()
          .w(`${pct}%`)
          .rounded(2)
          .bg(color),
      );
  };

  const renderUsageWindow = (win, key) => {
    const barColor = toneColor(win.tone);
    return v_flex()
      .id(key)
      .w_full()
      .gap(2.5)
      .child(
        h_flex()
          .w_full()
          .gap(6)
          .items_center()
          .child(div().text_size(sz(10.8)).font_medium().text_color(t.muted).flex_none().child(win.label))
          .child(div().text_size(sz(10.8)).font_semibold().text_color(barColor).flex_none().child(`${win.usedPercent}%`))
          .child(div().flex_1())
          .when(Boolean(win.resetText), (el) =>
            el.child(div().text_size(sz(10)).text_color(t.dim).flex_none().child(win.resetText)),
          ),
      )
      .child(renderProgressBar(win.usedPercent, barColor));
  };

  const body = v_flex()
    .w_full()
    .px(8)
    .pb(8)
    .pt(2)
    .gap(5)
    .when(!model.hasStats, (el) =>
      el.child(div().px(4).py(4).text_size(sz(11.5)).text_color(t.dim).child(model.emptyText || "No stats yet")),
    )
    .when(model.hasStats, (el) =>
      el
        .when(Boolean(model.profileName), (box) =>
          box.child(
            metricRow(
              "profile",
              div().text_size(sz(11.2)).font_medium().text_color(t.foreground).truncate().child(model.profileName),
              model.effort
                ? div()
                    .px(5)
                    .py(1)
                    .rounded(4)
                    .bg(t.chrome)
                    .text_size(sz(10))
                    .font_medium()
                    .text_color(t.muted)
                    .flex_none()
                    .child(model.effort)
                : null,
            ),
          ),
        )
        .child(
          metricRow(
            "spent",
            div().text_size(sz(11.2)).font_semibold().text_color(t.foreground).flex_none().child(model.spentText),
            model.turnsDurationText
              ? div().text_size(sz(10.8)).text_color(t.muted).flex_none().child(model.turnsDurationText)
              : null,
          ),
        )
        .when(Boolean(model.tokensText), (box) =>
          box.child(
            metricRow(
              "tokens",
              div().text_size(sz(11)).text_color(t.foreground).flex_1().min_w(0).truncate().child(model.tokensText),
            ),
          ),
        )
        .when(Boolean(model.cacheText), (box) =>
          box.child(
            metricRow(
              "cache",
              div().text_size(sz(11)).text_color(toneColor(model.cacheTone)).flex_1().min_w(0).truncate().child(model.cacheText),
            ),
          ),
        )
        .when(Boolean(model.toolsText), (box) =>
          box.child(
            metricRow(
              "tools",
              h_flex()
                .gap(6)
                .items_center()
                .child(div().text_size(sz(11)).text_color(t.foreground).child(model.toolsText))
                .when(Boolean(model.toolErrorsText), (row) =>
                  row.child(div().text_size(sz(10.5)).font_medium().text_color(failColor).child(`· ${model.toolErrorsText}`)),
                ),
            ),
          ),
        )
        .when(Boolean(model.context), (box) =>
          box.child(
            v_flex()
              .w_full()
              .px(4)
              .pt(3)
              .gap(3)
              .child(
                h_flex()
                  .w_full()
                  .gap(6)
                  .items_center()
                  .child(div().text_size(sz(10.5)).font_medium().text_color(t.dim).flex_none().child("context"))
                  .child(div().flex_1())
                  .child(div().text_size(sz(10.5)).font_medium().text_color(toneColor(model.context.tone)).flex_none().child(model.context.label)),
              )
              .child(renderProgressBar(model.context.percent, toneColor(model.context.tone))),
          ),
        )
        .when(model.models.length > 0, (box) =>
          box.child(
            v_flex()
              .w_full()
              .pt(4)
              .mt(2)
              .px(4)
              .gap(3)
              .border_t(1)
              .border_color(t.border)
              .children(
                model.models.map((m, idx) =>
                  h_flex()
                    .id(`stats-model-${idx}`)
                    .w_full()
                    .gap(6)
                    .items_center()
                    .child(div().flex_1().min_w(0).truncate().text_size(sz(11)).font_medium().text_color(t.foreground).child(m.name))
                    .child(div().text_size(sz(10.5)).text_color(t.muted).flex_none().child(m.metaText)),
                ),
              ),
          ),
        )
        .when(Boolean(model.usage), (box) =>
          box.child(
            v_flex()
              .w_full()
              .pt(5)
              .mt(2)
              .px(4)
              .gap(5)
              .border_t(1)
              .border_color(t.border)
              .child(
                h_flex()
                  .w_full()
                  .gap(6)
                  .items_center()
                  .child(
                    div()
                      .text_size(sz(10))
                      .font_semibold()
                      .text_color(t.dim)
                      .flex_none()
                      .child(model.usage.provider ? `QUOTA · ${model.usage.provider.toUpperCase()}` : "QUOTA"),
                  )
                  .when(Boolean(model.usage.plan), (row) =>
                    row.child(div().flex_1().min_w(0).truncate().text_size(sz(10)).text_color(t.muted).child(model.usage.plan)),
                  )
                  .when(!model.usage.plan, (row) => row.child(div().flex_1()))
                  .when(Boolean(onRefreshUsage), (row) =>
                    row.child(
                      div()
                        .id("stats-refresh-usage")
                        .px(5)
                        .py(1)
                        .rounded(4)
                        .cursor_pointer()
                        .text_size(sz(11))
                        .font_medium()
                        .text_color(refreshingUsage ? activeColor : t.muted)
                        .hover((s) => s.bg(t.hover).text_color(t.foreground))
                        .tooltip(refreshingUsage ? "Actualizando cuota…" : "Actualizar cuota ahora")
                        .on_mouse_down("left", stop)
                        .on_click((_e, cx) => onRefreshUsage?.(model.usage.provider, cx))
                        .child(refreshingUsage ? "…" : "↻"),
                    ),
                  ),
              )
              .when(Boolean(model.usage.note) && model.usage.limits.length === 0, (uBox) =>
                uBox.child(div().text_size(sz(10.8)).text_color(t.dim).child(model.usage.note)),
              )
              .children(
                model.usage.limits.map((limit, li) =>
                  v_flex()
                    .id(`usage-limit-${li}`)
                    .w_full()
                    .gap(4)
                    .child(
                      h_flex()
                        .w_full()
                        .gap(6)
                        .items_center()
                        .child(div().text_size(sz(10.5)).font_semibold().text_color(t.foreground).truncate().child(limit.name))
                        .when(limit.limitReached, (row) =>
                          row.child(div().text_size(sz(10)).font_semibold().text_color(failColor).flex_none().child("LIMIT")),
                        ),
                    )
                    .children(limit.windows.map((w, wi) => renderUsageWindow(w, `usage-win-${li}-${wi}`))),
                ),
              ),
          ),
        ),
    );

  return v_flex()
    .id("card-stats")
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
