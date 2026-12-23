import { describe, expect, it } from 'vitest';
import { generateMaze } from './carve';
import { floorAfterMove, generateBuilding, type Stairway } from './floors';
import {
  gemCountFor,
  placeGems,
  routeGemCount,
  SECONDS_PER_STEP,
} from './gems';
import { isPlaced, type Maze } from './maze';
import { createRng } from './rng';
import { TORCH_GEM_BOOST, TORCH_START, torchRatesFor } from './torch';
import { Walks } from './walks';
import { endsInView, type NearbyEnd } from './wayout';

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

/** The gems in view from the way out, and where the ways to them leave it. */
function gemsInView({ gems, walks, route }: Board): NearbyEnd[] {
  const places = gems.flatMap((floor, index) =>
    [...floor].map((cell) => index * walks.cells + cell),
  );
  return endsInView(walks.parentsFrom(route[0]), route, places);
}

describe.each(BOARDS)('placeGems on %i cells a side, %i floors', (size, n) => {
  const boards = SEEDS.map((seed) => board(size, n, seed));

  it('places gems only in dead ends, and none on the way out', () => {
    for (const { gems, total, walks, route } of boards) {
      const ends = new Set(walks.deadEnds());
      const places = gems.flatMap((floor, index) =>
        [...floor].map((cell) => index * walks.cells + cell),
      );
      const room = [...ends].filter((place) => !route.includes(place)).length;
      expect(places).toHaveLength(Math.min(total, room));
      for (const place of places) {
        expect(ends.has(place)).toBe(true);
        expect(route.includes(place)).toBe(false);
      }
    }
  });

  it('puts as many as are needed in view of the way out, if it can', () => {
    for (const one of boards) {
      const { mazes, total, walks, route } = one;
      const possible = endsInView(
        walks.parentsFrom(route[0]),
        route,
        walks.deadEnds(),
      ).length;
      const needed = routeGemCount(mazes[0], n, route.length - 1, total);
      expect(gemsInView(one).length).toBeGreaterThanOrEqual(
        Math.min(possible, needed),
      );
    }
  });

  it('nearly always keeps the torch bright on the way out', () => {
    let bright = 0;
    for (const one of boards) {
      const { walks, route, total } = one;
      const { perSecond, perNewCell } = torchRatesFor(size, size * n, total);
      const stepsTo = walks.from(route[0]);
      const inView = gemsInView(one);
      let torch = TORCH_START;
      let sum = 0;
      route.forEach((_, index) => {
        torch -= index > 0 ? perSecond * SECONDS_PER_STEP + perNewCell : 0;
        for (const { place, at } of inView) {
          if (at === index) {
            // There and back again.
            const steps = stepsTo[place] - at;
            torch -= steps * (2 * perSecond * SECONDS_PER_STEP + perNewCell);
            torch += TORCH_GEM_BOOST;
          }
        }
        sum += torch;
      });
      bright += sum / route.length > TORCH_START ? 1 : 0;
    }
    expect(bright / boards.length).toBeGreaterThanOrEqual(0.75);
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
