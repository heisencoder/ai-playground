import { describe, expect, it } from 'vitest';
import {
  CHEST_LID_SHARE,
  chestIn,
  compassReach,
  itemRise,
  keyCount,
  lidOpening,
  placeChests,
} from './chests';
import { floorAfterMove } from './floors';
import { createGame, type GameState } from './game';
import { DIRECTIONS, East, hasWall, isPlaced, South } from './maze';
import { createRng } from './rng';
import { secretDoorAt } from './secretdoors';
import { buildMaze } from './testing';
import { Walks } from './walks';

const SEEDS = Array.from({ length: 6 }, (_, index) => `chest${index}`);
const NOWHERE = { x: -1, y: -1 };

function walksOf({ floors, stairs }: GameState): Walks {
  return new Walks(
    floors.map(({ maze }) => maze),
    (x, y, floor) => floorAfterMove(stairs, x, y, floor),
  );
}

describe('keyCount', () => {
  it('is a tenth of the size, rounded', () => {
    expect([4, 5, 10, 14, 15, 20, 40].map(keyCount)).toEqual([
      0, 1, 1, 1, 2, 2, 4,
    ]);
  });
});

describe('placeChests', () => {
  /** A main path of 9 cells with side passages of 1 to 4 cells off it. */
  function comb(): Walks {
    const openings = Array.from({ length: 8 }, (_, x) => [x, 0, East] as const);
    const teeth = [2, 1, 4, 3].flatMap((length, index) =>
      Array.from({ length }, (_, y) => [2 * index + 1, y, South] as const),
    );
    return new Walks([
      buildMaze(9, 5, [...openings, ...teeth], NOWHERE, NOWHERE),
    ]);
  }
  const route = Array.from({ length: 9 }, (_, x) => x);
  const endOf = (tooth: number, length: number): number =>
    length * 9 + 2 * tooth + 1;

  it('puts the map farthest from the main path, then spreads the keys', () => {
    // Only the first side passage ends within 3 steps of the start.
    const chests = placeChests(comb(), route, 1, 1, 3, createRng('a'));
    expect(chests).toEqual([
      { place: endOf(2, 4), item: 'map' },
      { place: endOf(0, 2), item: 'compass' },
      { place: endOf(3, 3), item: 'key' },
    ]);
  });

  it('puts the compass anywhere within reach of the start', () => {
    // The ends are 3, 4, 9 and 10 steps away. The map takes the third.
    const placesOf = (reach: number): Set<number> =>
      new Set(
        Array.from(
          { length: 20 },
          (_, seed) =>
            placeChests(comb(), route, 1, 0, reach, createRng(`${seed}`))[1]
              .place,
        ),
      );
    expect(placesOf(4)).toEqual(new Set([endOf(0, 2), endOf(1, 1)]));
    // With none in reach, it is in the nearest.
    expect(placesOf(2)).toEqual(new Set([endOf(0, 2)]));
  });

  it('leaves a dead end for a gem', () => {
    const chests = placeChests(comb(), route, 1, 9, 3, createRng('a'));
    expect(chests).toHaveLength(3);
  });
});

describe('compassReach', () => {
  it('is half the median way out on small boards, a quarter on large', () => {
    expect([4, 10, 20, 30, 40].map((size) => compassReach(size, 80))).toEqual([
      40, 40, 30, 20, 20,
    ]);
  });
});

describe('chestIn', () => {
  it('faces the way in', () => {
    const maze = buildMaze(2, 1, [[0, 0, East]], NOWHERE, NOWHERE);
    expect(chestIn(maze, 0, 'key')).toMatchObject({ x: 0, y: 0, dir: East });
  });
});

describe('the chests of a game', () => {
  it.each([
    [10, 1],
    [10, 2],
    [20, 2],
  ])('on %i cells a side, %i floors', (size, floors) => {
    for (const seed of SEEDS) {
      const state = createGame({ width: size, height: size, seed, floors });
      const walks = walksOf(state);
      const ends = new Set(walks.deadEnds());
      const items = state.floors.flatMap(({ chests }) =>
        chests.map(({ item }) => item),
      );
      const count = (kind: string): number =>
        items.filter((item) => item === kind).length;
      expect(count('compass')).toBe(1);
      expect(count('key')).toBe(size / 10);
      state.floors.forEach((floor, index) => {
        const { maze, chests, gems, secrets } = floor;
        expect(chests.filter(({ item }) => item === 'map')).toHaveLength(1);
        for (const { x, y, dir, opened } of chests) {
          expect(opened).toBe(false);
          expect(ends.has(walks.place(index, x, y))).toBe(true);
          expect(gems.has(y * maze.width + x)).toBe(false);
          expect(hasWall(maze, x, y, dir)).toBe(false);
          for (const side of DIRECTIONS) {
            expect(secretDoorAt(secrets, x, y, side)).toBe(-1);
          }
        }
      });
    }
  });

  it('are not on the main path', () => {
    const [seed] = SEEDS;
    const state = createGame({ width: 10, height: 10, seed });
    const [{ maze, chests }] = state.floors;
    expect(isPlaced(maze.start)).toBe(true);
    const walks = walksOf(state);
    const route = walks.route(
      walks.place(0, maze.start.x, maze.start.y),
      walks.place(0, maze.exit.x, maze.exit.y),
    );
    for (const { x, y } of chests) {
      expect(route).not.toContain(walks.place(0, x, y));
    }
  });
});

describe('a chest that opens', () => {
  it('lifts its lid before the item comes out', () => {
    expect(lidOpening(0)).toBe(0);
    expect(lidOpening(CHEST_LID_SHARE)).toBe(1);
    expect(lidOpening(1)).toBe(1);
    expect(itemRise(CHEST_LID_SHARE)).toEqual({ rise: 0, size: 0 });
  });

  it('has the item rise all the way at full size, and then vanish', () => {
    expect(itemRise(0.9).size).toBe(1);
    expect(itemRise(0.93).rise).toBe(1);
    expect(itemRise(1)).toEqual({ rise: 1, size: 0 });
  });
});
