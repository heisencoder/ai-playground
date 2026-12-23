import { sideIndex, East, hasWall, isPlaced, South, type Maze } from './maze';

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

/** Index of the tile of a cell, along either axis. */
export function tileOfCell(cell: number): number {
  return cell * 2 + 1;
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
  const width = tileOfCell(maze.width);
  const height = tileOfCell(maze.height);
  const tiles = new Uint8Array(width * height).fill(TILE_WALL);
  const openings = new Uint8Array(width * height);
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      const tx = tileOfCell(x);
      const ty = tileOfCell(y);
      tiles[ty * width + tx] = TILE_OPEN;
      const sides = sideIndex(maze, x, y, 0);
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
  // A post that no wall runs into is not there: the middle of a room.
  for (let ty = 2; ty < height - 1; ty += 2) {
    for (let tx = 2; tx < width - 1; tx += 2) {
      const post = ty * width + tx;
      const around = [post - 1, post + 1, post - width, post + width];
      if (around.every((tile) => tiles[tile] === TILE_OPEN)) {
        tiles[post] = TILE_OPEN;
      }
    }
  }
  if (isPlaced(maze.exit)) {
    tiles[tileOfCell(maze.exit.x)] = TILE_EXIT;
  }
  return { width, height, tiles, openings };
}
