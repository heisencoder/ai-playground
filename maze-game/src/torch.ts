/** Torch range, in cells lit ahead of the player. */
export const TORCH_START = 5;
/** At the minimum only the cell the player stands in is lit. */
export const TORCH_MIN = 0;
export const TORCH_MAX = 10;
/** Range gained by picking up a gem. */
export const TORCH_GEM_BOOST = 1;

/** Cells of a board for each gem that the dimming is matched to. */
const CELLS_PER_MATCHED_GEM = 12;
/** The most gems it is matched to: the torch dims more slowly beyond that. */
const MAX_MATCHED_GEMS = 40;

/**
 * Dimming costs, as multiples of a board's "light per cell": the range that
 * one gem for every `CELLS_PER_MATCHED_GEM` cells would add, spread over
 * all cells. The larger the board, the longer its routes are and the more
 * slowly the torch dims, from the size on where `MAX_MATCHED_GEMS` counts.
 *
 * How many gems a board really has follows from these costs: see gems.ts.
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

/** Dimming rates for a board with the given number of cells, on all floors. */
export function torchRatesFor(cells: number): TorchRates {
  const matchedGems = Math.min(
    MAX_MATCHED_GEMS,
    Math.max(1, Math.round(cells / CELLS_PER_MATCHED_GEM)),
  );
  const lightPerCell = (matchedGems * TORCH_GEM_BOOST) / cells;
  return {
    perSecond: lightPerCell * COST_PER_SECOND,
    perNewCell: lightPerCell * COST_PER_NEW_CELL,
  };
}

export function clampTorch(range: number): number {
  return Math.min(TORCH_MAX, Math.max(TORCH_MIN, range));
}

/** Whole cells of corridor the torch lights well enough to map. */
export function torchCells(range: number): number {
  return Math.round(clampTorch(range));
}
