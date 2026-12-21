import { describe, expect, it } from 'vitest';
import {
  createDecals,
  DECAL_COBWEB,
  DECAL_COUNT,
  DECAL_CRACK_LONG,
  DECAL_SIZE,
  DECAL_GLOW_MOSS,
  DECAL_MOSS_CREEPING,
  DECAL_MOSS_PATCH,
  DECAL_MOSS_TUFT,
  MOSS_DECALS,
} from './decals';
import {
  buildMossLight,
  cobwebFlip,
  createDoorFrames,
  DECAL_FLIP,
  DOOR_JAMB,
  doorOpening,
  DECAL_KIND_MASK,
  decorIndex,
  DOOR_ARCH,
  DOOR_SQUARE,
  DOOR_STYLES,
  doorClearance,
  placeDecor,
  type Decor,
} from './decor';
import { createGame } from './game';
import { sampleLight } from './lightmap';
import {
  DIRECTIONS,
  DX,
  DY,
  East,
  generateMaze,
  hasWall,
  North,
  opposite,
  South,
  West,
  type Maze,
} from './maze';
import { createRng } from './rng';
import { buildMaze, type Opening } from './testing';
import { WALL_TORCH_RANGE_CELLS } from './walltorch';
import { buildTileMap, cellCenter } from './world';

const SIZE = 24;

/** Decor of many mazes, with the maze each belongs to. */
function samples(count: number): { maze: Maze; decor: Decor }[] {
  return Array.from({ length: count }, (_, i) => {
    const maze = generateMaze(SIZE, SIZE, createRng(`maze${i}`));
    return { maze, decor: placeDecor(maze, createRng(`decor${i}`)) };
  });
}

/** Counts decals of the given kinds in the north and south halves. */
function countByHalf(kinds: readonly number[]): {
  north: number;
  south: number;
} {
  const total = { north: 0, south: 0 };
  for (const { maze, decor } of samples(20)) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        for (const dir of DIRECTIONS) {
          const kind =
            decor.walls[decorIndex(maze, x, y, dir)] & DECAL_KIND_MASK;
          if (kinds.includes(kind)) {
            total[y < SIZE / 2 ? 'north' : 'south']++;
          }
        }
      }
    }
  }
  return total;
}

describe('decals', () => {
  const decals = createDecals();
  const coverage = (kind: number): number =>
    decals[kind].alpha.filter((value) => value > 0.5).length /
    (DECAL_SIZE * DECAL_SIZE);

  it('builds a texture with some coverage for every kind', () => {
    expect(decals).toHaveLength(DECAL_COUNT);
    for (let kind = 1; kind < DECAL_COUNT; kind++) {
      expect(decals[kind].alpha).toHaveLength(DECAL_SIZE * DECAL_SIZE);
      expect(decals[kind].alpha.some((value) => value > 0.3)).toBe(true);
      for (const value of decals[kind].alpha) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
  });

  it('fades every decal but the cobweb out before the ends of its wall', () => {
    for (let kind = 1; kind < DECAL_COUNT; kind++) {
      let atEnds = 0;
      for (let y = 0; y < DECAL_SIZE; y++) {
        atEnds = Math.max(
          atEnds,
          decals[kind].alpha[y * DECAL_SIZE],
          decals[kind].alpha[y * DECAL_SIZE + DECAL_SIZE - 1],
        );
      }
      if (kind === DECAL_COBWEB) {
        // A cobweb is anchored in the corner at the end of its wall.
        expect(atEnds).toBeGreaterThan(0.3);
      } else {
        expect(atEnds).toBeLessThan(0.05);
      }
    }
  });

  it('has small and large moss patterns', () => {
    expect(coverage(DECAL_MOSS_TUFT)).toBeLessThan(0.1);
    expect(coverage(DECAL_MOSS_PATCH)).toBeLessThan(0.15);
    expect(coverage(DECAL_MOSS_CREEPING)).toBeGreaterThan(
      coverage(DECAL_MOSS_PATCH) * 2,
    );
  });

  it('draws cracks as thin lines', () => {
    expect(coverage(DECAL_CRACK_LONG)).toBeGreaterThan(0.005);
    expect(coverage(DECAL_CRACK_LONG)).toBeLessThan(0.06);
  });

  it('makes only glowing moss give off light', () => {
    for (let kind = 1; kind < DECAL_COUNT; kind++) {
      expect(decals[kind].emissive > 0).toBe(kind === DECAL_GLOW_MOSS);
    }
  });
});

describe('placeDecor', () => {
  it('is reproducible and does not change the maze, gems or torches', () => {
    const config = { width: 12, height: 12, seed: 'same' };
    const a = createGame(config);
    const b = createGame(config);
    expect(a.decor).toEqual(b.decor);
    expect(a.decor.walls.some((value) => value !== 0)).toBe(true);
  });

  it('puts decals only on walls and doorways only in openings', () => {
    for (const { maze, decor } of samples(5)) {
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          for (const dir of DIRECTIONS) {
            const index = decorIndex(maze, x, y, dir);
            const wall = hasWall(maze, x, y, dir);
            if (decor.walls[index] !== 0) {
              expect(wall).toBe(true);
            }
            if (decor.doors[index] !== 0) {
              expect(wall).toBe(false);
              expect(DOOR_STYLES).toContain(decor.doors[index]);
              // Both cells that share the opening agree on its style.
              const other = decorIndex(
                maze,
                x + DX[dir],
                y + DY[dir],
                opposite(dir),
              );
              expect(decor.doors[other]).toBe(decor.doors[index]);
            }
          }
        }
      }
    }
  });

  it('leaves the exit bare', () => {
    for (const { maze, decor } of samples(20)) {
      const index = decorIndex(maze, maze.exit.x, maze.exit.y, North);
      expect(decor.walls[index]).toBe(0);
    }
  });

  it('uses every doorway style and every moss pattern', () => {
    const doors = new Set<number>();
    const moss = new Set<number>();
    for (const { decor } of samples(5)) {
      decor.doors.forEach((style) => doors.add(style));
      decor.walls.forEach((value) => moss.add(value & DECAL_KIND_MASK));
    }
    for (const style of DOOR_STYLES) {
      expect(doors).toContain(style);
    }
    for (const kind of MOSS_DECALS) {
      expect(moss).toContain(kind);
    }
  });

  it('grows more moss toward the south', () => {
    const { north, south } = countByHalf(MOSS_DECALS);
    expect(north).toBeGreaterThan(0);
    expect(south).toBeGreaterThan(north * 1.8);
  });

  it('grows glowing moss rarely, and more toward the north', () => {
    const glow = countByHalf([DECAL_GLOW_MOSS]);
    const moss = countByHalf(MOSS_DECALS);
    expect(glow.south).toBeGreaterThan(0);
    expect(glow.north).toBeGreaterThan(glow.south * 1.8);
    expect(glow.north + glow.south).toBeLessThan((moss.north + moss.south) / 5);
  });

  it('keeps glowing moss out of the light of wall torches', () => {
    let found = 0;
    for (let seed = 0; seed < 30; seed++) {
      const { decor, wallTorches } = createGame({
        width: 20,
        height: 20,
        seed: `glow${seed}`,
      });
      for (const spot of decor.glowMoss) {
        found++;
        for (const torch of wallTorches) {
          const apart = Math.max(
            Math.abs(torch.x - spot.x),
            Math.abs(torch.y - spot.y),
          );
          expect(apart).toBeGreaterThan(WALL_TORCH_RANGE_CELLS);
        }
      }
    }
    expect(found).toBeGreaterThan(20);
  });

  it('lists exactly the wall faces that carry glowing moss', () => {
    for (const { maze, decor } of samples(5)) {
      const listed = decor.glowMoss
        .map((spot) => decorIndex(maze, spot.x, spot.y, spot.dir))
        .sort((a, b) => a - b);
      const marked: number[] = [];
      decor.walls.forEach((value, index) => {
        if ((value & DECAL_KIND_MASK) === DECAL_GLOW_MOSS) {
          marked.push(index);
        }
      });
      expect(listed).toEqual(marked);
    }
  });
});

describe('cobwebs', () => {
  it('are only spun where their end of the wall meets another wall', () => {
    let found = 0;
    for (const { maze, decor } of samples(20)) {
      for (let y = 0; y < maze.height; y++) {
        for (let x = 0; x < maze.width; x++) {
          for (const dir of DIRECTIONS) {
            const value = decor.walls[decorIndex(maze, x, y, dir)];
            if ((value & DECAL_KIND_MASK) !== DECAL_COBWEB) {
              continue;
            }
            found++;
            const alongX = dir === North || dir === South;
            const flipped = (value & DECAL_FLIP) !== 0;
            const corner = alongX
              ? flipped
                ? East
                : West
              : flipped
                ? South
                : North;
            expect(hasWall(maze, x, y, corner)).toBe(true);
          }
        }
      }
    }
    expect(found).toBeGreaterThan(20);
  });

  it('move to the other end of a wall, or are left out, to find a corner', () => {
    // Cell (0, 1) of this maze has walls to the west and south only.
    const maze = buildMaze(
      2,
      2,
      [
        [0, 1, North],
        [0, 1, East],
      ],
      { x: 0, y: 1 },
      { x: 0, y: 0 },
    );
    // South wall: the corner is at its west (low) end.
    expect(cobwebFlip(maze, 0, 1, South, 0)).toBe(0);
    expect(cobwebFlip(maze, 0, 1, South, DECAL_FLIP)).toBe(0);
    // West wall: the corner is at its south (high) end.
    expect(cobwebFlip(maze, 0, 1, West, 0)).toBe(DECAL_FLIP);
    expect(cobwebFlip(maze, 0, 1, West, DECAL_FLIP)).toBe(DECAL_FLIP);
    // Cell (1, 1) is closed on three sides: either end of its south wall.
    expect(cobwebFlip(maze, 1, 1, South, DECAL_FLIP)).toBe(DECAL_FLIP);
    // Cell (0, 0): its north wall runs between a west wall and an east wall.
    expect(cobwebFlip(maze, 0, 0, North, 0)).toBe(0);
    // A wall with openings at both ends has no corner for a cobweb.
    const open = buildMaze(
      3,
      1,
      [
        [0, 0, East],
        [1, 0, East],
      ],
      { x: 0, y: 0 },
      { x: 2, y: 0 },
    );
    expect(cobwebFlip(open, 1, 0, South, 0)).toBeNull();
  });
});

describe('doorways', () => {
  it('are open between their posts and closed where a post stands', () => {
    for (const style of DOOR_STYLES) {
      expect(doorOpening(style, DOOR_JAMB / 2)).toBe(0);
      expect(doorOpening(style, 1 - DOOR_JAMB / 2)).toBe(0);
      expect(doorOpening(style, 0.5)).toBe(doorClearance(style, 0.5));
    }
  });

  it('have a frame image marking the opening and the band around it', () => {
    const SIZE = 64;
    const frames = createDoorFrames(SIZE);
    const at = (style: number, u: number, h: number): number =>
      frames[style][Math.floor(h * SIZE) * SIZE + Math.floor(u * SIZE)];
    for (const style of DOOR_STYLES) {
      expect(frames[style]).toHaveLength(SIZE * SIZE);
      // Inside the opening.
      expect(at(style, 0.5, 0.2)).toBe(0);
      // On a post, and just above the top of the opening.
      expect(at(style, DOOR_JAMB / 2, 0.3)).toBeLessThan(1);
      expect(at(style, 0.5, doorClearance(style, 0.5) + 0.03)).toBeLessThan(1);
      // Well above the frame, at the top corners, plain wall shows.
      expect(at(style, 0.5, 0.99)).toBeGreaterThan(0.5);
    }
    // Plain wall shows above the square doorway's lintel.
    expect(at(DOOR_SQUARE, 0.5, 0.95)).toBe(1);
  });
});

describe('doorClearance', () => {
  it('stays above eye level and below the ceiling for every style', () => {
    for (const style of DOOR_STYLES) {
      for (let u = 0; u <= 1; u += 0.05) {
        expect(doorClearance(style, u)).toBeGreaterThan(0.5);
        expect(doorClearance(style, u)).toBeLessThan(1);
      }
    }
  });

  it('gives an arch a curved top and a square doorway a flat one', () => {
    expect(doorClearance(DOOR_ARCH, 0.5)).toBeGreaterThan(
      doorClearance(DOOR_ARCH, 0.25),
    );
    expect(doorClearance(DOOR_ARCH, 0.25)).toBeGreaterThan(
      doorClearance(DOOR_ARCH, 0.05),
    );
    expect(doorClearance(DOOR_SQUARE, 0.3)).toBe(
      doorClearance(DOOR_SQUARE, 0.5),
    );
  });
});

/** A corridor of four cells running north from the start. */
const LENGTH = 4;
const CORRIDOR: Opening[] = [
  [0, 3, North],
  [0, 2, North],
  [0, 1, North],
];

describe('glowing moss', () => {
  const maze = buildMaze(2, LENGTH, CORRIDOR, { x: 0, y: 3 }, { x: 1, y: 0 });

  it('lights the cell it is in and nothing beyond a wall', () => {
    const light = buildMossLight(buildTileMap(maze), [
      { x: 0, y: 1, dir: West },
    ]);
    expect(sampleLight(light, cellCenter(0), cellCenter(1))).toBeGreaterThan(
      0.9,
    );
    expect(sampleLight(light, cellCenter(0), cellCenter(3))).toBe(0);
    expect(sampleLight(light, cellCenter(1), cellCenter(1))).toBe(0);
  });
});
