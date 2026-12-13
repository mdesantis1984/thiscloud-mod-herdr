import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Editor } from "gpui-base";
import { resolveDoneColor } from "./todos-model.js";
import { resolveFileIcon } from "./file-icons.js";
import { FILE_VIEWER_SIZE_LIMITS } from "./files-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

/**
 * Renders the floating, draggable, resizable File Viewer & Editor window (`kind: "window"`):
 * native GPUI syntax-highlighted Editor with `Ctrl+S` save, unsaved indicator, copy path/content,
 * jump to Diff Inspector (when modified in Git), and open in external OS app.
 */
export function renderFileViewer({
  relPath,
  absPath,
  language,
  editorState,
  font,
  loading,
  error,
  dirty,
  saving,
  savedNotice,
  hasGitChange,
  copiedKind,
  width = FILE_VIEWER_SIZE_LIMITS.defaultWidth,
  height = FILE_VIEWER_SIZE_LIMITS.defaultHeight,
  isExpanded = false,
  isResizing = false,
  focusHandle,
  t,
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
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";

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
        .text_size(13)
        .font_semibold()
        .text_color(t.foreground)
        .tooltip(absPath || relPath || "")
        .child(relPath || fileName),
    )
    .when(dirty, (el) =>
      el.child(div().size(7).rounded_full().bg(activeColor).tooltip("Cambios sin guardar").flex_none()),
    )
    .when(Boolean(iconInfo.badge), (el) =>
      el.child(
        div()
          .px(5)
          .py(1)
          .rounded(4)
          .bg(t.selected)
          .text_size(10)
          .font_semibold()
          .text_color(iconInfo.color)
          .flex_none()
          .child(iconInfo.badge),
      ),
    )
    .when(Boolean(savedNotice), (el) =>
      el.child(div().text_size(10.5).font_medium().text_color(doneColor).flex_none().child("Guardado ✓")),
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
          .text_size(10.8)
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
          .text_size(10.8)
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
    .when(Boolean(editorState), (el) =>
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
        .text_size(10.5)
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
        .child(svg("mods/thiscloud-gentle-panel/icons/stop.svg").size(16.5)),
    );

  return v_flex()
    .id("file-viewer-window")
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
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        onClose();
      } else if ((e.modifiers?.control || e.modifiers?.platform) && e.key?.toLowerCase() === "s") {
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
          el.child(div().p(16).text_size(12).text_color(t.dim).child("Cargando archivo…")),
        )
        .when(!loading && Boolean(error), (el) =>
          el.child(
            v_flex()
              .p(18)
              .gap(4)
              .child(div().text_size(12.5).font_semibold().text_color(failColor).child("No se pudo abrir en el editor"))
              .child(div().text_size(11.5).text_color(t.muted).child(error)),
          ),
        )
        .when(!loading && !error && Boolean(editorState), (el) =>
          el.child(
            Editor.new(editorState)
              .font_family(font?.font_family ?? "monospace")
              .text_size(font?.font_size ?? 12.5)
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
