import { describe, expect, it } from 'vitest';
import {
  burnTorch,
  createGame,
  step,
  type Action,
  type GameState,
} from './game';
import { createRng, randomInt } from './rng';
import {
  isRunFor,
  loadRun,
  replayRun,
  RunLog,
  saveRun,
  type RunConfig,
  type SavedRun,
} from './savedrun';
import type { KeyValueStore } from './settings';

const CONFIG: RunConfig = { size: 12, seed: 'saved', floors: 2, maxPath: null };
const ACTIONS: readonly Action[] = [
  'forward',
  'forward',
  'forward',
  'turnLeft',
  'turnRight',
  'backward',
];
const FRAME_MS = 17.3;

function memoryStore(): KeyValueStore {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

function newGame({ size, seed, floors, maxPath }: RunConfig): GameState {
  return createGame({
    width: size,
    height: size,
    seed,
    floors,
    maxPath: maxPath ?? undefined,
  });
}

/** Wanders at random for a number of actions, as the frame loop would. */
function wander(
  state: GameState,
  log: RunLog,
  count: number,
  startMs = 0,
): number {
  const rng = createRng('wander');
  let elapsedMs = startMs;
  for (let i = 0; i < count && state.status === 'playing'; i++) {
    for (let frame = randomInt(rng, 30); i > 0 && frame > 0; frame--) {
      elapsedMs += FRAME_MS;
      burnTorch(state, FRAME_MS / 1000);
    }
    const action = ACTIONS[randomInt(rng, ACTIONS.length)];
    log.add(action, elapsedMs);
    step(state, action);
  }
  return elapsedMs;
}

function expectSame(actual: GameState, expected: GameState): void {
  expect(actual.torch).toBeCloseTo(expected.torch, 2);
  expect({ ...actual, torch: 0 }).toEqual({ ...expected, torch: 0 });
}

function stored(store: KeyValueStore): SavedRun {
  const saved = loadRun(store);
  if (saved === null) {
    throw new Error('nothing was stored');
  }
  return saved;
}

describe('saveRun and replayRun', () => {
  it('bring back everything the player has done and seen', () => {
    const store = memoryStore();
    const state = newGame(CONFIG);
    const log = new RunLog();
    const elapsedMs = wander(state, log, 1500);
    saveRun(store, CONFIG, state, log, elapsedMs);

    const saved = stored(store);
    expect(saved.config).toEqual(CONFIG);
    expect(saved.elapsedMs).toBe(Math.round(elapsedMs));
    const resumed = newGame(saved.config);
    expect(replayRun(resumed, saved)).toBe(true);
    // The walk is worth testing only if it took and opened something.
    expect(state.explored).toBeGreaterThan(20);
    expect(
      state.floors.some(({ gems, allGems }) => gems.size < allGems.length),
    ).toBe(true);
    expectSame(resumed, state);
  });

  it('bring back which way up the full-screen map is', () => {
    const store = memoryStore();
    const state = newGame(CONFIG);
    state.mapTurn = 3;
    saveRun(store, CONFIG, state, new RunLog(), 0);
    const resumed = newGame(CONFIG);
    expect(replayRun(resumed, stored(store))).toBe(true);
    expect(resumed.mapTurn).toBe(3);
  });

  it('can store a run that was resumed', () => {
    const store = memoryStore();
    const state = newGame(CONFIG);
    const first = new RunLog();
    const halfway = wander(state, first, 100);
    saveRun(store, CONFIG, state, first, halfway + 400);
    burnTorch(state, 0.4);

    const second = new RunLog(stored(store));
    const elapsedMs = wander(state, second, 100, stored(store).elapsedMs);
    saveRun(store, CONFIG, state, second, elapsedMs);
    const resumed = newGame(CONFIG);
    expect(replayRun(resumed, stored(store))).toBe(true);
    expectSame(resumed, state);
  });

  it('brings back a run in which nothing was done yet', () => {
    const store = memoryStore();
    saveRun(store, CONFIG, newGame(CONFIG), new RunLog(), 0);
    const resumed = newGame(CONFIG);
    expect(replayRun(resumed, stored(store))).toBe(true);
    expectSame(resumed, newGame(CONFIG));
    expect(new RunLog(stored(store)).empty).toBe(true);
  });

  it('brings back a finished run', () => {
    const config = { ...CONFIG, size: 4, floors: 1 };
    const store = memoryStore();
    const state = newGame(config);
    const log = new RunLog();
    const elapsedMs = wander(state, log, 100_000);
    expect(state.status).toBe('escaped');
    saveRun(store, config, state, log, elapsedMs);
    const resumed = newGame(config);
    expect(replayRun(resumed, stored(store))).toBe(true);
    expectSame(resumed, state);
  });

  it('refuses a run that leads elsewhere in the maze as it is now', () => {
    const store = memoryStore();
    const state = newGame(CONFIG);
    const log = new RunLog();
    saveRun(store, CONFIG, state, log, wander(state, log, 200));
    const other = newGame({ ...CONFIG, seed: 'other' });
    expect(replayRun(other, stored(store))).toBe(false);
  });
});

describe('loadRun', () => {
  it('finds nothing in an empty store or one that fails', () => {
    expect(loadRun(memoryStore())).toBeNull();
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadRun(broken)).toBeNull();
    expect(() => {
      saveRun(broken, CONFIG, newGame(CONFIG), new RunLog(), 0);
    }).not.toThrow();
  });

  it('ignores what it cannot read', () => {
    const good = {
      version: 1,
      config: CONFIG,
      log: 'F7kLR',
      elapsedMs: 5,
      progress: '',
    };
    const load = (text: string): SavedRun | null =>
      loadRun({ getItem: () => text, setItem: () => undefined });
    expect(load(JSON.stringify(good))).not.toBeNull();
    for (const mapTurn of [undefined, 4, 'up']) {
      expect(load(JSON.stringify({ ...good, mapTurn }))?.mapTurn).toBeNull();
    }
    expect(load('{')).toBeNull();
    for (const change of [
      { version: 2 },
      { config: { ...CONFIG, size: 1000 } },
      { config: { ...CONFIG, seed: 3 } },
      { config: null },
      { log: 'F-1' },
      { log: 'X' },
      { elapsedMs: null },
      { progress: undefined },
    ]) {
      expect(load(JSON.stringify({ ...good, ...change }))).toBeNull();
    }
  });
});

describe('isRunFor', () => {
  const saved: SavedRun = {
    config: CONFIG,
    log: '',
    elapsedMs: 0,
    progress: '',
    mapTurn: null,
  };

  it('takes a plain address and that of the same maze', () => {
    expect(isRunFor('', saved)).toBe(true);
    expect(isRunFor('?size=12', saved)).toBe(true);
    expect(isRunFor('?size=12&seed=saved', saved)).toBe(true);
  });

  it('turns down the address of another maze', () => {
    expect(isRunFor('?size=20', saved)).toBe(false);
    expect(isRunFor('?floors=1', saved)).toBe(false);
    expect(isRunFor('?size=12&seed=other', saved)).toBe(false);
    expect(isRunFor('?seed=saved', saved)).toBe(false);
    expect(isRunFor('?size=12&seed=saved&path=5', saved)).toBe(false);
  });
});
