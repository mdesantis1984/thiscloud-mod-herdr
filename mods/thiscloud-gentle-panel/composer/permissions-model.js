/**
 * Pure model for Gentle Shell's 4 permission modes (`normal`, `auto`, `yolo`, `super-yolo`),
 * faithful to `Gentleman-Programming/gentle-shell-gpui` (`crates/app/src/features/session/view/permissions.rs`)
 * and `gentle-pi` (`lib/permission-mode-policy.ts`, `lib/desktop-feed-actions.ts`).
 */

export const PERMISSION_MODE_SCHEMA = "gentle-pi.permission-mode/v1";

export const PERMISSION_MODES = [
  {
    id: "normal",
    label: "Normal",
    description: "Pregunta antes de las acciones riesgosas",
    icon: "mods/thiscloud-gentle-panel/icons/shield.svg",
    tone: "muted",
  },
  {
    id: "auto",
    label: "Auto",
    description: "Un clasificador decide con el contexto de la conversación",
    icon: "mods/thiscloud-gentle-panel/icons/sparkles.svg",
    tone: "info",
  },
  {
    id: "yolo",
    label: "YOLO",
    description: "El trabajo común corre libre; las confirmaciones destructivas se mantienen",
    icon: "mods/thiscloud-gentle-panel/icons/zap.svg",
    tone: "warning",
  },
  {
    id: "super-yolo",
    label: "Super YOLO",
    description: "Sin pedidos de permiso; las rutas privadas siguen bloqueadas",
    icon: "mods/thiscloud-gentle-panel/icons/flame.svg",
    tone: "danger",
  },
];

const MODE_BY_ID = new Map(PERMISSION_MODES.map((m) => [m.id, m]));

export function normalizePermissionMode(raw) {
  if (typeof raw !== "string") return "normal";
  const clean = raw.trim().toLowerCase().replace(/_/g, "-");
  if (clean === "superyolo" || clean === "super-yolo") return "super-yolo";
  if (MODE_BY_ID.has(clean)) return clean;
  return "normal";
}

export function getPermissionModeMeta(modeId) {
  return MODE_BY_ID.get(normalizePermissionMode(modeId)) ?? PERMISSION_MODES[0];
}

/**
 * Resolves the semantic foreground color and soft 12%-tinted tile background for a mode,
 * matching `permissions.rs` (`mode_style` + `color.opacity(0.12)`).
 */
export function resolvePermissionModeVisual(modeId, t = {}) {
  const meta = getPermissionModeMeta(modeId);
  const muted = t.muted ?? "#a695a8";
  const info = t.accent ?? "#e884b0";
  const warning = t.inProgress ?? "#e5c07b";
  const danger = t.blocked ?? "#e06c75";

  let color = muted;
  if (meta.tone === "info") color = info;
  else if (meta.tone === "warning") color = warning;
  else if (meta.tone === "danger") color = danger;

  const tileBg = withHexAlpha(color, "22");
  return {
    ...meta,
    color,
    triggerColor: meta.id === "normal" ? (t.dim ?? muted) : color,
    tileBg,
  };
}

function withHexAlpha(hexColor, alphaHex) {
  if (typeof hexColor !== "string") return "#ffffff1f";
  const clean = hexColor.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return `${clean}${alphaHex}`;
  if (/^#[0-9a-fA-F]{8}$/.test(clean)) return `${clean.slice(0, 7)}${alphaHex}`;
  return clean;
}

const PERMISSION_RANK = {
  normal: 0,
  auto: 1,
  yolo: 2,
  "super-yolo": 3,
};

export function isPermissionModeEscalation(fromMode, toMode) {
  const fromRank = PERMISSION_RANK[normalizePermissionMode(fromMode)] ?? 0;
  const toRank = PERMISSION_RANK[normalizePermissionMode(toMode)] ?? 0;
  return toRank > fromRank;
}

/**
 * Builds the view model for the PERMISOS trigger chip and popover from live desktop-feed state.
 * Note: `defaultMode !== currentMode` only reflects the saved default for future sessions and
 * must NEVER be shown as a pending mid-turn switch on an idle session.
 */
export function buildPermissionsPopoverModel(snapshot, { pendingMode = null, statusNote = null } = {}) {
  const rawMode = snapshot?.permission?.mode ?? (snapshot?.permission?.yolo ? "yolo" : "normal");
  const currentId = normalizePermissionMode(rawMode);
  const defaultRaw = snapshot?.permission?.defaultMode ?? null;
  const defaultId = defaultRaw ? normalizePermissionMode(defaultRaw) : currentId;
  const effectivePending =
    pendingMode && normalizePermissionMode(pendingMode) !== currentId
      ? normalizePermissionMode(pendingMode)
      : null;

  const currentMeta = getPermissionModeMeta(currentId);
  const pendingMeta = effectivePending ? getPermissionModeMeta(effectivePending) : null;

  const label = pendingMeta ? `${currentMeta.label} → ${pendingMeta.label}` : currentMeta.label;
  const tooltip = pendingMeta
    ? `Permisos: ${label} · Cambiará a ${pendingMeta.label} al terminar el turno`
    : `Permisos: ${currentMeta.label} — ${currentMeta.description}`;

  const footerText = statusNote
    ? statusNote
    : pendingMeta
      ? `Cambiará a ${pendingMeta.label} al terminar el turno.`
      : "Se aplica ahora a esta conversación y a las nuevas.";

  return {
    currentId,
    defaultId,
    pendingId: effectivePending,
    label,
    tooltip,
    footerText,
    activeRowId: effectivePending ?? currentId,
    modes: PERMISSION_MODES,
  };
}

/**
 * Resolves Gentle Shell's official global permission policy path
 * (`<gentleConfigHome>/gentle-ai/permission-mode.json`, matching `gentle-pi`).
 */
export function resolvePermissionPolicyPath(agentDir) {
  if (typeof agentDir !== "string" || !agentDir.trim()) return null;
  const clean = agentDir.replace(/\/+$/, "");
  const parent = clean.endsWith("/agent") ? clean.slice(0, -"/agent".length) : clean;
  return `${parent}/gentle-ai/permission-mode.json`;
}

export function serializePermissionModePolicy(modeId) {
  const mode = normalizePermissionMode(modeId);
  return `${JSON.stringify({ schema: PERMISSION_MODE_SCHEMA, mode })}\n`;
}
