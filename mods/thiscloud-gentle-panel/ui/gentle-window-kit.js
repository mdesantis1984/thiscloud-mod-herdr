import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "../cards/todos-model.js";

/**
 * Reusable custom Gentle Shell GPUI Window, Popover & Typography Design Kit
 * for `Thiscloud Mod Herdr` (`frame: "none"` everywhere — zero default Herdr chrome).
 *
 * Replicates Gentle Shell GPUI's native aesthetics:
 * - Typography: `IBM Plex Sans` (UI) + `Lilex` (mono), with graceful fallback via `fonts()`
 * - Window shell: `980×680` Settings proportions, `h(48)` titlebar with inline muted subtitle,
 *   `w(236)` searchable category sidebar, `px(28).py(22)` scrollable content surface, `rounded(14)`
 * - Popover shell: `rounded(16)`, `p(16)`, eyebrow + summary + raised action cards + inline confirm
 */

export const GENTLE_UI_FONT_STACK = [
  "IBM Plex Sans",
  "Inter",
  "Geist",
  "Noto Sans",
  "DejaVu Sans",
  ".SystemUIFont",
];

export const GENTLE_MONO_FONT_STACK = [
  "Lilex",
  "IosevkaTerm NF",
  "Iosevka Term",
  "JetBrains Mono",
  "Fira Code",
  "DejaVu Sans Mono",
];

export const GENTLE_WINDOW_SIZES = Object.freeze({
  settings: { width: 980, height: 680 },
  standard: { width: 820, height: 620 },
  compact: { width: 640, height: 480 },
  reviewPopover: { width: 356, height: 274 },
  reviewPopoverConfirm: { width: 356, height: 332 },
});

export const GENTLE_TYPOGRAPHY = Object.freeze({
  windowTitle: 14,
  windowSubtitle: 12,
  eyebrow: 10.5,
  breadcrumb: 11.5,
  pageTitle: 18,
  pageLead: 12.5,
  cardTitle: 13.5,
  rowTitle: 13.5,
  rowSub: 12,
  kvLabel: 12.5,
  kvValue: 12.5,
  badge: 11,
  button: 12.5,
  hint: 12,
});

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

function normalizeFontSet(availableFonts) {
  const set = new Set();
  if (Array.isArray(availableFonts)) {
    for (const f of availableFonts) {
      if (typeof f === "string" && f.trim()) {
        set.add(f.trim().toLowerCase());
      }
    }
  }
  return set;
}

function pickFromStack(stack, availableSet) {
  if (availableSet.size === 0) return stack[0];
  for (const candidate of stack) {
    if (availableSet.has(candidate.toLowerCase())) return candidate;
  }
  return stack[0];
}

/**
 * Resolves the active Gentle GPUI UI sans and monospace font families from the host's
 * installed font list (`fonts()` in Herdr). Always prefers `IBM Plex Sans` + `Lilex`.
 */
export function resolveGentleFontStack(availableFonts = []) {
  const set = normalizeFontSet(availableFonts);
  const uiFont = pickFromStack(GENTLE_UI_FONT_STACK, set);
  const monoFont = pickFromStack(GENTLE_MONO_FONT_STACK, set);
  return {
    uiFont,
    monoFont,
    hasIbmPlexSans: set.has("ibm plex sans"),
    hasLilex: set.has("lilex"),
  };
}

function resolveToneColor(tone, t) {
  const doneColor = resolveDoneColor(t);
  const warnColor = t.working ?? t.ansi3 ?? "#e5c07b";
  const dangerColor = t.blocked ?? t.ansi1 ?? "#e06c75";
  if (tone === "done") return doneColor;
  if (tone === "warning") return warnColor;
  if (tone === "danger") return dangerColor;
  if (tone === "accent") return t.accent ?? t.foreground;
  return t.muted;
}

function withAlphaHex(color, alphaHex) {
  if (typeof color !== "string") return `#f4a1b5${alphaHex}`;
  const clean = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return `${clean}${alphaHex}`;
  if (/^#[0-9a-fA-F]{8}$/.test(clean)) return `${clean.slice(0, 7)}${alphaHex}`;
  return clean;
}

/**
 * Compact rounded status pill (`Necesita atención`, `Activada`, `Desactivada`, `Default`).
 */
export function renderGentleBadge({ label, tone = "muted", mono = false }, t, fonts = null) {
  const toneColor = resolveToneColor(tone, t);
  const bgColor = tone === "muted" ? (t.raised ?? t.hover) : withAlphaHex(toneColor, "20");
  const borderColor = tone === "muted" ? t.border : withAlphaHex(toneColor, "58");
  return div()
    .px(8)
    .py(2)
    .rounded(6)
    .border(1)
    .border_color(borderColor)
    .bg(bgColor)
    .flex_none()
    .when(mono && Boolean(fonts?.monoFont), (el) => el.font_family(fonts.monoFont))
    .text_size(GENTLE_TYPOGRAPHY.badge)
    .font_medium()
    .text_color(tone === "muted" ? t.muted : toneColor)
    .child(String(label ?? ""));
}

/**
 * Rounded Gentle GPUI pill button (`Activar`, `Desactivar`, `Confirmar`, `Cancelar`).
 */
export function renderGentlePillButton(
  { id, label, variant = "ghost", disabled = false, onClick },
  t,
) {
  const accent = t.accent ?? t.selected ?? "#f4a1b5";
  const danger = t.blocked ?? t.ansi1 ?? "#e06c75";
  const isPrimary = variant === "primary";
  const isDanger = variant === "danger";
  const bg = isPrimary
    ? accent
    : isDanger
      ? withAlphaHex(danger, "24")
      : (t.raised ?? t.hover ?? "#392430");
  const border = isPrimary
    ? accent
    : isDanger
      ? withAlphaHex(danger, "66")
      : t.border;
  const fg = isPrimary
    ? (t.accent_foreground ?? t.background)
    : isDanger
      ? danger
      : t.foreground;

  return div()
    .when(Boolean(id), (el) => el.id(id))
    .px(14)
    .py(5.5)
    .rounded(10)
    .flex_none()
    .border(1)
    .border_color(border)
    .bg(bg)
    .text_size(GENTLE_TYPOGRAPHY.button)
    .font_medium()
    .text_color(fg)
    .when(disabled, (el) => el.opacity(0.45))
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) =>
          isPrimary
            ? s.opacity(0.92)
            : s.bg(isDanger ? withAlphaHex(danger, "38") : (t.hover ?? t.selected)).border_color(isDanger ? danger : accent),
        )
        .on_mouse_down("left", stopMouseDown)
        .on_click((e, cx) => onClick?.(e, cx)),
    )
    .child(String(label ?? ""));
}

/**
 * Grouped surface card matching Gentle Shell GPUI's Settings detail cards
 * (`rounded(12)`, subtle `1px` border, optional icon badge + header + structured body).
 */
export function renderGentleSurfaceCard(
  { id, icon, title, subtitle = null, badge = null, right = null, children = [] },
  t,
  fonts = null,
) {
  const validChildren = Array.isArray(children) ? children.filter(Boolean) : [];
  return v_flex()
    .when(Boolean(id), (el) => el.id(id))
    .w_full()
    .rounded(12)
    .border(1)
    .border_color(t.border)
    .bg(t.surface ?? t.chrome ?? t.background)
    .p(18)
    .gap(12)
    .when(Boolean(title || icon || right || badge), (el) =>
      el.child(
        h_flex()
          .w_full()
          .items_center()
          .justify_between()
          .gap(10)
          .child(
            h_flex()
              .items_center()
              .gap(10)
              .min_w(0)
              .flex_1()
              .when(Boolean(icon), (row) =>
                row.child(
                  div()
                    .size(26)
                    .flex_none()
                    .rounded(7)
                    .bg(t.raised ?? t.hover)
                    .border(1)
                    .border_color(t.border)
                    .flex()
                    .items_center()
                    .justify_center()
                    .text_color(t.accent ?? t.foreground)
                    .child(svg(icon).size(14)),
                ),
              )
              .child(
                v_flex()
                  .min_w(0)
                  .gap(2)
                  .when(Boolean(title), (col) =>
                    col.child(
                      div()
                        .text_size(GENTLE_TYPOGRAPHY.cardTitle)
                        .font_semibold()
                        .text_color(t.foreground)
                        .truncate()
                        .child(String(title)),
                    ),
                  )
                  .when(Boolean(subtitle), (col) =>
                    col.child(
                      div()
                        .text_size(GENTLE_TYPOGRAPHY.rowSub)
                        .text_color(t.muted)
                        .child(String(subtitle)),
                    ),
                  ),
              ),
          )
          .when(Boolean(badge), (row) => row.child(renderGentleBadge(badge, t, fonts)))
          .when(Boolean(right), (row) => row.child(right)),
      ),
    )
    .when(validChildren.length > 0, (el) => el.children(validChildren));
}

/**
 * Crisp 2-column key-value row matching Gentle Shell GPUI's `Inicio / Carpeta del agente /
 * Lanzador / Persona / Modelos` rows (`label` muted left, `value` Lilex mono right).
 */
export function renderGentleKeyValueRow(
  { label, value, mono = true, badge = null, note = null, first = false },
  t,
  fonts = null,
) {
  return h_flex()
    .w_full()
    .py(9)
    .gap(16)
    .items_center()
    .when(!first, (el) => el.border_t(1).border_color(withAlphaHex(t.border, "80")))
    .child(
      div()
        .w(188)
        .flex_none()
        .text_size(GENTLE_TYPOGRAPHY.kvLabel)
        .text_color(t.muted)
        .child(String(label ?? "")),
    )
    .child(
      h_flex()
        .flex_1()
        .min_w(0)
        .gap(8)
        .items_center()
        .when(Boolean(badge), (el) => el.child(renderGentleBadge(badge, t, fonts)))
        .when(value !== undefined && value !== null && String(value).length > 0, (el) =>
          el.child(
            div()
              .min_w(0)
              .flex_1()
              .truncate()
              .when(mono && Boolean(fonts?.monoFont), (txt) => txt.font_family(fonts.monoFont))
              .text_size(GENTLE_TYPOGRAPHY.kvValue)
              .text_color(t.foreground)
              .child(String(value)),
          ),
        )
        .when(Boolean(note), (el) =>
          el.child(
            div()
              .min_w(0)
              .flex_1()
              .text_size(GENTLE_TYPOGRAPHY.rowSub)
              .text_color(t.muted)
              .child(String(note)),
          ),
        ),
    );
}

/**
 * Highlighted/flat scope action row matching Gentle Shell GPUI's `MODO DE REVISIÓN`
 * (`Este repositorio` + `Activar` / `Todos los repositorios` + `Activar`).
 */
export function renderGentleActionRow(
  {
    id,
    title,
    subtitle,
    actionLabel,
    highlighted = false,
    disabled = false,
    variant = "ghost",
    onAction,
  },
  t,
) {
  return h_flex()
    .when(Boolean(id), (el) => el.id(id))
    .w_full()
    .px(14)
    .py(11)
    .gap(12)
    .rounded(12)
    .items_center()
    .justify_between()
    .when(highlighted, (el) => el.bg(t.raised ?? t.hover))
    .child(
      v_flex()
        .min_w(0)
        .flex_1()
        .gap(2)
        .child(
          div()
            .text_size(GENTLE_TYPOGRAPHY.rowTitle)
            .font_medium()
            .text_color(t.foreground)
            .child(String(title ?? "")),
        )
        .when(Boolean(subtitle), (col) =>
          col.child(
            div()
              .text_size(GENTLE_TYPOGRAPHY.rowSub)
              .text_color(t.muted)
              .child(String(subtitle)),
          ),
        ),
    )
    .when(Boolean(actionLabel), (row) =>
      row.child(
        renderGentlePillButton(
          {
            id: id ? `${id}-btn` : null,
            label: actionLabel,
            variant,
            disabled,
            onClick: onAction,
          },
          t,
        ),
      ),
    );
}

/**
 * Reusable custom Gentle GPUI Window Shell (`frame: "none"`).
 * Replicates the exact `Configuración` modal geometry:
 * - `h(48)` top header bar with icon + bold title + inline muted subtitle + right refresh/close controls
 * - Optional `w(236)` left sidebar (`bg(t.chrome)`, `border_r(1)`)
 * - Right scrollable content area (`flex_1().min_w(0)`)
 */
export function renderGentleWindowShell(
  {
    id = "thiscloud-gentle-window",
    icon = null,
    title = "",
    subtitle = "",
    fonts = null,
    sidebar = null,
    sidebarWidth = 236,
    headerActions = null,
    onRefresh = null,
    onClose = null,
    refreshTooltip = "Recargar",
    closeTooltip = "Cerrar (Esc)",
    content = null,
    footer = null,
  },
  t,
) {
  const uiFont = fonts?.uiFont ?? GENTLE_UI_FONT_STACK[0];
  return v_flex()
    .id(id)
    .size_full()
    .rounded(14)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_2xl()
    .overflow_hidden()
    .font_family(uiFont)
    // Header bar (`h(48)`, exact Gentle GPUI Settings proportions)
    .child(
      h_flex()
        .id(`${id}-header`)
        .w_full()
        .h(48)
        .flex_none()
        .px(16)
        .gap(10)
        .items_center()
        .justify_between()
        .border_b(1)
        .border_color(t.border)
        .bg(t.chrome ?? t.popover ?? t.background)
        .child(
          h_flex()
            .items_center()
            .gap(10)
            .min_w(0)
            .flex_1()
            .when(Boolean(icon), (el) =>
              el.child(
                div()
                  .size(18)
                  .flex_none()
                  .flex()
                  .items_center()
                  .justify_center()
                  .text_color(t.muted)
                  .child(svg(icon).size(16)),
              ),
            )
            .child(
              div()
                .flex_none()
                .text_size(GENTLE_TYPOGRAPHY.windowTitle)
                .font_semibold()
                .text_color(t.foreground)
                .child(String(title)),
            )
            .when(Boolean(subtitle), (el) =>
              el.child(
                div()
                  .min_w(0)
                  .flex_1()
                  .truncate()
                  .text_size(GENTLE_TYPOGRAPHY.windowSubtitle)
                  .text_color(t.muted)
                  .child(String(subtitle)),
              ),
            ),
        )
        .child(
          h_flex()
            .items_center()
            .gap(4)
            .flex_none()
            .when(Boolean(headerActions), (el) => el.child(headerActions))
            .when(typeof onRefresh === "function", (el) =>
              el.child(
                div()
                  .id(`${id}-refresh`)
                  .size(28)
                  .rounded(7)
                  .flex()
                  .items_center()
                  .justify_center()
                  .cursor_pointer()
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .tooltip(refreshTooltip)
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((e, cx) => onRefresh(e, cx))
                  .child(svg("mods/thiscloud-gentle-panel/icons/refresh-cw.svg").size(14)),
              ),
            )
            .when(typeof onClose === "function", (el) =>
              el.child(
                div()
                  .id(`${id}-close`)
                  .size(28)
                  .rounded(7)
                  .flex()
                  .items_center()
                  .justify_center()
                  .cursor_pointer()
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .tooltip(closeTooltip)
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((e, cx) => onClose(e, cx))
                  .child(svg("mods/thiscloud-gentle-panel/icons/x.svg").size(15)),
              ),
            ),
        ),
    )
    // Main Body (two-column sidebar + content or single content pane)
    .child(
      h_flex()
        .w_full()
        .flex_1()
        .min_h(0)
        .overflow_hidden()
        .when(Boolean(sidebar), (el) =>
          el.child(
            v_flex()
              .id(`${id}-sidebar`)
              .w(sidebarWidth)
              .h_full()
              .flex_none()
              .border_r(1)
              .border_color(t.border)
              .bg(t.chrome ?? t.background)
              .overflow_y_scrollbar()
              .child(sidebar),
          ),
        )
        .child(
          v_flex()
            .id(`${id}-content`)
            .flex_1()
            .min_w(0)
            .h_full()
            .bg(t.background ?? t.popover)
            .overflow_y_scrollbar()
            .when(Boolean(content), (el) => el.child(content)),
        ),
    )
    .when(Boolean(footer), (el) =>
      el.child(
        h_flex()
          .id(`${id}-footer`)
          .w_full()
          .h(46)
          .flex_none()
          .px(16)
          .items_center()
          .justify_between()
          .border_t(1)
          .border_color(t.border)
          .bg(t.chrome ?? t.popover ?? t.background)
          .child(footer),
      ),
    );
}

/**
 * Reusable custom Gentle GPUI Popover Shell (`frame: "none"`).
 * Replicates the exact `MODO DE REVISIÓN` floating card geometry (`rounded(16)`, `p(16)`).
 */
export function renderGentlePopoverShell(
  { id = "thiscloud-gentle-popover", eyebrow = "", summary = "", hint = "", fonts = null, children = [] },
  t,
) {
  const uiFont = fonts?.uiFont ?? GENTLE_UI_FONT_STACK[0];
  const validChildren = Array.isArray(children) ? children.filter(Boolean) : [];
  return v_flex()
    .id(id)
    .size_full()
    .rounded(16)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome ?? t.background)
    .shadow_2xl()
    .p(16)
    .gap(8)
    .overflow_hidden()
    .font_family(uiFont)
    .when(Boolean(eyebrow), (el) =>
      el.child(
        div()
          .text_size(GENTLE_TYPOGRAPHY.eyebrow)
          .font_semibold()
          .text_color(t.muted)
          .child(String(eyebrow).toUpperCase()),
      ),
    )
    .when(Boolean(summary), (el) =>
      el.child(
        div()
          .pb(4)
          .text_size(13)
          .text_color(t.muted)
          .child(String(summary)),
      ),
    )
    .when(validChildren.length > 0, (el) => el.children(validChildren))
    .when(Boolean(hint), (el) =>
      el.child(
        div()
          .pt(4)
          .text_size(GENTLE_TYPOGRAPHY.hint)
          .text_color(t.muted)
          .child(String(hint)),
      ),
    );
}
