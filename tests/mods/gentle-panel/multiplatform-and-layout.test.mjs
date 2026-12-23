import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFileSync } from "node:child_process";

import { resolveRoots } from "../../../mods/thiscloud-gentle-panel/core/feed.js";
import { matchSessionSnapshot, normalizePath } from "../../../mods/thiscloud-gentle-panel/core/matcher.js";
import { resolveHerdrPanelStatePaths, shouldHideTabbarPanelButton } from "../../../mods/thiscloud-tabs/domain/panel-state.js";
import { buildAgentHomesCatalog, buildWrapperProbeCommand, expandHomePath } from "../../../mods/thiscloud-tabs/domain/new-menu-model.js";
import { SETTINGS_CATEGORIES } from "../../../mods/thiscloud-gentle-panel/features/settings/settings-modal-model.js";
import { buildPlannedSteps, buildUpdaterEnv } from "../../../runtime/herdr-stack-updater.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");

test("TMH-71 S1: core/platform-exec.js provides shell-free cross-platform Node helpers and OS commands", async () => {
  const mod = await import("../../../mods/thiscloud-gentle-panel/core/platform-exec.js");

  assert.equal(mod.isWindowsHost({ homeDir: "C:\\Users\\juan", appHomeDir: "C:\\Users\\juan\\.config\\herdr-app" }), true);
  assert.equal(mod.isWindowsHost({ homeDir: "/home/juan", appHomeDir: "/home/juan/.config/herdr-app" }), false);
  assert.equal(mod.isWindowsHost({ platform: "windows", homeDir: "" }), true);

  assert.equal(mod.isAbsoluteCrossPlatformPath("/home/juan"), true);
  assert.equal(mod.isAbsoluteCrossPlatformPath("C:\\Users\\juan"), true);
  assert.equal(mod.isAbsoluteCrossPlatformPath("C:/Users/juan"), true);
  assert.equal(mod.isAbsoluteCrossPlatformPath("relative/path"), false);

  // Detached node launcher never uses `sh`
  const detached = mod.buildDetachedNodeCommand("/tmp/script.mjs", ["--scope", "all"]);
  assert.equal(detached.command, "node");
  assert.ok(detached.args.includes("--"));
  assert.ok(detached.args.includes("/tmp/script.mjs"));

  // OS external open command
  assert.equal(mod.buildOpenExternalCommand("C:\\Work\\file.txt", { isWindows: true }).command, "explorer.exe");
  assert.equal(mod.buildOpenExternalCommand("/Users/a/file.txt", { isMac: true }).command, "open");
  assert.equal(mod.buildOpenExternalCommand("/home/a/file.txt", {}).command, "xdg-open");

  // Clipboard image extraction command per OS
  const winClip = mod.buildClipboardImageCommand("C:\\tmp\\att", "att-1", { isWindows: true });
  assert.equal(winClip.command, "powershell.exe");
  assert.ok(winClip.args.join(" ").includes("Clipboard"));

  const linuxClip = mod.buildClipboardImageCommand("/tmp/att", "att-1", { isWindows: false, isMac: false });
  assert.equal(linuxClip.command, "sh");

  // Pure Node FS helpers work end-to-end without Unix shell utilities
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tmh71-plat-"));
  try {
    const nested = path.join(tmpDir, "a", "b");
    const mk = mod.buildNodeMkdirCommand(nested);
    assert.equal(mk.command, "node");
    execFileSync(mk.command, mk.args, { encoding: "utf8" });
    assert.equal(fs.existsSync(nested), true);

    const sampleFile = path.join(nested, "hello.txt");
    fs.writeFileSync(sampleFile, "0123456789abcdef", "utf8");

    const lsCmd = mod.buildNodeListDirCommand(nested);
    const lsOut = execFileSync(lsCmd.command, lsCmd.args, { encoding: "utf8" });
    assert.ok(lsOut.includes("f\0hello.txt\0"));

    const tailCmd = mod.buildNodeTailBytesCommand(sampleFile, 6);
    const tailOut = execFileSync(tailCmd.command, tailCmd.args, { encoding: "utf8" });
    assert.equal(tailOut, "abcdef");

    const sizeCmd = mod.buildNodeFileSizeCommand(sampleFile);
    const sizeOut = execFileSync(sizeCmd.command, sizeCmd.args, { encoding: "utf8" });
    assert.equal(sizeOut, "16");

    const aliveCmd = mod.buildNodeAlivePidsCommand([process.pid, 99999999]);
    const aliveOut = execFileSync(aliveCmd.command, aliveCmd.args, { encoding: "utf8" });
    assert.ok(aliveOut.split(/\s+/).includes(String(process.pid)));
    assert.ok(!aliveOut.split(/\s+/).includes("99999999"));

    const stagedImg = path.join(tmpDir, "staged", "copy.txt");
    const stageCmd = mod.buildNodeStageImageCommand(sampleFile, path.join(tmpDir, "staged"), stagedImg);
    execFileSync(stageCmd.command, stageCmd.args, { encoding: "utf8" });
    assert.equal(fs.readFileSync(stagedImg, "utf8"), "0123456789abcdef");

    const rmCmd = mod.buildNodeRemoveCommand(path.join(tmpDir, "a"));
    execFileSync(rmCmd.command, rmCmd.args, { encoding: "utf8" });
    assert.equal(fs.existsSync(path.join(tmpDir, "a")), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("TMH-71 S2: Windows drive paths work across feed, matcher, panel-state, and new-menu", () => {
  const roots = resolveRoots(
    "C:\\Users\\juan",
    JSON.stringify({ roots: ["C:\\Users\\juan\\.gentle-shell-work\\agent"] }),
    JSON.stringify({ home: "C:\\Users\\juan\\.gentle-shell\\agent" }),
  );
  assert.ok(roots.some((r) => r.includes(".gentle-shell/agent") || r.includes(".gentle-shell\\agent")));
  assert.ok(roots.some((r) => r.includes(".gentle-shell-work")));

  assert.equal(normalizePath("C:\\Users\\juan\\Repo\\"), normalizePath("c:/Users/juan/Repo"));
  const matched = matchSessionSnapshot(
    { cwd: "C:\\Users\\juan\\Repo" },
    [{ identity: { sessionId: "win-1", cwd: "c:/Users/juan/Repo/" }, updatedAt: "2026-12-22T00:00:00Z" }],
  );
  assert.equal(matched.snapshot?.identity?.sessionId, "win-1");

  const statePaths = resolveHerdrPanelStatePaths(
    "C:\\Users\\juan",
    null,
    JSON.stringify({ home: "C:\\Users\\juan\\.gentle-shell\\agent" }),
    "C:\\Users\\juan\\.config\\herdr-app",
  );
  assert.ok(statePaths.length >= 2, `expected Windows panel-state paths, got: ${JSON.stringify(statePaths)}`);
  assert.ok(statePaths.some((p) => p.includes(".gentle-shell/agent/desktop/herdr-panel-state.json")));

  const expanded = expandHomePath("C:\\Users\\juan\\.gentle-shell\\agent", "C:\\Users\\juan");
  assert.equal(expanded, "C:/Users/juan/.gentle-shell/agent");
});

test("TMH-71 S3: Composer paste helper splices text cleanly and main.js wires cross-platform paste without raw sh", async () => {
  const { applyComposerPasteText } = await import(
    "../../../mods/thiscloud-gentle-panel/features/composer/composer-layout-model.js"
  );
  const inserted = applyComposerPasteText("hola mundo", { start: 5, end: 10 }, "Windows");
  assert.deepEqual(inserted, { nextText: "hola Windows", nextCursor: 12 });

  const normalizedCrLf = applyComposerPasteText("a", { start: 1, end: 1 }, "\r\nb\r\nc");
  assert.deepEqual(normalizedCrLf, { nextText: "a\nb\nc", nextCursor: 5 });

  const mainSrc = fs.readFileSync(path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/main.js"), "utf8");
  assert.match(mainSrc, /thiscloud_composer_paste/);
  assert.match(mainSrc, /read_from_clipboard/);
  assert.doesNotMatch(
    mainSrc,
    /exec\(\s*["'](sh|bash|mkdir|rm|mv|cp|find|tail|stat|gio|xdg-open|ps)["']/,
    "main.js must not invoke Unix-only binaries directly",
  );

  const filesOpsSrc = fs.readFileSync(
    path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/features/files/files-ops.js"),
    "utf8",
  );
  assert.doesNotMatch(filesOpsSrc, /exec\(\s*["']sh["']/, "files-ops must be cross-platform without sh");
});

test("TMH-71 S4: composer-layout-model supports mascot left/right/hidden, alignment full/center/left/right, compact density, and storage round-trip", async () => {
  const {
    DEFAULT_COMPOSER_LAYOUT_PREFS,
    loadComposerLayoutPrefs,
    normalizeComposerLayoutPrefs,
    resolveComposerShellLayout,
    saveComposerLayoutPrefs,
  } = await import("../../../mods/thiscloud-gentle-panel/features/composer/composer-layout-model.js");

  const mem = new Map();
  const fakeStorage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, String(v)),
  };
  saveComposerLayoutPrefs({ mascotPosition: "hidden", alignment: "full", density: "compact" }, fakeStorage);
  assert.deepEqual(loadComposerLayoutPrefs(fakeStorage), {
    mascotPosition: "hidden",
    alignment: "full",
    density: "compact",
  });

  assert.equal(DEFAULT_COMPOSER_LAYOUT_PREFS.mascotPosition, "left");
  assert.equal(DEFAULT_COMPOSER_LAYOUT_PREFS.alignment, "center");

  const fullHiddenCompact = normalizeComposerLayoutPrefs({
    mascotPosition: "hidden",
    alignment: "full",
    density: "compact",
  });
  const geom = resolveComposerShellLayout(fullHiddenCompact, { voiceActive: false });
  assert.equal(geom.showMascot, false);
  assert.equal(geom.maxWidth, null);
  assert.equal(geom.justify, "center");
  assert.equal(geom.baseRows, 2);
  assert.equal(geom.effectiveRows, 2);

  const rightMascotLeftAligned = resolveComposerShellLayout(
    normalizeComposerLayoutPrefs({ mascotPosition: "right", alignment: "left", density: "tall" }),
    { voiceActive: true },
  );
  assert.equal(rightMascotLeftAligned.showMascot, true);
  assert.equal(rightMascotLeftAligned.mascotSide, "right");
  assert.equal(rightMascotLeftAligned.justify, "start");
  assert.equal(rightMascotLeftAligned.maxWidth, 900);
  assert.equal(rightMascotLeftAligned.baseRows, 4);
  assert.equal(rightMascotLeftAligned.effectiveRows, 3);

  const appearance = SETTINGS_CATEGORIES.find((g) => g.id === "appearance");
  assert.ok(appearance?.items?.some((it) => it.id === "appearance.composer"), "Settings -> Apariencia must expose appearance.composer");
});

test("TMH-71 verifier regressions: PowerShell trash syntax, POSIX backslash paths, C:\\ root, Windows + menu, and updater Path/homes", async () => {
  const plat = await import("../../../mods/thiscloud-gentle-panel/core/platform-exec.js");

  // 1. PowerShell trash must NOT emit `; else {` syntax error
  const psTrash = plat.buildMoveToTrashCommand("C:\\Users\\juan\\foo.txt", { isWindows: true });
  assert.equal(psTrash.command, "powershell.exe");
  const psCode = psTrash.args.join(" ");
  assert.doesNotMatch(psCode, /;\s*else\b/, "PowerShell if/else must not have semicolon before else");
  assert.match(psCode, /\}\s+else\s+\{/);

  // 2. POSIX paths containing literal backslash must NOT be misclassified as Windows paths
  assert.equal(plat.isWindowsPath("/home/user/foo\\bar"), false);
  assert.equal(plat.isWindowsPath("C:\\Users\\juan"), true);
  assert.equal(plat.isWindowsPath("\\\\server\\share\\dir"), true);

  // 3. Drive root `C:\` in panel-state.js must not collapse to `C:` and drop
  const rootPaths = resolveHerdrPanelStatePaths(
    "C:\\",
    JSON.stringify({ exclusive: true, roots: ["C:\\"] }),
    null,
    "C:\\Users\\juan\\.config\\herdr-app",
  );
  assert.ok(rootPaths.some((p) => p.startsWith("C:/")), `expected C:/ root preserved, got: ${JSON.stringify(rootPaths)}`);

  // 4. Windows `+` menu probe must use `node`, never `sh`, and never emit Unix `env`
  const winProbe = buildWrapperProbeCommand(["gs-personal"], { isWindows: true });
  assert.equal(winProbe.command, "node");
  const winHomes = buildAgentHomesCatalog({
    homeDir: "C:\\Users\\juan",
    existingDirs: ["C:/Users/juan/.gentle-shell/agent"],
    gentleShellInstalled: true,
    piInstalled: false,
    shellBin: "powershell.exe",
  });
  assert.ok(winHomes.length >= 1);
  assert.notEqual(winHomes[0].run[0], "env", "Windows agent launch must not use Unix env");

  // 5. buildPlannedSteps accepts Windows extraHomes and friendly labels
  const winSteps = buildPlannedSteps({
    scope: "extensions",
    extraHomes: ["C:\\Users\\juan\\.gentle-shell-work\\agent"],
    vanillaPiHome: "C:\\Users\\juan\\.pi\\agent",
  });
  assert.ok(winSteps.some((s) => s.id === "home-extra-0" && s.homeLabel === "work"));
  assert.ok(winSteps.some((s) => s.id === "home-pi-extensions"));

  // 6. buildUpdaterEnv preserves Windows `Path` key instead of clobbering it with `PATH`
  const fakeFs = {
    existsSync: (d) => d.includes("pnpm") || d.includes(".local"),
    statSync: () => ({ isDirectory: () => true }),
  };
  const winEnv = buildUpdaterEnv({ Path: "C:\\Windows\\System32" }, "C:\\Users\\juan", fakeFs);
  assert.ok(winEnv.Path.includes("C:\\Windows\\System32"), "existing Windows Path entries must be preserved");
  assert.equal(winEnv.PATH, undefined, "must update existing Path key instead of creating duplicate PATH");
});

test("TMH-71 QA bugs: hides duplicate Gentle Shell tabbar button when activity-rail exists and resolves gentle-ai cross-platform", async () => {
  // 1. Duplicate top-right "Gentle Shell" button must be hidden when layout already has `activity-rail`
  const layoutWithRail = {
    id: "root",
    children: [{ id: "panel" }, { id: "activity-rail" }],
  };
  const layoutWithoutRail = {
    id: "root",
    children: [{ id: "panel" }],
  };
  assert.equal(shouldHideTabbarPanelButton(layoutWithRail, "gentle-shell"), true);
  assert.equal(shouldHideTabbarPanelButton(layoutWithoutRail, "gentle-shell"), false);
  assert.equal(shouldHideTabbarPanelButton(layoutWithRail, "other-panel"), false);

  // 2. Cross-platform gentle-ai binary candidate resolution (Windows .exe + channel.json + user bins)
  const plat = await import("../../../mods/thiscloud-gentle-panel/core/platform-exec.js");
  const commit = "a".repeat(40);
  const winCands = plat.resolveGentleAiBinaryCandidates({
    homeDir: "C:\\Users\\juan",
    channelCommit: commit,
    isWindows: true,
  });
  assert.equal(winCands[0], `C:/Users/juan/.pi/gentle-ai/main/gentle-ai/${commit}/gentle-ai.exe`);
  assert.ok(winCands.some((c) => c.endsWith("/go/bin/gentle-ai.exe")));
  assert.ok(winCands.includes("gentle-ai"));

  const linuxCands = plat.resolveGentleAiBinaryCandidates({
    homeDir: "/home/juan",
    channelCommit: commit,
    isWindows: false,
  });
  assert.equal(linuxCands[0], `/home/juan/.pi/gentle-ai/main/gentle-ai/${commit}/gentle-ai`);
  assert.ok(linuxCands.includes("/home/juan/.local/bin/gentle-ai"));
  assert.ok(linuxCands.includes("gentle-ai"));

  // 3. Friendly error formatter replaces raw "`herdr.exe`: cannot run gentle-ai: program not found"
  const friendly = plat.formatMissingGentleAiError("`herdr.exe`: cannot run gentle-ai: program not found");
  assert.match(friendly, /gentle-ai no está instalado/i);
  assert.doesNotMatch(friendly, /herdr\.exe/i);
  assert.equal(plat.formatMissingGentleAiError("git error: not a repo"), "git error: not a repo");
});

test("TMH-74 S2 & S3: prioritizeGentleAiCandidates never pins an outdated commit over channel.json and githubApiCache compacts compare diffs", async () => {
  const plat = await import("../../../mods/thiscloud-gentle-panel/core/platform-exec.js");
  assert.equal(typeof plat.prioritizeGentleAiCandidates, "function");

  const oldSha = "f16046745c032d5a72f47ca55f1e217f1c93a31b";
  const newSha = "1820831fbe7e17c525f9843122280b25b9a5e137";
  const oldBin = `/home/user/.pi/gentle-ai/main/gentle-ai/${oldSha}/gentle-ai`;
  const newBin = `/home/user/.pi/gentle-ai/main/gentle-ai/${newSha}/gentle-ai`;
  const candidates = plat.resolveGentleAiBinaryCandidates({
    homeDir: "/home/user",
    channelCommit: newSha,
    isWindows: false,
  });

  // When channel.json moved to newSha, stale cached oldBin MUST NOT jump ahead of newBin
  const ordered = plat.prioritizeGentleAiCandidates(candidates, oldBin, newSha);
  assert.equal(ordered[0], newBin);
  assert.equal(ordered.includes(oldBin), false, "outdated commit binary must not remain prioritized");

  // When channel.json still matches cachedBin, cachedBin stays first
  const sameCommitOrdered = plat.prioritizeGentleAiCandidates(candidates, newBin, newSha);
  assert.equal(sameCommitOrdered[0], newBin);

  // When no channelCommit is present, cached PATH/custom binary is reused first
  const noChannelOrdered = plat.prioritizeGentleAiCandidates(["/usr/local/bin/gentle-ai", "gentle-ai"], "/opt/custom/gentle-ai", null);
  assert.equal(noChannelOrdered[0], "/opt/custom/gentle-ai");

  // S3: GitHub compare responses strip massive files[] diffs while keeping ahead_by & commits intact
  const gh = await import("../../../mods/thiscloud-gentle-panel/features/settings/github-client-model.js");
  const { parseGitHubCompareNotes } = await import(
    "../../../mods/thiscloud-gentle-panel/features/settings/stack-updates-model.js"
  );
  const bloatedCompare = JSON.stringify({
    ahead_by: 2,
    files: Array.from({ length: 40 }, (_, i) => ({
      filename: `src/file-${i}.js`,
      patch: "x".repeat(2500),
    })),
    commits: [
      { sha: "1111111aaaaaaa", commit: { message: "fix: first\ndetails", author: { date: "2026-12-23T10:00:00Z" } } },
      { sha: "2222222bbbbbbb", commit: { message: "feat: second", author: { date: "2026-12-23T11:00:00Z" } } },
    ],
  });
  assert.ok(bloatedCompare.length > 90_000, "fixture should simulate real ~100KB GitHub compare payload");
  const cacheKey = "application/vnd.github+json|repos/Gentleman-Programming/gentle-shell/compare/aaa...bbb";
  const nextCache = gh.upsertGithubCacheEntry({}, cacheKey, {
    etag: '"e1"',
    body: bloatedCompare,
    fetchedAt: Date.now(),
    source: "gh",
  });
  assert.ok(nextCache[cacheKey], "compacted compare entry must be cached");
  assert.ok(nextCache[cacheKey].body.length < 4096, `expected compact <4KB, got ${nextCache[cacheKey].body.length}`);
  const notes = parseGitHubCompareNotes(nextCache[cacheKey].body, "Gentleman-Programming/gentle-shell", "aaa1111", "bbb2222");
  assert.equal(notes?.aheadBy, 2);
  assert.equal(notes?.commits.length, 2);
  assert.equal(notes?.commits[0].subject, "feat: second");
});

test("TMH-71 attach popup z-order: hides above-composer attachment preview while any composer popup overlay is open, and AGENTS.md enforces multiplatform rule", async () => {
  const { shouldShowComposerAbovePopup } = await import(
    "../../../mods/thiscloud-gentle-panel/features/composer/composer-layout-model.js"
  );

  // Attachment preview is visible when no overlay popup is open
  assert.equal(
    shouldShowComposerAbovePopup({
      acOpen: false,
      hasAttachments: true,
      hasTranscriptionBanner: false,
      overlayPopupOpen: false,
    }),
    true,
  );

  // Attachment preview MUST yield (hide) whenever a composer popup overlay (e.g. Adjuntar archivo) is open
  assert.equal(
    shouldShowComposerAbovePopup({
      acOpen: false,
      hasAttachments: true,
      hasTranscriptionBanner: true,
      overlayPopupOpen: true,
    }),
    false,
  );

  const viewSrc = fs.readFileSync(
    path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/features/composer/composer-view.js"),
    "utf8",
  );
  assert.match(viewSrc, /shouldShowComposerAbovePopup/);

  const mainSrc = fs.readFileSync(path.join(REPO_ROOT, "mods/thiscloud-gentle-panel/main.js"), "utf8");
  assert.match(mainSrc, /COMPOSER_OVERLAY_POPUP_SHARED_KEY/);
  assert.match(mainSrc, /overlayPopupOpen/);

  const agentsPath = path.join(REPO_ROOT, "AGENTS.md");
  if (fs.existsSync(agentsPath)) {
    const agentsMd = fs.readFileSync(agentsPath, "utf8");
    assert.match(agentsMd, /multiplataforma/i);
    assert.match(agentsMd, /Windows/i);
    assert.match(agentsMd, /macOS/i);
  }
});
