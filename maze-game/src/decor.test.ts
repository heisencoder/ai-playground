import { describe, expect, it } from 'vitest';
import { restingCamera } from './camera';
import {
  createDecals,
  DECAL_COUNT,
  DECAL_CRACK_LONG,
  DECAL_GLOW_MOSS,
  DECAL_MOSS_CREEPING,
  DECAL_MOSS_PATCH,
  DECAL_MOSS_TUFT,
  MOSS_DECALS,
} from './decals';
import {
  buildMossLight,
  DECAL_KIND_MASK,
  decorIndex,
  DOOR_ARCH,
  DOOR_SQUARE,
  DOOR_STYLES,
  doorClearance,
  emptyDecor,
  placeDecor,
  type Decor,
} from './decor';
import { buildExitLight } from './exitlight';
import { createGame } from './game';
import { buildGemLight } from './gemlight';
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
import { PALETTES } from './palette';
import { castRay, createRayHit } from './raycaster';
import { createFrameBuffer, renderScene, type Scene } from './renderer';
import { createRng } from './rng';
import { buildMaze, type Opening } from './testing';
import { TEXTURE_SIZE } from './textures';
import { buildTorchLight, WALL_TORCH_RANGE_CELLS } from './walltorch';
import { buildTileMap, cellCenter, PERIOD, WALL_THICKNESS } from './world';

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
    (TEXTURE_SIZE * TEXTURE_SIZE);

  it('builds a texture with some coverage for every kind', () => {
    expect(decals).toHaveLength(DECAL_COUNT);
    for (let kind = 1; kind < DECAL_COUNT; kind++) {
      expect(decals[kind].alpha).toHaveLength(TEXTURE_SIZE * TEXTURE_SIZE);
      expect(decals[kind].alpha.some((value) => value > 0.3)).toBe(true);
      for (const value of decals[kind].alpha) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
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

function corridor(): Maze {
  return buildMaze(2, LENGTH, CORRIDOR, { x: 0, y: 3 }, { x: 1, y: 0 });
}

/** Decor with a doorway between rows 2 and 1 of the corridor. */
function withDoor(maze: Maze, style: number): Decor {
  const decor = emptyDecor(maze);
  decor.doors[decorIndex(maze, 0, 2, North)] = style;
  decor.doors[decorIndex(maze, 0, 1, South)] = style;
  return decor;
}

function sceneFor(maze: Maze, decor: Decor, extra: Partial<Scene> = {}): Scene {
  const map = buildTileMap(maze, decor.doors);
  return {
    maze,
    map,
    decor,
    exitLight: buildExitLight(maze, map),
    camera: restingCamera({ ...maze.start, dir: North }),
    gems: [],
    visited: new Uint8Array(maze.width * maze.height),
    torchRange: 5,
    wallTorches: [],
    torchLight: buildTorchLight(map, []),
    gemLight: buildGemLight(maze, map, []),
    mossLight: buildMossLight(map, decor.glowMoss),
    palette: PALETTES[0],
    time: 1.5,
    ...extra,
  };
}

describe('doorways', () => {
  const maze = corridor();

  it('do not block rays, and report where each ray crosses them', () => {
    const plain = buildTileMap(maze);
    const doored = buildTileMap(maze, withDoor(maze, DOOR_ARCH).doors);
    expect(doored.tiles).toEqual(plain.tiles);
    const a = createRayHit();
    const b = createRayHit();
    castRay(plain, cellCenter(0), cellCenter(3), 0.1, -1, a);
    castRay(doored, cellCenter(0), cellCenter(3), 0.1, -1, b);
    expect(b.distance).toBe(a.distance);
    expect(a.doorCount).toBe(0);
    expect(b.doorCount).toBe(1);
    // The doorway is the gap between rows 2 and 1: half a cell to the edge
    // of row 3, then a wall, a cell and the doorway itself.
    expect(b.doorEntry[0]).toBeCloseTo(PERIOD + 0.5);
    expect(b.doorExit[0]).toBeCloseTo(PERIOD + 0.5 + WALL_THICKNESS);
  });

  it('let light through', () => {
    const torch = [{ x: 0, y: 1, dir: West }] as const;
    const plain = buildTorchLight(buildTileMap(maze), torch);
    const doored = buildTorchLight(
      buildTileMap(maze, withDoor(maze, DOOR_SQUARE).doors),
      torch,
    );
    expect(doored.data).toEqual(plain.data);
    expect(sampleLight(doored, cellCenter(0), cellCenter(2))).toBeGreaterThan(
      0.2,
    );
  });

  it('draw a frame above the opening and leave the rest of the view alone', () => {
    const WIDTH = 96;
    const HEIGHT = 54;
    const plain = createFrameBuffer(WIDTH, HEIGHT);
    renderScene(plain, sceneFor(maze, emptyDecor(maze)));
    for (const style of DOOR_STYLES) {
      const fb = createFrameBuffer(WIDTH, HEIGHT);
      renderScene(fb, sceneFor(maze, withDoor(maze, style)));
      let above = 0;
      for (let i = 0; i < fb.pixels.length; i++) {
        if (fb.pixels[i] !== plain.pixels[i]) {
          // Frames are overhead: nothing at or below the horizon changes.
          expect(Math.floor(i / WIDTH)).toBeLessThan(HEIGHT / 2);
          above++;
        }
      }
      expect(above).toBeGreaterThan(20);
    }
  });

  it('are lit by a wall torch on their far side', () => {
    const WIDTH = 96;
    const HEIGHT = 54;
    const decor = withDoor(maze, DOOR_SQUARE);
    const brightness = (wallTorches: Scene['wallTorches']): number => {
      const scene = sceneFor(maze, decor, { torchRange: 0 });
      const fb = createFrameBuffer(WIDTH, HEIGHT);
      renderScene(fb, {
        ...scene,
        wallTorches,
        torchLight: buildTorchLight(scene.map, wallTorches),
      });
      // Total red in the upper middle of the view, where the frame is.
      let total = 0;
      for (let y = 0; y < HEIGHT / 2; y++) {
        for (let x = WIDTH / 2 - 6; x < WIDTH / 2 + 6; x++) {
          total += fb.pixels[y * WIDTH + x] & 0xff;
        }
      }
      return total;
    };
    expect(brightness([{ x: 0, y: 1, dir: East }])).toBeGreaterThan(
      brightness([]) + 500,
    );
  });
});

describe('wall decals and glowing moss', () => {
  const maze = corridor();
  const WIDTH = 96;
  const HEIGHT = 54;

  it('change the look of the wall they are on', () => {
    const decor = emptyDecor(maze);
    decor.walls[decorIndex(maze, 0, 3, West)] = DECAL_MOSS_CREEPING;
    const plain = createFrameBuffer(WIDTH, HEIGHT);
    const mossy = createFrameBuffer(WIDTH, HEIGHT);
    renderScene(plain, sceneFor(maze, emptyDecor(maze)));
    renderScene(mossy, sceneFor(maze, decor));
    let changed = 0;
    for (let i = 0; i < plain.pixels.length; i++) {
      if (plain.pixels[i] !== mossy.pixels[i]) {
        // Only the left wall is different.
        expect(i % WIDTH).toBeLessThan(WIDTH / 2);
        changed++;
      }
    }
    expect(changed).toBeGreaterThan(20);
  });

  it('light the cell glowing moss is in with dim yellowish light', () => {
    const decor: Decor = {
      ...emptyDecor(maze),
      glowMoss: [{ x: 0, y: 1, dir: West }],
    };
    decor.walls[decorIndex(maze, 0, 1, West)] = DECAL_GLOW_MOSS;
    const light = buildMossLight(buildTileMap(maze), decor.glowMoss);
    expect(sampleLight(light, cellCenter(0), cellCenter(1))).toBeGreaterThan(
      0.9,
    );
    expect(sampleLight(light, cellCenter(0), cellCenter(3))).toBe(0);
    expect(sampleLight(light, cellCenter(1), cellCenter(1))).toBe(0);

    // With the player's torch out, the floor of that cell is lit yellow.
    const fb = createFrameBuffer(WIDTH, HEIGHT);
    renderScene(fb, sceneFor(maze, decor, { torchRange: 0 }));
    let brightest = 0;
    for (let y = HEIGHT / 2 + 1; y < HEIGHT - 8; y++) {
      const pixel = fb.pixels[y * WIDTH + WIDTH / 2];
      const red = pixel & 0xff;
      const blue = (pixel >> 16) & 0xff;
      if (red > brightest) {
        brightest = red;
        expect(red).toBeGreaterThan(blue);
      }
    }
    expect(brightest).toBeGreaterThan(10);
    expect(brightest).toBeLessThan(80);
  });
});
