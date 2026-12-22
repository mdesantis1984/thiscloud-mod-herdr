import { div, PathBuilder } from "gpui-kit";
import { h_flex } from "gpui-base";
import {
  DEFAULT_VOICE_WAVEFORM_STYLE,
  buildWaveSamplePoints,
  expandSpectrumBars,
  normalizeAudioBands,
  normalizeVoiceWaveformStyle,
} from "./voice-waveform-model.js";

function parseHexRgb(hex) {
  if (typeof hex !== "string") return null;
  const clean = hex.trim();
  const m = /^#([0-9a-fA-F]{6})/.exec(clean);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function toHexColor(r, g, b, alphaHex = "") {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${clamp(r)}${clamp(g)}${clamp(b)}${alphaHex}`;
}

function lightenHex(hex, amount = 0.45, alphaHex = "") {
  const rgb = parseHexRgb(hex) ?? { r: 242, g: 155, b: 178 };
  return toHexColor(
    rgb.r + (255 - rgb.r) * amount,
    rgb.g + (255 - rgb.g) * amount,
    rgb.b + (255 - rgb.b) * amount,
    alphaHex,
  );
}

function withAlpha(hex, alphaHex) {
  const rgb = parseHexRgb(hex) ?? { r: 242, g: 155, b: 178 };
  return toHexColor(rgb.r, rgb.g, rgb.b, alphaHex);
}

function snapCoord(v) {
  return Math.round(v * 2) / 2;
}

function buildSmoothStrokePath(points, strokeWidth) {
  if (!Array.isArray(points) || points.length < 2 || typeof PathBuilder?.stroke !== "function") {
    return null;
  }
  const pb = PathBuilder.stroke(strokeWidth);
  pb.move_to(snapCoord(points[0].x), snapCoord(points[0].y));
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = snapCoord(p1.x + (p2.x - p0.x) / 6);
    const cp1y = snapCoord(p1.y + (p2.y - p0.y) / 6);
    const cp2x = snapCoord(p2.x - (p3.x - p1.x) / 6);
    const cp2y = snapCoord(p2.y - (p3.y - p1.y) / 6);
    pb.cubic_bezier_to(snapCoord(p2.x), snapCoord(p2.y), cp1x, cp1y, cp2x, cp2y);
  }
  return pb.build();
}

function buildAuroraFillPath(points, height) {
  if (!Array.isArray(points) || points.length < 2 || typeof PathBuilder?.fill !== "function") {
    return null;
  }
  const pb = PathBuilder.fill();
  const hSnap = snapCoord(height);
  pb.move_to(snapCoord(points[0].x), hSnap);
  pb.line_to(snapCoord(points[0].x), snapCoord(points[0].y));
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = snapCoord(p1.x + (p2.x - p0.x) / 6);
    const cp1y = snapCoord(p1.y + (p2.y - p0.y) / 6);
    const cp2x = snapCoord(p2.x - (p3.x - p1.x) / 6);
    const cp2y = snapCoord(p2.y - (p3.y - p1.y) / 6);
    pb.cubic_bezier_to(snapCoord(p2.x), snapCoord(p2.y), cp1x, cp1y, cp2x, cp2y);
  }
  pb.line_to(snapCoord(points[points.length - 1].x), hSnap);
  pb.close();
  return pb.build();
}

/**
 * Style C (Default) — Spectrum Glow (Pure Native GPUI Quads):
 * Renders densely spaced rounded equalizer pills across the strip using hardware-instanced
 * GPUI `div` quads with integer pixel snapping and a static element tree (zero `paint_path`,
 * zero `PathBuilder` tessellation, zero offscreen Vulkan path passes on Wayland).
 */
function renderSpectrumGlow(bands, t, { phase, recording, width = 620, height = 34 }) {
  const accent = t.accent ?? t.ansi5 ?? "#f29bb2";
  const brightMid = lightenHex(accent, 0.36);
  const hotTip = lightenHex(accent, 0.86, "f4");
  const baseLineColor = withAlpha(accent, "2e");
  const quietBarColor = withAlpha(accent, "b8");
  const activeBarColor = withAlpha(accent, "ec");

  const safeW = Math.max(180, Math.round(width));
  const barCount = Math.max(28, Math.min(56, Math.floor(safeW / 11)));
  const energies = expandSpectrumBars(bands, barCount, phase, { recording });
  const maxBarH = Math.max(16, Math.round(height - 5));

  return div()
    .id("composer-voice-waveform-spectrum")
    .relative()
    .flex_1()
    .h(height)
    .overflow_hidden()
    .child(
      div()
        .absolute()
        .bottom(1)
        .left(6)
        .right(6)
        .h(1)
        .bg(baseLineColor),
    )
    .child(
      h_flex()
        .size_full()
        .px(6)
        .pb(2)
        .items_end()
        .justify_between()
        .children(
          energies.map((energy, idx) => {
            const barH = Math.max(4, Math.round(4 + energy * (maxBarH - 4)));
            const hasGlow = energy > 0.14;
            const glowH = hasGlow ? Math.min(height - 2, barH + 4) : barH;
            const glowColor = energy > 0.42
              ? withAlpha(accent, "34")
              : hasGlow
                ? withAlpha(accent, "1e")
                : withAlpha(accent, "00");
            const bodyColor = energy > 0.52 ? brightMid : energy > 0.2 ? activeBarColor : quietBarColor;
            const tipH = energy > 0.34 ? Math.max(2, Math.min(7, Math.round(barH * 0.28))) : 0;

            return div()
              .id(`voice-spec-bar-${idx}`)
              .relative()
              .w(7)
              .h(maxBarH)
              .flex()
              .items_end()
              .justify_center()
              .child(
                div()
                  .absolute()
                  .bottom(0)
                  .left(0)
                  .w(7)
                  .h(glowH)
                  .rounded(3)
                  .bg(glowColor),
              )
              .child(
                div()
                  .relative()
                  .w(5)
                  .h(barH)
                  .rounded(2)
                  .overflow_hidden()
                  .bg(bodyColor)
                  .child(
                    div()
                      .w_full()
                      .h(tipH)
                      .rounded(2)
                      .bg(tipH > 0 ? hotTip : bodyColor),
                  ),
              );
          }),
        ),
    );
}

/**
 * Style A — Neon Ribbon:
 * Single continuous organic Bezier audio wave painted in 3 glowing layers (outer halo,
 * medium aura, razor-sharp illuminated gradient core) spanning the full measured width.
 */
function renderNeonRibbon(bands, t, { phase, recording, width = 620, height = 34 }) {
  const accent = t.accent ?? t.ansi5 ?? "#f29bb2";
  const bright = lightenHex(accent, 0.58);
  const hotWhite = lightenHex(accent, 0.90);
  const canPaint = typeof globalThis.window?.paint_path === "function";

  if (!canPaint) {
    return renderSpectrumGlow(bands, t, { phase, recording, width, height });
  }

  const pts = buildWaveSamplePoints(bands, {
    width,
    height,
    points: 46,
    phase,
    bandBias: "balanced",
    recording,
  });
  const outerHalo = buildSmoothStrokePath(pts, 12.0);
  const midAura = buildSmoothStrokePath(pts, 5.5);
  const core = buildSmoothStrokePath(pts, 2.2);
  const coreBg = hotWhite;

  return div()
    .id("composer-voice-waveform-ribbon")
    .relative()
    .flex_1()
    .h(height)
    .overflow_hidden()
    .when(Boolean(outerHalo), (el) =>
      el.child(
        globalThis.window
          .paint_path(outerHalo, withAlpha(accent, "2c"))
          .absolute()
          .top(0)
          .left(0)
          .size_full(),
      ),
    )
    .when(Boolean(midAura), (el) =>
      el.child(
        globalThis.window
          .paint_path(midAura, withAlpha(accent, "84"))
          .absolute()
          .top(0)
          .left(0)
          .size_full(),
      ),
    )
    .when(Boolean(core), (el) =>
      el.child(
        globalThis.window
          .paint_path(core, coreBg)
          .absolute()
          .top(0)
          .left(0)
          .size_full(),
      ),
    );
}

/**
 * Style B — Aurora Doble (Siri-style):
 * Two intertwined phase-shifted glowing Bezier waves (primary bass/mids wave + secondary
 * lighter treble wave) plus a soft translucent aurora fill hugging the top edge.
 */
function renderAuroraDoble(bands, t, { phase, recording, width = 620, height = 34 }) {
  const accent = t.accent ?? t.ansi5 ?? "#f29bb2";
  const secondary = lightenHex(accent, 0.56);
  const hotCore = lightenHex(accent, 0.90);
  const canPaint = typeof globalThis.window?.paint_path === "function";

  if (!canPaint) {
    return renderSpectrumGlow(bands, t, { phase, recording, width, height });
  }

  const primaryPts = buildWaveSamplePoints(bands, {
    width,
    height,
    points: 44,
    phase,
    phaseShift: 0,
    bandBias: "bass",
    recording,
  });
  const secondaryPts = buildWaveSamplePoints(bands, {
    width,
    height,
    points: 44,
    phase,
    phaseShift: 1.85,
    bandBias: "treble",
    recording,
  });

  const fillMesh = buildAuroraFillPath(primaryPts, height);
  const fillBg = withAlpha(accent, "24");

  const primaryHalo = buildSmoothStrokePath(primaryPts, 9.5);
  const primaryCore = buildSmoothStrokePath(primaryPts, 2.3);
  const secondaryHalo = buildSmoothStrokePath(secondaryPts, 6.2);
  const secondaryCore = buildSmoothStrokePath(secondaryPts, 1.7);

  return div()
    .id("composer-voice-waveform-aurora")
    .relative()
    .flex_1()
    .h(height)
    .overflow_hidden()
    .when(Boolean(fillMesh), (el) =>
      el.child(
        globalThis.window.paint_path(fillMesh, fillBg).absolute().top(0).left(0).size_full(),
      ),
    )
    .when(Boolean(primaryHalo), (el) =>
      el.child(
        globalThis.window.paint_path(primaryHalo, withAlpha(accent, "3c")).absolute().top(0).left(0).size_full(),
      ),
    )
    .when(Boolean(secondaryHalo), (el) =>
      el.child(
        globalThis.window.paint_path(secondaryHalo, withAlpha(secondary, "36")).absolute().top(0).left(0).size_full(),
      ),
    )
    .when(Boolean(primaryCore), (el) =>
      el.child(
        globalThis.window.paint_path(primaryCore, withAlpha(accent, "f4")).absolute().top(0).left(0).size_full(),
      ),
    )
    .when(Boolean(secondaryCore), (el) =>
      el.child(
        globalThis.window.paint_path(secondaryCore, withAlpha(hotCore, "ec")).absolute().top(0).left(0).size_full(),
      ),
    );
}

/**
 * Renders the live glowing audio waveform along the top edge of the composer input
 * while voice dictation is active. Supports all 3 configurable styles with `spectrum` (C)
 * as the default, using measured logical width (`on_size_change`) for pixel-exact span.
 */
export function renderVoiceWaveformStrip(
  voice,
  t,
  { style = DEFAULT_VOICE_WAVEFORM_STYLE, width = 620, padLeft = 118, onWidthChange = null } = {},
) {
  const active = Boolean(voice && voice.state && voice.state !== "idle" && voice.state !== "error");
  if (!active) return null;

  const resolvedStyle = normalizeVoiceWaveformStyle(style);
  const bands = normalizeAudioBands(voice?.bands, voice?.level ?? 0);
  const phase = typeof voice?.phase === "number" ? voice.phase : 0;
  const recording = voice?.state === "recording";
  const stripWidth = Math.max(180, Math.round(Number.isFinite(width) && width > 0 ? width : 620));
  const stripHeight = 34;

  let visual;
  if (resolvedStyle === "ribbon") {
    visual = renderNeonRibbon(bands, t, { phase, recording, width: stripWidth, height: stripHeight });
  } else if (resolvedStyle === "aurora") {
    visual = renderAuroraDoble(bands, t, { phase, recording, width: stripWidth, height: stripHeight });
  } else {
    visual = renderSpectrumGlow(bands, t, { phase, recording, width: stripWidth, height: stripHeight });
  }

  return h_flex()
    .id("composer-voice-waveform-strip")
    .flex_1()
    .min_w(0)
    .h(stripHeight)
    .pl(padLeft)
    .pr(padLeft > 0 ? 8 : 0)
    .items_end()
    .when(resolvedStyle !== "spectrum" && typeof onWidthChange === "function", (el) =>
      el.on_size_change((size, cx) => {
        if (size && typeof size.width === "number" && size.width > 0) {
          onWidthChange(size.width, cx);
        }
      }),
    )
    .child(visual);
}
