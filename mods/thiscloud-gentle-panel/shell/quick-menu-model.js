/**
 * Quick-action menu items for the upward dropdown in the Herdr composer toolbar.
 * Pure data model so both the GPUI view and unit tests share one source of truth.
 */
export const COMPOSER_QUICK_MENU_ITEMS = [
  {
    id: "new-session",
    label: "Nueva sesión",
    subtitle: "Inicia una conversación limpia (/new)",
    command: "/new",
    action: "submit-command",
    icon: "mods/thiscloud-gentle-panel/icons/plus.svg",
    tone: "accent",
  },
  {
    id: "reload",
    label: "Recargar",
    subtitle: "Recarga extensiones, skills y temas (/reload)",
    command: "/reload",
    action: "submit-command",
    icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
    tone: "done",
  },
  {
    id: "settings",
    label: "Configuración",
    subtitle: "Abre ajustes de apariencia, temas y stack",
    command: null,
    action: "open-settings",
    icon: "mods/thiscloud-gentle-panel/icons/settings.svg",
    tone: "muted",
  },
  {
    id: "quit",
    label: "Salir",
    subtitle: "Cierra la sesión activa de Pi (/quit)",
    command: "/quit",
    action: "submit-command",
    icon: "mods/thiscloud-gentle-panel/icons/log-out.svg",
    tone: "danger",
  },
];

export function getComposerQuickMenuItems() {
  return COMPOSER_QUICK_MENU_ITEMS;
}

export function resolveComposerQuickMenuItem(id) {
  if (typeof id !== "string" || !id.trim()) return null;
  return COMPOSER_QUICK_MENU_ITEMS.find((item) => item.id === id) ?? null;
}
