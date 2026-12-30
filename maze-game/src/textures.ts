import { centered, easeInOut, hash2 } from './math';
import { WALL_THICKNESS } from './world';
import { createRaster, drawLine, type Raster } from './raster';

/** Texels per world unit in the images laid over the bricks. */
export const TEXELS_PER_UNIT = 512;
/**
 * World units the brick pattern covers before it repeats along a wall: a
 * whole number of bricks.
 */
export const BRICK_SPAN = 2;
export const BRICK_TEXTURE_WIDTH = TEXELS_PER_UNIT * BRICK_SPAN;
export const BRICK_TEXTURE_HEIGHT = TEXELS_PER_UNIT;

/** Brick courses up a wall. */
export const COURSES = 8;
/**
 * Length of a brick with its share of the mortar. A wall is half a brick
 * thick, so that the end of a brick is as wide as the wall it runs into.
 */
export const BRICK_LENGTH = 2 * WALL_THICKNESS;
/** Width of the mortar between two bricks, in world units. */
export const MORTAR_WIDTH = 0.012;
/** How much the heights of the courses vary, in world units. */
const COURSE_JITTER = 0.014;
/** Keeps the random heights of the courses apart from other choices. */
const COURSE_SALT = 17;
/** Width of the mortar in texels. */
const MORTAR = MORTAR_WIDTH * TEXELS_PER_UNIT;

/** How far apart the patterns of two seeds of `noise2` are, in lattice steps. */
const NOISE_SEED_X = 57;
const NOISE_SEED_Y = 131;

/** Smooth value noise in 0..1; `seed` selects an independent pattern. */
export function noise2(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const sx = easeInOut(tx);
  const sy = easeInOut(ty);
  const cx = x0 + seed * NOISE_SEED_X;
  const cy = y0 + seed * NOISE_SEED_Y;
  const a = hash2(cx, cy);
  const c = hash2(cx, cy + 1);
  const top = a + (hash2(cx + 1, cy) - a) * sx;
  const bottom = c + (hash2(cx + 1, cy + 1) - c) * sx;
  return top + (bottom - top) * sy;
}

/**
 * Heights above the floor of the mortar lines between courses, from the
 * ceiling (1) down to the floor (0). The courses are slightly different
 * heights, the same in every wall, so that they meet at corners.
 */
export function courseEdges(): number[] {
  const edges: number[] = [];
  for (let row = 0; row <= COURSES; row++) {
    const jitter =
      row === 0 || row === COURSES
        ? 0
        : centered(hash2(row, COURSE_SALT)) * COURSE_JITTER;
    edges.push(1 - row / COURSES + jitter);
  }
  return edges;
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

/**
 * The bricks of a wall as they are laid in its middle, clear of corners:
 * in every other course the joints are half a brick along. The pattern
 * wraps around from its right edge to its left.
 */
export function createBrickLayout(
  width = BRICK_TEXTURE_WIDTH,
  height = BRICK_TEXTURE_HEIGHT,
): BrickLayout {
  const edges = courseEdges();
  const scale = width / BRICK_SPAN;
  const bricks = Math.round(BRICK_SPAN / BRICK_LENGTH);
  const courses: Course[] = [];
  for (let row = 0; row < COURSES; row++) {
    const joints: number[] = [];
    for (let brick = 0; brick < bricks; brick++) {
      joints.push((brick + (row & 1) * 0.5) * BRICK_LENGTH * scale);
    }
    courses.push({
      top: (1 - edges[row]) * height,
      bottom: (1 - edges[row + 1]) * height,
      joints,
    });
  }
  return { width, height, courses };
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

/** Number of different sets of cracks. */
export const CRACK_LAYERS = 6;
const CRACKS_PER_LAYER = 4;
const CRACK_THICKNESS = 2.6;
const MORTAR_CRACK_THICKNESS = 1.8;
/** How strongly a crack along the mortar is drawn, next to one in a brick. */
const MORTAR_CRACK_STRENGTH = 0.85;
/** Numbers that keep the random choices made for one crack apart. */
const CRACK_SALT = {
  drift: 1,
  turn: 2,
  leave: 3,
  kinkHeight: 4,
  kinkSide: 5,
  run: 6,
  start: 7,
  long: 8,
  first: 9,
  longCourses: 10,
  shortCourses: 11,
  branches: 12,
  branchFrom: 13,
  branchOffset: 14,
};
/** How the seed of a crack is made from its layer and its number. */
const CRACK_SEED = { layer: 97, crack: 13, base: 5, branch: 1000 };
/** The chance that a crack turns the other way at a course. */
const CRACK_TURN_CHANCE = 0.25;
/** A break stays this share of the brick, or two joints, from its ends. */
const CRACK_MARGIN = 0.2;
/** How far along a brick a break leaves it: at least, and at most more. */
const CRACK_LEAN = { least: 0.08, more: 0.5 };
/** How far down a brick the kink of a break is: at least, and at most more. */
const CRACK_KINK_HEIGHT = { least: 0.35, more: 0.3 };
/** How far to the side the kink may be, as a share of the brick. */
const CRACK_KINK_SIDE = 0.12;
/** How far a crack follows the mortar, as a share of the brick below. */
const CRACK_RUN = { least: 0.12, more: 0.25 };
/** Where in its share of the width a crack starts: at least, and more. */
const CRACK_START = { least: 0.2, more: 0.6 };
/** The chance that a crack is a long one, and that a long one branches. */
const LONG_CRACK_CHANCE = 0.5;
const BRANCH_CHANCE = 0.6;
/** The courses a crack runs through: at least, and how many more it may. */
const LONG_CRACK_COURSES = { least: 5, more: 4 };
const SHORT_CRACK_COURSES = { least: 2, more: 3 };
/** The course a short crack or a branch starts at: at least 1, at most this. */
const CRACK_START_COURSES = 3;
const BRANCH_COURSES = 2;
/** How far to the side a branch starts, as a share of the width. */
const BRANCH_OFFSET = 0.1;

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
  let drift = hash2(seed, CRACK_SALT.drift) < 0.5 ? -1 : 1;
  const last = Math.min(layout.courses.length, firstCourse + courses);
  for (let row = firstCourse; row < last; row++) {
    const course = layout.courses[row];
    const brick = brickAt(layout, row, x);
    const span = brick.right - brick.left;
    if (hash2(seed + row, CRACK_SALT.turn) < CRACK_TURN_CHANCE) {
      drift = -drift;
    }
    // Keep clear of the joints, so that the break is through the brick.
    const margin = Math.min(span * CRACK_MARGIN, MORTAR * 2);
    const enter = Math.min(
      brick.right - margin,
      Math.max(brick.left + margin, x),
    );
    let leave =
      enter +
      drift *
        span *
        (CRACK_LEAN.least +
          CRACK_LEAN.more * hash2(seed + row, CRACK_SALT.leave));
    leave = Math.min(
      brick.right - margin,
      Math.max(brick.left + margin, leave),
    );
    // A kink part-way down, so that the break is not ruler-straight.
    const kinkY =
      course.top +
      (course.bottom - course.top) *
        (CRACK_KINK_HEIGHT.least +
          CRACK_KINK_HEIGHT.more * hash2(seed + row, CRACK_SALT.kinkHeight));
    const kinkX =
      (enter + leave) / 2 +
      centered(hash2(seed + row, CRACK_SALT.kinkSide)) * span * CRACK_KINK_SIDE;
    drawLine(raster, enter, course.top, kinkX, kinkY, CRACK_THICKNESS, 1);
    drawLine(raster, kinkX, kinkY, leave, course.bottom, CRACK_THICKNESS, 1);
    if (row + 1 >= last) {
      break;
    }
    // Along the mortar under the brick, toward the next break.
    const below = brickAt(layout, row + 1, leave);
    const run =
      drift *
      (below.right - below.left) *
      (CRACK_RUN.least + CRACK_RUN.more * hash2(seed + row, CRACK_SALT.run));
    x = leave + run;
    drawLine(
      raster,
      leave,
      course.bottom,
      x,
      course.bottom,
      MORTAR_CRACK_THICKNESS,
      MORTAR_CRACK_STRENGTH,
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
      const seed =
        layer * CRACK_SEED.layer + i * CRACK_SEED.crack + CRACK_SEED.base;
      const startX =
        ((i +
          CRACK_START.least +
          CRACK_START.more * hash2(seed, CRACK_SALT.start)) /
          CRACKS_PER_LAYER) *
        layout.width;
      // Long cracks run from the ceiling; short ones start part-way down.
      const long = hash2(seed, CRACK_SALT.long) < LONG_CRACK_CHANCE;
      const first = long
        ? 0
        : 1 + Math.floor(hash2(seed, CRACK_SALT.first) * CRACK_START_COURSES);
      const courses = long
        ? LONG_CRACK_COURSES.least +
          Math.floor(
            hash2(seed, CRACK_SALT.longCourses) * LONG_CRACK_COURSES.more,
          )
        : SHORT_CRACK_COURSES.least +
          Math.floor(
            hash2(seed, CRACK_SALT.shortCourses) * SHORT_CRACK_COURSES.more,
          );
      drawCrack(raster, layout, startX, first, courses, seed);
      if (long && hash2(seed, CRACK_SALT.branches) < BRANCH_CHANCE) {
        // A branch splitting off part-way down.
        const from =
          1 +
          Math.floor(hash2(seed, CRACK_SALT.branchFrom) * CRACK_START_COURSES);
        const offset =
          centered(hash2(seed, CRACK_SALT.branchOffset)) *
          layout.width *
          BRANCH_OFFSET;
        drawCrack(
          raster,
          layout,
          startX + offset,
          from,
          BRANCH_COURSES,
          seed + CRACK_SEED.branch,
        );
      }
    }
    layers.push(raster.data);
  }
  return layers;
}
