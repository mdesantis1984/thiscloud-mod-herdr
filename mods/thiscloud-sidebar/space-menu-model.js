/**
 * Pure model for Space right-click context menu:
 * - Builds launch options from discovered multi-home Gentle Shell/Pi profiles + Herdr knownAgents().
 * - Adapts menu items depending on whether the space has an active agent or is inactive.
 * - Preserves native Space actions (rename, git worktrees, color, close).
 */

import { resolveAgentCapabilities } from "./agent-menu-model.js";

export const NEW_MENU_HOMES_SHARED_KEY = "thiscloud.new-menu.homes.v1";

function normalizePath(p) {
  if (typeof p !== "string") return "";
  return p.trim().replace(/\/+$/, "");
}

function expandHome(raw, homeDir) {
  const clean = normalizePath(raw);
  const cleanHome = normalizePath(homeDir);
  if (!clean) return "";
  if (clean === "~") return cleanHome;
  if (clean.startsWith("~/") && cleanHome) return `${cleanHome}/${clean.slice(2)}`;
  return clean;
}

function inferHomeProfileLabel(agentDir, homeDir) {
  const norm = normalizePath(agentDir);
  const cleanHome = normalizePath(homeDir);
  if (cleanHome && norm === `${cleanHome}/.gentle-shell/agent`) return "Gentle Shell (personal)";
  if (cleanHome && norm === `${cleanHome}/.pi/agent`) return "Pi";
  const gsMatch = norm.match(/\/\.gentle-shell-([^/]+)\/agent$/);
  if (gsMatch?.[1]) return `Gentle Shell (${gsMatch[1]})`;
  const piMatch = norm.match(/\/\.pi-([^/]+)\/agent$/);
  if (piMatch?.[1]) return `Pi (${piMatch[1]})`;
  const parts = norm.split("/").filter(Boolean);
  const tail = parts[parts.length - 1] === "agent" ? parts[parts.length - 2] : parts[parts.length - 1];
  return tail ? `Gentle Shell (${tail.replace(/^\./, "")})` : "Gentle Shell";
}

/**
 * Lightweight fallback home discovery when `thiscloud-tabs` has not yet populated
 * `shared("thiscloud.new-menu.homes.v1")` during the current session.
 */
export function discoverQuickHomesFromConfig({ homeDir = "", launcherConfigRaw = null, rootsOverrideRaw = null } = {}) {
  const cleanHome = normalizePath(homeDir);
  const seen = new Set();
  const entries = [];

  const addHome = (rawPath, explicitName = null, runtime = null, explicitRun = null) => {
    const resolved = expandHome(rawPath, cleanHome);
    if (!resolved || seen.has(resolved)) return;
    seen.add(resolved);
    const isPi = runtime === "pi" || /\/\.pi(?:-[^/]+)?\/agent$/.test(resolved);
    const isDefaultGs = cleanHome && resolved === `${cleanHome}/.gentle-shell/agent`;
    const run =
      Array.isArray(explicitRun) && explicitRun.length > 0
        ? [...explicitRun]
        : isPi
          ? ["env", `PI_CODING_AGENT_DIR=${resolved}`, "pi"]
          : ["env", "-u", "PI_CODING_AGENT_DIR", "gentle-shell", isDefaultGs ? "--isolated" : `--home=${resolved}`];
    entries.push({
      key: `${isPi ? "pi" : "gentle-shell"}:${resolved}`,
      runtime: isPi ? "pi" : "gentle-shell",
      path: resolved,
      name: explicitName || inferHomeProfileLabel(resolved, cleanHome),
      run,
      isDefault: Boolean(isDefaultGs),
    });
  };

  if (typeof launcherConfigRaw === "string" && launcherConfigRaw.trim()) {
    try {
      const parsed = JSON.parse(launcherConfigRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (parsed.provisioned && typeof parsed.provisioned === "object" && !Array.isArray(parsed.provisioned)) {
          const ordered = Object.keys(parsed.provisioned).sort((a, b) => {
            const aDef = cleanHome && normalizePath(a) === `${cleanHome}/.gentle-shell/agent` ? 0 : 1;
            const bDef = cleanHome && normalizePath(b) === `${cleanHome}/.gentle-shell/agent` ? 0 : 1;
            if (aDef !== bDef) return aDef - bDef;
            return a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0;
          });
          for (const dir of ordered) addHome(dir);
        }
      }
    } catch {}
  }

  if (typeof rootsOverrideRaw === "string" && rootsOverrideRaw.trim()) {
    try {
      const parsed = JSON.parse(rootsOverrideRaw);
      const customHomes = Array.isArray(parsed?.homes) ? parsed.homes : [];
      for (const h of customHomes) {
        if (h && typeof h.path === "string") {
          addHome(h.path, h.name || null, h.runtime || null, h.argv || null);
        }
      }
    } catch {}
  }

  return entries;
}

export function buildSpaceLaunchOptions({ homes = [], knownAgentsList = [] } = {}) {
  const options = [];
  const seenKeys = new Set();
  let hasVanillaPiHome = false;

  for (const h of Array.isArray(homes) ? homes : []) {
    if (!h || !Array.isArray(h.run) || h.run.length === 0) continue;
    const key = h.key || `home:${h.name}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    if (h.runtime === "pi") hasVanillaPiHome = true;
    options.push({
      key,
      name: h.name || "Gentle Shell",
      runtime: h.runtime || "gentle-shell",
      run: [...h.run],
      icon: h.icon ?? null,
      tint: Boolean(h.tint),
    });
  }

  for (const a of Array.isArray(knownAgentsList) ? knownAgentsList : []) {
    if (!a || !a.installed || !Array.isArray(a.run) || a.run.length === 0) continue;
    const key = String(a.key ?? "").toLowerCase();
    if (key === "pi" && hasVanillaPiHome) continue;
    if (seenKeys.has(`agent:${key}`)) continue;
    seenKeys.add(`agent:${key}`);
    options.push({
      key: `agent:${key}`,
      name: a.name || a.key,
      runtime: key,
      run: [...a.run],
      icon: a.icon ?? null,
      tint: Boolean(a.tint),
    });
  }

  return options;
}

export function resolveDefaultSpaceLaunch(launchOptions = []) {
  if (Array.isArray(launchOptions) && launchOptions.length > 0) {
    return launchOptions[0];
  }
  return {
    key: "gentle-shell:default",
    name: "Gentle Shell",
    runtime: "gentle-shell",
    run: ["gentle-shell"],
    icon: null,
    tint: false,
  };
}

export function buildSpaceMenuItems({ space = {}, activeAgent = null, git = null, launchOptions = [] } = {}) {
  const items = [];
  const defaultLaunch = resolveDefaultSpaceLaunch(launchOptions);

  if (activeAgent) {
    const caps = resolveAgentCapabilities(activeAgent);
    items.push({
      id: "new-session-here",
      label: "Nueva sesión aquí",
      hint: caps.newSessionCommand,
      icon: "local:refresh-cw",
      tooltip: `Envía ${caps.newSessionCommand} al agente activo de este space y limpia la pantalla`,
    });
    items.push({
      id: "duplicate-agent",
      label: "Duplicar en nueva pestaña",
      hint: null,
      icon: "local:copy-content",
      tooltip: "Abre otra instancia paralela del agente actual en este mismo directorio",
    });
  } else {
    items.push({
      id: "new-session",
      label: "Nueva sesión",
      hint: defaultLaunch.name,
      icon: "local:refresh-cw",
      tooltip: `Inicia una nueva sesión (${defaultLaunch.name}) en ${space.name || "este space"}`,
    });
  }

  items.push({
    id: "pick-agent",
    label: "Elegir agente",
    hint: null,
    icon: "chrome:plus",
    expandable: true,
    tooltip: "Elegí con qué perfil de Gentle Shell o agente arrancar en este space",
  });

  items.push({
    id: "new-terminal",
    label: "Nueva terminal",
    hint: null,
    icon: "chrome:terminal",
    tooltip: "Abre una terminal nueva en este directorio",
  });

  items.push({
    id: "rename",
    label: "Renombrar",
    hint: null,
    icon: "chrome:square-pen",
    separated: true,
  });

  if (git) {
    items.push({
      id: "worktree-new",
      label: "Nuevo worktree",
      hint: null,
      icon: "chrome:git-branch",
    });
    items.push({
      id: "worktree-open",
      label: "Abrir worktree",
      hint: null,
      icon: "chrome:git-branch",
    });
    if (git === "linked") {
      items.push({
        id: "worktree-remove",
        label: "Eliminar worktree",
        hint: null,
        icon: "chrome:git-branch",
      });
    }
  }

  items.push({
    id: "color",
    label: "Color",
    hint: null,
    icon: "chrome:circle-check",
    expandable: true,
  });

  items.push({
    id: "close",
    label: "Cerrar space",
    hint: null,
    icon: "chrome:x",
    danger: true,
    separated: true,
  });

  return items;
}
