#!/usr/bin/env node
/**
 * Dual-profile bootstrap & unified version inventory for `Thiscloud Mod Herdr`.
 *
 * Option 1 (CLI / fresh machine):
 *   - `--profile pi`:     Herdr + Thiscloud Mod + Pi (`@earendil-works/pi-coding-agent`)
 *   - `--profile gentle`: Herdr + Thiscloud Mod + Gentle Stack (Gentle Shell + Gentle AI + Engram)
 *
 * Option 2 (invoked from inside Herdr → Configuración → Actualizaciones):
 *   - Installs or updates either profile (`--profile pi` / `--profile gentle`),
 *     updates `Thiscloud Mod Herdr` (`--update-mod`), or emits unified version tracking (`--status --json`).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildUpdaterEnv, execCommandSync, resolveHerdrAppBinary } from "./herdr-stack-updater.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PI_NPM_PKG = "@earendil-works/pi-coding-agent";
const GENTLE_PI_NPM_PKG = "gentle-pi";
const HERDR_DOWNLOAD_URL = "https://herdr.dev";

export const BOOTSTRAP_PROFILES = Object.freeze({
  pi: {
    id: "pi",
    label: "Herdr + Thiscloud Mod + Pi",
    inHerdrLabel: "Thiscloud Mod + Pi",
    description: "Instala o actualiza Pi puro (@earendil-works/pi-coding-agent) y despliega Thiscloud Mod Herdr.",
  },
  gentle: {
    id: "gentle",
    label: "Herdr + Thiscloud Mod + Gentle Stack",
    inHerdrLabel: "Thiscloud Mod + Gentle Stack (Gentle Shell + Gentle AI + Engram)",
    description: "Instala o actualiza Gentle Shell, Gentle AI, Engram (canal main) y despliega Thiscloud Mod Herdr.",
  },
});

export function parseBootstrapArgs(argv, env = process.env, homeDir = os.homedir()) {
  const defaultTarget = env.HERDR_APP_HOME || path.join(homeDir, ".config", "herdr-app");
  const opts = {
    profile: null,
    status: false,
    json: false,
    updateMod: false,
    withVoice: false,
    dryRun: false,
    target: path.resolve(defaultTarget),
    repoRoot: REPO_ROOT,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--profile") {
      const next = argv[++i];
      if (!next || !(next in BOOTSTRAP_PROFILES)) {
        throw new Error("--profile must be 'pi' or 'gentle'");
      }
      opts.profile = next;
    } else if (arg === "--status") opts.status = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--update-mod") opts.updateMod = true;
    else if (arg === "--with-voice") opts.withVoice = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--target") {
      const next = argv[++i];
      if (!next) throw new Error("--target requires a directory path");
      opts.target = path.resolve(next);
    } else if (arg === "--repo-root") {
      const next = argv[++i];
      if (!next) throw new Error("--repo-root requires a directory path");
      opts.repoRoot = path.resolve(next);
    } else if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function probeCmd(bin, args = ["--version"]) {
  try {
    const resolvedBin = bin === "herdr-app"
      ? resolveHerdrAppBinary({ env: buildUpdaterEnv() })
      : bin;
    const out = execCommandSync(resolvedBin, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 5000 }).trim();
    return { installed: true, version: out.split(/\r?\n/)[0] || "installed" };
  } catch {
    return { installed: false, version: null };
  }
}

export function probeGitPullReadiness(repoRoot) {
  try {
    const upstream = execCommandSync("git", ["-C", repoRoot, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
    }).trim();
    if (!upstream) return { ready: false, reason: "no_upstream" };
  } catch {
    return { ready: false, reason: "no_upstream" };
  }
  try {
    const dirty = execCommandSync("git", ["-C", repoRoot, "status", "--porcelain"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
    }).trim();
    if (dirty) return { ready: false, reason: "dirty" };
  } catch {
    return { ready: false, reason: "dirty" };
  }
  return { ready: true, reason: null };
}

export function readInstalledModInfo(targetDir, repoRoot = REPO_ROOT) {
  const manifestPath = path.join(targetDir, ".thiscloud-mod-herdr-manifest.json");
  let manifest = null;
  try {
    if (fs.existsSync(manifestPath)) {
      manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    }
  } catch {
    manifest = null;
  }
  let pkgVersion = manifest?.version ?? null;
  let commit = manifest?.commit ?? null;
  const resolvedRepo = manifest?.repoRoot && fs.existsSync(path.join(manifest.repoRoot, "package.json"))
    ? manifest.repoRoot
    : fs.existsSync(path.join(repoRoot, "package.json"))
      ? repoRoot
      : null;

  if (!pkgVersion && resolvedRepo) {
    try {
      pkgVersion = JSON.parse(fs.readFileSync(path.join(resolvedRepo, "package.json"), "utf8")).version ?? null;
    } catch {
      pkgVersion = null;
    }
  }
  if (!commit && resolvedRepo) {
    const gitRes = probeCmd("git", ["-C", resolvedRepo, "rev-parse", "--short", "HEAD"]);
    if (gitRes.installed) commit = gitRes.version;
  }
  const voiceDir = path.join(targetDir, "data", "thiscloud-herdr-voice");
  const voiceReady = fs.existsSync(path.join(voiceDir, "node_modules", "@picovoice", "pvrecorder-node", "package.json"));
  return {
    installed: Boolean(manifest),
    version: pkgVersion || "0.5.0",
    commit,
    repoRoot: resolvedRepo,
    voiceReady,
  };
}

function compareVersionNamesDesc(a, b) {
  const pa = String(a).replace(/^v/i, "").split(/[^0-9]+/).filter(Boolean).map(Number);
  const pb = String(b).replace(/^v/i, "").split(/[^0-9]+/).filter(Boolean).map(Number);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pb[i] || 0) - (pa[i] || 0);
    if (diff !== 0) return diff;
  }
  return String(b).localeCompare(String(a));
}

export function resolveActiveGentleAiBinary(
  homeDir = os.homedir(),
  platform = process.platform,
  env = process.env,
) {
  const isWin = platform === "win32";
  const binNames = isWin ? ["gentle-ai.exe", "gentle-ai"] : ["gentle-ai"];
  try {
    const channelPath = path.join(homeDir, ".pi", "gentle-ai", "channel.json");
    if (fs.existsSync(channelPath)) {
      const ch = JSON.parse(fs.readFileSync(channelPath, "utf8"));
      const commit = typeof ch?.gentleAiCommit === "string" ? ch.gentleAiCommit.trim().toLowerCase() : "";
      if (/^[0-9a-f]{40}$/.test(commit)) {
        for (const name of binNames) {
          const candidate = path.join(homeDir, ".pi", "gentle-ai", "main", "gentle-ai", commit, name);
          if (fs.existsSync(candidate)) return candidate;
        }
      }
    }
  } catch {
    // Fall through to bundled Gentle Shell scan and PATH.
  }

  // Scan bundled Gentle Shell installations (especially Windows `%LOCALAPPDATA%\gentle-shell\versions\...`)
  try {
    const localAppData = Object.entries(env || {}).find(([k]) => k.toLowerCase() === "localappdata")?.[1]
      || path.join(homeDir, "AppData", "Local");
    const bundleRoots = [
      path.join(localAppData, "gentle-shell", "versions"),
      path.join(homeDir, ".gentle-shell-bundle", "versions"),
    ];
    for (const versionsRoot of bundleRoots) {
      if (!fs.existsSync(versionsRoot)) continue;
      const versionDirs = fs
        .readdirSync(versionsRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort(compareVersionNamesDesc);
      for (const ver of versionDirs) {
        const aiRoot = path.join(versionsRoot, ver, "node_modules", "gentle-pi", ".gentle-ai");
        if (!fs.existsSync(aiRoot)) continue;
        for (const archDir of fs.readdirSync(aiRoot, { withFileTypes: true }).filter((d) => d.isDirectory())) {
          for (const name of binNames) {
            const candidate = path.join(aiRoot, archDir.name, name);
            if (fs.existsSync(candidate)) return candidate;
          }
        }
      }
    }
  } catch {
    // Fall back to gentle-ai on PATH.
  }
  return "gentle-ai";
}

export function collectUnifiedVersionInventory(targetDir, repoRoot = REPO_ROOT) {
  const mod = readInstalledModInfo(targetDir, repoRoot);
  const herdr = probeCmd("herdr-app", ["--version"]);
  const pi = probeCmd("pi", ["--version"]);
  const gentleShell = probeCmd("gentle-shell", ["--version"]);
  const gentleAiBin = resolveActiveGentleAiBinary();
  const gentleAi = probeCmd(gentleAiBin, ["--version"]);
  const engram = probeCmd("engram", ["version"]);
  return {
    schema: "thiscloud.version-inventory/v1",
    checkedAt: new Date().toISOString(),
    thiscloudMod: mod,
    herdr,
    pi,
    gentleShell,
    gentleAi,
    engram,
    detectedProfile: gentleShell.installed ? "gentle" : pi.installed ? "pi" : "none",
  };
}

export function buildBootstrapPlan(opts, inventory) {
  const steps = [];
  const repoRoot = opts.repoRoot;
  const primaryInstallScript = path.join(repoRoot, "tools", "install.mjs");
  const legacyInstallScript = path.join(repoRoot, "scripts", "install.mjs");
  const installScript = fs.existsSync(primaryInstallScript) ? primaryInstallScript : legacyInstallScript;
  const primaryVoiceScript = path.join(repoRoot, "runtime", "setup-voice.mjs");
  const legacyVoiceScript = path.join(repoRoot, "scripts", "setup-voice.mjs");
  const voiceScript = fs.existsSync(primaryVoiceScript) ? primaryVoiceScript : legacyVoiceScript;

  if (!inventory.herdr.installed) {
    steps.push({
      id: "herdr-check",
      kind: "notice",
      label: `Herdr Desktop no detectado en PATH. Instalalo primero desde ${HERDR_DOWNLOAD_URL} y volvé a correr este comando.`,
    });
  }

  if (opts.updateMod && repoRoot && fs.existsSync(path.join(repoRoot, ".git"))) {
    steps.push({
      id: "update-mod-git",
      kind: "exec",
      label: "Actualizar repositorio Thiscloud Mod Herdr (git pull --ff-only)",
      bin: "git",
      args: ["-C", repoRoot, "pull", "--ff-only"],
    });
  }

  if (opts.profile === "pi") {
    steps.push({
      id: "install-pi",
      kind: "exec",
      label: `Instalar / actualizar Pi puro (${PI_NPM_PKG})`,
      bin: "npm",
      args: ["install", "-g", PI_NPM_PKG],
    });
  } else if (opts.profile === "gentle") {
    if (inventory.gentleShell.installed) {
      steps.push({
        id: "upgrade-gentle-stack",
        kind: "exec",
        label: "Actualizar Gentle Stack en canal main (gentle-shell upgrade --channel main)",
        bin: "gentle-shell",
        args: ["upgrade", "--channel", "main"],
      });
    } else {
      steps.push({
        id: "install-gentle-shell",
        kind: "exec",
        label: `Instalar Gentle Shell (${GENTLE_PI_NPM_PKG})`,
        bin: "npm",
        args: ["install", "-g", GENTLE_PI_NPM_PKG],
      });
      steps.push({
        id: "setup-gentle-isolated",
        kind: "exec",
        label: "Provisionar Gentle Shell + Gentle AI + Engram (gentle-shell --isolated setup)",
        bin: "gentle-shell",
        args: ["--isolated", "setup"],
      });
    }
  }

  if (fs.existsSync(installScript)) {
    steps.push({
      id: "install-thiscloud-mod",
      kind: "exec",
      label: "Instalar Thiscloud Mod Herdr (layout, 9 temas, mods y extensiones)",
      bin: process.execPath,
      args: [installScript, "--target", opts.target],
    });
  }

  if (opts.withVoice && fs.existsSync(voiceScript)) {
    steps.push({
      id: "setup-voice",
      kind: "exec",
      label: "Configurar motor de dictado de voz offline (PvRecorder + Parakeet CPU)",
      bin: process.execPath,
      args: [voiceScript, "--target", opts.target],
    });
  }

  return steps;
}

export function runBootstrap(opts) {
  if (opts.help) {
    console.log(
      "Usage: node runtime/bootstrap.mjs [--profile pi|gentle] [--update-mod] [--with-voice] [--status] [--json] [--dry-run] [--target <dir>]\n\n" +
        "Option 1 (fresh machine / CLI):\n" +
        "  npm run bootstrap -- --profile pi      # Herdr + Thiscloud Mod + Pi\n" +
        "  npm run bootstrap -- --profile gentle  # Herdr + Thiscloud Mod + Gentle Stack (Gentle Shell + Gentle AI + Engram)\n\n" +
        "Option 2 (from inside Herdr -> Configuración -> Actualizaciones):\n" +
        "  npm run bootstrap -- --status --json   # Unified version tracking inventory\n",
    );
    return;
  }

  const inventory = collectUnifiedVersionInventory(opts.target, opts.repoRoot);
  if (opts.status || (!opts.profile && !opts.updateMod)) {
    if (opts.json) {
      console.log(JSON.stringify(inventory, null, 2));
      return;
    }
    console.log("=== Thiscloud Mod Herdr — Versiones instaladas ===");
    console.log(`Thiscloud Mod : ${inventory.thiscloudMod.version}${inventory.thiscloudMod.commit ? ` (${inventory.thiscloudMod.commit})` : ""} [${inventory.thiscloudMod.installed ? "instalado" : "pendiente"}]`);
    console.log(`Herdr Desktop : ${inventory.herdr.version ?? "no detectado"}`);
    console.log(`Pi            : ${inventory.pi.version ?? "no instalado"}`);
    console.log(`Gentle Shell  : ${inventory.gentleShell.version ?? "no instalado"}`);
    console.log(`Gentle AI     : ${inventory.gentleAi.version ?? "no instalado"}`);
    console.log(`Engram        : ${inventory.engram.version ?? "no instalado"}`);
    console.log(`Voz offline   : ${inventory.thiscloudMod.voiceReady ? "pvrecorder listo" : "ejecutá npm run setup:voice"}`);
    console.log(`Perfil activo : ${inventory.detectedProfile}`);
    return;
  }

  const steps = buildBootstrapPlan(opts, inventory);
  for (const step of steps) {
    if (step.kind === "notice") {
      console.log(`[aviso] ${step.label}`);
      continue;
    }
    if (opts.dryRun) {
      console.log(`[dry-run] ${step.label}: ${step.bin} ${step.args.join(" ")}`);
      continue;
    }
    if (step.id === "update-mod-git" && opts.repoRoot) {
      const check = probeGitPullReadiness(opts.repoRoot);
      if (!check.ready) {
        const msg =
          check.reason === "dirty"
            ? "Hay cambios locales sin commitear; se omite git pull y se instala la copia local."
            : "Rama local sin upstream configurado; se omite git pull y se instala la copia local.";
        console.log(`\n[aviso] ${msg}`);
        continue;
      }
    }
    console.log(`\n==> ${step.label}`);
    execCommandSync(step.bin, step.args, { stdio: "inherit" });
  }
  if (!opts.dryRun) {
    console.log("\nInstalación / actualización finalizada. Reiniciá o recargá las sesiones inactivas.");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runBootstrap(parseBootstrapArgs(process.argv.slice(2)));
}
