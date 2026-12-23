import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { buildFilesTreeRows, propagateGitMarks } from "./files-model.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

/**
 * Renders Card 7 (`Files`) natively in GPUI inside the `Gentle Shell` panel:
 * - Replicates `gentle-shell-gpui` Files features: `.gitignore`-aware tree, live search,
 *   inline New File / New Folder / Rename, `⋯` actions menu (Show Ignored, Collapse All,
 *   Refresh, Open Folder, Open in Installed Editor), Git dirty markers, right-click context menu.
 * - Adds color-coded tech/tool/folder iconography mapped by extension, filename, and folder.
 */
export function renderFilesCard({
  fonts = null,
  rootLabel,
  hasRoot,
  loading,
  error,
  entriesByDir,
  expandedDirs,
  ignoredPaths,
  showIgnored,
  changeFiles,
  searchInput,
  searchQuery,
  allIndexedFiles,
  inlineOp,
  inlineInput,
  inlineError,
  clipboard,
  copiedPath,
  collapsed,
  fullHeight = false,
  treeScroll,
  t,
  onToggle,
  onStartNewFile,
  onStartNewFolder,
  onOpenDotsMenu,
  onClearSearch,
  onConfirmInline,
  onCancelInline,
  onToggleDir,
  onOpenFile,
  onOpenRowMenu,
}) {
  const sz = resolveUiFontScaler(fonts);
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";
  const stop = (_e, cx) => cx.stop_propagation();

  const { fileMarks, dirMarks } = propagateGitMarks(changeFiles);
  const rows = hasRoot
    ? buildFilesTreeRows({
        entriesByDir,
        expandedDirs,
        ignoredPaths,
        showIgnored,
        fileMarks,
        dirMarks,
        searchQuery,
        allIndexedFiles,
      })
    : [];

  const iconBtn = (id, iconPath, tip, onClick) =>
    div()
      .id(id)
      .size(22)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(5)
      .cursor_pointer()
      .tooltip(tip)
      .text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop)
      .on_click((e, cx) => {
        cx.stop_propagation();
        onClick?.(e, cx);
      })
      .child(svg(iconPath).size(17));

  const header = h_flex()
    .id("card-files-header")
    .w_full()
    .px(10)
    .py(6)
    .gap(4)
    .items_center()
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click(onToggle)
    .child(div().text_size(sz(11)).text_color(t.muted).flex_none().child(collapsed ? "▸" : "▾"))
    .child(div().text_size(sz(11.5)).font_semibold().text_color(t.foreground).flex_none().child("Files"))
    .when(Boolean(rootLabel), (el) =>
      el.child(div().text_size(sz(10.5)).text_color(t.dim).truncate().min_w(0).flex_1().child(rootLabel)),
    )
    .when(!rootLabel, (el) => el.child(div().flex_1().h(1).mx(4).bg(t.border)))
    .when(hasRoot, (el) =>
      el
        .child(iconBtn("files-new-file", "mods/thiscloud-gentle-panel/icons/new-file.svg", "Archivo nuevo", onStartNewFile))
        .child(iconBtn("files-new-folder", "mods/thiscloud-gentle-panel/icons/new-folder.svg", "Carpeta nueva", onStartNewFolder))
        .child(iconBtn("files-dots-menu", "mods/thiscloud-gentle-panel/icons/dots.svg", "Opciones de Files", onOpenDotsMenu)),
    );

  const dirtyDotColor = (row) => {
    if (!row.dirty) return null;
    if (row.gitStatus === "deleted" || row.gitStatus === "conflict") return failColor;
    if (row.gitStatus === "added" || row.gitStatus === "untracked") return doneColor;
    return activeColor;
  };

  const renderRow = (row, idx) => {
    const indentPx = row.isSearchResult ? 6 : 6 + row.depth * 14;
    const dotColor = dirtyDotColor(row);
    const isCut = clipboard?.mode === "cut" && clipboard?.path === row.path;
    const isCopied = copiedPath === row.path;

    return h_flex()
      .id(`files-row-${idx}`)
      .w_full()
      .pl(indentPx)
      .pr(6)
      .py(3.5)
      .gap(5)
      .rounded(5)
      .items_center()
      .cursor_pointer()
      .when(row.ignored || isCut, (el) => el.opacity(0.5))
      .hover((s) => s.bg(t.hover))
      .tooltip(isCopied ? "Ruta copiada" : `${row.path} · ${row.iconLabel}`)
      .on_mouse_down("left", stop)
      .on_mouse_down("right", (e, cx) => {
        cx.stop_propagation();
        onOpenRowMenu?.(row, e, cx);
      })
      .on_click((_e, cx) => {
        if (row.dir) onToggleDir?.(row.path, cx);
        else onOpenFile?.(row.path, cx);
      })
      .when(!row.isSearchResult, (el) =>
        el.child(
          div()
            .min_w(10)
            .flex_none()
            .text_size(sz(9.5, 7.5))
            .text_color(t.dim)
            .child(row.dir ? (row.open ? "▾" : "▸") : ""),
        ),
      )
      .child(svg(row.icon).size(17.5).flex_none().text_color(row.iconColor))
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(5)
          .items_center()
          .child(
            div()
              .truncate()
              .text_size(sz(11.3))
              .font_medium()
              .text_color(isCopied ? doneColor : row.hidden ? t.muted : t.foreground)
              .child(row.name),
          )
          .when(row.isSearchResult && Boolean(row.dirLabel), (inner) =>
            inner.child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(sz(10))
                .text_color(t.dim)
                .child(row.dirLabel),
            ),
          ),
      )
      .when(!row.dir && Boolean(row.iconBadge) && !row.isSearchResult, (el) =>
        el.child(
          div()
            .px(4)
            .py(0.5)
            .rounded(3)
            .bg(t.chrome)
            .text_size(sz(8.8, 7.5))
            .font_semibold()
            .text_color(row.iconColor)
            .flex_none()
            .child(row.iconBadge),
        ),
      )
      .when(Boolean(dotColor), (el) =>
        el.child(div().size(5).rounded_full().bg(dotColor).flex_none()),
      );
  };

  const inlineLabel = inlineOp?.kind === "new-folder"
    ? `Nueva carpeta${inlineOp.dir ? ` en ${inlineOp.dir}/` : ""}`
    : inlineOp?.kind === "rename"
      ? `Renombrar ${inlineOp.from}`
      : `Nuevo archivo${inlineOp?.dir ? ` en ${inlineOp.dir}/` : ""}`;

  const body = v_flex()
    .w_full()
    .when(fullHeight, (el) => el.flex_1().min_h(0))
    .px(8)
    .pb(8)
    .pt(2)
    .gap(5)
    .when(!hasRoot, (el) =>
      el.child(div().px(4).py(4).text_size(sz(11.5)).text_color(t.dim).child("Sin carpeta activa en este panel")),
    )
    .when(hasRoot, (el) =>
      el
        .child(
          h_flex()
            .id("files-search-box")
            .w_full()
            .h(Math.max(27, Math.round(sz(11.2) + 16)))
            .px(7)
            .gap(5)
            .items_center()
            .rounded(6)
            .border(1)
            .border_color(searchQuery ? (t.accent ?? t.border) : t.border)
            .bg(t.chrome)
            .cursor_text()
            .on_mouse_down("left", stop)
            .child(svg("mods/thiscloud-gentle-panel/icons/search.svg").size(16).flex_none().text_color(t.dim))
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
                  .id("files-search-clear")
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
                  .child(svg("mods/thiscloud-gentle-panel/icons/stop.svg").size(14.5)),
              ),
            ),
        )
        .when(Boolean(inlineOp), (box) =>
          box.child(
            v_flex()
              .id("files-inline-op")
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
                  onConfirmInline?.(cx);
                } else if (e.key === "escape") {
                  cx.stop_propagation();
                  onCancelInline?.(cx);
                }
              })
              .child(div().text_size(sz(10)).font_semibold().text_color(t.muted).child(inlineLabel))
              .child(
                h_flex()
                  .w_full()
                  .gap(4)
                  .items_center()
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .h(Math.max(25, Math.round(sz(11.2) + 14)))
                      .px(6)
                      .flex()
                      .items_center()
                      .rounded(5)
                      .border(1)
                      .border_color(t.border)
                      .bg(t.background)
                      .on_mouse_down("left", stop)
                      .child(
                        Input.new(inlineInput)
                          .flex_1()
                          .min_w(0)
                          .h_full()
                          .text_size(sz(11.2))
                          .when(Boolean(fonts?.uiFont), (inp) => inp.font_family(fonts.uiFont))
                          .text_color(t.foreground),
                      ),
                  )
                  .child(
                    div()
                      .id("files-inline-ok")
                      .px(7)
                      .py(3)
                      .rounded(5)
                      .bg(t.selected)
                      .cursor_pointer()
                      .text_size(sz(10.5))
                      .font_semibold()
                      .text_color(doneColor)
                      .on_mouse_down("left", stop)
                      .on_click((_e, cx) => onConfirmInline?.(cx))
                      .child("OK"),
                  )
                  .child(
                    div()
                      .id("files-inline-cancel")
                      .px(5)
                      .py(3)
                      .rounded(5)
                      .cursor_pointer()
                      .text_size(sz(10.5))
                      .text_color(t.muted)
                      .hover((s) => s.bg(t.hover))
                      .on_mouse_down("left", stop)
                      .on_click((_e, cx) => onCancelInline?.(cx))
                      .child("✕"),
                  ),
              )
              .when(Boolean(inlineError), (errBox) =>
                errBox.child(div().text_size(sz(10.2)).text_color(failColor).child(inlineError)),
              ),
          ),
        )
        .when(Boolean(error), (box) =>
          box.child(div().px(4).py(3).text_size(sz(10.8)).text_color(failColor).child(error)),
        )
        .child(
          v_flex()
            .id("files-tree-scroll")
            .w_full()
            .when(fullHeight, (el) => el.flex_1())
            .when(!fullHeight, (el) => el.max_h(340))
            .min_h(0)
            .gap(0.5)
            .overflow_y_scrollbar()
            .mode("hover")
            .track_scroll(treeScroll)
            .when(loading && rows.length === 0, (list) =>
              list.child(div().px(4).py(6).text_size(sz(11.2)).text_color(t.dim).child("Cargando archivos…")),
            )
            .when(!loading && rows.length === 0, (list) =>
              list.child(
                div()
                  .px(4)
                  .py(6)
                  .text_size(sz(11.2))
                  .text_color(t.dim)
                  .child(searchQuery ? "Sin coincidencias para esa búsqueda." : "Carpeta vacía."),
              ),
            )
            .when(rows.length > 0, (list) => list.children(rows.map(renderRow))),
        ),
    );

  return v_flex()
    .id("card-files")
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
 * Renders popup menus for Card 7 (`⋯` workspace options menu and right-click file/folder context menu).
 */
export function renderFilesPopupMenu({ items, focusHandle, scroll = null, rowHeight = null, t, fonts = null, onPick, onClose }) {
  const sz = resolveUiFontScaler(fonts);
  const failColor = t.blocked ?? "#f87171";
  const doneColor = resolveDoneColor(t);
  const resolvedRowH = Number.isFinite(Number(rowHeight)) && Number(rowHeight) > 0
    ? Number(rowHeight)
    : Math.max(28, Math.ceil(sz(11.8) * 1.45) + 10);

  return v_flex()
    .id("files-popup-menu")
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .track_focus(focusHandle)
    .size_full()
    .min_h(0)
    .p(5)
    .gap(1)
    .rounded(8)
    .border(1)
    .border_color(t.border)
    .bg(t.popover ?? t.chrome)
    .shadow_2xl()
    .overflow_y_scrollbar()
    .mode("hover")
    .when(Boolean(scroll), (el) => el.track_scroll(scroll))
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        onClose?.();
      }
    })
    .children(
      items.map((item, idx) => {
        if (item.separator) {
          return div().id(`files-menu-sep-${idx}`).w_full().h(1).my(4).flex_none().bg(t.border);
        }
        return h_flex()
          .id(`files-menu-item-${idx}`)
          .w_full()
          .h(resolvedRowH)
          .flex_none()
          .px(8)
          .gap(8)
          .rounded(5)
          .items_center()
          .when(!item.disabled, (el) =>
            el.cursor_pointer().hover((s) => s.bg(t.hover)),
          )
          .when(item.disabled, (el) => el.opacity(0.45))
          .on_click((_e, cx) => {
            if (item.disabled) return;
            cx.stop_propagation();
            onPick?.(item, cx);
          })
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(sz(11.8))
              .text_color(item.danger ? failColor : t.foreground)
              .child(item.label),
          )
          .when(Boolean(item.checked), (el) =>
            el.child(div().text_size(sz(11)).font_semibold().text_color(doneColor).flex_none().child("✓")),
          )
          .when(Boolean(item.hint), (el) =>
            el.child(div().text_size(sz(10)).text_color(t.dim).flex_none().child(item.hint)),
          );
      }),
    );
}
