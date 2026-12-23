import { describe, expect, it } from 'vitest';
import { fullMapLayout } from './minimap';

describe('fullMapLayout', () => {
  const COLUMNS = 10;
  const ROWS = 8;

  it('centers one floor on the screen', () => {
    const { scale, origins } = fullMapLayout(1000, 600, 1, COLUMNS, ROWS);
    expect(origins).toHaveLength(1);
    expect(origins[0].x + (COLUMNS * scale) / 2).toBeCloseTo(500);
    expect(origins[0].y + (ROWS * scale) / 2).toBeCloseTo(300);
  });

  it('puts two floors side by side on a wide screen', () => {
    const { scale, origins } = fullMapLayout(1000, 600, 2, COLUMNS, ROWS);
    expect(origins[1].y).toBe(origins[0].y);
    expect(origins[1].x).toBeGreaterThanOrEqual(origins[0].x + COLUMNS * scale);
    expect(origins[1].x + COLUMNS * scale).toBeLessThanOrEqual(1000);
  });

  it('puts one above the other on a tall screen', () => {
    const { scale, origins } = fullMapLayout(600, 1000, 2, COLUMNS, ROWS);
    expect(origins[1].x).toBe(origins[0].x);
    expect(origins[1].y).toBeGreaterThanOrEqual(origins[0].y + ROWS * scale);
    expect(origins[1].y + ROWS * scale).toBeLessThanOrEqual(1000);
  });

  it('keeps the largest board inside the screen', () => {
    const { scale, origins } = fullMapLayout(1000, 600, 2, 40, 40);
    for (const origin of origins) {
      expect(origin.x).toBeGreaterThanOrEqual(0);
      expect(origin.y).toBeGreaterThanOrEqual(0);
      expect(origin.x + 40 * scale).toBeLessThanOrEqual(1000);
      expect(origin.y + 40 * scale).toBeLessThanOrEqual(600);
    }
  });
});
