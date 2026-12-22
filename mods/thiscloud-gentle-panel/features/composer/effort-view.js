import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  EFFORT_KNOB,
  EFFORT_SPARKLES,
  EFFORT_TRACK_H,
  EFFORT_TRACK_W,
  effortStopX,
} from "./effort-model.js";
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

function parseHexRgb(hex, fallback) {
  const src = typeof hex === "string" && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : fallback;
  return [
    Number.parseInt(src.slice(1, 3), 16),
    Number.parseInt(src.slice(3, 5), 16),
    Number.parseInt(src.slice(5, 7), 16),
  ];
}

function interpolateHex(fromHex, toHex, t) {
  const [r1, g1, b1] = parseHexRgb(fromHex, "#5c1f35");
  const [r2, g2, b2] = parseHexRgb(toHex, "#f48fb1");
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(r1 + (r2 - r1) * k).toString(16).padStart(2, "0");
  const g = Math.round(g1 + (g2 - g1) * k).toString(16).padStart(2, "0");
  const b = Math.round(b1 + (b2 - b1) * k).toString(16).padStart(2, "0");
  return `#${r}${g}${b}`;
}

const GRADIENT_STEPS = 24;

/**
 * Renders the pixel-faithful "ESFUERZO" slider popover matching `gentle-shell-gpui`
 * (`crates/app/src/features/session/view/effort.rs`):
 * width 320px, dynamic level header, rose-gradient pill slider with 16 pixel sparkles,
 * draggable/clickable stop hit zones, stop labels below, and the "Pensamiento en el chat"
 * (`Ocultar` | `Mostrar`) segmented toggle.
 */
export function renderEffortPopover(
  effortModel,
  t,
  { fonts = null, focusHandle = null, onSelectLevel, onStepLevel, onToggleThinkingShown, onClose } = {},
) {
  const sz = resolveUiFontScaler(fonts);
  const em = effortModel ?? {};
  const levels = Array.isArray(em.levels) ? em.levels : [];
  const count = levels.length;
  const accent = typeof t.accent === "string" && /^#[0-9a-fA-F]{6}$/.test(t.accent) ? t.accent : "#f48fb1";
  const deepWine = "#5c1f35";
  const sparkleColor = "#fde4ee";
  const knobBg = "#fff2f7";
  const fillW = Math.round(em.fillWidth ?? (EFFORT_KNOB + 6));
  const knobLeft = Math.round(em.knobLeft ?? 3);
  const thinkingShown = em.thinkingShown !== false;

  const gradientBands = Array.from({ length: GRADIENT_STEPS }, (_, i) =>
    div()
      .flex_1()
      .h_full()
      .bg(interpolateHex(deepWine, accent, i / (GRADIENT_STEPS - 1))),
  );

  const sliderFill = div()
    .absolute()
    .left(0)
    .top(0)
    .h(EFFORT_TRACK_H)
    .w(fillW)
    .rounded(EFFORT_TRACK_H / 2)
    .overflow_hidden()
    .bg(deepWine)
    .child(
      h_flex()
        .absolute()
        .left(0)
        .top(0)
        .w(fillW)
        .h(EFFORT_TRACK_H)
        .children(gradientBands),
    )
    .children(
      EFFORT_SPARKLES.map(([xFrac, yPx, sizePx, alpha], i) =>
        div()
          .id(`effort-sparkle-${i}`)
          .absolute()
          .left(Math.round(xFrac * EFFORT_TRACK_W))
          .top(yPx)
          .size(sizePx)
          .bg(sparkleColor)
          .opacity(alpha),
      ),
    );

  const knob = div()
    .id("effort-slider-knob")
    .absolute()
    .top(3)
    .left(knobLeft)
    .size(EFFORT_KNOB)
    .rounded(EFFORT_KNOB / 2)
    .bg(knobBg)
    .border(2)
    .border_color(accent)
    .shadow_md()
    .flex()
    .items_center()
    .justify_center()
    .text_color(deepWine)
    .child(svg(em.icon || "mods/thiscloud-gentle-panel/icons/bulb.svg").size(16));

  const hitZones = levels.map((lv, i) => {
    const left = i === 0 ? 0 : (effortStopX(i - 1, count) + effortStopX(i, count)) / 2;
    const right = i + 1 === count
      ? EFFORT_TRACK_W
      : (effortStopX(i, count) + effortStopX(i + 1, count)) / 2;
    return div()
      .id(`effort-zone-${lv.id}`)
      .absolute()
      .top(0)
      .left(Math.round(left))
      .w(Math.max(12, Math.round(right - left)))
      .h(EFFORT_TRACK_H)
      .cursor_pointer()
      .on_mouse_down("left", (_e, cx) => {
        cx.stop_propagation();
        onSelectLevel?.(lv.id, cx);
      })
      .on_mouse_move((e, cx) => {
        if (e?.pressed_button === "left") {
          onSelectLevel?.(lv.id, cx);
        }
      });
  });

  const sliderTrack = div()
    .id("effort-slider-track")
    .relative()
    .w(EFFORT_TRACK_W)
    .h(EFFORT_TRACK_H)
    .rounded(EFFORT_TRACK_H / 2)
    .bg(t.background)
    .child(sliderFill)
    .child(knob)
    .children(hitZones);

  const stopLabelH = Math.max(18, Math.ceil(sz(11) * 1.45));
  const stopLabelW = Math.max(44, Math.round(sz(11) * 3.6));
  const stopLabels = div()
    .relative()
    .w(EFFORT_TRACK_W)
    .h(stopLabelH)
    .children(
      levels.map((lv) =>
        div()
          .id(`effort-label-${lv.id}`)
          .absolute()
          .top(0)
          .left(Math.round(lv.stopX - stopLabelW / 2))
          .w(stopLabelW)
          .flex()
          .justify_center()
          .text_size(sz(11))
          .font_medium()
          .cursor_pointer()
          .text_color(lv.active ? accent : t.dim)
          .hover((s) => s.text_color(t.foreground))
          .on_mouse_down("left", (_e, cx) => {
            cx.stop_propagation();
            onSelectLevel?.(lv.id, cx);
          })
          .child(lv.short),
      ),
    );

  let card = v_flex()
    .id("thiscloud-composer-effort-popover")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .w_full()
    .p(16)
    .gap(12)
    .rounded(14)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_md()
    .on_key_down((e, cx) => {
      const k = typeof e?.key === "string" ? e.key.toLowerCase() : "";
      if (k === "escape" || k === "enter") {
        cx.stop_propagation();
        onClose?.(cx);
      } else if (k === "right" || k === "up") {
        cx.stop_propagation();
        onStepLevel?.(true, cx);
      } else if (k === "left" || k === "down") {
        cx.stop_propagation();
        onStepLevel?.(false, cx);
      }
    })
    // Header: dynamic level icon + "ESFUERZO" + current level id
    .child(
      h_flex()
        .w_full()
        .items_center()
        .gap(8)
        .child(
          div()
            .flex_none()
            .text_color(accent)
            .child(svg(em.icon || "mods/thiscloud-gentle-panel/icons/bulb.svg").size(16)),
        )
        .child(
          div()
            .flex_1()
            .text_size(sz(11))
            .font_semibold()
            .text_color(t.dim)
            .child("ESFUERZO"),
        )
        .child(
          div()
            .flex_none()
            .text_size(sz(12))
            .text_color(t.muted)
            .child(em.name || "medium"),
        ),
    )
    // Centered title & detail
    .child(
      v_flex()
        .w_full()
        .items_center()
        .gap(4)
        .child(
          div()
            .text_center()
            .text_size(sz(17))
            .font_semibold()
            .text_color(accent)
            .child(em.title || "Equilibrado"),
        )
        .child(
          div()
            .text_center()
            .text_size(sz(12))
            .text_color(t.muted)
            .child(em.detail || "Lo piensa bien sin tardar"),
        ),
    )
    // Slider + stop labels
    .child(
      v_flex()
        .w_full()
        .items_center()
        .gap(8)
        .child(sliderTrack)
        .child(stopLabels),
    )
    // Bottom "Pensamiento en el chat" switch
    .child(
      h_flex()
        .w_full()
        .pt(6)
        .gap(12)
        .items_center()
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(3)
            .child(
              div()
                .text_size(sz(12.5))
                .font_medium()
                .text_color(t.foreground)
                .child("Pensamiento en el chat"),
            )
            .child(
              div()
                .text_size(sz(11.5))
                .text_color(t.dim)
                .child("Solo cambia lo que ves; el esfuerzo se mantiene."),
            ),
        )
        .child(
          h_flex()
            .flex_none()
            .p(2.5)
            .gap(2)
            .rounded(9)
            .border(1)
            .border_color(t.border)
            .bg(t.chrome ?? t.background)
            .child(
              div()
                .id("effort-thinking-hide")
                .px(10)
                .py(5)
                .rounded(7)
                .cursor_pointer()
                .when(!thinkingShown, (el) =>
                  el
                    .bg(t.raised ?? t.hover)
                    .border(1)
                    .border_color(withAlphaHex(accent, "88")),
                )
                .text_size(sz(12))
                .font_medium()
                .text_color(!thinkingShown ? t.foreground : t.muted)
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onToggleThinkingShown?.(false, cx))
                .child("Ocultar"),
            )
            .child(
              div()
                .id("effort-thinking-show")
                .px(10)
                .py(5)
                .rounded(7)
                .cursor_pointer()
                .when(thinkingShown, (el) =>
                  el
                    .bg(t.raised ?? t.hover)
                    .border(1)
                    .border_color(withAlphaHex(accent, "88")),
                )
                .text_size(sz(12))
                .font_medium()
                .text_color(thinkingShown ? t.foreground : t.muted)
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onToggleThinkingShown?.(true, cx))
                .child("Mostrar"),
            ),
        ),
    );

  if (focusHandle) {
    card = card.track_focus(focusHandle);
  }
  return card;
}
