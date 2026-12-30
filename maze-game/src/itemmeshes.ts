import type { BufferGeometry } from 'three';
import type { Item } from './chests';
import {
  Craft,
  CRAFT_BRASS,
  CRAFT_ENAMEL,
  CRAFT_IVORY,
  CRAFT_PARCHMENT,
  CRAFT_TIMBER,
  facing,
  movedTo,
  type Corner,
} from './craft';
import { ART_DIAL, ART_MAP } from './itemart';
import { FULL_TURN, HALF_TURN } from './math';
import { cross, normalize, sub, type Vec3 } from './meshbuilder';
import type { Rgb } from './palette';

/**
 * Meshes for what is in the treasure chests: a map, a compass and a key.
 * Each is centered on the origin with its face toward +z.
 */

const GOLD: Rgb = [255, 236, 186];
const RED: Rgb = [186, 30, 26];
const STEEL: Rgb = [92, 112, 140];

/** An old map, held open between two turned rods. */
function buildMap(): BufferGeometry {
  const craft = new Craft();
  const halfWidth = 0.082;
  const halfHeight = 0.066;
  const roll = 0.0115;
  const bulge = 0.012;
  const ACROSS = 10;
  const DOWN = 12;
  craft.use(CRAFT_PARCHMENT);
  /** The sheet sags between its rods, and more so in its middle. */
  const point = (u: number, v: number): Vec3 => {
    const sag = Math.sin(v * HALF_TURN) * (0.8 + 0.2 * Math.sin(u * HALF_TURN));
    const wave = 0.0022 * Math.sin(u * 7 + v * 4);
    return [
      (u * 2 - 1) * halfWidth,
      (v * 2 - 1) * halfHeight,
      roll - bulge * sag + wave * Math.sin(v * HALF_TURN),
    ];
  };
  const STEP = 0.01;
  for (const side of [1, -1]) {
    craft.next();
    const corner = (u: number, v: number): Corner => {
      const normal = normalize(
        cross(
          sub(point(u + STEP, v), point(u - STEP, v)),
          sub(point(u, v + STEP), point(u, v - STEP)),
        ),
      );
      const [x, y, z] = point(u, v);
      return {
        at: [x, y, z],
        normal: [normal[0] * side, normal[1] * side, normal[2] * side],
        grain: [x, y],
        shade: side > 0 ? 1 : 0.8,
        // The back is bare, but frayed at the same places.
        paint: [u, v, side > 0 ? ART_MAP : -0.5],
      };
    };
    for (let i = 0; i < ACROSS; i++) {
      for (let j = 0; j < DOWN; j++) {
        const u = [i / ACROSS, (i + 1) / ACROSS];
        const v = [j / DOWN, (j + 1) / DOWN];
        craft.polygon(
          [
            corner(u[0], v[0]),
            corner(u[1], v[0]),
            corner(u[1], v[1]),
            corner(u[0], v[1]),
          ],
          [0, 0, side],
        );
      }
    }
  }
  for (const end of [-1, 1]) {
    // What is still rolled up, around its rod.
    const middle: Vec3 = [0, end * (halfHeight + roll * 0.55), 0];
    const frame = facing(middle, [1, 0, 0]);
    const long = halfWidth - 0.002;
    craft.use(CRAFT_PARCHMENT);
    craft.lathe(
      [
        [0.006, -long],
        [roll * 0.78, -long + 0.0015],
        [roll * 0.8, -long - 0.001],
        [roll, -long],
        [roll, long],
        [roll * 0.8, long + 0.001],
        [roll * 0.78, long - 0.0015],
        [0.006, long],
      ],
      20,
      frame,
    );
    for (const side of [-1, 1]) {
      const from = facing(
        [side * (long - 0.004), middle[1], middle[2]],
        [side, 0, 0],
      );
      craft.use(CRAFT_TIMBER, [210, 160, 130]);
      craft.lathe(
        [
          [0.006, 0],
          [0.006, 0.0075],
          [0.0098, 0.009],
          [0.0098, 0.013],
          [0.0065, 0.0145],
          [0.0052, 0.0185],
        ],
        16,
        from,
      );
      craft.use(CRAFT_BRASS);
      craft.lathe(
        [
          [0.0052, 0.0175],
          [0.0072, 0.019],
          [0.0055, 0.021],
          [0.0088, 0.0245],
          [0.0094, 0.028],
          [0.007, 0.0325],
          [0.003, 0.035],
          [0.0022, 0.0375],
          [0, 0.0385],
        ],
        16,
        from,
      );
    }
  }
  return craft.build();
}

/** A brass compass with a dial under a needle, and a ring to hang it by. */
function buildCompass(): BufferGeometry {
  const craft = new Craft();
  const low = -0.014;
  const middle = movedTo(0, low, 0);
  const dial = 0.0625;
  const dialHeight = 0.0045;
  craft.use(CRAFT_BRASS);
  craft.lathe(
    [
      [0, -0.0135],
      [0.03, -0.0135],
      [0.032, -0.0125],
      [0.034, -0.0135],
      [0.052, -0.013],
      [0.054, -0.0118],
      [0.056, -0.0125],
      [0.069, -0.0085],
      [0.074, -0.004],
      [0.0725, -0.002],
      [0.0725, 0.0015],
      [0.0765, 0.0035],
      [0.0785, 0.007],
      [0.0775, 0.0105],
      [0.0735, 0.013],
      [0.069, 0.0132],
      [0.0655, 0.0112],
      [dial, dialHeight],
    ],
    48,
    middle,
  );
  craft.use(CRAFT_IVORY);
  craft.lathe(
    [
      [dial, dialHeight],
      [0, dialHeight],
    ],
    48,
    middle,
    { radius: dial, layer: ART_DIAL },
  );

  // The needle: a flat diamond, with a ridge along its middle.
  const lean = HALF_TURN / 9;
  const along: Vec3 = [Math.sin(lean), Math.cos(lean), 0];
  const across: Vec3 = [Math.cos(lean), -Math.sin(lean), 0];
  const at = (up: number, aside: number, z: number): Vec3 => [
    along[0] * up + across[0] * aside,
    along[1] * up + across[1] * aside + low,
    z,
  ];
  const base = 0.0078;
  for (const tip of [1, -1]) {
    craft.use(CRAFT_ENAMEL, tip > 0 ? RED : STEEL);
    for (const side of [1, -1]) {
      craft.next();
      const corners = [
        at(tip * 0.05, 0, base),
        at(0, side * 0.0085, base),
        at(0, 0, base + 0.0034),
      ];
      const normal = cross(
        sub(corners[1], corners[0]),
        sub(corners[2], corners[0]),
      );
      const way = Math.sign(normal[2]);
      const out = normalize([
        normal[0] * way,
        normal[1] * way,
        normal[2] * way,
      ]);
      craft.polygon(
        corners.map((corner) => ({
          at: corner,
          normal: out,
          grain: [corner[0], corner[1]],
        })),
        out,
      );
    }
  }
  craft.use(CRAFT_BRASS, GOLD);
  craft.rivet([0, low, base + 0.0028], [0, 0, 1], 0.0052);

  // The knob at the top, and the ring through it.
  const top = 0.0735 + low;
  craft.use(CRAFT_BRASS);
  craft.lathe(
    [
      [0.0075, 0],
      [0.0075, 0.004],
      [0.0052, 0.0055],
      [0.0052, 0.0085],
      [0.0085, 0.0105],
      [0.0085, 0.0155],
      [0.006, 0.019],
      [0, 0.0202],
    ],
    20,
    facing([0, top, 0.002], [0, 1, 0]),
  );
  craft.ring(0.0165, 0.0026, movedTo(0, top + 0.026, 0.002));
  return craft.build();
}

/** A golden key, upright, with three rings for its bow. */
function buildKey(): BufferGeometry {
  const craft = new Craft();
  craft.use(CRAFT_BRASS, GOLD);
  const bow = 0.052;
  const loop = 0.0175;
  for (const turn of [0, 1, 2]) {
    const angle = HALF_TURN / 2 + ((turn - 1) * FULL_TURN) / 3.4;
    craft.ring(
      loop,
      0.0052,
      movedTo(
        Math.cos(angle) * loop * 1.32,
        bow + Math.sin(angle) * loop * 1.32,
        0,
      ),
    );
  }
  craft.rivet([0, bow, 0.0035], [0, 0, 1], 0.009);
  craft.rivet([0, bow, -0.0035], [0, 0, -1], 0.009);
  // The shaft, turned on a lathe, from its tip to the bow.
  craft.lathe(
    [
      [0, -0.106],
      [0.0035, -0.105],
      [0.0062, -0.101],
      [0.0056, -0.097],
      [0.0056, -0.044],
      [0.0085, -0.0425],
      [0.0085, -0.0385],
      [0.0062, -0.037],
      [0.0062, 0.012],
      [0.0095, 0.0135],
      [0.0112, 0.0165],
      [0.0095, 0.0195],
      [0.0068, 0.021],
      [0.0068, 0.024],
      [0.0105, 0.0255],
      [0.0105, 0.0295],
      [0.0068, 0.031],
      [0.006, 0.048],
      [0, 0.05],
    ],
    18,
    facing([0, 0, 0], [0, 1, 0]),
  );
  // The bit: a plate with teeth cut into its end and its edge.
  const half = 0.0042;
  const bevel = 0.0014;
  const plate = (x0: number, x1: number, y0: number, y1: number): void => {
    craft.block([x0, y0, -half], [x1, y1, half], bevel, 1);
  };
  plate(0.003, 0.0175, -0.094, -0.05);
  plate(0.015, 0.039, -0.094, -0.083);
  plate(0.015, 0.031, -0.0785, -0.0675);
  plate(0.015, 0.039, -0.063, -0.05);
  plate(0.034, 0.039, -0.0855, -0.076);
  return craft.build();
}

/** The mesh of each kind of item. */
export function buildItems(): Record<Item, BufferGeometry> {
  return { map: buildMap(), compass: buildCompass(), key: buildKey() };
}
