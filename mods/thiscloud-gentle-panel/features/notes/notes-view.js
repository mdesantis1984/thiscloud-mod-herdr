import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, Textarea } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";
import {
  NOTE_POSTIT_COLORS,
  filterAndSortNotes,
  formatNoteRelativeTime,
  getNoteFontSizeSpec,
  hasRichMarkup,
  isDarkHexColor,
  parseNoteRichBlocks,
  resolveNoteTextColorPalette,
  resolvePostitColorPalette,
} from "./notes-model.js";
import {
  renderCardHeaderIcon,
  renderInlineMiniRibbon,
  renderRichBlocks,
  stopMouseDown,
} from "./notes-rich-view.js";

function renderInlinePostitCard({
  note,
  isActive,
  isConfirmingDelete,
  isCopied,
  isPasted,
  isDarkTheme,
  textColors,
  titleInput,
  bodyInput,
  fonts,
  now,
  sz,
  t,
  onActivateNote,
  onDeactivateNote,
  onCopyNote,
  onPasteNote,
  onTogglePin,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
  onChangePostitColor,
  onApplyInlineFormat,
  onApplyListFormat,
}) {
  const postit = resolvePostitColorPalette(note.color, { isDarkTheme });
  const doneColor = resolveDoneColor(t);
  const failColor = t.danger ?? t.ansi1 ?? "#ef4444";
  const defaultSizeSpec = getNoteFontSizeSpec(note.fontSize);
  const editorInk = note.fontColor && note.fontColor !== "auto" ? note.fontColor : postit.ink;
  const titleText = note.title?.trim() ? note.title.trim() : "Sin título";
  const timeLabel = formatNoteRelativeTime(note.updatedAt, now);
  const blocks = parseNoteRichBlocks(note.content, {
    defaultSize: note.fontSize,
    defaultColor: note.fontColor,
  });
  const showLivePreview = isActive && hasRichMarkup(note.content);

  return v_flex()
    .id(`note-card-${note.id}`)
    .w_full()
    .flex_none()
    .rounded(9)
    .border(isActive ? 1.5 : 1)
    .border_color(postit.border)
    .bg(postit.bg)
    .overflow_hidden()
    .on_click((_e, cx) => cx.stop_propagation())
    // Card top header strip (title + inline Copy, Paste, Pin, Trash, and Done when editing)
    .child(
      h_flex()
        .w_full()
        .flex_none()
        .px(8)
        .py(5)
        .gap(3)
        .items_center()
        .bg(postit.headerBg)
        .border_b_1()
        .border_color(postit.border)
        // Title slot: clickable static text when inactive, live Input when active
        .when(!isActive, (hdr) =>
          hdr.child(
            div()
              .id(`note-card-title-${note.id}`)
              .flex_1()
              .min_w(0)
              .truncate()
              .cursor_pointer()
              .text_size(sz(12))
              .font_semibold()
              .text_color(note.title?.trim() ? postit.ink : postit.mutedInk)
              .tooltip("Clic para editar título y formato")
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => {
                cx.stop_propagation();
                onActivateNote?.(note.id, "title", cx);
              })
              .child(titleText),
          ),
        )
        .when(isActive, (hdr) =>
          hdr.child(
            div()
              .id(`note-card-title-input-${note.id}`)
              .flex_1()
              .min_w(0)
              .h(Math.max(22, Math.round(sz(12) + 8)))
              .flex()
              .items_center()
              .on_mouse_down("left", stopMouseDown)
              .on_key_down((e, cx) => {
                if (e.key === "escape") {
                  cx.stop_propagation();
                  onDeactivateNote?.(cx);
                }
              })
              .child(
                Input.new(titleInput)
                  .w_full()
                  .h_full()
                  .min_w(0)
                  .when(Boolean(fonts?.uiFont), (inp) => inp.font_family(fonts.uiFont))
                  .text_size(sz(12))
                  .font_semibold()
                  .text_color(postit.ink),
              ),
          ),
        )
        .when(!isActive && Boolean(timeLabel), (hdr) =>
          hdr.child(
            div()
              .flex_none()
              .mr(2)
              .text_size(sz(9.5))
              .text_color(postit.mutedInk)
              .child(timeLabel),
          ),
        )
        // Copy button
        .child(
          renderCardHeaderIcon({
            id: `note-card-copy-${note.id}`,
            icon: isCopied
              ? "mods/thiscloud-gentle-panel/icons/check.svg"
              : "mods/thiscloud-gentle-panel/icons/copy-content.svg",
            tooltip: isCopied ? "Copiado" : "Copiar nota",
            color: isCopied ? doneColor : postit.mutedInk,
            hoverBg: postit.bg,
            hoverColor: isCopied ? doneColor : postit.ink,
            onClick: (_e, cx) => onCopyNote?.(note, cx),
          }),
        )
        // Paste button
        .child(
          renderCardHeaderIcon({
            id: `note-card-paste-${note.id}`,
            icon: isPasted
              ? "mods/thiscloud-gentle-panel/icons/check.svg"
              : "mods/thiscloud-gentle-panel/icons/clipboard-paste.svg",
            tooltip: isPasted ? "Pegado" : "Pegar desde portapapeles",
            color: isPasted ? doneColor : postit.mutedInk,
            hoverBg: postit.bg,
            hoverColor: isPasted ? doneColor : postit.ink,
            onClick: (_e, cx) => onPasteNote?.(note.id, cx),
          }),
        )
        // Pin (star) button
        .child(
          renderCardHeaderIcon({
            id: `note-card-pin-${note.id}`,
            icon: "mods/thiscloud-gentle-panel/icons/star.svg",
            tooltip: note.pinned ? "Desfijar nota" : "Fijar arriba",
            color: note.pinned ? postit.ink : postit.mutedInk,
            activeBg: note.pinned ? postit.bg : null,
            hoverBg: postit.bg,
            hoverColor: postit.ink,
            onClick: (_e, cx) => onTogglePin?.(note.id, cx),
          }),
        )
        // Trash button
        .child(
          renderCardHeaderIcon({
            id: `note-card-del-${note.id}`,
            icon: "mods/thiscloud-gentle-panel/icons/trash.svg",
            tooltip: "Eliminar nota",
            color: isConfirmingDelete ? "#b91c1c" : postit.mutedInk,
            hoverBg: postit.bg,
            hoverColor: "#b91c1c",
            onClick: (_e, cx) => onRequestDelete?.(note.id, cx),
          }),
        )
        // Compact finish-editing button when active
        .when(isActive, (hdr) =>
          hdr.child(
            renderCardHeaderIcon({
              id: `note-card-done-${note.id}`,
              icon: "mods/thiscloud-gentle-panel/icons/check.svg",
              tooltip: "Terminar edición (Esc)",
              color: postit.chipActiveInk,
              activeBg: postit.chipActiveBg,
              hoverBg: postit.chipActiveBg,
              hoverColor: postit.chipActiveInk,
              onClick: (_e, cx) => onDeactivateNote?.(cx),
            }),
          ),
        ),
    )
    // Inline delete confirmation right inside this card
    .when(isConfirmingDelete, (card) =>
      card.child(
        h_flex()
          .id(`note-card-del-confirm-${note.id}`)
          .w_full()
          .flex_none()
          .px(9)
          .py(5)
          .gap(6)
          .items_center()
          .bg(t.chrome)
          .border_b_1()
          .border_color(failColor)
          .child(
            div()
              .flex_1()
              .min_w(0)
              .text_size(sz(10.5))
              .font_medium()
              .text_color(t.foreground)
              .child("¿Eliminar esta nota?"),
          )
          .child(
            div()
              .id(`note-card-del-yes-${note.id}`)
              .px(7)
              .py(2.5)
              .rounded(5)
              .bg(failColor)
              .cursor_pointer()
              .text_size(sz(10))
              .font_semibold()
              .text_color("#ffffff")
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => {
                cx.stop_propagation();
                onConfirmDelete?.(note.id, cx);
              })
              .child("Eliminar"),
          )
          .child(
            div()
              .id(`note-card-del-no-${note.id}`)
              .px(6)
              .py(2.5)
              .rounded(5)
              .cursor_pointer()
              .text_size(sz(10))
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => {
                cx.stop_propagation();
                onCancelDelete?.(cx);
              })
              .child("No"),
          ),
      ),
    )
    // Inline mini-ribbon — ONLY visible when this card is active
    .when(isActive, (card) =>
      card.child(
        renderInlineMiniRibbon({
          note,
          postit,
          textColors,
          sz,
          onApplyInlineFormat,
          onApplyListFormat,
          onChangePostitColor,
        }),
      ),
    )
    // Body area: inactive renders rich Post-it directly; active renders inline editor (+ live preview when formatted)
    .when(!isActive, (card) =>
      card.child(
        div()
          .id(`note-card-body-${note.id}`)
          .w_full()
          .min_h(44)
          .px(10)
          .py(8)
          .cursor_pointer()
          .on_mouse_down("left", stopMouseDown)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            onActivateNote?.(note.id, "body", cx);
          })
          .child(
            renderRichBlocks(blocks, {
              postit,
              sz,
              emptyText: "Clic para escribir en esta nota…",
              keyPrefix: `board-${note.id}`,
            }),
          ),
      ),
    )
    .when(isActive, (card) =>
      card
        .child(
          div()
            .id(`note-card-editor-${note.id}`)
            .w_full()
            .min_h(92)
            .p(8)
            .bg(postit.editorBg)
            .cursor_text()
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => {
              cx.stop_propagation();
              try {
                bodyInput?.focus?.();
              } catch {}
            })
            .on_key_down((e, cx) => {
              const k = String(e.key || "").toLowerCase();
              if (k === "escape") {
                cx.stop_propagation();
                onDeactivateNote?.(cx);
                return;
              }
              const mod = e?.modifiers ?? {};
              const primary = Boolean(mod.control || mod.platform);
              if (!primary || mod.alt) return;
              if (k === "b") {
                cx.stop_propagation();
                onApplyInlineFormat?.({ kind: "bold" }, cx);
              } else if (k === "i") {
                cx.stop_propagation();
                onApplyInlineFormat?.({ kind: "italic" }, cx);
              } else if (k === "u") {
                cx.stop_propagation();
                onApplyInlineFormat?.({ kind: "underline" }, cx);
              }
            })
            .child(
              Textarea.new(bodyInput)
                .w_full()
                .min_w(0)
                .min_h(76)
                .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
                .text_size(sz(defaultSizeSpec.px))
                .text_color(editorInk),
            ),
        )
        .when(showLivePreview, (activeCard) =>
          activeCard.child(
            v_flex()
              .id(`note-card-live-preview-${note.id}`)
              .w_full()
              .px(10)
              .py(7)
              .gap(3)
              .bg(postit.bg)
              .border_t_1()
              .border_color(postit.border)
              .child(
                div()
                  .text_size(sz(9))
                  .font_semibold()
                  .text_color(postit.mutedInk)
                  .child("VISTA PREVIA"),
              )
              .child(
                renderRichBlocks(blocks, {
                  postit,
                  sz,
                  keyPrefix: `live-${note.id}`,
                }),
              ),
          ),
        ),
    );
}

/**
 * Renders the single-board `Notas` Post-it stack inside the right drawer.
 * All creation, inline editing, formatting mini-ribbons, copy/paste, pin, and delete
 * happen directly inside each Post-it card with zero secondary screen navigation.
 */
export function renderNotesCard({
  notes = [],
  activeScope = null,
  selectedNoteId = null,
  searchInput,
  searchQuery = "",
  colorFilter = "all",
  titleInput,
  bodyInput,
  listScroll,
  confirmDeleteId = null,
  copiedId = null,
  pastedId = null,
  exportNotice = null,
  exporting = false,
  fonts = null,
  now = Date.now(),
  t,
  onCreateNote,
  onExportNotes,
  onOpenExportedFile,
  onCopyExportedMarkdown,
  onDismissExportNotice,
  onActivateNote,
  onDeactivateNote,
  onClearSearch,
  onSetColorFilter,
  onTogglePin,
  onCopyNote,
  onPasteNote,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
  onChangePostitColor,
  onApplyInlineFormat,
  onApplyListFormat,
}) {
  const sz = resolveUiFontScaler(fonts);
  const isDarkTheme = isDarkHexColor(t?.background, true);
  const textColors = resolveNoteTextColorPalette({ isDarkTheme });
  const scopedNotes = filterAndSortNotes(notes, { scope: activeScope });
  const visibleNotes = filterAndSortNotes(scopedNotes, { query: searchQuery, colorFilter });
  const scopeLabel = activeScope
    ? `${activeScope.workspaceLabel} · ${activeScope.agentLabel}`
    : null;

  return v_flex()
    .id("notes-board-shell")
    .w_full()
    .flex_1()
    .min_h(0)
    .px(10)
    .pt(8)
    .pb(10)
    .gap(8)
    .on_click((_e, cx) => {
      if (selectedNoteId) onDeactivateNote?.(cx);
    })
    // Active Workspace + Agent correlation strip
    .when(Boolean(scopeLabel), (col) =>
      col.child(
        h_flex()
          .id("notes-scope-strip")
          .w_full()
          .flex_none()
          .px(8)
          .py(4)
          .gap(5)
          .items_center()
          .rounded(6)
          .bg(t.chrome)
          .border(1)
          .border_color(t.border)
          .on_click((_e, cx) => cx.stop_propagation())
          .child(
            div()
              .size(6)
              .flex_none()
              .rounded(3)
              .bg(t.accent ?? "#38bdf8"),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(sz(10.5))
              .font_medium()
              .text_color(t.muted)
              .tooltip(`Notas exclusivas de ${scopeLabel}`)
              .child(scopeLabel),
          ),
      ),
    )
    // Top bar: Search + `+ Nueva`
    .child(
      h_flex()
        .w_full()
        .flex_none()
        .gap(6)
        .items_center()
        .child(
          h_flex()
            .flex_1()
            .min_w(0)
            .h(Math.max(28, Math.round(sz(11.5) + 16)))
            .px(8)
            .gap(5)
            .items_center()
            .rounded(7)
            .border(1)
            .border_color(t.border)
            .bg(t.chrome)
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => cx.stop_propagation())
            .child(
              div()
                .flex_none()
                .text_color(t.muted)
                .child(svg("mods/thiscloud-gentle-panel/icons/search.svg").size(13)),
            )
            .child(
              Input.new(searchInput)
                .flex_1()
                .min_w(0)
                .h_full()
                .when(Boolean(fonts?.uiFont), (inp) => inp.font_family(fonts.uiFont))
                .text_size(sz(11.5))
                .text_color(t.foreground),
            )
            .when(Boolean(searchQuery), (el) =>
              el.child(
                div()
                  .id("notes-search-clear")
                  .size(18)
                  .flex_none()
                  .flex()
                  .items_center()
                  .justify_center()
                  .rounded(4)
                  .cursor_pointer()
                  .text_size(sz(10))
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    onClearSearch?.(cx);
                  })
                  .child("✕"),
              ),
            ),
        )
        .child(
          h_flex()
            .id("notes-new-btn")
            .h(Math.max(28, Math.round(sz(11.5) + 16)))
            .px(9)
            .gap(4)
            .flex_none()
            .items_center()
            .justify_center()
            .rounded(7)
            .bg(t.accent ?? "#e05697")
            .cursor_pointer()
            .text_size(sz(11.5))
            .font_semibold()
            .text_color("#ffffff")
            .hover((s) => s.opacity(0.9))
            .tooltip("Agregar una nueva tarjeta debajo")
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => {
              cx.stop_propagation();
              onCreateNote?.(cx);
            })
            .child(svg("mods/thiscloud-gentle-panel/icons/plus.svg").size(13))
            .child("Nueva"),
        ),
    )
    // Post-it color filter bar + Exportar button right below `+ Nueva`
    .child(
      h_flex()
        .w_full()
        .flex_none()
        .flex_wrap()
        .gap(5)
        .items_center()
        .justify_between()
        .on_click((_e, cx) => cx.stop_propagation())
        .child(
          h_flex()
            .gap(4.5)
            .items_center()
            .flex_wrap()
            .child(
              div()
                .id("notes-filter-all")
                .px(7)
                .py(2)
                .rounded(10)
                .cursor_pointer()
                .text_size(sz(10.5))
                .font_medium()
                .bg(colorFilter === "all" ? (t.selected ?? t.hover) : t.chrome)
                .border(1)
                .border_color(colorFilter === "all" ? (t.accent ?? t.border) : t.border)
                .text_color(colorFilter === "all" ? (t.accent ?? t.foreground) : t.muted)
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onSetColorFilter?.("all", cx))
                .child(`Todas (${scopedNotes.length})`),
            )
            .children(
              NOTE_POSTIT_COLORS.map((c) => {
                const active = colorFilter === c.id;
                return div()
                  .id(`notes-filter-color-${c.id}`)
                  .size(active ? 15 : 13)
                  .rounded(8)
                  .bg(c.swatch)
                  .border(active ? 2 : 1)
                  .border_color(active ? t.foreground : c.border)
                  .cursor_pointer()
                  .tooltip(`Filtrar: ${c.label}`)
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => onSetColorFilter?.(active ? "all" : c.id, cx));
              }),
            ),
        )
        .child(
          h_flex()
            .id("notes-export-btn")
            .h(24)
            .px(8)
            .gap(4)
            .flex_none()
            .items_center()
            .justify_center()
            .rounded(6)
            .border(1)
            .border_color(t.border)
            .bg(t.chrome)
            .text_size(sz(10.5))
            .font_medium()
            .text_color(scopedNotes.length > 0 && !exporting ? t.foreground : t.dim)
            .tooltip(
              scopedNotes.length === 0
                ? "No hay notas en este espacio y agente"
                : `Exportar notas de este espacio y agente (${scopedNotes.length}) a Markdown`,
            )
            .when(scopedNotes.length > 0 && !exporting, (el) =>
              el
                .cursor_pointer()
                .hover((s) => s.bg(t.hover).border_color(t.accent ?? t.border))
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  onExportNotes?.(cx);
                }),
            )
            .when(scopedNotes.length === 0 || exporting, (el) => el.opacity(0.5))
            .child(svg("mods/thiscloud-gentle-panel/icons/download.svg").size(12.5))
            .child(exporting ? "Exportando…" : "Exportar"),
        ),
    )
    // Inline export confirmation / error banner
    .when(Boolean(exportNotice), (col) => {
      const doneColor = resolveDoneColor(t);
      const failColor = t.danger ?? t.ansi1 ?? "#ef4444";
      const ok = Boolean(exportNotice?.ok);
      return col.child(
        v_flex()
          .id("notes-export-notice")
          .w_full()
          .flex_none()
          .px(9)
          .py(6)
          .gap(4)
          .rounded(7)
          .border(1)
          .border_color(ok ? doneColor : failColor)
          .bg(t.chrome)
          .on_click((_e, cx) => cx.stop_propagation())
          .child(
            h_flex()
              .w_full()
              .gap(5)
              .items_center()
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(sz(10.5))
                  .font_semibold()
                  .text_color(ok ? doneColor : failColor)
                  .child(
                    ok
                      ? `Exportadas ${exportNotice.count} ${exportNotice.count === 1 ? "nota" : "notas"}`
                      : (exportNotice.error || "No se pudo exportar"),
                  ),
              )
              .when(ok && Boolean(exportNotice.path), (row) =>
                row.child(
                  div()
                    .id("notes-export-open")
                    .px(6)
                    .py(2)
                    .rounded(5)
                    .bg(t.selected ?? t.hover)
                    .cursor_pointer()
                    .text_size(sz(10))
                    .font_semibold()
                    .text_color(t.foreground)
                    .hover((s) => s.bg(t.hover))
                    .tooltip(exportNotice.path)
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => onOpenExportedFile?.(exportNotice.path, cx))
                    .child("Abrir"),
                ),
              )
              .when(ok && Boolean(exportNotice.markdown), (row) =>
                row.child(
                  div()
                    .id("notes-export-copy")
                    .px(6)
                    .py(2)
                    .rounded(5)
                    .cursor_pointer()
                    .text_size(sz(10))
                    .font_medium()
                    .text_color(exportNotice.copied ? doneColor : t.muted)
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => onCopyExportedMarkdown?.(cx))
                    .child(exportNotice.copied ? "Copiado" : "Copiar"),
                ),
              )
              .child(
                div()
                  .id("notes-export-dismiss")
                  .size(18)
                  .flex_none()
                  .flex()
                  .items_center()
                  .justify_center()
                  .rounded(4)
                  .cursor_pointer()
                  .text_size(sz(10))
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => onDismissExportNotice?.(cx))
                  .child("✕"),
              ),
          )
          .when(ok && Boolean(exportNotice.path), (box) =>
            box.child(
              div()
                .w_full()
                .min_w(0)
                .truncate()
                .text_size(sz(9.5))
                .text_color(t.muted)
                .tooltip(exportNotice.path)
                .child(exportNotice.path),
            ),
          ),
      );
    })
    // Scrollable vertical stack of Post-it cards
    .child(
      v_flex()
        .id("notes-list-scroll")
        .w_full()
        .flex_1()
        .min_h(0)
        .overflow_y_scroll()
        .track_scroll(listScroll)
        .gap(8)
        .when(visibleNotes.length === 0, (listEl) =>
          listEl.child(
            v_flex()
              .w_full()
              .py(24)
              .px(14)
              .gap(8)
              .items_center()
              .rounded(9)
              .border(1)
              .border_color(t.border)
              .bg(t.chrome)
              .child(
                div()
                  .text_color(t.accent ?? t.muted)
                  .child(svg("mods/thiscloud-gentle-panel/icons/sticky-note.svg").size(26)),
              )
              .child(
                div()
                  .text_size(sz(12.5))
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(scopedNotes.length === 0 ? "Sin notas en este agente" : "Sin notas que coincidan"),
              )
              .child(
                div()
                  .w_full()
                  .min_w(0)
                  .text_center()
                  .text_size(sz(11))
                  .text_color(t.muted)
                  .child(
                    scopedNotes.length === 0
                      ? "Creá un post-it para este espacio de trabajo y agente."
                      : "Probá limpiando la búsqueda o el filtro de color.",
                  ),
              )
              .when(scopedNotes.length === 0, (emptyEl) =>
                emptyEl.child(
                  h_flex()
                    .id("notes-empty-create")
                    .mt(4)
                    .px(12)
                    .py(6)
                    .gap(5)
                    .items_center()
                    .rounded(7)
                    .bg(t.accent ?? "#e05697")
                    .cursor_pointer()
                    .text_size(sz(11.5))
                    .font_semibold()
                    .text_color("#ffffff")
                    .hover((s) => s.opacity(0.9))
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      onCreateNote?.(cx);
                    })
                    .child(svg("mods/thiscloud-gentle-panel/icons/plus.svg").size(13))
                    .child("Crear primera nota"),
                ),
              ),
          ),
        )
        .when(visibleNotes.length > 0, (listEl) =>
          listEl.children(
            visibleNotes.map((note) =>
              renderInlinePostitCard({
                note,
                isActive: selectedNoteId === note.id,
                isConfirmingDelete: confirmDeleteId === note.id,
                isCopied: copiedId === note.id,
                isPasted: pastedId === note.id,
                isDarkTheme,
                textColors,
                titleInput,
                bodyInput,
                fonts,
                now,
                sz,
                t,
                onActivateNote,
                onDeactivateNote,
                onCopyNote,
                onPasteNote,
                onTogglePin,
                onRequestDelete,
                onConfirmDelete,
                onCancelDelete,
                onChangePostitColor,
                onApplyInlineFormat,
                onApplyListFormat,
              }),
            ),
          ),
        ),
    );
}
