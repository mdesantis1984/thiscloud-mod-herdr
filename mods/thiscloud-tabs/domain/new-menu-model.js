/**
 * Pure multi-home discovery, launch argv builder, and `gentle-shell-roots.json`
 * persistence helpers for the `thiscloud-tabs` `+` New Tab menu.
 *
 * 100% generic: discovers Gentle Shell & Pi homes from `~/.gentle-shell/config.json`,
 * sibling `~/.gentle-shell*` / `~/.pi*` directories, and `<appHome>/gentle-shell-roots.json`
 * without hardcoding any user paths or personal profile names.
 */

export const GENTLE_SHELL_ICON = "mods/thiscloud-gentle-panel/icons/brands/gentle-shell.png";
export const PI_ICON = "mods/thiscloud-gentle-panel/icons/brands/pi.png";
export const NEW_MENU_HOMES_SHARED_KEY = "thiscloud.new-menu.homes.v1";

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const TRAVERSAL_RE = /(?:^|\/)\.\.(?:\/|$)/;
const SAFE_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,48}$/;

function trimTrailingSlash(p) {
  if (typeof p !== "string") return "";
  const trimmed = p.trim().replace(/\\/g, "/");
  if (trimmed === "/" || /^[a-zA-Z]:\/$/.test(trimmed)) return trimmed;
  return trimmed.replace(/\/+$/, "");
}

export function expandHomePath(raw, homeDir) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/\\/g, "/");
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed) || TRAVERSAL_RE.test(trimmed)) return null;
  const cleanHome = trimTrailingSlash(homeDir);
  if (trimmed === "~") return cleanHome || null;
  if (trimmed.startsWith("~/")) {
    if (!cleanHome) return null;
    return trimTrailingSlash(`${cleanHome}/${trimmed.slice(2)}`);
  }
  if (trimmed.startsWith("/") || /^[a-zA-Z]:\//.test(trimmed)) {
    return trimTrailingSlash(trimmed);
  }
  return null;
}

export function compactHomePath(absPath, homeDir) {
  const cleanPath = trimTrailingSlash(absPath);
  if (!cleanPath) return "";
  const cleanHome = trimTrailingSlash(homeDir);
  let display = cleanPath;
  if (cleanHome && display.startsWith(`${cleanHome}/`)) {
    display = `~/${display.slice(cleanHome.length + 1)}`;
  }
  if (display.endsWith("/agent") && display.length > 6) {
    display = display.slice(0, -6);
  }
  return display;
}

function humanizeSlug(slug) {
  if (typeof slug !== "string" || !slug.trim()) return "Custom";
  return slug
    .trim()
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function inferRuntimeAndSlug(absPath, cleanHome, explicitRuntime = null) {
  const normRuntime = explicitRuntime === "pi" || explicitRuntime === "gentle-shell" ? explicitRuntime : null;
  const suffixFromHome = cleanHome && absPath.startsWith(`${cleanHome}/`)
    ? absPath.slice(cleanHome.length + 1)
    : null;

  if (suffixFromHome) {
    if (suffixFromHome === ".gentle-shell/agent" || suffixFromHome === ".gentle-shell") {
      return {
        runtime: normRuntime || "gentle-shell",
        slug: "default",
        isDefault: true,
        gentleAiDir: `${cleanHome}/.gentle-shell/gentle-ai`,
      };
    }
    const gsProfile = suffixFromHome.match(/^\.gentle-shell\/profiles\/([^/]+?)(?:\/agent)?$/);
    if (gsProfile) {
      return {
        runtime: normRuntime || "gentle-shell",
        slug: gsProfile[1].toLowerCase(),
        isDefault: false,
        gentleAiDir: `${cleanHome}/.gentle-shell/gentle-ai`,
      };
    }
    const gsSibling = suffixFromHome.match(/^\.gentle-shell[-_]([^/]+?)(?:\/agent)?$/);
    if (gsSibling) {
      const parentSegment = suffixFromHome.split("/")[0];
      return {
        runtime: normRuntime || "gentle-shell",
        slug: gsSibling[1].toLowerCase(),
        isDefault: false,
        gentleAiDir: `${cleanHome}/${parentSegment}/gentle-ai`,
      };
    }
    if (suffixFromHome === ".pi/agent" || suffixFromHome === ".pi") {
      return {
        runtime: normRuntime || "pi",
        slug: "default",
        isDefault: true,
        gentleAiDir: null,
      };
    }
    const piSibling = suffixFromHome.match(/^\.pi[-_]([^/]+?)(?:\/agent)?$/);
    if (piSibling) {
      return {
        runtime: normRuntime || "pi",
        slug: piSibling[1].toLowerCase(),
        isDefault: false,
        gentleAiDir: null,
      };
    }
  }

  const trimmed = absPath.endsWith("/agent") ? absPath.slice(0, -6) : absPath;
  const baseName = trimmed.split("/").filter(Boolean).pop() || "custom";
  const slug = baseName.replace(/^\.(?:gentle-shell|pi)[-_]?/i, "").toLowerCase() || "custom";
  const inferredRuntime = normRuntime || (/^\.?pi(?:[-_]|$)/i.test(baseName) ? "pi" : "gentle-shell");
  return {
    runtime: inferredRuntime,
    slug,
    isDefault: false,
    gentleAiDir: inferredRuntime === "gentle-shell" && absPath.endsWith("/agent") ? `${trimmed}/gentle-ai` : null,
  };
}

function sanitizeCommand(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 256 || CONTROL_CHAR_RE.test(trimmed)) return null;
  return trimmed;
}

function sanitizeArgv(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out = [];
  for (const part of raw) {
    if (typeof part !== "string" || !part.length || CONTROL_CHAR_RE.test(part)) return null;
    out.push(part);
  }
  return out;
}

/**
 * Collects all candidate Gentle Shell / Pi agent home paths across:
 * 1. Default `~/.gentle-shell/agent`
 * 2. Explicit custom `homes[]` and `roots[]` in `<appHome>/gentle-shell-roots.json`
 * 3. Provisioned homes in `~/.gentle-shell/config.json`
 * 4. Sibling `~/.gentle-shell*` and `~/.pi*` directories discovered in `$HOME`
 */
export function collectCandidateHomePaths({
  homeDir,
  launcherConfigRaw = null,
  rootsOverrideRaw = null,
  homeDirEntries = [],
} = {}) {
  const cleanHome = trimTrailingSlash(homeDir);
  const byPath = new Map();

  const upsert = (rawPath, meta = {}) => {
    const absPath = expandHomePath(rawPath, cleanHome);
    if (!absPath) return;
    const inferred = inferRuntimeAndSlug(absPath, cleanHome, meta.runtime ?? null);
    const prev = byPath.get(absPath);
    if (!prev) {
      byPath.set(absPath, {
        path: absPath,
        runtime: inferred.runtime,
        slug: inferred.slug,
        isDefault: inferred.isDefault,
        gentleAiDir: inferred.gentleAiDir,
        label: typeof meta.label === "string" && meta.label.trim() ? meta.label.trim() : null,
        command: sanitizeCommand(meta.command),
        argv: sanitizeArgv(meta.argv),
        isCustom: Boolean(meta.isCustom),
        source: meta.source || "discovered",
      });
      return;
    }
    if (meta.runtime === "pi" || meta.runtime === "gentle-shell") prev.runtime = meta.runtime;
    if (typeof meta.label === "string" && meta.label.trim()) prev.label = meta.label.trim();
    const cmd = sanitizeCommand(meta.command);
    if (cmd) prev.command = cmd;
    const argv = sanitizeArgv(meta.argv);
    if (argv) prev.argv = argv;
    if (meta.isCustom) prev.isCustom = true;
  };

  // 1. Default Gentle Shell isolated home always first
  if (cleanHome) {
    upsert(`${cleanHome}/.gentle-shell/agent`, { runtime: "gentle-shell", source: "default" });
  }

  // 2. Provisioned homes from ~/.gentle-shell/config.json (most-recent-first)
  if (typeof launcherConfigRaw === "string" && launcherConfigRaw.trim()) {
    try {
      const parsed = JSON.parse(launcherConfigRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (typeof parsed.home === "string") {
          upsert(parsed.home, { runtime: "gentle-shell", source: "config" });
        }
        if (parsed.provisioned && typeof parsed.provisioned === "object" && !Array.isArray(parsed.provisioned)) {
          const entries = Object.entries(parsed.provisioned).map(([dir, meta]) => ({
            dir,
            at: typeof meta?.at === "string" ? Date.parse(meta.at) || 0 : 0,
          }));
          entries.sort((a, b) => (b.at - a.at) || (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0));
          for (const entry of entries) {
            upsert(entry.dir, { runtime: "gentle-shell", source: "config" });
          }
        }
      }
    } catch {
      // Ignore malformed launcher config cleanly.
    }
  }

  // 3. Sibling dot-directories in $HOME (`.gentle-shell-*`, `.pi-*`)
  if (cleanHome && Array.isArray(homeDirEntries)) {
    const sortedEntries = [...homeDirEntries]
      .filter((name) => typeof name === "string" && name.trim())
      .sort((a, b) => a.localeCompare(b));
    for (const name of sortedEntries) {
      if (name === ".gentle-shell") {
        upsert(`${cleanHome}/.gentle-shell/agent`, { runtime: "gentle-shell", source: "home-scan" });
      } else if (/^\.gentle-shell[-_][A-Za-z0-9._-]+$/.test(name)) {
        upsert(`${cleanHome}/${name}/agent`, { runtime: "gentle-shell", source: "home-scan" });
      } else if (name === ".pi") {
        upsert(`${cleanHome}/.pi/agent`, { runtime: "pi", source: "home-scan" });
      } else if (/^\.pi[-_][A-Za-z0-9._-]+$/.test(name)) {
        upsert(`${cleanHome}/${name}/agent`, { runtime: "pi", source: "home-scan" });
      }
    }
  }

  // 4. Explicit user overrides in <appHome>/gentle-shell-roots.json (`homes[]` and `roots[]`)
  if (typeof rootsOverrideRaw === "string" && rootsOverrideRaw.trim()) {
    try {
      const parsed = JSON.parse(rootsOverrideRaw);
      const rootList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.roots) ? parsed.roots : [];
      for (const item of rootList) {
        upsert(item, { source: "roots-override" });
      }
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && Array.isArray(parsed.homes)) {
        for (const h of parsed.homes) {
          if (!h || typeof h !== "object" || typeof h.path !== "string") continue;
          upsert(h.path, {
            runtime: h.runtime,
            label: h.label,
            command: h.command,
            argv: h.argv,
            isCustom: true,
            source: "custom-home",
          });
        }
      }
    } catch {
      // Ignore malformed roots override JSON cleanly.
    }
  }

  return [...byPath.values()];
}

/**
 * Derives candidate shell wrapper names (e.g. `gs-personal`, `gs-work`, `pi-lab`)
 * from a home's runtime and slug so we can probe ONLY those exact names safely.
 */
export function buildWrapperCandidates(entry) {
  if (!entry || typeof entry !== "object") return [];
  const slug = typeof entry.slug === "string" ? entry.slug.trim().toLowerCase() : "";
  if (entry.runtime === "gentle-shell") {
    if (slug === "default" || entry.isDefault) return ["gs-personal", "gs-default"];
    if (SAFE_SLUG_RE.test(slug)) return [`gs-${slug}`];
    return [];
  }
  if (entry.runtime === "pi") {
    if (slug && slug !== "default" && !entry.isDefault && SAFE_SLUG_RE.test(slug)) {
      return [`pi-${slug}`];
    }
    return [];
  }
  return [];
}

/**
 * Builds a single cross-shell (bash/zsh/sh) probe command that checks whether
 * `gentle-shell` / `pi` are installed, resolves `$SHELL`, and checks only safe,
 * slug-validated wrapper names via positional arguments without failing when a
 * trailing candidate is absent.
 */
export function buildWrapperProbeCommand(candidates = [], { isWindows = false } = {}) {
  const safeCandidates = [];
  const seen = new Set();
  for (const raw of Array.isArray(candidates) ? candidates : []) {
    if (typeof raw !== "string") continue;
    const name = raw.trim();
    if (!name || !SAFE_SLUG_RE.test(name) || seen.has(name)) continue;
    seen.add(name);
    safeCandidates.push(name);
  }
  if (isWindows) {
    const code =
      "import('node:fs').then(async fs=>{const p=await import('node:path');const dirs=(process.env.PATH||process.env.Path||'').split(p.delimiter).filter(Boolean);const exts=(process.env.PATHEXT||'.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean);const has=(b)=>{for(const d of dirs){for(const ex of exts){try{if(fs.statSync(p.join(d,b+ex)).isFile())return true}catch{}}}return false};const out=[];if(has('gentle-shell'))out.push('BIN:gentle-shell');if(has('pi'))out.push('BIN:pi');out.push('SHELL:powershell.exe');for(const w of process.argv.slice(1)){if(has(w))out.push('WRAP:'+w+'=1')}process.stdout.write(out.join('\\n'));})";
    return {
      command: "node",
      args: ["-e", code, "--", ...safeCandidates],
    };
  }
  const inner =
    'command -v gentle-shell >/dev/null 2>&1 && echo "BIN:gentle-shell"; ' +
    'command -v pi >/dev/null 2>&1 && echo "BIN:pi"; ' +
    'printf "SHELL:%s\\n" "${SHELL:-bash}"; ' +
    'for w in "$@"; do type "$w" >/dev/null 2>&1 && printf "WRAP:%s=1\\n" "$w"; done; true';
  const outer =
    's="${SHELL:-bash}"; [ -x "$s" ] || s="$(command -v bash || command -v sh || echo sh)"; ' +
    `inner='${inner}'; ` +
    '"$s" -ic "$inner" _ "$@" 2>/dev/null || sh -c "$inner" _ "$@" 2>/dev/null; true';
  return {
    command: "sh",
    args: ["-c", outer, "_", ...safeCandidates],
  };
}

/**
 * Parses stdout emitted by `buildWrapperProbeCommand`, ignoring unrelated
 * startup lines from interactive shell rc files.
 */
export function parseWrapperProbeOutput(stdout) {
  let gentleShellInstalled = false;
  let piInstalled = false;
  let shellBin = "bash";
  const shellWrappers = new Map();

  for (const rawLine of String(stdout ?? "").split("\n")) {
    const line = rawLine.trim();
    if (line === "BIN:gentle-shell") {
      gentleShellInstalled = true;
    } else if (line === "BIN:pi") {
      piInstalled = true;
    } else if (line.startsWith("SHELL:")) {
      const detected = sanitizeCommand(line.slice(6));
      if (detected) shellBin = detected;
    } else if (line.startsWith("WRAP:")) {
      const kv = line.slice(5);
      const eq = kv.indexOf("=");
      if (eq > 0) {
        const name = kv.slice(0, eq).trim();
        const kind = kv.slice(eq + 1).trim();
        if (SAFE_SLUG_RE.test(name) && kind) shellWrappers.set(name, kind);
      }
    }
  }

  return { gentleShellInstalled, piInstalled, shellBin, shellWrappers };
}

/**
 * Builds the launchable multi-home catalog for the `+` menu from discovered paths,
 * verified filesystem existence, installed binaries, and optional shell wrappers.
 */
export function buildAgentHomesCatalog({
  homeDir,
  launcherConfigRaw = null,
  rootsOverrideRaw = null,
  homeDirEntries = [],
  existingDirs = new Set(),
  existingGentleAiDirs = new Set(),
  installedBinaries = { gentleShell: true, pi: true },
  shellWrappers = new Map(),
  shellBin = "bash",
} = {}) {
  const cleanHome = trimTrailingSlash(homeDir);
  const safeShell = sanitizeCommand(shellBin) || "bash";
  const candidates = collectCandidateHomePaths({
    homeDir: cleanHome,
    launcherConfigRaw,
    rootsOverrideRaw,
    homeDirEntries,
  });

  const existingSet = existingDirs instanceof Set ? existingDirs : new Set(existingDirs || []);
  const gentleAiSet = existingGentleAiDirs instanceof Set ? existingGentleAiDirs : new Set(existingGentleAiDirs || []);
  const wrappersMap = shellWrappers instanceof Map ? shellWrappers : new Map();

  const active = candidates.filter((c) => {
    const hasCustomLauncher = c.isCustom && Boolean(c.argv || c.command);
    if (!existingSet.has(c.path) && !hasCustomLauncher) return false;
    // Standard vanilla ~/.pi/agent is already represented by Herdr's built-in `Pi` agent entry.
    if (c.runtime === "pi" && c.isDefault && !c.isCustom) return false;
    const matchedWrapper = buildWrapperCandidates(c).find((name) => wrappersMap.has(name)) || null;
    if (c.runtime === "gentle-shell" && !installedBinaries?.gentleShell && !hasCustomLauncher && !matchedWrapper) {
      return false;
    }
    if (c.runtime === "pi" && !installedBinaries?.pi && !hasCustomLauncher && !matchedWrapper) {
      return false;
    }
    return true;
  });

  const gsCount = active.filter((c) => c.runtime === "gentle-shell").length;

  return active.map((c) => {
    const matchedWrapper = buildWrapperCandidates(c).find((name) => wrappersMap.has(name)) || null;

    let name;
    if (c.label) {
      name = c.runtime === "gentle-shell"
        ? (/^gentle\s+shell\b/i.test(c.label) ? c.label : `Gentle Shell · ${c.label}`)
        : (/^pi\b/i.test(c.label) ? c.label : `Pi · ${c.label}`);
    } else if (c.runtime === "gentle-shell") {
      if (gsCount === 1 && c.isDefault) {
        name = "Gentle Shell";
      } else if (c.isDefault) {
        name = matchedWrapper === "gs-personal" ? "Gentle Shell · Personal" : "Gentle Shell · Default";
      } else {
        name = `Gentle Shell · ${humanizeSlug(c.slug)}`;
      }
    } else {
      name = c.isDefault ? "Pi" : `Pi · ${humanizeSlug(c.slug)}`;
    }

    const isWinHome = /^[a-zA-Z]:[\\/]/.test(String(cleanHome ?? ""));
    let run;
    if (c.argv) {
      run = c.argv;
    } else if (c.command) {
      run = isWinHome ? ["powershell.exe", "-NoProfile", "-Command", c.command] : [safeShell, "-ic", c.command];
    } else if (matchedWrapper) {
      run = isWinHome ? [matchedWrapper] : [safeShell, "-ic", matchedWrapper];
    } else if (c.runtime === "gentle-shell") {
      const hasGentleAi = Boolean(c.gentleAiDir && gentleAiSet.has(c.gentleAiDir));
      const homeFlag = c.isDefault ? "--isolated" : `--home=${c.path}`;
      if (isWinHome) {
        run = ["gentle-shell", homeFlag];
      } else if (hasGentleAi) {
        run = ["env", "-u", "PI_CODING_AGENT_DIR", `GENTLE_PI_CONFIG_HOME=${c.gentleAiDir}`, "gentle-shell", homeFlag];
      } else {
        run = ["env", "-u", "PI_CODING_AGENT_DIR", "gentle-shell", homeFlag];
      }
    } else {
      run = isWinHome ? ["pi"] : ["env", `PI_CODING_AGENT_DIR=${c.path}`, "pi"];
    }

    return {
      key: `${c.runtime}:${c.path}`,
      runtime: c.runtime,
      path: c.path,
      hintPath: compactHomePath(c.path, cleanHome),
      name,
      icon: c.runtime === "gentle-shell" ? GENTLE_SHELL_ICON : PI_ICON,
      tint: false,
      run,
      installed: true,
      isCustom: c.isCustom,
      wrapper: matchedWrapper,
    };
  });
}

/**
 * Merges discovered Gentle Shell / multi-home Pi entries with Herdr's `knownAgents()`.
 */
export function mergeNewMenuAgents(discoveredHomes = [], knownAgentsList = []) {
  const homes = Array.isArray(discoveredHomes) ? discoveredHomes.filter((h) => h && h.installed !== false) : [];
  const known = Array.isArray(knownAgentsList) ? knownAgentsList : [];
  const hasCustomDefaultPi = homes.some((h) => h.runtime === "pi" && h.name === "Pi");

  const knownInstalled = known.filter((a) => {
    if (!a || !a.installed) return false;
    if (hasCustomDefaultPi && a.key === "pi") return false;
    return true;
  });
  const notInstalled = known.filter((a) => a && !a.installed).slice(0, 2);
  const installed = [...homes, ...knownInstalled];
  return {
    installed,
    notInstalled,
    choices: [...installed, ...notInstalled],
  };
}

function parseRootsDocument(existingRaw) {
  if (typeof existingRaw !== "string" || !existingRaw.trim()) {
    return { roots: [], homes: [] };
  }
  try {
    const parsed = JSON.parse(existingRaw);
    if (Array.isArray(parsed)) {
      return { roots: parsed.filter((r) => typeof r === "string"), homes: [] };
    }
    if (parsed && typeof parsed === "object") {
      return {
        ...parsed,
        roots: Array.isArray(parsed.roots) ? parsed.roots.filter((r) => typeof r === "string") : [],
        homes: Array.isArray(parsed.homes) ? parsed.homes.filter((h) => h && typeof h === "object") : [],
      };
    }
  } catch {
    // Fallback to clean structure on malformed JSON.
  }
  return { roots: [], homes: [] };
}

/**
 * Adds or updates a custom home inside `<appHome>/gentle-shell-roots.json`,
 * syncing both `roots[]` (for telemetry/panel-state discovery) and `homes[]`.
 */
export function upsertCustomHomeInRootsJson(existingRaw, input, homeDir) {
  const absPath = expandHomePath(input?.path, homeDir);
  if (!absPath) {
    return { ok: false, error: "Ingresá una ruta válida que empiece con ~/ o / (sin ..)." };
  }
  const rawLabel = typeof input?.label === "string" ? input.label.trim() : "";
  if (rawLabel && (rawLabel.length > 64 || CONTROL_CHAR_RE.test(rawLabel))) {
    return { ok: false, error: "El nombre contiene caracteres inválidos." };
  }
  const rawCommand = typeof input?.command === "string" ? input.command.trim() : "";
  const command = rawCommand ? sanitizeCommand(rawCommand) : null;
  if (rawCommand && !command) {
    return { ok: false, error: "El comando contiene caracteres inválidos." };
  }
  const runtime = input?.runtime === "pi" ? "pi" : "gentle-shell";

  const doc = parseRootsDocument(existingRaw);
  const roots = [...doc.roots];
  const normalizedRoots = new Set(roots.map((r) => expandHomePath(r, homeDir)).filter(Boolean));
  if (!normalizedRoots.has(absPath)) {
    roots.push(absPath);
  }

  const entry = {
    path: absPath,
    ...(rawLabel ? { label: rawLabel } : {}),
    ...(command ? { command } : {}),
    runtime,
  };

  const homes = doc.homes.filter((h) => expandHomePath(h?.path, homeDir) !== absPath);
  homes.push(entry);

  const next = { ...doc, roots, homes };
  return { ok: true, entry, json: `${JSON.stringify(next, null, 2)}\n` };
}

/**
 * Removes a custom home from `<appHome>/gentle-shell-roots.json` (`homes[]` and `roots[]`).
 */
export function removeCustomHomeFromRootsJson(existingRaw, targetPath, homeDir) {
  const absTarget = expandHomePath(targetPath, homeDir);
  if (!absTarget) return { ok: false, error: "Ruta inválida." };
  const doc = parseRootsDocument(existingRaw);
  const roots = doc.roots.filter((r) => expandHomePath(r, homeDir) !== absTarget);
  const homes = doc.homes.filter((h) => expandHomePath(h?.path, homeDir) !== absTarget);
  const next = { ...doc, roots, homes };
  return { ok: true, json: `${JSON.stringify(next, null, 2)}\n` };
}
