import { EPSILON, FULL_TURN, hash3 } from './math';
import {
  BufferAttribute,
  type BufferGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Sphere,
  Vector3,
} from 'three';
import {
  CORE_INSET,
  faceDecal,
  openingStyle,
  patternOrigin,
  type Brick,
  type BrickWork,
  type HoleRow,
} from './bricks';
import {
  chunkAtWorld,
  chunkGridFor,
  inRegion,
  wholeMap,
  type TileRegion,
} from './chunks';
import { Craft, CRAFT_BARS } from './craft';
import { COBWEB_ANCHORS, COBWEB_HUB } from './decals';
import { cobwebsOf, DECAL_FLIP, DECAL_KIND_MASK, type Decor } from './decor';
import {
  EXIT_DOOR_STYLE,
  openingArc,
  openingShape,
  openingTop,
  PORTAL_RECESS,
} from './doorframe';
import { FLOOR_DROP, stairRun, type Stairway } from './floors';
import { DX, DY, East, North, South, West, type Maze } from './maze';
import {
  cross,
  dot,
  MeshBuilder,
  normalize,
  same,
  sub,
  type CornerValues,
  type Corners,
  type Vec3,
  VEC2_SIZE,
  VEC3_SIZE,
  VEC4_SIZE,
} from './meshbuilder';
import { BYTE_MAX, type Rgb } from './palette';
import { roomCenter, type Room } from './rooms';
import { BRICK_LENGTH, COURSES, MORTAR_WIDTH } from './textures';
import {
  CHANDELIER_FLAME_HEIGHT,
  wallTorchAnchor,
  wallTorchPosition,
  type WallTorch,
} from './walltorch';
import {
  CELL_SIZE,
  cellCenter,
  tileEnd,
  tileOfCell,
  tileStart,
  TILE_GRILLE,
  TILE_OPEN,
  TILE_WALL,
  WALL_THICKNESS,
  type TileMap,
} from './world';

/**
 * Meshes for the maze. Scene coordinates: x is the map's x, z is the map's
 * y (south is +z) and y is the height above the floor, with the ceiling at
 * `WALL_HEIGHT`.
 */
export const WALL_HEIGHT = 1;

/** Wall torch shape: heights above the floor and sizes, in world units. */
const STEM_WALL_HEIGHT = 0.46;
const HANDLE_BOTTOM = 0.5;
export const HANDLE_TOP = 0.63;
const HANDLE_HALF_WIDTH = 0.016;
const STEM_HALF_WIDTH = 0.011;
const HANDLE_COLOR: Rgb = [104, 70, 44];
const STEM_COLOR: Rgb = [58, 54, 58];

/**
 * A chandelier: an iron ring on a chain, with candles standing around it.
 * Its lowest part is just above the top of a round doorway.
 */
export const CANDLES = 6;
const RING_RADIUS = 0.17;
export const RING_HEIGHT = 0.785;
const RING_HALF_WIDTH = 0.009;
/** Straight pieces the ring is made of. */
const RING_PIECES = 24;
const SPOKE_HALF_WIDTH = 0.006;
const CHAIN_HALF_WIDTH = 0.005;
/** Where the chain parts into one strand for every other candle. */
const CHAIN_SPLIT_HEIGHT = 0.93;
const HUB_HALF_WIDTH = 0.018;
const HUB_HALF_HEIGHT = 0.02;
const CUP_HALF_WIDTH = 0.018;
const CUP_HEIGHT = 0.012;
const CANDLE_HALF_WIDTH = 0.01;
/** How far the middle of a candle's flame is above its wick. */
const CANDLE_FLAME_RISE = 0.025;
export const CANDLE_TOP = CHANDELIER_FLAME_HEIGHT - CANDLE_FLAME_RISE;
/**
 * Size of a candle's flame and its glow, next to that of a wall torch:
 * the flames of a chandelier together cover as much as one torch's does.
 */
export const CANDLE_FLAME_SIZE = 1 / Math.sqrt(CANDLES);
const IRON_COLOR: Rgb = [74, 63, 54];
const WAX_COLOR: Rgb = [196, 174, 134];

/** The bars of barred openings: sizes in world units. */
export const BAR_HALF_WIDTH = 0.011;
export const CROSS_BAR_HALF_WIDTH = 0.013;
const BAR_SPACING = 0.1;
/** Heights at which bars cross an opening, where it is open there. */
export const CROSS_BAR_HEIGHTS: readonly number[] = [0.2, 0.56];
/** How far a bar runs on into the stone around its opening. */
const BAR_SEAT = 0.012;

/**
 * How many gaps the upright bars split an opening of a width into. It is
 * odd, so that there is a gap and not a bar in the middle, where the lock
 * of a door goes.
 */
function barGaps(width: number): number {
  return 2 * Math.floor(width / BAR_SPACING / 2) + 1;
}

/** Distance between the middles of the upright bars of an opening. */
export function barSpacing(style: number): number {
  const { left, right } = openingShape(style);
  return (right - left) / barGaps(right - left);
}

/**
 * How far, as a share of its bevel, a corner of a brick's face is drawn in
 * to find which way the face is wound.
 */
const WINDING_PROBE = 0.1;
/** The corners of a quad as two triangles, seen from in front and behind. */
const QUAD_FRONT = [0, 1, 2, 0, 2, 3];
const QUAD_BACK = [0, 2, 1, 0, 3, 2];
/** A rod whose direction has more than this of "up" counts as upright. */
const NEARLY_UPRIGHT = 0.9;
/** How far apart in their rhythm the flames of two torches are. */
const FLAME_PHASE_STEP = 1.7;

function unit(color: Rgb, shade = 1): number[] {
  return color.map((channel) => (channel / BYTE_MAX) * shade);
}

/** Brightness of the mortar, as a share of the wall's color. */
export const MORTAR_BRIGHTNESS = 0.4;

/**
 * The mortar around an opening in the wall at a tile: both faces of the
 * wall, set back behind the bricks and stones, and the inside of the
 * opening, a little larger all around than the stones leave it.
 */
function addOpeningCore(
  builder: MeshBuilder,
  style: number,
  tileX: number,
  tileY: number,
): void {
  const alongX = (tileX & 1) === 1;
  const start = tileStart(alongX ? tileX : tileY);
  const near = tileStart(alongX ? tileY : tileX) + CORE_INSET;
  const far = tileEnd(alongX ? tileY : tileX) - CORE_INSET;
  const at = (u: number, h: number, across: number): Vec3 =>
    alongX
      ? [start + u * CELL_SIZE, h, across]
      : [across, h, start + u * CELL_SIZE];
  const attributes = (
    corners: readonly (readonly [number, number])[],
  ): Record<string, CornerValues> => ({
    uv: corners.map(([u, h]) => [
      start + u * CELL_SIZE,
      1 - h,
    ]) as unknown as CornerValues,
    decalUv: same([0.5, 0.5]),
    decal: same([0]),
  });
  /** A piece of both faces of the wall. */
  const face = (corners: readonly (readonly [number, number])[]): void => {
    for (const [across, sign] of [
      [near, -1],
      [far, 1],
    ] as const) {
      builder.quad(
        corners.map(([u, h]) => at(u, h, across)) as unknown as Corners,
        alongX ? [0, 0, sign] : [sign, 0, 0],
        attributes(corners),
      );
    }
  };
  /** A surface inside the opening, facing the point `toward`. */
  const lining = (
    from: readonly [number, number],
    to: readonly [number, number],
    toward: readonly [number, number],
  ): void => {
    let normalU = from[1] - to[1];
    let normalH = to[0] - from[0];
    const length = Math.hypot(normalU, normalH);
    if (length < EPSILON) {
      return;
    }
    const side =
      normalU * (toward[0] - from[0]) + normalH * (toward[1] - from[1]);
    normalU *= Math.sign(side) / length;
    normalH *= Math.sign(side) / length;
    builder.quad(
      [
        at(from[0], from[1], near),
        at(to[0], to[1], near),
        at(to[0], to[1], far),
        at(from[0], from[1], far),
      ],
      alongX ? [normalU, normalH, 0] : [0, normalH, normalU],
      attributes([from, to, to, from]),
    );
  };
  const shape = openingShape(style);
  const left = shape.left - CORE_INSET;
  const right = shape.right + CORE_INSET;
  const sill = shape.sill > 0 ? shape.sill - CORE_INSET : 0;
  const middle: readonly [number, number] = [0.5, (sill + shape.spring) / 2];
  // Each end runs on a little into the post, to meet the mortar of a wall
  // that stands across this one there.
  const reach = CORE_INSET / CELL_SIZE;
  face([
    [-reach, 0],
    [left, 0],
    [left, WALL_HEIGHT],
    [-reach, WALL_HEIGHT],
  ]);
  face([
    [right, 0],
    [1 + reach, 0],
    [1 + reach, WALL_HEIGHT],
    [right, WALL_HEIGHT],
  ]);
  if (sill > 0) {
    face([
      [left, 0],
      [right, 0],
      [right, sill],
      [left, sill],
    ]);
    lining([left, sill], [right, sill], middle);
  }
  const arc = openingArc(style, CORE_INSET);
  lining([left, sill], arc[0], middle);
  lining([right, sill], arc[arc.length - 1], middle);
  for (let i = 0; i + 1 < arc.length; i++) {
    const [from, to] = [arc[i], arc[i + 1]];
    face([from, to, [to[0], WALL_HEIGHT], [from[0], WALL_HEIGHT]]);
    lining(from, to, middle);
  }
}

/**
 * One end of a course of the hole of a secret door, as the mortar is cut
 * there: `side` is -1 for the end at `from` and 1 for the one at `to`.
 * Where the hole is wider in the course below or above, the brick at
 * this end stands out into it, and the mortar keeps inside that brick.
 */
function holeEnd(
  hole: readonly HoleRow[],
  index: number,
  side: -1 | 1,
): {
  /** Where the mortar ends, along the wall. */
  edge: number;
  /** Where it ends in the widest of this course and those next to it. */
  clear: number;
  bottom: number;
  top: number;
  wideBelow: boolean;
  wideAbove: boolean;
} {
  const row = hole[index];
  const end = (of: HoleRow): number => (side < 0 ? of.from : of.to);
  const isWider = (other: HoleRow | undefined): boolean =>
    other !== undefined && side * (end(other) - end(row)) > 0;
  const [above, below] = [hole[index - 1], hole[index + 1]];
  const wideBelow = isWider(below);
  const wideAbove = isWider(above);
  const outermost = [above, below]
    .filter(isWider)
    .reduce(
      (most, other) => side * Math.max(side * most, side * end(other)),
      end(row),
    );
  return {
    edge: end(row) + side * CORE_INSET,
    clear: outermost + side * CORE_INSET,
    bottom: wideBelow ? row.bottom + MORTAR_WIDTH : row.bottom,
    top: wideAbove ? row.top - MORTAR_WIDTH : row.top,
    wideBelow,
    wideAbove,
  };
}

/**
 * The mortar inside the hole that an open secret door leaves in the wall
 * at a tile: at both ends of every course of it, and over the top.
 */
function addHoleLining(
  builder: MeshBuilder,
  hole: readonly HoleRow[],
  tileX: number,
  tileY: number,
): void {
  const alongX = (tileX & 1) === 1;
  const near = tileStart(alongX ? tileY : tileX) + CORE_INSET;
  const far = tileEnd(alongX ? tileY : tileX) - CORE_INSET;
  const at = (along: number, y: number, across: number): Vec3 =>
    alongX ? [along, y, across] : [across, y, along];
  const attributes = (
    corners: readonly (readonly [number, number])[],
  ): Record<string, CornerValues> => ({
    uv: corners.map(([along, y]) => [
      along,
      1 - y / WALL_HEIGHT,
    ]) as unknown as CornerValues,
    decalUv: same([0.5, 0.5]),
    decal: same([0]),
  });
  /** A surface across the wall between two points of its face. */
  const lining = (
    from: readonly [number, number],
    to: readonly [number, number],
    normal: readonly [number, number],
  ): void => {
    builder.quad(
      [
        at(from[0], from[1], near),
        at(to[0], to[1], near),
        at(to[0], to[1], far),
        at(from[0], from[1], far),
      ],
      alongX ? [normal[0], normal[1], 0] : [0, normal[1], normal[0]],
      attributes([from, to, to, from]),
    );
  };
  const roof = hole[0].top + CORE_INSET;
  lining(
    [hole[0].from - CORE_INSET, roof],
    [hole[0].to + CORE_INSET, roof],
    [0, -1],
  );
  hole.forEach((_, index) => {
    for (const side of [-1, 1] as const) {
      const { edge, bottom, top, wideBelow, wideAbove } = holeEnd(
        hole,
        index,
        side,
      );
      // Past the course above and below, to close the joint between
      // them, where bricks hide it.
      lining(
        [edge, wideBelow ? bottom : Math.max(0, bottom - MORTAR_WIDTH)],
        [edge, wideAbove ? top : Math.min(roof, top + MORTAR_WIDTH)],
        [-side, 0],
      );
    }
  });
}

/**
 * The mortar the bricks are set in: the faces of every wall tile that
 * border open floor, set back behind the faces of the bricks. Attributes:
 * `uv`, the place in the crack images (along the wall in world units, and
 * down from the top); `decalUv` across the face of the cell's wall; and
 * `decal`, the decal kind on the face (0 for none). With `region`, only
 * the mortar of the walls in those tiles.
 */
export function buildWallGeometry(
  maze: Maze,
  map: TileMap,
  decor: Decor,
  work: BrickWork,
  region: TileRegion = wholeMap(map),
): BufferGeometry {
  const builder = new MeshBuilder();
  const isWall = (x: number, y: number): boolean =>
    x >= 0 &&
    y >= 0 &&
    x < map.width &&
    y < map.height &&
    map.tiles[y * map.width + x] === TILE_WALL;
  const isOpen = (x: number, y: number): boolean =>
    x >= 0 &&
    y >= 0 &&
    x < map.width &&
    y < map.height &&
    map.tiles[y * map.width + x] === TILE_OPEN;
  /** Whether the wall at a tile has an opening with mortar of its own. */
  const isFramed = (x: number, y: number): boolean =>
    openingStyle(maze, map, decor, x, y) !== 0;
  for (let tileY = region.y0; tileY < region.y1; tileY++) {
    for (let tileX = region.x0; tileX < region.x1; tileX++) {
      const style = openingStyle(maze, map, decor, tileX, tileY);
      if (style !== 0) {
        addOpeningCore(builder, style, tileX, tileY);
        continue;
      }
      if (!isWall(tileX, tileY)) {
        continue;
      }
      const phase = work.phases[tileY * map.width + tileX];
      for (const facing of [North, East, South, West] as const) {
        if (
          !isOpen(tileX + DX[facing], tileY + DY[facing]) ||
          isFramed(tileX + DX[facing], tileY + DY[facing])
        ) {
          continue;
        }
        const alongX = DY[facing] !== 0;
        const tileAlong = alongX ? tileX : tileY;
        const tileAcross = alongX ? tileY : tileX;
        const outward = alongX ? DY[facing] : DX[facing];
        const plane =
          (outward > 0 ? tileEnd(tileAcross) : tileStart(tileAcross)) -
          outward * CORE_INSET;
        // Each end stops short at an outside corner, where the face around
        // the corner is set back too, and runs on to meet the face of a
        // wall that stands out in front of it.
        const end = (sign: number): number => {
          const sideX = tileX + (alongX ? sign : 0);
          const sideY = tileY + (alongX ? 0 : sign);
          const edge = sign > 0 ? tileEnd(tileAlong) : tileStart(tileAlong);
          if (isFramed(sideX, sideY)) {
            // The mortar carries straight on around an opening.
            return edge;
          }
          if (!isWall(sideX, sideY)) {
            return edge - sign * CORE_INSET;
          }
          const aheadX = sideX + DX[facing];
          const aheadY = sideY + DY[facing];
          return isWall(aheadX, aheadY) || isFramed(aheadX, aheadY)
            ? edge + sign * CORE_INSET
            : edge;
        };
        const start = end(-1);
        const stop = end(1);
        const value = faceDecal(maze, decor, tileX, tileY, facing);
        const flip = (value & DECAL_FLIP) !== 0;
        const across = (at: number): number => {
          const u = (at - tileStart(tileAlong)) / CELL_SIZE;
          return flip ? 1 - u : u;
        };
        const origin =
          phase >= 0 ? patternOrigin(tileStart(tileAlong), phase) : 0;
        const at = (along: number, y: number): Vec3 =>
          alongX ? [along, y, plane] : [plane, y, along];
        /** A piece of the face, between two places along and two heights. */
        const piece = (
          from: number,
          to: number,
          bottom: number,
          top: number,
        ): void => {
          // Rows of the crack images run down from the top of the wall.
          const down = (y: number): number => 1 - y / WALL_HEIGHT;
          builder.quad(
            [at(from, bottom), at(to, bottom), at(to, top), at(from, top)],
            [DX[facing], 0, DY[facing]],
            {
              uv: [
                [from - origin, down(bottom)],
                [to - origin, down(bottom)],
                [to - origin, down(top)],
                [from - origin, down(top)],
              ],
              decalUv: [
                [across(from), down(bottom)],
                [across(to), down(bottom)],
                [across(to), down(top)],
                [across(from), down(top)],
              ],
              decal: same([value & DECAL_KIND_MASK]),
            },
          );
        };
        const hole = work.holes.get(tileY * map.width + tileX);
        if (hole === undefined) {
          piece(start, stop, 0, WALL_HEIGHT);
          continue;
        }
        // Around the hole of a secret door, which is a little larger in
        // the mortar than in the bricks.
        piece(start, stop, hole[0].top + CORE_INSET, WALL_HEIGHT);
        hole.forEach((row, index) => {
          const rowTop = index === 0 ? row.top + CORE_INSET : row.top;
          for (const side of [-1, 1] as const) {
            const { edge, clear, bottom, top } = holeEnd(hole, index, side);
            const outer = side < 0 ? start : stop;
            // Beside the hole, and then behind the brick that stands
            // out into it.
            piece(
              Math.min(outer, clear),
              Math.max(outer, clear),
              row.bottom,
              rowTop,
            );
            if (clear !== edge) {
              piece(
                Math.min(clear, edge),
                Math.max(clear, edge),
                bottom,
                index === 0 ? rowTop : top,
              );
            }
          }
        });
      }
      const hole = work.holes.get(tileY * map.width + tileX);
      if (hole !== undefined) {
        addHoleLining(builder, hole, tileX, tileY);
      }
    }
  }
  return builder.build();
}

/**
 * One brick of unit size, for drawing every brick as a copy of it: its
 * faces, each with a slanted edge all around, and the small corners
 * between those edges. `corner` is the corner of the brick a point
 * belongs to (each part -1 or 1) and `bevel` says along which axes it is
 * drawn in from that corner by the width of the slanted edge. `normal` is
 * that of the surface. Without `caps` it has no top or bottom face, as
 * the bricks of a plain wall need none. A `plain` one has only the faces,
 * square to their edges, for bricks seen from afar.
 */
function brickTemplate(
  plain: boolean,
  caps: boolean,
): {
  corner: number[];
  bevel: number[];
  normal: number[];
  index: number[];
} {
  const corner: number[] = [];
  const bevel: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const quad = (
    points: readonly (readonly [Vec3, Vec3])[],
    facing: Vec3,
  ): void => {
    const base = corner.length / VEC3_SIZE;
    const unit = normalize(facing);
    for (const [at, drawnIn] of points) {
      corner.push(...at);
      bevel.push(...drawnIn);
      normal.push(...unit);
    }
    const drawn = (n: number): Vec3 =>
      points[n][0].map(
        (v, i) => v * (1 - WINDING_PROBE * points[n][1][i]),
      ) as unknown as Vec3;
    const wound = cross(sub(drawn(1), drawn(0)), sub(drawn(2), drawn(0)));
    if (dot(wound, facing) >= 0) {
      index.push(...QUAD_FRONT.map((n) => base + n));
    } else {
      index.push(...QUAD_BACK.map((n) => base + n));
    }
  };
  /** A vector with the given parts along axes a, b and c. */
  const along = (a: number, b: number, c: number, values: Vec3): Vec3 => {
    const vector = [0, 0, 0];
    vector[a] = values[0];
    vector[b] = values[1];
    vector[c] = values[2];
    return vector as unknown as Vec3;
  };
  const SIGNS = [-1, 1];
  const Y = 1;
  for (let a = 0; a < VEC3_SIZE; a++) {
    const b = (a + 1) % VEC3_SIZE;
    const c = (a + 2) % VEC3_SIZE;
    for (const sign of SIGNS) {
      // The face across axis a, drawn in from all four of its edges.
      if (a !== Y || caps) {
        const drawnIn = along(a, b, c, plain ? [0, 0, 0] : [0, 1, 1]);
        quad(
          [
            [along(a, b, c, [sign, -1, -1]), drawnIn],
            [along(a, b, c, [sign, -1, 1]), drawnIn],
            [along(a, b, c, [sign, 1, 1]), drawnIn],
            [along(a, b, c, [sign, 1, -1]), drawnIn],
          ],
          along(a, b, c, [sign, 0, 0]),
        );
      }
      if (plain) {
        continue;
      }
      // The slanted edges between it and the faces across axis b.
      for (const other of SIGNS) {
        const onFace = along(a, b, c, [0, 1, 1]);
        const onOther = along(a, b, c, [1, 0, 1]);
        quad(
          [
            [along(a, b, c, [sign, other, -1]), onFace],
            [along(a, b, c, [sign, other, 1]), onFace],
            [along(a, b, c, [sign, other, 1]), onOther],
            [along(a, b, c, [sign, other, -1]), onOther],
          ],
          along(a, b, c, [sign, other, 0]),
        );
      }
    }
  }
  if (!plain) {
    // The small corners where three slanted edges meet.
    for (const x of SIGNS) {
      for (const y of SIGNS) {
        for (const z of SIGNS) {
          const at: Vec3 = [x, y, z];
          quad(
            [
              [at, [0, 1, 1]],
              [at, [1, 0, 1]],
              [at, [1, 1, 0]],
              [at, [1, 1, 0]],
            ],
            at,
          );
        }
      }
    }
  }
  return { corner, bevel, normal, index };
}

/** The bricks of one chunk, in full and as plain boxes to draw from afar. */
export interface BrickBlock {
  /** The chunk they are in: see chunks.ts. */
  readonly chunk: number;
  readonly detailed: InstancedBufferGeometry;
  readonly plain: InstancedBufferGeometry;
  /**
   * Whether these are the bricks and stones around openings, which have
   * tops and bottoms, may be turned, and have the `stone` attribute.
   */
  readonly whole: boolean;
}

/**
 * The bricks, by the chunk of the maze the middle of each is in, so that
 * those out of view need not be drawn. Each block draws one unit brick many times over; for each brick
 * it holds `box` (its middle) and `size` (half its size along each axis),
 * `wall` (which way its wall runs, where the cell beside it starts, and
 * the decal values of the wall's two faces) and `tone` (its brightness,
 * how well moss takes to it, and where the crack images start). Blocks of
 * Other bricks hold `secret`: the number of the secret door that takes
 * each away when it opens, or 0; how far it is set back in its wall as
 * part of the door's panel; and 1 for the mortar behind the panel.
 * `whole` bricks also hold `stone`: the cosine and sine of the angle each
 * is turned by, what it is made of, and its taper; and `lean`: see Brick.
 */
export function buildBrickGeometries(
  map: TileMap,
  work: BrickWork,
): BrickBlock[] {
  interface Template {
    corner: BufferAttribute;
    bevel: BufferAttribute;
    normal: BufferAttribute;
    index: number[];
  }
  const templatesFor = (caps: boolean): Template[] =>
    [false, true].map((plain) => {
      const template = brickTemplate(plain, caps);
      return {
        corner: new BufferAttribute(
          new Float32Array(template.corner),
          VEC3_SIZE,
        ),
        bevel: new BufferAttribute(new Float32Array(template.bevel), VEC3_SIZE),
        normal: new BufferAttribute(
          new Float32Array(template.normal),
          VEC3_SIZE,
        ),
        index: template.index,
      };
    });
  const templates = [templatesFor(false), templatesFor(true)];
  const grid = chunkGridFor(map);
  const blocks = new Map<number, Brick[]>();
  for (const brick of work.bricks) {
    const chunk = chunkAtWorld(
      grid,
      (brick.min[0] + brick.max[0]) / 2,
      (brick.min[2] + brick.max[2]) / 2,
    );
    const key = chunk * 2 + (brick.whole ? 1 : 0);
    const list = blocks.get(key);
    if (list) {
      list.push(brick);
    } else {
      blocks.set(key, [brick]);
    }
  }
  const geometries: BrickBlock[] = [];
  for (const [key, bricks] of blocks) {
    const box = new Float32Array(bricks.length * VEC3_SIZE);
    const size = new Float32Array(bricks.length * VEC3_SIZE);
    const wall = new Float32Array(bricks.length * VEC4_SIZE);
    const tone = new Float32Array(bricks.length * VEC3_SIZE);
    const stone = new Float32Array(bricks.length * VEC4_SIZE);
    const lean = new Float32Array(bricks.length * VEC2_SIZE);
    const secret = new Float32Array(bricks.length * VEC3_SIZE);
    const { whole } = bricks[0];
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    bricks.forEach((brick, i) => {
      for (let axis = 0; axis < VEC3_SIZE; axis++) {
        box[i * VEC3_SIZE + axis] = (brick.min[axis] + brick.max[axis]) / 2;
        size[i * VEC3_SIZE + axis] = (brick.max[axis] - brick.min[axis]) / 2;
        low[axis] = Math.min(low[axis], brick.min[axis]);
        high[axis] = Math.max(high[axis], brick.max[axis]);
      }
      wall.set(
        [brick.axis, brick.spanStart, brick.decalPlus, brick.decalMinus],
        i * VEC4_SIZE,
      );
      tone.set([brick.shade, brick.moss, brick.pattern], i * VEC3_SIZE);
      lean.set(brick.lean, i * VEC2_SIZE);
      secret.set([brick.secret, brick.sink, brick.plug ? 1 : 0], i * VEC3_SIZE);
      stone.set(
        [
          Math.cos(brick.turn),
          Math.sin(brick.turn),
          brick.material,
          brick.taper,
        ],
        i * VEC4_SIZE,
      );
    });
    const center = new Vector3(
      (low[0] + high[0]) / 2,
      (low[1] + high[1]) / 2,
      (low[2] + high[2]) / 2,
    );
    const radius =
      Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2;
    const own: Record<string, InstancedBufferAttribute> = {
      box: new InstancedBufferAttribute(box, VEC3_SIZE),
      size: new InstancedBufferAttribute(size, VEC3_SIZE),
      wall: new InstancedBufferAttribute(wall, VEC4_SIZE),
      tone: new InstancedBufferAttribute(tone, VEC3_SIZE),
    };
    if (whole) {
      own.stone = new InstancedBufferAttribute(stone, VEC4_SIZE);
      own.lean = new InstancedBufferAttribute(lean, VEC2_SIZE);
    } else {
      own.secret = new InstancedBufferAttribute(secret, VEC3_SIZE);
    }
    const [detailed, plain] = templates[whole ? 1 : 0].map((template) => {
      const geometry = new InstancedBufferGeometry();
      geometry.setAttribute('position', template.corner);
      geometry.setAttribute('bevel', template.bevel);
      geometry.setAttribute('normal', template.normal);
      geometry.setIndex(template.index);
      for (const [name, attribute] of Object.entries(own)) {
        geometry.setAttribute(name, attribute);
      }
      geometry.instanceCount = bricks.length;
      geometry.boundingSphere = new Sphere(center.clone(), radius);
      return geometry;
    });
    geometries.push({ chunk: Math.floor(key / 2), detailed, plain, whole });
  }
  return geometries;
}

/**
 * The floor or the ceiling: one flat sheet over the whole maze at a
 * height, with a gap over each of the `stairs`, which pass through it.
 */
export function buildSlabGeometry(
  map: TileMap,
  height: number,
  facingUp: boolean,
  stairs: readonly Stairway[] = [],
): BufferGeometry {
  const builder = new MeshBuilder();
  const width = tileStart(map.width);
  const depth = tileStart(map.height);
  const gaps = stairs.map((stair) => stairBounds(stair));
  // In strips between the edges of the gaps, each cut where a gap is.
  const edges = [0, depth, ...gaps.flatMap((gap) => [gap.z0, gap.z1])].sort(
    (a, b) => a - b,
  );
  for (let i = 1; i < edges.length; i++) {
    const z0 = edges[i - 1];
    const z1 = edges[i];
    if (z1 <= z0) {
      continue;
    }
    const middle = (z0 + z1) / 2;
    const cuts = gaps
      .filter((gap) => gap.z0 < middle && middle < gap.z1)
      .sort((a, b) => a.x0 - b.x0);
    let x0 = 0;
    for (const end of [...cuts.map((gap) => gap), null]) {
      const x1 = end === null ? width : end.x0;
      if (x1 > x0) {
        builder.quad(
          [
            [x0, height, z0],
            [x1, height, z0],
            [x1, height, z1],
            [x0, height, z1],
          ],
          [0, facingUp ? 1 : -1, 0],
        );
      }
      x0 = end === null ? width : end.x1;
    }
  }
  return builder.build();
}

/** The part of the map that the sloping part of a stairway covers. */
function stairBounds(stair: Stairway): {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
} {
  const run = stairRun(stair);
  const endX = run.x + run.dx * run.length;
  const endZ = run.y + run.dy * run.length;
  // A little way into the walls beside it, whose faces are uneven.
  const halfX = Math.abs(run.dy) * (CELL_SIZE / 2 + SLAB_GAP_MARGIN);
  const halfZ = Math.abs(run.dx) * (CELL_SIZE / 2 + SLAB_GAP_MARGIN);
  return {
    x0: Math.min(run.x, endX) - halfX,
    x1: Math.max(run.x, endX) + halfX,
    z0: Math.min(run.y, endZ) - halfZ,
    z1: Math.max(run.y, endZ) + halfZ,
  };
}

/** How far the gap for a stairway reaches into the walls beside it. */
const SLAB_GAP_MARGIN = WALL_THICKNESS / 2;

/** Steps in a stairway: each one course of bricks high. */
export const STAIR_STEPS = Math.round(FLOOR_DROP * COURSES);
/** Length of the bricks of the steps: twice that of the bricks of a wall. */
export const STEP_BRICK_LENGTH = 2 * BRICK_LENGTH;
/** How far the bricks of the steps stand out of the mortar between them. */
const STEP_BRICK_PROUD = 0.004;
/** How dark the front of a step's brick is, next to its top. */
const STEP_FRONT_SHADE = 0.85;
/** How much the bricks of the steps differ in shade. */
const STEP_SHADE_RANGE = 0.16;

/** A joint closer than this to the end of a step is left out. */
const STEP_JOINT_SLACK = 0.001;

/** A shade for a brick of the steps, the same every time. */
function stepShade(a: number, b: number, c: number): number {
  return 1 - STEP_SHADE_RANGE * hash3(a, b, c);
}

/**
 * The stairways, in the coordinates of the lower floor (the upper floor
 * is at FLOOR_DROP): the `bricks` of the steps and of the edge of the
 * floor the stairs pass through, the `mortar` they lie in, and the sloping
 * `ceilings`. Each corner of a brick has `brick`: its shade, and whether
 * it is walked on (1) and so takes the color of the trail.
 */
export function buildStairGeometries(stairs: readonly Stairway[]): {
  bricks: BufferGeometry;
  mortar: BufferGeometry;
  ceilings: BufferGeometry;
} {
  const bricks = new MeshBuilder();
  const mortar = new MeshBuilder();
  const ceilings = new MeshBuilder();
  const half = MORTAR_WIDTH / 2;
  stairs.forEach((stair, number) => {
    const run = stairRun(stair);
    // Across the stairs, to the left of the way down.
    const sideX = run.dy * CELL_SIZE;
    const sideZ = -run.dx * CELL_SIZE;
    // `side` runs from -0.5 to 0.5 across the stairs.
    const at = (along: number, side: number, y: number): Vec3 => [
      run.x + run.dx * along + sideX * side,
      y,
      run.y + run.dy * along + sideZ * side,
    ];
    const brick = (shade: number, walked: number): CornerValues => {
      const value = [shade, walked];
      return [value, value, value, value];
    };
    const down: Vec3 = [run.dx, 0, run.dy];
    const tread = run.length / STAIR_STEPS;
    const rise = FLOOR_DROP / STAIR_STEPS;
    for (let step = 0; step < STAIR_STEPS; step++) {
      const y = FLOOR_DROP - step * rise;
      const from = step * tread;
      const to = from + tread;
      mortar.quad(
        [at(from, -0.5, y), at(from, 0.5, y), at(to, 0.5, y), at(to, -0.5, y)],
        [0, 1, 0],
      );
      mortar.quad(
        [
          at(to, -0.5, y),
          at(to, 0.5, y),
          at(to, 0.5, y - rise),
          at(to, -0.5, y - rise),
        ],
        down,
      );
      // Long bricks across the step, their joints half a brick along
      // from those of the steps above and below.
      const joints = [-0.5];
      for (
        let joint = -0.5 + (step % 2 === 0 ? 1 : 0.5) * STEP_BRICK_LENGTH;
        joint < 0.5 - STEP_JOINT_SLACK;
        joint += STEP_BRICK_LENGTH
      ) {
        joints.push(joint);
      }
      joints.push(0.5);
      for (let i = 1; i < joints.length; i++) {
        const left = joints[i - 1] + half;
        const right = joints[i] - half;
        const shade = stepShade(number, step, i);
        const top = y + STEP_BRICK_PROUD;
        const front = to + STEP_BRICK_PROUD;
        bricks.quad(
          [
            at(from + MORTAR_WIDTH, left, top),
            at(from + MORTAR_WIDTH, right, top),
            at(front, right, top),
            at(front, left, top),
          ],
          [0, 1, 0],
          { brick: brick(shade, 1) },
        );
        bricks.quad(
          [
            at(front, left, top),
            at(front, right, top),
            at(front, right, y - rise + MORTAR_WIDTH),
            at(front, left, y - rise + MORTAR_WIDTH),
          ],
          down,
          { brick: brick(shade * STEP_FRONT_SHADE, 1) },
        );
      }
    }
    // The edge of the floor the stairs pass through, on both sides: one
    // course of the same bricks between the walls of the two floors.
    for (const side of [-1, 1]) {
      const inward: Vec3 = [-sideX * side, 0, -sideZ * side];
      const face = side * (0.5 - STEP_BRICK_PROUD);
      mortar.quad(
        [
          at(0, side * 0.5, WALL_HEIGHT),
          at(run.length, side * 0.5, WALL_HEIGHT),
          at(run.length, side * 0.5, FLOOR_DROP),
          at(0, side * 0.5, FLOOR_DROP),
        ],
        inward,
      );
      // Its top and bottom, back into the walls, whose faces are uneven.
      const back = side * (0.5 + SLAB_GAP_MARGIN);
      for (const [y, up] of [
        [FLOOR_DROP, 1],
        [WALL_HEIGHT, -1],
      ] as const) {
        mortar.quad(
          [
            at(0, side * 0.5, y),
            at(run.length, side * 0.5, y),
            at(run.length, back, y),
            at(0, back, y),
          ],
          [0, up, 0],
        );
      }
      const count = Math.ceil(run.length / STEP_BRICK_LENGTH);
      for (let i = 0; i < count; i++) {
        const start = i * STEP_BRICK_LENGTH + half;
        const end = Math.min(run.length, (i + 1) * STEP_BRICK_LENGTH) - half;
        bricks.quad(
          [
            at(start, face, WALL_HEIGHT + half),
            at(end, face, WALL_HEIGHT + half),
            at(end, face, FLOOR_DROP - half),
            at(start, face, FLOOR_DROP - half),
          ],
          inward,
          { brick: brick(stepShade(number, side, i + 0.5), 0) },
        );
      }
    }
    const slope = Math.hypot(run.length, FLOOR_DROP);
    const top = FLOOR_DROP + WALL_HEIGHT;
    ceilings.quad(
      [
        at(0, -0.5, top),
        at(0, 0.5, top),
        at(run.length, 0.5, WALL_HEIGHT),
        at(run.length, -0.5, WALL_HEIGHT),
      ],
      [
        (-run.dx * FLOOR_DROP) / slope,
        -run.length / slope,
        (-run.dy * FLOOR_DROP) / slope,
      ],
    );
  });
  return {
    bricks: bricks.build(),
    mortar: mortar.build(),
    ceilings: ceilings.build(),
  };
}

/** How far the portal reaches past the opening of its frame. */
const PORTAL_MARGIN = 0.03;

/**
 * The face of the exit portal, set back inside its stone arch, with `uv`
 * running from its top left.
 */
export function buildPortalGeometry(maze: Maze): BufferGeometry {
  const builder = new MeshBuilder();
  const left = tileStart(tileOfCell(maze.exit.x));
  const shape = openingShape(EXIT_DOOR_STYLE);
  const x0 = left + (shape.left - PORTAL_MARGIN) * CELL_SIZE;
  const x1 = left + (shape.right + PORTAL_MARGIN) * CELL_SIZE;
  const top = openingTop(EXIT_DOOR_STYLE, 0.5) + PORTAL_MARGIN;
  const z = WALL_THICKNESS - PORTAL_RECESS;
  builder.quad(
    [
      [x0, 0, z],
      [x1, 0, z],
      [x1, top, z],
      [x0, top, z],
    ],
    [0, 0, 1],
    {
      uv: [
        [0, 1],
        [1, 1],
        [1, 0],
        [0, 0],
      ],
    },
  );
  return builder.build();
}

/** Adds a bar of square section between two points. */
export function addBar(
  builder: MeshBuilder,
  from: Vec3,
  to: Vec3,
  halfWidth: number,
  color: Rgb,
  pivot?: Vec3,
): void {
  const axis = normalize(sub(to, from));
  const helper: Vec3 =
    Math.abs(axis[1]) > NEARLY_UPRIGHT ? [1, 0, 0] : [0, 1, 0];
  const side = normalize(cross(axis, helper));
  const other = cross(axis, side);
  const corner = (end: Vec3, a: number, b: number): Vec3 => [
    end[0] + (side[0] * a + other[0] * b) * halfWidth,
    end[1] + (side[1] * a + other[1] * b) * halfWidth,
    end[2] + (side[2] * a + other[2] * b) * halfWidth,
  ];
  const attributes: Record<string, CornerValues> = {
    color: same(unit(color)),
  };
  if (pivot) {
    attributes.pivot = same([...pivot]);
  }
  const ring: readonly (readonly [number, number])[] = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ];
  for (let i = 0; i < ring.length; i++) {
    const [a0, b0] = ring[i];
    const [a1, b1] = ring[(i + 1) % ring.length];
    const outward: Vec3 = [
      (side[0] * (a0 + a1) + other[0] * (b0 + b1)) / 2,
      (side[1] * (a0 + a1) + other[1] * (b0 + b1)) / 2,
      (side[2] * (a0 + a1) + other[2] * (b0 + b1)) / 2,
    ];
    builder.quad(
      [
        corner(from, a0, b0),
        corner(from, a1, b1),
        corner(to, a1, b1),
        corner(to, a0, b0),
      ],
      outward,
      attributes,
    );
  }
  for (const [end, normal] of [
    [from, [-axis[0], -axis[1], -axis[2]]],
    [to, axis],
  ] as const) {
    builder.quad(
      [
        corner(end, 1, 1),
        corner(end, -1, 1),
        corner(end, -1, -1),
        corner(end, 1, -1),
      ],
      normal,
      attributes,
    );
  }
}

/**
 * The iron bars of every barred opening: upright ones from its bottom to
 * its top, and one or two across it, for the CRAFTED shaders. With
 * `region`, only the bars in those tiles.
 */
export function buildBarGeometry(
  maze: Maze,
  map: TileMap,
  decor: Decor,
  region: TileRegion = wholeMap(map),
): BufferGeometry {
  const craft = new Craft().use(CRAFT_BARS);
  for (let tileY = region.y0; tileY < region.y1; tileY++) {
    for (let tileX = region.x0; tileX < region.x1; tileX++) {
      if (map.tiles[tileY * map.width + tileX] !== TILE_GRILLE) {
        continue;
      }
      const style = openingStyle(maze, map, decor, tileX, tileY);
      if (style === 0) {
        continue;
      }
      const alongX = (tileX & 1) === 1;
      const start = tileStart(alongX ? tileX : tileY);
      const across = tileStart(alongX ? tileY : tileX) + WALL_THICKNESS / 2;
      const at = (u: number, h: number): Vec3 =>
        alongX
          ? [start + u * CELL_SIZE, h, across]
          : [across, h, start + u * CELL_SIZE];
      const { left, right, sill } = openingShape(style);
      const bottom = Math.max(0, sill - BAR_SEAT);
      const count = barGaps(right - left);
      for (let i = 1; i < count; i++) {
        const u = left + ((right - left) * i) / count;
        craft.bar(
          at(u, bottom),
          at(u, openingTop(style, u) + BAR_SEAT),
          BAR_HALF_WIDTH,
        );
      }
      for (const height of CROSS_BAR_HEIGHTS) {
        if (height < sill + BAR_SPACING / 2) {
          continue;
        }
        // From side to side of the opening, as wide as it is up there.
        const STEPS = 200;
        let from = Infinity;
        let to = -Infinity;
        for (let step = 1; step < STEPS; step++) {
          const u = left + ((right - left) * step) / STEPS;
          if (openingTop(style, u) > height) {
            from = Math.min(from, u);
            to = Math.max(to, u);
          }
        }
        if (to - from > BAR_SPACING) {
          craft.bar(
            at(from - BAR_SEAT, height),
            at(to + BAR_SEAT, height),
            CROSS_BAR_HALF_WIDTH,
          );
        }
      }
    }
  }
  return craft.build();
}

/**
 * The fixed part of every wall torch: a stem out of the wall holding an
 * upright handle. Attributes: `color`, and `pivot`, the top of
 * the handle, by which a whole torch is hidden when it is too close to the
 * camera.
 */
export function buildTorchBodyGeometry(
  torches: readonly WallTorch[],
): BufferGeometry {
  const builder = new MeshBuilder();
  for (const torch of torches) {
    const anchor = wallTorchAnchor(torch);
    const body = wallTorchPosition(torch);
    const pivot: Vec3 = [body.x, HANDLE_TOP, body.y];
    addBar(
      builder,
      [anchor.x, STEM_WALL_HEIGHT, anchor.y],
      [body.x, HANDLE_BOTTOM, body.y],
      STEM_HALF_WIDTH,
      STEM_COLOR,
      pivot,
    );
    addBar(
      builder,
      [body.x, HANDLE_BOTTOM, body.y],
      [body.x, HANDLE_TOP, body.y],
      HANDLE_HALF_WIDTH,
      HANDLE_COLOR,
      pivot,
    );
  }
  return builder.build();
}

/** Where the candles of a chandelier stand, at a height above the floor. */
export function candlePositions(room: Room, height: number): Vec3[] {
  const { x, y } = roomCenter(room);
  return Array.from({ length: CANDLES }, (_, i): Vec3 => {
    const angle = (i / CANDLES) * FULL_TURN;
    return [
      x + Math.cos(angle) * RING_RADIUS,
      height,
      y + Math.sin(angle) * RING_RADIUS,
    ];
  });
}

/**
 * The chandeliers, apart from their flames: each is a ring with spokes to a
 * hub, hung from the ceiling by a chain, and candles in cups on the ring.
 * Attribute: `color`.
 */
export function buildChandelierGeometry(
  rooms: readonly Room[],
): BufferGeometry {
  const builder = new MeshBuilder();
  for (const room of rooms) {
    const { x, y } = roomCenter(room);
    const iron = (from: Vec3, to: Vec3, halfWidth: number): void => {
      addBar(builder, from, to, halfWidth, IRON_COLOR);
    };
    const split: Vec3 = [x, CHAIN_SPLIT_HEIGHT, y];
    iron([x, WALL_HEIGHT, y], split, CHAIN_HALF_WIDTH);
    iron(
      [x, RING_HEIGHT - HUB_HALF_HEIGHT, y],
      [x, RING_HEIGHT + HUB_HALF_HEIGHT, y],
      HUB_HALF_WIDTH,
    );
    const onRing = (piece: number): Vec3 => {
      const angle = (piece / RING_PIECES) * FULL_TURN;
      return [
        x + Math.cos(angle) * RING_RADIUS,
        RING_HEIGHT,
        y + Math.sin(angle) * RING_RADIUS,
      ];
    };
    for (let piece = 0; piece < RING_PIECES; piece++) {
      iron(onRing(piece), onRing(piece + 1), RING_HALF_WIDTH);
    }
    const cupTop = RING_HEIGHT + RING_HALF_WIDTH + CUP_HEIGHT;
    candlePositions(room, RING_HEIGHT).forEach((foot, i) => {
      const above = (height: number): Vec3 => [foot[0], height, foot[2]];
      iron([x, RING_HEIGHT, y], foot, SPOKE_HALF_WIDTH);
      if (i % 2 === 0) {
        iron(split, foot, CHAIN_HALF_WIDTH);
      }
      iron(above(cupTop - CUP_HEIGHT), above(cupTop), CUP_HALF_WIDTH);
      addBar(
        builder,
        above(cupTop),
        above(CANDLE_TOP),
        CANDLE_HALF_WIDTH,
        WAX_COLOR,
      );
    });
  }
  return builder.build();
}

/**
 * One camera-facing quad for the flame of each wall torch and of each
 * candle of the chandeliers. Every corner sits at the top of the handle or
 * the candle; `size` is that of the flame, 1 for a torch's; `corner` says which corner of the quad it is
 * (x -1..1, y 0..1) and `phase` gives each flame its own rhythm.
 */
export function buildFlameGeometry(
  torches: readonly WallTorch[],
  chandeliers: readonly Room[] = [],
): BufferGeometry {
  const builder = new MeshBuilder();
  const flames: { base: Vec3; size: number }[] = [
    ...torches.map((torch) => {
      const { x, y } = wallTorchPosition(torch);
      return { base: [x, HANDLE_TOP, y] as const, size: 1 };
    }),
    ...chandeliers.flatMap((room) =>
      candlePositions(room, CANDLE_TOP).map((base) => ({
        base,
        size: CANDLE_FLAME_SIZE,
      })),
    ),
  ];
  flames.forEach(({ base, size }, index) => {
    builder.quad([base, base, base, base], [0, 1, 0], {
      corner: [
        [-1, 0],
        [1, 0],
        [1, 1],
        [-1, 1],
      ],
      phase: same([index * FLAME_PHASE_STEP]),
      size: same([size]),
    });
  });
  return builder.build();
}

/** How far along each wall, and down the corner, a cobweb reaches. */
const COBWEB_REACH = 0.34;
const COBWEB_DROP = 0.4;
/** How far the middle of a web hangs in toward its corner. */
const COBWEB_SAG = 0.3;
/** Gap between a web or its shadow and the walls, to keep them apart. */
const COBWEB_GAP = 0.004;
/** Values of `shadow` for a web's shadow in each kind of light. */
export const COBWEB_SHADOW_PLAYER = 1;
export const COBWEB_SHADOW_TORCH = 2;

/**
 * The cobwebs: each is strung across a top corner of its cell, from one
 * wall to the other and down the corner, with its middle hanging in toward
 * the corner. Attributes: `uv` into the web's image; `layer`, which image;
 * `shadow`, 0 for the web itself; `anchor`, the middle of the web; and
 * `plane`. Each web is followed by copies of itself that the shader
 * flattens into its shadows: one for each of the two walls behind it and
 * for each kind of light, the player's torch and the wall torches. On
 * those `shadow` names the light, `normal` is the wall's, pointing into
 * the cell, and `plane` is where the wall is along that normal. With
 * `region`, only the webs of the cells in those tiles.
 */
export function buildCobwebGeometry(
  maze: Maze,
  decor: Decor,
  region?: TileRegion,
): BufferGeometry {
  const builder = new MeshBuilder();
  const [uvA, uvB, uvC] = COBWEB_ANCHORS.map((uv) => [...uv]);
  const hubUv = [...COBWEB_HUB];
  // Where the hub is between the anchors, to place it on the mesh.
  const weightC = (hubUv[1] - uvA[1]) / (uvC[1] - uvA[1]);
  const weightB =
    (hubUv[0] - uvA[0] - weightC * (uvC[0] - uvA[0])) / (uvB[0] - uvA[0]);
  const weightA = 1 - weightB - weightC;
  for (const { spot, corner, variant } of cobwebsOf(maze, decor)) {
    const { x, y, dir } = spot;
    if (region && !inRegion(region, tileOfCell(x), tileOfCell(y))) {
      continue;
    }
    const half = CELL_SIZE / 2 - COBWEB_GAP;
    const px = cellCenter(x) + (DX[dir] + DX[corner]) * half;
    const pz = cellCenter(y) + (DY[dir] + DY[corner]) * half;
    const top = WALL_HEIGHT - COBWEB_GAP;
    // Along the wall the web is recorded on, and along the other wall.
    const a: Vec3 = [-DX[corner], 0, -DY[corner]];
    const b: Vec3 = [-DX[dir], 0, -DY[dir]];
    const peak: Vec3 = [px, top, pz];
    const onA: Vec3 = [px + a[0] * COBWEB_REACH, top, pz + a[2] * COBWEB_REACH];
    const onB: Vec3 = [px + b[0] * COBWEB_REACH, top, pz + b[2] * COBWEB_REACH];
    const down: Vec3 = [px, top - COBWEB_DROP, pz];
    const flat: Vec3 = [
      weightA * onA[0] + weightB * onB[0] + weightC * down[0],
      weightA * onA[1] + weightB * onB[1] + weightC * down[1],
      weightA * onA[2] + weightB * onB[2] + weightC * down[2],
    ];
    const hub: Vec3 = [
      flat[0] + (peak[0] - flat[0]) * COBWEB_SAG,
      flat[1] + (peak[1] - flat[1]) * COBWEB_SAG,
      flat[2] + (peak[2] - flat[2]) * COBWEB_SAG,
    ];
    // Out of the corner, toward the middle of the cell.
    const outward = normalize([a[0] + b[0], -1, a[2] + b[2]]);
    const web = {
      layer: [[variant], [variant], [variant]],
      shadow: [[0], [0], [0]],
      anchor: [hub, hub, hub],
      plane: [[0], [0], [0]],
    };
    builder.triangle([onA, onB, hub], outward, {
      uv: [uvA, uvB, hubUv],
      ...web,
    });
    builder.triangle([onB, down, hub], outward, {
      uv: [uvB, uvC, hubUv],
      ...web,
    });
    builder.triangle([down, onA, hub], outward, {
      uv: [uvC, uvA, hubUv],
      ...web,
    });
    // The shadows: the web again, for each wall behind it and each kind
    // of light. The shader moves every point to where the light throws
    // its shadow on that wall.
    const triangles: [[Vec3, Vec3, Vec3], number[][]][] = [
      [
        [onA, onB, hub],
        [uvA, uvB, hubUv],
      ],
      [
        [onB, down, hub],
        [uvB, uvC, hubUv],
      ],
      [
        [down, onA, hub],
        [uvC, uvA, hubUv],
      ],
    ];
    for (const wall of [a, b]) {
      // The wall is the plane through the corner that `wall` points out of.
      const plane = wall[0] * px + wall[2] * pz;
      for (const source of [COBWEB_SHADOW_PLAYER, COBWEB_SHADOW_TORCH]) {
        for (const [corners, uv] of triangles) {
          builder.triangle(corners, wall, {
            uv,
            layer: web.layer,
            shadow: [[source], [source], [source]],
            anchor: [hub, hub, hub],
            plane: [[plane], [plane], [plane]],
          });
        }
      }
    }
  }
  return builder.build();
}
