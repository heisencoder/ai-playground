import { clamp01, easeInOut } from './math';
import { DIRECTIONS, hasWall, type Direction, type Maze } from './maze';
import type { Rng } from './rng';
import type { Walks } from './walks';

/** What a chest may hold. */
export type Item = 'map' | 'compass' | 'key';

/** A treasure chest: always in a dead end, with its front to the way in. */
export interface Chest {
  readonly x: number;
  readonly y: number;
  /** Which way its front faces: out of the dead end. */
  readonly dir: Direction;
  readonly item: Item;
  /** Whether the player has been there: it stays open from then on. */
  opened: boolean;
}

/** How long the step up to a chest that is still closed takes. */
export const CHEST_SECONDS = 2;
/** The share of that in which the lid opens, before the item comes out. */
export const CHEST_LID_SHARE = 1 / 2;
/** The item shrinks away in this last share of its rise. */
const ITEM_VANISH_SHARE = 0.15;
/** It has grown to its full size after this share of its rise. */
const ITEM_GROW_SHARE = 0.35;

/** How far open the lid is, 0..1, at a point of the step, 0..1. */
export function lidOpening(progress: number): number {
  return easeInOut(clamp01(progress / CHEST_LID_SHARE));
}

/**
 * The item on its way out of a chest, at a point of the step, 0..1: how far
 * it has risen, 0..1, and its size as a share of the full one. Its size is 0
 * while it is not on show.
 */
export function itemRise(progress: number): { rise: number; size: number } {
  const t = clamp01((progress - CHEST_LID_SHARE) / (1 - CHEST_LID_SHARE));
  return {
    rise: easeInOut(clamp01(t / (1 - ITEM_VANISH_SHARE))),
    size: Math.min(
      1,
      easeInOut(clamp01(t / ITEM_GROW_SHARE)),
      clamp01((1 - t) / ITEM_VANISH_SHARE),
    ),
  };
}

const SIZE_PER_KEY = 10;

/** How many keys a board of a size has. Each unlocks one door. */
export function keyCount(size: number): number {
  return Math.round(size / SIZE_PER_KEY);
}

/** Boards up to the first of these sizes are small, from the second large. */
const SMALL_SIZE = 10;
const LARGE_SIZE = 30;
/**
 * How far from the start the compass may be on small and on large boards, as
 * a share of the median way out.
 */
const COMPASS_SHARE_SMALL = 1 / 2;
const COMPASS_SHARE_LARGE = 1 / 4;

/**
 * The most steps from the start to the compass, if a dead end allows it, on
 * a board of a size with the given median way out. The share of that way
 * goes down evenly between small and large boards.
 */
export function compassReach(size: number, median: number): number {
  const large = clamp01((size - SMALL_SIZE) / (LARGE_SIZE - SMALL_SIZE));
  const share =
    COMPASS_SHARE_SMALL + (COMPASS_SHARE_LARGE - COMPASS_SHARE_SMALL) * large;
  return Math.round(median * share);
}

/** The chest in a cell, if there is one. */
export function chestAt(
  chests: readonly Chest[],
  x: number,
  y: number,
): Chest | undefined {
  return chests.find((chest) => chest.x === x && chest.y === y);
}

/** Where a chest goes: its place (see Walks) and what is in it. */
export interface PlacedChest {
  readonly place: number;
  readonly item: Item;
}

/**
 * Chooses the dead ends that get a chest, off the main path: `route`, the
 * shortest way from the start to the exit.
 *
 * The map of each of the `floors` is in the dead end of that floor that is
 * the longest walk from the main path. The compass is in one picked at
 * random among those at most `reach` steps from the start, or in the nearest
 * to it if there are none, however close to the main path that is. Then the
 * keys go one after another where the walk to the main path or to a chest
 * already placed, whichever is shorter, is longest.
 *
 * One dead end is always left for a gem, so on the smallest boards there may
 * be fewer chests than that.
 */
export function placeChests(
  walks: Walks,
  route: readonly number[],
  floors: number,
  keys: number,
  reach: number,
  rng: Rng,
): PlacedChest[] {
  const onRoute = new Set(route);
  const free = new Set(walks.deadEnds().filter((end) => !onRoute.has(end)));
  /** Steps to the main path, and to that or the nearest chest. */
  const fromRoute = walks.fromNearest(route);
  const nearest = Int32Array.from(fromRoute);
  const farthest = (from: Iterable<number>): number | undefined => {
    let best: number | undefined;
    for (const end of from) {
      if (
        best === undefined ||
        nearest[end] > nearest[best] ||
        (nearest[end] === nearest[best] && fromRoute[end] > fromRoute[best])
      ) {
        best = end;
      }
    }
    return best;
  };
  const claim = (place: number): void => {
    free.delete(place);
    walks.from(place).forEach((steps, at) => {
      nearest[at] = Math.min(nearest[at], steps);
    });
  };

  // Both maps are chosen before either counts for the distances.
  const maps = Array.from({ length: floors }, (_, floor) =>
    farthest([...free].filter((end) => walks.floorAt(end) === floor)),
  )
    .filter((place) => place !== undefined)
    .slice(0, Math.max(0, free.size - 1));
  maps.forEach(claim);

  const chests: PlacedChest[] = maps.map((place) => ({ place, item: 'map' }));
  const put = (item: Item, place: number | undefined): void => {
    if (place !== undefined) {
      claim(place);
      chests.push({ place, item });
    }
  };
  // Where there is not room for all of them, the compass comes first.
  if (free.size > 1) {
    const fromStart = walks.from(route[0]);
    const byDistance = [...free].sort(
      (one, other) => fromStart[one] - fromStart[other],
    );
    const near = byDistance.filter((end) => fromStart[end] <= reach);
    put('compass', near[Math.floor(rng() * near.length)] ?? byDistance[0]);
  }
  for (let key = 0; key < keys && free.size > 1; key++) {
    put('key', farthest(free));
  }
  return chests;
}

/** The chest on a floor in a dead end, facing the way in. */
export function chestIn(maze: Maze, cell: number, item: Item): Chest {
  const x = cell % maze.width;
  const y = Math.floor(cell / maze.width);
  const dir = DIRECTIONS.find((side) => !hasWall(maze, x, y, side));
  if (dir === undefined) {
    throw new RangeError(`No way into cell ${x},${y}`);
  }
  return { x, y, dir, item, opened: false };
}
