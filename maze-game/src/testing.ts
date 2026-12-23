import { emptyDecor, type Decor } from './decor';
import {
  createFloor,
  createGameFromFloors,
  type GameConfig,
  type GameState,
} from './game';
import { LIGHT_MAP_RESOLUTION, type LightMap } from './lightmap';
import {
  cellIndex,
  DIRECTIONS,
  DX,
  DY,
  hasWall,
  opposite,
  type Cell,
  type Direction,
  type Maze,
} from './maze';
import type { WallTorch } from './walltorch';

/** Helpers for the tests: nothing here is part of the game. */

const ALL_WALLS = 0b1111;

/** An opening in the wall on the `dir` side of cell (x, y). */
export type Opening = readonly [x: number, y: number, dir: Direction];

/** Test helper: builds a maze that is fully walled except for `openings`. */
export function buildMaze(
  width: number,
  height: number,
  openings: readonly Opening[],
  start: Cell,
  exit: Cell,
): Maze {
  const walls = new Uint8Array(width * height).fill(ALL_WALLS);
  const maze: Maze = { width, height, walls, start, exit };
  for (const [x, y, dir] of openings) {
    walls[cellIndex(maze, x, y)] &= ~(1 << dir);
    walls[cellIndex(maze, x + DX[dir], y + DY[dir])] &= ~(1 << opposite(dir));
  }
  return maze;
}

/** The initial state of a game on one floor, for a given maze. */
export function createGameFromMaze(
  config: GameConfig,
  maze: Maze,
  gems: Set<number>,
  wallTorches: readonly WallTorch[] = [],
  decor: Decor = emptyDecor(maze),
): GameState {
  return createGameFromFloors(
    config,
    [createFloor(maze, gems, wallTorches, decor)],
    [],
  );
}

/**
 * Number of steps on the shortest route between two cells, or -1 when
 * unreachable.
 */
export function shortestPathLength(maze: Maze, from: Cell, to: Cell): number {
  const distance = new Int32Array(maze.width * maze.height).fill(-1);
  const queue: number[] = [cellIndex(maze, from.x, from.y)];
  distance[queue[0]] = 0;
  const target = cellIndex(maze, to.x, to.y);
  // The queue grows while it is iterated; for-of visits appended items too.
  for (const current of queue) {
    if (current === target) {
      return distance[current];
    }
    const x = current % maze.width;
    const y = Math.floor(current / maze.width);
    for (const dir of DIRECTIONS) {
      if (hasWall(maze, x, y, dir)) {
        continue;
      }
      const next = cellIndex(maze, x + DX[dir], y + DY[dir]);
      if (distance[next] === -1) {
        distance[next] = distance[current] + 1;
        queue.push(next);
      }
    }
  }
  return -1;
}

/**
 * Light (0..1) at a world position, blended between the four nearest
 * samples as the shaders blend it, so that it varies smoothly; 0 outside the maze. With `height`,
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
