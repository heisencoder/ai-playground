/** Torch range, in cells lit ahead of the player. */
export const TORCH_START = 5;
/** At the minimum only the cell the player stands in is lit. */
export const TORCH_MIN = 0;
export const TORCH_MAX = 10;
/** Range gained by picking up a gem. */
export const TORCH_GEM_BOOST = 3;

/**
 * How fast the torch dims follows from the gems on the board: all the range
 * they add is lost again over `STEPS_PER_CELL` steps for each cell of it,
 * at a steady pace of `SECONDS_PER_STEP`. A player who takes fewer steps or
 * less time gains range, and one who takes more loses it.
 *
 * Measured on a player who explores at random at that pace, walking out of
 * each dead end again, until the exit is found: with these values the torch
 * lights about five cells on average on every size of board. On 20x20 with
 * two floors it is below one cell for about a tenth of the time. A larger
 * `TORCH_GEM_BOOST` makes the torch swing more between bright and dark; a
 * larger `STEPS_PER_CELL` makes it brighter.
 */
const STEPS_PER_CELL = 1.85;
export const SECONDS_PER_STEP = 1;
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

/** Dimming rates for a board with some cells and gems, on all floors. */
export function torchRatesFor(cells: number, gems: number): TorchRates {
  const lossPerStep = (gems * TORCH_GEM_BOOST) / (cells * STEPS_PER_CELL);
  return {
    perSecond: (lossPerStep * (1 - NEW_CELL_SHARE)) / SECONDS_PER_STEP,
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
