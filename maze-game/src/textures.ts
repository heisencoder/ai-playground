export const TEXTURE_SIZE = 64;

const BRICK_HEIGHT = 8;
const BRICK_WIDTH = 16;
const MORTAR = 1;
const MORTAR_BRIGHTNESS = 0.35;
const HASH_SCALE = 43758.5453;

/** Deterministic pseudo-random value in [0, 1) for a pair of integers. */
export function hash2(x: number, y: number): number {
  const value = Math.sin(x * 127.1 + y * 311.7) * HASH_SCALE;
  return value - Math.floor(value);
}

/**
 * Builds a square greyscale brick texture (brightness 0..1, row-major). The
 * renderer multiplies it by the palette's wall colour.
 */
export function createBrickTexture(): Float32Array {
  const texture = new Float32Array(TEXTURE_SIZE * TEXTURE_SIZE);
  for (let y = 0; y < TEXTURE_SIZE; y++) {
    const row = Math.floor(y / BRICK_HEIGHT);
    const offset = (row & 1) * (BRICK_WIDTH / 2);
    for (let x = 0; x < TEXTURE_SIZE; x++) {
      const shifted = (x + offset) % TEXTURE_SIZE;
      const column = Math.floor(shifted / BRICK_WIDTH);
      const isMortar =
        y % BRICK_HEIGHT < MORTAR || shifted % BRICK_WIDTH < MORTAR;
      const brick = 0.7 + 0.3 * hash2(column + row * 7, row);
      const grain = 0.88 + 0.12 * hash2(x, y);
      texture[y * TEXTURE_SIZE + x] =
        (isMortar ? MORTAR_BRIGHTNESS : brick) * grain;
    }
  }
  return texture;
}
