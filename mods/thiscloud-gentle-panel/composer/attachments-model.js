const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg"]);
const VIDEO_EXTENSIONS = new Set([".mp4", ".mkv", ".mov", ".webm", ".avi", ".m4v", ".flv", ".wmv", ".mpeg", ".mpg"]);

const MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
};

export const MAX_COMPOSER_ATTACHMENTS = 12;

function getExt(filePath) {
  if (typeof filePath !== "string") return "";
  const clean = filePath.split("?")[0].split("#")[0];
  const dot = clean.lastIndexOf(".");
  const slash = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  if (dot <= slash || dot < 0) return "";
  return clean.slice(dot).toLowerCase();
}

export function basenameOfPath(filePath) {
  if (typeof filePath !== "string" || !filePath.trim()) return "archivo";
  const clean = filePath.replace(/[\\/]+$/, "");
  const idx = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  return idx >= 0 ? clean.slice(idx + 1) || "archivo" : clean;
}

export function classifyAttachmentPath(filePath) {
  const ext = getExt(filePath);
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (VIDEO_EXTENSIONS.has(ext)) return "video";
  return "document";
}

export function inferImageMimeType(filePath, explicitMime = null) {
  if (typeof explicitMime === "string" && explicitMime.trim().startsWith("image/")) {
    return explicitMime.trim().toLowerCase();
  }
  return MIME_BY_EXT[getExt(filePath)] ?? "image/png";
}

/**
 * Assigns clean sequential 1-based labels per attachment kind (`Imagen 1`, `Imagen 2`...,
 * `Doc 1`..., `Video 1`...) so users can reference any attachment unambiguously by ID.
 */
export function renumberAttachments(list) {
  const items = Array.isArray(list) ? list : [];
  let imageIdx = 0;
  let docIdx = 0;
  let videoIdx = 0;
  return items.map((item) => {
    const kind = item?.kind === "image" || item?.kind === "video" ? item.kind : "document";
    let index;
    let label;
    if (kind === "image") {
      imageIdx += 1;
      index = imageIdx;
      label = `Imagen ${index}`;
    } else if (kind === "video") {
      videoIdx += 1;
      index = videoIdx;
      label = `Video ${index}`;
    } else {
      docIdx += 1;
      index = docIdx;
      label = `Doc ${index}`;
    }
    return {
      ...item,
      kind,
      index,
      label,
    };
  });
}

/**
 * Appends new attachments (deduplicating identical file paths) up to `MAX_COMPOSER_ATTACHMENTS`
 * and renumbers all tags sequentially.
 */
export function appendComposerAttachments(existing, incoming, { maxCount = MAX_COMPOSER_ATTACHMENTS } = {}) {
  const base = Array.isArray(existing) ? existing.slice() : [];
  const seenPaths = new Set(
    base
      .map((item) => (typeof item?.sourcePath === "string" ? item.sourcePath : item?.path))
      .filter(Boolean),
  );

  for (const raw of Array.isArray(incoming) ? incoming : []) {
    if (base.length >= maxCount) break;
    if (!raw || typeof raw !== "object") continue;
    const sourcePath = typeof raw.sourcePath === "string" && raw.sourcePath.trim()
      ? raw.sourcePath.trim()
      : typeof raw.path === "string" && raw.path.trim()
        ? raw.path.trim()
        : "";
    if (!sourcePath) continue;
    if (!raw.fromClipboard && seenPaths.has(sourcePath)) continue;
    seenPaths.add(sourcePath);

    const kind = raw.kind === "image" || raw.kind === "video" || raw.kind === "document"
      ? raw.kind
      : classifyAttachmentPath(sourcePath);
    const name = typeof raw.name === "string" && raw.name.trim()
      ? raw.name.trim()
      : basenameOfPath(sourcePath);
    const uid = typeof raw.uid === "string" && raw.uid.trim()
      ? raw.uid.trim()
      : `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

    base.push({
      uid,
      kind,
      name,
      sourcePath,
      previewRelPath: typeof raw.previewRelPath === "string" && raw.previewRelPath.trim()
        ? raw.previewRelPath.trim()
        : null,
      stagedAbsPath: typeof raw.stagedAbsPath === "string" && raw.stagedAbsPath.trim()
        ? raw.stagedAbsPath.trim()
        : null,
      mimeType: kind === "image" ? inferImageMimeType(sourcePath, raw.mimeType) : null,
      fromClipboard: Boolean(raw.fromClipboard),
    });
  }

  return renumberAttachments(base);
}

export function removeComposerAttachment(existing, uid) {
  if (!Array.isArray(existing) || !uid) return renumberAttachments(existing ?? []);
  return renumberAttachments(existing.filter((item) => item?.uid !== uid));
}

/**
 * Formats user text + attachments into a multimodal submission payload.
 * - Images: sent as real binary `ImageContent` (ordered 1..N) AND mapped by exact ID (`Imagen N`)
 *   in the prompt so references like "Imagen 1" are 100% unambiguous to the agent.
 * - Documents: referenced by full path (`[Doc N: /abs/path]`).
 * - Videos: referenced as hyperlink / file address (`[Video N: /abs/path-or-url]`).
 */
export function buildPromptWithAttachments(userText, attachments) {
  const cleanUserText = typeof userText === "string" ? userText.trim() : "";
  const numbered = renumberAttachments(attachments);

  if (numbered.length === 0) {
    return {
      text: cleanUserText,
      images: [],
      hasAttachments: false,
      hasImages: false,
    };
  }

  const manifestLines = [];
  const images = [];

  for (const item of numbered) {
    if (item.kind === "image") {
      const readPath = item.stagedAbsPath || item.sourcePath;
      const originLabel = item.fromClipboard ? `${item.name} (portapapeles)` : item.sourcePath;
      manifestLines.push(`- [${item.label}] ${originLabel}`);
      images.push({
        id: item.label,
        name: item.name,
        path: readPath,
        mimeType: item.mimeType || "image/png",
      });
    } else if (item.kind === "video") {
      const link = /^https?:\/\//i.test(item.sourcePath)
        ? item.sourcePath
        : `file://${item.sourcePath.startsWith("/") ? "" : "/"}${item.sourcePath}`;
      manifestLines.push(`- [${item.label}] ${item.name} — enlace/ruta: ${link} (${item.sourcePath})`);
    } else {
      manifestLines.push(`- [${item.label}] ${item.sourcePath}`);
    }
  }

  const header = images.length > 0
    ? "Adjuntos referenciados por ID (las imágenes adjuntas siguen exactamente este orden):"
    : "Adjuntos referenciados por ID:";

  const prefix = `${header}\n${manifestLines.join("\n")}`;
  const combinedText = cleanUserText
    ? `${prefix}\n\n${cleanUserText}`
    : `${prefix}\n\nAnalizá los adjuntos enviados.`;

  return {
    text: combinedText,
    images,
    hasAttachments: true,
    hasImages: images.length > 0,
  };
}
