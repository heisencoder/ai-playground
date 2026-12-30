import type { Decor } from './decor';
import type { Stairway } from './floors';
import {
  cellIndex,
  DX,
  DY,
  East,
  isShaft,
  opposite,
  sideIndex,
  South,
  type Direction,
  type Maze,
} from './maze';
import type { Rng } from './rng';
import { Shortcuts } from './shortcuts';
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

/**
 * Whether nothing hangs on either face of a wall, no stairs are by it and
 * neither cell is closed to doors.
 */
export function isBare(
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
  const doors: SecretDoor[][] = floors.map(() => []);
  const most = maxSecretDoors(Math.max(width, height));
  const least = MIN_DETOUR_PER_SIZE * Math.max(width, height);
  const shortcuts = new Shortcuts(
    mazes,
    stairs,
    (floor, x, y, dir) =>
      isBare(floors[floor], x, y, dir) &&
      floors[floor].decor.grilles[sideIndex(mazes[floor], x, y, dir)] === 0,
  );
  for (;;) {
    const chosen = shortcuts.pick(
      rng,
      least,
      ({ floor }) => doors[floor].length < most,
    );
    if (chosen === null) {
      return doors;
    }
    const { floor, x, y, dir } = chosen;
    const fartherBeyond = shortcuts.isFartherBeyond(chosen);
    doors[floor].push({ x, y, dir, fartherBeyond, found: false });
    shortcuts.open(chosen);
  }
}
