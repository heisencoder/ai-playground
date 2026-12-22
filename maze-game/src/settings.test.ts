import { describe, expect, it } from 'vitest';
import { parTimeMs, starsFor } from './score';
import {
  buildQuery,
  DEFAULT_SIZE,
  formatTime,
  loadBest,
  MAX_SIZE,
  MIN_SIZE,
  parseSeed,
  parseSize,
  readQuery,
  saveBest,
  type KeyValueStore,
} from './settings';

function memoryStore(): KeyValueStore {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('parseSize', () => {
  it('defaults to a 10x10 board', () => {
    expect(DEFAULT_SIZE).toBe(10);
    expect(parseSize(null)).toBe(10);
    expect(parseSize(undefined)).toBe(10);
    expect(parseSize('  ')).toBe(10);
    expect(parseSize('abc')).toBe(10);
  });

  it('accepts and rounds valid sizes', () => {
    expect(parseSize('15')).toBe(15);
    expect(parseSize('7.6')).toBe(8);
  });

  it('clamps to the supported range', () => {
    expect(parseSize('0')).toBe(MIN_SIZE);
    expect(parseSize('-4')).toBe(MIN_SIZE);
    expect(parseSize('999')).toBe(MAX_SIZE);
    expect(parseSize('Infinity')).toBe(DEFAULT_SIZE);
  });
});

describe('query string', () => {
  it('reads size and seed', () => {
    expect(readQuery('?size=12&seed=hello')).toEqual({
      size: 12,
      seed: 'hello',
      floors: 2,
    });
    expect(readQuery('')).toEqual({ size: 10, seed: null, floors: 2 });
    expect(readQuery('?floors=1').floors).toBe(1);
  });

  it('round-trips through buildQuery', () => {
    expect(readQuery(buildQuery(8, 'a b&c'))).toEqual({
      size: 8,
      seed: 'a b&c',
      floors: 2,
    });
    expect(readQuery(buildQuery(8, 'x', 1)).floors).toBe(1);
  });

  it('trims and limits seeds', () => {
    expect(parseSeed('  x  ')).toBe('x');
    expect(parseSeed('   ')).toBeNull();
    expect(parseSeed('x'.repeat(100))).toHaveLength(32);
  });
});

describe('best times', () => {
  it('stores only improvements, per board size', () => {
    const store = memoryStore();
    expect(loadBest(store, 10)).toBeNull();
    expect(saveBest(store, 10, 5000)).toBe(true);
    expect(saveBest(store, 10, 6000)).toBe(false);
    expect(loadBest(store, 10)).toBe(5000);
    expect(saveBest(store, 10, 4000)).toBe(true);
    expect(loadBest(store, 10)).toBe(4000);
    expect(loadBest(store, 11)).toBeNull();
  });

  it('survives unavailable or corrupt storage', () => {
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(loadBest(broken, 10)).toBeNull();
    expect(saveBest(broken, 10, 1000)).toBe(true);
    const corrupt = memoryStore();
    corrupt.setItem('maze-game:best:10', 'nope');
    expect(loadBest(corrupt, 10)).toBeNull();
  });
});

describe('formatTime', () => {
  it('formats minutes, seconds and tenths', () => {
    expect(formatTime(0)).toBe('0:00.0');
    expect(formatTime(1234)).toBe('0:01.2');
    expect(formatTime(61_950)).toBe('1:01.9');
    expect(formatTime(-5)).toBe('0:00.0');
  });
});

describe('stars', () => {
  const base = { width: 10, height: 10, totalGems: 8 };

  it('awards one star for escaping', () => {
    const slow = parTimeMs(10, 10) + 1;
    expect(starsFor({ ...base, gemsCollected: 0, elapsedMs: slow })).toBe(1);
  });

  it('awards more for gems and speed', () => {
    const slow = parTimeMs(10, 10) + 1;
    expect(starsFor({ ...base, gemsCollected: 8, elapsedMs: slow })).toBe(2);
    expect(starsFor({ ...base, gemsCollected: 3, elapsedMs: 1000 })).toBe(2);
    expect(starsFor({ ...base, gemsCollected: 8, elapsedMs: 1000 })).toBe(3);
  });
});
