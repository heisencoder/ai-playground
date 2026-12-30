import { describe, expect, it } from 'vitest';
import type { Chest, Item } from './chests';
import { cobwebsOf, emptyDecor } from './decor';
import { DOOR_ARCH, isDoorStyle, WINDOW_ARCH } from './doorframe';
import { floorAfterMove } from './floors';
import {
  createFloor,
  createGame,
  createGameFromFloors,
  step,
  type GameState,
} from './game';
import { isLockedDoor } from './lockeddoors';
import {
  DX,
  DY,
  East,
  hasWall,
  inBounds,
  isPlaced,
  isShaft,
  opposite,
  sideIndex,
  South,
  West,
} from './maze';
import type { InnerWall } from './shortcuts';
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

const SIZE = 20;
const FLOORS = [1, 2];

const GAMES: readonly GameState[] = FLOORS.flatMap((floors) =>
  Array.from({ length: 6 }, (_, index) =>
    createGame({ width: SIZE, height: SIZE, seed: `locked${index}`, floors }),
  ),
);

/** The locked doors of a game, on all its floors. */
function lockedDoors({ floors }: GameState): InnerWall[] {
  const doors: InnerWall[] = [];
  floors.forEach(({ maze, decor }, floor) => {
    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        for (const dir of [East, South] as const) {
          if (isLockedDoor(maze, decor, x, y, dir)) {
            doors.push({ floor, x, y, dir });
          }
        }
      }
    }
  });
  return doors;
}

function secretDoors({ floors }: GameState): InnerWall[] {
  return floors.flatMap(({ secrets }, floor) =>
    secrets.map(({ x, y, dir }) => ({ floor, x, y, dir })),
  );
}

/** The ways through a maze with some of its doors open. */
function walksWith(
  { floors, stairs }: GameState,
  doors: readonly InnerWall[],
): Walks {
  const walks = new Walks(
    floors.map(({ maze }) => maze),
    (x, y, floor) => floorAfterMove(stairs, x, y, floor),
  );
  for (const { floor, x, y, dir } of doors) {
    walks.open(floor, x, y, dir);
  }
  return walks;
}

function sidesOf(walks: Walks, { floor, x, y, dir }: InnerWall): number[] {
  return [
    walks.place(floor, x, y),
    walks.place(floor, x + DX[dir], y + DY[dir]),
  ];
}

function wayOut({ floors }: GameState, walks: Walks): number {
  const [start, exit] = (['start', 'exit'] as const).map((end) => {
    const floor = floors.findIndex(({ maze }) => isPlaced(maze[end]));
    const { x, y } = floors[floor].maze[end];
    return walks.place(floor, x, y);
  });
  return walks.from(start)[exit];
}

describe('placeLockedDoors', () => {
  it('places some in every maze', () => {
    for (const state of GAMES) {
      expect(lockedDoors(state).length).toBeGreaterThan(0);
    }
  });

  it.each([
    [5, 1, 60],
    [6, 1, 40],
    [6, 2, 20],
    [10, 1, 20],
    [30, 1, 3],
  ])(
    'places at least one for each key: %i cells, %i floors',
    (size, floors, count) => {
      for (let index = 0; index < count; index++) {
        const state = createGame({
          width: size,
          height: size,
          // The seed k3 has no wall for a locked door at 5 cells.
          seed: `k${index}`,
          floors,
        });
        const keys = state.floors.flatMap(({ chests }) =>
          chests.filter(({ item }) => item === 'key'),
        );
        expect(lockedDoors(state).length).toBeGreaterThanOrEqual(keys.length);
      }
    },
  );

  it('gives the same doors for the same seed', () => {
    const [first] = GAMES;
    expect(lockedDoors(createGame(first.config))).toEqual(lockedDoors(first));
  });

  it('saves a long walk with every door, all the others being open', () => {
    for (const state of GAMES) {
      const locked = lockedDoors(state);
      const secret = secretDoors(state);
      for (const door of locked) {
        const others = locked.filter((other) => other !== door);
        const walks = walksWith(state, [...secret, ...others]);
        const [here, beyond] = sidesOf(walks, door);
        expect(walks.from(here)[beyond]).toBeGreaterThanOrEqual(SIZE);
      }
    }
  });

  it('makes the way out no shorter with every door open', () => {
    for (const state of GAMES) {
      const doors = [...secretDoors(state), ...lockedDoors(state)];
      expect(wayOut(state, walksWith(state, doors))).toBe(
        wayOut(state, walksWith(state, [])),
      );
    }
  });

  it('gives no cell two doors, locked or secret', () => {
    for (const state of GAMES) {
      const walks = walksWith(state, []);
      const cells = [...secretDoors(state), ...lockedDoors(state)].flatMap(
        (door) => sidesOf(walks, door),
      );
      expect(new Set(cells).size).toBe(cells.length);
    }
  });

  it('uses only free walls between two cells, away from the exit and chests', () => {
    for (const state of GAMES) {
      for (const { floor, x, y, dir } of lockedDoors(state)) {
        const { maze, decor, wallTorches, chests } = state.floors[floor];
        const to = { x: x + DX[dir], y: y + DY[dir] };
        expect(inBounds(maze, to.x, to.y)).toBe(true);
        expect(hasWall(maze, x, y, dir)).toBe(true);
        const corners = cobwebsOf(maze, decor).map(({ spot, corner }) =>
          sideIndex(maze, spot.x, spot.y, corner),
        );
        for (const face of [
          { x, y, dir },
          { ...to, dir: opposite(dir) },
        ]) {
          const side = sideIndex(maze, face.x, face.y, face.dir);
          expect(isShaft(maze, face.x, face.y)).toBe(false);
          expect({ x: face.x, y: face.y }).not.toEqual(maze.exit);
          expect(chests).not.toContainEqual(
            expect.objectContaining({ x: face.x, y: face.y }),
          );
          expect(decor.walls[side]).toBe(0);
          expect(corners).not.toContain(side);
          expect(wallTorches).not.toContainEqual(expect.objectContaining(face));
        }
      }
    }
  });
});

describe('isDoorStyle', () => {
  it('tells doorways from windows', () => {
    expect(isDoorStyle(DOOR_ARCH)).toBe(true);
    expect(isDoorStyle(WINDOW_ARCH)).toBe(false);
    expect(isDoorStyle(0)).toBe(false);
  });
});
