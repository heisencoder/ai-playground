import {
  ALL_WALLS,
  DIRECTIONS,
  DX,
  DY,
  NOWHERE,
  opposite,
  type Direction,
  type Maze,
} from './maze';
import { settleEnds } from './endview';
import { randomInt, type Rng } from './rng';
import { Walks } from './walks';
import { carveFitting, chooseEnds, medianWayOut } from './wayout';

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

/** Share of the time that a passage goes straight on without a random pick. */
export const STRAIGHT_SHARE = 0.5;

/**
 * Which of the `ways` that are open from a cell a passage takes. If one of
 * them goes on in the direction `ahead` that the cell was entered in, it is
 * taken for `STRAIGHT_SHARE` of the time. The rest of the time, any of them
 * is picked at random, the one straight on included. `ahead` is undefined for
 * the cell that carving starts from. The result is undefined where no way is
 * open.
 */
export function chooseWay<T extends { readonly dir: Direction }>(
  ways: readonly T[],
  ahead: Direction | undefined,
  rng: Rng,
): T | undefined {
  const straight = ways.find(({ dir }) => dir === ahead);
  if (straight !== undefined && rng() < STRAIGHT_SHARE) {
    return straight;
  }
  return ways[randomInt(rng, ways.length)];
}

/**
 * Carves a perfect maze (exactly one path between any two cells) using an
 * iterative depth-first backtracker. A passage that has grown `maxPath`
 * cells without a dead end is left where it is, and carving goes on from
 * a cell picked at random among those already reached: the smaller
 * `maxPath`, the shorter the passages and the more often they branch. Which
 * way a passage goes from a cell is up to chooseWay.
 */
function carveWalls(
  width: number,
  height: number,
  rng: Rng,
  maxPath: number,
): Uint8Array {
  const walls = new Uint8Array(width * height).fill(ALL_WALLS);
  const visited = new Uint8Array(width * height);
  const first = randomInt(rng, width * height);
  const active: number[] = [first];
  visited[first] = 1;
  /** The direction in which each cell was entered. */
  const headings = new Map<number, Direction>();
  let run = 0;

  while (active.length > 0) {
    const at = carveFrom(active.length, run, maxPath, rng);
    if (at !== active.length - 1) {
      run = 0;
    }
    const current = active[at];
    const x = current % width;
    const y = Math.floor(current / width);
    const ways = DIRECTIONS.flatMap((dir) => {
      const nx = x + DX[dir];
      const ny = y + DY[dir];
      const next = ny * width + nx;
      return nx < 0 ||
        ny < 0 ||
        nx >= width ||
        ny >= height ||
        visited[next] !== 0
        ? []
        : [{ next, dir }];
    });
    const way = chooseWay(ways, headings.get(current), rng);
    if (way === undefined) {
      active.splice(at, 1);
      run = 0;
      continue;
    }
    const { next, dir } = way;
    walls[current] &= ~(1 << dir);
    walls[next] &= ~(1 << opposite(dir));
    visited[next] = 1;
    headings.set(next, dir);
    active.push(next);
    run++;
  }

  return walls;
}

/**
 * Generates a perfect maze: see carveWalls. The way from its start to its
 * exit is about as long as the median for its size and `maxPath`: see
 * chooseEnds and carveFitting. It has no dead areas: see settleEnds.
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
  const median = medianWayOut(width, height, 1, maxPath);
  const { mazes } = carveFitting(() => {
    const walls = carveWalls(width, height, rng, maxPath);
    const maze: Maze = { width, height, walls, start: NOWHERE, exit: NOWHERE };
    const walks = new Walks([maze]);
    const row = (y: number): number[] =>
      Array.from({ length: width }, (_, x) => walks.place(0, x, y));
    const ends = chooseEnds(walks, row(height - 1), row(0), median, rng);
    const walksOf = (mazes: readonly Maze[]): Walks => new Walks(mazes);
    return { ends, ...settleEnds([maze], walksOf, ends, rng) };
  });
  return mazes[0];
}
