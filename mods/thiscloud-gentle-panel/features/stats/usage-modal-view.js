import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import {
  renderFloatingWindowExpandButton,
  renderFloatingWindowResizeHandles,
} from "../../shared/ui/gentle-window-kit.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

function withAlphaHex(color, alphaHex) {
  if (typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color)) {
    return `${color}${alphaHex}`;
  }
  return color;
}

function renderChip(label, color, t, sz) {
  return div()
    .flex_none()
    .px(7)
    .py(2)
    .rounded(6)
    .border(1)
    .border_color(withAlphaHex(color, "44"))
    .bg(withAlphaHex(color, "1c"))
    .text_size(sz(11))
    .font_medium()
    .text_color(color ?? t.muted)
    .child(label);
}

function resolveBarColor(tone, t, doneColor, warnColor, dangerColor) {
  if (tone === "danger") return dangerColor;
  if (tone === "warning") return warnColor;
  if (tone === "accent") return t.accent ?? warnColor;
  return doneColor;
}

function renderSubscriptionCard(card, t, doneColor, warnColor, dangerColor, sz) {
  const statusColor =
    card.statusChip?.tone === "danger"
      ? dangerColor
      : card.statusChip?.tone === "warning"
        ? warnColor
        : card.statusChip?.tone === "info"
          ? (t.accent ?? t.foreground)
          : t.muted;

  return v_flex()
    .w_full()
    .p(16)
    .gap(12)
    .rounded(12)
    .border(1)
    .border_color(t.border)
    .bg(t.chrome ?? t.background)
    .child(
      h_flex()
        .w_full()
        .gap(8)
        .items_center()
        .child(
          div()
            .flex_none()
            .text_size(sz(14.5))
            .font_semibold()
            .text_color(warnColor)
            .child(card.title),
        )
        .when(card.inUse, (el) => el.child(renderChip("in use", doneColor, t, sz)))
        .when(Boolean(card.plan), (el) => el.child(renderChip(card.plan, t.accent ?? t.foreground, t, sz)))
        .when(Boolean(card.statusChip), (el) => el.child(renderChip(card.statusChip.label, statusColor, t, sz)))
        .child(div().flex_1().min_w(0))
        .when(Boolean(card.updatedText), (el) =>
          el.child(
            div()
              .flex_none()
              .text_size(sz(11))
              .text_color(t.dim)
              .child(card.updatedText),
          ),
        ),
    )
    .when(card.limits.length > 0, (el) =>
      el.child(
        v_flex()
          .w_full()
          .gap(12)
          .children(
            card.limits.map((limit) =>
              v_flex()
                .w_full()
                .gap(7)
                .child(
                  h_flex()
                    .gap(8)
                    .items_center()
                    .child(
                      div()
                        .text_size(sz(12.5))
                        .font_medium()
                        .text_color(t.muted)
                        .child(limit.name),
                    )
                    .when(limit.limitReached, (row) => row.child(renderChip("límite alcanzado", dangerColor, t, sz))),
                )
                .children(
                  limit.windows.map((win) => {
                    const color = resolveBarColor(win.tone, t, doneColor, warnColor, dangerColor);
                    const pct = Math.max(0, Math.min(100, Number(win.percent) || 0));
                    const barTrackW = 430;
                    const fillPx = pct > 0 ? Math.max(7, Math.round((pct / 100) * barTrackW)) : 0;

                    return h_flex()
                      .w_full()
                      .gap(12)
                      .items_center()
                      .child(
                        div()
                          .w(58)
                          .flex_none()
                          .truncate()
                          .text_size(sz(12.5))
                          .text_color(t.muted)
                          .child(win.label),
                      )
                      .child(
                        div()
                          .flex_1()
                          .min_w(120)
                          .h(6)
                          .rounded(3)
                          .bg(t.raised ?? t.background)
                          .border(1)
                          .border_color(t.border)
                          .overflow_hidden()
                          .when(fillPx > 0, (track) =>
                            track.child(div().h_full().w(fillPx).rounded(3).bg(color)),
                          ),
                      )
                      .child(
                        div()
                          .w(40)
                          .flex_none()
                          .text_right()
                          .text_size(sz(12.5))
                          .font_medium()
                          .text_color(color)
                          .child(win.percentLabel),
                      )
                      .child(
                        div()
                          .w(108)
                          .flex_none()
                          .truncate()
                          .text_size(sz(11.5))
                          .text_color(t.dim)
                          .child(win.resetText || ""),
                      );
                  }),
                ),
            ),
          ),
      ),
    )
    .when(Boolean(card.emptyMessage), (el) =>
      el.child(
        div()
          .text_size(sz(12.5))
          .text_color(t.muted)
          .child(card.emptyMessage),
      ),
    );
}

function renderMetricTile(label, value, valueColor, t, sz) {
  return v_flex()
    .flex_1()
    .min_w(104)
    .px(12)
    .py(10)
    .gap(5)
    .rounded(11)
    .border(1)
    .border_color(t.border)
    .bg(t.chrome ?? t.background)
    .child(div().text_size(sz(10.5)).font_semibold().text_color(t.dim).child(label))
    .child(div().truncate().text_size(sz(17.5)).font_semibold().text_color(valueColor ?? t.foreground).child(String(value)));
}

function renderLast30DaysChart(last30, chartMetric, t, onSetChartMetric, sz) {
  const days = Array.isArray(last30?.days) ? last30.days : [];
  const isCost = chartMetric === "cost";
  const peakVal = isCost ? (last30?.peakCost || 0) : (last30?.peakTokens || 0);
  const peakLabel = isCost
    ? (last30?.peakCostLabel || "peak $0")
    : (last30?.peakTokensLabel || "peak 0");
  const maxBarH = 104;
  const barColor = t.accent ?? t.selected;

  return v_flex()
    .w_full()
    .p(14)
    .gap(10)
    .rounded(12)
    .border(1)
    .border_color(t.border)
    .bg(t.chrome ?? t.background)
    .child(
      h_flex()
        .w_full()
        .items_center()
        .justify_between()
        .child(div().text_size(sz(11)).font_semibold().text_color(t.dim).child("LAST 30 DAYS"))
        .child(
          h_flex()
            .p(2)
            .gap(2)
            .rounded(8)
            .border(1)
            .border_color(t.border)
            .bg(t.background)
            .child(
              div()
                .id("usage-chart-metric-tokens")
                .px(10)
                .py(3.5)
                .rounded(6)
                .cursor_pointer()
                .when(!isCost, (el) =>
                  el
                    .bg(t.raised ?? t.hover)
                    .border(1)
                    .border_color(withAlphaHex(t.accent ?? t.border, "88")),
                )
                .text_size(sz(11.5))
                .font_medium()
                .text_color(!isCost ? t.foreground : t.muted)
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onSetChartMetric?.("tokens", cx))
                .child("Tokens"),
            )
            .child(
              div()
                .id("usage-chart-metric-cost")
                .px(10)
                .py(3.5)
                .rounded(6)
                .cursor_pointer()
                .when(isCost, (el) =>
                  el
                    .bg(t.raised ?? t.hover)
                    .border(1)
                    .border_color(withAlphaHex(t.accent ?? t.border, "88")),
                )
                .text_size(sz(11.5))
                .font_medium()
                .text_color(isCost ? t.foreground : t.muted)
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onSetChartMetric?.("cost", cx))
                .child("Cost"),
            ),
        ),
    )
    .child(
      h_flex()
        .w_full()
        .h(128)
        .px(10)
        .pt(14)
        .pb(10)
        .gap(4)
        .items_end()
        .rounded(10)
        .border(1)
        .border_color(t.border)
        .bg(t.background)
        .children(
          days.map((d) => {
            const val = isCost ? (d.cost || 0) : (d.tokens || 0);
            const ratio = peakVal > 0 ? Math.min(1, val / peakVal) : 0;
            const hPx = val > 0 ? Math.max(4, Math.round(ratio * maxBarH)) : 2;
            return div()
              .id(`usage-day-bar-${d.dayKey}`)
              .flex_1()
              .min_w(0)
              .h(hPx)
              .rounded_t(3)
              .bg(val > 0 ? barColor : withAlphaHex(barColor, "55"))
              .hover((s) => s.opacity(0.85))
              .tooltip(`${d.shortLabel} (${d.dayKey}) · ${d.tokensLabel} tokens · ${d.costLabel}`);
          }),
        ),
    )
    .child(
      h_flex()
        .w_full()
        .items_center()
        .justify_between()
        .px(2)
        .child(div().text_size(sz(11)).text_color(t.dim).child(last30?.startLabel || ""))
        .child(div().text_size(sz(11)).text_color(t.muted).child(peakLabel))
        .child(div().text_size(sz(11)).text_color(t.dim).child(last30?.endLabel || "")),
    );
}

function renderLocalStatsTab({
  statsModel,
  range,
  chartMetric,
  loading,
  t,
  warnColor,
  onSetRange,
  onSetChartMetric,
  sz,
}) {
  if (loading) {
    return h_flex()
      .w_full()
      .py(18)
      .gap(10)
      .items_center()
      .child(
        div()
          .text_color(t.muted)
          .child(svg("mods/thiscloud-gentle-panel/icons/refresh-cw.svg").size(15).spin(1200)),
      )
      .child(
        div()
          .text_size(sz(13))
          .text_color(t.muted)
          .child("Leyendo el historial de sesiones..."),
      );
  }

  const s = statsModel ?? {
    sessions: 0,
    messages: 0,
    activeDays: 0,
    totalTokensLabel: "0",
    inputLabel: "0",
    outputLabel: "0",
    cacheReadLabel: "0",
    cacheWriteLabel: "0",
    costLabel: "$0",
    last30Days: { days: [], startLabel: "", endLabel: "", peakTokensLabel: "peak 0", peakCostLabel: "peak $0" },
    models: [],
    providers: [],
    projects: [],
  };

  const rangeOptions = [
    { id: "all", label: "Todo" },
    { id: "30d", label: "30 días" },
    { id: "7d", label: "7 días" },
  ];

  return v_flex()
    .w_full()
    .gap(14)
    // Period selector
    .child(
      h_flex()
        .w_full()
        .items_center()
        .justify_between()
        .child(div().text_size(sz(11)).font_semibold().text_color(t.dim).child("PERÍODO"))
        .child(
          h_flex()
            .p(2)
            .gap(2)
            .rounded(9)
            .border(1)
            .border_color(t.border)
            .bg(t.chrome ?? t.background)
            .children(
              rangeOptions.map((opt) => {
                const active = range === opt.id;
                return div()
                  .id(`usage-stats-range-${opt.id}`)
                  .px(11)
                  .py(4)
                  .rounded(7)
                  .cursor_pointer()
                  .when(active, (el) =>
                    el
                      .bg(t.raised ?? t.hover)
                      .border(1)
                      .border_color(withAlphaHex(t.accent ?? t.border, "88")),
                  )
                  .text_size(sz(12))
                  .font_medium()
                  .text_color(active ? t.foreground : t.muted)
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => onSetRange?.(opt.id, cx))
                  .child(opt.label);
              }),
            ),
        ),
    )
    // 5 KPI tiles: TOKENS, COSTO, SESIONES, MENSAJES, DÍAS ACTIVOS
    .child(
      h_flex()
        .w_full()
        .gap(10)
        .child(renderMetricTile("TOKENS", s.totalTokensLabel, t.foreground, t, sz))
        .child(renderMetricTile("COSTO", s.costLabel, warnColor, t, sz))
        .child(renderMetricTile("SESIONES", String(s.sessions), t.foreground, t, sz))
        .child(renderMetricTile("MENSAJES", String(s.messages), t.foreground, t, sz))
        .child(renderMetricTile("DÍAS ACTIVOS", String(s.activeDays ?? 0), t.foreground, t, sz)),
    )
    // Token breakdown line
    .child(
      h_flex()
        .w_full()
        .gap(14)
        .px(2)
        .child(
          h_flex()
            .gap(5)
            .child(div().text_size(sz(11.5)).text_color(t.dim).child("entrada"))
            .child(div().text_size(sz(11.5)).font_medium().text_color(t.muted).child(s.inputLabel)),
        )
        .child(
          h_flex()
            .gap(5)
            .child(div().text_size(sz(11.5)).text_color(t.dim).child("salida"))
            .child(div().text_size(sz(11.5)).font_medium().text_color(t.muted).child(s.outputLabel)),
        )
        .child(
          h_flex()
            .gap(5)
            .child(div().text_size(sz(11.5)).text_color(t.dim).child("lectura de caché"))
            .child(div().text_size(sz(11.5)).font_medium().text_color(t.muted).child(s.cacheReadLabel)),
        )
        .child(
          h_flex()
            .gap(5)
            .child(div().text_size(sz(11.5)).text_color(t.dim).child("escritura de caché"))
            .child(div().text_size(sz(11.5)).font_medium().text_color(t.muted).child(s.cacheWriteLabel)),
        ),
    )
    // LAST 30 DAYS bar chart
    .when((s.last30Days?.days?.length ?? 0) > 0, (el) =>
      el.child(renderLast30DaysChart(s.last30Days, chartMetric, t, onSetChartMetric, sz)),
    )
    // MODELS table
    .when((s.models?.length ?? 0) > 0, (el) =>
      el.child(
        v_flex()
          .w_full()
          .p(14)
          .gap(4)
          .rounded(12)
          .border(1)
          .border_color(t.border)
          .bg(t.chrome ?? t.background)
          .child(div().pb(4).text_size(sz(11)).font_semibold().text_color(t.dim).child("MODELS"))
          .child(
            h_flex()
              .w_full()
              .px(8)
              .pb(6)
              .gap(10)
              .border_b_1()
              .border_color(t.border)
              .child(div().flex_1().min_w(0).text_size(sz(11.5)).text_color(t.dim).child("Model"))
              .child(div().w(68).text_right().text_size(sz(11.5)).text_color(t.dim).child("Messages"))
              .child(div().w(82).text_right().text_size(sz(11.5)).text_color(t.dim).child("Tokens"))
              .child(div().w(78).text_right().text_size(sz(11.5)).text_color(t.dim).child("Cost"))
              .child(div().w(44).text_right().text_size(sz(11.5)).text_color(t.dim).child("Share")),
          )
          .children(
            s.models.map((m) =>
              h_flex()
                .w_full()
                .px(8)
                .py(6)
                .gap(10)
                .rounded(7)
                .items_center()
                .hover((row) => row.bg(t.hover))
                .child(div().flex_1().min_w(0).truncate().text_size(sz(12.5)).text_color(t.foreground).child(m.model || m.label))
                .child(div().w(68).text_right().text_size(sz(12)).text_color(t.muted).child(String(m.messages ?? 0)))
                .child(div().w(82).text_right().text_size(sz(12)).text_color(t.foreground).child(m.tokensLabel))
                .child(div().w(78).text_right().text_size(sz(12)).text_color(t.muted).child(m.costLabel))
                .child(div().w(44).text_right().text_size(sz(12)).text_color(t.dim).child(m.shareLabel ?? `${m.share ?? 0}%`)),
            ),
          ),
      ),
    )
    // PROVIDERS table
    .when((s.providers?.length ?? 0) > 0, (el) =>
      el.child(
        v_flex()
          .w_full()
          .p(14)
          .gap(4)
          .rounded(12)
          .border(1)
          .border_color(t.border)
          .bg(t.chrome ?? t.background)
          .child(div().pb(4).text_size(sz(11)).font_semibold().text_color(t.dim).child("PROVIDERS"))
          .child(
            h_flex()
              .w_full()
              .px(8)
              .pb(6)
              .gap(10)
              .border_b_1()
              .border_color(t.border)
              .child(div().flex_1().min_w(0).text_size(sz(11.5)).text_color(t.dim).child("Provider"))
              .child(div().w(68).text_right().text_size(sz(11.5)).text_color(t.dim).child("Messages"))
              .child(div().w(82).text_right().text_size(sz(11.5)).text_color(t.dim).child("Tokens"))
              .child(div().w(78).text_right().text_size(sz(11.5)).text_color(t.dim).child("Cost"))
              .child(div().w(44).text_right().text_size(sz(11.5)).text_color(t.dim).child("Share")),
          )
          .children(
            s.providers.map((p) =>
              h_flex()
                .w_full()
                .px(8)
                .py(6)
                .gap(10)
                .rounded(7)
                .items_center()
                .hover((row) => row.bg(t.hover))
                .child(div().flex_1().min_w(0).truncate().text_size(sz(12.5)).text_color(t.foreground).child(p.provider))
                .child(div().w(68).text_right().text_size(sz(12)).text_color(t.muted).child(String(p.messages ?? 0)))
                .child(div().w(82).text_right().text_size(sz(12)).text_color(t.foreground).child(p.tokensLabel))
                .child(div().w(78).text_right().text_size(sz(12)).text_color(t.muted).child(p.costLabel))
                .child(div().w(44).text_right().text_size(sz(12)).text_color(t.dim).child(p.shareLabel ?? `${p.share ?? 0}%`)),
            ),
          ),
      ),
    )
    // PROJECTS table
    .when((s.projects?.length ?? 0) > 0, (el) =>
      el.child(
        v_flex()
          .w_full()
          .p(14)
          .gap(4)
          .rounded(12)
          .border(1)
          .border_color(t.border)
          .bg(t.chrome ?? t.background)
          .child(div().pb(4).text_size(sz(11)).font_semibold().text_color(t.dim).child("PROJECTS"))
          .child(
            h_flex()
              .w_full()
              .px(8)
              .pb(6)
              .gap(10)
              .border_b_1()
              .border_color(t.border)
              .child(div().flex_1().min_w(0).text_size(sz(11.5)).text_color(t.dim).child("Project"))
              .child(div().w(68).text_right().text_size(sz(11.5)).text_color(t.dim).child("Sessions"))
              .child(div().w(72).text_right().text_size(sz(11.5)).text_color(t.dim).child("Messages"))
              .child(div().w(82).text_right().text_size(sz(11.5)).text_color(t.dim).child("Tokens"))
              .child(div().w(78).text_right().text_size(sz(11.5)).text_color(t.dim).child("Cost")),
          )
          .children(
            s.projects.map((p) =>
              h_flex()
                .w_full()
                .px(8)
                .py(6)
                .gap(10)
                .rounded(7)
                .items_center()
                .hover((row) => row.bg(t.hover))
                .tooltip(p.cwd || p.project)
                .child(div().flex_1().min_w(0).truncate().text_size(sz(12.5)).text_color(t.foreground).child(p.project || p.label))
                .child(div().w(68).text_right().text_size(sz(12)).text_color(t.muted).child(String(p.sessions ?? 0)))
                .child(div().w(72).text_right().text_size(sz(12)).text_color(t.muted).child(String(p.messages ?? 0)))
                .child(div().w(82).text_right().text_size(sz(12)).text_color(t.foreground).child(p.tokensLabel))
                .child(div().w(78).text_right().text_size(sz(12)).text_color(t.muted).child(p.costLabel)),
            ),
          ),
      ),
    );
}

/**
 * Renders the centered "Uso" modal (`Ver todo →`) matching `gentle-shell-gpui`
 * (`crates/app/src/features/usage/view.rs` + `subscription.rs` + `stats.rs`).
 */
export function renderUsageModal({
  tab = "subscription",
  subscription,
  localStats,
  statsRange = "all",
  chartMetric = "tokens",
  statsSourceLabel = "Desde Gentle Shell",
  statsLoading = false,
  refreshing = false,
  scrollHandle,
  width = null,
  height = null,
  isExpanded = false,
  isResizing = false,
  focusHandle = null,
  t,
  fonts = null,
  onSetTab,
  onSetStatsRange,
  onSetChartMetric,
  onRefresh,
  onKeyDown,
  onToggleExpand,
  onResizeStart,
  onResizeMove,
  onResizeEnd,
  onClose,
}) {
  const sz = resolveUiFontScaler(fonts);
  const doneColor = resolveDoneColor(t);
  const warnColor = t.working ?? t.ansi3 ?? "#f59e0b";
  const dangerColor = t.blocked ?? t.ansi1 ?? "#f87171";
  const isFloating = Number.isFinite(width) && Number.isFinite(height);
  const resizeHandles = isFloating
    ? renderFloatingWindowResizeHandles({ id: "thiscloud-usage-modal", onResizeStart }, t)
    : [];

  const isSub = tab !== "stats";
  const subtitle = isSub
    ? "Ventanas de suscripción de los proveedores conectados"
    : "Totales de tokens y costo de las sesiones locales";
  const footerLeft = isSub
    ? (subscription?.countLabel ?? "0 proveedores")
    : (statsLoading ? "" : statsSourceLabel);
  const busy = refreshing || (!isSub && statsLoading);

  return v_flex()
    .id("thiscloud-usage-modal")
    .relative()
    .when(isFloating, (el) => el.w(width).h(height).min_h(0))
    .when(!isFloating, (el) => el.size_full())
    .rounded(14)
    .border(1)
    .border_color(isResizing ? (t.accent ?? t.border) : t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_2xl()
    .overflow_hidden()
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .when(Boolean(focusHandle), (el) => el.track_focus(focusHandle))
    .on_key_down((e, cx) => {
      if (typeof onKeyDown === "function") {
        onKeyDown(e, cx);
        return;
      }
      const key = typeof e?.key === "string" ? e.key.toLowerCase() : "";
      if (key === "escape") {
        cx.stop_propagation();
        onClose?.(cx);
      }
    })
    .when(typeof onResizeMove === "function", (el) => el.on_window_mouse_move((e, cx) => onResizeMove(e, cx)))
    .when(typeof onResizeEnd === "function", (el) => el.on_window_mouse_up("left", (_e, cx) => onResizeEnd(cx)))
    // Header (draggable when floating)
    .child(
      h_flex()
        .w_full()
        .flex_none()
        .px(18)
        .py(12)
        .gap(10)
        .items_center()
        .border_b_1()
        .border_color(t.border)
        .when(isFloating, (el) => el.cursor_grab())
        .child(
          div()
            .flex_none()
            .text_color(t.muted)
            .child(svg("mods/thiscloud-gentle-panel/icons/gauge.svg").size(17)),
        )
        .child(
          div()
            .flex_none()
            .text_size(sz(15))
            .font_semibold()
            .text_color(t.foreground)
            .child("Uso"),
        )
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(sz(12.5))
            .text_color(t.muted)
            .child(subtitle),
        )
        // Segmented tab switch: Suscripción | Estadísticas locales
        .child(
          h_flex()
            .flex_none()
            .p(2.5)
            .gap(2)
            .rounded(10)
            .border(1)
            .border_color(t.border)
            .bg(t.chrome ?? t.background)
            .child(
              h_flex()
                .id("usage-tab-subscription")
                .px(11)
                .py(5)
                .gap(6)
                .items_center()
                .rounded(7)
                .cursor_pointer()
                .when(isSub, (el) =>
                  el
                    .bg(t.raised ?? t.hover)
                    .border(1)
                    .border_color(withAlphaHex(t.accent ?? t.border, "88")),
                )
                .text_color(isSub ? t.foreground : t.muted)
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onSetTab?.("subscription", cx))
                .child(svg("mods/thiscloud-gentle-panel/icons/zap.svg").size(14))
                .child(div().text_size(sz(12.5)).font_medium().child("Suscripción")),
            )
            .child(
              h_flex()
                .id("usage-tab-stats")
                .px(11)
                .py(5)
                .gap(6)
                .items_center()
                .rounded(7)
                .cursor_pointer()
                .when(!isSub, (el) =>
                  el
                    .bg(t.raised ?? t.hover)
                    .border(1)
                    .border_color(withAlphaHex(t.accent ?? t.border, "88")),
                )
                .text_color(!isSub ? t.foreground : t.muted)
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onSetTab?.("stats", cx))
                .child(svg("mods/thiscloud-gentle-panel/icons/chart-pie.svg").size(14))
                .child(div().text_size(sz(12.5)).font_medium().child("Estadísticas locales")),
            ),
        )
        .when(typeof onToggleExpand === "function", (el) =>
          el.child(renderFloatingWindowExpandButton({ id: "usage-modal-expand", isExpanded, onToggleExpand }, t)),
        )
        .child(
          div()
            .id("usage-modal-close")
            .size(28)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(7)
            .text_size(sz(16))
            .text_color(t.muted)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip("Cerrar (Esc)")
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onClose?.(cx))
            .child("×"),
        ),
    )
    // Scrollable body
    .child(
      v_flex()
        .id("usage-modal-body")
        .flex_1()
        .min_h(0)
        .w_full()
        .p(18)
        .gap(12)
        .overflow_y_scrollbar()
        .mode("hover")
        .track_scroll(scrollHandle)
        .when(isFloating, (el) => el.on_mouse_down("left", stopMouseDown))
        .when(isSub, (el) =>
          el
            .child(div().text_size(sz(11)).font_semibold().text_color(t.dim).child("SUSCRIPCIONES"))
            .when((subscription?.cards?.length ?? 0) === 0, (emptyEl) =>
              emptyEl.child(
                div()
                  .p(16)
                  .rounded(12)
                  .border(1)
                  .border_color(t.border)
                  .bg(t.chrome ?? t.background)
                  .text_size(sz(12.5))
                  .text_color(t.muted)
                  .child("No se encontraron proveedores de suscripción activos en las sesiones actuales."),
              ),
            )
            .children(
              (subscription?.cards ?? []).map((card) =>
                renderSubscriptionCard(card, t, doneColor, warnColor, dangerColor, sz),
              ),
            ),
        )
        .when(!isSub, (el) =>
          el.child(
            renderLocalStatsTab({
              statsModel: localStats,
              range: statsRange,
              chartMetric,
              loading: statsLoading,
              t,
              warnColor,
              onSetRange: onSetStatsRange,
              onSetChartMetric,
              sz,
            }),
          ),
        ),
    )
    // Footer
    .child(
      h_flex()
        .w_full()
        .flex_none()
        .px(18)
        .py(12)
        .gap(12)
        .items_center()
        .border_t_1()
        .border_color(t.border)
        .when(isFloating, (el) => el.on_mouse_down("left", stopMouseDown))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(sz(12))
            .text_color(t.dim)
            .child(footerLeft),
        )
        .child(
          h_flex()
            .id("usage-modal-refresh-btn")
            .flex_none()
            .px(14)
            .py(7)
            .gap(7)
            .items_center()
            .rounded(9)
            .bg(t.accent ?? t.selected)
            .text_color(t.background)
            .when(!busy, (btn) =>
              btn
                .cursor_pointer()
                .hover((s) => s.opacity(0.92))
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onRefresh?.(cx)),
            )
            .child(
              busy
                ? svg("mods/thiscloud-gentle-panel/icons/refresh-cw.svg").size(14).spin(1200)
                : svg("mods/thiscloud-gentle-panel/icons/refresh-cw.svg").size(14),
            )
            .child(div().text_size(sz(12.5)).font_semibold().child("Actualizar")),
        ),
    )
    .when(resizeHandles.length > 0, (el) => el.children(resizeHandles));
}
