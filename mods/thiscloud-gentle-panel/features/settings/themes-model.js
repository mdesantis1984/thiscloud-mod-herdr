/**
 * Pure theme catalog, live color-scheme override helpers, and Herdr / Gentle GPUI JSON
 * import/export logic for `Configuración → Apariencia → Temas y colores`.
 * Zero runtime overhead: themes apply natively through Herdr's `app.theme` command.
 */

export const CUSTOM_THEME_ID = "thiscloud-custom";
export const ACTIVE_THEME_SHARED_KEY = "thiscloud.activeTheme.v1";

export const THEME_MODE_FILTERS = [
  { id: "all", label: "Todos" },
  { id: "dark", label: "Oscuros" },
  { id: "light", label: "Claros" },
];

export const THEME_ACCENT_SWATCHES = [
  { label: "Rosa Thiscloud", hex: "#f4a1b5" },
  { label: "Cute Pink", hex: "#f095c8" },
  { label: "Sexy Magenta", hex: "#f43888" },
  { label: "Gentle Gold", hex: "#e0c15a" },
  { label: "Studio Blue", hex: "#6aa9ff" },
  { label: "Clay Terracotta", hex: "#d99066" },
  { label: "Mint", hex: "#8ccf7e" },
  { label: "Violet", hex: "#c49bff" },
];

export const THEME_PRESETS = [
  {
    id: "rosefall-pink",
    name: "Rosefall Pink",
    group: "Thiscloud & Gentle Shell",
    mode: "dark",
    preview: {
      bg: "#1a101a", chrome: "#241822", surface: "#2e202a", border: "#4b4049", fg: "#f7eaf0", accent: "#f4a1b5",
      swatches: ["#e06c75", "#8ccf7e", "#e5c07b", "#f4a1b5", "#f7b9c8", "#aa9ea5", "#f7eaf0"],
    },
  },
  {
    id: "gentleman-cute",
    name: "Gentleman-Cute",
    group: "Thiscloud & Gentle Shell",
    mode: "dark",
    preview: {
      bg: "#060407", chrome: "#100a0f", surface: "#1c121a", border: "#563040", fg: "#f6eff3", accent: "#f095c8",
      swatches: ["#ff718f", "#b4e7c7", "#e0c27a", "#a9c7ee", "#f095c8", "#c4daf6", "#ffb1dd"],
    },
  },
  {
    id: "gentleman-sexy",
    name: "Gentleman-Sexy",
    group: "Thiscloud & Gentle Shell",
    mode: "dark",
    preview: {
      bg: "#060407", chrome: "#100a0f", surface: "#1d1019", border: "#563040", fg: "#f6eff3", accent: "#f43888",
      swatches: ["#ff718f", "#b4e7c7", "#f2b86d", "#a9c7ee", "#f43888", "#c49bff", "#ff4f9a"],
    },
  },
  {
    id: "gentle",
    name: "Gentle",
    group: "Thiscloud & Gentle Shell",
    mode: "dark",
    preview: {
      bg: "#06080f", chrome: "#0d0f14", surface: "#131824", border: "#313342", fg: "#f3f6f9", accent: "#e0c15a",
      swatches: ["#cb7c94", "#b7cc85", "#e0c15a", "#7fb4ca", "#c99ad6", "#8fb8dd", "#f3f6f9"],
    },
  },
  {
    id: "gentle-light",
    name: "Gentle Light",
    group: "Thiscloud & Gentle Shell",
    mode: "light",
    preview: {
      bg: "#fbf7f9", chrome: "#f4ecf0", surface: "#efe6eb", border: "#dcc6d2", fg: "#1a1218", accent: "#be1d7d",
      swatches: ["#c62a2a", "#1a7f37", "#8f5d00", "#1f62d0", "#be1d7d", "#0f6f74", "#1a1218"],
    },
  },
  {
    id: "studio",
    name: "Studio",
    group: "Estudio",
    mode: "dark",
    preview: {
      bg: "#11141a", chrome: "#161b22", surface: "#1c222b", border: "#303a4a", fg: "#e6edf3", accent: "#6aa9ff",
      swatches: ["#f47067", "#57ab5a", "#c69026", "#6aa9ff", "#b083f0", "#56d4dd", "#e6edf3"],
    },
  },
  {
    id: "studio-light",
    name: "Studio Light",
    group: "Estudio",
    mode: "light",
    preview: {
      bg: "#f6f7f9", chrome: "#eef1f5", surface: "#e6ebf1", border: "#cfd8e3", fg: "#1f2328", accent: "#2563eb",
      swatches: ["#cf222e", "#1a7f37", "#9a6700", "#2563eb", "#8250df", "#1b7c83", "#1f2328"],
    },
  },
  {
    id: "clay",
    name: "Clay",
    group: "Estudio",
    mode: "dark",
    preview: {
      bg: "#181614", chrome: "#211d1a", surface: "#2a2520", border: "#4a4037", fg: "#ede7df", accent: "#d99066",
      swatches: ["#d9736c", "#8fb97a", "#d9b36c", "#7ea8be", "#b88cc4", "#7ab8ad", "#ede7df"],
    },
  },
  {
    id: "clay-light",
    name: "Clay Light",
    group: "Estudio",
    mode: "light",
    preview: {
      bg: "#f7f3ee", chrome: "#efe9e1", surface: "#e7dfd5", border: "#d6c8b8", fg: "#28211b", accent: "#b4532a",
      swatches: ["#b83b33", "#2c7a4b", "#946200", "#2b6294", "#884694", "#1f6f6a", "#28211b"],
    },
  },
];

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export function isValidHexColor(value) {
  return typeof value === "string" && HEX_COLOR_RE.test(value.trim());
}

export function normalizeHexColor(value, fallback = null) {
  if (!isValidHexColor(value)) return fallback;
  const clean = value.trim().toLowerCase();
  if (clean.length === 4) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
  }
  return clean;
}

export function findThemePreset(id) {
  if (typeof id !== "string" || !id.trim()) return THEME_PRESETS[0];
  return THEME_PRESETS.find((item) => item.id === id.trim()) ?? null;
}

export function filterThemePresets(presets = THEME_PRESETS, { query = "", mode = "all" } = {}) {
  const q = typeof query === "string" ? query.trim().toLowerCase() : "";
  const m = mode === "dark" || mode === "light" ? mode : "all";
  return presets.filter((item) => {
    if (m !== "all" && item.mode !== m) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q)
      || item.id.toLowerCase().includes(q)
      || item.group.toLowerCase().includes(q)
    );
  });
}

function resolveGentleVar(vars, value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (isValidHexColor(trimmed)) return normalizeHexColor(trimmed);
  if (vars && typeof vars === "object" && typeof vars[trimmed] === "string") {
    return normalizeHexColor(vars[trimmed]);
  }
  return null;
}

export function buildHerdrThemeFromPalette(palette = {}) {
  const bg = normalizeHexColor(palette.background, "#1a101a");
  const fg = normalizeHexColor(palette.foreground, "#f7eaf0");
  const chrome = normalizeHexColor(palette.chrome, bg);
  const surface = normalizeHexColor(palette.surface, chrome);
  const popover = normalizeHexColor(palette.popover, surface);
  const raised = normalizeHexColor(palette.raised, surface);
  const hover = normalizeHexColor(palette.hover, raised);
  const selected = normalizeHexColor(palette.selected, hover);
  const border = normalizeHexColor(palette.border, "#4b4049");
  const input = normalizeHexColor(palette.input, chrome);
  const muted = normalizeHexColor(palette.muted, "#aa9ea5");
  const dim = normalizeHexColor(palette.dim, muted);
  const accent = normalizeHexColor(palette.accent, "#f4a1b5");
  const accentFg = normalizeHexColor(palette.accent_foreground, bg);
  const working = normalizeHexColor(palette.working, "#e5c07b");
  const blocked = normalizeHexColor(palette.blocked, "#e06c75");
  const done = normalizeHexColor(palette.done, "#8ccf7e");
  const ansi = Array.isArray(palette.ansi) && palette.ansi.length === 16
    ? palette.ansi.map((c, idx) => normalizeHexColor(c, idx < 8 ? muted : fg))
    : [
        border, blocked, done, working, accent, accent, muted, fg,
        dim, blocked, done, working, accent, accent, muted, fg,
      ];

  return {
    background: bg,
    foreground: fg,
    selection: selected,
    cursor: accent,
    ansi,
    colors: {
      background: bg,
      canvas: bg,
      chrome,
      surface,
      popover,
      raised,
      hover,
      selected,
      border,
      input,
      foreground: fg,
      muted,
      dim,
      accent,
      accent_foreground: accentFg,
      ring: accent,
      working,
      blocked,
      done,
      idle: dim,
      unknown: dim,
    },
  };
}

/**
 * Parses an imported theme JSON supporting BOTH:
 * 1. Native Herdr theme JSON (`{ background, foreground, colors, ansi }`)
 * 2. Gentle GPUI / Pi theme JSON (`{ name, vars: { bg, bgPanel, text, accent, ... }, colors }`)
 */
export function parseImportedThemeJson(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    return { ok: false, error: "El JSON del tema está vacío." };
  }
  let doc;
  try {
    doc = JSON.parse(rawText);
  } catch (err) {
    return { ok: false, error: `JSON inválido: ${err?.message ?? "error de sintaxis"}` };
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, error: "El archivo debe contener un objeto JSON de tema." };
  }

  // Branch A: Gentle GPUI / Pi `vars` format
  if (doc.vars && typeof doc.vars === "object" && !Array.isArray(doc.vars)) {
    const v = doc.vars;
    const c = doc.colors && typeof doc.colors === "object" ? doc.colors : {};
    const pick = (...keys) => {
      for (const k of keys) {
        const fromColors = resolveGentleVar(v, c[k]);
        if (fromColors) return fromColors;
        const fromVars = resolveGentleVar(v, v[k]);
        if (fromVars) return fromVars;
      }
      return null;
    };
    const bg = pick("bg", "background");
    const fg = pick("text", "foreground");
    const accent = pick("accent", "activePink", "primary");
    if (!bg || !fg) {
      return { ok: false, error: "El tema Gentle GPUI debe definir al menos vars.bg y vars.text válidos." };
    }
    const theme = buildHerdrThemeFromPalette({
      background: bg,
      foreground: fg,
      chrome: pick("bgPanel", "bgSubtle", "bgElement") ?? bg,
      surface: pick("bgElement", "bgPanel", "userMessageBg") ?? bg,
      raised: pick("userMessageBg", "selection", "bgPanel") ?? bg,
      hover: pick("selection", "userMessageBg") ?? bg,
      selected: pick("selection", "userMessageBg") ?? bg,
      border: pick("border", "borderMuted", "borderSubtle"),
      muted: pick("muted", "dim"),
      dim: pick("dim", "muted"),
      accent: accent ?? "#f4a1b5",
      working: pick("warning", "champagne", "peach"),
      blocked: pick("error", "red"),
      done: pick("green", "mint"),
    });
    return {
      ok: true,
      format: "gentle-gpui",
      name: typeof doc.name === "string" && doc.name.trim() ? doc.name.trim() : "Tema importado",
      theme,
    };
  }

  // Branch B: Native Herdr theme JSON
  const c = doc.colors && typeof doc.colors === "object" && !Array.isArray(doc.colors) ? doc.colors : {};
  const bg = normalizeHexColor(doc.background ?? c.background);
  const fg = normalizeHexColor(doc.foreground ?? c.foreground);
  if (!bg || !fg) {
    return {
      ok: false,
      error: "Formato no reconocido: se requiere JSON de Herdr (background/foreground) o Gentle GPUI (vars.bg/vars.text).",
    };
  }
  const theme = buildHerdrThemeFromPalette({
    background: bg,
    foreground: fg,
    chrome: c.chrome ?? bg,
    surface: c.surface ?? c.chrome ?? bg,
    popover: c.popover ?? c.surface ?? bg,
    raised: c.raised ?? c.surface ?? bg,
    hover: c.hover ?? c.raised ?? bg,
    selected: c.selected ?? doc.selection ?? c.hover ?? bg,
    border: c.border,
    input: c.input ?? c.chrome ?? bg,
    muted: c.muted,
    dim: c.dim ?? c.muted,
    accent: c.accent ?? doc.cursor,
    accent_foreground: c.accent_foreground,
    working: c.working,
    blocked: c.blocked,
    done: c.done,
    ansi: doc.ansi,
  });
  return {
    ok: true,
    format: "herdr",
    name: typeof doc.name === "string" && doc.name.trim() ? doc.name.trim() : "Tema Herdr",
    theme,
  };
}

export function applyThemeColorOverrides(baseTheme, overrides = {}) {
  const base = buildHerdrThemeFromPalette({
    ...(baseTheme?.colors ?? {}),
    background: baseTheme?.background ?? baseTheme?.colors?.background,
    foreground: baseTheme?.foreground ?? baseTheme?.colors?.foreground,
    ansi: baseTheme?.ansi,
  });
  const nextPalette = {
    ...base.colors,
    ansi: [...base.ansi],
  };
  for (const [key, rawVal] of Object.entries(overrides || {})) {
    const clean = normalizeHexColor(rawVal);
    if (!clean) continue;
    nextPalette[key] = clean;
    if (key === "accent") {
      nextPalette.ring = clean;
      nextPalette.ansi[4] = clean;
      nextPalette.ansi[5] = clean;
    }
  }
  return buildHerdrThemeFromPalette(nextPalette);
}

export function serializeThemeForExport(themeObj, name = "Thiscloud Custom") {
  const normalized = buildHerdrThemeFromPalette({
    ...(themeObj?.colors ?? {}),
    background: themeObj?.background ?? themeObj?.colors?.background,
    foreground: themeObj?.foreground ?? themeObj?.colors?.foreground,
    ansi: themeObj?.ansi,
  });
  return `${JSON.stringify({ name, ...normalized }, null, 2)}\n`;
}
