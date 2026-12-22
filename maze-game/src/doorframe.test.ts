import { describe, expect, it } from 'vitest';
import {
  ARCH_RING,
  DOOR_ARCH,
  DOOR_POINTED,
  DOOR_SQUARE,
  DOOR_STYLES,
  DOOR_TIMBER,
  EXIT_DOOR_STYLE,
  GRILLE_STYLES,
  MATERIAL_STONE,
  MATERIAL_TIMBER,
  openingArc,
  openingBlocked,
  openingEdges,
  openingShape,
  openingStones,
  openingTop,
  WINDOW_ARCH,
  WINDOW_SQUARE,
} from './doorframe';
import { COURSES, MORTAR_WIDTH } from './textures';
import { WALL_THICKNESS } from './world';

const ALL = [...new Set([...DOOR_STYLES, ...GRILLE_STYLES])];
const COURSE = 1 / COURSES;
const onCourse = (height: number): boolean =>
  Math.abs(height / COURSE - Math.round(height / COURSE)) < 1e-9;

describe('the shapes of openings', () => {
  it('fit the bricks: sides on half bricks, and bottoms and tops on courses', () => {
    for (const style of ALL) {
      const shape = openingShape(style);
      expect(shape.left / WALL_THICKNESS).toBeCloseTo(
        Math.round(shape.left / WALL_THICKNESS),
      );
      expect(shape.right).toBeCloseTo(1 - shape.left);
      expect(onCourse(shape.sill)).toBe(true);
      expect(onCourse(shape.spring)).toBe(true);
      expect(onCourse(openingTop(style, 0.5))).toBe(true);
    }
  });

  it('keep every doorway open above eye level in the middle, to the floor', () => {
    for (const style of DOOR_STYLES) {
      expect(openingShape(style).sill).toBe(0);
      expect(openingTop(style, 0.5)).toBeGreaterThan(0.7);
      expect(openingTop(style, 0.5)).toBeLessThan(1);
    }
    for (const style of [WINDOW_SQUARE, WINDOW_ARCH]) {
      expect(openingShape(style).sill).toBeGreaterThan(0.2);
      expect(GRILLE_STYLES).toContain(style);
      expect(DOOR_STYLES).not.toContain(style);
    }
    expect(DOOR_STYLES).toContain(EXIT_DOOR_STYLE);
  });

  it('give an arch a curved top and a square doorway a flat one', () => {
    const { left } = openingShape(DOOR_ARCH);
    expect(openingTop(DOOR_ARCH, left + 0.05)).toBeLessThan(
      openingTop(DOOR_ARCH, 0.5) - 0.1,
    );
    expect(openingTop(DOOR_SQUARE, left + 0.05)).toBe(
      openingTop(DOOR_SQUARE, 0.5),
    );
    // A pointed arch rises higher than a round one of the same width.
    expect(openingTop(DOOR_POINTED, 0.5)).toBeGreaterThan(
      openingTop(DOOR_ARCH, 0.5),
    );
    // Closed beside the open part.
    expect(openingTop(DOOR_ARCH, left - 0.01)).toBe(0);
    expect(openingTop(DOOR_ARCH, left - 0.01, 0.02)).toBeGreaterThan(0);
  });

  it('leave the top course of bricks whole over all but the pointed arch', () => {
    for (const style of ALL) {
      let highest = 0;
      for (let u = 0.005; u < 1; u += 0.01) {
        for (const [, high] of openingBlocked(style, u)) {
          highest = Math.max(highest, high);
        }
      }
      if (style === DOOR_POINTED) {
        expect(highest).toBeGreaterThan(1 - COURSE);
        expect(highest).toBeLessThanOrEqual(1);
      } else {
        expect(highest).toBeLessThanOrEqual(1 - COURSE + 1e-9);
        expect(highest).toBeGreaterThan(1 - COURSE - MORTAR_WIDTH);
      }
    }
  });
});

describe('openingBlocked', () => {
  it('takes in the open part, the stones over it and those under it', () => {
    const shape = openingShape(WINDOW_ARCH);
    const [[low, high]] = openingBlocked(WINDOW_ARCH, 0.5);
    expect(low).toBeCloseTo(shape.sill - COURSE);
    expect(high).toBeCloseTo(openingTop(WINDOW_ARCH, 0.5) + ARCH_RING);
    // Beside the open part: the end of the sill, and the foot of the arch.
    const beside = openingBlocked(WINDOW_ARCH, shape.left - 0.05);
    expect(beside).toHaveLength(2);
    expect(beside[0][1]).toBeCloseTo(shape.sill);
    expect(beside[1][0]).toBeCloseTo(shape.spring);
    expect(openingBlocked(WINDOW_ARCH, 0.02)).toEqual([]);
  });

  it('changes only at the edges it names, or along an arch', () => {
    for (const style of ALL) {
      const edges = openingEdges(style);
      const count = (u: number): number => openingBlocked(style, u).length;
      for (let u = 0.004; u < 0.99; u += 0.004) {
        const stepped = edges.some((edge) => edge >= u && edge <= u + 0.004);
        if (!stepped) {
          expect(count(u + 0.004)).toBe(count(u));
        }
      }
    }
  });
});

describe('openingStones', () => {
  /** The corners of a stone on the face of the wall. */
  const cornersOf = (
    stone: ReturnType<typeof openingStones>[number],
  ): [number, number][] =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([x, y]) => {
      const along = x * stone.halfWidth * (1 + stone.taper * y);
      const up = y * stone.halfHeight;
      return [
        stone.u + Math.cos(stone.angle) * along - Math.sin(stone.angle) * up,
        stone.h + Math.sin(stone.angle) * along + Math.cos(stone.angle) * up,
      ];
    });

  it('lie within what the opening takes up, clear of its open part', () => {
    for (const style of ALL) {
      const shape = openingShape(style);
      const stones = openingStones(style);
      expect(stones.length).toBeGreaterThan(0);
      for (const stone of stones) {
        if (stone.material === MATERIAL_TIMBER && stone.angle !== 0) {
          // A brace crosses the corner of the open part.
          continue;
        }
        for (const [u, h] of cornersOf(stone)) {
          expect(u).toBeGreaterThan(0);
          expect(u).toBeLessThan(1);
          const inside =
            u > shape.left + 1e-6 &&
            u < shape.right - 1e-6 &&
            h > shape.sill + 1e-6 &&
            h < openingTop(style, u) - 0.003;
          const corbel = style === DOOR_SQUARE && stone.halfWidth < 0.05;
          expect(inside && !corbel).toBe(false);
          // Near enough to a height the bricks keep clear of.
          const near = [-0.004, 0, 0.004].some((shift) =>
            openingBlocked(style, u + shift).some(
              ([low, high]) => h > low - 0.004 && h < high + 0.004,
            ),
          );
          expect(near).toBe(true);
        }
      }
    }
  });

  it('build a round arch of an odd number of wedges, one at the top', () => {
    for (const style of [DOOR_ARCH, WINDOW_ARCH]) {
      const wedges = openingStones(style).filter((stone) => stone.taper > 0);
      expect(wedges.length % 2).toBe(1);
      expect(wedges.length).toBeGreaterThan(8);
      const top = wedges[(wedges.length - 1) / 2];
      expect(top.u).toBeCloseTo(0.5);
      expect(top.angle).toBeCloseTo(0);
      for (const wedge of wedges) {
        expect(wedge.material).toBe(MATERIAL_STONE);
        // Its underside rests on the open part: mortar wide between it
        // and the next.
        expect(wedge.halfHeight * 2).toBeCloseTo(ARCH_RING);
        const narrow = 2 * wedge.halfWidth * (1 - wedge.taper);
        expect(narrow).toBeGreaterThan(0.04);
        expect(narrow).toBeLessThan(0.1);
      }
      // Next to each other all the way out: the mortar between two wedges
      // is as wide at the top as at the bottom.
      const [a, b] = wedges;
      const gap = (y: number): number => {
        const at = (w: typeof a, x: number): [number, number] => {
          const along = x * w.halfWidth * (1 + w.taper * y);
          const up = y * w.halfHeight;
          return [
            w.u + Math.cos(w.angle) * along - Math.sin(w.angle) * up,
            w.h + Math.sin(w.angle) * along + Math.cos(w.angle) * up,
          ];
        };
        const [pa, pb] = [at(a, -1), at(b, 1)];
        return Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
      };
      expect(gap(1)).toBeCloseTo(gap(-1), 2);
      expect(gap(-1)).toBeCloseTo(MORTAR_WIDTH, 2);
    }
  });

  it('build a pointed arch of two sweeps that meet at a joint', () => {
    const wedges = openingStones(DOOR_POINTED);
    expect(wedges.length % 2).toBe(0);
    const left = wedges.filter((stone) => stone.u < 0.5);
    expect(left).toHaveLength(wedges.length / 2);
    expect(wedges.every((stone) => Math.abs(stone.angle) > 0.1)).toBe(true);
  });

  it('lay a lintel over a flat top, of stone or of timber', () => {
    const [lintel] = openingStones(DOOR_SQUARE);
    expect(lintel.material).toBe(MATERIAL_STONE);
    expect(lintel.halfWidth * 2).toBeGreaterThan(0.95);
    expect(lintel.h - lintel.halfHeight).toBeGreaterThan(
      openingTop(DOOR_SQUARE, 0.5),
    );
    const [beam, ...braces] = openingStones(DOOR_TIMBER);
    expect(beam.material).toBe(MATERIAL_TIMBER);
    expect(braces).toHaveLength(2);
    for (const brace of braces) {
      expect(brace.material).toBe(MATERIAL_TIMBER);
      expect(Math.abs(brace.angle)).toBeCloseTo(Math.PI / 4);
      // Thinner than the wall, so that its ends hide in the bricks.
      expect(brace.depth).toBeLessThan(1);
    }
    // A window has a sill as well, under its open part.
    const [sill] = openingStones(WINDOW_SQUARE);
    expect(sill.h + sill.halfHeight).toBeLessThan(
      openingShape(WINDOW_SQUARE).sill,
    );
  });
});

describe('openingArc', () => {
  it('runs over the top of the open part from side to side', () => {
    for (const style of ALL) {
      const shape = openingShape(style);
      for (const grown of [0, 0.016]) {
        const arc = openingArc(style, grown);
        expect(arc[0][0]).toBeCloseTo(shape.left - grown);
        expect(arc[arc.length - 1][0]).toBeCloseTo(shape.right + grown);
        for (let i = 0; i < arc.length; i++) {
          expect(arc[i][1]).toBeGreaterThanOrEqual(shape.spring);
          if (i > 0) {
            expect(arc[i][0]).toBeGreaterThan(arc[i - 1][0]);
          }
        }
        const top = Math.max(...arc.map(([, height]) => height));
        expect(top).toBeCloseTo(openingTop(style, 0.5) + grown, 2);
      }
    }
  });
});
