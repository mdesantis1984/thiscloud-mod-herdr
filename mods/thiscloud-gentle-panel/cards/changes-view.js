import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "./todos-model.js";
import { buildChangesCardModel } from "./changes-model.js";

/**
 * Renders Card 3 (`Changes`) natively in GPUI, fed by Gentle Shell `desktop-feed/v1`:
 * clean/dirty summary (`+added -deleted`), tracked-first file list with expand/collapse,
 * active worktrees, click-to-copy relative path, and quick jump to Herdr's native Changes diff tab.
 */
export function renderChangesCard(
  snapshot,
  t,
  { collapsed, showAll, copiedPath, onToggle, onToggleShowAll, onOpenChangesTab, onCopyFilePath },
) {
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
    .child(div().text_size(11).text_color(t.muted).flex_none().child(collapsed ? "▸" : "▾"))
    .child(div().text_size(11.5).font_semibold().text_color(t.foreground).flex_none().child(model.title))
    .child(div().flex_1().h(1).mx(4).bg(t.border))
    .child(
      div()
        .text_size(11)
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
      .tooltip(isCopied ? "Ruta copiada" : `${file.path} (clic para copiar ruta)`)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => onCopyFilePath?.(file.path, cx))
      .child(
        div()
          .w(14)
          .flex_none()
          .text_size(11)
          .font_semibold()
          .text_color(isCopied ? doneColor : badgeColor)
          .child(isCopied ? "✓" : file.badge),
      )
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .items_center()
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(11.5)
              .text_color(isCopied ? doneColor : t.foreground)
              .child(file.path),
          ),
      )
      .when(Boolean(file.addedText), (el) =>
        el.child(div().text_size(10.5).font_medium().text_color(doneColor).flex_none().child(file.addedText)),
      )
      .when(Boolean(file.deletedText), (el) =>
        el.child(div().text_size(10.5).font_medium().text_color(failColor).flex_none().child(file.deletedText)),
      )
      .when(file.isBinaryOrUncounted, (el) =>
        el.child(div().text_size(10.5).text_color(t.dim).flex_none().child("bin")),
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
      .child(div().text_size(10.5).text_color(t.accent).flex_none().child("⎇"))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(wt.label))
      .child(div().text_size(10.5).text_color(t.dim).flex_none().child(wt.filesLabel));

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
            row.child(div().text_size(11.5).text_color(doneColor).flex_none().child("✓")),
          )
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(model.emptyText))
          .when(Boolean(model.branch), (row) =>
            row.child(
              div()
                .px(5)
                .py(1)
                .rounded(4)
                .bg(t.chrome)
                .text_size(10.5)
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
            .gap(8)
            .items_center()
            .child(
              h_flex()
                .gap(6)
                .items_center()
                .flex_none()
                .child(
                  div()
                    .text_size(12)
                    .font_semibold()
                    .text_color(model.hasAdditions ? doneColor : t.muted)
                    .child(model.addedText),
                )
                .child(
                  div()
                    .text_size(12)
                    .font_semibold()
                    .text_color(model.hasDeletions ? failColor : t.muted)
                    .child(model.deletedText),
                ),
            )
            .child(div().flex_1())
            .when(Boolean(onOpenChangesTab), (row) =>
              row.child(
                div()
                  .id("changes-open-diffs")
                  .px(6)
                  .py(2)
                  .rounded(5)
                  .cursor_pointer()
                  .text_size(10.8)
                  .font_medium()
                  .text_color(t.muted)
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
              .text_size(11)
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
              .text_size(10.5)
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
              .text_size(10)
              .font_semibold()
              .text_color(t.dim)
              .child("WORKTREES"),
          )
          .children(model.worktrees.map(renderWorktreeRow)),
      ),
    );

  return v_flex()
    .id("card-changes")
    .w_full()
    .rounded(10)
    .border(1)
    .border_color(t.border)
    .bg(t.background)
    .overflow_hidden()
    .child(header)
    .when(!collapsed, (el) => el.child(body));
}
