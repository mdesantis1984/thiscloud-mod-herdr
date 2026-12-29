/**
 * Pure helpers for the zero-VSync pane header view rendered by `thiscloud-tabs`.
 * Replaces Herdr's built-in `sheet-pane` header (which ran a continuous VSync spinner
 * on every working frame) while keeping exact multiplatform visual and functional parity.
 */

export function isPaneHeaderProps(rawProps) {
  if (!rawProps || typeof rawProps !== "object") return false;
  if (rawProps.view === "pane-header") return true;
  return typeof rawProps.pane === "string" && rawProps.pane.length > 0;
}

export function formatPaneFolder(cwd, homeDir) {
  if (typeof cwd !== "string" || !cwd) return "";
  if (typeof homeDir !== "string" || !homeDir) return cwd;
  const normCwd = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
  const normHome = homeDir.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normHome) return cwd;
  const isWindowsPath = /^[A-Za-z]:\//.test(normHome) || /^[A-Za-z]:\//.test(normCwd);
  const cmpCwd = isWindowsPath ? normCwd.toLowerCase() : normCwd;
  const cmpHome = isWindowsPath ? normHome.toLowerCase() : normHome;
  if (cmpCwd === cmpHome) return "~";
  if (cmpCwd.startsWith(`${cmpHome}/`)) {
    return `~${normCwd.slice(normHome.length)}`;
  }
  return cwd;
}

export function resolvePaneDisplayName(pane) {
  if (!pane || typeof pane !== "object") return "terminal";
  const rawTitle = typeof pane.title === "string" ? pane.title : "";
  const title = rawTitle && rawTitle !== pane.terminal && !/^t\d+$/.test(rawTitle) ? rawTitle : null;
  return pane.name
    || ((pane.program?.agent || pane.program?.shell) && pane.program.name)
    || title
    || pane.program?.name
    || "terminal";
}

export function computeProgramInkTheme(baseTheme, background) {
  if (!baseTheme || typeof background !== "string" || !/^#[0-9a-fA-F]{6}$/.test(background)) {
    return baseTheme;
  }
  const rgb = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
  const linear = (channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const black = (light + 0.05) / 0.05;
  const white = 1.05 / (light + 0.05);
  const ink = black >= white ? 0 : 255;
  const mixChannel = (weight) =>
    "#" + rgb.map((channel) =>
      Math.round(channel + (ink - channel) * weight).toString(16).padStart(2, "0"),
    ).join("");
  const foreground = mixChannel(1);
  return {
    ...baseTheme,
    foreground,
    muted: foreground,
    dim: mixChannel(0.78),
    hover: mixChannel(0.12),
    accent: foreground,
    working: foreground,
    blocked: foreground,
    done: foreground,
  };
}
