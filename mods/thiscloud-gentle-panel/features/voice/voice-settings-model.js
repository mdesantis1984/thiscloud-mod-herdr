/**
 * Pure domain model for native Thiscloud Mod Herdr voice & attachment transcription settings
 * (`<appHome>/data/thiscloud-voice-settings.json`). Zero `herdr` runtime imports.
 */

export const VOICE_SETTINGS_FILENAME = "thiscloud-voice-settings.json";

export const VOICE_DICTATION_ENGINES = ["auto", "tinyasr", "parakeet", "whisper"];
export const VOICE_TRANSCRIBE_ENGINES = ["auto", "tinyasr", "whisper"];
export const VOICE_LANGUAGES = ["es", "en", "pt", "it", "auto"];

export const DEFAULT_VOICE_SETTINGS = Object.freeze({
  dictationEngine: "auto",
  transcribeEngine: "auto",
  language: "es",
});

export const VOICE_DICTATION_ENGINE_OPTIONS = Object.freeze([
  {
    id: "auto",
    label: "Automático (TinyASR → Parakeet)",
    description: "Usa Telegram TinyASR INT4 (~90 MiB RAM, 0 VRAM) si está instalado; cae a Parakeet CPU si falta.",
  },
  {
    id: "tinyasr",
    label: "TinyASR INT4 · CPU (~90 MiB RAM)",
    description: "Binario nativo Rust (~36 MB disco), streaming + EOU + context biasing con tu diccionario.",
  },
  {
    id: "parakeet",
    label: "Parakeet TDT 0.6B v3 · CPU (~1.1 GB RAM)",
    description: "Modelo multilingüe de NVIDIA vía sherpa-onnx (25 idiomas, 0 VRAM).",
  },
  {
    id: "whisper",
    label: "Whisper large-v3-turbo · GPU NVIDIA",
    description: "Máxima precisión con CUDA (requiere GPU NVIDIA con VRAM disponible).",
  },
]);

export const VOICE_TRANSCRIBE_ENGINE_OPTIONS = Object.freeze([
  {
    id: "auto",
    label: "Automático (TinyASR → Whisper)",
    description: "Usa TinyASR (~100× CPU, ~100 MiB RAM) si está listo; sino cae a faster-whisper large-v3.",
  },
  {
    id: "tinyasr",
    label: "TinyASR INT4 · Ultra-rápido CPU",
    description: "Transcribe audios y videos largos con ~2–3 MiB de buffer y detección de idioma automática.",
  },
  {
    id: "whisper",
    label: "faster-whisper large-v3 · Máxima precisión",
    description: "Usa GPU NVIDIA (float16) con fallback a CPU int8; ideal para grabaciones muy ruidosas.",
  },
]);

export const VOICE_LANGUAGE_OPTIONS = Object.freeze([
  { id: "es", label: "Español (es)" },
  { id: "en", label: "English (en)" },
  { id: "pt", label: "Português (pt)" },
  { id: "it", label: "Italiano (it)" },
  { id: "auto", label: "Auto (tinylid en archivos)" },
]);

export function normalizeDictationEngine(value) {
  if (typeof value !== "string") return DEFAULT_VOICE_SETTINGS.dictationEngine;
  const clean = value.trim().toLowerCase();
  return VOICE_DICTATION_ENGINES.includes(clean) ? clean : DEFAULT_VOICE_SETTINGS.dictationEngine;
}

export function normalizeTranscribeEngine(value) {
  if (typeof value !== "string") return DEFAULT_VOICE_SETTINGS.transcribeEngine;
  const clean = value.trim().toLowerCase();
  return VOICE_TRANSCRIBE_ENGINES.includes(clean) ? clean : DEFAULT_VOICE_SETTINGS.transcribeEngine;
}

export function normalizeVoiceLanguage(value) {
  if (typeof value !== "string") return DEFAULT_VOICE_SETTINGS.language;
  const clean = value.trim().toLowerCase();
  return VOICE_LANGUAGES.includes(clean) ? clean : DEFAULT_VOICE_SETTINGS.language;
}

export function normalizeVoiceSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    dictationEngine: normalizeDictationEngine(src.dictationEngine),
    transcribeEngine: normalizeTranscribeEngine(src.transcribeEngine),
    language: normalizeVoiceLanguage(src.language),
  };
}

export function parseVoiceSettingsJson(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
  try {
    return normalizeVoiceSettings(JSON.parse(rawText));
  } catch {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
}

export function serializeVoiceSettingsJson(settings) {
  const normalized = normalizeVoiceSettings(settings);
  return `${JSON.stringify(normalized, null, 2)}\n`;
}

export function resolveVoiceSettingsPath(appHomeDir) {
  const base = String(appHomeDir || "").replace(/[\\/]+$/, "");
  return `${base}/data/${VOICE_SETTINGS_FILENAME}`;
}
