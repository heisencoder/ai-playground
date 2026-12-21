import { PERIOD, WALL_THICKNESS } from './world';
import {
  clamp01,
  createRaster,
  drawLine,
  smoothstep,
  type Raster,
} from './raster';

/** Texels per world unit in the wall textures. */
export const TEXELS_PER_UNIT = 480;
/** How many cells of the maze the brick pattern covers before it repeats. */
const SPAN_CELLS = 2;
/**
 * World units the brick pattern covers before it repeats along a wall. It
 * is placed by world position, so it runs unbroken from one cell's wall to
 * the next, and every corner post of the maze meets it at the same place.
 */
export const BRICK_SPAN = SPAN_CELLS * PERIOD;
export const BRICK_TEXTURE_WIDTH = Math.round(TEXELS_PER_UNIT * BRICK_SPAN);
export const BRICK_TEXTURE_HEIGHT = TEXELS_PER_UNIT;

/** How far the bricks stand out from the mortar, in world units. */
export const RELIEF_DEPTH = 0.028;

/** Brick courses up a wall. */
const COURSES = 8;
/**
 * Bricks along one cell of the maze and its corner post. The last of them
 * is the corner stone, which covers the whole width of the post.
 */
const BRICKS_PER_CELL = 4;
/**
 * How far a corner stone runs past its post, in world units: a little at
 * one end and further at the other, swapping from one course to the next.
 * The short end is still long enough that the face of the stone, clear of
 * its rounded edge, turns the corner of the post.
 */
const STONE_SHORT = 0.05;
const STONE_LONG = 0.13;
const STONE_JITTER = 0.03;
/** Width of the mortar between bricks, in texels. */
const MORTAR = 6;
/** Distance over which a brick's face rounds off toward the mortar. */
const BEVEL = 5;
/** How much course heights and brick lengths vary, as a share of the mean. */
const COURSE_JITTER = 0.1;
const BRICK_JITTER = 0.14;
/** A brick stands out from the mortar by at least this share of the most. */
const MIN_BRICK_DEPTH = 0.65;
const MORTAR_BRIGHTNESS = 0.35;
const HASH_SCALE = 43758.5453;
/** Height differences between neighboring texels are stored times this. */
export const SLOPE_SCALE = 2;
const BYTE_MAX = 255;

/** Deterministic pseudo-random value in [0, 1) for a pair of integers. */
export function hash2(x: number, y: number): number {
  const value = Math.sin(x * 127.1 + y * 311.7) * HASH_SCALE;
  return value - Math.floor(value);
}

/** Smooth value noise in 0..1; `seed` selects an independent pattern. */
export function noise2(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const cx = x0 + seed * 57;
  const cy = y0 + seed * 131;
  const a = hash2(cx, cy);
  const c = hash2(cx, cy + 1);
  const top = a + (hash2(cx + 1, cy) - a) * sx;
  const bottom = c + (hash2(cx + 1, cy + 1) - c) * sx;
  return top + (bottom - top) * sy;
}

/** One course of bricks: a horizontal band of the wall. */
export interface Course {
  /** Texel rows of the middle of the mortar above and below the course. */
  readonly top: number;
  readonly bottom: number;
  /**
   * Texel columns of the middle of each upright joint, ascending, the first
   * in [0, width). The last brick wraps around to the first joint.
   */
  readonly joints: readonly number[];
}

/** Where the bricks are. Courses are listed from the top of the wall down. */
export interface BrickLayout {
  readonly width: number;
  readonly height: number;
  readonly courses: readonly Course[];
}

/** Whether a brick of a course is a corner stone. */
export function isCornerStone(index: number): boolean {
  return index % BRICKS_PER_CELL === BRICKS_PER_CELL - 1;
}

/**
 * What tells a brick apart from the others in its course. Every corner
 * stone of a course has the same one, so that the two faces of a corner,
 * which show different stones of the pattern, look like one stone.
 */
function brickKey(index: number): number {
  return isCornerStone(index) ? -1 : index;
}

/**
 * Lays out bricks of slightly different sizes. The pattern wraps around
 * from its right edge to its left. Each course has one stone over every
 * corner post of the maze, long enough to turn the corner, and the ends of
 * those stones are staggered from course to course.
 */
export function createBrickLayout(
  width = BRICK_TEXTURE_WIDTH,
  height = BRICK_TEXTURE_HEIGHT,
): BrickLayout {
  const courseHeight = height / COURSES;
  const scale = width / BRICK_SPAN;
  const courses: Course[] = [];
  const edge = (row: number): number =>
    row <= 0 || row >= COURSES
      ? row * courseHeight
      : (row + (hash2(row, 17) - 0.5) * COURSE_JITTER * 2) * courseHeight;
  /** How far the stone of a post runs past it, before (-1) or after (1). */
  const overhang = (row: number, cell: number, side: number): number => {
    const long = (row & 1) === (side > 0 ? 0 : 1);
    return (
      (long ? STONE_LONG : STONE_SHORT) +
      STONE_JITTER * hash2(cell * 2 + side, row + 3)
    );
  };
  for (let row = 0; row < COURSES; row++) {
    const joints: number[] = [];
    for (let cell = 0; cell < SPAN_CELLS; cell++) {
      // From the end of this post's stone to the start of the next one's.
      const from = cell * PERIOD + WALL_THICKNESS + overhang(row, cell, 1);
      const next = (cell + 1) % SPAN_CELLS;
      const to = (cell + 1) * PERIOD - overhang(row, next, -1);
      const between = BRICKS_PER_CELL - 1;
      joints.push(from * scale);
      for (let brick = 1; brick < between; brick++) {
        const shift = (hash2(brick + cell * 7, row + 3) - 0.5) * BRICK_JITTER;
        joints.push((from + ((brick + shift) / between) * (to - from)) * scale);
      }
      joints.push(to * scale);
    }
    courses.push({ top: edge(row), bottom: edge(row + 1), joints });
  }
  return { width, height, courses };
}

/** The course containing a texel row. */
export function courseAt(layout: BrickLayout, y: number): number {
  const { courses } = layout;
  for (let row = 0; row < courses.length; row++) {
    if (y < courses[row].bottom) {
      return row;
    }
  }
  return courses.length - 1;
}

/**
 * The brick of a course containing a texel column: the columns of the
 * joints on its left and right. `right` may exceed the width of the layout
 * and `left` may be negative, for the brick that wraps around.
 */
export function brickAt(
  layout: BrickLayout,
  row: number,
  x: number,
): { index: number; left: number; right: number } {
  const { joints } = layout.courses[row];
  const column = ((x % layout.width) + layout.width) % layout.width;
  const base = x - column;
  for (let i = 0; i + 1 < joints.length; i++) {
    if (column >= joints[i] && column < joints[i + 1]) {
      return { index: i, left: base + joints[i], right: base + joints[i + 1] };
    }
  }
  const last = joints.length - 1;
  return column >= joints[last]
    ? {
        index: last,
        left: base + joints[last],
        right: base + joints[0] + layout.width,
      }
    : {
        index: last,
        left: base + joints[last] - layout.width,
        right: base + joints[0],
      };
}

/** How far a brick stands out from the mortar, as a share of the most. */
function brickDepth(index: number, row: number): number {
  return (
    MIN_BRICK_DEPTH +
    (1 - MIN_BRICK_DEPTH) * hash2(brickKey(index) + 31, row + 5)
  );
}

/** The part of a corner stone that stands out past the corner of a post. */
export interface CornerStone {
  /** Heights of its bottom and top above the floor, in world units. */
  readonly bottom: number;
  readonly top: number;
  /** How far it stands out from the mortar, in world units. */
  readonly depth: number;
}

/** The corner stones of a post, one for each course, from the top down. */
export function cornerStones(
  layout: BrickLayout = createBrickLayout(),
): CornerStone[] {
  // Half-way up the rounded edge of the stone.
  const inset = MORTAR / 2 + BEVEL / 2;
  return layout.courses.map((course, row) => ({
    bottom: 1 - (course.bottom - inset) / layout.height,
    top: 1 - (course.top + inset) / layout.height,
    depth: brickDepth(BRICKS_PER_CELL - 1, row) * RELIEF_DEPTH,
  }));
}

/**
 * Builds the wall texture as RGBA bytes: brightness, height of the surface
 * above the mortar (0..1), and the slope of that height across and down
 * the wall. Bricks stand out from the mortar by slightly different amounts.
 */
export function createBrickTexture(
  layout: BrickLayout = createBrickLayout(),
): Uint8Array {
  const { width, height } = layout;
  const heights = new Float32Array(width * height);
  const texture = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = courseAt(layout, y);
    const course = layout.courses[row];
    let brick = brickAt(layout, row, 0.5);
    for (let x = 0; x < width; x++) {
      if (x + 0.5 >= brick.right) {
        brick = brickAt(layout, row, x + 0.5);
      }
      const inset = Math.min(
        x + 0.5 - brick.left,
        brick.right - x - 0.5,
        y + 0.5 - course.top,
        course.bottom - y - 0.5,
      );
      const face = smoothstep(MORTAR / 2, MORTAR / 2 + BEVEL, inset);
      const depth = brickDepth(brick.index, row);
      // Faces are slightly uneven; mortar is rough.
      const rough =
        0.06 * (noise2(x / 9, y / 9, 11) - 0.5) + 0.03 * (hash2(x, y) - 0.5);
      heights[y * width + x] = clamp01(
        face * depth * (1 + rough) + (1 - face) * 0.05 * hash2(x + 7, y),
      );
      const shade = 0.7 + 0.3 * hash2(brickKey(brick.index) + row * 7, row);
      const grain =
        0.86 + 0.09 * hash2(x, y) + 0.1 * (noise2(x / 14, y / 14, 23) - 0.5);
      // The color changes at the edge of the mortar; the bevel beyond it
      // is brick, shaded by the light that falls on it.
      const solid = smoothstep(MORTAR / 2 - 1, MORTAR / 2 + 1, inset);
      const level =
        (MORTAR_BRIGHTNESS + (shade - MORTAR_BRIGHTNESS) * solid) * grain;
      texture[(y * width + x) * 4] = Math.round(clamp01(level) * BYTE_MAX);
    }
  }
  const slope = (a: number, b: number): number =>
    Math.round(clamp01(((a - b) / 2) * SLOPE_SCALE * 0.5 + 0.5) * BYTE_MAX);
  for (let y = 0; y < height; y++) {
    const above = Math.max(0, y - 1);
    const below = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      const left = (x + width - 1) % width;
      const right = (x + 1) % width;
      texture[index + 1] = Math.round(heights[y * width + x] * BYTE_MAX);
      texture[index + 2] = slope(
        heights[y * width + right],
        heights[y * width + left],
      );
      texture[index + 3] = slope(
        heights[below * width + x],
        heights[above * width + x],
      );
    }
  }
  return texture;
}

/** Number of different sets of cracks. */
export const CRACK_LAYERS = 6;
const CRACKS_PER_LAYER = 4;
const CRACK_THICKNESS = 2.6;
const MORTAR_CRACK_THICKNESS = 1.8;

/**
 * Draws one crack down a wall. It breaks straight across each brick it
 * meets, from the mortar above to the mortar below or to a joint at the
 * side, then follows the mortar a little way before breaking the next
 * brick.
 */
function drawCrack(
  raster: Raster,
  layout: BrickLayout,
  startX: number,
  firstCourse: number,
  courses: number,
  seed: number,
): void {
  let x = startX;
  // Which way the crack tends to wander: left or right.
  let drift = hash2(seed, 1) < 0.5 ? -1 : 1;
  const last = Math.min(layout.courses.length, firstCourse + courses);
  for (let row = firstCourse; row < last; row++) {
    const course = layout.courses[row];
    const brick = brickAt(layout, row, x);
    const span = brick.right - brick.left;
    if (hash2(seed + row, 2) < 0.25) {
      drift = -drift;
    }
    // Keep clear of the joints, so that the break is through the brick.
    const margin = Math.min(span * 0.2, MORTAR * 2);
    const enter = Math.min(
      brick.right - margin,
      Math.max(brick.left + margin, x),
    );
    let leave = enter + drift * span * (0.08 + 0.5 * hash2(seed + row, 3));
    leave = Math.min(
      brick.right - margin,
      Math.max(brick.left + margin, leave),
    );
    // A kink part-way down, so that the break is not ruler-straight.
    const kinkY =
      course.top +
      (course.bottom - course.top) * (0.35 + 0.3 * hash2(seed + row, 4));
    const kinkX =
      (enter + leave) / 2 + (hash2(seed + row, 5) - 0.5) * span * 0.12;
    drawLine(raster, enter, course.top, kinkX, kinkY, CRACK_THICKNESS, 1);
    drawLine(raster, kinkX, kinkY, leave, course.bottom, CRACK_THICKNESS, 1);
    if (row + 1 >= last) {
      break;
    }
    // Along the mortar under the brick, toward the next break.
    const below = brickAt(layout, row + 1, leave);
    const run =
      drift * (below.right - below.left) * (0.12 + 0.25 * hash2(seed + row, 6));
    x = leave + run;
    drawLine(
      raster,
      leave,
      course.bottom,
      x,
      course.bottom,
      MORTAR_CRACK_THICKNESS,
      0.85,
    );
  }
}

/**
 * Builds several sets of cracks laid over the bricks of a layout. Each is
 * the size of the brick texture and is placed on a wall the same way, so a
 * crack always fits the bricks it runs through.
 */
export function createCrackLayers(
  layout: BrickLayout = createBrickLayout(),
): Float32Array[] {
  const layers: Float32Array[] = [];
  for (let layer = 0; layer < CRACK_LAYERS; layer++) {
    const raster = createRaster(layout.width, layout.height, true);
    for (let i = 0; i < CRACKS_PER_LAYER; i++) {
      const seed = layer * 97 + i * 13 + 5;
      const startX =
        ((i + 0.2 + 0.6 * hash2(seed, 7)) / CRACKS_PER_LAYER) * layout.width;
      // Long cracks run from the ceiling; short ones start part-way down.
      const long = hash2(seed, 8) < 0.5;
      const first = long ? 0 : 1 + Math.floor(hash2(seed, 9) * 3);
      const courses = long
        ? 5 + Math.floor(hash2(seed, 10) * 4)
        : 2 + Math.floor(hash2(seed, 11) * 3);
      drawCrack(raster, layout, startX, first, courses, seed);
      if (long && hash2(seed, 12) < 0.6) {
        // A branch splitting off part-way down.
        const from = 1 + Math.floor(hash2(seed, 13) * 3);
        const offset = (hash2(seed, 14) - 0.5) * layout.width * 0.1;
        drawCrack(raster, layout, startX + offset, from, 2, seed + 1000);
      }
    }
    layers.push(raster.data);
  }
  return layers;
}
