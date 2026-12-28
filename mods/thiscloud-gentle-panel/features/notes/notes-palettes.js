/**
 * Theme-aware Post-it color palettes, font colors, sizes, and sanitizers
 * for `Notas` in `thiscloud-gentle-panel`.
 */

export const NOTES_STORAGE_KEY = "thiscloud.notes.v1";
export const NOTES_SHARED_KEY = "thiscloud.notes.shared.v1";
export const NOTES_EDITOR_MODE_STORAGE_KEY = "thiscloud.notes.editorMode.v1";
export const NOTES_DATA_REL_DIR = "data/thiscloud-notes";
export const NOTES_DISK_FILENAME = "notes.json";
const TOMBSTONE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export const DEFAULT_NOTE_COLOR = "yellow";
export const DEFAULT_NOTE_FONT_SIZE = "md";
export const DEFAULT_NOTE_FONT_COLOR = "auto";

export const NOTE_POSTIT_COLORS = Object.freeze([
  Object.freeze({
    id: "yellow",
    label: "Amarillo",
    bg: "#fef08a",
    headerBg: "#fde047",
    editorBg: "#fef9c3",
    border: "#ca8a04",
    ink: "#1c1917",
    mutedInk: "#57534e",
    swatch: "#facc15",
    toolbarBg: "#fde68a",
    chipActiveBg: "#ca8a04",
    chipActiveInk: "#ffffff",
  }),
  Object.freeze({
    id: "pink",
    label: "Rosa",
    bg: "#fbcfe8",
    headerBg: "#f9a8d4",
    editorBg: "#fce7f3",
    border: "#db2777",
    ink: "#23121c",
    mutedInk: "#6b3854",
    swatch: "#f472b6",
    toolbarBg: "#f9c6e2",
    chipActiveBg: "#be185d",
    chipActiveInk: "#ffffff",
  }),
  Object.freeze({
    id: "sky",
    label: "Celeste",
    bg: "#bae6fd",
    headerBg: "#7dd3fc",
    editorBg: "#e0f2fe",
    border: "#0284c7",
    ink: "#0c2233",
    mutedInk: "#365973",
    swatch: "#38bdf8",
    toolbarBg: "#a5defc",
    chipActiveBg: "#0369a1",
    chipActiveInk: "#ffffff",
  }),
  Object.freeze({
    id: "mint",
    label: "Menta",
    bg: "#bbf7d0",
    headerBg: "#86efac",
    editorBg: "#dcfce7",
    border: "#16a34a",
    ink: "#0f291a",
    mutedInk: "#366147",
    swatch: "#4ade80",
    toolbarBg: "#a7f3c2",
    chipActiveBg: "#15803d",
    chipActiveInk: "#ffffff",
  }),
  Object.freeze({
    id: "lavender",
    label: "Lavanda",
    bg: "#ddd6fe",
    headerBg: "#c4b5fd",
    editorBg: "#ede9fe",
    border: "#7c3aed",
    ink: "#1e1633",
    mutedInk: "#534678",
    swatch: "#a78bfa",
    toolbarBg: "#d1c7fd",
    chipActiveBg: "#6d28d9",
    chipActiveInk: "#ffffff",
  }),
  Object.freeze({
    id: "peach",
    label: "Durazno",
    bg: "#fed7aa",
    headerBg: "#fdba74",
    editorBg: "#ffedd5",
    border: "#ea580c",
    ink: "#2b190b",
    mutedInk: "#734a29",
    swatch: "#fb923c",
    toolbarBg: "#fdcb95",
    chipActiveBg: "#c2410c",
    chipActiveInk: "#ffffff",
  }),
  Object.freeze({
    id: "slate",
    label: "Grafito",
    bg: "#e2e8f0",
    headerBg: "#cbd5e1",
    editorBg: "#f1f5f9",
    border: "#64748b",
    ink: "#0f172a",
    mutedInk: "#475569",
    swatch: "#64748b",
    toolbarBg: "#dce3ec",
    chipActiveBg: "#334155",
    chipActiveInk: "#ffffff",
  }),
]);

export const NOTE_POSTIT_COLORS_DARK = Object.freeze([
  Object.freeze({
    id: "yellow",
    label: "Amarillo",
    bg: "#362b0e",
    headerBg: "#4a3b12",
    editorBg: "#2b220a",
    border: "#eab308",
    ink: "#fef9c3",
    mutedInk: "#e5d483",
    swatch: "#facc15",
    toolbarBg: "#403310",
    chipActiveBg: "#eab308",
    chipActiveInk: "#1c1917",
  }),
  Object.freeze({
    id: "pink",
    label: "Rosa",
    bg: "#3b182c",
    headerBg: "#4f203b",
    editorBg: "#2e1222",
    border: "#f472b6",
    ink: "#fce7f3",
    mutedInk: "#f0b4d4",
    swatch: "#f472b6",
    toolbarBg: "#451c33",
    chipActiveBg: "#ec4899",
    chipActiveInk: "#ffffff",
  }),
  Object.freeze({
    id: "sky",
    label: "Celeste",
    bg: "#132f44",
    headerBg: "#193f5c",
    editorBg: "#0e2436",
    border: "#38bdf8",
    ink: "#e0f2fe",
    mutedInk: "#9bd3f5",
    swatch: "#38bdf8",
    toolbarBg: "#163750",
    chipActiveBg: "#0ea5e9",
    chipActiveInk: "#082032",
  }),
  Object.freeze({
    id: "mint",
    label: "Menta",
    bg: "#133322",
    headerBg: "#1a452e",
    editorBg: "#0e271a",
    border: "#4ade80",
    ink: "#dcfce7",
    mutedInk: "#9be3b4",
    swatch: "#4ade80",
    toolbarBg: "#163c28",
    chipActiveBg: "#22c55e",
    chipActiveInk: "#0a2414",
  }),
  Object.freeze({
    id: "lavender",
    label: "Lavanda",
    bg: "#281e47",
    headerBg: "#36285e",
    editorBg: "#1f1738",
    border: "#a78bfa",
    ink: "#ede9fe",
    mutedInk: "#c8bbf5",
    swatch: "#a78bfa",
    toolbarBg: "#2f2352",
    chipActiveBg: "#8b5cf6",
    chipActiveInk: "#ffffff",
  }),
  Object.freeze({
    id: "peach",
    label: "Durazno",
    bg: "#3d2312",
    headerBg: "#522f18",
    editorBg: "#301b0d",
    border: "#fb923c",
    ink: "#ffedd5",
    mutedInk: "#f5c293",
    swatch: "#fb923c",
    toolbarBg: "#472915",
    chipActiveBg: "#f97316",
    chipActiveInk: "#1f1005",
  }),
  Object.freeze({
    id: "slate",
    label: "Grafito",
    bg: "#242636",
    headerBg: "#303347",
    editorBg: "#1b1d2b",
    border: "#94a3b8",
    ink: "#f1f5f9",
    mutedInk: "#b8c4d4",
    swatch: "#64748b",
    toolbarBg: "#2a2d3f",
    chipActiveBg: "#64748b",
    chipActiveInk: "#ffffff",
  }),
]);

export const NOTE_TEXT_COLORS = Object.freeze([
  Object.freeze({ id: "auto", label: "Auto", hex: null }),
  Object.freeze({ id: "#1c1917", label: "Negro", hex: "#1c1917" }),
  Object.freeze({ id: "#f8fafc", label: "Blanco", hex: "#f8fafc" }),
  Object.freeze({ id: "#dc2626", label: "Rojo", hex: "#dc2626" }),
  Object.freeze({ id: "#2563eb", label: "Azul", hex: "#2563eb" }),
  Object.freeze({ id: "#15803d", label: "Verde", hex: "#15803d" }),
  Object.freeze({ id: "#9333ea", label: "Violeta", hex: "#9333ea" }),
  Object.freeze({ id: "#c2410c", label: "Naranja", hex: "#c2410c" }),
]);

export const NOTE_TEXT_COLORS_DARK = Object.freeze([
  Object.freeze({ id: "auto", label: "Auto", hex: null }),
  Object.freeze({ id: "#f8fafc", label: "Blanco", hex: "#f8fafc" }),
  Object.freeze({ id: "#fde047", label: "Amarillo", hex: "#fde047" }),
  Object.freeze({ id: "#f87171", label: "Rojo", hex: "#f87171" }),
  Object.freeze({ id: "#60a5fa", label: "Azul", hex: "#60a5fa" }),
  Object.freeze({ id: "#4ade80", label: "Verde", hex: "#4ade80" }),
  Object.freeze({ id: "#c084fc", label: "Violeta", hex: "#c084fc" }),
  Object.freeze({ id: "#fb923c", label: "Naranja", hex: "#fb923c" }),
]);

export const NOTE_FONT_SIZES = Object.freeze([
  Object.freeze({ id: "sm", label: "S", px: 11 }),
  Object.freeze({ id: "md", label: "M", px: 12.5 }),
  Object.freeze({ id: "lg", label: "L", px: 15 }),
  Object.freeze({ id: "xl", label: "XL", px: 18 }),
]);

const POSTIT_COLOR_MAP = new Map(NOTE_POSTIT_COLORS.map((c) => [c.id, c]));
const POSTIT_COLOR_DARK_MAP = new Map(NOTE_POSTIT_COLORS_DARK.map((c) => [c.id, c]));
const FONT_SIZE_MAP = new Map(NOTE_FONT_SIZES.map((s) => [s.id, s]));
const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isDarkHexColor(hex, fallbackDark = true) {
  const norm = sanitizeHexColor(hex);
  if (!norm) return fallbackDark;
  const r = parseInt(norm.slice(1, 3), 16) / 255;
  const g = parseInt(norm.slice(3, 5), 16) / 255;
  const b = parseInt(norm.slice(5, 7), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum < 0.45;
}

export function resolvePostitColorPalette(id, { isDarkTheme = true } = {}) {
  const norm = normalizeNoteColor(id);
  if (isDarkTheme) {
    return POSTIT_COLOR_DARK_MAP.get(norm) ?? NOTE_POSTIT_COLORS_DARK[0];
  }
  return POSTIT_COLOR_MAP.get(norm) ?? NOTE_POSTIT_COLORS[0];
}

export function resolveNoteTextColorPalette({ isDarkTheme = true } = {}) {
  return isDarkTheme ? NOTE_TEXT_COLORS_DARK : NOTE_TEXT_COLORS;
}

export function sanitizeHexColor(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!HEX_COLOR_RE.test(trimmed)) return null;
  if (trimmed.length === 4) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return trimmed.toLowerCase();
}

export function normalizeNoteColor(id) {
  if (typeof id === "string" && POSTIT_COLOR_MAP.has(id.trim())) {
    return id.trim();
  }
  return DEFAULT_NOTE_COLOR;
}

export function getNotePostitColorSpec(id) {
  return POSTIT_COLOR_MAP.get(normalizeNoteColor(id)) ?? NOTE_POSTIT_COLORS[0];
}

export function normalizeNoteFontSize(id) {
  if (typeof id === "string" && FONT_SIZE_MAP.has(id.trim())) {
    return id.trim();
  }
  return DEFAULT_NOTE_FONT_SIZE;
}

export function getNoteFontSizeSpec(id) {
  return FONT_SIZE_MAP.get(normalizeNoteFontSize(id)) ?? NOTE_FONT_SIZES[1];
}

export function normalizeNoteFontColor(value) {
  if (!value || value === "auto") return DEFAULT_NOTE_FONT_COLOR;
  return sanitizeHexColor(value) ?? DEFAULT_NOTE_FONT_COLOR;
}

export function normalizeEditorMode(mode) {
  if (mode === "edit" || mode === "split" || mode === "preview") return mode;
  return "split";
}

