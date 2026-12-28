/**
 * Declarative vertical-slice registry for `thiscloud-gentle-panel`.
 *
 * Organic growth contract:
 * - Every user-facing feature lives in its own folder under `features/<id>/`.
 * - Inside each feature, pure models (`*-model.js`) never import views (`*-view.js`)
 *   or the `"herdr"` runtime; views only render models and emit callbacks.
 * - Registering a new card, modal, overlay, or service starts by adding its entry here
 *   plus its mirrored test suite under `tests/mods/gentle-panel/`.
 */

export const PANEL_FEATURES = Object.freeze([
  {
    id: "composer",
    dir: "features/composer",
    kind: "composer",
    summary: "Rich prompt composer with slash/mention/shell autocomplete, attachments, history, mascot, permissions, effort, review mode, and context popover.",
  },
  {
    id: "voice",
    dir: "features/voice",
    kind: "service",
    summary: "Offline F8 dictation, isolated voice daemon launcher, real-time waveforms, replacements, and audio/video transcription.",
  },
  {
    id: "agents",
    dir: "features/agents",
    kind: "card",
    summary: "Active and historical subagents card, bridge live activity, and floating thread inspector.",
  },
  {
    id: "jobs",
    dir: "features/jobs",
    kind: "card",
    summary: "Background jobs monitor with live streaming log inspector, pause/resume (SIGSTOP/SIGCONT), and cancellation.",
  },
  {
    id: "files",
    dir: "features/files",
    kind: "card",
    summary: "Workspace file explorer, file operations, context menus, and floating file viewer.",
  },
  {
    id: "changes",
    dir: "features/changes",
    kind: "card",
    summary: "Git changes tree, diff parser, and floating diff inspector.",
  },
  {
    id: "todos",
    dir: "features/todos",
    kind: "card",
    summary: "Active task/ODD checklist card synchronized with the current session.",
  },
  {
    id: "notes",
    dir: "features/notes",
    kind: "card",
    summary: "Post-it sticky notes card with basic rich-text formatting, font colors, sizes, lists, and note colors.",
  },
  {
    id: "sessions",
    dir: "features/sessions",
    kind: "card",
    summary: "Session history browser and switcher for the current project.",
  },
  {
    id: "mcp",
    dir: "features/mcp",
    kind: "card",
    summary: "MCP servers manager with per-session/global toggles, cache-free reconnect, and tool inspector.",
  },
  {
    id: "integrations",
    dir: "features/integrations",
    kind: "card",
    summary: "Provider-agnostic integrations card with official brand icons and direct bridge sign-in.",
  },
  {
    id: "stats",
    dir: "features/stats",
    kind: "card",
    summary: "Session cost/token telemetry, plan limits, usage popover, and multi-session usage modal.",
  },
  {
    id: "providers",
    dir: "features/providers",
    kind: "modal",
    summary: "Providers & bridges authentication modal, model picker popover, and workflow profiles CRUD modal.",
  },
  {
    id: "settings",
    dir: "features/settings",
    kind: "modal",
    summary: "Settings modal: Gentle Shell health, live themes, typography, stack updates, changelog, and GitHub client.",
  },
]);

export function getPanelFeatureById(id) {
  return PANEL_FEATURES.find((feature) => feature.id === id) ?? null;
}
