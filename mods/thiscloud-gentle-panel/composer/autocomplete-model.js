import { resolveFileIcon } from "../cards/file-icons.js";

export const HIDDEN_INTERNAL_COMMANDS = new Set([
  "gentle:desktop",
  "gentle-ui:event",
  "gentle:guide",
  "gentle:panel",
]);

const INSTANT_NATIVE_SCREEN_COMMANDS = new Set([
  "model",
  "thinking",
  "resume",
  "session",
  "login",
  "gentle:usage",
  "gentle:stats",
  "gentle:profiles",
  "gentle:changes",
  "gentle:agents",
  "gentle:yolo",
]);

const CANONICAL_FALLBACK_COMMANDS = [
  { name: "model", description: "Elegir modelo para esta sesión", source: "builtin" },
  { name: "thinking", description: "Cambiar nivel de esfuerzo de razonamiento", source: "builtin" },
  { name: "compact", description: "Compactar conversación para liberar contexto", source: "builtin" },
  { name: "resume", description: "Retomar otra sesión", source: "builtin" },
  { name: "session", description: "Ver sesiones de este proyecto", source: "builtin" },
  { name: "new", description: "Iniciar una nueva sesión", source: "builtin" },
  { name: "fork", description: "Bifurcar desde un mensaje anterior", source: "builtin" },
  { name: "tree", description: "Navegar el árbol de la sesión", source: "builtin" },
  { name: "name", description: "Renombrar la sesión actual", source: "builtin" },
  { name: "copy", description: "Copiar última respuesta del asistente", source: "builtin" },
  { name: "export", description: "Exportar sesión a HTML", source: "builtin" },
  { name: "reload", description: "Recargar extensiones, skills, prompts y temas", source: "builtin" },
  { name: "login", description: "Conectar o gestionar proveedores", source: "builtin" },
  { name: "logout", description: "Cerrar sesión de un proveedor", source: "builtin" },
  { name: "settings", description: "Abrir configuración de Pi", source: "builtin" },
  { name: "mcp", description: "Gestionar servidores MCP", source: "extension" },
  { name: "hotkeys", description: "Mostrar atajos de teclado", source: "builtin" },
  { name: "changelog", description: "Ver historial de cambios", source: "builtin" },
  { name: "clear", description: "Limpiar vista de conversación", source: "builtin" },
  { name: "quit", description: "Salir de la sesión", source: "builtin" },
  { name: "exit", description: "Salir de la sesión", source: "builtin" },
  { name: "gentle:mode", description: "Cambiar modo de permisos (normal, auto, yolo, super-yolo)", source: "extension" },
  { name: "gentle:yolo", description: "Activar modo automático de permisos", source: "extension" },
  { name: "gentle:usage", description: "Ver uso y límites de suscripción", source: "extension" },
  { name: "gentle:stats", description: "Ver estadísticas de sesiones", source: "extension" },
  { name: "gentle:profiles", description: "Gestionar perfiles de modelos", source: "extension" },
  { name: "gentle:changes", description: "Ver cambios git capturados", source: "extension" },
  { name: "gentle:agents", description: "Ver subagentes activos", source: "extension" },
  { name: "gentle:status", description: "Ver estado de Gentle Shell", source: "extension" },
];

const DEFAULT_SHELL_SUGGESTIONS = [
  { cmd: "git status", description: "Estado actual del repositorio" },
  { cmd: "git diff --stat", description: "Resumen de archivos modificados" },
  { cmd: "git log -n 10 --oneline", description: "Últimos 10 commits" },
  { cmd: "npm test", description: "Ejecutar suite de tests" },
  { cmd: "npm run check", description: "Ejecutar validación completa" },
  { cmd: "ls -la", description: "Listar archivos del directorio" },
];

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Detects whether the current composer text ends with an active `/`, `@`, or `!` autocomplete trigger.
 */
export function detectAutocompleteTrigger(text) {
  if (typeof text !== "string" || !text.length) return null;

  // 1. Slash command at start of input (single line, before first space)
  if (text.startsWith("/") && !text.includes("\n") && !text.includes(" ")) {
    return {
      mode: "command",
      query: text.slice(1),
      replaceStart: 0,
      replaceEnd: text.length,
    };
  }

  // 2. Shell command at start of input (`!cmd`)
  if (text.startsWith("!") && !text.includes("\n")) {
    return {
      mode: "shell",
      query: text.slice(1).trimStart(),
      replaceStart: 0,
      replaceEnd: text.length,
    };
  }

  // 3. `@file` reference at the end of the current text (preceded by start or whitespace)
  const atMatch = /(^|[\s([{"'])@([^\s]*)$/.exec(text);
  if (atMatch) {
    const token = atMatch[2] ?? "";
    const replaceStart = text.length - token.length - 1;
    return {
      mode: "file",
      query: token,
      replaceStart,
      replaceEnd: text.length,
    };
  }

  return null;
}

function scoreTextMatch(candidate, query) {
  const hay = candidate.toLowerCase();
  const q = query.toLowerCase();
  if (!q) return 10;
  if (hay === q) return 1000;
  if (hay.startsWith(q)) return 600 - (hay.length - q.length) * 0.2;
  const colonIdx = hay.indexOf(`:${q}`);
  if (colonIdx >= 0) return 450 - colonIdx;
  const slashIdx = hay.lastIndexOf(`/${q}`);
  if (slashIdx >= 0) return 420 - (hay.length - slashIdx) * 0.2;
  const subIdx = hay.indexOf(q);
  if (subIdx >= 0) return 250 - subIdx;

  // Ordered subsequence fuzzy match
  let qi = 0;
  let score = 0;
  for (let i = 0; i < hay.length && qi < q.length; i += 1) {
    if (hay[i] === q[qi]) {
      score += 10;
      qi += 1;
    }
  }
  return qi === q.length ? 80 + score - hay.length * 0.1 : -1;
}

/**
 * Merges uncapped live `snapshot.thiscloudCommands`, `snapshot.commands`, and
 * canonical Pi/Gentle-Shell built-ins fallback, deduplicated by lowercase name
 * while hiding internal-only plumbing commands matching `gentle-shell-gpui`.
 */
export function extractSnapshotCommands(snapshot) {
  const live = Array.isArray(snapshot?.thiscloudCommands) ? snapshot.thiscloudCommands : [];
  const raw = snapshot?.commands;
  const feedItems = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
  const seen = new Set();
  const out = [];
  const pushList = (list) => {
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const name = cleanText(item.name).replace(/^\/+/, "");
      if (!name) continue;
      const key = name.toLowerCase();
      if (HIDDEN_INTERNAL_COMMANDS.has(key) || seen.has(key)) continue;
      seen.add(key);
      out.push({
        name,
        description: cleanText(item.description),
        source: cleanText(item.source) || "command",
        args: cleanText(item.args) || null,
        terminal: Boolean(item.terminal),
      });
    }
  };
  pushList(live);
  pushList(feedItems);
  pushList(CANONICAL_FALLBACK_COMMANDS);
  return out;
}

const PERMISSION_MODE_ALIASES = new Map([
  ["normal", "normal"],
  ["plan", "plan"],
  ["auto", "auto"],
  ["yolo", "yolo"],
  ["super-yolo", "super-yolo"],
  ["super_yolo", "super-yolo"],
]);

/**
 * Classifies how a submitted slash or `!` command should be dispatched:
 * - `native_screen`: opens a native Herdr UI screen/modal/popover directly
 * - `prompt_template`: prompt template or `skill:*` command routed through Pi prompt expansion
 * - `editor_command`: all other Pi built-ins, extension commands, and `!` shell commands
 */
export function classifySlashCommandRoute(rawText, commands = []) {
  const trimmed = cleanText(rawText);
  if (!trimmed) return { route: "editor_command", command: "", args: "" };
  if (trimmed.startsWith("!")) {
    return { route: "editor_command", command: "!", args: trimmed.slice(1).trim() };
  }
  if (!trimmed.startsWith("/")) {
    return { route: "prompt", command: "", args: trimmed };
  }
  const spaceIdx = trimmed.search(/\s/);
  const command = (spaceIdx === -1 ? trimmed.slice(1) : trimmed.slice(1, spaceIdx)).toLowerCase();
  const args = spaceIdx === -1 ? "" : trimmed.slice(spaceIdx + 1).trim();

  if (!args) {
    if (command === "model") return { route: "native_screen", screen: "model_picker", command, args };
    if (command === "thinking") return { route: "native_screen", screen: "effort", command, args };
    if (command === "resume" || command === "session") return { route: "native_screen", screen: "sessions", command, args };
    if (command === "gentle:usage" || command === "gentle:stats") return { route: "native_screen", screen: "usage", command, args };
    if (command === "gentle:profiles") return { route: "native_screen", screen: "profiles", command, args };
    if (command === "gentle:changes") return { route: "native_screen", screen: "changes", command, args };
    if (command === "gentle:agents") return { route: "native_screen", screen: "agents", command, args };
    if (command === "login") return { route: "native_screen", screen: "providers", command, args };
    if (command === "gentle:yolo") {
      return { route: "native_screen", screen: "permission_mode", command, args, mode: "auto" };
    }
    if (command === "gentle:mode") {
      return { route: "native_screen", screen: "permission_mode", command, args, mode: null };
    }
  } else if (command === "gentle:mode") {
    const mode = PERMISSION_MODE_ALIASES.get(args.toLowerCase()) ?? null;
    if (mode) {
      return { route: "native_screen", screen: "permission_mode", command, args, mode };
    }
  }

  const matched = Array.isArray(commands)
    ? commands.find((c) => typeof c?.name === "string" && c.name.toLowerCase() === command)
    : null;
  if (command.startsWith("skill:") || matched?.source === "prompt" || matched?.source === "skill") {
    return { route: "prompt_template", command, args };
  }
  return { route: "editor_command", command, args };
}

/**
 * Matches `gentle-shell-gpui` slash menu Enter rules:
 * executes immediately when the user already typed the exact command or picks an
 * instant no-arg native screen command; otherwise completes `"/{name} "`.
 */
export function shouldSubmitSlashOnEnter(rawText, selectedItem) {
  if (!selectedItem || selectedItem.kind !== "command") return false;
  const typed = cleanText(rawText).toLowerCase();
  const label = cleanText(selectedItem.label).toLowerCase();
  if (typed && label && typed === label) return true;
  return Boolean(selectedItem.instantExecute);
}

/**
 * Builds ranked autocomplete suggestions for `/`, `@`, or `!` triggers.
 */
export function buildAutocompleteSuggestions(
  trigger,
  { commands = [], files = [], shellHistory = [], limit } = {},
) {
  if (!trigger || !trigger.mode) return [];
  const query = cleanText(trigger.query);
  const resolvedLimit = typeof limit === "number" && limit > 0
    ? limit
    : trigger.mode === "command"
      ? 400
      : 8;

  if (trigger.mode === "command") {
    const sourceRank = (src) => {
      if (src === "builtin") return 30;
      if (src === "extension") return 20;
      if (src === "prompt") return 10;
      return 0;
    };
    const ranked = [];
    for (const cmd of commands) {
      const nameScore = scoreTextMatch(cmd.name, query);
      const descLower = cmd.description ? cmd.description.toLowerCase() : "";
      const queryLower = query.toLowerCase();
      const descIdx = queryLower && descLower ? descLower.indexOf(queryLower) : -1;
      const descScore = descIdx >= 0 ? Math.max(20, 120 - descIdx * 0.5) : -1;
      const best = Math.max(nameScore, descScore);
      if (best < 0) continue;
      const lowerName = cmd.name.toLowerCase();
      const tieBonus = query ? 0 : sourceRank(cmd.source);
      ranked.push({
        score: best + tieBonus,
        item: {
          id: `cmd:${cmd.name}`,
          kind: "command",
          label: `/${cmd.name}`,
          insertText: `/${cmd.name} `,
          description: cmd.description || (cmd.terminal ? "Comando de terminal" : "Comando"),
          badge: cmd.source,
          instantExecute: INSTANT_NATIVE_SCREEN_COMMANDS.has(lowerName),
        },
      });
    }
    ranked.sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label));
    return ranked.slice(0, resolvedLimit).map((r) => r.item);
  }

  if (trigger.mode === "file") {
    const ranked = [];
    for (const relPath of files) {
      if (typeof relPath !== "string" || !relPath) continue;
      const base = relPath.includes("/") ? relPath.slice(relPath.lastIndexOf("/") + 1) : relPath;
      const baseScore = scoreTextMatch(base, query);
      const pathScore = scoreTextMatch(relPath, query);
      const best = Math.max(baseScore + (baseScore >= 0 ? 60 : 0), pathScore);
      if (best < 0) continue;
      const parentDir = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : ".";
      const iconInfo = resolveFileIcon(base, false);
      ranked.push({
        score: best,
        item: {
          id: `file:${relPath}`,
          kind: "file",
          label: base,
          insertText: `@${relPath} `,
          description: parentDir,
          icon: iconInfo.icon,
          iconColor: iconInfo.color,
        },
      });
    }
    ranked.sort((a, b) => b.score - a.score || a.item.label.length - b.item.label.length || a.item.insertText.localeCompare(b.item.insertText));
    return ranked.slice(0, resolvedLimit).map((r) => r.item);
  }

  if (trigger.mode === "shell") {
    const seen = new Set();
    const pool = [];
    for (const hist of shellHistory) {
      const clean = cleanText(hist).replace(/^!+/, "").trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      pool.push({ cmd: clean, description: "Reciente en esta sesión", badge: "hist" });
    }
    for (const def of DEFAULT_SHELL_SUGGESTIONS) {
      if (seen.has(def.cmd)) continue;
      seen.add(def.cmd);
      pool.push({ cmd: def.cmd, description: def.description, badge: "bash" });
    }
    const ranked = [];
    for (const entry of pool) {
      const score = scoreTextMatch(entry.cmd, query);
      if (score < 0) continue;
      ranked.push({
        score: score + (entry.badge === "hist" ? 40 : 0),
        item: {
          id: `sh:${entry.cmd}`,
          kind: "shell",
          label: `!${entry.cmd}`,
          insertText: `!${entry.cmd}`,
          description: entry.description,
          badge: entry.badge,
        },
      });
    }
    ranked.sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label));
    return ranked.slice(0, resolvedLimit).map((r) => r.item);
  }

  return [];
}

/**
 * Applies the selected autocomplete suggestion cleanly onto the composer text.
 */
export function applyAutocompleteSuggestion(text, trigger, suggestion) {
  if (typeof text !== "string" || !trigger || !suggestion) return text ?? "";
  const start = Math.max(0, Math.min(text.length, trigger.replaceStart ?? 0));
  const end = Math.max(start, Math.min(text.length, trigger.replaceEnd ?? text.length));
  return `${text.slice(0, start)}${suggestion.insertText}${text.slice(end)}`;
}
