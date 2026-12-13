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
  const cleanRoot = String(root ?? "").replace(/\/+$/, "");
  const cleanRel = String(relPath ?? "").replace(/^\/+/, "");
  return cleanRel ? `${cleanRoot}/${cleanRel}` : cleanRoot;
}

/**
 * Lists direct children of a directory cleanly (distinguishing folders vs files, skipping `.git`).
 */
export async function listDirectory(exec, absDir) {
  const script =
    'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  const res = await exec("sh", ["-c", script, "files", absDir], { timeout: 5000 });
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
      const clean = entry.trim().replace(/^\/+/, "");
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
  const findRes = await exec(
    "find",
    [".", "-maxdepth", "6", "-not", "-path", "*/.git/*", "-not", "-path", "*/node_modules/*", "-type", "f"],
    { cwd: root, timeout: 5000 },
  ).catch(() => null);
  if (findRes?.code === 0 && typeof findRes.stdout === "string") {
    return findRes.stdout
      .split("\n")
      .map((l) => l.trim().replace(/^\.\//, ""))
      .filter(Boolean)
      .slice(0, 4000);
  }
  return [];
}

/**
 * Detects installed desktop code editors available in PATH on Linux.
 */
export async function detectInstalledEditors(exec) {
  const names = KNOWN_EDITORS.map((e) => e.bin);
  const res = await exec("sh", ["-c", 'for b in "$@"; do command -v "$b" >/dev/null 2>&1 && printf "%s\\n" "$b"; done', "ed", ...names], {
    timeout: 2500,
  }).catch(() => null);
  if (res?.code !== 0 || !res.stdout) return [];
  const found = new Set(res.stdout.split("\n").map((s) => s.trim()).filter(Boolean));
  return KNOWN_EDITORS.filter((e) => found.has(e.bin));
}

export async function createFileOrFolder(exec, writeTextFile, root, relPath, isDir) {
  const absTarget = joinRootPath(root, relPath);
  if (isDir) {
    const res = await exec("mkdir", ["-p", "--", absTarget], { timeout: 4000 });
    if (res.code !== 0) throw new Error((res.stderr || "").trim() || "No se pudo crear la carpeta");
    return absTarget;
  }
  const parent = absTarget.slice(0, absTarget.lastIndexOf("/"));
  if (parent) {
    const mk = await exec("mkdir", ["-p", "--", parent], { timeout: 4000 });
    if (mk.code !== 0) throw new Error((mk.stderr || "").trim() || "No se pudo crear la carpeta padre");
  }
  await writeTextFile(absTarget, "", null);
  return absTarget;
}

export async function renameEntry(exec, root, fromRel, toRel) {
  const absFrom = joinRootPath(root, fromRel);
  const absTo = joinRootPath(root, toRel);
  const parent = absTo.slice(0, absTo.lastIndexOf("/"));
  if (parent) {
    await exec("mkdir", ["-p", "--", parent], { timeout: 4000 });
  }
  const res = await exec("mv", ["-n", "--", absFrom, absTo], { timeout: 4000 });
  if (res.code !== 0) throw new Error((res.stderr || "").trim() || "No se pudo renombrar");
  return absTo;
}

export async function copyEntry(exec, root, fromRel, toRel) {
  const absFrom = joinRootPath(root, fromRel);
  const absTo = joinRootPath(root, toRel);
  const parent = absTo.slice(0, absTo.lastIndexOf("/"));
  if (parent) {
    await exec("mkdir", ["-p", "--", parent], { timeout: 4000 });
  }
  const res = await exec("cp", ["-a", "--", absFrom, absTo], { timeout: 8000 });
  if (res.code !== 0) throw new Error((res.stderr || "").trim() || "No se pudo copiar");
  return absTo;
}

/**
 * Moves a file or folder safely to the system trash (`gio trash` on Linux).
 * Refuses permanent `rm -rf` fallback so accidental deletes remain recoverable.
 */
export async function moveEntryToTrash(exec, root, relPath) {
  const absTarget = joinRootPath(root, relPath);
  const res = await exec("gio", ["trash", "--", absTarget], { timeout: 5000 });
  if (res.code !== 0) {
    throw new Error((res.stderr || "").trim() || "No se pudo mover a la papelera (requiere gio trash)");
  }
  return absTarget;
}
