import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { buildChangesTree, flattenChangesTree } from "./changes-tree.js";
import {
  DIFF_INSPECTOR_SIZE_LIMITS,
  buildGitHubBlobUrl,
  resolveParentDir,
  summarizeRepoChanges,
} from "./diff-parser.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

const ADD_ROW_BG = "#4ade801a";
const DEL_ROW_BG = "#f871711a";
const ADD_GUTTER_BG = "#4ade8028";
const DEL_GUTTER_BG = "#f8717128";
const HUNK_BG = "#60a5fa18";

/**
 * Renders the floating, draggable, resizable Diff Inspector window:
 * left pane = collapsible folder tree of changed files with filters,
 * right pane = Git context bar + Side-by-Side (Antes | Después) or Unified diff view.
 */
export function renderDiffInspector({
  cwd,
  files,
  selectedPath,
  branch,
  repoContext,
  treeFilter,
  collapsedDirs,
  viewMode,
  diffState,
  copiedKind,
  width = DIFF_INSPECTOR_SIZE_LIMITS.defaultWidth,
  height = DIFF_INSPECTOR_SIZE_LIMITS.defaultHeight,
  isExpanded = false,
  isResizing = false,
  focusHandle,
  treeScroll,
  diffScroll,
  t,
  fonts = null,
  onSelectFile,
  onToggleDir,
  onSetFilter,
  onSetViewMode,
  onCopyPath,
  onCopyAbsPath,
  onCopyDiff,
  onOpenUrl,
  onOpenFolder,
  onToggleExpand,
  onResizeStart,
  onResizeMove,
  onResizeEnd,
  onClose,
}) {
  const sz = resolveUiFontScaler(fonts);
  const monoFont = fonts?.monoFont ?? "monospace";
  const codeSize = fonts?.monoFontSize ?? sz(12);
  const codeGutterSize = Math.max(9, codeSize - 1);
  const doneColor = resolveDoneColor(t);
  const activeColor = t.working ?? t.accent ?? "#f59e0b";
  const failColor = t.blocked ?? "#f87171";

  const toneColor = (tone) => {
    if (tone === "done") return doneColor;
    if (tone === "working") return activeColor;
    if (tone === "blocked") return failColor;
    if (tone === "accent") return t.accent ?? t.foreground;
    return t.muted;
  };

  const tree = buildChangesTree(files, { filter: treeFilter });
  const flatTree = flattenChangesTree(tree.nodes, collapsedDirs);
  const selectedFile = (Array.isArray(files) ? files.find((f) => f.path === selectedPath) : null) ?? null;

  const parsed = diffState?.parsed ?? null;
  const addedCount = parsed ? parsed.added : (selectedFile?.added ?? 0);
  const deletedCount = parsed ? parsed.deleted : (selectedFile?.deleted ?? 0);

  const header = h_flex()
    .id("diff-inspector-header")
    .w_full()
    .px(14)
    .py(9)
    .gap(8)
    .items_center()
    .border_b(1)
    .border_color(t.border)
    .bg(t.chrome)
    .cursor_grab()
    .child(
      div()
        .px(5)
        .py(1)
        .rounded(4)
        .bg(t.selected)
        .text_size(sz(10.5))
        .font_semibold()
        .text_color(t.accent)
        .flex_none()
        .child("DIFF"),
    )
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_size(sz(13))
        .font_semibold()
        .text_color(t.foreground)
        .tooltip(selectedPath || "")
        .child(selectedPath || "Sin archivo seleccionado"),
    )
    .when(addedCount > 0 || deletedCount > 0, (el) =>
      el.child(
        h_flex()
          .gap(5)
          .items_center()
          .flex_none()
          .when(addedCount > 0, (row) =>
            row.child(div().text_size(sz(11.5)).font_semibold().text_color(doneColor).child(`+${addedCount}`)),
          )
          .when(deletedCount > 0, (row) =>
            row.child(div().text_size(sz(11.5)).font_semibold().text_color(failColor).child(`-${deletedCount}`)),
          ),
      ),
    )
    .child(
      h_flex()
        .p(2)
        .gap(2)
        .rounded(6)
        .bg(t.background)
        .border(1)
        .border_color(t.border)
        .flex_none()
        .child(
          div()
            .id("diff-mode-split")
            .px(7)
            .py(2)
            .rounded(4)
            .cursor_pointer()
            .text_size(sz(10.5))
            .font_medium()
            .bg(viewMode === "split" ? t.selected : t.background)
            .text_color(viewMode === "split" ? t.foreground : t.muted)
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onSetViewMode?.("split", cx))
            .child("Lado a lado"),
        )
        .child(
          div()
            .id("diff-mode-unified")
            .px(7)
            .py(2)
            .rounded(4)
            .cursor_pointer()
            .text_size(sz(10.5))
            .font_medium()
            .bg(viewMode === "unified" ? t.selected : t.background)
            .text_color(viewMode === "unified" ? t.foreground : t.muted)
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onSetViewMode?.("unified", cx))
            .child("Unificado"),
        ),
    )
    .when(Boolean(selectedPath), (el) =>
      el.child(
        div()
          .id("diff-copy-path")
          .size(24)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(5)
          .cursor_pointer()
          .tooltip(copiedKind === "path" ? "Ruta copiada" : "Copiar ruta del archivo")
          .text_color(copiedKind === "path" ? doneColor : t.muted)
          .hover((s) => s.bg(t.hover).text_color(copiedKind === "path" ? doneColor : t.foreground))
          .on_mouse_down("left", stopMouseDown)
          .on_click(onCopyPath)
          .child(svg(copiedKind === "path" ? "mods/thiscloud-gentle-panel/icons/check.svg" : "mods/thiscloud-gentle-panel/icons/copy-link.svg").size(16.5)),
      ),
    )
    .when(Boolean(parsed?.rawDiff), (el) =>
      el.child(
        div()
          .id("diff-copy-content")
          .size(24)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(5)
          .cursor_pointer()
          .tooltip(copiedKind === "diff" ? "Diff copiado" : "Copiar diff completo (.diff)")
          .text_color(copiedKind === "diff" ? doneColor : t.muted)
          .hover((s) => s.bg(t.hover).text_color(copiedKind === "diff" ? doneColor : t.foreground))
          .on_mouse_down("left", stopMouseDown)
          .on_click(onCopyDiff)
          .child(svg(copiedKind === "diff" ? "mods/thiscloud-gentle-panel/icons/check.svg" : "mods/thiscloud-gentle-panel/icons/copy-content.svg").size(16.5)),
      ),
    )
    .child(
      div()
        .id("diff-toggle-expand")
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
        .id("diff-close")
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

  const filterPill = (id, label, count) => {
    const active = treeFilter === id;
    return div()
      .id(`diff-filter-${id}`)
      .px(6)
      .py(2.5)
      .rounded(5)
      .cursor_pointer()
      .text_size(sz(10.5))
      .font_medium()
      .bg(active ? t.selected : t.background)
      .text_color(active ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", stopMouseDown)
      .on_click((_e, cx) => onSetFilter?.(id, cx))
      .child(`${label} ${count}`);
  };

  const renderTreeRow = (row, idx) => {
    const indentPx = 8 + row.depth * 12;
    if (row.kind === "dir") {
      return h_flex()
        .id(`diff-tree-dir-${idx}`)
        .w_full()
        .pl(indentPx)
        .pr(8)
        .py(4)
        .gap(5)
        .rounded(5)
        .items_center()
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => onToggleDir?.(row.key, cx))
        .child(div().text_size(sz(10)).text_color(t.dim).flex_none().child(row.collapsed ? "▸" : "▾"))
        .child(div().flex_1().min_w(0).truncate().text_size(sz(11)).font_medium().text_color(t.muted).child(row.label))
        .child(div().text_size(sz(10)).text_color(t.dim).flex_none().child(String(row.fileCount)));
    }

    const active = row.path === selectedPath;
    return h_flex()
      .id(`diff-tree-file-${idx}`)
      .w_full()
      .pl(indentPx)
      .pr(8)
      .py(4)
      .gap(5)
      .rounded(5)
      .items_center()
      .cursor_pointer()
      .bg(active ? t.selected : t.chrome)
      .hover((s) => s.bg(active ? t.selected : t.hover))
      .tooltip(row.path)
      .on_mouse_down("left", stopMouseDown)
      .on_click((_e, cx) => onSelectFile?.(row.path, cx))
      .child(
        div()
          .min_w(12)
          .flex_none()
          .text_size(sz(10.5))
          .font_semibold()
          .text_color(toneColor(row.tone))
          .child(row.badge),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(sz(11))
          .font_medium()
          .text_color(active ? t.foreground : t.muted)
          .child(row.name),
      )
      .when(Boolean(row.addedText), (el) =>
        el.child(div().text_size(sz(10)).text_color(doneColor).flex_none().child(row.addedText)),
      )
      .when(Boolean(row.deletedText), (el) =>
        el.child(div().text_size(sz(10)).text_color(failColor).flex_none().child(row.deletedText)),
      )
      .when(row.isBinaryOrUncounted, (el) =>
        el.child(div().text_size(sz(10)).text_color(t.dim).flex_none().child("bin")),
      );
  };

  const leftTreePane = v_flex()
    .id("diff-tree-pane")
    .w(260)
    .h_full()
    .min_h(0)
    .flex_none()
    .border_r(1)
    .border_color(t.border)
    .bg(t.chrome)
    .child(
      h_flex()
        .w_full()
        .px(8)
        .py(7)
        .gap(4)
        .items_center()
        .border_b(1)
        .border_color(t.border)
        .child(filterPill("all", "Todos", tree.counts.all))
        .child(filterPill("tracked", "Track", tree.counts.tracked))
        .child(filterPill("untracked", "Nuevos", tree.counts.untracked)),
    )
    .child(
      v_flex()
        .id("diff-tree-scroll")
        .flex_1()
        .min_h(0)
        .w_full()
        .p(6)
        .gap(1)
        .overflow_y_scrollbar()
        .mode("hover")
        .track_scroll(treeScroll)
        .when(flatTree.length === 0, (el) =>
          el.child(div().p(8).text_size(sz(11)).text_color(t.dim).child("Sin archivos en este filtro.")),
        )
        .when(flatTree.length > 0, (el) => el.children(flatTree.map(renderTreeRow))),
    );

  const stageLabel = diffState?.stageState || selectedFile?.status || null;
  const lastCommit = diffState?.lastCommit || null;
  const repoSummary = summarizeRepoChanges(files);
  const github = repoContext?.github ?? null;
  const syncLabel = repoContext?.syncLabel ?? null;
  const pr = repoContext?.pr ?? null;
  const absFilePath = cwd && selectedPath
    ? `${cwd.replace(/\/+$/, "")}/${selectedPath.replace(/^\/+/, "")}`
    : selectedPath || null;
  const parentDir = absFilePath ? resolveParentDir(absFilePath) : null;
  const isUntrackedFile = stageLabel === "untracked" || selectedFile?.status === "untracked";
  const githubFileUrl = !isUntrackedFile ? buildGitHubBlobUrl(github, branch, selectedPath) : null;

  const topBanner = v_flex()
    .id("diff-top-banner")
    .w_full()
    .px(14)
    .py(7)
    .gap(5)
    .border_b(1)
    .border_color(t.border)
    .bg(t.background)
    .on_mouse_down("left", stopMouseDown)
    .child(
      h_flex()
        .w_full()
        .gap(8)
        .items_center()
        .when(Boolean(github), (el) =>
          el.child(
            div()
              .id("diff-banner-github-repo")
              .px(7)
              .py(2)
              .rounded(5)
              .bg(t.chrome)
              .border(1)
              .border_color(t.border)
              .cursor_pointer()
              .text_size(sz(11))
              .font_semibold()
              .text_color(t.foreground)
              .hover((s) => s.bg(t.hover).text_color(t.accent ?? t.foreground))
              .tooltip(`Abrir ${github.webUrl} en el navegador`)
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => onOpenUrl?.(github.webUrl, cx))
              .flex_none()
              .child(`GitHub · ${github.slug} ↗`),
          ),
        )
        .when(Boolean(branch), (el) =>
          el.child(
            div()
              .px(7)
              .py(2)
              .rounded(5)
              .bg(t.selected)
              .text_size(sz(11))
              .font_medium()
              .text_color(t.accent ?? t.foreground)
              .flex_none()
              .child(`⎇ ${branch}`),
          ),
        )
        .when(Boolean(syncLabel), (el) =>
          el.child(
            div()
              .px(6)
              .py(2)
              .rounded(5)
              .bg(t.chrome)
              .text_size(sz(10.5))
              .font_medium()
              .text_color(syncLabel === "al día" ? doneColor : t.muted)
              .flex_none()
              .child(syncLabel),
          ),
        )
        .when(Boolean(pr?.url), (el) =>
          el.child(
            div()
              .id("diff-banner-github-pr")
              .px(7)
              .py(2)
              .rounded(5)
              .bg(t.chrome)
              .border(1)
              .border_color(t.border)
              .cursor_pointer()
              .text_size(sz(10.5))
              .font_semibold()
              .text_color(pr.state === "OPEN" ? doneColor : t.accent ?? t.muted)
              .hover((s) => s.bg(t.hover))
              .tooltip(pr.title ? `PR #${pr.number}: ${pr.title}` : `Abrir PR #${pr.number}`)
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => onOpenUrl?.(pr.url, cx))
              .flex_none()
              .child(`PR #${pr.number} · ${pr.state} ↗`),
          ),
        )
        .child(div().flex_1())
        .child(
          h_flex()
            .gap(6)
            .items_center()
            .flex_none()
            .child(div().text_size(sz(10.8)).text_color(t.muted).child(`${repoSummary.fileCount} archivos`))
            .child(div().text_size(sz(10.8)).font_semibold().text_color(repoSummary.added > 0 ? doneColor : t.dim).child(`+${repoSummary.added}`))
            .child(div().text_size(sz(10.8)).font_semibold().text_color(repoSummary.deleted > 0 ? failColor : t.dim).child(`-${repoSummary.deleted}`)),
        ),
    )
    .when(Boolean(absFilePath), (el) =>
      el.child(
        h_flex()
          .w_full()
          .gap(8)
          .items_center()
          .child(
            div()
              .id("diff-banner-abs-path")
              .flex_1()
              .min_w(0)
              .truncate()
              .px(6)
              .py(2)
              .rounded(4)
              .bg(t.chrome)
              .cursor_pointer()
              .text_size(sz(10.8))
              .text_color(copiedKind === "absPath" ? doneColor : t.muted)
              .hover((s) => s.bg(t.hover).text_color(copiedKind === "absPath" ? doneColor : t.foreground))
              .tooltip(copiedKind === "absPath" ? "Ubicación absoluta copiada" : `${absFilePath} (clic para copiar ubicación)`)
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => onCopyAbsPath?.(absFilePath, cx))
              .child(copiedKind === "absPath" ? `✓ Copiado: ${absFilePath}` : absFilePath),
          )
          .when(Boolean(parentDir), (row) =>
            row.child(
              div()
                .id("diff-banner-open-folder")
                .px(6)
                .py(2)
                .rounded(4)
                .cursor_pointer()
                .text_size(sz(10.5))
                .font_medium()
                .text_color(t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .tooltip(`Abrir carpeta ${parentDir}`)
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onOpenFolder?.(parentDir, cx))
                .flex_none()
                .child("Abrir carpeta"),
            ),
          )
          .when(Boolean(githubFileUrl), (row) =>
            row.child(
              div()
                .id("diff-banner-github-file")
                .px(6)
                .py(2)
                .rounded(4)
                .cursor_pointer()
                .text_size(sz(10.5))
                .font_medium()
                .text_color(t.accent ?? t.muted)
                .hover((s) => s.bg(t.hover))
                .tooltip("Ver este archivo en GitHub")
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onOpenUrl?.(githubFileUrl, cx))
                .flex_none()
                .child("Ver en GitHub ↗"),
            ),
          )
          .when(Boolean(stageLabel), (row) =>
            row.child(
              div()
                .px(6)
                .py(1.5)
                .rounded(4)
                .bg(t.selected)
                .text_size(sz(10.5))
                .font_medium()
                .text_color(stageLabel === "untracked" ? t.muted : stageLabel === "deleted" ? failColor : t.accent)
                .flex_none()
                .child(stageLabel),
            ),
          )
          .when(Boolean(lastCommit), (row) =>
            row.child(
              div()
                .max_w(320)
                .truncate()
                .text_size(sz(10.5))
                .text_color(t.dim)
                .tooltip(`Último commit: ${lastCommit}`)
                .flex_none()
                .child(lastCommit),
            ),
          ),
      ),
    );

  const renderSplitCell = (cell, side) => {
    if (!cell) {
      return h_flex()
        .flex_1()
        .min_w(0)
        .bg(t.chrome)
        .px(6)
        .py(1.5)
        .child(div().font_family(monoFont).text_size(codeSize).text_color(t.dim).child(" "));
    }
    const isDel = cell.kind === "del";
    const isAdd = cell.kind === "add";
    const rowBg = isDel ? DEL_ROW_BG : isAdd ? ADD_ROW_BG : t.background;
    const gutterBg = isDel ? DEL_GUTTER_BG : isAdd ? ADD_GUTTER_BG : t.chrome;
    const sign = isDel ? "-" : isAdd ? "+" : " ";
    const signColor = isDel ? failColor : isAdd ? doneColor : t.dim;

    return h_flex()
      .flex_1()
      .min_w(0)
      .bg(rowBg)
      .items_start()
      .child(
        div()
          .min_w(38)
          .flex_none()
          .px(5)
          .py(1.5)
          .bg(gutterBg)
          .font_family(monoFont)
          .text_size(codeGutterSize)
          .text_color(t.dim)
          .child(cell.lineNo !== null && cell.lineNo !== undefined ? String(cell.lineNo) : ""),
      )
      .child(
        div()
          .min_w(14)
          .flex_none()
          .py(1.5)
          .font_family(monoFont)
          .text_size(codeSize)
          .font_semibold()
          .text_color(signColor)
          .child(sign),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .pr(6)
          .py(1.5)
          .font_family(monoFont)
          .text_size(codeSize)
          .text_color(isDel || isAdd ? t.foreground : t.muted)
          .child(cell.text || " "),
      );
  };

  const renderSplitRow = (row, idx) => {
    if (row.kind === "hunk") {
      return div()
        .id(`diff-row-${idx}`)
        .w_full()
        .px(10)
        .py(4)
        .bg(HUNK_BG)
        .border_y(1)
        .border_color(t.border)
        .font_family(monoFont)
        .text_size(codeGutterSize)
        .font_medium()
        .text_color(t.accent ?? t.muted)
        .child(row.hunkHeader || "@@");
    }

    return h_flex()
      .id(`diff-row-${idx}`)
      .w_full()
      .items_stretch()
      .child(renderSplitCell(row.left, "left"))
      .child(div().w(1).flex_none().bg(t.border))
      .child(renderSplitCell(row.right, "right"));
  };

  const renderUnifiedRow = (row, idx) => {
    if (row.kind === "hunk") {
      return div()
        .id(`diff-u-row-${idx}`)
        .w_full()
        .px(10)
        .py(4)
        .bg(HUNK_BG)
        .border_y(1)
        .border_color(t.border)
        .font_family(monoFont)
        .text_size(codeGutterSize)
        .font_medium()
        .text_color(t.accent ?? t.muted)
        .child(row.text || "@@");
    }
    const isDel = row.kind === "del";
    const isAdd = row.kind === "add";
    const rowBg = isDel ? DEL_ROW_BG : isAdd ? ADD_ROW_BG : t.background;
    const gutterBg = isDel ? DEL_GUTTER_BG : isAdd ? ADD_GUTTER_BG : t.chrome;
    const sign = isDel ? "-" : isAdd ? "+" : " ";
    const signColor = isDel ? failColor : isAdd ? doneColor : t.dim;

    return h_flex()
      .id(`diff-u-row-${idx}`)
      .w_full()
      .bg(rowBg)
      .items_start()
      .child(
        div()
          .min_w(36)
          .flex_none()
          .px(4)
          .py(1.5)
          .bg(gutterBg)
          .font_family(monoFont)
          .text_size(codeGutterSize)
          .text_color(t.dim)
          .child(row.oldLineNo !== null ? String(row.oldLineNo) : ""),
      )
      .child(
        div()
          .min_w(36)
          .flex_none()
          .px(4)
          .py(1.5)
          .bg(gutterBg)
          .font_family(monoFont)
          .text_size(codeGutterSize)
          .text_color(t.dim)
          .child(row.newLineNo !== null ? String(row.newLineNo) : ""),
      )
      .child(
        div()
          .min_w(16)
          .flex_none()
          .py(1.5)
          .font_family(monoFont)
          .text_size(codeSize)
          .font_semibold()
          .text_color(signColor)
          .child(sign),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .pr(8)
          .py(1.5)
          .font_family(monoFont)
          .text_size(codeSize)
          .text_color(isDel || isAdd ? t.foreground : t.muted)
          .child(row.text || " "),
      );
  };

  const rows = viewMode === "unified" ? (parsed?.unified ?? []) : (parsed?.sideBySide ?? []);

  const rightDiffPane = v_flex()
    .id("diff-content-pane")
    .flex_1()
    .min_w(0)
    .h_full()
    .min_h(0)
    .bg(t.background)
    .when(viewMode === "split" && !diffState?.loading && !diffState?.error && !parsed?.isBinary && rows.length > 0, (el) =>
      el.child(
        h_flex()
          .w_full()
          .border_b(1)
          .border_color(t.border)
          .bg(t.chrome)
          .child(
            div()
              .flex_1()
              .min_w(0)
              .px(10)
              .py(4)
              .text_size(sz(10))
              .font_semibold()
              .text_color(t.dim)
              .child("ANTES (HEAD)"),
          )
          .child(div().w(1).flex_none().bg(t.border))
          .child(
            div()
              .flex_1()
              .min_w(0)
              .px(10)
              .py(4)
              .text_size(sz(10))
              .font_semibold()
              .text_color(t.dim)
              .child("DESPUÉS (WORKING TREE)"),
          ),
      ),
    )
    .child(
      v_flex()
        .id("diff-lines-scroll")
        .flex_1()
        .min_h(0)
        .w_full()
        .overflow_y_scrollbar()
        .mode("hover")
        .track_scroll(diffScroll)
        .when(Boolean(diffState?.loading), (el) =>
          el.child(div().p(16).text_size(sz(12)).text_color(t.dim).child("Cargando diff del archivo…")),
        )
        .when(!diffState?.loading && Boolean(diffState?.error), (el) =>
          el.child(div().p(16).text_size(sz(12)).text_color(failColor).child(diffState.error)),
        )
        .when(!diffState?.loading && !diffState?.error && Boolean(parsed?.isBinary), (el) =>
          el.child(
            v_flex()
              .p(18)
              .gap(4)
              .child(div().text_size(sz(12.5)).font_semibold().text_color(t.foreground).child("Archivo binario o demasiado grande"))
              .child(
                div()
                  .text_size(sz(11.5))
                  .text_color(t.muted)
                  .child(diffState?.notice || "No se puede mostrar un diff de texto línea por línea para este archivo."),
              ),
          ),
        )
        .when(!diffState?.loading && !diffState?.error && !parsed?.isBinary && rows.length === 0, (el) =>
          el.child(
            div()
              .p(16)
              .text_size(sz(12))
              .text_color(t.dim)
              .child(diffState?.notice || "Sin diferencias de contenido para mostrar en este archivo."),
          ),
        )
        .when(!diffState?.loading && !diffState?.error && !parsed?.isBinary && rows.length > 0, (el) =>
          el
            .children(viewMode === "unified" ? rows.map(renderUnifiedRow) : rows.map(renderSplitRow))
            .when(Boolean(parsed?.truncated), (box) =>
              box.child(
                div()
                  .px(12)
                  .py(8)
                  .border_t(1)
                  .border_color(t.border)
                  .text_size(sz(11))
                  .text_color(t.dim)
                  .child("Vista truncada para mantener fluidez. Usá «Copiar diff» para el parche completo."),
              ),
            ),
        ),
    );

  return v_flex()
    .id("diff-inspector-window")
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
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        onClose();
      }
    })
    .on_window_mouse_move((e, cx) => onResizeMove?.(e, cx))
    .on_window_mouse_up("left", (_e, cx) => onResizeEnd?.(cx))
    .child(header)
    .child(topBanner)
    .child(
      h_flex()
        .id("diff-inspector-body")
        .flex_1()
        .min_h(0)
        .w_full()
        .on_mouse_down("left", stopMouseDown)
        .child(leftTreePane)
        .child(rightDiffPane),
    )
    .child(
      div()
        .id("diff-resize-e")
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
        .id("diff-resize-s")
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
        .id("diff-resize-se")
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
