import type { Decor } from './decor';
import { floorAfterMove, type Stairway } from './floors';
import {
  cellIndex,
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
import { Walks, type Distances } from './walks';
import type { WallTorch } from './walltorch';

/**
 * A secret door: a wall that can be walked through. It looks like any
 * other but for a panel of bricks set a little way back in it. It stands
 * between cell (x, y) and the cell on its `dir` side,
 * which is always east or south, so that each has one description.
 */
export interface SecretDoor {
  readonly x: number;
  readonly y: number;
  readonly dir: typeof East | typeof South;
  /**
   * Whether the cell on its `dir` side is further from the main path than
   * cell (x, y) is. The panel is set back twice as far on the further side.
   */
  readonly fartherBeyond: boolean;
  /** Whether the player has walked through it. */
  found: boolean;
}

/** How long the panel of a secret door takes to fade away as it opens. */
export const SECRET_DOOR_SECONDS = 1;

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

/** One floor as the placing of secret doors needs to know it. */
export interface SecretFloor {
  readonly maze: Maze;
  readonly decor: Decor;
  readonly wallTorches: readonly WallTorch[];
  /** Cells that no door may lead into: dead ends with a chest. */
  readonly closed?: ReadonlySet<number>;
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

/**
 * Whether nothing hangs on or shows through either face of a wall, and
 * neither cell is closed to doors.
 */
function isBare(
  { maze, decor, wallTorches, closed }: SecretFloor,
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
      closed?.has(cellIndex(maze, faceX, faceY)) !== true &&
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
 * Each door is easier to see from the side that is further from the main
 * path, the shortest way from the start to the exit: see `fartherBeyond`.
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
  const walks = new Walks(mazes, (x, y, floor) =>
    floorAfterMove(stairs, x, y, floor),
  );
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
  // Steps from the main path, with every secret door still shut.
  const offPath = walks.fromNearest(walks.route(start, exit));
  const offExit = walks.from(exit);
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
    // Two sides as far from the path as each other are told apart by how
    // far they are from the exit, which always differs between neighbors.
    const fartherBeyond =
      (offPath[b] - offPath[a] || offExit[b] - offExit[a]) > 0;
    doors[floor].push({ x, y, dir, fartherBeyond, found: false });
    walks.open(floor, x, y, dir);
    used.add(a).add(b);
    // Every walk may be shorter now, those from the earlier doors too.
    fromWaysAround = [...waysAround, ...used].map((place) => walks.from(place));
  }
}
