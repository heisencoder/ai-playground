const PAR_MS_PER_CELL = 1200;
export const MAX_STARS = 3;

export interface RunResult {
  readonly elapsedMs: number;
  readonly rubiesCollected: number;
  readonly totalRubies: number;
  readonly width: number;
  readonly height: number;
  /** Floors of the board: 1 unless given. */
  readonly floors?: number;
}

/** Target time for a board; beating it earns a star. */
export function parTimeMs(width: number, height: number, floors = 1): number {
  return width * height * floors * PAR_MS_PER_CELL;
}

/** One star for escaping, one for every ruby, one for beating par time. */
export function starsFor(result: RunResult): number {
  let stars = 1;
  if (result.rubiesCollected >= result.totalRubies) {
    stars += 1;
  }
  if (
    result.elapsedMs <= parTimeMs(result.width, result.height, result.floors)
  ) {
    stars += 1;
  }
  return stars;
}
