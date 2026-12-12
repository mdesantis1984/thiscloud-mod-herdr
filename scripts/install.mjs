#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const MANIFEST_NAME = ".thiscloud-mod-herdr-manifest.json";

const LAYOUTS = ["thiscloud-herdr.json"];
const MODS = ["thiscloud-tabs", "thiscloud-gentle-panel"];

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    status: false,
    uninstall: false,
    target: process.env.HERDR_APP_HOME || path.join(os.homedir(), ".config", "herdr-app"),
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
    } else if (arg === "-h" || arg === "--help") {
      console.log("Usage: node scripts/install.mjs [--dry-run] [--status] [--uninstall] [--target <dir>]");
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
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
      return base !== "gpui-kit.d.ts" && base !== "jsconfig.json";
    },
  });
}

function showStatus(target) {
  const manifestPath = path.join(target, MANIFEST_NAME);
  const layoutExists = LAYOUTS.every((f) => fs.existsSync(path.join(target, "layouts", f)));
  const modsExist = MODS.every((m) => fs.existsSync(path.join(target, "mods", m, "main.js")));
  const installed = layoutExists && modsExist;
  console.log(`Target: ${target}`);
  console.log(`Status: ${installed ? "installed" : "not installed"}`);
  console.log(`Manifest: ${fs.existsSync(manifestPath) ? "present" : "absent"}`);
  for (const f of LAYOUTS) {
    console.log(`  layout layouts/${f}: ${fs.existsSync(path.join(target, "layouts", f)) ? "ok" : "missing"}`);
  }
  for (const m of MODS) {
    console.log(`  mod mods/${m}: ${fs.existsSync(path.join(target, "mods", m, "main.js")) ? "ok" : "missing"}`);
  }
}

function uninstall(target, dryRun) {
  const targets = [
    ...LAYOUTS.map((f) => path.join(target, "layouts", f)),
    ...MODS.map((m) => path.join(target, "mods", m)),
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

function install(target, dryRun) {
  const plan = [
    ...LAYOUTS.map((f) => ({
      kind: "file",
      src: path.join(REPO_ROOT, "layouts", f),
      dest: path.join(target, "layouts", f),
    })),
    ...MODS.map((m) => ({
      kind: "dir",
      src: path.join(REPO_ROOT, "mods", m),
      dest: path.join(target, "mods", m),
    })),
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
      mods: MODS,
    };
    fs.writeFileSync(path.join(target, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);
  }
}

const opts = parseArgs(process.argv.slice(2));
if (opts.status) showStatus(opts.target);
else if (opts.uninstall) uninstall(opts.target, opts.dryRun);
else install(opts.target, opts.dryRun);
