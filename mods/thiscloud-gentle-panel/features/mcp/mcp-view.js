import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import {
  MCP_EXPOSURE_OPTIONS,
  MCP_SCOPE_MODES,
  MCP_SOURCE_FILTERS,
  buildMcpServersCardModel,
} from "./mcp-model.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

function withAlpha(color, alphaHex) {
  if (typeof color !== "string") return `#f4a1b5${alphaHex}`;
  const clean = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return `${clean}${alphaHex}`;
  if (/^#[0-9a-fA-F]{8}$/.test(clean)) return `${clean.slice(0, 7)}${alphaHex}`;
  return clean;
}

/**
 * Renders Card 6 (`MCP Servers`) natively in GPUI with full per-session Pi MCP
 * controls (enable/disable switch, exposure mode selector, reconnect, OAuth
 * login/logout, autoEnableCodemode toggle, source/status filters, and button
 * to open the floating MCP Config & Tools Inspector).
 */
export function renderMcpServersCard(
  companion,
  fallbackServers,
  t,
  {
    fonts = null,
    collapsed = false,
    showDisabled = false,
    mcpState = null,
    scopeMode = "session",
    filter = "all",
    search = "",
    searchInput = null,
    expandedServer = null,
    busyServer = null,
    statusMessage = null,
    errorMessage = null,
    onToggle = () => {},
    onToggleDisabled = () => {},
    onSelectScopeMode = () => {},
    onSelectFilter = () => {},
    onToggleExpandServer = () => {},
    onToggleServerEnabled = () => {},
    onToggleServerGlobal = () => {},
    onSetServerExposure = () => {},
    onReconnectServer = () => {},
    onReauthServer = () => {},
    onLoginServer = () => {},
    onLogoutServer = () => {},
    onResetServer = () => {},
    onResetAll = () => {},
    onToggleAutoCodemode = () => {},
    onRefresh = () => {},
    onOpenInspector = () => {},
  },
) {
  const sz = resolveUiFontScaler(fonts);
  const model = buildMcpServersCardModel(companion, fallbackServers, {
    showDisabled,
    mcpState,
    scopeMode,
    filter,
    search,
  });
  const isGlobalMode = model.scopeMode === "global";
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";
  const accentColor = t.accent ?? t.foreground;
  const stop = (_e, cx) => cx.stop_propagation();

  const toneColor = (tone) => {
    if (tone === "done") return doneColor;
    if (tone === "working") return activeColor;
    if (tone === "blocked") return failColor;
    if (tone === "accent") return accentColor;
    return t.dim;
  };

  const renderBadge = (text, color, bgAlpha = "1e") =>
    div()
      .px(5)
      .py(1)
      .rounded(999)
      .bg(withAlpha(color, bgAlpha))
      .text_size(sz(9.5, 7.5))
      .font_medium()
      .text_color(color)
      .flex_none()
      .child(text);

  const renderToggleSwitch = (id, checked, disabled, onClick, tooltipText) =>
    div()
      .id(id)
      .w(28)
      .h(15)
      .p(1.5)
      .rounded(999)
      .flex()
      .items_center()
      .when(checked, (el) => el.justify_end().bg(doneColor))
      .when(!checked, (el) => el.justify_start().bg(t.border))
      .when(!disabled, (el) => el.cursor_pointer())
      .when(disabled, (el) => el.opacity(0.45))
      .flex_none()
      .tooltip(tooltipText)
      .on_mouse_down("left", stop)
      .on_click((e, cx) => {
        cx.stop_propagation();
        if (!disabled) onClick(e, cx);
      })
      .child(div().size(12).rounded_full().bg(t.background));

  const header = h_flex()
    .id("card-mcp-header")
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
    .when(model.hasLiveControl, (el) =>
      el.child(
        renderBadge(
          isGlobalMode ? "global" : "por sesión",
          isGlobalMode ? activeColor : accentColor,
          "20",
        ),
      ),
    )
    .child(div().flex_1().h(1).mx(3).bg(t.border))
    .child(
      div()
        .text_size(sz(10.5))
        .font_medium()
        .text_color(model.totalActiveCount > 0 ? doneColor : t.muted)
        .flex_none()
        .child(model.countLabel),
    )
    .when(model.hasLiveControl, (el) =>
      el.child(
        div()
          .id("mcp-refresh-btn")
          .px(5)
          .py(1.5)
          .rounded(5)
          .cursor_pointer()
          .text_size(sz(11))
          .text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Refrescar catálogo, recargar API keys y reconectar servidores con error")
          .on_mouse_down("left", stop)
          .on_click((e, cx) => {
            cx.stop_propagation();
            onRefresh(e, cx);
          })
          .child("↻"),
      ),
    );

  const visibleFilters = isGlobalMode
    ? MCP_SOURCE_FILTERS.filter((tab) => tab.id !== "overrides")
    : MCP_SOURCE_FILTERS;

  const renderControlsStrip = () =>
    v_flex()
      .w_full()
      .gap(6)
      .pb(4)
      .border_b(1)
      .border_color(t.border)
      // Scope segmented selector: Esta sesión | Global
      .when(model.hasLiveControl && model.globalTotalCount > 0, (el) =>
        el.child(
          h_flex()
            .w_full()
            .p(2)
            .gap(3)
            .rounded(7)
            .border(1)
            .border_color(t.border)
            .bg(t.chrome ?? t.background)
            .children(
              MCP_SCOPE_MODES.map((mode) => {
                const selected = model.scopeMode === mode.id;
                const modeColor = mode.id === "global" ? activeColor : accentColor;
                const labelText = mode.id === "global"
                  ? `${mode.label} (${model.globalEnabledCount}/${model.globalTotalCount})`
                  : mode.label;
                return div()
                  .id(`mcp-scope-${mode.id}`)
                  .flex_1()
                  .px(6)
                  .py(3)
                  .rounded(5)
                  .flex()
                  .justify_center()
                  .items_center()
                  .cursor_pointer()
                  .border(1)
                  .border_color(selected ? modeColor : (t.chrome ?? t.background))
                  .when(selected, (el) => el.bg(withAlpha(modeColor, "24")))
                  .text_size(sz(10.2))
                  .font_semibold()
                  .text_color(selected ? t.foreground : t.muted)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .tooltip(
                    mode.id === "global"
                      ? "Configura qué servidores arrancan globalmente en mcp.json para todas las sesiones de este home"
                      : "Prende o apaga servidores solo en la sesión actual sin tocar mcp.json",
                  )
                  .on_mouse_down("left", stop)
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    if (!selected) onSelectScopeMode(mode.id, cx);
                  })
                  .child(labelText);
              }),
            ),
        ),
      )
      .when(isGlobalMode, (el) =>
        el.child(
          div()
            .id("mcp-global-scope-banner")
            .w_full()
            .px(7)
            .py(5)
            .rounded(6)
            .border(1)
            .border_color(withAlpha(activeColor, "55"))
            .bg(withAlpha(activeColor, "14"))
            .text_size(sz(9.8, 8))
            .text_color(t.muted)
            .child("Actualiza mcp.json para todas las sesiones nuevas de este home. Los apagados siguen disponibles en «Esta sesión»."),
        ),
      )
      // Search input (when provided)
      .when(Boolean(searchInput), (el) =>
        el.child(
          h_flex()
            .id("mcp-search-box")
            .w_full()
            .h(Math.max(26, Math.round(sz(11.2) + 15)))
            .px(7)
            .items_center()
            .rounded(6)
            .border(1)
            .border_color(t.border)
            .bg(t.chrome ?? t.background)
            .on_mouse_down("left", stop)
            .child(
              Input.new(searchInput)
                .flex_1()
                .min_w(0)
                .h_full()
                .text_size(sz(11.2))
                .when(Boolean(fonts?.uiFont), (inp) => inp.font_family(fonts.uiFont))
                .text_color(t.foreground),
            ),
        ),
      )
      // Filter pills row
      .child(
        h_flex()
          .w_full()
          .gap(4)
          .items_center()
          .flex_wrap()
          .children(
            visibleFilters.map((tab) => {
              const active = filter === tab.id;
              const badgeCount = tab.id === "all"
                ? model.totalCount
                : tab.id === "active"
                  ? model.totalActiveCount
                  : tab.id === "disabled"
                    ? model.totalDisabledCount
                    : model.totalOverrideCount;
              return div()
                .id(`mcp-filter-${tab.id}`)
                .px(6)
                .py(2.5)
                .rounded(5)
                .cursor_pointer()
                .border(1)
                .border_color(active ? accentColor : t.border)
                .bg(active ? withAlpha(accentColor, "22") : (t.chrome ?? t.background))
                .text_size(sz(10))
                .font_medium()
                .text_color(active ? t.foreground : t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_mouse_down("left", stop)
                .on_click((e, cx) => {
                  cx.stop_propagation();
                  onSelectFilter(tab.id, cx);
                })
                .child(`${tab.label} ${badgeCount}`);
            }),
          ),
      )
      // Session-level Pi capabilities bar (`autoEnableCodemode`, active tools, reset all)
      .when(model.hasLiveControl, (el) =>
        el.child(
          h_flex()
            .w_full()
            .gap(6)
            .items_center()
            .justify_between()
            .flex_wrap()
            .child(
              h_flex()
                .gap(5)
                .items_center()
                .child(
                  div()
                    .id("mcp-auto-codemode-toggle")
                    .px(6)
                    .py(2)
                    .rounded(5)
                    .cursor_pointer()
                    .border(1)
                    .border_color(model.autoEnableCodemode ? doneColor : t.border)
                    .bg(model.autoEnableCodemode ? withAlpha(doneColor, "1e") : (t.chrome ?? t.background))
                    .text_size(sz(10))
                    .font_medium()
                    .text_color(model.autoEnableCodemode ? doneColor : t.muted)
                    .hover((s) => s.bg(t.hover))
                    .tooltip("autoEnableCodemode (solo esta sesión): activa codemode automáticamente cuando conecta un servidor con exposición codemode")
                    .on_mouse_down("left", stop)
                    .on_click((e, cx) => {
                      cx.stop_propagation();
                      onToggleAutoCodemode(!model.autoEnableCodemode, cx);
                    })
                    .child(`Auto-codemode: ${model.autoEnableCodemode ? "ON" : "OFF"}`),
                )
                .when(model.toolSearchActive, (box) => box.child(renderBadge("tool_search", activeColor, "1c")))
                .when(model.resourceToolsActive, (box) => box.child(renderBadge("recursos", accentColor, "1c"))),
            )
            .when(model.sessionOverrideCount > 0, (box) =>
              box.child(
                div()
                  .id("mcp-reset-all-btn")
                  .px(6)
                  .py(2)
                  .rounded(5)
                  .cursor_pointer()
                  .border(1)
                  .border_color(t.border)
                  .bg(t.chrome ?? t.background)
                  .text_size(sz(10))
                  .font_medium()
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .tooltip("Restablece todos los cambios MCP de esta sesión a los defaults de mcp.json")
                  .on_mouse_down("left", stop)
                  .on_click((e, cx) => {
                    cx.stop_propagation();
                    onResetAll(cx);
                  })
                  .child("Restablecer sesión"),
              ),
            ),
        ),
      );

  const renderSmallActionBtn = (id, label, onClick, { tone = "muted", tooltip = "" } = {}) => {
    const color = tone === "accent"
      ? accentColor
      : tone === "warning"
        ? activeColor
        : tone === "danger"
          ? failColor
          : t.muted;
    return div()
      .id(id)
      .px(6)
      .py(2.5)
      .rounded(5)
      .cursor_pointer()
      .border(1)
      .border_color(tone === "muted" ? t.border : withAlpha(color, "66"))
      .bg(tone === "muted" ? (t.chrome ?? t.background) : withAlpha(color, "1c"))
      .text_size(sz(10))
      .font_medium()
      .text_color(tone === "muted" ? t.foreground : color)
      .hover((s) => s.bg(t.hover))
      .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
      .on_mouse_down("left", stop)
      .on_click((e, cx) => {
        cx.stop_propagation();
        onClick(e, cx);
      })
      .child(label);
  };

  const renderServerRow = (srv, idx, prefix) => {
    const color = toneColor(srv.tone);
    const isExpanded = expandedServer === srv.name;
    const isBusy = busyServer === srv.name;
    const canEdit = model.hasLiveControl && !srv.readOnly;
    const safeId = `${prefix}-${idx}`;

    return v_flex()
      .id(`mcp-${safeId}`)
      .w_full()
      .rounded(7)
      .border(1)
      .border_color(isExpanded ? withAlpha(accentColor, "66") : t.border)
      .bg(isExpanded ? (t.chrome ?? t.background) : t.background)
      .overflow_hidden()
      // Main clickable header row
      .child(
        h_flex()
          .id(`mcp-row-${safeId}`)
          .w_full()
          .px(7)
          .py(5)
          .gap(6)
          .items_center()
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .tooltip(srv.tooltipText)
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            onToggleExpandServer(srv.name, cx);
          })
          .child(div().size(6).rounded_full().bg(color).flex_none())
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(1.5)
              .child(
                h_flex()
                  .w_full()
                  .gap(4)
                  .items_center()
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .truncate()
                      .text_size(sz(11.2))
                      .font_semibold()
                      .text_color((isGlobalMode ? srv.globalEnabled : srv.enabled) ? t.foreground : t.dim)
                      .child(srv.name),
                  )
                  .when(srv.hasSessionOverride, (el) => el.child(renderBadge("sesión", accentColor, "22"))),
              )
              .child(
                h_flex()
                  .w_full()
                  .gap(5)
                  .items_center()
                  .child(
                    div()
                      .text_size(sz(9.5, 7.5))
                      .text_color(t.dim)
                      .truncate()
                      .child(
                        [
                          srv.sourceLabel,
                          srv.exposure,
                          srv.toolOverrideCount > 0 ? `+${srv.toolOverrideCount} reglas` : null,
                          srv.usesOAuth ? "OAuth" : null,
                        ].filter(Boolean).join(" · "),
                      ),
                  ),
              ),
          )
          .when(Boolean(isGlobalMode || srv.rightText), (el) =>
            el.child(
              div()
                .text_size(sz(10))
                .font_medium()
                .text_color(
                  srv.state === "error" || srv.state === "failed"
                    ? failColor
                    : srv.state === "needs-auth"
                      ? activeColor
                      : (isGlobalMode ? (srv.globalEnabled ? doneColor : t.dim) : t.muted),
                )
                .flex_none()
                .child(
                  isBusy
                    ? "aplicando…"
                    : (isGlobalMode
                      ? (srv.globalEnabled ? (srv.rightText || "global") : "bajo demanda")
                      : srv.rightText),
                ),
            ),
          )
          .when(canEdit && srv.enabled && !isGlobalMode, (el) => {
            const isErrored = srv.state === "error" || srv.state === "failed" || srv.state === "disconnected";
            const isNeedsAuth = srv.state === "needs-auth";
            const btnColor = isErrored ? failColor : isNeedsAuth ? activeColor : t.muted;
            return el
              .when(Boolean(srv.usesOAuth && isNeedsAuth), (row) =>
                row.child(
                  div()
                    .id(`mcp-quick-login-${safeId}`)
                    .size(22)
                    .flex_none()
                    .flex()
                    .items_center()
                    .justify_center()
                    .rounded(6)
                    .border(1)
                    .border_color(withAlpha(activeColor, "88"))
                    .bg(withAlpha(activeColor, "18"))
                    .cursor_pointer()
                    .text_color(activeColor)
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .tooltip(`Iniciar sesión OAuth en ${srv.name}`)
                    .on_mouse_down("left", stop)
                    .on_click((e, cx) => {
                      cx.stop_propagation();
                      if (!isBusy) onLoginServer(srv, cx);
                    })
                    .child(svg("mods/thiscloud-gentle-panel/icons/log-in.svg").size(12)),
                ),
              )
              .child(
                div()
                  .id(`mcp-quick-reconnect-${safeId}`)
                  .size(22)
                  .flex_none()
                  .flex()
                  .items_center()
                  .justify_center()
                  .rounded(6)
                  .border(1)
                  .border_color(isErrored || isNeedsAuth ? withAlpha(btnColor, "88") : t.border)
                  .bg(isErrored || isNeedsAuth ? withAlpha(btnColor, "18") : (t.chrome ?? t.background))
                  .cursor_pointer()
                  .text_color(btnColor)
                  .when(isBusy, (b) => b.opacity(0.45))
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .tooltip(`Forzar reconexión sin caché de ${srv.name} (recarga mcp.json, API keys y credenciales)`)
                  .on_mouse_down("left", stop)
                  .on_click((e, cx) => {
                    cx.stop_propagation();
                    if (!isBusy) onReconnectServer(srv, cx);
                  })
                  .child(svg("mods/thiscloud-gentle-panel/icons/refresh-cw.svg").size(11.5)),
              );
          })
          .when(canEdit, (el) =>
            el.child(
              isGlobalMode
                ? renderToggleSwitch(
                    `mcp-global-toggle-${safeId}`,
                    srv.globalEnabled,
                    isBusy,
                    (_e, cx) => onToggleServerGlobal(srv, !srv.globalEnabled, cx),
                    srv.globalEnabled
                      ? `Quitar ${srv.name} del inicio global (mcp.json) — quedará disponible bajo demanda`
                      : `Habilitar ${srv.name} globalmente (mcp.json) para todas las sesiones`,
                  )
                : renderToggleSwitch(
                    `mcp-toggle-${safeId}`,
                    srv.enabled,
                    isBusy,
                    (_e, cx) => onToggleServerEnabled(srv, !srv.enabled, cx),
                    srv.enabled
                      ? `Deshabilitar ${srv.name} en esta sesión`
                      : `Habilitar ${srv.name} en esta sesión`,
                  ),
            ),
          ),
      )
      // Inline expandable quick-config drawer
      .when(isExpanded, (el) =>
        el.child(
          v_flex()
            .id(`mcp-drawer-${safeId}`)
            .w_full()
            .px(8)
            .py(7)
            .gap(7)
            .border_t(1)
            .border_color(t.border)
            .when(Boolean(srv.description), (box) =>
              box.child(div().text_size(sz(10.5)).text_color(t.muted).child(srv.description)),
            )
            .when(Boolean(srv.error), (box) =>
              box.child(
                div()
                  .w_full()
                  .px(7)
                  .py(5)
                  .rounded(5)
                  .border(1)
                  .border_color(withAlpha(failColor, "55"))
                  .bg(withAlpha(failColor, "14"))
                  .text_size(sz(10))
                  .text_color(failColor)
                  .child(srv.error),
              ),
            )
            // Exposure segmented control (`codemode` | `deferred` | `direct` | `hidden`)
            .when(canEdit, (box) =>
              box.child(
                v_flex()
                  .w_full()
                  .gap(3.5)
                  .child(
                    div()
                      .text_size(sz(9.5, 7.5))
                      .font_semibold()
                      .text_color(t.muted)
                      .child("EXPOSICIÓN EN ESTA SESIÓN"),
                  )
                  .child(
                    h_flex()
                      .w_full()
                      .gap(3)
                      .children(
                        MCP_EXPOSURE_OPTIONS.map((opt) => {
                          const selected = srv.exposure === opt.id;
                          return div()
                            .id(`mcp-exp-${safeId}-${opt.id}`)
                            .flex_1()
                            .px(4)
                            .py(3)
                            .rounded(5)
                            .flex()
                            .justify_center()
                            .cursor_pointer()
                            .border(1)
                            .border_color(selected ? accentColor : t.border)
                            .bg(selected ? withAlpha(accentColor, "26") : t.background)
                            .text_size(sz(10))
                            .font_medium()
                            .text_color(selected ? t.foreground : t.muted)
                            .hover((s) => s.bg(t.hover).text_color(t.foreground))
                            .tooltip(opt.description)
                            .on_mouse_down("left", stop)
                            .on_click((_e, cx) => {
                              cx.stop_propagation();
                              if (!isBusy && !selected) {
                                onSetServerExposure(srv, opt.id, cx);
                              }
                            })
                            .child(opt.shortLabel);
                        }),
                      ),
                  ),
              ),
            )
            // Technical metadata summary line
            .child(
              div()
                .text_size(sz(10))
                .text_color(t.dim)
                .child(
                  [
                    srv.transport ? `Transporte: ${srv.transport}` : null,
                    `Protocolo: ${srv.protocol}`,
                    `Timeout: ${srv.timeout}s`,
                    srv.usesProviderAuth && srv.providerAuthName ? `Auth: ${srv.providerAuthName}` : null,
                  ].filter(Boolean).join(" · "),
                ),
            )
            // Action buttons bar
            .child(
              h_flex()
                .w_full()
                .gap(4)
                .flex_wrap()
                .child(
                  renderSmallActionBtn(
                    `mcp-configure-${safeId}`,
                    srv.toolCount !== null ? `Configurar · ${srv.toolCount} tools` : "Configurar",
                    (_e, cx) => onOpenInspector(srv, cx),
                    {
                      tone: "accent",
                      tooltip: "Abrir configuración completa de Pi (toolExposure, timeout, protocolo, descripción y lista de tools)",
                    },
                  ),
                )
                .when(canEdit && srv.enabled, (row) =>
                  row.child(
                    renderSmallActionBtn(
                      `mcp-reconnect-${safeId}`,
                      "Reconectar sin caché",
                      (_e, cx) => onReconnectServer(srv, cx),
                      {
                        tone: srv.state === "error" || srv.state === "failed" ? "danger" : "muted",
                        tooltip: "Relee mcp.json, recarga API keys/credenciales y reinicia la conexión de este servidor sin cerrar la sesión",
                      },
                    ),
                  ),
                )
                .when(canEdit && srv.enabled && srv.usesOAuth, (row) =>
                  row.child(
                    renderSmallActionBtn(
                      `mcp-login-${safeId}`,
                      srv.state === "needs-auth" ? "Iniciar sesión OAuth" : "OAuth Login",
                      (_e, cx) => onLoginServer(srv, cx),
                      {
                        tone: srv.state === "needs-auth" ? "warning" : "muted",
                        tooltip: "Abrir autorización OAuth de Pi para este servidor",
                      },
                    ),
                  ),
                )
                .when(canEdit && srv.enabled && srv.usesOAuth, (row) =>
                  row.child(
                    renderSmallActionBtn(
                      `mcp-reauth-${safeId}`,
                      "Limpiar OAuth y reconectar",
                      (_e, cx) => onReauthServer(srv, cx),
                      {
                        tone: srv.state === "error" || srv.state === "failed" ? "warning" : "muted",
                        tooltip: "Borra el token OAuth cacheado en mcp-auth.json e inicia un nuevo login limpio",
                      },
                    ),
                  ),
                )
                .when(canEdit && srv.enabled && srv.usesOAuth && srv.state === "ready", (row) =>
                  row.child(
                    renderSmallActionBtn(
                      `mcp-logout-${safeId}`,
                      "Cerrar OAuth",
                      (_e, cx) => onLogoutServer(srv, cx),
                      { tooltip: "Eliminar credenciales OAuth guardadas para este servidor" },
                    ),
                  ),
                )
                .when(canEdit && srv.inGlobalConfig && !isGlobalMode, (row) =>
                  row.child(
                    renderSmallActionBtn(
                      `mcp-quick-global-${safeId}`,
                      srv.globalEnabled ? "Quitar de Global" : "Hacer Global",
                      (_e, cx) => onToggleServerGlobal(srv, !srv.globalEnabled, cx),
                      {
                        tone: srv.globalEnabled ? "warning" : "muted",
                        tooltip: srv.globalEnabled
                          ? "Deshabilita este servidor en mcp.json para todas las sesiones (seguirá disponible bajo demanda)"
                          : "Habilita este servidor en mcp.json para que arranque automáticamente en todas las sesiones",
                      },
                    ),
                  ),
                )
                .when(canEdit && srv.hasSessionOverride, (row) =>
                  row.child(
                    renderSmallActionBtn(
                      `mcp-reset-${safeId}`,
                      "Restablecer",
                      (_e, cx) => onResetServer(srv, cx),
                      { tooltip: "Volver a los valores por defecto de mcp.json para este servidor" },
                    ),
                  ),
                ),
            ),
        ),
      );
  };

  const body = v_flex()
    .w_full()
    .px(8)
    .pb(8)
    .pt(4)
    .gap(5)
    .child(renderControlsStrip())
    .when(!model.hasLiveControl && model.totalCount > 0, (el) =>
      el.child(
        div()
          .px(7)
          .py(5)
          .rounded(6)
          .border(1)
          .border_color(t.border)
          .bg(t.chrome ?? t.background)
          .text_size(sz(10))
          .text_color(t.muted)
          .child("Modo solo lectura: ejecutá /reload en esta sesión para activar el control MCP por sesión."),
      ),
    )
    .when(Boolean(errorMessage), (el) =>
      el.child(
        div()
          .px(7)
          .py(5)
          .rounded(6)
          .border(1)
          .border_color(withAlpha(failColor, "55"))
          .bg(withAlpha(failColor, "14"))
          .text_size(sz(10))
          .text_color(failColor)
          .child(errorMessage),
      ),
    )
    .when(Boolean(statusMessage) && !errorMessage, (el) =>
      el.child(
        div()
          .px(7)
          .py(4)
          .rounded(6)
          .bg(withAlpha(doneColor, "18"))
          .text_size(sz(10))
          .text_color(doneColor)
          .child(statusMessage),
      ),
    )
    .when(model.configErrors.length > 0, (el) =>
      el.child(
        v_flex()
          .w_full()
          .px(7)
          .py(5)
          .rounded(6)
          .border(1)
          .border_color(withAlpha(activeColor, "55"))
          .bg(withAlpha(activeColor, "14"))
          .gap(2)
          .child(div().text_size(sz(10)).font_semibold().text_color(activeColor).child("Avisos de mcp.json"))
          .children(
            model.configErrors.slice(0, 3).map((err, i) =>
              div().id(`mcp-cfg-err-${i}`).text_size(sz(9.5, 7.5)).text_color(t.muted).child(err),
            ),
          ),
      ),
    )
    .when(model.activeServers.length === 0 && model.disabledCount === 0, (el) =>
      el.child(div().px(4).py(6).text_size(sz(11)).text_color(t.dim).child(model.emptyText || "Sin servidores MCP")),
    )
    .when(model.activeServers.length === 0 && model.disabledCount > 0 && filter === "all" && !search, (el) =>
      el.child(div().px(4).py(4).text_size(sz(10.5)).text_color(t.dim).child(model.emptyText || "Sin servidores MCP activos en esta sesión")),
    )
    .when(model.activeServers.length > 0, (el) =>
      el.children(model.activeServers.map((s, idx) => renderServerRow(s, idx, "active"))),
    )
    .when(model.disabledCount > 0, (el) =>
      el.child(
        v_flex()
          .w_full()
          .pt(4)
          .mt(1)
          .gap(4)
          .when(model.activeServers.length > 0, (box) => box.border_t(1).border_color(t.border))
          .when(isGlobalMode && model.visibleDisabled.length > 0, (box) =>
            box.child(
              div()
                .px(4)
                .py(2)
                .text_size(sz(9.8, 8))
                .font_semibold()
                .text_color(t.dim)
                .child(`BAJO DEMANDA / DESHABILITADOS GLOBALMENTE (${model.disabledCount})`),
            ),
          )
          .when(!isGlobalMode && filter === "all" && !search, (box) =>
            box.child(
              div()
                .id("mcp-toggle-disabled")
                .w_full()
                .px(6)
                .py(3.5)
                .rounded(5)
                .cursor_pointer()
                .text_size(sz(10.5))
                .font_medium()
                .text_color(t.dim)
                .hover((s) => s.bg(t.hover).text_color(t.muted))
                .on_mouse_down("left", stop)
                .on_click(onToggleDisabled)
                .child(
                  showDisabled
                    ? `Ocultar disponibles / deshabilitados (${model.disabledCount}) ▴`
                    : `+ ${model.disabledCount} disponibles / deshabilitados ▾`,
                ),
            ),
          )
          .when(model.visibleDisabled.length > 0, (box) =>
            box.children(model.visibleDisabled.map((s, idx) => renderServerRow(s, idx, "disabled"))),
          ),
      ),
    );

  return v_flex()
    .id("card-mcp-servers")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .w_full()
    .rounded(10)
    .border(1)
    .border_color(t.border)
    .bg(t.background)
    .overflow_hidden()
    .child(header)
    .when(!collapsed, (el) => el.child(body));
}
