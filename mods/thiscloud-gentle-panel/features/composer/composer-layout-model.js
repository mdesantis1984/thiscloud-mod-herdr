/**
 * Pure domain model for Composer visual layout preferences & cross-platform paste splicing.
 *
 * Lets users configure from `Configuración → Apariencia → Composer y diseño`:
 * - Robot / Mascot position (`left` | `right` | `hidden`)
 * - Composer width & alignment (`full` | `center` | `left` | `right`)
 * - Input density / vertical rows (`compact` | `standard` | `tall`)
 */

export const COMPOSER_LAYOUT_SHARED_KEY = "thiscloud.composerLayoutPrefs.v1";
export const COMPOSER_LAYOUT_STORAGE_KEY = "thiscloud.composerLayoutPrefs.v1";
export const COMPOSER_OVERLAY_POPUP_SHARED_KEY = "thiscloud.composer.overlayPopupId.v1";

export const MASCOT_POSITION_OPTIONS = Object.freeze([
  { id: "left", label: "Izquierda", description: "Robot a la izquierda del cuadro de entrada" },
  { id: "right", label: "Derecha", description: "Robot a la derecha del cuadro de entrada" },
  { id: "hidden", label: "Sin robot", description: "Oculta el robot para maximizar el ancho útil" },
]);

export const COMPOSER_ALIGNMENT_OPTIONS = Object.freeze([
  { id: "full", label: "A lo largo (100 %)", description: "Ocupa todo el ancho disponible sin espacio muerto" },
  { id: "center", label: "Centrado", description: "Bloque centrado clásico (máx. 900 px)" },
  { id: "left", label: "Izquierda", description: "Alineado sobre el borde izquierdo" },
  { id: "right", label: "Derecha", description: "Alineado sobre el borde derecho" },
]);

export const COMPOSER_DENSITY_OPTIONS = Object.freeze([
  { id: "compact", label: "Compacto (2 filas)", description: "Caja compacta sin espacio vacío debajo del texto" },
  { id: "standard", label: "Estándar (3 filas)", description: "Equilibrio cómodo para prompts cortos y medianos" },
  { id: "tall", label: "Amplio (4 filas)", description: "Altura clásica más amplia para prompts largos" },
]);

export const DEFAULT_COMPOSER_LAYOUT_PREFS = Object.freeze({
  mascotPosition: "left",
  alignment: "center",
  density: "standard",
});

const VALID_MASCOT = new Set(["left", "right", "hidden"]);
const VALID_ALIGNMENT = new Set(["full", "center", "left", "right"]);
const VALID_DENSITY = new Set(["compact", "standard", "tall"]);

export function normalizeComposerLayoutPrefs(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const mascotPosition = VALID_MASCOT.has(src.mascotPosition)
    ? src.mascotPosition
    : DEFAULT_COMPOSER_LAYOUT_PREFS.mascotPosition;
  const alignment = VALID_ALIGNMENT.has(src.alignment)
    ? src.alignment
    : DEFAULT_COMPOSER_LAYOUT_PREFS.alignment;
  const density = VALID_DENSITY.has(src.density)
    ? src.density
    : DEFAULT_COMPOSER_LAYOUT_PREFS.density;
  return { mascotPosition, alignment, density };
}

export function loadComposerLayoutPrefs(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(COMPOSER_LAYOUT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_COMPOSER_LAYOUT_PREFS };
    return normalizeComposerLayoutPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_COMPOSER_LAYOUT_PREFS };
  }
}

export function saveComposerLayoutPrefs(prefs, storage = globalThis.localStorage) {
  const norm = normalizeComposerLayoutPrefs(prefs);
  try {
    storage?.setItem?.(COMPOSER_LAYOUT_STORAGE_KEY, JSON.stringify(norm));
  } catch {
    // Ignore storage quota/sandbox errors.
  }
  return norm;
}

export function resolveComposerShellLayout(prefs, { voiceActive = false } = {}) {
  const norm = normalizeComposerLayoutPrefs(prefs);
  const showMascot = norm.mascotPosition !== "hidden";
  const mascotSide = norm.mascotPosition === "right" ? "right" : "left";
  const maxWidth = norm.alignment === "full" ? null : 900;
  const justify =
    norm.alignment === "left"
      ? "start"
      : norm.alignment === "right"
        ? "end"
        : "center";
  const baseRows = norm.density === "compact" ? 2 : norm.density === "tall" ? 4 : 3;
  const effectiveRows = voiceActive ? Math.max(2, baseRows - 1) : baseRows;
  const minInputHeight = norm.density === "compact" ? 42 : norm.density === "tall" ? 76 : 58;
  return {
    ...norm,
    showMascot,
    mascotSide,
    maxWidth,
    justify,
    baseRows,
    effectiveRows,
    minInputHeight,
  };
}

/**
 * Pure helper that splices clipboard text into a composer buffer at the current
 * selection range, normalizing Windows CRLF (`\r\n`) to `\n`.
 */
export function applyComposerPasteText(currentText, selectionRange, clipboardText) {
  const base = typeof currentText === "string" ? currentText : "";
  const rawClip = typeof clipboardText === "string" ? clipboardText : "";
  if (!rawClip) {
    const end = base.length;
    return { nextText: base, nextCursor: end };
  }
  const normalizedClip = rawClip.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawStart = Number.isInteger(selectionRange?.start) ? selectionRange.start : base.length;
  const rawEnd = Number.isInteger(selectionRange?.end) ? selectionRange.end : rawStart;
  const start = Math.max(0, Math.min(base.length, Math.min(rawStart, rawEnd)));
  const end = Math.max(start, Math.min(base.length, Math.max(rawStart, rawEnd)));
  const nextText = `${base.slice(0, start)}${normalizedClip}${base.slice(end)}`;
  return {
    nextText,
    nextCursor: start + normalizedClip.length,
  };
}

/**
 * Determines whether the above-composer floating popup (autocomplete, attachments preview
 * strip, transcription banner) should be mounted. Yields cleanly whenever any composer
 * overlay popup (such as `Adjuntar archivo`, model picker, or permissions) is open so
 * attachment preview cards never overlap interactive menu items.
 */
export function shouldShowComposerAbovePopup({
  acOpen = false,
  hasAttachments = false,
  hasTranscriptionBanner = false,
  overlayPopupOpen = false,
} = {}) {
  if (overlayPopupOpen) return false;
  return Boolean(acOpen || hasAttachments || hasTranscriptionBanner);
}
