import type { BufferGeometry } from 'three';
import type { Item } from './chests';
import { FULL_TURN, HALF_TURN, QUARTER_TURN } from './math';
import { addBar } from './mazegeometry';
import { MeshBuilder, same, type Vec3 } from './meshbuilder';
import { unitColor, type Rgb } from './palette';

/**
 * Meshes for the treasure chests and what comes out of them. Each has an
 * attribute `color`. A chest stands with the middle of its floor at the
 * origin and its front toward +z; its lid has its hinge at the origin and
 * reaches from there toward +z. An item has its middle at the origin and
 * its face toward +z.
 */

/** Size of a chest without its lid, in world units. */
export const CHEST_WIDTH = 0.42;
export const CHEST_DEPTH = 0.27;
export const CHEST_HEIGHT = 0.17;
/** How high the lid is in the middle. */
const LID_HEIGHT = 0.09;
const PLANK = 0.018;
/** Iron bands around it: how wide, and how far they stand out. */
const BAND_WIDTH = 0.032;
const BAND_PROUD = 0.006;
/** Where the bands are, from the middle, as a share of half the width. */
const BAND_AT = 0.72;
/** How far what is drawn on a face stands off it. */
const PROUD = 0.002;
/** Half the height of the joint between two planks. */
const GROOVE = 0.002;
const LOCK_WIDTH = 0.055;
const LOCK_HEIGHT = 0.07;
const LOCK_PROUD = 0.014;
/** Flat pieces around the curve of the lid. */
const LID_PIECES = 10;

const WOOD: Rgb = [138, 86, 44];
const WOOD_DARK: Rgb = [92, 56, 30];
const INSIDE: Rgb = [58, 34, 20];
const IRON: Rgb = [84, 80, 88];
const GOLD: Rgb = [236, 184, 72];
const KEYHOLE: Rgb = [30, 22, 16];

/** Adds a box between two corners. */
function addBox(builder: MeshBuilder, low: Vec3, high: Vec3, color: Rgb): void {
  const attributes = { color: same(unitColor(color)) };
  for (const axis of [0, 1, 2] as const) {
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    for (const end of [low, high]) {
      const normal = [0, 0, 0];
      normal[axis] = end === high ? 1 : -1;
      const corner = (first: Vec3, second: Vec3): Vec3 => {
        const at = [0, 0, 0];
        at[axis] = end[axis];
        at[u] = first[u];
        at[v] = second[v];
        return [at[0], at[1], at[2]];
      };
      builder.quad(
        [
          corner(low, low),
          corner(high, low),
          corner(high, high),
          corner(low, high),
        ],
        [normal[0], normal[1], normal[2]],
        attributes,
      );
    }
  }
}

/**
 * Adds a straight line drawn on a surface that faces +z or -z (`facing`), at
 * depth `z`. It is flat: the sides of so thin a bar would be drawn badly.
 */
function addLine(
  builder: MeshBuilder,
  from: readonly [number, number],
  to: readonly [number, number],
  halfWidth: number,
  z: number,
  facing: number,
  color: Rgb,
): void {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  // Along the line and across it, so that lines meet in full corners.
  const alongX = ((to[0] - from[0]) / length) * halfWidth;
  const alongY = ((to[1] - from[1]) / length) * halfWidth;
  builder.quad(
    [
      [from[0] - alongX - alongY, from[1] - alongY + alongX, z],
      [from[0] - alongX + alongY, from[1] - alongY - alongX, z],
      [to[0] + alongX + alongY, to[1] + alongY - alongX, z],
      [to[0] + alongX - alongY, to[1] + alongY + alongX, z],
    ],
    [0, 0, facing],
    { color: same(unitColor(color)) },
  );
}

/** The chest without its lid: hollow, with bands and a lock plate. */
export function buildChestBody(): BufferGeometry {
  const builder = new MeshBuilder();
  const x = CHEST_WIDTH / 2;
  const z = CHEST_DEPTH / 2;
  const top = CHEST_HEIGHT;
  // Four sides and a bottom, dark on the inside.
  addBox(builder, [-x, 0, z - PLANK], [x, top, z], WOOD);
  addBox(builder, [-x, 0, -z], [x, top, PLANK - z], WOOD);
  addBox(builder, [-x, 0, PLANK - z], [PLANK - x, top, z - PLANK], WOOD_DARK);
  addBox(builder, [x - PLANK, 0, PLANK - z], [x, top, z - PLANK], WOOD_DARK);
  const inner = { color: same(unitColor(INSIDE)) };
  const inX = x - PLANK - BAND_PROUD / 2;
  const inZ = z - PLANK - BAND_PROUD / 2;
  builder.quad(
    [
      [-inX, PLANK, -inZ],
      [inX, PLANK, -inZ],
      [inX, PLANK, inZ],
      [-inX, PLANK, inZ],
    ],
    [0, 1, 0],
    inner,
  );
  for (const side of [-1, 1]) {
    builder.quad(
      [
        [-inX, 0, side * inZ],
        [inX, 0, side * inZ],
        [inX, top, side * inZ],
        [-inX, top, side * inZ],
      ],
      [0, 0, -side],
      inner,
    );
    builder.quad(
      [
        [side * inX, 0, -inZ],
        [side * inX, 0, inZ],
        [side * inX, top, inZ],
        [side * inX, top, -inZ],
      ],
      [-side, 0, 0],
      inner,
    );
    const band = side * x * BAND_AT;
    for (const face of [-z, z]) {
      addBox(
        builder,
        [
          band - BAND_WIDTH / 2,
          0,
          Math.min(face, face + Math.sign(face) * BAND_PROUD),
        ],
        [
          band + BAND_WIDTH / 2,
          top,
          Math.max(face, face + Math.sign(face) * BAND_PROUD),
        ],
        IRON,
      );
    }
  }
  // The joint between the two planks of the front.
  addLine(
    builder,
    [-x + GROOVE, top / 2],
    [x - GROOVE, top / 2],
    GROOVE,
    z + PROUD,
    1,
    WOOD_DARK,
  );
  addBox(
    builder,
    [-LOCK_WIDTH / 2, top - LOCK_HEIGHT, z],
    [LOCK_WIDTH / 2, top, z + LOCK_PROUD],
    GOLD,
  );
  addLine(
    builder,
    [0, top - LOCK_HEIGHT * 0.65],
    [0, top - LOCK_HEIGHT * 0.42],
    LOCK_WIDTH / 10,
    z + LOCK_PROUD + PROUD,
    1,
    KEYHOLE,
  );
  return builder.build();
}

/** The curved lid, closed: its hinge is along the x axis. */
export function buildChestLid(): BufferGeometry {
  const builder = new MeshBuilder();
  const half = CHEST_WIDTH / 2;
  /** A point on the curve from the back (0) to the front (1). */
  const around = (share: number, out: number): readonly [number, number] => {
    const angle = HALF_TURN * (1 - share);
    return [
      Math.sin(angle) * (LID_HEIGHT + out),
      CHEST_DEPTH / 2 + Math.cos(angle) * (CHEST_DEPTH / 2 + out),
    ];
  };
  const curve = (from: number, to: number, out: number, color: Rgb): void => {
    const attributes = { color: same(unitColor(color)) };
    for (let piece = 0; piece < LID_PIECES; piece++) {
      const [y0, z0] = around(piece / LID_PIECES, out);
      const [y1, z1] = around((piece + 1) / LID_PIECES, out);
      builder.quad(
        [
          [from, y0, z0],
          [to, y0, z0],
          [to, y1, z1],
          [from, y1, z1],
        ],
        unitNormal(z1 - z0, y0 - y1),
        attributes,
      );
      // The ends of the lid, and of each band.
      const middle = CHEST_DEPTH / 2;
      const value = attributes.color[0];
      for (const [x, facing] of [
        [from, -1],
        [to, 1],
      ]) {
        builder.triangle(
          [
            [x, 0, middle],
            [x, y0, z0],
            [x, y1, z1],
          ],
          [facing, 0, 0],
          { color: [value, value, value] },
        );
      }
    }
  };
  curve(-half, half, 0, WOOD);
  for (const side of [-1, 1]) {
    const band = side * half * BAND_AT;
    curve(band - BAND_WIDTH / 2, band + BAND_WIDTH / 2, BAND_PROUD, IRON);
    // The bands go around the inside as well.
    addBox(
      builder,
      [band - BAND_WIDTH / 2, -BAND_PROUD, 0],
      [band + BAND_WIDTH / 2, BAND_PROUD, CHEST_DEPTH],
      IRON,
    );
  }
  // Its underside, seen when it is open.
  builder.quad(
    [
      [-half, 0, 0],
      [half, 0, 0],
      [half, 0, CHEST_DEPTH],
      [-half, 0, CHEST_DEPTH],
    ],
    [0, -1, 0],
    { color: same(unitColor(INSIDE)) },
  );
  return builder.build();
}

/** The unit vector along (0, y, z). */
function unitNormal(y: number, z: number): Vec3 {
  const length = Math.hypot(y, z);
  return [0, y / length, z / length];
}

const PARCHMENT: Rgb = [232, 208, 154];
const PARCHMENT_ROLL: Rgb = [206, 176, 118];
const INK: Rgb = [92, 60, 36];
const RED: Rgb = [214, 44, 44];
const FACE: Rgb = [244, 240, 226];
const STEEL: Rgb = [70, 74, 92];

/** Half the height of every item, about: they are of one size. */
const ITEM_HALF = 0.085;
const LINE = 0.0035;

/** An open scroll, with paths and a cross drawn on both of its sides. */
function buildMapItem(): BufferGeometry {
  const builder = new MeshBuilder();
  const width = ITEM_HALF * 1.15;
  const height = ITEM_HALF * 0.85;
  addBox(builder, [-width, -height, -PROUD], [width, height, PROUD], PARCHMENT);
  for (const y of [-height, height]) {
    const reach = width * 1.08;
    addBar(builder, [-reach, y, 0], [reach, y, 0], 0.013, PARCHMENT_ROLL);
  }
  const path: readonly (readonly [number, number])[] = [
    [-0.75, -0.5],
    [-0.75, 0.15],
    [-0.3, 0.15],
    [-0.3, -0.35],
    [0.2, -0.35],
    [0.2, 0.45],
    [0.6, 0.45],
  ];
  for (const face of [-1, 1]) {
    const line = (
      from: readonly [number, number],
      to: readonly [number, number],
      color: Rgb,
    ): void => {
      addLine(
        builder,
        [from[0] * width * face, from[1] * height],
        [to[0] * width * face, to[1] * height],
        LINE,
        face * PROUD * 2,
        face,
        color,
      );
    };
    for (let i = 1; i < path.length; i++) {
      line(path[i - 1], path[i], INK);
    }
    line([0.5, 0.3], [0.7, 0.6], RED);
    line([0.5, 0.6], [0.7, 0.3], RED);
  }
  return builder.build();
}

/** Adds a disc with its middle on the z axis, facing both ways. */
function addDisc(
  builder: MeshBuilder,
  radius: number,
  halfThickness: number,
  color: Rgb,
): void {
  const PIECES = 28;
  const value = unitColor(color);
  const at = (piece: number, z: number): Vec3 => {
    const angle = (piece / PIECES) * FULL_TURN;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius, z];
  };
  for (let piece = 0; piece < PIECES; piece++) {
    for (const z of [-halfThickness, halfThickness]) {
      builder.triangle(
        [[0, 0, z], at(piece, z), at(piece + 1, z)],
        [0, 0, Math.sign(z)],
        { color: [value, value, value] },
      );
    }
    const [x, y] = at(piece + 1 / 2, 0);
    builder.quad(
      [
        at(piece, -halfThickness),
        at(piece + 1, -halfThickness),
        at(piece + 1, halfThickness),
        at(piece, halfThickness),
      ],
      [x / radius, y / radius, 0],
      { color: same(value) },
    );
  }
}

/** A brass compass with a needle on both of its sides. */
function buildCompassItem(): BufferGeometry {
  const builder = new MeshBuilder();
  const thickness = 0.012;
  addDisc(builder, ITEM_HALF, thickness, GOLD);
  addDisc(builder, ITEM_HALF * 0.82, thickness + PROUD, FACE);
  // The ring it hangs from.
  addBox(
    builder,
    [-0.012, ITEM_HALF * 0.95, -0.006],
    [0.012, ITEM_HALF * 1.25, 0.006],
    GOLD,
  );
  const value = (color: Rgb): number[][] => {
    const unit = unitColor(color);
    return [unit, unit, unit];
  };
  const LEAN = QUARTER_TURN / 3;
  for (const face of [-1, 1]) {
    const z = face * (thickness + PROUD * 2);
    for (let mark = 0; mark < 4; mark++) {
      const angle = mark * QUARTER_TURN;
      const [x, y] = [Math.cos(angle), Math.sin(angle)];
      addLine(
        builder,
        [x * ITEM_HALF * 0.66, y * ITEM_HALF * 0.66],
        [x * ITEM_HALF * 0.78, y * ITEM_HALF * 0.78],
        LINE / 2,
        z,
        face,
        STEEL,
      );
    }
    for (const [tip, color] of [
      [1, RED],
      [-1, STEEL],
    ] as const) {
      const along = [Math.sin(LEAN) * face, Math.cos(LEAN)];
      const reach = ITEM_HALF * 0.62 * tip;
      const side = ITEM_HALF * 0.14;
      builder.triangle(
        [
          [along[0] * reach, along[1] * reach, z + face * PROUD],
          [along[1] * side, -along[0] * side, z + face * PROUD],
          [-along[1] * side, along[0] * side, z + face * PROUD],
        ],
        [0, 0, face],
        { color: value(color) },
      );
    }
  }
  return builder.build();
}

/** Adds a flat ring around the z axis, `middle` above it. */
function addRing(
  builder: MeshBuilder,
  middle: number,
  inner: number,
  outer: number,
  halfThickness: number,
  color: Rgb,
): void {
  const PIECES = 24;
  const attributes = { color: same(unitColor(color)) };
  const at = (piece: number, radius: number, z: number): Vec3 => {
    const angle = (piece / PIECES) * FULL_TURN;
    return [Math.cos(angle) * radius, middle + Math.sin(angle) * radius, z];
  };
  for (let piece = 0; piece < PIECES; piece++) {
    for (const side of [-1, 1]) {
      const z = side * halfThickness;
      builder.quad(
        [
          at(piece, inner, z),
          at(piece + 1, inner, z),
          at(piece + 1, outer, z),
          at(piece, outer, z),
        ],
        [0, 0, side],
        attributes,
      );
      const radius = side > 0 ? outer : inner;
      const angle = ((piece + 1 / 2) / PIECES) * FULL_TURN;
      builder.quad(
        [
          at(piece, radius, -halfThickness),
          at(piece + 1, radius, -halfThickness),
          at(piece + 1, radius, halfThickness),
          at(piece, radius, halfThickness),
        ],
        [side * Math.cos(angle), side * Math.sin(angle), 0],
        attributes,
      );
    }
  }
}

/** A golden key, upright with its ring at the top. */
function buildKeyItem(): BufferGeometry {
  const builder = new MeshBuilder();
  const half = 0.0095;
  const radius = ITEM_HALF * 0.36;
  const middle = ITEM_HALF - radius + half;
  addRing(builder, middle, radius - half, radius + half, half, GOLD);
  const bottom = -ITEM_HALF * 1.15;
  addBar(builder, [0, middle - radius, 0], [0, bottom, 0], half, GOLD);
  for (const [up, reach] of [
    [0.012, 0.045],
    [0.042, 0.034],
  ]) {
    addBox(
      builder,
      [0, bottom + up - half, -half * 0.8],
      [reach, bottom + up + half, half * 0.8],
      GOLD,
    );
  }
  return builder.build();
}

/** The mesh of each kind of item. */
export function buildItems(): Record<Item, BufferGeometry> {
  return {
    map: buildMapItem(),
    compass: buildCompassItem(),
    key: buildKeyItem(),
  };
}
