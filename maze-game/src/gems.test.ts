import { describe, expect, it } from 'vitest';
import { generateMaze } from './carve';
import { floorAfterMove, generateBuilding, type Stairway } from './floors';
import {
  gemCountFor,
  placeGems,
  routeGemCount,
  SECONDS_PER_STEP,
} from './gems';
import { isPlaced, isShaft, type Maze } from './maze';
import { createRng } from './rng';
import { TORCH_GEM_BOOST, TORCH_START, torchRatesFor } from './torch';
import { Walks } from './walks';

const SEEDS = Array.from({ length: 12 }, (_, index) => `gems${index}`);

interface Board {
  readonly mazes: readonly Maze[];
  readonly gems: readonly ReadonlySet<number>[];
  readonly total: number;
  readonly walks: Walks;
  readonly route: readonly number[];
}

function board(size: number, floors: number, seed: string): Board {
  let mazes: readonly Maze[];
  let stairs: readonly Stairway[] = [];
  if (floors === 1) {
    mazes = [generateMaze(size, size, createRng(seed), 6)];
  } else {
    const building = generateBuilding(size, size, createRng(seed), 6);
    mazes = building.floors;
    stairs = building.stairs;
  }
  const total = gemCountFor(size, size, floors);
  const gems = placeGems(mazes, stairs, createRng(`${seed}:gems`), total);
  const walks = new Walks(mazes, (x, y, floor) =>
    floorAfterMove(stairs, x, y, floor),
  );
  const placeOf = (end: 'start' | 'exit'): number => {
    const floor = mazes.findIndex((maze) => isPlaced(maze[end]));
    return walks.place(floor, mazes[floor][end].x, mazes[floor][end].y);
  };
  const route = walks.route(placeOf('start'), placeOf('exit'));
  return { mazes, gems, total, walks, route };
}

const BOARDS = [
  [4, 2],
  [5, 1],
  [10, 1],
  [10, 2],
  [20, 2],
] as const;

/** For each step of the way out, how many gems are on it or beside it. */
function gemsAlong({ gems, walks, route }: Board): number[] {
  const hasGem = (place: number): boolean =>
    gems[walks.floorAt(place)].has(place % walks.cells);
  return route.map(
    (place) =>
      [
        place,
        ...walks.nextTo(place).filter((next) => !route.includes(next)),
      ].filter(hasGem).length,
  );
}

describe.each(BOARDS)('placeGems on %i cells a side, %i floors', (size, n) => {
  const boards = SEEDS.map((seed) => board(size, n, seed));

  it('places every gem, off the start and the stairways', () => {
    for (const { mazes, gems, total } of boards) {
      expect(gems.reduce((sum, floor) => sum + floor.size, 0)).toBe(total);
      mazes.forEach((maze, floor) => {
        for (const gem of gems[floor]) {
          const x = gem % size;
          const y = Math.floor(gem / size);
          expect(isShaft(maze, x, y)).toBe(false);
          expect(x === maze.start.x && y === maze.start.y).toBe(false);
        }
      });
    }
  });

  it('leaves no long part of the way out without a gem', () => {
    for (const one of boards) {
      const count = routeGemCount(
        one.mazes[0],
        n,
        one.route.length - 1,
        one.total,
      );
      const stretch = one.route.length / count;
      const along = gemsAlong(one);
      let since = 0;
      for (const found of along) {
        since = found > 0 ? 0 : since + 1;
        // From the start of one stretch to the end of the next.
        expect(since).toBeLessThanOrEqual(Math.ceil(stretch * 2));
      }
    }
  });

  it('keeps the torch bright for a steady player on the way out', () => {
    for (const one of boards) {
      const rates = torchRatesFor(size, size * n, one.total);
      let torch = TORCH_START;
      let sum = 0;
      gemsAlong(one).forEach((found, index) => {
        if (index > 0) {
          torch -= rates.perSecond * SECONDS_PER_STEP + rates.perNewCell;
        }
        // Into a cell beside the way and back again, at worst, for each.
        torch -= found * (rates.perSecond * SECONDS_PER_STEP * 2);
        torch -= found * rates.perNewCell;
        torch += found * TORCH_GEM_BOOST;
        expect(torch).toBeGreaterThan(TORCH_START - 1);
        sum += torch;
      });
      expect(sum / one.route.length).toBeGreaterThan(TORCH_START);
      expect(torch).toBeGreaterThan(TORCH_START);
    }
  });
});

describe('gemCountFor', () => {
  it('scales the gem count with the board', () => {
    expect(gemCountFor(2, 2)).toBe(1);
    expect(gemCountFor(10, 10)).toBe(8);
    expect(gemCountFor(40, 40)).toBe(40);
    expect(gemCountFor(1, 1)).toBe(0);
  });
});
