import { describe, expect, it } from 'vitest';
import {
  ALONG_X,
  ALONG_Z,
  CORE_INSET,
  doorFrameTop,
  FACE_JITTER,
  layBricks,
  patternOrigin,
  POST,
  type Brick,
} from './bricks';
import { decorIndex, emptyDecor, placeDecor } from './decor';
import { DOOR_ARCH, DOOR_FRAME_WIDTH, doorOpening } from './doorframe';
import { East, generateMaze, South, West, type Maze } from './maze';
import { createRng } from './rng';
import { buildMaze, type Opening } from './testing';
import {
  BRICK_LENGTH,
  COURSES,
  courseEdges,
  createBrickLayout,
  MORTAR_WIDTH,
} from './textures';
import {
  buildTileMap,
  CELL_SIZE,
  TILE_WALL,
  tileEnd,
  tileStart,
  WALL_THICKNESS,
} from './world';

function lay(openings: Opening[], decorate?: (maze: Maze) => void): Brick[] {
  const maze = buildMaze(2, 2, openings, { x: 0, y: 1 }, { x: 1, y: 0 });
  const decor = emptyDecor(maze);
  if (decorate) {
    decorate(maze);
  }
  return [...layBricks(maze, buildTileMap(maze), decor).bricks];
}

const edges = courseEdges();
const courseMiddle = (course: number): number =>
  (edges[course] + edges[course + 1]) / 2;
const holding = (
  bricks: readonly Brick[],
  x: number,
  y: number,
  z: number,
): Brick[] =>
  bricks.filter(
    (brick) =>
      brick.min[0] <= x &&
      brick.max[0] >= x &&
      brick.min[1] <= y &&
      brick.max[1] >= y &&
      brick.min[2] <= z &&
      brick.max[2] >= z,
  );
const postMiddle = (tile: number): number =>
  (tileStart(tile) + tileEnd(tile)) / 2;

describe('the size of the bricks', () => {
  it('makes a wall half a brick thick, and a cell a whole number long', () => {
    expect(WALL_THICKNESS).toBeCloseTo(BRICK_LENGTH / 2);
    expect(CELL_SIZE / BRICK_LENGTH).toBe(Math.round(CELL_SIZE / BRICK_LENGTH));
    // The mortar lies behind even the faces set furthest back.
    expect(CORE_INSET).toBeGreaterThan(FACE_JITTER);
  });
});

describe('layBricks', () => {
  // Two cells side by side and one more south of the west one: the walls
  // of the sealed fourth cell meet at a corner at the middle post.
  const corner: Opening[] = [
    [0, 0, East],
    [0, 0, South],
  ];

  it('lays bricks of slightly different sizes that never overlap', () => {
    const bricks = lay(corner);
    const lengths = new Set<number>();
    for (const brick of bricks) {
      for (let axis = 0; axis < 3; axis++) {
        expect(brick.max[axis]).toBeGreaterThan(brick.min[axis]);
      }
      lengths.add(
        Math.round(
          Math.max(brick.max[0] - brick.min[0], brick.max[2] - brick.min[2]) *
            1000,
        ),
      );
    }
    expect(lengths.size).toBeGreaterThan(10);
    for (let i = 0; i < bricks.length; i++) {
      for (let j = i + 1; j < bricks.length; j++) {
        const apart = [0, 1, 2].some(
          (axis) =>
            bricks[i].max[axis] <= bricks[j].min[axis] ||
            bricks[j].max[axis] <= bricks[i].min[axis],
        );
        expect(apart).toBe(true);
      }
    }
  });

  it('runs every brick right through its wall, to show on both faces', () => {
    for (const brick of lay(corner)) {
      if (brick.axis === POST) {
        continue;
      }
      const across = brick.axis === ALONG_X ? 2 : 0;
      const thickness = brick.max[across] - brick.min[across];
      expect(thickness).toBeLessThanOrEqual(WALL_THICKNESS);
      expect(thickness).toBeGreaterThanOrEqual(
        WALL_THICKNESS - 2 * FACE_JITTER - 1e-9,
      );
    }
  });

  it('lays each course half a brick along from the one below', () => {
    const bricks = lay(corner);
    // Down the middle of the north wall of cell (0, 0).
    const z = postMiddle(0);
    let previous: Brick | null = null;
    for (let course = 0; course < COURSES; course++) {
      const found = holding(
        bricks,
        // Clear of the joints of both kinds of course.
        tileStart(1) + BRICK_LENGTH * 1.25,
        courseMiddle(course),
        z,
      );
      expect(found).toHaveLength(1);
      if (previous) {
        const shift = Math.abs(found[0].min[0] - previous.min[0]);
        expect(shift).toBeGreaterThan(BRICK_LENGTH / 2 - 0.03);
        expect(shift).toBeLessThan(BRICK_LENGTH / 2 + 0.03);
      }
      previous = found[0];
    }
  });

  it('covers the faces of the walls, leaving only the mortar between', () => {
    const maze = buildMaze(2, 2, corner, { x: 0, y: 1 }, { x: 1, y: 0 });
    const map = buildTileMap(maze);
    const { bricks } = layBricks(maze, map, emptyDecor(maze));
    const reach = MORTAR_WIDTH + 0.012;
    // The south face of the wall north of cell (0, 0), and the west face
    // of the wall east of cell (1, 0), posts included.
    for (let along = 0.004; along < tileEnd(2); along += 0.031) {
      for (let y = 0.02; y < 1; y += 0.029) {
        for (const [x, z] of [
          [along, tileEnd(0) - FACE_JITTER - 0.001],
          [tileStart(4) + FACE_JITTER + 0.001, along],
        ]) {
          const near = bricks.some(
            (brick) =>
              brick.min[0] - reach <= x &&
              brick.max[0] + reach >= x &&
              brick.min[1] - reach <= y &&
              brick.max[1] + reach >= y &&
              brick.min[2] - reach <= z &&
              brick.max[2] + reach >= z,
          );
          expect(near).toBe(true);
        }
      }
    }
    // And they stay inside the walls.
    for (const brick of bricks) {
      for (const x of [brick.min[0], brick.max[0]]) {
        for (const z of [brick.min[2], brick.max[2]]) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(z).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(tileEnd(map.width - 1));
          expect(z).toBeLessThanOrEqual(tileEnd(map.height - 1));
        }
      }
    }
  });

  it('turns a corner with a brick of each wall in turn', () => {
    const bricks = lay(corner);
    const axes: number[] = [];
    for (let course = 0; course < COURSES; course++) {
      const found = holding(
        bricks,
        postMiddle(2),
        courseMiddle(course),
        postMiddle(2),
      );
      // One brick fills the post, and it is a whole brick of one wall.
      expect(found).toHaveLength(1);
      expect(found[0].axis).not.toBe(POST);
      const along = found[0].axis === ALONG_X ? 0 : 2;
      expect(found[0].max[along] - found[0].min[along]).toBeGreaterThan(
        BRICK_LENGTH * 0.8,
      );
      // Its end shows at the outside of the corner.
      expect(found[0].min[along]).toBeGreaterThanOrEqual(tileStart(2));
      expect(found[0].min[along]).toBeLessThan(
        tileStart(2) + FACE_JITTER + 1e-9,
      );
      axes.push(found[0].axis);
    }
    for (let course = 1; course < COURSES; course++) {
      expect(axes[course]).not.toBe(axes[course - 1]);
    }
    expect(new Set(axes)).toEqual(new Set([ALONG_X, ALONG_Z]));
  });

  it('ends a wall with a whole brick and half a brick in turn', () => {
    // Only the wall south of the middle post is left: it ends there.
    const bricks = lay([...corner, [1, 0, South]]);
    const kinds: boolean[] = [];
    for (let course = 0; course < COURSES; course++) {
      const found = holding(
        bricks,
        postMiddle(2),
        courseMiddle(course),
        postMiddle(2),
      );
      expect(found).toHaveLength(1);
      const half = found[0].axis === POST;
      if (half) {
        expect(found[0].max[2] - found[0].min[2]).toBeLessThan(WALL_THICKNESS);
      } else {
        expect(found[0].axis).toBe(ALONG_Z);
        expect(found[0].max[2]).toBeGreaterThan(tileEnd(2) + 0.05);
      }
      // Either way the end of the wall is the end of a brick.
      expect(found[0].min[2]).toBeLessThan(tileStart(2) + FACE_JITTER + 1e-9);
      kinds.push(half);
    }
    for (let course = 1; course < COURSES; course++) {
      expect(kinds[course]).not.toBe(kinds[course - 1]);
    }
  });

  it('butts a wall against one that runs straight past it', () => {
    // The wall between the two west cells meets the west wall at the
    // post in the middle of it.
    const bricks = lay([
      [0, 0, East],
      [1, 0, South],
      [1, 1, West],
    ]);
    for (let course = 0; course < COURSES; course++) {
      const found = holding(
        bricks,
        postMiddle(0),
        courseMiddle(course),
        postMiddle(2),
      );
      expect(found).toHaveLength(1);
      expect(found[0].axis).toBe(ALONG_Z);
      // The wall that ends there starts with a brick end at the post.
      const first = holding(
        bricks,
        tileEnd(0) + 0.03,
        courseMiddle(course),
        postMiddle(2),
      );
      expect(first).toHaveLength(1);
      expect(first[0].axis).toBe(ALONG_X);
      expect(first[0].min[0]).toBeGreaterThan(tileEnd(0));
      expect(first[0].min[0]).toBeLessThan(tileEnd(0) + MORTAR_WIDTH);
    }
  });

  it('gives walls in a line, and the walls of a corner, different phases', () => {
    const maze = generateMaze(12, 12, createRng('bricks'));
    const map = buildTileMap(maze);
    const { phases } = layBricks(maze, map, emptyDecor(maze));
    const isWall = (x: number, y: number): boolean =>
      x >= 0 &&
      y >= 0 &&
      x < map.width &&
      y < map.height &&
      (x + y) % 2 === 1 &&
      map.tiles[y * map.width + x] === TILE_WALL;
    const phase = (x: number, y: number): number => phases[y * map.width + x];
    let corners = 0;
    for (let y = 0; y < map.height; y += 2) {
      for (let x = 0; x < map.width; x += 2) {
        const arms = [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ].filter(([armX, armY]) => isWall(armX, armY));
        for (const [armX, armY] of arms) {
          expect(phase(armX, armY)).toBeGreaterThanOrEqual(0);
        }
        if (isWall(x - 1, y) && isWall(x + 1, y)) {
          expect(phase(x - 1, y)).not.toBe(phase(x + 1, y));
        }
        if (isWall(x, y - 1) && isWall(x, y + 1)) {
          expect(phase(x, y - 1)).not.toBe(phase(x, y + 1));
        }
        if (arms.length === 2) {
          expect(phase(arms[0][0], arms[0][1])).not.toBe(
            phase(arms[1][0], arms[1][1]),
          );
          corners++;
        }
      }
    }
    expect(corners).toBeGreaterThan(20);
  });

  it('lays a generated maze, doorways and all, without overlaps at posts', () => {
    const maze = generateMaze(8, 8, createRng('bricks'));
    const map = buildTileMap(maze);
    const decor = placeDecor(maze, createRng('bricks:decor'));
    const { bricks } = layBricks(maze, map, decor);
    expect(bricks.length).toBeGreaterThan(1000);
    for (let y = 0; y < map.height; y += 2) {
      for (let x = 0; x < map.width; x += 2) {
        for (let course = 0; course < COURSES; course++) {
          const found = holding(
            bricks,
            postMiddle(x),
            courseMiddle(course),
            postMiddle(y),
          );
          expect(found).toHaveLength(1);
        }
      }
    }
  });

  it('fits bricks around a doorway, clear of its frame', () => {
    const framed = lay(corner, () => undefined);
    const maze = buildMaze(2, 2, corner, { x: 0, y: 1 }, { x: 1, y: 0 });
    const decor = emptyDecor(maze);
    decor.doors[decorIndex(maze, 0, 0, East)] = DOOR_ARCH;
    const { bricks } = layBricks(maze, buildTileMap(maze), decor);
    const inDoorway = bricks.filter(
      (brick) =>
        brick.min[0] >= tileStart(2) - 1e-9 &&
        brick.max[0] <= tileEnd(2) + 1e-9 &&
        brick.min[2] > tileStart(1) &&
        brick.max[2] < tileEnd(1),
    );
    expect(inDoorway.length).toBeGreaterThan(0);
    expect(bricks.length).toBeGreaterThan(framed.length);
    for (const brick of inDoorway) {
      for (const z of [brick.min[2], brick.max[2]]) {
        const u = (z - tileStart(1)) / CELL_SIZE;
        expect(brick.min[1]).toBeGreaterThanOrEqual(
          doorFrameTop(DOOR_ARCH, u) - 1e-9,
        );
        expect(brick.min[1]).toBeGreaterThan(doorOpening(DOOR_ARCH, u));
      }
    }
  });
});

describe('doorFrameTop', () => {
  it('is one frame width above the open part, and beside it', () => {
    expect(doorFrameTop(DOOR_ARCH, 0.5)).toBeCloseTo(
      doorOpening(DOOR_ARCH, 0.5) + DOOR_FRAME_WIDTH,
    );
    expect(doorFrameTop(DOOR_ARCH, 0.02)).toBeGreaterThan(0.3);
    expect(doorFrameTop(DOOR_ARCH, 0.02)).toBeLessThan(
      doorFrameTop(DOOR_ARCH, 0.5),
    );
  });
});

describe('patternOrigin', () => {
  it('puts the joints of the crack images on the joints of the wall', () => {
    const layout = createBrickLayout();
    const scale = layout.width / 2;
    for (const phase of [0, 1]) {
      const bricks = lay([
        [0, 0, East],
        [0, 0, South],
      ]).filter(
        (brick) =>
          brick.axis === ALONG_X &&
          brick.max[2] < tileEnd(0) + 1e-9 &&
          brick.max[0] < tileEnd(2) &&
          brick.pattern === patternOrigin(brick.spanStart, phase),
      );
      for (const brick of bricks) {
        // The middle of the mortar at the start of the brick.
        const joint = brick.min[0] - MORTAR_WIDTH / 2 - brick.pattern;
        const { joints } = layout.courses[brick.course];
        const nearest = Math.min(
          ...joints.map((at) => {
            const off = Math.abs(joint * scale - at) % (BRICK_LENGTH * scale);
            return Math.min(off, BRICK_LENGTH * scale - off);
          }),
        );
        // Within the unevenness of the joints.
        if (brick.min[0] > tileEnd(0) + 0.05) {
          expect(nearest / scale).toBeLessThan(0.02);
        }
      }
    }
  });
});
