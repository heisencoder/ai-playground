import type { Rgb } from './palette';
import { hash2 } from './textures';

/** Kinds of marks that can be on a wall face. 0 means a bare wall. */
export const DECAL_NONE = 0;
export const DECAL_MOSS_PATCH = 1;
export const DECAL_MOSS_TUFT = 2;
export const DECAL_MOSS_CREEPING = 3;
export const DECAL_MOSS_HANGING = 4;
export const DECAL_GLOW_MOSS = 5;
export const DECAL_CRACK_LONG = 6;
export const DECAL_CRACK_SHORT = 7;
export const DECAL_STAIN = 8;
export const DECAL_COBWEB = 9;
export const DECAL_TALLY = 10;
export const DECAL_COUNT = 11;

export const MOSS_DECALS: readonly number[] = [
  DECAL_MOSS_PATCH,
  DECAL_MOSS_TUFT,
  DECAL_MOSS_CREEPING,
  DECAL_MOSS_HANGING,
];

export interface Decal {
  /** Coverage 0..1 per texel, row-major, DECAL_SIZE square. */
  readonly alpha: Float32Array;
  /** Color the wall is blended toward where the decal covers it. */
  readonly color: Rgb;
  /** Light the decal gives off by itself, 0 for none. */
  readonly emissive: number;
}

const MOSS_COLOR: Rgb = [58, 104, 44];
const GLOW_MOSS_COLOR: Rgb = [150, 164, 62];
const CRACK_COLOR: Rgb = [18, 14, 12];
const STAIN_COLOR: Rgb = [30, 26, 22];
const COBWEB_COLOR: Rgb = [204, 204, 210];
const TALLY_COLOR: Rgb = [206, 196, 180];
/** Texels along each side of a decal; one side is a wall high. */
export const DECAL_SIZE = 128;
const SIZE = DECAL_SIZE;
/** Line art is laid out on a grid this fine and scaled up to the decal. */
const DRAWING_SIZE = 64;
const DRAWING_SCALE = SIZE / DRAWING_SIZE;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Smooth value noise in 0..1; `seed` selects an independent pattern. */
function noise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const corner = (cx: number, cy: number): number =>
    hash2(cx + seed * 57, cy + seed * 131);
  const top = corner(x0, y0) + (corner(x0 + 1, y0) - corner(x0, y0)) * sx;
  const bottom =
    corner(x0, y0 + 1) + (corner(x0 + 1, y0 + 1) - corner(x0, y0 + 1)) * sx;
  return top + (bottom - top) * sy;
}

/** Fills a texture from a function of (u, v), both 0..1 with v downward. */
function fill(alphaAt: (u: number, v: number) => number): Float32Array {
  const alpha = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      alpha[y * SIZE + x] = clamp01(
        alphaAt((x + 0.5) / SIZE, (y + 0.5) / SIZE),
      );
    }
  }
  return alpha;
}

/** Turns a soft mask (0..1) into ragged, patchy growth. */
function growth(mask: number, u: number, v: number, seed: number): number {
  const clumps = noise(u * 7, v * 7, seed);
  const specks = hash2(Math.floor(u * SIZE) + seed, Math.floor(v * SIZE));
  return (mask * (0.3 + 1.2 * clumps) - 0.42 + (specks - 0.5) * 0.3) / 0.25;
}

function blob(u: number, v: number, cx: number, cy: number, r: number): number {
  return clamp01(1 - Math.hypot(u - cx, v - cy) / r);
}

function mossPatch(): Float32Array {
  return fill((u, v) => growth(blob(u, v, 0.34, 0.72, 0.3) * 1.5, u, v, 1));
}

function mossTuft(): Float32Array {
  return fill((u, v) => {
    const mask = blob(u, v, 0.7, 0.36, 0.2) + blob(u, v, 0.56, 0.5, 0.13);
    return growth(mask * 1.6, u, v, 2);
  });
}

/** Moss that has spread up from the floor across the whole face. */
function mossCreeping(): Float32Array {
  return fill((u, v) => {
    const line = 0.42 + 0.3 * noise(u * 4, 0, 3);
    return growth(clamp01((v - line) / 0.22) * 1.3, u, v, 3);
  });
}

/** Moss hanging down from the top of the wall. */
function mossHanging(): Float32Array {
  return fill((u, v) => {
    const line = 0.2 + 0.3 * noise(u * 5, 0, 4);
    return growth(clamp01((line - v) / 0.18) * 1.3, u, v, 4);
  });
}

function glowMoss(): Float32Array {
  return fill((u, v) => {
    const mask = blob(u, v, 0.5, 0.56, 0.3) + blob(u, v, 0.3, 0.4, 0.14);
    return growth(mask * 1.5, u, v, 5);
  });
}

/**
 * Draws a line segment into a texture, keeping the larger coverage. The
 * coordinates are on the drawing grid.
 */
function stroke(
  alpha: Float32Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  strength: number,
): void {
  const steps = Math.ceil(
    Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 * DRAWING_SCALE,
  );
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    const left = Math.round((x0 + (x1 - x0) * t) * DRAWING_SCALE);
    const top = Math.round((y0 + (y1 - y0) * t) * DRAWING_SCALE);
    for (let y = top; y < top + DRAWING_SCALE; y++) {
      for (let x = left; x < left + DRAWING_SCALE; x++) {
        if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) {
          alpha[y * SIZE + x] = Math.max(alpha[y * SIZE + x], strength);
        }
      }
    }
  }
}

/**
 * A jagged crack: a wandering line from (x, y) heading `angle` radians, with
 * shorter branches splitting off it.
 */
function crack(
  alpha: Float32Array,
  x: number,
  y: number,
  angle: number,
  length: number,
  seed: number,
): void {
  let heading = angle;
  for (let i = 0; i < length; i++) {
    heading += (hash2(i, seed) - 0.5) * 1.3;
    // Pull back toward the overall direction so the crack keeps going.
    heading += (angle - heading) * 0.35;
    const step = 2 + hash2(seed, i) * 3;
    const nx = x + Math.cos(heading) * step;
    const ny = y + Math.sin(heading) * step;
    stroke(alpha, x, y, nx, ny, 0.9);
    if (length > 5 && hash2(i + 11, seed) < 0.22) {
      const side = hash2(i, seed + 5) < 0.5 ? -0.9 : 0.9;
      crack(
        alpha,
        nx,
        ny,
        heading + side,
        Math.floor(length / 3),
        seed + i + 1,
      );
    }
    x = nx;
    y = ny;
  }
}

function crackLong(): Float32Array {
  const alpha = new Float32Array(SIZE * SIZE);
  crack(alpha, DRAWING_SIZE * 0.42, 0, Math.PI * 0.52, 20, 7);
  return alpha;
}

function crackShort(): Float32Array {
  const alpha = new Float32Array(SIZE * SIZE);
  crack(alpha, DRAWING_SIZE * 0.92, DRAWING_SIZE * 0.3, Math.PI * 0.82, 9, 23);
  return alpha;
}

/** Dark streaks where water has run down from the top of the wall. */
function stain(): Float32Array {
  const streaks = [
    { u: 0.22, width: 0.035, length: 0.55 },
    { u: 0.31, width: 0.02, length: 0.3 },
    { u: 0.58, width: 0.05, length: 0.8 },
    { u: 0.66, width: 0.02, length: 0.45 },
    { u: 0.83, width: 0.03, length: 0.35 },
  ];
  return fill((u, v) => {
    let total = 0;
    for (const { u: center, width, length } of streaks) {
      const across =
        (u - center + (noise(v * 6, center * 9, 6) - 0.5) * 0.03) / width;
      total += Math.exp(-across * across) * clamp01(1 - v / length);
    }
    return total * 0.5;
  });
}

/**
 * A web spun across the top corner at the low end of the wall face. It is
 * only placed where another wall meets the face there (see cobwebFlip).
 */
function cobweb(): Float32Array {
  const alpha = new Float32Array(SIZE * SIZE);
  const reach = DRAWING_SIZE * 0.46;
  const spokes = 6;
  const ends: [number, number][] = [];
  for (let i = 0; i < spokes; i++) {
    const angle = (i / (spokes - 1)) * (Math.PI / 2);
    const length = reach * (0.75 + 0.25 * hash2(i, 31));
    const end: [number, number] = [
      Math.cos(angle) * length,
      Math.sin(angle) * length,
    ];
    ends.push(end);
    stroke(alpha, 0, 0, end[0], end[1], 0.55);
  }
  for (const ring of [0.35, 0.62, 0.88]) {
    for (let i = 0; i + 1 < spokes; i++) {
      // Threads sag toward the corner between spokes.
      const [ax, ay] = ends[i];
      const [bx, by] = ends[i + 1];
      const midX = ((ax + bx) / 2) * ring * 0.86;
      const midY = ((ay + by) / 2) * ring * 0.86;
      stroke(alpha, ax * ring, ay * ring, midX, midY, 0.4);
      stroke(alpha, midX, midY, bx * ring, by * ring, 0.4);
    }
  }
  return alpha;
}

/** Scratched tally marks: four strokes and one across. */
function tally(): Float32Array {
  const alpha = new Float32Array(SIZE * SIZE);
  const left = DRAWING_SIZE * 0.4;
  const top = DRAWING_SIZE * 0.5;
  const tall = DRAWING_SIZE * 0.13;
  for (let i = 0; i < 4; i++) {
    const x = left + i * 3;
    stroke(alpha, x, top + hash2(i, 41) * 2, x + 1, top + tall, 0.7);
  }
  stroke(alpha, left - 2, top + tall * 0.75, left + 11, top + tall * 0.2, 0.7);
  return alpha;
}

/** Share of a wall face, at each end, over which a decal fades out. */
const EDGE_FADE = 0.1;

/**
 * Fades a decal out toward both ends of its wall face, so that it does not
 * stop dead where the face meets the next wall.
 */
function fadeEnds(alpha: Float32Array): Float32Array {
  for (let x = 0; x < SIZE; x++) {
    const u = (x + 0.5) / SIZE;
    const t = clamp01(Math.min(u, 1 - u) / EDGE_FADE);
    const keep = t * t * (3 - 2 * t);
    for (let y = 0; y < SIZE; y++) {
      alpha[y * SIZE + x] *= keep;
    }
  }
  return alpha;
}

/** Builds every decal, indexed by kind. Index 0 is an empty placeholder. */
export function createDecals(): readonly Decal[] {
  const make = (alpha: Float32Array, color: Rgb, emissive = 0): Decal => ({
    alpha,
    color,
    emissive,
  });
  const decals: Decal[] = [];
  decals[DECAL_NONE] = make(new Float32Array(SIZE * SIZE), [0, 0, 0]);
  decals[DECAL_MOSS_PATCH] = make(fadeEnds(mossPatch()), MOSS_COLOR);
  decals[DECAL_MOSS_TUFT] = make(fadeEnds(mossTuft()), MOSS_COLOR);
  decals[DECAL_MOSS_CREEPING] = make(fadeEnds(mossCreeping()), MOSS_COLOR);
  decals[DECAL_MOSS_HANGING] = make(fadeEnds(mossHanging()), MOSS_COLOR);
  decals[DECAL_GLOW_MOSS] = make(fadeEnds(glowMoss()), GLOW_MOSS_COLOR, 0.35);
  decals[DECAL_CRACK_LONG] = make(fadeEnds(crackLong()), CRACK_COLOR);
  decals[DECAL_CRACK_SHORT] = make(fadeEnds(crackShort()), CRACK_COLOR);
  decals[DECAL_STAIN] = make(fadeEnds(stain()), STAIN_COLOR);
  decals[DECAL_COBWEB] = make(cobweb(), COBWEB_COLOR);
  decals[DECAL_TALLY] = make(fadeEnds(tally()), TALLY_COLOR);
  return decals;
}
