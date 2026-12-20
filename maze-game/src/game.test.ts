import { describe, expect, it } from 'vitest';
import {
  createGame,
  gemCountFor,
  gemsCollected,
  step,
  type GameState,
} from './game';
import {
  cellIndex,
  DIRECTIONS,
  DX,
  DY,
  hasWall,
  North,
  rotate,
  South,
  type Direction,
  type Maze,
} from './maze';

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
  return cellIndex(state.maze, state.pose.x, state.pose.y);
}

describe('createGame', () => {
  it('starts on the bottom row facing north with nothing collected', () => {
    const state = createGame(CONFIG);
    expect(state.pose).toEqual({ ...state.maze.start, dir: North });
    expect(state.pose.y).toBe(9);
    expect(state.maze.exit.y).toBe(0);
    expect(state.status).toBe('playing');
    expect(state.steps).toBe(0);
    expect(gemsCollected(state)).toBe(0);
    expect([...state.visited].filter(Boolean)).toHaveLength(1);
  });

  it('has already looked around from the start cell', () => {
    const state = createGame(CONFIG);
    const start = cellIndex(state.maze, state.pose.x, state.pose.y);
    expect(state.seen.cells[start]).toBe(1);
    // Everything visited has been seen, but not the other way round.
    const seenCount = [...state.seen.cells].filter(Boolean).length;
    expect(seenCount).toBeGreaterThanOrEqual(1);
    expect(seenCount).toBeLessThan(CONFIG.width * CONFIG.height);
  });

  it('is reproducible from its config', () => {
    const a = createGame(CONFIG);
    const b = createGame(CONFIG);
    expect(a.maze).toEqual(b.maze);
    expect([...a.gems]).toEqual([...b.gems]);
  });

  it('places the expected number of gems away from the start', () => {
    const state = createGame(CONFIG);
    expect(state.totalGems).toBe(gemCountFor(10, 10));
    expect(state.gems.size).toBe(state.totalGems);
    expect(state.gems.has(currentCell(state))).toBe(false);
  });

  it('scales the gem count with the board', () => {
    expect(gemCountFor(2, 2)).toBe(1);
    expect(gemCountFor(10, 10)).toBe(8);
    expect(gemCountFor(40, 40)).toBe(40);
    expect(gemCountFor(1, 1)).toBe(0);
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
    expect(state.pose).toMatchObject(state.maze.start);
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
    const open = DIRECTIONS.find((dir) => !hasWall(state.maze, x, y, dir));
    if (open === undefined) {
      throw new Error('start cell is sealed');
    }
    face(state, open);
    const event = step(state, 'forward');
    expect(event?.kind).toBe('move');
    expect(state.pose).toEqual({ x: x + DX[open], y: y + DY[open], dir: open });
    expect(state.steps).toBe(1);
    expect(state.visited[currentCell(state)]).toBe(1);

    expect(step(state, 'backward')?.kind).toBe('move');
    expect(state.pose).toEqual({ x, y, dir: open });
    expect(state.steps).toBe(2);
  });

  it('collects each gem once', () => {
    const state = createGame(CONFIG);
    const [gem] = state.gems;
    const path = route(state.maze, currentCell(state), gem);
    walk(state, path.slice(0, -1));
    face(state, path[path.length - 1]);
    expect(step(state, 'forward')?.collectedGem).toBe(true);
    expect(state.gems.has(gem)).toBe(false);
    expect(gemsCollected(state)).toBeGreaterThanOrEqual(1);
    const before = gemsCollected(state);
    step(state, 'backward');
    expect(step(state, 'forward')?.collectedGem).toBe(false);
    expect(gemsCollected(state)).toBe(before);
  });

  it('escapes by walking north out of the exit cell', () => {
    const state = createGame(CONFIG);
    const { exit } = state.maze;
    walk(
      state,
      route(
        state.maze,
        currentCell(state),
        cellIndex(state.maze, exit.x, exit.y),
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
