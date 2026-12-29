import { div, image, svg, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, Popup, Textarea } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { renderAutocompletePopup } from "./autocomplete-view.js";
import { ATTACH_MENU_OPTIONS } from "./attachments-model.js";
import { COMPOSER_QUICK_MENU_ITEMS } from "../../shell/quick-menu-model.js";
import { resolvePermissionModeVisual } from "./permissions-model.js";
import { resolveProviderColor, splitQualifiedModel } from "../providers/model-picker-model.js";
import { DEFAULT_VOICE_WAVEFORM_STYLE } from "../voice/voice-waveform-model.js";
import { renderVoiceWaveformStrip } from "../voice/voice-waveform-view.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";
import { resolveComposerShellLayout, shouldShowComposerAbovePopup } from "./composer-layout-model.js";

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
  if (accentRole === "tools") return t.ansi6 ?? t.ansi5 ?? t.accent ?? t.foreground;
  if (accentRole === "accent") return t.accent ?? t.foreground;
  return t.muted;
}

/**
 * Builds a theme-tinted crackling electric arc PathBuilder between the two extended
 * mascot antenna tips (`x1..x2`, `y`) for live GPUI overlay rendering.
 */
function buildAntennaElectricPath(frameIndex, strokeWidth, { x1 = 24, x2 = 84, baseY = 17, amp = 7.5, offset = 0 } = {}) {
  if (typeof PathBuilder?.stroke !== "function") return null;
  const pb = PathBuilder.stroke(strokeWidth);
  const segments = 7;
  const seed = (Number(frameIndex) || 0) * 1.7 + offset;
  pb.move_to(x1, baseY);
  for (let i = 1; i < segments; i += 1) {
    const t = i / segments;
    const env = Math.sin(t * Math.PI);
    const wave = Math.sin(seed * 2.3 + i * 2.9) * 0.65 + Math.cos(seed * 3.1 - i * 3.7) * 0.35;
    const px = x1 + (x2 - x1) * t;
    const py = baseY - 2.5 * env + wave * amp * env;
    pb.line_to(px, py);
  }
  pb.line_to(x2, baseY);
  return pb.build();
}

function withAlphaHex(color, alphaHex) {
  if (typeof color !== "string") return `#f29bb2${alphaHex}`;
  const clean = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return `${clean}${alphaHex}`;
  if (/^#[0-9a-fA-F]{8}$/.test(clean)) return `${clean.slice(0, 7)}${alphaHex}`;
  return clean;
}

/**
 * Renders the borderless 3D-shaded chibi AI Mascot avatar floating cleanly beside the
 * composer card — zero outer box, zero border beam. While thinking/working, a fluid
 * 12-frame RGBA PNG sequence animates extended antennas + articulated arms alongside
 * a live theme-colored GPUI electric arc crackling between both antenna tips.
 */
export function renderMascotAvatar(
  mascot,
  t,
  doneColor = resolveDoneColor(t),
  warnColor = t.working ?? t.ansi3 ?? "#f59e0b",
  onMascotClick = null,
  szOrFonts = null,
) {
  const sz = typeof szOrFonts === "function" ? szOrFonts : resolveUiFontScaler(szOrFonts);
  const active = Boolean(mascot?.active);
  const roleColor = resolveMascotColor(mascot?.accentRole, t, doneColor, warnColor);
  const iconPath = mascot?.icon ?? "mods/thiscloud-gentle-panel/icons/mascots/mascot-orchestrator-idle.png";
  const badgeCount = typeof mascot?.count === "number" && mascot.count > 1 ? mascot.count : 0;
  const frameIdx = typeof mascot?.frameIndex === "number" ? mascot.frameIndex : 0;
  const bobTop = active && frameIdx % 2 === 1 ? -2 : 0;
  const canPaintPath = typeof globalThis.window?.paint_path === "function";

  const electricHalo = active && canPaintPath
    ? buildAntennaElectricPath(frameIdx, 5.2, { amp: 7.5, offset: 0.4 })
    : null;
  const electricCore = active && canPaintPath
    ? buildAntennaElectricPath(frameIdx, 1.8, { amp: 7.5, offset: 0.4 })
    : null;
  const electricFork = active && canPaintPath
    ? buildAntennaElectricPath(frameIdx, 1.1, { amp: 5.2, offset: 4.1 })
    : null;

  const spriteLayer = div()
    .id("composer-mascot-sprite")
    .relative()
    .w(108)
    .h(108)
    .flex()
    .items_center()
    .justify_center()
    .when(bobTop !== 0, (el) => el.top(bobTop))
    .child(
      mascot?.isImage !== false
        ? image(iconPath).size(108)
        : svg(iconPath).size(44).text_color(active ? roleColor : t.muted),
    )
    .when(Boolean(electricHalo), (el) =>
      el.child(
        globalThis.window
          .paint_path(electricHalo, withAlphaHex(roleColor, "55"))
          .absolute()
          .top(0)
          .left(0)
          .size_full(),
      ),
    )
    .when(Boolean(electricCore), (el) =>
      el.child(
        globalThis.window
          .paint_path(electricCore, withAlphaHex(roleColor, "dd"))
          .absolute()
          .top(0)
          .left(0)
          .size_full(),
      ),
    )
    .when(Boolean(electricFork), (el) =>
      el.child(
        globalThis.window
          .paint_path(electricFork, "#ffffffcc")
          .absolute()
          .top(0)
          .left(0)
          .size_full(),
      ),
    );

  return div()
    .id("composer-mascot-avatar")
    .relative()
    .w(108)
    .h_full()
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .cursor_pointer()
    .hover((s) => s.opacity(0.95))
    .tooltip(mascot?.tooltip ?? "Agente en reposo")
    .on_mouse_down("left", stopMouseDown)
    .on_click((_e, cx) => onMascotClick?.(mascot, cx))
    .child(spriteLayer)
    .when(active && badgeCount > 1, (el) =>
      el.child(
        div()
          .id("composer-mascot-count-badge")
          .absolute()
          .bottom(22)
          .right(2)
          .min_w(18)
          .min_h(18)
          .px(4)
          .rounded_full()
          .bg(roleColor)
          .border(1.5)
          .border_color(t.background ?? "#140b13")
          .flex()
          .items_center()
          .justify_center()
          .text_size(sz(9.5))
          .font_bold()
          .text_color(t.background ?? "#140b13")
          .child(String(badgeCount)),
      ),
    )
    .when(active && Boolean(mascot?.roleTitle), (el) =>
      el.child(
        div()
          .absolute()
          .bottom(2)
          .left(4)
          .right(4)
          .px(6)
          .py(1.5)
          .rounded(8)
          .bg(withAlphaHex(t.background ?? "#140b13", "d8"))
          .border(1)
          .border_color(withAlphaHex(roleColor, "55"))
          .flex()
          .items_center()
          .justify_center()
          .child(
            div()
              .truncate()
              .text_size(sz(9.5))
              .font_semibold()
              .text_color(roleColor)
              .child(mascot.roleTitle),
          ),
      ),
    );
}

/**
 * Renders the floating numbered attachment preview tray directly above the composer input
 * using a compact macOS/Notion gallery-card style: clean preview on top (only a subtle `×`
 * in the top-right corner) and an integrated 1-line ID footer (`#1` pill + `Imagen 1` /
 * `Doc 1` / `Video 1`) below so nothing obscures the image and the tray hugs its content.
 */
function renderAttachmentPreviewStrip(
  attachments,
  t,
  warnColor,
  { fonts = null, onRemoveAttachment, onTranscribeAttachment },
) {
  const items = Array.isArray(attachments) ? attachments : [];
  if (!items.length) return div();
  const sz = resolveUiFontScaler(fonts);

  return h_flex()
    .id("thiscloud-composer-attachments-strip")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .flex_wrap()
    .max_w(736)
    .px(8)
    .py(8)
    .gap(8)
    .items_center()
    .rounded(14)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_md()
    .children(
      items.map((item) => {
        const idx = typeof item.index === "number" && item.index > 0 ? item.index : 1;
        const removeBtn = div()
          .id(`composer-att-remove-${item.uid}`)
          .min_w(18)
          .min_h(18)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(9)
          .bg("#1a101acc")
          .text_size(sz(11.5))
          .font_semibold()
          .text_color(t.foreground)
          .cursor_pointer()
          .hover((s) => s.bg(t.blocked ?? "#e06c75").text_color(t.background))
          .tooltip(`Quitar ${item.label}`)
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            onRemoveAttachment?.(item.uid, cx);
          })
          .child("×");

        const isImage = item.kind === "image" && Boolean(item.previewRelPath);
        const isAudio = item.kind === "audio";
        const isVideo = item.kind === "video";
        const audioColor = t.done ?? "#4ade80";
        const pillBg = isVideo ? warnColor : isAudio ? audioColor : (t.accent ?? t.selected);
        const iconPath = isVideo
          ? "mods/thiscloud-gentle-panel/icons/video.svg"
          : isAudio
            ? "mods/thiscloud-gentle-panel/icons/audio.svg"
            : "mods/thiscloud-gentle-panel/icons/file-doc.svg";

        const previewTop = isImage
          ? div()
              .relative()
              .w_full()
              .h(70)
              .overflow_hidden()
              .bg(t.background)
              .child(image(item.previewRelPath).size_full())
              .child(div().absolute().top(4).right(4).child(removeBtn))
          : v_flex()
              .relative()
              .w_full()
              .min_h(70)
              .px(8)
              .pt(10)
              .pb(6)
              .gap(4)
              .items_center()
              .justify_center()
              .bg(t.background)
              .child(svg(iconPath).size(23).flex_none().text_color(pillBg))
              .child(
                div()
                  .w_full()
                  .truncate()
                  .text_size(sz(10.5))
                  .font_medium()
                  .text_color(t.foreground)
                  .child(item.name),
              )
              .when(isAudio || isVideo, (el) =>
                el.child(
                  div()
                    .id(`composer-att-transcribe-${item.uid}`)
                    .px(7)
                    .py(1.5)
                    .rounded(6)
                    .bg(t.raised ?? t.hover)
                    .border(1)
                    .border_color(pillBg)
                    .text_size(sz(9))
                    .font_semibold()
                    .text_color(pillBg)
                    .cursor_pointer()
                    .hover((s) => s.bg(pillBg).text_color(t.background))
                    .tooltip(`Transcribir ${item.label} en GPU en segundo plano (sin bloquear el chat)`)
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => onTranscribeAttachment?.(item, cx))
                    .child("Transcribir"),
                ),
              )
              .child(div().absolute().top(4).right(4).child(removeBtn));

        const footer = h_flex()
          .w_full()
          .min_h(24)
          .px(6)
          .py(2)
          .gap(5)
          .items_center()
          .bg(t.raised ?? t.chrome ?? t.background)
          .border_t_1()
          .border_color(t.border)
          .child(
            div()
              .flex_none()
              .px(4.5)
              .py(0.5)
              .rounded(4)
              .bg(pillBg)
              .text_size(sz(9.5))
              .font_semibold()
              .text_color(t.background)
              .child(`#${idx}`),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(sz(10))
              .font_medium()
              .text_color(t.foreground)
              .child(item.label),
          );

        return v_flex()
          .id(`composer-att-${item.uid}`)
          .w(isImage ? 112 : 136)
          .flex_none()
          .rounded(11)
          .overflow_hidden()
          .border(1)
          .border_color(t.border)
          .bg(t.chrome ?? t.background)
          .tooltip(`${item.label} · ${item.name} (${item.fromClipboard ? "portapapeles" : item.sourcePath})`)
          .child(previewTop)
          .child(footer);
      }),
    );
}

/**
 * Renders the upward-anchored quick actions dropdown menu in the composer toolbar
 * (Nueva sesión, Recargar, Configuración, Salir).
 */
export function renderQuickMenuPopup(t, doneColor, warnColor, dangerColor, { fonts = null, onPickAction } = {}) {
  const sz = resolveUiFontScaler(fonts);
  const colorByTone = {
    accent: t.accent ?? t.selected,
    done: doneColor,
    warn: warnColor,
    danger: dangerColor,
    muted: t.foreground,
  };

  return v_flex()
    .id("thiscloud-composer-quick-menu")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .w_full()
    .p(6)
    .gap(2)
    .rounded(12)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_md()
    .child(
      div()
        .px(8)
        .py(3)
        .text_size(sz(10))
        .font_semibold()
        .text_color(t.dim)
        .child("ACCIONES RÁPIDAS"),
    )
    .children(
      COMPOSER_QUICK_MENU_ITEMS.map((item) => {
        const iconColor = colorByTone[item.tone] ?? t.foreground;
        const isDanger = item.tone === "danger";
        return h_flex()
          .id(`composer-quick-opt-${item.id}`)
          .w_full()
          .px(8)
          .py(6)
          .gap(9)
          .items_center()
          .rounded(8)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => onPickAction?.(item.id, cx))
          .child(
            div()
              .size(26)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(7)
              .bg(t.raised ?? t.background)
              .text_color(iconColor)
              .child(svg(item.icon).size(15)),
          )
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(1)
              .child(
                div()
                  .text_size(sz(12))
                  .font_medium()
                  .text_color(isDanger ? dangerColor : t.foreground)
                  .child(item.label),
              )
              .child(
                div()
                  .truncate()
                  .text_size(sz(9.5))
                  .text_color(t.dim)
                  .child(item.subtitle),
              ),
          );
      }),
    );
}

/**
 * Renders the floating dropdown menu anchored directly above the paperclip button
 * with dedicated icon options for Image, Audio, and Video.
 */
export function renderAttachMenuPopup(t, doneColor, warnColor, { fonts = null, onPickKind } = {}) {
  const sz = resolveUiFontScaler(fonts);
  const colorByKind = {
    image: t.accent ?? t.selected,
    audio: doneColor,
    video: warnColor,
  };

  return v_flex()
    .id("thiscloud-composer-attach-menu")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .w_full()
    .p(6)
    .gap(2)
    .rounded(12)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_md()
    .child(
      div()
        .px(8)
        .py(3)
        .text_size(sz(10))
        .font_semibold()
        .text_color(t.dim)
        .child("Adjuntar archivo"),
    )
    .children(
      ATTACH_MENU_OPTIONS.map((opt) => {
        const iconColor = colorByKind[opt.kind] ?? (t.accent ?? t.foreground);
        return h_flex()
          .id(`composer-attach-opt-${opt.kind}`)
          .w_full()
          .px(8)
          .py(6)
          .gap(9)
          .items_center()
          .rounded(8)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => onPickKind?.(opt.kind, cx))
          .child(
            div()
              .size(26)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(7)
              .bg(t.raised ?? t.background)
              .text_color(iconColor)
              .child(svg(opt.icon).size(16)),
          )
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(1)
              .child(
                div()
                  .text_size(sz(12))
                  .font_medium()
                  .text_color(t.foreground)
                  .child(opt.label),
              )
              .child(
                div()
                  .truncate()
                  .text_size(sz(9.5))
                  .text_color(t.dim)
                  .child(opt.subtitle),
              ),
          );
      }),
    );
}

/**
 * Renders live background transcription jobs (audio/video) with real-time progress bar
 * and remaining ETA directly above the composer so conversation keeps flowing unblocked.
 */
function renderTranscriptionProgressStrip(
  transcriptionBanner,
  t,
  doneColor,
  warnColor,
  dangerColor,
  { fonts = null, onDismissTranscribe, onCopyTranscribeOutput },
) {
  const jobs = Array.isArray(transcriptionBanner?.jobs) ? transcriptionBanner.jobs : [];
  if (!jobs.length) return div();
  const sz = resolveUiFontScaler(fonts);

  return v_flex()
    .id("thiscloud-composer-transcribe-strip")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .w_full()
    .max_w(736)
    .gap(6)
    .children(
      jobs.map((job) => {
        const accent = job.isError
          ? dangerColor
          : job.isDone
            ? doneColor
            : job.mediaKind === "video"
              ? warnColor
              : (t.accent ?? t.selected);
        const iconPath =
          job.mediaKind === "video"
            ? "mods/thiscloud-gentle-panel/icons/video.svg"
            : "mods/thiscloud-gentle-panel/icons/audio.svg";
        const barWidthPx = Math.max(8, Math.round((Math.min(100, Math.max(0, job.percent)) / 100) * 140));

        return h_flex()
          .id(`composer-transcribe-job-${job.jobId}`)
          .w_full()
          .px(10)
          .py(7)
          .gap(9)
          .items_center()
          .rounded(12)
          .border(1)
          .border_color(job.isActive ? accent : t.border)
          .bg(t.popover ?? t.chrome ?? t.background)
          .shadow_md()
          .child(
            div()
              .size(24)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(7)
              .bg(t.raised ?? t.background)
              .text_color(accent)
              .child(svg(iconPath).size(15)),
          )
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(2)
              .child(
                h_flex()
                  .gap(6)
                  .items_center()
                  .child(
                    div()
                      .truncate()
                      .text_size(sz(11.5))
                      .font_semibold()
                      .text_color(t.foreground)
                      .child(job.isDone ? `✓ ${job.label} transcrito` : `Transcribiendo ${job.label}`),
                  )
                  .when(Boolean(job.deviceBadge), (el) =>
                    el.child(
                      div()
                        .flex_none()
                        .px(4.5)
                        .py(0.5)
                        .rounded(4)
                        .bg(t.raised ?? t.hover)
                        .text_size(sz(9))
                        .font_semibold()
                        .text_color(accent)
                        .child(job.deviceBadge),
                    ),
                  )
                  .when(Boolean(job.timeRangeText), (el) =>
                    el.child(
                      div()
                        .flex_none()
                        .text_size(sz(10))
                        .text_color(t.dim)
                        .child(job.timeRangeText),
                    ),
                  ),
              )
              .child(
                div()
                  .truncate()
                  .text_size(sz(10))
                  .text_color(job.isError ? dangerColor : t.muted)
                  .child(
                    job.isError
                      ? (job.error || "Error al transcribir")
                      : job.isDone
                        ? `${job.fileName} · listo para el orquestador`
                        : `${job.fileName} · ${job.etaText}`,
                  ),
              ),
          )
          .when(job.isActive, (row) =>
            row.child(
              h_flex()
                .flex_none()
                .gap(7)
                .items_center()
                .child(
                  div()
                    .w(140)
                    .h(6)
                    .rounded(3)
                    .overflow_hidden()
                    .bg(t.raised ?? t.hover)
                    .child(div().w(barWidthPx).h(6).rounded(3).bg(accent)),
                )
                .child(
                  div()
                    .min_w(32)
                    .text_right()
                    .text_size(sz(10.5))
                    .font_semibold()
                    .text_color(accent)
                    .child(job.percentText),
                ),
            ),
          )
          .when(job.isDone && Boolean(job.outputPath), (row) =>
            row.child(
              div()
                .id(`composer-transcribe-copy-${job.jobId}`)
                .flex_none()
                .px(7)
                .py(3)
                .rounded(7)
                .bg(t.raised ?? t.hover)
                .text_size(sz(10))
                .font_medium()
                .text_color(doneColor)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover))
                .tooltip(`Copiar ruta de transcripción (${job.outputPath})`)
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onCopyTranscribeOutput?.(job.outputPath, cx))
                .child("Copiar .md"),
            ),
          )
          .when(!job.isActive, (row) =>
            row.child(
              div()
                .id(`composer-transcribe-dismiss-${job.jobId}`)
                .min_w(20)
                .min_h(20)
                .flex_none()
                .flex()
                .items_center()
                .justify_center()
                .rounded(6)
                .text_size(sz(12))
                .text_color(t.muted)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .tooltip("Ocultar aviso")
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onDismissTranscribe?.(job.jobId, cx))
                .child("×"),
            ),
          );
      }),
    );
}

/**
 * Renders the pixel-faithful `PERMISOS` popover matching `gentle-shell-gpui`
 * (`crates/app/src/features/session/view/permissions.rs`):
 * width 340px, 6px padding, uppercase `PERMISOS` header, 4 mode rows with 28×28
 * soft-tinted rounded icon tiles, active surface highlight + accent checkmark,
 * and persistence footer.
 */
export function renderPermissionsPopover(permissionsModel, t, { fonts = null, onPickMode } = {}) {
  const sz = resolveUiFontScaler(fonts);
  const pm = permissionsModel ?? {};
  const modes = Array.isArray(pm.modes) ? pm.modes : [];
  const activeRowId = pm.activeRowId ?? pm.currentId ?? "normal";

  return v_flex()
    .id("thiscloud-composer-permissions-menu")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .w_full()
    .p(6)
    .gap(2)
    .rounded(14)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_md()
    .child(
      div()
        .px(10)
        .pt(6)
        .pb(4)
        .text_size(sz(11))
        .font_semibold()
        .text_color(t.dim)
        .child("PERMISOS"),
    )
    .children(
      modes.map((mode) => {
        const vis = resolvePermissionModeVisual(mode.id, t);
        const isCurrent = activeRowId === mode.id;
        return h_flex()
          .id(`composer-perm-opt-${mode.id}`)
          .w_full()
          .px(10)
          .py(9)
          .gap(12)
          .items_center()
          .rounded(10)
          .cursor_pointer()
          .when(isCurrent, (el) => el.bg(t.hover))
          .hover((s) => s.bg(t.hover))
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => onPickMode?.(mode.id, cx))
          .child(
            div()
              .size(30)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(8)
              .bg(vis.tileBg)
              .text_color(vis.color)
              .child(svg(vis.icon).size(17)),
          )
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(2)
              .child(
                div()
                  .text_size(sz(13))
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(mode.label),
              )
              .child(
                div()
                  .text_size(sz(12))
                  .text_color(t.muted)
                  .child(mode.description),
              ),
          )
          .when(isCurrent, (el) =>
            el.child(
              div()
                .flex_none()
                .text_color(t.accent ?? t.foreground)
                .child(svg("mods/thiscloud-gentle-panel/icons/check.svg").size(16)),
            ),
          );
      }),
    )
    .child(
      div()
        .mt(4)
        .px(10)
        .pt(8)
        .pb(4)
        .border_t_1()
        .border_color(t.border)
        .text_size(sz(11))
        .text_color(t.dim)
        .child(pm.footerText || "Se aplica ahora a esta conversación y a las nuevas."),
    );
}

/**
 * Renders the centered, proportional Herdr Chat Composer bar with full-height 3D mascot avatar,
 * PI Voice To Text mic control (`F8`), `Ctrl+Enter`/`Enter` submission, and `/`, `@`, `!` indicators.
 */
export function renderComposerBar(
  model,
  t,
  {
    fonts = null,
    mascot,
    mascotElement = null,
    voice,
    voiceWaveformStyle = DEFAULT_VOICE_WAVEFORM_STYLE,
    voiceWaveformWidth = 620,
    onVoiceWaveformWidthChange,
    autocomplete,
    autocompleteScroll = null,
    attachments = [],
    attachMenuOpen = false,
    permissionsModel = null,
    permissionsMenuOpen = false,
    reviewModeModel = null,
    effortModel = null,
    transcriptionBanner = null,
    textareaState,
    hasText,
    focused,
    sending,
    deliveryNotice = null,
    onSubmit,
    onQueueFollowUp,
    onStop,
    onOpenContextPopover,
    onOpenUsagePopover,
    onOpenPlanLimits,
    onOpenEffort,
    onOpenModelPicker,
    onOpenQuickMenu,
    onOpenChanges,
    onPlusClick,
    onAttachClick,
    onAttachPickKind,
    onCloseAttachMenu,
    onPermissionsClick,
    onPickPermissionMode,
    onClosePermissionsMenu,
    onReviewModeClick,
    onRemoveAttachment,
    onTranscribeAttachment,
    onDismissTranscribe,
    onCopyTranscribeOutput,
    onDropPaths,
    onAutocompletePick,
    onMascotClick,
    onVoiceToggle,
    onVoiceCancel,
    onAutocompleteKey,
    isBrowsingHistory = false,
    onHistoryKey,
    onVerticalKey,
    onTabKey,
    onEscapeKey,
    onPasteAction,
    onSyncCursorRange,
    composerLayout = null,
    overlayPopupOpen = false,
  },
) {
  const sz = resolveUiFontScaler(fonts);
  const doneColor = resolveDoneColor(t);
  const warnColor = t.working ?? t.ansi3 ?? "#f59e0b";
  const dangerColor = t.blocked ?? t.ansi1 ?? "#f87171";
  const ringColor = model.context.tone === "danger"
    ? dangerColor
    : model.context.tone === "warning"
      ? warnColor
      : doneColor;
  const mascotColor = resolveMascotColor(mascot?.accentRole, t, doneColor, warnColor);

  const liveText = textareaState?.value?.() ?? "";
  const liveHasText = hasText || liveText.trim().length > 0;
  const attachmentList = Array.isArray(attachments) ? attachments : [];
  const hasAttachments = attachmentList.length > 0;
  const canSend = (liveHasText || hasAttachments) && !sending;
  const compactWorkingActions = Boolean(model.isWorking && canSend);
  const isShellMode = liveText.startsWith("!");
  const voiceActive = Boolean(voice && voice.state && voice.state !== "idle" && voice.state !== "error");
  const acOpen = Boolean(autocomplete?.open && Array.isArray(autocomplete.items) && autocomplete.items.length > 0);
  const escActive = acOpen || Boolean(permissionsMenuOpen) || Boolean(attachMenuOpen) || voiceActive;
  const composerKeyContext = [
    "ThiscloudComposerInput",
    acOpen ? "ThiscloudComposerAcOpen" : "",
    escActive ? "ThiscloudComposerEscActive" : "",
  ].filter(Boolean).join(" ");
  const hasTranscriptionBanner = Boolean(transcriptionBanner?.hasVisible);
  const hasAboveContent = shouldShowComposerAbovePopup({
    acOpen,
    hasAttachments,
    hasTranscriptionBanner,
    overlayPopupOpen,
  });

  const card = v_flex()
    .id("thiscloud-composer-card")
    .flex_1()
    .min_w(0)
    .h_full()
    .overflow_hidden()
    .rounded(18)
    .border(1)
    .border_color(
      voiceActive
        ? dangerColor
        : isShellMode
          ? warnColor
          : focused
            ? (t.accent ?? t.border)
            : t.border,
    )
    .bg(t.chrome ?? t.background)
    .px(14)
    .pt(10)
    .pb(8)
    .gap(6)
    .on_drop((e, cx) => {
      if (Array.isArray(e?.paths) && e.paths.length > 0) {
        onDropPaths?.(e.paths, cx);
      }
    })
    .child(
      div()
        .id("thiscloud-composer-input-wrap")
        .flex_1()
        .w_full()
        .min_w(0)
        .min_h(0)
        .overflow_hidden()
        .key_context(composerKeyContext)
        .on_action("thiscloud_composer_up", (_e, cx) => onVerticalKey?.("up", cx))
        .on_action("thiscloud_composer_down", (_e, cx) => onVerticalKey?.("down", cx))
        .on_action("thiscloud_composer_tab", (_e, cx) => onTabKey?.(cx))
        .on_action("thiscloud_composer_escape", (_e, cx) => onEscapeKey?.(cx))
        .on_action("thiscloud_composer_followup", (_e, cx) => onQueueFollowUp?.(cx))
        .on_action("thiscloud_composer_paste", (_e, cx) => onPasteAction?.(cx))
        .on_mouse_down("left", stopMouseDown)
        .on_mouse_up("left", (_e, cx) => onSyncCursorRange?.(cx, { userNavigated: true }))
        .on_key_up((e, cx) => {
          const key = typeof e?.key === "string" ? e.key.toLowerCase() : "";
          const userNavigated = key !== "up"
            && key !== "down"
            && key !== "arrowup"
            && key !== "arrowdown"
            && key !== "tab";
          onSyncCursorRange?.(cx, { userNavigated });
        })
        .on_key_down((e, cx) => {
          const mod = e?.modifiers ?? {};
          const key = typeof e?.key === "string" ? e.key.toLowerCase() : "";

          if (key === "escape" && permissionsMenuOpen) {
            onClosePermissionsMenu?.(cx);
            return;
          }
          if (key === "escape" && attachMenuOpen) {
            onCloseAttachMenu?.(cx);
            return;
          }
          if (key === "f8") {
            cx.stop_propagation();
            onVoiceToggle?.(cx);
            return;
          }

          if (voiceActive) {
            if (key === "escape") {
              cx.stop_propagation();
              onVoiceCancel?.(cx);
              return;
            }
            if (key === "enter" && !mod.shift) {
              cx.stop_propagation();
              onVoiceToggle?.(cx);
              return;
            }
          }

          const acMode = autocomplete?.trigger?.mode ?? null;
          if (acOpen) {
            const acOwnsArrows = acMode === "file" || !isBrowsingHistory;
            if ((key === "down" || key === "up") && acOwnsArrows) {
              cx.stop_propagation();
              onAutocompleteKey?.(key, cx);
              return;
            }
            if (key === "tab" || key === "escape") {
              cx.stop_propagation();
              onAutocompleteKey?.(key, cx);
              return;
            }
            if (key === "enter" && !mod.shift && !mod.control) {
              cx.stop_propagation();
              onAutocompleteKey?.("enter", cx);
              return;
            }
          }

          if ((key === "up" || key === "down") && !mod.shift && !mod.control && !mod.alt && !mod.platform) {
            if (onHistoryKey?.(key, mod, cx)) {
              cx.stop_propagation();
              return;
            }
          }

          if (key === "enter") {
            if (mod.shift) return;
            if (mod.alt && !mod.control && !mod.platform) {
              cx.stop_propagation();
              onQueueFollowUp?.(cx);
              return;
            }
            if (mod.control || (!mod.alt && !mod.platform)) {
              cx.stop_propagation();
              onSubmit?.(cx);
            }
          }
        })
        .child(
          Textarea.new(textareaState)
            .w_full()
            .h_full()
            .min_w(0)
            .min_h(0)
            .overflow_hidden()
            .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
            .text_size(sz(13.2))
            .text_color(t.foreground),
        ),
    )
    .child(
      h_flex()
        .w_full()
        .min_w(0)
        .flex_none()
        .items_center()
        .gap(compactWorkingActions ? 4 : 7)
        .bg(t.chrome ?? t.background)
        // Left toolbar group: Commands, Paperclip, Voice (preserved) + Model, Effort, Plan Limits (Gentle GPUI layout)
        .child(
          div()
            .id("composer-plus-btn")
            .size(compactWorkingActions ? 28 : 32)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(8)
            .cursor_pointer()
            .text_color(acOpen ? (t.accent ?? t.foreground) : t.muted)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip("Comandos y skills (/ comandos · @ archivos · ! consola)")
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onPlusClick?.(cx))
            .child(svg("mods/thiscloud-gentle-panel/icons/commands.svg").size(compactWorkingActions ? 17 : 19)),
        )
        // Paperclip attachment button (opens native Herdr `popup` overlay right above the clip)
        .child(
          div()
            .id("composer-attach-btn")
            .relative()
            .size(compactWorkingActions ? 28 : 32)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(8)
            .cursor_pointer()
            .text_color(hasAttachments ? (t.accent ?? t.foreground) : t.muted)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip("Adjuntar imagen, audio o video (también podés pegar imágenes con Ctrl+V o arrastrar archivos)")
            .on_mouse_down("left", (e, cx) => {
              cx.stop_propagation();
              onAttachClick?.(e, cx);
            })
            .child(svg("mods/thiscloud-gentle-panel/icons/paperclip.svg").size(compactWorkingActions ? 17 : 19))
            .when(hasAttachments, (el) =>
              el.child(
                div()
                  .absolute()
                  .top(2)
                  .right(2)
                  .px(3.5)
                  .rounded(6)
                  .bg(t.accent ?? t.selected)
                  .text_size(sz(8.5, 7.5))
                  .font_semibold()
                  .text_color(t.background)
                  .child(String(attachmentList.length)),
              ),
            ),
        )
        // PI Voice To Text microphone button (F8)
        .child(
          div()
            .id("composer-voice-btn")
            .size(compactWorkingActions ? 28 : 32)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(8)
            .cursor_pointer()
            .when(voiceActive, (el) => el.bg(dangerColor))
            .text_color(voiceActive ? t.background : t.muted)
            .hover((s) => s.bg(voiceActive ? dangerColor : t.hover).text_color(voiceActive ? t.background : t.foreground))
            .tooltip(voiceActive ? "Detener dictado (F8 / Enter · Esc cancelar)" : "Dictado por voz — PI Voice To Text (F8)")
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onVoiceToggle?.(cx))
            .child(svg("mods/thiscloud-gentle-panel/icons/mic.svg").size(compactWorkingActions ? 17 : 19)),
        )
        // Model indicator (dot + model name + chevron, clickable to open Model Picker & Profiles)
        .child((() => {
          const { provider } = splitQualifiedModel(model.sessionInfo?.model ?? "");
          const dotColor = resolveProviderColor(provider, t);
          return h_flex()
            .id("composer-model-pill")
            .flex_initial()
            .min_w(0)
            .overflow_hidden()
            .px(7)
            .py(3.5)
            .gap(6)
            .items_center()
            .rounded(8)
            .cursor_pointer()
            .hover((s) => s.bg(t.raised ?? t.hover))
            .tooltip(`${model.sessionInfo.model} · Clic para elegir modelo o gestionar perfiles`)
            .on_mouse_down("left", (e, cx) => {
              cx.stop_propagation();
              onOpenModelPicker?.(e, cx);
            })
            .child(div().size(8).rounded(4).flex_none().bg(dotColor))
            .child(div().min_w(0).truncate().text_size(sz(12.5)).font_medium().text_color(t.accent ?? t.foreground).child(model.modelLabel))
            .child(div().flex_none().text_size(sz(11)).text_color(t.muted).child("▾"));
        })())
        // Reasoning effort selector trigger (opens "ESFUERZO" slider popover)
        .child((() => {
          const effIcon = effortModel?.icon ?? "mods/thiscloud-gentle-panel/icons/bulb.svg";
          const effName = effortModel?.name ?? model.effortLabel;
          const effTip = effortModel?.tooltip ?? `Esfuerzo de razonamiento: ${effName}`;
          return h_flex()
            .id("composer-effort-pill")
            .flex_none()
            .px(compactWorkingActions ? 4 : 7)
            .py(3.5)
            .gap(compactWorkingActions ? 3 : 5)
            .items_center()
            .rounded(8)
            .cursor_pointer()
            .hover((s) => s.bg(t.raised ?? t.hover).text_color(t.foreground))
            .tooltip(`${effTip} · Clic para ajustar`)
            .text_color(t.muted)
            .on_mouse_down("left", (e, cx) => {
              cx.stop_propagation();
              onOpenEffort?.(e, cx);
            })
            .child(svg(effIcon).size(17).flex_none())
            .child(div().text_size(sz(12.5)).text_color(t.muted).child(effName));
        })())
        // Plan usage limits gauge percentage (clickable — opens "Límites de uso del plan" popover)
        .when(Boolean(model.planLimits?.hasWindows), (el) => {
          const planTone = model.planLimits.tone === "danger"
            ? dangerColor
            : model.planLimits.tone === "warning"
              ? warnColor
              : t.muted;
          return el.child(
            h_flex()
              .id("composer-plan-limits-pill")
              .px(8)
              .py(3.5)
              .gap(6)
              .items_center()
              .rounded(8)
              .cursor_pointer()
              .hover((s) => s.bg(t.raised ?? t.hover))
              .tooltip(`${model.planLimits.tooltip} · Clic para ver límites del plan`)
              .text_color(planTone)
              .on_mouse_down("left", (e, cx) => {
                cx.stop_propagation();
                onOpenPlanLimits?.(e, cx);
              })
              .child(svg("mods/thiscloud-gentle-panel/icons/gauge.svg").size(17))
              .child(div().text_size(sz(12.5)).font_medium().text_color(planTone).child(model.planLimits.triggerLabel || model.planLimits.percentLabel)),
          );
        })
        // Compact status pill ONLY while starting/stopping (never duplicates live text streaming in the input)
        .when(voiceActive && (voice?.state === "starting" || Boolean(voice?.stopping)), (el) =>
          el.child(
            h_flex()
              .id("composer-voice-pill")
              .px(8)
              .py(3)
              .gap(6)
              .min_w(0)
              .max_w(220)
              .items_center()
              .rounded(8)
              .bg(t.raised ?? t.hover)
              .child(div().size(7).rounded(3.5).flex_none().bg(dangerColor))
              .child(
                div()
                  .min_w(0)
                  .truncate()
                  .text_size(sz(11.5))
                  .font_medium()
                  .text_color(t.foreground)
                  .child(voice?.stopping ? "Finalizando…" : (voice?.preview || "Preparando micrófono…")),
              ),
          ),
        )
        // Visible voice error pill so failures/timeouts are never swallowed silently
        .when(!voiceActive && Boolean(voice?.error), (el) =>
          el.child(
            h_flex()
              .id("composer-voice-error-pill")
              .px(8)
              .py(3)
              .gap(5)
              .min_w(0)
              .max_w(220)
              .items_center()
              .rounded(8)
              .bg(t.raised ?? t.hover)
              .border(1)
              .border_color(dangerColor)
              .tooltip(String(voice.error))
              .child(div().size(6).rounded(3).flex_none().bg(dangerColor))
              .child(
                div()
                  .min_w(0)
                  .truncate()
                  .text_size(sz(11))
                  .font_medium()
                  .text_color(dangerColor)
                  .child(String(voice.error)),
              ),
          ),
        )
        // Shell `!` mode badge
        .when(!voiceActive && isShellMode, (el) =>
          el.child(
            h_flex()
              .id("composer-shell-badge")
              .px(7)
              .py(2.5)
              .gap(4)
              .items_center()
              .rounded(7)
              .bg(t.raised ?? t.hover)
              .child(div().text_size(sz(11)).font_semibold().text_color(warnColor).child("! Consola")),
          ),
        )
        // Live working / subagent status pill (shown only while working, not dictating, and when +Cola/Send/Stop trio is not active — mascot badge already displays active role)
        .when(!voiceActive && !isShellMode && !compactWorkingActions && Boolean(mascot?.active), (el) =>
          el.child(
            h_flex()
              .id("composer-working-pill")
              .px(7)
              .py(2.5)
              .gap(5)
              .min_w(0)
              .max_w(180)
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
                  .text_size(sz(11.5))
                  .font_medium()
                  .text_color(mascotColor)
                  .child(mascot.label),
              ),
          ),
        )
        .child(div().flex_1().min_w(0))
        // Upward quick-actions dropdown trigger (compact chip so narrow panes never clip Cost/Send)
        .child(
          h_flex()
            .id("composer-quick-menu-btn")
            .px(7)
            .py(4)
            .gap(3)
            .flex_none()
            .items_center()
            .rounded(8)
            .border(1)
            .border_color(t.border)
            .bg(t.raised ?? t.hover)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).border_color(t.accent ?? t.border))
            .tooltip("Acciones rápidas: Nueva sesión, Recargar, Configuración, Salir")
            .on_mouse_down("left", (e, cx) => {
              cx.stop_propagation();
              onOpenQuickMenu?.(e, cx);
            })
            .child(svg("mods/thiscloud-gentle-panel/icons/zap.svg").size(13).text_color(t.accent ?? t.foreground))
            .child(div().text_size(sz(9.5)).text_color(t.muted).child("▴")),
        )
        // Right toolbar group: Context ring gauge + rounded Cost pill + circular Send/Stop button
        .child(
          div()
            .id("composer-context-trigger")
            .size(28)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(8)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .tooltip(`Contexto: ${model.context.percentLabel} (${model.context.usedLabel} / ${model.context.windowLabel}) · Clic para ver detalles`)
            .on_mouse_down("left", (e, cx) => {
              cx.stop_propagation();
              onOpenContextPopover?.(e, cx);
            })
            .child(renderContextRingGauge(model.context.percent, ringColor, t.border)),
        )
        .child(
          h_flex()
            .id("composer-cost-pill")
            .px(compactWorkingActions ? 7 : 11)
            .py(4)
            .flex_none()
            .items_center()
            .rounded(9)
            .bg(t.raised ?? t.hover)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .tooltip(`Costo de la sesión: ${model.totals.costUsd} · Clic para ver uso`)
            .on_mouse_down("left", (e, cx) => {
              cx.stop_propagation();
              (onOpenUsagePopover ?? onOpenContextPopover)?.(e, cx);
            })
            .child(div().text_size(sz(12.5)).font_medium().text_color(t.foreground).child(model.costShort)),
        )
        // #5 Follow-up queue + Send + Stop controls:
        // Never hide Send/Follow-up behind Stop when the user has composed text while working!
        .when(compactWorkingActions, (el) =>
          el.child(
            h_flex()
              .flex_none()
              .items_center()
              .gap(4)
              .child(
                h_flex()
                  .id("composer-followup-btn")
                  .h(28)
                  .px(7)
                  .gap(3)
                  .flex_none()
                  .items_center()
                  .justify_center()
                  .rounded(14)
                  .border(1)
                  .border_color(t.border)
                  .bg(t.raised ?? t.hover)
                  .text_color(t.foreground)
                  .cursor_pointer()
                  .hover((s) => s.bg(t.hover).border_color(t.accent ?? t.border))
                  .tooltip("Encolar para cuando se libere el orquestador (Alt+Enter · follow-up)")
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => onQueueFollowUp?.(cx))
                  .child(div().text_size(sz(10.5)).font_semibold().child("+ Cola")),
              )
              .child(
                div()
                  .id("composer-send-btn")
                  .size(28)
                  .flex_none()
                  .flex()
                  .items_center()
                  .justify_center()
                  .rounded(14)
                  .bg(t.accent ?? t.selected)
                  .text_color(t.background)
                  .cursor_pointer()
                  .hover((s) => s.opacity(0.9))
                  .tooltip("Enviar ahora al orquestador (Enter · steer)")
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => onSubmit?.(cx))
                  .child(svg("mods/thiscloud-gentle-panel/icons/arrow-up.svg").size(16)),
              )
              .child(
                div()
                  .id("composer-stop-btn")
                  .size(28)
                  .flex_none()
                  .flex()
                  .items_center()
                  .justify_center()
                  .rounded(14)
                  .bg(dangerColor)
                  .text_color(t.background)
                  .cursor_pointer()
                  .hover((s) => s.opacity(0.9))
                  .tooltip("Detener turno actual")
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => onStop?.(cx))
                  .child(svg("mods/thiscloud-gentle-panel/icons/stop.svg").size(15)),
              ),
          ),
        )
        .when(model.isWorking && !canSend, (el) =>
          el.child(
            div()
              .id("composer-stop-btn")
              .size(34)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(17)
              .bg(dangerColor)
              .text_color(t.background)
              .cursor_pointer()
              .hover((s) => s.opacity(0.9))
              .tooltip("Detener turno actual")
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => onStop?.(cx))
              .child(svg("mods/thiscloud-gentle-panel/icons/stop.svg").size(19)),
          ),
        )
        .when(!model.isWorking, (el) =>
          el.child(
            div()
              .id("composer-send-btn")
              .size(34)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(17)
              .bg(canSend ? (t.accent ?? t.selected) : t.raised)
              .text_color(canSend ? t.background : t.dim)
              .when(canSend, (btn) => btn.cursor_pointer().hover((s) => s.opacity(0.9)))
              .tooltip("Enviar mensaje (Enter / Ctrl+Enter)")
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => {
                if (canSend) onSubmit?.(cx);
              })
              .child(svg("mods/thiscloud-gentle-panel/icons/arrow-up.svg").size(19)),
          ),
        ),
    );

  // Top-right status strip sitting cleanly above the composer card (matching Gentle GPUI):
  // `± N` changes + review mode eye indicator + dynamic permission trigger (`PERMISOS`).
  const activePermId = permissionsModel?.currentId ?? model.permissionMode ?? "normal";
  const permVis = resolvePermissionModeVisual(activePermId, t);
  const reviewOn = reviewModeModel ? Boolean(reviewModeModel.enabled) : Boolean(model.reviewMode?.enabled);
  const reviewTooltip = reviewModeModel?.tooltip ?? model.reviewMode?.tooltip ?? "Modo de revisión (RDD) · Clic para configurar";
  const voiceWaveformStrip = voiceActive
    ? renderVoiceWaveformStrip(voice, t, {
      style: voiceWaveformStyle,
      width: voiceWaveformWidth,
      onWidthChange: onVoiceWaveformWidthChange,
    })
    : null;
  const topStatusStrip = h_flex()
    .id("composer-top-status-strip")
    .w_full()
    .h(voiceActive ? 36 : 22)
    .flex_none()
    .pr(6)
    .gap(8)
    .justify_end()
    .when(voiceActive, (el) => el.items_end().pb(1))
    .when(!voiceActive, (el) => el.items_center())
    .when(Boolean(voiceWaveformStrip), (el) => el.child(voiceWaveformStrip))
    .when(Boolean(deliveryNotice) && !voiceActive, (el) =>
      el.child(
        div()
          .id("composer-delivery-notice")
          .px(7)
          .py(1.5)
          .rounded(6)
          .bg(t.raised ?? t.hover)
          .text_size(sz(11))
          .font_medium()
          .text_color(doneColor)
          .child(deliveryNotice),
      ),
    )
    .when(model.changesCount > 0, (el) =>
      el.child(
        h_flex()
          .id("composer-changes-pill")
          .px(5)
          .py(1.5)
          .items_center()
          .rounded(6)
          .cursor_pointer()
          .tooltip(`${model.changesCount} archivos modificados — abrir Diff Inspector`)
          .hover((s) => s.bg(t.hover))
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => onOpenChanges?.(cx))
          .child(div().text_size(sz(12)).font_medium().text_color(warnColor).child(`± ${model.changesCount}`)),
      ),
    )
    .child(
      div()
        .id("composer-review-indicator")
        .size(24)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(6)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .tooltip(reviewTooltip)
        .text_color(reviewOn ? t.muted : (t.accent ?? warnColor))
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          onReviewModeClick?.(e, cx);
        })
        .child(
          svg(
            reviewOn
              ? "mods/thiscloud-gentle-panel/icons/eye.svg"
              : "mods/thiscloud-gentle-panel/icons/eye-off.svg",
          ).size(17),
        ),
    )
    .child(
      div()
        .id("composer-permissions-btn")
        .size(24)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(6)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .tooltip(permissionsModel?.tooltip ?? `Permisos: ${permVis.label}`)
        .text_color(permVis.triggerColor)
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          onPermissionsClick?.(e, cx);
        })
        .child(svg(permVis.icon).size(17)),
    );

  // Zero-height anchor sitting flush along the top edge of the composer card so
  // `Popup.anchor("bottom_left")` ALWAYS floats directly above the input (never top-left of window).
  // Mounted ONLY when there is active above-composer content so dictation frames never churn
  // an empty `PopupAnchorState` along the top edge of the card.
  const composerColumn = v_flex()
    .flex_1()
    .min_w(0)
    .h_full()
    .when(hasAboveContent, (col) =>
      col.child(
        Popup.new("composer-above-popup", div().w_full().h(0))
          .anchor("bottom_left")
          .content(
            v_flex()
              .items_start()
              .pb(8)
              .gap(8)
              .when(acOpen, (inner) =>
                inner.child(
                  div()
                    .w(560)
                    .child(
                      renderAutocompletePopup(
                        {
                          mode: autocomplete?.trigger?.mode ?? "command",
                          items: autocomplete?.items ?? [],
                          selectedIndex: autocomplete?.selectedIndex ?? 0,
                        },
                        t,
                        { fonts, onPick: onAutocompletePick, scrollHandle: autocompleteScroll },
                      ),
                    ),
                ),
              )
              .when(hasTranscriptionBanner, (inner) =>
                inner.child(
                  renderTranscriptionProgressStrip(
                    transcriptionBanner,
                    t,
                    doneColor,
                    warnColor,
                    dangerColor,
                    { fonts, onDismissTranscribe, onCopyTranscribeOutput },
                  ),
                ),
              )
              .when(hasAttachments, (inner) =>
                inner.child(
                  renderAttachmentPreviewStrip(attachmentList, t, warnColor, {
                    fonts,
                    onRemoveAttachment,
                    onTranscribeAttachment,
                  }),
                ),
              ),
          ),
      ),
    )
    .child(card);

  const layoutGeom = resolveComposerShellLayout(composerLayout, { voiceActive });
  return h_flex()
    .id("thiscloud-gentle-composer-root")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .size_full()
    .px(layoutGeom.alignment === "full" ? 10 : 16)
    .pt(3)
    .pb(6)
    .when(layoutGeom.justify === "start", (el) => el.justify_start())
    .when(layoutGeom.justify === "end", (el) => el.justify_end())
    .when(layoutGeom.justify === "center", (el) => el.justify_center())
    .items_end()
    .bg(t.background)
    .child(
      v_flex()
        .id("thiscloud-composer-shell")
        .w_full()
        .when(layoutGeom.maxWidth !== null, (el) => el.max_w(layoutGeom.maxWidth))
        .when(layoutGeom.density === "compact", (el) => el.max_h(voiceActive && layoutGeom.showMascot ? 152 : 136))
        .when(layoutGeom.density === "standard", (el) => el.max_h(162))
        .h_full()
        .gap(4)
        .child(topStatusStrip)
        .child(
          h_flex()
            .w_full()
            .flex_1()
            .min_h(0)
            .gap(layoutGeom.showMascot ? 10 : 0)
            .items_stretch()
            .when(layoutGeom.showMascot && layoutGeom.mascotSide === "left", (row) =>
              row.child(mascotElement ?? renderMascotAvatar(mascot, t, doneColor, warnColor, onMascotClick, sz)),
            )
            .child(composerColumn)
            .when(layoutGeom.showMascot && layoutGeom.mascotSide === "right", (row) =>
              row.child(mascotElement ?? renderMascotAvatar(mascot, t, doneColor, warnColor, onMascotClick, sz)),
            ),
        ),
    );
}
