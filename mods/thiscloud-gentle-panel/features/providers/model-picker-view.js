import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { resolveProviderColor } from "./model-picker-model.js";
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

/**
 * Renders the pixel-faithful Model Picker popover (`380px`) matching
 * `gentle-shell-gpui`'s `crates/app/src/features/session/view/model_picker.rs`:
 * - Search bar (`Buscar modelos...`) with keyboard navigation (`↑`/`↓`/`Enter`/`Esc`)
 * - Provider section headers with colored dots
 * - Model rows with context window badge (`1M`, `200k`, `128k`), rose `razonamiento` pill, and active `✓`
 * - Footer actions: `Perfiles y rutas…` (with active profile badge) and `Iniciar sesión en otro proveedor…`
 */
export function renderModelPickerPopover(
  {
    sections = [],
    flatItems = [],
    selectedIndex = 0,
    activeProfileName = null,
    searchInputState = null,
    scrollHandle = null,
    statusMessage = null,
    isFallbackCatalog = false,
    fonts = null,
  },
  t,
  {
    fonts: optFonts = null,
    onPickModel,
    onOpenProfiles,
    onLoginProvider,
    onKeyDown,
  } = {},
) {
  const activeFonts = fonts ?? optFonts;
  const sz = resolveUiFontScaler(activeFonts);
  const accent = t.accent ?? "#f4a8b8";
  const reasoningBg = withAlphaHex(accent, "24");
  const activeRowBg = t.raised ?? t.hover ?? "#2d1f2d";
  const pillBg = t.raised ?? t.hover ?? "#2b1d2b";
  const clampedIdx = flatItems.length > 0
    ? Math.max(0, Math.min(flatItems.length - 1, selectedIndex))
    : -1;

  const listBody = v_flex()
    .id("model-picker-scroll-list")
    .flex_1()
    .min_h(0)
    .w_full()
    .overflow_y_scroll()
    .when(Boolean(scrollHandle), (el) => el.track_scroll(scrollHandle))
    .px(8)
    .py(6)
    .gap(2);

  if (!sections.length) {
    listBody.child(
      v_flex()
        .w_full()
        .py(28)
        .px(12)
        .items_center()
        .justify_center()
        .gap(4)
        .child(
          div()
            .text_size(sz(12.5))
            .font_medium()
            .text_color(t.muted)
            .child("No se encontraron modelos"),
        )
        .child(
          div()
            .text_size(sz(11))
            .text_color(t.dim)
            .child("Probá con otro nombre o proveedor"),
        ),
    );
  } else {
    for (const section of sections) {
      const dotColor = resolveProviderColor(section.provider, t);
      listBody.child(
        h_flex()
          .id(`model-picker-sec-${section.key}`)
          .w_full()
          .px(10)
          .pt(section.pinned ? 4 : 8)
          .pb(4)
          .gap(7)
          .items_center()
          .child(div().size(7).rounded(3.5).flex_none().bg(dotColor))
          .child(
            div()
              .text_size(sz(10.5))
              .font_semibold()
              .text_color(t.dim)
              .child(section.label),
          ),
      );

      for (const item of section.items) {
        const isSelected = item.flatIndex === clampedIdx;
        const isActive = Boolean(item.isActive);
        listBody.child(
          h_flex()
            .id(`model-picker-item-${item.flatIndex}`)
            .w_full()
            .px(10)
            .py(8)
            .gap(8)
            .items_center()
            .rounded(9)
            .cursor_pointer()
            .when(isActive, (el) => el.bg(activeRowBg))
            .when(!isActive && isSelected, (el) => el.bg(t.hover))
            .hover((s) => s.bg(t.hover))
            .tooltip(`${item.qualifiedId}${item.contextBadge ? ` · ${item.contextBadge}` : ""}${item.reasoning ? " · razonamiento" : ""}`)
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onPickModel?.(item, cx))
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(sz(13))
                .font_medium()
                .text_color(isActive ? accent : t.foreground)
                .child(item.name),
            )
            .when(Boolean(item.contextBadge), (el) =>
              el.child(
                div()
                  .flex_none()
                  .px(7)
                  .py(2)
                  .rounded(9)
                  .bg(pillBg)
                  .text_size(sz(10.5))
                  .text_color(t.muted)
                  .child(item.contextBadge),
              ),
            )
            .when(Boolean(item.reasoning), (el) =>
              el.child(
                div()
                  .flex_none()
                  .px(8)
                  .py(2)
                  .rounded(9)
                  .bg(reasoningBg)
                  .text_size(sz(10.5))
                  .text_color(accent)
                  .child("razonamiento"),
              ),
            )
            .when(isActive, (el) =>
              el.child(
                div()
                  .flex_none()
                  .text_color(accent)
                  .child(svg("mods/thiscloud-gentle-panel/icons/check.svg").size(15)),
              ),
            ),
        );
      }
    }
  }

  const searchBarH = Math.max(44, Math.round(sz(13) + 26));

  return v_flex()
    .id("thiscloud-composer-model-picker")
    .when(Boolean(activeFonts?.uiFont), (el) => el.font_family(activeFonts.uiFont))
    .size_full()
    .rounded(14)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_md()
    .overflow_hidden()
    .on_key_down((e, cx) => {
      onKeyDown?.(e, cx);
    })
    // Search header
    .child(
      h_flex()
        .w_full()
        .h(searchBarH)
        .flex_none()
        .px(14)
        .gap(9)
        .items_center()
        .border_b_1()
        .border_color(t.border)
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
                .h_full()
                .when(Boolean(activeFonts?.uiFont), (el) => el.font_family(activeFonts.uiFont))
                .text_size(sz(13))
                .text_color(t.foreground)
            : div()
                .flex_1()
                .text_size(sz(13))
                .text_color(t.dim)
                .child("Buscar modelos..."),
        ),
    )
    // Optional fallback / status notice
    .when(Boolean(statusMessage || isFallbackCatalog), (el) =>
      el.child(
        div()
          .w_full()
          .flex_none()
          .px(14)
          .py(5)
          .bg(t.raised ?? t.background)
          .border_b_1()
          .border_color(t.border)
          .text_size(sz(10.5))
          .text_color(statusMessage ? accent : t.dim)
          .child(
            statusMessage
              || "Mostrando modelos guardados · ejecutá /reload en la sesión para ver todos los modelos autenticados.",
          ),
      ),
    )
    // Scrollable grouped models list
    .child(listBody)
    // Footer actions
    .child(
      v_flex()
        .w_full()
        .flex_none()
        .px(8)
        .py(6)
        .gap(2)
        .border_t_1()
        .border_color(t.border)
        .child(
          h_flex()
            .id("model-picker-open-profiles")
            .w_full()
            .px(10)
            .py(7)
            .gap(8)
            .items_center()
            .rounded(8)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onOpenProfiles?.(cx))
            .child(
              div()
                .flex_none()
                .text_color(accent)
                .child(svg("mods/thiscloud-gentle-panel/icons/layers.svg").size(14)),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .text_size(sz(12.5))
                .font_medium()
                .text_color(t.foreground)
                .child("Perfiles y rutas…"),
            )
            .when(Boolean(activeProfileName), (row) =>
              row.child(
                div()
                  .flex_none()
                  .px(7)
                  .py(2)
                  .rounded(8)
                  .bg(reasoningBg)
                  .text_size(sz(10.5))
                  .font_medium()
                  .text_color(accent)
                  .child(String(activeProfileName)),
              ),
            ),
        )
        .child(
          h_flex()
            .id("model-picker-login-provider")
            .w_full()
            .px(10)
            .py(7)
            .gap(8)
            .items_center()
            .rounded(8)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onLoginProvider?.(cx))
            .child(
              div()
                .flex_none()
                .text_color(t.muted)
                .child(svg("mods/thiscloud-gentle-panel/icons/log-in.svg").size(14)),
            )
            .child(
              div()
                .flex_1()
                .text_size(sz(12))
                .text_color(t.muted)
                .child("Iniciar sesión en otro proveedor…"),
            ),
        ),
    );
}
