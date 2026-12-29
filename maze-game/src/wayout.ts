import { shuffle, type Rng } from './rng';
import type { Walks } from './walks';

/**
 * How long the way out of a maze is meant to be, so that mazes with the
 * same settings are about equally hard.
 */

/** The board sizes, and the longest passages, that the medians are for. */
const SIZES = [4, 7, 10, 14, 20, 28, 40];
const MAX_PATHS = [1, 3, 6, 12, 24, 100];
/**
 * The median number of steps from a start to an exit, over every start and
 * exit that a maze could have, for one floor and for two: a row for each of
 * `SIZES`, a column for each of `MAX_PATHS`. Measured over 1000 mazes for
 * each entry up to size 10, 500 up to size 20 and 300 above that. Longer
 * passages than the last column make no difference that could be measured.
 */
const MEDIANS: readonly (readonly (readonly number[])[])[] = [
  [
    [6, 6, 6, 6, 6, 6],
    [12, 14, 15, 16, 16, 16],
    [19, 23, 27, 28, 29, 29],
    [28, 37, 43, 49, 52, 54],
    [42, 58, 71, 86, 94, 98],
    [63, 91, 113, 139, 164, 175],
    [95, 141, 179, 230, 284, 328],
  ],
  [
    [12, 13, 14, 14, 14, 14],
    [20, 26, 29, 31, 31, 32],
    [27, 38, 45, 51, 54, 55],
    [37, 54, 67, 81, 90, 98],
    [52, 79, 98, 131, 156, 174],
    [74, 113, 148, 194, 249, 303],
    [105, 163, 217, 295, 402, 560],
  ],
];

/**
 * Where a value falls among some points in rising order: the index of the
 * one before it, and how far it is to the next (0 to 1) on a log scale.
 */
function locate(
  points: readonly number[],
  value: number,
): { at: number; share: number } {
  let at = 0;
  while (at < points.length - 2 && value > points[at + 1]) {
    at++;
  }
  const share =
    Math.log(value / points[at]) / Math.log(points[at + 1] / points[at]);
  return { at, share: Math.min(1, Math.max(0, share)) };
}

/**
 * The median way out for a board, estimated from the table. Between its
 * entries the logarithm of the median changes evenly with those of the size
 * and the longest passage; beyond its sizes the median grows with the size.
 */
export function medianWayOut(
  width: number,
  height: number,
  floors: number,
  maxPath: number,
): number {
  const size = Math.sqrt(width * height);
  const within = Math.min(SIZES[SIZES.length - 1], Math.max(SIZES[0], size));
  const row = locate(SIZES, within);
  const column = locate(
    MAX_PATHS,
    Math.min(MAX_PATHS[MAX_PATHS.length - 1], maxPath),
  );
  const table = MEDIANS[floors - 1];
  const blend = (from: number, to: number, share: number): number =>
    from * (to / from) ** share;
  const inRow = (index: number): number =>
    blend(table[index][column.at], table[index][column.at + 1], column.share);
  return (blend(inRow(row.at), inRow(row.at + 1), row.share) * size) / within;
}

/** The way out is at most this many times the median, where there is one. */
export const LONGEST_WAY_OUT = 1.1;
/** A maze is too short when even its longest way out is under this share. */
export const TOO_SHORT = 0.9;
/** A maze is too long when even its shortest way out is over this share. */
export const TOO_LONG = 1.2;
/** How many mazes are carved, at most, to get one of a fitting length. */
export const CARVE_ATTEMPTS = 3;
/** How many are carved, at most, to get one that is settled: see Carved. */
export const SETTLE_ATTEMPTS = 20;

/** A dead end that can be seen from the way out. */
export interface NearbyEnd {
  readonly place: number;
  /** How many steps from the start the way to it leaves the way out. */
  readonly at: number;
}

/**
 * The dead ends a gem in which can be seen from the way out: those with the
 * gem's own cell, or the cell before it, which the gem lights as well, in a
 * straight line with a cell of the way out and nothing between. `parents`
 * are those of the places seen from the start: see Walks.parentsFrom.
 */
export function endsInView(
  parents: Int32Array,
  route: readonly number[],
  ends: readonly number[],
): NearbyEnd[] {
  const stepOf = new Map(route.map((place, step) => [place, step]));
  const result: NearbyEnd[] = [];
  for (const place of ends) {
    if (stepOf.has(place)) {
      continue;
    }
    // Back from the cell before the dead end to the way out.
    let from = parents[place];
    let heading: number | null = null;
    let straight = true;
    while (straight && !stepOf.has(from)) {
      const next = parents[from];
      // On a stairway the floor changes, and with it the heading.
      straight = heading === null || next - from === heading;
      heading = next - from;
      from = next;
    }
    const at = stepOf.get(from);
    if (straight && at !== undefined) {
      result.push({ place, at });
    }
  }
  return result;
}

/** How many pairs of a start and an exit are compared for their dead ends. */
const PAIRS_COMPARED = 20;

/** Where the player starts and where the exit is, as places. */
export interface EndPair {
  readonly start: number;
  readonly exit: number;
}

/** The start and the exit chosen for a maze. */
export interface Ends extends EndPair {
  /** The other pairs that were compared, the next best first. */
  readonly others: readonly EndPair[];
  /** How far the way out is from the length it is meant to have. */
  readonly off: number;
  /** Whether the maze is neither too short nor too long. */
  readonly fits: boolean;
}

/**
 * Chooses the start and the exit among the given places: from the pairs
 * whose steps apart are from `median` to `LONGEST_WAY_OUT` times that, or
 * else from those that come closest. A few of them are taken at random, and
 * the one with the most dead ends in view of the way out is used, so that
 * there is room for gems along it. Pairs that are not `allowed` are left
 * out altogether.
 */
export function chooseEnds(
  walks: Walks,
  starts: readonly number[],
  exits: readonly number[],
  median: number,
  rng: Rng,
  allowed: (start: number, exit: number) => boolean = () => true,
): Ends {
  let best: EndPair[] = [];
  let off = Infinity;
  let shortest = Infinity;
  let longest = 0;
  for (const start of starts) {
    const stepsTo = walks.from(start);
    for (const exit of exits) {
      const steps = stepsTo[exit];
      if (steps < 0 || !allowed(start, exit)) {
        continue;
      }
      shortest = Math.min(shortest, steps);
      longest = Math.max(longest, steps);
      const pairOff = Math.max(
        0,
        median - steps,
        steps - median * LONGEST_WAY_OUT,
      );
      if (pairOff < off) {
        off = pairOff;
        best = [];
      }
      if (pairOff === off) {
        best.push({ start, exit });
      }
    }
  }
  if (best.length === 0) {
    throw new RangeError('No way from a start to an exit');
  }
  const deadEnds = walks.deadEnds();
  const [chosen, ...others] = shuffle(rng, best)
    .slice(0, PAIRS_COMPARED)
    .map((pair) => {
      const route = walks.route(pair.start, pair.exit);
      const parents = walks.parentsFrom(pair.start);
      return { pair, inView: endsInView(parents, route, deadEnds).length };
    })
    .sort((one, other) => other.inView - one.inView)
    .map(({ pair }) => pair);
  return {
    ...chosen,
    others,
    off,
    fits: longest >= median * TOO_SHORT && shortest <= median * TOO_LONG,
  };
}

/** A maze that has been carved, as far as it matters to carveFitting. */
export interface Carved {
  readonly ends: Pick<Ends, 'off' | 'fits'>;
  /**
   * Whether it is free of dead areas (see settleEnds), with hallways that
   * are long enough at its stairways (see lengthenHalls).
   */
  readonly settled: boolean;
}

/**
 * Carves a maze, and carves again, up to `CARVE_ATTEMPTS` in all, while it
 * is too short or too long, and up to `SETTLE_ATTEMPTS` while every one so
 * far is not settled. If none fits, the closest of those settled is used.
 */
export function carveFitting<T extends Carved>(carve: () => T): T {
  let best = carve();
  for (
    let i = 1;
    (i < CARVE_ATTEMPTS && !best.ends.fits) ||
    (i < SETTLE_ATTEMPTS && !best.settled);
    i++
  ) {
    const next = carve();
    const isBetter =
      next.settled === best.settled
        ? (next.ends.fits && !best.ends.fits) || next.ends.off < best.ends.off
        : next.settled;
    if (isBetter) {
      best = next;
    }
  }
  return best;
}
