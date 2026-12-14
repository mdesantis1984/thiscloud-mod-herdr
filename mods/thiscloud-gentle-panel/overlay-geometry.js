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
 * Computes window-pixel `{ x, y }` for `openOverlay({ width, height, at })` anchored to
 * a clicked element (`event.bounds` preferred, falling back to `event.position`, else `"pointer"`).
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

  let y;
  if (hasBounds) {
    y = placement === "below" ? bounds.y + bounds.height + gap : bounds.y - renderedH - gap;
  } else {
    y = placement === "below" ? pos.y + gap : pos.y - renderedH - (gap + 8);
  }

  return {
    x: Math.max(minMargin, Math.round(x)),
    y: Math.max(minMargin, Math.round(y)),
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
