import { describe, expect, it } from 'vitest';
import { FOG_END, FOG_START, intensityFor, lightLevel } from './falloff';

describe('lightLevel', () => {
  const REACH = 6;
  const intensity = intensityFor(REACH);
  const at = (distance: number): number =>
    lightLevel(intensity, distance * distance);
  /** Distance at which the bare light is down to a given level. */
  const where = (level: number): number => Math.sqrt(intensity / level);

  it('follows the inverse-square law where the fog has not set in', () => {
    const clear = where(FOG_START);
    const full = where(1);
    for (let d = full * 1.05; d < clear; d += 0.1) {
      expect(at(d)).toBeCloseTo(intensity / (d * d), 10);
    }
    // Twice as far, a quarter of the light.
    const d = full * 1.1;
    expect(at(d * 2) / at(d)).toBeCloseTo(0.25, 10);
  });

  it('is fully lit close to the light, including at the light itself', () => {
    expect(at(0)).toBe(1);
    expect(at(where(1) * 0.9)).toBe(1);
  });

  it('is swallowed by the fog once the light is down to a tenth', () => {
    expect(where(FOG_END)).toBeCloseTo(REACH);
    expect(at(REACH)).toBeCloseTo(0, 10);
    expect(at(REACH * 1.01)).toBe(0);
    expect(at(REACH * 3)).toBe(0);
    expect(at(REACH * 0.98)).toBeGreaterThan(0);
  });

  it('fades into the fog without a step', () => {
    let previous = at(0);
    for (let d = 0.02; d < REACH * 1.2; d += 0.02) {
      const level = at(d);
      expect(level).toBeLessThanOrEqual(previous);
      expect(previous - level).toBeLessThan(0.03);
      previous = level;
    }
  });
});
