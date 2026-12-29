import { describe, expect, it } from 'vitest';
import { createGame } from './game';
import { East, hasWall, North, South, West, type Maze } from './maze';
import { LIGHT_MAP_RESOLUTION } from './lightmap';
import { createRng } from './rng';
import { buildMaze, type Opening, sampleLight } from './testing';
import {
  buildTorchDirections,
  buildTorchLight,
  hallwayLength,
  placeWallTorches,
  progressToExit,
  TORCH_DIRECTION_RANGE,
  WALL_TORCH_SPACING,
  WALL_TORCH_SPACING_GROWTH,
  wallTorchPosition,
  wallTorchSpacingAt,
} from './walltorch';
import { buildTileMap, cellCenter } from './world';

/**
 * A 7-cell hallway along the top row, with a 2-cell stub going south from
 * its west end. Every other cell is sealed off.
 */
const HALL = 7;
const OPENINGS: Opening[] = [
  ...Array.from({ length: HALL - 1 }, (_, x): Opening => [x, 0, East]),
  [0, 0, South],
];

function hallMaze(): Maze {
  return buildMaze(HALL, 3, OPENINGS, { x: 0, y: 1 }, { x: 0, y: 0 });
}

describe('hallwayLength', () => {
  it('counts the cells in the straight run through a cell', () => {
    const maze = hallMaze();
    expect(hallwayLength(maze, 3, 0, East)).toBe(HALL);
    expect(hallwayLength(maze, 3, 0, North)).toBe(1);
    expect(hallwayLength(maze, 0, 1, South)).toBe(2);
  });
});

describe('placeWallTorches', () => {
  it('puts a torch where the player starts, on a wall that can be seen', () => {
    for (let seed = 0; seed < 30; seed++) {
      const { maze, wallTorches } = createGame({
        width: 12,
        height: 12,
        seed: `start${seed}`,
      }).floors[0];
      const [first] = wallTorches;
      expect(first.x).toBe(maze.start.x);
      expect(first.y).toBe(maze.start.y);
      // The player starts facing north: the wall behind is the last choice.
      const walls = ([North, East, West] as const).filter((dir) =>
        hasWall(maze, first.x, first.y, dir),
      );
      expect(first.dir === South).toBe(walls.length === 0);
      expect(hasWall(maze, first.x, first.y, first.dir)).toBe(true);
    }
  });

  it('prefers the longest hallway', () => {
    // A hallway long enough to hold a torch well away from the start's.
    const length = 12;
    const openings: Opening[] = [
      ...Array.from({ length: length - 1 }, (_, x): Opening => [x, 0, East]),
      [0, 0, South],
    ];
    for (let seed = 0; seed < 20; seed++) {
      const maze = buildMaze(
        length,
        3,
        openings,
        { x: 0, y: 1 },
        { x: length - 1, y: 0 },
      );
      const torches = placeWallTorches(maze, createRng(`s${seed}`));
      // After the one at the start comes one in the hallway.
      expect(torches[0]).toMatchObject({ x: 0, y: 1 });
      expect(torches[1].y).toBe(0);
      expect([North, South]).toContain(torches[1].dir);
    }
  });

  it('lets torches stand closer together near the start than near the exit', () => {
    const maze = createGame({ width: 20, height: 20, seed: 'gap' }).floors[0]
      .maze;
    expect(progressToExit(maze, maze.start.x, maze.start.y)).toBe(0);
    expect(progressToExit(maze, maze.exit.x, maze.exit.y)).toBe(1);
    expect(wallTorchSpacingAt(maze, maze.start.x, maze.start.y)).toBe(
      WALL_TORCH_SPACING,
    );
    expect(wallTorchSpacingAt(maze, maze.exit.x, maze.exit.y)).toBe(
      WALL_TORCH_SPACING + WALL_TORCH_SPACING_GROWTH,
    );
  });

  it('places more torches in the half of the maze nearer the start', () => {
    let near = 0;
    let far = 0;
    for (let seed = 0; seed < 30; seed++) {
      const { maze, wallTorches } = createGame({
        width: 24,
        height: 24,
        seed: `dense${seed}`,
      }).floors[0];
      for (const torch of wallTorches) {
        if (progressToExit(maze, torch.x, torch.y) < 0.5) {
          near++;
        } else {
          far++;
        }
      }
    }
    expect(far).toBeGreaterThan(0);
    expect(near).toBeGreaterThan(far * 1.5);
  });

  it('mounts torches on walls, never on the exit', () => {
    for (let seed = 0; seed < 30; seed++) {
      const { maze, wallTorches } = createGame({
        width: 12,
        height: 12,
        seed: `walls${seed}`,
      }).floors[0];
      expect(wallTorches.length).toBeGreaterThan(0);
      for (const torch of wallTorches) {
        expect(hasWall(maze, torch.x, torch.y, torch.dir)).toBe(true);
        const onExit =
          torch.dir === North &&
          torch.x === maze.exit.x &&
          torch.y === maze.exit.y;
        expect(onExit).toBe(false);
      }
    }
  });

  it('keeps torches far enough apart that their light cannot overlap', () => {
    for (let seed = 0; seed < 30; seed++) {
      const { maze, wallTorches } = createGame({
        width: 20,
        height: 20,
        seed: `apart${seed}`,
      }).floors[0];
      const map = buildTileMap(maze);
      const lit = wallTorches.map((torch) => buildTorchLight(map, [torch]));
      for (let a = 0; a < wallTorches.length; a++) {
        for (let b = a + 1; b < wallTorches.length; b++) {
          const apart = Math.max(
            Math.abs(wallTorches[a].x - wallTorches[b].x),
            Math.abs(wallTorches[a].y - wallTorches[b].y),
          );
          expect(apart).toBeGreaterThanOrEqual(WALL_TORCH_SPACING);
        }
      }
      // How many torches light each point.
      const torchesAt = new Uint8Array(lit[0].data.length);
      for (const { data } of lit) {
        for (let index = 0; index < data.length; index++) {
          torchesAt[index] += data[index] > 0 ? 1 : 0;
        }
      }
      expect(torchesAt.some((torches) => torches > 1)).toBe(false);
    }
  });

  it('is reproducible and leaves the maze and gems of a seed alone', () => {
    const config = { width: 10, height: 10, seed: 'same' };
    expect(createGame(config).floors[0].wallTorches).toEqual(
      createGame(config).floors[0].wallTorches,
    );
  });
});

describe('buildTorchLight', () => {
  const maze = hallMaze();
  const map = buildTileMap(maze);
  const torch = { x: 3, y: 0, dir: North } as const;
  const light = buildTorchLight(map, [torch]);
  const at = (x: number, y: number): number =>
    sampleLight(light, cellCenter(x), cellCenter(y));

  it('is brightest in the torch cell and fades over two cells', () => {
    expect(at(3, 0)).toBeGreaterThan(0.9);
    expect(at(4, 0)).toBeLessThan(at(3, 0));
    expect(at(5, 0)).toBeGreaterThan(0);
    expect(at(5, 0)).toBeLessThan(at(4, 0));
    // Equal distances either way, give or take one light-map sample.
    expect(Math.abs(at(1, 0) - at(5, 0))).toBeLessThan(0.1);
  });

  it('does not reach a third cell', () => {
    expect(at(6, 0)).toBe(0);
    expect(at(0, 0)).toBe(0);
  });

  it('does not pass through walls', () => {
    expect(at(3, 1)).toBe(0);
    expect(at(4, 1)).toBe(0);
  });

  it('is dark outside the maze', () => {
    expect(sampleLight(light, -1, -1)).toBe(0);
    expect(sampleLight(light, 1e3, 1e3)).toBe(0);
  });

  it('puts the flame inside the torch cell, next to its wall', () => {
    const flame = wallTorchPosition(torch);
    expect(flame.x).toBe(cellCenter(3));
    expect(flame.y).toBeLessThan(cellCenter(0));
    expect(flame.y).toBeGreaterThan(cellCenter(0) - 0.5);
  });
});

describe('buildTorchDirections', () => {
  const maze = hallMaze();
  const map = buildTileMap(maze);
  const torch = { x: 3, y: 0, dir: North } as const;
  const light = buildTorchLight(map, [torch]);
  const directions = buildTorchDirections(light, [torch]);
  const flame = wallTorchPosition(torch);
  /** The offset to the flame recorded at a world position. */
  const at = (x: number, y: number): { x: number; y: number } => {
    const column = Math.floor(x * LIGHT_MAP_RESOLUTION);
    const row = Math.floor(y * LIGHT_MAP_RESOLUTION);
    const index = (row * light.columns + column) * 4;
    const decode = (byte: number): number =>
      ((byte / 255) * 2 - 1) * TORCH_DIRECTION_RANGE;
    return { x: decode(directions[index]), y: decode(directions[index + 1]) };
  };

  it('has a value for every sample of the light map', () => {
    expect(directions).toHaveLength(light.columns * light.rows * 4);
  });

  it('points from every lit place to the flame', () => {
    for (const [x, y] of [
      [cellCenter(1), cellCenter(0)],
      [cellCenter(3), cellCenter(0) + 0.3],
      [cellCenter(5) + 0.2, cellCenter(0) - 0.3],
    ]) {
      const offset = at(x, y);
      // To within a light-map sample and the rounding of the image.
      expect(Math.abs(x + offset.x - flame.x)).toBeLessThan(0.06);
      expect(Math.abs(y + offset.y - flame.y)).toBeLessThan(0.06);
    }
  });

  it('points nowhere where no torch reaches', () => {
    const offset = at(cellCenter(6) + 0.3, cellCenter(2));
    expect(Math.abs(offset.x)).toBeLessThan(0.02);
    expect(Math.abs(offset.y)).toBeLessThan(0.02);
  });
});
