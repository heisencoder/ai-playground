import { describe, expect, it } from 'vitest';
import { generateMaze } from './carve';
import {
  floorAfterMove,
  generateBuilding,
  regionsOf,
  type Building,
} from './floors';
import { East, isPlaced, isShaft, type Maze } from './maze';
import { createRng } from './rng';
import { buildMaze, shortestPathLength } from './testing';
import { chooseEnds, WAY_OUT_PERCENTILE, Walks } from './walks';

const SEEDS = Array.from({ length: 10 }, (_, index) => `walks${index}`);

/** The share of `values` that are less than `value`. */
function shareBelow(values: readonly number[], value: number): number {
  return values.filter((other) => other < value).length / values.length;
}

/** Steps between every start and exit that a maze could have had. */
function allWaysOut(maze: Maze): number[] {
  const steps: number[] = [];
  for (let from = 0; from < maze.width; from++) {
    for (let to = 0; to < maze.width; to++) {
      const start = { x: from, y: maze.height - 1 };
      steps.push(shortestPathLength(maze, start, { x: to, y: 0 }));
    }
  }
  return steps;
}

function walksOf({ floors, stairs }: Building): Walks {
  return new Walks(floors, (x, y, floor) =>
    floorAfterMove(stairs, x, y, floor),
  );
}

describe('Walks', () => {
  const maze = buildMaze(
    3,
    1,
    [
      [0, 0, East],
      [1, 0, East],
    ],
    { x: 0, y: 0 },
    { x: 2, y: 0 },
  );

  it('finds the route between two places, both included', () => {
    const walks = new Walks([maze]);
    expect(walks.route(0, 2)).toEqual([0, 1, 2]);
    expect(walks.route(1, 1)).toEqual([1]);
    expect(walks.nextTo(1).sort()).toEqual([0, 2]);
  });

  it('finds no route where there is none', () => {
    const closed = buildMaze(2, 1, [], { x: 0, y: 0 }, { x: 1, y: 0 });
    expect(new Walks([closed]).route(0, 1)).toEqual([]);
  });

  it('numbers the places of all floors', () => {
    const walks = new Walks([maze, maze]);
    const place = walks.place(1, 2, 0);
    expect(walks.floorAt(place)).toBe(1);
    expect(walks.cellAt(place)).toEqual({ x: 2, y: 0 });
  });
});

describe('chooseEnds', () => {
  it('puts the exit of a maze farther than most from the start', () => {
    for (const seed of SEEDS) {
      const maze = generateMaze(10, 10, createRng(seed), 6);
      const wayOut = shortestPathLength(maze, maze.start, maze.exit);
      expect(shareBelow(allWaysOut(maze), wayOut)).toBeGreaterThanOrEqual(
        WAY_OUT_PERCENTILE,
      );
    }
  });

  it('does so on two floors, among the ways that take a stairway', () => {
    const size = 8;
    for (const seed of SEEDS) {
      const building = generateBuilding(size, size, createRng(seed), 6);
      const walks = walksOf(building);
      const regions = regionsOf(building);
      const inRow = (y: number): number[] =>
        building.floors.flatMap((maze, floor) =>
          Array.from({ length: size }, (_, x) => x)
            .filter((x) => !isShaft(maze, x, y))
            .map((x) => walks.place(floor, x, y)),
        );
      const all = inRow(size - 1).flatMap((start) => {
        const steps = walks.from(start);
        return inRow(0)
          .filter((exit) => regions[start] !== regions[exit])
          .map((exit) => steps[exit]);
      });
      const placeOf = (end: 'start' | 'exit'): number => {
        const floor = building.floors.findIndex((maze) => isPlaced(maze[end]));
        const { x, y } = building.floors[floor][end];
        return walks.place(floor, x, y);
      };
      const wayOut = walks.from(placeOf('start'))[placeOf('exit')];
      expect(shareBelow(all, wayOut)).toBeGreaterThanOrEqual(
        WAY_OUT_PERCENTILE,
      );
    }
  });

  it('settles for the farthest when no pair is farther than most', () => {
    const maze = buildMaze(
      2,
      1,
      [[0, 0, East]],
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    );
    const walks = new Walks([maze]);
    expect(chooseEnds(walks, [0], [1], () => 0)).toEqual({ start: 0, exit: 1 });
    expect(() =>
      chooseEnds(
        walks,
        [0],
        [1],
        () => 0,
        () => false,
      ),
    ).toThrow(RangeError);
  });
});
