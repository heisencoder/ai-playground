import { cellIndex, East, hasWall, South, type Maze } from './maze';

/**
 * World geometry. The maze is laid out on a non-uniform tile grid: even tile
 * indices are thin wall slabs, odd tile indices are walkable cells.
 */
export const WALL_THICKNESS = 0.2;
export const CELL_SIZE = 1;
export const PERIOD = WALL_THICKNESS + CELL_SIZE;

export const TILE_OPEN = 0;
export const TILE_WALL = 1;
export const TILE_EXIT = 2;

export interface TileMap {
  readonly width: number;
  readonly height: number;
  readonly tiles: Uint8Array;
  /**
   * Doorway style of each tile, 0 for none. Doorway tiles are open: they do
   * not stop rays, light or the player, and only change how the opening is
   * drawn.
   */
  readonly doors: Uint8Array;
}

/** World coordinate where tile `index` begins. */
export function tileStart(index: number): number {
  return (index >> 1) * PERIOD + (index & 1) * WALL_THICKNESS;
}

/** World coordinate where tile `index` ends. */
export function tileEnd(index: number): number {
  return tileStart(index + 1);
}

/** Tile index containing the world coordinate. */
export function tileIndexAt(coord: number): number {
  const period = Math.floor(coord / PERIOD);
  const within = coord - period * PERIOD;
  return period * 2 + (within < WALL_THICKNESS ? 0 : 1);
}

/** World coordinate of the center of cell `cell` along one axis. */
export function cellCenter(cell: number): number {
  return cell * PERIOD + WALL_THICKNESS + CELL_SIZE / 2;
}

/** Fractional cell coordinate (cell center = n + 0.5) of a world coordinate. */
export function worldToCell(coord: number): number {
  return (coord - WALL_THICKNESS - CELL_SIZE / 2) / PERIOD + 1 / 2;
}

/** Expands the cell/wall model into a solid-tile grid for ray casting. */
export function buildTileMap(
  maze: Maze,
  doorStyles: Uint8Array | null = null,
): TileMap {
  const width = maze.width * 2 + 1;
  const height = maze.height * 2 + 1;
  const tiles = new Uint8Array(width * height).fill(TILE_WALL);
  const doors = new Uint8Array(width * height);
  const doorAt = (x: number, y: number, dir: number): number =>
    doorStyles === null ? 0 : doorStyles[cellIndex(maze, x, y) * 4 + dir];
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      const tx = x * 2 + 1;
      const ty = y * 2 + 1;
      tiles[ty * width + tx] = TILE_OPEN;
      if (!hasWall(maze, x, y, East)) {
        tiles[ty * width + tx + 1] = TILE_OPEN;
        doors[ty * width + tx + 1] = doorAt(x, y, East);
      }
      if (!hasWall(maze, x, y, South)) {
        tiles[(ty + 1) * width + tx] = TILE_OPEN;
        doors[(ty + 1) * width + tx] = doorAt(x, y, South);
      }
    }
  }
  tiles[maze.exit.x * 2 + 1] = TILE_EXIT;
  return { width, height, tiles, doors };
}

/** Looks up which maze cell (if any) a world position falls in; -1 if none. */
export function cellAtWorld(maze: Maze, wx: number, wy: number): number {
  const cx = Math.floor(wx / PERIOD);
  const cy = Math.floor(wy / PERIOD);
  if (cx < 0 || cy < 0 || cx >= maze.width || cy >= maze.height) {
    return -1;
  }
  return cellIndex(maze, cx, cy);
}
