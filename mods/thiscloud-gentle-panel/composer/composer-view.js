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
  const size = 20;
  const center = size / 2;
  const outerR = 8.4;
  const innerR = 5.8;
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

function resolveMascotColor(accentRole, t, doneColor, warnColor) {
  if (accentRole === "done") return doneColor;
  if (accentRole === "warning") return warnColor;
  if (accentRole === "info") return t.ansi4 ?? t.accent ?? t.foreground;
  if (accentRole === "accent") return t.accent ?? t.foreground;
  return t.muted;
}

/**
 * Renders the compact AI Mascot avatar anchored to the left of the Herdr chat composer.
 * Idle uses zero animations; working uses a GPU-accelerated spin halo and lightweight 2-frame SVG swap.
 */
function renderMascotAvatar(mascot, t, doneColor, warnColor, onMascotClick) {
  const active = Boolean(mascot?.active);
  const roleColor = resolveMascotColor(mascot?.accentRole, t, doneColor, warnColor);
  const iconPath = mascot?.icon ?? "mods/thiscloud-gentle-panel/icons/mascots/mascot-orchestrator-idle.svg";
  const ringPath = mascot?.ringIcon ?? "mods/thiscloud-gentle-panel/icons/mascots/mascot-ring.svg";
  const badgeCount = typeof mascot?.count === "number" && mascot.count > 1 ? mascot.count : 0;

  return div()
    .id("composer-mascot-avatar")
    .relative()
    .size(48)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(12)
    .border(1)
    .border_color(active ? roleColor : t.border)
    .bg(active ? (t.raised ?? t.chrome ?? t.background) : (t.chrome ?? t.background))
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .tooltip(mascot?.tooltip ?? "Agente en reposo")
    .on_mouse_down("left", stopMouseDown)
    .on_click((_e, cx) => onMascotClick?.(mascot, cx))
    .when(active, (el) =>
      el.child(
        svg(ringPath)
          .size(44)
          .absolute()
          .top(1)
          .left(1)
          .text_color(roleColor)
          .spin(1400),
      ),
    )
    .child(svg(iconPath).size(30).text_color(active ? roleColor : t.muted))
    .when(badgeCount > 0, (el) =>
      el.child(
        div()
          .absolute()
          .right(-3)
          .top(-3)
          .px(4)
          .py(0.5)
          .rounded(7)
          .bg(roleColor)
          .text_size(9.5)
          .font_semibold()
          .text_color(t.background)
          .child(String(badgeCount)),
      ),
    );
}

/**
 * Renders the native Herdr Chat Composer bar anchored below the terminal pane.
 */
export function renderComposerBar(
  model,
  t,
  {
    mascot,
    textareaState,
    hasText,
    focused,
    sending,
    onSubmit,
    onStop,
    onOpenContextPopover,
    onOpenChanges,
    onPlusClick,
    onMascotClick,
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
  const mascotColor = resolveMascotColor(mascot?.accentRole, t, doneColor, warnColor);

  const liveHasText = hasText || Boolean((textareaState?.value?.() ?? "").trim().length > 0);
  const canSend = liveHasText && !sending;

  const card = v_flex()
    .id("thiscloud-composer-card")
    .flex_1()
    .min_w(0)
    .rounded(12)
    .border(1)
    .border_color(focused ? (t.accent ?? t.border) : t.border)
    .bg(t.chrome ?? t.background)
    .px(12)
    .pt(6)
    .pb(5)
    .gap(3)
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
            .size(32)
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
            .child(svg("mods/thiscloud-gentle-panel/icons/plus.svg").size(19)),
        )
        // Live working / subagent status pill (shown only while working)
        .when(Boolean(mascot?.active), (el) =>
          el.child(
            h_flex()
              .id("composer-working-pill")
              .px(7)
              .py(2.5)
              .gap(5)
              .min_w(0)
              .max_w(260)
              .items_center()
              .rounded(7)
              .bg(t.raised ?? t.hover)
              .cursor_pointer()
              .tooltip(mascot.tooltip)
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => onMascotClick?.(mascot, cx))
              .child(div().size(7).rounded(3.5).flex_none().bg(mascotColor))
              .child(
                div()
                  .min_w(0)
                  .truncate()
                  .text_size(11.5)
                  .font_medium()
                  .text_color(mascotColor)
                  .child(mascot.label),
              ),
          ),
        )
        .child(div().flex_1())
        // Dirty changes + YOLO badges integrated inline (zero extra top row)
        .when(model.changesCount > 0, (el) =>
          el.child(
            h_flex()
              .id("composer-changes-pill")
              .px(6)
              .py(3)
              .items_center()
              .rounded(7)
              .cursor_pointer()
              .tooltip(`${model.changesCount} archivos modificados — abrir Diff Inspector`)
              .hover((s) => s.bg(t.hover))
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => onOpenChanges?.(cx))
              .child(div().text_size(12).font_medium().text_color(warnColor).child(`± ${model.changesCount}`)),
          ),
        )
        .when(model.isYolo, (el) =>
          el.child(
            div()
              .id("composer-yolo-badge")
              .size(28)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(7)
              .tooltip(model.isSuperYolo ? "SUPER-YOLO activo — sin prompts de permiso" : "YOLO activo")
              .text_color(dangerColor)
              .child(svg("mods/thiscloud-gentle-panel/icons/flame.svg").size(18)),
          ),
        )
        // #1 Context ring gauge + Cost trigger
        .child(
          h_flex()
            .id("composer-context-trigger")
            .px(7)
            .py(3)
            .gap(7)
            .items_center()
            .rounded(7)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .tooltip(`Contexto: ${model.context.percentLabel} (${model.context.usedLabel} / ${model.context.windowLabel}) · Clic para ver detalles`)
            .on_mouse_down("left", stopMouseDown)
            .on_click((e, cx) => onOpenContextPopover?.(e, cx))
            .child(renderContextRingGauge(model.context.percent, ringColor, t.border))
            .child(div().text_size(12).font_medium().text_color(t.muted).child(model.costShort)),
        )
        // #4 Model + Effort indicators
        .child(
          h_flex()
            .id("composer-model-pill")
            .px(6)
            .py(3)
            .gap(5)
            .items_center()
            .rounded(7)
            .tooltip(model.sessionInfo.model)
            .child(div().size(7).rounded(3.5).flex_none().bg(warnColor))
            .child(div().text_size(12).font_medium().text_color(t.foreground).child(model.modelLabel))
            .child(div().text_size(11).text_color(t.muted).child("▾")),
        )
        .child(
          h_flex()
            .id("composer-effort-pill")
            .px(5)
            .py(3)
            .gap(5)
            .items_center()
            .rounded(7)
            .tooltip(`Esfuerzo de razonamiento: ${model.effortLabel}`)
            .text_color(t.muted)
            .child(svg("mods/thiscloud-gentle-panel/icons/bulb.svg").size(17))
            .child(div().text_size(12).text_color(t.muted).child(model.effortLabel)),
        )
        // #5 Send / Stop circular button
        .child(
          div()
            .id("composer-send-btn")
            .size(34)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(17)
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
              ).size(18),
            ),
        ),
    );

  return h_flex()
    .id("thiscloud-gentle-composer-root")
    .size_full()
    .px(10)
    .py(4)
    .gap(8)
    .items_center()
    .bg(t.background)
    .child(renderMascotAvatar(mascot, t, doneColor, warnColor, onMascotClick))
    .child(card);
}
