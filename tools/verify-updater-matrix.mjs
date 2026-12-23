#!/usr/bin/env node
/**
 * Cross-platform end-to-end verification matrix for `Thiscloud Mod Herdr`
 * native installer + adaptive stack updater (`runtime/herdr-stack-updater.mjs`).
 *
 * Runs isolated scenarios against a loopback HTTP release server without
 * touching the real user's `$HOME`, `~/.config/herdr-app`, or live `hc` socket.
 *
 * Usage:
 *   node tools/verify-updater-matrix.mjs [--binary <path>] [--keep-temp]
 */
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UPDATER_SCRIPT = path.join(REPO_ROOT, "runtime", "herdr-stack-updater.mjs");
const EXPECTED_MODS = ["thiscloud-gentle-panel", "thiscloud-tabs", "thiscloud-sidebar"];

export function resolveDefaultBinaryPath(
  repoRoot = REPO_ROOT,
  platform = process.platform,
  arch = process.arch,
) {
  if (platform === "darwin" && arch === "arm64") {
    return path.join(repoRoot, "release", "mac", "thiscloud-mod-herdr-installer-darwin-arm64");
  }
  if (platform === "linux" && arch === "x64") {
    return path.join(repoRoot, "release", "linux", "thiscloud-mod-herdr-installer-linux-amd64");
  }
  if (platform === "linux" && arch === "arm64") {
    return path.join(repoRoot, "release", "linux", "thiscloud-mod-herdr-installer-linux-arm64");
  }
  if (platform === "win32" && arch === "x64") {
    return path.join(repoRoot, "release", "windows", "thiscloud-mod-herdr-installer-windows-amd64.exe");
  }
  return null;
}

function execFileAsync(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      {
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        timeout: opts.timeoutMs ?? 120_000,
        env: opts.env,
        cwd: opts.cwd,
      },
      (err, stdout, stderr) => {
        const code = err
          ? (typeof err.code === "number" ? err.code : 1)
          : 0;
        resolve({ code, stdout: stdout || "", stderr: stderr || "", err });
      },
    );
  });
}

function buildIsolatedEnv(scenarioHome, targetDir, extraEnv = {}) {
  const env = { ...process.env };
  delete env.WAYLAND_DISPLAY;
  delete env.DISPLAY;
  env.HOME = scenarioHome;
  env.USERPROFILE = scenarioHome;
  env.XDG_CONFIG_HOME = path.join(scenarioHome, ".config");
  env.XDG_DATA_HOME = path.join(scenarioHome, ".local", "share");
  env.HERDR_APP_HOME = targetDir;
  env.HC_SOCKET = path.join(scenarioHome, "isolated-hc.sock");
  if (process.platform === "win32") {
    env.APPDATA = path.join(scenarioHome, "AppData", "Roaming");
    env.LOCALAPPDATA = path.join(scenarioHome, "AppData", "Local");
  }
  return { ...env, ...extraEnv };
}

function prepareScenarioHome(baseDir, name) {
  const scenarioHome = path.join(baseDir, name);
  const targetDir = path.join(scenarioHome, ".config", "herdr-app");
  const logDir = path.join(scenarioHome, ".gentle-shell", "update-logs");
  const stateFile = path.join(logDir, "current-run.json");
  fs.mkdirSync(targetDir, { recursive: true });
  fs.mkdirSync(path.join(scenarioHome, ".gentle-shell", "agent"), { recursive: true });
  fs.mkdirSync(path.join(scenarioHome, ".pi", "agent"), { recursive: true });
  // Seed user keybinding to verify non-destructive merge
  fs.writeFileSync(
    path.join(targetDir, "keys.json"),
    `${JSON.stringify({ bindings: [{ key: "ctrl-k", command: "user.custom" }] }, null, 2)}\n`,
    "utf8",
  );
  return { scenarioHome, targetDir, logDir, stateFile };
}

function readLatestLog(logDir) {
  if (!fs.existsSync(logDir)) return { path: null, text: "" };
  const files = fs
    .readdirSync(logDir)
    .filter((f) => f.startsWith("stack-update-") && f.endsWith(".log"))
    .sort();
  if (files.length === 0) return { path: null, text: "" };
  const latest = path.join(logDir, files[files.length - 1]);
  return { path: latest, text: fs.readFileSync(latest, "utf8") };
}

function assertCondition(cond, msg) {
  if (!cond) throw new Error(msg);
}

function verifyInstalledArtifacts(scenarioHome, targetDir) {
  for (const modName of EXPECTED_MODS) {
    const entry = path.join(targetDir, "mods", modName, "main.js");
    assertCondition(fs.existsSync(entry), `Missing installed mod entry: ${entry}`);
  }
  const keysRaw = fs.readFileSync(path.join(targetDir, "keys.json"), "utf8");
  assertCondition(keysRaw.includes("ctrl-k"), "User custom keybinding ctrl-k was not preserved in keys.json");
  const manifestPath = path.join(targetDir, ".thiscloud-mod-herdr-manifest.json");
  assertCondition(fs.existsSync(manifestPath), `Missing manifest at ${manifestPath}`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assertCondition(typeof manifest.version === "string" && manifest.version.length > 0, "Manifest missing version");
  for (const agentRoot of [
    path.join(scenarioHome, ".gentle-shell", "agent", "extensions", "thiscloud-herdr-tui-sync.js"),
    path.join(scenarioHome, ".pi", "agent", "extensions", "thiscloud-herdr-tui-sync.js"),
  ]) {
    assertCondition(fs.existsSync(agentRoot), `Missing multi-home Pi extension: ${agentRoot}`);
  }
  return manifest;
}

export async function runUpdaterMatrixVerification({
  binaryPath = resolveDefaultBinaryPath(),
  repoRoot = REPO_ROOT,
  keepTemp = false,
} = {}) {
  if (!binaryPath || !fs.existsSync(binaryPath)) {
    throw new Error(`Installer binary not found: ${binaryPath || "(unsupported platform/arch)"}`);
  }
  const binaryBytes = fs.readFileSync(binaryPath);
  const binaryName = path.basename(binaryPath);
  const validSha256 = crypto.createHash("sha256").update(binaryBytes).digest("hex");
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  const expectedTag = `v${pkg.version || "0.0.0"}`;

  let serverMode = "ok";
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || "/").split("?")[0];
    if (urlPath === "/releases/latest") {
      if (serverMode === "rate-limit") {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ message: "API rate limit exceeded for 127.0.0.1" }));
        return;
      }
      const addr = server.address();
      const base = `http://127.0.0.1:${addr.port}`;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          tag_name: expectedTag,
          assets: [
            { name: binaryName, browser_download_url: `${base}/download/${binaryName}` },
            { name: "SHA256SUMS.txt", browser_download_url: `${base}/download/SHA256SUMS.txt` },
          ],
        }),
      );
      return;
    }
    if (urlPath === "/download/SHA256SUMS.txt") {
      const digest = serverMode === "bad-sha" ? "0".repeat(64) : validSha256;
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(`${digest}  ${binaryName}\n`);
      return;
    }
    if (urlPath === `/download/${binaryName}`) {
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      res.end(binaryBytes);
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const releaseApiUrl = `http://127.0.0.1:${port}/releases/latest`;
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "tmh-updater-matrix-"));
  const results = [];

  const runCase = async (id, title, fn) => {
    const start = Date.now();
    try {
      const detail = await fn();
      results.push({ id, title, ok: true, durationMs: Date.now() - start, detail: detail || "OK" });
    } catch (err) {
      results.push({
        id,
        title,
        ok: false,
        durationMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  try {
    // M0: Direct native installer (--skip-herdr --dry-run + real install)
    await runCase("M0", "Direct native installer dry-run and real multi-home install", async () => {
      const { scenarioHome, targetDir } = prepareScenarioHome(tempRoot, "m0-direct");
      const env = buildIsolatedEnv(scenarioHome, targetDir);
      const dry = await execFileAsync(binaryPath, ["--skip-herdr", "--dry-run"], { env });
      assertCondition(dry.code === 0, `dry-run failed (exit ${dry.code}): ${dry.stderr || dry.stdout}`);
      const inst = await execFileAsync(binaryPath, ["--skip-herdr"], { env });
      assertCondition(inst.code === 0, `direct install failed (exit ${inst.code}): ${inst.stderr || inst.stdout}`);
      const manifest = verifyInstalledArtifacts(scenarioHome, targetDir);
      return `installed v${manifest.version} on ${process.platform}/${process.arch}`;
    });

    // M1: End-user self-update without repoRoot (no Git repo)
    await runCase("M1", "End-user self-update without repoRoot via verified native binary", async () => {
      serverMode = "ok";
      const { scenarioHome, targetDir, logDir, stateFile } = prepareScenarioHome(tempRoot, "m1-enduser");
      fs.writeFileSync(
        path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"),
        JSON.stringify({ name: "thiscloud-mod-herdr", version: "0.11.0", installedBy: "thiscloud-mod-herdr-installer" }),
      );
      const env = buildIsolatedEnv(scenarioHome, targetDir);
      const res = await execFileAsync(
        process.execPath,
        [UPDATER_SCRIPT, "--scope", "thiscloud-mod", "--log-dir", logDir, "--state-file", stateFile, "--mod-release-api-url", releaseApiUrl],
        { env },
      );
      const { text: logText } = readLatestLog(logDir);
      assertCondition(res.code === 0, `M1 updater failed (exit ${res.code}). Log tail:\n${logText.slice(-1200)}`);
      verifyInstalledArtifacts(scenarioHome, targetDir);
      assertCondition(logText.includes("===== DIAGNOSTIC HEADER ====="), "Missing DIAGNOSTIC HEADER in log");
      assertCondition(logText.includes("strategy=github-release-binary"), "Expected github-release-binary strategy");
      assertCondition(logText.includes("Verificación SHA-256 OK"), "Missing SHA-256 verification log");
      assertCondition(logText.includes("===== RUN SUMMARY ====="), "Missing RUN SUMMARY in log");
      assertCondition(logText.includes("sessions=reloaded:"), "Missing sessions summary in RUN SUMMARY");
      return `exit=0, log=${logText.split("\n").length} lines`;
    });

    // M2: Stale / deleted repoRoot falls back cleanly to GitHub Releases
    await runCase("M2", "Stale/deleted repoRoot falls back to GitHub Releases", async () => {
      serverMode = "ok";
      const { scenarioHome, targetDir, logDir, stateFile } = prepareScenarioHome(tempRoot, "m2-stale-repo");
      const fakeDeletedRepo = path.join(scenarioHome, "deleted-thiscloud-repo");
      fs.writeFileSync(
        path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"),
        JSON.stringify({ name: "thiscloud-mod-herdr", version: "0.11.0", repoRoot: fakeDeletedRepo }),
      );
      const env = buildIsolatedEnv(scenarioHome, targetDir);
      const res = await execFileAsync(
        process.execPath,
        [UPDATER_SCRIPT, "--scope", "thiscloud-mod", "--log-dir", logDir, "--state-file", stateFile, "--mod-release-api-url", releaseApiUrl],
        { env },
      );
      const { text: logText } = readLatestLog(logDir);
      assertCondition(res.code === 0, `M2 updater failed (exit ${res.code}). Log tail:\n${logText.slice(-1200)}`);
      verifyInstalledArtifacts(scenarioHome, targetDir);
      assertCondition(logText.includes("strategy=github-release-binary"), "Expected fallback to github-release-binary");
      return "fallback OK";
    });

    // M3: Tampered SHA-256 rejected without executing binary
    await runCase("M3", "Tampered SHA256SUMS.txt rejects binary without executing", async () => {
      serverMode = "bad-sha";
      const { scenarioHome, targetDir, logDir, stateFile } = prepareScenarioHome(tempRoot, "m3-bad-sha");
      fs.writeFileSync(
        path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"),
        JSON.stringify({ name: "thiscloud-mod-herdr", version: "0.11.0", installedBy: "thiscloud-mod-herdr-installer" }),
      );
      const env = buildIsolatedEnv(scenarioHome, targetDir);
      const res = await execFileAsync(
        process.execPath,
        [UPDATER_SCRIPT, "--scope", "thiscloud-mod", "--log-dir", logDir, "--state-file", stateFile, "--mod-release-api-url", releaseApiUrl],
        { env },
      );
      const { text: logText } = readLatestLog(logDir);
      assertCondition(res.code !== 0, "M3 MUST fail on SHA-256 mismatch");
      assertCondition(!fs.existsSync(path.join(targetDir, "mods", "thiscloud-gentle-panel", "main.js")), "Tampered binary must NOT install mods");
      assertCondition(logText.includes("[FAILED] mod-git-sync"), "Missing [FAILED] mod-git-sync in log");
      assertCondition(/SHA-256/i.test(logText), "Missing SHA-256 error detail in log");
      assertCondition(logText.includes("[SKIPPED] mod-install"), "Missing [SKIPPED] mod-install in log");
      assertCondition(logText.includes("[SKIPPED] mod-herdr-check"), "Missing [SKIPPED] mod-herdr-check in log");
      return "rejected cleanly";
    });

    // M4: GitHub 403 rate-limit produces full actionable diagnostic log
    await runCase("M4", "GitHub 403 rate-limit writes actionable non-empty diagnostic log", async () => {
      serverMode = "rate-limit";
      const { scenarioHome, targetDir, logDir, stateFile } = prepareScenarioHome(tempRoot, "m4-rate-limit");
      fs.writeFileSync(
        path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"),
        JSON.stringify({ name: "thiscloud-mod-herdr", version: "0.11.0", installedBy: "thiscloud-mod-herdr-installer" }),
      );
      const env = buildIsolatedEnv(scenarioHome, targetDir);
      const res = await execFileAsync(
        process.execPath,
        [UPDATER_SCRIPT, "--scope", "thiscloud-mod", "--log-dir", logDir, "--state-file", stateFile, "--mod-release-api-url", releaseApiUrl],
        { env },
      );
      const { text: logText } = readLatestLog(logDir);
      const lines = logText.split("\n").filter((l) => l.trim().length > 0);
      assertCondition(res.code !== 0, "M4 MUST fail on HTTP 403");
      assertCondition(lines.length >= 20, `Diagnostic log too sparse (${lines.length} non-empty lines)`);
      assertCondition(logText.includes("403"), "Missing HTTP 403 detail in log");
      assertCondition(logText.includes("[HINT]"), "Missing actionable [HINT] in log");
      assertCondition(logText.includes("===== RUN SUMMARY ====="), "Missing RUN SUMMARY in log");
      return `failed cleanly with ${lines.length} diagnostic lines`;
    });

    // M5: Corrupted manifest JSON auto-recovers
    await runCase("M5", "Corrupted manifest JSON logs unreadable and auto-recovers", async () => {
      serverMode = "ok";
      const { scenarioHome, targetDir, logDir, stateFile } = prepareScenarioHome(tempRoot, "m5-corrupt-manifest");
      fs.writeFileSync(path.join(targetDir, ".thiscloud-mod-herdr-manifest.json"), "{broken-json", "utf8");
      const env = buildIsolatedEnv(scenarioHome, targetDir);
      const res = await execFileAsync(
        process.execPath,
        [UPDATER_SCRIPT, "--scope", "thiscloud-mod", "--log-dir", logDir, "--state-file", stateFile, "--mod-release-api-url", releaseApiUrl],
        { env },
      );
      const { text: logText } = readLatestLog(logDir);
      assertCondition(res.code === 0, `M5 updater failed (exit ${res.code}). Log tail:\n${logText.slice(-1200)}`);
      const manifest = verifyInstalledArtifacts(scenarioHome, targetDir);
      assertCondition(logText.includes("unreadable"), "Log should record unreadable manifest before recovery");
      return `recovered manifest v${manifest.version}`;
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (!keepTemp) {
      try {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      } catch {
        // best-effort cleanup
      }
    }
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  return {
    ok: failed === 0,
    platform: process.platform,
    arch: process.arch,
    binary: binaryName,
    passed,
    failed,
    results,
  };
}

function parseArgs(argv) {
  let binaryPath = null;
  let keepTemp = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--binary") binaryPath = argv[++i] || null;
    else if (argv[i] === "--keep-temp") keepTemp = true;
  }
  return { binaryPath, keepTemp };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = parseArgs(process.argv.slice(2));
  const summary = await runUpdaterMatrixVerification({
    binaryPath: args.binaryPath || resolveDefaultBinaryPath(),
    keepTemp: args.keepTemp,
  });
  for (const r of summary.results) {
    const tag = r.ok ? "PASS" : "FAIL";
    const info = r.ok ? r.detail : r.error;
    console.log(`[${tag}] ${r.id} (${r.durationMs}ms) — ${r.title}: ${info}`);
  }
  console.log(`\nMatrix summary (${summary.platform}/${summary.arch}, ${summary.binary}): ${summary.passed}/${summary.results.length} PASS, ${summary.failed} FAIL`);
  process.exit(summary.ok ? 0 : 1);
}
