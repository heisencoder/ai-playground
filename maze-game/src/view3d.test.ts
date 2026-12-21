import { describe, expect, it } from 'vitest';
import { verticalFov, VIEW_HALF_WIDTH } from './view3d';

const RADIANS_PER_DEGREE = Math.PI / 180;

/** Tangent of half the horizontal view for a screen shape. */
function halfWidth(aspect: number): number {
  return Math.tan((verticalFov(aspect) * RADIANS_PER_DEGREE) / 2) * aspect;
}

describe('verticalFov', () => {
  it('keeps the same horizontal view on ordinary screens', () => {
    for (const aspect of [0.8, 1, 4 / 3, 16 / 9, 2.4]) {
      expect(halfWidth(aspect)).toBeCloseTo(VIEW_HALF_WIDTH);
    }
  });

  it('stops widening the vertical view on very narrow screens', () => {
    expect(verticalFov(0.4)).toBe(verticalFov(0.74));
    expect(halfWidth(0.4)).toBeLessThan(VIEW_HALF_WIDTH);
    expect(verticalFov(0.4)).toBeLessThan(100);
  });

  it('stops narrowing the vertical view on very wide screens', () => {
    expect(verticalFov(4)).toBe(verticalFov(2.67));
    expect(verticalFov(4)).toBeGreaterThan(30);
  });
});
