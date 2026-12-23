import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { JOB_INSPECTOR_SIZE_LIMITS } from "./jobs-model.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

/**
 * Renders the floating, draggable, resizable GPUI Job Output Inspector window opened when
 * clicking a job row in the `Jobs` card. Shows live output, status, OS pause caveats,
 * quick control buttons (Pause / Resume / Cancel / Rerun), copy output & log path, and resize grips.
 */
export function renderJobInspector({
  job,
  outputText = "",
  outputPath = null,
  truncated = false,
  loading = false,
  followTail = true,
  actionPending = false,
  actionNotice = null,
  copiedPath = false,
  copiedOutput = false,
  width = JOB_INSPECTOR_SIZE_LIMITS.defaultWidth,
  height = JOB_INSPECTOR_SIZE_LIMITS.defaultHeight,
  isExpanded = false,
  isResizing = false,
  focusHandle,
  scroll,
  t,
  fonts = null,
  onRefresh,
  onToggleFollowTail,
  onPause,
  onResume,
  onCancel,
  onRerun,
  onCopyPath,
  onCopyOutput,
  onToggleExpand,
  onResizeStart,
  onResizeMove,
  onResizeEnd,
  onClose,
}) {
  const sz = resolveUiFontScaler(fonts);
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const pausedColor = t.accent ?? "#60a5fa";
  const failColor = t.blocked ?? "#f87171";

  const isPaused = job.status === "paused" || Boolean(job.paused);
  const isRunning = !isPaused && (job.status === "running" || job.status === "starting" || job.status === "loading_model" || job.status === "transcribing");
  const isCompleted = job.status === "done" || (job.status === "exited" && (job.exitCode === 0 || job.exitCode == null));
  const isFailed = job.status === "failed" || job.status === "error" || (job.status === "exited" && typeof job.exitCode === "number" && job.exitCode !== 0);

  const statusColor = isRunning ? activeColor : isPaused ? pausedColor : isCompleted ? doneColor : isFailed ? failColor : t.muted;
  const statusText = isRunning
    ? "Corriendo"
    : isPaused
      ? "Pausado (SIGSTOP)"
      : isCompleted
        ? "Completado"
        : isFailed
          ? "Error"
          : "Cancelado";

  const caps = job.capabilities || {};
  const resolvedPath = outputPath || job.outputPath || null;

  const renderHeaderBtn = ({ id, iconPath, label, tooltip, active, disabled, hoverColor, onClick }) =>
    div()
      .id(id)
      .size(24)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(5)
      .accessibility_label(label)
      .tooltip(tooltip)
      .text_color(active ? doneColor : disabled ? t.dim : t.muted)
      .when(!disabled, (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(hoverColor || t.foreground))
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            onClick?.(cx);
          }),
      )
      .when(disabled, (el) => el.opacity(0.45).on_mouse_down("left", stopMouseDown))
      .child(svg(iconPath).size(15));

  const header = h_flex()
    .id("job-inspector-header")
    .w_full()
    .px(14)
    .py(10)
    .gap(7)
    .items_center()
    .border_b(1)
    .border_color(t.border)
    .bg(t.chrome)
    .cursor_grab()
    .child(div().size(8).rounded_full().bg(statusColor).flex_none())
    .child(
      div()
        .text_size(sz(13))
        .font_semibold()
        .text_color(t.foreground)
        .truncate()
        .flex_1()
        .min_w(0)
        .child(job.label || job.id),
    )
    .child(
      div()
        .px(6)
        .py(1.5)
        .rounded(5)
        .bg(t.selected)
        .text_size(sz(10.5))
        .font_medium()
        .text_color(t.accent)
        .flex_none()
        .child(`${job.sourceLabel || job.source} · ${job.id}`),
    )
    .child(div().text_size(sz(11)).font_medium().text_color(statusColor).flex_none().child(statusText))
    .when(Boolean(caps.pause), (el) =>
      el.child(
        renderHeaderBtn({
          id: "job-inspector-pause",
          iconPath: "mods/thiscloud-gentle-panel/icons/pause.svg",
          label: "Pausar job",
          tooltip: "Pausar job (SIGSTOP) y avisar al agente",
          disabled: actionPending,
          hoverColor: pausedColor,
          onClick: onPause,
        }),
      ),
    )
    .when(Boolean(caps.resume), (el) =>
      el.child(
        renderHeaderBtn({
          id: "job-inspector-resume",
          iconPath: "mods/thiscloud-gentle-panel/icons/play.svg",
          label: "Reanudar job",
          tooltip: "Reanudar job (SIGCONT) y avisar al agente",
          disabled: actionPending,
          hoverColor: doneColor,
          onClick: onResume,
        }),
      ),
    )
    .when(Boolean(caps.cancel), (el) =>
      el.child(
        renderHeaderBtn({
          id: "job-inspector-cancel",
          iconPath: "mods/thiscloud-gentle-panel/icons/stop.svg",
          label: "Cancelar job",
          tooltip: "Cancelar job y avisar al agente",
          disabled: actionPending,
          hoverColor: failColor,
          onClick: onCancel,
        }),
      ),
    )
    .when(Boolean(caps.rerun), (el) =>
      el.child(
        renderHeaderBtn({
          id: "job-inspector-rerun",
          iconPath: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
          label: "Relanzar job",
          tooltip: job.source === "transcribe" ? "Relanzar transcripción" : "Pedir al agente que relance este job",
          disabled: actionPending,
          hoverColor: t.accent,
          onClick: onRerun,
        }),
      ),
    )
    .when(Boolean(resolvedPath), (el) =>
      el.child(
        renderHeaderBtn({
          id: "job-inspector-copy-path",
          iconPath: copiedPath
            ? "mods/thiscloud-gentle-panel/icons/check.svg"
            : "mods/thiscloud-gentle-panel/icons/copy-link.svg",
          label: "Copiar ruta del log",
          tooltip: copiedPath ? "Ruta copiada" : "Copiar ruta del log",
          active: copiedPath,
          onClick: onCopyPath,
        }),
      ),
    )
    .child(
      renderHeaderBtn({
        id: "job-inspector-copy-output",
        iconPath: copiedOutput
          ? "mods/thiscloud-gentle-panel/icons/check.svg"
          : "mods/thiscloud-gentle-panel/icons/copy-content.svg",
        label: "Copiar salida",
        tooltip: copiedOutput ? "Salida copiada" : "Copiar salida del job",
        active: copiedOutput,
        onClick: onCopyOutput,
      }),
    )
    .child(
      renderHeaderBtn({
        id: "job-inspector-expand",
        iconPath: isExpanded
          ? "mods/thiscloud-gentle-panel/icons/shrink.svg"
          : "mods/thiscloud-gentle-panel/icons/expand.svg",
        label: isExpanded ? "Restaurar tamaño" : "Ampliar ventana",
        tooltip: isExpanded ? "Restaurar tamaño" : "Ampliar ventana",
        onClick: onToggleExpand,
      }),
    )
    .child(
      renderHeaderBtn({
        id: "job-inspector-close",
        iconPath: "mods/thiscloud-gentle-panel/icons/x.svg",
        label: "Cerrar inspector",
        tooltip: "Cerrar (Esc)",
        onClick: onClose,
      }),
    );

  const lines = String(outputText || "").split("\n");
  const hasOutput = Boolean(String(outputText || "").trim());

  const body = v_flex()
    .id("job-inspector-scroll")
    .flex_1()
    .min_h(0)
    .w_full()
    .overflow_y_scroll()
    .track_scroll(scroll)
    .p(12)
    .gap(8)
    .when(Boolean(actionNotice), (el) =>
      el.child(
        div()
          .w_full()
          .px(10)
          .py(6)
          .rounded(6)
          .bg(t.selected)
          .border(1)
          .border_color(t.border)
          .text_size(sz(11.5))
          .text_color(t.foreground)
          .child(actionNotice),
      ),
    )
    .when(isPaused && (job.networkWarning || job.timeoutWarning), (el) =>
      el.child(
        div()
          .w_full()
          .px(10)
          .py(6)
          .rounded(6)
          .bg(t.chrome)
          .border(1)
          .border_color(activeColor)
          .text_size(sz(11))
          .text_color(activeColor)
          .child(
            "⚠ Proceso pausado a nivel kernel (SIGSTOP): sockets remotos o timers de monitor pueden vencer mientras sigue pausado.",
          ),
      ),
    )
    .when(loading && !hasOutput, (el) =>
      el.child(div().text_size(sz(12)).text_color(t.dim).child("Cargando salida en vivo…")),
    )
    .when(!loading && !hasOutput, (el) =>
      el.child(div().text_size(sz(12)).text_color(t.dim).child("(Sin salida emitida todavía)")),
    )
    .when(hasOutput, (el) =>
      el.child(
        v_flex()
          .w_full()
          .p(10)
          .rounded(6)
          .bg(t.chrome)
          .border(1)
          .border_color(t.border)
          .gap(1.5)
          .when(truncated, (box) =>
            box.child(
              div()
                .pb(4)
                .text_size(sz(10.5))
                .text_color(t.dim)
                .child("… Mostrando las últimas líneas del log …"),
            ),
          )
          .children(
            lines.map((line, i) =>
              div()
                .id(`job-out-line-${i}`)
                .w_full()
                .text_size(sz(11.5))
                .text_color(t.foreground)
                .child(line || " "),
            ),
          ),
      ),
    );

  const footer = h_flex()
    .id("job-inspector-footer")
    .w_full()
    .px(12)
    .py(6)
    .gap(8)
    .items_center()
    .border_t(1)
    .border_color(t.border)
    .bg(t.chrome)
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_size(sz(10.5))
        .text_color(t.dim)
        .child(resolvedPath || `Origen: ${job.source} · ID: ${job.id}`),
    )
    .child(
      div()
        .id("job-inspector-follow-tail")
        .px(7)
        .py(2)
        .rounded(4)
        .cursor_pointer()
        .text_size(sz(10.5))
        .font_medium()
        .bg(followTail ? t.selected : t.chrome)
        .text_color(followTail ? (isRunning ? doneColor : t.accent) : t.muted)
        .tooltip(followTail ? "Siguiendo salida en vivo (clic para pausar auto-scroll)" : "Auto-scroll pausado (clic para seguir la salida en vivo)")
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          onToggleFollowTail?.(cx);
        })
        .child(followTail ? "● En vivo" : "Auto-scroll"),
    )
    .child(
      div()
        .id("job-inspector-refresh")
        .px(7)
        .py(2)
        .rounded(4)
        .cursor_pointer()
        .text_size(sz(10.5))
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          onRefresh?.(cx);
        })
        .child("Actualizar"),
    );

  return div()
    .id("job-inspector-root")
    .relative()
    .w(width)
    .h(height)
    .flex()
    .flex_col()
    .rounded(10)
    .border(1)
    .border_color(t.border)
    .bg(t.background)
    .text_color(t.foreground)
    .overflow_hidden()
    .track_focus(focusHandle)
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        onClose?.(cx);
      }
    })
    .when(isResizing, (el) =>
      el
        .on_window_mouse_move((e, cx) => onResizeMove?.(e, cx))
        .on_window_mouse_up("left", (e, cx) => onResizeEnd?.(e, cx)),
    )
    .child(header)
    .child(body)
    .child(footer)
    .child(
      div()
        .id("job-inspector-resize-e")
        .absolute()
        .top(44)
        .right(0)
        .bottom(16)
        .w(6)
        .cursor_col_resize()
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          onResizeStart?.("e", e, cx);
        }),
    )
    .child(
      div()
        .id("job-inspector-resize-s")
        .absolute()
        .left(16)
        .right(16)
        .bottom(0)
        .h(6)
        .cursor_row_resize()
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          onResizeStart?.("s", e, cx);
        }),
    )
    .child(
      div()
        .id("job-inspector-resize-se")
        .absolute()
        .right(2)
        .bottom(2)
        .size(14)
        .flex()
        .items_center()
        .justify_center()
        .cursor_nwse_resize()
        .text_color(t.dim)
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          onResizeStart?.("se", e, cx);
        })
        .child(svg("mods/thiscloud-gentle-panel/icons/resize-corner.svg").size(12)),
    );
}
