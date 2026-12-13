#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const MANIFEST_NAME = ".thiscloud-mod-herdr-manifest.json";

const LAYOUTS = ["thiscloud-herdr.json"];
const THEMES = ["rosefall-pink.json"];
const MODS = ["thiscloud-tabs", "thiscloud-gentle-panel"];
const PI_EXTENSIONS = ["thiscloud-herdr-tui-sync.js"];
const PI_EXTENSION_DIRS = ["thiscloud-herdr-transcribe"];

function parseArgs(argv) {
  const defaultTarget = process.env.HERDR_APP_HOME || path.join(os.homedir(), ".config", "herdr-app");
  const opts = {
    dryRun: false,
    status: false,
    uninstall: false,
    target: defaultTarget,
    customTarget: false,
    agentDir: null,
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
      opts.agentDir = path.resolve(next);
    } else if (arg === "-h" || arg === "--help") {
      console.log("Usage: node scripts/install.mjs [--dry-run] [--status] [--uninstall] [--target <dir>] [--agent-dir <dir>]");
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!opts.agentDir && !opts.customTarget) {
    opts.agentDir = process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".gentle-shell", "agent");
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
      return base !== "gpui-kit.d.ts" && base !== "jsconfig.json" && base !== "attachments";
    },
  });
}

function showStatus(target, agentDir) {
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
  if (agentDir) {
    for (const ext of PI_EXTENSIONS) {
      console.log(`  pi extension ${path.join(agentDir, "extensions", ext)}: ${fs.existsSync(path.join(agentDir, "extensions", ext)) ? "ok" : "missing"}`);
    }
    for (const dir of PI_EXTENSION_DIRS) {
      console.log(`  pi transcriber ${path.join(agentDir, "extensions", dir)}: ${fs.existsSync(path.join(agentDir, "extensions", dir, "herdr-transcribe.py")) ? "ok" : "missing"}`);
    }
  }
}

function uninstall(target, agentDir, dryRun) {
  const targets = [
    ...LAYOUTS.map((f) => path.join(target, "layouts", f)),
    ...THEMES.map((f) => path.join(target, "themes", f)),
    ...MODS.map((m) => path.join(target, "mods", m)),
    ...(agentDir ? PI_EXTENSIONS.map((ext) => path.join(agentDir, "extensions", ext)) : []),
    ...(agentDir ? PI_EXTENSION_DIRS.map((dir) => path.join(agentDir, "extensions", dir)) : []),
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
}

function install(target, agentDir, dryRun) {
  const plan = [
    ...LAYOUTS.map((f) => ({
      kind: "file",
      src: path.join(REPO_ROOT, "layouts", f),
      dest: path.join(target, "layouts", f),
    })),
    ...THEMES.map((f) => ({
      kind: "file",
      src: path.join(REPO_ROOT, "themes", f),
      dest: path.join(target, "themes", f),
    })),
    ...MODS.map((m) => ({
      kind: "dir",
      src: path.join(REPO_ROOT, "mods", m),
      dest: path.join(target, "mods", m),
    })),
    {
      kind: "file",
      src: path.join(REPO_ROOT, "scripts", "herdr-voice-bridge.mjs"),
      dest: path.join(target, "mods", "thiscloud-gentle-panel", "herdr-voice-bridge.mjs"),
    },
    {
      kind: "dir",
      src: path.join(REPO_ROOT, "extensions", "thiscloud-herdr-transcribe"),
      dest: path.join(target, "mods", "thiscloud-gentle-panel", "transcribe"),
    },
    ...(agentDir
      ? [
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
        ]
      : []),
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
    } else {
      copyDirClean(step.src, step.dest);
    }
    console.log(`installed ${step.dest}`);
  }

  if (!dryRun) {
    const manifest = {
      name: "thiscloud-mod-herdr",
      installedAt: new Date().toISOString(),
      layouts: LAYOUTS,
      themes: THEMES,
      mods: MODS,
      piExtensions: agentDir ? PI_EXTENSIONS : [],
      piExtensionDirs: agentDir ? PI_EXTENSION_DIRS : [],
    };
    fs.writeFileSync(path.join(target, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);
  }
}

const opts = parseArgs(process.argv.slice(2));
if (opts.status) showStatus(opts.target, opts.agentDir);
else if (opts.uninstall) uninstall(opts.target, opts.agentDir, opts.dryRun);
else install(opts.target, opts.agentDir, opts.dryRun);
