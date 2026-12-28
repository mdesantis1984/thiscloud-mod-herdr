import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  NOTE_FONT_SIZES,
  NOTE_POSTIT_COLORS,
  getNoteFontSizeSpec,
} from "./notes-palettes.js";

export function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

function splitWordTokens(text) {
  if (!text) return [];
  return text.match(/\S+\s*|\s+/g) ?? [text];
}

function renderStyledSpanElement(span, text, { postit, sz, key }) {
  const sizeSpec = getNoteFontSizeSpec(span.size);
  const ink = span.color ?? postit.ink;
  let el = div()
    .id(key)
    .text_size(sz(sizeSpec.px))
    .text_color(ink)
    .child(text);
  if (span.bold) el = el.font_bold();
  if (span.italic) el = el.italic();
  if (span.underline) el = el.underline();
  if (span.strike) el = el.line_through();
  return el;
}

function renderRichInlineLine(spans, { postit, sz, keyPrefix }) {
  if (!Array.isArray(spans) || spans.length === 0) {
    return div().h(6);
  }
  if (spans.length === 1) {
    const only = spans[0];
    return renderStyledSpanElement(only, only.text, {
      postit,
      sz,
      key: `${keyPrefix}-s0`,
    })
      .w_full()
      .min_w(0);
  }
  const tokens = [];
  let tokenIdx = 0;
  for (let sIdx = 0; sIdx < spans.length; sIdx += 1) {
    const span = spans[sIdx];
    const parts = splitWordTokens(span.text);
    for (const part of parts) {
      tokens.push(
        renderStyledSpanElement(span, part, {
          postit,
          sz,
          key: `${keyPrefix}-s${sIdx}-t${tokenIdx}`,
        }),
      );
      tokenIdx += 1;
    }
  }
  return h_flex()
    .w_full()
    .min_w(0)
    .flex_wrap()
    .items_baseline()
    .children(tokens);
}

export function renderRichBlocks(blocks, { postit, sz, emptyText = "Clic para escribir…", keyPrefix = "rich" }) {
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return v_flex()
      .w_full()
      .py(2)
      .child(div().text_size(sz(11.5)).italic().text_color(postit.mutedInk).child(emptyText));
  }

  return v_flex()
    .w_full()
    .gap(3)
    .children(
      blocks.map((block, bIdx) => {
        const bKey = `${keyPrefix}-b${bIdx}`;
        if (block.kind === "spacer") {
          return div().id(bKey).h(5);
        }
        if (block.kind === "bullet" || block.kind === "ordered") {
          const padLeft = (block.indent || 0) * 12;
          return h_flex()
            .id(bKey)
            .w_full()
            .min_w(0)
            .pl(padLeft)
            .gap(5)
            .items_start()
            .child(
              div()
                .flex_none()
                .pt(1)
                .text_size(sz(12))
                .font_semibold()
                .text_color(block.kind === "bullet" ? postit.ink : postit.mutedInk)
                .child(block.marker),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .child(renderRichInlineLine(block.spans, { postit, sz, keyPrefix: bKey })),
            );
        }
        return div()
          .id(bKey)
          .w_full()
          .min_w(0)
          .child(renderRichInlineLine(block.spans, { postit, sz, keyPrefix: bKey }));
      }),
    );
}

export function renderCardHeaderIcon({ id, icon, tooltip, color, hoverBg, hoverColor, activeBg = null, onClick }) {
  return div()
    .id(id)
    .size(20)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(5)
    .cursor_pointer()
    .when(Boolean(activeBg), (el) => el.bg(activeBg))
    .text_color(color)
    .hover((s) => s.bg(hoverBg).text_color(hoverColor))
    .tooltip(tooltip)
    .on_mouse_down("left", stopMouseDown)
    .on_click((e, cx) => {
      cx.stop_propagation();
      onClick?.(e, cx);
    })
    .child(svg(icon).size(12.5));
}

function renderFormatButton({
  id,
  label,
  tooltip,
  postit,
  sz,
  active = false,
  bold = false,
  italic = false,
  underline = false,
  strike = false,
  onClick,
}) {
  let labelEl = div()
    .text_size(sz(10.5))
    .text_color(active ? postit.chipActiveInk : postit.ink)
    .child(label);
  if (bold) labelEl = labelEl.font_bold();
  else labelEl = labelEl.font_semibold();
  if (italic) labelEl = labelEl.italic();
  if (underline) labelEl = labelEl.underline();
  if (strike) labelEl = labelEl.line_through();

  return div()
    .id(id)
    .min_w(21)
    .h(21)
    .px(4.5)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(5)
    .cursor_pointer()
    .bg(active ? postit.chipActiveBg : postit.bg)
    .border(1)
    .border_color(postit.border)
    .hover((s) => s.bg(active ? postit.chipActiveBg : postit.headerBg))
    .tooltip(tooltip)
    .on_mouse_down("left", stopMouseDown)
    .on_click((e, cx) => {
      cx.stop_propagation();
      onClick?.(e, cx);
    })
    .child(labelEl);
}

export function renderInlineMiniRibbon({
  note,
  postit,
  textColors,
  sz,
  onApplyInlineFormat,
  onApplyListFormat,
  onChangePostitColor,
}) {
  return v_flex()
    .id("note-format-toolbar")
    .w_full()
    .flex_none()
    .px(8)
    .py(5)
    .gap(5)
    .bg(postit.toolbarBg)
    .border_b_1()
    .border_color(postit.border)
    .on_mouse_down("left", stopMouseDown)
    .on_click((_e, cx) => cx.stop_propagation())
    // Row 1: Style (B/I/U/S) + Lists (• / 1.) + Font Size (S/M/L/XL)
    .child(
      h_flex()
        .w_full()
        .flex_wrap()
        .gap(3.5)
        .items_center()
        .child(
          renderFormatButton({
            id: "note-fmt-bold",
            label: "B",
            tooltip: "Negrita (Ctrl+B)",
            postit,
            sz,
            bold: true,
            onClick: (_e, cx) => onApplyInlineFormat?.({ kind: "bold" }, cx),
          }),
        )
        .child(
          renderFormatButton({
            id: "note-fmt-italic",
            label: "I",
            tooltip: "Itálica (Ctrl+I)",
            postit,
            sz,
            italic: true,
            onClick: (_e, cx) => onApplyInlineFormat?.({ kind: "italic" }, cx),
          }),
        )
        .child(
          renderFormatButton({
            id: "note-fmt-underline",
            label: "U",
            tooltip: "Subrayado (Ctrl+U)",
            postit,
            sz,
            underline: true,
            onClick: (_e, cx) => onApplyInlineFormat?.({ kind: "underline" }, cx),
          }),
        )
        .child(
          renderFormatButton({
            id: "note-fmt-strike",
            label: "S",
            tooltip: "Tachado",
            postit,
            sz,
            strike: true,
            onClick: (_e, cx) => onApplyInlineFormat?.({ kind: "strike" }, cx),
          }),
        )
        .child(div().w(1).h(13).mx(0.5).bg(postit.border))
        .child(
          renderFormatButton({
            id: "note-fmt-bullet",
            label: "•",
            tooltip: "Lista con viñetas",
            postit,
            sz,
            bold: true,
            onClick: (_e, cx) => onApplyListFormat?.("bullet", cx),
          }),
        )
        .child(
          renderFormatButton({
            id: "note-fmt-ordered",
            label: "1.",
            tooltip: "Lista numerada",
            postit,
            sz,
            onClick: (_e, cx) => onApplyListFormat?.("ordered", cx),
          }),
        )
        .child(div().w(1).h(13).mx(0.5).bg(postit.border))
        .children(
          NOTE_FONT_SIZES.map((s) =>
            renderFormatButton({
              id: `note-fmt-size-${s.id}`,
              label: s.label,
              tooltip: `Tamaño ${s.label} (selección o toda la nota)`,
              postit,
              sz,
              active: note.fontSize === s.id,
              onClick: (_e, cx) => onApplyInlineFormat?.({ kind: "size", value: s.id }, cx),
            }),
          ),
        ),
    )
    // Row 2: Font colors
    .child(
      h_flex()
        .w_full()
        .flex_wrap()
        .gap(4)
        .items_center()
        .child(
          div()
            .text_size(sz(10))
            .font_medium()
            .text_color(postit.mutedInk)
            .child("Fuente:"),
        )
        .children(
          textColors.map((tc) => {
            const active = (note.fontColor || "auto") === tc.id;
            const dotBg = tc.hex ?? postit.ink;
            return div()
              .id(`note-fmt-color-${tc.id.replace("#", "")}`)
              .h(16)
              .px(tc.id === "auto" ? 5 : 0)
              .w(tc.id === "auto" ? "auto" : 16)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(8)
              .bg(tc.id === "auto" ? (active ? postit.chipActiveBg : postit.bg) : dotBg)
              .border(active ? 2 : 1)
              .border_color(active ? postit.ink : postit.border)
              .cursor_pointer()
              .tooltip(`Color de fuente: ${tc.label} (selección o toda la nota)`)
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => onApplyInlineFormat?.({ kind: "color", value: tc.id }, cx))
              .when(tc.id === "auto", (el) =>
                el.child(
                  div()
                    .text_size(sz(9))
                    .font_semibold()
                    .text_color(active ? postit.chipActiveInk : postit.ink)
                    .child("Auto"),
                ),
              );
          }),
        ),
    )
    // Row 3: Post-it paper color swatches
    .child(
      h_flex()
        .w_full()
        .flex_wrap()
        .gap(4)
        .items_center()
        .child(
          div()
            .text_size(sz(10))
            .font_medium()
            .text_color(postit.mutedInk)
            .child("Post-it:"),
        )
        .children(
          NOTE_POSTIT_COLORS.map((c) => {
            const active = note.color === c.id;
            return div()
              .id(`note-postit-color-${c.id}`)
              .size(active ? 16 : 14)
              .rounded(8)
              .bg(c.swatch)
              .border(active ? 2 : 1)
              .border_color(active ? postit.ink : c.border)
              .cursor_pointer()
              .tooltip(`Color de post-it: ${c.label}`)
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => onChangePostitColor?.(c.id, cx));
          }),
        ),
    );
}
