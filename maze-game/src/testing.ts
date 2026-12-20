import {
  cellIndex,
  DX,
  DY,
  opposite,
  type Cell,
  type Direction,
  type Maze,
} from './maze';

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
