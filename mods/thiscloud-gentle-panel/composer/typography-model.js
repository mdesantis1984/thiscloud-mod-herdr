/**
 * Pure typography preference, font catalog, and UI scale helpers for `Thiscloud Mod Herdr`.
 *
 * Allows users to choose their active UI sans font, monospace font, UI font size
 * (scaling all Thiscloud Mod components live), and monospace/terminal font size,
 * persisting preferences cleanly and syncing with Herdr's `settings.json`.
 */

export const TYPOGRAPHY_PREFS_STORAGE_KEY = "thiscloud.typographyPrefs.v1";
export const TYPOGRAPHY_PREFS_SHARED_KEY = "thiscloud.typographyPrefs.v1";

export const UI_FONT_SIZE_LIMITS = Object.freeze({
  min: 10,
  max: 20,
  default: 13,
});

export const MONO_FONT_SIZE_LIMITS = Object.freeze({
  min: 10,
  max: 28,
  default: 15,
});

export const CURATED_UI_FONTS = Object.freeze([
  "IBM Plex Sans",
  "Inter",
  "Geist",
  "Plus Jakarta Sans",
  "Roboto",
  "Ubuntu",
  "Cantarell",
  "Segoe UI",
  "Noto Sans",
  "Liberation Sans",
  "DejaVu Sans",
  "Fira Sans",
  "Source Sans 3",
  "Source Sans Pro",
  "Open Sans",
  "Lato",
  "SF Pro Text",
]);

export const CURATED_MONO_FONTS = Object.freeze([
  "Lilex",
  "JetBrains Mono",
  "JetBrainsMono Nerd Font",
  "Fira Code",
  "FiraCode Nerd Font",
  "IosevkaTerm NF",
  "Iosevka Term",
  "Iosevka",
  "Cascadia Code",
  "Cascadia Mono",
  "CaskaydiaCove Nerd Font",
  "Hack",
  "Hack Nerd Font",
  "Source Code Pro",
  "Victor Mono",
  "IBM Plex Mono",
  "Geist Mono",
  "MesloLGS NF",
  "Ubuntu Mono",
  "Noto Sans Mono",
  "Liberation Mono",
  "DejaVu Sans Mono",
  "Inconsolata",
]);

const MONO_NAME_HINT_RE = /\b(mono|code|term|consol|courier|lilex|hack|fira\s*code|iosevka|jetbrains|cascadia|caskaydia|meslo|fantasque|inconsolata|victor|agave|anonymous|monoid|mononoki|profont|terminess|fixed)\b/i;

export function clampUiFontSize(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return UI_FONT_SIZE_LIMITS.default;
  return Math.max(UI_FONT_SIZE_LIMITS.min, Math.min(UI_FONT_SIZE_LIMITS.max, Math.round(n)));
}

export function clampMonoFontSize(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return MONO_FONT_SIZE_LIMITS.default;
  return Math.max(MONO_FONT_SIZE_LIMITS.min, Math.min(MONO_FONT_SIZE_LIMITS.max, Math.round(n)));
}

export function normalizeFontFamilyName(name) {
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 100) return null;
  return trimmed;
}

/**
 * Normalizes stored or incoming typography preferences into safe bounded values.
 */
export function normalizeTypographyPrefs(raw = null) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    uiFont: normalizeFontFamilyName(src.uiFont),
    monoFont: normalizeFontFamilyName(src.monoFont),
    uiFontSize: clampUiFontSize(src.uiFontSize),
    monoFontSize: clampMonoFontSize(src.monoFontSize),
    updatedAt: Number.isFinite(src.updatedAt) ? src.updatedAt : 0,
  };
}

/**
 * Scales any base UI font size (authored at the 13 px baseline) proportionally
 * to the active `uiFontSize`, rounded to clean 0.5 px steps with a sensible floor.
 */
export function scaleUiFontSize(basePx, uiFontSize = UI_FONT_SIZE_LIMITS.default, { min = 8 } = {}) {
  const base = Number(basePx);
  const clamped = clampUiFontSize(uiFontSize);
  if (!Number.isFinite(base)) return clamped;
  if (clamped === UI_FONT_SIZE_LIMITS.default) return base;
  const scaled = Math.round(base * (clamped / UI_FONT_SIZE_LIMITS.default) * 2) / 2;
  return Math.max(min, scaled);
}

/**
 * Returns a reusable scaler function `(basePx, min?) => scaledPx` bound to `uiFontSize`.
 */
export function createUiFontScaler(uiFontSize = UI_FONT_SIZE_LIMITS.default) {
  const clamped = clampUiFontSize(uiFontSize);
  return (basePx, min = 8) => scaleUiFontSize(basePx, clamped, { min });
}

/**
 * Resolves a font scaler from a `fonts` stack object (or falls back to the 13 px baseline).
 */
export function resolveUiFontScaler(fonts = null) {
  if (typeof fonts?.sz === "function") return fonts.sz;
  return createUiFontScaler(fonts?.uiFontSize ?? UI_FONT_SIZE_LIMITS.default);
}

/**
 * Computes a scaled typography scale table relative to the 13 px UI baseline.
 */
export function scaleTypographyMetrics(baseTypography, uiFontSize = UI_FONT_SIZE_LIMITS.default) {
  const clamped = clampUiFontSize(uiFontSize);
  const scale = clamped / UI_FONT_SIZE_LIMITS.default;
  const out = {};
  for (const [key, val] of Object.entries(baseTypography ?? {})) {
    if (typeof val === "number" && Number.isFinite(val)) {
      out[key] = Math.max(9, Math.round(val * scale * 2) / 2);
    } else {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Builds a deduplicated, searchable font list for UI sans or monospace pickers
 * from the host's installed font families (`fonts()`).
 */
export function buildFontOptionsCatalog(availableFonts = [], kind = "ui", query = "") {
  const isMono = kind === "mono";
  const curated = isMono ? CURATED_MONO_FONTS : CURATED_UI_FONTS;
  const q = typeof query === "string" ? query.trim().toLowerCase() : "";

  const installedByLower = new Map();
  if (Array.isArray(availableFonts)) {
    for (const raw of availableFonts) {
      const clean = normalizeFontFamilyName(raw);
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (!installedByLower.has(lower)) {
        installedByLower.set(lower, clean);
      }
    }
  }

  const ordered = [];
  const seen = new Set();

  // 1. Curated installed fonts first (recommended order)
  for (const cand of curated) {
    const lower = cand.toLowerCase();
    const realName = installedByLower.get(lower);
    if (!realName || seen.has(lower)) continue;
    seen.add(lower);
    ordered.push({ name: realName, recommended: true, installed: true });
  }

  // 2. Remaining installed fonts matching kind (or all when searching explicitly)
  const rest = [];
  for (const [lower, realName] of installedByLower.entries()) {
    if (seen.has(lower)) continue;
    const looksMono = MONO_NAME_HINT_RE.test(realName);
    if (isMono && !looksMono && !q) continue;
    if (!isMono && looksMono && !q) continue;
    rest.push({ name: realName, recommended: false, installed: true });
  }
  rest.sort((a, b) => a.name.localeCompare(b.name));
  ordered.push(...rest);

  // Fallback defaults when host `fonts()` is empty (e.g., check mode / tests)
  if (ordered.length === 0) {
    const fallbackName = isMono ? "Lilex" : "IBM Plex Sans";
    ordered.push({ name: fallbackName, recommended: true, installed: false });
  }

  if (!q) return ordered;
  return ordered.filter((item) => item.name.toLowerCase().includes(q));
}

export const DEFAULT_UI_FONT_STACK = Object.freeze([
  "IBM Plex Sans",
  "Inter",
  "Geist",
  "Noto Sans",
  "DejaVu Sans",
  ".SystemUIFont",
]);

export const DEFAULT_MONO_FONT_STACK = Object.freeze([
  "Lilex",
  "IosevkaTerm NF",
  "Iosevka Term",
  "JetBrains Mono",
  "Fira Code",
  "DejaVu Sans Mono",
]);

export const DEFAULT_GENTLE_TYPOGRAPHY = Object.freeze({
  windowTitle: 14,
  windowSubtitle: 12,
  eyebrow: 10.5,
  breadcrumb: 11.5,
  pageTitle: 18,
  pageLead: 12.5,
  cardTitle: 13.5,
  rowTitle: 13.5,
  rowSub: 12,
  kvLabel: 12.5,
  kvValue: 12.5,
  badge: 11,
  button: 12.5,
  hint: 12,
});

function pickFirstInstalled(stack, availableSet) {
  if (availableSet.size === 0) return stack[0];
  for (const cand of stack) {
    if (availableSet.has(cand.toLowerCase())) return cand;
  }
  return stack[0];
}

/**
 * Pure font stack + typography scale resolver (safe for Node tests and Herdr QuickJS).
 */
export function resolveTypographyStack(availableFonts = [], prefs = null) {
  const set = new Set();
  if (Array.isArray(availableFonts)) {
    for (const f of availableFonts) {
      const clean = normalizeFontFamilyName(f);
      if (clean) set.add(clean.toLowerCase());
    }
  }
  const defaultUiFont = pickFirstInstalled(DEFAULT_UI_FONT_STACK, set);
  const defaultMonoFont = pickFirstInstalled(DEFAULT_MONO_FONT_STACK, set);
  const requestedUi = normalizeFontFamilyName(prefs?.uiFont);
  const requestedMono = normalizeFontFamilyName(prefs?.monoFont);
  const uiFont = requestedUi || defaultUiFont;
  const monoFont = requestedMono || defaultMonoFont;
  const uiFontSize = clampUiFontSize(prefs?.uiFontSize ?? UI_FONT_SIZE_LIMITS.default);
  const monoFontSize = clampMonoFontSize(prefs?.monoFontSize ?? MONO_FONT_SIZE_LIMITS.default);
  return {
    uiFont,
    monoFont,
    defaultUiFont,
    defaultMonoFont,
    uiFontSize,
    monoFontSize,
    uiScale: uiFontSize / UI_FONT_SIZE_LIMITS.default,
    sz: createUiFontScaler(uiFontSize),
    typeScale: scaleTypographyMetrics(DEFAULT_GENTLE_TYPOGRAPHY, uiFontSize),
    isCustomUiFont: Boolean(requestedUi && requestedUi.toLowerCase() !== defaultUiFont.toLowerCase()),
    isCustomMonoFont: Boolean(requestedMono && requestedMono.toLowerCase() !== defaultMonoFont.toLowerCase()),
    uiFontInstalled: set.size === 0 ? true : set.has(uiFont.toLowerCase()),
    monoFontInstalled: set.size === 0 ? true : set.has(monoFont.toLowerCase()),
    hasIbmPlexSans: set.has("ibm plex sans"),
    hasLilex: set.has("lilex"),
  };
}
