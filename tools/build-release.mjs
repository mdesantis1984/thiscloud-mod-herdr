#!/usr/bin/env node
/**
 * Builds self-contained cross-platform installer binaries for `Thiscloud Mod Herdr`
 * into `release/{linux,windows,mac}/` + `release/SHA256SUMS.txt`.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const INSTALLER_DIR = path.join(REPO_ROOT, "installer");
const PAYLOAD_DIR = path.join(INSTALLER_DIR, "payload");
const RELEASE_DIR = path.join(REPO_ROOT, "release");

const TARGETS = [
  { goos: "linux", goarch: "amd64", folder: "linux", filename: "thiscloud-mod-herdr-installer-linux-amd64" },
  { goos: "linux", goarch: "arm64", folder: "linux", filename: "thiscloud-mod-herdr-installer-linux-arm64" },
  { goos: "windows", goarch: "amd64", folder: "windows", filename: "thiscloud-mod-herdr-installer-windows-amd64.exe" },
  { goos: "darwin", goarch: "arm64", folder: "mac", filename: "thiscloud-mod-herdr-installer-darwin-arm64" },
];

const EXCLUDED_NAMES = new Set(["gpui-kit.d.ts", "jsconfig.json", "attachments", "node_modules", "__pycache__", "target", "vendor", "Cargo.lock"]);

function cleanPayloadDir() {
  if (!fs.existsSync(PAYLOAD_DIR)) {
    fs.mkdirSync(PAYLOAD_DIR, { recursive: true });
  }
  for (const entry of fs.readdirSync(PAYLOAD_DIR)) {
    if (entry === ".gitkeep") continue;
    fs.rmSync(path.join(PAYLOAD_DIR, entry), { recursive: true, force: true });
  }
}

function copyFiltered(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, {
    recursive: true,
    filter: (srcPath) => {
      const base = path.basename(srcPath);
      if (EXCLUDED_NAMES.has(base)) return false;
      if (base.endsWith(".pyc")) return false;
      return true;
    },
  });
}

function stagePayload() {
  cleanPayloadDir();
  const files = [
    "package.json",
    "LICENSE",
    "runtime/herdr-voice-bridge.mjs",
    "runtime/herdr-stack-updater.mjs",
    "runtime/bootstrap.mjs",
    "runtime/setup-voice.mjs",
  ];
  for (const rel of files) {
    const src = path.join(REPO_ROOT, rel);
    if (fs.existsSync(src)) {
      copyFiltered(src, path.join(PAYLOAD_DIR, rel));
    }
  }
  const dirs = ["presets/layouts", "presets/themes", "mods", "extensions"];
  for (const rel of dirs) {
    const src = path.join(REPO_ROOT, rel);
    if (fs.existsSync(src)) {
      copyFiltered(src, path.join(PAYLOAD_DIR, rel));
    }
  }
}

function resolveVersionAndCommit() {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
  let commit = "";
  try {
    commit = execFileSync("git", ["-C", REPO_ROOT, "rev-parse", "--short", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    commit = "";
  }
  return { version: String(pkg.version || "0.0.0"), commit };
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function main() {
  const { version, commit } = resolveVersionAndCommit();
  const ldflags = [
    "-s",
    "-w",
    `-X main.buildVersion=${version}`,
    ...(commit ? [`-X main.buildCommit=${commit}`] : []),
  ].join(" ");

  stagePayload();
  const checksums = [];
  try {
    for (const target of TARGETS) {
      const outDir = path.join(RELEASE_DIR, target.folder);
      fs.mkdirSync(outDir, { recursive: true });
      const outPath = path.join(outDir, target.filename);
      execFileSync(
        "go",
        ["build", "-trimpath", "-ldflags", ldflags, "-o", outPath, "."],
        {
          cwd: INSTALLER_DIR,
          stdio: "inherit",
          env: {
            ...process.env,
            CGO_ENABLED: "0",
            GOOS: target.goos,
            GOARCH: target.goarch,
          },
        },
      );
      const digest = sha256File(outPath);
      const sizeMb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
      const relOut = `${target.folder}/${target.filename}`;
      checksums.push(`${digest}  ${relOut}`);
      console.log(`built release/${relOut} (${sizeMb} MiB)`);
    }
    fs.writeFileSync(path.join(RELEASE_DIR, "SHA256SUMS.txt"), `${checksums.join("\n")}\n`, "utf8");
    console.log("wrote release/SHA256SUMS.txt");
  } finally {
    cleanPayloadDir();
  }
}

main();
