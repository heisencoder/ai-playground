import {
  BufferAttribute,
  BufferGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Sphere,
  Vector3,
} from 'three';
import {
  CORE_INSET,
  doorwayStyle,
  faceDecal,
  patternOrigin,
  type Brick,
  type BrickWork,
} from './bricks';
import { COBWEB_ANCHORS, COBWEB_HUB } from './decals';
import {
  cobwebsOf,
  DECAL_FLIP,
  DECAL_KIND_MASK,
  decorIndex,
  type Decor,
} from './decor';
import {
  DOOR_JAMB,
  DOOR_TIMBER,
  doorOutline,
  EXIT_DOOR_STYLE,
} from './doorframe';
import { DX, DY, East, hasWall, North, South, West, type Maze } from './maze';
import type { Rgb } from './palette';
import {
  wallTorchAnchor,
  wallTorchPosition,
  type WallTorch,
} from './walltorch';
import {
  CELL_SIZE,
  cellCenter,
  PERIOD,
  tileEnd,
  tileStart,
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

export type Vec3 = readonly [number, number, number];

const CHANNEL_MAX = 255;

/** Wall torch shape: heights above the floor and sizes, in world units. */
const STEM_WALL_HEIGHT = 0.46;
const HANDLE_BOTTOM = 0.5;
export const HANDLE_TOP = 0.63;
const HANDLE_HALF_WIDTH = 0.016;
const STEM_HALF_WIDTH = 0.011;
const HANDLE_COLOR: Rgb = [104, 70, 44];
const STEM_COLOR: Rgb = [58, 54, 58];

/** Stone door frames are the wall color pulled this far toward gray. */
const FRAME_STONE: Rgb = [168, 164, 158];
const FRAME_STONE_MIX = 0.45;
const FRAME_TIMBER: Rgb = [124, 86, 52];
/** Brightness of the surfaces inside a doorway relative to its face. */
const FRAME_SOFFIT_SHADE = 0.6;
const FRAME_JAMB_SHADE = 0.75;

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize(a: Vec3): Vec3 {
  const length = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / length, a[1] / length, a[2] / length];
}

type Corners = readonly [Vec3, Vec3, Vec3, Vec3];
type CornerValues = readonly [
  readonly number[],
  readonly number[],
  readonly number[],
  readonly number[],
];

/** Collects quads, with any per-corner attributes, into one geometry. */
class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly indices: number[] = [];
  private readonly extras = new Map<string, number[]>();
  private readonly sizes = new Map<string, number>();

  /**
   * Adds a quad whose corners are given in order around its edge. It is
   * lit as a surface with this `normal`, and is seen from the side that
   * `toward` points to: the same way, unless given.
   */
  quad(
    corners: Corners,
    normal: Vec3,
    attributes: Readonly<Record<string, CornerValues>> = {},
    toward: Vec3 = normal,
  ): void {
    const base = this.positions.length / 3;
    for (const corner of corners) {
      this.positions.push(...corner);
      this.normals.push(...normal);
    }
    for (const [name, values] of Object.entries(attributes)) {
      let target = this.extras.get(name);
      if (target === undefined) {
        target = [];
        this.extras.set(name, target);
        this.sizes.set(name, values[0].length);
      }
      for (const value of values) {
        target.push(...value);
      }
    }
    const facing = cross(
      sub(corners[1], corners[0]),
      sub(corners[2], corners[0]),
    );
    if (dot(facing, toward) >= 0) {
      this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      this.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }

  /** Adds a triangle that faces the way `normal` points. */
  triangle(
    corners: readonly [Vec3, Vec3, Vec3],
    normal: Vec3,
    attributes: Readonly<Record<string, readonly (readonly number[])[]>> = {},
  ): void {
    const base = this.positions.length / 3;
    for (const corner of corners) {
      this.positions.push(...corner);
      this.normals.push(...normal);
    }
    for (const [name, values] of Object.entries(attributes)) {
      let target = this.extras.get(name);
      if (target === undefined) {
        target = [];
        this.extras.set(name, target);
        this.sizes.set(name, values[0].length);
      }
      for (const value of values) {
        target.push(...value);
      }
    }
    const facing = cross(
      sub(corners[1], corners[0]),
      sub(corners[2], corners[0]),
    );
    if (dot(facing, normal) >= 0) {
      this.indices.push(base, base + 1, base + 2);
    } else {
      this.indices.push(base, base + 2, base + 1);
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    const set = (name: string, values: number[], size: number): void => {
      geometry.setAttribute(
        name,
        new BufferAttribute(new Float32Array(values), size),
      );
    };
    set('position', this.positions, 3);
    set('normal', this.normals, 3);
    for (const [name, values] of this.extras) {
      set(name, values, this.sizes.get(name) ?? 1);
    }
    geometry.setIndex(this.indices);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function same(value: readonly number[]): CornerValues {
  return [value, value, value, value];
}

function unit(color: Rgb, shade = 1): number[] {
  return color.map((channel) => (channel / CHANNEL_MAX) * shade);
}

/** Brightness of the mortar, as a share of the wall's color. */
export const MORTAR_BRIGHTNESS = 0.4;

/**
 * The mortar the bricks are set in: the faces of every wall tile that
 * border open floor, set back behind the faces of the bricks. Attributes:
 * `uv`, the place in the crack images (along the wall in world units, and
 * down from the top); `decalUv` across the face of the cell's wall; and
 * `decal`, the decal kind on the face (0 for none).
 */
export function buildWallGeometry(
  maze: Maze,
  map: TileMap,
  decor: Decor,
  work: BrickWork,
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
  for (let tileY = 0; tileY < map.height; tileY++) {
    for (let tileX = 0; tileX < map.width; tileX++) {
      if (!isWall(tileX, tileY)) {
        continue;
      }
      const phase = work.phases[tileY * map.width + tileX];
      for (const facing of [North, East, South, West] as const) {
        if (!isOpen(tileX + DX[facing], tileY + DY[facing])) {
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
          if (doorwayStyle(maze, map, decor, sideX, sideY) !== 0) {
            // The mortar carries straight on behind a doorway's frame.
            return edge;
          }
          if (!isWall(sideX, sideY)) {
            return edge - sign * CORE_INSET;
          }
          return isWall(sideX + DX[facing], sideY + DY[facing])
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
        builder.quad(
          [
            at(start, 0),
            at(stop, 0),
            at(stop, WALL_HEIGHT),
            at(start, WALL_HEIGHT),
          ],
          [DX[facing], 0, DY[facing]],
          {
            // Rows of the crack images run down from the top of the wall.
            uv: [
              [start - origin, 1],
              [stop - origin, 1],
              [stop - origin, 0],
              [start - origin, 0],
            ],
            decalUv: [
              [across(start), 1],
              [across(stop), 1],
              [across(stop), 0],
              [across(start), 0],
            ],
            decal: same([value & DECAL_KIND_MASK]),
          },
        );
      }
    }
  }
  return builder.build();
}

/**
 * One brick of unit size, for drawing every brick as a copy of it: its
 * four upright faces, each with a slanted edge all around, and the small
 * corners between those edges. `corner` is the
 * corner of the brick a point belongs to (each part -1 or 1) and `bevel`
 * says along which axes it is drawn in from that corner by the width of
 * the slanted edge. `normal` is that of the surface. A `plain` one has
 * only the four faces, square to their edges, for bricks seen from afar.
 */
function brickTemplate(plain: boolean): {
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
    const base = corner.length / 3;
    const unit = normalize(facing);
    for (const [at, drawnIn] of points) {
      corner.push(...at);
      bevel.push(...drawnIn);
      normal.push(...unit);
    }
    const a = points[0][0].map((v, i) => v * (1 - 0.1 * points[0][1][i]));
    const b = points[1][0].map((v, i) => v * (1 - 0.1 * points[1][1][i]));
    const c = points[2][0].map((v, i) => v * (1 - 0.1 * points[2][1][i]));
    const wound = cross(
      sub(b as unknown as Vec3, a as unknown as Vec3),
      sub(c as unknown as Vec3, a as unknown as Vec3),
    );
    if (dot(wound, facing) >= 0) {
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      index.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  };
  for (const sign of [-1, 1]) {
    // A face across x and one across z: the same shape, axes swapped.
    for (const swap of [false, true]) {
      const point = (out: number, y: number, side: number): Vec3 =>
        swap ? [side, y, out] : [out, y, side];
      const main = point(sign, 0, 0);
      // The face itself, drawn in from all four of its edges.
      const drawnIn = plain ? point(0, 0, 0) : point(0, 1, 1);
      quad(
        [
          [point(sign, -1, -1), drawnIn],
          [point(sign, -1, 1), drawnIn],
          [point(sign, 1, 1), drawnIn],
          [point(sign, 1, -1), drawnIn],
        ],
        main,
      );
      if (plain) {
        continue;
      }
      // Its slanted top and bottom edges.
      for (const y of [-1, 1]) {
        quad(
          [
            [point(sign, y, -1), point(0, 1, 1)],
            [point(sign, y, 1), point(0, 1, 1)],
            [point(sign, y, 1), point(1, 0, 1)],
            [point(sign, y, -1), point(1, 0, 1)],
          ],
          point(sign, y, 0),
        );
      }
      // The slanted upright edge it shares with the next face around.
      const side = swap ? -sign : sign;
      quad(
        [
          [point(sign, -1, side), point(0, 1, 1)],
          [point(sign, 1, side), point(0, 1, 1)],
          [point(sign, 1, side), point(1, 1, 0)],
          [point(sign, -1, side), point(1, 1, 0)],
        ],
        point(sign, 0, side),
      );
      // The small corners where that edge meets the top and the bottom.
      for (const y of [-1, 1]) {
        quad(
          [
            [point(sign, y, side), point(0, 1, 1)],
            [point(sign, y, side), point(1, 0, 1)],
            [point(sign, y, side), point(1, 1, 0)],
            [point(sign, y, side), point(1, 1, 0)],
          ],
          point(sign, y, side),
        );
      }
    }
  }
  return { corner, bevel, normal, index };
}

/** Cells along each side of the blocks the bricks are drawn in. */
const BRICK_BLOCK = 4;

/** One block of bricks, in full and as plain boxes to draw from afar. */
export interface BrickBlock {
  readonly detailed: InstancedBufferGeometry;
  readonly plain: InstancedBufferGeometry;
}

/**
 * The bricks, in blocks of the maze so that those out of view need not be
 * drawn. Each block draws one unit brick many times over; for each brick
 * it holds `box` (its middle) and `size` (half its size along each axis),
 * `wall` (which way its wall runs, where the cell beside it starts, and
 * the decal values of the wall's two faces) and `tone` (its brightness,
 * how well moss takes to it, and where the crack images start).
 */
export function buildBrickGeometries(
  map: TileMap,
  work: BrickWork,
): BrickBlock[] {
  const templates = [false, true].map((plain) => {
    const template = brickTemplate(plain);
    return {
      corner: new BufferAttribute(new Float32Array(template.corner), 3),
      bevel: new BufferAttribute(new Float32Array(template.bevel), 3),
      normal: new BufferAttribute(new Float32Array(template.normal), 3),
      index: template.index,
    };
  });
  const blockSize = BRICK_BLOCK * PERIOD;
  const blocks = new Map<number, Brick[]>();
  const columns = Math.ceil(tileStart(map.width) / blockSize) + 1;
  for (const brick of work.bricks) {
    const blockX = Math.floor((brick.min[0] + brick.max[0]) / 2 / blockSize);
    const blockZ = Math.floor((brick.min[2] + brick.max[2]) / 2 / blockSize);
    const key = blockZ * columns + blockX;
    const list = blocks.get(key);
    if (list) {
      list.push(brick);
    } else {
      blocks.set(key, [brick]);
    }
  }
  const geometries: BrickBlock[] = [];
  for (const bricks of blocks.values()) {
    const box = new Float32Array(bricks.length * 3);
    const size = new Float32Array(bricks.length * 3);
    const wall = new Float32Array(bricks.length * 4);
    const tone = new Float32Array(bricks.length * 3);
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    bricks.forEach((brick, i) => {
      for (let axis = 0; axis < 3; axis++) {
        box[i * 3 + axis] = (brick.min[axis] + brick.max[axis]) / 2;
        size[i * 3 + axis] = (brick.max[axis] - brick.min[axis]) / 2;
        low[axis] = Math.min(low[axis], brick.min[axis]);
        high[axis] = Math.max(high[axis], brick.max[axis]);
      }
      wall.set(
        [brick.axis, brick.spanStart, brick.decalPlus, brick.decalMinus],
        i * 4,
      );
      tone.set([brick.shade, brick.moss, brick.pattern], i * 3);
    });
    const center = new Vector3(
      (low[0] + high[0]) / 2,
      (low[1] + high[1]) / 2,
      (low[2] + high[2]) / 2,
    );
    const radius =
      Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2;
    const own = {
      box: new InstancedBufferAttribute(box, 3),
      size: new InstancedBufferAttribute(size, 3),
      wall: new InstancedBufferAttribute(wall, 4),
      tone: new InstancedBufferAttribute(tone, 3),
    };
    const [detailed, plain] = templates.map((template) => {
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
    geometries.push({ detailed, plain });
  }
  return geometries;
}

/** A horizontal sheet over the whole maze: the floor or the ceiling. */
export function buildSlabGeometry(
  map: TileMap,
  height: number,
  facingUp: boolean,
): BufferGeometry {
  const builder = new MeshBuilder();
  const width = tileStart(map.width);
  const depth = tileStart(map.height);
  builder.quad(
    [
      [0, height, 0],
      [width, height, 0],
      [width, height, depth],
      [0, height, depth],
    ],
    [0, facingUp ? 1 : -1, 0],
  );
  return builder.build();
}

/** How far the exit portal is set back into its door frame. */
export const PORTAL_RECESS = 0.09;
/**
 * Share of the portal's light that reaches the outer edge of the inside of
 * its door frame; at the portal itself it is 1.
 */
export const PORTAL_GLOW_NEAR = 0.45;
/** Height of the portal: just above the top of the opening of its frame. */
const PORTAL_HEIGHT = 0.9;

/**
 * The face of the exit portal, set back inside its door frame, with `uv`
 * running from its top left.
 */
export function buildPortalGeometry(maze: Maze): BufferGeometry {
  const builder = new MeshBuilder();
  const left = tileStart(maze.exit.x * 2 + 1);
  const x0 = left + DOOR_JAMB * CELL_SIZE;
  const x1 = left + (1 - DOOR_JAMB) * CELL_SIZE;
  const z = WALL_THICKNESS - PORTAL_RECESS;
  builder.quad(
    [
      [x0, 0, z],
      [x1, 0, z],
      [x1, PORTAL_HEIGHT, z],
      [x0, PORTAL_HEIGHT, z],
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

/** A point of a doorway: `across` the opening, `along` the passage. */
type DoorPoint = (across: number, height: number, along: number) => Vec3;

/** Attributes of a surface that is one flat color. */
function plain(color: Rgb, shade: number): Record<string, CornerValues> {
  return {
    color: same(unit(color, shade)),
    uv: same([0, 0]),
    frameUv: same([0, 0]),
    frame: same([0]),
    frameDepth: same([-1]),
    glow: same([0]),
  };
}

function addDoorFrame(
  builder: MeshBuilder,
  style: number,
  point: DoorPoint,
  passage: Vec3,
  wall: Rgb,
  length: number,
  glowing = false,
): void {
  const timber = style === DOOR_TIMBER;
  const base: Rgb = timber
    ? FRAME_TIMBER
    : [
        wall[0] + (FRAME_STONE[0] - wall[0]) * FRAME_STONE_MIX,
        wall[1] + (FRAME_STONE[1] - wall[1]) * FRAME_STONE_MIX,
        wall[2] + (FRAME_STONE[2] - wall[2]) * FRAME_STONE_MIX,
      ];
  const color = same(unit(base));
  const frame = same([style]);
  // Behind the frame, and around it where no brick fits, is mortar.
  const mortar = same(unit(wall, MORTAR_BRIGHTNESS));
  const setBack = CORE_INSET / length;
  // The wall above and beside the opening, on both ends of the passage.
  const face = (u0: number, u1: number, low0: number, low1: number): void => {
    for (const along of [0, 1]) {
      const normal: Vec3 =
        along === 0 ? [-passage[0], 0, -passage[2]] : passage;
      // The frame, on the face of the wall, and the mortar behind it.
      for (const framed of [true, false]) {
        const depth = framed ? along : along === 0 ? setBack : 1 - setBack;
        builder.quad(
          [
            point(u0, low0, depth),
            point(u1, low1, depth),
            point(u1, WALL_HEIGHT, depth),
            point(u0, WALL_HEIGHT, depth),
          ],
          normal,
          {
            color: framed ? color : mortar,
            uv: same([0, 0]),
            frameUv: [
              [u0, low0],
              [u1, low1],
              [u1, WALL_HEIGHT],
              [u0, WALL_HEIGHT],
            ],
            frame: framed ? frame : same([0]),
            frameDepth: same([-1]),
            glow: same([0]),
          },
        );
      }
    }
  };
  // A surface inside the passage, running from one end of it to the other.
  const lining = (
    u0: number,
    low0: number,
    u1: number,
    low1: number,
    shade: number,
  ): void => {
    const corners: Corners = [
      point(u0, low0, 0),
      point(u1, low1, 0),
      point(u1, low1, 1),
      point(u0, low0, 1),
    ];
    // It faces into the opening: away from the middle of the wall above.
    const across = sub(point(1, 0, 0), point(0, 0, 0));
    const tilt = normalize(
      cross(sub(corners[1], corners[0]), sub(corners[3], corners[0])),
    );
    const outward: Vec3 = [
      across[0] * (0.5 - (u0 + u1) / 2),
      -1,
      across[2] * (0.5 - (u0 + u1) / 2),
    ];
    const normal: Vec3 =
      dot(tilt, outward) < 0 ? [-tilt[0], -tilt[1], -tilt[2]] : tilt;
    // The frame's material carries on around the edge of the opening:
    // each end of the surface is a point on the outline of the opening,
    // and `frameDepth` runs through the wall.
    builder.quad(corners, normal, {
      color: same(unit(base, shade)),
      uv: same([0, 0]),
      frameUv: [
        [u0, low0],
        [u1, low1],
        [u1, low1],
        [u0, low0],
      ],
      frame,
      frameDepth: [[0], [0], [1], [1]],
      // The portal stands at the far end and lights the surface from there.
      glow: glowing
        ? [[PORTAL_GLOW_NEAR], [PORTAL_GLOW_NEAR], [1], [1]]
        : same([0]),
    });
  };

  // The posts: solid from the floor to the ceiling.
  face(0, DOOR_JAMB, 0, 0);
  face(1 - DOOR_JAMB, 1, 0, 0);
  const { points } = doorOutline(style);
  const last = points.length - 1;
  lining(...points[0], ...points[1], FRAME_JAMB_SHADE);
  lining(...points[last - 1], ...points[last], FRAME_JAMB_SHADE);
  for (let i = 1; i + 2 <= last; i++) {
    const [u0, clear0] = points[i];
    const [u1, clear1] = points[i + 1];
    face(u0, u1, clear0, clear1);
    lining(u0, clear0, u1, clear1, FRAME_SOFFIT_SHADE);
  }
}

/**
 * The doorways, and the frame around the exit portal: the wall around the
 * open part of each one, as thick as the wall, with a post down each side
 * to the floor. Attributes: `uv` for the brick texture; `frame`, the
 * doorway style, and `frameUv`, the position on the wall face, which
 * together tell the shader where the frame is and where plain wall shows;
 * `color` of the frame; and `frameDepth`, which is -1 on the faces of the
 * wall and runs from 0 to 1 through the wall on the surfaces inside the
 * opening; and `glow`, how much of the exit portal's light falls on the
 * inside of its own frame (0 everywhere else).
 */
export function buildDoorGeometry(
  maze: Maze,
  decor: Decor,
  wall: Rgb,
): BufferGeometry {
  const builder = new MeshBuilder();
  // The exit: only the side facing the maze is ever seen, and the portal
  // stands a little way inside it.
  const exitX = tileStart(maze.exit.x * 2 + 1);
  addDoorFrame(
    builder,
    EXIT_DOOR_STYLE,
    (across, height, along) => [
      exitX + across * CELL_SIZE,
      height,
      WALL_THICKNESS - along * PORTAL_RECESS,
    ],
    [0, 0, -1],
    wall,
    PORTAL_RECESS,
    true,
  );
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      for (const dir of [East, South] as const) {
        const style = decor.doors[decorIndex(maze, x, y, dir)];
        if (style === 0 || hasWall(maze, x, y, dir)) {
          continue;
        }
        if (dir === East) {
          const x0 = tileStart(x * 2 + 2);
          const z0 = tileStart(y * 2 + 1);
          addDoorFrame(
            builder,
            style,
            (across, height, along) => [
              x0 + along * WALL_THICKNESS,
              height,
              z0 + across * CELL_SIZE,
            ],
            [1, 0, 0],
            wall,
            WALL_THICKNESS,
          );
        } else {
          const x0 = tileStart(x * 2 + 1);
          const z0 = tileStart(y * 2 + 2);
          addDoorFrame(
            builder,
            style,
            (across, height, along) => [
              x0 + across * CELL_SIZE,
              height,
              z0 + along * WALL_THICKNESS,
            ],
            [0, 0, 1],
            wall,
            WALL_THICKNESS,
          );
        }
      }
    }
  }
  return builder.build();
}

/** Adds a bar of square section between two points. */
function addBar(
  builder: MeshBuilder,
  from: Vec3,
  to: Vec3,
  halfWidth: number,
  color: Rgb,
  pivot: Vec3,
): void {
  const axis = normalize(sub(to, from));
  const helper: Vec3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const side = normalize(cross(axis, helper));
  const other = cross(axis, side);
  const corner = (end: Vec3, a: number, b: number): Vec3 => [
    end[0] + (side[0] * a + other[0] * b) * halfWidth,
    end[1] + (side[1] * a + other[1] * b) * halfWidth,
    end[2] + (side[2] * a + other[2] * b) * halfWidth,
  ];
  const attributes = { ...plain(color, 1), pivot: same([...pivot]) };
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
 * The fixed part of every wall torch: a stem out of the wall holding an
 * upright handle. Same attributes as the doorways, plus `pivot`, the top of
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

/**
 * One camera-facing quad per wall torch for its flame. Every corner sits at
 * the top of the handle; `corner` says which corner of the quad it is
 * (x -1..1, y 0..1) and `phase` gives each flame its own rhythm.
 */
export function buildFlameGeometry(
  torches: readonly WallTorch[],
): BufferGeometry {
  const builder = new MeshBuilder();
  torches.forEach((torch, index) => {
    const body = wallTorchPosition(torch);
    const base: Vec3 = [body.x, HANDLE_TOP, body.y];
    builder.quad([base, base, base, base], [0, 1, 0], {
      corner: [
        [-1, 0],
        [1, 0],
        [1, 1],
        [-1, 1],
      ],
      phase: same([index * 1.7]),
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
 * the cell, and `plane` is where the wall is along that normal.
 */
export function buildCobwebGeometry(maze: Maze, decor: Decor): BufferGeometry {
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
