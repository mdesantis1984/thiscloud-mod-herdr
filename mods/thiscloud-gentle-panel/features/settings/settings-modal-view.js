import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import {
  GENTLE_TYPOGRAPHY,
  renderGentleActionRow,
  renderGentleBadge,
  renderGentleIcon,
  renderGentleKeyValueRow,
  renderGentlePillButton,
  renderGentleSurfaceCard,
  renderGentleWindowShell,
} from "../../shared/ui/gentle-window-kit.js";
import { resolveBrandIcon } from "../../shared/ui/brand-icons-model.js";
import {
  VOICE_WAVEFORM_STYLE_OPTIONS,
  normalizeVoiceWaveformStyle,
} from "../voice/voice-waveform-model.js";
import {
  VOICE_REPLACEMENTS_FILENAME,
  applyVoiceReplacements,
} from "../voice/voice-replacements-model.js";
import {
  VOICE_DICTATION_ENGINE_OPTIONS,
  VOICE_LANGUAGE_OPTIONS,
  VOICE_TRANSCRIBE_ENGINE_OPTIONS,
  normalizeVoiceSettings,
} from "../voice/voice-settings-model.js";
import { renderVoiceWaveformStrip } from "../voice/voice-waveform-view.js";
import { buildReviewConfirmationPrompt } from "../composer/review-mode-model.js";
import {
  COMPOSER_ALIGNMENT_OPTIONS,
  COMPOSER_DENSITY_OPTIONS,
  MASCOT_POSITION_OPTIONS,
  normalizeComposerLayoutPrefs,
} from "../composer/composer-layout-model.js";
import {
  DEFAULT_SETTINGS_PAGE,
  filterSettingsCategories,
  findSettingsPageMeta,
} from "./settings-modal-model.js";
import {
  buildStackUpdateRunViewModel,
  buildStackUpdatesViewModel,
  isStackUpdateRunVisible,
  resolveLatestUpdateLogForProduct,
} from "./stack-updates-model.js";
import {
  CHANGELOG_PRODUCTS,
  buildChangelogViewModel,
} from "./changelog-model.js";
import {
  GITHUB_LOGIN_COMMAND,
} from "./github-client-model.js";
import {
  MONO_FONT_SIZE_LIMITS,
  UI_FONT_SIZE_LIMITS,
  buildFontOptionsCatalog,
  resolveUiFontScaler,
} from "./typography-model.js";
import {
  CUSTOM_THEME_ID,
  THEME_ACCENT_SWATCHES,
  THEME_MODE_FILTERS,
  THEME_PRESETS,
  filterThemePresets,
} from "./themes-model.js";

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
    fonts = null,
  },
  t,
  { onToggleGroup, onSelectPage },
) {
  const sz = resolveUiFontScaler(fonts);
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
          .child(Input.new(searchInputState).flex_1().min_w(0).when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont)).text_size(sz(12.5))),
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
                          .text_size(sz(12.5))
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
                          .text_size(sz(12.5))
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
  {
    voiceWaveformStyle = "spectrum",
    previewPhase = 1.4,
    voiceSettings = null,
    voiceSettingsStatus = null,
    voiceSettingsBusy = false,
    voiceReplacements = [],
    voiceReplacementsFromInput = null,
    voiceReplacementsToInput = null,
    voiceReplacementsTestInput = null,
    voiceReplacementsTestValue = "",
    voiceReplacementsStatus = null,
    voiceReplacementsError = null,
    voiceReplacementsBusy = false,
  },
  t,
  fonts,
  {
    onSelectVoiceWaveformStyle,
    onUpdateVoiceSettings,
    onAddVoiceReplacement,
    onRemoveVoiceReplacement,
    onMergeSuggestedVoiceReplacements,
  } = {},
) {
  const activeStyle = normalizeVoiceWaveformStyle(voiceWaveformStyle);
  const activeSettings = normalizeVoiceSettings(voiceSettings);
  const sz = resolveUiFontScaler(fonts);
  const accent = t.accent ?? "#f4a1b5";
  const rules = Array.isArray(voiceReplacements) ? voiceReplacements : [];
  const sampleRaw = typeof voiceReplacementsTestValue === "string" && voiceReplacementsTestValue.trim()
    ? voiceReplacementsTestValue
    : "Usamos Disclose Center con Geminai, OpenI y Hat GPT";
  const samplePolished = applyVoiceReplacements(sampleRaw, rules);
  const sampleChanged = samplePolished !== sampleRaw;

  const replacementChildren = [
    // Add rule inline form
    h_flex()
      .w_full()
      .gap(8)
      .items_center()
      .when(Boolean(voiceReplacementsFromInput), (row) =>
        row.child(
          h_flex()
            .flex_1()
            .min_w(0)
            .px(10)
            .py(6)
            .rounded(8)
            .border(1)
            .border_color(t.border)
            .bg(t.input ?? t.background ?? t.chrome)
            .on_mouse_down("left", stopMouseDown)
            .child(
              Input.new(voiceReplacementsFromInput)
                .flex_1()
                .min_w(0)
                .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
                .text_size(sz(12.5)),
            ),
        ),
      )
      .child(
        div()
          .text_size(sz(12))
          .text_color(t.muted)
          .child("→"),
      )
      .when(Boolean(voiceReplacementsToInput), (row) =>
        row.child(
          h_flex()
            .flex_1()
            .min_w(0)
            .px(10)
            .py(6)
            .rounded(8)
            .border(1)
            .border_color(t.border)
            .bg(t.input ?? t.background ?? t.chrome)
            .on_mouse_down("left", stopMouseDown)
            .child(
              Input.new(voiceReplacementsToInput)
                .flex_1()
                .min_w(0)
                .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
                .text_size(sz(12.5)),
            ),
        ),
      )
      .child(
        renderGentlePillButton(
          {
            id: "settings-voice-repl-add-btn",
            label: "+ Agregar",
            variant: "primary",
            disabled: voiceReplacementsBusy,
            onClick: (_e, cx) => onAddVoiceReplacement?.(cx),
          },
          t,
          fonts,
        ),
      ),

    // Quick actions & status
    h_flex()
      .w_full()
      .items_center()
      .justify_between()
      .gap(10)
      .child(
        div()
          .min_w(0)
          .flex_1()
          .text_size(sz(11.5))
          .text_color(t.muted)
          .child(`data/${VOICE_REPLACEMENTS_FILENAME} · Recarga en vivo en cada toma (F8).`),
      )
      .child(
        div()
          .flex_none()
          .child(
            renderGentlePillButton(
              {
                id: "settings-voice-repl-suggest-btn",
                label: "Cargar sugerencias dev/IA",
                variant: "ghost",
                disabled: voiceReplacementsBusy,
                onClick: (_e, cx) => onMergeSuggestedVoiceReplacements?.(cx),
              },
              t,
              fonts,
            ),
          ),
      ),
  ];

  if (voiceReplacementsError) {
    replacementChildren.push(
      div()
        .id("settings-voice-repl-error")
        .w_full()
        .px(10)
        .py(6)
        .rounded(8)
        .bg(t.background ?? t.chrome)
        .text_size(sz(12))
        .text_color(t.blocked ?? t.ansi1 ?? "#e06c75")
        .child(voiceReplacementsError),
    );
  } else if (voiceReplacementsStatus) {
    replacementChildren.push(
      div()
        .id("settings-voice-repl-status")
        .w_full()
        .px(10)
        .py(6)
        .rounded(8)
        .bg(t.background ?? t.chrome)
        .text_size(sz(12))
        .text_color(t.ready ?? t.ansi2 ?? "#98c379")
        .child(voiceReplacementsStatus),
    );
  }

  // Live tester
  replacementChildren.push(
    v_flex()
      .id("settings-voice-repl-tester")
      .w_full()
      .p(12)
      .gap(6)
      .rounded(10)
      .border(1)
      .border_color(t.border)
      .bg(t.background ?? t.chrome)
      .child(
        div()
          .text_size(sz(11))
          .font_semibold()
          .text_color(t.muted)
          .child("PROBADOR EN VIVO"),
      )
      .when(Boolean(voiceReplacementsTestInput), (box) =>
        box.child(
          h_flex()
            .w_full()
            .px(8)
            .py(5)
            .rounded(7)
            .border(1)
            .border_color(t.border)
            .bg(t.input ?? t.surface ?? t.raised)
            .on_mouse_down("left", stopMouseDown)
            .child(
              Input.new(voiceReplacementsTestInput)
                .flex_1()
                .min_w(0)
                .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
                .text_size(sz(12.5)),
            ),
        ),
      )
      .child(
        h_flex()
          .w_full()
          .gap(6)
          .items_center()
          .child(
            div()
              .text_size(sz(11.5))
              .text_color(t.muted)
              .child("Resultado:"),
          )
          .child(
            div()
              .min_w(0)
              .flex_1()
              .text_size(sz(12))
              .font_medium()
              .text_color(sampleChanged ? (t.ready ?? t.accent ?? t.foreground) : t.foreground)
              .child(samplePolished),
          ),
      ),
  );

  // Active rules list
  if (rules.length === 0) {
    replacementChildren.push(
      div()
        .w_full()
        .py(10)
        .text_size(sz(12))
        .text_color(t.muted)
        .child("Todavía no hay reglas cargadas. Agregá una arriba o tocá «Cargar sugerencias dev/IA»."),
    );
  } else {
    replacementChildren.push(
      v_flex()
        .id("settings-voice-repl-list")
        .w_full()
        .gap(6)
        .children(
          rules.map((rule, idx) =>
            h_flex()
              .id(`settings-voice-repl-row-${idx}`)
              .w_full()
              .px(12)
              .py(8)
              .gap(10)
              .rounded(9)
              .border(1)
              .border_color(t.border)
              .bg(t.background ?? t.chrome)
              .items_center()
              .justify_between()
              .child(
                h_flex()
                  .min_w(0)
                  .flex_1()
                  .gap(8)
                  .items_center()
                  .child(
                    div()
                      .text_size(sz(12.5))
                      .text_color(t.muted)
                      .child(rule.from),
                  )
                  .child(
                    div()
                      .text_size(sz(12))
                      .text_color(accent)
                      .child("→"),
                  )
                  .child(
                    div()
                      .text_size(sz(12.5))
                      .font_semibold()
                      .text_color(t.foreground)
                      .child(rule.to),
                  ),
              )
              .child(
                renderGentlePillButton(
                  {
                    id: `settings-voice-repl-del-${idx}`,
                    label: "Eliminar",
                    variant: "ghost",
                    disabled: voiceReplacementsBusy,
                    onClick: (_e, cx) => onRemoveVoiceReplacement?.(rule.from, cx),
                  },
                  t,
                  fonts,
                ),
              ),
          ),
        ),
    );
  }

  const engineCardChildren = [
    v_flex()
      .w_full()
      .gap(6)
      .child(
        div()
          .text_size(sz(11.5))
          .font_semibold()
          .text_color(t.muted ?? "#9ca3af")
          .child("Motor de dictado en vivo (F8)"),
      )
      .children(
        VOICE_DICTATION_ENGINE_OPTIONS.map((opt) => {
          const selected = activeSettings.dictationEngine === opt.id;
          return div()
            .id(`settings-voice-dictation-${opt.id}`)
            .w_full()
            .px(11)
            .py(8)
            .rounded(8)
            .bg(selected ? (t.selected ?? t.raised ?? t.surface) : (t.surface ?? t.background))
            .border_1()
            .border_color(selected ? accent : (t.border ?? "#263044"))
            .cursor_pointer()
            .on_click((_e, cx) => {
              if (!voiceSettingsBusy) {
                onUpdateVoiceSettings?.({ ...activeSettings, dictationEngine: opt.id }, cx);
              }
            })
            .child(
              h_flex()
                .w_full()
                .justify_between()
                .items_center()
                .gap(8)
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(2)
                    .child(
                      div()
                        .text_size(sz(12.5))
                        .when(selected, (el) => el.font_semibold())
                        .when(!selected, (el) => el.font_medium())
                        .text_color(t.foreground ?? "#e8edf7")
                        .child(opt.label),
                    )
                    .child(
                      div()
                        .text_size(sz(11))
                        .text_color(t.muted ?? "#8b98b2")
                        .child(opt.description),
                    ),
                )
                .when(selected, (row) =>
                  row.child(renderGentleBadge({ label: "Activo", tone: "accent", mono: true }, t, fonts)),
                ),
            );
        }),
      ),
    v_flex()
      .w_full()
      .gap(6)
      .pt(4)
      .child(
        div()
          .text_size(sz(11.5))
          .font_semibold()
          .text_color(t.muted ?? "#9ca3af")
          .child("Motor de transcripción de adjuntos (audio y video)"),
      )
      .children(
        VOICE_TRANSCRIBE_ENGINE_OPTIONS.map((opt) => {
          const selected = activeSettings.transcribeEngine === opt.id;
          return div()
            .id(`settings-voice-transcribe-${opt.id}`)
            .w_full()
            .px(11)
            .py(8)
            .rounded(8)
            .bg(selected ? (t.selected ?? t.raised ?? t.surface) : (t.surface ?? t.background))
            .border_1()
            .border_color(selected ? accent : (t.border ?? "#263044"))
            .cursor_pointer()
            .on_click((_e, cx) => {
              if (!voiceSettingsBusy) {
                onUpdateVoiceSettings?.({ ...activeSettings, transcribeEngine: opt.id }, cx);
              }
            })
            .child(
              h_flex()
                .w_full()
                .justify_between()
                .items_center()
                .gap(8)
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(2)
                    .child(
                      div()
                        .text_size(sz(12.5))
                        .when(selected, (el) => el.font_semibold())
                        .when(!selected, (el) => el.font_medium())
                        .text_color(t.foreground ?? "#e8edf7")
                        .child(opt.label),
                    )
                    .child(
                      div()
                        .text_size(sz(11))
                        .text_color(t.muted ?? "#8b98b2")
                        .child(opt.description),
                    ),
                )
                .when(selected, (row) =>
                  row.child(renderGentleBadge({ label: "Activo", tone: "accent", mono: true }, t, fonts)),
                ),
            );
        }),
      ),
    v_flex()
      .w_full()
      .gap(6)
      .pt(4)
      .child(
        div()
          .text_size(sz(11.5))
          .font_semibold()
          .text_color(t.muted ?? "#9ca3af")
          .child("Idioma predeterminado (pack en-es-it-pt + tinylid)"),
      )
      .child(
        h_flex()
          .w_full()
          .flex_wrap()
          .gap(6)
          .children(
            VOICE_LANGUAGE_OPTIONS.map((opt) => {
              const selected = activeSettings.language === opt.id;
              return renderGentlePillButton(
                {
                  id: `settings-voice-lang-${opt.id}`,
                  label: opt.label,
                  variant: selected ? "primary" : "ghost",
                  disabled: voiceSettingsBusy,
                  onClick: (_e, cx) => onUpdateVoiceSettings?.({ ...activeSettings, language: opt.id }, cx),
                },
                t,
                fonts,
              );
            }),
          ),
      ),
  ];

  if (voiceSettingsStatus) {
    engineCardChildren.push(
      div()
        .id("settings-voice-engine-status")
        .text_size(sz(11.5))
        .text_color(t.done ?? "#34d399")
        .child(voiceSettingsStatus),
    );
  }

  return v_flex()
    .w_full()
    .gap(14)
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-voice-engine-card",
          icon: "mods/thiscloud-gentle-panel/icons/mic.svg",
          title: "Motor de voz y transcripción local",
          subtitle: "Telegram TinyASR INT4 usa ~90 MiB de RAM y ~36 MB en disco (0 VRAM). Se aplica al próximo dictado (F8) o adjunto.",
          badge: { label: `${activeSettings.dictationEngine} · ${activeSettings.language}`, tone: "accent", mono: true },
          children: engineCardChildren,
        },
        t,
        fonts,
      ),
    )
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-voice-replacements-card",
          icon: "mods/thiscloud-gentle-panel/icons/sparkles.svg",
          title: "Diccionario nativo de reemplazos de voz",
          subtitle: "Corrige en vivo términos técnicos, marcas o acrónimos mal transcritos por el motor local de Thiscloud Mod Herdr.",
          badge: { label: `${rules.length} ${rules.length === 1 ? "regla" : "reglas"}`, tone: rules.length > 0 ? "accent" : "muted", mono: true },
          children: replacementChildren,
        },
        t,
        fonts,
      ),
    )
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
                          .text_size(sz(13.5))
                          .font_semibold()
                          .text_color(t.foreground)
                          .child(opt.label),
                      )
                      .child(
                        div()
                          .text_size(sz(12))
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

function renderGentleShellPage(
  { infoRows = [], healthOk = true, cleanSessionScreen = true },
  t,
  fonts,
  { onToggleCleanSessionScreen } = {},
) {
  const sz = resolveUiFontScaler(fonts);
  const enabled = cleanSessionScreen !== false;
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
    )
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-clean-session-screen-card",
          icon: "mods/thiscloud-gentle-panel/icons/sparkles.svg",
          title: "Pantalla limpia de sesión",
          subtitle: "Oculta el banner y los listados iniciales al abrir el agente, y limpia la pantalla completa al hacer /new o /quit.",
          badge: enabled
            ? { label: "Activa", tone: "done" }
            : { label: "Desactivada", tone: "muted" },
          children: [
            h_flex()
              .w_full()
              .items_center()
              .justify_between()
              .gap(12)
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(sz(12))
                  .text_color(t.muted)
                  .child(
                    enabled
                      ? "Arranque sin banner ni [Skills]/[Extensions] y limpieza cross-platform en /new y /quit."
                      : "Muestra el banner inicial y conserva el historial en pantalla al iniciar o cerrar sesión.",
                  ),
              )
              .child(
                renderGentlePillButton(
                  {
                    id: "settings-clean-session-screen-toggle",
                    label: enabled ? "Mostrar banner" : "Activar pantalla limpia",
                    variant: enabled ? "neutral" : "accent",
                    onClick: (_e, cx) => onToggleCleanSessionScreen?.(!enabled, cx),
                  },
                  t,
                  fonts,
                ),
              ),
          ],
        },
        t,
        fonts,
      ),
    );
}

function renderThemePreviewCard(preset, isActive, t, { onSelectTheme, fonts = null }) {
  const sz = resolveUiFontScaler(fonts);
  const p = preset.preview;
  return v_flex()
    .id(`settings-theme-card-${preset.id}`)
    .flex_1()
    .min_w(0)
    .p(10)
    .gap(8)
    .rounded(11)
    .border(isActive ? 2 : 1)
    .border_color(isActive ? (t.accent ?? p.accent) : t.border)
    .bg(isActive ? (t.raised ?? t.hover) : (t.chrome ?? t.background))
    .cursor_pointer()
    .hover((s) => s.border_color(t.accent ?? p.accent))
    .on_mouse_down("left", stopMouseDown)
    .on_click((_e, cx) => onSelectTheme?.(preset.id, cx))
    .child(
      // Mini desktop preview matching Gentle GPUI theme cards (zero GPU blur/shaders)
      v_flex()
        .w_full()
        .h(74)
        .p(8)
        .gap(5)
        .rounded(8)
        .border(1)
        .border_color(p.border)
        .bg(p.bg)
        .justify_between()
        .child(
          v_flex()
            .w_full()
            .gap(4)
            .child(
              h_flex()
                .w_full()
                .gap(5)
                .items_center()
                .child(div().w(44).h(4).rounded(2).bg(p.accent))
                .child(div().w(68).h(4).rounded(2).bg(p.fg).opacity(0.45)),
            )
            .child(div().w(96).h(3.5).rounded(2).bg(p.fg).opacity(0.28)),
        )
        .child(
          h_flex()
            .w_full()
            .h(22)
            .px(6)
            .rounded(6)
            .border(1)
            .border_color(p.border)
            .bg(p.surface)
            .items_center()
            .justify_between()
            .child(
              h_flex()
                .gap(4)
                .items_center()
                .child(div().w(18).h(3.5).rounded(2).bg(p.fg).opacity(0.35))
                .child(div().w(14).h(3.5).rounded(2).bg(p.fg).opacity(0.2)),
            )
            .child(div().size(13).rounded(6.5).bg(p.accent)),
        ),
    )
    .child(
      h_flex()
        .w_full()
        .items_center()
        .justify_between()
        .gap(6)
        .child(
          h_flex()
            .gap(4)
            .items_center()
            .children(
              p.swatches.map((hex, i) =>
                div().id(`swatch-${preset.id}-${i}`).size(7).rounded(3.5).bg(hex),
              ),
            ),
        )
        .when(isActive, (el) =>
          el.child(div().text_size(sz(10)).font_semibold().text_color(t.accent ?? p.accent).child("Activo")),
        ),
    )
    .child(
      div()
        .text_size(sz(12))
        .font_semibold()
        .text_color(t.foreground)
        .truncate()
        .child(preset.name),
    );
}

function renderThemesPage(
  {
    activeThemeId = "rosefall-pink",
    themeSearchQuery = "",
    themeSearchInputState = null,
    themeModeFilter = "all",
    themeStatusMsg = null,
    themeErrorMsg = null,
    themeAccentInputState = null,
  },
  t,
  fonts,
  {
    onSelectTheme,
    onSetThemeModeFilter,
    onPickAccentSwatch,
    onApplyCustomAccent,
    onImportTheme,
    onExportTheme,
    onResetDefaultTheme,
  },
) {
  const sz = resolveUiFontScaler(fonts);
  const accent = t.accent ?? "#f4a1b5";
  const doneColor = t.done ?? "#8ccf7e";
  const dangerColor = t.blocked ?? "#e06c75";
  const filtered = filterThemePresets(THEME_PRESETS, {
    query: themeSearchQuery,
    mode: themeModeFilter,
  });

  // Pair cards into 2-column rows for clean GPUI grid alignment
  const rows = [];
  for (let i = 0; i < filtered.length; i += 2) {
    const left = filtered[i];
    const right = filtered[i + 1] ?? null;
    rows.push(
      h_flex()
        .id(`settings-theme-row-${i}`)
        .w_full()
        .gap(10)
        .child(renderThemePreviewCard(left, activeThemeId === left.id, t, { onSelectTheme, fonts }))
        .child(
          right
            ? renderThemePreviewCard(right, activeThemeId === right.id, t, { onSelectTheme, fonts })
            : div().flex_1(),
        ),
    );
  }

  return v_flex()
    .w_full()
    .gap(14)
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-themes-gallery-card",
          icon: "mods/thiscloud-gentle-panel/icons/sparkles.svg",
          title: "Esquema de colores en vivo",
          subtitle: "Se aplica al instante con app.theme de Herdr sin blur GPU ni consumo extra de memoria.",
          badge: {
            label: activeThemeId === CUSTOM_THEME_ID ? "Personalizado" : `Activo: ${activeThemeId}`,
            tone: "accent",
            mono: true,
          },
          children: [
            // Search + mode filter row (matching Gentle GPUI `image2.png`)
            h_flex()
              .w_full()
              .gap(8)
              .items_center()
              .when(Boolean(themeSearchInputState), (el) =>
                el.child(
                  h_flex()
                    .flex_1()
                    .min_w(0)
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
                    .child(Input.new(themeSearchInputState).flex_1().min_w(0).when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont)).text_size(sz(12.5))),
                ),
              )
              .child(
                h_flex()
                  .gap(4)
                  .flex_none()
                  .children(
                    THEME_MODE_FILTERS.map((f) => {
                      const selected = themeModeFilter === f.id;
                      return div()
                        .id(`settings-theme-filter-${f.id}`)
                        .px(10)
                        .py(6)
                        .rounded(8)
                        .border(1)
                        .border_color(selected ? accent : t.border)
                        .bg(selected ? (t.selected ?? t.raised) : (t.chrome ?? t.background))
                        .cursor_pointer()
                        .text_size(sz(11.5))
                        .font_medium()
                        .text_color(selected ? t.foreground : t.muted)
                        .hover((s) => s.bg(t.hover).text_color(t.foreground))
                        .on_mouse_down("left", stopMouseDown)
                        .on_click((_e, cx) => onSetThemeModeFilter?.(f.id, cx))
                        .child(f.label);
                    }),
                  ),
              ),
            ...(rows.length > 0
              ? rows
              : [
                  div()
                    .py(12)
                    .text_size(sz(12))
                    .text_color(t.muted)
                    .child("No hay temas que coincidan con ese filtro."),
                ]),
          ],
        },
        t,
        fonts,
      ),
    )
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-themes-custom-card",
          icon: "mods/thiscloud-gentle-panel/icons/sliders.svg",
          title: "Personalizar acento e Importar / Exportar JSON",
          subtitle: "Compatible con esquemas JSON de Herdr y de Gentle GPUI (vars + colors).",
          badge: { label: "0 % overhead", tone: "done" },
          children: [
            h_flex()
              .w_full()
              .gap(8)
              .items_center()
              .flex_wrap()
              .child(div().text_size(sz(11.5)).text_color(t.muted).child("Acento en vivo:"))
              .children(
                THEME_ACCENT_SWATCHES.map((sw) =>
                  div()
                    .id(`settings-accent-swatch-${sw.hex.slice(1)}`)
                    .size(20)
                    .rounded(10)
                    .border(1)
                    .border_color(t.border)
                    .bg(sw.hex)
                    .cursor_pointer()
                    .tooltip(`${sw.label} (${sw.hex})`)
                    .hover((s) => s.border_color(t.foreground))
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => onPickAccentSwatch?.(sw.hex, cx)),
                ),
              ),
            h_flex()
              .w_full()
              .gap(8)
              .items_center()
              .when(Boolean(themeAccentInputState), (el) =>
                el.child(
                  h_flex()
                    .w(150)
                    .h(32)
                    .px(9)
                    .items_center()
                    .rounded(8)
                    .border(1)
                    .border_color(t.border)
                    .bg(t.input ?? t.background)
                    .on_mouse_down("left", stopMouseDown)
                    .child(Input.new(themeAccentInputState).flex_1().min_w(0).when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont)).text_size(sz(12.5))),
                ),
              )
              .child(
                renderGentlePillButton(
                  {
                    id: "settings-theme-apply-hex",
                    label: "Aplicar hex en vivo",
                    tone: "accent",
                    onClick: (_e, cx) => onApplyCustomAccent?.(cx),
                  },
                  t,
                  fonts,
                ),
              )
              .child(
                renderGentlePillButton(
                  {
                    id: "settings-theme-import-btn",
                    label: "Importar JSON",
                    onClick: (_e, cx) => onImportTheme?.(cx),
                  },
                  t,
                  fonts,
                ),
              )
              .child(
                renderGentlePillButton(
                  {
                    id: "settings-theme-export-btn",
                    label: "Exportar JSON",
                    onClick: (_e, cx) => onExportTheme?.(cx),
                  },
                  t,
                  fonts,
                ),
              )
              .child(
                renderGentlePillButton(
                  {
                    id: "settings-theme-reset-btn",
                    label: "Restaurar",
                    onClick: (_e, cx) => onResetDefaultTheme?.(cx),
                  },
                  t,
                  fonts,
                ),
              ),
            ...(themeStatusMsg
              ? [
                  div()
                    .px(10)
                    .py(7)
                    .rounded(8)
                    .border(1)
                    .border_color(doneColor)
                    .bg(t.raised ?? t.chrome)
                    .text_size(sz(11.5))
                    .text_color(doneColor)
                    .child(themeStatusMsg),
                ]
              : []),
            ...(themeErrorMsg
              ? [
                  div()
                    .px(10)
                    .py(7)
                    .rounded(8)
                    .border(1)
                    .border_color(dangerColor)
                    .bg(t.raised ?? t.chrome)
                    .text_size(sz(11.5))
                    .text_color(dangerColor)
                    .child(themeErrorMsg),
                ]
              : []),
          ],
        },
        t,
        fonts,
      ),
    );
}

function renderTypographyPage(
  {
    fonts,
    availableFonts = [],
    zoomPercent = 100,
    uiFontSize = UI_FONT_SIZE_LIMITS.default,
    terminalFontSize = MONO_FONT_SIZE_LIMITS.default,
    openFontPicker = null,
    fontSearchQuery = "",
    fontSearchInputState = null,
    fontListScroll = null,
    typographyStatusMsg = null,
  },
  t,
  {
    onZoomOut,
    onZoomReset,
    onZoomIn,
    onUiFontSizeDecrease,
    onUiFontSizeIncrease,
    onFontSizeDecrease,
    onFontSizeIncrease,
    onToggleFontPicker,
    onSelectUiFont,
    onSelectMonoFont,
    onResetTypography,
  } = {},
) {
  const ts = fonts?.typeScale ?? GENTLE_TYPOGRAPHY;
  const accent = t.accent ?? "#f4a1b5";
  const doneColor = t.done ?? "#8ccf7e";
  const warnColor = t.working ?? "#e5c07b";
  const monoFont = fonts?.monoFont ?? "Lilex";
  const uiFont = fonts?.uiFont ?? "IBM Plex Sans";
  const uiPx = Number(uiFontSize) || UI_FONT_SIZE_LIMITS.default;
  const monoPx = Number(terminalFontSize) || MONO_FONT_SIZE_LIMITS.default;
  const isDefaultStack = !fonts?.isCustomUiFont
    && !fonts?.isCustomMonoFont
    && uiPx === UI_FONT_SIZE_LIMITS.default
    && monoPx === MONO_FONT_SIZE_LIMITS.default
    && zoomPercent === 100;

  const renderFontPickerDrawer = (kind) => {
    if (openFontPicker !== kind) return null;
    const isMono = kind === "mono";
    const activeName = isMono ? monoFont : uiFont;
    const options = buildFontOptionsCatalog(availableFonts, kind, fontSearchQuery).slice(0, 60);
    return v_flex()
      .id(`settings-font-picker-${kind}`)
      .w_full()
      .mt(4)
      .p(10)
      .gap(8)
      .rounded(10)
      .border(1)
      .border_color(accent)
      .bg(t.background ?? t.chrome)
      .child(
        h_flex()
          .w_full()
          .gap(8)
          .items_center()
          .child(
            h_flex()
              .flex_1()
              .min_w(0)
              .h(32)
              .px(9)
              .gap(7)
              .items_center()
              .rounded(8)
              .border(1)
              .border_color(t.border)
              .bg(t.input ?? t.surface ?? t.chrome)
              .on_mouse_down("left", stopMouseDown)
              .child(svg("mods/thiscloud-gentle-panel/icons/search.svg").size(13).text_color(t.muted))
              .when(Boolean(fontSearchInputState), (box) =>
                box.child(Input.new(fontSearchInputState).flex_1().min_w(0)),
              ),
          )
          .child(
            div()
              .text_size(ts.badge)
              .text_color(t.muted)
              .flex_none()
              .child(`${options.length} fuentes`),
          ),
      )
      .child(
        v_flex()
          .id(`settings-font-picker-list-${kind}`)
          .w_full()
          .h(184)
          .min_h(0)
          .overflow_y_scrollbar()
          .when(Boolean(fontListScroll), (sc) => sc.track_scroll(fontListScroll))
          .gap(3)
          .when(options.length === 0, (list) =>
            list.child(
              div()
                .px(8)
                .py(10)
                .text_size(ts.rowSub)
                .text_color(t.muted)
                .child("No se encontraron fuentes con ese filtro."),
            ),
          )
          .when(options.length > 0, (list) =>
            list.children(
              options.map((opt, idx) => {
                const selected = opt.name.toLowerCase() === activeName.toLowerCase();
                return h_flex()
                  .id(`settings-font-opt-${kind}-${idx}`)
                  .w_full()
                  .px(10)
                  .py(6)
                  .gap(10)
                  .items_center()
                  .justify_between()
                  .rounded(7)
                  .cursor_pointer()
                  .border(1)
                  .border_color(selected ? accent : t.border)
                  .bg(selected ? (t.selected ?? t.raised) : (t.surface ?? t.chrome))
                  .hover((s) => s.bg(t.hover))
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => {
                    if (isMono) onSelectMonoFont?.(opt.name, cx);
                    else onSelectUiFont?.(opt.name, cx);
                  })
                  .child(
                    h_flex()
                      .flex_1()
                      .min_w(0)
                      .gap(8)
                      .items_center()
                      .child(
                        div()
                          .text_size(ts.kvValue)
                          .font_medium()
                          .font_family(opt.name)
                          .text_color(selected ? t.foreground : t.muted)
                          .truncate()
                          .child(opt.name),
                      )
                      .when(opt.recommended, (row) =>
                        row.child(renderGentleBadge({ label: "Sugerida", tone: "muted" }, t, fonts)),
                      ),
                  )
                  .child(
                    h_flex()
                      .gap(8)
                      .items_center()
                      .flex_none()
                      .child(
                        div()
                          .text_size(ts.rowSub)
                          .font_family(opt.name)
                          .text_color(t.dim ?? t.muted)
                          .child(isMono ? "00 Il1 {}" : "Aa Éé Ññ"),
                      )
                      .when(selected, (row) =>
                        row.child(svg("mods/thiscloud-gentle-panel/icons/check.svg").size(13).text_color(doneColor)),
                      ),
                  );
              }),
            ),
          ),
      );
  };

  return v_flex()
    .id("settings-typography-page")
    .w_full()
    .gap(14)
    .when(Boolean(typographyStatusMsg), (col) =>
      col.child(
        div()
          .id("settings-typography-status-banner")
          .w_full()
          .px(12)
          .py(8)
          .rounded(9)
          .border(1)
          .border_color(doneColor)
          .bg(t.surface ?? t.chrome)
          .text_size(ts.rowSub)
          .text_color(doneColor)
          .child(typographyStatusMsg),
      ),
    )
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-reading-desk-card",
          icon: "mods/thiscloud-gentle-panel/icons/sparkles.svg",
          title: "Tamaños en vivo y Mesa de lectura",
          subtitle: "Ajustá el tamaño de interfaz de Thiscloud Mod, la fuente monospace/terminal y el zoom global.",
          badge: { label: `UI ${uiPx} px · Mono ${monoPx} px · ${zoomPercent}%`, tone: "accent", mono: true },
          right: !isDefaultStack
            ? renderGentlePillButton(
                {
                  id: "settings-typography-reset-btn",
                  label: "Restablecer",
                  icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
                  onClick: (_e, cx) => onResetTypography?.(cx),
                },
                t,
                fonts,
              )
            : null,
          children: [
            h_flex()
              .w_full()
              .items_center()
              .justify_between()
              .gap(10)
              .flex_wrap()
              .child(
                h_flex()
                  .gap(6)
                  .items_center()
                  .child(div().text_size(ts.rowSub).text_color(t.muted).child("Interfaz:"))
                  .child(
                    renderGentlePillButton(
                      {
                        id: "settings-ui-font-dec",
                        label: "−",
                        disabled: uiPx <= UI_FONT_SIZE_LIMITS.min,
                        onClick: (_e, cx) => onUiFontSizeDecrease?.(cx),
                      },
                      t,
                      fonts,
                    ),
                  )
                  .child(
                    div()
                      .id("settings-ui-font-size-val")
                      .text_size(ts.kvValue)
                      .font_semibold()
                      .text_color(t.foreground)
                      .child(`${uiPx} px`),
                  )
                  .child(
                    renderGentlePillButton(
                      {
                        id: "settings-ui-font-inc",
                        label: "+",
                        disabled: uiPx >= UI_FONT_SIZE_LIMITS.max,
                        onClick: (_e, cx) => onUiFontSizeIncrease?.(cx),
                      },
                      t,
                      fonts,
                    ),
                  ),
              )
              .child(
                h_flex()
                  .gap(6)
                  .items_center()
                  .child(div().text_size(ts.rowSub).text_color(t.muted).child("Monospace / Terminal:"))
                  .child(
                    renderGentlePillButton(
                      {
                        id: "settings-font-dec",
                        label: "−",
                        disabled: monoPx <= MONO_FONT_SIZE_LIMITS.min,
                        onClick: (_e, cx) => onFontSizeDecrease?.(cx),
                      },
                      t,
                      fonts,
                    ),
                  )
                  .child(
                    div()
                      .id("settings-mono-font-size-val")
                      .text_size(ts.kvValue)
                      .font_semibold()
                      .text_color(t.foreground)
                      .child(`${monoPx} px`),
                  )
                  .child(
                    renderGentlePillButton(
                      {
                        id: "settings-font-inc",
                        label: "+",
                        disabled: monoPx >= MONO_FONT_SIZE_LIMITS.max,
                        onClick: (_e, cx) => onFontSizeIncrease?.(cx),
                      },
                      t,
                      fonts,
                    ),
                  ),
              )
              .child(
                h_flex()
                  .gap(6)
                  .items_center()
                  .child(div().text_size(ts.rowSub).text_color(t.muted).child("Zoom:"))
                  .child(
                    renderGentlePillButton(
                      { id: "settings-zoom-out", label: "−", onClick: (_e, cx) => onZoomOut?.(cx) },
                      t,
                      fonts,
                    ),
                  )
                  .child(
                    renderGentlePillButton(
                      { id: "settings-zoom-reset", label: `${zoomPercent}%`, onClick: (_e, cx) => onZoomReset?.(cx) },
                      t,
                      fonts,
                    ),
                  )
                  .child(
                    renderGentlePillButton(
                      { id: "settings-zoom-in", label: "+", onClick: (_e, cx) => onZoomIn?.(cx) },
                      t,
                      fonts,
                    ),
                  ),
              ),
            // 3-card Reading Desk reflecting LIVE chosen fonts & sizes
            h_flex()
              .id("settings-reading-desk-grid")
              .w_full()
              .gap(10)
              .child(
                v_flex()
                  .flex_1()
                  .min_w(0)
                  .p(12)
                  .gap(6)
                  .rounded(10)
                  .border(1)
                  .border_color(t.border)
                  .bg(t.raised ?? t.chrome)
                  .child(div().font_family(uiFont).text_size(Math.round(uiPx * 1.45)).font_semibold().text_color(warnColor).child("Aa Éé Ññ"))
                  .child(div().font_family(uiFont).text_size(uiPx).text_color(t.foreground).truncate().child("Cambios listos para revisar"))
                  .child(div().text_size(ts.badge).text_color(t.muted).truncate().child(`Interfaz · ${uiFont} · ${uiPx} px`)),
              )
              .child(
                v_flex()
                  .flex_1()
                  .min_w(0)
                  .p(12)
                  .gap(6)
                  .rounded(10)
                  .border(1)
                  .border_color(t.border)
                  .bg(t.background ?? t.chrome)
                  .child(div().font_family(monoFont).text_size(Math.round(monoPx * 1.2)).font_semibold().text_color(warnColor).child("00 Il1 {}"))
                  .child(div().font_family(monoFont).text_size(Math.max(10, monoPx - 2)).text_color(accent).truncate().child('let id = "00Il1";'))
                  .child(div().text_size(ts.badge).text_color(t.muted).truncate().child(`Código · ${monoFont} · ${monoPx} px`)),
              )
              .child(
                v_flex()
                  .flex_1()
                  .min_w(0)
                  .p(12)
                  .gap(6)
                  .rounded(10)
                  .border(1)
                  .border_color(t.border)
                  .bg(t.background ?? t.chrome)
                  .child(div().font_family(monoFont).text_size(Math.round(monoPx * 1.15)).font_semibold().text_color(doneColor).child("> ~/"))
                  .child(div().font_family(monoFont).text_size(Math.max(10, monoPx - 2)).text_color(t.foreground).truncate().child("main > git diff"))
                  .child(div().text_size(ts.badge).text_color(t.muted).truncate().child(`Terminal · ${monoPx} px`)),
              ),
          ],
        },
        t,
        fonts,
      ),
    )
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-typography-card",
          icon: "mods/thiscloud-gentle-panel/icons/commands.svg",
          title: "Fuentes activas",
          subtitle: "Elegí la tipografía de la interfaz y la fuente monospace desde las fuentes instaladas en tu máquina.",
          badge: { label: `${uiFont} + ${monoFont}`, tone: "done" },
          children: [
            v_flex()
              .w_full()
              .gap(4)
              .child(
                h_flex()
                  .id("settings-ui-font-row")
                  .w_full()
                  .py(8)
                  .gap(12)
                  .items_center()
                  .justify_between()
                  .child(
                    v_flex()
                      .flex_1()
                      .min_w(0)
                      .gap(2)
                      .child(
                        h_flex()
                          .gap(8)
                          .items_center()
                          .child(div().text_size(ts.kvLabel).text_color(t.muted).child("Fuente de la interfaz"))
                          .child(
                            renderGentleBadge(
                              { label: fonts?.uiFontInstalled === false ? "Fallback" : "Instalada", tone: fonts?.uiFontInstalled === false ? "warning" : "done" },
                              t,
                              fonts,
                            ),
                          ),
                      )
                      .child(
                        div()
                          .id("settings-ui-font-active-name")
                          .font_family(uiFont)
                          .text_size(ts.cardTitle)
                          .font_semibold()
                          .text_color(t.foreground)
                          .truncate()
                          .child(`${uiFont} · ${uiPx} px`),
                      ),
                  )
                  .child(
                    renderGentlePillButton(
                      {
                        id: "settings-change-ui-font-btn",
                        label: openFontPicker === "ui" ? "Cerrar lista" : "Cambiar fuente",
                        icon: openFontPicker === "ui"
                          ? "mods/thiscloud-gentle-panel/icons/x.svg"
                          : "mods/thiscloud-gentle-panel/icons/edit.svg",
                        variant: openFontPicker === "ui" ? "primary" : "ghost",
                        onClick: (_e, cx) => onToggleFontPicker?.("ui", cx),
                      },
                      t,
                      fonts,
                    ),
                  ),
              )
              .when(openFontPicker === "ui", (el) => el.child(renderFontPickerDrawer("ui"))),
            v_flex()
              .w_full()
              .pt(4)
              .border_t_1()
              .border_color(t.border)
              .gap(4)
              .child(
                h_flex()
                  .id("settings-mono-font-row")
                  .w_full()
                  .py(8)
                  .gap(12)
                  .items_center()
                  .justify_between()
                  .child(
                    v_flex()
                      .flex_1()
                      .min_w(0)
                      .gap(2)
                      .child(
                        h_flex()
                          .gap(8)
                          .items_center()
                          .child(div().text_size(ts.kvLabel).text_color(t.muted).child("Fuente monospace"))
                          .child(
                            renderGentleBadge(
                              { label: fonts?.monoFontInstalled === false ? "Fallback" : "Instalada", tone: fonts?.monoFontInstalled === false ? "warning" : "done" },
                              t,
                              fonts,
                            ),
                          ),
                      )
                      .child(
                        div()
                          .id("settings-mono-font-active-name")
                          .font_family(monoFont)
                          .text_size(ts.cardTitle)
                          .font_semibold()
                          .text_color(t.foreground)
                          .truncate()
                          .child(`${monoFont} · ${monoPx} px`),
                      ),
                  )
                  .child(
                    renderGentlePillButton(
                      {
                        id: "settings-change-mono-font-btn",
                        label: openFontPicker === "mono" ? "Cerrar lista" : "Cambiar fuente",
                        icon: openFontPicker === "mono"
                          ? "mods/thiscloud-gentle-panel/icons/x.svg"
                          : "mods/thiscloud-gentle-panel/icons/edit.svg",
                        variant: openFontPicker === "mono" ? "primary" : "ghost",
                        onClick: (_e, cx) => onToggleFontPicker?.("mono", cx),
                      },
                      t,
                      fonts,
                    ),
                  ),
              )
              .when(openFontPicker === "mono", (el) => el.child(renderFontPickerDrawer("mono"))),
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
  const sz = resolveUiFontScaler(fonts);
  const warnColor = t.working ?? t.ansi3 ?? "#e5c07b";
  const children = [
    div()
      .text_size(sz(12.5))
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
            .text_size(sz(12.5))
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

function resolveToneColor(tone, t) {
  if (tone === "done") return t.done ?? t.ansi2 ?? "#4ade80";
  if (tone === "warning") return t.inProgress ?? t.ansi3 ?? "#e5c07b";
  if (tone === "danger") return t.blocked ?? t.ansi1 ?? "#f87171";
  if (tone === "accent") return t.accent ?? "#f4a1b5";
  return t.muted;
}

function renderRunStepRow(step, t, fonts) {
  const sz = resolveUiFontScaler(fonts);
  const doneColor = t.done ?? t.ansi2 ?? "#4ade80";
  const warnColor = t.inProgress ?? t.ansi3 ?? "#e5c07b";
  const dangerColor = t.blocked ?? t.ansi1 ?? "#f87171";
  const accentColor = t.accent ?? "#f4a1b5";
  const monoFont = fonts?.monoFont ?? null;

  let glyph = "○";
  let glyphColor = t.muted;
  let labelColor = t.muted;
  if (step.status === "ok") {
    glyph = "✓";
    glyphColor = doneColor;
    labelColor = t.foreground;
  } else if (step.status === "running") {
    glyph = "●";
    glyphColor = accentColor;
    labelColor = t.foreground;
  } else if (step.status === "failed") {
    glyph = "✗";
    glyphColor = dangerColor;
    labelColor = dangerColor;
  } else if (step.status === "skipped") {
    glyph = "–";
    glyphColor = warnColor;
    labelColor = t.muted;
  }

  return h_flex()
    .w_full()
    .py(3)
    .gap(8)
    .items_center()
    .child(
      div()
        .w(14)
        .flex_none()
        .text_size(sz(12))
        .font_semibold()
        .text_color(glyphColor)
        .child(glyph),
    )
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(
          div()
            .truncate()
            .text_size(sz(12))
            .when(step.status === "running" || step.status === "failed", (el) => el.font_semibold())
            .text_color(labelColor)
            .child(step.label),
        )
        .when(Boolean(step.summary), (el) =>
          el.child(
            div()
              .truncate()
              .text_size(sz(11))
              .text_color(step.status === "failed" ? dangerColor : t.muted)
              .child(step.summary),
          ),
        ),
    )
    .when(Boolean(step.durationLabel), (el) =>
      el.child(
        div()
          .flex_none()
          .text_size(sz(11))
          .text_color(t.muted)
          .when(Boolean(monoFont), (tx) => tx.font_family(monoFont))
          .child(step.durationLabel),
      ),
    );
}

function renderStackUpdateProgressCard(
  runVm,
  { logExpanded = false, updateLogScroll = null, updateLogFollowEof = true, updateLogCopied = false, modalWidth = 820 },
  t,
  fonts,
  { onRetryStackUpgrade, onOpenUpdateLog, onCopyUpdateLog, onToggleUpdateLog, onToggleUpdateLogFollowEof, onDismissUpdateRun },
) {
  const toneColor = resolveToneColor(runVm.tone, t);
  const sz = resolveUiFontScaler(fonts);
  const accent = t.accent ?? "#f4a1b5";
  const doneColor = t.done ?? t.ansi2 ?? "#4ade80";
  const dangerColor = t.blocked ?? t.ansi1 ?? "#f87171";
  const warnColor = t.inProgress ?? t.ansi3 ?? "#e5c07b";
  const monoFont = fonts?.monoFont ?? null;

  const headerIcon = runVm.isRunning
    ? "mods/thiscloud-gentle-panel/icons/refresh-cw.svg"
    : runVm.hasErrors
      ? "mods/thiscloud-gentle-panel/icons/x.svg"
      : "mods/thiscloud-gentle-panel/icons/check.svg";

  const pct = Math.max(0, Math.min(100, Number(runVm.percent) || 0));
  const trackW = Math.max(240, (Number(modalWidth) || 820) - 328);
  const fillPx = pct > 0 && pct < 100 ? Math.max(10, Math.round((pct / 100) * trackW)) : 0;

  const showLogTail = Boolean(logExpanded) && (runVm.recentLogLines.length > 0 || runVm.isRunning);
  const visibleLogLines = runVm.recentLogLines;
  const followEofActive = updateLogFollowEof !== false;

  return v_flex()
    .id("settings-updates-progress-card")
    .w_full()
    .p(16)
    .gap(12)
    .rounded(12)
    .border(1)
    .border_color(toneColor)
    .bg(t.raised ?? t.surface ?? t.chrome)
    // Header row
    .child(
      h_flex()
        .w_full()
        .gap(10)
        .items_center()
        .child(svg(headerIcon).size(16).text_color(toneColor))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(2)
            .child(
              div()
                .text_size(sz(13.5))
                .font_semibold()
                .text_color(t.foreground)
                .child(runVm.title),
            )
            .child(
              div()
                .truncate()
                .text_size(sz(12))
                .text_color(t.muted)
                .child(runVm.subtitle),
            ),
        )
        .when(Boolean(runVm.elapsedLabel), (el) =>
          el.child(
            div()
              .flex_none()
              .text_size(sz(11.5))
              .text_color(t.muted)
              .when(Boolean(monoFont), (tx) => tx.font_family(monoFont))
              .child(runVm.elapsedLabel),
          ),
        )
        .child(
          renderGentleBadge(
            {
              label: `${pct}%`,
              tone: runVm.tone,
              mono: true,
            },
            t,
            fonts,
          ),
        )
        .when(Boolean(runVm.isFinished), (el) =>
          el.child(
            div()
              .id("settings-updates-dismiss-run-btn")
              .size(24)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(6)
              .cursor_pointer()
              .tooltip("Cerrar resumen de actualización")
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => onDismissUpdateRun?.(cx))
              .child(svg("mods/thiscloud-gentle-panel/icons/x.svg").size(15)),
          ),
        ),
    )
    // Progress bar track
    .child(
      div()
        .id("settings-updates-progress-track")
        .w_full()
        .h(8)
        .rounded(4)
        .bg(t.background ?? t.chrome)
        .border(1)
        .border_color(t.border)
        .overflow_hidden()
        .when(pct >= 100, (track) =>
          track.child(div().h_full().w_full().rounded(4).bg(toneColor)),
        )
        .when(fillPx > 0, (track) =>
          track.child(div().h_full().w(fillPx).rounded(4).bg(toneColor)),
        ),
    )
    // Step checklist
    .when(runVm.steps.length > 0, (card) =>
      card.child(
        v_flex()
          .id("settings-updates-steps-list")
          .w_full()
          .px(10)
          .py(8)
          .gap(2)
          .rounded(8)
          .border(1)
          .border_color(t.border)
          .bg(t.surface ?? t.background ?? t.chrome)
          .children(runVm.steps.map((step) => renderRunStepRow(step, t, fonts))),
      ),
    )
    // Explicit error diagnostics box
    .when(runVm.hasErrors && runVm.failedSteps.length > 0, (card) =>
      card.child(
        v_flex()
          .id("settings-updates-errors-box")
          .w_full()
          .p(12)
          .gap(8)
          .rounded(10)
          .border(1)
          .border_color(runVm.tone === "warning" ? warnColor : dangerColor)
          .bg(t.background ?? t.chrome)
          .child(
            div()
              .text_size(sz(12))
              .font_semibold()
              .text_color(dangerColor)
              .child(
                `Diagnóstico de errores (${runVm.failedSteps.length} etapa${runVm.failedSteps.length === 1 ? "" : "s"}):`,
              ),
          )
          .children(
            runVm.failedSteps.map((fs) =>
              v_flex()
                .w_full()
                .gap(2)
                .child(
                  h_flex()
                    .w_full()
                    .gap(6)
                    .items_center()
                    .child(
                      div()
                        .text_size(sz(12))
                        .font_semibold()
                        .text_color(t.foreground)
                        .child(`• ${fs.label}`),
                    )
                    .when(typeof fs.exitCode === "number", (row) =>
                      row.child(
                        div()
                          .text_size(sz(11))
                          .text_color(dangerColor)
                          .when(Boolean(monoFont), (tx) => tx.font_family(monoFont))
                          .child(`(exit ${fs.exitCode})`),
                      ),
                    ),
                )
                .when(Boolean(fs.errorSnippet), (col) =>
                  col.child(
                    div()
                      .text_size(sz(11))
                      .text_color(t.muted)
                      .when(Boolean(monoFont), (tx) => tx.font_family(monoFont))
                      .child(fs.errorSnippet),
                  ),
                ),
            ),
          ),
      ),
    )
    // Before -> After version diff strip (when finished)
    .when(runVm.isFinished && runVm.versionDiffs.length > 0, (card) =>
      card.child(
        v_flex()
          .id("settings-updates-version-diffs")
          .w_full()
          .px(12)
          .py(8)
          .gap(4)
          .rounded(8)
          .border(1)
          .border_color(t.border)
          .bg(t.surface ?? t.background ?? t.chrome)
          .child(
            div()
              .text_size(sz(11.5))
              .font_semibold()
              .text_color(t.muted)
              .child("Resumen de versiones (antes → después)"),
          )
          .children(
            runVm.versionDiffs.map((d) =>
              h_flex()
                .w_full()
                .gap(8)
                .items_center()
                .justify_between()
                .child(
                  div()
                    .text_size(sz(12))
                    .text_color(t.foreground)
                    .child(d.label),
                )
                .child(
                  div()
                    .text_size(sz(11.5))
                    .text_color(d.changed ? doneColor : t.muted)
                    .when(Boolean(monoFont), (tx) => tx.font_family(monoFont))
                    .child(d.changed ? `${d.before} → ${d.after}` : `${d.after} (sin cambios)`),
                ),
            ),
          ),
      ),
    )
    // Updated extension packages (when parsed from output)
    .when(runVm.packagesUpdated.length > 0, (card) =>
      card.child(
        v_flex()
          .id("settings-updates-packages-list")
          .w_full()
          .px(12)
          .py(8)
          .gap(4)
          .rounded(8)
          .border(1)
          .border_color(t.border)
          .bg(t.surface ?? t.background ?? t.chrome)
          .child(
            div()
              .text_size(sz(11.5))
              .font_semibold()
              .text_color(t.muted)
              .child("Extensiones actualizadas"),
          )
          .children(
            runVm.packagesUpdated.map((pkg) =>
              h_flex()
                .w_full()
                .gap(8)
                .items_center()
                .justify_between()
                .child(
                  div()
                    .text_size(sz(11.5))
                    .text_color(t.foreground)
                    .when(Boolean(monoFont), (tx) => tx.font_family(monoFont))
                    .child(`${pkg.name} (${pkg.home})`),
                )
                .child(
                  div()
                    .text_size(sz(11.5))
                    .text_color(doneColor)
                    .when(Boolean(monoFont), (tx) => tx.font_family(monoFont))
                    .child(`${pkg.from} → ${pkg.to}`),
                ),
            ),
          ),
      ),
    )
    // Collapsible live streaming console (scrolls to EOF automatically)
    .when(showLogTail, (card) =>
      card.child(
        v_flex()
          .id("settings-updates-live-log-wrap")
          .w_full()
          .rounded(8)
          .border(1)
          .border_color(t.border)
          .bg(t.background ?? t.chrome)
          .overflow_hidden()
          .child(
            h_flex()
              .id("settings-updates-live-log-header")
              .w_full()
              .px(10)
              .py(6)
              .gap(8)
              .items_center()
              .border_b_1()
              .border_color(t.border)
              .bg(t.surface ?? t.chrome)
              .child(
                div()
                  .size(7)
                  .rounded_full()
                  .bg(runVm.isRunning ? doneColor : t.dim)
                  .flex_none(),
              )
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(sz(11))
                  .font_semibold()
                  .text_color(runVm.isRunning ? t.foreground : t.muted)
                  .child(
                    runVm.isRunning
                      ? `EN VIVO · Consola de salida (${visibleLogLines.length} líneas)`
                      : `Consola de salida (${visibleLogLines.length} líneas)`,
                  ),
              )
              .child(
                div()
                  .id("settings-updates-follow-eof-btn")
                  .px(7)
                  .py(2)
                  .rounded(5)
                  .cursor_pointer()
                  .border(1)
                  .border_color(followEofActive ? accent : t.border)
                  .bg(followEofActive ? t.selected : (t.background ?? t.chrome))
                  .text_size(sz(10.5))
                  .font_semibold()
                  .text_color(followEofActive ? accent : t.muted)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .tooltip(
                    followEofActive
                      ? "Auto-scroll EOF activo — clic para pausar"
                      : "Activar auto-scroll al final de la consola (EOF)",
                  )
                  .on_click((_e, cx) => onToggleUpdateLogFollowEof?.(cx))
                  .child(followEofActive ? "● Seguir EOF" : "Seguir EOF"),
              ),
          )
          .child(
            v_flex()
              .id("settings-updates-live-log")
              .w_full()
              .h(176)
              .min_h(0)
              .overflow_y_scrollbar()
              .when(Boolean(updateLogScroll), (sc) => sc.track_scroll(updateLogScroll))
              .px(10)
              .py(8)
              .gap(2)
              .when(visibleLogLines.length === 0, (el) =>
                el.child(
                  div()
                    .w_full()
                    .text_size(sz(11))
                    .text_color(t.dim)
                    .when(Boolean(monoFont), (tx) => tx.font_family(monoFont))
                    .child("Esperando salida en vivo de la instalación…"),
                ),
              )
              .when(visibleLogLines.length > 0, (el) =>
                el.children(
                  visibleLogLines.map((line) => {
                    const isSection = /^\s*={3,}.*={3,}\s*$/.test(line);
                    const isErr = /\b(error|fatal|failed|enoent|denied|exception)\b|->\s*exit\s+[1-9]/i.test(line);
                    const isOk = /->\s*exit\s+0\b|ACTUALIZACI[ÓO]N COMPLETADA|Backup SQLite OK|^\s*\[ok\]/i.test(line);
                    const lineColor = isSection
                      ? accent
                      : isErr
                        ? dangerColor
                        : isOk
                          ? doneColor
                          : t.muted;
                    return div()
                      .w_full()
                      .min_w(0)
                      .text_size(sz(11))
                      .when(isSection, (tx) => tx.font_semibold())
                      .text_color(lineColor)
                      .when(Boolean(monoFont), (tx) => tx.font_family(monoFont))
                      .child(line);
                  }),
                ),
              ),
          ),
      ),
    )
    // Action bar (Retry, Toggle live log, Open full log)
    .child(
      h_flex()
        .w_full()
        .gap(8)
        .items_center()
        .when(runVm.hasErrors && runVm.isFinished, (row) =>
          row.child(
            renderGentlePillButton(
              {
                id: "settings-updates-retry-btn",
                label: "Reintentar actualización",
                variant: "primary",
                onClick: (_e, cx) => onRetryStackUpgrade?.(runVm.scope, cx),
              },
              t,
            ),
          ),
        )
        .when(runVm.recentLogLines.length > 0, (row) =>
          row.child(
            renderGentlePillButton(
              {
                id: "settings-updates-toggle-log-btn",
                label: showLogTail ? "Ocultar log" : `Ver log en vivo (${runVm.recentLogLines.length})`,
                onClick: (_e, cx) => onToggleUpdateLog?.(cx),
              },
              t,
            ),
          ),
        )
        .child(div().flex_1())
        .when(Boolean(runVm.logPath || runVm.recentLogLines.length > 0), (row) =>
          row.child(
            renderGentlePillButton(
              {
                id: "settings-updates-copy-log-btn",
                label: updateLogCopied ? "Log copiado ✓" : "Copiar log",
                onClick: (_e, cx) => onCopyUpdateLog?.(runVm.logPath, runVm.recentLogLines, cx),
              },
              t,
            ),
          ),
        )
        .when(Boolean(runVm.logPath), (row) =>
          row.child(
            renderGentlePillButton(
              {
                id: "settings-updates-open-log-btn",
                label: "Abrir log completo",
                onClick: (_e, cx) => onOpenUpdateLog?.(runVm.logPath, cx),
              },
              t,
            ),
          ),
        ),
    );
}

function renderIntegrationModuleRow(
  { id, icon, iconTone = "muted", title, subtitle, detail = null, badge = null, action = null, first = false },
  t,
  fonts,
) {
  const sz = resolveUiFontScaler(fonts);
  const monoFont = fonts?.monoFont ?? null;
  const accent = t.accent ?? "#f4a1b5";
  const doneColor = t.done ?? t.ansi2 ?? "#4ade80";
  const warnColor = t.working ?? t.ansi3 ?? "#e5c07b";
  const iconColor = iconTone === "accent"
    ? accent
    : iconTone === "done"
      ? doneColor
      : iconTone === "warning"
        ? warnColor
        : t.muted;

  return h_flex()
    .id(id)
    .w_full()
    .py(11)
    .gap(12)
    .items_center()
    .when(!first, (el) => el.border_t_1().border_color(t.border))
    .child(
      div()
        .size(34)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(9)
        .border(1)
        .border_color(t.border)
        .bg(t.surface ?? t.chrome)
        .text_color(iconColor)
        .child(renderGentleIcon(icon, 17, 22)),
    )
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
                .text_size(sz(12.5))
                .font_semibold()
                .text_color(t.foreground)
                .child(title),
            )
            .when(Boolean(badge), (row) => row.child(renderGentleBadge(badge, t, fonts))),
        )
        .child(
          div()
            .text_size(sz(11.5))
            .text_color(t.muted)
            .child(subtitle),
        )
        .when(Boolean(detail), (col) =>
          col.child(
            div()
              .text_size(sz(11))
              .text_color(t.dim ?? t.muted)
              .when(Boolean(monoFont), (tx) => tx.font_family(monoFont))
              .child(detail),
          ),
        ),
    )
    .when(Boolean(action), (row) => row.child(action));
}

function renderStackUpdatesPage(
  {
    stackUpdatesState = null,
    stackUpdatesChecking = false,
    stackUpdatesError = null,
    stackUpgradePending = null,
    stackUpgradeLaunched = null,
    stackUpdateRun = null,
    dismissedStackRunId = null,
    stackUpdateLogExpanded = null,
    updateLogScroll = null,
    updateLogFollowEof = true,
    updateLogCopied = false,
    githubAuth = null,
    modalWidth = 820,
  },
  t,
  fonts,
  {
    onCheckStackUpdates,
    onRequestStackUpgrade,
    onConfirmStackUpgrade,
    onCancelStackUpgrade,
    onRetryStackUpgrade,
    onOpenUpdateLog,
    onCopyUpdateLog,
    onToggleUpdateLog,
    onToggleUpdateLogFollowEof,
    onDismissUpdateRun,
    onOpenChangelog,
    onLaunchGithubLogin,
  },
) {
  const vm = buildStackUpdatesViewModel(stackUpdatesState, {
    checking: stackUpdatesChecking,
    error: stackUpdatesError,
    runState: stackUpdateRun,
  });
  const sz = resolveUiFontScaler(fonts);
  const runVm = buildStackUpdateRunViewModel(stackUpdateRun);
  const accent = t.accent ?? "#f4a1b5";
  const doneColor = t.done ?? t.ansi2 ?? "#4ade80";
  const dangerColor = t.blocked ?? t.ansi1 ?? "#f87171";
  const warnColor = t.working ?? t.ansi3 ?? "#e5c07b";
  const isModRun = runVm?.scope === "thiscloud-mod";
  const isRunning = Boolean(runVm?.isRunning && !isModRun);
  const showRunCard = Boolean(
    runVm && !isModRun && isStackUpdateRunVisible(runVm, dismissedStackRunId),
  );
  const logExpanded = stackUpdateLogExpanded === null
    ? Boolean(runVm && (runVm.isRunning || runVm.hasErrors))
    : Boolean(stackUpdateLogExpanded);
  const ghMissingRemote = !vm.checking && Boolean(vm.checkedAt) && !vm.hasRemoteData && !githubAuth?.loggedIn;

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
          .text_size(sz(12))
          .text_color(dangerColor)
          .child(`No se pudo consultar GitHub: ${vm.error}`),
      ),
    )
    .when(Boolean(stackUpgradeLaunched) && !isRunning, (col) =>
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
          .text_size(sz(12))
          .text_color(doneColor)
          .child(stackUpgradeLaunched),
      ),
    )
    .when(showRunCard, (col) =>
      col.child(
        renderStackUpdateProgressCard(
          runVm,
          { logExpanded, updateLogScroll, updateLogFollowEof, updateLogCopied, modalWidth },
          t,
          fonts,
          { onRetryStackUpgrade, onOpenUpdateLog, onCopyUpdateLog, onToggleUpdateLog, onToggleUpdateLogFollowEof, onDismissUpdateRun },
        ),
      ),
    )
    .when(ghMissingRemote, (col) =>
      col.child(
        h_flex()
          .id("settings-updates-github-limit-banner")
          .w_full()
          .px(14)
          .py(11)
          .gap(10)
          .items_center()
          .justify_between()
          .rounded(11)
          .border(1)
          .border_color(warnColor)
          .bg(t.raised ?? t.chrome)
          .child(
            h_flex()
              .flex_1()
              .min_w(0)
              .gap(8)
              .items_center()
              .child(
                renderGentleIcon(
                  resolveBrandIcon("github")?.path ?? "mods/thiscloud-gentle-panel/icons/brands/github.svg",
                  15,
                ).text_color(warnColor),
              )
              .child(
                div()
                  .text_size(sz(12))
                  .text_color(t.foreground)
                  .child("GitHub limitó la consulta sin sesión (60 req/h por IP). Con GitHub CLI (gh auth login) pasás a 5.000 req/h."),
              ),
          )
          .when(githubAuth?.ghInstalled !== false, (row) =>
            row.child(
              renderGentlePillButton(
                {
                  id: "settings-updates-github-login-btn",
                  label: "Iniciar sesión",
                  icon: "mods/thiscloud-gentle-panel/icons/log-in.svg",
                  onClick: (_e, cx) => onLaunchGithubLogin?.(cx),
                },
                t,
              ),
            ),
          ),
      ),
    )
    .when(vm.hasUpdates && !isRunning, (col) =>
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
                  .text_size(sz(13.5))
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(vm.headline),
              ),
          )
          .child(
            div()
              .text_size(sz(12))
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
                    .text_size(sz(12))
                    .text_color(t.foreground)
                    .child(
                      stackUpgradePending.scope === "extensions"
                        ? "Se ejecutará la actualización de extensiones de Pi (update --extensions) en todos tus homes configurados, limpieza de caché jiti y refresco automático al terminar. ¿Confirmás?"
                        : stackUpgradePending.scope === "gentle-shell"
                          ? "Se ejecutará la actualización en segundo plano con progreso en vivo acá mismo (gentle-shell upgrade --channel main, Pi, extensiones y gentle-ai sync) y refresco automático al terminar. ¿Confirmás?"
                          : "Se ejecutará la actualización completa en segundo plano con progreso en vivo acá mismo (Engram con backup SQLite verificado, Gentle Shell + Gentle AI en main, Pi y todos los homes) y refresco automático al terminar. ¿Confirmás?",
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
                          icon: "mods/thiscloud-gentle-panel/icons/check.svg",
                          variant: "primary",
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
                .when(vm.hasExtensionsUpdate && !vm.hasShellOrAiUpdate && !vm.hasEngramUpdate, (row) =>
                  row
                    .child(
                      renderGentlePillButton(
                        {
                          id: "settings-updates-run-extensions-btn",
                          label: "Actualizar extensiones",
                          icon: "mods/thiscloud-gentle-panel/icons/arrow-up.svg",
                          variant: "primary",
                          disabled: isRunning,
                          onClick: (_e, cx) => onRequestStackUpgrade?.("extensions", cx),
                        },
                        t,
                      ),
                    )
                    .child(
                      renderGentlePillButton(
                        {
                          id: "settings-updates-run-all-btn",
                          label: "Actualizar todo el stack",
                          disabled: isRunning,
                          onClick: (_e, cx) => onRequestStackUpgrade?.("all", cx),
                        },
                        t,
                      ),
                    ),
                )
                .when(!vm.hasExtensionsUpdate || vm.hasShellOrAiUpdate || vm.hasEngramUpdate, (row) =>
                  row
                    .child(
                      renderGentlePillButton(
                        {
                          id: "settings-updates-run-all-btn",
                          label: "Actualizar ahora",
                          icon: "mods/thiscloud-gentle-panel/icons/arrow-up.svg",
                          variant: "primary",
                          disabled: isRunning,
                          onClick: (_e, cx) => onRequestStackUpgrade?.("all", cx),
                        },
                        t,
                      ),
                    )
                    .when(vm.hasShellOrAiUpdate && vm.hasEngramUpdate, (sub) =>
                      sub.child(
                        renderGentlePillButton(
                          {
                            id: "settings-updates-run-shell-btn",
                            label: "Solo Gentle Shell",
                            disabled: isRunning,
                            onClick: (_e, cx) => onRequestStackUpgrade?.("gentle-shell", cx),
                          },
                          t,
                        ),
                      ),
                    )
                    .when(vm.hasExtensionsUpdate, (sub) =>
                      sub.child(
                        renderGentlePillButton(
                          {
                            id: "settings-updates-run-extensions-btn",
                            label: "Solo extensiones",
                            disabled: isRunning,
                            onClick: (_e, cx) => onRequestStackUpgrade?.("extensions", cx),
                          },
                          t,
                        ),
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
                      disabled: vm.checking || isRunning,
                      onClick: (_e, cx) => onCheckStackUpdates?.(cx),
                    },
                    t,
                  ),
                ),
            ),
          ),
      ),
    )
    .when(!vm.hasUpdates && Boolean(vm.checkedAt) && !vm.checking && !isRunning, (col) =>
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
          .border_color(vm.hasUnverifiedCore ? warnColor : t.border)
          .bg(t.surface ?? t.chrome)
          .child(
            h_flex()
              .items_center()
              .gap(8)
              .child(
                svg(vm.hasUnverifiedCore ? "mods/thiscloud-gentle-panel/icons/shield.svg" : "mods/thiscloud-gentle-panel/icons/check.svg")
                  .size(15)
                  .text_color(vm.hasUnverifiedCore ? warnColor : doneColor),
              )
              .child(
                div()
                  .text_size(sz(12.5))
                  .text_color(t.foreground)
                  .child(
                    vm.hasUnverifiedCore
                      ? "No se pudo leer la versión local de Gentle Shell. Revisá que gentle-shell esté en el PATH o reinstalá el perfil."
                      : "Todo el stack (Gentle Shell, Gentle AI, Engram y Extensiones Pi) está actualizado.",
                  ),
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
          icon: resolveBrandIcon("gentle-shell")?.path ?? "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
          title: "Gentle Shell, Gentle AI y Engram",
          subtitle: "Estado del stack en main y paquetes/extensiones de Pi instalados",
          badge: isRunning
            ? { label: `Actualizando ${runVm.percent}%`, tone: "accent" }
            : vm.checking
              ? { label: "Buscando…", tone: "muted" }
              : vm.hasUpdates
                ? { label: `${vm.updateCount} disponible${vm.updateCount === 1 ? "" : "s"}`, tone: "accent" }
                : vm.hasUnverifiedCore && vm.checkedAt
                  ? { label: "Sin verificar", tone: "warning" }
                  : vm.checkedAt
                    ? { label: "Al día", tone: "done" }
                    : { label: "Sin revisar", tone: "muted" },
          children: [
            ...vm.rows.map((row, idx) => renderGentleKeyValueRow({ ...row, first: idx === 0 }, t, fonts)),
            h_flex()
              .w_full()
              .pt(8)
              .mt(4)
              .border_t_1()
              .border_color(t.border)
              .items_center()
              .justify_between()
              .child(
                div()
                  .text_size(sz(11.5))
                  .text_color(t.muted)
                  .child("El historial de cambios y notas por versión vive en Novedades y changelog."),
              )
              .child(
                renderGentlePillButton(
                  {
                    id: "settings-stack-open-changelog-btn",
                    label: "Ver changelog",
                    icon: "mods/thiscloud-gentle-panel/icons/history.svg",
                    onClick: (_e, cx) => onOpenChangelog?.(cx),
                  },
                  t,
                ),
              ),
          ],
        },
        t,
        fonts,
      ),
    );
}

function renderHerdrAndModUpdatesPage(
  {
    versionInventory = null,
    profileActionNotice = null,
    stackUpdatesError = null,
    stackUpgradeLaunched = null,
    stackUpdateRun = null,
    dismissedStackRunId = null,
    stackUpdateLogExpanded = null,
    updateLogScroll = null,
    updateLogFollowEof = true,
    updateLogCopied = false,
    modalWidth = 820,
  },
  t,
  fonts,
  {
    onCheckHerdrUpdates,
    onOpenHerdrWhatsNew,
    onUpdateThiscloudMod,
    onOpenChangelog,
    onRetryStackUpgrade,
    onOpenUpdateLog,
    onCopyUpdateLog,
    onToggleUpdateLog,
    onToggleUpdateLogFollowEof,
    onDismissUpdateRun,
  },
) {
  const doneColor = t.done ?? t.ansi2 ?? "#4ade80";
  const sz = resolveUiFontScaler(fonts);
  const dangerColor = t.blocked ?? t.ansi1 ?? "#f87171";
  const modInfo = versionInventory?.thiscloudMod ?? null;
  const herdrInfo = versionInventory?.herdr ?? null;
  const rawRunVm = buildStackUpdateRunViewModel(stackUpdateRun);
  const modRunVm = rawRunVm?.scope === "thiscloud-mod" ? rawRunVm : null;
  const isModRunning = Boolean(modRunVm?.isRunning);
  const anyUpdateRunning = Boolean(rawRunVm?.isRunning);
  const showModRunCard = Boolean(
    modRunVm && isStackUpdateRunVisible(modRunVm, dismissedStackRunId),
  );
  const logExpanded = stackUpdateLogExpanded === null
    ? Boolean(modRunVm && (modRunVm.isRunning || modRunVm.hasErrors))
    : Boolean(stackUpdateLogExpanded);

  return v_flex()
    .id("settings-updates-herdr-page")
    .w_full()
    .gap(14)
    .when(Boolean(stackUpdatesError), (col) =>
      col.child(
        div()
          .id("settings-herdr-error-banner")
          .w_full()
          .px(14)
          .py(10)
          .rounded(10)
          .border(1)
          .border_color(dangerColor)
          .bg(t.surface ?? t.chrome)
          .text_size(sz(12))
          .text_color(dangerColor)
          .child(stackUpdatesError),
      ),
    )
    .when(Boolean(stackUpgradeLaunched) && !isModRunning, (col) =>
      col.child(
        div()
          .id("settings-herdr-launched-banner")
          .w_full()
          .px(14)
          .py(10)
          .rounded(10)
          .border(1)
          .border_color(doneColor)
          .bg(t.surface ?? t.chrome)
          .text_size(sz(12))
          .text_color(doneColor)
          .child(stackUpgradeLaunched),
      ),
    )
    .when(Boolean(profileActionNotice) && !stackUpgradeLaunched && !showModRunCard, (col) =>
      col.child(
        div()
          .id("settings-herdr-notice-banner")
          .w_full()
          .px(14)
          .py(10)
          .rounded(10)
          .border(1)
          .border_color(doneColor)
          .bg(t.surface ?? t.chrome)
          .text_size(sz(12))
          .text_color(doneColor)
          .child(profileActionNotice),
      ),
    )
    .when(showModRunCard, (col) =>
      col.child(
        renderStackUpdateProgressCard(
          modRunVm,
          { logExpanded, updateLogScroll, updateLogFollowEof, updateLogCopied, modalWidth },
          t,
          fonts,
          { onRetryStackUpgrade, onOpenUpdateLog, onCopyUpdateLog, onToggleUpdateLog, onToggleUpdateLogFollowEof, onDismissUpdateRun },
        ),
      ),
    )
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-herdr-desktop-card",
          icon: resolveBrandIcon("herdr")?.path ?? "mods/thiscloud-gentle-panel/icons/layers.svg",
          title: "Herdr Desktop",
          subtitle: "Aplicación nativa de escritorio que aloja terminales y paneles",
          badge: herdrInfo?.installed
            ? { label: "Activo", tone: "done" }
            : { label: "Detectando…", tone: "muted" },
          children: [
            renderGentleKeyValueRow(
              {
                label: "Versión instalada",
                value: herdrInfo?.version ?? "Detectando…",
                mono: true,
                first: true,
              },
              t,
              fonts,
            ),
            h_flex()
              .w_full()
              .pt(8)
              .gap(8)
              .items_center()
              .child(
                renderGentlePillButton(
                  {
                    id: "settings-update-herdr-btn",
                    label: "Buscar actualizaciones",
                    icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
                    variant: "primary",
                    onClick: (_e, cx) => onCheckHerdrUpdates?.(cx),
                  },
                  t,
                ),
              )
              .child(
                renderGentlePillButton(
                  {
                    id: "settings-herdr-whats-new-btn",
                    label: "What's New de Herdr",
                    icon: "mods/thiscloud-gentle-panel/icons/sparkles.svg",
                    onClick: (_e, cx) => onOpenHerdrWhatsNew?.(cx),
                  },
                  t,
                ),
              ),
          ],
        },
        t,
        fonts,
      ),
    )
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-thiscloud-mod-card",
          icon: "mods/thiscloud-gentle-panel/icons/zap.svg",
          title: "Thiscloud Mod Herdr",
          subtitle: "Tema, composer, panel lateral, voz offline e integraciones de escritorio",
          badge: {
            label: modInfo?.commit ? `v${modInfo.version} (${modInfo.commit})` : "Instalado",
            tone: "accent",
            mono: true,
          },
          children: [
            renderGentleKeyValueRow(
              {
                label: "Versión del mod",
                value: modInfo
                  ? `${modInfo.version}${modInfo.commit ? ` · ${modInfo.commit}` : ""}`
                  : "Consultando…",
                mono: true,
                badge: { label: "Instalado", tone: "done" },
                first: true,
              },
              t,
              fonts,
            ),
            ...(modInfo?.repoRoot
              ? [
                  renderGentleKeyValueRow(
                    {
                      label: "Repositorio local",
                      value: modInfo.repoRoot,
                      mono: true,
                    },
                    t,
                    fonts,
                  ),
                ]
              : []),
            h_flex()
              .w_full()
              .pt(8)
              .gap(8)
              .items_center()
              .child(
                renderGentlePillButton(
                  {
                    id: "settings-update-thiscloud-mod-btn",
                    label: isModRunning ? `Actualizando ${modRunVm.percent}%…` : "Actualizar Thiscloud Mod",
                    icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
                    variant: "primary",
                    disabled: anyUpdateRunning,
                    onClick: (_e, cx) => onUpdateThiscloudMod?.(cx),
                  },
                  t,
                ),
              )
              .child(
                renderGentlePillButton(
                  {
                    id: "settings-open-changelog-btn",
                    label: "Ver Novedades",
                    icon: "mods/thiscloud-gentle-panel/icons/history.svg",
                    onClick: (_e, cx) => onOpenChangelog?.(cx),
                  },
                  t,
                ),
              ),
          ],
        },
        t,
        fonts,
      ),
    );
}

function renderIntegrationsInstallPage(
  { versionInventory = null, githubAuth = null, githubAuthNotice = null, profileActionNotice = null },
  t,
  fonts,
  { onLaunchInstallProfile, onSetupVoiceOffline, onLaunchGithubLogin, onVerifyGithubAuth, onGoToUpdates },
) {
  const doneColor = t.done ?? t.ansi2 ?? "#4ade80";
  const sz = resolveUiFontScaler(fonts);
  const gentleInstalled = Boolean(versionInventory?.gentleShell?.installed);
  const piInstalled = Boolean(versionInventory?.pi?.installed);
  const voiceReady = Boolean(versionInventory?.thiscloudMod?.voiceReady);
  const ghLoggedIn = Boolean(githubAuth?.loggedIn);
  const ghInstalled = githubAuth ? githubAuth.ghInstalled !== false : true;
  const noticeText = githubAuthNotice || profileActionNotice || null;

  const iconOnlyBtn = ({ id, icon, tooltip, onClick }) =>
    div()
      .id(id)
      .size(30)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(7)
      .border(1)
      .border_color(t.border)
      .bg(t.surface ?? t.chrome)
      .cursor_pointer()
      .tooltip(tooltip)
      .text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stopMouseDown)
      .on_click(onClick)
      .child(svg(icon).size(14));

  return v_flex()
    .id("settings-integrations-install-page")
    .w_full()
    .gap(14)
    .when(Boolean(noticeText), (col) =>
      col.child(
        div()
          .id("settings-integrations-notice")
          .w_full()
          .px(14)
          .py(10)
          .rounded(10)
          .border(1)
          .border_color(doneColor)
          .bg(t.surface ?? t.chrome)
          .text_size(sz(12))
          .text_color(doneColor)
          .child(noticeText),
      ),
    )
    .child(
      renderGentleSurfaceCard(
        {
          id: "settings-integrations-modules-card",
          icon: "mods/thiscloud-gentle-panel/icons/plug.svg",
          title: "Instalación y módulos del entorno",
          subtitle: "Solo se proponen instalaciones para los componentes que todavía no tenés en tu máquina.",
          children: [
            renderIntegrationModuleRow(
              {
                id: "settings-module-gentle-stack",
                icon: resolveBrandIcon("gentle-shell")?.path ?? "mods/thiscloud-gentle-panel/icons/brands/gentle-shell.png",
                iconTone: gentleInstalled ? "done" : "accent",
                title: "Gentle Stack",
                subtitle: "Gentle Shell, Gentle AI y Engram para sesiones con memoria y orquestación",
                detail: gentleInstalled
                  ? versionInventory?.gentleShell?.version ?? "Instalado"
                  : "No detectado en esta máquina",
                badge: gentleInstalled
                  ? { label: "Instalado", tone: "done" }
                  : { label: "Disponible", tone: "muted" },
                action: gentleInstalled
                  ? iconOnlyBtn({
                      id: "settings-module-gentle-updates-btn",
                      icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
                      tooltip: "Ir a Actualizaciones de Gentle Stack",
                      onClick: (_e, cx) => onGoToUpdates?.(cx),
                    })
                  : renderGentlePillButton(
                      {
                        id: "settings-install-profile-gentle",
                        label: "Instalar",
                        icon: "mods/thiscloud-gentle-panel/icons/arrow-up.svg",
                        variant: "primary",
                        onClick: (_e, cx) => onLaunchInstallProfile?.("gentle", cx),
                      },
                      t,
                    ),
                first: true,
              },
              t,
              fonts,
            ),
            renderIntegrationModuleRow(
              {
                id: "settings-module-pi-standalone",
                icon: resolveBrandIcon("pi")?.path ?? "mods/thiscloud-gentle-panel/icons/brands/pi.png",
                iconTone: piInstalled || gentleInstalled ? "done" : "muted",
                title: "Pi standalone",
                subtitle: "Runtime oficial de Pi en ~/.pi/agent sin requerir Gentle Shell",
                detail: piInstalled
                  ? `pi ${versionInventory?.pi?.version ?? "instalado"}`
                  : gentleInstalled
                    ? "Incluido dentro de Gentle Shell (no hace falta instalarlo aparte)"
                    : "Opcional — no instalado",
                badge: piInstalled
                  ? { label: "Instalado", tone: "done" }
                  : gentleInstalled
                    ? { label: "Incluido", tone: "done" }
                    : { label: "Opcional", tone: "muted" },
                action: piInstalled || gentleInstalled
                  ? null
                  : renderGentlePillButton(
                      {
                        id: "settings-install-profile-pi",
                        label: "Instalar",
                        icon: "mods/thiscloud-gentle-panel/icons/arrow-up.svg",
                        onClick: (_e, cx) => onLaunchInstallProfile?.("pi", cx),
                      },
                      t,
                    ),
              },
              t,
              fonts,
            ),
            renderIntegrationModuleRow(
              {
                id: "settings-module-voice-offline",
                icon: "mods/thiscloud-gentle-panel/icons/mic.svg",
                iconTone: voiceReady ? "done" : "warning",
                title: "Voz offline integrada",
                subtitle: "Dictado por voz local (Parakeet CPU / Whisper / Moonshine) con PvRecorder",
                detail: voiceReady
                  ? "Parakeet CPU + PvRecorder listos"
                  : "Pendiente de configuración inicial (npm run setup:voice)",
                badge: voiceReady
                  ? { label: "Lista", tone: "done" }
                  : { label: "Pendiente", tone: "warning" },
                action: voiceReady
                  ? null
                  : renderGentlePillButton(
                      {
                        id: "settings-module-setup-voice-btn",
                        label: "Configurar",
                        icon: "mods/thiscloud-gentle-panel/icons/mic.svg",
                        onClick: (_e, cx) => onSetupVoiceOffline?.(cx),
                      },
                      t,
                    ),
              },
              t,
              fonts,
            ),
            renderIntegrationModuleRow(
              {
                id: "settings-module-github-cli",
                icon: resolveBrandIcon("github")?.path ?? "mods/thiscloud-gentle-panel/icons/brands/github.svg",
                iconTone: ghLoggedIn ? "done" : "warning",
                title: "GitHub CLI (gh)",
                subtitle: ghLoggedIn
                  ? "Sesión oficial activa: 5.000 consultas/hora y lista para futuras integraciones"
                  : "Sin sesión (60 req/h por IP). Iniciá sesión para pasar a 5.000 req/h y futuras integraciones",
                detail: ghLoggedIn
                  ? `@${githubAuth.account} · 5.000 req/h`
                  : ghInstalled
                    ? `Límite anónimo: 60 req/h · ${GITHUB_LOGIN_COMMAND}`
                    : "GitHub CLI (gh) no detectado en PATH",
                badge: ghLoggedIn
                  ? { label: "Conectado", tone: "done" }
                  : { label: "Sin sesión", tone: "warning" },
                action: ghLoggedIn
                  ? iconOnlyBtn({
                      id: "settings-module-github-verify-btn",
                      icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
                      tooltip: "Verificar estado de sesión en GitHub CLI",
                      onClick: (_e, cx) => onVerifyGithubAuth?.(cx),
                    })
                  : ghInstalled
                    ? renderGentlePillButton(
                        {
                          id: "settings-module-github-login-btn",
                          label: "Iniciar sesión",
                          icon: "mods/thiscloud-gentle-panel/icons/log-in.svg",
                          variant: "primary",
                          onClick: (_e, cx) => onLaunchGithubLogin?.(cx),
                        },
                        t,
                      )
                    : null,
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

function renderChangelogPage(
  {
    changelogProductId = "thiscloud-mod",
    installedVersions = {},
    remoteChangelogs = {},
    changelogMetaByProduct = {},
    stackUpdatesState = null,
    stackUpdateRun = null,
    updateLogFiles = [],
    updateLogsDir = "",
    changelogLoading = false,
    changelogError = null,
    githubAuth = null,
    githubAuthNotice = null,
  },
  t,
  fonts,
  {
    onSelectChangelogProduct,
    onRefreshChangelog,
    onOpenHerdrWhatsNew,
    onGoToUpdates,
    onOpenUpdateLog,
    onLaunchGithubLogin,
    onVerifyGithubAuth,
  },
) {
  const vm = buildChangelogViewModel({
    productId: changelogProductId,
    installedVersions,
    remoteByProduct: remoteChangelogs,
    stackUpdatesState,
    loading: changelogLoading,
    error: changelogError,
  });
  const latestInstallLog = resolveLatestUpdateLogForProduct(vm.product.id, {
    currentRun: stackUpdateRun,
    logFiles: updateLogFiles,
    logsDir: updateLogsDir,
  });
  const sz = resolveUiFontScaler(fonts);
  const accent = t.accent ?? "#f4a1b5";
  const doneColor = t.done ?? "#8ccf7e";
  const warnColor = t.working ?? "#e5c07b";
  const dangerColor = t.blocked ?? "#e06c75";
  const monoFont = fonts?.monoFont ?? "Lilex";
  const isRemoteGithub = vm.product.apiKind === "github-releases-or-commits";
  const productMeta = changelogMetaByProduct?.[vm.product.id] ?? null;
  const ghLoggedIn = Boolean(githubAuth?.loggedIn);
  const ghInstalled = githubAuth ? githubAuth.ghInstalled !== false : true;
  const cacheTag = productMeta?.notModified
    ? "Sin cambios (304)"
    : productMeta?.stale
      ? "Caché local (sin red)"
      : productMeta?.fromCache
        ? "Caché local"
        : null;
  const authSummary = !isRemoteGithub
    ? null
    : ghLoggedIn
      ? `GitHub CLI (@${githubAuth.account} · 5.000 req/h)`
      : "Sin sesión en GitHub (60 req/h por IP)";
  const errorObj = vm.error && typeof vm.error === "object"
    ? vm.error
    : typeof vm.error === "string" && vm.error
      ? { title: vm.error, reason: null, explanation: null, needsLogin: false, ghInstalled }
      : null;

  const kindColor = (kind) => {
    if (kind === "added") return doneColor;
    if (kind === "fixed") return warnColor;
    if (kind === "security" || kind === "removed") return dangerColor;
    return t.muted;
  };

  return v_flex()
    .id("settings-changelog-page")
    .w_full()
    .gap(14)
    // Product switcher bar (Thiscloud Mod + official stack repos)
    .child(
      h_flex()
        .w_full()
        .gap(6)
        .flex_wrap()
        .items_center()
        .children(
          CHANGELOG_PRODUCTS.map((prod) => {
            const active = vm.product.id === prod.id;
            const prodBrand = resolveBrandIcon(prod.id);
            return h_flex()
              .id(`settings-changelog-tab-${prod.id}`)
              .px(10)
              .py(5.5)
              .gap(6)
              .items_center()
              .rounded(8)
              .border(1)
              .border_color(active ? accent : t.border)
              .bg(active ? (t.selected ?? t.raised) : (t.chrome ?? t.background))
              .cursor_pointer()
              .text_size(sz(11.5))
              .font_medium()
              .text_color(active ? t.foreground : t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => onSelectChangelogProduct?.(prod.id, cx))
              .when(Boolean(prodBrand), (tab) => tab.child(renderGentleIcon(prodBrand.path, 13, 14)))
              .child(prod.label);
          }),
        ),
    )
    // Top running-version status banner matching Thiscloud Center's `.running`
    .child(
      h_flex()
        .id("settings-changelog-running-banner")
        .w_full()
        .px(14)
        .py(11)
        .gap(10)
        .rounded(11)
        .border(1)
        .border_color(vm.newerVersion ? accent : t.border)
        .bg(t.raised ?? t.chrome)
        .items_center()
        .justify_between()
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(2)
            .child(
              div()
                .text_size(sz(12.5))
                .font_medium()
                .text_color(t.foreground)
                .child(
                  vm.newerVersion
                    ? `Estás usando ${vm.product.label} ${vm.runningVersion}. La versión ${vm.newerVersion} ya está publicada.`
                    : vm.channelUpToDate
                      ? `Estás usando ${vm.product.label} ${vm.runningVersion} (al día en main).`
                      : `Estás viendo ${vm.product.label} (${vm.runningVersion}).`,
                ),
            )
            .child(
              div()
                .text_size(sz(11))
                .text_color(t.muted)
                .child(
                  [
                    `Fuente: ${vm.product.sourceLabel}`,
                    authSummary,
                    cacheTag,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                ),
            ),
        )
        .child(
          h_flex()
            .gap(6)
            .flex_none()
            .when(vm.product.id === "herdr", (el) =>
              el.child(
                renderGentlePillButton(
                  {
                    id: "settings-changelog-herdr-native",
                    label: "What's New de Herdr",
                    icon: "mods/thiscloud-gentle-panel/icons/sparkles.svg",
                    variant: "primary",
                    onClick: (_e, cx) => onOpenHerdrWhatsNew?.(cx),
                  },
                  t,
                ),
              ),
            )
            .when(Boolean(vm.newerVersion), (el) =>
              el.child(
                renderGentlePillButton(
                  {
                    id: "settings-changelog-go-updates",
                    label: "Actualizar ahora",
                    icon: "mods/thiscloud-gentle-panel/icons/arrow-up.svg",
                    variant: "primary",
                    onClick: (_e, cx) => onGoToUpdates?.(cx),
                  },
                  t,
                ),
              ),
            )
            .when(isRemoteGithub && !ghLoggedIn && ghInstalled, (el) =>
              el.child(
                renderGentlePillButton(
                  {
                    id: "settings-changelog-gh-login-pill",
                    label: "Iniciar sesión",
                    icon: "mods/thiscloud-gentle-panel/icons/log-in.svg",
                    onClick: (_e, cx) => onLaunchGithubLogin?.(cx),
                  },
                  t,
                ),
              ),
            )
            .when(Boolean(latestInstallLog?.path), (el) =>
              el.child(
                renderGentlePillButton(
                  {
                    id: "settings-changelog-open-last-log",
                    label: "Último log",
                    icon: "mods/thiscloud-gentle-panel/icons/terminal.svg",
                    tooltip: `Abrir último log de instalación (${latestInstallLog.fileName})`,
                    onClick: (_e, cx) => onOpenUpdateLog?.(latestInstallLog.path, cx),
                  },
                  t,
                ),
              ),
            )
            .when(isRemoteGithub, (el) =>
              el.child(
                renderGentlePillButton(
                  {
                    id: "settings-changelog-refresh",
                    label: vm.loading ? "Cargando…" : "Refrescar",
                    icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
                    disabled: vm.loading,
                    onClick: (_e, cx) => onRefreshChangelog?.(vm.product.id, cx),
                  },
                  t,
                ),
              ),
            ),
        ),
    )
    .when(Boolean(githubAuthNotice) && isRemoteGithub, (col) =>
      col.child(
        div()
          .id("settings-changelog-gh-notice")
          .px(12)
          .py(9)
          .rounded(9)
          .border(1)
          .border_color(doneColor)
          .bg(t.raised ?? t.chrome)
          .text_size(sz(11.5))
          .text_color(doneColor)
          .child(githubAuthNotice),
      ),
    )
    .when(vm.loading && vm.releases.length === 0, (el) =>
      el.child(
        div()
          .py(18)
          .text_size(sz(12.5))
          .text_color(t.muted)
          .child(`Consultando novedades oficiales de ${vm.product.label} en GitHub…`),
      ),
    )
    .when(Boolean(errorObj), (el) =>
      el.child(
        v_flex()
          .id("settings-changelog-error-box")
          .w_full()
          .p(14)
          .gap(8)
          .rounded(10)
          .border(1)
          .border_color(dangerColor)
          .bg(t.raised ?? t.chrome)
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .child(
                renderGentleIcon(
                  resolveBrandIcon("github")?.path ?? "mods/thiscloud-gentle-panel/icons/brands/github.svg",
                  15,
                ).text_color(dangerColor),
              )
              .child(
                div()
                  .text_size(sz(12.5))
                  .font_semibold()
                  .text_color(dangerColor)
                  .child(errorObj.title),
              ),
          )
          .when(Boolean(errorObj.reason), (box) =>
            box.child(
              div()
                .text_size(sz(12))
                .font_medium()
                .text_color(t.foreground)
                .child(errorObj.reason),
            ),
          )
          .when(Boolean(errorObj.explanation), (box) =>
            box.child(
              div()
                .text_size(sz(11.5))
                .text_color(t.muted)
                .child(errorObj.explanation),
            ),
          )
          .when(Boolean(errorObj.needsLogin), (box) =>
            box.child(
              h_flex()
                .pt(2)
                .gap(8)
                .items_center()
                .flex_wrap()
                .when(Boolean(errorObj.ghInstalled), (row) =>
                  row.child(
                    renderGentlePillButton(
                      {
                        id: "settings-changelog-error-login-btn",
                        label: "Iniciar sesión en GitHub",
                        icon: "mods/thiscloud-gentle-panel/icons/log-in.svg",
                        variant: "primary",
                        onClick: (_e, cx) => onLaunchGithubLogin?.(cx),
                      },
                      t,
                    ),
                  ),
                )
                .child(
                  renderGentlePillButton(
                    {
                      id: "settings-changelog-error-verify-btn",
                      label: "Verificar sesión y reintentar",
                      icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
                      onClick: (_e, cx) => onVerifyGithubAuth?.(cx),
                    },
                    t,
                  ),
                )
                .when(!errorObj.ghInstalled, (row) =>
                  row.child(
                    div()
                      .px(8)
                      .py(4)
                      .rounded(6)
                      .bg(t.background ?? t.chrome)
                      .border(1)
                      .border_color(t.border)
                      .text_size(sz(11))
                      .text_color(t.muted)
                      .font_family(monoFont)
                      .child(errorObj.loginCommand || GITHUB_LOGIN_COMMAND),
                  ),
                ),
            ),
          ),
      ),
    )
    // 2-column editorial timeline matching Thiscloud Center's `WhatsNewPage` (.release)
    .child(
      v_flex()
        .id("settings-changelog-releases")
        .w_full()
        .children(
          vm.releases.map((release, rIdx) =>
            h_flex()
              .id(`settings-changelog-rel-${rIdx}`)
              .w_full()
              .py(16)
              .gap(18)
              .items_start()
              .when(rIdx > 0, (el) => el.border_t_1().border_color(t.border))
              // Left version rail (large version number + date + running/newer pill)
              .child(
                v_flex()
                  .w(128)
                  .flex_none()
                  .gap(5)
                  .child(
                    div()
                      .font_family(monoFont)
                      .text_size(sz(20))
                      .font_bold()
                      .text_color(t.foreground)
                      .truncate()
                      .child(release.version),
                  )
                  .when(Boolean(release.dateLabel), (el) =>
                    el.child(div().text_size(sz(11.5)).text_color(t.muted).child(release.dateLabel)),
                  )
                  .when(release.mark === "running", (el) =>
                    el.child(renderGentleBadge({ label: "✓ En uso", tone: "done" }, t, fonts)),
                  )
                  .when(release.mark === "newer", (el) =>
                    el.child(renderGentleBadge({ label: "↑ Nueva", tone: "accent" }, t, fonts)),
                  ),
              )
              // Right editorial column (release title + module sections + aligned kind badges)
              .child(
                v_flex()
                  .flex_1()
                  .min_w(0)
                  .gap(10)
                  .child(
                    div()
                      .text_size(sz(14))
                      .font_semibold()
                      .text_color(t.foreground)
                      .child(release.title),
                  )
                  .children(
                    release.modules.map((mod, mIdx) =>
                      v_flex()
                        .id(`settings-changelog-mod-${rIdx}-${mIdx}`)
                        .w_full()
                        .gap(6)
                        .child(
                          div()
                            .text_size(sz(12))
                            .font_semibold()
                            .text_color(t.muted)
                            .child(mod.label),
                        )
                        .children(
                          mod.items.map((item, iIdx) =>
                            h_flex()
                              .id(`settings-changelog-item-${rIdx}-${mIdx}-${iIdx}`)
                              .w_full()
                              .gap(8)
                              .items_start()
                              .child(
                                div()
                                  .w(74)
                                  .flex_none()
                                  .px(4)
                                  .py(1)
                                  .rounded(5)
                                  .border(1)
                                  .border_color(t.border)
                                  .bg(t.chrome ?? t.background)
                                  .text_size(sz(10))
                                  .font_semibold()
                                  .text_color(kindColor(item.kind))
                                  .child(item.kindLabel),
                              )
                              .child(
                                div()
                                  .flex_1()
                                  .min_w(0)
                                  .text_size(sz(12))
                                  .text_color(t.foreground)
                                  .child(item.text),
                              ),
                          ),
                        ),
                    ),
                  ),
              ),
          ),
        ),
    );
}

function renderComposerLayoutPage(state, t, fonts, { onUpdateComposerLayout } = {}) {
  const sz = resolveUiFontScaler(fonts);
  const prefs = normalizeComposerLayoutPrefs(state?.composerLayout);
  const doneColor = t.done ?? t.ansi2 ?? "#4ade80";

  const renderOptionCard = (opt, selectedId, field) => {
    const active = opt.id === selectedId;
    return v_flex()
      .id(`settings-composer-${field}-${opt.id}`)
      .flex_1()
      .min_w(0)
      .px(12)
      .py(10)
      .gap(4)
      .rounded(10)
      .border(active ? 2 : 1)
      .border_color(active ? (t.accent ?? t.selected) : t.border)
      .bg(active ? (t.selected ?? t.raised) : (t.background ?? t.chrome))
      .cursor_pointer()
      .hover((s) => s.border_color(t.accent ?? t.foreground))
      .on_mouse_down("left", stopMouseDown)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        onUpdateComposerLayout?.({ ...prefs, [field]: opt.id }, cx);
      })
      .child(
        h_flex()
          .w_full()
          .items_center()
          .justify_between()
          .gap(6)
          .child(
            div()
              .text_size(sz(12))
              .font_semibold()
              .text_color(active ? (t.accent ?? t.foreground) : t.foreground)
              .truncate()
              .child(opt.label),
          )
          .when(active, (el) =>
            el.child(div().size(7).rounded(4).bg(doneColor).flex_none()),
          ),
      )
      .child(
        div()
          .text_size(sz(10.5))
          .text_color(t.muted)
          .child(opt.description),
      );
  };

  const renderChoiceGroup = (groupId, title, subtitle, options, selectedId, field) => {
    const rows =
      options.length === 4
        ? [options.slice(0, 2), options.slice(2, 4)]
        : [options];
    return renderGentleSurfaceCard(
      {
        id: `settings-composer-${groupId}`,
        icon: "mods/thiscloud-gentle-panel/icons/sliders.svg",
        title,
        subtitle,
        badge: {
          label: options.find((o) => o.id === selectedId)?.label ?? selectedId,
          tone: "accent",
        },
        children: [
          v_flex()
            .w_full()
            .gap(8)
            .children(
              rows.map((rowOpts) =>
                h_flex()
                  .w_full()
                  .gap(8)
                  .children(rowOpts.map((opt) => renderOptionCard(opt, selectedId, field))),
              ),
            ),
        ],
      },
      t,
      fonts,
    );
  };

  // Live visual schematic preview of alignment + mascot position + width
  const showMascot = prefs.mascotPosition !== "hidden";
  const mascotRight = prefs.mascotPosition === "right";
  const alignStart = prefs.alignment === "left";
  const alignEnd = prefs.alignment === "right";
  const isFull = prefs.alignment === "full";
  const previewHeight = prefs.density === "compact" ? 32 : prefs.density === "tall" ? 56 : 44;

  const mascotChip = div()
    .w(28)
    .h(previewHeight)
    .flex_none()
    .rounded(8)
    .border(1)
    .border_color(t.accent ?? t.border)
    .bg(t.selected ?? t.raised)
    .flex()
    .items_center()
    .justify_center()
    .text_size(sz(10))
    .font_semibold()
    .text_color(t.accent ?? t.foreground)
    .child("AI");

  const inputMock = div()
    .flex_1()
    .min_w(0)
    .h(previewHeight)
    .px(10)
    .rounded(10)
    .border(1)
    .border_color(t.border)
    .bg(t.chrome ?? t.background)
    .flex()
    .items_center()
    .justify_between()
    .child(div().text_size(sz(11)).text_color(t.muted).child("¿Qué cocinamos?"))
    .child(div().size(16).rounded(8).bg(t.accent ?? t.selected));

  const previewCard = renderGentleSurfaceCard(
    {
      id: "settings-composer-preview",
      icon: "mods/thiscloud-gentle-panel/icons/sparkles.svg",
      title: "Vista previa en vivo",
      subtitle: "Los cambios se aplican al instante en todas tus sesiones abiertas",
      children: [
        h_flex()
          .w_full()
          .px(12)
          .py(12)
          .rounded(10)
          .border(1)
          .border_color(t.border)
          .bg(t.background ?? t.chrome)
          .when(alignStart, (el) => el.justify_start())
          .when(alignEnd, (el) => el.justify_end())
          .when(!alignStart && !alignEnd, (el) => el.justify_center())
          .child(
            h_flex()
              .when(isFull, (el) => el.w_full())
              .when(!isFull, (el) => el.w(340))
              .gap(8)
              .items_center()
              .when(showMascot && !mascotRight, (el) => el.child(mascotChip))
              .child(inputMock)
              .when(showMascot && mascotRight, (el) => el.child(mascotChip)),
          ),
      ],
    },
    t,
    fonts,
  );

  return v_flex()
    .id("settings-composer-layout-page")
    .w_full()
    .gap(14)
    .child(previewCard)
    .child(
      renderChoiceGroup(
        "mascot",
        "Robot / Mascota del composer",
        "Elegí si mostrar el robot a la izquierda, a la derecha o quitarlo por completo",
        MASCOT_POSITION_OPTIONS,
        prefs.mascotPosition,
        "mascotPosition",
      ),
    )
    .child(
      renderChoiceGroup(
        "alignment",
        "Ancho y alineación del cuadro de entrada",
        "Estirá el composer a lo largo de toda la pantalla o alinealo al centro, izquierda o derecha",
        COMPOSER_ALIGNMENT_OPTIONS,
        prefs.alignment,
        "alignment",
      ),
    )
    .child(
      renderChoiceGroup(
        "density",
        "Altura y densidad del input",
        "Eliminá el espacio muerto vertical eligiendo un cuadro compacto de 2 filas",
        COMPOSER_DENSITY_OPTIONS,
        prefs.density,
        "density",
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
    onUpdateVoiceSettings,
    onAddVoiceReplacement,
    onRemoveVoiceReplacement,
    onMergeSuggestedVoiceReplacements,
    onSelectTheme,
    onSetThemeModeFilter,
    onPickAccentSwatch,
    onApplyCustomAccent,
    onImportTheme,
    onExportTheme,
    onResetDefaultTheme,
    onZoomOut,
    onZoomReset,
    onZoomIn,
    onUiFontSizeDecrease,
    onUiFontSizeIncrease,
    onFontSizeDecrease,
    onFontSizeIncrease,
    onToggleFontPicker,
    onSelectUiFont,
    onSelectMonoFont,
    onResetTypography,
    onUpdateComposerLayout,
    onRequestReviewToggle,
    onConfirmReviewToggle,
    onCancelReviewConfirm,
    onCheckStackUpdates,
    onRequestStackUpgrade,
    onConfirmStackUpgrade,
    onCancelStackUpgrade,
    onRetryStackUpgrade,
    onOpenUpdateLog,
    onCopyUpdateLog,
    onToggleUpdateLog,
    onToggleUpdateLogFollowEof,
    onDismissUpdateRun,
    onLaunchInstallProfile,
    onUpdateThiscloudMod,
    onSetupVoiceOffline,
    onCheckHerdrUpdates,
    onLaunchGithubLogin,
    onVerifyGithubAuth,
    onOpenChangelog,
    onSelectChangelogProduct,
    onRefreshChangelog,
    onOpenHerdrWhatsNew,
    onGoToUpdates,
    onOpenProfiles,
    onOpenProviders,
    onOpenUsage,
    onToggleCleanSessionScreen,
    onKeyDown,
    onToggleExpand,
    onResizeStart,
    onResizeMove,
    onResizeEnd,
  } = {},
) {
  const meta = findSettingsPageMeta(state?.activePage);

  let pageBody;
  if (meta.item.id === "appearance.themes") {
    pageBody = renderThemesPage(
      {
        activeThemeId: state?.activeThemeId ?? "rosefall-pink",
        themeSearchQuery: state?.themeSearchQuery ?? "",
        themeSearchInputState: state?.themeSearchInputState ?? null,
        themeModeFilter: state?.themeModeFilter ?? "all",
        themeStatusMsg: state?.themeStatusMsg ?? null,
        themeErrorMsg: state?.themeErrorMsg ?? null,
        themeAccentInputState: state?.themeAccentInputState ?? null,
      },
      t,
      fonts,
      {
        onSelectTheme,
        onSetThemeModeFilter,
        onPickAccentSwatch,
        onApplyCustomAccent,
        onImportTheme,
        onExportTheme,
        onResetDefaultTheme,
      },
    );
  } else if (meta.item.id === "appearance.voice-wave") {
    pageBody = renderVoiceWaveformPage(
      {
        voiceWaveformStyle: state?.voiceWaveformStyle,
        previewPhase: state?.previewPhase ?? 1.4,
        voiceSettings: state?.voiceSettings ?? null,
        voiceSettingsStatus: state?.voiceSettingsStatus ?? null,
        voiceSettingsBusy: Boolean(state?.voiceSettingsBusy),
        voiceReplacements: state?.voiceReplacements ?? [],
        voiceReplacementsFromInput: state?.voiceReplacementsFromInput ?? null,
        voiceReplacementsToInput: state?.voiceReplacementsToInput ?? null,
        voiceReplacementsTestInput: state?.voiceReplacementsTestInput ?? null,
        voiceReplacementsTestValue: state?.voiceReplacementsTestValue ?? "",
        voiceReplacementsStatus: state?.voiceReplacementsStatus ?? null,
        voiceReplacementsError: state?.voiceReplacementsError ?? null,
        voiceReplacementsBusy: Boolean(state?.voiceReplacementsBusy),
      },
      t,
      fonts,
      {
        onSelectVoiceWaveformStyle,
        onUpdateVoiceSettings,
        onAddVoiceReplacement,
        onRemoveVoiceReplacement,
        onMergeSuggestedVoiceReplacements,
      },
    );
  } else if (meta.item.id === "appearance.typography") {
    pageBody = renderTypographyPage(
      {
        fonts,
        availableFonts: state?.availableFonts ?? [],
        zoomPercent: state?.zoomPercent ?? 100,
        uiFontSize: state?.uiFontSize ?? fonts?.uiFontSize ?? UI_FONT_SIZE_LIMITS.default,
        terminalFontSize: state?.terminalFontSize ?? fonts?.monoFontSize ?? MONO_FONT_SIZE_LIMITS.default,
        openFontPicker: state?.openFontPicker ?? null,
        fontSearchQuery: state?.fontSearchQuery ?? "",
        fontSearchInputState: state?.fontSearchInputState ?? null,
        fontListScroll: state?.fontListScroll ?? null,
        typographyStatusMsg: state?.typographyStatusMsg ?? null,
      },
      t,
      {
        onZoomOut,
        onZoomReset,
        onZoomIn,
        onUiFontSizeDecrease,
        onUiFontSizeIncrease,
        onFontSizeDecrease,
        onFontSizeIncrease,
        onToggleFontPicker,
        onSelectUiFont,
        onSelectMonoFont,
        onResetTypography,
      },
    );
  } else if (meta.item.id === "appearance.composer") {
    pageBody = renderComposerLayoutPage(
      { composerLayout: state?.composerLayout },
      t,
      fonts,
      { onUpdateComposerLayout },
    );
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
  } else if (meta.item.id === "integrations.install") {
    pageBody = renderIntegrationsInstallPage(
      {
        versionInventory: state?.versionInventory ?? null,
        githubAuth: state?.githubAuth ?? null,
        githubAuthNotice: state?.githubAuthNotice ?? null,
        profileActionNotice: state?.profileActionNotice ?? null,
      },
      t,
      fonts,
      {
        onLaunchInstallProfile,
        onSetupVoiceOffline,
        onLaunchGithubLogin,
        onVerifyGithubAuth,
        onGoToUpdates,
      },
    );
  } else if (meta.item.id === "updates.stack") {
    pageBody = renderStackUpdatesPage(
      {
        stackUpdatesState: state?.stackUpdatesState ?? null,
        stackUpdatesChecking: Boolean(state?.stackUpdatesChecking),
        stackUpdatesError: state?.stackUpdatesError ?? null,
        stackUpgradePending: state?.stackUpgradePending ?? null,
        stackUpgradeLaunched: state?.stackUpgradeLaunched ?? null,
        stackUpdateRun: state?.stackUpdateRun ?? null,
        dismissedStackRunId: state?.dismissedStackRunId ?? null,
        stackUpdateLogExpanded: state?.stackUpdateLogExpanded ?? null,
        updateLogScroll: state?.updateLogScroll ?? null,
        updateLogFollowEof: state?.updateLogFollowEof !== false,
        updateLogCopied: Boolean(state?.updateLogCopied),
        githubAuth: state?.githubAuth ?? null,
        modalWidth: state?.width ?? 820,
      },
      t,
      fonts,
      {
        onCheckStackUpdates,
        onRequestStackUpgrade,
        onConfirmStackUpgrade,
        onCancelStackUpgrade,
        onRetryStackUpgrade,
        onOpenUpdateLog,
        onCopyUpdateLog,
        onToggleUpdateLog,
        onToggleUpdateLogFollowEof,
        onDismissUpdateRun,
        onOpenChangelog,
        onLaunchGithubLogin,
      },
    );
  } else if (meta.item.id === "updates.herdr") {
    pageBody = renderHerdrAndModUpdatesPage(
      {
        versionInventory: state?.versionInventory ?? null,
        profileActionNotice: state?.profileActionNotice ?? null,
        stackUpdatesError: state?.stackUpdatesError ?? null,
        stackUpgradeLaunched: state?.stackUpgradeLaunched ?? null,
        stackUpdateRun: state?.stackUpdateRun ?? null,
        dismissedStackRunId: state?.dismissedStackRunId ?? null,
        stackUpdateLogExpanded: state?.stackUpdateLogExpanded ?? null,
        updateLogScroll: state?.updateLogScroll ?? null,
        updateLogFollowEof: state?.updateLogFollowEof !== false,
        updateLogCopied: Boolean(state?.updateLogCopied),
        modalWidth: state?.width ?? 820,
      },
      t,
      fonts,
      {
        onCheckHerdrUpdates,
        onOpenHerdrWhatsNew,
        onUpdateThiscloudMod,
        onOpenChangelog,
        onRetryStackUpgrade,
        onOpenUpdateLog,
        onCopyUpdateLog,
        onToggleUpdateLog,
        onToggleUpdateLogFollowEof,
        onDismissUpdateRun,
      },
    );
  } else if (meta.item.id === "updates.changelog") {
    pageBody = renderChangelogPage(
      {
        changelogProductId: state?.changelogProductId ?? "thiscloud-mod",
        installedVersions: state?.installedVersions ?? {},
        remoteChangelogs: state?.remoteChangelogs ?? {},
        changelogMetaByProduct: state?.changelogMetaByProduct ?? {},
        stackUpdatesState: state?.stackUpdatesState ?? null,
        stackUpdateRun: state?.stackUpdateRun ?? null,
        updateLogFiles: state?.updateLogFiles ?? [],
        updateLogsDir: state?.updateLogsDir ?? "",
        changelogLoading: Boolean(state?.changelogLoading),
        changelogError: state?.changelogError ?? null,
        githubAuth: state?.githubAuth ?? null,
        githubAuthNotice: state?.githubAuthNotice ?? null,
      },
      t,
      fonts,
      {
        onSelectChangelogProduct,
        onRefreshChangelog,
        onOpenHerdrWhatsNew,
        onGoToUpdates,
        onOpenUpdateLog,
        onLaunchGithubLogin,
        onVerifyGithubAuth,
      },
    );
  } else {
    pageBody = renderGentleShellPage(
      {
        infoRows: state?.infoRows ?? [],
        healthOk: state?.healthOk !== false,
        cleanSessionScreen: state?.cleanSessionScreen !== false,
      },
      t,
      fonts,
      { onToggleCleanSessionScreen },
    );
  }

  const pageTs = fonts?.typeScale ?? GENTLE_TYPOGRAPHY;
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
            .text_size(pageTs.breadcrumb)
            .font_medium()
            .text_color(t.muted)
            .child(meta.breadcrumb),
        )
        .child(
          div()
            .text_size(pageTs.pageTitle)
            .font_semibold()
            .text_color(t.foreground)
            .child(meta.item.label),
        )
        .child(
          div()
            .text_size(pageTs.pageLead)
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
          fonts,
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
    fonts,
  );
}
