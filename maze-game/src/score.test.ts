import { describe, expect, it } from 'vitest';
import { MAX_STARS, parTimeMs, starsFor } from './score';

describe('parTimeMs', () => {
  it('grows with the number of cells, on every floor', () => {
    expect(parTimeMs(20, 10)).toBe(2 * parTimeMs(10, 10));
    expect(parTimeMs(10, 10, 2)).toBe(2 * parTimeMs(10, 10));
  });
});

describe('starsFor', () => {
  const base = { width: 10, height: 10, totalRubies: 8 };
  const slow = parTimeMs(10, 10) + 1;

  it('awards one star for escaping', () => {
    expect(starsFor({ ...base, rubiesCollected: 0, elapsedMs: slow })).toBe(1);
  });

  it('awards one more for every ruby, and one for beating par', () => {
    expect(starsFor({ ...base, rubiesCollected: 8, elapsedMs: slow })).toBe(2);
    expect(starsFor({ ...base, rubiesCollected: 3, elapsedMs: 1000 })).toBe(2);
    expect(starsFor({ ...base, rubiesCollected: 8, elapsedMs: 1000 })).toBe(
      MAX_STARS,
    );
  });

  it('allows more time on a board with two floors', () => {
    const run = { ...base, rubiesCollected: 8, elapsedMs: slow };
    expect(starsFor({ ...run, floors: 2 })).toBe(MAX_STARS);
  });
});
