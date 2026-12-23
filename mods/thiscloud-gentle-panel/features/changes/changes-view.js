import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { buildChangesCardModel } from "./changes-model.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

/**
 * Renders Card 3 (`Changes`) natively in GPUI, fed by Gentle Shell `desktop-feed/v1`:
 * clean/dirty summary (`+added -deleted` + branch pill), tracked-first file list where clicking
 * a row opens the floating Diff Inspector (with inline copy-path icon), active worktrees,
 * and quick jump to Herdr's native Changes diff tab.
 */
export function renderChangesCard(
  snapshot,
  t,
  { fonts = null, collapsed, showAll, copiedPath, onToggle, onToggleShowAll, onOpenChangesTab, onInspectFile, onCopyFilePath },
) {
  const sz = resolveUiFontScaler(fonts);
  const model = buildChangesCardModel(snapshot, { showAll });
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";
  const stop = (_e, cx) => cx.stop_propagation();

  const toneColor = (tone) => {
    if (tone === "done") return doneColor;
    if (tone === "working") return activeColor;
    if (tone === "blocked") return failColor;
    if (tone === "accent") return t.accent ?? t.foreground;
    return t.muted;
  };

  const header = h_flex()
    .id("card-changes-header")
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
    .child(div().flex_1().h(1).mx(4).bg(t.border))
    .child(
      div()
        .text_size(sz(11))
        .font_medium()
        .text_color(model.isClean ? doneColor : model.isScanning ? t.dim : activeColor)
        .flex_none()
        .child(model.statusLabel),
    );

  const renderFileRow = (file, idx) => {
    const isCopied = copiedPath === file.path;
    const badgeColor = toneColor(file.tone);
    return h_flex()
      .id(`change-file-${idx}`)
      .w_full()
      .px(6)
      .py(3.5)
      .gap(6)
      .rounded(6)
      .items_center()
      .cursor_pointer()
      .tooltip(`${file.path} (clic para ver diff)`)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => onInspectFile?.(file, cx))
      .child(
        div()
          .min_w(14)
          .flex_none()
          .text_size(sz(11))
          .font_semibold()
          .text_color(badgeColor)
          .child(file.badge),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(sz(11.5))
          .text_color(t.foreground)
          .child(file.path),
      )
      .when(Boolean(file.addedText), (el) =>
        el.child(div().text_size(sz(10.5)).font_medium().text_color(doneColor).flex_none().child(file.addedText)),
      )
      .when(Boolean(file.deletedText), (el) =>
        el.child(div().text_size(sz(10.5)).font_medium().text_color(failColor).flex_none().child(file.deletedText)),
      )
      .when(file.isBinaryOrUncounted, (el) =>
        el.child(div().text_size(sz(10.5)).text_color(t.dim).flex_none().child("bin")),
      )
      .child(
        div()
          .id(`change-copy-${idx}`)
          .size(18)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(4)
          .cursor_pointer()
          .tooltip(isCopied ? "Ruta copiada" : "Copiar ruta")
          .text_color(isCopied ? doneColor : t.dim)
          .hover((s) => s.bg(t.selected).text_color(isCopied ? doneColor : t.foreground))
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            onCopyFilePath?.(file.path, cx);
          })
          .child(svg(isCopied ? "mods/thiscloud-gentle-panel/icons/check.svg" : "mods/thiscloud-gentle-panel/icons/copy-link.svg").size(15.5)),
      );
  };

  const renderWorktreeRow = (wt, idx) =>
    h_flex()
      .id(`change-wt-${idx}`)
      .w_full()
      .px(6)
      .py(3)
      .gap(6)
      .rounded(5)
      .items_center()
      .tooltip(wt.root)
      .child(div().text_size(sz(10.5)).text_color(t.accent).flex_none().child("⎇"))
      .child(div().flex_1().min_w(0).truncate().text_size(sz(11)).text_color(t.muted).child(wt.label))
      .child(div().text_size(sz(10.5)).text_color(t.dim).flex_none().child(wt.filesLabel));

  const body = v_flex()
    .w_full()
    .px(8)
    .pb(8)
    .pt(2)
    .gap(5)
    .when(model.emptyText && model.worktrees.length === 0, (el) =>
      el.child(
        h_flex()
          .w_full()
          .px(4)
          .py(4)
          .gap(6)
          .items_center()
          .when(model.isClean && Boolean(snapshot), (row) =>
            row.child(div().text_size(sz(11.5)).text_color(doneColor).flex_none().child("✓")),
          )
          .child(div().flex_1().min_w(0).truncate().text_size(sz(11.5)).text_color(t.dim).child(model.emptyText))
          .when(Boolean(model.branch), (row) =>
            row.child(
              div()
                .px(5)
                .py(1)
                .rounded(4)
                .bg(t.chrome)
                .text_size(sz(10.5))
                .text_color(t.muted)
                .flex_none()
                .child(model.branch),
            ),
          ),
      ),
    )
    .when(!model.isClean && !model.isScanning && Boolean(snapshot), (el) =>
      el
        .child(
          h_flex()
            .w_full()
            .px(4)
            .py(2)
            .gap(6)
            .items_center()
            .child(
              h_flex()
                .gap(5)
                .items_center()
                .flex_none()
                .child(
                  div()
                    .text_size(sz(12))
                    .font_semibold()
                    .text_color(model.hasAdditions ? doneColor : t.muted)
                    .child(model.addedText),
                )
                .child(
                  div()
                    .text_size(sz(12))
                    .font_semibold()
                    .text_color(model.hasDeletions ? failColor : t.muted)
                    .child(model.deletedText),
                ),
            )
            .when(Boolean(model.branch), (row) =>
              row.child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .px(5)
                  .py(1)
                  .rounded(4)
                  .bg(t.chrome)
                  .text_size(sz(10))
                  .text_color(t.muted)
                  .tooltip(model.branch)
                  .child(`⎇ ${model.branch}`),
              ),
            )
            .when(!model.branch, (row) => row.child(div().flex_1()))
            .when(Boolean(onOpenChangesTab), (row) =>
              row.child(
                div()
                  .id("changes-open-diffs")
                  .px(6)
                  .py(2)
                  .rounded(5)
                  .cursor_pointer()
                  .text_size(sz(10.8))
                  .font_medium()
                  .text_color(t.muted)
                  .flex_none()
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .tooltip("Abrir panel de diffs de Herdr")
                  .on_mouse_down("left", stop)
                  .on_click(onOpenChangesTab)
                  .child("Ver diffs ↗"),
              ),
            ),
        )
        .when(model.visibleFiles.length > 0, (box) =>
          box.child(v_flex().w_full().gap(1).children(model.visibleFiles.map(renderFileRow))),
        )
        .when(model.hiddenCount > 0 || (showAll && model.visibleFiles.length > 6), (box) =>
          box.child(
            div()
              .id("changes-toggle-all")
              .w_full()
              .px(6)
              .py(3.5)
              .rounded(5)
              .cursor_pointer()
              .text_size(sz(11))
              .font_medium()
              .text_color(t.accent ?? t.muted)
              .hover((s) => s.bg(t.hover))
              .on_mouse_down("left", stop)
              .on_click(onToggleShowAll)
              .child(showAll ? "Mostrar menos ▴" : `Ver ${model.hiddenCount} más (${model.totalFiles} en total) ▾`),
          ),
        )
        .when(model.truncated, (box) =>
          box.child(
            div()
              .px(6)
              .text_size(sz(10.5))
              .text_color(t.dim)
              .child("Lista recortada al límite de 200 archivos del snapshot."),
          ),
        ),
    )
    .when(model.worktrees.length > 0, (el) =>
      el.child(
        v_flex()
          .w_full()
          .pt(4)
          .mt(2)
          .gap(2)
          .border_t(1)
          .border_color(t.border)
          .child(
            div()
              .px(4)
              .text_size(sz(10))
              .font_semibold()
              .text_color(t.dim)
              .child("WORKTREES"),
          )
          .children(model.worktrees.map(renderWorktreeRow)),
      ),
    );

  return v_flex()
    .id("card-changes")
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
