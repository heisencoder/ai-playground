import { cellIndex, East, hasWall, isPlaced, South, type Maze } from './maze';

/**
 * World geometry. The maze is laid out on a non-uniform tile grid: even tile
 * indices are thin wall slabs, odd tile indices are walkable cells.
 */
/** Half the length of a brick: see bricks.ts. */
export const WALL_THICKNESS = 0.125;
export const CELL_SIZE = 1;
export const PERIOD = WALL_THICKNESS + CELL_SIZE;

export const TILE_OPEN = 0;
export const TILE_WALL = 1;
export const TILE_EXIT = 2;
/** A wall with a barred opening: it stops the player, but not light. */
export const TILE_GRILLE = 3;

/** Whether light passes through a tile of this kind. */
export function letsLightThrough(kind: number): boolean {
  return kind === TILE_OPEN || kind === TILE_GRILLE;
}

export interface TileMap {
  readonly width: number;
  readonly height: number;
  readonly tiles: Uint8Array;
  /**
   * The style of the doorway or barred opening in each tile (see
   * doorframe.ts), 0 where there is none. Light passes such a tile only
   * through its opening.
   */
  readonly openings?: Uint8Array;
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

/**
 * Expands the cell/wall model into a solid-tile grid for ray casting.
 * `grilles` (see Decor.grilles) says which walls have barred openings, and
 * `doors` (see Decor.doors) which openings have doorways.
 */
export function buildTileMap(
  maze: Maze,
  grilles?: Uint8Array,
  doors?: Uint8Array,
): TileMap {
  const width = maze.width * 2 + 1;
  const height = maze.height * 2 + 1;
  const tiles = new Uint8Array(width * height).fill(TILE_WALL);
  const openings = new Uint8Array(width * height);
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      const tx = x * 2 + 1;
      const ty = y * 2 + 1;
      tiles[ty * width + tx] = TILE_OPEN;
      const sides = cellIndex(maze, x, y) * 4;
      for (const [dir, tile] of [
        [East, ty * width + tx + 1],
        [South, (ty + 1) * width + tx],
      ] as const) {
        if (!hasWall(maze, x, y, dir)) {
          tiles[tile] = TILE_OPEN;
          openings[tile] = doors?.[sides + dir] ?? 0;
        } else if (grilles && grilles[sides + dir] !== 0) {
          tiles[tile] = TILE_GRILLE;
          openings[tile] = grilles[sides + dir];
        }
      }
    }
  }
  if (isPlaced(maze.exit)) {
    tiles[maze.exit.x * 2 + 1] = TILE_EXIT;
  }
  return { width, height, tiles, openings };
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
