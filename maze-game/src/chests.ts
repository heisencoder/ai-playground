import { clamp01, easeInOut } from './math';
import { DIRECTIONS, hasWall, type Direction, type Maze } from './maze';
import { shuffle, type Rng } from './rng';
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
 * the longest walk from the main path. The compass and the keys go one after
 * another where the walk to the main path or to a chest already placed,
 * whichever is shorter, is longest. Which of them is where is random.
 *
 * One dead end is always left for a gem, so on the smallest boards there may
 * be fewer chests than that.
 */
export function placeChests(
  walks: Walks,
  route: readonly number[],
  floors: number,
  keys: number,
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

  const others: number[] = [];
  while (others.length < keys + 1 && free.size > 1) {
    const place = farthest(free);
    if (place === undefined) {
      break;
    }
    claim(place);
    others.push(place);
  }
  // Where there is not room for all of them, the compass comes first.
  const items: Item[] = others.map((_, index) =>
    index === 0 ? 'compass' : 'key',
  );
  shuffle(rng, items);
  return [
    ...maps.map((place) => ({ place, item: 'map' as const })),
    ...others.map((place, index) => ({ place, item: items[index] })),
  ];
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
