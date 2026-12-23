import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { buildAgentsCardModel } from "./agents-model.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

/**
 * Renders Card 2 (`Agents`) natively in GPUI, showing Gentle Shell subagents (`desktop-feed/v1`)
 * and live `pi-bridge-cli-agy` native streaming activity (`thiscloud.bridge-feed/v1`).
 */
export function renderAgentsCard(
  snapshot,
  companion,
  t,
  { fonts = null, collapsed, cancellingIds, liveStepsById, historicalTasks, homeDir, onToggle, onCancelAgent, onInspectAgent },
) {
  const sz = resolveUiFontScaler(fonts);
  const model = buildAgentsCardModel(snapshot, companion, { liveStepsById, historicalTasks, homeDir });
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";
  const stop = (_e, cx) => cx.stop_propagation();

  const header = h_flex()
    .id("card-agents-header")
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
        .text_color(model.isActive ? activeColor : t.muted)
        .flex_none()
        .child(model.statusLabel),
    );

  const renderAgentRow = (agent, idx) => {
    const isCancelling = Boolean(cancellingIds?.has(agent.id));
    const rowColor = agent.isRunning
      ? activeColor
      : agent.isCompleted
        ? doneColor
        : agent.isFailed
          ? failColor
          : t.dim;

    return v_flex()
      .id(`agent-row-${agent.id}-${idx}`)
      .w_full()
      .gap(1.5)
      .px(5)
      .py(4)
      .rounded(6)
      .cursor_pointer()
      .tooltip("Clic para ver qué está haciendo este agente")
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        onInspectAgent?.(agent, cx);
      })
      .child(
        h_flex()
          .w_full()
          .gap(6)
          .items_center()
          .child(div().text_size(sz(11.5)).font_semibold().text_color(rowColor).flex_none().child(agent.glyph))
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(sz(12))
              .when(agent.isRunning, (el) => el.font_medium())
              .text_color(agent.isRunning || agent.isCompleted ? rowColor : agent.isFailed ? failColor : t.muted)
              .child(agent.name),
          )
          .when(agent.source === "agy", (el) =>
            el.child(
              div()
                .px(4)
                .py(0.5)
                .rounded(4)
                .bg(t.selected)
                .text_size(sz(9.5, 7.5))
                .font_medium()
                .text_color(t.accent)
                .flex_none()
                .child("agy"),
            ),
          )
          .when(Boolean(agent.spendText), (el) =>
            el.child(div().text_size(sz(10.5)).text_color(t.dim).flex_none().child(agent.spendText)),
          )
          .when(agent.canCancel, (el) =>
            el.child(
              div()
                .id(`agent-cancel-${agent.id}`)
                .size(20)
                .flex_none()
                .flex()
                .items_center()
                .justify_center()
                .rounded(4)
                .accessibility_label("Cancelar subagente")
                .tooltip(isCancelling ? "Cancelando…" : "Cancelar subagente")
                .text_color(isCancelling ? t.dim : t.muted)
                .when(!isCancelling, (btn) =>
                  btn
                    .cursor_pointer()
                    .hover((s) => s.bg(t.selected).text_color(failColor))
                    .on_mouse_down("left", stop)
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      onCancelAgent(agent.id, cx);
                    }),
                )
                .when(isCancelling, (btn) => btn.opacity(0.45).on_mouse_down("left", stop).on_click(stop))
                .child(svg("mods/thiscloud-gentle-panel/icons/stop.svg").size(16)),
            ),
          )
          .child(div().text_size(sz(11)).text_color(t.dim).flex_none().child("›")),
      )
      .when(Boolean(agent.step || agent.metaText), (el) =>
        el.child(
          h_flex()
            .w_full()
            .pl(15)
            .gap(6)
            .items_center()
            .when(Boolean(agent.step), (row) =>
              row.child(div().flex_1().min_w(0).truncate().text_size(sz(11)).text_color(t.muted).child(agent.step)),
            )
            .when(Boolean(agent.metaText), (row) =>
              row.child(div().text_size(sz(10.5)).text_color(t.dim).flex_none().child(agent.metaText)),
            ),
        ),
      );
  };

  const renderBridgeSection = () =>
    v_flex()
      .id("agents-agy-live")
      .w_full()
      .mt(model.agents.length > 0 ? 4 : 0)
      .pt(model.agents.length > 0 ? 5 : 0)
      .when(model.agents.length > 0, (el) => el.border_t(1).border_color(t.border))
      .gap(2)
      .child(
        h_flex()
          .w_full()
          .gap(6)
          .items_center()
          .child(div().text_size(sz(10.5)).font_semibold().text_color(t.accent).child(`${model.bridgeProviderLabel || "bridge"} live`))
          .when(model.bridgeActive.length > 0, (el) =>
            el.child(div().text_size(sz(10.5)).text_color(t.dim).child(`${model.bridgeActive.length} active`)),
          ),
      )
      .children(
        model.bridgeActive.map((item, idx) =>
          h_flex()
            .id(`agy-active-${item.id}-${idx}`)
            .w_full()
            .gap(5)
            .items_center()
            .child(
              div()
                .text_size(sz(11))
                .text_color(item.kind === "subagent" ? (t.accent ?? activeColor) : activeColor)
                .flex_none()
                .child(item.kind === "subagent" ? "◈" : "▸"),
            )
            .when(Boolean(item.toolKind && item.kind !== "subagent"), (el) =>
              el.child(div().text_size(sz(10.5)).text_color(t.dim).flex_none().child(`${item.toolKind} ·`)),
            )
            .child(div().flex_1().min_w(0).truncate().text_size(sz(11.5)).text_color(t.foreground).child(item.name))
            .child(div().text_size(sz(10.5)).text_color(t.dim).flex_none().child(item.elapsedText)),
        ),
      )
      .children(
        model.bridgeRecent.map((item, idx) =>
          h_flex()
            .id(`agy-recent-${item.id}-${idx}`)
            .w_full()
            .gap(5)
            .items_center()
            .child(
              div()
                .text_size(sz(11))
                .text_color(item.isFailed ? failColor : doneColor)
                .flex_none()
                .child(item.glyph),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(sz(11))
                .text_color(item.isFailed ? failColor : t.muted)
                .child(item.name),
            )
            .child(div().text_size(sz(10.5)).text_color(t.dim).flex_none().child(item.durationText)),
        ),
      );

  const body = v_flex()
    .w_full()
    .px(10)
    .pt(2)
    .pb(9)
    .gap(3)
    .when(!model.hasAnyContent, (el) =>
      el.child(div().text_size(sz(11.5)).text_color(t.dim).py(2).child(model.emptyText)),
    )
    .when(model.agents.length > 0, (el) => el.children(model.agents.map(renderAgentRow)))
    .when(model.bridgeActive.length > 0 || model.bridgeRecent.length > 0, (el) => el.child(renderBridgeSection()));

  return v_flex()
    .id("card-agents")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .w_full()
    .rounded(8)
    .border(1)
    .border_color(t.border)
    .bg(t.chrome)
    .overflow_hidden()
    .child(header)
    .when(!collapsed, (el) => el.child(body));
}
