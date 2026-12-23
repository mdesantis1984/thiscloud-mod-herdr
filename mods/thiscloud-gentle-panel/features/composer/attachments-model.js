export const IMAGE_EXTENSIONS_LIST = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg"];
export const AUDIO_EXTENSIONS_LIST = [
  ".mp3",
  ".wav",
  ".m4a",
  ".ogg",
  ".oga",
  ".opus",
  ".flac",
  ".aac",
  ".wma",
  ".aiff",
  ".aif",
  ".amr",
  ".caf",
  ".mka",
  ".mp2",
  ".ac3",
  ".wv",
  ".m4b",
];
export const VIDEO_EXTENSIONS_LIST = [
  ".mp4",
  ".mkv",
  ".mov",
  ".webm",
  ".avi",
  ".m4v",
  ".flv",
  ".wmv",
  ".mpeg",
  ".mpg",
  ".3gp",
  ".ts",
  ".mts",
  ".m2ts",
  ".ogv",
];

const IMAGE_EXTENSIONS = new Set(IMAGE_EXTENSIONS_LIST);
const AUDIO_EXTENSIONS = new Set(AUDIO_EXTENSIONS_LIST);
const VIDEO_EXTENSIONS = new Set(VIDEO_EXTENSIONS_LIST);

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

export const ATTACH_MENU_OPTIONS = [
  {
    kind: "image",
    label: "Imagen",
    subtitle: "PNG, JPG, WebP, GIF, SVG",
    icon: "mods/thiscloud-gentle-panel/icons/image.svg",
  },
  {
    kind: "audio",
    label: "Audio",
    subtitle: "MP3, WAV, M4A, OGG, OPUS, FLAC…",
    icon: "mods/thiscloud-gentle-panel/icons/audio.svg",
  },
  {
    kind: "video",
    label: "Video",
    subtitle: "MP4, MKV, MOV, WebM, AVI…",
    icon: "mods/thiscloud-gentle-panel/icons/video.svg",
  },
];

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
  if (AUDIO_EXTENSIONS.has(ext)) return "audio";
  if (VIDEO_EXTENSIONS.has(ext)) return "video";
  return "document";
}

export function isSupportedAttachmentForKind(filePath, kind) {
  const ext = getExt(filePath);
  if (!ext) return false;
  if (kind === "image") return IMAGE_EXTENSIONS.has(ext);
  if (kind === "audio") return AUDIO_EXTENSIONS.has(ext);
  if (kind === "video") return VIDEO_EXTENSIONS.has(ext);
  return true;
}

export function isTranscribableAttachmentKind(kind) {
  return kind === "audio" || kind === "video";
}

function buildCaseInsensitiveGlobs(extensions) {
  const out = [];
  for (const ext of extensions) {
    out.push(`*${ext.toLowerCase()}`);
    out.push(`*${ext.toUpperCase()}`);
  }
  return out;
}

/**
 * Builds OS file-dialog filter descriptors for `zenity` and `kdialog` strictly restricted
 * to the supported extensions of the chosen attachment category (`image`, `audio`, `video`).
 */
export function buildFilteredFilePickerPlan(kind) {
  if (kind === "image") {
    const globs = buildCaseInsensitiveGlobs(IMAGE_EXTENSIONS_LIST);
    return {
      kind: "image",
      title: "Adjuntar imágenes",
      filterLabel: "Imágenes soportadas",
      extensions: IMAGE_EXTENSIONS_LIST.slice(),
      zenityFilter: `Imágenes soportadas | ${globs.join(" ")}`,
      kdialogFilter: `${globs.join(" ")}|Imágenes soportadas`,
    };
  }
  if (kind === "audio") {
    const globs = buildCaseInsensitiveGlobs(AUDIO_EXTENSIONS_LIST);
    return {
      kind: "audio",
      title: "Adjuntar audios para transcripción",
      filterLabel: "Audios soportados",
      extensions: AUDIO_EXTENSIONS_LIST.slice(),
      zenityFilter: `Audios soportados | ${globs.join(" ")}`,
      kdialogFilter: `${globs.join(" ")}|Audios soportados`,
    };
  }
  if (kind === "video") {
    const globs = buildCaseInsensitiveGlobs(VIDEO_EXTENSIONS_LIST);
    return {
      kind: "video",
      title: "Adjuntar videos para transcripción",
      filterLabel: "Videos soportados",
      extensions: VIDEO_EXTENSIONS_LIST.slice(),
      zenityFilter: `Videos soportados | ${globs.join(" ")}`,
      kdialogFilter: `${globs.join(" ")}|Videos soportados`,
    };
  }
  return {
    kind: "all",
    title: "Adjuntar archivos",
    filterLabel: "Todos los archivos",
    extensions: [],
    zenityFilter: "Todos los archivos | *",
    kdialogFilter: "*|Todos los archivos",
  };
}

export function inferImageMimeType(filePath, explicitMime = null) {
  if (typeof explicitMime === "string" && explicitMime.trim().startsWith("image/")) {
    return explicitMime.trim().toLowerCase();
  }
  return MIME_BY_EXT[getExt(filePath)] ?? "image/png";
}

/**
 * Assigns clean sequential 1-based labels per attachment kind (`Imagen 1`, `Audio 1`,
 * `Video 1`, `Doc 1`) so users can reference any attachment unambiguously by ID.
 */
export function renumberAttachments(list) {
  const items = Array.isArray(list) ? list : [];
  let imageIdx = 0;
  let audioIdx = 0;
  let videoIdx = 0;
  let docIdx = 0;
  return items.map((item) => {
    const kind =
      item?.kind === "image" || item?.kind === "audio" || item?.kind === "video"
        ? item.kind
        : "document";
    let index;
    let label;
    if (kind === "image") {
      imageIdx += 1;
      index = imageIdx;
      label = `Imagen ${index}`;
    } else if (kind === "audio") {
      audioIdx += 1;
      index = audioIdx;
      label = `Audio ${index}`;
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

    const kind =
      raw.kind === "image" || raw.kind === "audio" || raw.kind === "video" || raw.kind === "document"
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
 * Guards against spurious empty `change` resets emitted during `Popup` teardown right
 * after clicking remove on an image/audio/video attachment card.
 */
export function shouldRestoreClearedComposerText({
  nextText = "",
  preservedText = "",
  elapsedMs = Infinity,
  windowMs = 250,
} = {}) {
  if (typeof preservedText !== "string" || preservedText.length === 0) return false;
  if (typeof nextText !== "string" || nextText.length > 0) return false;
  if (typeof elapsedMs !== "number" || !Number.isFinite(elapsedMs) || elapsedMs < 0) return false;
  return elapsedMs <= windowMs;
}

/**
 * Formats user text + attachments into a multimodal submission payload.
 * - Images: sent as real binary `ImageContent` (ordered 1..N) AND mapped by exact ID (`Imagen N`).
 * - Audio: referenced by ID + path (`[Audio N]`) with native async transcription tool hint.
 * - Videos: referenced by ID + file URI/path (`[Video N]`) with native async transcription tool hint.
 * - Documents: referenced by full path (`[Doc N]`).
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
      hasTranscribableMedia: false,
    };
  }

  const manifestLines = [];
  const images = [];
  let hasTranscribableMedia = false;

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
    } else if (item.kind === "audio") {
      hasTranscribableMedia = true;
      const link = /^https?:\/\//i.test(item.sourcePath)
        ? item.sourcePath
        : `file://${item.sourcePath.startsWith("/") ? "" : "/"}${item.sourcePath}`;
      manifestLines.push(
        `- [${item.label}] ${item.name} — audio: ${link} (${item.sourcePath}) · transcripción nativa asíncrona: \`thiscloud_transcribe_media\``,
      );
    } else if (item.kind === "video") {
      hasTranscribableMedia = true;
      const link = /^https?:\/\//i.test(item.sourcePath)
        ? item.sourcePath
        : `file://${item.sourcePath.startsWith("/") ? "" : "/"}${item.sourcePath}`;
      manifestLines.push(
        `- [${item.label}] ${item.name} — enlace/ruta: ${link} (${item.sourcePath}) · transcripción nativa asíncrona: \`thiscloud_transcribe_media\``,
      );
    } else {
      manifestLines.push(`- [${item.label}] ${item.sourcePath}`);
    }
  }

  const header = images.length > 0
    ? "Adjuntos referenciados por ID (las imágenes adjuntas siguen exactamente este orden):"
    : "Adjuntos referenciados por ID:";

  const transcribeDirective = hasTranscribableMedia
    ? "\nNota para audio/video: si el usuario pide transcribir [Audio N] o [Video N], usá SIEMPRE la herramienta nativa `thiscloud_transcribe_media` (corre localmente en GPU en segundo plano con indicador de ETA en vivo en Herdr sin bloquear el diálogo; NO uses Read sobre archivos de audio/video)."
    : "";

  const prefix = `${header}\n${manifestLines.join("\n")}${transcribeDirective}`;
  const combinedText = cleanUserText
    ? `${prefix}\n\n${cleanUserText}`
    : `${prefix}\n\nAnalizá los adjuntos enviados.`;

  return {
    text: combinedText,
    images,
    hasAttachments: true,
    hasImages: images.length > 0,
    hasTranscribableMedia,
  };
}
