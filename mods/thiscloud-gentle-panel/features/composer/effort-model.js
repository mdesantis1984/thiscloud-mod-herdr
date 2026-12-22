/**
 * Pure view-model, slider geometry, and settings helpers for the composer's
 * "ESFUERZO" (thinking level) control & slider card, mirroring
 * `Gentleman-Programming/gentle-shell-gpui` (`crates/app/src/features/session/view/effort.rs`).
 */

export const ALLOWED_THINKING_LEVELS = Object.freeze([
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

export const DEFAULT_EFFORT_STOPS = Object.freeze(["low", "medium", "high", "xhigh"]);

// Exact slider dimensions from `effort.rs:187-196`.
export const EFFORT_W = 320;
export const EFFORT_PAD = 16;
export const EFFORT_TRACK_W = EFFORT_W - 2 * EFFORT_PAD - 2; // 286
export const EFFORT_TRACK_H = 40;
export const EFFORT_INSET = 3;
export const EFFORT_KNOB = EFFORT_TRACK_H - 2 * EFFORT_INSET; // 34
export const EFFORT_SPAN = EFFORT_TRACK_W - 2 * EFFORT_INSET - EFFORT_KNOB; // 246

// Exact 16 pixel sparkles from `effort.rs:202-219` (x fraction 0..1, y px, size px, opacity).
export const EFFORT_SPARKLES = Object.freeze([
  [0.07, 13, 2, 0.85],
  [0.12, 25, 3, 0.7],
  [0.18, 9, 2, 0.65],
  [0.24, 21, 2, 0.9],
  [0.30, 14, 3, 0.75],
  [0.37, 27, 2, 0.6],
  [0.43, 8, 2, 0.85],
  [0.49, 18, 3, 0.95],
  [0.55, 28, 2, 0.7],
  [0.61, 11, 2, 0.8],
  [0.67, 22, 3, 0.9],
  [0.72, 7, 2, 0.65],
  [0.78, 16, 2, 0.85],
  [0.84, 26, 3, 0.75],
  [0.90, 12, 2, 0.7],
  [0.95, 20, 2, 0.9],
]);

const EFFORT_META = Object.freeze({
  off: {
    id: "off",
    name: "off",
    short: "off",
    icon: "mods/thiscloud-gentle-panel/icons/moon.svg",
    title: "Sin pensamiento",
    detail: "Responde al toque: lo más rápido y lo más liviano para los límites",
  },
  minimal: {
    id: "minimal",
    name: "minimal",
    short: "min",
    icon: "mods/thiscloud-gentle-panel/icons/feather.svg",
    title: "Un vistazo rápido",
    detail: "Apenas piensa antes de responder",
  },
  low: {
    id: "low",
    name: "low",
    short: "low",
    icon: "mods/thiscloud-gentle-panel/icons/leaf.svg",
    title: "Pensamiento liviano",
    detail: "Razonamiento rápido para tareas simples",
  },
  medium: {
    id: "medium",
    name: "medium",
    short: "med",
    icon: "mods/thiscloud-gentle-panel/icons/bulb.svg",
    title: "Equilibrado",
    detail: "Lo piensa bien sin tardar",
  },
  high: {
    id: "high",
    name: "high",
    short: "high",
    icon: "mods/thiscloud-gentle-panel/icons/atom.svg",
    title: "Pensamiento profundo",
    detail: "Mejor en problemas difíciles; gasta los límites más rápido",
  },
  xhigh: {
    id: "xhigh",
    name: "xhigh",
    short: "xhigh",
    icon: "mods/thiscloud-gentle-panel/icons/zap.svg",
    title: "Extra profundo",
    detail: "Razonamiento largo; consume los límites más rápido",
  },
  max: {
    id: "max",
    name: "max",
    short: "max",
    icon: "mods/thiscloud-gentle-panel/icons/flame.svg",
    title: "A fondo",
    detail: "Piensa todo lo necesario; lo más lento y lo más caro",
  },
});

export function normalizeEffortLevel(raw) {
  if (typeof raw !== "string") return "medium";
  const clean = raw.trim().toLowerCase();
  if (clean === "med") return "medium";
  if (clean === "min") return "minimal";
  if (Object.prototype.hasOwnProperty.call(EFFORT_META, clean)) return clean;
  return "medium";
}

export function getEffortMeta(level) {
  const id = normalizeEffortLevel(level);
  return EFFORT_META[id] ?? EFFORT_META.medium;
}

export function resolveEffortLevels(currentLevel, modelLevels = null) {
  if (Array.isArray(modelLevels) && modelLevels.length > 0) {
    const cleaned = [];
    for (const lv of modelLevels) {
      const id = normalizeEffortLevel(lv);
      if (!cleaned.includes(id)) cleaned.push(id);
    }
    if (cleaned.length > 0) return cleaned;
  }
  const current = normalizeEffortLevel(currentLevel);
  const stops = [...DEFAULT_EFFORT_STOPS];
  if (!stops.includes(current)) {
    const order = ALLOWED_THINKING_LEVELS;
    stops.push(current);
    stops.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  }
  return stops;
}

export function effortIndex(levels, level) {
  const idx = Array.isArray(levels) ? levels.indexOf(level) : -1;
  return idx >= 0 ? idx : 0;
}

export function effortFraction(levels, level) {
  if (!Array.isArray(levels) || levels.length < 2) return 0;
  return effortIndex(levels, level) / (levels.length - 1);
}

export function effortStopX(index, count) {
  const fraction = count < 2 ? 0 : index / (count - 1);
  return EFFORT_INSET + EFFORT_KNOB / 2 + EFFORT_SPAN * fraction;
}

export function effortKnobLeft(fraction) {
  return EFFORT_INSET + EFFORT_SPAN * Math.max(0, Math.min(1, fraction));
}

export function effortFillWidth(fraction) {
  return 2 * EFFORT_INSET + EFFORT_KNOB + EFFORT_SPAN * Math.max(0, Math.min(1, fraction));
}

export function effortStep(levels, level, up) {
  if (!Array.isArray(levels) || levels.length === 0) return null;
  const idx = effortIndex(levels, level);
  const nextIdx = up ? Math.min(levels.length - 1, idx + 1) : Math.max(0, idx - 1);
  return levels[nextIdx] ?? null;
}

export function readHideThinkingBlock(settingsRaw) {
  if (typeof settingsRaw !== "string" || !settingsRaw.trim()) return false;
  try {
    const parsed = JSON.parse(settingsRaw);
    return Boolean(parsed && typeof parsed === "object" && parsed.hideThinkingBlock === true);
  } catch {
    return false;
  }
}

export function toggleHideThinkingBlockInSettings(settingsRaw, hide) {
  let base = {};
  if (typeof settingsRaw === "string" && settingsRaw.trim()) {
    try {
      const parsed = JSON.parse(settingsRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        base = parsed;
      }
    } catch {
      base = {};
    }
  }
  const next = {
    ...base,
    hideThinkingBlock: Boolean(hide),
  };
  return `${JSON.stringify(next, null, 2)}\n`;
}

/**
 * Builds the complete view-model for the composer's effort trigger and slider popover.
 */
export function buildEffortPopoverModel(snapshot, { levelOverride = null, thinkingShown = true, levels = null } = {}) {
  const rawLevel = levelOverride ?? snapshot?.model?.effort ?? "medium";
  const currentId = normalizeEffortLevel(rawLevel);
  const resolvedLevels = resolveEffortLevels(currentId, levels);
  const meta = getEffortMeta(currentId);
  const index = effortIndex(resolvedLevels, currentId);
  const fraction = effortFraction(resolvedLevels, currentId);

  return {
    currentId,
    name: meta.name,
    short: meta.short,
    icon: meta.icon,
    title: meta.title,
    detail: meta.detail,
    levels: resolvedLevels.map((id, i) => {
      const m = getEffortMeta(id);
      return {
        id,
        name: m.name,
        short: m.short,
        icon: m.icon,
        index: i,
        active: id === currentId,
        stopX: effortStopX(i, resolvedLevels.length),
      };
    }),
    index,
    fraction,
    knobLeft: effortKnobLeft(fraction),
    fillWidth: effortFillWidth(fraction),
    thinkingShown: Boolean(thinkingShown),
    tooltip: `Esfuerzo: ${meta.name}. Cuánto piensa el modelo`,
  };
}
