import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { PANEL_FEATURES } from "../../../mods/thiscloud-gentle-panel/core/feature-registry.js";
import { RAIL_SECTIONS, normalizeRailSection } from "../../../mods/thiscloud-gentle-panel/shell/rail-model.js";
import {
  DEFAULT_NOTE_COLOR,
  DEFAULT_NOTE_FONT_COLOR,
  DEFAULT_NOTE_FONT_SIZE,
  NOTE_FONT_SIZES,
  NOTE_POSTIT_COLORS,
  NOTE_TEXT_COLORS,
  adoptLegacyUnscopedNotes,
  applyBlockListFormat,
  applyInlineFormat,
  buildNotesExportFilename,
  createNote,
  deleteNote,
  duplicateNote,
  filterAndSortNotes,
  formatNotesExportMarkdown,
  getNoteFontSizeSpec,
  getNotePostitColorSpec,
  isDarkHexColor,
  mergeNotesStores,
  normalizeNotesStore,
  noteMatchesScope,
  parseNoteRichBlocks,
  pasteTextIntoNote,
  resolveNoteScope,
  resolveNoteTextColorPalette,
  resolveNotesDiskFilePath,
  resolvePostitColorPalette,
  stripRichTextToPlain,
  togglePinNote,
  upsertNote,
} from "../../../mods/thiscloud-gentle-panel/features/notes/notes-model.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");

test("TMH-80: Notes is registered in PANEL_FEATURES, RAIL_SECTIONS, and has a valid SVG icon", () => {
  const feature = PANEL_FEATURES.find((f) => f.id === "notes");
  assert.ok(feature, "notes feature must be registered in PANEL_FEATURES");
  assert.equal(feature.dir, "features/notes");
  assert.equal(feature.kind, "card");

  const rail = RAIL_SECTIONS.find((s) => s.id === "notes");
  assert.ok(rail, "notes section must exist in RAIL_SECTIONS");
  assert.equal(rail.label, "Notas");
  assert.equal(normalizeRailSection("notes"), "notes");
  assert.equal(fs.existsSync(path.join(REPO_ROOT, rail.icon)), true, `missing icon ${rail.icon}`);
});

test("TMH-80: palettes expose post-it colors, font colors, and font sizes with safe fallbacks", () => {
  assert.ok(NOTE_POSTIT_COLORS.length >= 6);
  assert.ok(NOTE_TEXT_COLORS.length >= 6);
  assert.deepEqual(
    NOTE_FONT_SIZES.map((s) => s.id),
    ["sm", "md", "lg", "xl"],
  );

  const fallbackColor = getNotePostitColorSpec("nonexistent");
  assert.equal(fallbackColor.id, DEFAULT_NOTE_COLOR);
  assert.match(fallbackColor.bg, /^#[0-9a-f]{6}$/i);
  assert.match(fallbackColor.ink, /^#[0-9a-f]{6}$/i);

  const fallbackSize = getNoteFontSizeSpec("huge");
  assert.equal(fallbackSize.id, DEFAULT_NOTE_FONT_SIZE);
  assert.ok(fallbackSize.px > 0);
});

test("TMH-80: notes CRUD, normalization, pin ordering, duplication, and rich-text-aware search", () => {
  const n1 = createNote({
    id: "n-1",
    title: "Ideas release",
    content: "**Importante**: revisar {color:#dc2626}bloqueadores{/color}",
    color: "yellow",
    now: 1000,
  });
  const n2 = createNote({
    id: "n-2",
    title: "Lista compra",
    content: "- Café\n- Yerba",
    color: "mint",
    pinned: true,
    now: 900,
  });

  // Pinned always first, then createdAt asc so new notes stack one below the other without jumping on edit
  const n3 = createNote({
    id: "n-3",
    title: "Tercera nota",
    content: "Debajo de n-1",
    color: "sky",
    now: 1500,
  });
  let store = normalizeNotesStore({ notes: [n3, n1, n2] });
  assert.equal(store.notes.length, 3);

  let visible = filterAndSortNotes(store.notes);
  assert.deepEqual(
    visible.map((n) => n.id),
    ["n-2", "n-1", "n-3"],
  );

  // Editing n-1 updates updatedAt but keeps its stack order above n-3
  const editedFirst = upsertNote(store.notes, { ...n1, content: "Editado" }, 5000);
  assert.deepEqual(
    filterAndSortNotes(editedFirst).map((n) => n.id),
    ["n-2", "n-1", "n-3"],
  );

  // Search matches stripped text inside rich tags without false matches on markup syntax
  assert.deepEqual(
    filterAndSortNotes(store.notes, { query: "bloqueadores" }).map((n) => n.id),
    ["n-1"],
  );
  assert.deepEqual(
    filterAndSortNotes(store.notes, { query: "dc2626" }).map((n) => n.id),
    [],
  );

  // Color filter works
  assert.deepEqual(
    filterAndSortNotes(store.notes, { colorFilter: "mint" }).map((n) => n.id),
    ["n-2"],
  );

  // Upsert updates existing note and keeps default safe fields
  const updated = upsertNote(store.notes, { ...n1, title: "Ideas v2", color: "invalid-color" }, 2000);
  const edited = updated.find((n) => n.id === "n-1");
  assert.equal(edited.title, "Ideas v2");
  assert.equal(edited.color, DEFAULT_NOTE_COLOR);
  assert.equal(edited.updatedAt, 2000);

  // Toggle pin
  const unpinned = togglePinNote(updated, "n-2", 2100);
  assert.equal(unpinned.find((n) => n.id === "n-2").pinned, false);

  // Duplicate
  const duplicated = duplicateNote(unpinned, "n-1", { id: "n-1-copy", now: 2200 });
  const copy = duplicated.find((n) => n.id === "n-1-copy");
  assert.ok(copy);
  assert.match(copy.title, /Ideas v2/);
  assert.equal(copy.content, n1.content);
  assert.equal(copy.pinned, false);

  // Delete
  const afterDelete = deleteNote(duplicated, "n-2");
  assert.equal(afterDelete.some((n) => n.id === "n-2"), false);
  assert.equal(afterDelete.length, 3);
});

test("TMH-80: parseNoteRichBlocks parses bold, italic, underline, strike, color, size, bullets, and ordered lists safely", () => {
  const content = [
    "Hola **negrita** y *itálica* y __subrayado__ y ~~tachado~~",
    "{color:#dc2626}{size:lg}**Alerta roja**{/size}{/color}",
    "- Primer ítem con *énfasis*",
    "1. Paso uno",
    "2. Paso dos con {color:not-a-hex}seguro{/color}",
    "",
    "Texto con **sin cerrar y {size:xl}tamaño roto",
  ].join("\n");

  const blocks = parseNoteRichBlocks(content, {
    defaultSize: DEFAULT_NOTE_FONT_SIZE,
    defaultColor: DEFAULT_NOTE_FONT_COLOR,
  });

  assert.equal(blocks.length, 7);
  assert.equal(blocks[0].kind, "paragraph");
  assert.ok(blocks[0].spans.some((s) => s.text === "negrita" && s.bold));
  assert.ok(blocks[0].spans.some((s) => s.text === "itálica" && s.italic));
  assert.ok(blocks[0].spans.some((s) => s.text === "subrayado" && s.underline));
  assert.ok(blocks[0].spans.some((s) => s.text === "tachado" && s.strike));

  // Nested color + size + bold
  assert.equal(blocks[1].kind, "paragraph");
  assert.equal(blocks[1].spans.length, 1);
  assert.deepEqual(blocks[1].spans[0], {
    text: "Alerta roja",
    bold: true,
    italic: false,
    underline: false,
    strike: false,
    color: "#dc2626",
    size: "lg",
  });

  // Bullet & ordered
  assert.equal(blocks[2].kind, "bullet");
  assert.ok(blocks[2].spans.some((s) => s.text === "énfasis" && s.italic));

  assert.equal(blocks[3].kind, "ordered");
  assert.equal(blocks[3].marker, "1.");
  assert.equal(blocks[4].kind, "ordered");
  assert.equal(blocks[4].marker, "2.");
  // Invalid hex color must NOT leak as color
  assert.ok(blocks[4].spans.every((s) => !s.color || /^#[0-9a-f]{6}$/i.test(s.color)));

  // Spacer & unclosed syntax never crash
  assert.equal(blocks[5].kind, "spacer");
  assert.equal(blocks[6].kind, "paragraph");
  assert.ok(blocks[6].spans.map((s) => s.text).join("").includes("Texto con"));

  // Plain-text stripper removes formatting markers cleanly
  assert.equal(
    stripRichTextToPlain("{color:#2563eb}**Hola**{/color} __mundo__ ~~viejo~~ {size:lg}grande{/size}"),
    "Hola mundo viejo grande",
  );
});

test("TMH-80: applyInlineFormat wraps, toggles off, handles empty cursors, and replaces color/size cleanly", () => {
  // Wrap selection with bold
  const bolded = applyInlineFormat("hola mundo", { start: 5, end: 10 }, { kind: "bold" });
  assert.equal(bolded.text, "hola **mundo**");
  assert.deepEqual(bolded.range, { start: 7, end: 12 });

  // Toggle bold OFF when inner text is selected
  const unbolded = applyInlineFormat(bolded.text, bolded.range, { kind: "bold" });
  assert.equal(unbolded.text, "hola mundo");
  assert.deepEqual(unbolded.range, { start: 5, end: 10 });

  // Toggle bold OFF when markers themselves are included in selection
  const unboldedOuter = applyInlineFormat("hola **mundo**", { start: 5, end: 14 }, { kind: "bold" });
  assert.equal(unboldedOuter.text, "hola mundo");
  assert.deepEqual(unboldedOuter.range, { start: 5, end: 10 });

  // Italic, underline, strike
  assert.equal(applyInlineFormat("abc", { start: 0, end: 3 }, { kind: "italic" }).text, "*abc*");
  assert.equal(applyInlineFormat("abc", { start: 0, end: 3 }, { kind: "underline" }).text, "__abc__");
  assert.equal(applyInlineFormat("abc", { start: 0, end: 3 }, { kind: "strike" }).text, "~~abc~~");

  // Empty cursor inserts markers and centers cursor
  const empty = applyInlineFormat("hola ", { start: 5, end: 5 }, { kind: "bold" });
  assert.equal(empty.text, "hola ****");
  assert.deepEqual(empty.range, { start: 7, end: 7 });

  // Color wrap & replace existing color without stacking tags
  const red = applyInlineFormat("hola mundo", { start: 5, end: 10 }, { kind: "color", value: "#dc2626" });
  assert.equal(red.text, "hola {color:#dc2626}mundo{/color}");
  const blue = applyInlineFormat(red.text, red.range, { kind: "color", value: "#2563eb" });
  assert.equal(blue.text, "hola {color:#2563eb}mundo{/color}");
  const cleared = applyInlineFormat(blue.text, blue.range, { kind: "color", value: "auto" });
  assert.equal(cleared.text, "hola mundo");

  // Size wrap & replace
  const lg = applyInlineFormat("título", { start: 0, end: 6 }, { kind: "size", value: "lg" });
  assert.equal(lg.text, "{size:lg}título{/size}");
  const xl = applyInlineFormat(lg.text, lg.range, { kind: "size", value: "xl" });
  assert.equal(xl.text, "{size:xl}título{/size}");
});

test("TMH-80: applyBlockListFormat toggles bullets and ordered numbering across single and multiple lines", () => {
  // Multi-line bullets
  const b1 = applyBlockListFormat("Uno\nDos\nTres", { start: 0, end: 12 }, "bullet");
  assert.equal(b1.text, "- Uno\n- Dos\n- Tres");

  // Toggle bullets OFF
  const bOff = applyBlockListFormat(b1.text, { start: 0, end: b1.text.length }, "bullet");
  assert.equal(bOff.text, "Uno\nDos\nTres");

  // Convert bullets directly to ordered list
  const ordered = applyBlockListFormat(b1.text, { start: 0, end: b1.text.length }, "ordered");
  assert.equal(ordered.text, "1. Uno\n2. Dos\n3. Tres");

  // Toggle ordered OFF
  const oOff = applyBlockListFormat(ordered.text, { start: 0, end: ordered.text.length }, "ordered");
  assert.equal(oOff.text, "Uno\nDos\nTres");

  // Single-line empty editor starts a list cleanly
  const single = applyBlockListFormat("", { start: 0, end: 0 }, "bullet");
  assert.equal(single.text, "- ");
  assert.deepEqual(single.range, { start: 2, end: 2 });
});

test("TMH-80: pasteTextIntoNote inserts at range when editing and appends cleanly when inactive", () => {
  // Editing mode replaces selected range and advances cursor
  const r1 = pasteTextIntoNote("Hola mundo", { start: 5, end: 10 }, "Herdr", { isEditing: true });
  assert.equal(r1.changed, true);
  assert.equal(r1.text, "Hola Herdr");
  assert.deepEqual(r1.range, { start: 10, end: 10 });

  // Inactive card with existing content appends on a new line
  const r2 = pasteTextIntoNote("Línea 1", null, "Línea 2", { isEditing: false });
  assert.equal(r2.changed, true);
  assert.equal(r2.text, "Línea 1\nLínea 2");

  // Inactive empty card sets text directly without leading newline
  const r3 = pasteTextIntoNote("", null, "Pegado directo", { isEditing: false });
  assert.equal(r3.changed, true);
  assert.equal(r3.text, "Pegado directo");

  // Empty clipboard is a safe no-op
  const r4 = pasteTextIntoNote("Existente", { start: 0, end: 0 }, "", { isEditing: true });
  assert.equal(r4.changed, false);
  assert.equal(r4.text, "Existente");
});

test("TMH-80: notes-view edits inline inside each card with copy/paste buttons and no separate modal/menu screen", () => {
  const viewSrc = fs.readFileSync(
    path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/features/notes/notes-view.js"),
    "utf8",
  );
  const richViewSrc = fs.readFileSync(
    path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/features/notes/notes-rich-view.js"),
    "utf8",
  );
  assert.doesNotMatch(viewSrc + richViewSrc, /["']transparent["']/i, "GPUI rejects 'transparent' as a color value");
  assert.doesNotMatch(viewSrc, /notes-back-to-list/, "Must not navigate to a separate full-screen editor view");
  assert.match(viewSrc, /note-card-copy-/, "Every card header must include inline Copy button");
  assert.match(viewSrc, /note-card-paste-/, "Every card header must include inline Paste button");
  assert.match(richViewSrc, /note-format-toolbar/, "Active card must render inline mini-ribbon");
  assert.match(viewSrc, /notes-export-btn/, "Header must expose Exportar button below Nueva");
  assert.equal(
    fs.existsSync(path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/icons/clipboard-paste.svg")),
    true,
    "clipboard-paste.svg icon must exist",
  );
  assert.equal(
    fs.existsSync(path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/icons/download.svg")),
    true,
    "download.svg icon must exist",
  );
});

test("TMH-80: durable store merge recovers disk notes, resolves newer edits, and honors delete tombstones", () => {
  const diskOnly = createNote({ id: "disk-1", title: "Desde disco", content: "Persistente", now: 1000 });
  const sharedOld = createNote({ id: "shared-1", title: "Viejo", content: "v1", now: 1000 });
  const sharedNew = { ...sharedOld, title: "Nuevo", content: "v2", updatedAt: 2000 };
  const deletedNote = createNote({ id: "del-1", title: "Borrada", content: "chau", now: 1000 });

  // Local cache empty (e.g. after Herdr reset) -> recovers everything from disk
  const recovered = mergeNotesStores(
    normalizeNotesStore({ notes: [] }),
    normalizeNotesStore({ notes: [diskOnly, sharedOld] }),
  );
  assert.deepEqual(
    recovered.notes.map((n) => n.id).sort(),
    ["disk-1", "shared-1"],
  );

  // Merge prefers newer updatedAt and respects deletedIds tombstone
  const merged = mergeNotesStores(
    normalizeNotesStore({ notes: [sharedNew], deletedIds: { "del-1": 1500 } }, 2500),
    normalizeNotesStore({ notes: [diskOnly, sharedOld, deletedNote], deletedIds: {} }, 2500),
    2500,
  );
  assert.equal(merged.notes.find((n) => n.id === "shared-1")?.title, "Nuevo");
  assert.equal(merged.notes.some((n) => n.id === "disk-1"), true);
  assert.equal(merged.notes.some((n) => n.id === "del-1"), false);
  assert.equal(merged.deletedIds["del-1"], 1500);

  // Guard against stale `.cmd` typo on buildNodeMkdirCommand / buildOpenExternalCommand
  const mainSrc = fs.readFileSync(
    path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/main.js"),
    "utf8",
  );
  assert.doesNotMatch(mainSrc, /mkdirCmd\.cmd\b/);
  assert.doesNotMatch(mainSrc, /buildOpenExternalCommand[\s\S]{0,120}\bcmd\.cmd\b/);

  // Cross-platform disk path builder handles POSIX and Windows appHome cleanly
  assert.equal(
    resolveNotesDiskFilePath("/home/user/.config/herdr-app/"),
    "/home/user/.config/herdr-app/data/thiscloud-notes/notes.json",
  );
  assert.equal(
    resolveNotesDiskFilePath("C:\\Users\\pabeliz\\.config\\herdr-app\\"),
    "C:/Users/pabeliz/.config/herdr-app/data/thiscloud-notes/notes.json",
  );
});

test("TMH-80: formatNotesExportMarkdown and buildNotesExportFilename export all notes cleanly", () => {
  const n1 = createNote({
    id: "exp-1",
    title: "Primero",
    content: "Texto **negrita**, *itálica*, __subrayado__, ~~tachado~~ y {color:#dc2626}{size:lg}rojo{/size}{/color}\n- Uno\n1. Paso",
    color: "yellow",
    now: Date.UTC(2026, 11, 28, 14, 0, 0),
  });
  const n2 = createNote({
    id: "exp-2",
    title: "Fijada",
    content: "Importante arriba",
    color: "sky",
    pinned: true,
    now: Date.UTC(2026, 11, 28, 14, 5, 0),
  });

  const md = formatNotesExportMarkdown([n1, n2], { exportedAt: Date.UTC(2026, 11, 28, 14, 30, 0) });
  assert.match(md, /^# Notas — Thiscloud Mod Herdr/);
  assert.match(md, /Total: 2 notas/);
  // Pinned note exported first
  assert.ok(md.indexOf("## ★ Fijada") < md.indexOf("## Primero"));
  assert.match(md, /Color: Celeste/);
  assert.match(md, /Color: Amarillo/);
  assert.match(md, /\*\*negrita\*\*/);
  assert.match(md, /\*itálica\*/);
  assert.match(md, /<u>subrayado<\/u>/);
  assert.match(md, /~~tachado~~/);
  assert.match(md, /y rojo/);
  assert.doesNotMatch(md, /\{color:/);
  assert.doesNotMatch(md, /\{size:/);

  const fname = buildNotesExportFilename(new Date(2026, 11, 28, 11, 35, 9));
  assert.equal(fname, "thiscloud-notas-20261228-113509.md");
});

test("TMH-80: Post-it palettes enforce high-contrast editorBg against GPUI caret on both dark and light themes", () => {
  const luminance = (hex) => {
    const clean = hex.replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  assert.equal(isDarkHexColor("#14151c"), true);
  assert.equal(isDarkHexColor("#f8fafc"), false);

  for (const color of NOTE_POSTIT_COLORS) {
    const darkPalette = resolvePostitColorPalette(color.id, { isDarkTheme: true });
    assert.ok(
      luminance(darkPalette.editorBg) < 0.22,
      `dark theme ${color.id} editorBg (${darkPalette.editorBg}) must stay dark so GPUI light caret stays visible`,
    );
    assert.ok(
      luminance(darkPalette.ink) > 0.72,
      `dark theme ${color.id} ink (${darkPalette.ink}) must be high-contrast light`,
    );

    const lightPalette = resolvePostitColorPalette(color.id, { isDarkTheme: false });
    assert.ok(
      luminance(lightPalette.editorBg) > 0.7,
      `light theme ${color.id} editorBg (${lightPalette.editorBg}) must stay light so GPUI dark caret stays visible`,
    );
    assert.ok(
      luminance(lightPalette.ink) < 0.2,
      `light theme ${color.id} ink (${lightPalette.ink}) must be high-contrast dark`,
    );
  }

  assert.ok(resolveNoteTextColorPalette({ isDarkTheme: true }).length >= 7);
  assert.ok(resolveNoteTextColorPalette({ isDarkTheme: false }).length >= 7);
});

test("TMH-80: notes are strictly scoped per workspace + agent, follow resumed sessionId, and safely adopt legacy notes", () => {
  const scopeA1 = resolveNoteScope({
    spaceId: "sp-a",
    spaceName: "Thiscloud Center",
    cwd: "/repos/thiscloud-center",
    terminal: "t3h",
    sessionId: "sess-1",
    agentLabel: "Arreglos Fix",
  });
  const scopeA2 = resolveNoteScope({
    spaceId: "sp-a",
    spaceName: "Thiscloud Center",
    cwd: "/repos/thiscloud-center",
    terminal: "t3j",
    sessionId: "sess-2",
    agentLabel: "Bases",
  });
  const scopeB1 = resolveNoteScope({
    spaceId: "sp-b",
    spaceName: "HomeLab",
    cwd: "/repos/homelab",
    terminal: "t2p",
    sessionId: "sess-3",
    agentLabel: "Monitor",
  });
  const scopeA1Resumed = resolveNoteScope({
    spaceId: "sp-a",
    spaceName: "Thiscloud Center",
    cwd: "/repos/thiscloud-center",
    terminal: "t99",
    sessionId: "sess-1",
    agentLabel: "Arreglos Fix",
  });

  const noteA1 = createNote({ id: "na1", title: "Note A1", scope: scopeA1, now: 1000 });
  const noteA2 = createNote({ id: "na2", title: "Note A2", scope: scopeA2, now: 1100 });
  const noteB1 = createNote({ id: "nb1", title: "Note B1", scope: scopeB1, now: 1200 });
  const legacy = createNote({ id: "leg", title: "Prueba legacy", now: 900 });

  assert.equal(noteMatchesScope(noteA1, scopeA1), true);
  assert.equal(noteMatchesScope(noteA1, scopeA2), false);
  assert.equal(noteMatchesScope(noteA1, scopeB1), false);
  // Resuming the same session in a new terminal inside the same workspace keeps its notes
  assert.equal(noteMatchesScope(noteA1, scopeA1Resumed), true);

  assert.deepEqual(
    filterAndSortNotes([noteA1, noteA2, noteB1], { scope: scopeA1 }).map((n) => n.id),
    ["na1"],
  );
  assert.deepEqual(
    filterAndSortNotes([noteA1, noteA2, noteB1], { scope: scopeA2 }).map((n) => n.id),
    ["na2"],
  );
  assert.deepEqual(
    filterAndSortNotes([noteA1, noteA2, noteB1], { scope: scopeB1 }).map((n) => n.id),
    ["nb1"],
  );

  // Legacy unscoped notes are cleanly adopted once without altering already-scoped notes
  const adopted = adoptLegacyUnscopedNotes([legacy, noteA2], scopeA1);
  assert.equal(adopted.changed, true);
  assert.equal(adopted.notes.find((n) => n.id === "leg")?.workspaceKey, scopeA1.workspaceKey);
  assert.equal(adopted.notes.find((n) => n.id === "leg")?.agentKey, scopeA1.agentKey);
  assert.equal(adopted.notes.find((n) => n.id === "na2")?.agentKey, scopeA2.agentKey);

  // Scoped export includes workspace and agent metadata
  const scopedMd = formatNotesExportMarkdown([noteA1], { exportedAt: 2000, scope: scopeA1 });
  assert.match(scopedMd, /Espacio: Thiscloud Center/);
  assert.match(scopedMd, /Agente: Arreglos Fix/);
});
