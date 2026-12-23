import { describe, expect, it } from 'vitest';
import {
  deadEnds,
  DIRECTIONS,
  DX,
  DY,
  East,
  generateMaze,
  hasWall,
  inBounds,
  isExitMove,
  North,
  opposite,
  rotate,
  South,
  West,
  type Maze,
} from './maze';
import { createRng } from './rng';
import { shortestPathLength } from './testing';

function countOpenEdges(maze: Maze): number {
  let open = 0;
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      for (const dir of [East, South] as const) {
        if (!hasWall(maze, x, y, dir)) {
          open++;
        }
      }
    }
  }
  return open;
}

const SIZES: [number, number][] = [
  [1, 1],
  [2, 2],
  [10, 10],
  [7, 13],
  [40, 40],
];

describe('generateMaze', () => {
  it.each(SIZES)('builds a perfect %ix%i maze', (width, height) => {
    const maze = generateMaze(width, height, createRng('perfect'));
    // A spanning tree has exactly cells - 1 edges and reaches every cell.
    expect(countOpenEdges(maze)).toBe(width * height - 1);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        expect(
          shortestPathLength(maze, maze.start, { x, y }),
        ).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('keeps walls consistent between neighbors and closes the border', () => {
    const maze = generateMaze(12, 9, createRng('walls'));
    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        for (const dir of DIRECTIONS) {
          const nx = x + DX[dir];
          const ny = y + DY[dir];
          if (inBounds(maze, nx, ny)) {
            expect(hasWall(maze, x, y, dir)).toBe(
              hasWall(maze, nx, ny, opposite(dir)),
            );
          } else {
            expect(hasWall(maze, x, y, dir)).toBe(true);
          }
        }
      }
    }
  });

  it('starts on the bottom row and exits on the top row', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const maze = generateMaze(10, 10, createRng(seed));
      expect(maze.start.y).toBe(9);
      expect(maze.exit.y).toBe(0);
      expect(inBounds(maze, maze.start.x, maze.start.y)).toBe(true);
      expect(inBounds(maze, maze.exit.x, maze.exit.y)).toBe(true);
    }
  });

  it('is deterministic for a seed and varies between seeds', () => {
    const a = generateMaze(10, 10, createRng('same'));
    const b = generateMaze(10, 10, createRng('same'));
    const c = generateMaze(10, 10, createRng('other'));
    expect(a).toEqual(b);
    expect([...a.walls]).not.toEqual([...c.walls]);
  });

  it('rejects invalid sizes', () => {
    expect(() => generateMaze(0, 5, createRng('x'))).toThrow(RangeError);
    expect(() => generateMaze(3.5, 5, createRng('x'))).toThrow(RangeError);
  });
});

describe('maze helpers', () => {
  it('rotates and reverses directions', () => {
    expect(rotate(North, 1)).toBe(East);
    expect(rotate(North, -1)).toBe(West);
    expect(rotate(West, 1)).toBe(North);
    expect(rotate(East, 6)).toBe(West);
    expect(opposite(North)).toBe(South);
    expect(opposite(East)).toBe(West);
  });

  it('only treats north from the exit cell as the way out', () => {
    const maze = generateMaze(6, 6, createRng('exit'));
    const { x, y } = maze.exit;
    expect(isExitMove(maze, x, y, North)).toBe(true);
    expect(isExitMove(maze, x, y, South)).toBe(false);
    expect(isExitMove(maze, x, y + 1, North)).toBe(false);
  });

  it('finds dead ends', () => {
    const maze = generateMaze(8, 8, createRng('dead'));
    const ends = deadEnds(maze);
    expect(ends.length).toBeGreaterThan(0);
    for (const { x, y } of ends) {
      const walls = DIRECTIONS.filter((dir) => hasWall(maze, x, y, dir));
      expect(walls).toHaveLength(3);
    }
  });

  it('measures path length', () => {
    const maze = generateMaze(5, 5, createRng('path'));
    expect(shortestPathLength(maze, maze.start, maze.start)).toBe(0);
    expect(
      shortestPathLength(maze, maze.start, maze.exit),
    ).toBeGreaterThanOrEqual(4);
  });
});
