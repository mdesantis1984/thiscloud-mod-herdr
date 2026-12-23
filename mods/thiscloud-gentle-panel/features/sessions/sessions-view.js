import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import {
  SESSIONS_MODAL_SIZE_LIMITS,
  canTrashSession,
  filterAndSortSessions,
  formatSessionsCountBadge,
} from "./sessions-model.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

function renderRenameBar({ renamingSession, renameInput, renameError, doneColor, failColor, t, fonts = null, sz, onConfirmRename, onCancelRename }) {
  const scale = sz ?? resolveUiFontScaler(fonts);
  return v_flex()
    .id("sessions-rename-box")
    .w_full()
    .p(7)
    .gap(5)
    .rounded(6)
    .border(1)
    .border_color(t.accent ?? t.border)
    .bg(t.chrome)
    .on_key_down((e, cx) => {
      if (e.key === "enter") {
        cx.stop_propagation();
        onConfirmRename?.(cx);
      } else if (e.key === "escape") {
        cx.stop_propagation();
        onCancelRename?.(cx);
      }
    })
    .child(div().text_size(scale(10.5)).font_semibold().text_color(t.muted).child(`Renombrar sesión (${renamingSession.shortId})`))
    .child(
      h_flex()
        .w_full()
        .gap(5)
        .items_center()
        .child(
          div()
            .flex_1()
            .min_w(0)
            .h(Math.max(26, Math.round(scale(11.4) + 15)))
            .px(7)
            .flex()
            .items_center()
            .rounded(5)
            .border(1)
            .border_color(t.border)
            .bg(t.background)
            .on_mouse_down("left", stopMouseDown)
            .child(
              Input.new(renameInput)
                .flex_1()
                .min_w(0)
                .h_full()
                .text_size(scale(11.4))
                .when(Boolean(fonts?.uiFont), (inp) => inp.font_family(fonts.uiFont))
                .text_color(t.foreground),
            ),
        )
        .child(
          div()
            .id("sessions-rename-ok")
            .px(8)
            .py(3.5)
            .rounded(5)
            .bg(t.selected)
            .cursor_pointer()
            .text_size(scale(10.8))
            .font_semibold()
            .text_color(doneColor)
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onConfirmRename?.(cx))
            .child("OK"),
        )
        .child(
          div()
            .id("sessions-rename-cancel")
            .px(6)
            .py(3.5)
            .rounded(5)
            .cursor_pointer()
            .text_size(scale(10.8))
            .text_color(t.muted)
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onCancelRename?.(cx))
            .child("✕"),
        ),
    )
    .when(Boolean(renameError), (errBox) =>
      errBox.child(div().text_size(scale(10.4)).text_color(failColor).child(renameError)),
    );
}

function renderTrashConfirmBar({ confirmingTrash, failColor, t, sz, onConfirmTrash, onCancelTrash }) {
  const scale = sz ?? resolveUiFontScaler(null);
  return v_flex()
    .id("sessions-trash-confirm")
    .w_full()
    .p(8)
    .gap(5)
    .rounded(6)
    .border(1)
    .border_color(failColor)
    .bg(t.chrome)
    .child(
      div()
        .text_size(scale(11))
        .font_semibold()
        .text_color(failColor)
        .child(`¿Mover «${confirmingTrash.displayTitle}» a la papelera?`),
    )
    .child(
      h_flex()
        .w_full()
        .gap(6)
        .items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(scale(10.2)).text_color(t.dim).child("Se mueve el archivo .jsonl a la papelera del sistema (recuperable)."))
        .child(
          div()
            .id("sessions-trash-yes")
            .px(8)
            .py(3)
            .rounded(5)
            .bg(t.selected)
            .cursor_pointer()
            .text_size(scale(10.5))
            .font_semibold()
            .text_color(failColor)
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onConfirmTrash?.(confirmingTrash, cx))
            .child("Mover a papelera"),
        )
        .child(
          div()
            .id("sessions-trash-no")
            .px(7)
            .py(3)
            .rounded(5)
            .cursor_pointer()
            .text_size(scale(10.5))
            .text_color(t.muted)
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onCancelTrash?.(cx))
            .child("Cancelar"),
        ),
    );
}

function renderSessionItem({
  sess,
  idx,
  prefix,
  scope,
  liveSessionIds,
  copiedId,
  compact,
  doneColor,
  activeColor,
  failColor,
  t,
  sz,
  onResumeSession,
  onStartRename,
  onRequestTrash,
  onOpenSessionMenu,
}) {
  const scale = sz ?? resolveUiFontScaler(null);
  const trashCheck = canTrashSession(sess, liveSessionIds);
  const isLive = !trashCheck.allowed;
  const isCopied = copiedId === sess.id;
  const msgLabel = sess.messageCount === 1 ? "1 mensaje" : `${sess.messageCount} mensajes`;
  const rightMeta = compact
    ? [sess.messageCount > 0 ? `${sess.messageCount}m` : null, sess.timeLabel].filter(Boolean).join(" · ")
    : [sess.messageCount > 0 ? msgLabel : null, sess.timeLabel].filter(Boolean).join(" · ");

  const subtitle = sess.isNamed && sess.firstPrompt
    ? `| ${sess.firstPrompt}`
    : scope === "all" && sess.projectLabel
      ? sess.projectLabel
      : null;

  return h_flex()
    .id(`${prefix}-row-${idx}`)
    .w_full()
    .px(compact ? 7 : 10)
    .py(compact ? 5 : 7)
    .gap(8)
    .rounded(7)
    .items_center()
    .bg(sess.isActive ? t.chrome : t.background)
    .when(sess.isActive, (el) => el.border(1).border_color(t.border))
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .tooltip(
      isCopied
        ? "Copiado"
        : sess.isActive
          ? `${sess.displayTitle} (sesión actual)`
          : `${sess.displayTitle}\nClic para abrir en nueva pestaña · Clic derecho para más opciones`,
    )
    .on_mouse_down("left", stopMouseDown)
    .on_mouse_down("right", (e, cx) => {
      cx.stop_propagation();
      onOpenSessionMenu?.(sess, e, cx);
    })
    .on_click((_e, cx) => {
      if (!sess.isActive) onResumeSession?.(sess, "resume", cx);
    })
    .child(
      div()
        .size(compact ? 18 : 22)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(5)
        .bg(sess.isActive ? t.selected : t.chrome)
        .text_color(sess.isActive ? doneColor : sess.isNamed ? (t.accent ?? activeColor) : t.muted)
        .child(
          svg(
            sess.isActive
              ? "mods/thiscloud-gentle-panel/icons/check.svg"
              : "mods/thiscloud-gentle-panel/icons/files/file.svg",
          ).size(compact ? 11 : 12.5),
        ),
    )
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1.5)
        .child(
          h_flex()
            .w_full()
            .gap(6)
            .items_center()
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(scale(compact ? 11.3 : 12.2))
                .font_medium()
                .text_color(isCopied ? doneColor : t.foreground)
                .child(sess.displayTitle),
            )
            .when(sess.isActive, (el) =>
              el.child(
                div()
                  .px(5)
                  .py(0.5)
                  .rounded(4)
                  .bg(t.selected)
                  .text_size(scale(9.5, 7.5))
                  .font_semibold()
                  .text_color(doneColor)
                  .flex_none()
                  .child("actual"),
              ),
            )
            .when(scope === "all" && Boolean(sess.projectLabel) && sess.isNamed, (el) =>
              el.child(
                div()
                  .px(5)
                  .py(0.5)
                  .rounded(4)
                  .bg(t.chrome)
                  .text_size(scale(9.5, 7.5))
                  .text_color(t.muted)
                  .flex_none()
                  .child(sess.projectLabel),
              ),
            ),
        )
        .when(Boolean(subtitle), (el) =>
          el.child(
            div()
              .w_full()
              .truncate()
              .text_size(scale(compact ? 10.2 : 10.8))
              .text_color(t.dim)
              .child(subtitle),
          ),
        ),
    )
    .when(Boolean(rightMeta), (el) =>
      el.child(
        div()
          .text_size(scale(compact ? 9.8 : 10.8, 7.5))
          .text_color(t.muted)
          .flex_none()
          .child(rightMeta),
      ),
    )
    .child(
      h_flex()
        .gap(2)
        .items_center()
        .flex_none()
        .child(
          div()
            .id(`${prefix}-ren-${idx}`)
            .size(compact ? 19 : 22)
            .flex()
            .items_center()
            .justify_center()
            .rounded(4)
            .cursor_pointer()
            .tooltip("Renombrar sesión")
            .text_color(t.dim)
            .hover((s) => s.bg(t.selected).text_color(t.foreground))
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => {
              cx.stop_propagation();
              onStartRename?.(sess, cx);
            })
            .child(svg("mods/thiscloud-gentle-panel/icons/edit.svg").size(compact ? 14 : 15)),
        )
        .child(
          div()
            .id(`${prefix}-trash-${idx}`)
            .size(compact ? 19 : 22)
            .flex()
            .items_center()
            .justify_center()
            .rounded(4)
            .when(!isLive, (el) =>
              el
                .cursor_pointer()
                .tooltip("Mover a la papelera")
                .text_color(t.dim)
                .hover((s) => s.bg(t.selected).text_color(failColor))
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  onRequestTrash?.(sess, cx);
                }),
            )
            .when(isLive, (el) =>
              el
                .opacity(0.3)
                .tooltip(trashCheck.reason || "Sesión abierta en pestaña activa"),
            )
            .child(svg("mods/thiscloud-gentle-panel/icons/trash.svg").size(compact ? 14 : 15)),
        ),
    );
}

/**
 * Renders Card 8 (`Sessions`) inside the `Gentle Shell` right panel.
 */
export function renderSessionsCard({
  fonts = null,
  sessions,
  hasMore,
  activeSessionId,
  liveSessionIds,
  scope,
  loading,
  error,
  searchInput,
  searchQuery,
  renamingSession,
  renameInput,
  renameError,
  confirmingTrash,
  copiedId,
  collapsed,
  fullHeight = false,
  listScroll,
  t,
  onToggle,
  onNewSession,
  onOpenModal,
  onRefresh,
  onSetScope,
  onClearSearch,
  onResumeSession,
  onStartRename,
  onConfirmRename,
  onCancelRename,
  onRequestTrash,
  onConfirmTrash,
  onCancelTrash,
  onOpenSessionMenu,
}) {
  const sz = resolveUiFontScaler(fonts);
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";

  const rows = filterAndSortSessions(sessions, {
    query: searchQuery,
    activeSessionId,
  });
  const countBadge = formatSessionsCountBadge(rows.length, hasMore && !searchQuery.trim());

  const iconBtn = (id, iconPath, tip, onClick) =>
    div()
      .id(id)
      .size(21)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(5)
      .cursor_pointer()
      .tooltip(tip)
      .text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stopMouseDown)
      .on_click((e, cx) => {
        cx.stop_propagation();
        onClick?.(e, cx);
      })
      .child(svg(iconPath).size(15.5));

  const header = h_flex()
    .id("card-sessions-header")
    .w_full()
    .px(10)
    .py(6)
    .gap(4)
    .items_center()
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click(onToggle)
    .child(div().text_size(sz(11)).text_color(t.muted).flex_none().child(collapsed ? "▸" : "▾"))
    .child(div().text_size(sz(11.5)).font_semibold().text_color(t.foreground).flex_none().child("Sessions"))
    .child(div().flex_1().h(1).mx(4).bg(t.border))
    .child(
      div()
        .px(5)
        .py(0.5)
        .rounded(4)
        .bg(t.chrome)
        .text_size(sz(10.2))
        .font_medium()
        .text_color(t.muted)
        .flex_none()
        .child(countBadge),
    )
    .child(iconBtn("sessions-new-btn", "mods/thiscloud-gentle-panel/icons/plus.svg", "Nueva sesión", onNewSession))
    .child(iconBtn("sessions-popout-btn", "mods/thiscloud-gentle-panel/icons/expand.svg", "Abrir ventana flotante de Sesiones", onOpenModal))
    .child(
      div()
        .id("sessions-refresh")
        .size(Math.max(21, Math.round(sz(11) + 10)))
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(5)
        .cursor_pointer()
        .text_size(sz(11))
        .font_medium()
        .text_color(loading ? activeColor : t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Actualizar sesiones")
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          onRefresh?.(cx);
        })
        .child(loading ? "…" : "↻"),
    );

  const scopePill = (id, label) => {
    const active = scope === id;
    return div()
      .id(`sessions-scope-${id}`)
      .px(6)
      .py(2)
      .rounded(5)
      .cursor_pointer()
      .text_size(sz(10.2))
      .font_medium()
      .bg(active ? t.selected : t.chrome)
      .text_color(active ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", stopMouseDown)
      .on_click((_e, cx) => onSetScope?.(id, cx))
      .child(label);
  };

  const body = v_flex()
    .w_full()
    .when(fullHeight, (el) => el.flex_1().min_h(0))
    .px(8)
    .pb(8)
    .pt(2)
    .gap(5)
    .child(
      h_flex()
        .w_full()
        .gap(5)
        .items_center()
        .child(
          h_flex()
            .id("sessions-search-box")
            .flex_1()
            .min_w(0)
            .h(Math.max(27, Math.round(sz(11.2) + 16)))
            .px(7)
            .gap(5)
            .items_center()
            .rounded(6)
            .border(1)
            .border_color(searchQuery ? (t.accent ?? t.border) : t.border)
            .bg(t.chrome)
            .cursor_text()
            .on_mouse_down("left", stopMouseDown)
            .child(svg("mods/thiscloud-gentle-panel/icons/search.svg").size(15).flex_none().text_color(t.dim))
            .child(
              Input.new(searchInput)
                .flex_1()
                .min_w(0)
                .h_full()
                .text_size(sz(11.2))
                .when(Boolean(fonts?.uiFont), (inp) => inp.font_family(fonts.uiFont))
                .text_color(t.foreground),
            )
            .when(Boolean(searchQuery), (box) =>
              box.child(
                div()
                  .id("sessions-search-clear")
                  .size(16)
                  .flex_none()
                  .flex()
                  .items_center()
                  .justify_center()
                  .rounded(4)
                  .cursor_pointer()
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .on_mouse_down("left", stopMouseDown)
                  .on_click(onClearSearch)
                  .child(svg("mods/thiscloud-gentle-panel/icons/stop.svg").size(13.5)),
              ),
            ),
        )
        .child(scopePill("project", "Proyecto"))
        .child(scopePill("all", "Todas")),
    )
    .when(Boolean(renamingSession), (box) =>
      box.child(
        renderRenameBar({
          renamingSession,
          renameInput,
          renameError,
          doneColor,
          failColor,
          t,
          fonts,
          sz,
          onConfirmRename,
          onCancelRename,
        }),
      ),
    )
    .when(Boolean(confirmingTrash), (box) =>
      box.child(
        renderTrashConfirmBar({
          confirmingTrash,
          failColor,
          t,
          sz,
          onConfirmTrash,
          onCancelTrash,
        }),
      ),
    )
    .when(Boolean(error), (box) =>
      box.child(div().px(4).py(2).text_size(sz(10.8)).text_color(failColor).child(error)),
    )
    .child(
      v_flex()
        .id("sessions-list-scroll")
        .w_full()
        .when(fullHeight, (el) => el.flex_1())
        .when(!fullHeight, (el) => el.max_h(300))
        .min_h(0)
        .gap(2)
        .overflow_y_scrollbar()
        .mode("hover")
        .track_scroll(listScroll)
        .when(loading && rows.length === 0, (list) =>
          list.child(div().px(4).py(6).text_size(sz(11.2)).text_color(t.dim).child("Cargando sesiones…")),
        )
        .when(!loading && rows.length === 0, (list) =>
          list.child(
            div()
              .px(4)
              .py(6)
              .text_size(sz(11.2))
              .text_color(t.dim)
              .child(searchQuery ? "Sin sesiones que coincidan con la búsqueda." : "No hay sesiones guardadas en este proyecto."),
          ),
        )
        .when(rows.length > 0, (list) =>
          list.children(
            rows.map((sess, idx) =>
              renderSessionItem({
                sess,
                idx,
                prefix: "sess-card",
                scope,
                liveSessionIds,
                copiedId,
                compact: true,
                doneColor,
                activeColor,
                failColor,
                t,
                sz,
                onResumeSession,
                onStartRename,
                onRequestTrash,
                onOpenSessionMenu,
              }),
            ),
          ),
        ),
    );

  return v_flex()
    .id("card-sessions")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .w_full()
    .when(fullHeight, (el) => el.flex_1().min_h(0))
    .when(!fullHeight, (el) => el.rounded(10).border(1).border_color(t.border))
    .bg(t.background)
    .overflow_hidden()
    .child(header)
    .when(!collapsed || fullHeight, (el) => el.child(body));
}

/**
 * Renders the full floating, draggable, resizable `Sesiones` window (`kind: "window"`),
 * modeled after `Gentleman-Programming/gentle-shell-gpui`'s Sessions modal.
 */
export function renderSessionsModal({
  cwd,
  sessions,
  hasMore,
  activeSessionId,
  liveSessionIds,
  scope,
  loading,
  error,
  searchInput,
  searchQuery,
  renamingSession,
  renameInput,
  renameError,
  confirmingTrash,
  copiedId,
  width = SESSIONS_MODAL_SIZE_LIMITS.defaultWidth,
  height = SESSIONS_MODAL_SIZE_LIMITS.defaultHeight,
  isExpanded = false,
  isResizing = false,
  focusHandle,
  listScroll,
  t,
  fonts = null,
  onSetScope,
  onRefresh,
  onClearSearch,
  onLoadOlder,
  onNewSession,
  onResumeSession,
  onStartRename,
  onConfirmRename,
  onCancelRename,
  onRequestTrash,
  onConfirmTrash,
  onCancelTrash,
  onOpenSessionMenu,
  onToggleExpand,
  onResizeStart,
  onResizeMove,
  onResizeEnd,
  onClose,
}) {
  const sz = resolveUiFontScaler(fonts);
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";

  const rows = filterAndSortSessions(sessions, {
    query: searchQuery,
    activeSessionId,
  });
  const countBadge = formatSessionsCountBadge(rows.length, hasMore && !searchQuery.trim());

  const header = h_flex()
    .id("sessions-modal-header")
    .w_full()
    .px(16)
    .py(11)
    .gap(8)
    .items_center()
    .border_b(1)
    .border_color(t.border)
    .bg(t.chrome)
    .cursor_grab()
    .child(svg("mods/thiscloud-gentle-panel/icons/files/folder.svg").size(18).flex_none().text_color(t.accent ?? t.foreground))
    .child(div().text_size(sz(14)).font_semibold().text_color(t.foreground).flex_none().child("Sesiones"))
    .when(Boolean(cwd), (el) =>
      el.child(div().flex_1().min_w(0).truncate().text_size(sz(11.5)).text_color(t.dim).tooltip(cwd).child(cwd)),
    )
    .when(!cwd, (el) => el.child(div().flex_1()))
    .child(
      div()
        .px(7)
        .py(2)
        .rounded(5)
        .bg(t.background)
        .border(1)
        .border_color(t.border)
        .text_size(sz(11))
        .font_medium()
        .text_color(t.muted)
        .flex_none()
        .child(countBadge),
    )
    .child(
      div()
        .id("sessions-modal-expand")
        .size(24)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(5)
        .cursor_pointer()
        .tooltip(isExpanded ? "Restaurar tamaño" : "Agrandar ventana")
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", stopMouseDown)
        .on_click(onToggleExpand)
        .child(svg(isExpanded ? "mods/thiscloud-gentle-panel/icons/shrink.svg" : "mods/thiscloud-gentle-panel/icons/expand.svg").size(16.5)),
    )
    .child(
      div()
        .id("sessions-modal-close")
        .size(24)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(5)
        .cursor_pointer()
        .tooltip("Cerrar (Esc)")
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", stopMouseDown)
        .on_click(onClose)
        .child(svg("mods/thiscloud-gentle-panel/icons/stop.svg").size(16.5)),
    );

  const scopeBtn = (id, label, iconPath) => {
    const active = scope === id;
    return h_flex()
      .id(`sessions-modal-scope-${id}`)
      .px(10)
      .py(5)
      .gap(6)
      .rounded(6)
      .items_center()
      .cursor_pointer()
      .border(1)
      .border_color(active ? (t.accent ?? t.border) : t.border)
      .bg(active ? t.selected : t.chrome)
      .text_color(active ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", stopMouseDown)
      .on_click((_e, cx) => onSetScope?.(id, cx))
      .child(svg(iconPath).size(16).flex_none())
      .child(div().text_size(sz(11.5)).font_medium().child(label));
  };

  const toolbar = h_flex()
    .w_full()
    .px(16)
    .py(10)
    .gap(8)
    .items_center()
    .on_mouse_down("left", stopMouseDown)
    .child(
      h_flex()
        .id("sessions-modal-search")
        .flex_1()
        .min_w(0)
        .h(Math.max(32, Math.round(sz(12) + 20)))
        .px(10)
        .gap(7)
        .items_center()
        .rounded(7)
        .border(1)
        .border_color(searchQuery ? (t.accent ?? t.border) : t.border)
        .bg(t.chrome)
        .cursor_text()
        .child(svg("mods/thiscloud-gentle-panel/icons/search.svg").size(16).flex_none().text_color(t.dim))
        .child(
          Input.new(searchInput)
            .flex_1()
            .min_w(0)
            .h_full()
            .text_size(sz(12))
            .when(Boolean(fonts?.uiFont), (inp) => inp.font_family(fonts.uiFont))
            .text_color(t.foreground),
        )
        .when(Boolean(searchQuery), (box) =>
          box.child(
            div()
              .id("sessions-modal-search-clear")
              .size(18)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(4)
              .cursor_pointer()
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_mouse_down("left", stopMouseDown)
              .on_click(onClearSearch)
              .child(svg("mods/thiscloud-gentle-panel/icons/stop.svg").size(14.5)),
          ),
        ),
    )
    .child(scopeBtn("project", "Este proyecto", "mods/thiscloud-gentle-panel/icons/files/folder.svg"))
    .child(scopeBtn("all", "Todos", "mods/thiscloud-gentle-panel/icons/files/web.svg"))
    .child(
      div()
        .id("sessions-modal-refresh")
        .size(Math.max(30, Math.round(sz(13) + 17)))
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(6)
        .border(1)
        .border_color(t.border)
        .bg(t.chrome)
        .cursor_pointer()
        .text_size(sz(13))
        .text_color(loading ? activeColor : t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Actualizar sesiones")
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => onRefresh?.(cx))
        .child(loading ? "…" : "↻"),
    );

  const footer = h_flex()
    .id("sessions-modal-footer")
    .w_full()
    .px(16)
    .py(10)
    .gap(12)
    .items_center()
    .border_t(1)
    .border_color(t.border)
    .bg(t.chrome)
    .on_mouse_down("left", stopMouseDown)
    .child(
      h_flex()
        .gap(10)
        .items_center()
        .flex_1()
        .child(div().text_size(sz(10.8)).text_color(t.dim).child("↵ abrir la primera coincidencia"))
        .child(div().text_size(sz(10.8)).text_color(t.dim).child("esc cerrar")),
    )
    .child(
      h_flex()
        .id("sessions-modal-new")
        .px(12)
        .py(6)
        .gap(6)
        .rounded(7)
        .items_center()
        .cursor_pointer()
        .bg(t.selected)
        .border(1)
        .border_color(t.accent ?? t.border)
        .text_color(t.foreground)
        .hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => onNewSession?.(cx))
        .child(svg("mods/thiscloud-gentle-panel/icons/plus.svg").size(16).flex_none())
        .child(div().text_size(sz(11.8)).font_semibold().child("Nueva sesión")),
    );

  return v_flex()
    .id("sessions-modal-window")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .relative()
    .track_focus(focusHandle)
    .w(width)
    .h(height)
    .min_h(0)
    .bg(t.background)
    .rounded(10)
    .border(1)
    .border_color(isResizing ? (t.accent ?? t.border) : t.border)
    .shadow_2xl()
    .overflow_hidden()
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        onClose();
      }
    })
    .on_window_mouse_move((e, cx) => onResizeMove?.(e, cx))
    .on_window_mouse_up("left", (_e, cx) => onResizeEnd?.(cx))
    .child(header)
    .child(toolbar)
    .child(
      v_flex()
        .id("sessions-modal-body")
        .flex_1()
        .min_h(0)
        .w_full()
        .px(16)
        .pb(10)
        .gap(6)
        .on_mouse_down("left", stopMouseDown)
        .child(
          div()
            .px(4)
            .text_size(sz(10.2))
            .font_semibold()
            .text_color(t.dim)
            .child(scope === "project" ? "ESTE PROYECTO" : "TODOS LOS PROYECTOS"),
        )
        .when(Boolean(renamingSession), (box) =>
          box.child(
            renderRenameBar({
              renamingSession,
              renameInput,
              renameError,
              doneColor,
              failColor,
              t,
              fonts,
              sz,
              onConfirmRename,
              onCancelRename,
            }),
          ),
        )
        .when(Boolean(confirmingTrash), (box) =>
          box.child(
            renderTrashConfirmBar({
              confirmingTrash,
              failColor,
              t,
              sz,
              onConfirmTrash,
              onCancelTrash,
            }),
          ),
        )
        .when(Boolean(error), (box) =>
          box.child(div().px(4).py(2).text_size(sz(11)).text_color(failColor).child(error)),
        )
        .child(
          v_flex()
            .id("sessions-modal-scroll")
            .flex_1()
            .min_h(0)
            .w_full()
            .gap(3)
            .overflow_y_scrollbar()
            .mode("hover")
            .track_scroll(listScroll)
            .when(loading && rows.length === 0, (list) =>
              list.child(div().p(12).text_size(sz(12)).text_color(t.dim).child("Cargando sesiones…")),
            )
            .when(!loading && rows.length === 0, (list) =>
              list.child(
                div()
                  .p(12)
                  .text_size(sz(12))
                  .text_color(t.dim)
                  .child(searchQuery ? "Sin sesiones que coincidan con la búsqueda." : "No hay sesiones guardadas."),
              ),
            )
            .when(rows.length > 0, (list) =>
              list
                .children(
                  rows.map((sess, idx) =>
                    renderSessionItem({
                      sess,
                      idx,
                      prefix: "sess-modal",
                      scope,
                      liveSessionIds,
                      copiedId,
                      compact: false,
                      doneColor,
                      activeColor,
                      failColor,
                      t,
                      sz,
                      onResumeSession,
                      onStartRename,
                      onRequestTrash,
                      onOpenSessionMenu,
                    }),
                  ),
                )
                .when(Boolean(hasMore) && !searchQuery.trim(), (box) =>
                  box.child(
                    div()
                      .id("sessions-modal-load-more")
                      .w_full()
                      .mt(4)
                      .py(7)
                      .rounded(6)
                      .bg(t.chrome)
                      .cursor_pointer()
                      .flex()
                      .items_center()
                      .justify_center()
                      .text_size(sz(11.2))
                      .font_medium()
                      .text_color(t.accent ?? t.muted)
                      .hover((s) => s.bg(t.hover))
                      .on_mouse_down("left", stopMouseDown)
                      .on_click((_e, cx) => onLoadOlder?.(cx))
                      .child(loading ? "Cargando…" : "Cargar sesiones más antiguas"),
                  ),
                ),
            ),
        ),
    )
    .child(footer)
    .child(
      div()
        .id("sessions-modal-resize-e")
        .absolute()
        .top_12()
        .bottom_4()
        .right_0()
        .w(6)
        .cursor_ew_resize()
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          onResizeStart?.("e", e, cx);
        }),
    )
    .child(
      div()
        .id("sessions-modal-resize-s")
        .absolute()
        .left_0()
        .right_4()
        .bottom_0()
        .h(6)
        .cursor_ns_resize()
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          onResizeStart?.("s", e, cx);
        }),
    )
    .child(
      div()
        .id("sessions-modal-resize-se")
        .absolute()
        .right_0()
        .bottom_0()
        .size(18)
        .flex()
        .items_center()
        .justify_center()
        .cursor_nwse_resize()
        .tooltip("Arrastrá para cambiar el tamaño")
        .text_color(t.dim)
        .hover((s) => s.text_color(t.foreground))
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          onResizeStart?.("se", e, cx);
        })
        .child(svg("mods/thiscloud-gentle-panel/icons/resize-corner.svg").size(15)),
    );
}
