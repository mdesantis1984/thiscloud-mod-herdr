/**
 * Pure model, classification, aspect-ratio image fitting, and deterministic
 * source formatter helpers for the floating File Viewer (`thiscloud-file-viewer`).
 */

export const MAX_VIEWER_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MiB
export const MAX_VIEWER_TEXT_BYTES = 512 * 1024; // 512 KiB
export const FILE_VIEWER_SOFT_WRAP_STORAGE_KEY = "thiscloud.fileViewer.softWrap.v1";

const RASTER_IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".ico"]);
const MARKDOWN_EXTS = new Set([".md", ".mdx", ".markdown"]);
const HTML_EXTS = new Set([".html", ".htm"]);
const XML_EXTS = new Set([".xml", ".svg", ".xaml", ".csproj", ".fsproj", ".vbproj", ".props", ".targets", ".plist", ".plist"]);
const BRACE_LANGUAGES = new Set([
  "javascript",
  "typescript",
  "tsx",
  "jsx",
  "css",
  "scss",
  "less",
  "rust",
  "go",
  "c",
  "cpp",
  "csharp",
  "java",
  "kotlin",
  "swift",
  "php",
  "dart",
]);
const HTML_VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

export const IMAGE_ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

function extractExt(relPath) {
  const clean = typeof relPath === "string" ? relPath.trim() : "";
  const base = clean.split("/").pop() || clean;
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot).toLowerCase();
}

/**
 * Classifies a file path into viewer capabilities (`image`, `svg`, `markdown`, `html`, `code`).
 */
export function classifyViewerFile(relPath) {
  const ext = extractExt(relPath);
  const formatLabel = ext ? ext.slice(1).toUpperCase() : "TXT";

  if (RASTER_IMAGE_EXTS.has(ext)) {
    return {
      kind: "image",
      ext,
      formatLabel: ext === ".jpeg" ? "JPEG" : formatLabel,
      canPreview: true,
      canEdit: false,
      defaultMode: "preview",
      maxBytes: MAX_VIEWER_IMAGE_BYTES,
    };
  }
  if (ext === ".svg") {
    return {
      kind: "svg",
      ext,
      formatLabel: "SVG",
      canPreview: true,
      canEdit: true,
      defaultMode: "preview",
      maxBytes: MAX_VIEWER_TEXT_BYTES,
    };
  }
  if (MARKDOWN_EXTS.has(ext)) {
    return {
      kind: "markdown",
      ext,
      formatLabel: "MD",
      canPreview: true,
      canEdit: true,
      defaultMode: "preview",
      maxBytes: MAX_VIEWER_TEXT_BYTES,
    };
  }
  if (HTML_EXTS.has(ext)) {
    return {
      kind: "html",
      ext,
      formatLabel: "HTML",
      canPreview: true,
      canEdit: true,
      defaultMode: "raw",
      maxBytes: MAX_VIEWER_TEXT_BYTES,
    };
  }
  return {
    kind: "code",
    ext,
    formatLabel,
    canPreview: false,
    canEdit: true,
    defaultMode: "raw",
    maxBytes: MAX_VIEWER_TEXT_BYTES,
  };
}

/**
 * Computes exact rendered pixel dimensions for `image(...)` while preserving
 * native aspect ratio under `"fit"` (never upscaling past 100%) or `"custom"` zoom.
 */
export function computeFittedImageSize({
  imageWidth,
  imageHeight,
  viewportWidth,
  viewportHeight,
  zoomMode = "fit",
  zoomFactor = 1,
}) {
  const vpW = Math.max(120, Number(viewportWidth) || 640);
  const vpH = Math.max(120, Number(viewportHeight) || 440);
  const clampedZoom = Math.min(4, Math.max(0.25, Number(zoomFactor) || 1));
  const imgW = Number(imageWidth);
  const imgH = Number(imageHeight);

  if (!Number.isFinite(imgW) || !Number.isFinite(imgH) || imgW <= 0 || imgH <= 0) {
    const base = Math.round(Math.min(vpW, vpH) * 0.85);
    const side = zoomMode === "fit" ? base : Math.max(64, Math.round(base * clampedZoom));
    return { width: side, height: side, effectiveZoom: zoomMode === "fit" ? 1 : clampedZoom };
  }

  if (zoomMode === "fit") {
    const scale = Math.min(1, vpW / imgW, vpH / imgH);
    return {
      width: Math.max(1, Math.round(imgW * scale)),
      height: Math.max(1, Math.round(imgH * scale)),
      effectiveZoom: scale,
    };
  }

  return {
    width: Math.max(1, Math.round(imgW * clampedZoom)),
    height: Math.max(1, Math.round(imgH * clampedZoom)),
    effectiveZoom: clampedZoom,
  };
}

export function nextImageZoomFactor(current, direction) {
  const cur = Number.isFinite(Number(current)) && Number(current) > 0 ? Number(current) : 1;
  if (direction === "in") {
    for (const step of IMAGE_ZOOM_STEPS) {
      if (step > cur + 0.01) return step;
    }
    return IMAGE_ZOOM_STEPS[IMAGE_ZOOM_STEPS.length - 1];
  }
  for (let i = IMAGE_ZOOM_STEPS.length - 1; i >= 0; i -= 1) {
    if (IMAGE_ZOOM_STEPS[i] < cur - 0.01) return IMAGE_ZOOM_STEPS[i];
  }
  return IMAGE_ZOOM_STEPS[0];
}

function normalizeEol(text) {
  return String(text ?? "").replace(/\r\n?/g, "\n");
}

function finalizeFormatted(original, formatted) {
  const out = formatted.endsWith("\n") ? formatted : `${formatted}\n`;
  return { ok: true, text: out, changed: out !== original };
}

function formatJsonSource(text) {
  const normalized = normalizeEol(text);
  try {
    const parsed = JSON.parse(normalized);
    return finalizeFormatted(text, `${JSON.stringify(parsed, null, 2)}\n`);
  } catch (err) {
    const detail = String(err?.message ?? err ?? "sintaxis inválida").split("\n")[0].slice(0, 90);
    return { ok: false, error: `JSON inválido: ${detail}` };
  }
}

function formatXmlLikeSource(text, isHtml = false) {
  const normalized = normalizeEol(text).trim();
  if (!normalized) return { ok: true, text: "", changed: text !== "" };

  // Split tightly packed tags onto separate lines while keeping short <tag>text</tag> inline.
  const expanded = normalized.replace(/>\s*</g, ">\n<");
  const rawLines = expanded.split("\n");
  const out = [];
  let depth = 0;

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) {
      if (out.length > 0 && out[out.length - 1] !== "") out.push("");
      continue;
    }

    const isClosing = /^<\//.test(line);
    const isCommentOrDecl = /^<!--/.test(line) || /^<![A-Za-z]/.test(line) || /^<\?/.test(line);
    const isSelfClosing = /\/>$/.test(line);
    const inlinePair = /^<([A-Za-z][\w:-]*)(?:\s[^>]*)?>[^<]*<\/\1>$/.test(line);
    const openMatch = line.match(/^<([A-Za-z][\w:-]*)(?:\s[^>]*)?>$/);
    const isVoidTag = Boolean(isHtml && openMatch && HTML_VOID_TAGS.has(openMatch[1].toLowerCase()));

    if (isClosing) {
      depth = Math.max(0, depth - 1);
    }

    out.push(`${"  ".repeat(depth)}${line}`);

    if (!isClosing && !isCommentOrDecl && !isSelfClosing && !inlinePair && !isVoidTag && openMatch) {
      depth += 1;
    }
  }

  return finalizeFormatted(text, out.join("\n"));
}

/**
 * Strips strings, template literals, and comments from a single line of brace-delimited
 * code while carrying multi-line block-comment state across lines.
 */
function stripCodeStringsAndComments(line, state) {
  let clean = "";
  let i = 0;
  let inBlockComment = state.inBlockComment;
  let quote = null;

  while (i < line.length) {
    const ch = line[i];
    const next = line[i + 1];

    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }

    if (quote) {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "/" && next === "/") {
      break;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      i += 1;
      continue;
    }

    clean += ch;
    i += 1;
  }

  state.inBlockComment = inBlockComment;
  return clean;
}

function formatBraceLanguageSource(text) {
  const lines = normalizeEol(text).split("\n");
  const out = [];
  let depth = 0;
  const scanState = { inBlockComment: false };
  let prevBlank = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (out.length > 0 && !prevBlank) {
        out.push("");
        prevBlank = true;
      }
      continue;
    }
    prevBlank = false;

    const wasInBlockComment = scanState.inBlockComment;
    const codeOnly = stripCodeStringsAndComments(trimmed, scanState).trim();

    let leadingClosers = 0;
    for (let i = 0; i < codeOnly.length; i += 1) {
      const ch = codeOnly[i];
      if (ch === "}" || ch === "]" || ch === ")") {
        leadingClosers += 1;
      } else {
        break;
      }
    }

    const lineDepth = Math.max(0, depth - leadingClosers);
    const commentPrefix = wasInBlockComment && trimmed.startsWith("*") ? " " : "";
    out.push(`${"  ".repeat(lineDepth)}${commentPrefix}${trimmed}`);

    let opens = 0;
    let closes = 0;
    for (let i = 0; i < codeOnly.length; i += 1) {
      const ch = codeOnly[i];
      if (ch === "{" || ch === "[" || ch === "(") opens += 1;
      else if (ch === "}" || ch === "]" || ch === ")") closes += 1;
    }
    depth = Math.max(0, depth + opens - closes);
  }

  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return finalizeFormatted(text, out.join("\n"));
}

function formatMarkdownSource(text) {
  const lines = normalizeEol(text).split("\n");
  const out = [];
  let inFence = false;
  let blankRun = 0;

  for (const rawLine of lines) {
    const expandedTabs = rawLine.replace(/\t/g, "  ");
    if (/^\s*(`{3,}|~{3,})/.test(expandedTabs)) {
      inFence = !inFence;
      blankRun = 0;
      out.push(expandedTabs.replace(/[ \t]+$/, ""));
      continue;
    }

    if (inFence) {
      out.push(expandedTabs.replace(/[ \t]+$/, ""));
      continue;
    }

    // Preserve intentional Markdown two-space hard line break when line ends with >= 2 spaces
    const hasHardBreak = / {2}$/.test(expandedTabs) && !/ {3,}$/.test(expandedTabs);
    let line = expandedTabs.replace(/[ \t]+$/, "");
    if (!line) {
      blankRun += 1;
      if (out.length > 0 && blankRun <= 1) out.push("");
      continue;
    }
    blankRun = 0;

    // Normalize missing space after ATX heading hashes (`##Title` -> `## Title`)
    line = line.replace(/^(#{1,6})([^#\s])/, "$1 $2");
    if (hasHardBreak) line = `${line}  `;
    out.push(line);
  }

  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return finalizeFormatted(text, out.join("\n"));
}

function formatGenericTextSource(text) {
  const lines = normalizeEol(text).split("\n");
  const out = [];
  let blankRun = 0;
  for (const rawLine of lines) {
    const cleaned = rawLine.replace(/[ \t]+$/, "");
    if (!cleaned) {
      blankRun += 1;
      if (out.length > 0 && blankRun <= 1) out.push("");
      continue;
    }
    blankRun = 0;
    out.push(cleaned);
  }
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return finalizeFormatted(text, out.join("\n"));
}

/**
 * Formats / indents source text deterministically without external tool dependencies.
 */
export function formatSourceText(text, language = "", relPath = "") {
  if (typeof text !== "string") return { ok: false, error: "Contenido no disponible." };
  const lang = String(language ?? "").trim().toLowerCase();
  const ext = extractExt(relPath);

  if (lang === "json" || ext === ".json") {
    return formatJsonSource(text);
  }
  if (lang === "html" || HTML_EXTS.has(ext)) {
    return formatXmlLikeSource(text, true);
  }
  if (lang === "xml" || lang === "svg" || XML_EXTS.has(ext)) {
    return formatXmlLikeSource(text, false);
  }
  if (lang === "markdown" || lang === "md" || MARKDOWN_EXTS.has(ext)) {
    return formatMarkdownSource(text);
  }
  if (BRACE_LANGUAGES.has(lang)) {
    return formatBraceLanguageSource(text);
  }
  return formatGenericTextSource(text);
}
