import { intensityFor, lightLevel } from './falloff';
import { openingShape, openingTop } from './doorframe';
import {
  CELL_SIZE,
  letsLightThrough,
  tileIndexAt,
  tileEnd,
  tileStart,
  TILE_EXIT,
  type TileMap,
} from './world';

/**
 * Precomputed light from fixed sources over the whole maze. A sample is lit
 * only when it has a clear line of sight to a source, so the light never
 * passes through walls.
 *
 * The maps are flat, but doorways and barred openings are not: light gets
 * through one only between its sides, above its sill and under its top.
 * So each sample also has the range of heights at which the light reaches
 * it: all of them where the source is in plain view, and less behind an
 * opening, where a window throws a patch of light on the far wall and
 * leaves the floor under it dark.
 */
export interface LightMap {
  readonly columns: number;
  readonly rows: number;
  /** Light strength 0..1 per sample, row-major. */
  readonly data: Float32Array;
  /** The heights between which each sample is lit, 0 (floor) to 1. */
  readonly low: Float32Array;
  readonly high: Float32Array;
}

export interface PointLight {
  /** World position of the source; samples need a line of sight to it. */
  readonly x: number;
  readonly y: number;
  /** Height of the source above the floor. */
  readonly height: number;
  /** World position the light's distance is measured from. */
  readonly centerX: number;
  readonly centerY: number;
  /** Distance from the center at which the fog has swallowed the light. */
  readonly radius: number;
}

/** Light-map samples per world unit. */
export const LIGHT_MAP_RESOLUTION = 20;

/** An empty light map the size of the maze. */
export function createLightMap(map: TileMap): LightMap {
  const columns = Math.ceil(tileStart(map.width) * LIGHT_MAP_RESOLUTION);
  const rows = Math.ceil(tileStart(map.height) * LIGHT_MAP_RESOLUTION);
  const size = columns * rows;
  return {
    columns,
    rows,
    data: new Float32Array(size),
    low: new Float32Array(size),
    high: new Float32Array(size).fill(1),
  };
}

/** The heights between which light reaches a point: see traceLight. */
export interface LightBand {
  low: number;
  high: number;
}

/**
 * How far inside the sides of an opening light is stopped. The shaders
 * blend between samples, which spreads the light by up to one sample; this
 * keeps it off the face of the wall beside the opening.
 */
const OPENING_MARGIN = 0.03;
/** A source this close to an opening counts as standing in it. */
const AT_SOURCE = 1e-6;

/**
 * Narrows `band` to the heights at which a ray from a point to a source
 * at `height` passes the opening of `style`, where the ray is at a share
 * `t` of the way to the source and `u` across the opening. Returns
 * whether any are left.
 */
function passOpening(
  style: number,
  u: number,
  t: number,
  height: number,
  band: LightBand,
): boolean {
  const shape = openingShape(style);
  if (u < shape.left + OPENING_MARGIN || u > shape.right - OPENING_MARGIN) {
    return false;
  }
  const top = openingTop(style, Math.min(Math.max(u, 0.001), 0.999));
  const rest = 1 - t;
  if (rest < AT_SOURCE) {
    return height >= shape.sill && height <= top;
  }
  // A ray from a height h is at h + (height - h) * t when it passes.
  band.low = Math.max(band.low, (shape.sill - height * t) / rest);
  band.high = Math.min(band.high, (top - height * t) / rest);
  return band.low < band.high;
}

/**
 * Follows the straight line on the map from (x, y) to a light source at
 * (sourceX, sourceY), `height` above the floor. Returns whether light
 * from the source reaches the point at any height, and sets `band` to the
 * heights at which it does: all of them, unless the line passes through a
 * doorway or a barred opening. With `toExit`, the line may end in the
 * tile of the exit.
 */
export function traceLight(
  map: TileMap,
  x: number,
  y: number,
  sourceX: number,
  sourceY: number,
  height: number,
  band: LightBand,
  toExit = false,
): boolean {
  band.low = 0;
  band.high = 1;
  const dirX = sourceX - x;
  const dirY = sourceY - y;
  let tileX = tileIndexAt(x);
  let tileY = tileIndexAt(y);
  const stepX = dirX > 0 ? 1 : -1;
  const stepY = dirY > 0 ? 1 : -1;
  const edge = (tile: number, step: number): number =>
    step > 0 ? tileEnd(tile) : tileStart(tile);
  let nextX = dirX === 0 ? Infinity : (edge(tileX, stepX) - x) / dirX;
  let nextY = dirY === 0 ? Infinity : (edge(tileY, stepY) - y) / dirY;
  let entered = 0;
  for (;;) {
    if (tileX < 0 || tileY < 0 || tileX >= map.width || tileY >= map.height) {
      return false;
    }
    const tile = tileY * map.width + tileX;
    const kind = map.tiles[tile];
    if (!letsLightThrough(kind)) {
      return toExit && kind === TILE_EXIT;
    }
    const left = Math.min(nextX, nextY);
    const style = map.openings?.[tile] ?? 0;
    if (style !== 0) {
      // A wall between cells side by side runs along y, any other along x.
      const alongY = (tileX & 1) === 0;
      const start = tileStart(alongY ? tileY : tileX);
      const from = alongY ? y : x;
      const dir = alongY ? dirY : dirX;
      for (const t of [entered, Math.min(left, 1)]) {
        const u = (from + dir * t - start) / CELL_SIZE;
        if (!passOpening(style, u, t, height, band)) {
          return false;
        }
      }
    }
    if (left >= 1) {
      return true;
    }
    entered = left;
    if (nextX < nextY) {
      tileX += stepX;
      nextX = (edge(tileX, stepX) - x) / dirX;
    } else {
      tileY += stepY;
      nextY = (edge(tileY, stepY) - y) / dirY;
    }
  }
}

/** A rectangle of samples: from (column0, row0) up to (column1, row1). */
export interface SampleRegion {
  readonly column0: number;
  readonly row0: number;
  readonly column1: number;
  readonly row1: number;
}

function toSample(coord: number): number {
  return Math.floor(coord * LIGHT_MAP_RESOLUTION);
}

/** The samples of a light map that a light may reach. */
export function lightBounds(light: LightMap, source: PointLight): SampleRegion {
  const { centerX, centerY, radius } = source;
  return {
    column0: Math.max(0, toSample(centerX - radius)),
    row0: Math.max(0, toSample(centerY - radius)),
    column1: Math.min(light.columns, toSample(centerX + radius) + 1),
    row1: Math.min(light.rows, toSample(centerY + radius) + 1),
  };
}

/** Whether two regions have a sample in common. */
export function regionsOverlap(a: SampleRegion, b: SampleRegion): boolean {
  return (
    a.column0 < b.column1 &&
    b.column0 < a.column1 &&
    a.row0 < b.row1 &&
    b.row0 < a.row1
  );
}

/** Puts out all light in a region of a light map. */
export function clearLight(light: LightMap, region: SampleRegion): void {
  for (let row = region.row0; row < region.row1; row++) {
    const from = row * light.columns + region.column0;
    const to = row * light.columns + region.column1;
    light.data.fill(0, from, to);
    light.low.fill(0, from, to);
    light.high.fill(1, from, to);
  }
}

const scratchBand: LightBand = { low: 0, high: 1 };

/**
 * Adds a light to a light map. Where several lights reach the same
 * sample, the brightest one counts.
 */
export function addLight(
  light: LightMap,
  map: TileMap,
  source: PointLight,
): void {
  const { columns, data } = light;
  const { centerX, centerY } = source;
  const intensity = intensityFor(source.radius);
  const bounds = lightBounds(light, source);
  for (let row = bounds.row0; row < bounds.row1; row++) {
    for (let column = bounds.column0; column < bounds.column1; column++) {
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
      if (
        traceLight(map, x, y, source.x, source.y, source.height, scratchBand)
      ) {
        data[index] = falloff;
        light.low[index] = Math.max(0, scratchBand.low);
        light.high[index] = Math.min(1, scratchBand.high);
      }
    }
  }
}

/** The light of all the given sources over the whole maze. */
export function buildLightMap(
  map: TileMap,
  lights: readonly PointLight[],
): LightMap {
  const light = createLightMap(map);
  for (const source of lights) {
    addLight(light, map, source);
  }
  return light;
}

/**
 * Light (0..1) at a world position, blended between the four nearest
 * samples so that it varies smoothly; 0 outside the maze. With `height`,
 * only light that reaches that height above the floor counts.
 */
export function sampleLight(
  light: LightMap,
  x: number,
  y: number,
  height?: number,
): number {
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
  const value = (at: number): number =>
    height === undefined ||
    (height >= light.low[at] && height <= light.high[at])
      ? data[at]
      : 0;
  const top = value(index) + (value(index + 1) - value(index)) * tx;
  const bottom =
    value(index + columns) +
    (value(index + columns + 1) - value(index + columns)) * tx;
  return top + (bottom - top) * ty;
}
