import type { BufferGeometry } from 'three';
import { FULL_TURN } from './math';
import {
  cross,
  dot,
  MeshBuilder,
  normalize,
  sub,
  type Vec3,
} from './meshbuilder';
import { unitColor, type Rgb } from './palette';

/**
 * Builds the meshes of finely made things, such as chests and what is in
 * them, for the CRAFTED shaders. These give every part the texture of what
 * it is made of.
 */

/** What a part is made of: see CRAFTED_FRAGMENT. */
export const CRAFT_TIMBER = 0;
export const CRAFT_IRON = 1;
export const CRAFT_BRASS = 2;
export const CRAFT_PARCHMENT = 3;
/** The dial of a compass. */
export const CRAFT_IVORY = 4;
/** Smooth and shiny, in the color of the part. */
export const CRAFT_ENAMEL = 5;
/** The iron of bars and of the locks welded to them. */
export const CRAFT_BARS = 6;

const WHITE: Rgb = [255, 255, 255];
/** No picture on a part: see `paint`. */
const UNPAINTED = [0, 0, -1];

/** Where a part is: its middle, and which way each of its axes points. */
export interface Frame {
  readonly origin: Vec3;
  readonly x: Vec3;
  readonly y: Vec3;
  readonly z: Vec3;
}

/** A frame that is only moved. */
export function movedTo(x: number, y: number, z: number): Frame {
  return { origin: [x, y, z], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
}

/** A frame at a point with its z axis along `axis`. */
export function facing(origin: Vec3, axis: Vec3): Frame {
  const z = normalize(axis);
  const NEARLY_UPRIGHT = 0.9;
  const helper: Vec3 = Math.abs(z[1]) > NEARLY_UPRIGHT ? [0, 0, -1] : [0, 1, 0];
  const x = normalize(cross(helper, z));
  return { origin, x, y: cross(z, x), z };
}

function turned({ x, y, z }: Frame, [a, b, c]: Vec3): Vec3 {
  return [
    x[0] * a + y[0] * b + z[0] * c,
    x[1] * a + y[1] * b + z[1] * c,
    x[2] * a + y[2] * b + z[2] * c,
  ];
}

function placed(frame: Frame, at: Vec3): Vec3 {
  const [a, b, c] = turned(frame, at);
  const { origin } = frame;
  return [origin[0] + a, origin[1] + b, origin[2] + c];
}

/** One corner of a polygon. */
export interface Corner {
  readonly at: Vec3;
  readonly normal: Vec3;
  /** Place on the material, along its grain and across it. */
  readonly grain: readonly [number, number];
  /** Share of its color that is left where little light gets in. */
  readonly shade?: number;
  /** Place on a picture, 0..1 each way, and which one: see itemart.ts. */
  readonly paint?: readonly [number, number, number];
}

const HERE = movedTo(0, 0, 0);
/** Segments of a profile that turn less than this are one smooth curve. */
const SMOOTH_COSINE = 0.75;
/** Segments this close to square with the axis are flat discs. */
const FLAT_COSINE = 0.95;

export class Craft {
  private readonly builder = new MeshBuilder();
  private material = CRAFT_TIMBER;
  private color: readonly number[] = unitColor(WHITE);
  private piece = 0;

  /** What the parts after this are made of, and a tint for it. */
  use(material: number, color: Rgb = WHITE): this {
    this.material = material;
    this.color = unitColor(color);
    return this;
  }

  /** Starts a new piece: each has a shade and a grain of its own. */
  next(): void {
    this.piece++;
  }

  /** Adds a flat polygon of three or four corners, seen from `outward`. */
  polygon(corners: readonly Corner[], outward: Vec3): void {
    const seed = (this.piece * 0.618034) % 1;
    const attributes = {
      // Each corner has its own normal, in place of that of the polygon.
      normal: corners.map(({ normal }) => [...normal]),
      color: corners.map(({ shade = 1 }) =>
        this.color.map((channel) => channel * shade),
      ),
      grain: corners.map(({ grain }) => [...grain, seed, this.material]),
      paint: corners.map(({ paint }) => [...(paint ?? UNPAINTED)]),
    };
    const at = corners.map((corner) => corner.at);
    for (let i = 1; i + 1 < corners.length; i++) {
      const three = [0, i, i + 1] as const;
      const [a, b, c] = three.map((index) => at[index]);
      const area = cross(sub(b, a), sub(c, a));
      if (dot(area, area) === 0) {
        continue;
      }
      const pick = (values: number[][]): number[][] =>
        three.map((index) => values[index]);
      this.builder.triangle([a, b, c], outward, {
        normal: pick(attributes.normal),
        color: pick(attributes.color),
        grain: pick(attributes.grain),
        paint: pick(attributes.paint),
      });
    }
  }

  /**
   * Adds a block between two corners with slanted edges, `bevel` wide. The
   * grain runs along axis number `along`.
   */
  block(low: Vec3, high: Vec3, bevel: number, along = 0, frame = HERE): void {
    this.next();
    const others = [0, 1, 2].filter((axis) => axis !== along);
    const middle = [0, 1, 2].map((axis) => (low[axis] + high[axis]) / 2);
    /** The corner of a face: on the face itself along `out`. */
    const corner = (signs: Vec3, out: number, normal: Vec3): Corner => {
      const at = [0, 1, 2].map((axis) => {
        const inset = axis === out ? 0 : bevel;
        const end = signs[axis] > 0 ? high[axis] - inset : low[axis] + inset;
        return end;
      });
      return {
        at: placed(frame, [at[0], at[1], at[2]]),
        normal: turned(frame, normal),
        grain: [
          at[along] - middle[along],
          at[others[0]] - middle[others[0]] + at[others[1]] - middle[others[1]],
        ],
      };
    };
    const signsOf = (...set: readonly (readonly [number, number])[]): Vec3 => {
      const signs = [0, 0, 0];
      for (const [axis, sign] of set) {
        signs[axis] = sign;
      }
      return [signs[0], signs[1], signs[2]];
    };
    const add = (
      corners: readonly (readonly [Vec3, number])[],
      out: Vec3,
    ): void => {
      const normal = normalize(out);
      this.polygon(
        corners.map(([signs, face]) => corner(signs, face, normal)),
        turned(frame, normal),
      );
    };
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3;
      const c = (a + 2) % 3;
      for (const sa of [-1, 1]) {
        const at = (sb: number, sc: number): [Vec3, number] => [
          signsOf([a, sa], [b, sb], [c, sc]),
          a,
        ];
        add([at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], signsOf([a, sa]));
        // The slanted edges between this face and the next one around.
        for (const sb of bevel > 0 ? [-1, 1] : []) {
          const edge = (sc: number, face: number): [Vec3, number] => [
            signsOf([a, sa], [b, sb], [c, sc]),
            face,
          ];
          add(
            [edge(-1, a), edge(1, a), edge(1, b), edge(-1, b)],
            signsOf([a, sa], [b, sb]),
          );
        }
      }
    }
    for (const x of bevel > 0 ? [-1, 1] : []) {
      for (const y of [-1, 1]) {
        for (const z of [-1, 1]) {
          const signs: Vec3 = [x, y, z];
          add(
            [
              [signs, 0],
              [signs, 1],
              [signs, 2],
            ],
            signs,
          );
        }
      }
    }
  }

  /**
   * Adds what a lathe makes: a profile turned around the z axis of a frame.
   * Its points are [distance from the axis, place along it], with the
   * outside on the right of the way through them: so from the back of a
   * disc, around its rim, to its front.
   */
  lathe(
    profile: readonly (readonly [number, number])[],
    pieces: number,
    frame = HERE,
    paint?: { readonly radius: number; readonly layer: number },
  ): void {
    this.next();
    const flat = profile.slice(1).map(([r1, h1], index) => {
      const [r0, h0] = profile[index];
      const length = Math.hypot(r1 - r0, h1 - h0);
      return [(h1 - h0) / length, (r0 - r1) / length] as const;
    });
    /** The normal of a segment at one of its ends. */
    const normalAt = (segment: number, next: number): readonly number[] => {
      const own = flat[segment];
      const other = flat.at(next) ?? own;
      if (next < 0 || own[0] * other[0] + own[1] * other[1] < SMOOTH_COSINE) {
        return own;
      }
      const sum = [own[0] + other[0], own[1] + other[1]];
      const length = Math.hypot(sum[0], sum[1]);
      return [sum[0] / length, sum[1] / length];
    };
    const widest = Math.max(...profile.map(([radius]) => radius));
    let run = 0;
    flat.forEach((own, segment) => {
      const from = profile[segment];
      const to = profile[segment + 1];
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const ends = [
        { point: from, normal: normalAt(segment, segment - 1), along: run },
        {
          point: to,
          normal: normalAt(segment, segment + 1),
          along: run + length,
        },
      ];
      run += length;
      // Around the middle of a disc the grain would shrink to nothing.
      const isCap = Math.abs(own[1]) > FLAT_COSINE;
      for (let piece = 0; piece < pieces; piece++) {
        const corner = (end: number, step: number): Corner => {
          const { point, normal, along } = ends[end];
          const angle = ((piece + step) / pieces) * FULL_TURN;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          return {
            at: placed(frame, [point[0] * cos, point[0] * sin, point[1]]),
            normal: turned(frame, [
              normal[0] * cos,
              normal[0] * sin,
              normal[1],
            ]),
            grain: isCap
              ? [point[0] * cos, point[0] * sin]
              : [angle * widest, along],
            ...(paint && {
              paint: [
                0.5 + (point[0] * cos) / paint.radius / 2,
                0.5 + (point[0] * sin) / paint.radius / 2,
                paint.layer,
              ] as const,
            }),
          };
        };
        const middle = ((piece + 0.5) / pieces) * FULL_TURN;
        this.polygon(
          [corner(0, 0), corner(0, 1), corner(1, 1), corner(1, 0)],
          turned(frame, [
            own[0] * Math.cos(middle),
            own[0] * Math.sin(middle),
            own[1],
          ]),
        );
      }
    });
  }

  /**
   * Adds a rod bent into a ring, or into the part of one between two
   * angles, around the z axis of a frame.
   */
  ring(
    radius: number,
    thickness: number,
    frame = HERE,
    from = 0,
    to = FULL_TURN,
  ): void {
    this.next();
    const PIECES = Math.max(6, Math.ceil(((to - from) / FULL_TURN) * 32));
    const SIDES = 10;
    const corner = (piece: number, side: number): Corner => {
      const angle = from + ((to - from) * piece) / PIECES;
      const around = (side / SIDES) * FULL_TURN;
      const out = Math.cos(around);
      const up = Math.sin(around);
      const reach = radius + thickness * out;
      return {
        at: placed(frame, [
          Math.cos(angle) * reach,
          Math.sin(angle) * reach,
          thickness * up,
        ]),
        normal: turned(frame, [
          Math.cos(angle) * out,
          Math.sin(angle) * out,
          up,
        ]),
        grain: [angle * radius, around * thickness],
      };
    };
    for (let piece = 0; piece < PIECES; piece++) {
      for (let side = 0; side < SIDES; side++) {
        this.polygon(
          [
            corner(piece, side),
            corner(piece + 1, side),
            corner(piece + 1, side + 1),
            corner(piece, side + 1),
          ],
          corner(piece + 0.5, side + 0.5).normal,
        );
      }
    }
  }

  /** Adds a round bar from one point to another, with open ends. */
  bar(from: Vec3, to: Vec3, radius: number): void {
    const axis = sub(to, from);
    this.lathe(
      [
        [radius, 0],
        [radius, Math.hypot(...axis)],
      ],
      10,
      facing(from, axis),
    );
  }

  /** Adds the round head of a rivet on a surface that faces `axis`. */
  rivet(at: Vec3, axis: Vec3, radius: number): void {
    this.lathe(
      [
        [radius, 0],
        [radius * 0.87, radius * 0.4],
        [radius * 0.5, radius * 0.68],
        [0, radius * 0.78],
      ],
      10,
      facing(at, axis),
    );
  }

  build(): BufferGeometry {
    return this.builder.build();
  }
}
