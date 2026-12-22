import { intensityFor, lightLevel } from './falloff';
import type { Maze } from './maze';
import { castRay, createRayHit } from './raycaster';
import {
  cellCenter,
  letsLightThrough,
  tileIndexAt,
  TILE_EXIT,
  WALL_THICKNESS,
  type TileMap,
} from './world';

/**
 * Precomputed glow cast by the exit portal onto nearby surfaces. Each sample
 * is lit only as far as it has a clear line of sight to the portal, so the
 * light never passes through walls.
 */
export interface ExitLight {
  readonly originX: number;
  readonly originY: number;
  readonly columns: number;
  readonly rows: number;
  /** Glow strength 0..1 per sample, row-major. */
  readonly data: Float32Array;
}

/** Light-map samples per world unit. */
export const LIGHT_RESOLUTION = 20;
const RADIUS = 2.5;
const STRENGTH = 0.35;
/** Offsets along the portal face that are tested for visibility. */
const PORTAL_SAMPLES = [-0.35, -0.175, 0, 0.175, 0.35];
const INSIDE_PORTAL = 0.05;

export function buildExitLight(maze: Maze, map: TileMap): ExitLight {
  const portalX = cellCenter(maze.exit.x);
  const portalY = WALL_THICKNESS;
  const originX = portalX - RADIUS;
  // From the outer edge of the maze, to take in the floor of the doorway
  // the portal stands in.
  const originY = 0;
  const columns = Math.ceil(RADIUS * 2 * LIGHT_RESOLUTION);
  const rows = Math.ceil((portalY + RADIUS) * LIGHT_RESOLUTION);
  const data = new Float32Array(columns * rows);
  const hit = createRayHit();
  const intensity = intensityFor(RADIUS);

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = originX + (column + 0.5) / LIGHT_RESOLUTION;
      const y = originY + (row + 0.5) / LIGHT_RESOLUTION;
      const tx = tileIndexAt(x);
      const ty = tileIndexAt(y);
      if (tx < 0 || tx >= map.width || ty >= map.height) {
        continue;
      }
      const tile = map.tiles[ty * map.width + tx];
      if (!letsLightThrough(tile) && tile !== TILE_EXIT) {
        continue;
      }
      const dx = x - portalX;
      const dy = y - portalY;
      const falloff = lightLevel(intensity, dx * dx + dy * dy);
      if (falloff <= 0) {
        continue;
      }
      if (tile === TILE_EXIT) {
        // Inside the doorway of the portal nothing stands in the way.
        data[row * columns + column] = falloff * STRENGTH;
        continue;
      }
      let visible = 0;
      for (const offset of PORTAL_SAMPLES) {
        const targetX = portalX + offset;
        const targetY = portalY - INSIDE_PORTAL;
        castRay(map, x, y, targetX - x, targetY - y, hit);
        if (hit.kind === TILE_EXIT) {
          visible++;
        }
      }
      data[row * columns + column] =
        (visible / PORTAL_SAMPLES.length) * falloff * STRENGTH;
    }
  }
  return { originX, originY, columns, rows, data };
}

/** Portal glow (0..1) at a world position; 0 outside the lit area. */
export function sampleExitLight(
  light: ExitLight,
  x: number,
  y: number,
): number {
  const column = Math.floor((x - light.originX) * LIGHT_RESOLUTION);
  const row = Math.floor((y - light.originY) * LIGHT_RESOLUTION);
  if (column < 0 || row < 0 || column >= light.columns || row >= light.rows) {
    return 0;
  }
  return light.data[row * light.columns + column];
}
