import {
  DIRECTIONS,
  DX,
  DY,
  hasWall,
  North,
  opposite,
  rotate,
  type Direction,
  type Maze,
} from './maze';
import { castRay, createRayHit } from './raycaster';
import { type Rng } from './rng';
import {
  CELL_SIZE,
  cellCenter,
  PERIOD,
  tileIndexAt,
  tileStart,
  TILE_OPEN,
  type TileMap,
} from './world';

/** A torch mounted on the wall on the `dir` side of cell (x, y). */
export interface WallTorch {
  readonly x: number;
  readonly y: number;
  readonly dir: Direction;
}

/** How many cells away from its own cell a wall torch lights. */
export const WALL_TORCH_RANGE_CELLS = 2;
/**
 * Closest two torches may be, in cells along either axis. At this spacing
 * the lit areas of two torches cannot overlap.
 */
export const WALL_TORCH_SPACING = WALL_TORCH_RANGE_CELLS * 2 + 1;
const CELLS_PER_TORCH = 40;
const MAX_TORCHES = 12;
/** Random amount added to a hallway's length when ranking candidates. */
const RANK_JITTER = 1.5;
/** How far the torch stands off the wall it is mounted on. */
const MOUNT_OFFSET = 0.12;

export function wallTorchCountFor(width: number, height: number): number {
  return Math.min(MAX_TORCHES, Math.round((width * height) / CELLS_PER_TORCH));
}

/** Number of cells in the straight run through (x, y) along `dir`'s axis. */
export function hallwayLength(
  maze: Maze,
  x: number,
  y: number,
  dir: Direction,
): number {
  let length = 1;
  for (const way of [dir, opposite(dir)]) {
    let cx = x;
    let cy = y;
    while (!hasWall(maze, cx, cy, way)) {
      cx += DX[way];
      cy += DY[way];
      length++;
    }
  }
  return length;
}

interface Candidate extends WallTorch {
  readonly rank: number;
}

/**
 * Chooses where the wall torches go. Every wall is a candidate, ranked by
 * the length of the hallway it runs along (plus a little randomness), and
 * candidates are taken in order as long as they keep their distance from
 * the torches already placed.
 */
export function placeWallTorches(
  maze: Maze,
  rng: Rng,
  count = wallTorchCountFor(maze.width, maze.height),
): WallTorch[] {
  const candidates: Candidate[] = [];
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      for (const dir of DIRECTIONS) {
        const isExit = dir === North && x === maze.exit.x && y === maze.exit.y;
        if (isExit || !hasWall(maze, x, y, dir)) {
          continue;
        }
        const along = rotate(dir, 1);
        const rank = hallwayLength(maze, x, y, along) + rng() * RANK_JITTER;
        candidates.push({ x, y, dir, rank });
      }
    }
  }
  candidates.sort((a, b) => b.rank - a.rank);
  const torches: WallTorch[] = [];
  for (const { x, y, dir } of candidates) {
    if (torches.length >= count) {
      break;
    }
    const clear = torches.every(
      (torch) =>
        Math.max(Math.abs(torch.x - x), Math.abs(torch.y - y)) >=
        WALL_TORCH_SPACING,
    );
    if (clear) {
      torches.push({ x, y, dir });
    }
  }
  return torches;
}

/** World position of a point `offset` in front of the torch's wall. */
function offWall(torch: WallTorch, offset: number): { x: number; y: number } {
  const reach = CELL_SIZE / 2 - offset;
  return {
    x: cellCenter(torch.x) + DX[torch.dir] * reach,
    y: cellCenter(torch.y) + DY[torch.dir] * reach,
  };
}

/** World position of a torch's flame, just off the wall it hangs on. */
export function wallTorchPosition(torch: WallTorch): { x: number; y: number } {
  return offWall(torch, MOUNT_OFFSET);
}

/** World position where a torch's stem meets the wall. */
export function wallTorchAnchor(torch: WallTorch): { x: number; y: number } {
  return offWall(torch, 0);
}

/**
 * Precomputed light cast by the wall torches over the whole maze. A sample
 * is lit only when it has a clear line of sight to a flame, so the light
 * never passes through walls.
 */
export interface TorchLight {
  readonly columns: number;
  readonly rows: number;
  /** Light strength 0..1 per sample, row-major. */
  readonly data: Float32Array;
}

/** Light-map samples per world unit. */
export const TORCH_LIGHT_RESOLUTION = 10;
/** Light fades to nothing at the far edge of the last cell in range. */
const LIGHT_RADIUS = (WALL_TORCH_RANGE_CELLS + 1 / 2) * PERIOD;

export function buildTorchLight(
  map: TileMap,
  torches: readonly WallTorch[],
): TorchLight {
  const columns = Math.ceil(tileStart(map.width) * TORCH_LIGHT_RESOLUTION);
  const rows = Math.ceil(tileStart(map.height) * TORCH_LIGHT_RESOLUTION);
  const data = new Float32Array(columns * rows);
  const hit = createRayHit();
  for (const torch of torches) {
    const flame = wallTorchPosition(torch);
    const centerX = cellCenter(torch.x);
    const centerY = cellCenter(torch.y);
    const toSample = (coord: number): number =>
      Math.floor(coord * TORCH_LIGHT_RESOLUTION);
    const rowEnd = Math.min(rows - 1, toSample(centerY + LIGHT_RADIUS));
    const columnEnd = Math.min(columns - 1, toSample(centerX + LIGHT_RADIUS));
    for (
      let row = Math.max(0, toSample(centerY - LIGHT_RADIUS));
      row <= rowEnd;
      row++
    ) {
      for (
        let column = Math.max(0, toSample(centerX - LIGHT_RADIUS));
        column <= columnEnd;
        column++
      ) {
        const x = (column + 0.5) / TORCH_LIGHT_RESOLUTION;
        const y = (row + 0.5) / TORCH_LIGHT_RESOLUTION;
        const dx = x - centerX;
        const dy = y - centerY;
        const falloff = 1 - (dx * dx + dy * dy) / (LIGHT_RADIUS * LIGHT_RADIUS);
        const tile = tileIndexAt(y) * map.width + tileIndexAt(x);
        if (falloff <= 0 || map.tiles[tile] !== TILE_OPEN) {
          continue;
        }
        // The ray parameter reaches 1 at the flame.
        castRay(map, x, y, flame.x - x, flame.y - y, hit);
        if (hit.distance >= 1) {
          data[row * columns + column] = falloff;
        }
      }
    }
  }
  return { columns, rows, data };
}

/** Wall-torch light (0..1) at a world position; 0 outside the maze. */
export function sampleTorchLight(
  light: TorchLight,
  x: number,
  y: number,
): number {
  const column = Math.floor(x * TORCH_LIGHT_RESOLUTION);
  const row = Math.floor(y * TORCH_LIGHT_RESOLUTION);
  if (column < 0 || row < 0 || column >= light.columns || row >= light.rows) {
    return 0;
  }
  return light.data[row * light.columns + column];
}
