import { div, PathBuilder, Background } from "gpui-kit";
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

/**
 * Appends a smooth rounded pill/capsule subpath (`x, y, w, h`) onto an existing
 * `PathBuilder.fill()` so dozens of glowing equalizer bars render in ONE GPU draw call.
 */
function appendRoundedPill(pb, x, y, w, h) {
  const r = Math.min(w / 2, h / 2);
  const x2 = x + w;
  const y2 = y + h;
  pb.move_to(x + r, y);
  pb.line_to(x2 - r, y);
  pb.curve_to(x2, y + r, x2, y);
  pb.line_to(x2, y2 - r);
  pb.curve_to(x2 - r, y2, x2, y2);
  pb.line_to(x + r, y2);
  pb.curve_to(x, y2 - r, x, y2);
  pb.line_to(x, y + r);
  pb.curve_to(x + r, y, x, y);
  pb.close();
}

function buildSmoothStrokePath(points, strokeWidth) {
  if (!Array.isArray(points) || points.length < 2 || typeof PathBuilder?.stroke !== "function") {
    return null;
  }
  const pb = PathBuilder.stroke(strokeWidth);
  pb.move_to(points[0].x, points[0].y);
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    pb.cubic_bezier_to(p2.x, p2.y, cp1x, cp1y, cp2x, cp2y);
  }
  return pb.build();
}

function buildAuroraFillPath(points, height) {
  if (!Array.isArray(points) || points.length < 2 || typeof PathBuilder?.fill !== "function") {
    return null;
  }
  const pb = PathBuilder.fill();
  pb.move_to(points[0].x, height);
  pb.line_to(points[0].x, points[0].y);
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    pb.cubic_bezier_to(p2.x, p2.y, cp1x, cp1y, cp2x, cp2y);
  }
  pb.line_to(points[points.length - 1].x, height);
  pb.close();
  return pb.build();
}

/**
 * Style C (Default) — Spectrum Glow (Native GPU Batched `paint_path`):
 * Renders ~56 densely spaced vertical rounded equalizer pills across the exact measured
 * strip width in 4 luminous GPU layers: wide outer glow halo, medium neon aura, vertical
 * theme-gradient bar body, and bright white-tinted peak caps — zero div-thrashing.
 */
function renderSpectrumGlow(bands, t, { phase, recording, width = 620, height = 34 }) {
  const accent = t.accent ?? t.ansi5 ?? "#f29bb2";
  const brightMid = lightenHex(accent, 0.42);
  const hotTip = lightenHex(accent, 0.86, "f4");
  const canPaint = typeof globalThis.window?.paint_path === "function" && typeof PathBuilder?.fill === "function";

  const safeW = Math.max(180, Math.round(width));
  const barCount = Math.max(28, Math.min(64, Math.floor(safeW / 11)));
  const energies = expandSpectrumBars(bands, barCount, phase, { recording });

  if (!canPaint) {
    return h_flex()
      .id("composer-voice-waveform-spectrum")
      .flex_1()
      .h(height)
      .items_end()
      .justify_between()
      .gap(4)
      .children(
        energies.map((energy, idx) =>
          div()
            .id(`voice-spec-bar-${idx}`)
            .w(5)
            .h(Math.max(4, Math.round(4 + energy * (height - 6))))
            .rounded(2.5)
            .bg(energy > 0.45 ? brightMid : withAlpha(accent, "e0")),
        ),
      );
  }

  const padX = 6;
  const usableW = Math.max(80, safeW - padX * 2);
  const step = usableW / barCount;
  const barW = Math.max(3.6, Math.min(6.2, step * 0.52));
  const baseY = height - 2;
  const maxBarH = height - 5;

  const haloPb = PathBuilder.fill();
  const auraPb = PathBuilder.fill();
  const bodyPb = PathBuilder.fill();
  const tipPb = PathBuilder.fill();
  let hasHalo = false;
  let hasTip = false;

  for (let i = 0; i < barCount; i += 1) {
    const energy = energies[i];
    const barH = Math.max(4, 4 + energy * (maxBarH - 4));
    const cx = padX + step * (i + 0.5);
    const x = cx - barW / 2;
    const y = baseY - barH;

    // 1. Wide outer bloom behind active bars
    if (energy > 0.12) {
      const haloW = barW + 6.5;
      const haloH = Math.min(height - 1, barH + 7);
      appendRoundedPill(haloPb, cx - haloW / 2, Math.max(0.5, baseY - haloH + 1), haloW, haloH);
      hasHalo = true;

      const auraW = barW + 2.8;
      const auraH = Math.min(height - 1, barH + 3.2);
      appendRoundedPill(auraPb, cx - auraW / 2, Math.max(0.5, baseY - auraH + 0.6), auraW, auraH);
    }

    // 2. Primary pill body
    appendRoundedPill(bodyPb, x, y, barW, barH);

    // 3. Hot glowing crown on energetic peaks
    if (energy > 0.34) {
      const tipH = Math.max(3, Math.min(8, barH * 0.3));
      appendRoundedPill(tipPb, x + 0.35, y + 0.3, Math.max(2, barW - 0.7), tipH);
      hasTip = true;
    }
  }

  const baseLine = typeof PathBuilder?.stroke === "function"
    ? PathBuilder.stroke(1.2).move_to(padX, baseY).line_to(safeW - padX, baseY).build()
    : null;
  const haloPath = hasHalo ? haloPb.build() : null;
  const auraPath = hasHalo ? auraPb.build() : null;
  const bodyPath = bodyPb.build();
  const tipPath = hasTip ? tipPb.build() : null;

  const bodyBg = typeof Background?.linear_gradient === "function"
    ? Background.linear_gradient(0, withAlpha(accent, "d8"), brightMid)
    : withAlpha(accent, "ec");

  return div()
    .id("composer-voice-waveform-spectrum")
    .relative()
    .flex_1()
    .h(height)
    .overflow_hidden()
    .when(Boolean(baseLine), (el) =>
      el.child(globalThis.window.paint_path(baseLine, withAlpha(accent, "36")).absolute().top(0).left(0).size_full()),
    )
    .when(Boolean(haloPath), (el) =>
      el.child(globalThis.window.paint_path(haloPath, withAlpha(accent, "24")).absolute().top(0).left(0).size_full()),
    )
    .when(Boolean(auraPath), (el) =>
      el.child(globalThis.window.paint_path(auraPath, withAlpha(accent, "52")).absolute().top(0).left(0).size_full()),
    )
    .child(globalThis.window.paint_path(bodyPath, bodyBg).absolute().top(0).left(0).size_full())
    .when(Boolean(tipPath), (el) =>
      el.child(globalThis.window.paint_path(tipPath, hotTip).absolute().top(0).left(0).size_full()),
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
  const coreBg = typeof Background?.linear_gradient === "function"
    ? Background.linear_gradient(90, bright, hotWhite)
    : hotWhite;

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
  const fillBg = typeof Background?.linear_gradient === "function"
    ? Background.linear_gradient(180, withAlpha(accent, "3a"), withAlpha(accent, "04"))
    : withAlpha(accent, "22");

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
    .when(typeof onWidthChange === "function", (el) =>
      el.on_size_change((size, cx) => {
        if (size && typeof size.width === "number" && size.width > 0) {
          onWidthChange(size.width, cx);
        }
      }),
    )
    .child(visual);
}
