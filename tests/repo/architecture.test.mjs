import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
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

test("TMH-73: static safety guard — zero undeclared identifiers (no-undef) across mods/, extensions/, runtime/, tools/", () => {
  // 1. Explicit regression checks that ALWAYS run even in zero-dependency CI environments
  const panelMainSrc = fs.readFileSync(path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/main.js"), "utf8");
  const checkStackMatch = panelMainSrc.match(/^  checkStackUpdates\([\s\S]*?\n  \}\n\n  pollStackUpdateRun/m);
  assert.ok(checkStackMatch, "checkStackUpdates method must exist");
  assert.match(
    checkStackMatch[0],
    /const\s+channelInfo\s*=\s*parseChannelStateJson\(/,
    "checkStackUpdates must define channelInfo before reading channelInfo.shellCommit / gentleAiCommit / channel",
  );

  const sidebarAgentsSrc = fs.readFileSync(path.join(REPO_ROOT, "mods/thiscloud-sidebar/ui/agents.js"), "utf8");
  assert.match(
    sidebarAgentsSrc,
    /import\s*\{[\s\S]*?\bhome\b[\s\S]*?\}\s*from\s*["']herdr["']/,
    "thiscloud-sidebar/ui/agents.js must import home from 'herdr' instead of relying on an undeclared global",
  );

  // 2. Full AST scope analysis (no-undef) across all JS/MJS modules whenever acorn + eslint-scope are available
  let acorn = null;
  let eslintScope = null;
  for (const base of [REPO_ROOT, "/usr/share/nodejs/"]) {
    try {
      const req = createRequire(base.endsWith("/") ? `${base}index.js` : path.join(base, "package.json"));
      acorn = req("acorn");
      eslintScope = req("eslint-scope");
      if (acorn && eslintScope) break;
    } catch {
      // Fallback to next resolution root
    }
  }
  if (!acorn || !eslintScope) return;

  const ALLOWED_GLOBALS = new Set([
    "undefined", "NaN", "Infinity", "globalThis", "console", "Math", "Date", "JSON", "Object", "Array",
    "String", "Number", "Boolean", "Symbol", "BigInt", "Map", "Set", "WeakMap", "WeakSet", "Promise",
    "RegExp", "Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "URIError", "EvalError",
    "Function", "Proxy", "Reflect", "Intl", "URL", "URLSearchParams", "TextEncoder", "TextDecoder",
    "Uint8Array", "Int8Array", "Uint16Array", "Int16Array", "Uint32Array", "Int32Array", "Float32Array",
    "Float64Array", "ArrayBuffer", "DataView", "SharedArrayBuffer", "Atomics", "Blob", "File", "Response",
    "Request", "Headers", "fetch", "AbortController", "AbortSignal", "ReadableStream", "WritableStream",
    "TransformStream", "Event", "EventTarget", "CustomEvent", "structuredClone", "queueMicrotask",
    "parseInt", "parseFloat", "isNaN", "isFinite", "encodeURI", "decodeURI", "encodeURIComponent",
    "decodeURIComponent", "escape", "unescape", "eval", "atob", "btoa", "localStorage", "sessionStorage",
    "setTimeout", "clearTimeout", "setInterval", "clearInterval", "process", "Buffer", "__dirname",
    "__filename", "require", "module", "exports", "arguments", "crypto", "performance", "navigator",
    "window", "document", "AbortError", "DOMException", "AggregateError", "FinalizationRegistry", "WeakRef",
  ]);

  const files = ["mods", "extensions", "runtime", "tools"].flatMap((dir) =>
    walkFiles(path.join(REPO_ROOT, dir), (_full, name) => /\.(m?js)$/.test(name)),
  );
  assert.ok(files.length >= 100, `expected >= 100 JS/MJS modules to scan, got ${files.length}`);

  const undefErrors = [];
  for (const file of files) {
    const src = fs.readFileSync(file, "utf8");
    const ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: "module", locations: true, ranges: true });
    const scopeManager = eslintScope.analyze(ast, { ecmaVersion: 2024, sourceType: "module", ignoreEval: true });
    for (const ref of scopeManager.globalScope.through) {
      const name = ref.identifier.name;
      if (ALLOWED_GLOBALS.has(name)) continue;
      const loc = ref.identifier.loc?.start;
      undefErrors.push(`${path.relative(REPO_ROOT, file)}:${loc?.line ?? "?"}:${loc?.column ?? "?"} undeclared identifier '${name}'`);
    }
  }
  assert.deepEqual(undefErrors, [], `Found undeclared identifiers (no-undef):\n${undefErrors.join("\n")}`);
});

test("TMH-77 S4: repo-wide static guard bans raw `which` and bare Windows-.cmd execFileSync in runtime/, mods/, and extensions/", () => {
  const files = ["mods", "extensions", "runtime"].flatMap((dir) =>
    walkFiles(path.join(REPO_ROOT, dir), (_full, name) => /\.(m?js)$/.test(name)),
  );
  const violations = [];
  const rawWhichRe = /\b(?:execFileSync|spawnSync|execFile|exec|execCmd|tracedExecCmd)\s*\(\s*["']which["']/;
  const bareCmdShimRe = /\bexecFileSync\s*\(\s*["'](?:npm|pnpm|gentle-shell|pi)["']/;
  const bareQuickJsShellRe = /\bexec\s*\(\s*["']gentle-shell["']/;
  for (const file of files) {
    const rel = path.relative(REPO_ROOT, file);
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (rawWhichRe.test(line)) {
        violations.push(`${rel}:${i + 1} raw \`which\` invocation breaks Windows (use resolveExecutableInEnvPath / resolveCliBinary)`);
      }
      if (bareCmdShimRe.test(line)) {
        violations.push(`${rel}:${i + 1} bare execFileSync on .cmd shim breaks Windows (use execCommandSync)`);
      }
      if (bareQuickJsShellRe.test(line)) {
        violations.push(`${rel}:${i + 1} bare QuickJS exec("gentle-shell") breaks Windows .cmd shims (use node herdr-stack-updater.mjs --probe-versions)`);
      }
    }
  }
  assert.deepEqual(violations, [], `Found non-Windows-safe subprocess calls:\n${violations.join("\n")}`);
});

test("herdr gallery: root herdr-mod and herdr/ herdr-layout packages satisfy official indexer contracts", () => {
  const requiredSections = [
    "## What you see",
    "## How it behaves",
    "## Built from",
    "## Watch out",
    "## Done when",
  ];

  const assertOfficialRecipe = (recipePath, label) => {
    assert.equal(fs.existsSync(recipePath), true, `${label} must exist`);
    const recipe = fs.readFileSync(recipePath, "utf8");
    assert.match(recipe, /^# Thiscloud Mod Herdr\b/m, `${label} must open with # Thiscloud Mod Herdr`);
    assert.match(recipe, /!\[[^\]]+\]\(preview\.png\)/, `${label} must embed preview.png`);
    assert.ok(recipe.length >= 800, `${label} must contain a substantive brief for Herdr agents`);
    assert.match(recipe, /releases\/latest/, `${label} must reference official GitHub Releases installer`);
    assert.match(recipe, /herdr-app check/, `${label} must document verification with herdr-app check`);
    let lastPos = -1;
    for (const heading of requiredSections) {
      const idx = recipe.indexOf(heading);
      assert.ok(idx > lastPos, `${label} must contain ${heading} in official Herdr order`);
      lastPos = idx;
    }
  };

  // 1. Root herdr-mod contract (mods/ + RECIPE.md + preview.png, and NO root layouts/ dir)
  const rootRecipePath = path.join(REPO_ROOT, "RECIPE.md");
  const rootPreviewPath = path.join(REPO_ROOT, "preview.png");
  assertOfficialRecipe(rootRecipePath, "root RECIPE.md");
  assert.equal(fs.existsSync(path.join(REPO_ROOT, "layouts")), false, "root herdr-mod must NOT have a root layouts/ directory");

  // 2. Subfolder herdr-layout contract (herdr/RECIPE.md + herdr/preview.png + herdr/layouts/thiscloud-herdr.json)
  const galleryRoot = path.join(REPO_ROOT, "herdr");
  const galleryRecipePath = path.join(galleryRoot, "RECIPE.md");
  const galleryPreviewPath = path.join(galleryRoot, "preview.png");
  const galleryLayoutPath = path.join(galleryRoot, "layouts", "thiscloud-herdr.json");
  const sourceLayoutPath = path.join(REPO_ROOT, "presets", "layouts", "thiscloud-herdr.json");
  assertOfficialRecipe(galleryRecipePath, "herdr/RECIPE.md");

  // 3. Valid high-resolution PNG previews kept 1:1 in sync
  assert.equal(fs.existsSync(rootPreviewPath), true, "root preview.png must exist for herdr.dev/mods");
  assert.equal(fs.existsSync(galleryPreviewPath), true, "herdr/preview.png must exist for herdr.dev/layouts");
  const rootPng = fs.readFileSync(rootPreviewPath);
  const galleryPng = fs.readFileSync(galleryPreviewPath);
  assert.deepEqual(
    [...rootPng.subarray(0, 8)],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    "root preview.png must be a valid PNG image",
  );
  const pngWidth = rootPng.readUInt32BE(16);
  const pngHeight = rootPng.readUInt32BE(20);
  assert.ok(pngWidth >= 1280 && pngHeight >= 720, `preview.png must be at least 1280x720, got ${pngWidth}x${pngHeight}`);
  assert.equal(Buffer.compare(rootPng, galleryPng), 0, "root preview.png and herdr/preview.png must stay identical");

  // 4. Layout JSON 1:1 parity
  assert.equal(fs.existsSync(galleryLayoutPath), true, "herdr/layouts/thiscloud-herdr.json must exist");
  const galleryLayout = JSON.parse(fs.readFileSync(galleryLayoutPath, "utf8"));
  const sourceLayout = JSON.parse(fs.readFileSync(sourceLayoutPath, "utf8"));
  assert.deepEqual(
    galleryLayout,
    sourceLayout,
    "herdr/layouts/thiscloud-herdr.json must stay 1:1 synchronized with presets/layouts/thiscloud-herdr.json",
  );
});
