import { describe, expect, it } from 'vitest';
import { emptyDecor } from './decor';
import { DOOR_ARCH, isDoorStyle, WINDOW_ARCH } from './doorframe';
import { floorAfterMove } from './floors';
import { createFloor, createGame, createGameFromFloors, step } from './game';
import { isLockedDoor } from './lockeddoors';
import {
  DX,
  DY,
  East,
  hasWall,
  inBounds,
  isPlaced,
  sideIndex,
  South,
  West,
} from './maze';
import type { GameState } from './game';
import type { Chest, Item } from './chests';
import { buildMaze } from './testing';
import { Walks } from './walks';

/**
 * Three cells in a row with the player in the middle one, facing east: a
 * barred opening of a style to the east, and a chest to the west.
 */
function threeCells(style: number, item: Item = 'key'): GameState {
  const maze = buildMaze(3, 1, [[0, 0, East]], { x: 1, y: 0 }, { x: 2, y: 0 });
  const decor = emptyDecor(maze);
  decor.grilles[sideIndex(maze, 1, 0, East)] = style;
  decor.grilles[sideIndex(maze, 2, 0, West)] = style;
  const chest: Chest = { x: 0, y: 0, dir: East, item, opened: false };
  const state = createGameFromFloors({ width: 3, height: 1, seed: 'unused' }, [
    createFloor(maze, new Set(), [], decor, [], [], new Set(), [chest]),
  ]);
  state.pose = { ...state.pose, dir: East };
  return state;
}

describe('a chest', () => {
  it('opens on the first step up to it, and only then', () => {
    const state = threeCells(DOOR_ARCH);
    const [chest] = state.floors[0].chests;
    expect(step(state, 'backward')?.openedChest).toBe(chest);
    expect(chest.opened).toBe(true);
    // The key is only the player's once it has come out.
    expect(state.keys).toBe(0);
    expect(step(state, 'forward')?.openedChest).toBeUndefined();
    expect(state.keys).toBe(1);
    expect(step(state, 'backward')?.openedChest).toBeUndefined();
    step(state, 'forward');
    expect(state.keys).toBe(1);
  });

  it('gives the map of its floor, or the compass', () => {
    const withMap = threeCells(DOOR_ARCH, 'map');
    expect(withMap.floors[0].hasMap).toBe(false);
    step(withMap, 'backward');
    step(withMap, 'forward');
    expect(withMap.floors[0].hasMap).toBe(true);
    expect(withMap.hasCompass).toBe(false);
    const withCompass = threeCells(DOOR_ARCH, 'compass');
    step(withCompass, 'backward');
    step(withCompass, 'forward');
    expect(withCompass.hasCompass).toBe(true);
    expect(withCompass.keys).toBe(0);
  });
});

describe('a locked door', () => {
  it('stops a player without a key', () => {
    const state = threeCells(DOOR_ARCH);
    expect(step(state, 'forward')?.kind).toBe('bump');
  });

  it('opens for good with a key, which is used up', () => {
    const state = threeCells(DOOR_ARCH);
    state.keys = 2;
    const event = step(state, 'forward');
    expect(event).toMatchObject({ kind: 'move', unlockedDoor: true });
    expect(state.keys).toBe(1);
    const [{ maze, decor, unlocked }] = state.floors;
    expect(unlocked).toEqual([{ x: 1, y: 0, dir: East }]);
    expect(hasWall(maze, 1, 0, East)).toBe(false);
    // It is an ordinary doorway from then on.
    expect(decor.grilles[sideIndex(maze, 1, 0, East)]).toBe(0);
    expect(decor.doors[sideIndex(maze, 2, 0, West)]).toBe(DOOR_ARCH);
    expect(step(state, 'backward')?.unlockedDoor).toBe(false);
    expect(state.keys).toBe(1);
  });

  it('is not a window: that stays shut', () => {
    const state = threeCells(WINDOW_ARCH);
    state.keys = 1;
    expect(step(state, 'forward')?.kind).toBe('bump');
    expect(state.keys).toBe(1);
  });
});

describe('the locked doors of a game', () => {
  it.each([
    [10, 1],
    [20, 2],
  ])(
    'make no way out shorter, and lead to no chest: %i cells, %i floors',
    (size, floors) => {
      let doors = 0;
      for (let index = 0; index < 8; index++) {
        const state = createGame({
          width: size,
          height: size,
          seed: `lock${index}`,
          floors,
        });
        const walks = new Walks(
          state.floors.map(({ maze }) => maze),
          (x, y, floor) => floorAfterMove(state.stairs, x, y, floor),
        );
        const placeOf = (end: 'start' | 'exit'): number => {
          const floor = state.floors.findIndex(({ maze }) =>
            isPlaced(maze[end]),
          );
          const { x, y } = state.floors[floor].maze[end];
          return walks.place(floor, x, y);
        };
        const wayOut = (): number =>
          walks.from(placeOf('start'))[placeOf('exit')];
        const before = wayOut();
        state.floors.forEach(({ maze, decor, secrets, chests }, floor) => {
          for (const { x, y, dir } of secrets) {
            walks.open(floor, x, y, dir);
          }
          const chestCells = new Set(chests.map(({ x, y }) => `${x},${y}`));
          for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
              for (const dir of [East, South] as const) {
                const to = { x: x + DX[dir], y: y + DY[dir] };
                if (
                  !inBounds(maze, to.x, to.y) ||
                  !isLockedDoor(maze, decor, x, y, dir)
                ) {
                  continue;
                }
                doors++;
                walks.open(floor, x, y, dir);
                expect(chestCells.has(`${x},${y}`)).toBe(false);
                expect(chestCells.has(`${to.x},${to.y}`)).toBe(false);
              }
            }
          }
        });
        expect(wayOut()).toBe(before);
      }
      expect(doors).toBeGreaterThan(0);
    },
  );
});

describe('isDoorStyle', () => {
  it('tells doorways from windows', () => {
    expect(isDoorStyle(DOOR_ARCH)).toBe(true);
    expect(isDoorStyle(WINDOW_ARCH)).toBe(false);
    expect(isDoorStyle(0)).toBe(false);
  });
});
