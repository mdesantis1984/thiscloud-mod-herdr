import { div, svg, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, Textarea } from "gpui-base";
import { resolveDoneColor } from "../cards/todos-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

/**
 * Builds a filled annular arc PathBuilder for a circular progress ring (`0..100`).
 */
function buildRingArcPath(startDeg, sweepDeg, cx, cy, outerR, innerR) {
  const clamped = Math.max(0, Math.min(360, sweepDeg));
  if (clamped <= 0.5) return null;
  const steps = Math.max(6, Math.ceil(clamped / 12));
  const rad = (deg) => ((deg - 90) * Math.PI) / 180;
  const pb = PathBuilder.fill();

  for (let i = 0; i <= steps; i += 1) {
    const a = rad(startDeg + (clamped * i) / steps);
    const x = cx + Math.cos(a) * outerR;
    const y = cy + Math.sin(a) * outerR;
    if (i === 0) pb.move_to(x, y);
    else pb.line_to(x, y);
  }
  for (let i = steps; i >= 0; i -= 1) {
    const a = rad(startDeg + (clamped * i) / steps);
    const x = cx + Math.cos(a) * innerR;
    const y = cy + Math.sin(a) * innerR;
    pb.line_to(x, y);
  }
  pb.close();
  return pb.build();
}

function renderContextRingGauge(percent, toneColor, trackColor) {
  const size = 16;
  const center = size / 2;
  const outerR = 6.6;
  const innerR = 4.6;
  const track = buildRingArcPath(0, 359.9, center, center, outerR, innerR);
  const sweep = percent > 0 ? Math.max(12, Math.min(359.9, (percent / 100) * 360)) : 0;
  const arc = sweep > 0 ? buildRingArcPath(0, sweep, center, center, outerR, innerR) : null;

  return div()
    .relative()
    .size(size)
    .flex_none()
    .when(Boolean(track) && typeof globalThis.window?.paint_path === "function", (el) =>
      el.child(globalThis.window.paint_path(track, trackColor).absolute().top(0).left(0).size_full()),
    )
    .when(Boolean(arc) && typeof globalThis.window?.paint_path === "function", (el) =>
      el.child(globalThis.window.paint_path(arc, toneColor).absolute().top(0).left(0).size_full()),
    );
}

/**
 * Renders the native Herdr Chat Composer bar anchored below the terminal pane.
 */
export function renderComposerBar(
  model,
  t,
  {
    textareaState,
    hasText,
    focused,
    sending,
    onSubmit,
    onStop,
    onOpenContextPopover,
    onOpenChanges,
    onPlusClick,
  },
) {
  const doneColor = resolveDoneColor(t);
  const warnColor = t.working ?? t.ansi3 ?? "#f59e0b";
  const dangerColor = t.blocked ?? t.ansi1 ?? "#f87171";
  const ringColor = model.context.tone === "danger"
    ? dangerColor
    : model.context.tone === "warning"
      ? warnColor
      : doneColor;

  const topStrip = h_flex()
    .w_full()
    .px(12)
    .pb(2)
    .items_center()
    .justify_end()
    .gap(10)
    .when(model.changesCount > 0, (el) =>
      el.child(
        h_flex()
          .id("composer-changes-pill")
          .gap(3)
          .items_center()
          .px(5)
          .py(1)
          .rounded(5)
          .cursor_pointer()
          .tooltip(`${model.changesCount} archivos modificados — abrir cambios`)
          .hover((s) => s.bg(t.hover))
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => onOpenChanges?.(cx))
          .child(div().text_size(11).font_medium().text_color(warnColor).child(`± ${model.changesCount}`)),
      ),
    )
    .when(model.isYolo, (el) =>
      el.child(
        div()
          .id("composer-yolo-badge")
          .flex()
          .items_center()
          .justify_center()
          .tooltip(model.isSuperYolo ? "SUPER-YOLO activo" : "YOLO activo")
          .text_color(dangerColor)
          .child(svg("mods/thiscloud-gentle-panel/icons/flame.svg").size(13)),
      ),
    );

  const liveHasText = hasText || Boolean((textareaState?.value?.() ?? "").trim().length > 0);
  const canSend = liveHasText && !sending;

  const card = v_flex()
    .id("thiscloud-composer-card")
    .w_full()
    .rounded(12)
    .border(1)
    .border_color(focused ? (t.accent ?? t.border) : t.border)
    .bg(t.chrome ?? t.background)
    .px(12)
    .pt(7)
    .pb(6)
    .gap(4)
    .child(
      div()
        .w_full()
        .min_w(0)
        .on_mouse_down("left", stopMouseDown)
        .on_key_down((e, cx) => {
          if (e.key === "enter" && !e.shift && !e.ctrl && !e.alt && !e.meta) {
            cx.stop_propagation();
            onSubmit?.(cx);
          }
        })
        .child(
          Textarea.new(textareaState)
            .w_full()
            .min_w(0)
            .text_size(13)
            .text_color(t.foreground),
        ),
    )
    .child(
      h_flex()
        .w_full()
        .items_center()
        .gap(8)
        // #2 Plus action button
        .child(
          div()
            .id("composer-plus-btn")
            .size(26)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(7)
            .cursor_pointer()
            .text_color(t.muted)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip("Acciones rápidas")
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onPlusClick?.(cx))
            .child(svg("mods/thiscloud-gentle-panel/icons/plus.svg").size(14)),
        )
        .child(div().flex_1())
        // #1 Context ring gauge + Cost trigger
        .child(
          h_flex()
            .id("composer-context-trigger")
            .px(7)
            .py(3.5)
            .gap(7)
            .items_center()
            .rounded(7)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .tooltip(`Contexto: ${model.context.percentLabel} (${model.context.usedLabel} / ${model.context.windowLabel}) · Clic para ver detalles`)
            .on_mouse_down("left", stopMouseDown)
            .on_click((e, cx) => onOpenContextPopover?.(e, cx))
            .child(renderContextRingGauge(model.context.percent, ringColor, t.border))
            .child(div().text_size(11.8).font_medium().text_color(t.muted).child(model.costShort)),
        )
        // #4 Model + Effort indicators
        .child(
          h_flex()
            .id("composer-model-pill")
            .px(6)
            .py(3.5)
            .gap(5)
            .items_center()
            .rounded(7)
            .tooltip(model.sessionInfo.model)
            .child(div().size(6).rounded(3).flex_none().bg(warnColor))
            .child(div().text_size(11.8).font_medium().text_color(t.foreground).child(model.modelLabel))
            .child(div().text_size(10).text_color(t.muted).child("▾")),
        )
        .child(
          h_flex()
            .id("composer-effort-pill")
            .px(5)
            .py(3.5)
            .gap(4)
            .items_center()
            .rounded(7)
            .tooltip(`Esfuerzo de razonamiento: ${model.effortLabel}`)
            .text_color(t.muted)
            .child(svg("mods/thiscloud-gentle-panel/icons/bulb.svg").size(13))
            .child(div().text_size(11.5).text_color(t.muted).child(model.effortLabel)),
        )
        // #5 Send / Stop circular button
        .child(
          div()
            .id("composer-send-btn")
            .size(28)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(14)
            .bg(model.isWorking ? dangerColor : canSend ? (t.accent ?? t.selected) : t.raised)
            .text_color(model.isWorking || canSend ? t.background : t.dim)
            .when(model.isWorking || canSend, (el) => el.cursor_pointer().hover((s) => s.opacity(0.9)))
            .tooltip(model.isWorking ? "Detener turno actual" : "Enviar mensaje (Enter)")
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => {
              if (model.isWorking) onStop?.(cx);
              else if (canSend) onSubmit?.(cx);
            })
            .child(
              svg(
                model.isWorking
                  ? "mods/thiscloud-gentle-panel/icons/stop.svg"
                  : "mods/thiscloud-gentle-panel/icons/arrow-up.svg",
              ).size(14),
            ),
        ),
    );

  return v_flex()
    .id("thiscloud-gentle-composer-root")
    .size_full()
    .px(10)
    .pt(2)
    .pb(6)
    .justify_end()
    .bg(t.background)
    .child(topStrip)
    .child(card);
}
