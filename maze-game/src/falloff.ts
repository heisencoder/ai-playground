/**
 * How light fades with distance. Every light in the maze follows the
 * inverse-square law, and a black fog swallows whatever is left once the
 * light gets weak: the fog starts where the light is down to `FOG_START`
 * and is complete where it would be down to `FOG_END`. The shaders apply
 * the same rule to the player's torch (see `LIGHTING_GLSL`).
 */
export const FOG_START = 0.2;
export const FOG_END = 0.1;

/** Keeps the brightness finite at the light itself. */
const MIN_DISTANCE_SQUARED = 1e-6;

/** Intensity of a light that the fog swallows completely at `reach`. */
export function intensityFor(reach: number): number {
  return FOG_END * reach * reach;
}

/**
 * Brightness (0..1) of a light of the given intensity at a squared
 * distance from it. Surfaces close enough to be fully lit stay at 1.
 */
export function lightLevel(intensity: number, distanceSquared: number): number {
  const raw = Math.min(
    1,
    intensity / Math.max(distanceSquared, MIN_DISTANCE_SQUARED),
  );
  const clear = Math.min(
    1,
    Math.max(0, (raw - FOG_END) / (FOG_START - FOG_END)),
  );
  return raw * clear * clear * (3 - 2 * clear);
}
