/**
 * Pure model, CLI argument builder, and parser for Gentle Shell's Review Mode (RDD)
 * matching `gentle-ai review mode <status|enable|disable> --cwd <cwd> --scope <clone|global> --json`
 * and `gentle-shell-gpui`'s exact Spanish copy and `any off wins` precedence.
 */

export const REVIEW_MODE_SHARED_KEY = "thiscloud.reviewMode.state.v1";

function normalizeScopeState(raw) {
  if (raw === "on" || raw === "enabled" || raw === true) return "enabled";
  if (raw === "off" || raw === "disabled" || raw === false) return "disabled";
  if (raw === "" || raw === "unset" || raw === null || raw === undefined) return "unset";
  return "unknown";
}

function normalizeSource(raw) {
  if (raw === "clone_local" || raw === "clone") return "clone";
  if (raw === "global") return "global";
  if (raw === "default") return "default";
  return "unknown";
}

/**
 * Builds exact sanctioned CLI arguments for `gentle-ai review mode`.
 * Always passes explicit `--scope clone|global` on mutations (CLI defaults to global).
 */
export function buildReviewModeCliArgs(operation, { cwd = null, scope = null } = {}) {
  const op = operation === "enable" || operation === "disable" ? operation : "status";
  const args = ["review", "mode", op];
  const cleanCwd = typeof cwd === "string" && cwd.trim() ? cwd.trim() : null;
  if (cleanCwd) {
    args.push("--cwd", cleanCwd);
  } else {
    args.push("--global-only");
  }
  if (op === "enable" || op === "disable") {
    const resolvedScope = scope === "clone" ? "clone" : "global";
    args.push("--scope", resolvedScope);
  }
  args.push("--json");
  return args;
}

/**
 * Parses `gentle-ai.review-mode/v1` JSON stdout into normalized state.
 */
export function parseReviewModeCliOutput(stdout) {
  if (typeof stdout !== "string" || !stdout.trim()) return null;
  const trimmed = stdout.trim();
  let parsed = null;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Handle any leading non-JSON notice lines cleanly
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
  }
  if (!parsed || typeof parsed !== "object") return null;
  const st = parsed.status && typeof parsed.status === "object" ? parsed.status : parsed;
  const globalState = normalizeScopeState(st.global ?? st.scopes?.global);
  const cloneState = normalizeScopeState(st.clone_local ?? st.clone ?? st.scopes?.clone);
  let effective = normalizeScopeState(st.effective);
  if (effective === "unset") {
    // Precedence: any off wins; default (both unset) -> enabled
    if (globalState === "disabled" || cloneState === "disabled") effective = "disabled";
    else effective = "enabled";
  }
  const source = normalizeSource(st.source);
  return {
    effective,
    source,
    global: globalState,
    clone: cloneState,
    revision: typeof st.revision === "string" ? st.revision : null,
    updatedAt: Date.now(),
  };
}

function formatScopeStatusLabel(scopeState, effective, isRepo) {
  if (scopeState === "enabled") return "Activada";
  if (scopeState === "disabled") return "Desactivada";
  if (scopeState === "unset") {
    if (isRepo && effective === "disabled") return "Desactivada (heredada)";
    return "Sin definir";
  }
  return "Desconocida";
}

/**
 * Builds the exact Gentle GPUI `MODO DE REVISIÓN` view model and Spanish copy.
 */
export function buildReviewModeViewModel(state, { hasRepo = true, loading = false, error = null } = {}) {
  const effective = state?.effective ?? "unknown";
  const source = state?.source ?? "unknown";
  const globalState = state?.global ?? "unknown";
  const cloneState = state?.clone ?? "unknown";

  let summary;
  if (loading && !state) {
    summary = "Consultando estado del modo de revisión…";
  } else if (effective === "unknown") {
    summary = "Gentle Shell no pudo leer el modo de revisión; no se da nada por sentado.";
  } else if (effective === "disabled" && (source === "global" || globalState === "disabled")) {
    summary = "Desactivada en toda la máquina, y eso gana sobre la configuración de este repositorio.";
  } else if (effective === "disabled") {
    summary = "Desactivada para este repositorio.";
  } else if (source === "global") {
    summary = "Activada: se activó en toda la máquina.";
  } else if (source === "clone") {
    summary = "Activada: se activó para este repositorio.";
  } else {
    summary = "Activada: nada la desactivó.";
  }

  const repoEffectiveOff = cloneState === "disabled" || (cloneState === "unset" && effective === "disabled");
  const repoNextEnabled = cloneState === "disabled" || (cloneState === "unset" && effective !== "enabled");
  const globalNextEnabled = globalState === "disabled";

  const repoRow = {
    scope: "clone",
    title: "Este repositorio",
    statusLabel: !hasRepo
      ? "Sin repositorio activo"
      : cloneState === "unset" && effective === "enabled"
        ? "Activada"
        : formatScopeStatusLabel(cloneState, effective, true),
    actionLabel: repoNextEnabled ? "Activar" : "Desactivar",
    nextEnabled: repoNextEnabled,
    disabled: !hasRepo || loading,
    blockedByGlobal: Boolean(hasRepo && globalState === "disabled" && repoNextEnabled),
    isOff: repoEffectiveOff,
  };

  const globalRow = {
    scope: "global",
    title: "Todos los repositorios",
    statusLabel: globalState === "unset" && effective === "enabled"
      ? "Activada (por defecto)"
      : formatScopeStatusLabel(globalState, effective, false),
    actionLabel: globalNextEnabled ? "Activar" : "Desactivar",
    nextEnabled: globalNextEnabled,
    disabled: loading,
    isOff: globalState === "disabled",
  };

  const enabled = effective === "enabled";
  const chipLabel = effective === "unknown"
    ? "Revisión ?"
    : enabled
      ? "Revisión activada"
      : "Revisión desactivada";

  return {
    eyebrow: "MODO DE REVISIÓN",
    title: "Modo de revisión",
    subtitle: "desarrollo guiado por recibos",
    summary,
    hint: "Gentle Shell te pide que confirmes antes de que cambie algo.",
    enabled,
    effective,
    source,
    chipLabel,
    tooltip: `${chipLabel} · Clic para configurar`,
    repoRow,
    globalRow,
    loading: Boolean(loading),
    error: typeof error === "string" && error.trim() ? error.trim() : null,
  };
}

export function buildReviewConfirmationPrompt(scope, nextEnabled, { blockedByGlobal = false } = {}) {
  const verb = nextEnabled ? "Activar" : "Desactivar";
  const target = scope === "clone" ? "este repositorio" : "todos los repositorios";
  if (scope === "clone" && nextEnabled && blockedByGlobal) {
    return `${verb} en ${target} limpia el bloqueo local, pero "Todos los repositorios" sigue desactivado y tiene prioridad.`;
  }
  return `¿${verb} el modo de revisión para ${target}?`;
}

/**
 * Computes font-scaled popup dimensions for the `MODO DE REVISIÓN` popover so
 * multi-line summaries, both scope rows, and the bottom footer hint never clip.
 */
export function computeReviewPopoverSize({ uiFontSize = 13 } = {}) {
  const numericSize = Number.isFinite(Number(uiFontSize)) && Number(uiFontSize) > 0 ? Number(uiFontSize) : 13;
  const scale = Math.max(1, Math.min(1.38, numericSize / 13));
  const width = Math.min(560, Math.round(416 * scale));
  const height = Math.min(460, Math.round(312 * scale));
  return { width, height };
}
