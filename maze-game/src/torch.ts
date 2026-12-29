/** Torch range, in cells lit ahead of the player. */
export const TORCH_START = 5;
/** The lowest it gets, once the player has explored for a while. */
export const TORCH_MIN = 1;
export const TORCH_MAX = 10;
/** New cells explored for each cell that the lowest range comes down. */
const CELLS_PER_LOWER_MIN = 30;

export type GemKind = 'sapphire' | 'ruby';

/** Range gained by picking up a gem of each kind. */
export const GEM_BOOST: Readonly<Record<GemKind, number>> = {
  sapphire: 1,
  ruby: 5,
};

/** Range gained by picking up a number of gems, `rubies` of them rubies. */
export function boostOf(gems: number, rubies: number): number {
  return (gems - rubies) * GEM_BOOST.sapphire + rubies * GEM_BOOST.ruby;
}

/**
 * The lowest range of the torch once the player has walked into a number of
 * new cells. It starts at the range that the torch starts with, so that
 * beginners have time to get used to the game.
 */
export function lowestTorch(explored: number): number {
  return Math.max(
    TORCH_MIN,
    TORCH_START - Math.floor(explored / CELLS_PER_LOWER_MIN),
  );
}

/**
 * How long a step takes a player, turns included, on boards of some sizes:
 * those who play the larger ones are more practiced. In seconds.
 */
const PACES: readonly { readonly size: number; readonly seconds: number }[] = [
  { size: 10, seconds: 2 },
  { size: 20, seconds: 1 },
  { size: 30, seconds: 0.7 },
];

/**
 * The steady pace that a board is meant for, in seconds per step: evenly
 * between those of `PACES`, and that of the nearest beyond them.
 */
export function paceFor(width: number, height: number): number {
  const size = Math.sqrt(width * height);
  let slower = PACES[0];
  for (const faster of PACES) {
    if (size <= faster.size) {
      const span = faster.size - slower.size;
      const share = span === 0 ? 0 : (size - slower.size) / span;
      return slower.seconds + (faster.seconds - slower.seconds) * share;
    }
    slower = faster;
  }
  return slower.seconds;
}

/**
 * How fast the torch dims follows from the gems on the board: all the range
 * they add is lost again over `STEPS_PER_CELL` steps for each cell of it, at
 * the pace that the board is meant for. A player who takes fewer steps or
 * less time gains range, and one who takes more loses it.
 *
 * Measured on a player who explores at random at that pace, walking out of
 * each dead end again, until the exit is found: with this value the torch
 * lights a little over five cells on average. On boards from 20x20 on with
 * two floors it is within a cell of its minimum for about 14% to 18% of the
 * time, and on 10x10 hardly ever, as the lowest range is higher at first. A
 * larger value makes it brighter, with less time near the minimum.
 */
const STEPS_PER_CELL = 1.9;
/** Share of the loss of a step into a new cell that is for the new cell. */
const NEW_CELL_SHARE = 1 / 7;

/** How fast the torch dims on one board. */
export interface TorchRates {
  /** Range lost per second of play. */
  readonly perSecond: number;
  /**
   * Range lost by stepping into a cell for the first time. Stepping into
   * one already visited costs nothing but the time it takes.
   */
  readonly perNewCell: number;
}

/**
 * Dimming rates for a board with some cells on all floors, with gems that
 * add up to `boost` (see boostOf), meant for a pace in seconds per step.
 */
export function torchRatesFor(
  cells: number,
  boost: number,
  pace: number,
): TorchRates {
  const lossPerStep = boost / (cells * STEPS_PER_CELL);
  return {
    perSecond: (lossPerStep * (1 - NEW_CELL_SHARE)) / pace,
    perNewCell: lossPerStep * NEW_CELL_SHARE,
  };
}

/** Keeps a range within what the torch can have: see lowestTorch. */
export function clampTorch(range: number, lowest = TORCH_MIN): number {
  return Math.min(TORCH_MAX, Math.max(lowest, range));
}

/** Whole cells of corridor the torch lights well enough to map. */
export function torchCells(range: number): number {
  return Math.round(clampTorch(range));
}
