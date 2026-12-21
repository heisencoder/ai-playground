import { describe, expect, it } from 'vitest';
import {
  BRICK_SPAN,
  BRICK_TEXTURE_HEIGHT,
  BRICK_TEXTURE_WIDTH,
  brickAt,
  courseAt,
  CRACK_LAYERS,
  createBrickLayout,
  createBrickTexture,
  cornerStones,
  createCrackLayers,
  isCornerStone,
  RELIEF_DEPTH,
  TEXELS_PER_UNIT,
} from './textures';
import { PERIOD, WALL_THICKNESS } from './world';

const layout = createBrickLayout();
const { width, height } = layout;

describe('createBrickLayout', () => {
  it('covers one wall height and a whole number of maze cells', () => {
    expect(BRICK_SPAN / PERIOD).toBe(Math.round(BRICK_SPAN / PERIOD));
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

  it('lays bricks of different lengths, each course offset from the last', () => {
    const lengths = new Set<number>();
    layout.courses.forEach((course, row) => {
      const { joints } = course;
      for (let i = 0; i < joints.length; i++) {
        expect(joints[i]).toBeGreaterThanOrEqual(0);
        expect(joints[i]).toBeLessThan(width);
        if (i > 0) {
          expect(joints[i]).toBeGreaterThan(joints[i - 1]);
          lengths.add(Math.round(joints[i] - joints[i - 1]));
        }
      }
      if (row > 0) {
        // No upright joint runs straight on from the course above.
        for (const joint of joints) {
          for (const above of layout.courses[row - 1].joints) {
            expect(Math.abs(joint - above)).toBeGreaterThan(8);
          }
        }
      }
    });
    expect(lengths.size).toBeGreaterThan(10);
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

describe('corner stones', () => {
  const texture = createBrickTexture(layout);
  const scale = width / BRICK_SPAN;
  const posts = Math.round(BRICK_SPAN / PERIOD);

  it('cover every corner post in every course, with room to turn the corner', () => {
    layout.courses.forEach((_, row) => {
      for (let post = 0; post < posts; post++) {
        const start = post * PERIOD * scale;
        const end = (post * PERIOD + WALL_THICKNESS) * scale;
        const stone = brickAt(layout, row, start + 1);
        expect(isCornerStone(stone.index)).toBe(true);
        expect(brickAt(layout, row, end - 1).index).toBe(stone.index);
        // Its face runs past the post by more than it stands out.
        const margin = RELIEF_DEPTH * scale + 8;
        expect(start - stone.left).toBeGreaterThan(margin);
        expect(stone.right - end).toBeGreaterThan(margin);
      }
    });
  });

  it('stagger their ends from one course to the next', () => {
    for (let row = 1; row < layout.courses.length; row++) {
      const here = brickAt(layout, row, 1);
      const above = brickAt(layout, row - 1, 1);
      expect(Math.abs(here.left - above.left)).toBeGreaterThan(0.04 * scale);
      expect(Math.abs(here.right - above.right)).toBeGreaterThan(0.04 * scale);
    }
  });

  it('look the same at every post, so that a corner is one stone', () => {
    const texel = (x: number, y: number, channel: number): number =>
      texture[(Math.floor(y) * width + Math.floor(x)) * 4 + channel];
    layout.courses.forEach((course) => {
      const y = (course.top + course.bottom) / 2;
      const heights: number[] = [];
      for (let post = 0; post < posts; post++) {
        // At both corners of the post.
        for (const edge of [0, WALL_THICKNESS]) {
          const x = (post * PERIOD + edge) * scale;
          heights.push(texel(x, y, 1));
          expect(texel(x, y, 1)).toBeGreaterThan(120);
          // Level there: clear of the rounded edges.
          expect(Math.abs(texel(x, y, 2) - 128)).toBeLessThan(6);
        }
      }
      // The same but for the unevenness of the face.
      expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(24);
    });
  });

  it('are listed with their heights up the wall and how far they stand out', () => {
    const stones = cornerStones(layout);
    expect(stones).toHaveLength(layout.courses.length);
    stones.forEach((stone, row) => {
      expect(stone.top).toBeGreaterThan(stone.bottom);
      expect(stone.top).toBeLessThan(1);
      expect(stone.bottom).toBeGreaterThan(0);
      expect(stone.depth).toBeGreaterThan(RELIEF_DEPTH / 2);
      expect(stone.depth).toBeLessThanOrEqual(RELIEF_DEPTH);
      if (row > 0) {
        expect(stone.top).toBeLessThan(stones[row - 1].bottom);
      }
      // As deep as the texture has the stone.
      const y = (1 - (stone.top + stone.bottom) / 2) * height;
      const stored =
        (texture[(Math.floor(y) * width + 1) * 4 + 1] / 255) * RELIEF_DEPTH;
      expect(Math.abs(stored - stone.depth)).toBeLessThan(RELIEF_DEPTH * 0.08);
    });
  });
});

describe('createBrickTexture', () => {
  const texture = createBrickTexture(layout);
  const at = (x: number, y: number, channel: number): number =>
    texture[(Math.floor(y) * width + Math.floor(x)) * 4 + channel];
  /** The middle of every brick, as texel coordinates. */
  const middles: { x: number; y: number }[] = [];
  layout.courses.forEach((course) => {
    const { joints } = course;
    for (let i = 0; i + 1 < joints.length; i++) {
      middles.push({
        x: (joints[i] + joints[i + 1]) / 2,
        y: (course.top + course.bottom) / 2,
      });
    }
  });

  it('holds color, height and two slopes for every texel', () => {
    expect(texture).toHaveLength(width * height * 4);
  });

  it('raises every brick above the mortar, by different amounts', () => {
    const depths = new Set<number>();
    for (const { x, y } of middles) {
      expect(at(x, y, 1)).toBeGreaterThan(120);
      depths.add(Math.round(at(x, y, 1) / 8));
    }
    expect(depths.size).toBeGreaterThan(5);
    // The mortar between two courses lies low and is darker.
    for (let row = 1; row < layout.courses.length; row++) {
      const { top, joints } = layout.courses[row];
      const x = (joints[0] + joints[1]) / 2;
      expect(at(x, top, 1)).toBeLessThan(30);
      const brick = middles.find((middle) => middle.y > top);
      expect(at(x, top, 0)).toBeLessThan(at(brick?.x ?? 0, brick?.y ?? 0, 0));
    }
  });

  it('slopes up onto a brick from the mortar on either side', () => {
    const FLAT = 128;
    let checked = 0;
    layout.courses.forEach((course) => {
      const y = (course.top + course.bottom) / 2;
      const { joints } = course;
      for (let i = 0; i + 1 < joints.length; i++) {
        // Rising just right of a joint, falling just left of the next.
        expect(at(joints[i] + 5, y, 2)).toBeGreaterThan(FLAT + 4);
        expect(at(joints[i + 1] - 5, y, 2)).toBeLessThan(FLAT - 4);
        // Across the face it is nearly level.
        const middle = (joints[i] + joints[i + 1]) / 2;
        expect(Math.abs(at(middle, y, 2) - FLAT)).toBeLessThan(6);
        checked++;
      }
      const x = (joints[0] + joints[1]) / 2;
      expect(at(x, course.top + 5, 3)).toBeGreaterThan(FLAT + 4);
      expect(at(x, course.bottom - 5, 3)).toBeLessThan(FLAT - 4);
    });
    expect(checked).toBeGreaterThan(40);
  });

  it('joins up with itself where it repeats along a wall', () => {
    for (let y = 0; y < height; y += 7) {
      let largest = 0;
      for (let x = 1; x < width; x++) {
        largest = Math.max(largest, Math.abs(at(x, y, 1) - at(x - 1, y, 1)));
      }
      // The step across the seam is no bigger than a step anywhere else.
      const seam = Math.abs(at(0, y, 1) - at(width - 1, y, 1));
      expect(seam).toBeLessThanOrEqual(largest);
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
