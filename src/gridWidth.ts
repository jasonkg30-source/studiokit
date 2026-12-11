/**
 * Card width helpers.
 *
 * A chart's `width` is stored on the familiar 12-column scale, but the canvas
 * is laid out on 24 tracks so a card can be resized by half a column. These
 * helpers keep the stored value and the CSS span in sync.
 */

export const MIN_WIDTH = 1;
export const MAX_WIDTH = 12;

/** Clamp to the allowed range and snap to the nearest half column. */
export function clampWidth(value: number): number {
  if (!Number.isFinite(value)) return MIN_WIDTH;
  const snapped = Math.round(value * 2) / 2;
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, snapped));
}

/** Column span for the 24-track grid. */
export function spanOf(width: number): number {
  return Math.round(clampWidth(width) * 2);
}

/** How many tracks one pointer step moves during a resize drag. */
export function halfStepsOf(deltaPx: number, trackPx: number): number {
  if (trackPx <= 0) return 0;
  return Math.round(deltaPx / trackPx);
}
