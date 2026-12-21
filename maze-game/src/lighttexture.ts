import { LIGHT_RESOLUTION, type ExitLight } from './exitlight';
import { LIGHT_MAP_RESOLUTION, type LightMap } from './lightmap';
import { tileIndexAt, tileStart, TILE_OPEN, type TileMap } from './world';

/**
 * The fixed lights of a maze packed into one RGBA image for the shaders, one
 * light per channel, covering the whole maze at the light-map resolution.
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
  };
}

/**
 * Writes a light map into one channel of the image.
 *
 * Light maps are dark inside walls. The shaders blend between neighboring
 * samples, which would darken every surface where it meets a wall, so each
 * sample inside a wall takes the brightest value next to it. A wall is
 * several samples thick, so light never crosses to its far side.
 */
export function writeLightChannel(
  image: LightImage,
  channel: number,
  light: LightMap,
  map: TileMap,
): void {
  const { columns, rows, data } = image;
  const tileOfColumn = new Int32Array(columns);
  for (let column = 0; column < columns; column++) {
    tileOfColumn[column] = tileIndexAt((column + 0.5) / LIGHT_MAP_RESOLUTION);
  }
  for (let row = 0; row < rows; row++) {
    const tileRow = tileIndexAt((row + 0.5) / LIGHT_MAP_RESOLUTION);
    for (let column = 0; column < columns; column++) {
      const index = row * columns + column;
      let value = light.data[index];
      const tile = tileRow * map.width + tileOfColumn[column];
      if (map.tiles[tile] !== TILE_OPEN) {
        const rowEnd = Math.min(rows - 1, row + 1);
        const columnEnd = Math.min(columns - 1, column + 1);
        for (let y = Math.max(0, row - 1); y <= rowEnd; y++) {
          for (let x = Math.max(0, column - 1); x <= columnEnd; x++) {
            value = Math.max(value, light.data[y * columns + x]);
          }
        }
      }
      data[index * LIGHT_CHANNELS + channel] = Math.round(
        Math.min(1, Math.max(0, value)) * BYTE_MAX,
      );
    }
  }
}

/** The exit portal's glow as a light map over the whole maze. */
export function exitLightMap(exit: ExitLight, image: LightImage): LightMap {
  const { columns, rows } = image;
  const data = new Float32Array(columns * rows);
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
        data[row * columns + column] =
          exit.data[exitRow * exit.columns + exitColumn];
      }
    }
  }
  return { columns, rows, data };
}
