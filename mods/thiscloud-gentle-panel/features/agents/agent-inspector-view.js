import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { INSPECTOR_SIZE_LIMITS } from "./agent-thread.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

/**
 * Renders the floating, draggable, resizable GPUI Agent Inspector window opened when clicking
 * an agent in the Agents card. Shows agent name, status, assigned task/prompt, live current step,
 * scrollable step-by-step thread, path + full Markdown (.md) copy actions, expand toggle, and resize grips.
 */
export function renderAgentInspector({
  agent,
  thread,
  loading,
  copiedPath,
  copiedMarkdown,
  width = INSPECTOR_SIZE_LIMITS.defaultWidth,
  height = INSPECTOR_SIZE_LIMITS.defaultHeight,
  isExpanded = false,
  isResizing = false,
  focusHandle,
  scroll,
  t,
  fonts = null,
  onCopyPath,
  onCopyMarkdown,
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

  const isRunning = agent.state === "running";
  const isCompleted = agent.state === "done" || agent.state === "completed";
  const isFailed = agent.state === "failed";
  const statusColor = isRunning ? activeColor : isCompleted ? doneColor : isFailed ? failColor : t.muted;
  const statusText = isRunning ? "Running" : isCompleted ? "Completed" : isFailed ? "Failed" : agent.state ?? "Idle";

  const promptText = agent.prompt || thread?.prompt || null;
  const currentStep = thread?.currentStep || agent.step || null;
  const items = thread?.items ?? [];

  const header = h_flex()
    .id("agent-inspector-header")
    .w_full()
    .px(14)
    .py(10)
    .gap(8)
    .items_center()
    .border_b(1)
    .border_color(t.border)
    .bg(t.chrome)
    .cursor_grab()
    .child(div().size(8).rounded_full().bg(statusColor).flex_none())
    .child(div().text_size(sz(13.5)).font_semibold().text_color(t.foreground).truncate().flex_1().min_w(0).child(agent.name))
    .when(Boolean(agent.source), (el) =>
      el.child(
        div()
          .px(6)
          .py(1.5)
          .rounded(5)
          .bg(t.selected)
          .text_size(sz(10.5))
          .font_medium()
          .text_color(t.accent)
          .flex_none()
          .child(agent.metaText || agent.source),
      ),
    )
    .child(div().text_size(sz(11.5)).font_medium().text_color(statusColor).flex_none().child(statusText))
    .when(Boolean(thread?.stepCount), (el) =>
      el.child(div().text_size(sz(11)).text_color(t.dim).flex_none().child(`${thread.stepCount} pasos`)),
    )
    .when(Boolean(agent.threadPath), (el) =>
      el.child(
        div()
          .id("inspector-copy-path")
          .size(24)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(5)
          .cursor_pointer()
          .tooltip(copiedPath ? "Ruta copiada" : "Copiar ruta del hilo")
          .text_color(copiedPath ? doneColor : t.muted)
          .hover((s) => s.bg(t.hover).text_color(copiedPath ? doneColor : t.foreground))
          .on_mouse_down("left", stopMouseDown)
          .on_click(onCopyPath)
          .child(svg(copiedPath ? "mods/thiscloud-gentle-panel/icons/check.svg" : "mods/thiscloud-gentle-panel/icons/copy-link.svg").size(16.5)),
      ),
    )
    .child(
      div()
        .id("inspector-copy-markdown")
        .size(24)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(5)
        .cursor_pointer()
        .tooltip(copiedMarkdown ? "Markdown (.md) copiado" : "Copiar histórico completo en Markdown (.md)")
        .text_color(copiedMarkdown ? doneColor : t.muted)
        .hover((s) => s.bg(t.hover).text_color(copiedMarkdown ? doneColor : t.foreground))
        .on_mouse_down("left", stopMouseDown)
        .on_click(onCopyMarkdown)
        .child(svg(copiedMarkdown ? "mods/thiscloud-gentle-panel/icons/check.svg" : "mods/thiscloud-gentle-panel/icons/copy-content.svg").size(16.5)),
    )
    .child(
      div()
        .id("inspector-toggle-expand")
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
        .id("inspector-close")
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

  const renderThreadItem = (item, idx) => {
    if (item.kind === "tool") {
      const iconColor = item.running ? activeColor : item.isError ? failColor : doneColor;
      const glyph = item.running ? "◐" : item.isError ? "✗" : "✓";
      return v_flex()
        .id(`thread-item-${idx}`)
        .w_full()
        .p(8)
        .gap(4)
        .rounded(7)
        .border(1)
        .border_color(t.border)
        .bg(t.chrome)
        .child(
          h_flex()
            .w_full()
            .gap(6)
            .items_center()
            .child(div().text_size(sz(11.5)).font_semibold().text_color(iconColor).flex_none().child(glyph))
            .child(div().text_size(sz(11.5)).font_semibold().text_color(t.foreground).flex_none().child(item.name))
            .when(Boolean(item.detail), (el) =>
              el.child(div().flex_1().min_w(0).truncate().text_size(sz(11.5)).text_color(t.muted).child(item.detail)),
            )
            .when(item.running, (el) =>
              el.child(div().text_size(sz(10.5)).font_medium().text_color(activeColor).flex_none().child("en curso")),
            ),
        )
        .when(Boolean(item.output), (el) =>
          el.child(
            div()
              .w_full()
              .px(8)
              .py(6)
              .rounded(5)
              .bg(t.background)
              .text_size(sz(11))
              .text_color(item.isError ? failColor : t.muted)
              .child(item.output),
          ),
        );
    }

    return v_flex()
      .id(`thread-item-${idx}`)
      .w_full()
      .px(10)
      .py(7)
      .rounded(7)
      .bg(item.kind === "thinking" ? t.chrome : t.raised ?? t.chrome)
      .child(
        div()
          .w_full()
          .text_size(sz(11.8))
          .text_color(item.kind === "thinking" || item.kind === "note" ? t.muted : t.foreground)
          .child(item.text),
      );
  };

  const body = v_flex()
    .id("agent-inspector-body")
    .flex_1()
    .min_h(0)
    .w_full()
    .on_mouse_down("left", stopMouseDown)
    .when(Boolean(promptText), (el) =>
      el.child(
        v_flex()
          .w_full()
          .px(14)
          .py(8)
          .gap(2)
          .border_b(1)
          .border_color(t.border)
          .bg(t.background)
          .child(div().text_size(sz(10.5)).font_semibold().text_color(t.dim).child("TAREA ASIGNADA"))
          .child(div().text_size(sz(11.5)).text_color(t.muted).child(promptText)),
      ),
    )
    .when(Boolean(currentStep), (el) =>
      el.child(
        h_flex()
          .w_full()
          .px(14)
          .py(7)
          .gap(8)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .bg(t.chrome)
          .child(div().text_size(sz(10.5)).font_semibold().text_color(isRunning ? activeColor : t.dim).flex_none().child(isRunning ? "HACIENDO AHORA" : "ÚLTIMO PASO"))
          .child(div().flex_1().min_w(0).truncate().text_size(sz(11.5)).text_color(t.foreground).child(currentStep)),
      ),
    )
    .child(
      v_flex()
        .id("agent-inspector-thread")
        .flex_1()
        .min_h(0)
        .w_full()
        .p(12)
        .gap(8)
        .overflow_y_scrollbar()
        .mode("hover")
        .track_scroll(scroll)
        .when(loading && items.length === 0, (el) =>
          el.child(div().text_size(sz(12)).text_color(t.dim).py(8).child("Cargando hilo del agente…")),
        )
        .when(!loading && items.length === 0, (el) =>
          el.child(
            div()
              .text_size(sz(12))
              .text_color(t.dim)
              .py(8)
              .child(
                agent.threadPath
                  ? "Todavía no hay pasos registrados en el hilo de este agente."
                  : "Este agente todavía no expuso un archivo de hilo local para inspeccionar.",
              ),
          ),
        )
        .when(items.length > 0, (el) => el.children(items.map(renderThreadItem))),
    );

  return v_flex()
    .id("agent-inspector-dialog")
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
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        onClose();
      }
    })
    .on_window_mouse_move((e, cx) => onResizeMove?.(e, cx))
    .on_window_mouse_up("left", (_e, cx) => onResizeEnd?.(cx))
    .child(header)
    .child(body)
    .child(
      div()
        .id("inspector-resize-e")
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
        .id("inspector-resize-s")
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
        .id("inspector-resize-se")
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
