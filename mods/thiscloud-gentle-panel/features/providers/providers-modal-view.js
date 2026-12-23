import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { buildProviderGroups, providerInitial } from "./providers-modal-model.js";
import {
  renderFloatingWindowExpandButton,
  renderFloatingWindowResizeHandles,
  renderGentleIcon,
} from "../../shared/ui/gentle-window-kit.js";
import { resolveBrandIcon } from "../../shared/ui/brand-icons-model.js";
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

function renderProviderBadge(providerId, name, signedIn, t, doneColor, sz) {
  const accent = t.accent ?? "#f4a8b8";
  const tone = signedIn ? doneColor : accent;
  const brand = resolveBrandIcon(providerId) ?? resolveBrandIcon(name);
  return div()
    .size(30)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(8)
    .border(1)
    .border_color(withAlphaHex(tone, "55"))
    .bg(withAlphaHex(tone, "1e"))
    .text_size(sz(12.5))
    .font_semibold()
    .text_color(tone)
    .child(brand ? renderGentleIcon(brand.path, 16, 20) : providerInitial(name));
}

function renderActionPill({ id, icon, label, tooltip, onClick }, t, raisedBg, sz) {
  return h_flex()
    .id(id)
    .flex_none()
    .px(10)
    .py(5)
    .gap(6)
    .items_center()
    .rounded(8)
    .border(1)
    .border_color(t.border)
    .bg(raisedBg)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).border_color(t.accent ?? t.border))
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .on_mouse_down("left", stopMouseDown)
    .on_click((_e, cx) => onClick?.(cx))
    .when(Boolean(icon), (el) =>
      el.child(
        div()
          .flex_none()
          .text_color(t.muted)
          .child(svg(icon).size(13)),
      ),
    )
    .when(Boolean(label), (el) =>
      el.child(
        div()
          .text_size(sz(12))
          .font_medium()
          .text_color(t.foreground)
          .child(label),
      ),
    );
}

/**
 * Renders the native `Proveedores` dialog (`760×640`) matching `gentle-shell-gpui`'s
 * `crates/app/src/features/providers/` (`list.rs`, `render.rs`, `flow_view.rs`).
 */
export function renderProvidersModal(
  {
    providers = [],
    query = "",
    loading = false,
    busyProvider = null,
    errorMessage = null,
    statusMessage = null,
    statusTone = "muted",
    confirmLogoutProvider = null,
    flow = null,
    searchInputState = null,
    answerInputState = null,
    scrollHandle = null,
    focusHandle = null,
    width = null,
    height = null,
    isExpanded = false,
    isResizing = false,
    fonts = null,
  },
  t,
  {
    onStartLogin,
    onRequestLogout,
    onConfirmLogout,
    onCancelLogout,
    onSubmitAnswer,
    onSelectOption,
    onOpenUrl,
    onCopyCode,
    onCancelFlow,
    onBackToList,
    onRefresh,
    onKeyDown,
    onToggleExpand,
    onResizeStart,
    onResizeMove,
    onResizeEnd,
    onClose,
  } = {},
) {
  const sz = resolveUiFontScaler(fonts);
  const accent = t.accent ?? "#f4a8b8";
  const doneColor = resolveDoneColor(t);
  const infoColor = t.ansi6 ?? "#38bdf8";
  const warnColor = t.working ?? t.ansi3 ?? "#e5c07b";
  const dangerColor = t.blocked ?? t.ansi1 ?? "#f87171";
  const surfaceBg = t.popover ?? t.chrome ?? t.background;
  const cardBg = t.chrome ?? t.background;
  const raisedBg = t.raised ?? t.hover ?? "#2b1d2b";
  const isFloating = Number.isFinite(width) && Number.isFinite(height);
  const resizeHandles = isFloating
    ? renderFloatingWindowResizeHandles({ id: "thiscloud-providers-modal", onResizeStart }, t)
    : [];

  // ── Header ────────────────────────────────────────────────────────
  const header = h_flex()
    .w_full()
    .min_h(54)
    .py(8)
    .flex_none()
    .px(18)
    .gap(10)
    .items_center()
    .border_b_1()
    .border_color(t.border)
    .when(isFloating, (el) => el.cursor_grab())
    .child(
      div()
        .flex_none()
        .text_color(t.muted)
        .child(svg("mods/thiscloud-gentle-panel/icons/key.svg").size(16)),
    )
    .child(
      div()
        .text_size(sz(15))
        .font_semibold()
        .text_color(t.foreground)
        .child("Proveedores"),
    )
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_size(sz(12))
        .text_color(t.muted)
        .child("Las credenciales van al auth.json de Gentle Shell, igual que con /login."),
    )
    .when(typeof onToggleExpand === "function", (el) =>
      el.child(renderFloatingWindowExpandButton({ id: "providers-modal-expand", isExpanded, onToggleExpand }, t)),
    )
    .child(
      div()
        .id("providers-modal-close")
        .size(28)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(7)
        .cursor_pointer()
        .text_size(sz(16))
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Cerrar (Esc)")
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => onClose?.(cx))
        .child("×"),
    );

  // ── Flow View (active OAuth or API key sign-in) ───────────────────
  if (flow) {
    const prompt = flow.prompt ?? null;
    const isSelect = prompt?.type === "select" && Array.isArray(prompt.options);
    const isInputPrompt = Boolean(prompt && !isSelect);
    const isSecret = prompt?.type === "secret";
    const recentLogs = Array.isArray(flow.log) ? flow.log.slice(-4) : [];

    const flowBody = v_flex()
      .id("providers-flow-body")
      .flex_1()
      .min_h(0)
      .w_full()
      .overflow_y_scroll()
      .p(20)
      .gap(14)
      .when(isFloating, (el) => el.on_mouse_down("left", stopMouseDown))
      // Flow top bar
      .child(
        h_flex()
          .w_full()
          .gap(10)
          .items_center()
          .child(renderProviderBadge(flow.provider, flow.providerName || flow.provider, Boolean(flow.ok), t, doneColor, sz))
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(2)
              .child(
                div()
                  .text_size(sz(14.5))
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(flow.providerName || flow.provider),
              )
              .child(
                div()
                  .text_size(sz(11.5))
                  .text_color(t.muted)
                  .child(
                    flow.authType === "api_key"
                      ? "Configuración por Clave de API (se guarda en auth.json 0600)"
                      : flow.authType === "cli_bridge"
                        ? (flow.cliLoginCommand
                          ? `Sesión oficial vía CLI (${flow.cliLoginCommand}) · no escribe en auth.json`
                          : "Sesión oficial vía CLI · no escribe en auth.json")
                        : "Inicio de sesión OAuth / suscripción",
                  ),
              ),
          )
          .child(
            div()
              .id("providers-flow-cancel-btn")
              .px(11)
              .py(5)
              .rounded(8)
              .border(1)
              .border_color(t.border)
              .cursor_pointer()
              .text_size(sz(12))
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => (flow.finished ? onBackToList?.(cx) : onCancelFlow?.(cx)))
              .child(flow.finished ? "Volver a proveedores" : "Cancelar"),
          ),
      )
      // Auth URL card
      .when(Boolean(flow.authUrl?.url), (col) =>
        col.child(
          v_flex()
            .w_full()
            .p(14)
            .gap(10)
            .rounded(12)
            .border(1)
            .border_color(t.border)
            .bg(cardBg)
            .child(
              div()
                .text_size(sz(12.5))
                .text_color(t.foreground)
                .child(
                  flow.authUrl.instructions
                    || "Abrimos el navegador para completar la autorización. Cuando termines, esta ventana se actualizará automáticamente.",
                ),
            )
            .child(
              h_flex()
                .gap(8)
                .child(
                  renderActionPill(
                    {
                      id: "providers-flow-open-url",
                      icon: "mods/thiscloud-gentle-panel/icons/log-in.svg",
                      label: "Abrir navegador de nuevo",
                      onClick: (cx) => onOpenUrl?.(flow.authUrl.url, cx),
                    },
                    t,
                    raisedBg,
                    sz,
                  ),
                ),
            ),
        ),
      )
      // Device Code card
      .when(Boolean(flow.device?.userCode), (col) =>
        col.child(
          v_flex()
            .w_full()
            .p(14)
            .gap(10)
            .rounded(12)
            .border(1)
            .border_color(t.border)
            .bg(cardBg)
            .child(
              div()
                .text_size(sz(12))
                .text_color(t.muted)
                .child("Ingresá este código de verificación en el navegador:"),
            )
            .child(
              div()
                .w_full()
                .py(12)
                .rounded(9)
                .bg(t.background)
                .flex()
                .items_center()
                .justify_center()
                .text_size(sz(22))
                .font_semibold()
                .text_color(accent)
                .child(flow.device.userCode),
            )
            .child(
              h_flex()
                .gap(8)
                .child(
                  renderActionPill(
                    {
                      id: "providers-flow-copy-code",
                      icon: "mods/thiscloud-gentle-panel/icons/copy-content.svg",
                      label: "Copiar código",
                      onClick: (cx) => onCopyCode?.(flow.device.userCode, cx),
                    },
                    t,
                    raisedBg,
                    sz,
                  ),
                )
                .when(Boolean(flow.device.verificationUri), (row) =>
                  row.child(
                    renderActionPill(
                      {
                        id: "providers-flow-open-device",
                        icon: "mods/thiscloud-gentle-panel/icons/log-in.svg",
                        label: "Abrir verificación",
                        onClick: (cx) => onOpenUrl?.(flow.device.verificationUri, cx),
                      },
                      t,
                      raisedBg,
                      sz,
                    ),
                  ),
                ),
            ),
        ),
      )
      // Select prompt
      .when(isSelect, (col) =>
        col.child(
          v_flex()
            .w_full()
            .p(14)
            .gap(8)
            .rounded(12)
            .border(1)
            .border_color(accent)
            .bg(cardBg)
            .child(
              div()
                .text_size(sz(13))
                .font_medium()
                .text_color(t.foreground)
                .child(prompt.message || "Elegí una opción"),
            )
            .children(
              prompt.options.map((opt, idx) =>
                h_flex()
                  .id(`providers-flow-opt-${idx}`)
                  .w_full()
                  .px(12)
                  .py(9)
                  .gap(8)
                  .items_center()
                  .rounded(8)
                  .bg(raisedBg)
                  .cursor_pointer()
                  .hover((s) => s.bg(t.hover))
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => onSelectOption?.(prompt.id, opt.id, cx))
                  .child(
                    div()
                      .flex_1()
                      .text_size(sz(12.5))
                      .font_medium()
                      .text_color(t.foreground)
                      .child(opt.label),
                  )
                  .when(Boolean(opt.description), (row) =>
                    row.child(div().text_size(sz(11)).text_color(t.muted).child(opt.description)),
                  ),
              ),
            ),
        ),
      )
      // Text / Secret / ManualCode prompt
      .when(isInputPrompt, (col) =>
        col.child(
          v_flex()
            .w_full()
            .p(14)
            .gap(10)
            .rounded(12)
            .border(1)
            .border_color(accent)
            .bg(cardBg)
            .child(
              div()
                .text_size(sz(13))
                .font_medium()
                .text_color(t.foreground)
                .child(prompt.message || (isSecret ? "Ingresá tu Clave de API:" : "Ingresá el código:")),
            )
            .child(
              div()
                .w_full()
                .min_h(36)
                .py(3)
                .px(10)
                .flex()
                .items_center()
                .rounded(8)
                .border(1)
                .border_color(accent)
                .bg(t.background)
                .child(
                  answerInputState
                    ? Input.new(answerInputState)
                        .flex_1()
                        .min_w(0)
                        .text_size(sz(12.5))
                        .text_color(t.foreground)
                        .when(Boolean(fonts?.uiFont), (inp) => inp.font_family(fonts.uiFont))
                    : div().text_size(sz(12)).text_color(t.dim).child(prompt.placeholder || ""),
                ),
            )
            .child(
              h_flex()
                .justify_end()
                .gap(8)
                .child(
                  div()
                    .id("providers-flow-submit-btn")
                    .px(14)
                    .py(6)
                    .rounded(8)
                    .bg(accent)
                    .cursor_pointer()
                    .text_size(sz(12))
                    .font_semibold()
                    .text_color(t.background)
                    .hover((s) => s.opacity(0.9))
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => onSubmitAnswer?.(prompt.id, cx))
                    .child("Continuar"),
                ),
            ),
        ),
      )
      // Live progress log
      .when(recentLogs.length > 0, (col) =>
        col.child(
          v_flex()
            .w_full()
            .px(12)
            .py(10)
            .gap(4)
            .rounded(10)
            .bg(t.background)
            .children(
              recentLogs.map((line, idx) =>
                div()
                  .id(`providers-flow-log-${idx}`)
                  .text_size(sz(11.5))
                  .text_color(t.muted)
                  .child(line),
              ),
            ),
        ),
      )
      // Pending spinner notice
      .when(!flow.finished && !prompt && !flow.authUrl && !flow.device, (col) =>
        col.child(
          div()
            .px(12)
            .py(10)
            .rounded(10)
            .bg(cardBg)
            .text_size(sz(12))
            .text_color(t.muted)
            .child(
              flow.authType === "cli_bridge"
                ? `Esperando que completes el inicio de sesión oficial de ${flow.providerName || flow.provider} en el navegador…`
                : "Conectando con el proveedor…",
            ),
        ),
      )
      // Completion / Error banner
      .when(Boolean(flow.finished), (col) =>
        col.child(
          h_flex()
            .w_full()
            .p(14)
            .gap(10)
            .items_center()
            .rounded(12)
            .border(1)
            .border_color(flow.ok ? doneColor : dangerColor)
            .bg(withAlphaHex(flow.ok ? doneColor : dangerColor, "1c"))
            .child(
              div()
                .flex_1()
                .text_size(sz(12.5))
                .font_medium()
                .text_color(flow.ok ? doneColor : dangerColor)
                .child(
                  flow.ok
                    ? (flow.authType === "cli_bridge"
                      ? `✓ Sesión iniciada en ${flow.providerName || flow.provider}. Estado del bridge actualizado.`
                      : `✓ Sesión iniciada en ${flow.providerName || flow.provider}. Catálogo de modelos actualizado.`)
                    : (flow.error || "No se pudo completar el inicio de sesión."),
                ),
            ),
        ),
      );

    return v_flex()
      .id("thiscloud-providers-modal")
      .relative()
      .when(isFloating, (el) => el.w(width).h(height).min_h(0))
      .when(!isFloating, (el) => el.size_full())
      .rounded(14)
      .border(1)
      .border_color(isResizing ? accent : t.border)
      .bg(surfaceBg)
      .shadow_2xl()
      .overflow_hidden()
      .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
      .when(Boolean(focusHandle), (el) => el.track_focus(focusHandle))
      .on_key_down((e, cx) => onKeyDown?.(e, cx))
      .when(typeof onResizeMove === "function", (el) => el.on_window_mouse_move((e, cx) => onResizeMove(e, cx)))
      .when(typeof onResizeEnd === "function", (el) => el.on_window_mouse_up("left", (_e, cx) => onResizeEnd(cx)))
      .child(header)
      .child(flowBody)
      .when(resizeHandles.length > 0, (el) => el.children(resizeHandles));
  }

  // ── Provider List View ────────────────────────────────────────────
  const { groups } = buildProviderGroups(providers, query);

  const listScroll = v_flex()
    .id("providers-modal-scroll")
    .flex_1()
    .min_h(0)
    .w_full()
    .overflow_y_scroll()
    .when(Boolean(scrollHandle), (el) => el.track_scroll(scrollHandle))
    .px(18)
    .pt(4)
    .pb(18)
    .gap(16);

  if (loading && !providers.length) {
    listScroll.child(
      div()
        .py(32)
        .flex()
        .items_center()
        .justify_center()
        .text_size(sz(12.5))
        .text_color(t.muted)
        .child("Cargando proveedores desde Gentle Shell…"),
    );
  } else if (errorMessage && !providers.length) {
    listScroll.child(
      v_flex()
        .py(28)
        .items_center()
        .gap(8)
        .child(div().text_size(sz(13)).font_semibold().text_color(dangerColor).child("No se pudieron cargar los proveedores"))
        .child(div().text_size(sz(11.5)).text_color(t.muted).child(errorMessage))
        .child(
          renderActionPill(
            {
              id: "providers-retry-btn",
              icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
              label: "Reintentar",
              onClick: (cx) => onRefresh?.(cx),
            },
            t,
            raisedBg,
            sz,
          ),
        ),
    );
  } else if (!groups.length) {
    listScroll.child(
      v_flex()
        .py(36)
        .items_center()
        .gap(4)
        .child(div().text_size(sz(13)).font_medium().text_color(t.muted).child("Ningún proveedor coincide con la búsqueda"))
        .child(div().text_size(sz(11.5)).text_color(t.dim).child("Probá otro nombre o identificador")),
    );
  } else {
    for (const group of groups) {
      const card = v_flex()
        .w_full()
        .p(6)
        .gap(4)
        .rounded(12)
        .border(1)
        .border_color(t.border)
        .bg(cardBg);

      for (const provider of group.items) {
        const isConfirmingLogout = confirmLogoutProvider?.id === provider.id;
        const isBusy = busyProvider === provider.id;
        const isCliBridge = provider.kind === "cli_bridge";
        const badgeColor = provider.statusKind === "environment"
          ? infoColor
          : provider.statusKind === "degraded"
            ? warnColor
            : provider.statusKind === "error"
              ? dangerColor
              : doneColor;

        card.child(
          v_flex()
            .id(`provider-row-wrap-${provider.id}`)
            .w_full()
            .child(
              h_flex()
                .id(`provider-row-${provider.id}`)
                .w_full()
                .px(10)
                .py(8)
                .gap(12)
                .items_center()
                .rounded(9)
                .hover((s) => s.bg(t.hover))
                .child(renderProviderBadge(provider.id, provider.name, provider.configured, t, doneColor, sz))
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(2)
                    .child(
                      h_flex()
                        .gap(8)
                        .items_center()
                        .child(
                          div()
                            .truncate()
                            .text_size(sz(13.5))
                            .font_medium()
                            .text_color(t.foreground)
                            .child(provider.name),
                        )
                        .when(Boolean(provider.statusLabel), (el) =>
                          el.child(
                            div()
                              .flex_none()
                              .px(7)
                              .py(1.5)
                              .rounded(6)
                              .border(1)
                              .border_color(withAlphaHex(badgeColor, "55"))
                              .bg(withAlphaHex(badgeColor, "1e"))
                              .text_size(sz(10.5))
                              .font_medium()
                              .text_color(badgeColor)
                              .child(provider.statusLabel),
                          ),
                        ),
                    )
                    .when(Boolean(provider.detail), (col) =>
                      col.child(
                        div()
                          .truncate()
                          .text_size(sz(11.5))
                          .text_color(t.muted)
                          .child(provider.detail),
                      ),
                    ),
                )
                .when(Boolean(provider.oauth && !isBusy), (row) =>
                  row.child(
                    renderActionPill(
                      {
                        id: `provider-login-oauth-${provider.id}`,
                        icon: "mods/thiscloud-gentle-panel/icons/log-in.svg",
                        label: "Iniciar sesión",
                        onClick: (cx) => onStartLogin?.(provider, "oauth", cx),
                      },
                      t,
                      raisedBg,
                      sz,
                    ),
                  ),
                )
                .when(Boolean(provider.apiKey && !isBusy), (row) =>
                  row.child(
                    renderActionPill(
                      {
                        id: `provider-login-key-${provider.id}`,
                        icon: "mods/thiscloud-gentle-panel/icons/key.svg",
                        label: "Clave de API",
                        onClick: (cx) => onStartLogin?.(provider, "api_key", cx),
                      },
                      t,
                      raisedBg,
                      sz,
                    ),
                  ),
                )
                .when(Boolean(isCliBridge && !provider.configured && provider.canLogin && !isBusy), (row) =>
                  row.child(
                    renderActionPill(
                      {
                        id: `provider-login-cli-${provider.id}`,
                        icon: "mods/thiscloud-gentle-panel/icons/log-in.svg",
                        label: "Iniciar sesión",
                        tooltip: provider.cliBridge?.loginCommand
                          ? `Ejecutar ${provider.cliBridge.loginCommand} (flujo oficial del CLI)`
                          : `Iniciar sesión en ${provider.name}`,
                        onClick: (cx) => onStartLogin?.(provider, "cli_bridge", cx),
                      },
                      t,
                      raisedBg,
                      sz,
                    ),
                  ),
                )
                .when(Boolean(isCliBridge && provider.canLogout && !isBusy), (row) =>
                  row.child(
                    renderActionPill(
                      {
                        id: `provider-logout-cli-${provider.id}`,
                        icon: "mods/thiscloud-gentle-panel/icons/log-out.svg",
                        label: "Cerrar sesión",
                        tooltip: provider.cliBridge?.logoutCommand
                          ? `Ejecutar ${provider.cliBridge.logoutCommand} (cierra la sesión oficial del CLI)`
                          : `Cerrar sesión en ${provider.name}`,
                        onClick: (cx) => onRequestLogout?.(provider, cx),
                      },
                      t,
                      raisedBg,
                      sz,
                    ),
                  ),
                )
                .when(Boolean(!isCliBridge && provider.canLogout && !isBusy), (row) =>
                  row.child(
                    div()
                      .id(`provider-logout-btn-${provider.id}`)
                      .size(28)
                      .flex_none()
                      .flex()
                      .items_center()
                      .justify_center()
                      .rounded(7)
                      .cursor_pointer()
                      .text_color(t.muted)
                      .hover((s) => s.bg(withAlphaHex(dangerColor, "22")).text_color(dangerColor))
                      .tooltip(`Cerrar sesión en ${provider.name}`)
                      .on_mouse_down("left", stopMouseDown)
                      .on_click((_e, cx) => onRequestLogout?.(provider, cx))
                      .child(svg("mods/thiscloud-gentle-panel/icons/log-out.svg").size(14)),
                  ),
                )
                .when(isBusy, (row) =>
                  row.child(div().text_size(sz(11.5)).text_color(t.muted).child("Procesando…")),
                ),
            )
            // Inline logout confirmation strip
            .when(isConfirmingLogout, (wrap) =>
              wrap.child(
                h_flex()
                  .mx(10)
                  .mb(4)
                  .px(10)
                  .py(7)
                  .gap(8)
                  .items_center()
                  .rounded(8)
                  .bg(withAlphaHex(dangerColor, "1c"))
                  .border(1)
                  .border_color(dangerColor)
                  .child(
                    div()
                      .flex_1()
                      .text_size(sz(11.5))
                      .text_color(dangerColor)
                      .child(
                        isCliBridge
                          ? `¿Cerrar la sesión oficial de ${provider.name} (agy logout)? Limpia las credenciales locales del CLI sin tocar auth.json.`
                          : `¿Quitar las credenciales guardadas de ${provider.name} en auth.json?`,
                      ),
                  )
                  .child(
                    div()
                      .id(`provider-logout-cancel-${provider.id}`)
                      .px(9)
                      .py(4)
                      .rounded(6)
                      .cursor_pointer()
                      .text_size(sz(11))
                      .text_color(t.foreground)
                      .hover((s) => s.bg(t.hover))
                      .on_mouse_down("left", stopMouseDown)
                      .on_click((_e, cx) => onCancelLogout?.(cx))
                      .child("Cancelar"),
                  )
                  .child(
                    div()
                      .id(`provider-logout-confirm-${provider.id}`)
                      .px(10)
                      .py(4)
                      .rounded(6)
                      .bg(dangerColor)
                      .cursor_pointer()
                      .text_size(sz(11))
                      .font_semibold()
                      .text_color(t.background)
                      .hover((s) => s.opacity(0.9))
                      .on_mouse_down("left", stopMouseDown)
                      .on_click((_e, cx) => onConfirmLogout?.(provider, cx))
                      .child("Cerrar sesión"),
                  ),
              ),
            ),
        );
      }

      listScroll.child(
        v_flex()
          .id(`providers-group-${group.key}`)
          .w_full()
          .gap(6)
          .child(
            v_flex()
              .px(4)
              .gap(2)
              .child(
                h_flex()
                  .gap(7)
                  .items_center()
                  .child(div().text_size(sz(10.5)).font_semibold().text_color(t.dim).child(group.title))
                  .child(div().text_size(sz(10.5)).text_color(t.dim).child(String(group.count))),
              )
              .when(Boolean(group.subtitle), (col) =>
                col.child(
                  div()
                    .text_size(sz(11))
                    .text_color(t.muted)
                    .child(group.subtitle),
                ),
              ),
          )
          .child(card),
      );
    }
  }

  const statusColor = statusTone === "error"
    ? dangerColor
    : statusTone === "success"
      ? doneColor
      : t.muted;

  return v_flex()
    .id("thiscloud-providers-modal")
    .relative()
    .when(isFloating, (el) => el.w(width).h(height).min_h(0))
    .when(!isFloating, (el) => el.size_full())
    .rounded(14)
    .border(1)
    .border_color(isResizing ? accent : t.border)
    .bg(surfaceBg)
    .shadow_2xl()
    .overflow_hidden()
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .when(Boolean(focusHandle), (el) => el.track_focus(focusHandle))
    .on_key_down((e, cx) => onKeyDown?.(e, cx))
    .when(typeof onResizeMove === "function", (el) => el.on_window_mouse_move((e, cx) => onResizeMove(e, cx)))
    .when(typeof onResizeEnd === "function", (el) => el.on_window_mouse_up("left", (_e, cx) => onResizeEnd(cx)))
    .child(header)
    .child(
      v_flex()
        .flex_1()
        .min_h(0)
        .w_full()
        .when(isFloating, (el) => el.on_mouse_down("left", stopMouseDown))
        // Search input row
        .child(
          div()
            .w_full()
            .flex_none()
            .px(18)
            .pt(14)
            .pb(10)
            .child(
              h_flex()
                .w_full()
                .min_h(38)
                .py(3)
                .px(12)
                .gap(8)
                .items_center()
                .rounded(10)
                .border(1)
                .border_color(accent)
                .bg(t.background)
                .child(
                  div()
                    .flex_none()
                    .text_color(t.dim)
                    .child(svg("mods/thiscloud-gentle-panel/icons/search.svg").size(15)),
                )
                .child(
                  searchInputState
                    ? Input.new(searchInputState)
                        .flex_1()
                        .min_w(0)
                        .text_size(sz(13))
                        .text_color(t.foreground)
                        .when(Boolean(fonts?.uiFont), (inp) => inp.font_family(fonts.uiFont))
                    : div().flex_1().text_size(sz(13)).text_color(t.dim).child("Buscar proveedores"),
                ),
            ),
        )
        .when(Boolean(statusMessage), (el) =>
          el.child(
            div()
              .w_full()
              .flex_none()
              .px(20)
              .pb(6)
              .text_size(sz(11.5))
              .text_color(statusColor)
              .child(statusMessage),
          ),
        )
        .child(listScroll),
    )
    .when(resizeHandles.length > 0, (el) => el.children(resizeHandles));
}
