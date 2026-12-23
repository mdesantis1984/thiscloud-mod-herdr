import { div, svg } from "gpui-kit";
import { Scrollbar, h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { formatCompactTokens } from "./composer-model.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

function renderTopMetricCell(label, value, valueColor, t, sz, prominent = false) {
  return v_flex()
    .flex_1()
    .min_w(0)
    .gap(3)
    .child(div().text_size(sz(9.5)).font_semibold().text_color(t.muted).child(label))
    .child(
      div()
        .text_size(prominent ? sz(22) : sz(15))
        .font_semibold()
        .text_color(valueColor ?? t.foreground)
        .child(String(value)),
    );
}

function renderDetailTile(label, value, valueColor, t, sz) {
  return v_flex()
    .flex_1()
    .min_w(0)
    .p(9)
    .gap(3)
    .rounded(8)
    .border(1)
    .border_color(t.border)
    .bg(t.raised ?? t.background)
    .child(div().text_size(sz(9.5)).font_semibold().text_color(t.muted).child(label))
    .child(div().text_size(sz(14)).font_semibold().text_color(valueColor ?? t.foreground).child(String(value)));
}

function renderWellCell(label, value, t, sz) {
  return v_flex()
    .flex_1()
    .min_w(0)
    .gap(2)
    .child(div().text_size(sz(10.5)).text_color(t.muted).child(label))
    .child(div().text_size(sz(12.5)).font_medium().text_color(t.foreground).child(String(value)));
}

function renderSessionInfoRow(id, label, value, copiedField, t, doneColor, onCopy, sz) {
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
        .child(div().text_size(sz(10)).text_color(t.muted).child(label))
        .child(div().w_full().min_w(0).truncate().text_size(sz(11.5)).text_color(t.foreground).child(value || "—")),
    )
    .when(Boolean(value && value !== "—"), (el) =>
      el.child(
        div()
          .id(`ctx-copy-${id}`)
          .size(26)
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
            ).size(15),
          ),
      ),
    );
}

function formatDetailCount(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value >= 1000 ? formatCompactTokens(value) : String(Math.round(value));
}

/**
 * Renders the Context popover matching `gentle-shell-gpui`:
 * - Collapsed (default): compact card with USO / TOKENS USADOS / VENTANA DE CONTEXTO,
 *   progress bar, advice, Compactar ahora, auto-compact toggle, and `▸ Información de la sesión`.
 * - Expanded (`sessionInfoOpen = true`): reveals Totales de la sesión, Desglose de tokens,
 *   Desglose de mensajes, and Conversación inside a true vertical scrollable viewport.
 */
export function renderContextPopover(
  model,
  t,
  {
    fonts = null,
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
  } = {},
) {
  const sz = resolveUiFontScaler(fonts);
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

  const detailCard = (id) =>
    v_flex()
      .id(id)
      .w_full()
      .flex_shrink_0()
      .p(11)
      .gap(9)
      .rounded(10)
      .border(1)
      .border_color(t.border)
      .bg(t.chrome ?? t.background);

  const summaryBlock = v_flex()
    .id("ctx-section-contexto")
    .w_full()
    .flex_shrink_0()
    .gap(10)
    .child(
      h_flex()
        .w_full()
        .gap(12)
        .items_end()
        .child(renderTopMetricCell("USO", model.context.percentLabel, toneColor, t, sz, true))
        .child(renderTopMetricCell("TOKENS USADOS", model.context.usedLabel, t.foreground, t, sz, false))
        .child(renderTopMetricCell("VENTANA DE CONTEXTO", model.context.windowLabel, t.foreground, t, sz, false)),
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
        .text_size(sz(11.2))
        .text_color(t.muted)
        .child(
          model.context.advice
          || "Compactar resume la conversación para liberar contexto. Agrega qué conservar con /compact <instructions>.",
        ),
    )
    .child(
      h_flex()
        .w_full()
        .items_center()
        .child(
          h_flex()
            .id("ctx-compact-now-btn")
            .px(12)
            .py(6)
            .gap(6)
            .items_center()
            .rounded(8)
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
              ).size(15),
            )
            .child(
              div()
                .text_size(sz(12))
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
        .gap(8)
        .items_center()
        .cursor_pointer()
        .when(savingAutoCompact, (el) => el.opacity(0.6))
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => {
          if (!savingAutoCompact) onToggleAutoCompact?.(!model.autoCompactEnabled, cx);
        })
        .child(
          div()
            .size(18)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(5)
            .border(1)
            .border_color(model.autoCompactEnabled ? accentColor : t.border)
            .bg(model.autoCompactEnabled ? accentColor : t.background)
            .text_color(t.background)
            .when(model.autoCompactEnabled, (box) =>
              box.child(svg("mods/thiscloud-gentle-panel/icons/check.svg").size(13)),
            ),
        )
        .child(
          div()
            .flex_1()
            .text_size(sz(11.5))
            .text_color(t.foreground)
            .child("Compactar automáticamente cuando esté casi lleno"),
        ),
    )
    .child(
      h_flex()
        .id("ctx-session-info-toggle")
        .w_full()
        .py(5)
        .gap(6)
        .items_center()
        .justify_center()
        .rounded(6)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => onToggleSessionInfo?.(cx))
        .child(div().text_size(sz(11.5)).text_color(t.muted).child(sessionInfoOpen ? "▾" : "▸"))
        .child(div().text_size(sz(12)).font_medium().text_color(t.foreground).child("Información de la sesión")),
    );

  const totalsSection = detailCard("ctx-section-totals")
    .child(div().text_size(sz(10)).font_semibold().text_color(t.muted).child("TOTALES DE LA SESIÓN"))
    .child(
      h_flex()
        .w_full()
        .gap(8)
        .child(renderDetailTile("TOKENS TOTALES", formatDetailCount(model.totals.totalTokens), t.foreground, t, sz))
        .child(renderDetailTile("COSTO INFORMADO (USD)", model.totals.costUsd, warnColor, t, sz)),
    )
    .child(
      h_flex()
        .w_full()
        .gap(8)
        .child(renderDetailTile("MENSAJES TOTALES", formatDetailCount(model.totals.totalMessages), t.foreground, t, sz))
        .child(renderDetailTile("LLAMADAS A HERRAMIENTAS", formatDetailCount(model.totals.toolCalls), t.foreground, t, sz)),
    );

  const tokensSection = detailCard("ctx-section-tokens")
    .child(div().text_size(sz(10)).font_semibold().text_color(t.muted).child("DESGLOSE DE TOKENS"))
    .child(
      h_flex()
        .w_full()
        .gap(12)
        .child(renderWellCell("Tokens de entrada", formatDetailCount(model.tokenBreakdown.input), t, sz))
        .child(renderWellCell("Tokens de salida", formatDetailCount(model.tokenBreakdown.output), t, sz)),
    )
    .child(
      h_flex()
        .w_full()
        .gap(12)
        .child(renderWellCell("Lectura de caché", formatDetailCount(model.tokenBreakdown.cacheRead), t, sz))
        .child(renderWellCell("Escritura de caché", formatDetailCount(model.tokenBreakdown.cacheWrite), t, sz)),
    );

  const messagesSection = detailCard("ctx-section-messages")
    .child(div().text_size(sz(10)).font_semibold().text_color(t.muted).child("DESGLOSE DE MENSAJES"))
    .child(
      h_flex()
        .w_full()
        .gap(12)
        .child(renderWellCell("Mensajes del usuario", formatDetailCount(model.messageBreakdown.user), t, sz))
        .child(renderWellCell("Mensajes del asistente", formatDetailCount(model.messageBreakdown.assistant), t, sz)),
    )
    .child(
      h_flex()
        .w_full()
        .gap(12)
        .child(renderWellCell("Resultados de herramientas", formatDetailCount(model.messageBreakdown.toolResults), t, sz))
        .child(div().flex_1()),
    );

  const conversationSection = detailCard("ctx-section-conversation")
    .child(div().text_size(sz(10)).font_semibold().text_color(t.muted).child("CONVERSACIÓN"))
    .child(
      v_flex()
        .id("ctx-session-info-body")
        .w_full()
        .gap(2)
        .child(renderSessionInfoRow("conversation", "Conversación", model.sessionInfo.conversation, copiedField, t, doneColor, onCopyField, sz))
        .child(renderSessionInfoRow("project", "Proyecto", model.sessionInfo.project, copiedField, t, doneColor, onCopyField, sz))
        .child(renderSessionInfoRow("backend", "Backend", model.sessionInfo.backend, copiedField, t, doneColor, onCopyField, sz))
        .child(renderSessionInfoRow("model", "Modelo", model.sessionInfo.model, copiedField, t, doneColor, onCopyField, sz))
        .child(renderSessionInfoRow("effort", "Esfuerzo de razonamiento", model.sessionInfo.effort, copiedField, t, doneColor, onCopyField, sz))
        .child(renderSessionInfoRow("sessionId", "ID de la sesión", model.sessionInfo.sessionId, copiedField, t, doneColor, onCopyField, sz))
        .child(renderSessionInfoRow("sessionFile", "Archivo de la sesión", model.sessionInfo.sessionFile, copiedField, t, doneColor, onCopyField, sz)),
    );

  const scrollChildren = sessionInfoOpen
    ? [summaryBlock, totalsSection, tokensSection, messagesSection, conversationSection]
    : [summaryBlock];

  return v_flex()
    .id("thiscloud-context-popover-root")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .size_full()
    .min_h(0)
    .p(14)
    .gap(10)
    .rounded(14)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_lg()
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        onClose?.(cx);
      }
    })
    .child(
      h_flex()
        .w_full()
        .flex_shrink_0()
        .items_center()
        .gap(7)
        .text_color(t.muted)
        .child(svg("mods/thiscloud-gentle-panel/icons/gauge.svg").size(17))
        .child(div().flex_1().text_size(sz(13.5)).font_medium().text_color(t.foreground).child("Contexto"))
        .child(
          div()
            .id("ctx-popover-close")
            .min_w(22)
            .min_h(22)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(5)
            .cursor_pointer()
            .text_size(sz(11.5))
            .text_color(t.muted)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip("Cerrar (Esc)")
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onClose?.(cx))
            .child("✕"),
        ),
    )
    .child(
      v_flex()
        .relative()
        .flex_1()
        .min_h(0)
        .w_full()
        .child(
          v_flex()
            .id("ctx-popover-scroll")
            .size_full()
            .gap(10)
            .when(sessionInfoOpen, (el) => el.pr(6))
            .overflow_y_scroll()
            .track_scroll(scrollHandle)
            .children(scrollChildren),
        )
        .when(sessionInfoOpen, (el) =>
          el.child(Scrollbar.vertical("ctx-popover-scroll").mode("hover").absolute().inset_0()),
        ),
    );
}
