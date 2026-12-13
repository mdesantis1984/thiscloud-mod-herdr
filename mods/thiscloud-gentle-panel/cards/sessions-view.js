import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { resolveDoneColor } from "./todos-model.js";
import { filterAndSortSessions } from "./sessions-model.js";

/**
 * Renders Card 8 (`Sessions`) natively in GPUI inside the `Gentle Shell` panel:
 * visual session browser with live search, `Proyecto` / `Todas` scope switch,
 * click-to-resume in a new Herdr tab, inline rename (`session_info`), and right-click context menu.
 */
export function renderSessionsCard({
  sessions,
  activeSessionId,
  scope,
  loading,
  error,
  searchInput,
  searchQuery,
  renamingSession,
  renameInput,
  renameError,
  copiedId,
  collapsed,
  listScroll,
  t,
  onToggle,
  onRefresh,
  onSetScope,
  onClearSearch,
  onResumeSession,
  onStartRename,
  onConfirmRename,
  onCancelRename,
  onOpenSessionMenu,
}) {
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";
  const stop = (_e, cx) => cx.stop_propagation();

  const rows = filterAndSortSessions(sessions, {
    query: searchQuery,
    activeSessionId,
  });

  const header = h_flex()
    .id("card-sessions-header")
    .w_full()
    .px(10)
    .py(6)
    .gap(5)
    .items_center()
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click(onToggle)
    .child(div().text_size(11).text_color(t.muted).flex_none().child(collapsed ? "▸" : "▾"))
    .child(div().text_size(11.5).font_semibold().text_color(t.foreground).flex_none().child("Sessions"))
    .child(div().flex_1().h(1).mx(4).bg(t.border))
    .child(div().text_size(11).font_medium().text_color(t.muted).flex_none().child(String(rows.length)))
    .child(
      div()
        .id("sessions-refresh")
        .px(5)
        .py(1)
        .rounded(4)
        .cursor_pointer()
        .text_size(11)
        .font_medium()
        .text_color(loading ? activeColor : t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Actualizar sesiones")
        .on_mouse_down("left", stop)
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
      .text_size(10.2)
      .font_medium()
      .bg(active ? t.selected : t.chrome)
      .text_color(active ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => onSetScope?.(id, cx))
      .child(label);
  };

  const renderSessionRow = (sess, idx) => {
    const dotColor = sess.isActive ? doneColor : sess.isNamed ? (t.accent ?? activeColor) : t.dim;
    const isCopied = copiedId === sess.id;
    const subtitleParts = [];
    if (scope === "all" && sess.projectLabel) subtitleParts.push(sess.projectLabel);
    if (sess.isNamed && sess.firstPrompt) subtitleParts.push(sess.firstPrompt);
    else if (sess.messageCount > 0) subtitleParts.push(`${sess.messageCount} msgs`);
    const subtitle = subtitleParts.join(" · ");

    return v_flex()
      .id(`session-row-${idx}`)
      .w_full()
      .px(7)
      .py(5)
      .gap(2)
      .rounded(6)
      .bg(sess.isActive ? t.chrome : t.background)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(
        isCopied
          ? "Copiado"
          : sess.isActive
            ? `${sess.displayTitle} (sesión activa)`
            : `${sess.displayTitle}\nClic para reanudar en nueva pestaña · Clic derecho para opciones`,
      )
      .on_mouse_down("left", stop)
      .on_mouse_down("right", (e, cx) => {
        cx.stop_propagation();
        onOpenSessionMenu?.(sess, e, cx);
      })
      .on_click((_e, cx) => {
        if (!sess.isActive) onResumeSession?.(sess, "resume", cx);
      })
      .child(
        h_flex()
          .w_full()
          .gap(6)
          .items_center()
          .child(div().size(6).rounded_full().bg(dotColor).flex_none())
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(11.3)
              .font_medium()
              .text_color(isCopied ? doneColor : t.foreground)
              .child(sess.displayTitle),
          )
          .when(sess.isActive, (el) =>
            el.child(
              div()
                .px(4.5)
                .py(0.5)
                .rounded(4)
                .bg(t.selected)
                .text_size(9)
                .font_semibold()
                .text_color(doneColor)
                .flex_none()
                .child("ACTIVA"),
            ),
          )
          .child(
            div()
              .id(`session-rename-btn-${idx}`)
              .size(18)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(4)
              .cursor_pointer()
              .tooltip("Renombrar sesión")
              .text_color(t.dim)
              .hover((s) => s.bg(t.selected).text_color(t.foreground))
              .on_mouse_down("left", stop)
              .on_click((_e, cx) => {
                cx.stop_propagation();
                onStartRename?.(sess, cx);
              })
              .child(svg("mods/thiscloud-gentle-panel/icons/edit.svg").size(10.5)),
          ),
      )
      .child(
        h_flex()
          .w_full()
          .pl(12)
          .gap(6)
          .items_center()
          .when(Boolean(subtitle), (el) =>
            el.child(div().flex_1().min_w(0).truncate().text_size(10.2).text_color(t.dim).child(subtitle)),
          )
          .when(!subtitle, (el) => el.child(div().flex_1()))
          .when(sess.isNamed && sess.messageCount > 0, (el) =>
            el.child(div().text_size(9.8).text_color(t.dim).flex_none().child(`${sess.messageCount}m`)),
          )
          .when(Boolean(sess.timeLabel), (el) =>
            el.child(div().text_size(9.8).text_color(t.muted).flex_none().child(sess.timeLabel)),
          ),
      );
  };

  const body = v_flex()
    .w_full()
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
            .h(27)
            .px(7)
            .gap(5)
            .items_center()
            .rounded(6)
            .border(1)
            .border_color(searchQuery ? (t.accent ?? t.border) : t.border)
            .bg(t.chrome)
            .cursor_text()
            .on_mouse_down("left", stop)
            .child(svg("mods/thiscloud-gentle-panel/icons/search.svg").size(12).flex_none().text_color(t.dim))
            .child(Input.new(searchInput).flex_1().min_w(0).h_full().text_size(11.2).text_color(t.foreground))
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
                  .on_mouse_down("left", stop)
                  .on_click(onClearSearch)
                  .child(svg("mods/thiscloud-gentle-panel/icons/stop.svg").size(10)),
              ),
            ),
        )
        .child(scopePill("project", "Proyecto"))
        .child(scopePill("all", "Todas")),
    )
    .when(Boolean(renamingSession), (box) =>
      box.child(
        v_flex()
          .id("sessions-rename-box")
          .w_full()
          .p(6)
          .gap(4)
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
          .child(div().text_size(10).font_semibold().text_color(t.muted).child(`Renombrar sesión (${renamingSession.shortId})`))
          .child(
            h_flex()
              .w_full()
              .gap(4)
              .items_center()
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .h(25)
                  .px(6)
                  .flex()
                  .items_center()
                  .rounded(5)
                  .border(1)
                  .border_color(t.border)
                  .bg(t.background)
                  .on_mouse_down("left", stop)
                  .child(Input.new(renameInput).flex_1().min_w(0).h_full().text_size(11.2).text_color(t.foreground)),
              )
              .child(
                div()
                  .id("sessions-rename-ok")
                  .px(7)
                  .py(3)
                  .rounded(5)
                  .bg(t.selected)
                  .cursor_pointer()
                  .text_size(10.5)
                  .font_semibold()
                  .text_color(doneColor)
                  .on_mouse_down("left", stop)
                  .on_click((_e, cx) => onConfirmRename?.(cx))
                  .child("OK"),
              )
              .child(
                div()
                  .id("sessions-rename-cancel")
                  .px(5)
                  .py(3)
                  .rounded(5)
                  .cursor_pointer()
                  .text_size(10.5)
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover))
                  .on_mouse_down("left", stop)
                  .on_click((_e, cx) => onCancelRename?.(cx))
                  .child("✕"),
              ),
          )
          .when(Boolean(renameError), (errBox) =>
            errBox.child(div().text_size(10.2).text_color(failColor).child(renameError)),
          ),
      ),
    )
    .when(Boolean(error), (box) =>
      box.child(div().px(4).py(2).text_size(10.8).text_color(failColor).child(error)),
    )
    .child(
      v_flex()
        .id("sessions-list-scroll")
        .w_full()
        .max_h(300)
        .min_h(0)
        .gap(2)
        .overflow_y_scrollbar()
        .mode("hover")
        .track_scroll(listScroll)
        .when(loading && rows.length === 0, (list) =>
          list.child(div().px(4).py(6).text_size(11.2).text_color(t.dim).child("Cargando sesiones…")),
        )
        .when(!loading && rows.length === 0, (list) =>
          list.child(
            div()
              .px(4)
              .py(6)
              .text_size(11.2)
              .text_color(t.dim)
              .child(searchQuery ? "Sin sesiones que coincidan con la búsqueda." : "No hay sesiones guardadas en este proyecto."),
          ),
        )
        .when(rows.length > 0, (list) => list.children(rows.map(renderSessionRow))),
    );

  return v_flex()
    .id("card-sessions")
    .w_full()
    .rounded(10)
    .border(1)
    .border_color(t.border)
    .bg(t.background)
    .overflow_hidden()
    .child(header)
    .when(!collapsed, (el) => el.child(body));
}
