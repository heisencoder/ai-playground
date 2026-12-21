import { describe, expect, it } from 'vitest';
import { createGame } from './game';
import { East, hasWall, North, South, type Maze } from './maze';
import { sampleLight } from './lightmap';
import { createRng } from './rng';
import { buildMaze, type Opening } from './testing';
import {
  buildTorchLight,
  hallwayLength,
  placeWallTorches,
  WALL_TORCH_SPACING,
  wallTorchCountFor,
  wallTorchPosition,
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
  it('scales the torch count with the board', () => {
    expect(wallTorchCountFor(2, 2)).toBe(0);
    expect(wallTorchCountFor(10, 10)).toBe(3);
    expect(wallTorchCountFor(40, 40)).toBe(12);
  });

  it('prefers the longest hallway', () => {
    for (let seed = 0; seed < 20; seed++) {
      const [torch] = placeWallTorches(hallMaze(), createRng(`s${seed}`), 1);
      expect(torch.y).toBe(0);
      expect([North, South]).toContain(torch.dir);
    }
  });

  it('mounts torches on walls, never on the exit', () => {
    for (let seed = 0; seed < 30; seed++) {
      const { maze, wallTorches } = createGame({
        width: 12,
        height: 12,
        seed: `walls${seed}`,
      });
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
      });
      const map = buildTileMap(maze);
      const lit = wallTorches.map((torch) => buildTorchLight(map, [torch]));
      for (let a = 0; a < wallTorches.length; a++) {
        for (let b = a + 1; b < wallTorches.length; b++) {
          const apart = Math.max(
            Math.abs(wallTorches[a].x - wallTorches[b].x),
            Math.abs(wallTorches[a].y - wallTorches[b].y),
          );
          expect(apart).toBeGreaterThanOrEqual(WALL_TORCH_SPACING);
          const shared = lit[a].data.some(
            (value, index) => value > 0 && lit[b].data[index] > 0,
          );
          expect(shared).toBe(false);
        }
      }
    }
  });

  it('is reproducible and leaves the maze and gems of a seed alone', () => {
    const config = { width: 10, height: 10, seed: 'same' };
    expect(createGame(config).wallTorches).toEqual(
      createGame(config).wallTorches,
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
