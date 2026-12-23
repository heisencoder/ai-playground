import type { Decor } from './decor';
import { floorAfterMove, type Stairway } from './floors';
import {
  cellIndex,
  DIRECTIONS,
  DX,
  DY,
  East,
  hasWall,
  inBounds,
  isPlaced,
  isShaft,
  opposite,
  sideIndex,
  South,
  type Direction,
  type Maze,
} from './maze';
import type { Rng } from './rng';
import { torchLightFor } from './torchlight';
import type { WallTorch } from './walltorch';
import { cellCenter, PERIOD } from './world';

/**
 * A secret door: a wall that looks like any other and can be walked
 * through. It stands between cell (x, y) and the cell on its `dir` side,
 * which is always east or south, so that each has one description.
 */
export interface SecretDoor {
  readonly x: number;
  readonly y: number;
  readonly dir: typeof East | typeof South;
  /** Whether the player has walked through it. */
  found: boolean;
}

/** The most secret doors a floor of a board of the given size gets. */
export function maxSecretDoors(size: number): number {
  return Math.floor(Math.sqrt(size));
}

/**
 * A wall becomes a secret door only if the walk around it is at least
 * this many times the size of the board.
 */
const MIN_DETOUR_PER_SIZE = 3;
/** The door is picked among this many of the walls with the longest walks. */
const SHORTLIST = 5;

/** The index of the secret door in a wall of a cell, or -1 for none. */
export function secretDoorAt(
  doors: readonly SecretDoor[],
  x: number,
  y: number,
  dir: Direction,
): number {
  const far = dir !== East && dir !== South;
  const fromX = far ? x + DX[dir] : x;
  const fromY = far ? y + DY[dir] : y;
  const side = far ? opposite(dir) : dir;
  return doors.findIndex(
    (door) => door.x === fromX && door.y === fromY && door.dir === side,
  );
}

/** Where the middle of a secret door is, in world units along x and y. */
export function secretDoorCenter(door: SecretDoor): { x: number; y: number } {
  return {
    x: cellCenter(door.x) + (DX[door.dir] * PERIOD) / 2,
    y: cellCenter(door.y) + (DY[door.dir] * PERIOD) / 2,
  };
}

/**
 * Whether a secret door shows as a panel of bricks set back in its wall.
 * One the player has walked through always does. Any other shows only by
 * the light of the player's torch, where that lights the wall in full,
 * and only from a cell away or more: never from the cells it joins.
 */
export function secretDoorShows(
  door: SecretDoor,
  player: { readonly x: number; readonly y: number },
  torchRange: number,
): boolean {
  if (door.found) {
    return true;
  }
  const beside =
    (player.x === door.x && player.y === door.y) ||
    (player.x === door.x + DX[door.dir] && player.y === door.y + DY[door.dir]);
  if (beside) {
    return false;
  }
  const center = secretDoorCenter(door);
  const distance = Math.hypot(
    center.x - cellCenter(player.x),
    center.y - cellCenter(player.y),
  );
  // The torch lights a surface in full as far as its strength over the
  // distance squared is 1 or more: see lightLevel.
  return (
    distance >= PERIOD &&
    distance * distance <= torchLightFor(torchRange).intensity
  );
}

/** One floor as the placing of secret doors needs to know it. */
export interface SecretFloor {
  readonly maze: Maze;
  readonly decor: Decor;
  readonly wallTorches: readonly WallTorch[];
}

/** Steps from a place to every place, -1 where there is no way. */
type Distances = Int32Array;

/**
 * The maze of all floors as places and the ways between them. A place is
 * a cell on a floor: number `floor * cells + cell`.
 */
class Walks {
  readonly cells: number;
  readonly count: number;
  /** For each place, the places one step away: four slots, -1 for none. */
  private readonly next: Int32Array;

  constructor(
    private readonly mazes: readonly Maze[],
    stairs: readonly Stairway[],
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
            const toFloor = floorAfterMove(stairs, toX, toY, floor);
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

/** A wall that may become a secret door. */
interface Candidate {
  readonly floor: number;
  readonly x: number;
  readonly y: number;
  readonly dir: typeof East | typeof South;
  /** The places on its two sides. */
  readonly a: number;
  readonly b: number;
  /** Steps from one side to the other through the tree of the maze. */
  readonly around: number;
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

/** Whether nothing hangs on or shows through either face of a wall. */
function isBare(
  { maze, decor, wallTorches }: SecretFloor,
  x: number,
  y: number,
  dir: Direction,
): boolean {
  const faces: [number, number, Direction][] = [
    [x, y, dir],
    [x + DX[dir], y + DY[dir], opposite(dir)],
  ];
  return faces.every(
    ([faceX, faceY, side]) =>
      !isShaft(maze, faceX, faceY) &&
      decor.walls[sideIndex(maze, faceX, faceY, side)] === 0 &&
      decor.grilles[sideIndex(maze, faceX, faceY, side)] === 0 &&
      !wallTorches.some(
        (torch) => torch.x === faceX && torch.y === faceY && torch.dir === side,
      ),
  );
}

/**
 * Chooses the secret doors of a maze: for each floor, in the order of
 * `floors`, at most `maxSecretDoors` of them and often fewer.
 *
 * A door goes where it saves the longest walk. Every bare wall between
 * two cells is a candidate, and what it would save is the number of steps
 * from one side of it to the other. One of the few best is picked at
 * random and opened, and then every walk is measured again with that door
 * in place, so that the next door is not one that saves the same walk a
 * second time. It ends when no wall is left that saves a walk of
 * `MIN_DETOUR_PER_SIZE` times the size of the board.
 *
 * No door makes the way from the start to the exit any shorter: they are
 * for getting out of dead ends, not for getting out of the maze.
 */
export function placeSecretDoors(
  floors: readonly SecretFloor[],
  stairs: readonly Stairway[],
  rng: Rng,
): SecretDoor[][] {
  const mazes = floors.map((floor) => floor.maze);
  const [{ width, height }] = mazes;
  const walks = new Walks(mazes, stairs);
  const startFloor = mazes.findIndex((maze) => isPlaced(maze.start));
  const exitFloor = mazes.findIndex((maze) => isPlaced(maze.exit));
  const doors: SecretDoor[][] = floors.map(() => []);
  if (startFloor < 0 || exitFloor < 0) {
    return doors;
  }
  const start = walks.place(
    startFloor,
    mazes[startFloor].start.x,
    mazes[startFloor].start.y,
  );
  const exit = walks.place(
    exitFloor,
    mazes[exitFloor].exit.x,
    mazes[exitFloor].exit.y,
  );

  // But for its rooms the maze is a tree, in which the steps between two
  // places follow from how deep each is and where their branches part.
  // A shorter walk than that passes a place where the maze has a way
  // around: in a room, or at a door.
  const parents = new Int32Array(walks.count).fill(-1);
  const depth = walks.from(start, parents);
  const candidates: Candidate[] = [];
  floors.forEach((floor, index) => {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        for (const dir of [East, South] as const) {
          const toX = x + DX[dir];
          const toY = y + DY[dir];
          if (
            !inBounds(floor.maze, toX, toY) ||
            !hasWall(floor.maze, x, y, dir) ||
            !isBare(floor, x, y, dir)
          ) {
            continue;
          }
          const a = walks.place(index, x, y);
          const b = walks.place(index, toX, toY);
          if (depth[a] < 0 || depth[b] < 0) {
            continue;
          }
          const around = treeSteps(depth, parents, a, b);
          candidates.push({ floor: index, x, y, dir, a, b, around });
        }
      }
    }
  });

  const most = maxSecretDoors(Math.max(width, height));
  const least = MIN_DETOUR_PER_SIZE * Math.max(width, height);
  const waysAround = walks.offTree(parents);
  /** Steps to every place from each place with a way around. */
  let fromWaysAround = waysAround.map((place) => walks.from(place));
  const used = new Set<number>();
  for (;;) {
    const fromStart = walks.from(start);
    const fromExit = walks.from(exit);
    const wayOut = fromStart[exit];
    const best: { candidate: Candidate; saved: number }[] = [];
    for (const candidate of candidates) {
      const { a, b, floor } = candidate;
      if (doors[floor].length >= most || used.has(a) || used.has(b)) {
        continue;
      }
      let saved = candidate.around;
      for (const steps of fromWaysAround) {
        saved = Math.min(saved, steps[a] + steps[b]);
      }
      const shortcut =
        Math.min(fromStart[a] + fromExit[b], fromStart[b] + fromExit[a]) + 1 <
        wayOut;
      if (saved < least || shortcut) {
        continue;
      }
      best.push({ candidate, saved });
      best.sort((one, other) => other.saved - one.saved);
      best.length = Math.min(best.length, SHORTLIST);
    }
    if (best.length === 0) {
      return doors;
    }
    let pick = rng() * best.reduce((sum, entry) => sum + entry.saved, 0);
    const chosen =
      best.find((entry) => (pick -= entry.saved) < 0) ?? best[best.length - 1];
    const { floor, x, y, dir, a, b } = chosen.candidate;
    doors[floor].push({ x, y, dir, found: false });
    walks.open(floor, x, y, dir);
    used.add(a).add(b);
    // Every walk may be shorter now, those from the earlier doors too.
    fromWaysAround = [...waysAround, ...used].map((place) => walks.from(place));
  }
}
