import { describe, expect, it } from 'vitest';
import {
  BRICK_LENGTH,
  BRICK_SPAN,
  BRICK_TEXTURE_HEIGHT,
  BRICK_TEXTURE_WIDTH,
  brickAt,
  courseAt,
  COURSES,
  courseEdges,
  CRACK_LAYERS,
  createBrickLayout,
  createCrackLayers,
  TEXELS_PER_UNIT,
} from './textures';
import { WALL_THICKNESS } from './world';

const layout = createBrickLayout();
const { width, height } = layout;

describe('createBrickLayout', () => {
  it('covers one wall height and a whole number of bricks', () => {
    expect(BRICK_SPAN / BRICK_LENGTH).toBe(
      Math.round(BRICK_SPAN / BRICK_LENGTH),
    );
    expect(BRICK_LENGTH).toBeCloseTo(2 * WALL_THICKNESS);
    expect(height).toBe(TEXELS_PER_UNIT);
    expect(width).toBe(TEXELS_PER_UNIT * BRICK_SPAN);
    expect(width).toBe(BRICK_TEXTURE_WIDTH);
    expect(height).toBe(BRICK_TEXTURE_HEIGHT);
  });

  it('stacks courses of different heights from the top to the bottom', () => {
    const { courses } = layout;
    expect(courses[0].top).toBe(0);
    expect(courses[courses.length - 1].bottom).toBe(height);
    const heights = new Set<number>();
    courses.forEach((course, row) => {
      expect(course.bottom).toBeGreaterThan(course.top);
      if (row > 0) {
        expect(course.top).toBe(courses[row - 1].bottom);
      }
      heights.add(Math.round(course.bottom - course.top));
    });
    expect(heights.size).toBeGreaterThan(3);
  });

  it('lays whole bricks, each course half a brick along from the last', () => {
    const brick = (BRICK_LENGTH / BRICK_SPAN) * width;
    layout.courses.forEach((course, row) => {
      const { joints } = course;
      for (let i = 0; i < joints.length; i++) {
        expect(joints[i]).toBeGreaterThanOrEqual(0);
        expect(joints[i]).toBeLessThan(width);
        if (i > 0) {
          expect(joints[i] - joints[i - 1]).toBeCloseTo(brick);
        }
      }
      if (row > 0) {
        const shift = Math.abs(joints[0] - layout.courses[row - 1].joints[0]);
        expect(shift).toBeCloseTo(brick / 2);
      }
    });
  });

  it('has the same courses as the walls', () => {
    const edges = courseEdges();
    expect(edges).toHaveLength(COURSES + 1);
    expect(edges[0]).toBe(1);
    expect(edges[COURSES]).toBe(0);
    layout.courses.forEach((course, row) => {
      expect(course.top).toBeCloseTo((1 - edges[row]) * height);
      expect(course.bottom).toBeCloseTo((1 - edges[row + 1]) * height);
    });
  });

  it('finds the course and the brick at a texel', () => {
    expect(courseAt(layout, 0)).toBe(0);
    expect(courseAt(layout, height - 1)).toBe(layout.courses.length - 1);
    for (let row = 0; row < layout.courses.length; row++) {
      for (const x of [0.5, 100.5, width - 0.5]) {
        const brick = brickAt(layout, row, x);
        expect(brick.left).toBeLessThanOrEqual(x);
        expect(brick.right).toBeGreaterThan(x);
        // The pattern repeats: the same brick one whole width along.
        const next = brickAt(layout, row, x + width);
        expect(next.index).toBe(brick.index);
        expect(next.left).toBeCloseTo(brick.left + width);
        expect(next.right).toBeCloseTo(brick.right + width);
      }
    }
  });
});

describe('createCrackLayers', () => {
  const layers = createCrackLayers(layout);
  const cracked = (layer: Float32Array, x: number, y: number): boolean =>
    layer[y * width + (((x % width) + width) % width)] > 0.5;
  /** Longest run of cracked texels along a row. */
  const longestRun = (layer: Float32Array, y: number): number => {
    let longest = 0;
    let run = 0;
    for (let x = 0; x < width * 2; x++) {
      run = cracked(layer, x, y) ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    return longest;
  };

  it('draws several different sets of thin cracks', () => {
    expect(layers).toHaveLength(CRACK_LAYERS);
    const seen = new Set<string>();
    for (const layer of layers) {
      expect(layer).toHaveLength(width * height);
      const covered =
        layer.filter((value) => value > 0.5).length / layer.length;
      expect(covered).toBeGreaterThan(0.001);
      expect(covered).toBeLessThan(0.03);
      seen.add(layer.join(','));
    }
    expect(seen.size).toBe(CRACK_LAYERS);
  });

  it('has a crack within every world unit along a wall', () => {
    for (const layer of layers) {
      for (let unit = 0; unit < BRICK_SPAN; unit++) {
        let found = false;
        for (let y = 0; y < height && !found; y++) {
          for (
            let x = unit * TEXELS_PER_UNIT;
            x < (unit + 1) * TEXELS_PER_UNIT;
            x++
          ) {
            if (cracked(layer, x, y)) {
              found = true;
              break;
            }
          }
        }
        expect(found).toBe(true);
      }
    }
  });

  it('breaks across bricks and runs along the mortar between them', () => {
    for (const layer of layers) {
      let alongMortar = 0;
      let acrossBricks = 0;
      layout.courses.forEach((course, row) => {
        // Through the middle of a course a crack is on its way down: it
        // crosses the row in a short stretch.
        const middle = Math.round((course.top + course.bottom) / 2);
        const crossing = longestRun(layer, middle);
        expect(crossing).toBeLessThan(16);
        acrossBricks += crossing > 0 ? 1 : 0;
        // In the mortar under the course it may run sideways a long way.
        if (row + 1 < layout.courses.length) {
          const mortar = Math.round(course.bottom);
          alongMortar = Math.max(alongMortar, longestRun(layer, mortar));
        }
      });
      expect(acrossBricks).toBeGreaterThanOrEqual(4);
      expect(alongMortar).toBeGreaterThan(24);
    }
  });
});
