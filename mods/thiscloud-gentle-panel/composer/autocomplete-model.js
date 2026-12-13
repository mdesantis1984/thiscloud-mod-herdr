import { resolveFileIcon } from "../cards/file-icons.js";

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
 * Normalizes `snapshot.commands` (either `{ items: [...] }` or an array) into a flat command list.
 */
export function extractSnapshotCommands(snapshot) {
  const raw = snapshot?.commands;
  const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const name = cleanText(item.name).replace(/^\/+/, "");
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({
      name,
      description: cleanText(item.description),
      source: cleanText(item.source) || "command",
      args: cleanText(item.args) || null,
      terminal: Boolean(item.terminal),
    });
  }
  return out;
}

/**
 * Builds ranked autocomplete suggestions for `/`, `@`, or `!` triggers.
 */
export function buildAutocompleteSuggestions(
  trigger,
  { commands = [], files = [], shellHistory = [], limit = 8 } = {},
) {
  if (!trigger || !trigger.mode) return [];
  const query = cleanText(trigger.query);

  if (trigger.mode === "command") {
    const ranked = [];
    for (const cmd of commands) {
      const nameScore = scoreTextMatch(cmd.name, query);
      const descScore = query && cmd.description ? scoreTextMatch(cmd.description, query) * 0.4 : -1;
      const best = Math.max(nameScore, descScore);
      if (best < 0) continue;
      ranked.push({
        score: best,
        item: {
          id: `cmd:${cmd.name}`,
          kind: "command",
          label: `/${cmd.name}`,
          insertText: `/${cmd.name} `,
          description: cmd.description || (cmd.terminal ? "Comando de terminal" : "Comando"),
          badge: cmd.source,
        },
      });
    }
    ranked.sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label));
    return ranked.slice(0, limit).map((r) => r.item);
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
    return ranked.slice(0, limit).map((r) => r.item);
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
    return ranked.slice(0, limit).map((r) => r.item);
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
