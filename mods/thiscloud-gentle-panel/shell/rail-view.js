import { div, svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { resolveDoneColor } from "../features/todos/todos-model.js";
import { resolveUiFontScaler } from "../features/settings/typography-model.js";
import {
  RAIL_SECTIONS,
  RAIL_UTILITY_ACTIONS,
  formatRailZoomState,
  normalizeRailSection,
} from "./rail-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

function resolveBadgeColor(tone, t, doneColor, warnColor) {
  if (tone === "warning") return warnColor;
  if (tone === "done") return doneColor;
  return t.accent ?? "#f4a8b8";
}

/**
 * Renders the permanent `42px` Right Activity Rail matching `gentle-shell-gpui`'s
 * `crates/app/src/features/workspace/right_sidebar.rs`:
 * - Top collapse/expand drawer toggle
 * - Section buttons (`Archivos`, `Cambios`, `To Do`, `Agentes`, `Estadísticas`,
 *   `Integraciones`, `MCP Servers`, `Sesiones`) with active highlight & live activity dots
 * - Bottom utility buttons (`Perfiles`, `Proveedores`, `Uso`)
 */
export function renderActivityRail(
  {
    activeSection = "files",
    drawerOpen = false,
    badges = {},
    zoom = 1,
    stackUpdateBadge = null,
    fonts = null,
  },
  t,
  {
    onToggleDrawer,
    onSelectSection,
    onUtilityAction,
    onOpenUpdates,
    onZoomIn,
    onZoomOut,
    onZoomReset,
  } = {},
) {
  const current = normalizeRailSection(activeSection);
  const sz = resolveUiFontScaler(fonts);
  const doneColor = resolveDoneColor(t);
  const warnColor = t.working ?? t.ansi3 ?? "#f59e0b";
  const raisedBg = t.raised ?? t.hover ?? "#2b1d2b";
  const surfaceBg = t.surface ?? raisedBg;
  const zoomState = formatRailZoomState(zoom);

  return v_flex()
    .id("thiscloud-activity-rail")
    .size_full()
    .py(8)
    .gap(5)
    .items_center()
    .bg(t.chrome ?? t.background)
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    // Top drawer collapse/expand button
    .child(
      div()
        .id("rail-toggle-drawer")
        .size(32)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(8)
        .cursor_pointer()
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(drawerOpen ? "Ocultar panel lateral" : "Mostrar panel lateral")
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => onToggleDrawer?.(cx))
        .child(
          svg(
            drawerOpen
              ? "mods/thiscloud-gentle-panel/icons/panel-right-close.svg"
              : "mods/thiscloud-gentle-panel/icons/panel-right-open.svg",
          ).size(18),
        ),
    )
    .child(div().w(22).h(1).flex_none().my(2).bg(t.border))
    // Main section icon buttons
    .children(
      RAIL_SECTIONS.map((sec) => {
        const isActive = drawerOpen && current === sec.id;
        const badge = badges?.[sec.id] ?? null;
        const dotColor = badge ? resolveBadgeColor(badge.tone, t, doneColor, warnColor) : null;
        const tip = badge?.count ? `${sec.label} (${badge.count}) — ${sec.tooltip}` : `${sec.label} — ${sec.tooltip}`;
        return div()
          .id(`rail-sec-${sec.id}`)
          .relative()
          .size(32)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(8)
          .cursor_pointer()
          .when(isActive, (el) => el.bg(raisedBg))
          .text_color(isActive ? t.foreground : t.muted)
          .hover((s) => s.bg(isActive ? raisedBg : t.hover).text_color(t.foreground))
          .tooltip(tip)
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => onSelectSection?.(sec.id, cx))
          .child(svg(sec.icon).size(18))
          .when(Boolean(dotColor), (el) =>
            el.child(
              div()
                .absolute()
                .top(4)
                .right(4)
                .size(6)
                .rounded(3)
                .bg(dotColor),
            ),
          );
      }),
    )
    // Spacer pushing update indicator, zoom control and utility actions cleanly to the bottom
    .child(div().flex_1().min_h(0))
    // Stack update indicator right above zoom whenever updating or newer commits exist on `main`
    .when(Boolean(stackUpdateBadge?.visible), (col) => {
      const isUpdating = Boolean(stackUpdateBadge?.running);
      const badgeColor = isUpdating
        ? (t.inProgress ?? t.ansi3 ?? t.accent ?? "#e5c07b")
        : (t.accent ?? "#f4a1b5");
      const badgeIcon = isUpdating
        ? "mods/thiscloud-gentle-panel/icons/refresh-cw.svg"
        : "mods/thiscloud-gentle-panel/icons/arrow-up.svg";
      const badgeLabel = isUpdating
        ? `${Math.max(0, Math.min(100, Number(stackUpdateBadge?.percent) || 0))}%`
        : String(stackUpdateBadge.count ?? 1);
      return col.child(
        v_flex()
          .id("rail-updates-badge")
          .relative()
          .w(34)
          .py(4)
          .gap(1)
          .flex_none()
          .items_center()
          .justify_center()
          .rounded(8)
          .cursor_pointer()
          .bg(raisedBg)
          .border_1()
          .border_color(badgeColor)
          .text_color(badgeColor)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(stackUpdateBadge.tooltip || "Actualizaciones disponibles en main")
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => onOpenUpdates?.(cx))
          .child(svg(badgeIcon).size(13))
          .child(
            div()
              .text_size(Math.min(11, sz(isUpdating ? 8.5 : 9, 7.5)))
              .font_semibold()
              .child(badgeLabel),
          ),
      );
    })
    // Compact live zoom indicator & quick controls (+ / % / -)
    .child(
      v_flex()
        .id("rail-zoom-control")
        .w(34)
        .flex_none()
        .py(3)
        .gap(1)
        .items_center()
        .rounded(8)
        .bg(surfaceBg)
        .border_1()
        .border_color(zoomState.isDefault ? t.border : (t.accent ?? t.border))
        .child(
          div()
            .id("rail-zoom-in")
            .w(28)
            .h(18)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(5)
            .text_size(Math.min(14, sz(12)))
            .font_semibold()
            .text_color(t.muted)
            .when(zoomState.canZoomIn, (el) =>
              el
                .cursor_pointer()
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onZoomIn?.(cx)),
            )
            .when(!zoomState.canZoomIn, (el) => el.opacity(0.35))
            .tooltip("Acercar zoom (Ctrl++)")
            .child("+"),
        )
        .child(
          div()
            .id("rail-zoom-reset")
            .w(32)
            .h(18)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(5)
            .text_size(Math.min(10.5, sz(9, 7.5)))
            .font_semibold()
            .text_color(zoomState.isDefault ? t.muted : (t.accent ?? t.foreground))
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip(zoomState.tooltip)
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onZoomReset?.(cx))
            .child(zoomState.label),
        )
        .child(
          div()
            .id("rail-zoom-out")
            .w(28)
            .h(18)
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .rounded(5)
            .text_size(Math.min(14, sz(12)))
            .font_semibold()
            .text_color(t.muted)
            .when(zoomState.canZoomOut, (el) =>
              el
                .cursor_pointer()
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onZoomOut?.(cx)),
            )
            .when(!zoomState.canZoomOut, (el) => el.opacity(0.35))
            .tooltip("Alejar zoom (Ctrl+-)")
            .child("\u2212"),
        ),
    )
    .child(div().w(24).h(1).flex_none().my(3).bg(t.border))
    // Bottom utility actions (Perfiles, Proveedores, Uso)
    .children(
      RAIL_UTILITY_ACTIONS.map((util) =>
        div()
          .id(`rail-util-${util.id}`)
          .size(32)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(8)
          .cursor_pointer()
          .text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(`${util.label} — ${util.tooltip}`)
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => onUtilityAction?.(util.id, cx))
          .child(svg(util.icon).size(17)),
      ),
    );
}
