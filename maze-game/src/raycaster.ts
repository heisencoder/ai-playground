import {
  tileEnd,
  tileIndexAt,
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
  /** Number of doorway tiles the ray passed through before the hit. */
  doorCount: number;
  /** Ray parameter where the ray entered each doorway tile, nearest first. */
  readonly doorEntry: Float32Array;
  /** Ray parameter where the ray left each doorway tile. */
  readonly doorExit: Float32Array;
  /** Index into the tile map of each doorway tile. */
  readonly doorTile: Int32Array;
}

/** Most doorways recorded along one ray; any beyond that are not drawn. */
export const MAX_DOORS_PER_RAY = 8;

export function createRayHit(): RayHit {
  return {
    kind: TILE_OPEN,
    distance: Infinity,
    side: 0,
    wallPos: 0,
    tileX: 0,
    tileY: 0,
    doorCount: 0,
    doorEntry: new Float32Array(MAX_DOORS_PER_RAY),
    doorExit: new Float32Array(MAX_DOORS_PER_RAY),
    doorTile: new Int32Array(MAX_DOORS_PER_RAY),
  };
}

function boundary(tile: number, step: number): number {
  return step > 0 ? tileEnd(tile) : tileStart(tile);
}

/**
 * Walks a ray through the tile grid (DDA over non-uniform tiles) until it
 * hits a solid tile, writing the result into `out` to avoid allocation.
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
  out.doorCount = 0;
  if (
    tileX >= 0 &&
    tileY >= 0 &&
    tileX < map.width &&
    tileY < map.height &&
    map.doors[tileY * map.width + tileX] !== 0
  ) {
    // The ray starts inside a doorway.
    out.doorEntry[0] = 0;
    out.doorExit[0] = Math.min(nextX, nextY);
    out.doorTile[0] = tileY * map.width + tileX;
    out.doorCount = 1;
  }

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
    const tile = tileY * map.width + tileX;
    const kind = map.tiles[tile];
    if (
      kind === TILE_OPEN &&
      map.doors[tile] !== 0 &&
      out.doorCount < MAX_DOORS_PER_RAY
    ) {
      out.doorEntry[out.doorCount] = distance;
      out.doorExit[out.doorCount] = Math.min(nextX, nextY);
      out.doorTile[out.doorCount] = tile;
      out.doorCount++;
    }
    if (kind !== TILE_OPEN) {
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
