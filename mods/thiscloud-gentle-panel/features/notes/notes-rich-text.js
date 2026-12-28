/**
 * Pure rich-text parser, plain-text stripper, paste helper, and inline/block
 * formatting transforms for `Notas` in `thiscloud-gentle-panel`.
 */
import {
  DEFAULT_NOTE_FONT_COLOR,
  DEFAULT_NOTE_FONT_SIZE,
  NOTE_FONT_SIZES,
  normalizeNoteFontSize,
  sanitizeHexColor,
} from "./notes-palettes.js";

const FONT_SIZE_MAP = new Map(NOTE_FONT_SIZES.map((s) => [s.id, s]));

export function stripRichTextToPlain(content) {
  if (typeof content !== "string" || !content) return "";
  let out = content;
  // Strip color/size tags cleanly (outer and nested)
  for (let i = 0; i < 6; i += 1) {
    const next = out
      .replace(/\{color:#(?:[0-9a-f]{3}|[0-9a-f]{6})\}([\s\S]*?)\{\/color\}/gi, "$1")
      .replace(/\{size:(?:sm|md|lg|xl)\}([\s\S]*?)\{\/size\}/gi, "$1")
      .replace(/\*\*([^*\n][\s\S]*?)\*\*/g, "$1")
      .replace(/__([^_\n][\s\S]*?)__/g, "$1")
      .replace(/~~([^~\n][\s\S]*?)~~/g, "$1")
      .replace(/\*([^*\n]+)\*/g, "$1");
    if (next === out) break;
    out = next;
  }
  return out;
}


export function hasRichMarkup(content) {
  if (typeof content !== "string" || !content) return false;
  return (
    /\{color:#(?:[0-9a-f]{3}|[0-9a-f]{6})\}[\s\S]*?\{\/color\}/i.test(content)
    || /\{size:(?:sm|md|lg|xl)\}[\s\S]*?\{\/size\}/i.test(content)
    || /\*\*[^*\n]+?\*\*/.test(content)
    || /__[^_\n]+?__/.test(content)
    || /~~[^~\n]+?~~/.test(content)
    || /(?:^|[^*])\*[^*\n]+?\*(?:[^*]|$)/.test(content)
    || /^\s*(?:[-*•]|\d+[.)])\s+/m.test(content)
  );
}

export function pasteTextIntoNote(rawText, rawRange, clipboardText, { isEditing = false } = {}) {
  const text = typeof rawText === "string" ? rawText : "";
  const clip = typeof clipboardText === "string" ? clipboardText.replace(/\r\n/g, "\n") : "";
  if (!clip) {
    const end = text.length;
    return {
      changed: false,
      text,
      range: rawRange ? clampRange(text, rawRange) : { start: end, end },
    };
  }

  if (isEditing) {
    const { start, end } = clampRange(text, rawRange);
    const nextText = text.slice(0, start) + clip + text.slice(end);
    const cursor = start + clip.length;
    return {
      changed: true,
      text: nextText,
      range: { start: cursor, end: cursor },
    };
  }

  const nextText = text.length > 0 ? `${text}\n${clip}` : clip;
  const cursor = nextText.length;
  return {
    changed: true,
    text: nextText,
    range: { start: cursor, end: cursor },
  };
}

/**
 * Recursive descent inline parser supporting nested:
 * - `**bold**`
 * - `*italic*`
 * - `__underline__`
 * - `~~strike~~`
 * - `{color:#rrggbb}...{/color}`
 * - `{size:sm|md|lg|xl}...{/size}`
 *
 * Unclosed or malformed markers safely fall back to literal text.
 */
function parseInlineSpans(line, baseStyle, depth = 0) {
  if (!line) return [];
  if (depth > 8) {
    return [{ ...baseStyle, text: line }];
  }

  const spans = [];
  let buf = "";
  let i = 0;

  const flush = () => {
    if (!buf) return;
    spans.push({ ...baseStyle, text: buf });
    buf = "";
  };

  const findClosingTag = (str, startIdx, openPrefix, closeTag) => {
    let nesting = 1;
    let cursor = startIdx;
    while (cursor < str.length) {
      const nextClose = str.indexOf(closeTag, cursor);
      if (nextClose === -1) return -1;
      const nextOpen = str.indexOf(openPrefix, cursor);
      if (nextOpen !== -1 && nextOpen < nextClose) {
        nesting += 1;
        cursor = nextOpen + openPrefix.length;
      } else {
        nesting -= 1;
        if (nesting === 0) return nextClose;
        cursor = nextClose + closeTag.length;
      }
    }
    return -1;
  };

  while (i < line.length) {
    // 1. {color:#hex}...{/color}
    if (line.startsWith("{color:", i)) {
      const braceEnd = line.indexOf("}", i + 7);
      if (braceEnd !== -1) {
        const rawColor = line.slice(i + 7, braceEnd);
        const closeIdx = findClosingTag(line, braceEnd + 1, "{color:", "{/color}");
        if (closeIdx !== -1) {
          const validHex = sanitizeHexColor(rawColor);
          if (validHex) {
            flush();
            const inner = line.slice(braceEnd + 1, closeIdx);
            spans.push(...parseInlineSpans(inner, { ...baseStyle, color: validHex }, depth + 1));
            i = closeIdx + "{/color}".length;
            continue;
          }
          // Invalid color hex: strip unsafe tag wrapper and keep inner text safe
          flush();
          const inner = line.slice(braceEnd + 1, closeIdx);
          spans.push(...parseInlineSpans(inner, baseStyle, depth + 1));
          i = closeIdx + "{/color}".length;
          continue;
        }
      }
    }

    // 2. {size:sm|md|lg|xl}...{/size}
    if (line.startsWith("{size:", i)) {
      const braceEnd = line.indexOf("}", i + 6);
      if (braceEnd !== -1) {
        const rawSize = line.slice(i + 6, braceEnd).trim();
        const closeIdx = findClosingTag(line, braceEnd + 1, "{size:", "{/size}");
        if (closeIdx !== -1 && FONT_SIZE_MAP.has(rawSize)) {
          flush();
          const inner = line.slice(braceEnd + 1, closeIdx);
          spans.push(...parseInlineSpans(inner, { ...baseStyle, size: rawSize }, depth + 1));
          i = closeIdx + "{/size}".length;
          continue;
        }
      }
    }

    // 3. **bold**
    if (line.startsWith("**", i)) {
      const closeIdx = line.indexOf("**", i + 2);
      if (closeIdx > i + 2) {
        flush();
        const inner = line.slice(i + 2, closeIdx);
        spans.push(...parseInlineSpans(inner, { ...baseStyle, bold: true }, depth + 1));
        i = closeIdx + 2;
        continue;
      }
    }

    // 4. __underline__
    if (line.startsWith("__", i)) {
      const closeIdx = line.indexOf("__", i + 2);
      if (closeIdx > i + 2) {
        flush();
        const inner = line.slice(i + 2, closeIdx);
        spans.push(...parseInlineSpans(inner, { ...baseStyle, underline: true }, depth + 1));
        i = closeIdx + 2;
        continue;
      }
    }

    // 5. ~~strikethrough~~
    if (line.startsWith("~~", i)) {
      const closeIdx = line.indexOf("~~", i + 2);
      if (closeIdx > i + 2) {
        flush();
        const inner = line.slice(i + 2, closeIdx);
        spans.push(...parseInlineSpans(inner, { ...baseStyle, strike: true }, depth + 1));
        i = closeIdx + 2;
        continue;
      }
    }

    // 6. *italic* (avoid matching ** which was handled above)
    if (line[i] === "*" && line[i + 1] !== "*") {
      const closeIdx = line.indexOf("*", i + 1);
      if (closeIdx > i + 1 && line[closeIdx + 1] !== "*") {
        flush();
        const inner = line.slice(i + 1, closeIdx);
        spans.push(...parseInlineSpans(inner, { ...baseStyle, italic: true }, depth + 1));
        i = closeIdx + 1;
        continue;
      }
    }

    buf += line[i];
    i += 1;
  }

  flush();
  return mergeAdjacentSpans(spans);
}

function mergeAdjacentSpans(spans) {
  const merged = [];
  for (const span of spans) {
    if (!span || !span.text) continue;
    const prev = merged[merged.length - 1];
    if (
      prev
      && prev.bold === span.bold
      && prev.italic === span.italic
      && prev.underline === span.underline
      && prev.strike === span.strike
      && prev.color === span.color
      && prev.size === span.size
    ) {
      prev.text += span.text;
    } else {
      merged.push({ ...span });
    }
  }
  return merged;
}

export function parseNoteRichBlocks(content, { defaultSize = DEFAULT_NOTE_FONT_SIZE, defaultColor = DEFAULT_NOTE_FONT_COLOR } = {}) {
  const text = typeof content === "string" ? content.replace(/\r\n/g, "\n") : "";
  if (!text) return [];

  const normSize = normalizeNoteFontSize(defaultSize);
  const normColor = defaultColor && defaultColor !== "auto" ? sanitizeHexColor(defaultColor) : null;
  const baseStyle = {
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    color: normColor,
    size: normSize,
  };

  const lines = text.split("\n");
  return lines.map((rawLine) => {
    if (!rawLine.trim()) {
      return { kind: "spacer", spans: [] };
    }

    const bulletMatch = rawLine.match(/^(\s*)(?:[-*•])\s+(.*)$/);
    if (bulletMatch) {
      const indent = Math.min(3, Math.floor(bulletMatch[1].length / 2));
      return {
        kind: "bullet",
        indent,
        marker: "•",
        spans: parseInlineSpans(bulletMatch[2], baseStyle),
      };
    }

    const orderedMatch = rawLine.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
    if (orderedMatch) {
      const indent = Math.min(3, Math.floor(orderedMatch[1].length / 2));
      return {
        kind: "ordered",
        indent,
        marker: `${orderedMatch[2]}.`,
        spans: parseInlineSpans(orderedMatch[3], baseStyle),
      };
    }

    return {
      kind: "paragraph",
      indent: 0,
      spans: parseInlineSpans(rawLine, baseStyle),
    };
  });
}

function clampRange(text, range) {
  const len = text.length;
  const rawStart = Number.isFinite(Number(range?.start)) ? Number(range.start) : len;
  const rawEnd = Number.isFinite(Number(range?.end)) ? Number(range.end) : rawStart;
  const start = Math.max(0, Math.min(len, Math.min(rawStart, rawEnd)));
  const end = Math.max(start, Math.min(len, Math.max(rawStart, rawEnd)));
  return { start, end };
}

const SYMMETRIC_MARKERS = {
  bold: "**",
  italic: "*",
  underline: "__",
  strike: "~~",
};

/**
 * Applies or toggles inline formatting on `(text, range)`.
 * Returns `{ text, range, appliedToNoteDefault?: boolean }`.
 */
export function applyInlineFormat(rawText, rawRange, format = {}) {
  const text = typeof rawText === "string" ? rawText : "";
  const { start, end } = clampRange(text, rawRange);
  const kind = format?.kind;

  if (kind in SYMMETRIC_MARKERS) {
    const marker = SYMMETRIC_MARKERS[kind];
    const mLen = marker.length;
    const selected = text.slice(start, end);

    // Case 1: markers are immediately outside selection (e.g. `**[selected]**`)
    if (
      start >= mLen
      && end + mLen <= text.length
      && text.slice(start - mLen, start) === marker
      && text.slice(end, end + mLen) === marker
    ) {
      const nextText = text.slice(0, start - mLen) + selected + text.slice(end + mLen);
      return {
        text: nextText,
        range: { start: start - mLen, end: end - mLen },
      };
    }

    // Case 2: markers are inside selection (e.g. `[**selected**]`)
    if (selected.length >= mLen * 2 && selected.startsWith(marker) && selected.endsWith(marker)) {
      const inner = selected.slice(mLen, selected.length - mLen);
      const nextText = text.slice(0, start) + inner + text.slice(end);
      return {
        text: nextText,
        range: { start, end: start + inner.length },
      };
    }

    // Case 3: wrap selection (or insert empty marker pair centered on cursor)
    const nextText = text.slice(0, start) + marker + selected + marker + text.slice(end);
    return {
      text: nextText,
      range: { start: start + mLen, end: end + mLen },
    };
  }

  if (kind === "color" || kind === "size") {
    const isColor = kind === "color";
    const closeTag = isColor ? "{/color}" : "{/size}";
    const openRe = isColor
      ? /^\{color:#(?:[0-9a-f]{3}|[0-9a-f]{6})\}$/i
      : /^\{size:(?:sm|md|lg|xl)\}$/i;
    const trailingOpenRe = isColor
      ? /\{color:#(?:[0-9a-f]{3}|[0-9a-f]{6})\}$/i
      : /\{size:(?:sm|md|lg|xl)\}$/i;
    const fullWrapRe = isColor
      ? /^\{color:#(?:[0-9a-f]{3}|[0-9a-f]{6})\}([\s\S]*)\{\/color\}$/i
      : /^\{size:(?:sm|md|lg|xl)\}([\s\S]*)\{\/size\}$/i;

    const cleanVal = isColor
      ? (format.value === "auto" || !format.value ? null : sanitizeHexColor(format.value))
      : (FONT_SIZE_MAP.has(format.value) ? format.value : null);

    // Strip existing outer tag immediately surrounding or inside selection
    let baseStart = start;
    let baseEnd = end;
    let inner = text.slice(start, end);

    const before = text.slice(0, start);
    const after = text.slice(end);
    const outerMatch = before.match(trailingOpenRe);
    if (outerMatch && after.startsWith(closeTag)) {
      baseStart = start - outerMatch[0].length;
      baseEnd = end + closeTag.length;
    } else {
      const innerMatch = inner.match(fullWrapRe);
      if (innerMatch && openRe.test(inner.slice(0, inner.indexOf("}") + 1))) {
        inner = innerMatch[1];
      }
    }

    if (!cleanVal) {
      const nextText = text.slice(0, baseStart) + inner + text.slice(baseEnd);
      return {
        text: nextText,
        range: { start: baseStart, end: baseStart + inner.length },
      };
    }

    const openTag = isColor ? `{color:${cleanVal}}` : `{size:${cleanVal}}`;
    const nextText = text.slice(0, baseStart) + openTag + inner + closeTag + text.slice(baseEnd);
    return {
      text: nextText,
      range: { start: baseStart + openTag.length, end: baseStart + openTag.length + inner.length },
    };
  }

  return { text, range: { start, end } };
}

/**
 * Toggles bullet (`- `) or ordered (`1. `, `2. `) prefixes across every line
 * touched by `range`.
 */
export function applyBlockListFormat(rawText, rawRange, kind = "bullet") {
  const text = typeof rawText === "string" ? rawText : "";
  const { start, end } = clampRange(text, rawRange);

  if (!text) {
    const prefix = kind === "ordered" ? "1. " : "- ";
    return { text: prefix, range: { start: prefix.length, end: prefix.length } };
  }

  const lineStart = text.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const nextNewline = text.indexOf("\n", end);
  const lineEnd = nextNewline === -1 ? text.length : nextNewline;

  const block = text.slice(lineStart, lineEnd);
  const lines = block.split("\n");

  const bulletRe = /^(\s*)(?:[-*•])\s+/;
  const orderedRe = /^(\s*)\d+[.)]\s+/;

  const nonEmptyLines = lines.filter((l) => l.trim().length > 0);
  const targetLines = nonEmptyLines.length > 0 ? nonEmptyLines : lines;

  let transformed;
  if (kind === "ordered") {
    const allOrdered = targetLines.every((l) => orderedRe.test(l));
    let n = 1;
    transformed = lines.map((line) => {
      if (allOrdered) return line.replace(orderedRe, "$1");
      if (!line.trim() && nonEmptyLines.length > 0) return line;
      const cleaned = line.replace(bulletRe, "$1").replace(orderedRe, "$1");
      const indentMatch = cleaned.match(/^(\s*)(.*)$/);
      const prefix = `${indentMatch[1]}${n}. ${indentMatch[2]}`;
      n += 1;
      return prefix;
    });
  } else {
    const allBullet = targetLines.every((l) => bulletRe.test(l));
    transformed = lines.map((line) => {
      if (allBullet) return line.replace(bulletRe, "$1");
      if (!line.trim() && nonEmptyLines.length > 0) return line;
      const cleaned = line.replace(orderedRe, "$1").replace(bulletRe, "$1");
      const indentMatch = cleaned.match(/^(\s*)(.*)$/);
      return `${indentMatch[1]}- ${indentMatch[2]}`;
    });
  }

  const nextBlock = transformed.join("\n");
  const nextText = text.slice(0, lineStart) + nextBlock + text.slice(lineEnd);
  const nextEnd = lineStart + nextBlock.length;
  return {
    text: nextText,
    range: start === end ? { start: nextEnd, end: nextEnd } : { start: lineStart, end: nextEnd },
  };
}
