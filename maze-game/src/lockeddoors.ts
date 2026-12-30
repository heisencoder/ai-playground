import {
  cobwebsOf,
  forNeighborhood,
  pickUnused,
  type Decor,
  type DecorOptions,
} from './decor';
import { isDoorStyle, LOCKED_DOOR_STYLES } from './doorframe';
import type { Stairway } from './floors';
import {
  DX,
  DY,
  hasWall,
  opposite,
  sideIndex,
  type Direction,
  type Maze,
} from './maze';
import type { Rng } from './rng';
import { isBare, type SecretDoor, type SecretFloor } from './secretdoors';
import { Shortcuts, type InnerWall } from './shortcuts';

/**
 * Locked doors: doorways closed with iron bars. A key opens one for good.
 * Barred windows cannot be opened.
 */

/** How long the bars of a door take to fade away as it is unlocked. */
export const UNLOCK_SECONDS = 1;

/** The middle of a door that was unlocked: the wall on a side of a cell. */
export interface UnlockedDoor {
  readonly x: number;
  readonly y: number;
  readonly dir: Direction;
}

/** Whether there is a locked door on the `dir` side of a cell. */
export function isLockedDoor(
  maze: Maze,
  decor: Pick<Decor, 'grilles'>,
  x: number,
  y: number,
  dir: Direction,
): boolean {
  return (
    hasWall(maze, x, y, dir) &&
    isDoorStyle(decor.grilles[sideIndex(maze, x, y, dir)])
  );
}

/** The index of a side of a cell, and that of the same wall from behind. */
function bothSides(
  maze: Maze,
  x: number,
  y: number,
  dir: Direction,
): [number, number] {
  return [
    sideIndex(maze, x, y, dir),
    sideIndex(maze, x + DX[dir], y + DY[dir], opposite(dir)),
  ];
}

/** Makes a locked door an ordinary doorway. The wall is not touched. */
export function removeBars(
  maze: Maze,
  { grilles, doors }: Decor,
  x: number,
  y: number,
  dir: Direction,
): void {
  for (const side of bothSides(maze, x, y, dir)) {
    doors[side] = grilles[side];
    grilles[side] = 0;
  }
}

/**
 * A wall becomes a locked door only if the walk around it is at least this
 * many times the size of the board, with every other door open.
 */
const MIN_DETOUR_PER_SIZE = 1;
/**
 * The same in steps, for a maze that would otherwise have fewer locked doors
 * than keys. No walk around a wall is shorter than this.
 */
const MIN_DETOUR = 3;

/** One floor as the placing of locked doors needs to know it. */
export interface LockedFloor extends SecretFloor {
  readonly secrets: readonly SecretDoor[];
  readonly allowsGrilles?: DecorOptions['allowsGrilles'];
}

/**
 * Puts the locked doors into a maze: doorways closed with bars, which can be
 * seen through (see Decor.grilles, which this changes). Each goes in a plain
 * wall or takes the place of a barred window.
 *
 * They are chosen as the secret doors are, once those are in place: where
 * they save the longest walks, each measured with every secret door and
 * every earlier locked door open. So no two doors of either kind link the
 * same corridors, and opening them all makes the way from the start to the
 * exit no shorter. None is in a wall of the exit cell, whose windows show
 * the portal, nor in one of a dead end with a chest, and none gives a view
 * of the portal that would make a dead area.
 *
 * There are as many as save a walk of `MIN_DETOUR_PER_SIZE` times the size
 * of the board. If those are fewer than the `keys` in the maze, more that
 * save shorter walks are added. Returns how many there are: still fewer than
 * the keys only if no other wall can have one.
 */
export function placeLockedDoors(
  floors: readonly LockedFloor[],
  stairs: readonly Stairway[],
  keys: number,
  rng: Rng,
): number {
  const mazes = floors.map(({ maze }) => maze);
  const [{ width, height }] = mazes;
  // A cobweb also hangs on the wall around the corner from its own.
  const webbed = floors.map(
    ({ maze, decor }) =>
      new Set(
        cobwebsOf(maze, decor).map(({ spot, corner }) =>
          sideIndex(maze, spot.x, spot.y, corner),
        ),
      ),
  );
  const facesOf = ({ floor, x, y, dir }: InnerWall): [number, number] =>
    bothSides(mazes[floor], x, y, dir);
  const isAtExit = (floor: number, x: number, y: number): boolean =>
    x === mazes[floor].exit.x && y === mazes[floor].exit.y;
  const isFree = (
    floor: number,
    x: number,
    y: number,
    dir: InnerWall['dir'],
  ): boolean =>
    isBare(floors[floor], x, y, dir) &&
    !facesOf({ floor, x, y, dir }).some((face) => webbed[floor].has(face)) &&
    !isAtExit(floor, x, y) &&
    !isAtExit(floor, x + DX[dir], y + DY[dir]);
  const shortcuts = new Shortcuts(mazes, stairs, isFree);
  floors.forEach(({ secrets }, floor) => {
    for (const { x, y, dir } of secrets) {
      shortcuts.open({ floor, x, y, dir });
    }
  });

  /** Bars a wall in a style not used nearby, if it can be. */
  const bar = (wall: InnerWall): boolean => {
    const { maze, decor, allowsGrilles = () => true } = floors[wall.floor];
    const { grilles } = decor;
    const { x, y, dir } = wall;
    const cells: number[] = [];
    forNeighborhood(maze, x, y, (cell) => cells.push(cell));
    forNeighborhood(maze, x + DX[dir], y + DY[dir], (cell) => cells.push(cell));
    const style = pickUnused(rng, LOCKED_DOOR_STYLES, grilles, cells);
    if (style === null) {
      return false;
    }
    const faces = facesOf(wall);
    const [before] = faces.map((face) => grilles[face]);
    faces.forEach((face) => (grilles[face] = style));
    if (before === 0 && !allowsGrilles(grilles)) {
      faces.forEach((face) => (grilles[face] = before));
      return false;
    }
    return true;
  };

  const long = MIN_DETOUR_PER_SIZE * Math.max(width, height);
  const refused = new Set<InnerWall>();
  const isLeft = (wall: InnerWall): boolean => !refused.has(wall);
  for (let doors = 0; ;) {
    const wall =
      shortcuts.pick(rng, long, isLeft) ??
      (doors < keys ? shortcuts.pick(rng, MIN_DETOUR, isLeft) : null);
    if (wall === null) {
      return doors;
    }
    if (bar(wall)) {
      shortcuts.open(wall);
      doors++;
    } else {
      refused.add(wall);
    }
  }
}
