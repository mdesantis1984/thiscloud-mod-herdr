import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { PANEL_FEATURES } from "../../mods/thiscloud-gentle-panel/core/feature-registry.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");

function walkFiles(dirPath, predicate = () => true) {
  const results = [];
  if (!fs.existsSync(dirPath)) return results;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, predicate));
    } else if (predicate(full, entry.name)) {
      results.push(full);
    }
  }
  return results;
}

test("architecture: mods/ contains only active mods with zero empty ghost directories", () => {
  const modsRoot = path.join(REPO_ROOT, "mods");
  const modDirs = fs
    .readdirSync(modsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  assert.deepEqual(modDirs, ["thiscloud-gentle-panel", "thiscloud-sidebar", "thiscloud-tabs"]);

  for (const name of modDirs) {
    const modDir = path.join(modsRoot, name);
    assert.equal(fs.existsSync(path.join(modDir, "mod.json")), true, `${name} must have mod.json`);
    assert.equal(fs.existsSync(path.join(modDir, "main.js")), true, `${name} must have main.js`);
  }
});

test("architecture: repository root is free of OS junk and follows Clean top-level separation", () => {
  for (const junk of [".directory", ".DS_Store", "Thumbs.db"]) {
    assert.equal(fs.existsSync(path.join(REPO_ROOT, junk)), false, `root must not contain ${junk}`);
  }

  for (const requiredDir of [
    "presets/layouts",
    "presets/themes",
    "runtime",
    "tools",
    "tests/mods",
    "tests/extensions",
    "tests/runtime",
    "tests/repo",
    "installer",
    "extensions",
    "mods",
    "docs",
    "skill/thiscloud-mod-herdr",
  ]) {
    assert.equal(
      fs.existsSync(path.join(REPO_ROOT, requiredDir)),
      true,
      `required directory missing: ${requiredDir}`,
    );
  }

  for (const legacyDir of ["scripts", "layouts", "themes"]) {
    assert.equal(
      fs.existsSync(path.join(REPO_ROOT, legacyDir)),
      false,
      `legacy directory must be migrated cleanly: ${legacyDir}`,
    );
  }
});

test("architecture: thiscloud-gentle-panel uses core/, shared/ui/, shell/, and vertical-slice features/", async () => {
  const panelRoot = path.join(REPO_ROOT, "mods/thiscloud-gentle-panel");

  for (const legacyDir of ["cards", "composer", "rail", "ui"]) {
    assert.equal(
      fs.existsSync(path.join(panelRoot, legacyDir)),
      false,
      `legacy panel directory must be migrated: ${legacyDir}`,
    );
  }

  for (const requiredDir of ["core", "shared/ui", "shell", "features", "icons"]) {
    assert.equal(
      fs.existsSync(path.join(panelRoot, requiredDir)),
      true,
      `panel layer missing: ${requiredDir}`,
    );
  }

  // Optional local gpui-kit.d.ts (gitignored) must never be duplicated across subdirs
  const dtsFiles = walkFiles(panelRoot, (_full, name) => name === "gpui-kit.d.ts").map((f) =>
    path.relative(panelRoot, f),
  );
  assert.ok(
    dtsFiles.length === 0 || (dtsFiles.length === 1 && dtsFiles[0] === "core/types/gpui-kit.d.ts"),
    `gpui-kit.d.ts must only exist once under core/types/ if present, found: ${dtsFiles.join(", ")}`,
  );

  // Declarative feature registry matches actual vertical slices 1:1
  const registryPath = path.join(panelRoot, "core/feature-registry.js");
  assert.equal(fs.existsSync(registryPath), true, "core/feature-registry.js must exist");
  assert.ok(Array.isArray(PANEL_FEATURES) && PANEL_FEATURES.length >= 13);

  const actualFeatureDirs = fs
    .readdirSync(path.join(panelRoot, "features"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  const registeredDirs = PANEL_FEATURES.map((f) => f.id).sort();
  assert.deepEqual(registeredDirs, actualFeatureDirs, "feature-registry must match features/ folders 1:1");

  for (const feature of PANEL_FEATURES) {
    assert.equal(typeof feature.summary, "string");
    assert.ok(feature.summary.trim().length > 0);
    assert.ok(["card", "composer", "modal", "overlay", "service"].includes(feature.kind));
    assert.equal(
      fs.existsSync(path.join(panelRoot, feature.dir)),
      true,
      `registered feature dir missing: ${feature.dir}`,
    );
  }
});

test("architecture: thiscloud-sidebar and thiscloud-tabs separate domain/ from ui/", () => {
  for (const modName of ["thiscloud-sidebar", "thiscloud-tabs"]) {
    const modRoot = path.join(REPO_ROOT, "mods", modName);
    assert.equal(fs.existsSync(path.join(modRoot, "domain")), true, `${modName}/domain missing`);
    assert.equal(fs.existsSync(path.join(modRoot, "ui")), true, `${modName}/ui missing`);
  }
});

test("architecture: unidirectional dependency rule — pure *-model.js files never import *-view.js or 'herdr'", () => {
  const modelFiles = walkFiles(path.join(REPO_ROOT, "mods"), (_full, name) => name.endsWith("-model.js"));
  assert.ok(modelFiles.length >= 20, "expected >= 20 pure model modules");

  for (const file of modelFiles) {
    const src = fs.readFileSync(file, "utf8");
    const rel = path.relative(REPO_ROOT, file);
    assert.doesNotMatch(
      src,
      /from\s+["'][^"']*-view\.js["']/,
      `${rel} violates Clean Architecture by importing a view`,
    );
    assert.doesNotMatch(
      src,
      /from\s+["']herdr["']/,
      `${rel} violates pure domain rule by importing 'herdr' runtime`,
    );
  }
});
