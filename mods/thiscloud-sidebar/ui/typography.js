/**
 * Self-contained live typography resolver for `thiscloud-sidebar`.
 *
 * Reads the shared typography preference published by `thiscloud-gentle-panel`
 * (`thiscloud.typographyPrefs.v1`) with fallback to Herdr's `settings()`.
 */

export const TYPOGRAPHY_PREFS_SHARED_KEY = "thiscloud.typographyPrefs.v1";

const UI_FONT_MIN = 10;
const UI_FONT_MAX = 20;
const UI_FONT_DEFAULT = 13;

function clampUiFontSize(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return UI_FONT_DEFAULT;
  return Math.max(UI_FONT_MIN, Math.min(UI_FONT_MAX, Math.round(n)));
}

function normalizeFontName(name) {
  if (typeof name !== "string") return null;
  const clean = name.trim();
  if (!clean || clean.length > 100) return null;
  return clean;
}

export function scaleSidebarFontSize(basePx, uiFontSize = UI_FONT_DEFAULT, min = 8) {
  const base = Number(basePx);
  const clamped = clampUiFontSize(uiFontSize);
  if (!Number.isFinite(base)) return clamped;
  if (clamped === UI_FONT_DEFAULT) return base;
  const scaled = Math.round(base * (clamped / UI_FONT_DEFAULT) * 2) / 2;
  return Math.max(min, scaled);
}

export function resolveSidebarTypography(sharedPrefs = null, hostSettings = null) {
  const sh = sharedPrefs && typeof sharedPrefs === "object" ? sharedPrefs : null;
  const st = hostSettings && typeof hostSettings === "object" ? hostSettings : null;
  const uiFont = normalizeFontName(sh?.uiFont)
    ?? normalizeFontName(st?.ui_font)
    ?? "IBM Plex Sans";
  const uiFontSize = sh && typeof sh.uiFontSize === "number" && Number.isFinite(sh.uiFontSize)
    ? clampUiFontSize(sh.uiFontSize)
    : clampUiFontSize(st?.ui_font_size);
  return {
    uiFont,
    uiFontSize,
    sz: (basePx, min = 8) => scaleSidebarFontSize(basePx, uiFontSize, min),
  };
}
