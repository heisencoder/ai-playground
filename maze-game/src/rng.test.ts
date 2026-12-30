import { describe, expect, it } from 'vitest';
import { createRng, hashSeed, randomInt, randomSeed, shuffle } from './rng';

describe('rng', () => {
  it('produces the same sequence for the same seed', () => {
    const a = createRng('seed');
    const b = createRng('seed');
    for (let i = 0; i < 20; i++) {
      expect(a()).toBe(b());
    }
  });

  it('produces different sequences for different seeds', () => {
    expect(createRng('one')()).not.toBe(createRng('two')());
    expect(hashSeed('one')).not.toBe(hashSeed('two'));
  });

  it('stays within [0, 1)', () => {
    const rng = createRng('range');
    for (let i = 0; i < 1000; i++) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('randomInt stays below its bound', () => {
    const rng = createRng('ints');
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      seen.add(randomInt(rng, 4));
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
  });

  it('shuffle keeps every element', () => {
    const items = shuffle(createRng('shuffle'), [1, 2, 3, 4, 5, 6]);
    expect([...items].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('randomSeed yields a short alphanumeric string', () => {
    expect(randomSeed(createRng('s'))).toMatch(/^[a-z0-9]{6}$/);
  });
});
