import { BufferAttribute, BufferGeometry } from 'three';

/** Vectors and a builder for the meshes of the maze. */
export type Vec3 = readonly [number, number, number];

export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function normalize(a: Vec3): Vec3 {
  const length = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / length, a[1] / length, a[2] / length];
}

export type Corners = readonly [Vec3, Vec3, Vec3, Vec3];
/** The values of one attribute at each corner of a quad. */
export type CornerValues = readonly [
  readonly number[],
  readonly number[],
  readonly number[],
  readonly number[],
];
/** Values of named attributes at each corner of a polygon. */
type Attributes = Readonly<Record<string, readonly (readonly number[])[]>>;

/** The numbers in a vector of each size, as attributes are laid out. */
export const VEC2_SIZE = 2;
export const VEC3_SIZE = 3;
export const VEC4_SIZE = 4;

/** The same value at all four corners of a quad. */
export function same(value: readonly number[]): CornerValues {
  return [value, value, value, value];
}

/** Whether a geometry has nothing in it to draw. */
export function isEmptyGeometry(geometry: BufferGeometry): boolean {
  return (geometry.index?.count ?? 0) === 0;
}

/** Collects quads and triangles, with any per-corner attributes, into one geometry. */
export class MeshBuilder {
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
    this.polygon(corners, normal, attributes, toward);
  }

  /** Adds a triangle that faces the way `normal` points. */
  triangle(
    corners: readonly [Vec3, Vec3, Vec3],
    normal: Vec3,
    attributes: Attributes = {},
  ): void {
    this.polygon(corners, normal, attributes, normal);
  }

  /**
   * Adds a flat polygon as a fan of triangles from its first corner,
   * wound so that it is seen from the side `toward` points to.
   */
  private polygon(
    corners: readonly Vec3[],
    normal: Vec3,
    attributes: Attributes,
    toward: Vec3,
  ): void {
    const base = this.positions.length / VEC3_SIZE;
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
    const front = dot(facing, toward) >= 0;
    for (let i = 1; i + 1 < corners.length; i++) {
      const [second, third] = front ? [i, i + 1] : [i + 1, i];
      this.indices.push(base, base + second, base + third);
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
    set('position', this.positions, VEC3_SIZE);
    set('normal', this.normals, VEC3_SIZE);
    for (const [name, values] of this.extras) {
      set(name, values, this.sizes.get(name) ?? 1);
    }
    geometry.setIndex(this.indices);
    geometry.computeBoundingSphere();
    return geometry;
  }
}
