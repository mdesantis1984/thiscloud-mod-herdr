/**
 * Pure zoom-aware overlay anchoring and resize delta helpers for Herdr mods.
 *
 * Herdr scales mod logical dimensions (`openOverlay({ width, height })` and `.w()`/`.h()`)
 * by `settings().zoom`, whereas `MouseButtonEvent` (`event.bounds`, `event.position`) and
 * `openOverlay({ at: { x, y } })` are expressed in unscaled window pixels.
 * Centralizing the conversion here guarantees pixel-exact alignment and 1:1 resize tracking
 * across every zoom level (0.5x..2.0x).
 */

export const MIN_HERDR_ZOOM = 0.25;
export const MAX_HERDR_ZOOM = 4;

export function readHerdrZoom(settingsObj) {
  const raw = Number(settingsObj?.zoom);
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  return Math.min(MAX_HERDR_ZOOM, Math.max(MIN_HERDR_ZOOM, raw));
}

/**
 * Computes exact, font-scale-aware logical height for vertical context menus
 * (`renderFilesPopupMenu` and similar list popups) so bottom items never clip.
 * Automatically clamps to available viewport height and flags `needsScroll`
 * when the list exceeds the window.
 */
export function computeContextMenuHeight(
  items = [],
  {
    fonts = null,
    maxHeight = 520,
    viewportHeight = null,
    zoom = 1,
    minMargin = 12,
    baseFontSize = 11.8,
  } = {},
) {
  const list = Array.isArray(items) ? items : [];
  const rawUi = Number(fonts?.uiFontSize);
  const scale = Number.isFinite(rawUi) && rawUi > 0 ? Math.max(0.75, Math.min(2.0, rawUi / 13)) : 1;
  const scaledFont = Math.round(baseFontSize * scale * 10) / 10;
  const rowHeight = Math.max(28, Math.ceil(scaledFont * 1.45) + 10);
  const separatorHeight = 9; // 1px line + 4px top/bottom margin
  const gapPx = 1;
  const chromePadding = 16; // p(5) top+bottom (10) + border(1) top+bottom (2) + 4px subpixel slack

  const contentHeight = list.reduce(
    (sum, item, idx) => sum + (item?.separator ? separatorHeight : rowHeight) + (idx > 0 ? gapPx : 0),
    chromePadding,
  );

  const z = readHerdrZoom({ zoom });
  const viewportCap = Number.isFinite(Number(viewportHeight)) && Number(viewportHeight) > 0
    ? Math.max(120, Math.floor(Number(viewportHeight) / z) - minMargin * 2)
    : Infinity;
  const cap = Math.max(120, Math.min(Number(maxHeight) || 520, viewportCap));
  const height = Math.min(cap, Math.max(40, Math.ceil(contentHeight)));

  return {
    height,
    rowHeight,
    contentHeight: Math.ceil(contentHeight),
    needsScroll: contentHeight > cap,
  };
}

/**
 * Computes window-pixel `{ x, y }` for `openOverlay({ width, height, at })` anchored to
 * a clicked element (`event.bounds` preferred, falling back to `event.position`, else `"pointer"`).
 * When `windowBounds` is provided, automatically flips `"below"` <-> `"above"` if needed and
 * clamps both axes inside `[minMargin, viewport - renderedSize - minMargin]` so popups never clip off-screen.
 */
export function computeAnchoredPopupAt({
  event,
  width,
  height,
  zoom = 1,
  align = "left",
  placement = "above",
  gap = 10,
  minMargin = 12,
  windowBounds = null,
}) {
  const z = readHerdrZoom({ zoom });
  const renderedW = Math.max(0, Number(width) || 0) * z;
  const renderedH = Math.max(0, Number(height) || 0) * z;
  const bounds = event?.bounds;
  const pos = event?.position;
  const hasBounds =
    Boolean(bounds)
    && Number.isFinite(bounds.x)
    && Number.isFinite(bounds.y)
    && Number.isFinite(bounds.width)
    && Number.isFinite(bounds.height);
  const hasPos = Boolean(pos) && Number.isFinite(pos.x) && Number.isFinite(pos.y);

  if (!hasBounds && !hasPos) return "pointer";

  let x;
  if (hasBounds) {
    if (align === "right") x = bounds.x + bounds.width - renderedW;
    else if (align === "center") x = bounds.x + bounds.width / 2 - renderedW / 2;
    else x = bounds.x;
  } else if (align === "right") {
    x = pos.x - renderedW + 14;
  } else if (align === "center") {
    x = pos.x - renderedW / 2;
  } else {
    x = pos.x - 16;
  }

  const anchorTop = hasBounds ? bounds.y : pos.y;
  const anchorBottom = hasBounds ? bounds.y + bounds.height : pos.y;
  const belowY = anchorBottom + gap;
  const aboveY = anchorTop - renderedH - (hasBounds ? gap : gap + 8);
  let y = placement === "below" ? belowY : aboveY;

  const winW = Number(windowBounds?.width);
  const winH = Number(windowBounds?.height);
  if (Number.isFinite(winH) && winH > minMargin * 2) {
    if (placement === "below" && y + renderedH + minMargin > winH) {
      if (aboveY >= minMargin || anchorTop > winH - anchorBottom) {
        y = aboveY;
      }
    } else if (placement === "above" && y < minMargin) {
      if (belowY + renderedH + minMargin <= winH || winH - anchorBottom > anchorTop) {
        y = belowY;
      }
    }
    const maxY = Math.max(minMargin, winH - renderedH - minMargin);
    y = Math.min(maxY, Math.max(minMargin, y));
  } else {
    y = Math.max(minMargin, y);
  }

  if (Number.isFinite(winW) && winW > minMargin * 2) {
    const maxX = Math.max(minMargin, winW - renderedW - minMargin);
    x = Math.min(maxX, Math.max(minMargin, x));
  } else {
    x = Math.max(minMargin, x);
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
  };
}

/**
 * Converts a window-pixel mouse drag delta into mod logical pixels so floating window
 * resize handles track the pointer 1:1 under any Herdr zoom level.
 */
export function computeZoomAdjustedDelta(currentPos, startPos, zoom = 1) {
  const z = readHerdrZoom({ zoom });
  const dx = Number.isFinite(currentPos?.x) && Number.isFinite(startPos?.x)
    ? (currentPos.x - startPos.x) / z
    : 0;
  const dy = Number.isFinite(currentPos?.y) && Number.isFinite(startPos?.y)
    ? (currentPos.y - startPos.y) / z
    : 0;
  return { dx, dy };
}

/**
 * Shared floating-window presets (`kind: "window"`, `frame: "none"`) for all
 * full modal windows in `thiscloud-gentle-panel`. Each window gets a unique
 * Herdr `key` (remembers dragged screen position) and `localStorage` size key.
 */
export const FLOATING_WINDOW_PRESETS = Object.freeze({
  settings: Object.freeze({
    key: "thiscloud-settings-modal",
    storageKey: "thiscloud.window.size.settings.v1",
    defaultWidth: 980,
    defaultHeight: 680,
    minWidth: 740,
    maxWidth: 1500,
    minHeight: 500,
    maxHeight: 1080,
    expandedWidth: 1240,
    expandedHeight: 840,
  }),
  usage: Object.freeze({
    key: "thiscloud-usage-modal",
    storageKey: "thiscloud.window.size.usage.v1",
    defaultWidth: 760,
    defaultHeight: 640,
    minWidth: 620,
    maxWidth: 1400,
    minHeight: 460,
    maxHeight: 1040,
    expandedWidth: 1080,
    expandedHeight: 820,
  }),
  providers: Object.freeze({
    key: "thiscloud-providers-modal",
    storageKey: "thiscloud.window.size.providers.v1",
    defaultWidth: 760,
    defaultHeight: 640,
    minWidth: 600,
    maxWidth: 1360,
    minHeight: 460,
    maxHeight: 1040,
    expandedWidth: 1020,
    expandedHeight: 800,
  }),
  profiles: Object.freeze({
    key: "thiscloud-profiles-modal",
    storageKey: "thiscloud.window.size.profiles.v1",
    defaultWidth: 980,
    defaultHeight: 640,
    minWidth: 740,
    maxWidth: 1500,
    minHeight: 480,
    maxHeight: 1080,
    expandedWidth: 1240,
    expandedHeight: 840,
  }),
});

export function clampFloatingWindowSize(width, height, limits) {
  const minW = Number(limits?.minWidth) || 520;
  const maxW = Number(limits?.maxWidth) || 1500;
  const minH = Number(limits?.minHeight) || 400;
  const maxH = Number(limits?.maxHeight) || 1080;
  const defW = Number(limits?.defaultWidth) || minW;
  const defH = Number(limits?.defaultHeight) || minH;
  const rawW = Number.isFinite(Number(width)) ? Number(width) : defW;
  const rawH = Number.isFinite(Number(height)) ? Number(height) : defH;
  return {
    width: Math.round(Math.min(maxW, Math.max(minW, rawW))),
    height: Math.round(Math.min(maxH, Math.max(minH, rawH))),
  };
}

export function computeResizedFloatingWindowSize(start, dx, dy, axis, limits) {
  const startW = Number(start?.width) || Number(limits?.defaultWidth) || 760;
  const startH = Number(start?.height) || Number(limits?.defaultHeight) || 640;
  const nextW = axis === "e" || axis === "se" ? startW + (Number(dx) || 0) : startW;
  const nextH = axis === "s" || axis === "se" ? startH + (Number(dy) || 0) : startH;
  return clampFloatingWindowSize(nextW, nextH, limits);
}

export function isFloatingWindowExpanded(state, limits) {
  if (!state || !limits) return false;
  return Boolean(state.restoreSize)
    || (state.width >= limits.expandedWidth && state.height >= limits.expandedHeight);
}

export function computeToggledFloatingWindowSize(state, limits) {
  const curW = Number(state?.width) || Number(limits?.defaultWidth) || 760;
  const curH = Number(state?.height) || Number(limits?.defaultHeight) || 640;
  if (isFloatingWindowExpanded(state, limits)) {
    const target = state?.restoreSize ?? {
      width: limits.defaultWidth,
      height: limits.defaultHeight,
    };
    const clamped = clampFloatingWindowSize(target.width, target.height, limits);
    return { width: clamped.width, height: clamped.height, restoreSize: null };
  }
  const expanded = clampFloatingWindowSize(limits.expandedWidth, limits.expandedHeight, limits);
  return {
    width: expanded.width,
    height: expanded.height,
    restoreSize: { width: curW, height: curH },
  };
}
