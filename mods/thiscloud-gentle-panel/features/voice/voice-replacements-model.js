/**
 * Pure model for Thiscloud Mod Herdr's native Voice Replacements Dictionary
 * (`<appHome>/data/thiscloud-voice-replacements.tsv`).
 *
 * Keeps replacement rules 100% owned by Thiscloud Mod Herdr's native voice engine
 * (independent of `~/.gentle-shell/`), with hot-reload on every dictation take,
 * longest-phrase-first matching identical to `extensions/thiscloud-herdr-voice/postprocess.py`,
 * and an opt-in generic dev/AI phonetic suggestions pack.
 */

export const VOICE_REPLACEMENTS_FILENAME = "thiscloud-voice-replacements.tsv";
export const VOICE_REPLACEMENTS_SHARED_KEY = "thiscloud.voice.replacements.v1";

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

export const SUGGESTED_VOICE_REPLACEMENTS = Object.freeze([
  // MCP, prompts, APIs & Git workflow
  { from: "MSP", to: "MCP" },
  { from: "Eme Ce Pe", to: "MCP" },
  { from: "pront", to: "prompt" },
  { from: "promt", to: "prompt" },
  { from: "toquen", to: "token" },
  { from: "apí", to: "API" },
  { from: "git flow", to: "Gitflow" },
  { from: "work trick", to: "worktree" },
  { from: "work tree", to: "worktree" },
  { from: "ishu", to: "issue" },
  { from: "comit", to: "commit" },
  { from: "Git Jab", to: "GitHub" },
  { from: "Git Hap", to: "GitHub" },
  // AI models, providers & bridges
  { from: "Geminai", to: "Gemini" },
  { from: "OpenI", to: "OpenAI" },
  { from: "OpenEI", to: "OpenAI" },
  { from: "Open AI", to: "OpenAI" },
  { from: "Hat GPT", to: "ChatGPT" },
  { from: "H GPT", to: "ChatGPT" },
  { from: "chat GPT", to: "ChatGPT" },
  { from: "Chat G P T", to: "ChatGPT" },
  { from: "Antropic", to: "Anthropic" },
  { from: "Cloud Code", to: "Claude Code" },
  { from: "Cloud Eco", to: "Claude Code" },
  { from: "Claud Code", to: "Claude Code" },
  { from: "Cloud Opus", to: "Claude Opus" },
  { from: "Cloud Bridge", to: "Claude Bridge" },
  { from: "Cloud Bridget", to: "Claude Bridge" },
  { from: "Claudetim", to: "Claude Team" },
  { from: "Bridget", to: "Bridge" },
  { from: "Deep Seek", to: "DeepSeek" },
  { from: "Cuen", to: "Qwen" },
  { from: "guía local", to: "IA local" },
  { from: "Open Code", to: "OpenCode" },
  { from: "anti gravity", to: "Antigravity" },
  // Gentle Shell / Herdr / Engram ecosystem
  { from: "Yentle Shell", to: "Gentle Shell" },
  { from: "Gentle Gel", to: "Gentle Shell" },
  { from: "Jendel Gel", to: "Gentle Shell" },
  { from: "Jendelchell", to: "Gentle Shell" },
  { from: "Jendelgel", to: "Gentle Shell" },
  { from: "GentelGel", to: "Gentle Shell" },
  { from: "Gendel Shell", to: "Gentle Shell" },
  { from: "Yendel Shell", to: "Gentle Shell" },
  { from: "Jendel AI", to: "Gentle AI" },
  { from: "Gendel AI", to: "Gentle AI" },
  { from: "GentelEI", to: "Gentle AI" },
  { from: "Yendelpi", to: "Gentle Pi" },
  { from: "Herder", to: "Herdr" },
  { from: "En Gram", to: "Engram" },
  { from: "Ingram", to: "Engram" },
  { from: "engran", to: "Engram" },
  { from: "emgram", to: "Engram" },
  // Infrastructure, databases & languages
  { from: "ConfiUI", to: "ComfyUI" },
  { from: "Prosmox", to: "Proxmox" },
  { from: "Proxmos", to: "Proxmox" },
  { from: "posgres", to: "Postgres" },
  { from: "SQLlite", to: "SQLite" },
  { from: "dbevar", to: "DBeaver" },
  { from: "Doker", to: "Docker" },
  { from: "Paiton", to: "Python" },
  { from: "Rast", to: "Rust" },
  { from: "Yava Script", to: "JavaScript" },
  { from: "Taip Script", to: "TypeScript" },
  { from: "punto net", to: ".NET" },
  // Safe Spanish dictation phrases (zero false positives on standalone voseo)
  { from: "dictado por vos", to: "dictado por voz" },
  { from: "lectura por vos", to: "lectura por voz" },
]);

export function resolveVoiceReplacementsPath(appHomeDir) {
  if (typeof appHomeDir !== "string" || !appHomeDir.trim()) return null;
  const clean = appHomeDir.trim().replace(/\/+$/, "");
  return `${clean}/data/${VOICE_REPLACEMENTS_FILENAME}`;
}

function normalizeSourceKey(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function sanitizeField(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\t/g, " ").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

export function parseVoiceReplacementsTsv(raw) {
  if (typeof raw !== "string" || !raw.trim()) return [];
  const rules = [];
  const seen = new Set();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !line.includes("\t")) continue;
    const tabIdx = line.indexOf("\t");
    const from = sanitizeField(line.slice(0, tabIdx));
    const to = sanitizeField(line.slice(tabIdx + 1));
    if (!from || !to) continue;
    const key = normalizeSourceKey(from);
    if (seen.has(key)) continue;
    seen.add(key);
    rules.push({ from, to });
  }
  return rules;
}

export function serializeVoiceReplacementsTsv(rules) {
  const header = [
    "# Diccionario nativo de reemplazos de voz (Thiscloud Mod Herdr)",
    "# Formato: texto_reconocido<TAB>texto_corregido (se recarga automaticamente al iniciar cada toma)",
  ];
  const list = Array.isArray(rules) ? rules : [];
  const lines = [];
  const seen = new Set();
  for (const rule of list) {
    const from = sanitizeField(rule?.from);
    const to = sanitizeField(rule?.to);
    if (!from || !to) continue;
    const key = normalizeSourceKey(from);
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`${from}\t${to}`);
  }
  return `${header.join("\n")}\n${lines.join("\n")}${lines.length > 0 ? "\n" : ""}`;
}

export function upsertVoiceReplacementRule(rules, rawFrom, rawTo) {
  const from = sanitizeField(rawFrom);
  const to = sanitizeField(rawTo);
  if (!from || !to) {
    return { ok: false, error: "Completá tanto «Cuando escucha» como «Reemplazar por».", rules: Array.isArray(rules) ? rules : [] };
  }
  if (CONTROL_CHAR_RE.test(from) || CONTROL_CHAR_RE.test(to)) {
    return { ok: false, error: "Las reglas no pueden contener caracteres de control.", rules: Array.isArray(rules) ? rules : [] };
  }
  const key = normalizeSourceKey(from);
  const next = Array.isArray(rules) ? rules.map((r) => ({ from: r.from, to: r.to })) : [];
  const idx = next.findIndex((r) => normalizeSourceKey(r.from) === key);
  if (idx >= 0) {
    next[idx] = { from, to };
  } else {
    next.push({ from, to });
  }
  return { ok: true, rules: next, updated: idx >= 0 };
}

export function removeVoiceReplacementRule(rules, rawFrom) {
  const key = normalizeSourceKey(rawFrom);
  if (!Array.isArray(rules) || !key) return Array.isArray(rules) ? rules : [];
  return rules.filter((r) => normalizeSourceKey(r?.from) !== key);
}

export function mergeSuggestedVoiceReplacements(rules, suggestions = SUGGESTED_VOICE_REPLACEMENTS) {
  const next = Array.isArray(rules) ? rules.map((r) => ({ from: r.from, to: r.to })) : [];
  const existing = new Set(next.map((r) => normalizeSourceKey(r.from)));
  let addedCount = 0;
  for (const item of suggestions) {
    const key = normalizeSourceKey(item.from);
    if (!key || existing.has(key)) continue;
    existing.add(key);
    next.push({ from: item.from, to: item.to });
    addedCount += 1;
  }
  return { rules: next, addedCount };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Applies replacement rules with the exact same longest-phrase-first word-boundary
 * precedence as `extensions/thiscloud-herdr-voice/postprocess.py`, for live preview in Settings.
 */
export function applyVoiceReplacements(text, rules) {
  if (typeof text !== "string" || !text || !Array.isArray(rules) || rules.length === 0) {
    return typeof text === "string" ? text : "";
  }
  const sorted = rules
    .map((r, idx) => ({
      from: sanitizeField(r?.from),
      to: sanitizeField(r?.to),
      idx,
    }))
    .filter((r) => r.from && r.to)
    .sort((a, b) => {
      const wcDiff = b.from.split(" ").length - a.from.split(" ").length;
      if (wcDiff !== 0) return wcDiff;
      const lenDiff = b.from.length - a.from.length;
      if (lenDiff !== 0) return lenDiff;
      return a.idx - b.idx;
    });

  let out = text;
  for (const rule of sorted) {
    const pattern = rule.from.split(" ").map(escapeRegExp).join("\\s+");
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${pattern}(?![\\p{L}\\p{N}_])`, "giu");
    out = out.replace(re, () => rule.to);
  }
  return out;
}
