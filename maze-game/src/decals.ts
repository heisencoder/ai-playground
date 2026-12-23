import type { Rgb } from './palette';
import { clamp01, hash2, smoothstep } from './math';
import { createRaster, drawLine } from './raster';
import { CRACK_LAYERS, noise2 } from './textures';

/** The kinds of detail a wall face can carry. */
export type DecalCategory =
  'moss' | 'glowMoss' | 'crack' | 'stain' | 'cobweb' | 'tally';

/** The shapes moss grows in: two small and two large. */
export type MossShape = 'patch' | 'tuft' | 'creeping' | 'hanging';

/**
 * One pattern a wall face can carry. Patterns are numbered from 1; a wall
 * stores the number of its pattern, and 0 for a bare wall.
 */
export interface DecalPattern {
  readonly category: DecalCategory;
  /** Which of the category's patterns this is, from 0. */
  readonly variant: number;
  readonly shape?: MossShape;
}

const MOSS_SHAPES: readonly MossShape[] = [
  'patch',
  'tuft',
  'creeping',
  'hanging',
];
const MOSS_PER_SHAPE = 5;
const GLOW_MOSS_PATTERNS = 4;
const STAIN_PATTERNS = 5;
const COBWEB_PATTERNS = 4;
const TALLY_PATTERNS = 4;

function buildPatterns(): DecalPattern[] {
  // Index 0 stands for a bare wall.
  const patterns: DecalPattern[] = [{ category: 'moss', variant: -1 }];
  const add = (
    category: DecalCategory,
    count: number,
    shape?: (variant: number) => MossShape,
  ): void => {
    for (let variant = 0; variant < count; variant++) {
      patterns.push({ category, variant, shape: shape?.(variant) });
    }
  };
  add(
    'moss',
    MOSS_SHAPES.length * MOSS_PER_SHAPE,
    (variant) => MOSS_SHAPES[variant % MOSS_SHAPES.length],
  );
  add('glowMoss', GLOW_MOSS_PATTERNS);
  add('crack', CRACK_LAYERS);
  add('stain', STAIN_PATTERNS);
  add('cobweb', COBWEB_PATTERNS);
  add('tally', TALLY_PATTERNS);
  return patterns;
}

/** Every pattern, indexed by its number. Index 0 is a placeholder. */
export const DECAL_PATTERNS: readonly DecalPattern[] = buildPatterns();
export const DECAL_COUNT = DECAL_PATTERNS.length;
export const DECAL_NONE = 0;

/** The numbers of the patterns in a category. */
export function patternsOf(category: DecalCategory): number[] {
  const kinds: number[] = [];
  for (let kind = 1; kind < DECAL_COUNT; kind++) {
    if (DECAL_PATTERNS[kind].category === category) {
      kinds.push(kind);
    }
  }
  return kinds;
}

export function categoryOf(kind: number): DecalCategory | null {
  return kind > 0 && kind < DECAL_COUNT ? DECAL_PATTERNS[kind].category : null;
}

export interface Decal {
  /**
   * Coverage 0..1 per texel, row-major, DECAL_SIZE square. Empty for
   * cracks, which are drawn from the crack layers that follow the bricks,
   * and for cobwebs, which are meshes of their own.
   */
  readonly alpha: Float32Array;
  /** Color the wall is blended toward where the decal covers it. */
  readonly color: Rgb;
  /** Share of the glow the decal shows by itself, 0 for none. */
  readonly emissive: number;
  /** For cracks, which crack layer to draw; -1 otherwise. */
  readonly crackLayer: number;
}

const MOSS_COLOR: Rgb = [58, 104, 44];
const GLOW_MOSS_COLOR: Rgb = [150, 164, 62];
const CRACK_COLOR: Rgb = [18, 14, 12];
const STAIN_COLOR: Rgb = [30, 26, 22];
const COBWEB_COLOR: Rgb = [204, 204, 210];
const TALLY_COLOR: Rgb = [206, 196, 180];
/** Texels along each side of a decal; one side is a wall high. */
export const DECAL_SIZE = 256;
const SIZE = DECAL_SIZE;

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

/** Below this, `growth` gives nothing at all: (0.42 - 0.15) / 1.5. */
const GROWTH_FLOOR = 0.18;

/** Turns a soft mask (0..1) into ragged, patchy growth. */
function growth(mask: number, u: number, v: number, seed: number): number {
  if (mask < GROWTH_FLOOR) {
    // Nothing grows here whatever the noise, so there is no need for it.
    return 0;
  }
  const clumps =
    0.7 * noise2(u * 7, v * 7, seed) + 0.3 * noise2(u * 19, v * 19, seed + 50);
  const specks = hash2(Math.floor(u * SIZE) + seed, Math.floor(v * SIZE));
  return (mask * (0.3 + 1.2 * clumps) - 0.42 + (specks - 0.5) * 0.3) / 0.25;
}

function blob(u: number, v: number, cx: number, cy: number, r: number): number {
  const du = u - cx;
  const dv = v - cy;
  return clamp01(1 - Math.sqrt(du * du + dv * dv) / r);
}

/** A value in [low, high) that depends only on the seed and `salt`. */
function pick(seed: number, salt: number, low: number, high: number): number {
  return low + (high - low) * hash2(seed * 13 + salt, salt * 7 + 3);
}

function moss(shape: MossShape, seed: number): Float32Array {
  switch (shape) {
    case 'patch': {
      // A patch low on the wall.
      const cx = pick(seed, 1, 0.3, 0.7);
      const cy = pick(seed, 2, 0.62, 0.8);
      const r = pick(seed, 3, 0.24, 0.32);
      return fill((u, v) => growth(blob(u, v, cx, cy, r) * 1.5, u, v, seed));
    }
    case 'tuft': {
      // A small tuft higher up, with a smaller one beside it.
      const cx = pick(seed, 1, 0.3, 0.7);
      const cy = pick(seed, 2, 0.28, 0.5);
      const side = pick(seed, 3, -0.16, 0.16);
      return fill((u, v) => {
        const mask =
          blob(u, v, cx, cy, 0.2) + blob(u, v, cx + side, cy + 0.14, 0.13);
        return growth(mask * 1.6, u, v, seed);
      });
    }
    case 'creeping': {
      // Moss that has spread up from the floor across the whole face.
      const base = pick(seed, 1, 0.36, 0.52);
      const wave = pick(seed, 2, 3, 5.5);
      return fill((u, v) => {
        const line = base + 0.3 * noise2(u * wave, 0, seed);
        return growth(clamp01((v - line) / 0.22) * 1.3, u, v, seed);
      });
    }
    case 'hanging': {
      // Moss hanging down from the top of the wall.
      const base = pick(seed, 1, 0.14, 0.26);
      const wave = pick(seed, 2, 4, 6.5);
      return fill((u, v) => {
        const line = base + 0.3 * noise2(u * wave, 0, seed);
        return growth(clamp01((line - v) / 0.18) * 1.3, u, v, seed);
      });
    }
  }
}

function glowMoss(seed: number): Float32Array {
  const cx = pick(seed, 1, 0.38, 0.62);
  const cy = pick(seed, 2, 0.45, 0.62);
  const side = pick(seed, 3, -0.24, 0.24);
  return fill((u, v) => {
    const mask =
      blob(u, v, cx, cy, 0.3) + blob(u, v, cx + side, cy - 0.16, 0.14);
    return growth(mask * 1.5, u, v, seed);
  });
}

/** A streak is too faint to see this many widths from its middle. */
const STREAK_REACH = 3;

/** Dark streaks where water has run down from the top of the wall. */
function stain(seed: number): Float32Array {
  const streaks: { u: number; width: number; length: number }[] = [];
  const count = 3 + Math.floor(pick(seed, 1, 0, 3));
  for (let i = 0; i < count; i++) {
    streaks.push({
      u: pick(seed, 10 + i, 0.16, 0.84),
      width: pick(seed, 20 + i, 0.018, 0.05),
      length: pick(seed, 30 + i, 0.28, 0.85),
    });
  }
  return fill((u, v) => {
    let total = 0;
    for (const { u: center, width, length } of streaks) {
      if (v >= length || Math.abs(u - center) > STREAK_REACH * width + 0.015) {
        continue;
      }
      const across =
        (u - center + (noise2(v * 6, center * 9, seed) - 0.5) * 0.03) / width;
      total += Math.exp(-across * across) * clamp01(1 - v / length);
    }
    return total * 0.5;
  });
}

/** Scratched tally marks: upright strokes, every fifth one struck across. */
function tally(seed: number): Float32Array {
  const raster = createRaster(SIZE, SIZE);
  const strokes = 3 + seed * 2 + Math.floor(pick(seed, 1, 0, 2));
  const gap = SIZE * 0.045;
  const left = SIZE * pick(seed, 2, 0.22, 0.5);
  const top = SIZE * pick(seed, 3, 0.4, 0.55);
  const tall = SIZE * 0.13;
  let x = left;
  for (let i = 0; i < strokes; i++) {
    if (i % 5 === 4) {
      // Struck across the four before it.
      drawLine(
        raster,
        x - gap * 4.6,
        top + tall * 0.75,
        x - gap * 0.4,
        top + tall * 0.2,
        2.4,
        0.7,
      );
      x += gap * 0.6;
      continue;
    }
    const lean = (hash2(i, seed + 41) - 0.5) * gap * 0.5;
    drawLine(
      raster,
      x,
      top + hash2(i, seed + 43) * 6,
      x + lean,
      top + tall,
      2.4,
      0.7,
    );
    x += gap;
  }
  return raster.data;
}

/** Share of a wall face, at each end, over which a decal fades out. */
export const EDGE_FADE = 0.1;

/**
 * Fades a decal out toward both ends of its wall face, so that it does not
 * stop dead where the face meets the next wall.
 */
function fadeEnds(alpha: Float32Array): Float32Array {
  for (let x = 0; x < SIZE; x++) {
    const u = (x + 0.5) / SIZE;
    const keep = smoothstep(0, EDGE_FADE, Math.min(u, 1 - u));
    for (let y = 0; y < SIZE; y++) {
      alpha[y * SIZE + x] *= keep;
    }
  }
  return alpha;
}

/** Builds every decal, indexed by pattern number. Index 0 is empty. */
export function createDecals(): readonly Decal[] {
  const empty = (): Float32Array => new Float32Array(SIZE * SIZE);
  return DECAL_PATTERNS.map((pattern, kind): Decal => {
    const { category, variant } = pattern;
    const seed = kind * 3 + 1;
    const make = (
      alpha: Float32Array,
      color: Rgb,
      emissive = 0,
      crackLayer = -1,
    ): Decal => ({ alpha, color, emissive, crackLayer });
    if (kind === DECAL_NONE) {
      return make(empty(), [0, 0, 0]);
    }
    switch (category) {
      case 'moss':
        return make(fadeEnds(moss(pattern.shape ?? 'patch', seed)), MOSS_COLOR);
      case 'glowMoss':
        return make(fadeEnds(glowMoss(seed)), GLOW_MOSS_COLOR, 1);
      case 'crack':
        return make(empty(), CRACK_COLOR, 0, variant);
      case 'stain':
        return make(fadeEnds(stain(seed)), STAIN_COLOR);
      case 'cobweb':
        return make(empty(), COBWEB_COLOR);
      case 'tally':
        return make(fadeEnds(tally(variant)), TALLY_COLOR);
    }
  });
}

/** Texels along each side of a cobweb image. */
export const COBWEB_SIZE = 256;
export const COBWEB_LAYERS = COBWEB_PATTERNS;
/**
 * The corners of the triangle a web is drawn in, as (u, v) in its image:
 * the two on the walls at the ceiling, and the one down the corner. The
 * web itself is fixed along the edges between them.
 */
export const COBWEB_ANCHORS: readonly (readonly [number, number])[] = [
  [0.03, 0.04],
  [0.97, 0.04],
  [0.5, 0.97],
];
/** Where the middle of the web is in its image. */
export const COBWEB_HUB: readonly [number, number] = [0.5, 0.36];

/** Where the threads of one web are fixed, in texels of its image. */
function cobwebAnchors(seed: number, size: number): [number, number][] {
  const [a, b, c] = COBWEB_ANCHORS;
  const anchors: [number, number][] = [];
  [
    [a, b],
    [b, c],
    [c, a],
  ].forEach(([from, to], edge) => {
    // The stretch of this edge the web is fixed along: it stops well short
    // of the corners, and how far short differs from web to web.
    const low = 0.1 + 0.28 * hash2(seed + edge, 61);
    const high = 0.9 - 0.28 * hash2(seed + edge, 67);
    const count = 2 + Math.floor(hash2(seed + edge, 71) * 2);
    for (let i = 0; i < count; i++) {
      const within = (i + 0.15 + 0.7 * hash2(seed + edge * 7 + i, 73)) / count;
      const t = low + (high - low) * within;
      anchors.push([
        (from[0] + (to[0] - from[0]) * t) * size,
        (from[1] + (to[1] - from[1]) * t) * size,
      ]);
    }
  });
  return anchors;
}

/**
 * Draws cobwebs. Each is fixed at a few uneven places along the edges of a
 * triangle (the ceiling and the two walls of a corner), short of the
 * triangle's corners. Threads run from those places to a hub, and rings of
 * thread sag between them, some of them torn.
 */
export function createCobwebs(): Float32Array[] {
  const webs: Float32Array[] = [];
  const size = COBWEB_SIZE;
  for (let variant = 0; variant < COBWEB_LAYERS; variant++) {
    const raster = createRaster(size, size);
    const seed = variant * 19 + 3;
    const hubX = (COBWEB_HUB[0] + (hash2(seed, 1) - 0.5) * 0.16) * size;
    const hubY = (COBWEB_HUB[1] + (hash2(seed, 2) - 0.5) * 0.14) * size;
    const ends = cobwebAnchors(seed, size).sort(
      (p, q) =>
        Math.atan2(p[1] - hubY, p[0] - hubX) -
        Math.atan2(q[1] - hubY, q[0] - hubX),
    );
    for (const [x, y] of ends) {
      drawLine(raster, hubX, hubY, x, y, 1.6, 0.8);
    }
    const rings = 5 + (variant % 3);
    for (let ring = 1; ring <= rings; ring++) {
      const base = (ring / (rings + 0.4)) ** 0.85;
      // How far out along a spoke this ring crosses it: never quite even.
      const reach = (spoke: number): number =>
        Math.min(
          0.96,
          base * (1 + (hash2(seed + spoke, ring + 80) - 0.5) * 0.16),
        );
      for (let i = 0; i < ends.length; i++) {
        // A torn web is missing stretches of its rings, more so far out.
        if (hash2(seed + i * 5, ring + 20) < 0.08 + 0.2 * base) {
          continue;
        }
        const next = (i + 1) % ends.length;
        const [x0, y0] = ends[i];
        const [x1, y1] = ends[next];
        const ax = hubX + (x0 - hubX) * reach(i);
        const ay = hubY + (y0 - hubY) * reach(i);
        const bx = hubX + (x1 - hubX) * reach(next);
        const by = hubY + (y1 - hubY) * reach(next);
        // Each thread sags toward the hub between its spokes.
        const sag = 0.8 + 0.12 * hash2(seed + i, ring + 50);
        const midX = hubX + ((ax + bx) / 2 - hubX) * sag;
        const midY = hubY + ((ay + by) / 2 - hubY) * sag;
        drawLine(raster, ax, ay, midX, midY, 1.2, 0.6);
        drawLine(raster, midX, midY, bx, by, 1.2, 0.6);
      }
    }
    webs.push(raster.data);
  }
  return webs;
}
