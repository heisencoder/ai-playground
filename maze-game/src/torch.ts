/** Torch range, in cells lit ahead of the player. */
export const TORCH_START = 5;
/** At the minimum only the cell the player stands in is lit. */
export const TORCH_MIN = 0;
export const TORCH_MAX = 10;
/** Range gained by picking up a gem. */
export const TORCH_GEM_BOOST = 1;

/**
 * Dimming costs, as multiples of the board's "gem light per cell": the range
 * that the board's gems add, spread over all of its cells. Scaling by that
 * keeps the balance between dimming and gems the same on every board size.
 *
 * A player on a direct route who picks up the gems in view gains about 0.45
 * of that unit per step, and so does one who explores at random, because
 * gems sit in the dead ends that exploring finds. What separates them is
 * pace: with these costs the torch gains range below roughly 0.6 seconds per
 * step and loses it above that.
 */
const VISITED_CELL_COST = 0.05;
/** Stepping into a cell for the first time costs this many times more. */
const NEW_CELL_FACTOR = 2;
const COST_PER_SECOND = 0.6;

/** How fast the torch dims on one board. */
export interface TorchRates {
  /** Range lost per second of play. */
  readonly perSecond: number;
  /** Range lost by stepping into a cell that was already visited. */
  readonly perVisitedCell: number;
  /** Range lost by stepping into a cell for the first time. */
  readonly perNewCell: number;
}

/** Dimming rates for a board with the given number of gems. */
export function torchRatesFor(
  width: number,
  height: number,
  totalGems: number,
): TorchRates {
  const gemLightPerCell = (totalGems * TORCH_GEM_BOOST) / (width * height);
  const perVisitedCell = gemLightPerCell * VISITED_CELL_COST;
  return {
    perSecond: gemLightPerCell * COST_PER_SECOND,
    perVisitedCell,
    perNewCell: perVisitedCell * NEW_CELL_FACTOR,
  };
}

export function clampTorch(range: number): number {
  return Math.min(TORCH_MAX, Math.max(TORCH_MIN, range));
}

/** Whole cells of corridor the torch lights well enough to map. */
export function torchCells(range: number): number {
  return Math.round(clampTorch(range));
}
