import { intensityFor, lightLevel } from './falloff';
import { castRay, createRayHit } from './raycaster';
import {
  letsLightThrough,
  tileIndexAt,
  tileStart,
  type TileMap,
} from './world';

/**
 * Precomputed light from fixed sources over the whole maze. A sample is lit
 * only when it has a clear line of sight to a source, so the light never
 * passes through walls.
 */
export interface LightMap {
  readonly columns: number;
  readonly rows: number;
  /** Light strength 0..1 per sample, row-major. */
  readonly data: Float32Array;
}

export interface PointLight {
  /** World position of the source; samples need a line of sight to it. */
  readonly x: number;
  readonly y: number;
  /** World position the light's distance is measured from. */
  readonly centerX: number;
  readonly centerY: number;
  /** Distance from the center at which the fog has swallowed the light. */
  readonly radius: number;
}

/** Light-map samples per world unit. */
export const LIGHT_MAP_RESOLUTION = 20;

/** Where several lights reach the same sample, the brightest one counts. */
export function buildLightMap(
  map: TileMap,
  lights: readonly PointLight[],
): LightMap {
  const columns = Math.ceil(tileStart(map.width) * LIGHT_MAP_RESOLUTION);
  const rows = Math.ceil(tileStart(map.height) * LIGHT_MAP_RESOLUTION);
  const data = new Float32Array(columns * rows);
  const hit = createRayHit();
  const toSample = (coord: number): number =>
    Math.floor(coord * LIGHT_MAP_RESOLUTION);
  for (const { x: sourceX, y: sourceY, centerX, centerY, radius } of lights) {
    const intensity = intensityFor(radius);
    const rowEnd = Math.min(rows - 1, toSample(centerY + radius));
    const columnEnd = Math.min(columns - 1, toSample(centerX + radius));
    for (
      let row = Math.max(0, toSample(centerY - radius));
      row <= rowEnd;
      row++
    ) {
      for (
        let column = Math.max(0, toSample(centerX - radius));
        column <= columnEnd;
        column++
      ) {
        const x = (column + 0.5) / LIGHT_MAP_RESOLUTION;
        const y = (row + 0.5) / LIGHT_MAP_RESOLUTION;
        const dx = x - centerX;
        const dy = y - centerY;
        const falloff = lightLevel(intensity, dx * dx + dy * dy);
        const tile = tileIndexAt(y) * map.width + tileIndexAt(x);
        const index = row * columns + column;
        if (falloff <= data[index] || !letsLightThrough(map.tiles[tile])) {
          continue;
        }
        // The ray parameter reaches 1 at the source.
        castRay(map, x, y, sourceX - x, sourceY - y, hit);
        if (hit.distance >= 1) {
          data[index] = falloff;
        }
      }
    }
  }
  return { columns, rows, data };
}

/**
 * Light (0..1) at a world position, blended between the four nearest
 * samples so that it varies smoothly; 0 outside the maze.
 */
export function sampleLight(light: LightMap, x: number, y: number): number {
  const fx = x * LIGHT_MAP_RESOLUTION - 0.5;
  const fy = y * LIGHT_MAP_RESOLUTION - 0.5;
  const column = Math.floor(fx);
  const row = Math.floor(fy);
  const { columns, rows, data } = light;
  if (column < 0 || row < 0 || column >= columns - 1 || row >= rows - 1) {
    return 0;
  }
  const tx = fx - column;
  const ty = fy - row;
  const index = row * columns + column;
  const top = data[index] + (data[index + 1] - data[index]) * tx;
  const bottom =
    data[index + columns] +
    (data[index + columns + 1] - data[index + columns]) * tx;
  return top + (bottom - top) * ty;
}
