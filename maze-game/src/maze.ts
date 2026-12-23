import { randomInt, shuffle, type Rng } from './rng';

/** Compass directions. North is toward row 0 (the top of the board). */
export const North = 0;
export const East = 1;
export const South = 2;
export const West = 3;
export type Direction = typeof North | typeof East | typeof South | typeof West;

export const DIRECTIONS: readonly Direction[] = [North, East, South, West];
/** Column delta for each direction. */
export const DX: readonly number[] = [0, 1, 0, -1];
/** Row delta for each direction. */
export const DY: readonly number[] = [-1, 0, 1, 0];

/** The sides of a cell: one in each direction. */
export const SIDES = DIRECTIONS.length;
/** The `walls` of a cell with a wall on every side. */
export const ALL_WALLS = 0b1111;

export interface Cell {
  readonly x: number;
  readonly y: number;
}

export interface Maze {
  readonly width: number;
  readonly height: number;
  /** Per-cell bitmask; bit `1 << direction` is set when that side is walled. */
  readonly walls: Uint8Array;
  /**
   * Starting cell, always on the bottom row; NOWHERE on a floor the player
   * does not start on.
   */
  readonly start: Cell;
  /**
   * Exit cell, always on the top row. The way out is through its north
   * side. NOWHERE on a floor without the exit.
   */
  readonly exit: Cell;
  /**
   * 1 for every cell that is part of a stairway (see floors.ts): a
   * corridor of two such cells, with nothing in it but the stairs.
   */
  readonly shaft?: Uint8Array;
}

/** Where the start or the exit is on a floor that does not have it. */
export const NOWHERE: Cell = { x: -1, y: -1 };

/** Whether a start or an exit is on its board. */
export function isPlaced(cell: Cell): boolean {
  return cell.x >= 0 && cell.y >= 0;
}

/** Whether a cell is part of a stairway. */
export function isShaft(maze: Maze, x: number, y: number): boolean {
  return maze.shaft !== undefined && maze.shaft[y * maze.width + x] !== 0;
}

export function opposite(dir: Direction): Direction {
  return ((dir + 2) % SIDES) as Direction;
}

/** Rotates a direction by a number of clockwise quarter turns (may be negative). */
export function rotate(dir: Direction, quarterTurns: number): Direction {
  return ((((dir + quarterTurns) % SIDES) + SIDES) % SIDES) as Direction;
}

export function cellIndex(maze: Maze, x: number, y: number): number {
  return y * maze.width + x;
}

/**
 * Index of a side of a cell in an array with one entry per side, such as
 * those of `Decor`.
 */
export function sideIndex(
  maze: Maze,
  x: number,
  y: number,
  dir: number,
): number {
  return cellIndex(maze, x, y) * SIDES + dir;
}

export function inBounds(maze: Maze, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < maze.width && y < maze.height;
}

export function hasWall(
  maze: Maze,
  x: number,
  y: number,
  dir: Direction,
): boolean {
  return (maze.walls[cellIndex(maze, x, y)] & (1 << dir)) !== 0;
}

/** Takes out the wall between a cell and the one on its `dir` side. */
export function openWall(
  maze: Maze,
  x: number,
  y: number,
  dir: Direction,
): void {
  maze.walls[cellIndex(maze, x, y)] &= ~(1 << dir);
  maze.walls[cellIndex(maze, x + DX[dir], y + DY[dir])] &= ~(
    1 << opposite(dir)
  );
}

/** True when stepping in `dir` from the given cell leaves the maze. */
export function isExitMove(
  maze: Maze,
  x: number,
  y: number,
  dir: Direction,
): boolean {
  return dir === North && x === maze.exit.x && y === maze.exit.y;
}

/**
 * Where a maze is carved on from, among the `count` cells that may still
 * have a way out of them, in the order they were reached. That is the one
 * reached last, as in a depth-first backtracker, until `run` cells have
 * been carved one after the other: then the passage has reached
 * `maxPath`, and one of the cells is picked at random to branch from.
 */
export function carveFrom(
  count: number,
  run: number,
  maxPath: number,
  rng: Rng,
): number {
  return run >= maxPath ? randomInt(rng, count) : count - 1;
}

/**
 * Generates a perfect maze (exactly one path between any two cells) using an
 * iterative depth-first backtracker. A passage that has grown `maxPath`
 * cells without a dead end is left where it is, and carving goes on from
 * a cell picked at random among those already reached: the smaller
 * `maxPath`, the shorter the passages and the more often they branch.
 */
export function generateMaze(
  width: number,
  height: number,
  rng: Rng,
  maxPath = Infinity,
): Maze {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1
  ) {
    throw new RangeError(`Invalid maze size: ${width}x${height}`);
  }
  const walls = new Uint8Array(width * height).fill(ALL_WALLS);
  const visited = new Uint8Array(width * height);
  const first = randomInt(rng, width * height);
  const active: number[] = [first];
  visited[first] = 1;
  let run = 0;

  while (active.length > 0) {
    const at = carveFrom(active.length, run, maxPath, rng);
    if (at !== active.length - 1) {
      run = 0;
    }
    const current = active[at];
    const x = current % width;
    const y = Math.floor(current / width);
    let carved = false;
    for (const dir of shuffle(rng, [...DIRECTIONS])) {
      const nx = x + DX[dir];
      const ny = y + DY[dir];
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
        continue;
      }
      const next = ny * width + nx;
      if (visited[next] !== 0) {
        continue;
      }
      walls[current] &= ~(1 << dir);
      walls[next] &= ~(1 << opposite(dir));
      visited[next] = 1;
      active.push(next);
      run++;
      carved = true;
      break;
    }
    if (!carved) {
      active.splice(at, 1);
      run = 0;
    }
  }

  return {
    width,
    height,
    walls,
    start: { x: randomInt(rng, width), y: height - 1 },
    exit: { x: randomInt(rng, width), y: 0 },
  };
}

/** Cells with exactly one open side. */
export function deadEnds(maze: Maze): Cell[] {
  const result: Cell[] = [];
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      const open = DIRECTIONS.filter((dir) => !hasWall(maze, x, y, dir)).length;
      if (open === 1) {
        result.push({ x, y });
      }
    }
  }
  return result;
}
