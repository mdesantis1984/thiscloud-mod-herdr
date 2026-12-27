/**
 * Pure navigation, search, and environment view-model helpers for the custom
 * Gentle GPUI-style `Configuración` window in `Thiscloud Mod Herdr`.
 */

export const VOICE_WAVEFORM_SHARED_KEY = "thiscloud.composer.voiceWaveformStyle.v1";
export const CLEAN_SESSION_SCREEN_SHARED_KEY = "thiscloud.session.cleanScreen.v1";
export const DEFAULT_SETTINGS_PAGE = "general.gentle-shell";

export const SETTINGS_CATEGORIES = [
  {
    id: "general",
    label: "General",
    icon: "mods/thiscloud-gentle-panel/icons/settings.svg",
    defaultOpen: true,
    items: [
      {
        id: "general.gentle-shell",
        label: "Gentle Shell",
        subtitle: "Carpetas, lanzador, estado y la configuración activa",
        keywords: ["general", "gentle", "shell", "carpetas", "lanzador", "persona", "modelos", "agent", "inicio", "banner", "pantalla", "limpia", "clear", "cls", "new", "quit"],
      },
    ],
  },
  {
    id: "appearance",
    label: "Apariencia",
    icon: "mods/thiscloud-gentle-panel/icons/sparkles.svg",
    defaultOpen: true,
    items: [
      {
        id: "appearance.themes",
        label: "Temas y colores",
        subtitle: "Esquema de colores en vivo, presets estilo Gentle GPUI e importar/exportar JSON",
        keywords: ["tema", "temas", "colores", "esquema", "paleta", "oscuro", "claro", "importar", "exportar", "json", "rosefall", "gentle", "studio", "clay"],
      },
      {
        id: "appearance.voice-wave",
        label: "Dictado y onda de voz",
        subtitle: "Animación luminosa y diccionario nativo de reemplazos de voz (recarga en vivo en cada toma)",
        keywords: ["voz", "dictado", "onda", "waveform", "animacion", "spectrum", "ribbon", "aurora", "microfono", "audio", "reemplazos", "diccionario", "correccion", "tsv", "palabras"],
      },
      {
        id: "appearance.typography",
        label: "Tipografía y ventanas",
        subtitle: "Tamaño de interfaz, Mesa de lectura en vivo y fuentes nativas (IBM Plex Sans + Lilex)",
        keywords: ["tipografia", "fuente", "font", "zoom", "mesa de lectura", "ibm plex", "lilex", "ventana", "apariencia"],
      },
      {
        id: "appearance.composer",
        label: "Composer y diseño",
        subtitle: "Robot/mascota (izquierda, derecha u oculto), ancho completo o alineación y altura del input",
        keywords: ["composer", "robot", "mascota", "avatar", "ocultar", "izquierda", "derecha", "centro", "ancho", "completo", "largo", "compacto", "espacio", "input", "diseno", "diseño", "personalizacion"],
      },
    ],
  },
  {
    id: "agents",
    label: "Agentes",
    icon: "mods/thiscloud-gentle-panel/icons/users.svg",
    defaultOpen: true,
    items: [
      {
        id: "agents.review",
        label: "Modo de revisión",
        subtitle: "Desarrollo guiado por recibos (RDD) para este repositorio o toda la máquina",
        keywords: ["revision", "review", "rdd", "ojo", "repositorio", "global", "agentes"],
      },
    ],
  },
  {
    id: "models",
    label: "Modelos",
    icon: "mods/thiscloud-gentle-panel/icons/sliders.svg",
    defaultOpen: false,
    items: [
      {
        id: "models.shortcuts",
        label: "Perfiles, proveedores y uso",
        subtitle: "Accesos directos a gestión de modelos, credenciales y cuotas",
        keywords: ["modelos", "perfiles", "proveedores", "uso", "cuotas", "auth", "api"],
      },
    ],
  },
  {
    id: "integrations",
    label: "Integraciones",
    icon: "mods/thiscloud-gentle-panel/icons/plug.svg",
    defaultOpen: true,
    items: [
      {
        id: "integrations.install",
        label: "Instalación y módulos",
        subtitle: "Componentes instalados, perfiles disponibles, voz offline y sesión de GitHub",
        keywords: ["integraciones", "instalacion", "perfiles", "modulos", "pi", "gentle", "voz", "whisper", "parakeet", "github", "gh", "login"],
      },
    ],
  },
  {
    id: "updates",
    label: "Actualizaciones",
    icon: "mods/thiscloud-gentle-panel/icons/refresh-cw.svg",
    defaultOpen: true,
    items: [
      {
        id: "updates.stack",
        label: "Gentle Shell y Engram",
        subtitle: "Actualizaciones de Gentle Shell, Gentle AI, Pi y Engram en rama main",
        keywords: ["actualizaciones", "updates", "upgrade", "version", "versiones", "gentle", "shell", "gentle-ai", "engram", "pi", "main", "canal", "commit"],
      },
      {
        id: "updates.herdr",
        label: "Herdr y Thiscloud Mod",
        subtitle: "Estado y actualización independiente de Herdr Desktop y Thiscloud Mod Herdr",
        keywords: ["herdr", "thiscloud", "mod", "desktop", "actualizaciones", "version", "commit"],
      },
      {
        id: "updates.changelog",
        label: "Novedades y changelog",
        subtitle: "Qué cambió en cada versión de Thiscloud Mod y del stack oficial, organizado por módulo",
        keywords: ["changelog", "novedades", "whats new", "versiones", "cambios", "releases", "historial", "notas", "github"],
      },
    ],
  },
];

export function filterSettingsCategories(query = "") {
  const q = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (!q) return SETTINGS_CATEGORIES;
  const out = [];
  for (const group of SETTINGS_CATEGORIES) {
    const groupMatch = group.label.toLowerCase().includes(q);
    const items = group.items.filter((item) => {
      if (groupMatch) return true;
      if (item.label.toLowerCase().includes(q)) return true;
      if (item.subtitle.toLowerCase().includes(q)) return true;
      return Array.isArray(item.keywords) && item.keywords.some((kw) => kw.includes(q));
    });
    if (items.length > 0) {
      out.push({ ...group, items, forceOpen: true });
    }
  }
  return out;
}

export function findSettingsPageMeta(pageId = DEFAULT_SETTINGS_PAGE) {
  for (const group of SETTINGS_CATEGORIES) {
    for (const item of group.items) {
      if (item.id === pageId) {
        return {
          group,
          item,
          breadcrumb: `${group.label} / ${item.label}`,
        };
      }
    }
  }
  const fallbackGroup = SETTINGS_CATEGORIES[0];
  const fallbackItem = fallbackGroup.items[0];
  return {
    group: fallbackGroup,
    item: fallbackItem,
    breadcrumb: `${fallbackGroup.label} / ${fallbackItem.label}`,
  };
}

function parseJsonObjectLenient(raw) {
  if (typeof raw !== "string" || !raw.trim()) {
    return { present: false, valid: false, value: null };
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { present: true, valid: true, value: parsed };
    }
    return { present: true, valid: false, value: null };
  } catch {
    return { present: true, valid: false, value: null };
  }
}

function formatModelPair(provider, modelId) {
  const cleanProvider = typeof provider === "string" ? provider.trim() : "";
  const cleanModel = typeof modelId === "string" ? modelId.trim() : "";
  const safeProvider = cleanProvider.toLowerCase() === "unknown" ? "" : cleanProvider;
  const safeModel = cleanModel.toLowerCase() === "unknown" ? "" : cleanModel;
  if (safeProvider && safeModel) return `${safeProvider} / ${safeModel}`;
  return safeModel || safeProvider || "";
}

/**
 * Evaluates real Gentle Shell / Pi agent-home health without treating optional
 * `models.json` (custom provider overrides) as mandatory.
 */
export function evaluateGentleShellHealth({
  settingsRaw = null,
  modelsRaw = null,
  modelsStoreRaw = null,
  activeModel = null,
} = {}) {
  const settings = parseJsonObjectLenient(settingsRaw);
  const modelsJson = parseJsonObjectLenient(modelsRaw);
  const modelsStore = parseJsonObjectLenient(modelsStoreRaw);

  const settingsInvalid = settings.present && !settings.valid;
  const modelsJsonInvalid = modelsJson.present && !modelsJson.valid;

  const activeLabel = formatModelPair(activeModel?.provider, activeModel?.id);
  const defaultLabel = settings.valid
    ? formatModelPair(settings.value?.defaultProvider, settings.value?.defaultModel)
    : "";
  const configuredModelLabel = activeLabel || defaultLabel;

  const customProvidersCount = modelsJson.valid && modelsJson.value?.providers && typeof modelsJson.value.providers === "object"
    ? Object.keys(modelsJson.value.providers).length
    : 0;

  let healthOk = false;
  if (!settingsInvalid && !modelsJsonInvalid) {
    healthOk = Boolean(
      configuredModelLabel
      || settings.valid
      || modelsJson.valid
      || (modelsStore.valid && Object.keys(modelsStore.value).length > 0),
    );
  }

  let modelsSummary;
  if (settingsInvalid) {
    modelsSummary = "settings.json inválido (revisar JSON)";
  } else if (modelsJsonInvalid) {
    modelsSummary = "models.json inválido (revisar JSON)";
  } else if (configuredModelLabel) {
    if (customProvidersCount > 0) {
      const noun = customProvidersCount === 1 ? "proveedor custom" : "proveedores custom";
      modelsSummary = `${configuredModelLabel} · ${customProvidersCount} ${noun} en models.json`;
    } else if (modelsJson.valid) {
      modelsSummary = `${configuredModelLabel} · models.json presente`;
    } else {
      modelsSummary = `${configuredModelLabel} · models.json opcional`;
    }
  } else if (modelsJson.valid) {
    if (customProvidersCount > 0) {
      const noun = customProvidersCount === 1 ? "proveedor custom" : "proveedores custom";
      modelsSummary = `models.json presente · ${customProvidersCount} ${noun}`;
    } else {
      modelsSummary = "models.json presente · routing válido";
    }
  } else if (settings.valid) {
    modelsSummary = "Catálogo nativo / bridges activo (models.json opcional)";
  } else {
    modelsSummary = "Sin configuración de modelos detectada";
  }

  return {
    healthOk,
    modelsPresent: modelsJson.valid,
    settingsValid: settings.valid,
    customProvidersCount,
    configuredModelLabel,
    modelsSummary,
  };
}

/**
 * Builds the `General / Gentle Shell` key-value rows from real host paths & snapshot state.
 */
export function buildGentleShellInfoRows({
  agentDir = "",
  configDir = "",
  launcherPath = "",
  persona = "gentleman",
  modelsPresent = false,
  modelsSummary = "",
  reviewSummary = "",
  repoCwd = "",
} = {}) {
  const resolvedModelsValue = typeof modelsSummary === "string" && modelsSummary.trim()
    ? modelsSummary.trim()
    : (modelsPresent ? "models.json presente · routing válido" : "Sin configuración de modelos detectada");

  return [
    { label: "Inicio", value: agentDir ? `isolated ${agentDir}` : "—", mono: true },
    { label: "Carpeta del agente", value: agentDir || "—", mono: true },
    { label: "Carpeta de configuración", value: configDir || "—", mono: true },
    { label: "Lanzador", value: launcherPath || "—", mono: true },
    { label: "Repositorio activo", value: repoCwd || "Sin repositorio activo", mono: true },
    { label: "Persona", value: persona || "gentleman", mono: true },
    {
      label: "Modelos",
      value: resolvedModelsValue,
      mono: true,
    },
    ...(reviewSummary ? [{ label: "Modo de revisión", value: reviewSummary, mono: false }] : []),
  ];
}
