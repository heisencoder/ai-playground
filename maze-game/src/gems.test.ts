import { describe, expect, it } from 'vitest';
import { generateMaze } from './carve';
import { compassReach, keyCount, placeChests } from './chests';
import { floorAfterMove, generateBuilding, type Stairway } from './floors';
import { gemsAlong, gemsElsewhere, pickRubies, placeGems } from './gems';
import { isPlaced, type Maze } from './maze';
import { createRng, randomInt, type Rng } from './rng';
import {
  boostOf,
  clampTorch,
  GEM_BOOST,
  lowestTorch,
  paceFor,
  TORCH_START,
  torchRatesFor,
} from './torch';
import { Walks } from './walks';
import { endsInView, medianWayOut, type NearbyEnd } from './wayout';

const SEEDS = Array.from({ length: 12 }, (_, index) => `gems${index}`);

interface Board {
  readonly mazes: readonly Maze[];
  readonly gems: readonly ReadonlySet<number>[];
  /** The places of the rubies. */
  readonly rubies: ReadonlySet<number>;
  /** The places of the chests, which have no gems. */
  readonly chests: ReadonlySet<number>;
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
  const walks = new Walks(mazes, (x, y, floor) =>
    floorAfterMove(stairs, x, y, floor),
  );
  const placeOf = (end: 'start' | 'exit'): number => {
    const floor = mazes.findIndex((maze) => isPlaced(maze[end]));
    return walks.place(floor, mazes[floor][end].x, mazes[floor][end].y);
  };
  const route = walks.route(placeOf('start'), placeOf('exit'));
  const chests = new Set(
    placeChests(
      walks,
      route,
      floors,
      keyCount(size),
      compassReach(size, medianWayOut(size, size, floors, 6)),
      createRng(`${seed}:chests`),
    ).map(({ place }) => place),
  );
  const placed = placeGems(mazes, stairs, createRng(`${seed}:gems`), chests);
  const gems = placed.map(({ all }) => all);
  const rubies = new Set(
    gemPlaces({ gems: placed.map((floor) => floor.rubies), walks }),
  );
  return { mazes, gems, rubies, chests, walks, route };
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

/** The range that all the gems of a board add. */
function boostOn(one: Board): number {
  return boostOf(gemPlaces(one).length, one.rubies.size);
}

/** The range that the gem in a place adds. */
function boostAt({ rubies }: Board, place: number): number {
  return rubies.has(place) ? GEM_BOOST.ruby : GEM_BOOST.sapphire;
}

/**
 * How far the torch lights, step by step, for a player who explores depth
 * first at a steady pace, turning at random, until the exit is found.
 */
function torchWhileExploring(one: Board, rng: Rng): number[] {
  const { walks, route } = one;
  const left = new Set(gemPlaces(one));
  const [{ width, height }] = one.mazes;
  const pace = paceFor(width, height);
  const { perSecond, perNewCell } = torchRatesFor(
    walks.count,
    boostOn(one),
    pace,
  );
  const exit = route[route.length - 1];
  const visited = new Set([route[0]]);
  const trail = [route[0]];
  const ranges: number[] = [];
  let torch = TORCH_START;
  while (trail[trail.length - 1] !== exit) {
    const nexts = walks
      .nextTo(trail[trail.length - 1])
      .filter((place) => !visited.has(place));
    torch -= perSecond * pace;
    if (nexts.length === 0) {
      trail.pop();
    } else {
      const next = nexts[randomInt(rng, nexts.length)];
      trail.push(next);
      visited.add(next);
      torch = clampTorch(torch - perNewCell, lowestTorch(visited.size - 1));
      torch = clampTorch(torch + (left.delete(next) ? boostAt(one, next) : 0));
    }
    torch = clampTorch(torch, lowestTorch(visited.size - 1));
    ranges.push(torch);
  }
  return ranges;
}

/** The gems in view from the way out, and where the ways to them leave it. */
function gemsInView({ gems, walks, route }: Board): NearbyEnd[] {
  const places = gemPlaces({ gems, walks });
  return endsInView(walks.parentsFrom(route[0]), route, places);
}

describe.each(BOARDS)('placeGems on %i cells a side, %i floors', (size, n) => {
  const boards = SEEDS.map((seed) => board(size, n, seed));
  const pace = paceFor(size, size);

  it('places gems only in dead ends without a chest, off the way out', () => {
    for (const { gems, chests, walks, route } of boards) {
      const ends = new Set(walks.deadEnds());
      const places = gemPlaces({ gems, walks });
      expect(places.length).toBeGreaterThan(0);
      for (const place of places) {
        expect(ends.has(place)).toBe(true);
        expect(route.includes(place)).toBe(false);
        expect(chests.has(place)).toBe(false);
      }
    }
  });

  it('puts as many as are needed in view of the way out, if it can', () => {
    for (const one of boards) {
      const { chests, walks, route } = one;
      const possible = endsInView(
        walks.parentsFrom(route[0]),
        route,
        walks.deadEnds().filter((end) => !chests.has(end)),
      ).length;
      const needed = gemsAlong(route.length - 1, walks.count);
      expect(gemsInView(one).length).toBeGreaterThanOrEqual(
        Math.min(possible, needed),
      );
    }
  });

  it('fills the dead ends off the way out, up to the most for a board', () => {
    for (const one of boards) {
      const { chests, walks, route } = one;
      const room = walks
        .deadEnds()
        .filter((end) => !route.includes(end) && !chests.has(end));
      const inView = gemsInView(one).length;
      const needed = gemsElsewhere(walks.count - route.length, pace, 0);
      expect(gemPlaces(one).length).toBeGreaterThanOrEqual(
        Math.min(room.length, needed),
      );
      expect(gemPlaces(one).length).toBeLessThanOrEqual(needed + inView);
    }
  });

  it('usually keeps the torch above its first range on the way out', () => {
    let bright = 0;
    for (const one of boards) {
      const { walks, route } = one;
      const { perSecond, perNewCell } = torchRatesFor(
        walks.count,
        boostOn(one),
        pace,
      );
      const stepsTo = walks.from(route[0]);
      const inView = gemsInView(one);
      let torch = TORCH_START;
      let explored = 0;
      let sum = 0;
      route.forEach((_, index) => {
        if (index > 0) {
          explored += 1;
          torch -= perSecond * pace + perNewCell;
        }
        for (const { place, at } of inView) {
          if (at === index) {
            // There and back again.
            const steps = stepsTo[place] - at;
            explored += steps;
            torch -= steps * (2 * perSecond * pace + perNewCell);
            torch = clampTorch(torch, lowestTorch(explored));
            torch = clampTorch(torch + boostAt(one, place));
          }
        }
        torch = clampTorch(torch, lowestTorch(explored));
        sum += torch;
      });
      bright += sum / route.length > TORCH_START ? 1 : 0;
    }
    // Over 150 mazes it was 98% to 100%, by board; a dozen vary more.
    expect(bright / boards.length).toBeGreaterThanOrEqual(0.8);
  });
});

describe('the torch of a player who explores', () => {
  it.each([
    [10, 60, 0],
    [20, 30, 0.05],
    [30, 14, 0.05],
  ])(
    'is about half bright on average, and near its lowest now and then, on %i cells a side',
    (size, count, leastDark) => {
      const ranges = Array.from({ length: count }, (_, index) => {
        const one = board(size, 2, `explore${index}`);
        return Array.from({ length: 4 }, (__, run) =>
          torchWhileExploring(one, createRng(`${index}:${run}`)),
        );
      }).flat(2);
      const average = ranges.reduce((sum, range) => sum + range, 0);
      expect(average / ranges.length).toBeGreaterThan(4.5);
      expect(average / ranges.length).toBeLessThan(6.5);
      const dark = ranges.filter((range) => range < 2).length / ranges.length;
      expect(dark).toBeGreaterThanOrEqual(leastDark);
      expect(dark).toBeLessThan(0.2);
    },
  );
});

describe('gems in view of a wrong way', () => {
  it.each([
    [20, 2],
    [30, 2],
  ])(
    'are about as many as on the way out, on %i cells a side, %i floors',
    (size, floors) => {
      const right = { gems: 0, steps: 0 };
      const wrong = { gems: 0, steps: 0 };
      for (let index = 0; index < 6; index++) {
        const one = board(size, floors, `wrong${index}`);
        const { walks, route } = one;
        const places = gemPlaces(one);
        const parents = walks.parentsFrom(route[0]);
        right.gems += gemsInView(one).length;
        right.steps += route.length;
        for (const end of walks.deadEnds()) {
          // The part of the way to a dead end that is off the way out.
          const way = walks
            .route(route[0], end)
            .filter((place) => !route.includes(place));
          if (way.length >= 10) {
            wrong.gems += endsInView(parents, way, places).length;
            wrong.gems += places.includes(end) ? 1 : 0;
            wrong.steps += way.length;
          }
        }
      }
      const ratio = wrong.gems / wrong.steps / (right.gems / right.steps);
      expect(ratio).toBeGreaterThan(0.65);
      expect(ratio).toBeLessThan(1.35);
    },
  );
});

describe('paceFor', () => {
  it('is quicker on larger boards, and even beyond those measured', () => {
    expect(paceFor(4, 4)).toBe(2);
    expect(paceFor(10, 10)).toBe(2);
    expect(paceFor(15, 15)).toBeCloseTo(1.5);
    expect(paceFor(20, 20)).toBe(1);
    expect(paceFor(30, 30)).toBeCloseTo(0.7);
    expect(paceFor(40, 40)).toBe(0.7);
  });
});

describe('pickRubies', () => {
  const list = Array.from({ length: 200 }, (_, index) => index);

  it('makes a tenth of the gems rubies, spread through the list', () => {
    const rubies = pickRubies(list, createRng('rubies'));
    expect(new Set(rubies).size).toBe(20);
    expect(rubies.filter((gem) => gem < 100)).toHaveLength(10);
  });

  it('makes at least one a ruby, if there are any gems', () => {
    expect(pickRubies(list.slice(0, 3), createRng('few'))).toHaveLength(1);
    expect(pickRubies([], createRng('none'))).toEqual([]);
  });
});

describe('gemsElsewhere', () => {
  it('grows with the maze, up to a most for the board', () => {
    expect(gemsElsewhere(100, 1, 5)).toBe(13);
    expect(gemsElsewhere(3000, 0.7, 10)).toBe(190);
  });

  it('is less at a quicker pace, but no more at a slower one', () => {
    expect(gemsElsewhere(100, 0.7, 5)).toBe(9);
    expect(gemsElsewhere(100, 2, 5)).toBe(13);
  });
});

describe('gemsAlong', () => {
  it('grows with the passages, and less on the largest boards', () => {
    expect(gemsAlong(0, 200)).toBe(0);
    expect(gemsAlong(100, 200)).toBe(18);
    expect(gemsAlong(200, 200)).toBe(35);
    expect(gemsAlong(3200, 3200)).toBe(80);
  });
});
