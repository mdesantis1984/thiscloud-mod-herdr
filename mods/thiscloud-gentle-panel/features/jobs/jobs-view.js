import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { buildJobsCardModel } from "./jobs-model.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

/**
 * Renders the modular `Jobs` card natively in GPUI below `Agents` inside the `Agentes` drawer.
 * Displays active (running / paused) and recent jobs from all registered adapters
 * (`GentleJobsAdapter`, `TranscribeJobsAdapter`, etc.) with capability-driven action buttons.
 */
export function renderJobsCard(
  snapshot,
  jobsState,
  transcribeJobs,
  t,
  {
    fonts = null,
    collapsed = false,
    pendingActionsById = null,
    onToggle,
    onInspectJob,
    onPauseJob,
    onResumeJob,
    onCancelJob,
    onRerunJob,
  },
) {
  const sz = resolveUiFontScaler(fonts);
  const model = buildJobsCardModel(snapshot, jobsState, transcribeJobs, { pendingActionsById });
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const pausedColor = t.accent ?? "#60a5fa";
  const failColor = t.blocked ?? "#f87171";
  const stop = (_e, cx) => cx.stop_propagation();

  const header = h_flex()
    .id("card-jobs-header")
    .w_full()
    .px(10)
    .py(6)
    .gap(5)
    .items_center()
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click(onToggle)
    .child(div().text_size(sz(11)).text_color(t.muted).flex_none().child(collapsed ? "▸" : "▾"))
    .child(div().text_size(sz(11.5)).font_semibold().text_color(t.foreground).flex_none().child(model.title))
    .child(div().flex_1().h(1).mx(4).bg(t.border))
    .child(
      div()
        .text_size(sz(11))
        .font_medium()
        .text_color(model.runningCount > 0 ? activeColor : model.pausedCount > 0 ? pausedColor : t.muted)
        .flex_none()
        .child(model.statusLabel),
    );

  const renderIconButton = ({ id, iconPath, label, tooltip, hoverColor, disabled, onClick }) =>
    div()
      .id(id)
      .size(20)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(4)
      .accessibility_label(label)
      .tooltip(tooltip)
      .text_color(disabled ? t.dim : t.muted)
      .when(!disabled, (btn) =>
        btn
          .cursor_pointer()
          .hover((s) => s.bg(t.selected).text_color(hoverColor || t.foreground))
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            onClick?.(cx);
          }),
      )
      .when(disabled, (btn) => btn.opacity(0.45).on_mouse_down("left", stop).on_click(stop))
      .child(svg(iconPath).size(14));

  const renderJobRow = (job, idx) => {
    const busy = Boolean(job.pendingAction);
    const rowColor = job.isRunning
      ? activeColor
      : job.isPaused
        ? pausedColor
        : job.isCompleted
          ? doneColor
          : job.isFailed
            ? failColor
            : t.dim;

    const pauseTooltip = job.warnings.length > 0
      ? "Pausar job (SIGSTOP · atención: puede afectar sockets de red o timers de monitor)"
      : "Pausar job (SIGSTOP) y avisar al agente";

    const rerunTooltip = job.source === "transcribe"
      ? "Relanzar transcripción"
      : "Pedir al agente que relance este job";

    return v_flex()
      .id(`job-row-${job.source}-${job.id}-${idx}`)
      .w_full()
      .gap(2)
      .px(5)
      .py(4)
      .rounded(6)
      .cursor_pointer()
      .tooltip("Clic para ver la salida en vivo de este job")
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        onInspectJob?.(job, cx);
      })
      .child(
        h_flex()
          .w_full()
          .gap(5)
          .items_center()
          .child(div().text_size(sz(11)).font_semibold().text_color(rowColor).flex_none().child(job.glyph))
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(sz(12))
              .when(job.isActive, (el) => el.font_medium())
              .text_color(job.isActive || job.isCompleted ? rowColor : job.isFailed ? failColor : t.muted)
              .child(job.label),
          )
          .when(Boolean(job.elapsedText), (el) =>
            el.child(div().text_size(sz(10.5)).text_color(t.dim).flex_none().child(job.elapsedText)),
          )
          .when(job.capabilities.pause, (el) =>
            el.child(
              renderIconButton({
                id: `job-pause-${job.source}-${job.id}`,
                iconPath: "mods/thiscloud-gentle-panel/icons/pause.svg",
                label: "Pausar job",
                tooltip: busy ? "Procesando…" : pauseTooltip,
                hoverColor: pausedColor,
                disabled: busy,
                onClick: (cx) => onPauseJob?.(job, cx),
              }),
            ),
          )
          .when(job.capabilities.resume, (el) =>
            el.child(
              renderIconButton({
                id: `job-resume-${job.source}-${job.id}`,
                iconPath: "mods/thiscloud-gentle-panel/icons/play.svg",
                label: "Reanudar job",
                tooltip: busy ? "Procesando…" : "Reanudar job (SIGCONT) y avisar al agente",
                hoverColor: doneColor,
                disabled: busy,
                onClick: (cx) => onResumeJob?.(job, cx),
              }),
            ),
          )
          .when(job.capabilities.cancel, (el) =>
            el.child(
              renderIconButton({
                id: `job-cancel-${job.source}-${job.id}`,
                iconPath: "mods/thiscloud-gentle-panel/icons/stop.svg",
                label: "Cancelar job",
                tooltip: busy ? "Cancelando…" : "Cancelar job y avisar al agente",
                hoverColor: failColor,
                disabled: busy,
                onClick: (cx) => onCancelJob?.(job, cx),
              }),
            ),
          )
          .when(!job.isActive && job.capabilities.rerun, (el) =>
            el.child(
              renderIconButton({
                id: `job-rerun-${job.source}-${job.id}`,
                iconPath: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
                label: "Relanzar job",
                tooltip: busy ? "Relanzando…" : rerunTooltip,
                hoverColor: t.accent,
                disabled: busy,
                onClick: (cx) => onRerunJob?.(job, cx),
              }),
            ),
          )
          .child(div().text_size(sz(11)).text_color(t.dim).flex_none().child("›")),
      )
      .child(
        h_flex()
          .w_full()
          .pl(15)
          .gap(5)
          .items_center()
          .child(
            div()
              .px(4)
              .py(0.5)
              .rounded(4)
              .bg(t.selected)
              .text_size(sz(9.5, 7.5))
              .font_medium()
              .text_color(job.source === "transcribe" ? t.accent : t.muted)
              .flex_none()
              .child(job.sourceLabel || job.source),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(sz(10.5))
              .text_color(job.isPaused ? pausedColor : job.isFailed ? failColor : t.dim)
              .child(job.id + (job.metaText ? ` · ${job.metaText}` : "")),
          )
          .when(job.isPaused && job.warnings.length > 0, (el) =>
            el.child(
              div()
                .px(4)
                .py(0.5)
                .rounded(4)
                .bg(t.selected)
                .text_size(sz(9.5, 7.5))
                .font_medium()
                .text_color(activeColor)
                .flex_none()
                .tooltip("Pausar con SIGSTOP no congela timeouts remotos ni timers de monitor")
                .child(`⚠ ${job.warnings.join("/")}`),
            ),
          ),
      )
      .when(Boolean(job.lastOutputLine), (el) =>
        el.child(
          div()
            .w_full()
            .pl(15)
            .truncate()
            .text_size(sz(10.5))
            .text_color(job.isActive ? t.muted : t.dim)
            .child(job.lastOutputLine),
        ),
      );
  };

  return v_flex()
    .id("card-jobs")
    .w_full()
    .rounded(8)
    .border(1)
    .border_color(t.border)
    .bg(t.chrome)
    .overflow_hidden()
    .child(header)
    .when(!collapsed, (el) =>
      el.child(
        v_flex()
          .id("card-jobs-body")
          .w_full()
          .px(6)
          .pb(7)
          .pt(2)
          .gap(3)
          .when(!model.hasAnyContent, (body) =>
            body.child(div().px(6).py(5).text_size(sz(11.5)).text_color(t.dim).child(model.emptyText)),
          )
          .when(model.hasAnyContent, (body) => body.children(model.jobs.map(renderJobRow))),
      ),
    );
}
