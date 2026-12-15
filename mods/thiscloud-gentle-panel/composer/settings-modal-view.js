import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import {
  GENTLE_TYPOGRAPHY,
  renderGentleActionRow,
  renderGentleBadge,
  renderGentleKeyValueRow,
  renderGentlePillButton,
  renderGentleSurfaceCard,
  renderGentleWindowShell,
} from "../ui/gentle-window-kit.js";
import {
  VOICE_WAVEFORM_STYLE_OPTIONS,
  normalizeVoiceWaveformStyle,
} from "./voice-waveform-model.js";
import { renderVoiceWaveformStrip } from "./voice-waveform-view.js";
import { buildReviewConfirmationPrompt } from "./review-mode-model.js";
import {
  DEFAULT_SETTINGS_PAGE,
  filterSettingsCategories,
  findSettingsPageMeta,
} from "./settings-modal-model.js";
import { buildStackUpdatesViewModel } from "./stack-updates-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

const PREVIEW_SAMPLE_BANDS = [0.42, 0.72, 0.94, 0.82, 0.68, 0.56, 0.44, 0.32];

function renderSettingsSidebar(
  {
    activePage = DEFAULT_SETTINGS_PAGE,
    expandedGroups = {},
    searchQuery = "",
    searchInputState = null,
  },
  t,
  { onToggleGroup, onSelectPage },
) {
  const categories = filterSettingsCategories(searchQuery);

  return v_flex()
    .w_full()
    .p(12)
    .gap(8)
    .child(
      div()
        .px(4)
        .text_size(GENTLE_TYPOGRAPHY.eyebrow)
        .font_semibold()
        .text_color(t.muted)
        .child("CATEGORÍAS"),
    )
    // Search input matching Gentle GPUI's `Buscar un ajuste...`
    .when(Boolean(searchInputState), (el) =>
      el.child(
        h_flex()
          .w_full()
          .h(32)
          .px(9)
          .gap(7)
          .items_center()
          .rounded(8)
          .border(1)
          .border_color(t.border)
          .bg(t.input ?? t.background)
          .on_mouse_down("left", stopMouseDown)
          .child(svg("mods/thiscloud-gentle-panel/icons/search.svg").size(13).text_color(t.muted))
          .child(Input.new(searchInputState).flex_1().min_w(0)),
      ),
    )
    .child(
      v_flex()
        .w_full()
        .pt(4)
        .gap(4)
        .children(
          categories.map((group) => {
            const isOpen = Boolean(group.forceOpen || expandedGroups[group.id] !== false);
            return v_flex()
              .w_full()
              .gap(2)
              .child(
                h_flex()
                  .id(`settings-group-${group.id}`)
                  .w_full()
                  .px(8)
                  .py(6.5)
                  .gap(8)
                  .rounded(8)
                  .items_center()
                  .justify_between()
                  .cursor_pointer()
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => onToggleGroup?.(group.id, cx))
                  .child(
                    h_flex()
                      .items_center()
                      .gap(8)
                      .min_w(0)
                      .child(svg(group.icon).size(14))
                      .child(
                        div()
                          .text_size(12.5)
                          .font_medium()
                          .truncate()
                          .child(group.label),
                      ),
                  )
                  .child(
                    svg(
                      isOpen
                        ? "mods/thiscloud-gentle-panel/icons/chevron-down.svg"
                        : "mods/thiscloud-gentle-panel/icons/chevron-right.svg",
                    ).size(13),
                  ),
              )
              .when(isOpen, (col) =>
                col.child(
                  v_flex()
                    .w_full()
                    .pl(12)
                    .gap(2)
                    .children(
                      group.items.map((item) => {
                        const selected = activePage === item.id;
                        return div()
                          .id(`settings-nav-${item.id}`)
                          .w_full()
                          .px(10)
                          .py(7)
                          .rounded(8)
                          .cursor_pointer()
                          .when(selected, (el) => el.bg(t.selected ?? t.raised))
                          .text_size(12.5)
                          .font_medium()
                          .text_color(selected ? t.foreground : t.muted)
                          .hover((s) => s.bg(selected ? (t.selected ?? t.raised) : t.hover).text_color(t.foreground))
                          .on_mouse_down("left", stopMouseDown)
                          .on_click((_e, cx) => onSelectPage?.(item.id, cx))
                          .child(item.label);
                      }),
                    ),
                ),
              );
          }),
        ),
    );
}

function renderVoiceWaveformPage(
  { voiceWaveformStyle = "spectrum", previewPhase = 1.4 },
  t,
  fonts,
  { onSelectVoiceWaveformStyle },
) {
  const activeStyle = normalizeVoiceWaveformStyle(voiceWaveformStyle);
  const accent = t.accent ?? "#f4a1b5";

  return v_flex()
    .w_full()
    .gap(14)
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-voice-wave-card",
          icon: "mods/thiscloud-gentle-panel/icons/mic.svg",
          title: "Animación de onda al dictar",
          subtitle: "Se aplica inmediatamente a todos los compositores abiertos (F8) adaptándose al color del tema.",
          badge: { label: `Activa: ${activeStyle}`, tone: "accent", mono: true },
          children: VOICE_WAVEFORM_STYLE_OPTIONS.map((opt) => {
            const isSelected = activeStyle === opt.id;
            const demoVoice = {
              state: "recording",
              level: 0.78,
              bands: PREVIEW_SAMPLE_BANDS,
              phase: previewPhase,
            };
            const previewStrip = renderVoiceWaveformStrip(demoVoice, t, {
              style: opt.id,
              width: 560,
              padLeft: 0,
            });
            return v_flex()
              .id(`settings-wave-opt-${opt.id}`)
              .w_full()
              .p(14)
              .gap(10)
              .rounded(11)
              .border(1)
              .border_color(isSelected ? accent : t.border)
              .bg(isSelected ? (t.raised ?? t.hover) : (t.background ?? t.chrome))
              .cursor_pointer()
              .hover((s) => s.border_color(accent))
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => onSelectVoiceWaveformStyle?.(opt.id, cx))
              .child(
                h_flex()
                  .w_full()
                  .items_center()
                  .justify_between()
                  .gap(10)
                  .child(
                    v_flex()
                      .min_w(0)
                      .flex_1()
                      .gap(2)
                      .child(
                        div()
                          .text_size(13.5)
                          .font_semibold()
                          .text_color(t.foreground)
                          .child(opt.label),
                      )
                      .child(
                        div()
                          .text_size(12)
                          .text_color(t.muted)
                          .child(opt.description),
                      ),
                  )
                  .child(
                    renderGentleBadge(
                      isSelected
                        ? { label: "Seleccionada", tone: "accent" }
                        : { label: opt.id === "spectrum" ? "Por defecto" : "Elegir", tone: "muted" },
                      t,
                      fonts,
                    ),
                  ),
              )
              // Live GPU visual preview of this waveform style inside the Settings card!
              .when(Boolean(previewStrip), (el) =>
                el.child(
                  div()
                    .w_full()
                    .h(40)
                    .rounded(8)
                    .border(1)
                    .border_color(t.border)
                    .bg(t.background ?? "#1a101a")
                    .px(6)
                    .flex()
                    .items_end()
                    .overflow_hidden()
                    .child(previewStrip),
                ),
              );
          }),
        },
        t,
        fonts,
      ),
    );
}

function renderGentleShellPage({ infoRows = [], healthOk = true }, t, fonts) {
  return v_flex()
    .w_full()
    .gap(14)
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-gentle-shell-card",
          icon: "mods/thiscloud-gentle-panel/icons/commands.svg",
          title: "Gentle Shell",
          badge: healthOk
            ? { label: "Operativo", tone: "done" }
            : { label: "Necesita atención", tone: "warning" },
          children: infoRows.map((row, idx) =>
            renderGentleKeyValueRow({ ...row, first: idx === 0 }, t, fonts),
          ),
        },
        t,
        fonts,
      ),
    );
}

function renderTypographyPage({ fonts }, t) {
  return v_flex()
    .w_full()
    .gap(14)
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-typography-card",
          icon: "mods/thiscloud-gentle-panel/icons/sparkles.svg",
          title: "Tipografía estilo Gentle GPUI",
          subtitle: "Todas las ventanas, menús y popovers custom de Thiscloud Mod Herdr heredan este kit.",
          badge: fonts?.hasIbmPlexSans && fonts?.hasLilex
            ? { label: "IBM Plex Sans + Lilex activas", tone: "done" }
            : { label: "Fallback del sistema", tone: "warning" },
          children: [
            renderGentleKeyValueRow(
              {
                label: "Fuente de la interfaz",
                value: fonts?.uiFont ?? "IBM Plex Sans",
                mono: false,
                badge: fonts?.hasIbmPlexSans ? { label: "Instalada", tone: "done" } : null,
                first: true,
              },
              t,
              fonts,
            ),
            renderGentleKeyValueRow(
              {
                label: "Fuente monospace",
                value: fonts?.monoFont ?? "Lilex",
                mono: true,
                badge: fonts?.hasLilex ? { label: "Instalada", tone: "done" } : null,
              },
              t,
              fonts,
            ),
            renderGentleKeyValueRow(
              {
                label: "Motor de ventanas",
                value: "Custom frame: none (ui/gentle-window-kit.js)",
                mono: true,
              },
              t,
              fonts,
            ),
          ],
        },
        t,
        fonts,
      ),
    );
}

function renderReviewModeSettingsPage(
  { reviewModeViewModel, reviewPendingConfirm, reviewBusy },
  t,
  fonts,
  { onRequestReviewToggle, onConfirmReviewToggle, onCancelReviewConfirm },
) {
  const vm = reviewModeViewModel;
  const warnColor = t.working ?? t.ansi3 ?? "#e5c07b";
  const children = [
    div()
      .text_size(12.5)
      .text_color(t.muted)
      .child(vm?.summary ?? "Consultando estado…"),
    renderGentleActionRow(
      {
        id: "settings-review-clone",
        title: vm?.repoRow?.title ?? "Este repositorio",
        subtitle: vm?.repoRow?.statusLabel ?? "—",
        actionLabel: vm?.repoRow?.actionLabel ?? "Activar",
        highlighted: true,
        disabled: reviewBusy || Boolean(vm?.repoRow?.disabled),
        onAction: (_e, cx) => onRequestReviewToggle?.("clone", vm.repoRow.nextEnabled, vm.repoRow.blockedByGlobal, cx),
      },
      t,
    ),
    renderGentleActionRow(
      {
        id: "settings-review-global",
        title: vm?.globalRow?.title ?? "Todos los repositorios",
        subtitle: vm?.globalRow?.statusLabel ?? "—",
        actionLabel: vm?.globalRow?.actionLabel ?? "Activar",
        highlighted: false,
        disabled: reviewBusy || Boolean(vm?.globalRow?.disabled),
        onAction: (_e, cx) => onRequestReviewToggle?.("global", vm.globalRow.nextEnabled, false, cx),
      },
      t,
    ),
  ];

  if (reviewPendingConfirm) {
    children.push(
      v_flex()
        .w_full()
        .p(12)
        .gap(10)
        .rounded(10)
        .border(1)
        .border_color(warnColor)
        .bg(t.background ?? t.raised)
        .child(
          div()
            .text_size(12.5)
            .text_color(t.foreground)
            .child(
              buildReviewConfirmationPrompt(reviewPendingConfirm.scope, reviewPendingConfirm.nextEnabled, {
                blockedByGlobal: reviewPendingConfirm.blockedByGlobal,
              }),
            ),
        )
        .child(
          h_flex()
            .w_full()
            .justify_end()
            .gap(8)
            .child(
              renderGentlePillButton(
                {
                  id: "settings-review-cancel",
                  label: "Cancelar",
                  variant: "ghost",
                  disabled: reviewBusy,
                  onClick: (_e, cx) => onCancelReviewConfirm?.(cx),
                },
                t,
              ),
            )
            .child(
              renderGentlePillButton(
                {
                  id: "settings-review-confirm",
                  label: reviewBusy ? "Aplicando…" : (reviewPendingConfirm.nextEnabled ? "Activar" : "Desactivar"),
                  variant: reviewPendingConfirm.nextEnabled ? "primary" : "danger",
                  disabled: reviewBusy,
                  onClick: (_e, cx) => onConfirmReviewToggle?.(reviewPendingConfirm.scope, reviewPendingConfirm.nextEnabled, cx),
                },
                t,
              ),
            ),
        ),
    );
  }

  return v_flex()
    .w_full()
    .gap(14)
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-review-card",
          icon: vm?.enabled
            ? "mods/thiscloud-gentle-panel/icons/eye.svg"
            : "mods/thiscloud-gentle-panel/icons/eye-off.svg",
          title: "Modo de revisión (RDD)",
          badge: { label: vm?.chipLabel ?? "Revisión ?", tone: vm?.enabled ? "done" : "warning" },
          children,
        },
        t,
        fonts,
      ),
    );
}

function renderModelsShortcutsPage(t, fonts, { onOpenProfiles, onOpenProviders, onOpenUsage }) {
  return v_flex()
    .w_full()
    .gap(14)
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-models-shortcuts-card",
          icon: "mods/thiscloud-gentle-panel/icons/sliders.svg",
          title: "Modelos, proveedores y cuotas",
          subtitle: "Abrí cualquiera de las pantallas dedicadas de gestión.",
          children: [
            renderGentleActionRow(
              {
                id: "settings-open-profiles",
                title: "Perfiles de modelos",
                subtitle: "Rutas de modelos por rol y perfil activo",
                actionLabel: "Abrir",
                highlighted: true,
                onAction: (_e, cx) => onOpenProfiles?.(cx),
              },
              t,
            ),
            renderGentleActionRow(
              {
                id: "settings-open-providers",
                title: "Proveedores y credenciales",
                subtitle: "OAuth, suscripciones y claves API (auth.json)",
                actionLabel: "Abrir",
                onAction: (_e, cx) => onOpenProviders?.(cx),
              },
              t,
            ),
            renderGentleActionRow(
              {
                id: "settings-open-usage",
                title: "Uso y estadísticas locales",
                subtitle: "Límites de suscripción, tokens y costos por sesión",
                actionLabel: "Abrir",
                onAction: (_e, cx) => onOpenUsage?.(cx),
              },
              t,
            ),
          ],
        },
        t,
        fonts,
      ),
    );
}

function renderStackUpdatesPage(
  {
    stackUpdatesState = null,
    stackUpdatesChecking = false,
    stackUpdatesError = null,
    stackUpgradePending = null,
    stackUpgradeLaunched = null,
  },
  t,
  fonts,
  { onCheckStackUpdates, onRequestStackUpgrade, onConfirmStackUpgrade, onCancelStackUpgrade },
) {
  const vm = buildStackUpdatesViewModel(stackUpdatesState, {
    checking: stackUpdatesChecking,
    error: stackUpdatesError,
  });
  const accent = t.accent ?? "#f4a1b5";
  const doneColor = t.done ?? t.ansi2 ?? "#4ade80";
  const dangerColor = t.blocked ?? t.ansi1 ?? "#f87171";

  return v_flex()
    .w_full()
    .gap(14)
    .when(Boolean(vm.error), (col) =>
      col.child(
        div()
          .w_full()
          .px(14)
          .py(10)
          .rounded(10)
          .border(1)
          .border_color(dangerColor)
          .bg(t.surface ?? t.chrome)
          .text_size(12)
          .text_color(dangerColor)
          .child(`No se pudo consultar GitHub: ${vm.error}`),
      ),
    )
    .when(Boolean(stackUpgradeLaunched), (col) =>
      col.child(
        div()
          .id("settings-updates-launched-banner")
          .w_full()
          .px(14)
          .py(10)
          .rounded(10)
          .border(1)
          .border_color(doneColor)
          .bg(t.surface ?? t.chrome)
          .text_size(12)
          .text_color(doneColor)
          .child(stackUpgradeLaunched),
      ),
    )
    .when(vm.hasUpdates, (col) =>
      col.child(
        v_flex()
          .id("settings-updates-callout")
          .w_full()
          .p(16)
          .gap(10)
          .rounded(12)
          .border(1)
          .border_color(accent)
          .bg(t.raised ?? t.surface ?? t.chrome)
          .child(
            h_flex()
              .w_full()
              .items_center()
              .gap(8)
              .child(svg("mods/thiscloud-gentle-panel/icons/arrow-up.svg").size(15).text_color(accent))
              .child(
                div()
                  .text_size(13.5)
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(vm.headline),
              ),
          )
          .child(
            div()
              .text_size(12)
              .text_color(t.muted)
              .child(vm.description),
          )
          .when(Boolean(stackUpgradePending), (box) =>
            box.child(
              v_flex()
                .id("settings-updates-confirm-box")
                .w_full()
                .mt(2)
                .p(12)
                .gap(10)
                .rounded(10)
                .border(1)
                .border_color(t.border)
                .bg(t.background ?? t.chrome)
                .child(
                  div()
                    .text_size(12)
                    .text_color(t.foreground)
                    .child(
                      stackUpgradePending.scope === "gentle-shell"
                        ? "Se abrirá una pestaña dedicada en Herdr para correr gentle-shell upgrade --channel main, actualizar Pi/extensiones y sincronizar gentle-ai. ¿Confirmás?"
                        : "Se abrirá una pestaña dedicada en Herdr para actualizar Engram (con backup SQLite verificado), Gentle Shell + Gentle AI en main, Pi y todos los homes configurados. ¿Confirmás?",
                    ),
                )
                .child(
                  h_flex()
                    .gap(8)
                    .child(
                      renderGentlePillButton(
                        {
                          id: "settings-updates-confirm-btn",
                          label: "Confirmar y actualizar",
                          tone: "accent",
                          onClick: (_e, cx) => onConfirmStackUpgrade?.(stackUpgradePending.scope, cx),
                        },
                        t,
                      ),
                    )
                    .child(
                      renderGentlePillButton(
                        {
                          id: "settings-updates-cancel-btn",
                          label: "Cancelar",
                          onClick: (_e, cx) => onCancelStackUpgrade?.(cx),
                        },
                        t,
                      ),
                    ),
                ),
            ),
          )
          .when(!stackUpgradePending, (box) =>
            box.child(
              h_flex()
                .pt(2)
                .gap(8)
                .items_center()
                .child(
                  renderGentlePillButton(
                    {
                      id: "settings-updates-run-all-btn",
                      label: "Actualizar ahora",
                      tone: "accent",
                      onClick: (_e, cx) => onRequestStackUpgrade?.("all", cx),
                    },
                    t,
                  ),
                )
                .when(vm.hasShellOrAiUpdate && vm.hasEngramUpdate, (row) =>
                  row.child(
                    renderGentlePillButton(
                      {
                        id: "settings-updates-run-shell-btn",
                        label: "Solo Gentle Shell (main)",
                        onClick: (_e, cx) => onRequestStackUpgrade?.("gentle-shell", cx),
                      },
                      t,
                    ),
                  ),
                )
                .child(div().flex_1())
                .child(
                  renderGentlePillButton(
                    {
                      id: "settings-updates-check-btn",
                      label: vm.checking ? "Buscando…" : "Buscar actualizaciones",
                      icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
                      disabled: vm.checking,
                      onClick: (_e, cx) => onCheckStackUpdates?.(cx),
                    },
                    t,
                  ),
                ),
            ),
          ),
      ),
    )
    .when(!vm.hasUpdates && Boolean(vm.checkedAt) && !vm.checking, (col) =>
      col.child(
        h_flex()
          .id("settings-updates-uptodate-banner")
          .w_full()
          .px(14)
          .py(12)
          .gap(8)
          .items_center()
          .justify_between()
          .rounded(12)
          .border(1)
          .border_color(t.border)
          .bg(t.surface ?? t.chrome)
          .child(
            h_flex()
              .items_center()
              .gap(8)
              .child(svg("mods/thiscloud-gentle-panel/icons/check.svg").size(15).text_color(doneColor))
              .child(
                div()
                  .text_size(12.5)
                  .text_color(t.foreground)
                  .child("Todo el stack (Gentle Shell, Gentle AI y Engram) está actualizado en main."),
              ),
          )
          .child(
            renderGentlePillButton(
              {
                id: "settings-updates-check-btn",
                label: vm.checking ? "Buscando…" : "Buscar actualizaciones",
                icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
                disabled: vm.checking,
                onClick: (_e, cx) => onCheckStackUpdates?.(cx),
              },
              t,
            ),
          ),
      ),
    )
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-stack-updates-card",
          icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
          title: "Gentle Shell, Gentle AI y Engram",
          subtitle: "Estado del stack instalado respecto a la rama main en GitHub",
          badge: vm.checking
            ? { label: "Buscando…", tone: "muted" }
            : vm.hasUpdates
              ? { label: `${vm.updateCount} disponible${vm.updateCount === 1 ? "" : "s"}`, tone: "accent" }
              : vm.checkedAt
                ? { label: "Al día", tone: "done" }
                : { label: "Sin revisar", tone: "muted" },
          children: vm.rows.map((row, idx) => renderGentleKeyValueRow({ ...row, first: idx === 0 }, t, fonts)),
        },
        t,
        fonts,
      ),
    );
}

/**
 * Renders the full Gentle GPUI-style custom `Configuración` window (`frame: "none"`).
 */
export function renderSettingsModal(
  state,
  t,
  {
    fonts = null,
    onToggleGroup,
    onSelectPage,
    onRefresh,
    onClose,
    onSelectVoiceWaveformStyle,
    onRequestReviewToggle,
    onConfirmReviewToggle,
    onCancelReviewConfirm,
    onCheckStackUpdates,
    onRequestStackUpgrade,
    onConfirmStackUpgrade,
    onCancelStackUpgrade,
    onOpenProfiles,
    onOpenProviders,
    onOpenUsage,
    onKeyDown,
    onToggleExpand,
    onResizeStart,
    onResizeMove,
    onResizeEnd,
  } = {},
) {
  const meta = findSettingsPageMeta(state?.activePage);

  let pageBody;
  if (meta.item.id === "appearance.voice-wave") {
    pageBody = renderVoiceWaveformPage(
      { voiceWaveformStyle: state?.voiceWaveformStyle, previewPhase: state?.previewPhase ?? 1.4 },
      t,
      fonts,
      { onSelectVoiceWaveformStyle },
    );
  } else if (meta.item.id === "appearance.typography") {
    pageBody = renderTypographyPage({ fonts }, t);
  } else if (meta.item.id === "agents.review") {
    pageBody = renderReviewModeSettingsPage(
      {
        reviewModeViewModel: state?.reviewModeViewModel,
        reviewPendingConfirm: state?.reviewPendingConfirm,
        reviewBusy: Boolean(state?.reviewBusy),
      },
      t,
      fonts,
      { onRequestReviewToggle, onConfirmReviewToggle, onCancelReviewConfirm },
    );
  } else if (meta.item.id === "models.shortcuts") {
    pageBody = renderModelsShortcutsPage(t, fonts, { onOpenProfiles, onOpenProviders, onOpenUsage });
  } else if (meta.item.id === "updates.stack") {
    pageBody = renderStackUpdatesPage(
      {
        stackUpdatesState: state?.stackUpdatesState ?? null,
        stackUpdatesChecking: Boolean(state?.stackUpdatesChecking),
        stackUpdatesError: state?.stackUpdatesError ?? null,
        stackUpgradePending: state?.stackUpgradePending ?? null,
        stackUpgradeLaunched: state?.stackUpgradeLaunched ?? null,
      },
      t,
      fonts,
      { onCheckStackUpdates, onRequestStackUpgrade, onConfirmStackUpgrade, onCancelStackUpgrade },
    );
  } else {
    pageBody = renderGentleShellPage(
      { infoRows: state?.infoRows ?? [], healthOk: state?.healthOk !== false },
      t,
      fonts,
    );
  }

  const content = v_flex()
    .w_full()
    .px(28)
    .py(22)
    .gap(16)
    .child(
      v_flex()
        .w_full()
        .gap(4)
        .child(
          div()
            .text_size(GENTLE_TYPOGRAPHY.breadcrumb)
            .font_medium()
            .text_color(t.muted)
            .child(meta.breadcrumb),
        )
        .child(
          div()
            .text_size(GENTLE_TYPOGRAPHY.pageTitle)
            .font_semibold()
            .text_color(t.foreground)
            .child(meta.item.label),
        )
        .child(
          div()
            .text_size(GENTLE_TYPOGRAPHY.pageLead)
            .text_color(t.muted)
            .child(meta.item.subtitle),
        ),
    )
    .child(pageBody);

  return renderGentleWindowShell(
    {
      id: "thiscloud-settings-modal",
      icon: "mods/thiscloud-gentle-panel/icons/settings.svg",
      title: "Configuración",
      subtitle: "Administra Gentle Shell y la experiencia del escritorio",
      fonts,
      sidebarWidth: 236,
      sidebar: renderSettingsSidebar(
        {
          activePage: meta.item.id,
          expandedGroups: state?.expandedGroups ?? {},
          searchQuery: state?.searchQuery ?? "",
          searchInputState: state?.searchInputState ?? null,
        },
        t,
        { onToggleGroup, onSelectPage },
      ),
      content,
      width: state?.width ?? null,
      height: state?.height ?? null,
      isExpanded: Boolean(state?.isExpanded),
      isResizing: Boolean(state?.isResizing),
      focusHandle: state?.focusHandle ?? null,
      onKeyDown,
      onToggleExpand,
      onResizeStart,
      onResizeMove,
      onResizeEnd,
      onRefresh,
      onClose,
      refreshTooltip: "Recargar configuración y estado",
      closeTooltip: "Cerrar Configuración (Esc)",
    },
    t,
  );
}
