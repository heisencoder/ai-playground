import { describe, expect, it } from 'vitest';
import { clamp01, easeInOut, hash2, hash3, smoothstep } from './math';

describe('easing', () => {
  it('clamps to 0..1', () => {
    expect(clamp01(-2)).toBe(0);
    expect(clamp01(0.3)).toBe(0.3);
    expect(clamp01(2)).toBe(1);
  });

  it('eases from 0 to 1 through the middle, gently at both ends', () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(0.5)).toBe(0.5);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.1)).toBeLessThan(0.1);
    expect(easeInOut(0.9)).toBeGreaterThan(0.9);
  });

  it('steps smoothly between two edges', () => {
    expect(smoothstep(2, 4, 1)).toBe(0);
    expect(smoothstep(2, 4, 3)).toBe(0.5);
    expect(smoothstep(2, 4, 5)).toBe(1);
    // With the edges the other way around it falls instead of rising.
    expect(smoothstep(4, 2, 1)).toBe(1);
  });
});

describe('hashes', () => {
  it('give the same value in 0..1 every time, and spread values out', () => {
    const values = new Set<number>();
    for (let x = 0; x < 30; x++) {
      for (let y = 0; y < 30; y++) {
        const value = hash2(x, y);
        expect(value).toBe(hash2(x, y));
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(1);
        values.add(Math.floor(value * 10));
      }
    }
    expect(values.size).toBe(10);
  });

  it('take a third number that changes the value', () => {
    expect(hash3(3, 4, 0)).toBe(hash2(3, 4));
    expect(hash3(3, 4, 1)).not.toBe(hash2(3, 4));
  });
});
