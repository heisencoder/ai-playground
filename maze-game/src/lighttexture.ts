import { LIGHT_RESOLUTION, type ExitLight } from './exitlight';
import {
  LIGHT_MAP_RESOLUTION,
  type LightMap,
  type SampleRegion,
} from './lightmap';
import { tileIndexAt, tileStart, TILE_OPEN, type TileMap } from './world';

/**
 * The fixed lights of a maze packed into one RGBA image for the shaders, one
 * light per channel, covering the whole maze at the light-map resolution.
 * Two more images of the same layout hold the heights between which each
 * light reaches each sample: see LightMap.
 */
export const CHANNEL_WALL_TORCH = 0;
export const CHANNEL_GEM = 1;
export const CHANNEL_MOSS = 2;
export const CHANNEL_EXIT = 3;
export const LIGHT_CHANNELS = 4;

const BYTE_MAX = 255;

export interface LightImage {
  readonly columns: number;
  readonly rows: number;
  /** World size of the area the image covers. */
  readonly worldWidth: number;
  readonly worldHeight: number;
  /** RGBA bytes, row-major. */
  readonly data: Uint8Array;
  /** Lowest and highest lit height per light, 0..255 for floor..ceiling. */
  readonly low: Uint8Array;
  readonly high: Uint8Array;
}

export function createLightImage(map: TileMap): LightImage {
  const columns = Math.ceil(tileStart(map.width) * LIGHT_MAP_RESOLUTION);
  const rows = Math.ceil(tileStart(map.height) * LIGHT_MAP_RESOLUTION);
  return {
    columns,
    rows,
    worldWidth: columns / LIGHT_MAP_RESOLUTION,
    worldHeight: rows / LIGHT_MAP_RESOLUTION,
    data: new Uint8Array(columns * rows * LIGHT_CHANNELS),
    low: new Uint8Array(columns * rows * LIGHT_CHANNELS),
    high: new Uint8Array(columns * rows * LIGHT_CHANNELS).fill(BYTE_MAX),
  };
}

/**
 * Writes a light map into one channel of the image.
 *
 * Light maps are dark inside walls. The shaders blend between neighboring
 * samples, which would darken every surface where it meets a wall, so each
 * sample inside a wall takes the brightest value next to it. A wall is
 * several samples thick, so light never crosses to its far side. The
 * heights it reaches come from the same neighbor. A sample in the open
 * that is as bright counts as well, so that the face of a wall with an
 * opening is lit over its whole height right next to a light, and not
 * only at the heights of the opening.
 *
 * A dark sample takes the heights of the brightest sample next to it, so
 * that blending toward it dims the light without changing its shape.
 *
 * With `region`, only those samples of the image are written: enough when
 * the light map has changed nowhere but inside `region` drawn in by one
 * sample all around (see `grown`).
 */
export function writeLightChannel(
  image: LightImage,
  channel: number,
  light: LightMap,
  map: TileMap,
  region: SampleRegion = {
    column0: 0,
    row0: 0,
    column1: image.columns,
    row1: image.rows,
  },
): void {
  const { columns, rows, data } = image;
  const toByte = (value: number): number =>
    Math.round(Math.min(1, Math.max(0, value)) * BYTE_MAX);
  const tileOfColumn = new Int32Array(columns);
  for (let column = 0; column < columns; column++) {
    tileOfColumn[column] = tileIndexAt((column + 0.5) / LIGHT_MAP_RESOLUTION);
  }
  const tileOfRow = new Int32Array(rows);
  for (let row = 0; row < rows; row++) {
    tileOfRow[row] = tileIndexAt((row + 0.5) / LIGHT_MAP_RESOLUTION);
  }
  for (let row = region.row0; row < region.row1; row++) {
    const tileRow = tileOfRow[row];
    for (let column = region.column0; column < region.column1; column++) {
      const index = row * columns + column;
      let value = light.data[index];
      let from = index;
      const tile = tileRow * map.width + tileOfColumn[column];
      const inWall = map.tiles[tile] !== TILE_OPEN;
      if (inWall || value === 0) {
        let best = value;
        let fromOpen = !inWall;
        const rowEnd = Math.min(rows - 1, row + 1);
        const columnEnd = Math.min(columns - 1, column + 1);
        for (let y = Math.max(0, row - 1); y <= rowEnd; y++) {
          for (let x = Math.max(0, column - 1); x <= columnEnd; x++) {
            const at = y * columns + x;
            const level = light.data[at];
            // Most samples are dark, and so are those around them.
            if (level === 0 || level < best) {
              continue;
            }
            // Close to a light every sample is at full strength: then
            // one in the open still counts as brighter than one in a
            // wall, whose heights are those of the opening it is in.
            const open =
              map.tiles[tileOfRow[y] * map.width + tileOfColumn[x]] ===
              TILE_OPEN;
            if (level > best || (open && !fromOpen)) {
              best = level;
              from = at;
              fromOpen = open;
            }
          }
        }
        if (inWall) {
          value = best;
        }
      }
      const texel = index * LIGHT_CHANNELS + channel;
      data[texel] = toByte(value);
      image.low[texel] = toByte(light.low[from]);
      image.high[texel] = toByte(light.high[from]);
    }
  }
}

/**
 * A region made larger by one sample all around, within the image: a
 * sample of the image depends on the light map that far away.
 */
export function grown(region: SampleRegion, image: LightImage): SampleRegion {
  return {
    column0: Math.max(0, region.column0 - 1),
    row0: Math.max(0, region.row0 - 1),
    column1: Math.min(image.columns, region.column1 + 1),
    row1: Math.min(image.rows, region.row1 + 1),
  };
}

/** The exit portal's glow as a light map over the whole maze. */
export function exitLightMap(exit: ExitLight, image: LightImage): LightMap {
  const { columns, rows } = image;
  const data = new Float32Array(columns * rows);
  const low = new Float32Array(columns * rows);
  const high = new Float32Array(columns * rows).fill(1);
  const scale = LIGHT_MAP_RESOLUTION / LIGHT_RESOLUTION;
  const left = Math.round(exit.originX * LIGHT_MAP_RESOLUTION);
  const top = Math.round(exit.originY * LIGHT_MAP_RESOLUTION);
  for (let row = 0; row < rows; row++) {
    const exitRow = Math.floor((row - top) / scale);
    if (exitRow < 0 || exitRow >= exit.rows) {
      continue;
    }
    for (let column = 0; column < columns; column++) {
      const exitColumn = Math.floor((column - left) / scale);
      if (exitColumn >= 0 && exitColumn < exit.columns) {
        const from = exitRow * exit.columns + exitColumn;
        data[row * columns + column] = exit.data[from];
        low[row * columns + column] = exit.low[from];
        high[row * columns + column] = exit.high[from];
      }
    }
  }
  return { columns, rows, data, low, high };
}
