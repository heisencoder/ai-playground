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
 * Gems in view of the way out are meant to make up for these costs at a
 * steady pace, some wrong turns included: see routeGemCount in gems.ts. A slower
 * player, or one who strays farther, loses range.
 */
const COST_PER_NEW_CELL = 0.1;
const COST_PER_SECOND = 0.6;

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

/** Dimming rates for a board with the given number of gems. */
export function torchRatesFor(
  width: number,
  height: number,
  totalGems: number,
): TorchRates {
  const gemLightPerCell = (totalGems * TORCH_GEM_BOOST) / (width * height);
  return {
    perSecond: gemLightPerCell * COST_PER_SECOND,
    perNewCell: gemLightPerCell * COST_PER_NEW_CELL,
  };
}

export function clampTorch(range: number): number {
  return Math.min(TORCH_MAX, Math.max(TORCH_MIN, range));
}

/** Whole cells of corridor the torch lights well enough to map. */
export function torchCells(range: number): number {
  return Math.round(clampTorch(range));
}
