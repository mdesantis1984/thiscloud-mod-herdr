#!/usr/bin/env node
// Interactive/scriptable bootstrap for the bundled offline voice engine
// (`thiscloud-herdr-voice`: PvRecorder + Parakeet TDT 0.6B v3 int8 on CPU).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execCommandSync } from "./herdr-stack-updater.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PVRECORDER_PKG = "@picovoice/pvrecorder-node";
const PVRECORDER_VERSION = "1.2.9";
const PARAKEET_ARCHIVE_NAME = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8";
const PARAKEET_URL = `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${PARAKEET_ARCHIVE_NAME}.tar.bz2`;
const PARAKEET_REQUIRED_FILES = [
  "encoder.int8.onnx",
  "decoder.int8.onnx",
  "joiner.int8.onnx",
  "tokens.txt",
];

export function parseSetupVoiceArgs(argv, env = process.env, homeDir = os.homedir()) {
  const defaultTarget = env.HERDR_APP_HOME || path.join(homeDir, ".config", "herdr-app");
  const defaultParakeetHome = env.PI_VOICE_PARAKEET_HOME || path.join(homeDir, ".gentle-shell", "voice-parakeet");
  const opts = {
    dryRun: false,
    skipModel: false,
    target: path.resolve(defaultTarget),
    parakeetHome: path.resolve(defaultParakeetHome),
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--skip-model") opts.skipModel = true;
    else if (arg === "--target") {
      const next = argv[++i];
      if (!next) throw new Error("--target requires a directory path");
      opts.target = path.resolve(next);
    } else if (arg === "--parakeet-home") {
      const next = argv[++i];
      if (!next) throw new Error("--parakeet-home requires a directory path");
      opts.parakeetHome = path.resolve(next);
    } else if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function commandExists(bin) {
  try {
    execCommandSync(bin, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function runCmd(bin, args, opts = {}) {
  execCommandSync(bin, args, { stdio: "inherit", ...opts });
}

export function resolveVenvPythonPath(parakeetHome, platform = process.platform) {
  if (platform === "win32") {
    return path.win32.join(parakeetHome, ".venv", "Scripts", "python.exe");
  }
  return path.posix.join(parakeetHome, ".venv", "bin", "python");
}

export function isParakeetModelReady(parakeetHome) {
  const modelDir = path.join(parakeetHome, "models", "parakeet-tdt-0.6b-v3-int8");
  return PARAKEET_REQUIRED_FILES.every((file) => fs.existsSync(path.join(modelDir, file)));
}

export function isParakeetVenvReady(parakeetHome) {
  const py = resolveVenvPythonPath(parakeetHome, process.platform);
  if (!fs.existsSync(py)) return false;
  try {
    execCommandSync(py, ["-c", "import sherpa_onnx, numpy"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export function runVoiceSetup(opts) {
  if (opts.help) {
    console.log(
      "Usage: node runtime/setup-voice.mjs [--dry-run] [--skip-model] [--target <herdr-dir>] [--parakeet-home <dir>]\n" +
        "Installs @picovoice/pvrecorder-node@1.2.9 into the bundled voice runtime and optionally downloads\n" +
        "the offline CPU Parakeet TDT 0.6B v3 int8 model (sherpa-onnx, ~641 MB, zero VRAM).",
    );
    return;
  }

  const voiceDataDir = path.join(opts.target, "data", "thiscloud-herdr-voice");
  const voiceSrcDir = path.join(REPO_ROOT, "extensions", "thiscloud-herdr-voice");

  if (!fs.existsSync(path.join(voiceDataDir, "controller.mjs"))) {
    if (!fs.existsSync(voiceSrcDir)) {
      throw new Error(`No se encontró el runtime de voz en ${voiceDataDir} ni en ${voiceSrcDir}. Reinstalá Thiscloud Mod Herdr primero.`);
    }
    if (opts.dryRun) {
      console.log(`[dry-run] copy ${voiceSrcDir} -> ${voiceDataDir}`);
    } else {
      fs.mkdirSync(voiceDataDir, { recursive: true });
      fs.cpSync(voiceSrcDir, voiceDataDir, {
        recursive: true,
        filter: (src) => {
          const base = path.basename(src);
          return base !== "node_modules" && base !== "__pycache__";
        },
      });
      console.log(`installed voice runtime -> ${voiceDataDir}`);
    }
  }

  const pvPkgJson = path.join(voiceDataDir, "node_modules", "@picovoice", "pvrecorder-node", "package.json");
  let pvReady = false;
  if (fs.existsSync(pvPkgJson)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pvPkgJson, "utf8"));
      pvReady = parsed?.version === PVRECORDER_VERSION;
    } catch {
      pvReady = false;
    }
  }

  if (pvReady) {
    console.log(`[ok] ${PVRECORDER_PKG}@${PVRECORDER_VERSION} already installed in ${voiceDataDir}`);
  } else if (opts.dryRun) {
    console.log(
      `[dry-run] (cd ${voiceDataDir}) npm install --no-audit --no-fund --legacy-peer-deps --no-package-lock ${PVRECORDER_PKG}@${PVRECORDER_VERSION}`,
    );
  } else {
    console.log(`Installing ${PVRECORDER_PKG}@${PVRECORDER_VERSION} in ${voiceDataDir}...`);
    runCmd(
      "npm",
      [
        "install",
        "--no-audit",
        "--no-fund",
        "--legacy-peer-deps",
        "--no-package-lock",
        `${PVRECORDER_PKG}@${PVRECORDER_VERSION}`,
      ],
      { cwd: voiceDataDir },
    );
  }

  if (opts.skipModel) {
    console.log("Skipping Parakeet CPU runtime download (--skip-model).");
    return;
  }

  const venvDir = path.join(opts.parakeetHome, ".venv");
  const venvPy = resolveVenvPythonPath(opts.parakeetHome, process.platform);
  const modelsDir = path.join(opts.parakeetHome, "models");
  const finalModelDir = path.join(modelsDir, "parakeet-tdt-0.6b-v3-int8");

  if (isParakeetVenvReady(opts.parakeetHome)) {
    console.log(`[ok] Parakeet Python venv ready in ${venvDir}`);
  } else if (opts.dryRun) {
    console.log(`[dry-run] create Python venv in ${venvDir} and install sherpa-onnx + numpy`);
  } else {
    fs.mkdirSync(opts.parakeetHome, { recursive: true });
    const hasUv = commandExists("uv");
    if (hasUv) {
      console.log(`Creating Parakeet venv with uv in ${venvDir}...`);
      runCmd("uv", ["venv", "--python", "3.12", venvDir]);
      runCmd("uv", ["pip", "install", "--python", venvPy, "sherpa-onnx", "numpy"]);
    } else {
      const pyBin = process.platform === "win32" && commandExists("python") ? "python" : "python3";
      console.log(`Creating Parakeet venv with ${pyBin} in ${venvDir}...`);
      runCmd(pyBin, ["-m", "venv", venvDir]);
      runCmd(venvPy, ["-m", "pip", "install", "--upgrade", "pip", "sherpa-onnx", "numpy"]);
    }
  }

  if (isParakeetModelReady(opts.parakeetHome)) {
    console.log(`[ok] Parakeet TDT 0.6B v3 int8 model ready in ${finalModelDir}`);
  } else if (opts.dryRun) {
    console.log(`[dry-run] download ${PARAKEET_URL} -> ${finalModelDir}`);
  } else {
    fs.mkdirSync(modelsDir, { recursive: true });
    const archivePath = path.join(modelsDir, `${PARAKEET_ARCHIVE_NAME}.tar.bz2`);
    const extractedDir = path.join(modelsDir, PARAKEET_ARCHIVE_NAME);
    console.log(`Downloading Parakeet TDT 0.6B v3 int8 (~641 MB) into ${modelsDir}...`);
    try {
      runCmd("curl", ["-fL", "--progress-bar", "-o", archivePath, PARAKEET_URL]);
      fs.rmSync(extractedDir, { recursive: true, force: true });
      runCmd("tar", ["-xjf", archivePath, "-C", modelsDir]);
      fs.rmSync(finalModelDir, { recursive: true, force: true });
      fs.renameSync(extractedDir, finalModelDir);
    } finally {
      fs.rmSync(archivePath, { force: true });
    }
    if (!isParakeetModelReady(opts.parakeetHome)) {
      throw new Error(`Parakeet model extraction incomplete in ${finalModelDir}`);
    }
    console.log(`[ok] Parakeet TDT 0.6B v3 int8 installed in ${finalModelDir}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runVoiceSetup(parseSetupVoiceArgs(process.argv.slice(2)));
}
