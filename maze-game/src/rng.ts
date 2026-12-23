/** A function returning a pseudo-random number in [0, 1). */
export type Rng = () => number;

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const UINT32_RANGE = 0x100000000;
const SEED_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const SEED_LENGTH = 6;

/** Hashes a string to a 32-bit unsigned integer (FNV-1a). */
export function hashSeed(seed: string): number {
  let hash = FNV_OFFSET;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
}

/** The constants of the mulberry32 generator. */
const MULBERRY = {
  step: 0x6d2b79f5,
  shiftA: 15,
  shiftB: 7,
  shiftC: 14,
  odd: 61,
};

/** Creates a deterministic generator (mulberry32) from a string seed. */
export function createRng(seed: string): Rng {
  let state = hashSeed(seed);
  return () => {
    state = (state + MULBERRY.step) | 0;
    let t = Math.imul(state ^ (state >>> MULBERRY.shiftA), 1 | state);
    t = (t + Math.imul(t ^ (t >>> MULBERRY.shiftB), MULBERRY.odd | t)) ^ t;
    return ((t ^ (t >>> MULBERRY.shiftC)) >>> 0) / UINT32_RANGE;
  };
}

/** Returns an integer in [0, maxExclusive). */
export function randomInt(rng: Rng, maxExclusive: number): number {
  return Math.floor(rng() * maxExclusive);
}

/** Shuffles the array in place (Fisher-Yates) and returns it. */
export function shuffle<T>(rng: Rng, items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(rng, i + 1);
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

/** Generates a short, human-shareable seed string. */
export function randomSeed(source: Rng = Math.random): string {
  let seed = '';
  for (let i = 0; i < SEED_LENGTH; i++) {
    seed += SEED_ALPHABET.charAt(randomInt(source, SEED_ALPHABET.length));
  }
  return seed;
}
