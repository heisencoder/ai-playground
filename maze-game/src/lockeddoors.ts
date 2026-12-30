import { forNeighborhood, type Decor } from './decor';
import { GRILLE_STYLES, isDoorStyle } from './doorframe';
import { floorAfterMove, type Stairway } from './floors';
import {
  cellIndex,
  DX,
  DY,
  East,
  hasWall,
  inBounds,
  isPlaced,
  opposite,
  sideIndex,
  SIDES,
  South,
  type Direction,
  type Maze,
} from './maze';
import type { SecretDoor } from './secretdoors';
import { Walks } from './walks';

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

const WINDOW_STYLES = GRILLE_STYLES.filter((style) => !isDoorStyle(style));

/**
 * Makes a locked door a window, of a style that is not in use in the same
 * or a neighboring cell. If both are, it becomes a plain wall, unless it
 * `mustShow` what is behind it: then the windows of the style that is used
 * less there become plain walls instead.
 */
function makeWindow(
  maze: Maze,
  { grilles }: Decor,
  { x, y, dir }: UnlockedDoor,
  mustShow: boolean,
): void {
  const own = bothSides(maze, x, y, dir);
  const nearby = new Set<number>();
  for (const cell of [
    { x, y },
    { x: x + DX[dir], y: y + DY[dir] },
  ]) {
    forNeighborhood(maze, cell.x, cell.y, (index) => {
      for (let side = 0; side < SIDES; side++) {
        nearby.add(index * SIDES + side);
      }
    });
  }
  const { x: exitX, y: exitY } = maze.exit;
  const isShowing = (side: number): boolean => {
    const cell = Math.floor(side / SIDES);
    const cellX = cell % maze.width;
    const cellY = Math.floor(cell / maze.width);
    const to = side % SIDES;
    return (
      (cellX === exitX && cellY === exitY) ||
      (cellX + DX[to] === exitX && cellY + DY[to] === exitY)
    );
  };
  // The windows that show the portal are not given up for one another.
  const [{ style, sides }] = WINDOW_STYLES.map((option) => {
    const used = [...nearby].filter((side) => grilles[side] === option);
    const cost = used.reduce(
      (sum, side) => sum + (isShowing(side) ? nearby.size : 1),
      0,
    );
    return { style: option, sides: used, cost };
  }).sort((one, other) => one.cost - other.cost);
  if (sides.length > 0 && !mustShow) {
    own.forEach((side) => (grilles[side] = 0));
    return;
  }
  for (const side of sides) {
    const cell = Math.floor(side / SIDES);
    const from = { x: cell % maze.width, y: Math.floor(cell / maze.width) };
    for (const face of bothSides(
      maze,
      from.x,
      from.y,
      (side % SIDES) as Direction,
    )) {
      grilles[face] = 0;
    }
  }
  own.forEach((side) => (grilles[side] = style));
}

/** One floor as the choice of its locked doors needs to know it. */
export interface LockedFloor {
  readonly maze: Maze;
  readonly decor: Decor;
  readonly secrets: readonly SecretDoor[];
  /** Cells that no door may lead into: dead ends with a chest. */
  readonly closed: ReadonlySet<number>;
}

/**
 * Turns the locked doors that would let a player with keys skip part of the
 * way out into windows. So the way from the start to the exit is no shorter
 * with all of those that are left open, and every secret door as well. Most
 * of those changed are around the exit. Those into the `closed` cells
 * become windows too.
 */
export function limitLockedDoors(
  floors: readonly LockedFloor[],
  stairs: readonly Stairway[],
): void {
  const mazes = floors.map(({ maze }) => maze);
  const walks = new Walks(mazes, (x, y, floor) =>
    floorAfterMove(stairs, x, y, floor),
  );
  floors.forEach(({ secrets }, floor) => {
    for (const { x, y, dir } of secrets) {
      walks.open(floor, x, y, dir);
    }
  });
  const placeOf = (end: 'start' | 'exit'): number => {
    const floor = mazes.findIndex((maze) => isPlaced(maze[end]));
    return walks.place(floor, mazes[floor][end].x, mazes[floor][end].y);
  };
  const exit = placeOf('exit');
  const start = placeOf('start');
  let fromStart = walks.from(start);
  let fromExit = walks.from(exit);
  const wayOut = fromStart[exit];
  floors.forEach(({ maze, decor, closed }, floor) => {
    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        for (const dir of [East, South] as const) {
          const toX = x + DX[dir];
          const toY = y + DY[dir];
          if (
            !inBounds(maze, toX, toY) ||
            !isLockedDoor(maze, decor, x, y, dir)
          ) {
            continue;
          }
          const a = walks.place(floor, x, y);
          const b = walks.place(floor, toX, toY);
          const through =
            Math.min(fromStart[a] + fromExit[b], fromStart[b] + fromExit[a]) +
            1;
          if (
            through < wayOut ||
            closed.has(cellIndex(maze, x, y)) ||
            closed.has(cellIndex(maze, toX, toY))
          ) {
            const isAtExit = [
              { x, y },
              { x: toX, y: toY },
            ].some((cell) => cell.x === maze.exit.x && cell.y === maze.exit.y);
            makeWindow(maze, decor, { x, y, dir }, isAtExit);
            continue;
          }
          // The next ones are judged with this one open.
          walks.open(floor, x, y, dir);
          fromStart = walks.from(start);
          fromExit = walks.from(exit);
        }
      }
    }
  });
}
