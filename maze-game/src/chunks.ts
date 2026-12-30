import { FULL_TURN } from './math';
import { STAIR_CELLS, stairCell, type Stairway } from './floors';
import { walkRay } from './raycaster';
import { CELL_SIZE, cellCenter, PERIOD, type TileMap } from './world';

/**
 * The maze is drawn in square chunks, so that the parts of it that cannot
 * be seen from where the player stands need not be drawn at all. Without
 * that, the work of drawing a frame grows with the size of the maze: every
 * wall in the direction the player faces is drawn, however many others
 * stand in front of it.
 */

/** Cells along each side of a chunk. */
export const CHUNK_CELLS = 4;
const TILES_PER_CELL = 2;

export interface ChunkGrid {
  readonly columns: number;
  readonly rows: number;
}

/** A rectangle of tiles: from (x0, y0) up to but not including (x1, y1). */
export interface TileRegion {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** The chunks that cover a map. */
export function chunkGridFor(map: TileMap): ChunkGrid {
  // The last tile along each axis is the outer wall, past the last cell.
  const along = (tiles: number): number =>
    Math.floor((tiles - 1) / TILES_PER_CELL / CHUNK_CELLS) + 1;
  return { columns: along(map.width), rows: along(map.height) };
}

/** Every tile of a map. */
export function wholeMap(map: TileMap): TileRegion {
  return { x0: 0, y0: 0, x1: map.width, y1: map.height };
}

function chunkAlong(tile: number): number {
  return Math.floor(tile / TILES_PER_CELL / CHUNK_CELLS);
}

/** The chunk a tile is in. */
export function chunkOfTile(
  grid: ChunkGrid,
  tileX: number,
  tileY: number,
): number {
  return chunkAlong(tileY) * grid.columns + chunkAlong(tileX);
}

/** The chunk a cell is in. */
export function chunkOfCell(grid: ChunkGrid, x: number, y: number): number {
  return chunkOfTile(grid, x * TILES_PER_CELL + 1, y * TILES_PER_CELL + 1);
}

/** The chunk a world position is in; the nearest one, outside the maze. */
export function chunkAtWorld(grid: ChunkGrid, x: number, z: number): number {
  const along = (coord: number, count: number): number =>
    Math.min(
      count - 1,
      Math.max(0, Math.floor(coord / (CHUNK_CELLS * PERIOD))),
    );
  return along(z, grid.rows) * grid.columns + along(x, grid.columns);
}

/** The tiles of a chunk. */
export function chunkRegion(
  grid: ChunkGrid,
  map: TileMap,
  chunk: number,
): TileRegion {
  const span = CHUNK_CELLS * TILES_PER_CELL;
  const x0 = (chunk % grid.columns) * span;
  const y0 = Math.floor(chunk / grid.columns) * span;
  return {
    x0,
    y0,
    x1: Math.min(map.width, x0 + span),
    y1: Math.min(map.height, y0 + span),
  };
}

/** World position of the middle of a chunk, on the map. */
export function chunkCenter(
  grid: ChunkGrid,
  chunk: number,
): { x: number; z: number } {
  const size = CHUNK_CELLS * PERIOD;
  return {
    x: ((chunk % grid.columns) + 1 / 2) * size,
    z: (Math.floor(chunk / grid.columns) + 1 / 2) * size,
  };
}

/** Whether a tile is in a region. */
export function inRegion(region: TileRegion, x: number, y: number): boolean {
  return x >= region.x0 && y >= region.y0 && x < region.x1 && y < region.y1;
}

/** Directions in which lines of sight are followed from each point. */
const SIGHT_RAYS = 1024;
/**
 * The points of a cell that lines of sight are followed from, as offsets
 * from its middle: the middle, and close to its sides and corners. The
 * camera is never farther from the middle of its cell than this.
 */
const SIGHT_REACH = 0.45 * CELL_SIZE;
const SIGHT_OFFSETS = [-SIGHT_REACH, 0, SIGHT_REACH];

/**
 * Which chunks of a floor can be seen from each of its cells. Worked out
 * for a cell when first asked for, and kept.
 */
export class SightMap {
  private readonly known = new Map<number, Uint8Array>();
  private readonly cellsAcross: number;
  private readonly cellsDown: number;

  constructor(
    private readonly map: TileMap,
    readonly grid: ChunkGrid,
  ) {
    this.cellsAcross = (map.width - 1) / TILES_PER_CELL;
    this.cellsDown = (map.height - 1) / TILES_PER_CELL;
  }

  /**
   * For each chunk, 1 if any of it may be in view from somewhere in the
   * cell: that is, if a line of sight from the cell enters it or ends at a
   * wall in it. The chunks around the cell's own always count.
   */
  from(cellX: number, cellY: number): Uint8Array {
    const x = Math.min(this.cellsAcross - 1, Math.max(0, cellX));
    const y = Math.min(this.cellsDown - 1, Math.max(0, cellY));
    const key = y * this.cellsAcross + x;
    let seen = this.known.get(key);
    if (seen === undefined) {
      seen = this.look(x, y);
      this.known.set(key, seen);
    }
    return seen;
  }

  private look(cellX: number, cellY: number): Uint8Array {
    const { grid, map } = this;
    const seen = new Uint8Array(grid.columns * grid.rows);
    const home = chunkOfCell(grid, cellX, cellY);
    const homeColumn = home % grid.columns;
    const homeRow = Math.floor(home / grid.columns);
    for (let row = homeRow - 1; row <= homeRow + 1; row++) {
      for (let column = homeColumn - 1; column <= homeColumn + 1; column++) {
        if (
          row >= 0 &&
          column >= 0 &&
          row < grid.rows &&
          column < grid.columns
        ) {
          seen[row * grid.columns + column] = 1;
        }
      }
    }
    const mark = (tile: number): void => {
      seen[chunkOfTile(grid, tile % map.width, Math.floor(tile / map.width))] =
        1;
    };
    for (const offsetY of SIGHT_OFFSETS) {
      for (const offsetX of SIGHT_OFFSETS) {
        const originX = cellCenter(cellX) + offsetX;
        const originY = cellCenter(cellY) + offsetY;
        for (let ray = 0; ray < SIGHT_RAYS; ray++) {
          const angle = (ray / SIGHT_RAYS) * FULL_TURN;
          walkRay(
            map,
            originX,
            originY,
            Math.cos(angle),
            Math.sin(angle),
            mark,
          );
        }
      }
    }
    return seen;
  }
}

/** Adds the chunks of `more` to `seen`. */
function mergeSeen(seen: Uint8Array, more: Uint8Array): void {
  for (let chunk = 0; chunk < seen.length; chunk++) {
    seen[chunk] |= more[chunk];
  }
}

/** Marks in `seen` the chunks that may be in view from a cell. */
export function markSeenFrom(
  seen: Uint8Array,
  sight: SightMap,
  cellX: number,
  cellY: number,
): void {
  mergeSeen(seen, sight.from(cellX, cellY));
}

/**
 * Marks in `seen` the chunks of a floor that may be in view from the other
 * floor through the given stairways. Whatever is seen of it is seen
 * through the cells of a stairway, which are the same on both floors, so
 * it is in view from one of those cells.
 */
export function markSeenThroughStairs(
  seen: Uint8Array,
  sight: SightMap,
  stairs: readonly Stairway[],
): void {
  for (const stair of stairs) {
    for (let step = 1; step <= STAIR_CELLS; step++) {
      const cell = stairCell(stair, step);
      mergeSeen(seen, sight.from(cell.x, cell.y));
    }
  }
}
