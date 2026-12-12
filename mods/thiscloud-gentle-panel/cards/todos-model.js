function normalizeState(raw) {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "pending";
  if (s === "in_progress" || s === "active" || s === "working") return "in_progress";
  if (s === "done" || s === "completed") return "done";
  if (s === "cancelled" || s === "canceled" || s === "skipped") return "cancelled";
  return "pending";
}

function glyphForState(state) {
  if (state === "in_progress") return "◐";
  if (state === "done") return "✓";
  if (state === "cancelled") return "×";
  return "○";
}

/**
 * Pure view-model builder for Card 1 (`TODOS`), mirroring the Gentle Shell TUI sidebar card.
 */
export function buildTodosCardModel(snapshot) {
  if (!snapshot) {
    return {
      title: "TODOS",
      shortcutHint: "ctrl+shift+t",
      hasSession: false,
      done: 0,
      total: 0,
      counterText: "0/0",
      truncated: false,
      items: [],
      emptyText: "No active Gentle Shell session in this pane",
    };
  }

  const rawTodo = snapshot.todo ?? {};
  const rawItems = Array.isArray(rawTodo.items) ? rawTodo.items : [];

  const items = rawItems.map((entry, idx) => {
    const state = normalizeState(entry?.state);
    const note = typeof entry?.note === "string" && entry.note.trim() ? entry.note.trim() : null;
    return {
      id: entry?.id ?? idx,
      title: typeof entry?.title === "string" && entry.title.trim() ? entry.title.trim() : "(untitled)",
      state,
      note,
      glyph: glyphForState(state),
      isActive: state === "in_progress",
      isDone: state === "done" || state === "cancelled",
    };
  });

  const computedDone = items.filter((item) => item.state === "done").length;
  const done = typeof rawTodo.progress?.done === "number" ? rawTodo.progress.done : computedDone;
  const total = typeof rawTodo.progress?.total === "number" ? rawTodo.progress.total : items.length;

  return {
    title: "TODOS",
    shortcutHint: "ctrl+shift+t",
    hasSession: true,
    done,
    total,
    counterText: `${done}/${total}`,
    truncated: Boolean(rawTodo.truncated),
    items,
    emptyText: "No active todos",
  };
}
