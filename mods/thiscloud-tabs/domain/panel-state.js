export const HERDR_PANEL_STATE_SCHEMA = "thiscloud.herdr-panel-state/v1";
export const CLEAN_SESSION_SCREEN_SHARED_KEY = "thiscloud.session.cleanScreen.v1";

function hasLayoutNodeId(node, targetId) {
  if (!node || typeof node !== "object") return false;
  if (node.id === targetId) return true;
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      if (hasLayoutNodeId(child, targetId)) return true;
    }
  }
  return false;
}

/**
 * Hides the legacy top-right "Gentle Shell" panel toggle button in `thiscloud-tabs`
 * when the layout already renders the permanent right `activity-rail` (whose top
 * button performs the exact same drawer toggle), eliminating the duplicate control.
 */
export function shouldHideTabbarPanelButton(layoutRoot, panelId) {
  if (panelId !== "gentle-shell") return false;
  return hasLayoutNodeId(layoutRoot, "activity-rail");
}

export function isTempSandboxPath(dirPath) {
  if (typeof dirPath !== "string") return false;
  const trimmed = dirPath.trim().replace(/\\/g, "/");
  return (
    /^\/(?:private\/)?(?:tmp|var\/tmp|var\/folders\/[^/]+\/[^/]+\/T)(?:\/|$)/.test(trimmed)
    || /^[a-zA-Z]:\/(?:Users\/[^/]+\/AppData\/Local\/Temp|Windows\/Temp)(?:\/|$)/i.test(trimmed)
  );
}

/**
 * Resolves the desktop state file paths read by Pi / Gentle Shell sessions.
 *
 * When `gentle-shell-roots.json` specifies `{ "exclusive": true, "roots": [...] }`,
 * only those roots are returned (never writing into the real user home).
 * Likewise, when `appHomeDir` lives under `/tmp` or `/var/tmp` (an isolated sandbox),
 * default real-home roots are skipped automatically unless `exclusive: false` is explicit.
 */
export function resolveHerdrPanelStatePaths(
  homeDir,
  rootsOverrideRaw = null,
  launcherConfigRaw = null,
  appHomeDir = null,
) {
  const cleanHome = typeof homeDir === "string" ? homeDir.trim().replace(/\\/g, "/").replace(/\/+$/, "") : "";
  const roots = [];
  const expandRoot = (candidate) => {
    if (typeof candidate !== "string") return null;
    let trimmed = candidate.trim().replace(/\\/g, "/");
    if (!trimmed) return null;
    if (trimmed !== "/" && !/^[a-zA-Z]:\/$/.test(trimmed)) {
      trimmed = trimmed.replace(/\/+$/, "");
    }
    if (trimmed === "~" && cleanHome) return cleanHome;
    if (trimmed.startsWith("~/") && cleanHome) return `${cleanHome}${trimmed.slice(1)}`;
    if (trimmed.startsWith("/") || /^[a-zA-Z]:\//.test(trimmed)) return trimmed;
    return null;
  };
  const pushRoot = (candidate) => {
    const expanded = expandRoot(candidate);
    if (expanded && !roots.includes(expanded)) roots.push(expanded);
  };

  let exclusiveOverride = null;
  if (typeof rootsOverrideRaw === "string" && rootsOverrideRaw.trim()) {
    try {
      const parsed = JSON.parse(rootsOverrideRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && typeof parsed.exclusive === "boolean") {
        exclusiveOverride = parsed.exclusive;
      }
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.roots) ? parsed.roots : [];
      for (const item of list) pushRoot(item);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && Array.isArray(parsed.homes)) {
        for (const homeEntry of parsed.homes) {
          if (homeEntry && typeof homeEntry === "object" && typeof homeEntry.path === "string") {
            pushRoot(homeEntry.path);
          }
        }
      }
    } catch {
      // Ignore malformed override JSON and keep standard defaults.
    }
  }

  const sandboxAppHome = isTempSandboxPath(appHomeDir);
  if (exclusiveOverride === true || (sandboxAppHome && exclusiveOverride !== false)) {
    return roots.map((root) => `${root}/desktop/herdr-panel-state.json`);
  }

  if (cleanHome) {
    pushRoot(`${cleanHome}/.gentle-shell/agent`);
    pushRoot(`${cleanHome}/.pi/agent`);
  }

  if (typeof launcherConfigRaw === "string" && launcherConfigRaw.trim()) {
    try {
      const parsed = JSON.parse(launcherConfigRaw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (typeof parsed.home === "string") pushRoot(parsed.home);
        if (parsed.provisioned && typeof parsed.provisioned === "object" && !Array.isArray(parsed.provisioned)) {
          const entries = Object.entries(parsed.provisioned).map(([dir, meta]) => ({
            dir,
            at: typeof meta?.at === "string" ? Date.parse(meta.at) || 0 : 0,
          }));
          entries.sort((a, b) => (b.at - a.at) || (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0));
          for (const entry of entries) pushRoot(entry.dir);
        }
      }
    } catch {
      // Ignore malformed launcher config JSON cleanly.
    }
  }

  return roots.map((root) => `${root}/desktop/herdr-panel-state.json`);
}

export function isGentleShellPane(pane) {
  if (!pane || typeof pane !== "object") return false;
  const key = typeof pane.program?.key === "string" ? pane.program.key.toLowerCase() : "";
  const name = typeof pane.program?.name === "string" ? pane.program.name.toLowerCase() : "";
  return key === "gentle-shell" || key === "pi" || name.includes("gentle-shell") || name.includes("gentle shell");
}

/**
 * Builds the per-pane Herdr panel state snapshot published for live Gentle Shell TUI sessions.
 */
export function buildHerdrPanelState({
  activeSpaceId = null,
  activePanel = null,
  spacesList = [],
  panesList = [],
  savedPanelsMap = {},
  composerActive = false,
  railVisible = false,
  cleanSessionScreen = true,
  appHome = null,
  machineFilter = null,
  updatedAt = new Date().toISOString(),
} = {}) {
  const targetMachine = typeof machineFilter === "string" && machineFilter.trim() ? machineFilter.trim() : null;
  const machinePrefix = targetMachine ? `${targetMachine}/` : null;
  const stripPrefix = (id) =>
    machinePrefix && typeof id === "string" && id.startsWith(machinePrefix)
      ? id.slice(machinePrefix.length)
      : id;

  const tabToSpace = new Map();
  const spaceMachineById = new Map();
  if (Array.isArray(spacesList)) {
    for (const space of spacesList) {
      if (!space || typeof space.id !== "string") continue;
      const sm = typeof space.machine === "string" && space.machine.trim() ? space.machine.trim() : null;
      spaceMachineById.set(space.id, sm);
      const tabs = Array.isArray(space.tabs) ? space.tabs : [];
      for (const tab of tabs) {
        if (tab && typeof tab.id === "string") {
          tabToSpace.set(tab.id, space.id);
        }
      }
    }
  }

  const panelByPane = {};
  const panelByTerminal = {};
  const composerByTerminal = {};
  if (Array.isArray(panesList)) {
    for (const pane of panesList) {
      if (!pane) continue;
      const ownerSpace = typeof pane.tab === "string" ? tabToSpace.get(pane.tab) : undefined;
      const paneMachine = ownerSpace
        ? (spaceMachineById.get(ownerSpace) ?? null)
        : (typeof pane.pane === "string" && pane.pane.includes("/") ? pane.pane.split("/")[0] : null);
      if (targetMachine !== null && paneMachine !== targetMachine) continue;
      if (targetMachine === null && paneMachine !== null) continue;

      let resolved = activePanel ?? null;
      if (ownerSpace && ownerSpace === activeSpaceId) {
        resolved = activePanel ?? null;
      } else if (railVisible) {
        resolved = "gentle-shell";
      } else if (ownerSpace && savedPanelsMap && Object.prototype.hasOwnProperty.call(savedPanelsMap, ownerSpace)) {
        const stored = savedPanelsMap[ownerSpace];
        resolved = typeof stored === "string" ? stored : null;
      }
      if (typeof pane.pane === "string" && pane.pane) {
        panelByPane[stripPrefix(pane.pane)] = resolved;
      }
      const termId = typeof pane.terminal === "string" && pane.terminal
        ? pane.terminal
        : typeof pane.shown === "string" && pane.shown
          ? pane.shown
          : null;
      if (termId) {
        const cleanTermId = stripPrefix(termId);
        panelByTerminal[cleanTermId] = resolved;
        composerByTerminal[cleanTermId] = resolved === "gentle-shell" && isGentleShellPane(pane);
      }
    }
  }

  const normalizedPanel = typeof activePanel === "string" && activePanel.trim() ? activePanel.trim() : null;
  const normalizedAppHome = typeof appHome === "string" && appHome.trim() ? appHome.trim() : null;
  const activeSpaceMachine = activeSpaceId ? (spaceMachineById.get(activeSpaceId) ?? null) : null;
  const activeMatchesMachine = targetMachine === null ? activeSpaceMachine === null : activeSpaceMachine === targetMachine;
  const effectiveActivePanel = activeMatchesMachine ? normalizedPanel : (railVisible ? "gentle-shell" : null);
  return {
    schema: HERDR_PANEL_STATE_SCHEMA,
    ...(!targetMachine && normalizedAppHome ? { appHome: normalizedAppHome } : {}),
    activePanel: effectiveActivePanel,
    gentleShellActive: effectiveActivePanel === "gentle-shell",
    composerActive: effectiveActivePanel === "gentle-shell" && Boolean(composerActive),
    activeSpaceId: activeMatchesMachine && typeof activeSpaceId === "string" && activeSpaceId ? stripPrefix(activeSpaceId) : null,
    panelByPane,
    panelByTerminal,
    composerByTerminal,
    cleanSessionScreen: cleanSessionScreen !== false,
    updatedAt,
  };
}

/**
 * Builds a shell-free Node command executed via `exec(..., { on: machine })` that writes
 * `herdr-panel-state.json` atomically into every existing Gentle Shell / Pi agent dir on a
 * remote machine so `thiscloud-herdr-tui-sync.js` hides the duplicate TUI editor remotely too.
 */
const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function utf8ToBase64(input) {
  const str = String(input ?? "");
  const bytes = [];
  for (let i = 0; i < str.length; i += 1) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      } else {
        cp = 0xfffd;
      }
    } else if (cp >= 0xdc00 && cp <= 0xdfff) {
      cp = 0xfffd;
    }
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const hasB = i + 1 < bytes.length;
    const hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0;
    const c = hasC ? bytes[i + 2] : 0;
    const triplet = (a << 16) | (b << 8) | c;
    out += BASE64_ALPHABET[(triplet >> 18) & 0x3f];
    out += BASE64_ALPHABET[(triplet >> 12) & 0x3f];
    out += hasB ? BASE64_ALPHABET[(triplet >> 6) & 0x3f] : "=";
    out += hasC ? BASE64_ALPHABET[triplet & 0x3f] : "=";
  }
  return out;
}

export function buildRemotePanelStateSyncCommand(payloadJson) {
  const b64 = utf8ToBase64(payloadJson);
  const code = `
import('node:fs').then(async (fs) => {
  const os = await import('node:os');
  const path = await import('node:path');
  const crypto = await import('node:crypto');
  const content = Buffer.from(process.argv[1], 'base64').toString('utf8');
  const homeDir = os.homedir();
  const norm = (p) => String(p || '').trim().replace(/\\\\/g, '/').replace(/\\/+$/, '');
  const roots = [];
  const seen = new Set();
  const pushRoot = (p) => {
    let r = norm(p);
    if (!r) return;
    if (r === '~') r = norm(homeDir);
    else if (r.startsWith('~/')) r = norm(homeDir) + r.slice(1);
    if (!(r.startsWith('/') || /^[A-Za-z]:\\//.test(r))) return;
    if (!seen.has(r) && roots.length < 12) { seen.add(r); roots.push(r); }
  };
  pushRoot(path.join(homeDir, '.gentle-shell', 'agent'));
  pushRoot(path.join(homeDir, '.pi', 'agent'));
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(homeDir, '.gentle-shell', 'config.json'), 'utf8'));
    if (typeof cfg?.home === 'string') pushRoot(cfg.home);
    if (cfg?.provisioned && typeof cfg.provisioned === 'object') {
      for (const dir of Object.keys(cfg.provisioned)) pushRoot(dir);
    }
  } catch {}
  try {
    for (const ent of fs.readdirSync(homeDir, { withFileTypes: true })) {
      if (ent.isDirectory() && ent.name.startsWith('.gentle-shell-')) {
        pushRoot(path.join(homeDir, ent.name, 'agent'));
      }
    }
  } catch {}
  for (const r of roots) {
    try {
      const rst = fs.lstatSync(r);
      if (rst.isSymbolicLink() || !rst.isDirectory()) continue;
    } catch { continue; }
    const dir = path.join(r, 'desktop');
    try {
      const dst = fs.lstatSync(dir);
      if (dst.isSymbolicLink() || !dst.isDirectory()) continue;
    } catch {
      try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { continue; }
    }
    const target = path.join(dir, 'herdr-panel-state.json');
    try {
      const tst = fs.lstatSync(target);
      if (tst.isSymbolicLink()) continue;
    } catch {}
    const tmp = path.join(dir, '.herdr-panel-state-' + process.pid + '-' + crypto.randomBytes(4).toString('hex') + '.tmp');
    try {
      const fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, 0o600);
      try { fs.writeFileSync(fd, content, 'utf8'); } finally { fs.closeSync(fd); }
      try { fs.chmodSync(tmp, 0o600); } catch {}
      fs.renameSync(tmp, target);
    } catch {
      try { fs.unlinkSync(tmp); } catch {}
    }
  }
});`.trim();
  return { command: "node", args: ["-e", code, "--", b64] };
}

/**
 * Computes a cheap flat signature over the inputs to `buildHerdrPanelState` so `thiscloud-tabs`
 * skips allocating payloads and running `JSON.stringify` on unchanged GPUI render frames.
 */
export function computePanelSyncInputSignature({
  activeSpaceId = null,
  activePanel = null,
  composerActive = false,
  railVisible = false,
  cleanSessionScreen = true,
  savedPanelsMap = {},
  spacesList = [],
  panesList = [],
} = {}) {
  const parts = [
    String(activeSpaceId ?? ""),
    String(activePanel ?? ""),
    composerActive ? "1" : "0",
    railVisible ? "1" : "0",
    cleanSessionScreen !== false ? "1" : "0",
  ];
  if (savedPanelsMap && typeof savedPanelsMap === "object") {
    const keys = Object.keys(savedPanelsMap).sort();
    for (const k of keys) {
      parts.push(`s:${k}=${String(savedPanelsMap[k] ?? "")}`);
    }
  }
  if (Array.isArray(spacesList)) {
    for (const sp of spacesList) {
      if (!sp) continue;
      const tabIds = Array.isArray(sp.tabs) ? sp.tabs.map((t) => `${t?.id ?? ""}:${t?.active ? 1 : 0}`).join(",") : "";
      parts.push(`sp:${sp.id ?? ""}:${sp.machine ?? ""}:${tabIds}`);
    }
  }
  if (Array.isArray(panesList)) {
    for (const p of panesList) {
      if (!p) continue;
      parts.push(
        `pn:${p.pane ?? p.id ?? ""}:${p.tab ?? ""}:${p.terminal ?? p.shown ?? ""}:${p.active ? 1 : 0}:${p.focused ? 1 : 0}:${p.program?.key ?? ""}:${p.program?.name ?? ""}`,
      );
    }
  }
  return parts.join("|");
}
