const PAR_MS_PER_CELL = 1200;
export const MAX_STARS = 3;

export interface RunResult {
  readonly elapsedMs: number;
  readonly gemsCollected: number;
  readonly totalGems: number;
  readonly width: number;
  readonly height: number;
}

/** Target time for a board; beating it earns a star. */
export function parTimeMs(width: number, height: number): number {
  return width * height * PAR_MS_PER_CELL;
}

/** One star for escaping, one for every gem, one for beating par time. */
export function starsFor(result: RunResult): number {
  let stars = 1;
  if (result.gemsCollected >= result.totalGems) {
    stars += 1;
  }
  if (result.elapsedMs <= parTimeMs(result.width, result.height)) {
    stars += 1;
  }
  return stars;
}
