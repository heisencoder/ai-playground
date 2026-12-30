import { describe, expect, it } from 'vitest';
import { generateMaze } from './carve';
import {
  ALONG_X,
  ALONG_Z,
  CORE_INSET,
  cutBrick,
  FACE_JITTER,
  layBricks,
  patternOrigin,
  POST,
  SECRET_DOOR_COURSES,
  SECRET_DOOR_DEPTH,
  SECRET_DOOR_EXTRA_DEPTH,
  type Brick,
} from './bricks';
import { EPSILON } from './math';
import type { SecretDoor } from './secretdoors';
import { emptyDecor, placeDecor } from './decor';
import {
  DOOR_ARCH,
  DOOR_SQUARE,
  DOOR_STYLES,
  DOOR_TIMBER,
  GRILLE_STYLES,
  MATERIAL_BRICK,
  MATERIAL_STONE,
  MATERIAL_TIMBER,
  openingBlocked,
  openingShape,
  WINDOW_SQUARE,
} from './doorframe';
import { East, South, West, type Maze, sideIndex } from './maze';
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
        if (bricks[i].turn !== 0 || bricks[j].turn !== 0) {
          // The stones of the exit's arch are turned: not boxes.
          continue;
        }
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
      // The whole joint is on its side: the brick it butts against runs
      // past with its face in the face of its own wall.
      expect(first[0].min[0]).toBeGreaterThan(tileEnd(0) + MORTAR_WIDTH / 2);
      expect(first[0].min[0]).toBeLessThan(tileEnd(0) + 2 * MORTAR_WIDTH);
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

  /** The bricks and stones of an opening of a style in an east wall. */
  const around = (style: number, barred: boolean): Brick[] => {
    const maze = buildMaze(
      2,
      2,
      barred ? [[0, 0, South]] : corner,
      { x: 0, y: 1 },
      { x: 1, y: 0 },
    );
    const decor = emptyDecor(maze);
    const styles = barred ? decor.grilles : decor.doors;
    styles[sideIndex(maze, 0, 0, East)] = style;
    styles[sideIndex(maze, 1, 0, West)] = style;
    const map = buildTileMap(maze, decor.grilles);
    return layBricks(maze, map, decor).bricks.filter(
      (brick) =>
        brick.min[0] >= tileStart(2) - 1e-9 &&
        brick.max[0] <= tileEnd(2) + 1e-9 &&
        brick.axis === ALONG_Z &&
        brick.min[2] > tileStart(0) - 1e-9 &&
        brick.max[2] < tileEnd(2) + 1e-9,
    );
  };

  it('cuts the bricks around every opening clear of it and its stones', () => {
    const cases: [number, boolean][] = [
      ...DOOR_STYLES.map((style): [number, boolean] => [style, false]),
      ...GRILLE_STYLES.map((style): [number, boolean] => [style, true]),
    ];
    for (const [style, barred] of cases) {
      const found = around(style, barred);
      const cut = found.filter((brick) => brick.material === MATERIAL_BRICK);
      expect(cut.length).toBeGreaterThan(10);
      for (const brick of cut) {
        // Their tops and bottoms may show, and they lie square.
        expect(brick.whole).toBe(true);
        expect(brick.turn).toBe(0);
        const middle = (brick.min[1] + brick.max[1]) / 2;
        for (const share of [0.02, 0.5, 0.98]) {
          const z = brick.min[2] + (brick.max[2] - brick.min[2]) * share;
          const u = (z - tileStart(1)) / CELL_SIZE;
          for (const [low, high] of openingBlocked(style, u)) {
            expect(middle < low || middle > high).toBe(true);
          }
        }
      }
      // Bricks stand on both sides of the open part, up to its edges.
      const { left, right, sill } = openingShape(style);
      // In the middle of the first course above its bottom.
      const height = sill + 0.06;
      const beside = (u: number): Brick[] =>
        cut.filter(
          (brick) =>
            brick.min[1] < height &&
            brick.max[1] > height &&
            brick.min[2] < tileStart(1) + u &&
            brick.max[2] > tileStart(1) + u,
        );
      expect(beside(left - 0.02)).toHaveLength(1);
      expect(beside(right + 0.02)).toHaveLength(1);
      expect(beside(0.5)).toHaveLength(0);
    }
  });

  it('builds each opening of stones of its own, some of them turned', () => {
    const stonesOf = (style: number, barred: boolean): Brick[] =>
      around(style, barred).filter(
        (brick) => brick.material !== MATERIAL_BRICK,
      );
    const arch = stonesOf(DOOR_ARCH, false);
    expect(arch.length).toBeGreaterThan(10);
    expect(arch.every((stone) => stone.material === MATERIAL_STONE)).toBe(true);
    // Wedges, each turned a little more than the last, with one upright
    // at the top.
    expect(new Set(arch.map((stone) => stone.turn.toFixed(3))).size).toBe(
      arch.length,
    );
    expect(arch.every((stone) => stone.taper > 0)).toBe(true);
    expect(arch.some((stone) => Math.abs(stone.turn) < 1e-9)).toBe(true);
    // A lintel on two corner stones.
    const square = stonesOf(DOOR_SQUARE, false);
    expect(square).toHaveLength(3);
    expect(square.every((stone) => stone.turn === 0)).toBe(true);
    // A beam and two braces that lean opposite ways.
    const timber = stonesOf(DOOR_TIMBER, false);
    expect(timber.map((stone) => stone.material)).toEqual([
      MATERIAL_TIMBER,
      MATERIAL_TIMBER,
      MATERIAL_TIMBER,
    ]);
    expect(timber[1].turn).toBeCloseTo(-timber[2].turn);
    expect(timber[1].turn).not.toBe(0);
    // A lintel and a sill.
    expect(stonesOf(WINDOW_SQUARE, true)).toHaveLength(2);
  });

  it('bonds a wall with an opening into the posts at its ends', () => {
    const found = around(DOOR_SQUARE, false);
    expect(found.length).toBeGreaterThan(0);
    const maze = buildMaze(2, 2, corner, { x: 0, y: 1 }, { x: 1, y: 0 });
    const decor = emptyDecor(maze);
    decor.doors[sideIndex(maze, 0, 0, East)] = DOOR_SQUARE;
    const { bricks, phases } = layBricks(maze, buildTileMap(maze), decor);
    const map = buildTileMap(maze);
    expect(phases[1 * map.width + 2]).toBeGreaterThanOrEqual(0);
    // In some courses a brick beside the doorway runs on into the post
    // at the south end of its wall.
    let through = 0;
    for (let course = 0; course < COURSES; course++) {
      const [brick] = holding(
        bricks,
        postMiddle(2),
        courseMiddle(course),
        postMiddle(2),
      );
      if (brick.axis === ALONG_Z && brick.min[2] < tileStart(2) - 0.01) {
        through++;
      }
    }
    expect(through).toBeGreaterThan(0);
  });
});

describe('cutBrick', () => {
  const bottom = 0.625 + MORTAR_WIDTH / 2;
  const top = 0.75 - MORTAR_WIDTH / 2;

  it('leaves a brick that is clear of the opening whole', () => {
    expect(cutBrick(WINDOW_SQUARE, 0.01, 0.24, bottom, top)).toEqual([
      { from: 0.01, to: 0.24, bottom, top, leanFrom: 0, leanTo: 0 },
    ]);
  });

  it('cuts a brick off at the side of the open part', () => {
    const pieces = cutBrick(WINDOW_SQUARE, 0.13, 0.37, bottom, top);
    expect(pieces).toHaveLength(1);
    expect(pieces[0].from).toBe(0.13);
    expect(pieces[0].to).toBeCloseTo(0.25 - MORTAR_WIDTH / 2);
    expect(cutBrick(WINDOW_SQUARE, 0.3, 0.5, bottom, top)).toEqual([]);
  });

  it('cuts a brick on a slant along the side of an arch', () => {
    // Beside the round arch of a doorway, the ring rises under the brick.
    const pieces = cutBrick(DOOR_ARCH, 0.01, 0.24, bottom, top);
    expect(pieces.length).toBeGreaterThan(0);
    const [first] = pieces;
    expect(first.from).toBe(0.01);
    expect(first.leanFrom).toBe(0);
    expect(first.bottom).toBeCloseTo(bottom);
    // Its far end leans out over the arch.
    expect(first.leanTo).toBeGreaterThan(0.01);
    for (const piece of pieces) {
      expect(piece.top).toBe(top);
      expect(piece.bottom).toBeGreaterThanOrEqual(bottom - 1e-9);
      // Each end is clear of the opening and its stones all the way up.
      for (const share of [0, 0.25, 0.5, 0.75, 1]) {
        const height = piece.bottom + (piece.top - piece.bottom) * share;
        const ends = [
          piece.from + piece.leanFrom * (share - 0.5),
          piece.to + piece.leanTo * (share - 0.5),
        ];
        expect(ends[1]).toBeGreaterThan(ends[0]);
        for (const u of ends) {
          for (const [low, high] of openingBlocked(DOOR_ARCH, u)) {
            expect(height <= low || height >= high).toBe(true);
          }
        }
      }
    }
  });

  it('covers more of the wall beside an arch than upright cuts would', () => {
    let slanted = 0;
    let upright = 0;
    for (const piece of cutBrick(DOOR_ARCH, 0.01, 0.24, bottom, top)) {
      const length = piece.to - piece.from;
      slanted += length * (piece.top - piece.bottom);
      const shorter = length - Math.abs(piece.leanTo) / 2;
      upright += shorter * (piece.top - piece.bottom);
    }
    expect(slanted).toBeGreaterThan(upright * 1.05);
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

describe('the panel of a secret door', () => {
  const maze = buildMaze(2, 2, [], { x: 0, y: 1 }, { x: 1, y: 0 });
  const map = buildTileMap(maze);
  const door: SecretDoor = {
    x: 0,
    y: 0,
    dir: East,
    fartherBeyond: false,
    found: false,
  };
  const { bricks, holes } = layBricks(maze, map, emptyDecor(maze), [door]);
  const sunk = bricks.filter((brick) => brick.sink > 0);
  const middle = (tileStart(2) + tileEnd(2)) / 2;
  const wallMiddle = (tileStart(1) + tileEnd(1)) / 2;

  it('is in the wall of the door and no other', () => {
    expect(sunk.length).toBeGreaterThan(0);
    for (const brick of sunk) {
      expect((brick.min[0] + brick.max[0]) / 2).toBeCloseTo(middle, 1);
      expect(brick.min[2]).toBeGreaterThanOrEqual(tileStart(1));
      expect(brick.max[2]).toBeLessThanOrEqual(tileEnd(1));
    }
    const plain = layBricks(maze, map, emptyDecor(maze)).bricks;
    expect(plain.every((brick) => brick.sink === 0)).toBe(true);
  });

  it('is six courses high from the floor and about two bricks wide', () => {
    const tops = new Set(sunk.map((brick) => brick.max[1].toFixed(4)));
    expect(tops.size).toBe(SECRET_DOOR_COURSES);
    expect(Math.min(...sunk.map((brick) => brick.min[1]))).toBeCloseTo(0, 1);
    const from = Math.min(...sunk.map((brick) => brick.min[2]));
    const to = Math.max(...sunk.map((brick) => brick.max[2]));
    // Courses are laid half a brick apart, so the panel has a toothed
    // edge: two bricks in one course, three in the next.
    expect(to - from).toBeLessThanOrEqual(3 * BRICK_LENGTH + EPSILON);
    expect(to - from).toBeGreaterThanOrEqual(2 * BRICK_LENGTH - 0.02);
    expect((from + to) / 2).toBeCloseTo(wallMiddle, 2);
  });

  it('goes with the mortar behind it when the door opens', () => {
    const taken = bricks.filter((brick) => brick.secret === 1);
    expect(taken.filter((brick) => !brick.plug)).toEqual(sunk);
    const plugs = taken.filter((brick) => brick.plug);
    expect(plugs).toHaveLength(SECRET_DOOR_COURSES);
    for (const plug of plugs) {
      // Behind the faces of the bricks, and between those beside the panel.
      expect(plug.min[0]).toBeCloseTo(
        tileStart(2) + CORE_INSET + SECRET_DOOR_EXTRA_DEPTH,
      );
      expect(plug.max[0]).toBeCloseTo(tileEnd(2) - CORE_INSET);
      for (const brick of bricks.filter(
        (other) =>
          other.secret === 0 &&
          other.course === plug.course &&
          Math.abs((other.min[0] + other.max[0]) / 2 - middle) < 0.1,
      )) {
        expect(brick.max[2] <= plug.min[2] || brick.min[2] >= plug.max[2]).toBe(
          true,
        );
      }
    }
  });

  it('leaves a hole as wide as the panel in every course of it', () => {
    const rows = holes.get(1 * map.width + 2) ?? [];
    expect(rows).toHaveLength(SECRET_DOOR_COURSES);
    rows.forEach((row) => {
      const inRow = sunk.filter(
        (brick) => brick.min[1] >= row.bottom && brick.max[1] <= row.top,
      );
      expect(inRow.length).toBeGreaterThanOrEqual(2);
      for (const brick of inRow) {
        expect(brick.min[2]).toBeGreaterThan(row.from);
        expect(brick.max[2]).toBeLessThan(row.to);
      }
    });
  });

  it('is set back twice as far on the side further from the main path', () => {
    for (const dir of [East, South] as const) {
      const across = dir === East ? 0 : 2;
      for (const fartherBeyond of [false, true]) {
        const work = layBricks(maze, map, emptyDecor(maze), [
          { x: 0, y: 0, dir, fartherBeyond, found: false },
        ]);
        const taken = work.bricks.filter((brick) => brick.secret === 1);
        const [plug] = taken.filter((brick) => brick.plug);
        for (const brick of taken.filter((other) => !other.plug)) {
          // How far the bricks and the mortar are behind the wall's face.
          const depths = [
            brick.min[across] + brick.sink - tileStart(2),
            tileEnd(2) - brick.max[across] + brick.sink,
          ];
          const mortar = [
            plug.min[across] - tileStart(2),
            tileEnd(2) - plug.max[across],
          ];
          const [far, near] = fartherBeyond ? [1, 0] : [0, 1];
          expect(depths[near]).toBeGreaterThan(SECRET_DOOR_DEPTH / 2);
          expect(depths[near]).toBeLessThan(CORE_INSET);
          expect(depths[far]).toBeGreaterThan(
            SECRET_DOOR_DEPTH / 2 + SECRET_DOOR_EXTRA_DEPTH,
          );
          // Both faces still stand out of the mortar.
          expect(depths[near]).toBeLessThan(mortar[near]);
          expect(depths[far]).toBeLessThan(mortar[far]);
          expect(mortar[near]).toBeCloseTo(CORE_INSET);
          expect(mortar[far]).toBeCloseTo(CORE_INSET + SECRET_DOOR_EXTRA_DEPTH);
        }
      }
    }
  });
});
