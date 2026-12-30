import {
  cellIndex,
  DIRECTIONS,
  DX,
  DY,
  hasWall,
  inBounds,
  isShaft,
  opposite,
  type Cell,
  type Direction,
  type Maze,
} from './maze';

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

  /** The places with only one way out of them, but for the stairways. */
  deadEnds(): number[] {
    return Array.from({ length: this.count }, (_, place) => place).filter(
      (place) => {
        const { x, y } = this.cellAt(place);
        return (
          !isShaft(this.mazes[this.floorAt(place)], x, y) &&
          this.nextTo(place).length === 1
        );
      },
    );
  }

  /**
   * For each place, the one before it on the way there from `start`; -1 for
   * the start itself and where there is no way.
   */
  parentsFrom(start: number): Int32Array {
    const parents = new Int32Array(this.count).fill(-1);
    this.from(start, parents);
    return parents;
  }

  /** The places on a shortest way between two places, both included. */
  route(from: number, to: number): number[] {
    const parents = this.parentsFrom(from);
    if (from !== to && parents[to] < 0) {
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

  /** Closes the way between a cell and the one on its `dir` side. */
  close(floor: number, x: number, y: number, dir: Direction): void {
    const from = this.place(floor, x, y);
    const to = this.place(floor, x + DX[dir], y + DY[dir]);
    this.next[from * DIRECTIONS.length + dir] = -1;
    this.next[to * DIRECTIONS.length + opposite(dir)] = -1;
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
    return this.fromNearest([start], parents);
  }

  /** The same, from whichever of several places is nearest to each. */
  fromNearest(starts: readonly number[], parents?: Int32Array): Distances {
    const steps = new Int32Array(this.count).fill(-1);
    const queue = new Int32Array(this.count);
    let length = 0;
    for (const start of starts) {
      steps[start] = 0;
      queue[length++] = start;
    }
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
