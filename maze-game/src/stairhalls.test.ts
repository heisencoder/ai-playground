import { describe, expect, it } from 'vitest';
import { floorAfterMove, landingsOf } from './floors';
import { createGame, type GameState } from './game';
import {
  East,
  hasWall,
  isShaft,
  NOWHERE,
  South,
  West,
  type Maze,
} from './maze';
import { createRng } from './rng';
import type { Room } from './rooms';
import {
  hallwayLength,
  lengthenHalls,
  missingSteps,
  roomsBesideHalls,
  shortestHallway,
  wantedHalls,
} from './stairhalls';
import { buildMaze, type Opening } from './testing';
import { Walks } from './walks';

const WIDTH = 6;
const HEIGHT = 3;
const STAIR = { x: 0, y: 0, dir: East } as const;

const walksOf = (mazes: readonly Maze[]): Walks =>
  new Walks(mazes, (x, y, floor) => floorAfterMove([STAIR], x, y, floor));

/** One passage back and forth through the rows below the top one. */
function snake(): Opening[] {
  const row = (y: number): Opening[] =>
    Array.from({ length: WIDTH - 1 }, (_, x) => [x, y, East] as const);
  return [...row(1), [WIDTH - 1, 1, South], ...row(2)];
}

/**
 * Two floors with one stairway, from the top left to the right along the
 * top row. Its upper landing opens on a snake; two cells at the right of
 * the top row hang on that. Its lower landing has one cell next to it.
 */
function building(lower: readonly Opening[]): Maze[] {
  const stairs: Opening[] = [
    [0, 0, East],
    [1, 0, East],
    [2, 0, East],
  ];
  const upper: Opening[] = [
    [0, 0, East],
    [1, 0, East],
    [0, 0, South],
    ...snake(),
    [3, 0, South],
    [3, 0, East],
    [4, 0, East],
  ];
  const shaft = new Uint8Array(WIDTH * HEIGHT);
  shaft[1] = 1;
  shaft[2] = 1;
  return [upper, [...stairs.slice(1), ...lower]].map((openings) => ({
    ...buildMaze(WIDTH, HEIGHT, openings, NOWHERE, NOWHERE),
    shaft,
  }));
}

/** Openings between places, a stairway counted as one of its cells. */
function countWays(walks: Walks): { places: number; ways: number } {
  let places = 0;
  let ways = 0;
  const steps = walks.from(walks.place(0, 0, 0));
  steps.forEach((step, place) => {
    if (step >= 0) {
      places++;
      ways += walks.nextTo(place).length;
    }
  });
  return { places, ways: ways / 2 };
}

function hallsOf({ floors, stairs }: GameState): number[] {
  const mazes = floors.map(({ maze }) => maze);
  const walks = new Walks(mazes, (x, y, floor) =>
    floorAfterMove(stairs, x, y, floor),
  );
  return landingsOf(stairs, walks).map((landing) =>
    hallwayLength(mazes, walks, landing),
  );
}

describe('hallwayLength', () => {
  it('counts the steps from a landing without its stairway', () => {
    const mazes = building([[3, 0, East]]);
    const walks = walksOf(mazes);
    const [top, bottom] = landingsOf([STAIR], walks);
    expect(hallwayLength(mazes, walks, bottom)).toBe(1);
    // Down one, five along, down one and five back.
    expect(hallwayLength(mazes, walks, top)).toBe(12);
  });
});

describe('wantedHalls', () => {
  it('wants 5 to 10 steps, and 3 on small boards', () => {
    const landings = Array.from({ length: 300 }, (_, i) => i);
    const lengths = (size: number): number[] =>
      wantedHalls(landings, size, createRng('halls')).map((h) => h.length);
    expect([...new Set(lengths(10))].sort((a, b) => a - b)).toEqual([
      5, 6, 7, 8, 9, 10,
    ]);
    expect(new Set(lengths(9))).toEqual(new Set([3]));
  });
});

describe('lengthenHalls', () => {
  /**
   * Two stairways side by side, down from the left edge: the lower landing
   * of the first is walled in, that of the second opens on all the rest.
   */
  function pocket(): { mazes: Maze[]; walks: Walks; landings: number[] } {
    const stairs = [
      { x: 0, y: 0, dir: East },
      { x: 0, y: 2, dir: East },
    ] as const;
    const shaft = new Uint8Array(WIDTH * HEIGHT);
    const through: Opening[] = [];
    for (const { y } of stairs) {
      shaft[y * WIDTH + 1] = 1;
      shaft[y * WIDTH + 2] = 1;
      through.push([1, y, East]);
    }
    const upper: Opening[] = [
      ...through,
      [0, 0, East],
      [0, 2, East],
      [0, 0, South],
      [0, 1, South],
      ...[0, 1, 2, 3, 4].map((x) => [x, 1, East] as const),
      [3, 0, South],
      [4, 0, South],
      [5, 0, South],
      [3, 1, South],
      [4, 1, South],
      [5, 1, South],
    ];
    const lower: Opening[] = [
      ...through,
      [2, 0, East],
      [2, 2, East],
      [3, 2, East],
      [4, 2, East],
      [5, 1, South],
      [5, 0, South],
      [4, 0, East],
      [4, 0, South],
      ...[0, 1, 2].map((x) => [x, 1, East] as const),
      [3, 1, East],
      [0, 0, South],
      [0, 1, South],
    ];
    const mazes = [upper, lower].map((openings) => ({
      ...buildMaze(WIDTH, HEIGHT, openings, NOWHERE, NOWHERE),
      shaft,
    }));
    const walks = new Walks(mazes, (x, y, floor) =>
      floorAfterMove(stairs, x, y, floor),
    );
    return { mazes, walks, landings: landingsOf(stairs, walks) };
  }

  it('joins a landing with nothing around it to a passage nearby', () => {
    const { mazes, walks, landings } = pocket();
    const before = countWays(walks);
    expect(before.ways).toBe(before.places - 1);
    expect(hallwayLength(mazes, walks, landings[1])).toBe(0);
    const halls = landings.map((landing) => ({ landing, length: 3 }));

    lengthenHalls(mazes, walks, halls, createRng('pocket'));

    expect(missingSteps(mazes, walks, halls)).toBe(0);
    // Still all in one piece, with one route between any two places.
    expect(countWays(walks)).toEqual(before);
  });

  it('leaves a maze alone whose hallways are long enough', () => {
    const { mazes, walks, landings } = pocket();
    const before = mazes.map((maze) => Uint8Array.from(maze.walls));
    const halls = landings.map((landing) => ({ landing, length: 0 }));
    lengthenHalls(mazes, walks, halls, createRng('pocket'));
    expect(mazes.map((maze) => maze.walls)).toEqual(before);
  });

  it('leaves a maze as it was where no move helps', () => {
    // With a single stairway there is no other way around to make use of.
    const mazes = building([
      [0, 0, South],
      [3, 0, East],
      [4, 0, East],
      [5, 0, South],
      ...snake(),
    ]);
    const before = mazes.map((maze) => Uint8Array.from(maze.walls));
    const walks = walksOf(mazes);
    const halls = landingsOf([STAIR], walks).map((landing) => ({
      landing,
      length: 100,
    }));
    lengthenHalls(mazes, walks, halls, createRng('stuck'));
    expect(mazes.map((maze) => maze.walls)).toEqual(before);
  });
});

describe('roomsBesideHalls', () => {
  it('leaves out a room that would cut a hallway short', () => {
    // The hallway from the lower landing goes around three cells and ends.
    const mazes = building([
      [3, 0, East],
      [4, 0, South],
      [3, 1, East],
    ]);
    const landings = landingsOf([STAIR], walksOf(mazes));
    const cutting: Room = { x: 3, y: 0, chandelier: false };
    const harmless: Room = { x: 4, y: 1, chandelier: false };
    expect(shortestHallway(HEIGHT)).toBe(3);
    expect(
      roomsBesideHalls(mazes, [[harmless], [cutting]], landings, walksOf),
    ).toEqual([[harmless], []]);
  });
});

describe('the hallways of a game', () => {
  it.each([
    [10, 60],
    [20, 8],
  ])('are at least five steps long at size %i', (size, count) => {
    for (let seed = 0; seed < count; seed++) {
      const game = createGame({
        width: size,
        height: size,
        seed: `halls-${seed}`,
        floors: 2,
      });
      expect(Math.min(...hallsOf(game)), `seed ${seed}`).toBeGreaterThanOrEqual(
        shortestHallway(size),
      );
      // The stairways themselves are still walled in at the sides.
      for (const { maze } of game.floors) {
        for (const { x, y, dir } of game.stairs) {
          const side = dir === East || dir === West ? South : East;
          const inX = x + (dir === East ? 1 : dir === West ? -1 : 0);
          const inY = y + (side === East ? (dir === South ? 1 : -1) : 0);
          expect(isShaft(maze, inX, inY)).toBe(true);
          expect(hasWall(maze, inX, inY, side)).toBe(true);
        }
      }
    }
  });
});
