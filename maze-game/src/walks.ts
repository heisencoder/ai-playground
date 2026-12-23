import {
  cellIndex,
  DIRECTIONS,
  DX,
  DY,
  hasWall,
  inBounds,
  opposite,
  type Cell,
  type Direction,
  type Maze,
} from './maze';
import { randomInt, type Rng } from './rng';

/** Steps from a place to every place, -1 where there is no way. */
export type Distances = Int32Array;

/**
 * The maze of all floors as places and the ways between them. A place is
 * a cell on a floor: number `floor * cells + cell`. `floorAfter` says which
 * floor a step into a cell leads to, from the floor it is taken on.
 */
export class Walks {
  readonly cells: number;
  readonly count: number;
  /** For each place, the places one step away: four slots, -1 for none. */
  private readonly next: Int32Array;

  constructor(
    private readonly mazes: readonly Maze[],
    floorAfter: (x: number, y: number, floor: number) => number = (
      _x,
      _y,
      floor,
    ) => floor,
  ) {
    const [{ width, height }] = mazes;
    this.cells = width * height;
    this.count = this.cells * mazes.length;
    this.next = new Int32Array(this.count * DIRECTIONS.length).fill(-1);
    mazes.forEach((maze, floor) => {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          for (const dir of DIRECTIONS) {
            const toX = x + DX[dir];
            const toY = y + DY[dir];
            if (hasWall(maze, x, y, dir) || !inBounds(maze, toX, toY)) {
              continue;
            }
            const toFloor = floorAfter(toX, toY, floor);
            this.next[this.place(floor, x, y) * DIRECTIONS.length + dir] =
              this.place(toFloor, toX, toY);
          }
        }
      }
    });
  }

  place(floor: number, x: number, y: number): number {
    return floor * this.cells + cellIndex(this.mazes[floor], x, y);
  }

  /** The floor that a place is on. */
  floorAt(place: number): number {
    return Math.floor(place / this.cells);
  }

  /** The cell that a place is, on its floor. */
  cellAt(place: number): Cell {
    const { width } = this.mazes[0];
    const cell = place % this.cells;
    return { x: cell % width, y: Math.floor(cell / width) };
  }

  /** The places one step away from a place. */
  nextTo(place: number): number[] {
    const at = place * DIRECTIONS.length;
    return [...this.next.subarray(at, at + DIRECTIONS.length)].filter(
      (next) => next >= 0,
    );
  }

  /** The places on a shortest way between two places, both included. */
  route(from: number, to: number): number[] {
    const parents = new Int32Array(this.count).fill(-1);
    if (this.from(from, parents)[to] < 0) {
      return [];
    }
    const route = [to];
    while (route[route.length - 1] !== from) {
      route.push(parents[route[route.length - 1]]);
    }
    return route.reverse();
  }

  /** Opens the way through a wall, both ways. */
  open(floor: number, x: number, y: number, dir: Direction): void {
    const from = this.place(floor, x, y);
    const to = this.place(floor, x + DX[dir], y + DY[dir]);
    this.next[from * DIRECTIONS.length + dir] = to;
    this.next[to * DIRECTIONS.length + opposite(dir)] = from;
  }

  /**
   * The places at either end of a way that is not part of the tree that
   * `parents` describes: those where the maze has a way around, as it has
   * in a room.
   */
  offTree(parents: Int32Array): number[] {
    const places = new Set<number>();
    for (let at = 0; at < this.count; at++) {
      for (let slot = 0; slot < DIRECTIONS.length; slot++) {
        const to = this.next[at * DIRECTIONS.length + slot];
        if (to >= 0 && parents[to] !== at && parents[at] !== to) {
          places.add(at);
        }
      }
    }
    return [...places];
  }

  /**
   * Steps from a place to every other, breadth first. With `parents`,
   * also notes for each place the one it was reached from.
   */
  from(start: number, parents?: Int32Array): Distances {
    const steps = new Int32Array(this.count).fill(-1);
    const queue = new Int32Array(this.count);
    let length = 1;
    queue[0] = start;
    steps[start] = 0;
    for (let head = 0; head < length; head++) {
      const at = queue[head];
      for (let slot = 0; slot < DIRECTIONS.length; slot++) {
        const to = this.next[at * DIRECTIONS.length + slot];
        if (to >= 0 && steps[to] < 0) {
          steps[to] = steps[at] + 1;
          if (parents) {
            parents[to] = at;
          }
          queue[length++] = to;
        }
      }
    }
    return steps;
  }
}

/** The way out is longer than this share of the ways out there could be. */
export const WAY_OUT_PERCENTILE = 0.75;

/** Where the player starts and where the exit is, as places. */
export interface Ends {
  readonly start: number;
  readonly exit: number;
}

/**
 * Chooses the start and the exit among the given places, so that mazes of
 * one size are about equally hard: the steps from every start to every exit
 * are counted, and one of the pairs farther apart than
 * `WAY_OUT_PERCENTILE` of them is picked at random. Pairs that are not
 * `allowed` are left out altogether.
 */
export function chooseEnds(
  walks: Walks,
  starts: readonly number[],
  exits: readonly number[],
  rng: Rng,
  allowed: (start: number, exit: number) => boolean = () => true,
): Ends {
  const pairs: (Ends & { steps: number })[] = [];
  for (const start of starts) {
    const steps = walks.from(start);
    for (const exit of exits) {
      if (steps[exit] >= 0 && allowed(start, exit)) {
        pairs.push({ start, exit, steps: steps[exit] });
      }
    }
  }
  if (pairs.length === 0) {
    throw new RangeError('No way from a start to an exit');
  }
  pairs.sort((one, other) => one.steps - other.steps);
  const { steps: limit } =
    pairs[Math.floor((pairs.length - 1) * WAY_OUT_PERCENTILE)];
  const far = pairs.filter(({ steps }) => steps > limit);
  // None is farther when many are equally far: then those will do.
  const options =
    far.length > 0 ? far : pairs.filter(({ steps }) => steps === limit);
  const { start, exit } = options[randomInt(rng, options.length)];
  return { start, exit };
}
