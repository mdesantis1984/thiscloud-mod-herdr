import {
  buildMoveToTrashCommand,
  buildNodeCopyCommand,
  buildNodeFindFilesCommand,
  buildNodeListDirCommand,
  buildNodeMkdirCommand,
  buildNodeRenameCommand,
  buildNodeWhichBinsCommand,
  isWindowsPath,
} from "../../core/platform-exec.js";

const GIT_READ_FLAGS = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];

const KNOWN_EDITORS = [
  { bin: "code", label: "VS Code" },
  { bin: "cursor", label: "Cursor" },
  { bin: "zed", label: "Zed" },
  { bin: "windsurf", label: "Windsurf" },
  { bin: "codium", label: "VSCodium" },
  { bin: "antigravity", label: "Antigravity" },
  { bin: "subl", label: "Sublime Text" },
];

export function joinRootPath(root, relPath) {
  const cleanRoot = String(root ?? "").replace(/[\\/]+$/, "");
  const cleanRel = String(relPath ?? "").replace(/^[\\/]+/, "");
  return cleanRel ? `${cleanRoot}/${cleanRel}` : cleanRoot;
}

/**
 * Lists direct children of a directory cleanly across Linux, Windows, and macOS
 * (distinguishing folders vs files, skipping `.git`, zero `sh` dependency).
 */
export async function listDirectory(exec, absDir) {
  const cmd = buildNodeListDirCommand(absDir);
  const res = await exec(cmd.command, cmd.args, { timeout: 5000 });
  if (res.code !== 0) {
    throw new Error((res.stderr || "").trim() || "No se pudo listar la carpeta");
  }
  const fields = (res.stdout ?? "").split("\0");
  const out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const kind = fields[i];
    const name = fields[i + 1];
    if (name) out.push({ name, dir: kind === "d" });
  }
  return out;
}

/**
 * Checks which relative paths in a batch are ignored by `.gitignore` (read-only, fail-open).
 */
export async function findIgnoredPaths(exec, root, relPaths) {
  const ignored = new Set();
  if (!root || !Array.isArray(relPaths) || relPaths.length === 0) return ignored;
  const res = await exec(
    "git",
    [...GIT_READ_FLAGS, "check-ignore", "-z", "--", ...relPaths],
    { cwd: root, timeout: 4000 },
  ).catch(() => null);
  if (res && res.stdout) {
    for (const entry of res.stdout.split("\0")) {
      const clean = entry.trim().replace(/\\/g, "/").replace(/^\/+/, "");
      if (clean) ignored.add(clean);
    }
  }
  return ignored;
}

/**
 * Builds a bounded recursive index of workspace files for instant live search (`Buscar archivos`).
 */
export async function indexWorkspaceFiles(exec, root, includeIgnored = false) {
  if (!root) return [];
  const gitArgs = includeIgnored
    ? [...GIT_READ_FLAGS, "ls-files", "-z", "--cached", "--others"]
    : [...GIT_READ_FLAGS, "ls-files", "-z", "--cached", "--others", "--exclude-standard"];
  const gitRes = await exec("git", gitArgs, { cwd: root, timeout: 6000 }).catch(() => null);
  if (gitRes?.code === 0 && typeof gitRes.stdout === "string") {
    return gitRes.stdout.split("\0").filter(Boolean).slice(0, 4000);
  }
  const findCmd = buildNodeFindFilesCommand(root, 6);
  const findRes = await exec(findCmd.command, findCmd.args, { cwd: root, timeout: 5000 }).catch(() => null);
  if (findRes?.code === 0 && typeof findRes.stdout === "string") {
    return findRes.stdout
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^\.\//, ""))
      .filter(Boolean)
      .slice(0, 4000);
  }
  return [];
}

/**
 * Detects installed desktop code editors available in PATH across Linux, Windows, and macOS.
 */
export async function detectInstalledEditors(exec) {
  const names = KNOWN_EDITORS.map((e) => e.bin);
  const cmd = buildNodeWhichBinsCommand(names);
  const res = await exec(cmd.command, cmd.args, { timeout: 2500 }).catch(() => null);
  if (res?.code !== 0 || !res.stdout) return [];
  const found = new Set(res.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  return KNOWN_EDITORS.filter((e) => found.has(e.bin));
}

export async function createFileOrFolder(exec, writeTextFile, root, relPath, isDir) {
  const absTarget = joinRootPath(root, relPath);
  if (isDir) {
    const mkCmd = buildNodeMkdirCommand(absTarget);
    const res = await exec(mkCmd.command, mkCmd.args, { timeout: 4000 });
    if (res.code !== 0) throw new Error((res.stderr || "").trim() || "No se pudo crear la carpeta");
    return absTarget;
  }
  const slashIdx = Math.max(absTarget.lastIndexOf("/"), absTarget.lastIndexOf("\\"));
  const parent = slashIdx > 0 ? absTarget.slice(0, slashIdx) : "";
  if (parent) {
    const mkCmd = buildNodeMkdirCommand(parent);
    const mk = await exec(mkCmd.command, mkCmd.args, { timeout: 4000 });
    if (mk.code !== 0) throw new Error((mk.stderr || "").trim() || "No se pudo crear la carpeta padre");
  }
  await writeTextFile(absTarget, "", null);
  return absTarget;
}

export async function renameEntry(exec, root, fromRel, toRel) {
  const absFrom = joinRootPath(root, fromRel);
  const absTo = joinRootPath(root, toRel);
  const cmd = buildNodeRenameCommand(absFrom, absTo);
  const res = await exec(cmd.command, cmd.args, { timeout: 4000 });
  if (res.code !== 0) throw new Error((res.stderr || "").trim() || "No se pudo renombrar");
  return absTo;
}

export async function copyEntry(exec, root, fromRel, toRel) {
  const absFrom = joinRootPath(root, fromRel);
  const absTo = joinRootPath(root, toRel);
  const cmd = buildNodeCopyCommand(absFrom, absTo);
  const res = await exec(cmd.command, cmd.args, { timeout: 8000 });
  if (res.code !== 0) throw new Error((res.stderr || "").trim() || "No se pudo copiar");
  return absTo;
}

/**
 * Moves a file or folder safely to the OS trash/Recycle Bin across Linux, Windows, and macOS.
 * Never performs permanent deletion so accidental deletes remain recoverable.
 */
export async function moveEntryToTrash(exec, root, relPath, platformOpts = {}) {
  const absTarget = joinRootPath(root, relPath);
  const isWindows = platformOpts.isWindows ?? isWindowsPath(absTarget);
  const isMac = platformOpts.isMac ?? false;
  const cmd = buildMoveToTrashCommand(absTarget, { isWindows, isMac });
  const res = await exec(cmd.command, cmd.args, { timeout: 6000 });
  if (res.code !== 0) {
    throw new Error((res.stderr || "").trim() || "No se pudo mover a la papelera");
  }
  return absTarget;
}
