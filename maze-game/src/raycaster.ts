import {
  tileEnd,
  tileIndexAt,
  letsLightThrough,
  tileStart,
  TILE_OPEN,
  type TileMap,
} from './world';

export interface RayHit {
  /** Tile kind that was hit, or TILE_OPEN when the ray left the map. */
  kind: number;
  /** Ray parameter at the hit: the hit point is origin + direction * distance. */
  distance: number;
  /** 0 when a wall facing east/west was hit, 1 for north/south. */
  side: 0 | 1;
  /** World coordinate of the hit along the wall face. */
  wallPos: number;
  tileX: number;
  tileY: number;
}

export function createRayHit(): RayHit {
  return {
    kind: TILE_OPEN,
    distance: Infinity,
    side: 0,
    wallPos: 0,
    tileX: 0,
    tileY: 0,
  };
}

function boundary(tile: number, step: number): number {
  return step > 0 ? tileEnd(tile) : tileStart(tile);
}

/**
 * Walks a ray through the tile grid (DDA over non-uniform tiles) until it
 * hits a tile that light does not pass through, writing the result into `out` to avoid allocation.
 */
export function castRay(
  map: TileMap,
  originX: number,
  originY: number,
  dirX: number,
  dirY: number,
  out: RayHit,
): void {
  let tileX = tileIndexAt(originX);
  let tileY = tileIndexAt(originY);
  const stepX = dirX > 0 ? 1 : -1;
  const stepY = dirY > 0 ? 1 : -1;
  let nextX = dirX === 0 ? Infinity : (boundary(tileX, stepX) - originX) / dirX;
  let nextY = dirY === 0 ? Infinity : (boundary(tileY, stepY) - originY) / dirY;

  for (;;) {
    let distance: number;
    let side: 0 | 1;
    if (nextX < nextY) {
      distance = nextX;
      tileX += stepX;
      side = 0;
      nextX = (boundary(tileX, stepX) - originX) / dirX;
    } else {
      distance = nextY;
      tileY += stepY;
      side = 1;
      nextY = (boundary(tileY, stepY) - originY) / dirY;
    }
    if (
      tileX < 0 ||
      tileY < 0 ||
      tileX >= map.width ||
      tileY >= map.height ||
      !Number.isFinite(distance)
    ) {
      out.kind = TILE_OPEN;
      out.distance = Infinity;
      return;
    }
    const kind = map.tiles[tileY * map.width + tileX];
    if (!letsLightThrough(kind)) {
      out.kind = kind;
      out.distance = distance;
      out.side = side;
      out.wallPos =
        side === 0 ? originY + distance * dirY : originX + distance * dirX;
      out.tileX = tileX;
      out.tileY = tileY;
      return;
    }
  }
}
