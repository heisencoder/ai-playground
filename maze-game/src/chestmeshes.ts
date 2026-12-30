import type { BufferGeometry } from 'three';
import {
  Craft,
  CRAFT_BRASS,
  CRAFT_ENAMEL,
  CRAFT_IRON,
  CRAFT_TIMBER,
  facing,
  movedTo,
  type Corner,
} from './craft';
import { HALF_TURN } from './math';
import { normalize, type Vec3 } from './meshbuilder';

/**
 * Meshes for the treasure chests: planks of the same timber as the wooden
 * doorways, held by forged iron, with a brass lock. A chest stands with the
 * middle of its floor at the origin and its front toward +z; its lid has its
 * hinge at the origin and reaches from there toward +z.
 */

/** Size of a chest without its lid, in world units. */
export const CHEST_WIDTH = 0.42;
export const CHEST_DEPTH = 0.27;
export const CHEST_HEIGHT = 0.17;
/** How high the lid is in the middle. */
const LID_HEIGHT = 0.095;
const PLANK = 0.018;
const LINING = 0.001;
/** Planks one above the other in each side, and slats across the lid. */
const PLANKS = 3;
const SLATS = 7;
/** Width of the slanted edges of the planks and of the iron. */
const PLANK_BEVEL = 0.0035;
const IRON_BEVEL = 0.0018;
/** The board around the foot: how high, and how far it stands out. */
const FOOT_HEIGHT = 0.024;
const FOOT_PROUD = 0.009;
/** Iron straps around it: how wide, and how far they stand out. */
const STRAP_WIDTH = 0.034;
const STRAP_PROUD = 0.0055;
/** Where the straps are, from the middle, as a share of half the width. */
const STRAP_AT = 0.56;
const RIVET = 0.0062;
/** The iron at each corner reaches this far along both sides. */
const CORNER_REACH = 0.034;
const LOCK_WIDTH = 0.066;
const LOCK_HEIGHT = 0.074;
const LOCK_PROUD = 0.009;
/** How dark the inside is, at the rim and at the bottom. */
const SHADE_TOP = 0.62;
const SHADE_BOTTOM = 0.22;

/** The insides of a chest, dark toward the bottom. */
function addInside(craft: Craft): void {
  // Just in front of the backs of the planks, which it hides.
  const x = CHEST_WIDTH / 2 - PLANK - LINING;
  const z = CHEST_DEPTH / 2 - PLANK - LINING;
  const wall = (from: Vec3, to: Vec3, normal: Vec3): void => {
    const corner = ([ax, , az]: Vec3, y: number, shade: number): Corner => ({
      at: [ax, y, az],
      normal,
      grain: [ax + az, y],
      shade,
    });
    craft.polygon(
      [
        corner(from, PLANK, SHADE_BOTTOM),
        corner(to, PLANK, SHADE_BOTTOM),
        corner(to, CHEST_HEIGHT, SHADE_TOP),
        corner(from, CHEST_HEIGHT, SHADE_TOP),
      ],
      normal,
    );
  };
  craft.use(CRAFT_TIMBER);
  wall([-x, 0, -z], [x, 0, -z], [0, 0, 1]);
  wall([-x, 0, z], [x, 0, z], [0, 0, -1]);
  wall([-x, 0, -z], [-x, 0, z], [1, 0, 0]);
  wall([x, 0, -z], [x, 0, z], [-1, 0, 0]);
  craft.polygon(
    (
      [
        [-x, -z],
        [x, -z],
        [x, z],
        [-x, z],
      ] as const
    ).map(([ax, az]) => ({
      at: [ax, PLANK, az],
      normal: [0, 1, 0],
      grain: [ax, az],
      shade: SHADE_BOTTOM,
    })),
    [0, 1, 0],
  );
}

/** The chest without its lid. */
export function buildChestBody(): BufferGeometry {
  const craft = new Craft();
  const x = CHEST_WIDTH / 2;
  const z = CHEST_DEPTH / 2;
  const top = CHEST_HEIGHT;
  addInside(craft);
  const height = top / PLANKS;
  for (let plank = 0; plank < PLANKS; plank++) {
    const low = plank * height;
    const high = low + height;
    for (const side of [-1, 1]) {
      const [z0, z1] = side < 0 ? [-z, PLANK - z] : [z - PLANK, z];
      craft.block([-x, low, z0], [x, high, z1], PLANK_BEVEL, 0);
      const [x0, x1] = side < 0 ? [-x, PLANK - x] : [x - PLANK, x];
      craft.block([x0, low, PLANK - z], [x1, high, z - PLANK], PLANK_BEVEL, 2);
    }
  }
  const footX = x + FOOT_PROUD;
  const footZ = z + FOOT_PROUD;
  for (const side of [-1, 1]) {
    const [z0, z1] = side < 0 ? [-footZ, -z] : [z, footZ];
    craft.block([-footX, 0, z0], [footX, FOOT_HEIGHT, z1], PLANK_BEVEL, 0);
    const [x0, x1] = side < 0 ? [-footX, -x] : [x, footX];
    craft.block([x0, 0, -z], [x1, FOOT_HEIGHT, z], PLANK_BEVEL, 2);
  }

  craft.use(CRAFT_IRON);
  for (const side of [-1, 1]) {
    const strap = side * x * STRAP_AT;
    for (const face of [-1, 1]) {
      const [z0, z1] = face < 0 ? [-z - STRAP_PROUD, -z] : [z, z + STRAP_PROUD];
      craft.block(
        [strap - STRAP_WIDTH / 2, FOOT_HEIGHT, z0],
        [strap + STRAP_WIDTH / 2, top, z1],
        IRON_BEVEL,
        1,
      );
      for (const y of [height, 2 * height]) {
        craft.rivet(
          [strap, y + height / 4, face * (z + STRAP_PROUD)],
          [0, 0, face],
          RIVET,
        );
      }
      // An angle of iron at each upright edge, front and side.
      const [x0, x1] =
        side < 0 ? [-x, CORNER_REACH - x] : [x - CORNER_REACH, x];
      craft.block(
        [x0 - (side < 0 ? STRAP_PROUD : 0), FOOT_HEIGHT, z0],
        [x1 + (side > 0 ? STRAP_PROUD : 0), top, z1],
        IRON_BEVEL,
        1,
      );
      const [sideX0, sideX1] =
        side < 0 ? [-x - STRAP_PROUD, -x] : [x, x + STRAP_PROUD];
      const [c0, c1] =
        face < 0 ? [-z, CORNER_REACH - z] : [z - CORNER_REACH, z];
      craft.block([sideX0, FOOT_HEIGHT, c0], [sideX1, top, c1], IRON_BEVEL, 1);
      for (const y of [height * 0.75, top - height * 0.3]) {
        craft.rivet(
          [side * (x - CORNER_REACH / 2), y, face * (z + STRAP_PROUD)],
          [0, 0, face],
          RIVET * 0.8,
        );
        craft.rivet(
          [side * (x + STRAP_PROUD), y, face * (z - CORNER_REACH / 2)],
          [side, 0, 0],
          RIVET * 0.8,
        );
      }
    }
    // A ring to lift it by, hanging from a plate.
    const plate = side * x;
    craft.block(
      [Math.min(plate, plate + side * 0.006), top * 0.6, -0.028],
      [Math.max(plate, plate + side * 0.006), top * 0.76, 0.028],
      IRON_BEVEL,
      2,
    );
    craft.ring(
      0.024,
      0.0042,
      facing([plate + side * 0.012, top * 0.56, 0], [side, 0, 0]),
    );
  }

  addLock(craft, z);
  return craft.build();
}

/** The brass plate of the lock, with a keyhole. */
function addLock(craft: Craft, z: number): void {
  const top = CHEST_HEIGHT;
  const face = z + LOCK_PROUD;
  craft.use(CRAFT_BRASS);
  craft.block(
    [-LOCK_WIDTH / 2, top - LOCK_HEIGHT, z],
    [LOCK_WIDTH / 2, top, face],
    0.0045,
    1,
  );
  const holeY = top - LOCK_HEIGHT * 0.6;
  craft.ring(0.0115, 0.0024, facing([0, holeY, face], [0, 0, 1]));
  for (const side of [-1, 1]) {
    for (const y of [top - LOCK_HEIGHT * 0.87, top - LOCK_HEIGHT * 0.2]) {
      craft.rivet([side * LOCK_WIDTH * 0.36, y, face], [0, 0, 1], 0.0042);
    }
  }
  // The keyhole: a round hole with a slot under it.
  craft.use(CRAFT_ENAMEL, [14, 10, 8]);
  const front = face + 0.0008;
  craft.lathe(
    [
      [0.0052, 0],
      [0, 0],
    ],
    14,
    movedTo(0, holeY, front),
  );
  const hole = (x: number, y: number): Corner => ({
    at: [x, y, front],
    normal: [0, 0, 1],
    grain: [x, y],
  });
  craft.polygon(
    [
      hole(-0.0022, holeY),
      hole(0.0022, holeY),
      hole(0.0034, holeY - 0.0095),
      hole(-0.0034, holeY - 0.0095),
    ],
    [0, 0, 1],
  );
}

/** A point on the curve of the lid from the back (0) to the front (1). */
function onLid(share: number, out: number): { y: number; z: number } {
  const angle = HALF_TURN * (1 - share);
  return {
    y: Math.sin(angle) * (LID_HEIGHT + out),
    z: CHEST_DEPTH / 2 + Math.cos(angle) * (CHEST_DEPTH / 2 + out),
  };
}

/** Which way the curve of the lid faces there. */
function lidNormal(share: number): Vec3 {
  const angle = HALF_TURN * (1 - share);
  return normalize([
    0,
    Math.sin(angle) / LID_HEIGHT,
    Math.cos(angle) / (CHEST_DEPTH / 2),
  ]);
}

function reversed([x, y, z]: Vec3): Vec3 {
  return [-x, -y, -z];
}

/**
 * Adds a strip along the curve of the lid from `x0` to `x1`, between two
 * distances out from it.
 */
function addStrip(
  craft: Craft,
  [x0, out0]: readonly [number, number],
  [x1, out1]: readonly [number, number],
  shares: readonly number[],
  normalOf: (share: number) => Vec3,
  shade = 1,
): void {
  for (let i = 1; i < shares.length; i++) {
    const corner = (x: number, out: number, share: number): Corner => {
      const { y, z } = onLid(share, out);
      return {
        at: [x, y, z],
        normal: normalOf(share),
        grain: [x + out, share * CHEST_DEPTH * 1.4],
        shade,
      };
    };
    craft.polygon(
      [
        corner(x0, out0, shares[i - 1]),
        corner(x1, out1, shares[i - 1]),
        corner(x1, out1, shares[i]),
        corner(x0, out0, shares[i]),
      ],
      normalOf((shares[i - 1] + shares[i]) / 2),
    );
  }
}

/**
 * Adds a slat across the lid: its face and slanted edges, through points of
 * the curve from the back to the front.
 */
function addSlat(
  craft: Craft,
  points: readonly { readonly y: number; readonly z: number }[],
  half: number,
): void {
  craft.next();
  let across = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const normal = normalize([0, b.z - a.z, a.y - b.y]);
    const width = Math.hypot(b.y - a.y, b.z - a.z);
    const corner = (
      x: number,
      { y, z }: { readonly y: number; readonly z: number },
      along: number,
    ): Corner => ({ at: [x, y, z], normal, grain: [x, along] });
    craft.polygon(
      [
        corner(-half, a, across),
        corner(half, a, across),
        corner(half, b, across + width),
        corner(-half, b, across + width),
      ],
      normal,
    );
    across += width;
  }
}

/** The curved lid, closed: its hinge is along the x axis. */
export function buildChestLid(): BufferGeometry {
  const craft = new Craft();
  const half = CHEST_WIDTH / 2;
  craft.use(CRAFT_TIMBER);
  // Slats over the curve, each flat, with a groove between them.
  const groove = 0.012;
  for (let slat = 0; slat < SLATS; slat++) {
    const from = slat / SLATS;
    const to = (slat + 1) / SLATS;
    const points = [
      onLid(from, -PLANK_BEVEL * 1.6),
      onLid(from + groove, 0),
      onLid(to - groove, 0),
      onLid(to, -PLANK_BEVEL * 1.6),
    ];
    addSlat(craft, points, half);
  }
  // The ends: boards cut to the curve, and what shows of them inside.
  const ARC = 14;
  const shares = Array.from({ length: ARC + 1 }, (_, i) => i / ARC);
  const middle = CHEST_DEPTH / 2;
  for (const side of [-1, 1]) {
    for (const [x, out, way, shade] of [
      [side * half, -PLANK_BEVEL * 1.6, side, 1],
      [side * (half - PLANK), -PLANK, -side, SHADE_TOP],
    ] as const) {
      const normal: Vec3 = [way, 0, 0];
      const corner = (y: number, z: number): Corner => ({
        at: [x, y, z],
        normal,
        grain: [z, y],
        shade,
      });
      for (let i = 1; i <= ARC; i++) {
        const a = onLid(shares[i - 1], out);
        const b = onLid(shares[i], out);
        craft.polygon(
          [corner(0, middle), corner(a.y, a.z), corner(b.y, b.z)],
          normal,
        );
      }
    }
  }
  addStrip(
    craft,
    [PLANK - half, -PLANK],
    [half - PLANK, -PLANK],
    shares,
    (share) => reversed(lidNormal(share)),
    SHADE_TOP,
  );
  // The frame that the lid rests on.
  const RIM = 0.017;
  craft.block([-half, 0, 0], [half, RIM, PLANK], PLANK_BEVEL / 2, 0);
  craft.block(
    [-half, 0, CHEST_DEPTH - PLANK],
    [half, RIM, CHEST_DEPTH + 0.004],
    PLANK_BEVEL,
    0,
  );
  for (const side of [-1, 1]) {
    const [x0, x1] =
      side < 0 ? [-half - 0.002, PLANK - half] : [half - PLANK, half + 0.002];
    craft.block(
      [x0, 0, PLANK],
      [x1, RIM, CHEST_DEPTH - PLANK],
      PLANK_BEVEL / 2,
      2,
    );
  }

  craft.use(CRAFT_IRON);
  const bent = Array.from({ length: 25 }, (_, i) => i / 24);
  for (const at of [-STRAP_AT, STRAP_AT, -0.965, 0.965]) {
    const isEdge = Math.abs(at) > STRAP_AT;
    const width = isEdge ? STRAP_WIDTH * 0.55 : STRAP_WIDTH;
    const strap = at * half;
    const x0 = strap - width / 2;
    const x1 = strap + width / 2;
    const inner = IRON_BEVEL;
    const lip = STRAP_PROUD - IRON_BEVEL;
    addStrip(
      craft,
      [x0 + inner, STRAP_PROUD],
      [x1 - inner, STRAP_PROUD],
      bent,
      lidNormal,
    );
    for (const [edge, side] of [
      [x0, -1],
      [x1, 1],
    ] as const) {
      const slant = (share: number): Vec3 => {
        const [, y, z] = lidNormal(share);
        return normalize([side, y, z]);
      };
      addStrip(
        craft,
        [edge, lip],
        [edge - side * inner, STRAP_PROUD],
        bent,
        slant,
      );
      addStrip(craft, [edge, -PLANK_BEVEL * 2], [edge, lip], bent, () => [
        side,
        0,
        0,
      ]);
    }
    if (!isEdge) {
      for (const share of [0.1, 0.28, 0.5, 0.72, 0.9]) {
        const { y, z } = onLid(share, STRAP_PROUD);
        craft.rivet([strap, y, z], lidNormal(share), RIVET);
      }
    }
  }

  // The hasp, which reaches down over the lock when the lid is closed.
  craft.use(CRAFT_BRASS);
  const front = CHEST_DEPTH + LOCK_PROUD;
  craft.block([-0.017, -0.02, front], [0.017, 0.03, front + 0.006], 0.0022, 1);
  craft.rivet([0, 0.017, front + 0.006], [0, 0, 1], 0.0052);
  craft.block(
    [-0.017, 0.012, CHEST_DEPTH - 0.004],
    [0.017, 0.03, front],
    0.001,
  );
  return craft.build();
}
