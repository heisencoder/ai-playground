/** Angles in radians. */
export const HALF_TURN = Math.PI;
export const FULL_TURN = 2 * HALF_TURN;
export const QUARTER_TURN = HALF_TURN / 2;
export const EIGHTH_TURN = QUARTER_TURN / 2;
export const DEGREES_PER_RADIAN = 180 / HALF_TURN;

/** Lengths closer than this, in world units, count as the same. */
export const EPSILON = 1e-6;

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** The slope of the Hermite curve at its middle, and its other coefficient. */
const EASE_SLOPE = 3;
const EASE_CURVE = 2;

/** Eases 0..1 to 0..1, starting and ending gently. */
export function easeInOut(t: number): number {
  return t * t * (EASE_SLOPE - EASE_CURVE * t);
}

/** 0 below `low`, 1 above `high`, and eased between them. */
export function smoothstep(low: number, high: number, value: number): number {
  return easeInOut(clamp01((value - low) / (high - low)));
}

/** Multipliers that scatter the values of `hash2` and `hash3`. */
const HASH_X = 127.1;
const HASH_Y = 311.7;
const HASH_Z = 74.7;
const HASH_SCALE = 43758.5453;

/** Deterministic pseudo-random value in [0, 1) for three numbers. */
export function hash3(x: number, y: number, z: number): number {
  const value = Math.sin(x * HASH_X + y * HASH_Y + z * HASH_Z) * HASH_SCALE;
  return value - Math.floor(value);
}

/** Deterministic pseudo-random value in [0, 1) for a pair of integers. */
export function hash2(x: number, y: number): number {
  return hash3(x, y, 0);
}

/** A value in -0.5..0.5 from a value in 0..1. */
export function centered(value: number): number {
  return value - 0.5;
}
