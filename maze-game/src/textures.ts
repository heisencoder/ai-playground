/** Texels along each side of the brick texture; one side is a wall high. */
export const TEXTURE_SIZE = 256;

/** Brick courses up a wall, bricks along one world unit, and mortar width. */
const COURSES = 8;
const BRICKS_PER_COURSE = 4;
const MORTAR_SHARE = 1 / 10;
const MORTAR_BRIGHTNESS = 0.35;
const HASH_SCALE = 43758.5453;

/** Deterministic pseudo-random value in [0, 1) for a pair of integers. */
export function hash2(x: number, y: number): number {
  const value = Math.sin(x * 127.1 + y * 311.7) * HASH_SCALE;
  return value - Math.floor(value);
}

/**
 * Builds a square grayscale brick texture (brightness 0..1, row-major). The
 * wall shader multiplies it by the palette's wall color.
 */
export function createBrickTexture(size = TEXTURE_SIZE): Float32Array {
  const texture = new Float32Array(size * size);
  const brickHeight = size / COURSES;
  const brickWidth = size / BRICKS_PER_COURSE;
  const mortar = brickHeight * MORTAR_SHARE;
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / brickHeight);
    const offset = (row & 1) * (brickWidth / 2);
    for (let x = 0; x < size; x++) {
      const shifted = (x + offset) % size;
      const column = Math.floor(shifted / brickWidth);
      const isMortar =
        y % brickHeight < mortar || shifted % brickWidth < mortar;
      const brick = 0.7 + 0.3 * hash2(column + row * 7, row);
      const grain = 0.88 + 0.12 * hash2(x, y);
      texture[y * size + x] = (isMortar ? MORTAR_BRIGHTNESS : brick) * grain;
    }
  }
  return texture;
}
