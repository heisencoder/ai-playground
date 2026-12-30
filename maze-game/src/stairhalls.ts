import { DIRECTIONS, isShaft, type Maze } from './maze';
import { randomInt, shuffle, type Rng } from './rng';
import { openRooms, type Room } from './rooms';
import { WallMover, type Side } from './wallmoves';
import type { Walks } from './walks';

/**
 * The hallways at the two ends of each stairway. The carver takes a stairway
 * as soon as it comes to one, and where the other floor is mostly carved by
 * then, the stairway would end in a pocket of a few cells. So walls are
 * moved until there is some way to walk from both ends.
 */

/** Hallways from a stairway are wanted this long, in steps, at random. */
const SHORTEST_HALLWAY = 5;
const LONGEST_HALLWAY = 10;
/** Boards smaller than this have no room for hallways that long. */
const SMALL_BOARD = 10;
/** The length wanted on those. */
const SMALL_BOARD_HALLWAY = 3;
/** How often all the hallways are gone through, at most. */
const PASSES = 3;
/** How many moves of a wall are tried for one hallway, at most. */
const MOVES_TRIED = 400;

/** What is wanted at one end of a stairway. */
export interface StairHall {
  /** The landing, as a place. */
  readonly landing: number;
  /** How many steps one should be able to walk away from it, at least. */
  readonly length: number;
}

/** The shortest hallway wanted at a stairway on a board of a size. */
export function shortestHallway(size: number): number {
  return size < SMALL_BOARD ? SMALL_BOARD_HALLWAY : SHORTEST_HALLWAY;
}

/** Picks how long the hallway from each landing is to be, at least. */
export function wantedHalls(
  landings: readonly number[],
  size: number,
  rng: Rng,
): StairHall[] {
  const least = shortestHallway(size);
  const most = size < SMALL_BOARD ? least : LONGEST_HALLWAY;
  return landings.map((landing) => ({
    landing,
    length: least + randomInt(rng, most - least + 1),
  }));
}

/**
 * Steps from a landing to every place that can be walked to from it
 * without a stairway.
 */
function stepsOnFloor(
  mazes: readonly Maze[],
  walks: Walks,
  landing: number,
): Map<number, number> {
  const maze = mazes[walks.floorAt(landing)];
  const steps = new Map([[landing, 0]]);
  for (const [place, step] of steps) {
    for (const next of walks.nextTo(place)) {
      const { x, y } = walks.cellAt(next);
      if (!steps.has(next) && !isShaft(maze, x, y)) {
        steps.set(next, step + 1);
      }
    }
  }
  return steps;
}

/** How many steps one can walk away from a landing without a stairway. */
export function hallwayLength(
  mazes: readonly Maze[],
  walks: Walks,
  landing: number,
): number {
  return Math.max(...stepsOnFloor(mazes, walks, landing).values());
}

/** Whether the hallways from all landings have the least length. */
export function hallsFit(
  mazes: readonly Maze[],
  walks: Walks,
  landings: readonly number[],
): boolean {
  const [{ width, height }] = mazes;
  const least = shortestHallway(Math.min(width, height));
  return landings.every(
    (landing) => hallwayLength(mazes, walks, landing) >= least,
  );
}

/** How many steps the hallways are short of what is wanted, in all. */
export function missingSteps(
  mazes: readonly Maze[],
  walks: Walks,
  halls: readonly StairHall[],
): number {
  return halls.reduce(
    (sum, { landing, length }) =>
      sum + Math.max(0, length - hallwayLength(mazes, walks, landing)),
    0,
  );
}

/** A wall to take out, and the opening to close for it. */
interface Move {
  readonly opened: Side;
  readonly closed: Side;
}

/**
 * The moves that join the cells around a landing to a part of a passage
 * next to them. Taking out a wall between the two makes a loop, which leaves
 * by one stairway and comes back by another. Closing that passage anywhere
 * between the wall and the first stairway breaks the loop, so that there is
 * one route between any two places again.
 */
function movesFor(mover: WallMover, landing: number): Move[] {
  const around = stepsOnFloor(mover.mazes, mover.walks, landing);
  const moves: Move[] = [];
  for (const place of around.keys()) {
    for (const dir of DIRECTIONS) {
      const next = mover.beside(place, dir);
      if (next < 0 || around.has(next) || mover.isStairs(next)) {
        continue;
      }
      const opened = { place, dir };
      const loop = mover.walks.route(next, place);
      for (let i = 1; !mover.isStairs(loop[i]); i++) {
        const from = loop[i - 1];
        const way = DIRECTIONS.find((d) => mover.beside(from, d) === loop[i]);
        if (way !== undefined) {
          moves.push({ opened, closed: { place: from, dir: way } });
        }
      }
    }
  }
  return moves;
}

/** Makes or takes back a move. */
function setMove(mover: WallMover, move: Move, isDone: boolean): void {
  mover.setWall(move.opened, !isDone);
  mover.setWall(move.closed, isDone);
}

/**
 * Moves walls until the hallway from every landing is as long as wanted, or
 * no move helps. `mazes` and `walks` are changed in place; there must be one
 * route between any two places, and there still is afterwards.
 */
export function lengthenHalls(
  mazes: readonly Maze[],
  walks: Walks,
  halls: readonly StairHall[],
  rng: Rng,
): void {
  const mover = new WallMover(mazes, walks);
  let missing = missingSteps(mazes, walks, halls);
  for (let pass = 0; pass < PASSES && missing > 0; pass++) {
    for (const hall of halls) {
      const short = missingSteps(mazes, walks, [hall]);
      if (short === 0) {
        continue;
      }
      let best: Move | null = null;
      let least = missing;
      let tried = 0;
      for (const move of shuffle(rng, movesFor(mover, hall.landing))) {
        setMove(mover, move, true);
        const left = missingSteps(mazes, walks, halls);
        setMove(mover, move, false);
        if (left < least) {
          best = move;
          least = left;
        }
        tried++;
        // Good enough: all of this one, and nothing lost at the others.
        if (least <= missing - short || tried >= MOVES_TRIED) {
          break;
        }
      }
      if (best !== null) {
        setMove(mover, best, true);
        missing = least;
      }
    }
  }
}

/**
 * The rooms, on each floor, that leave the hallways from the landings long
 * enough: a room is a shortcut across the curve of a passage.
 */
export function roomsBesideHalls(
  mazes: readonly Maze[],
  rooms: readonly (readonly Room[])[],
  landings: readonly number[],
  walksOf: (mazes: readonly Maze[]) => Walks,
): (readonly Room[])[] {
  const [{ width, height }] = mazes;
  const length = shortestHallway(Math.min(width, height));
  const halls = landings.map((landing) => ({ landing, length }));
  const missingWith = (floors: readonly (readonly Room[])[]): number => {
    const opened = mazes.map((maze, floor) => openRooms(maze, floors[floor]));
    return missingSteps(opened, walksOf(opened), halls);
  };
  const without = missingWith(mazes.map(() => []));
  if (missingWith(rooms) <= without) {
    return [...rooms];
  }
  const kept: Room[][] = mazes.map(() => []);
  rooms.forEach((onFloor, floor) => {
    for (const room of onFloor) {
      kept[floor].push(room);
      if (missingWith(kept) > without) {
        kept[floor].pop();
      }
    }
  });
  return kept;
}
