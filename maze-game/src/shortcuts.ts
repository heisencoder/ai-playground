import { floorAfterMove, type Stairway } from './floors';
import {
  DX,
  DY,
  East,
  hasWall,
  inBounds,
  isPlaced,
  South,
  type Maze,
} from './maze';
import type { Rng } from './rng';
import { Walks, type Distances } from './walks';

/**
 * Which walls would save the longest walks if they were doors. Used to place
 * both secret doors and locked doors.
 */

/** A door is picked among this many of the walls with the longest walks. */
const SHORTLIST = 5;

/** A wall between two cells, named from the one to its west or north. */
export interface InnerWall {
  readonly floor: number;
  readonly x: number;
  readonly y: number;
  readonly dir: typeof East | typeof South;
}

/** A wall that may become a door. */
interface Candidate extends InnerWall {
  /** The places on its two sides. */
  readonly a: number;
  readonly b: number;
  /** Steps from one side to the other, with the doors so far open. */
  saved: number;
}

/** Steps between two places of a tree, given its depths and parents. */
function treeSteps(
  depth: Distances,
  parents: Int32Array,
  a: number,
  b: number,
): number {
  let [high, low] = depth[a] >= depth[b] ? [b, a] : [a, b];
  let steps = 0;
  while (depth[low] > depth[high]) {
    low = parents[low];
    steps++;
  }
  while (low !== high) {
    low = parents[low];
    high = parents[high];
    steps += 2;
  }
  return steps;
}

export class Shortcuts {
  private readonly walks: Walks;
  private readonly start: number;
  private readonly exit: number;
  /** Steps from the main path, with every door still shut. */
  private readonly offPath: Distances;
  private readonly offExit: Distances;
  private fromStart: Distances;
  private fromExit: Distances;
  private readonly candidates: Candidate[] = [];
  /** The places on either side of the doors so far. */
  private readonly used = new Set<number>();

  /** `isFree` says which of the walls between two cells may become doors. */
  constructor(
    mazes: readonly Maze[],
    stairs: readonly Stairway[],
    isFree: (
      floor: number,
      x: number,
      y: number,
      dir: InnerWall['dir'],
    ) => boolean,
  ) {
    const walks = new Walks(mazes, (x, y, floor) =>
      floorAfterMove(stairs, x, y, floor),
    );
    this.walks = walks;
    const placeOf = (end: 'start' | 'exit'): number => {
      const floor = mazes.findIndex((maze) => isPlaced(maze[end]));
      return walks.place(floor, mazes[floor][end].x, mazes[floor][end].y);
    };
    this.start = placeOf('start');
    this.exit = placeOf('exit');

    // But for its rooms the maze is a tree, in which the steps between two
    // places follow from how deep each is and where their branches part.
    // A shorter walk than that passes a place where the maze has a way
    // around, in a room.
    const parents = new Int32Array(walks.count).fill(-1);
    const depth = walks.from(this.start, parents);
    this.fromStart = depth;
    this.fromExit = walks.from(this.exit);
    this.offExit = this.fromExit;
    this.offPath = walks.fromNearest(walks.route(this.start, this.exit));
    mazes.forEach((maze, floor) => {
      for (let y = 0; y < maze.height; y++) {
        for (let x = 0; x < maze.width; x++) {
          for (const dir of [East, South] as const) {
            const toX = x + DX[dir];
            const toY = y + DY[dir];
            if (
              !inBounds(maze, toX, toY) ||
              !hasWall(maze, x, y, dir) ||
              !isFree(floor, x, y, dir)
            ) {
              continue;
            }
            const a = walks.place(floor, x, y);
            const b = walks.place(floor, toX, toY);
            if (depth[a] < 0 || depth[b] < 0) {
              continue;
            }
            const saved = treeSteps(depth, parents, a, b);
            this.candidates.push({ floor, x, y, dir, a, b, saved });
          }
        }
      }
    });
    for (const place of walks.offTree(parents)) {
      this.allowWalksPast(place);
    }
  }

  /** Takes into account the walks that pass a place. */
  private allowWalksPast(place: number): void {
    const steps = this.walks.from(place);
    for (const candidate of this.candidates) {
      const past = steps[candidate.a] + steps[candidate.b];
      candidate.saved = Math.min(candidate.saved, past);
    }
  }

  /**
   * Picks at random one of the few walls that save the longest walks, of at
   * least `least` steps, among those that `allows` lets through. Null if
   * there is none. A wall is passed over if a door in it would make the way
   * from the start to the exit shorter, or if either cell has a door.
   */
  pick(
    rng: Rng,
    least: number,
    allows: (wall: InnerWall) => boolean = () => true,
  ): InnerWall | null {
    const { fromStart, fromExit, used } = this;
    const wayOut = fromStart[this.exit];
    const best: Candidate[] = [];
    for (const candidate of this.candidates) {
      const { a, b, saved } = candidate;
      if (saved < least || used.has(a) || used.has(b) || !allows(candidate)) {
        continue;
      }
      const through =
        Math.min(fromStart[a] + fromExit[b], fromStart[b] + fromExit[a]) + 1;
      if (through < wayOut) {
        continue;
      }
      best.push(candidate);
      best.sort((one, other) => other.saved - one.saved);
      best.length = Math.min(best.length, SHORTLIST);
    }
    if (best.length === 0) {
      return null;
    }
    let roll = rng() * best.reduce((sum, { saved }) => sum + saved, 0);
    return (
      best.find(({ saved }) => (roll -= saved) < 0) ?? best[best.length - 1]
    );
  }

  /**
   * Makes a wall a door. What every other wall would save is measured again
   * with it open, so that the next door does not save the same walk.
   */
  open({ floor, x, y, dir }: InnerWall): void {
    const { walks, used } = this;
    const a = walks.place(floor, x, y);
    walks.open(floor, x, y, dir);
    used.add(a).add(walks.place(floor, x + DX[dir], y + DY[dir]));
    this.fromStart = walks.from(this.start);
    this.fromExit = walks.from(this.exit);
    // Any walk that the door makes shorter goes through it, past this side.
    this.allowWalksPast(a);
  }

  /**
   * Whether the cell on the `dir` side of a wall is further from the main
   * path than the other. Two that are as far from it as each other are told
   * apart by how far they are from the exit, which always differs between
   * neighbors.
   */
  isFartherBeyond({ floor, x, y, dir }: InnerWall): boolean {
    const { walks, offPath, offExit } = this;
    const a = walks.place(floor, x, y);
    const b = walks.place(floor, x + DX[dir], y + DY[dir]);
    return (offPath[b] - offPath[a] || offExit[b] - offExit[a]) > 0;
  }
}
