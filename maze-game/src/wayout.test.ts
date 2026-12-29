import { describe, expect, it } from 'vitest';
import { generateMaze } from './carve';
import { floorAfterMove, generateBuilding } from './floors';
import { East, isPlaced, North, type Maze } from './maze';
import { createRng } from './rng';
import { buildMaze, shortestPathLength } from './testing';
import { Walks } from './walks';
import {
  CARVE_ATTEMPTS,
  carveFitting,
  chooseEnds,
  endsInView,
  LONGEST_WAY_OUT,
  medianWayOut,
  type Ends,
} from './wayout';

const RUNS = 60;

/** A corridor of a length, with the start and the exit at its ends. */
function corridor(length: number): Walks {
  const openings = Array.from(
    { length: length - 1 },
    (_, x) => [x, 0, East] as const,
  );
  const maze = buildMaze(
    length,
    1,
    openings,
    { x: 0, y: 0 },
    { x: length - 1, y: 0 },
  );
  return new Walks([maze]);
}

/** Steps on the way out of a maze on one floor or two. */
function wayOut(size: number, floors: number, seed: string): number {
  const maxPath = 6;
  if (floors === 1) {
    const maze = generateMaze(size, size, createRng(seed), maxPath);
    return shortestPathLength(maze, maze.start, maze.exit);
  }
  const building = generateBuilding(size, size, createRng(seed), maxPath);
  const walks = new Walks(building.floors, (x, y, floor) =>
    floorAfterMove(building.stairs, x, y, floor),
  );
  const placeOf = (end: 'start' | 'exit'): number => {
    const floor = building.floors.findIndex((maze) => isPlaced(maze[end]));
    const { x, y } = building.floors[floor][end];
    return walks.place(floor, x, y);
  };
  return walks.from(placeOf('start'))[placeOf('exit')];
}

describe('medianWayOut', () => {
  it('gives the measured values', () => {
    expect(medianWayOut(10, 10, 1, 6)).toBeCloseTo(27);
    expect(medianWayOut(10, 10, 2, 6)).toBeCloseTo(45);
    expect(medianWayOut(40, 40, 2, 100)).toBeCloseTo(560);
  });

  it('grows with the size and the longest passage, in between as well', () => {
    for (const floors of [1, 2]) {
      for (let size = 7; size < 40; size++) {
        expect(medianWayOut(size + 1, size + 1, floors, 6)).toBeGreaterThan(
          medianWayOut(size, size, floors, 6),
        );
      }
      for (let maxPath = 1; maxPath < 100; maxPath++) {
        expect(medianWayOut(20, 20, floors, maxPath + 1)).toBeGreaterThan(
          medianWayOut(20, 20, floors, maxPath),
        );
      }
    }
  });

  it('does not change with passages longer than any that matter', () => {
    expect(medianWayOut(20, 20, 1, Infinity)).toBe(
      medianWayOut(20, 20, 1, 100),
    );
  });

  it('is defined for boards smaller and larger than those measured', () => {
    expect(medianWayOut(2, 2, 1, 6)).toBeCloseTo(3);
    expect(medianWayOut(80, 80, 1, 6)).toBeCloseTo(2 * 179);
  });
});

describe('the way out of a maze', () => {
  it.each([
    [6, 1],
    [10, 1],
    [10, 2],
    [17, 1],
  ])(
    'is nearly always close to the median, on %i cells a side, %i floors',
    (size, floors) => {
      const median = medianWayOut(size, size, floors, 6);
      let close = 0;
      for (let i = 0; i < RUNS; i++) {
        const steps = wayOut(size, floors, `way${i}`);
        // A step to spare on either side, for the short ones.
        if (steps >= median - 1 && steps <= median * LONGEST_WAY_OUT + 1) {
          close++;
        }
      }
      expect(close / RUNS).toBeGreaterThan(0.85);
    },
  );
});

describe('chooseEnds', () => {
  const walks = corridor(30);
  const exits = Array.from({ length: 29 }, (_, index) => index + 1);
  const choose = (
    median: number,
    from: readonly number[],
    seed = 'ends',
  ): Ends => chooseEnds(walks, [0], from, median, createRng(seed));

  it('picks a way from the median to a tenth longer', () => {
    for (let i = 0; i < RUNS; i++) {
      const { exit, off, fits } = choose(20, exits, `pick${i}`);
      expect(exit).toBeGreaterThanOrEqual(20);
      expect(exit).toBeLessThanOrEqual(22);
      expect(off).toBe(0);
      expect(fits).toBe(true);
    }
  });

  it('picks the closest when none is', () => {
    expect(choose(20, [3, 19, 25])).toMatchObject({ exit: 19, fits: true });
    expect(choose(20, [3, 24])).toMatchObject({ exit: 24, fits: true });
  });

  it('says when a maze is too short or too long', () => {
    expect(choose(20, [3, 17]).fits).toBe(false);
    expect(choose(20, [3, 18]).fits).toBe(true);
    expect(choose(20, [24, 29]).fits).toBe(true);
    expect(choose(20, [25, 29]).fits).toBe(false);
  });

  it('leaves out pairs that are not allowed', () => {
    const only = (_: number, exit: number): boolean => exit === 5;
    const rng = createRng('allowed');
    expect(chooseEnds(walks, [0], exits, 20, rng, only).exit).toBe(5);
    expect(() => chooseEnds(walks, [0], exits, 20, rng, () => false)).toThrow(
      RangeError,
    );
  });
});

describe('carveFitting', () => {
  /** Carves mazes that turn out as given, and counts them. */
  function carver(
    results: readonly { off: number; fits: boolean; settled?: boolean }[],
  ): {
    count: () => number;
    off: number;
  } {
    let count = 0;
    const { ends } = carveFitting(() => {
      const { settled = true, ...ends } = results[count++];
      return { ends, settled };
    });
    return { count: () => count, off: ends.off };
  }

  it('carves once when the first maze fits', () => {
    expect(carver([{ off: 3, fits: true }]).count()).toBe(1);
  });

  it('carves again until one fits', () => {
    const run = carver([
      { off: 5, fits: false },
      { off: 9, fits: true },
    ]);
    expect(run.count()).toBe(2);
    expect(run.off).toBe(9);
  });

  it('carves on past the usual attempts until one has no dead area', () => {
    const run = carver([
      { off: 0, fits: true, settled: false },
      { off: 1, fits: true, settled: false },
      { off: 2, fits: false, settled: false },
      { off: 8, fits: false },
    ]);
    expect(run.count()).toBe(4);
    expect(run.off).toBe(8);
  });

  it('uses the closest when none of them fits', () => {
    const run = carver([
      { off: 7, fits: false },
      { off: 4, fits: false },
      { off: 6, fits: false },
    ]);
    expect(run.count()).toBe(CARVE_ATTEMPTS);
    expect(run.off).toBe(4);
  });
});

describe('endsInView', () => {
  /**
   * The way out runs up the left side. From its bottom cell a passage runs
   * east, straight for `straight` cells and then north for `bent`.
   */
  function inView(straight: number, bent: number): number {
    const width = 6;
    const height = 5;
    const maze: Maze = buildMaze(
      width,
      height,
      [
        ...[4, 3, 2, 1].map((y) => [0, y, North] as const),
        ...Array.from({ length: straight }, (_, x) => [x, 4, East] as const),
        ...Array.from(
          { length: bent },
          (_, step) => [straight, 4 - step, North] as const,
        ),
      ],
      { x: 0, y: 4 },
      { x: 0, y: 0 },
    );
    const walks = new Walks([maze]);
    const start = walks.place(0, 0, 4);
    const route = walks.route(start, walks.place(0, 0, 0));
    const end = walks.place(0, straight, 4 - bent);
    return endsInView(walks.parentsFrom(start), route, [end, ...route]).length;
  }

  it('sees a dead end straight ahead, however far', () => {
    expect(inView(1, 0)).toBe(1);
    expect(inView(5, 0)).toBe(1);
  });

  it('sees the glow of a gem just around a corner, but no farther', () => {
    expect(inView(1, 1)).toBe(1);
    expect(inView(4, 1)).toBe(1);
    expect(inView(1, 2)).toBe(0);
    expect(inView(3, 2)).toBe(0);
  });
});
