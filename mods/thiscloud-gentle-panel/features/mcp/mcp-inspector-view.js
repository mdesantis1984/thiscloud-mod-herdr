import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import {
  MCP_EXPOSURE_OPTIONS,
  MCP_PROTOCOL_OPTIONS,
  MCP_TIMEOUT_PRESETS,
  buildMcpInspectorModel,
} from "./mcp-model.js";
import {
  GENTLE_MONO_FONT_STACK,
  renderGentleBadge,
  renderGentlePillButton,
  renderGentleSurfaceCard,
  renderGentleWindowShell,
} from "../../shared/ui/gentle-window-kit.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

const MAX_RENDERED_TOOLS = 120;

function withAlpha(color, alphaHex) {
  if (typeof color !== "string") return `#f4a1b5${alphaHex}`;
  const clean = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return `${clean}${alphaHex}`;
  if (/^#[0-9a-fA-F]{8}$/.test(clean)) return `${clean.slice(0, 7)}${alphaHex}`;
  return clean;
}

function stateBadgeProps(state) {
  if (state === "ready" || state === "connected") return { label: "Conectado", tone: "done" };
  if (state === "connecting" || state === "starting") return { label: "Conectando…", tone: "warning" };
  if (state === "needs-auth") return { label: "Requiere login OAuth", tone: "warning" };
  if (state === "disconnected") return { label: "Desconectado", tone: "warning" };
  if (state === "error" || state === "failed") return { label: "Error", tone: "danger" };
  return { label: "Deshabilitado", tone: "muted" };
}

/**
 * Floating Gentle GPUI window (`frame: "none"`) for full per-session Pi MCP
 * configuration: server switcher sidebar, enable/disable, exposure mode,
 * protocol (`auto` / `2026-07-28`), timeout, description, `toolExposure`
 * exact/glob rules manager, searchable tools list with 1-click per-tool
 * overrides, reconnect, and OAuth login/logout.
 */
export function renderMcpInspectorWindow(modal, allServers, t, callbacks = {}) {
  const {
    fonts = null,
    onSelectServer,
    onToggleEnabled,
    onSelectExposure,
    onSelectProtocol,
    onApplyTimeout,
    onApplyDescription,
    onSelectNewRuleExposure,
    onAddToolRule,
    onUpdateToolRule,
    onRemoveToolRule,
    onSetSingleToolExposure,
    onReconnect,
    onLogin,
    onLogout,
    onResetServer,
    onToggleAutoCodemode,
    onRefresh,
    onClose,
  } = callbacks;

  const activeFonts = fonts ?? modal?.fonts ?? null;
  const sz = resolveUiFontScaler(activeFonts);
  const doneColor = resolveDoneColor(t);
  const warnColor = t.working ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";
  const accentColor = t.accent ?? t.foreground;
  const monoFont = activeFonts?.monoFont ?? GENTLE_MONO_FONT_STACK[0];
  const stop = (_e, cx) => cx.stop_propagation();

  const selectedServer = allServers.find((s) => s.name === modal.serverName) ?? allServers[0] ?? null;
  const inspector = buildMcpInspectorModel(selectedServer, { toolSearch: modal.toolSearch });
  const canEdit = Boolean(modal.hasLiveControl && selectedServer && !selectedServer.readOnly);

  const sidebar = v_flex()
    .w_full()
    .flex_1()
    .min_h(0)
    .p(10)
    .gap(6)
    .overflow_y_scrollbar()
    .mode("hover")
    .track_scroll(modal.sidebarScroll)
    .child(
      div()
        .px(6)
        .py(2)
        .text_size(sz(10))
        .font_semibold()
        .text_color(t.dim)
        .child(`SERVIDORES (${allServers.length})`),
    )
    .children(
      allServers.map((srv, idx) => {
        const active = selectedServer?.name === srv.name;
        const dotColor = srv.state === "ready"
          ? doneColor
          : (srv.state === "error" || srv.state === "failed")
            ? failColor
            : (srv.state === "connecting" || srv.state === "needs-auth" || srv.state === "disconnected")
              ? warnColor
              : t.dim;
        return h_flex()
          .id(`mcp-insp-nav-${idx}`)
          .w_full()
          .px(8)
          .py(6)
          .gap(7)
          .rounded(7)
          .items_center()
          .cursor_pointer()
          .bg(active ? withAlpha(accentColor, "22") : "#00000000")
          .border(1)
          .border_color(active ? withAlpha(accentColor, "55") : "#00000000")
          .hover((s) => s.bg(t.hover))
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            onSelectServer(srv.name, cx);
          })
          .child(div().size(6).rounded_full().bg(dotColor).flex_none())
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(1)
              .child(
                div()
                  .truncate()
                  .text_size(sz(11.5))
                  .font_medium()
                  .text_color(srv.enabled ? t.foreground : t.dim)
                  .child(srv.name),
              )
              .child(
                div()
                  .truncate()
                  .text_size(sz(9.5))
                  .text_color(t.dim)
                  .child(`${srv.exposure}${srv.hasSessionOverride ? " · sesión" : ""}`),
              ),
          );
      }),
    );

  const content = !inspector
    ? v_flex()
        .flex_1()
        .items_center()
        .justify_center()
        .p(24)
        .child(div().text_size(sz(13)).text_color(t.muted).child("No hay servidores MCP disponibles en esta sesión."))
    : (() => {
        const srv = inspector.server;
        const badge = stateBadgeProps(srv.state);
        const visibleTools = inspector.filteredTools.slice(0, MAX_RENDERED_TOOLS);
        const hiddenToolsCount = Math.max(0, inspector.filteredTools.length - visibleTools.length);

        return v_flex()
          .flex_1()
          .min_h(0)
          .w_full()
          .px(22)
          .py(18)
          .gap(14)
          .overflow_y_scrollbar()
          .mode("hover")
          .track_scroll(modal.contentScroll)
          // Server title + status pills + quick runtime actions
          .child(
            v_flex()
              .w_full()
              .gap(8)
              .child(
                h_flex()
                  .w_full()
                  .items_center()
                  .justify_between()
                  .gap(10)
                  .flex_wrap()
                  .child(
                    h_flex()
                      .items_center()
                      .gap(8)
                      .flex_wrap()
                      .child(div().text_size(sz(17)).font_semibold().text_color(t.foreground).child(srv.name))
                      .child(renderGentleBadge(badge, t, activeFonts))
                      .child(renderGentleBadge({ label: srv.sourceLabel, tone: "muted" }, t, activeFonts))
                      .when(Boolean(srv.transport), (el) =>
                        el.child(renderGentleBadge({ label: srv.transport, tone: "muted", mono: true }, t, activeFonts)),
                      )
                      .when(srv.hasSessionOverride, (el) =>
                        el.child(renderGentleBadge({ label: "Override de sesión", tone: "accent" }, t, activeFonts)),
                      )
                      .when(srv.hasResources, (el) =>
                        el.child(renderGentleBadge({ label: "Recursos MCP", tone: "done" }, t, activeFonts)),
                      ),
                  )
                  .child(
                    h_flex()
                      .items_center()
                      .gap(6)
                      .when(inspector.canReconnect, (el) =>
                        el.child(
                          renderGentlePillButton(
                            {
                              id: "mcp-insp-reconnect",
                              label: modal.busy ? "Aplicando…" : "Reconectar",
                              disabled: modal.busy,
                              onClick: (_e, cx) => onReconnect(srv, cx),
                            },
                            t,
                            activeFonts,
                          ),
                        ),
                      )
                      .when(inspector.canLogin, (el) =>
                        el.child(
                          renderGentlePillButton(
                            {
                              id: "mcp-insp-login",
                              label: srv.state === "needs-auth" ? "Iniciar sesión OAuth" : "OAuth Login",
                              tone: srv.state === "needs-auth" ? "accent" : "default",
                              disabled: modal.busy,
                              onClick: (_e, cx) => onLogin(srv, cx),
                            },
                            t,
                            activeFonts,
                          ),
                        ),
                      )
                      .when(inspector.canLogout, (el) =>
                        el.child(
                          renderGentlePillButton(
                            {
                              id: "mcp-insp-logout",
                              label: "Cerrar OAuth",
                              disabled: modal.busy,
                              onClick: (_e, cx) => onLogout(srv, cx),
                            },
                            t,
                            activeFonts,
                          ),
                        ),
                      )
                      .when(inspector.canReset, (el) =>
                        el.child(
                          renderGentlePillButton(
                            {
                              id: "mcp-insp-reset",
                              label: "Restablecer defaults",
                              disabled: modal.busy,
                              onClick: (_e, cx) => onResetServer(srv, cx),
                            },
                            t,
                            activeFonts,
                          ),
                        ),
                      ),
                  ),
              )
              .when(Boolean(modal.errorMessage), (el) =>
                el.child(
                  div()
                    .w_full()
                    .px(10)
                    .py(7)
                    .rounded(7)
                    .border(1)
                    .border_color(withAlpha(failColor, "66"))
                    .bg(withAlpha(failColor, "16"))
                    .text_size(sz(11.5))
                    .text_color(failColor)
                    .child(modal.errorMessage),
                ),
              )
              .when(Boolean(modal.statusMessage) && !modal.errorMessage, (el) =>
                el.child(
                  div()
                    .w_full()
                    .px(10)
                    .py(6)
                    .rounded(7)
                    .bg(withAlpha(doneColor, "18"))
                    .text_size(sz(11.5))
                    .text_color(doneColor)
                    .child(modal.statusMessage),
                ),
              )
              .when(Boolean(srv.error), (el) =>
                el.child(
                  div()
                    .w_full()
                    .px(10)
                    .py(7)
                    .rounded(7)
                    .border(1)
                    .border_color(withAlpha(failColor, "55"))
                    .bg(withAlpha(failColor, "14"))
                    .text_size(sz(11))
                    .text_color(failColor)
                    .child(`Último error de conexión: ${srv.error}`),
                ),
              )
              .when(Boolean(srv.instructions), (el) =>
                el.child(
                  div()
                    .w_full()
                    .px(10)
                    .py(7)
                    .rounded(7)
                    .border(1)
                    .border_color(t.border)
                    .bg(t.chrome ?? t.background)
                    .text_size(sz(11))
                    .text_color(t.muted)
                    .child(`Instrucciones del servidor: ${srv.instructions}`),
                ),
              ),
          )
          // Card 1: Session activation & Exposure mode
          .child(
            renderGentleSurfaceCard(
              {
                title: "Estado y exposición en esta sesión",
                subtitle: "Solo afecta a esta sesión activa de Pi. Nunca modifica mcp.json global ni del proyecto.",
                children: [
                  h_flex()
                    .w_full()
                    .items_center()
                    .justify_between()
                    .pb(8)
                    .border_b(1)
                    .border_color(t.border)
                    .child(
                      v_flex()
                        .gap(2)
                        .child(div().text_size(sz(12.5)).font_medium().text_color(t.foreground).child("Habilitar servidor en esta sesión"))
                        .child(
                          div()
                            .text_size(sz(11))
                            .text_color(t.muted)
                            .child(
                              srv.defaultEnabled
                                ? "Por defecto en mcp.json: habilitado"
                                : "Por defecto en mcp.json / catálogo: deshabilitado",
                            ),
                        ),
                    )
                    .child(
                      renderGentlePillButton(
                        {
                          id: "mcp-insp-toggle-enabled",
                          label: srv.enabled ? "Habilitado · Deshabilitar" : "Deshabilitado · Habilitar",
                          tone: srv.enabled ? "done" : "accent",
                          disabled: !canEdit || modal.busy,
                          onClick: (_e, cx) => onToggleEnabled(srv, !srv.enabled, cx),
                        },
                        t,
                        activeFonts,
                      ),
                    ),
                  v_flex()
                    .w_full()
                    .gap(6)
                    .pt(6)
                    .child(div().text_size(sz(11.5)).font_semibold().text_color(t.foreground).child("Modo de exposición por defecto (`exposure`)"))
                    .child(
                      v_flex()
                        .w_full()
                        .gap(5)
                        .children(
                          MCP_EXPOSURE_OPTIONS.map((opt) => {
                            const selected = srv.exposure === opt.id;
                            const isDefault = srv.defaultExposure === opt.id;
                            return h_flex()
                              .id(`mcp-insp-exp-${opt.id}`)
                              .w_full()
                              .px(10)
                              .py(7)
                              .gap(10)
                              .rounded(8)
                              .items_center()
                              .border(1)
                              .border_color(selected ? accentColor : t.border)
                              .bg(selected ? withAlpha(accentColor, "1d") : t.background)
                              .when(canEdit && !modal.busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
                              .on_mouse_down("left", stop)
                              .on_click((_e, cx) => {
                                cx.stop_propagation();
                                if (canEdit && !modal.busy && !selected) {
                                  onSelectExposure(srv, opt.id, cx);
                                }
                              })
                              .child(
                                div()
                                  .size(12)
                                  .rounded_full()
                                  .border(2)
                                  .border_color(selected ? accentColor : t.dim)
                                  .bg(selected ? accentColor : "#00000000")
                                  .flex_none(),
                              )
                              .child(
                                v_flex()
                                  .flex_1()
                                  .min_w(0)
                                  .gap(1)
                                  .child(
                                    h_flex()
                                      .gap(6)
                                      .items_center()
                                      .child(div().text_size(sz(12)).font_semibold().text_color(t.foreground).child(opt.label))
                                      .child(div().font_family(monoFont).text_size(sz(10.5)).text_color(t.dim).child(opt.id))
                                      .when(isDefault, (el) => el.child(renderGentleBadge({ label: "default", tone: "muted" }, t, activeFonts))),
                                  )
                                  .child(div().text_size(sz(11)).text_color(t.muted).child(opt.description)),
                              );
                          }),
                        ),
                    ),
                ],
              },
              t,
              activeFonts,
            ),
          )
          // Card 2: Protocol, Timeout & Description
          .child(
            renderGentleSurfaceCard(
              {
                title: "Protocolo, Timeout y Descripción",
                subtitle: "Parámetros nativos de Pi (mcp.schema.json) aplicables para esta sesión.",
                children: [
                  // Protocol selector
                  v_flex()
                    .w_full()
                    .gap(5)
                    .child(div().text_size(sz(11.5)).font_semibold().text_color(t.foreground).child("Revisión de protocolo MCP (`protocol`)"))
                    .child(
                      h_flex()
                        .w_full()
                        .gap(6)
                        .children(
                          MCP_PROTOCOL_OPTIONS.map((opt) => {
                            const selected = srv.protocol === opt.id;
                            return v_flex()
                              .id(`mcp-insp-proto-${opt.id}`)
                              .flex_1()
                              .px(10)
                              .py(7)
                              .gap(2)
                              .rounded(8)
                              .border(1)
                              .border_color(selected ? accentColor : t.border)
                              .bg(selected ? withAlpha(accentColor, "1d") : t.background)
                              .when(canEdit && !modal.busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
                              .on_mouse_down("left", stop)
                              .on_click((_e, cx) => {
                                cx.stop_propagation();
                                if (canEdit && !modal.busy && !selected) {
                                  onSelectProtocol(srv, opt.id, cx);
                                }
                              })
                              .child(div().text_size(sz(12)).font_semibold().text_color(t.foreground).child(opt.label))
                              .child(div().text_size(sz(10.5)).text_color(t.muted).child(opt.description));
                          }),
                        ),
                    ),
                  // Timeout presets + custom input
                  v_flex()
                    .w_full()
                    .gap(5)
                    .pt(6)
                    .border_t(1)
                    .border_color(t.border)
                    .child(
                      div()
                        .text_size(sz(11.5))
                        .font_semibold()
                        .text_color(t.foreground)
                        .child(`Timeout por request (\`timeout\`) — actual: ${srv.timeout}s`),
                    )
                    .child(
                      h_flex()
                        .w_full()
                        .gap(5)
                        .items_center()
                        .flex_wrap()
                        .children(
                          MCP_TIMEOUT_PRESETS.map((sec) => {
                            const selected = srv.timeout === sec;
                            return div()
                              .id(`mcp-insp-timeout-${sec}`)
                              .px(8)
                              .py(4)
                              .rounded(6)
                              .border(1)
                              .border_color(selected ? accentColor : t.border)
                              .bg(selected ? withAlpha(accentColor, "22") : t.background)
                              .text_size(sz(11))
                              .font_medium()
                              .text_color(selected ? t.foreground : t.muted)
                              .when(canEdit && !modal.busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
                              .on_mouse_down("left", stop)
                              .on_click((_e, cx) => {
                                cx.stop_propagation();
                                if (canEdit && !modal.busy) onApplyTimeout(srv, String(sec), cx);
                              })
                              .child(`${sec}s`);
                          }),
                        )
                        .child(
                          h_flex()
                            .w(88)
                            .min_h(26)
                            .py(2)
                            .px(7)
                            .items_center()
                            .rounded(6)
                            .border(1)
                            .border_color(t.border)
                            .bg(t.background)
                            .on_mouse_down("left", stop)
                            .child(
                              Input.new(modal.timeoutInput)
                                .flex_1()
                                .min_w(0)
                                .text_size(sz(11.5))
                                .text_color(t.foreground)
                                .when(Boolean(activeFonts?.uiFont), (inp) => inp.font_family(activeFonts.uiFont)),
                            ),
                        )
                        .child(
                          renderGentlePillButton(
                            {
                              id: "mcp-insp-timeout-save",
                              label: "Aplicar",
                              disabled: !canEdit || modal.busy,
                              onClick: (_e, cx) => onApplyTimeout(srv, modal.timeoutInput.value(), cx),
                            },
                            t,
                            activeFonts,
                          ),
                        ),
                    ),
                  // Description input
                  v_flex()
                    .w_full()
                    .gap(5)
                    .pt(6)
                    .border_t(1)
                    .border_color(t.border)
                    .child(
                      div()
                        .text_size(sz(11.5))
                        .font_semibold()
                        .text_color(t.foreground)
                        .child("Descripción (`description`, usada en prompt, tool_search y describeNamespace)"),
                    )
                    .child(
                      h_flex()
                        .w_full()
                        .gap(6)
                        .items_center()
                        .child(
                          h_flex()
                            .flex_1()
                            .min_h(28)
                            .py(2)
                            .px(8)
                            .items_center()
                            .rounded(6)
                            .border(1)
                            .border_color(t.border)
                            .bg(t.background)
                            .on_mouse_down("left", stop)
                            .child(
                              Input.new(modal.descriptionInput)
                                .flex_1()
                                .min_w(0)
                                .text_size(sz(11.5))
                                .text_color(t.foreground)
                                .when(Boolean(activeFonts?.uiFont), (inp) => inp.font_family(activeFonts.uiFont)),
                            ),
                        )
                        .child(
                          renderGentlePillButton(
                            {
                              id: "mcp-insp-desc-save",
                              label: "Guardar",
                              disabled: !canEdit || modal.busy,
                              onClick: (_e, cx) => onApplyDescription(srv, modal.descriptionInput.value(), cx),
                            },
                            t,
                            activeFonts,
                          ),
                        ),
                    ),
                ],
              },
              t,
              activeFonts,
            ),
          )
          // Card 3: toolExposure rules (exact names and * glob patterns)
          .child(
            renderGentleSurfaceCard(
              {
                title: `Reglas \`toolExposure\` (${inspector.rules.length})`,
                subtitle: "Sobrescribe la exposición para nombres exactos o patrones glob con `*` (ej. `search_code`, `get_*`, `delete_*`). El nombre exacto tiene prioridad sobre los patrones.",
                children: [
                  // Existing rules
                  inspector.rules.length === 0
                    ? div().text_size(sz(11)).text_color(t.dim).child("Sin reglas individuales: todas las herramientas heredan la exposición del servidor.")
                    : v_flex()
                        .w_full()
                        .gap(5)
                        .children(
                          inspector.rules.map((rule, rIdx) =>
                            h_flex()
                              .id(`mcp-insp-rule-${rIdx}`)
                              .w_full()
                              .px(8)
                              .py(5)
                              .gap(8)
                              .rounded(7)
                              .items_center()
                              .border(1)
                              .border_color(t.border)
                              .bg(t.background)
                              .child(
                                div()
                                  .flex_1()
                                  .min_w(0)
                                  .truncate()
                                  .font_family(monoFont)
                                  .text_size(sz(11.5))
                                  .text_color(t.foreground)
                                  .child(rule.pattern),
                              )
                              .child(
                                h_flex()
                                  .gap(3)
                                  .children(
                                    MCP_EXPOSURE_OPTIONS.map((opt) => {
                                      const sel = rule.exposure === opt.id;
                                      return div()
                                        .id(`mcp-insp-rule-${rIdx}-${opt.id}`)
                                        .px(5)
                                        .py(2)
                                        .rounded(4)
                                        .border(1)
                                        .border_color(sel ? accentColor : t.border)
                                        .bg(sel ? withAlpha(accentColor, "24") : "#00000000")
                                        .text_size(sz(9.5))
                                        .font_medium()
                                        .text_color(sel ? t.foreground : t.muted)
                                        .when(canEdit && !modal.busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
                                        .on_mouse_down("left", stop)
                                        .on_click((_e, cx) => {
                                          cx.stop_propagation();
                                          if (canEdit && !modal.busy && !sel) {
                                            onUpdateToolRule(srv, rule.pattern, opt.id, cx);
                                          }
                                        })
                                        .child(opt.shortLabel);
                                    }),
                                  ),
                              )
                              .when(canEdit, (el) =>
                                el.child(
                                  div()
                                    .id(`mcp-insp-rule-del-${rIdx}`)
                                    .px(6)
                                    .py(2)
                                    .rounded(4)
                                    .cursor_pointer()
                                    .text_size(sz(11))
                                    .text_color(t.muted)
                                    .hover((s) => s.bg(withAlpha(failColor, "22")).text_color(failColor))
                                    .tooltip("Eliminar regla")
                                    .on_mouse_down("left", stop)
                                    .on_click((_e, cx) => {
                                      cx.stop_propagation();
                                      if (!modal.busy) onRemoveToolRule(srv, rule.pattern, cx);
                                    })
                                    .child("✕"),
                                ),
                              ),
                          ),
                        ),
                  // Add new rule form
                  canEdit
                    ? h_flex()
                        .w_full()
                        .pt(6)
                        .gap(6)
                        .items_center()
                        .flex_wrap()
                        .border_t(1)
                        .border_color(t.border)
                        .child(
                          h_flex()
                            .flex_1()
                            .min_w(160)
                            .min_h(28)
                            .py(2)
                            .px(8)
                            .items_center()
                            .rounded(6)
                            .border(1)
                            .border_color(t.border)
                            .bg(t.background)
                            .on_mouse_down("left", stop)
                            .child(
                              Input.new(modal.rulePatternInput)
                                .flex_1()
                                .min_w(0)
                                .text_size(sz(11.5))
                                .text_color(t.foreground)
                                .when(Boolean(activeFonts?.uiFont), (inp) => inp.font_family(activeFonts.uiFont)),
                            ),
                        )
                        .child(
                          h_flex()
                            .gap(3)
                            .children(
                              MCP_EXPOSURE_OPTIONS.map((opt) => {
                                const sel = modal.newRuleExposure === opt.id;
                                return div()
                                  .id(`mcp-insp-newrule-exp-${opt.id}`)
                                  .px(6)
                                  .py(4)
                                  .rounded(5)
                                  .cursor_pointer()
                                  .border(1)
                                  .border_color(sel ? accentColor : t.border)
                                  .bg(sel ? withAlpha(accentColor, "24") : t.background)
                                  .text_size(sz(10))
                                  .font_medium()
                                  .text_color(sel ? t.foreground : t.muted)
                                  .hover((s) => s.bg(t.hover))
                                  .on_mouse_down("left", stop)
                                  .on_click((_e, cx) => {
                                    cx.stop_propagation();
                                    onSelectNewRuleExposure(opt.id, cx);
                                  })
                                  .child(opt.shortLabel);
                              }),
                            ),
                        )
                        .child(
                          renderGentlePillButton(
                            {
                              id: "mcp-insp-add-rule",
                              label: "Agregar regla",
                              tone: "accent",
                              disabled: modal.busy,
                              onClick: (_e, cx) => onAddToolRule(srv, modal.rulePatternInput.value(), modal.newRuleExposure, cx),
                            },
                            t,
                            activeFonts,
                          ),
                        )
                    : div(),
                ],
              },
              t,
              activeFonts,
            ),
          )
          // Card 4: Searchable Tools catalog with 1-click per-tool exposure override
          .child(
            renderGentleSurfaceCard(
              {
                title: `Herramientas del servidor (${inspector.allToolsCount})`,
                subtitle: "Inspeccioná cada tool ofrecida por el servidor y ajustá su exposición puntual en esta sesión.",
                children: [
                  h_flex()
                    .w_full()
                    .min_h(28)
                    .py(2)
                    .px(8)
                    .items_center()
                    .rounded(6)
                    .border(1)
                    .border_color(t.border)
                    .bg(t.background)
                    .on_mouse_down("left", stop)
                    .child(
                      Input.new(modal.toolSearchInput)
                        .flex_1()
                        .min_w(0)
                        .text_size(sz(11.5))
                        .text_color(t.foreground)
                        .when(Boolean(activeFonts?.uiFont), (inp) => inp.font_family(activeFonts.uiFont)),
                    ),
                  !inspector.hasTools
                    ? div()
                        .py(6)
                        .text_size(sz(11.5))
                        .text_color(t.dim)
                        .child(
                          srv.enabled
                            ? "El servidor todavía no anunció herramientas o está conectando."
                            : "Habilitá el servidor en esta sesión para conectar e inspeccionar sus herramientas.",
                        )
                    : inspector.filteredTools.length === 0
                      ? div().py(6).text_size(sz(11.5)).text_color(t.dim).child("Ninguna herramienta coincide con la búsqueda.")
                      : v_flex()
                          .w_full()
                          .gap(5)
                          .children(
                            visibleTools.map((tool, tIdx) => {
                              const hasExactOverride = Object.prototype.hasOwnProperty.call(srv.toolExposure ?? {}, tool.name);
                              return v_flex()
                                .id(`mcp-insp-tool-${tIdx}`)
                                .w_full()
                                .px(9)
                                .py(7)
                                .gap(5)
                                .rounded(7)
                                .border(1)
                                .border_color(tool.isToolOverride ? withAlpha(accentColor, "55") : t.border)
                                .bg(t.background)
                                .child(
                                  h_flex()
                                    .w_full()
                                    .items_center()
                                    .justify_between()
                                    .gap(8)
                                    .flex_wrap()
                                    .child(
                                      h_flex()
                                        .items_center()
                                        .gap(5)
                                        .flex_wrap()
                                        .child(
                                          div()
                                            .font_family(monoFont)
                                            .text_size(sz(11.5))
                                            .font_semibold()
                                            .text_color(t.foreground)
                                            .child(tool.name),
                                        )
                                        .when(tool.demoted, (el) =>
                                          el.child(renderGentleBadge({ label: "demoted→codemode", tone: "warning" }, t, activeFonts)),
                                        )
                                        .when(tool.annotations?.readOnly, (el) =>
                                          el.child(renderGentleBadge({ label: "read-only", tone: "done" }, t, activeFonts)),
                                        )
                                        .when(tool.annotations?.destructive, (el) =>
                                          el.child(renderGentleBadge({ label: "destructiva", tone: "danger" }, t, activeFonts)),
                                        )
                                        .when(tool.isToolOverride && tool.matchedPattern && tool.matchedPattern !== tool.name, (el) =>
                                          el.child(renderGentleBadge({ label: `patrón ${tool.matchedPattern}`, tone: "accent", mono: true }, t, activeFonts)),
                                        ),
                                    )
                                    .child(
                                      h_flex()
                                        .gap(3)
                                        .when(canEdit, (el) =>
                                          el.child(
                                            div()
                                              .id(`mcp-insp-tool-${tIdx}-inherit`)
                                              .px(5)
                                              .py(2)
                                              .rounded(4)
                                              .border(1)
                                              .border_color(!hasExactOverride ? accentColor : t.border)
                                              .bg(!hasExactOverride ? withAlpha(accentColor, "20") : "#00000000")
                                              .text_size(sz(9.5))
                                              .text_color(!hasExactOverride ? t.foreground : t.muted)
                                              .cursor_pointer()
                                              .hover((s) => s.bg(t.hover))
                                              .tooltip("Heredar la exposición del servidor o patrón")
                                              .on_mouse_down("left", stop)
                                              .on_click((_e, cx) => {
                                                cx.stop_propagation();
                                                if (!modal.busy && hasExactOverride) {
                                                  onSetSingleToolExposure(srv, tool.name, null, cx);
                                                }
                                              })
                                              .child("heredar"),
                                          ),
                                        )
                                        .children(
                                          MCP_EXPOSURE_OPTIONS.map((opt) => {
                                            const isActive = tool.effectiveExposure === opt.id;
                                            const isExact = hasExactOverride && srv.toolExposure[tool.name] === opt.id;
                                            return div()
                                              .id(`mcp-insp-tool-${tIdx}-${opt.id}`)
                                              .px(5)
                                              .py(2)
                                              .rounded(4)
                                              .border(1)
                                              .border_color(isExact ? accentColor : (isActive ? withAlpha(doneColor, "66") : t.border))
                                              .bg(isExact ? withAlpha(accentColor, "28") : (isActive ? withAlpha(doneColor, "18") : "#00000000"))
                                              .text_size(sz(9.5))
                                              .font_medium()
                                              .text_color(isExact || isActive ? t.foreground : t.muted)
                                              .when(canEdit && !modal.busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
                                              .on_mouse_down("left", stop)
                                              .on_click((_e, cx) => {
                                                cx.stop_propagation();
                                                if (canEdit && !modal.busy && !isExact) {
                                                  onSetSingleToolExposure(srv, tool.name, opt.id, cx);
                                                }
                                              })
                                              .child(opt.shortLabel);
                                          }),
                                        ),
                                    ),
                                )
                                .when(Boolean(tool.description), (el) =>
                                  el.child(div().text_size(sz(10.5)).text_color(t.muted).child(tool.description)),
                                );
                            }),
                          )
                          .when(hiddenToolsCount > 0, (el) =>
                            el.child(
                              div()
                                .pt(4)
                                .text_size(sz(10.5))
                                .text_color(t.dim)
                                .child(`Mostrando ${visibleTools.length} de ${inspector.filteredTools.length} herramientas. Usá el buscador para filtrar.`),
                            ),
                          ),
                ],
              },
              t,
              activeFonts,
            ),
          );
      })();

  const headerActions = modal.hasLiveControl
    ? renderGentlePillButton(
        {
          id: "mcp-insp-auto-codemode",
          label: `Auto-codemode: ${modal.autoEnableCodemode ? "ON" : "OFF"}`,
          tone: modal.autoEnableCodemode ? "done" : "default",
          disabled: modal.busy,
          onClick: (_e, cx) => onToggleAutoCodemode(!modal.autoEnableCodemode, cx),
        },
        t,
        activeFonts,
      )
    : null;

  return renderGentleWindowShell(
    {
      id: "thiscloud-mcp-inspector-window",
      title: "Configuración MCP por sesión",
      subtitle: selectedServer ? `${selectedServer.name} · Pi MCP` : "Servidores MCP",
      fonts: activeFonts,
      sidebar,
      sidebarWidth: 214,
      headerActions,
      width: modal.width,
      height: modal.height,
      focusHandle: modal.focus,
      onRefresh: (_e, cx) => onRefresh(cx),
      onClose: (_e, cx) => onClose(cx),
      content,
    },
    t,
  );
}
