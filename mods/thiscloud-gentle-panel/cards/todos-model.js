function normalizeState(raw) {
  const s = typeof raw === "string" ? raw.trim().toLowerCase().replace(/[\s-]+/g, "_") : "pending";
  if (s === "in_progress" || s === "active" || s === "working" || s === "doing") return "in_progress";
  if (s === "blocked" || s === "waiting") return "blocked";
  if (s === "done" || s === "completed" || s === "complete") return "done";
  if (
    s === "cancelled"
    || s === "canceled"
    || s === "skipped"
    || s === "dropped"
    || s === "abandoned"
    || s === "obsolete"
  ) {
    return "cancelled";
  }
  return "pending";
}

function glyphForState(state) {
  if (state === "in_progress") return "◐";
  if (state === "blocked") return "⊘";
  if (state === "done") return "✓";
  if (state === "cancelled") return "×";
  return "○";
}

function isLightHex(hex) {
  if (typeof hex !== "string" || !/^#[0-9a-fA-F]{6}$/.test(hex)) return false;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.55;
}

/**
 * Returns an unmistakable green color for completed To Do rows adapted to dark or light themes.
 */
export function resolveDoneColor(themeColors) {
  return isLightHex(themeColors?.background) ? "#15803d" : "#4ade80";
}

/**
 * Resolves the best path/URL pointing to where this To Do lives:
 *  1. Matching ODD task file (`<cwd>/odd/tasks/<feature>.md`) when detected
 *  2. Pi session JSONL file (`identity.sessionFile`) where `gentle-todo-state` is stored
 *  3. Desktop feed JSON snapshot path (`snapshot.sourcePath`)
 */
export function resolveTodoCopyUrl(snapshot, oddTaskFile = null) {
  if (typeof oddTaskFile === "string" && oddTaskFile.trim()) return oddTaskFile.trim();
  if (!snapshot) return null;
  if (typeof snapshot.identity?.sessionFile === "string" && snapshot.identity.sessionFile.trim()) {
    return snapshot.identity.sessionFile.trim();
  }
  if (typeof snapshot.sourcePath === "string" && snapshot.sourcePath.trim()) {
    return snapshot.sourcePath.trim();
  }
  return null;
}

/**
 * Finds the best matching `odd/tasks/*.md` file for the current To Do items.
 * Only returns a file whose text actually matches current todo item titles/tokens.
 */
export function matchOddTaskFile(todoItems, candidates) {
  if (!Array.isArray(todoItems) || !todoItems.length || !Array.isArray(candidates) || !candidates.length) {
    return null;
  }
  const needles = todoItems
    .map((item) => (typeof item?.title === "string" ? item.title.trim() : ""))
    .filter((t) => t.length >= 4)
    .map((title) => {
      const words = title
        .replace(/^[A-Za-z]\d+:\s*/, "")
        .toLowerCase()
        .split(/[^a-z0-9áéíóúñ]+/i)
        .filter((w) => w.length >= 4);
      return { exact: title.toLowerCase(), words };
    });

  if (!needles.length) return null;

  let best = null;
  for (const candidate of candidates) {
    if (!candidate?.path || typeof candidate?.content !== "string") continue;
    const text = candidate.content.toLowerCase();
    let score = 0;
    for (const needle of needles) {
      if (text.includes(needle.exact)) {
        score += 10;
      } else if (needle.words.length >= 2) {
        const matchedWords = needle.words.filter((w) => text.includes(w)).length;
        if (matchedWords >= Math.min(3, needle.words.length)) score += 3;
      }
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { path: candidate.path, score };
    }
  }
  return best?.path ?? null;
}

/**
 * Formats the current To Do list as a clean, ready-to-paste Markdown checklist.
 */
export function buildTodoContentCopyText(model, projectLabel = null) {
  const headerSuffix = projectLabel ? ` — ${projectLabel}` : "";
  const lines = [`# ${model.title} (${model.counterText})${headerSuffix}`];
  if (!model.items.length) {
    lines.push("", model.emptyText);
    return lines.join("\n");
  }
  lines.push("");
  for (const item of model.items) {
    if (item.state === "done") {
      lines.push(`- [x] ${item.title}`);
    } else if (item.state === "in_progress") {
      lines.push(`- [ ] [in_progress] ${item.title}`);
    } else if (item.state === "blocked") {
      lines.push(`- [ ] [blocked] ${item.title}`);
    } else if (item.state === "cancelled") {
      lines.push(`- [-] ${item.title}`);
    } else {
      lines.push(`- [ ] ${item.title}`);
    }
    if (item.note) {
      lines.push(`  - ${item.note}`);
    }
  }
  return lines.join("\n");
}

/**
 * Pure view-model builder for Card 1 (`To Do`).
 */
export function buildTodosCardModel(snapshot, options = {}) {
  const oddTaskFile = options?.oddTaskFile ?? null;
  if (!snapshot) {
    return {
      title: "To Do",
      hasSession: false,
      done: 0,
      total: 0,
      counterText: "0/0",
      truncated: false,
      items: [],
      copyUrl: null,
      emptyText: "No active Gentle Shell session in this pane",
    };
  }

  const rawTodo = snapshot.todo ?? {};
  const rawItems = Array.isArray(rawTodo.items) ? rawTodo.items : [];

  const items = rawItems.map((entry, idx) => {
    const state = normalizeState(entry?.state ?? entry?.status);
    const note = typeof entry?.note === "string" && entry.note.trim() ? entry.note.trim() : null;
    return {
      id: entry?.id ?? idx,
      title: typeof entry?.title === "string" && entry.title.trim() ? entry.title.trim() : "(untitled)",
      state,
      note,
      glyph: glyphForState(state),
      isActive: state === "in_progress",
      isBlocked: state === "blocked",
      isCompleted: state === "done",
      isCancelled: state === "cancelled",
    };
  });

  const computedDone = items.filter((item) => item.state === "done").length;
  const computedCancelled = items.filter((item) => item.state === "cancelled").length;
  const computedOpen = Math.max(0, items.length - computedDone - computedCancelled);
  const done = typeof rawTodo.progress?.done === "number" && Number.isFinite(rawTodo.progress.done)
    ? Math.max(0, Math.round(rawTodo.progress.done))
    : computedDone;
  const rawTotal = typeof rawTodo.progress?.total === "number" && Number.isFinite(rawTodo.progress.total)
    ? Math.max(0, Math.round(rawTodo.progress.total))
    : items.length;
  const hasProgressOpen = typeof rawTodo.progress?.open === "number" && Number.isFinite(rawTodo.progress.open);
  const open = hasProgressOpen ? Math.max(0, Math.round(rawTodo.progress.open)) : computedOpen;
  // Forward-compatible planned denominator: matches gentle-pi (`done + open`), automatically
  // excluding `dropped` and any future terminal non-done status.
  const total = hasProgressOpen ? done + open : Math.max(done, rawTotal - computedCancelled);

  return {
    title: "To Do",
    hasSession: true,
    done,
    total,
    rawTotal,
    open,
    dropped: computedCancelled,
    counterText: `${done}/${total}`,
    truncated: Boolean(rawTodo.truncated),
    items,
    copyUrl: resolveTodoCopyUrl(snapshot, oddTaskFile),
    emptyText: "No active todos",
  };
}
