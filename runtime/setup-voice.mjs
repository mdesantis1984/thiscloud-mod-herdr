#!/usr/bin/env node
// Interactive/scriptable multiplatform bootstrap for the bundled offline voice engine
// (`thiscloud-herdr-voice`: PvRecorder + Telegram TinyASR INT4 Rust binary [default] and/or
// Parakeet TDT 0.6B v3 int8 on CPU).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { execCommandSync } from "./herdr-stack-updater.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const PVRECORDER_PKG = "@picovoice/pvrecorder-node";
const PVRECORDER_VERSION = "1.2.9";

export const TINYASR_UPSTREAM_REPO = "https://github.com/dkaraush/tinyasr.git";
export const TINYASR_UPSTREAM_REV = "c2e03f26442ab2e4b9e14c3919a85eede2f86d84";
export const TINYASR_HF_BASE = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models";
export const TINYASR_MODEL_FILES = [
  "en-es-it-pt.tzf.gz",
  "silero_vad.onnx.gz",
  "tinypar.tpar.gz",
  "tinylid.bin.gz",
];
export const TINYASR_REQUIRED_FILES = ["en-es-it-pt.tzf", "silero_vad.onnx"];

const PARAKEET_ARCHIVE_NAME = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8";
const PARAKEET_URL = `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${PARAKEET_ARCHIVE_NAME}.tar.bz2`;
const PARAKEET_REQUIRED_FILES = [
  "encoder.int8.onnx",
  "decoder.int8.onnx",
  "joiner.int8.onnx",
  "tokens.txt",
];

const VALID_SETUP_ENGINES = new Set(["tinyasr", "parakeet", "all"]);

export function parseSetupVoiceArgs(argv, env = process.env, homeDir = os.homedir()) {
  const defaultTarget = env.HERDR_APP_HOME || path.join(homeDir, ".config", "herdr-app");
  const defaultParakeetHome = env.PI_VOICE_PARAKEET_HOME || path.join(homeDir, ".gentle-shell", "voice-parakeet");
  const defaultTinyasrHome = env.PI_VOICE_TINYASR_HOME || path.join(homeDir, ".gentle-shell", "voice-tinyasr");
  const opts = {
    dryRun: false,
    skipModel: false,
    engine: "tinyasr",
    target: path.resolve(defaultTarget),
    parakeetHome: path.resolve(defaultParakeetHome),
    tinyasrHome: path.resolve(defaultTinyasrHome),
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--skip-model") opts.skipModel = true;
    else if (arg === "--engine") {
      const next = (argv[++i] || "").trim().toLowerCase();
      if (!VALID_SETUP_ENGINES.has(next)) {
        throw new Error(`--engine must be one of: tinyasr, parakeet, all (got: ${next || "empty"})`);
      }
      opts.engine = next;
    } else if (arg === "--target") {
      const next = argv[++i];
      if (!next) throw new Error("--target requires a directory path");
      opts.target = path.resolve(next);
    } else if (arg === "--parakeet-home") {
      const next = argv[++i];
      if (!next) throw new Error("--parakeet-home requires a directory path");
      opts.parakeetHome = path.resolve(next);
    } else if (arg === "--tinyasr-home") {
      const next = argv[++i];
      if (!next) throw new Error("--tinyasr-home requires a directory path");
      opts.tinyasrHome = path.resolve(next);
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

export function resolveTinyAsrBinaryPath(tinyasrHome, platform = process.platform) {
  if (platform === "win32") {
    return path.win32.join(tinyasrHome, "bin", "thiscloud-tinyasr.exe");
  }
  return path.posix.join(tinyasrHome, "bin", "thiscloud-tinyasr");
}

export function isTinyAsrModelReady(tinyasrHome) {
  const modelDir = path.join(tinyasrHome, "models");
  return TINYASR_REQUIRED_FILES.every((file) => fs.existsSync(path.join(modelDir, file)));
}

export function isTinyAsrBinaryReady(tinyasrHome, platform = process.platform) {
  return fs.existsSync(resolveTinyAsrBinaryPath(tinyasrHome, platform));
}

export function isTinyAsrReady(tinyasrHome, platform = process.platform) {
  return isTinyAsrBinaryReady(tinyasrHome, platform) && isTinyAsrModelReady(tinyasrHome);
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

async function fetchAllowedTinyAsrModelGz(gzName) {
  switch (gzName) {
    case "en-es-it-pt.tzf.gz":
      return fetch("https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-es-it-pt.tzf.gz", { redirect: "follow" });
    case "silero_vad.onnx.gz":
      return fetch("https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz", { redirect: "follow" });
    case "tinypar.tpar.gz":
      return fetch("https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/tinypar.tpar.gz", { redirect: "follow" });
    case "tinylid.bin.gz":
      return fetch("https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/tinylid.bin.gz", { redirect: "follow" });
    default:
      throw new Error(`Unsupported TinyASR model asset: ${gzName}`);
  }
}

async function downloadAndGunzipModel(gzName, destPath) {
  const res = await fetchAllowedTinyAsrModelGz(gzName);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${gzName}`);
  }
  const gzBuf = Buffer.from(await res.arrayBuffer());
  const rawBuf = zlib.gunzipSync(gzBuf);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, rawBuf);
  fs.renameSync(tmpPath, destPath);
}

function resolveTinyAsrCrateSourceDir(target) {
  const candidates = [
    path.join(REPO_ROOT, "extensions", "thiscloud-tinyasr"),
    path.join(target, "data", "thiscloud-tinyasr"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "Cargo.toml")) && fs.existsSync(path.join(dir, "src", "main.rs"))) {
      return dir;
    }
  }
  return null;
}

async function setupTinyAsr(opts) {
  const modelsDir = path.join(opts.tinyasrHome, "models");
  const binPath = resolveTinyAsrBinaryPath(opts.tinyasrHome, process.platform);

  // 1. Download ~39 MiB compressed -> ~43 MiB unpacked models via pure Node (Windows/macOS/Linux)
  if (isTinyAsrModelReady(opts.tinyasrHome)) {
    console.log(`[ok] TinyASR INT4 models ready in ${modelsDir}`);
  } else if (opts.dryRun) {
    console.log(`[dry-run] download ${TINYASR_MODEL_FILES.join(", ")} -> ${modelsDir}`);
  } else {
    fs.mkdirSync(modelsDir, { recursive: true });
    for (const gzName of TINYASR_MODEL_FILES) {
      const destFile = path.join(modelsDir, gzName.replace(/\.gz$/, ""));
      if (fs.existsSync(destFile)) {
        console.log(`[ok] TinyASR model already present: ${destFile}`);
        continue;
      }
      console.log(`Downloading ${gzName} -> ${destFile}...`);
      await downloadAndGunzipModel(gzName, destFile);
    }
    if (!isTinyAsrModelReady(opts.tinyasrHome)) {
      throw new Error(`TinyASR model download incomplete in ${modelsDir}`);
    }
    console.log(`[ok] TinyASR INT4 models installed in ${modelsDir}`);
  }

  // 2. Build zero-dependency native Rust binary `thiscloud-tinyasr`
  if (isTinyAsrBinaryReady(opts.tinyasrHome, process.platform)) {
    console.log(`[ok] TinyASR native binary ready at ${binPath}`);
    return;
  }
  const crateSrc = resolveTinyAsrCrateSourceDir(opts.target);
  if (!crateSrc) {
    throw new Error(
      `No se encontró el código fuente de thiscloud-tinyasr en ${opts.target}/data/thiscloud-tinyasr ni en ${REPO_ROOT}/extensions/thiscloud-tinyasr.`,
    );
  }
  if (opts.dryRun) {
    console.log(`[dry-run] sparse-clone ${TINYASR_UPSTREAM_REPO}@${TINYASR_UPSTREAM_REV} and cargo build --release -> ${binPath}`);
    return;
  }
  if (!commandExists("cargo")) {
    throw new Error(
      "Cargo (Rust toolchain) no está instalado. Instalá Rust desde https://rustup.rs o corré `node runtime/setup-voice.mjs --engine parakeet`.",
    );
  }
  if (!commandExists("git")) {
    throw new Error("Git es requerido para descargar las fuentes de tinyasr (200 KiB sparse checkout).");
  }

  const buildDir = path.join(opts.tinyasrHome, "build");
  const vendorDir = path.join(buildDir, "vendor", "tinyasr");
  const targetDir = path.join(buildDir, "target");

  try {
    fs.mkdirSync(path.join(buildDir, "vendor"), { recursive: true });
    fs.cpSync(path.join(crateSrc, "Cargo.toml"), path.join(buildDir, "Cargo.toml"));
    fs.rmSync(path.join(buildDir, "src"), { recursive: true, force: true });
    fs.cpSync(path.join(crateSrc, "src"), path.join(buildDir, "src"), { recursive: true });

    if (!fs.existsSync(path.join(vendorDir, "Cargo.toml"))) {
      fs.rmSync(vendorDir, { recursive: true, force: true });
      console.log(`Cloning tinyasr sources (sparse ~200 KiB, rev ${TINYASR_UPSTREAM_REV.slice(0, 10)})...`);
      runCmd("git", ["clone", "--filter=blob:none", "--no-checkout", "--sparse", TINYASR_UPSTREAM_REPO, vendorDir]);
      runCmd("git", ["-C", vendorDir, "sparse-checkout", "set", "src", "include"]);
      runCmd("git", ["-C", vendorDir, "checkout", TINYASR_UPSTREAM_REV]);
    }

    console.log("Building native Rust binary thiscloud-tinyasr (release, zero external crates)...");
    runCmd("cargo", ["build", "--release"], {
      cwd: buildDir,
      env: { ...process.env, CARGO_TARGET_DIR: targetDir },
    });

    const builtName = process.platform === "win32" ? "thiscloud-tinyasr.exe" : "thiscloud-tinyasr";
    const builtBin = path.join(targetDir, "release", builtName);
    if (!fs.existsSync(builtBin)) {
      throw new Error(`Expected built binary not found at ${builtBin}`);
    }
    fs.mkdirSync(path.dirname(binPath), { recursive: true });
    const tmpBin = `${binPath}.tmp.${process.pid}`;
    fs.copyFileSync(builtBin, tmpBin);
    if (process.platform !== "win32") {
      fs.chmodSync(tmpBin, 0o755);
    }
    fs.renameSync(tmpBin, binPath);
    console.log(`[ok] TinyASR native binary installed at ${binPath}`);
  } finally {
    fs.rmSync(buildDir, { recursive: true, force: true });
  }
}

function setupParakeet(opts) {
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

export async function runVoiceSetup(opts) {
  if (opts.help) {
    console.log(
      "Usage: node runtime/setup-voice.mjs [--dry-run] [--skip-model] [--engine tinyasr|parakeet|all] [--target <herdr-dir>] [--tinyasr-home <dir>] [--parakeet-home <dir>]\n" +
        "Installs @picovoice/pvrecorder-node@1.2.9 into the bundled voice runtime and sets up\n" +
        "Telegram TinyASR INT4 (default: ~43 MB models + ~1.8 MB native Rust binary, ~90 MiB RAM, zero VRAM)\n" +
        "and/or Parakeet TDT 0.6B v3 int8 (sherpa-onnx, ~641 MB).",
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
    console.log("Skipping offline voice model download (--skip-model).");
    return;
  }

  if (opts.engine === "tinyasr" || opts.engine === "all") {
    await setupTinyAsr(opts);
  }
  if (opts.engine === "parakeet" || opts.engine === "all") {
    setupParakeet(opts);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  await runVoiceSetup(parseSetupVoiceArgs(process.argv.slice(2)));
}
