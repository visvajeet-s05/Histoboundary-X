import type { Tile } from '../types/research';

/**
 * Generates a deterministic overlapping tile grid covering exact slide bounds.
 * Used by the live H&E segmentation engine, viewer overlays, and seam-burden analytics.
 */
export function generateTileGrid(
  slideId: string,
  widthPx: number,
  heightPx: number,
  tileSize: number,
  overlapPx: number
): Tile[] {
  const safeTile = Math.max(32, Math.floor(tileSize));
  const safeOverlap = Math.max(0, Math.min(safeTile - 16, Math.floor(overlapPx)));
  const step = Math.max(32, safeTile - safeOverlap);
  const tiles: Tile[] = [];
  let row = 0;

  for (let y = 0; y < heightPx; y += step) {
    let col = 0;
    for (let x = 0; x < widthPx; x += step) {
      const w = Math.min(safeTile, widthPx - x);
      const h = Math.min(safeTile, heightPx - y);
      tiles.push({
        tileId: `T-${row}-${col}`,
        slideId,
        row,
        col,
        x,
        y,
        width: w,
        height: h,
        overlapPx: safeOverlap,
        tissueRatio: null,
        rawInstanceCount: null,
        status: 'pending',
        processingMs: null,
      });
      if (x + safeTile >= widthPx) break;
      col += 1;
    }
    if (y + safeTile >= heightPx) break;
    row += 1;
  }

  return tiles;
}
