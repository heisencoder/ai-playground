/** Torch range, in cells lit ahead of the player. */
export const TORCH_START = 5;
/** At the minimum only the cell the player stands in is lit. */
export const TORCH_MIN = 0;
export const TORCH_MAX = 10;
/** Range gained by picking up a gem. */
export const TORCH_GEM_BOOST = 1;

/**
 * How long a step takes a player, turns included, on boards of some sizes:
 * those who play the larger ones are more practiced. In seconds.
 */
const PACES: readonly { readonly size: number; readonly seconds: number }[] = [
  { size: 10, seconds: 2 },
  { size: 20, seconds: 1 },
  { size: 30, seconds: 0.7 },
  { size: 40, seconds: 0.5 },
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
 * lights about four to five cells on average, and on boards from 20x20 on it
 * is below one cell for about 4% to 8% of the time. A larger value makes it
 * brighter, with less time in the dark.
 */
const STEPS_PER_CELL = 1.8;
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
 * Dimming rates for a board with some cells and gems, on all floors, meant
 * for a pace in seconds per step.
 */
export function torchRatesFor(
  cells: number,
  gems: number,
  pace: number,
): TorchRates {
  const lossPerStep = (gems * TORCH_GEM_BOOST) / (cells * STEPS_PER_CELL);
  return {
    perSecond: (lossPerStep * (1 - NEW_CELL_SHARE)) / pace,
    perNewCell: lossPerStep * NEW_CELL_SHARE,
  };
}

export function clampTorch(range: number): number {
  return Math.min(TORCH_MAX, Math.max(TORCH_MIN, range));
}

/** Whole cells of corridor the torch lights well enough to map. */
export function torchCells(range: number): number {
  return Math.round(clampTorch(range));
}
