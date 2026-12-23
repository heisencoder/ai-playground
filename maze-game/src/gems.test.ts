import { describe, expect, it } from 'vitest';
import { generateMaze } from './carve';
import { floorAfterMove, generateBuilding, type Stairway } from './floors';
import { gemsAlong, placeGems, SECONDS_PER_STEP } from './gems';
import { isPlaced, type Maze } from './maze';
import { createRng } from './rng';
import {
  clampTorch,
  TORCH_GEM_BOOST,
  TORCH_START,
  torchRatesFor,
} from './torch';
import { Walks } from './walks';
import { endsInView, type NearbyEnd } from './wayout';

const SEEDS = Array.from({ length: 12 }, (_, index) => `gems${index}`);

interface Board {
  readonly mazes: readonly Maze[];
  readonly gems: readonly ReadonlySet<number>[];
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
  const gems = placeGems(mazes, stairs, createRng(`${seed}:gems`));
  const walks = new Walks(mazes, (x, y, floor) =>
    floorAfterMove(stairs, x, y, floor),
  );
  const placeOf = (end: 'start' | 'exit'): number => {
    const floor = mazes.findIndex((maze) => isPlaced(maze[end]));
    return walks.place(floor, mazes[floor][end].x, mazes[floor][end].y);
  };
  const route = walks.route(placeOf('start'), placeOf('exit'));
  return { mazes, gems, walks, route };
}

const BOARDS = [
  [4, 2],
  [5, 1],
  [10, 1],
  [10, 2],
  [20, 2],
] as const;

/** The places of all gems of a board. */
function gemPlaces({ gems, walks }: Pick<Board, 'gems' | 'walks'>): number[] {
  return gems.flatMap((floor, index) =>
    [...floor].map((cell) => index * walks.cells + cell),
  );
}

/**
 * The torch of a player who explores depth first until every cell has been
 * walked, back out of each dead end, at a steady pace: the lowest it gets.
 */
function dimmestExploring({ gems, walks, route }: Board): number {
  const { perSecond, perNewCell } = torchRatesFor(walks.count);
  const left = new Set(gemPlaces({ gems, walks }));
  const visited = new Set([route[0]]);
  const trail = [route[0]];
  let torch = TORCH_START;
  let dimmest = torch;
  while (trail.length > 0) {
    const next = walks
      .nextTo(trail[trail.length - 1])
      .find((place) => !visited.has(place));
    torch -= perSecond * SECONDS_PER_STEP;
    if (next === undefined) {
      trail.pop();
    } else {
      torch -= perNewCell;
      trail.push(next);
      visited.add(next);
      torch += left.delete(next) ? TORCH_GEM_BOOST : 0;
    }
    torch = clampTorch(torch);
    dimmest = Math.min(dimmest, torch);
  }
  return dimmest;
}

/** The gems in view from the way out, and where the ways to them leave it. */
function gemsInView({ gems, walks, route }: Board): NearbyEnd[] {
  const places = gemPlaces({ gems, walks });
  return endsInView(walks.parentsFrom(route[0]), route, places);
}

describe.each(BOARDS)('placeGems on %i cells a side, %i floors', (size, n) => {
  const boards = SEEDS.map((seed) => board(size, n, seed));

  it('places gems only in dead ends, and none on the way out', () => {
    for (const { gems, walks, route } of boards) {
      const ends = new Set(walks.deadEnds());
      const places = gemPlaces({ gems, walks });
      expect(places.length).toBeGreaterThan(0);
      for (const place of places) {
        expect(ends.has(place)).toBe(true);
        expect(route.includes(place)).toBe(false);
      }
    }
  });

  it('puts as many as are needed in view of the way out, if it can', () => {
    for (const one of boards) {
      const { walks, route } = one;
      const possible = endsInView(
        walks.parentsFrom(route[0]),
        route,
        walks.deadEnds(),
      ).length;
      const needed = gemsAlong(route.length - 1, torchRatesFor(walks.count));
      expect(gemsInView(one).length).toBeGreaterThanOrEqual(
        Math.min(possible, needed),
      );
    }
  });

  it('has as many gems for each cell off the way out, if it can', () => {
    for (const one of boards) {
      const { walks, route } = one;
      const rates = torchRatesFor(walks.count);
      const room = walks.deadEnds().filter((end) => !route.includes(end));
      const needed = gemsAlong(walks.count - route.length, rates);
      const inView = gemsInView(one).length;
      expect(gemPlaces(one).length).toBeGreaterThanOrEqual(
        Math.min(room.length, needed),
      );
      expect(gemPlaces(one).length).toBeLessThanOrEqual(needed + inView);
    }
  });

  it('keeps a player who explores every dead end out of the dark', () => {
    for (const one of boards) {
      expect(dimmestExploring(one)).toBeGreaterThan(1);
    }
  });

  it('nearly always keeps the torch bright on the way out', () => {
    let bright = 0;
    for (const one of boards) {
      const { walks, route } = one;
      const { perSecond, perNewCell } = torchRatesFor(walks.count);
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

describe('gemsAlong', () => {
  it('makes up for the light lost at a steady pace', () => {
    const rates = torchRatesFor(800);
    const loss = rates.perSecond * SECONDS_PER_STEP + rates.perNewCell;
    const gems = gemsAlong(100, rates);
    expect(gems * TORCH_GEM_BOOST).toBeGreaterThanOrEqual(200 * loss);
    expect(gemsAlong(0, rates)).toBe(0);
  });
});
