import { describe, expect, it } from 'vitest';
import {
  burnTorch,
  createFloor,
  createGame,
  createGameFromFloors,
  defaultMaxPath,
  gemsOfKind,
  rubiesCollected,
  maxPathFor,
  step,
  type GameState,
} from './game';
import {
  cellIndex,
  DIRECTIONS,
  DX,
  DY,
  East,
  hasWall,
  North,
  rotate,
  South,
  type Direction,
  type Maze,
} from './maze';

import { emptyDecor } from './decor';
import type { SecretDoor } from './secretdoors';
import { buildMaze, type Opening } from './testing';
import {
  GEM_BOOST,
  lowestTorch,
  TORCH_MAX,
  TORCH_MIN,
  TORCH_START,
} from './torch';

const CONFIG = { width: 10, height: 10, seed: 'test' };

/** Directions to walk from one cell to another (breadth-first search). */
function route(maze: Maze, from: number, to: number): Direction[] {
  const cameFrom = new Map<number, { prev: number; dir: Direction }>();
  const queue = [from];
  for (const current of queue) {
    const x = current % maze.width;
    const y = Math.floor(current / maze.width);
    for (const dir of DIRECTIONS) {
      const next = cellIndex(maze, x + DX[dir], y + DY[dir]);
      if (hasWall(maze, x, y, dir) || next === from || cameFrom.has(next)) {
        continue;
      }
      cameFrom.set(next, { prev: current, dir });
      queue.push(next);
    }
  }
  const path: Direction[] = [];
  for (let at = to; at !== from;) {
    const link = cameFrom.get(at);
    if (link === undefined) {
      throw new Error('unreachable');
    }
    path.unshift(link.dir);
    at = link.prev;
  }
  return path;
}

/** Turns the player to face `dir` using the fewest turns. */
function face(state: GameState, dir: Direction): void {
  while (state.pose.dir !== dir) {
    const right = rotate(state.pose.dir, 1) === dir;
    step(state, right ? 'turnRight' : 'turnLeft');
  }
}

function walk(state: GameState, path: readonly Direction[]): void {
  for (const dir of path) {
    face(state, dir);
    expect(step(state, 'forward')?.kind).toBe('move');
  }
}

function currentCell(state: GameState): number {
  return cellIndex(state.floors[0].maze, state.pose.x, state.pose.y);
}

describe('createGame', () => {
  it('starts on the bottom row facing north with nothing collected', () => {
    const state = createGame(CONFIG);
    expect(state.pose).toMatchObject({
      ...state.floors[0].maze.start,
      dir: North,
    });
    expect(state.pose.y).toBe(9);
    expect(state.floors[0].maze.exit.y).toBe(0);
    expect(state.status).toBe('playing');
    expect(state.steps).toBe(0);
    expect(rubiesCollected(state)).toBe(0);
    expect([...state.floors[0].visited].filter(Boolean)).toHaveLength(1);
  });

  it('has already looked around from the start cell', () => {
    const state = createGame(CONFIG);
    const start = cellIndex(state.floors[0].maze, state.pose.x, state.pose.y);
    expect(state.floors[0].seen.cells[start]).toBe(1);
    // Everything visited has been seen, but not the other way round.
    const seenCount = [...state.floors[0].seen.cells].filter(Boolean).length;
    expect(seenCount).toBeGreaterThanOrEqual(1);
    expect(seenCount).toBeLessThan(CONFIG.width * CONFIG.height);
  });

  it('is reproducible from its config', () => {
    const a = createGame(CONFIG);
    const b = createGame(CONFIG);
    expect(a.floors[0].maze).toEqual(b.floors[0].maze);
    expect([...a.floors[0].gems]).toEqual([...b.floors[0].gems]);
  });

  it('places gems away from the start', () => {
    const state = createGame(CONFIG);
    expect(state.totalRubies).toBeGreaterThan(0);
    expect(gemsOfKind(state.floors[0], 'ruby')).toHaveLength(state.totalRubies);
    expect(state.floors[0].gems.has(currentCell(state))).toBe(false);
  });
});

describe('step', () => {
  it('turns in place without counting steps', () => {
    const state = createGame(CONFIG);
    const event = step(state, 'turnRight');
    expect(event).toMatchObject({ kind: 'turn', turn: 1 });
    expect(state.pose.dir).toBe(rotate(North, 1));
    step(state, 'turnLeft');
    step(state, 'turnLeft');
    expect(state.pose.dir).toBe(rotate(North, -1));
    expect(state.steps).toBe(0);
    expect(state.pose).toMatchObject(state.floors[0].maze.start);
  });

  it('bumps into walls without moving', () => {
    const state = createGame(CONFIG);
    // The start is on the bottom row, so south is always the outer wall.
    face(state, South);
    const event = step(state, 'forward');
    expect(event?.kind).toBe('bump');
    expect(event?.to).toEqual(event?.from);
    expect(state.steps).toBe(0);
    face(state, North);
    expect(step(state, 'backward')?.kind).toBe('bump');
  });

  it('moves forward and backward through openings', () => {
    const state = createGame(CONFIG);
    const { x, y } = state.pose;
    const open = DIRECTIONS.find(
      (dir) => !hasWall(state.floors[0].maze, x, y, dir),
    );
    if (open === undefined) {
      throw new Error('start cell is sealed');
    }
    face(state, open);
    const event = step(state, 'forward');
    expect(event?.kind).toBe('move');
    expect(state.pose).toMatchObject({
      x: x + DX[open],
      y: y + DY[open],
      dir: open,
    });
    expect(state.steps).toBe(1);
    expect(state.floors[0].visited[currentCell(state)]).toBe(1);

    expect(step(state, 'backward')?.kind).toBe('move');
    expect(state.pose).toMatchObject({ x, y, dir: open });
    expect(state.steps).toBe(2);
  });

  it.each(['sapphire', 'ruby'] as const)('collects each %s once', (kind) => {
    const state = createGame(CONFIG);
    const [gem] = gemsOfKind(state.floors[0], kind);
    const path = route(state.floors[0].maze, currentCell(state), gem);
    walk(state, path.slice(0, -1));
    face(state, path[path.length - 1]);
    expect(step(state, 'forward')?.collectedGem).toBe(kind);
    expect(state.floors[0].gems.has(gem)).toBe(false);
    const before = rubiesCollected(state);
    expect(before).toBeGreaterThanOrEqual(kind === 'ruby' ? 1 : 0);
    step(state, 'backward');
    expect(step(state, 'forward')?.collectedGem).toBeNull();
    expect(rubiesCollected(state)).toBe(before);
  });

  it('escapes by walking north out of the exit cell', () => {
    const state = createGame(CONFIG);
    const { exit } = state.floors[0].maze;
    walk(
      state,
      route(
        state.floors[0].maze,
        currentCell(state),
        cellIndex(state.floors[0].maze, exit.x, exit.y),
      ),
    );
    const steps = state.steps;
    face(state, North);
    expect(step(state, 'forward')?.kind).toBe('escape');
    expect(state.status).toBe('escaped');
    expect(state.steps).toBe(steps + 1);
    expect(step(state, 'forward')).toBeNull();
    expect(step(state, 'turnLeft')).toBeNull();
  });

  it('can also back out through the exit', () => {
    const state = createGame({ width: 1, height: 1, seed: 'tiny' });
    face(state, South);
    expect(step(state, 'backward')?.kind).toBe('escape');
  });
});

describe('torch', () => {
  const LENGTH = 9;

  /**
   * A straight corridor running north from the start, with one gem, for a
   * player who has explored enough for the torch to go down to its lowest.
   */
  function corridor(gemY: number, isRuby = false): GameState {
    const openings: Opening[] = [];
    for (let y = 1; y < LENGTH; y++) {
      openings.push([0, y, North]);
    }
    const maze = buildMaze(
      1,
      LENGTH,
      openings,
      { x: 0, y: LENGTH - 1 },
      { x: 0, y: 0 },
    );
    const gems = new Set([gemY]);
    const rubies = new Set(isRuby ? gems : []);
    const state = createGameFromFloors(
      { width: 1, height: LENGTH, seed: 'unused' },
      [createFloor(maze, gems, [], emptyDecor(maze), [], [], rubies)],
    );
    state.explored = 1000;
    return state;
  }

  it('dims for a step into a new cell, but not into a visited one', () => {
    const state = corridor(0);
    step(state, 'forward');
    const before = state.torch;
    expect(before).toBeCloseTo(TORCH_START - state.torchRates.perNewCell);
    expect(before).toBeLessThan(TORCH_START);
    step(state, 'backward');
    step(state, 'forward');
    expect(state.torch).toBe(before);
  });

  it('does not dim when turning or bumping into a wall', () => {
    const state = corridor(0);
    step(state, 'turnLeft');
    step(state, 'forward');
    step(state, 'turnRight');
    step(state, 'backward');
    expect(state.torch).toBe(TORCH_START);
  });

  it('dims with time, down to the minimum and no further', () => {
    const state = corridor(0);
    burnTorch(state, 1);
    expect(state.torch).toBeCloseTo(TORCH_START - state.torchRates.perSecond);
    burnTorch(state, 1e6);
    expect(state.torch).toBe(TORCH_MIN);
    step(state, 'forward');
    expect(state.torch).toBe(TORCH_MIN);
  });

  it('brightens for a gem', () => {
    const state = corridor(LENGTH - 2);
    step(state, 'forward');
    expect(state.torch).toBeCloseTo(
      TORCH_START - state.torchRates.perNewCell + GEM_BOOST.sapphire,
    );
  });

  it('brightens more for a ruby', () => {
    const state = corridor(LENGTH - 2, true);
    state.torch = 3;
    expect(step(state, 'forward')?.collectedGem).toBe('ruby');
    expect(state.torch).toBeCloseTo(
      3 - state.torchRates.perNewCell + GEM_BOOST.ruby,
    );
    expect(rubiesCollected(state)).toBe(1);
  });

  it('does not dim below where it starts until 30 new cells are explored', () => {
    const state = corridor(0);
    state.explored = 28;
    step(state, 'forward');
    burnTorch(state, 1e6);
    expect(state.explored).toBe(29);
    expect(state.torch).toBe(TORCH_START);
    step(state, 'forward');
    burnTorch(state, 1e6);
    expect(state.explored).toBe(30);
    expect(state.torch).toBe(TORCH_START - 1);
    // Cells visited before do not count.
    step(state, 'backward');
    expect(state.explored).toBe(30);
  });

  it('has a minimum that comes down by one every 30 new cells, to one', () => {
    const lowest = [0, 29, 30, 59, 60, 89, 90, 119, 120, 3000].map(lowestTorch);
    expect(lowest).toEqual([5, 5, 4, 4, 3, 3, 2, 2, TORCH_MIN, TORCH_MIN]);
    expect(TORCH_MIN).toBe(1);
  });

  it('never exceeds the maximum range', () => {
    const state = corridor(LENGTH - 2);
    state.torch = TORCH_MAX - 0.5;
    step(state, 'forward');
    expect(state.torch).toBe(TORCH_MAX);
  });

  it('maps less of the corridor as it dims', () => {
    // From the start, a full torch maps rows 8 down to 3.
    const farthest = LENGTH - 1 - TORCH_START;
    const bright = corridor(0);
    step(bright, 'forward');
    expect(bright.floors[0].seen.cells[farthest - 1]).toBe(1);

    const dim = corridor(0);
    burnTorch(dim, 1e6);
    step(dim, 'forward');
    expect(dim.floors[0].seen.cells[farthest]).toBe(1);
    expect(dim.floors[0].seen.cells[farthest - 1]).toBe(0);
  });

  it('stops burning once the player has escaped', () => {
    const state = corridor(0);
    for (let i = 0; i < LENGTH; i++) {
      step(state, 'forward');
    }
    expect(state.status).toBe('escaped');
    const final = state.torch;
    burnTorch(state, 100);
    expect(state.torch).toBe(final);
  });
});

describe('the longest passage', () => {
  it('is twice the square root of the size, unless one is asked for', () => {
    const config = { width: 40, height: 40, seed: 'x' };
    expect(defaultMaxPath(40)).toBe(13);
    expect(defaultMaxPath(10)).toBe(6);
    expect(maxPathFor(config)).toBe(13);
    expect(maxPathFor({ ...config, maxPath: 99 })).toBe(99);
  });

  it('changes the maze of a seed', () => {
    const walls = (maxPath: number): Uint8Array =>
      createGame({ width: 12, height: 12, seed: 'p', maxPath }).floors[0].maze
        .walls;
    expect(walls(2)).not.toEqual(walls(200));
  });
});

describe('secret doors', () => {
  /** Two cells side by side with a wall between them; the player faces it. */
  function twoCells(secrets: SecretDoor[]): GameState {
    const maze = buildMaze(2, 1, [], { x: 0, y: 0 }, { x: 1, y: 0 });
    const state = createGameFromFloors(
      { width: 2, height: 1, seed: 'unused' },
      [createFloor(maze, new Set(), [], emptyDecor(maze), [], secrets)],
      [],
    );
    state.pose = { ...state.pose, dir: East };
    return state;
  }

  it('lets the player walk through, and is found by that', () => {
    const door: SecretDoor = {
      x: 0,
      y: 0,
      dir: East,
      fartherBeyond: false,
      found: false,
    };
    const state = twoCells([door]);
    const event = step(state, 'forward');
    expect(event?.kind).toBe('move');
    expect(event?.openedDoor).toBe(true);
    expect(state.pose.x).toBe(1);
    expect(door.found).toBe(true);
    // It is open from then on.
    expect(hasWall(state.floors[0].maze, 0, 0, East)).toBe(false);
  });

  it('can be walked through from the other side', () => {
    const door: SecretDoor = {
      x: 0,
      y: 0,
      dir: East,
      fartherBeyond: false,
      found: false,
    };
    const state = twoCells([door]);
    step(state, 'forward');
    // The way back is an opening like any other.
    expect(step(state, 'backward')?.openedDoor).toBe(false);
    expect(state.pose.x).toBe(0);
  });

  it('leaves any other wall solid', () => {
    const state = twoCells([]);
    expect(step(state, 'forward')?.kind).toBe('bump');
    expect(state.pose.x).toBe(0);
  });
});
