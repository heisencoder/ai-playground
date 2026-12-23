import {
  letsLightThrough,
  tileEnd,
  tileIndexAt,
  tileStart,
  type TileMap,
} from './world';

function boundary(tile: number, step: number): number {
  return step > 0 ? tileEnd(tile) : tileStart(tile);
}

/**
 * Walks a ray through the tile grid (DDA over non-uniform tiles) from a
 * point in the map. Calls `visit` with the index of every tile the ray
 * enters after the one it starts in, up to and including the first that
 * light does not pass through. A ray that meets none ends at the edge of
 * the map.
 */
export function walkRay(
  map: TileMap,
  originX: number,
  originY: number,
  dirX: number,
  dirY: number,
  visit: (tile: number) => void,
): void {
  let tileX = tileIndexAt(originX);
  let tileY = tileIndexAt(originY);
  const stepX = dirX > 0 ? 1 : -1;
  const stepY = dirY > 0 ? 1 : -1;
  let nextX = dirX === 0 ? Infinity : (boundary(tileX, stepX) - originX) / dirX;
  let nextY = dirY === 0 ? Infinity : (boundary(tileY, stepY) - originY) / dirY;
  for (;;) {
    if (nextX < nextY) {
      tileX += stepX;
      nextX = (boundary(tileX, stepX) - originX) / dirX;
    } else if (nextY < Infinity) {
      tileY += stepY;
      nextY = (boundary(tileY, stepY) - originY) / dirY;
    } else {
      // No direction at all.
      return;
    }
    if (tileX < 0 || tileY < 0 || tileX >= map.width || tileY >= map.height) {
      return;
    }
    const tile = tileY * map.width + tileX;
    visit(tile);
    if (!letsLightThrough(map.tiles[tile])) {
      return;
    }
  }
}
