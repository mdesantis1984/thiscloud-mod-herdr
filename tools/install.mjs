#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanupPostUpdateRuntimeState, isSandboxTargetDir } from "../runtime/herdr-stack-updater.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const MANIFEST_NAME = ".thiscloud-mod-herdr-manifest.json";

const LAYOUTS = ["thiscloud-herdr.json"];
const THEMES = [
  "rosefall-pink.json",
  "gentleman-cute.json",
  "gentleman-sexy.json",
  "gentle.json",
  "gentle-light.json",
  "studio.json",
  "studio-light.json",
  "clay.json",
  "clay-light.json",
];
const MODS = ["thiscloud-tabs", "thiscloud-sidebar", "thiscloud-gentle-panel"];
const PI_EXTENSIONS = ["thiscloud-herdr-tui-sync.js", "thiscloud-herdr-mcp.js", "thiscloud-herdr-jobs.js"];
const PI_EXTENSION_DIRS = ["thiscloud-herdr-transcribe"];
export const BUNDLED_VOICE_DATA_SUBDIR = path.join("data", "thiscloud-herdr-voice");
export const BUNDLED_TINYASR_DATA_SUBDIR = path.join("data", "thiscloud-tinyasr");
export const PI_BUILTIN_MCP_OPTOUT = "-builtin:mcp";
export const HERDR_LAYOUT_KEY_SECTION = "layout:thiscloud-herdr";
export const HERDR_VOICE_KEY = "f8";
export const HERDR_VOICE_ACTION = "thiscloud-gentle-panel.voice-toggle";

export function mergeHerdrKeysConfig(existingRaw, { remove = false } = {}) {
  let doc = {};
  if (typeof existingRaw === "string" && existingRaw.trim()) {
    const parsed = JSON.parse(existingRaw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("keys.json must be a JSON object");
    }
    doc = parsed;
  }
  const existingSection = doc[HERDR_LAYOUT_KEY_SECTION];
  const section =
    existingSection && typeof existingSection === "object" && !Array.isArray(existingSection)
      ? { ...existingSection }
      : {};
  let changed = false;

  if (remove) {
    if (section[HERDR_VOICE_KEY] === HERDR_VOICE_ACTION) {
      delete section[HERDR_VOICE_KEY];
      changed = true;
    }
    if (Object.keys(section).length > 0) {
      doc[HERDR_LAYOUT_KEY_SECTION] = section;
    } else if (HERDR_LAYOUT_KEY_SECTION in doc) {
      delete doc[HERDR_LAYOUT_KEY_SECTION];
      changed = true;
    }
  } else if (section[HERDR_VOICE_KEY] !== HERDR_VOICE_ACTION) {
    section[HERDR_VOICE_KEY] = HERDR_VOICE_ACTION;
    doc[HERDR_LAYOUT_KEY_SECTION] = section;
    changed = true;
  }

  return {
    changed,
    content: `${JSON.stringify(doc, null, 2)}\n`,
    doc,
  };
}

/**
 * Safely adds or removes `-builtin:mcp` in a Pi `settings.json` `extensions` array
 * (silencing Pi's replaceable-builtin startup warning when `thiscloud-herdr-mcp.js`
 * wraps `createMcpExtension`). Never overwrites an explicit `+builtin:mcp` or `!builtin:mcp`
 * entry, never creates a missing `settings.json`, and preserves indentation & trailing newline.
 */
export function mergePiBuiltinMcpOptOut(existingRaw, { remove = false } = {}) {
  if (typeof existingRaw !== "string" || !existingRaw.trim()) {
    return { changed: false, content: existingRaw ?? "" };
  }
  let parsed;
  try {
    parsed = JSON.parse(existingRaw);
  } catch {
    return { changed: false, content: existingRaw };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { changed: false, content: existingRaw };
  }
  const hasExtensionsKey = Object.prototype.hasOwnProperty.call(parsed, "extensions");
  const extensions = hasExtensionsKey ? parsed.extensions : [];
  if (!Array.isArray(extensions)) {
    return { changed: false, content: existingRaw };
  }
  const indent = existingRaw.match(/\{\r?\n([ \t]+)/)?.[1] ?? "  ";
  const trailingNewline = existingRaw.endsWith("\n");

  if (remove) {
    if (!extensions.includes(PI_BUILTIN_MCP_OPTOUT)) {
      return { changed: false, content: existingRaw };
    }
    const nextExt = extensions.filter((item) => item !== PI_BUILTIN_MCP_OPTOUT);
    const nextDoc = { ...parsed };
    if (nextExt.length > 0) nextDoc.extensions = nextExt;
    else delete nextDoc.extensions;
    const serialized = JSON.stringify(nextDoc, null, indent);
    return { changed: true, content: trailingNewline ? `${serialized}\n` : serialized };
  }

  const hasExplicitEntry = extensions.some(
    (entry) => typeof entry === "string" && entry.replace(/^[+!-]/, "") === "builtin:mcp",
  );
  if (hasExplicitEntry) {
    return { changed: false, content: existingRaw };
  }
  const nextDoc = { ...parsed, extensions: [...extensions, PI_BUILTIN_MCP_OPTOUT] };
  const serialized = JSON.stringify(nextDoc, null, indent);
  return { changed: true, content: trailingNewline ? `${serialized}\n` : serialized };
}

function hasManagedVoiceKeybinding(target) {
  try {
    const keysPath = path.join(target, "keys.json");
    if (!fs.existsSync(keysPath)) return false;
    const parsed = JSON.parse(fs.readFileSync(keysPath, "utf8"));
    return parsed?.[HERDR_LAYOUT_KEY_SECTION]?.[HERDR_VOICE_KEY] === HERDR_VOICE_ACTION;
  } catch {
    return false;
  }
}

function expandPath(candidate, homeDir) {
  if (typeof candidate !== "string") return null;
  const raw = candidate.trim();
  if (!raw) return null;
  if (raw === "~") return path.resolve(homeDir);
  if (raw.startsWith("~/")) return path.resolve(homeDir, raw.slice(2));
  if (path.isAbsolute(raw)) return path.resolve(raw);
  return null;
}

function expandExplicitPath(candidate, homeDir) {
  if (typeof candidate !== "string") return null;
  const raw = candidate.trim();
  if (!raw) return null;
  if (raw === "~") return path.resolve(homeDir);
  if (raw.startsWith("~/")) return path.resolve(homeDir, raw.slice(2));
  return path.resolve(raw);
}

function isSamePathOrRealpath(a, b) {
  const resolvedA = path.resolve(a);
  const resolvedB = path.resolve(b);
  if (resolvedA === resolvedB) return true;
  try {
    return fs.realpathSync(resolvedA) === fs.realpathSync(resolvedB);
  } catch {
    return false;
  }
}

function isExistingDir(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

export function discoverAgentDirs(homeDir = os.homedir(), targetDir = null, env = process.env) {
  const dirs = [];
  const seen = new Set();
  const push = (candidate, requireExisting = false) => {
    const resolved = expandPath(candidate, homeDir);
    if (!resolved || seen.has(resolved)) return;
    if (requireExisting && !isExistingDir(resolved)) return;
    seen.add(resolved);
    dirs.push(resolved);
  };

  const explicitEnv = typeof env.PI_CODING_AGENT_DIR === "string" ? env.PI_CODING_AGENT_DIR.trim() : "";
  if (explicitEnv) {
    const resolvedEnv = expandExplicitPath(explicitEnv, homeDir);
    if (resolvedEnv && !seen.has(resolvedEnv)) {
      seen.add(resolvedEnv);
      dirs.push(resolvedEnv);
    }
  }

  const defaultAgentDir = path.join(homeDir, ".gentle-shell", "agent");
  if (isExistingDir(defaultAgentDir)) {
    push(defaultAgentDir, false);
  }

  // Vanilla Pi (`@earendil-works/pi-coding-agent`) default home — auto-discovered when present
  const vanillaPiAgentDir = path.join(homeDir, ".pi", "agent");
  if (isExistingDir(vanillaPiAgentDir)) {
    push(vanillaPiAgentDir, false);
  }

  const launcherConfigPath = path.join(homeDir, ".gentle-shell", "config.json");
  try {
    if (fs.existsSync(launcherConfigPath)) {
      const parsed = JSON.parse(fs.readFileSync(launcherConfigPath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (typeof parsed.home === "string") {
          push(parsed.home, true);
        }
        if (parsed.provisioned && typeof parsed.provisioned === "object" && !Array.isArray(parsed.provisioned)) {
          const entries = Object.entries(parsed.provisioned).map(([dir, meta]) => ({
            dir,
            at: typeof meta?.at === "string" ? Date.parse(meta.at) || 0 : 0,
          }));
          entries.sort((a, b) => (b.at - a.at) || (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0));
          for (const entry of entries) {
            push(entry.dir, true);
          }
        }
      }
    }
  } catch {
    // Ignore malformed launcher config cleanly.
  }

  if (targetDir) {
    const rootsOverridePath = path.join(targetDir, "gentle-shell-roots.json");
    try {
      if (fs.existsSync(rootsOverridePath)) {
        const parsed = JSON.parse(fs.readFileSync(rootsOverridePath, "utf8"));
        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.roots) ? parsed.roots : [];
        for (const item of list) {
          push(item, true);
        }
      }
    } catch {
      // Ignore malformed roots override cleanly.
    }
  }

  if (dirs.length === 0) {
    push(defaultAgentDir, false);
  }

  return dirs;
}

function readManifestAgentDirs(target) {
  try {
    const manifestPath = path.join(target, MANIFEST_NAME);
    if (!fs.existsSync(manifestPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    return Array.isArray(parsed?.agentDirs) ? parsed.agentDirs.filter((d) => typeof d === "string" && d.trim()) : [];
  } catch {
    return [];
  }
}

function parseArgs(argv) {
  const defaultTarget = process.env.HERDR_APP_HOME || path.join(os.homedir(), ".config", "herdr-app");
  const opts = {
    dryRun: false,
    status: false,
    uninstall: false,
    target: defaultTarget,
    customTarget: false,
    explicitAgentDirs: false,
    agentDirs: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--status") opts.status = true;
    else if (arg === "--uninstall") opts.uninstall = true;
    else if (arg === "--target") {
      const next = argv[++i];
      if (!next) throw new Error("--target requires a directory path");
      opts.target = path.resolve(next);
      opts.customTarget = true;
    } else if (arg === "--agent-dir") {
      const next = argv[++i];
      if (!next) throw new Error("--agent-dir requires a directory path");
      const resolved = path.resolve(next);
      if (!opts.agentDirs.includes(resolved)) opts.agentDirs.push(resolved);
      opts.explicitAgentDirs = true;
    } else if (arg === "-h" || arg === "--help") {
      console.log(
        "Usage: node tools/install.mjs [--dry-run] [--status] [--uninstall] [--target <dir>] [--agent-dir <dir>...]\n" +
          "Without --agent-dir or --target, auto-discovers all existing Gentle Shell homes from ~/.gentle-shell/config.json.",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!opts.explicitAgentDirs && !opts.customTarget) {
    opts.agentDirs = discoverAgentDirs(os.homedir(), opts.target, process.env);
  }
  return opts;
}

function copyDirClean(src, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, {
    recursive: true,
    filter: (sourcePath) => {
      const base = path.basename(sourcePath);
      return (
        base !== "gpui-kit.d.ts"
        && base !== "jsconfig.json"
        && base !== "attachments"
        && base !== "target"
        && base !== "vendor"
        && base !== "Cargo.lock"
      );
    },
  });
}

function copyDirPreserveNodeModules(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(dest, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    fs.rmSync(path.join(dest, entry.name), { recursive: true, force: true });
  }
  fs.cpSync(src, dest, {
    recursive: true,
    filter: (sourcePath) => {
      const base = path.basename(sourcePath);
      return base !== "node_modules" && base !== "__pycache__";
    },
  });
}

function showStatus(target, agentDirs) {
  const manifestPath = path.join(target, MANIFEST_NAME);
  const layoutExists = LAYOUTS.every((f) => fs.existsSync(path.join(target, "layouts", f)));
  const themesExist = THEMES.every((f) => fs.existsSync(path.join(target, "themes", f)));
  const modsExist = MODS.every((m) => fs.existsSync(path.join(target, "mods", m, "main.js")));
  const installed = layoutExists && themesExist && modsExist;
  console.log(`Target: ${target}`);
  console.log(`Status: ${installed ? "installed" : "not installed"}`);
  console.log(`Manifest: ${fs.existsSync(manifestPath) ? "present" : "absent"}`);
  for (const f of LAYOUTS) {
    console.log(`  layout layouts/${f}: ${fs.existsSync(path.join(target, "layouts", f)) ? "ok" : "missing"}`);
  }
  for (const f of THEMES) {
    console.log(`  theme themes/${f}: ${fs.existsSync(path.join(target, "themes", f)) ? "ok" : "missing"}`);
  }
  for (const m of MODS) {
    console.log(`  mod mods/${m}: ${fs.existsSync(path.join(target, "mods", m, "main.js")) ? "ok" : "missing"}`);
  }
  console.log(
    `  keys.json ${HERDR_LAYOUT_KEY_SECTION}.${HERDR_VOICE_KEY}: ${hasManagedVoiceKeybinding(target) ? "ok" : "missing"}`,
  );
  const voiceDir = path.join(target, BUNDLED_VOICE_DATA_SUBDIR);
  const voiceOk = fs.existsSync(path.join(voiceDir, "controller.mjs"));
  const pvRecorderOk = fs.existsSync(
    path.join(voiceDir, "node_modules", "@picovoice", "pvrecorder-node", "package.json"),
  );
  console.log(
    `  voice runtime ${voiceDir}: ${voiceOk ? (pvRecorderOk ? "ok (pvrecorder ready)" : "ok (run npm run setup:voice)") : "missing"}`,
  );
  const tinyasrHome = process.env.PI_VOICE_TINYASR_HOME || path.join(os.homedir(), ".gentle-shell", "voice-tinyasr");
  const tinyasrBin = path.join(tinyasrHome, "bin", process.platform === "win32" ? "thiscloud-tinyasr.exe" : "thiscloud-tinyasr");
  const tinyasrReady =
    fs.existsSync(tinyasrBin)
    && fs.existsSync(path.join(tinyasrHome, "models", "en-es-it-pt.tzf"))
    && fs.existsSync(path.join(tinyasrHome, "models", "silero_vad.onnx"));
  console.log(
    `  voice engine tinyasr ${tinyasrHome}: ${tinyasrReady ? "ok (native INT4 ready)" : "not installed (run npm run setup:voice)"}`,
  );
  for (const agentDir of agentDirs) {
    for (const ext of PI_EXTENSIONS) {
      console.log(`  pi extension ${path.join(agentDir, "extensions", ext)}: ${fs.existsSync(path.join(agentDir, "extensions", ext)) ? "ok" : "missing"}`);
    }
    for (const dir of PI_EXTENSION_DIRS) {
      console.log(`  pi transcriber ${path.join(agentDir, "extensions", dir)}: ${fs.existsSync(path.join(agentDir, "extensions", dir, "herdr-transcribe.py")) ? "ok" : "missing"}`);
    }
  }
}

function uninstall(target, agentDirs, explicitAgentDirs, dryRun) {
  const uninstallAgentDirs = agentDirs.filter((dir) => !isSamePathOrRealpath(dir, REPO_ROOT));
  if (!explicitAgentDirs) {
    const homeDir = os.homedir();
    for (const recorded of readManifestAgentDirs(target)) {
      const resolved = expandPath(recorded, homeDir);
      if (
        resolved &&
        !uninstallAgentDirs.includes(resolved) &&
        !isSamePathOrRealpath(resolved, REPO_ROOT) &&
        isExistingDir(resolved)
      ) {
        uninstallAgentDirs.push(resolved);
      }
    }
  }
  const targets = [
    ...LAYOUTS.map((f) => path.join(target, "layouts", f)),
    ...THEMES.map((f) => path.join(target, "themes", f)),
    ...MODS.map((m) => path.join(target, "mods", m)),
    path.join(target, BUNDLED_VOICE_DATA_SUBDIR),
    path.join(target, BUNDLED_TINYASR_DATA_SUBDIR),
    ...uninstallAgentDirs.flatMap((agentDir) => [
      ...PI_EXTENSIONS.map((ext) => path.join(agentDir, "extensions", ext)),
      ...PI_EXTENSION_DIRS.map((dir) => path.join(agentDir, "extensions", dir)),
    ]),
    path.join(target, MANIFEST_NAME),
  ];
  for (const p of targets) {
    if (dryRun) {
      console.log(`[dry-run] remove ${p}`);
    } else {
      fs.rmSync(p, { recursive: true, force: true });
      console.log(`removed ${p}`);
    }
  }
  for (const agentDir of uninstallAgentDirs) {
    const settingsPath = path.join(agentDir, "settings.json");
    if (!fs.existsSync(settingsPath)) continue;
    try {
      const existing = fs.readFileSync(settingsPath, "utf8");
      const merged = mergePiBuiltinMcpOptOut(existing, { remove: true });
      if (merged.changed) {
        if (dryRun) {
          console.log(`[dry-run] remove ${PI_BUILTIN_MCP_OPTOUT} from ${settingsPath}`);
        } else {
          fs.writeFileSync(settingsPath, merged.content, "utf8");
          console.log(`updated ${settingsPath}`);
        }
      }
    } catch {
      // Never corrupt user-owned settings.json.
    }
  }
  const keysPath = path.join(target, "keys.json");
  if (fs.existsSync(keysPath)) {
    try {
      const existing = fs.readFileSync(keysPath, "utf8");
      const merged = mergeHerdrKeysConfig(existing, { remove: true });
      if (merged.changed) {
        if (dryRun) {
          console.log(`[dry-run] remove ${HERDR_LAYOUT_KEY_SECTION}.${HERDR_VOICE_KEY} from ${keysPath}`);
        } else {
          fs.writeFileSync(keysPath, merged.content, "utf8");
          console.log(`updated ${keysPath}`);
        }
      }
    } catch {
      // Never corrupt user-owned keys.json if malformed.
    }
  }
}

async function install(target, agentDirs, dryRun) {
  const plan = [
    ...LAYOUTS.map((f) => ({
      kind: "file",
      src: path.join(REPO_ROOT, "presets", "layouts", f),
      dest: path.join(target, "layouts", f),
    })),
    ...THEMES.map((f) => ({
      kind: "file",
      src: path.join(REPO_ROOT, "presets", "themes", f),
      dest: path.join(target, "themes", f),
    })),
    ...MODS.map((m) => ({
      kind: "dir",
      src: path.join(REPO_ROOT, "mods", m),
      dest: path.join(target, "mods", m),
    })),
    {
      kind: "file",
      src: path.join(REPO_ROOT, "runtime", "herdr-voice-bridge.mjs"),
      dest: path.join(target, "mods", "thiscloud-gentle-panel", "herdr-voice-bridge.mjs"),
    },
    {
      kind: "file",
      src: path.join(REPO_ROOT, "runtime", "herdr-stack-updater.mjs"),
      dest: path.join(target, "mods", "thiscloud-gentle-panel", "herdr-stack-updater.mjs"),
    },
    {
      kind: "file",
      src: path.join(REPO_ROOT, "runtime", "bootstrap.mjs"),
      dest: path.join(target, "mods", "thiscloud-gentle-panel", "herdr-bootstrap.mjs"),
    },
    {
      kind: "file",
      src: path.join(REPO_ROOT, "runtime", "setup-voice.mjs"),
      dest: path.join(target, "mods", "thiscloud-gentle-panel", "setup-voice.mjs"),
    },
    {
      kind: "dir",
      src: path.join(REPO_ROOT, "extensions", "thiscloud-herdr-transcribe"),
      dest: path.join(target, "mods", "thiscloud-gentle-panel", "transcribe"),
    },
    {
      kind: "dir-preserve-node-modules",
      src: path.join(REPO_ROOT, "extensions", "thiscloud-herdr-voice"),
      dest: path.join(target, BUNDLED_VOICE_DATA_SUBDIR),
    },
    {
      kind: "dir",
      src: path.join(REPO_ROOT, "extensions", "thiscloud-tinyasr"),
      dest: path.join(target, BUNDLED_TINYASR_DATA_SUBDIR),
    },
    ...agentDirs.flatMap((agentDir) => [
      ...PI_EXTENSIONS.map((ext) => ({
        kind: "file",
        src: path.join(REPO_ROOT, "extensions", ext),
        dest: path.join(agentDir, "extensions", ext),
      })),
      ...PI_EXTENSION_DIRS.map((dir) => ({
        kind: "dir",
        src: path.join(REPO_ROOT, "extensions", dir),
        dest: path.join(agentDir, "extensions", dir),
      })),
    ]),
  ];

  for (const step of plan) {
    if (!fs.existsSync(step.src)) {
      throw new Error(`Missing source asset: ${step.src}`);
    }
    if (dryRun) {
      console.log(`[dry-run] copy ${step.src} -> ${step.dest}`);
      continue;
    }
    if (step.kind === "file") {
      fs.mkdirSync(path.dirname(step.dest), { recursive: true });
      fs.copyFileSync(step.src, step.dest);
    } else if (step.kind === "dir-preserve-node-modules") {
      copyDirPreserveNodeModules(step.src, step.dest);
    } else {
      copyDirClean(step.src, step.dest);
    }
    console.log(`installed ${step.dest}`);
  }

  for (const agentDir of agentDirs) {
    const settingsPath = path.join(agentDir, "settings.json");
    if (!fs.existsSync(settingsPath)) continue;
    try {
      const existing = fs.readFileSync(settingsPath, "utf8");
      const merged = mergePiBuiltinMcpOptOut(existing, { remove: false });
      if (merged.changed) {
        if (dryRun) {
          console.log(`[dry-run] add ${PI_BUILTIN_MCP_OPTOUT} -> ${settingsPath}`);
        } else {
          fs.writeFileSync(settingsPath, merged.content, "utf8");
          console.log(`updated ${settingsPath}`);
        }
      }
    } catch {
      // Never corrupt user-owned settings.json.
    }
  }

  const keysPath = path.join(target, "keys.json");
  const existingKeys = fs.existsSync(keysPath) ? fs.readFileSync(keysPath, "utf8") : "";
  const mergedKeys = mergeHerdrKeysConfig(existingKeys, { remove: false });
  if (dryRun) {
    console.log(`[dry-run] merge ${HERDR_LAYOUT_KEY_SECTION}.${HERDR_VOICE_KEY} -> ${keysPath}`);
  } else {
    fs.mkdirSync(path.dirname(keysPath), { recursive: true });
    if (!fs.existsSync(keysPath) || mergedKeys.changed) {
      fs.writeFileSync(keysPath, mergedKeys.content, "utf8");
      console.log(`updated ${keysPath}`);
    }
  }

  if (!dryRun) {
    let pkgVersion = "0.5.0";
    try {
      pkgVersion = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8")).version || pkgVersion;
    } catch {
      // Keep default version.
    }
    let commit = null;
    try {
      commit = execFileSync("git", ["-C", REPO_ROOT, "rev-parse", "--short", "HEAD"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() || null;
    } catch {
      commit = null;
    }
    const manifest = {
      name: "thiscloud-mod-herdr",
      version: pkgVersion,
      commit,
      repoRoot: REPO_ROOT,
      installedAt: new Date().toISOString(),
      layouts: LAYOUTS,
      themes: THEMES,
      mods: MODS,
      agentDirs,
      piExtensions: agentDirs.length > 0 ? PI_EXTENSIONS : [],
      piExtensionDirs: agentDirs.length > 0 ? PI_EXTENSION_DIRS : [],
    };
    fs.writeFileSync(path.join(target, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);
    const cleanup = await cleanupPostUpdateRuntimeState({
      homeDir: os.homedir(),
      agentDirs,
      targetDir: target,
      skipVoiceRestart: isSandboxTargetDir(target),
    });
    if (
      cleanup.jitiCleared
      || cleanup.desktopSwept > 0
      || cleanup.attachmentsPruned > 0
      || cleanup.voiceStopped > 0
    ) {
      console.log(
        `cleaned runtime state (jiti=${cleanup.jitiCleared ? "cleared" : "ok"}, desktop=${cleanup.desktopSwept}, attachments=${cleanup.attachmentsPruned}, voiceStopped=${cleanup.voiceStopped})`,
      );
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.status) showStatus(opts.target, opts.agentDirs);
  else if (opts.uninstall) uninstall(opts.target, opts.agentDirs, opts.explicitAgentDirs, opts.dryRun);
  else await install(opts.target, opts.agentDirs, opts.dryRun);
}
