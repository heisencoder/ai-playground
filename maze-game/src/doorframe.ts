import { COURSES, MORTAR_WIDTH } from './textures';
import { WALL_THICKNESS } from './world';

/**
 * Openings in walls: doorways, which the player walks through, and the
 * barred doorways and windows of walls that can only be seen through.
 * Each is built of single stones that fit the courses of the wall's
 * bricks: an arch springs from the top of a course and a lintel or a sill
 * takes the place of one course.
 */

/** Opening styles. 0 means none: a plain opening or a plain wall. */
export const DOOR_NONE = 0;
/** A round stone arch. */
export const DOOR_ARCH = 1;
/** A flat stone lintel on two small corner stones. */
export const DOOR_SQUARE = 2;
/** A pointed stone arch. */
export const DOOR_POINTED = 3;
/** A wooden beam with diagonal braces. */
export const DOOR_TIMBER = 4;
/** A window under a flat stone lintel. */
export const WINDOW_SQUARE = 5;
/** A window under a round stone arch. */
export const WINDOW_ARCH = 6;
/** A round stone arch that springs from higher up, with more headroom. */
export const DOOR_TALL_ARCH = 7;
/** The styles of doorways that the player walks through. */
export const DOOR_STYLES: readonly number[] = [
  DOOR_ARCH,
  DOOR_SQUARE,
  DOOR_POINTED,
  DOOR_TIMBER,
];
/** The styles of the doorway at the foot of a stairway. */
export const TALL_DOOR_STYLES: readonly number[] = [DOOR_TALL_ARCH];
/** The styles of barred openings in walls. */
export const GRILLE_STYLES: readonly number[] = [
  WINDOW_SQUARE,
  WINDOW_ARCH,
  DOOR_ARCH,
  DOOR_SQUARE,
  DOOR_POINTED,
];
/** The style of the frame around the exit portal. */
export const EXIT_DOOR_STYLE = DOOR_ARCH;

/** What a stone of an opening is made of. */
export const MATERIAL_BRICK = 0;
export const MATERIAL_STONE = 1;
export const MATERIAL_TIMBER = 2;

/** Height of one course of bricks, as a share of the wall's height. */
const COURSE = 1 / COURSES;
const HALF_BRICK = WALL_THICKNESS;
const HALF_JOINT = MORTAR_WIDTH / 2;
/**
 * How thick the ring of stones of an arch is: with the mortar over it, as
 * high as one course.
 */
export const ARCH_RING = COURSE - HALF_JOINT;
/** Width of the stones of an arch along its underside, mortar included. */
const ARCH_PITCH = 0.078;

/**
 * The shape of an opening, across the face of a wall one cell long:
 * positions across it run from 0 to 1, and heights from the floor (0) to
 * the ceiling (1).
 */
export interface OpeningShape {
  /** The sides of the open part. */
  readonly left: number;
  readonly right: number;
  /** The bottom of the open part: 0 for a doorway. */
  readonly sill: number;
  /** The height its sides reach before the top begins. */
  readonly spring: number;
  /**
   * For an arch, how far past the middle the centers of its two halves
   * are: 0 for a round arch, more for a pointed one. Null for a flat top.
   */
  readonly offset: number | null;
  /** What a flat top is made of. */
  readonly material: number;
}

function arch(
  left: number,
  sill: number,
  spring: number,
  rise: number,
): OpeningShape {
  const half = 0.5 - left;
  return {
    left,
    right: 1 - left,
    sill,
    spring,
    offset: (rise * rise - half * half) / (2 * half),
    material: MATERIAL_STONE,
  };
}

function flat(left: number, sill: number, material: number): OpeningShape {
  // The lintel lies in the second course from the top.
  const spring = 1 - 2 * COURSE;
  return { left, right: 1 - left, sill, spring, offset: null, material };
}

const SHAPES: readonly (OpeningShape | null)[] = [
  null,
  // The top of the ring is just under the top course of the wall.
  arch(HALF_BRICK, 0, 3 * COURSE, 3 * COURSE),
  flat(HALF_BRICK, 0, MATERIAL_STONE),
  // Its point reaches the top course.
  arch(HALF_BRICK, 0, 3 * COURSE, 4 * COURSE),
  flat(HALF_BRICK, 0, MATERIAL_TIMBER),
  flat(2 * HALF_BRICK, 3 * COURSE, MATERIAL_STONE),
  arch(2 * HALF_BRICK, 3 * COURSE, 4 * COURSE, 2 * COURSE),
  // The top of the ring is at the ceiling.
  arch(HALF_BRICK, 0, 4 * COURSE, 3 * COURSE),
];

export function openingShape(style: number): OpeningShape {
  const shape = SHAPES[style];
  if (!shape) {
    throw new Error(`No opening of style ${style}`);
  }
  return shape;
}

/**
 * Height of an arch at `u` when the underside of its ring is `grown`
 * farther out than that of the opening; 0 where it does not reach.
 */
function archHeight(shape: OpeningShape, u: number, grown: number): number {
  const offset = shape.offset ?? 0;
  const radius = (shape.right - shape.left) / 2 + offset + grown;
  const across = Math.abs(u - 0.5) + offset;
  if (across >= radius) {
    return 0;
  }
  return shape.spring + Math.sqrt(radius * radius - across * across);
}

/**
 * Height of the top of the open part at position `u` across the wall,
 * when the whole opening is `grown` larger all around; 0 beside it. It is
 * above eye level in the middle of every doorway.
 */
export function openingTop(style: number, u: number, grown = 0): number {
  const shape = openingShape(style);
  if (u <= shape.left - grown || u >= shape.right + grown) {
    return 0;
  }
  if (shape.offset === null) {
    return shape.spring + grown;
  }
  return Math.max(shape.spring, archHeight(shape, u, grown));
}

/** How far a lintel or a sill reaches across the wall. */
function bearing(shape: OpeningShape): readonly [number, number] {
  return [shape.left - HALF_BRICK, shape.right + HALF_BRICK];
}

/**
 * Positions across the wall where the space that an opening and its
 * stones take up starts, ends or steps.
 */
export function openingEdges(style: number): number[] {
  const shape = openingShape(style);
  const edges = [shape.left, shape.right];
  if (shape.offset === null || shape.sill > 0) {
    edges.push(...bearing(shape));
  }
  if (shape.offset !== null) {
    const reach = (shape.right - shape.left) / 2 + ARCH_RING;
    edges.push(0.5 - reach, 0.5 + reach);
  }
  return edges;
}

/**
 * The heights at position `u` across the wall that an opening and its
 * stones take up, as ranges from low to high. The bricks of the wall keep
 * clear of them.
 */
export function openingBlocked(style: number, u: number): [number, number][] {
  const shape = openingShape(style);
  const inside = u > shape.left && u < shape.right;
  const [from, to] = bearing(shape);
  const borne = u > from && u < to;
  const top =
    shape.offset === null
      ? borne
        ? shape.spring + COURSE
        : 0
      : archHeight(shape, u, ARCH_RING);
  const sillBottom = shape.sill > 0 ? shape.sill - COURSE : 0;
  if (inside) {
    return [[sillBottom, top]];
  }
  const blocked: [number, number][] = [];
  if (shape.sill > 0 && borne) {
    blocked.push([sillBottom, shape.sill]);
  }
  if (top > shape.spring) {
    blocked.push([shape.spring, top]);
  }
  return blocked;
}

/**
 * One stone of an opening: a block `2 * halfWidth` by `2 * halfHeight`,
 * turned by `angle` about its middle at (u, h). `taper` widens its top
 * and narrows its bottom by that share, into a wedge. `depth` is how
 * much of the wall's thickness it takes up.
 */
export interface Stone {
  readonly u: number;
  readonly h: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
  readonly angle: number;
  readonly taper: number;
  readonly material: number;
  readonly depth: number;
}

/** Size of the stones under each end of a square doorway's lintel. */
const CORBEL_WIDTH = 0.07;
const CORBEL_HEIGHT = 0.085;
/** How far along the wall and down it a timber doorway's braces reach. */
const BRACE_REACH = 0.21;
const BRACE_HALF_WIDTH = 0.028;
const BRACE_DEPTH = 0.6;

function block(
  from: number,
  to: number,
  bottom: number,
  top: number,
  material: number,
): Stone {
  return {
    u: (from + to) / 2,
    h: (bottom + top) / 2,
    halfWidth: (to - from) / 2 - HALF_JOINT,
    halfHeight: (top - bottom) / 2 - HALF_JOINT,
    angle: 0,
    taper: 0,
    material,
    depth: 1,
  };
}

/** The stones of one sweep of an arch around a center. */
function ring(
  centerU: number,
  spring: number,
  radius: number,
  fromAngle: number,
  toAngle: number,
  odd: boolean,
): Stone[] {
  const sweep = toAngle - fromAngle;
  let count = Math.max(1, Math.round((sweep * radius) / ARCH_PITCH));
  if (odd && count % 2 === 0) {
    // A round arch has a stone, not a joint, at its top.
    count++;
  }
  const step = sweep / count;
  const middle = radius + ARCH_RING / 2;
  const spread = Math.tan(step / 2);
  const halfWidth = middle * spread - HALF_JOINT;
  const stones: Stone[] = [];
  for (let i = 0; i < count; i++) {
    const angle = fromAngle + (i + 0.5) * step;
    stones.push({
      u: centerU + middle * Math.cos(angle),
      h: spring + middle * Math.sin(angle),
      halfWidth,
      halfHeight: ARCH_RING / 2,
      angle: angle - Math.PI / 2,
      taper: ((ARCH_RING / 2) * spread) / halfWidth,
      material: MATERIAL_STONE,
      depth: 1,
    });
  }
  return stones;
}

/** The stones of an opening, apart from the bricks of the wall around it. */
export function openingStones(style: number): Stone[] {
  const shape = openingShape(style);
  const stones: Stone[] = [];
  const [from, to] = bearing(shape);
  if (shape.sill > 0) {
    stones.push(
      block(from, to, shape.sill - COURSE, shape.sill, MATERIAL_STONE),
    );
  }
  if (shape.offset === null) {
    stones.push(
      block(from, to, shape.spring, shape.spring + COURSE, shape.material),
    );
  } else {
    const half = (shape.right - shape.left) / 2;
    const radius = half + shape.offset;
    if (shape.offset === 0) {
      stones.push(...ring(0.5, shape.spring, radius, 0, Math.PI, true));
    } else {
      // Each half sweeps from its foot up to the point.
      const top = Math.acos(shape.offset / radius);
      stones.push(
        ...ring(0.5 - shape.offset, shape.spring, radius, 0, top, false),
        ...ring(
          0.5 + shape.offset,
          shape.spring,
          radius,
          Math.PI - top,
          Math.PI,
          false,
        ),
      );
    }
  }
  if (style === DOOR_SQUARE) {
    for (const [a, b] of [
      [shape.left, shape.left + CORBEL_WIDTH],
      [shape.right - CORBEL_WIDTH, shape.right],
    ]) {
      stones.push(
        block(a, b, shape.spring - CORBEL_HEIGHT, shape.spring, MATERIAL_STONE),
      );
    }
  }
  if (style === DOOR_TIMBER) {
    for (const side of [-1, 1]) {
      const foot = side < 0 ? shape.left : shape.right;
      stones.push({
        u: foot - (side * BRACE_REACH) / 2,
        h: shape.spring - BRACE_REACH / 2,
        halfWidth: (BRACE_REACH * Math.SQRT2) / 2 + BRACE_HALF_WIDTH,
        halfHeight: BRACE_HALF_WIDTH,
        angle: (-side * Math.PI) / 4,
        taper: 0,
        material: MATERIAL_TIMBER,
        depth: BRACE_DEPTH,
      });
    }
  }
  return stones;
}

/** Points across the top of an opening that its outline follows. */
const OUTLINE_STEPS = 32;

/**
 * The top edge of an opening that is `grown` larger all around, from its
 * left side to its right, as points (u, height).
 */
export function openingArc(style: number, grown: number): [number, number][] {
  const shape = openingShape(style);
  const left = shape.left - grown;
  const right = shape.right + grown;
  const points: [number, number][] = [];
  for (let i = 0; i <= OUTLINE_STEPS; i++) {
    // Closer together toward the sides, where an arch is steepest.
    const share = (1 - Math.cos((i / OUTLINE_STEPS) * Math.PI)) / 2;
    const u = left + (right - left) * share;
    const inside = Math.min(right - 1e-9, Math.max(left + 1e-9, u));
    points.push([u, openingTop(style, inside, grown)]);
  }
  return points;
}
