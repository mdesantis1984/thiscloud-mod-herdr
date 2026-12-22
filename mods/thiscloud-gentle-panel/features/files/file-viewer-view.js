import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Editor, TextView } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { resolveFileIcon } from "./file-icons.js";
import { FILE_VIEWER_SIZE_LIMITS } from "./files-model.js";
import {
  classifyViewerFile,
  computeFittedImageSize,
} from "./file-viewer-model.js";
import { GENTLE_UI_FONT_STACK } from "../../shared/ui/gentle-window-kit.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

function withAlphaHex(color, alphaHex) {
  if (typeof color !== "string") return `#f4a8b8${alphaHex}`;
  const clean = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return `${clean}${alphaHex}`;
  if (/^#[0-9a-fA-F]{8}$/.test(clean)) return `${clean.slice(0, 7)}${alphaHex}`;
  return clean;
}

function renderHeaderPill({ id, label, active = false, accentColor, tooltip, onClick }, t, sz) {
  const accent = accentColor ?? t.accent ?? "#f4a8b8";
  return div()
    .id(id)
    .px(7)
    .py(3)
    .rounded(5)
    .flex_none()
    .cursor_pointer()
    .text_size(sz(10.8))
    .font_medium()
    .when(active, (el) =>
      el
        .bg(withAlphaHex(accent, "24"))
        .border(1)
        .border_color(withAlphaHex(accent, "88"))
        .text_color(accent),
    )
    .when(!active, (el) =>
      el
        .border(1)
        .border_color("#00000000")
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)),
    )
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .on_mouse_down("left", stopMouseDown)
    .on_click((e, cx) => onClick?.(e, cx))
    .child(label);
}

function renderModeSwitch({ viewMode, onSetViewMode }, t, sz) {
  const accent = t.accent ?? "#f4a8b8";
  const raisedBg = t.raised ?? t.hover ?? "#2b1d2b";
  const isPreview = viewMode === "preview";
  const tab = (id, label, active, targetMode) =>
    div()
      .id(id)
      .px(8)
      .py(2.5)
      .rounded(5)
      .cursor_pointer()
      .text_size(sz(10.6))
      .font_medium()
      .when(active, (el) =>
        el
          .bg(raisedBg)
          .border(1)
          .border_color(withAlphaHex(accent, "80"))
          .text_color(t.foreground),
      )
      .when(!active, (el) =>
        el
          .border(1)
          .border_color("#00000000")
          .text_color(t.muted)
          .hover((s) => s.text_color(t.foreground)),
      )
      .on_mouse_down("left", stopMouseDown)
      .on_click((_e, cx) => onSetViewMode?.(targetMode, cx))
      .child(label);

  return h_flex()
    .id("file-viewer-mode-switch")
    .flex_none()
    .p(2)
    .gap(2)
    .items_center()
    .rounded(7)
    .border(1)
    .border_color(t.border)
    .bg(t.background)
    .child(tab("file-viewer-mode-preview", "Vista previa", isPreview, "preview"))
    .child(tab("file-viewer-mode-raw", "Crudo", !isPreview, "raw"));
}

function renderImageViewerBody({
  imagePreview,
  fileKind,
  width,
  height,
  imageZoomMode,
  imageZoomFactor,
  imageBackdrop,
  t,
  sz,
  onImageZoom,
  onToggleImageBackdrop,
}) {
  const viewportW = Math.max(200, (Number(width) || 940) - 56);
  const viewportH = Math.max(180, (Number(height) || 660) - 138);
  const fitted = computeFittedImageSize({
    imageWidth: imagePreview?.width,
    imageHeight: imagePreview?.height,
    viewportWidth: viewportW,
    viewportHeight: viewportH,
    zoomMode: imageZoomMode,
    zoomFactor: imageZoomFactor,
  });
  const zoomPercent = Math.round((fitted.effectiveZoom || 1) * 100);
  const isLightBackdrop = imageBackdrop === "light";
  const canvasBg = isLightBackdrop ? "#f3f4f6" : (t.chrome ?? t.background);

  const metaParts = [];
  if (imagePreview?.width && imagePreview?.height) {
    metaParts.push(`${imagePreview.width} × ${imagePreview.height}`);
  }
  if (imagePreview?.sizeLabel) metaParts.push(imagePreview.sizeLabel);
  if (fileKind?.formatLabel) metaParts.push(fileKind.formatLabel);

  return v_flex()
    .id("file-viewer-image-container")
    .flex_1()
    .min_h(0)
    .w_full()
    .child(
      div()
        .id("file-viewer-image-scroll")
        .flex_1()
        .min_h(0)
        .w_full()
        .overflow_scroll()
        .bg(canvasBg)
        .flex()
        .items_center()
        .justify_center()
        .p(20)
        .child(
          div()
            .id("file-viewer-image-frame")
            .rounded(6)
            .border(1)
            .border_color(isLightBackdrop ? "#d1d5db" : t.border)
            .overflow_hidden()
            .shadow_md()
            .child(image(imagePreview.relPath).w(fitted.width).h(fitted.height)),
        ),
    )
    .child(
      h_flex()
        .id("file-viewer-image-toolbar")
        .w_full()
        .min_h(38)
        .py(5)
        .flex_none()
        .px(14)
        .gap(8)
        .items_center()
        .justify_between()
        .border_t(1)
        .border_color(t.border)
        .bg(t.chrome ?? t.background)
        .child(
          div()
            .text_size(sz(11))
            .text_color(t.muted)
            .truncate()
            .child(metaParts.join(" · ") || "Imagen"),
        )
        .child(
          h_flex()
            .gap(4)
            .items_center()
            .flex_none()
            .child(
              renderHeaderPill(
                {
                  id: "file-viewer-img-backdrop",
                  label: isLightBackdrop ? "Fondo oscuro" : "Fondo claro",
                  active: isLightBackdrop,
                  tooltip: "Alternar fondo claro/oscuro para inspeccionar transparencias",
                  onClick: (_e, cx) => onToggleImageBackdrop?.(cx),
                },
                t,
                sz,
              ),
            )
            .child(
              div()
                .id("file-viewer-img-zoom-out")
                .size(24)
                .rounded(5)
                .flex()
                .items_center()
                .justify_center()
                .cursor_pointer()
                .text_size(sz(13))
                .font_semibold()
                .text_color(t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .tooltip("Alejar imagen")
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onImageZoom?.("out", cx))
                .child("\u2212"),
            )
            .child(
              renderHeaderPill(
                {
                  id: "file-viewer-img-zoom-fit",
                  label: imageZoomMode === "fit" ? `Ajustar (${zoomPercent}%)` : `${zoomPercent}%`,
                  active: imageZoomMode !== "fit",
                  tooltip: imageZoomMode === "fit" ? "Ver en tamaño real 100%" : "Ajustar a la ventana",
                  onClick: (_e, cx) => onImageZoom?.(imageZoomMode === "fit" ? "actual" : "fit", cx),
                },
                t,
                sz,
              ),
            )
            .child(
              div()
                .id("file-viewer-img-zoom-in")
                .size(24)
                .rounded(5)
                .flex()
                .items_center()
                .justify_center()
                .cursor_pointer()
                .text_size(sz(13))
                .font_semibold()
                .text_color(t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .tooltip("Acercar imagen")
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onImageZoom?.("in", cx))
                .child("+"),
            ),
        ),
    );
}

/**
 * Renders the floating, draggable, resizable File Viewer & Editor window (`kind: "window"`):
 * - Native GPUI preview for Markdown (`TextView.markdown`), HTML (`TextView.html`),
 *   SVG (dual preview + raw XML), and raster images (`png`/`jpg`/`webp`/`gif`/`bmp`/`ico`)
 * - Syntax-highlighted Editor with `Ctrl+S` save, live `Ajustar` soft-wrap toggle,
 *   deterministic `Formatear` code/JSON/XML/Markdown indenter, copy path/content,
 *   Diff Inspector shortcut, and open in external OS app.
 */
export function renderFileViewer({
  relPath,
  absPath,
  language,
  fileKind: rawFileKind = null,
  viewMode = "raw",
  softWrap = true,
  editorState,
  previewText = "",
  imagePreview = null,
  imageZoomMode = "fit",
  imageZoomFactor = 1,
  imageBackdrop = "dark",
  font,
  fonts = null,
  isLogStream = false,
  followTail = false,
  logLines = [],
  logScroll = null,
  loading,
  error,
  dirty,
  saving,
  savedNotice,
  formatNotice = null,
  hasGitChange,
  copiedKind,
  width = FILE_VIEWER_SIZE_LIMITS.defaultWidth,
  height = FILE_VIEWER_SIZE_LIMITS.defaultHeight,
  isExpanded = false,
  isResizing = false,
  focusHandle,
  t,
  onSetViewMode,
  onToggleSoftWrap,
  onToggleFollowTail,
  onFormatCode,
  onImageZoom,
  onToggleImageBackdrop,
  onOpenLink,
  onSave,
  onOpenDiff,
  onCopyPath,
  onCopyContent,
  onOpenExternal,
  onToggleExpand,
  onResizeStart,
  onResizeMove,
  onResizeEnd,
  onClose,
}) {
  const sz = resolveUiFontScaler(fonts);
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";
  const uiFont = fonts?.uiFont ?? GENTLE_UI_FONT_STACK[0];

  const fileKind = rawFileKind ?? classifyViewerFile(relPath);
  const effectiveMode = fileKind.canPreview && viewMode === "preview" ? "preview" : "raw";
  const showingLogStream = !loading && !error && Boolean(isLogStream);
  const showingImage =
    !loading &&
    !error &&
    !showingLogStream &&
    Boolean(imagePreview?.relPath) &&
    (fileKind.kind === "image" || (fileKind.kind === "svg" && effectiveMode === "preview"));
  const showingMarkdown =
    !loading &&
    !error &&
    !showingLogStream &&
    fileKind.kind === "markdown" &&
    effectiveMode === "preview";
  const showingHtml =
    !loading &&
    !error &&
    !showingLogStream &&
    fileKind.kind === "html" &&
    effectiveMode === "preview";
  const showingEditor =
    !loading &&
    !error &&
    !showingLogStream &&
    !showingImage &&
    !showingMarkdown &&
    !showingHtml &&
    Boolean(editorState);

  const safeLogLines = Array.isArray(logLines) ? logLines : [];
  const monoFont = fonts?.monoFont ?? font?.font_family ?? "monospace";
  const monoSize = font?.font_size ?? fonts?.monoFontSize ?? sz(12);
  const monoGutterSize = Math.max(9, monoSize - 1);
  const liveText = editorState?.value?.() ?? previewText ?? "";
  const fileName = relPath ? relPath.split("/").pop() || relPath : "Archivo";
  const iconInfo = resolveFileIcon(fileName, false, false);

  const header = h_flex()
    .id("file-viewer-header")
    .w_full()
    .px(14)
    .py(9)
    .gap(8)
    .items_center()
    .border_b(1)
    .border_color(t.border)
    .bg(t.chrome)
    .cursor_grab()
    .child(svg(iconInfo.icon).size(18).flex_none().text_color(iconInfo.color))
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_size(sz(13))
        .font_semibold()
        .text_color(t.foreground)
        .tooltip(absPath || relPath || "")
        .child(relPath || fileName),
    )
    .when(dirty, (el) =>
      el.child(div().size(7).rounded_full().bg(activeColor).tooltip("Cambios sin guardar").flex_none()),
    )
    .when(Boolean(iconInfo.badge) && !showingLogStream, (el) =>
      el.child(
        div()
          .px(5)
          .py(1)
          .rounded(4)
          .bg(t.selected)
          .text_size(sz(10))
          .font_semibold()
          .text_color(iconInfo.color)
          .flex_none()
          .child(iconInfo.badge),
      ),
    )
    .when(showingLogStream, (el) =>
      el
        .child(
          div()
            .id("file-viewer-log-count")
            .px(6)
            .py(1.5)
            .rounded(5)
            .bg(t.selected)
            .text_size(sz(10))
            .font_medium()
            .text_color(t.muted)
            .flex_none()
            .child(`${safeLogLines.length} líneas`),
        )
        .child(
          renderHeaderPill(
            {
              id: "file-viewer-follow-tail",
              label: followTail ? "● Seguir EOF" : "Seguir EOF",
              active: Boolean(followTail),
              tooltip: followTail
                ? "Seguimiento automático al final del log activo — clic para pausar"
                : "Activar seguimiento automático al final del log (EOF)",
              onClick: (_e, cx) => onToggleFollowTail?.(cx),
            },
            t,
            sz,
          ),
        ),
    )
    .when(!loading && !error && !showingLogStream && fileKind.canPreview && fileKind.canEdit, (el) =>
      el.child(renderModeSwitch({ viewMode: effectiveMode, onSetViewMode }, t, sz)),
    )
    .when(showingEditor, (el) =>
      el
        .child(
          renderHeaderPill(
            {
              id: "file-viewer-soft-wrap",
              label: "Ajustar",
              active: Boolean(softWrap),
              tooltip: softWrap
                ? "Ajuste de línea activo — clic para vista horizontal"
                : "Ajustar líneas largas al ancho de la ventana",
              onClick: (_e, cx) => onToggleSoftWrap?.(cx),
            },
            t,
            sz,
          ),
        )
        .child(
          renderHeaderPill(
            {
              id: "file-viewer-format",
              label: "Formatear",
              active: false,
              tooltip: "Indentar y formatear el archivo (Ctrl+S para guardar)",
              onClick: (_e, cx) => onFormatCode?.(cx),
            },
            t,
            sz,
          ),
        ),
    )
    .when(Boolean(formatNotice?.text), (el) =>
      el.child(
        div()
          .text_size(sz(10.5))
          .font_medium()
          .text_color(formatNotice.tone === "error" ? failColor : doneColor)
          .flex_none()
          .child(formatNotice.text),
      ),
    )
    .when(Boolean(savedNotice), (el) =>
      el.child(div().text_size(sz(10.5)).font_medium().text_color(doneColor).flex_none().child("Guardado ✓")),
    )
    .when(Boolean(editorState) && dirty, (el) =>
      el.child(
        div()
          .id("file-viewer-save")
          .px(8)
          .py(3)
          .rounded(5)
          .bg(t.selected)
          .cursor_pointer()
          .text_size(sz(10.8))
          .font_semibold()
          .text_color(doneColor)
          .hover((s) => s.bg(t.hover))
          .tooltip("Guardar archivo (Ctrl+S)")
          .on_mouse_down("left", stopMouseDown)
          .on_click(onSave)
          .flex_none()
          .child(saving ? "Guardando…" : "Guardar"),
      ),
    )
    .when(Boolean(hasGitChange), (el) =>
      el.child(
        div()
          .id("file-viewer-diff")
          .px(7)
          .py(3)
          .rounded(5)
          .cursor_pointer()
          .text_size(sz(10.8))
          .font_medium()
          .text_color(activeColor)
          .hover((s) => s.bg(t.hover))
          .tooltip("Abrir Diff Inspector para este archivo")
          .on_mouse_down("left", stopMouseDown)
          .on_click(onOpenDiff)
          .flex_none()
          .child("Ver diff"),
      ),
    )
    .child(
      div()
        .id("file-viewer-copy-path")
        .size(24)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(5)
        .cursor_pointer()
        .tooltip(copiedKind === "path" ? "Ruta copiada" : "Copiar ruta")
        .text_color(copiedKind === "path" ? doneColor : t.muted)
        .hover((s) => s.bg(t.hover).text_color(copiedKind === "path" ? doneColor : t.foreground))
        .on_mouse_down("left", stopMouseDown)
        .on_click(onCopyPath)
        .child(svg(copiedKind === "path" ? "mods/thiscloud-gentle-panel/icons/check.svg" : "mods/thiscloud-gentle-panel/icons/copy-link.svg").size(16.5)),
    )
    .when(Boolean(editorState) || showingLogStream, (el) =>
      el.child(
        div()
          .id("file-viewer-copy-content")
          .size(24)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(5)
          .cursor_pointer()
          .tooltip(copiedKind === "content" ? "Contenido copiado" : "Copiar contenido completo")
          .text_color(copiedKind === "content" ? doneColor : t.muted)
          .hover((s) => s.bg(t.hover).text_color(copiedKind === "content" ? doneColor : t.foreground))
          .on_mouse_down("left", stopMouseDown)
          .on_click(onCopyContent)
          .child(svg(copiedKind === "content" ? "mods/thiscloud-gentle-panel/icons/check.svg" : "mods/thiscloud-gentle-panel/icons/copy-content.svg").size(16.5)),
      ),
    )
    .child(
      div()
        .id("file-viewer-external")
        .px(6)
        .py(3)
        .rounded(5)
        .cursor_pointer()
        .text_size(sz(10.5))
        .font_medium()
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Abrir con aplicación del sistema")
        .on_mouse_down("left", stopMouseDown)
        .on_click(onOpenExternal)
        .flex_none()
        .child("Externo ↗"),
    )
    .child(
      div()
        .id("file-viewer-expand")
        .size(24)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(5)
        .cursor_pointer()
        .tooltip(isExpanded ? "Restaurar tamaño" : "Agrandar ventana")
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", stopMouseDown)
        .on_click(onToggleExpand)
        .child(svg(isExpanded ? "mods/thiscloud-gentle-panel/icons/shrink.svg" : "mods/thiscloud-gentle-panel/icons/expand.svg").size(16.5)),
    )
    .child(
      div()
        .id("file-viewer-close")
        .size(24)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(5)
        .cursor_pointer()
        .tooltip("Cerrar (Esc)")
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", stopMouseDown)
        .on_click(onClose)
        .child(svg("mods/thiscloud-gentle-panel/icons/x.svg").size(16.5)),
    );

  return v_flex()
    .id("file-viewer-window")
    .key_context("ThiscloudFileViewer")
    .relative()
    .track_focus(focusHandle)
    .w(width)
    .h(height)
    .min_h(0)
    .bg(t.background)
    .rounded(10)
    .border(1)
    .border_color(isResizing ? (t.accent ?? t.border) : t.border)
    .shadow_2xl()
    .overflow_hidden()
    .font_family(uiFont)
    .on_action("thiscloud_file_viewer_close", (_e, cx) => {
      cx.stop_propagation();
      onClose?.();
    })
    .on_key_down((e, cx) => {
      const key = typeof e?.key === "string" ? e.key.toLowerCase() : "";
      if (key === "escape") {
        cx.stop_propagation();
        onClose();
      } else if ((e.modifiers?.control || e.modifiers?.platform) && key === "s") {
        cx.stop_propagation();
        onSave?.(e, cx);
      }
    })
    .on_window_mouse_move((e, cx) => onResizeMove?.(e, cx))
    .on_window_mouse_up("left", (_e, cx) => onResizeEnd?.(cx))
    .child(header)
    .child(
      v_flex()
        .id("file-viewer-body")
        .flex_1()
        .min_h(0)
        .w_full()
        .on_mouse_down("left", stopMouseDown)
        .when(Boolean(loading), (el) =>
          el.child(div().p(16).text_size(sz(12)).text_color(t.dim).child("Cargando archivo…")),
        )
        .when(!loading && Boolean(error), (el) =>
          el.child(
            v_flex()
              .p(18)
              .gap(4)
              .child(div().text_size(sz(12.5)).font_semibold().text_color(failColor).child("No se pudo abrir el archivo"))
              .child(div().text_size(sz(11.5)).text_color(t.muted).child(error)),
          ),
        )
        .when(showingImage, (el) =>
          el.child(
            renderImageViewerBody({
              imagePreview,
              fileKind,
              width,
              height,
              imageZoomMode,
              imageZoomFactor,
              imageBackdrop,
              t,
              sz,
              onImageZoom,
              onToggleImageBackdrop,
            }),
          ),
        )
        .when(showingMarkdown, (el) =>
          el.child(
            v_flex()
              .id("file-viewer-markdown-scroll")
              .flex_1()
              .min_h(0)
              .w_full()
              .overflow_y_scrollbar()
              .px(28)
              .py(22)
              .child(
                TextView.markdown("file-viewer-markdown", liveText)
                  .w_full()
                  .selectable(true)
                  .raw_html(false)
                  .on_link_click((url, cx) => onOpenLink?.(url, cx)),
              ),
          ),
        )
        .when(showingHtml, (el) =>
          el.child(
            v_flex()
              .id("file-viewer-html-scroll")
              .flex_1()
              .min_h(0)
              .w_full()
              .overflow_y_scrollbar()
              .px(24)
              .py(18)
              .child(
                TextView.html("file-viewer-html", liveText)
                  .w_full()
                  .selectable(true),
              ),
          ),
        )
        .when(showingLogStream, (el) => {
          const accent = t.accent ?? "#f4a1b5";
          const lineStream = v_flex()
            .id("file-viewer-log-stream")
            .flex_1()
            .min_h(0)
            .w_full()
            .overflow_y_scrollbar()
            .px(14)
            .py(10)
            .gap(2)
            .when(Boolean(logScroll), (sc) => sc.track_scroll(logScroll));
          if (safeLogLines.length === 0) {
            return el.child(
              lineStream.child(
                div()
                  .text_size(monoSize)
                  .text_color(t.dim)
                  .font_family(monoFont)
                  .child("Esperando salida en el log…"),
              ),
            );
          }
          return el.child(
            lineStream.children(
              safeLogLines.map((line, idx) => {
                const isSection = /^\s*={3,}.*={3,}\s*$/.test(line);
                const isErr = /\b(error|fatal|failed|enoent|denied|exception)\b|->\s*exit\s+[1-9]/i.test(line);
                const isOk = /->\s*exit\s+0\b|ACTUALIZACI[ÓO]N COMPLETADA|Backup SQLite OK|^\s*\[ok\]/i.test(line);
                const lineColor = isSection
                  ? accent
                  : isErr
                    ? failColor
                    : isOk
                      ? doneColor
                      : t.foreground;
                return h_flex()
                  .w_full()
                  .min_w(0)
                  .gap(10)
                  .items_start()
                  .child(
                    div()
                      .min_w(38)
                      .flex_none()
                      .text_right()
                      .text_size(monoGutterSize)
                      .text_color(t.dim)
                      .font_family(monoFont)
                      .child(String(idx + 1)),
                  )
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .text_size(monoSize)
                      .when(isSection, (tx) => tx.font_semibold())
                      .text_color(lineColor)
                      .font_family(monoFont)
                      .child(line.length > 0 ? line : " "),
                  );
              }),
            ),
          );
        })
        .when(showingEditor, (el) =>
          el.child(
            Editor.new(editorState)
              .font_family(monoFont)
              .text_size(monoSize)
              .flex_1()
              .min_h(0),
          ),
        ),
    )
    .child(
      div()
        .id("file-viewer-resize-e")
        .absolute()
        .top_12()
        .bottom_4()
        .right_0()
        .w(6)
        .cursor_ew_resize()
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          onResizeStart?.("e", e, cx);
        }),
    )
    .child(
      div()
        .id("file-viewer-resize-s")
        .absolute()
        .left_0()
        .right_4()
        .bottom_0()
        .h(6)
        .cursor_ns_resize()
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          onResizeStart?.("s", e, cx);
        }),
    )
    .child(
      div()
        .id("file-viewer-resize-se")
        .absolute()
        .right_0()
        .bottom_0()
        .size(18)
        .flex()
        .items_center()
        .justify_center()
        .cursor_nwse_resize()
        .tooltip("Arrastrá para cambiar el tamaño")
        .text_color(t.dim)
        .hover((s) => s.text_color(t.foreground))
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          onResizeStart?.("se", e, cx);
        })
        .child(svg("mods/thiscloud-gentle-panel/icons/resize-corner.svg").size(15)),
    );
}
