import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "../cards/todos-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

function renderMetricCell(label, value, valueColor, t) {
  return v_flex()
    .flex_1()
    .min_w(0)
    .gap(2)
    .child(div().text_size(9.5).font_semibold().text_color(t.muted).child(label))
    .child(div().text_size(14.5).font_semibold().text_color(valueColor ?? t.foreground).child(String(value)));
}

function renderTokenCell(label, value, t) {
  return v_flex()
    .flex_1()
    .min_w(0)
    .gap(2)
    .child(div().text_size(10.5).text_color(t.muted).child(label))
    .child(div().text_size(12.5).font_medium().text_color(t.foreground).child(String(value)));
}

function renderSessionInfoRow(id, label, value, copiedField, t, doneColor, onCopy) {
  const isCopied = copiedField === id;
  return h_flex()
    .id(`ctx-info-row-${id}`)
    .w_full()
    .py(4)
    .gap(8)
    .items_center()
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(div().text_size(10).text_color(t.muted).child(label))
        .child(div().w_full().min_w(0).truncate().text_size(11.5).text_color(t.foreground).child(value || "—")),
    )
    .when(Boolean(value && value !== "—"), (el) =>
      el.child(
        div()
          .id(`ctx-copy-${id}`)
          .size(22)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(5)
          .cursor_pointer()
          .text_color(isCopied ? doneColor : t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(isCopied ? "Copiado" : `Copiar ${label.toLowerCase()}`)
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => onCopy?.(id, value, cx))
          .child(
            svg(
              isCopied
                ? "mods/thiscloud-gentle-panel/icons/check.svg"
                : "mods/thiscloud-gentle-panel/icons/copy-content.svg",
            ).size(12.5),
          ),
      ),
    );
}

/**
 * Renders the `#1` Contexto & Sesión floating popover matching the 4-section specification:
 * Contexto (with Compactar ahora, auto-compact checkbox, and collapsible Información de la sesión),
 * Totales de la sesión, Desglose de tokens, and Desglose de mensajes.
 */
export function renderContextPopover(
  model,
  t,
  {
    scrollHandle,
    sessionInfoOpen,
    compactSent,
    copiedField,
    savingAutoCompact,
    onToggleSessionInfo,
    onCompactNow,
    onToggleAutoCompact,
    onCopyField,
    onClose,
  },
) {
  const doneColor = resolveDoneColor(t);
  const warnColor = t.working ?? t.ansi3 ?? "#f59e0b";
  const dangerColor = t.blocked ?? t.ansi1 ?? "#f87171";
  const accentColor = t.accent ?? "#f4a5c2";
  const toneColor = model.context.tone === "danger"
    ? dangerColor
    : model.context.tone === "warning"
      ? warnColor
      : doneColor;

  const pct = Math.max(0, Math.min(100, model.context.percent));
  const fillWidthPct = pct > 0 ? Math.max(2, Math.round(pct)) : 0;

  const sectionCard = (id) =>
    v_flex()
      .id(id)
      .w_full()
      .p(12)
      .gap(10)
      .rounded(10)
      .border(1)
      .border_color(t.border)
      .bg(t.chrome ?? t.background);

  const contextSection = sectionCard("ctx-section-contexto")
    .child(
      h_flex()
        .w_full()
        .items_center()
        .gap(6)
        .text_color(t.foreground)
        .child(svg("mods/thiscloud-gentle-panel/icons/gauge.svg").size(14))
        .child(div().flex_1().text_size(12.5).font_semibold().text_color(t.foreground).child("Contexto"))
        .child(
          div()
            .id("ctx-popover-close")
            .size(22)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(5)
            .cursor_pointer()
            .text_size(12)
            .text_color(t.muted)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip("Cerrar (Esc)")
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onClose?.(cx))
            .child("✕"),
        ),
    )
    .child(
      h_flex()
        .w_full()
        .gap(12)
        .items_end()
        .child(renderMetricCell("USO", model.context.percentLabel, toneColor, t))
        .child(renderMetricCell("TOKENS USADOS", model.context.usedLabel, t.foreground, t))
        .child(renderMetricCell("VENTANA DE CONTEXTO", model.context.windowLabel, t.foreground, t)),
    )
    .child(
      div()
        .w_full()
        .h(5)
        .rounded(3)
        .bg(t.border)
        .overflow_hidden()
        .when(fillWidthPct > 0, (bar) =>
          bar.child(div().h_full().w(`${fillWidthPct}%`).rounded(3).bg(toneColor)),
        ),
    )
    .child(
      div()
        .w_full()
        .text_size(11)
        .text_color(t.muted)
        .child("Compactar resume la conversación para liberar contexto. Agrega qué conservar con /compact <instructions>."),
    )
    .child(
      h_flex()
        .w_full()
        .items_center()
        .child(
          h_flex()
            .id("ctx-compact-now-btn")
            .px(11)
            .py(5.5)
            .gap(6)
            .items_center()
            .rounded(7)
            .cursor_pointer()
            .bg(compactSent ? doneColor : accentColor)
            .text_color(t.background)
            .hover((s) => s.opacity(0.9))
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onCompactNow?.(cx))
            .child(
              svg(
                compactSent
                  ? "mods/thiscloud-gentle-panel/icons/check.svg"
                  : "mods/thiscloud-gentle-panel/icons/scissors.svg",
              ).size(12.5),
            )
            .child(
              div()
                .text_size(11.5)
                .font_semibold()
                .text_color(t.background)
                .child(compactSent ? "Compactación enviada" : "Compactar ahora"),
            ),
        ),
    )
    .child(
      h_flex()
        .id("ctx-auto-compact-toggle")
        .w_full()
        .gap(7)
        .items_center()
        .cursor_pointer()
        .when(savingAutoCompact, (el) => el.opacity(0.6))
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => {
          if (!savingAutoCompact) onToggleAutoCompact?.(!model.autoCompactEnabled, cx);
        })
        .child(
          div()
            .size(15)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(4)
            .border(1)
            .border_color(model.autoCompactEnabled ? accentColor : t.border)
            .bg(model.autoCompactEnabled ? accentColor : t.background)
            .text_color(t.background)
            .when(model.autoCompactEnabled, (box) =>
              box.child(svg("mods/thiscloud-gentle-panel/icons/check.svg").size(10.5)),
            ),
        )
        .child(
          div()
            .flex_1()
            .text_size(11)
            .text_color(t.foreground)
            .child("Compactar automáticamente cuando esté casi lleno"),
        ),
    )
    .child(
      div().w_full().h(1).bg(t.border),
    )
    .child(
      h_flex()
        .id("ctx-session-info-toggle")
        .w_full()
        .py(2)
        .gap(6)
        .items_center()
        .justify_center()
        .rounded(5)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => onToggleSessionInfo?.(cx))
        .child(div().text_size(11).text_color(t.muted).child(sessionInfoOpen ? "▾" : "▸"))
        .child(div().text_size(11.5).font_medium().text_color(t.foreground).child("Información de la sesión")),
    )
    .when(sessionInfoOpen, (card) =>
      card.child(
        v_flex()
          .id("ctx-session-info-body")
          .w_full()
          .pt(4)
          .gap(2)
          .border_t(1)
          .border_color(t.border)
          .child(renderSessionInfoRow("conversation", "Conversación", model.sessionInfo.conversation, copiedField, t, doneColor, onCopyField))
          .child(renderSessionInfoRow("project", "Proyecto", model.sessionInfo.project, copiedField, t, doneColor, onCopyField))
          .child(renderSessionInfoRow("backend", "Backend", model.sessionInfo.backend, copiedField, t, doneColor, onCopyField))
          .child(renderSessionInfoRow("model", "Modelo", model.sessionInfo.model, copiedField, t, doneColor, onCopyField))
          .child(renderSessionInfoRow("effort", "Esfuerzo de razonamiento", model.sessionInfo.effort, copiedField, t, doneColor, onCopyField))
          .child(renderSessionInfoRow("sessionId", "ID de la sesión", model.sessionInfo.sessionId, copiedField, t, doneColor, onCopyField))
          .child(renderSessionInfoRow("sessionFile", "Archivo de la sesión", model.sessionInfo.sessionFile, copiedField, t, doneColor, onCopyField)),
      ),
    );

  const totalsSection = sectionCard("ctx-section-totals")
    .child(div().text_size(10).font_semibold().text_color(t.muted).child("TOTALES DE LA SESIÓN"))
    .child(
      h_flex()
        .w_full()
        .gap(12)
        .child(renderMetricCell("TOKENS TOTALES", model.totals.totalTokens, t.foreground, t))
        .child(renderMetricCell("COSTO INFORMADO (USD)", model.totals.costUsd, warnColor, t)),
    )
    .child(
      h_flex()
        .w_full()
        .gap(12)
        .child(renderMetricCell("MENSAJES TOTALES", model.totals.totalMessages, t.foreground, t))
        .child(renderMetricCell("LLAMADAS A HERRAMIENTAS", model.totals.toolCalls, t.foreground, t)),
    );

  const tokensSection = sectionCard("ctx-section-tokens")
    .child(div().text_size(10).font_semibold().text_color(t.muted).child("DESGLOSE DE TOKENS"))
    .child(
      h_flex()
        .w_full()
        .gap(12)
        .child(renderTokenCell("Tokens de entrada", model.tokenBreakdown.input, t))
        .child(renderTokenCell("Tokens de salida", model.tokenBreakdown.output, t)),
    )
    .child(
      h_flex()
        .w_full()
        .gap(12)
        .child(renderTokenCell("Lectura de caché", model.tokenBreakdown.cacheRead, t))
        .child(renderTokenCell("Escritura de caché", model.tokenBreakdown.cacheWrite, t)),
    );

  const messagesSection = sectionCard("ctx-section-messages")
    .child(div().text_size(10).font_semibold().text_color(t.muted).child("DESGLOSE DE MENSAJES"))
    .child(
      h_flex()
        .w_full()
        .gap(12)
        .child(renderTokenCell("Mensajes del usuario", model.messageBreakdown.user, t))
        .child(renderTokenCell("Mensajes del asistente", model.messageBreakdown.assistant, t)),
    )
    .child(
      h_flex()
        .w_full()
        .gap(12)
        .child(renderTokenCell("Resultados de herramientas", model.messageBreakdown.toolResults, t))
        .child(div().flex_1()),
    );

  return v_flex()
    .id("thiscloud-context-popover-root")
    .size_full()
    .min_h(0)
    .p(10)
    .rounded(12)
    .border(1)
    .border_color(t.border)
    .bg(t.background)
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        onClose?.(cx);
      }
    })
    .child(
      v_flex()
        .id("ctx-popover-scroll")
        .flex_1()
        .min_h(0)
        .w_full()
        .gap(8)
        .overflow_y_scrollbar()
        .mode("hover")
        .track_scroll(scrollHandle)
        .child(contextSection)
        .child(totalsSection)
        .child(tokensSection)
        .child(messagesSection),
    );
}
