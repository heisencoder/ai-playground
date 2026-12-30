import { burnTorch, step, type Action, type GameState } from './game';
import { DIRECTIONS } from './maze';
import {
  DEFAULT_FLOORS,
  MAX_PATH,
  MAX_SIZE,
  MIN_SIZE,
  readQuery,
  type KeyValueStore,
} from './settings';

/**
 * Keeps the run being played in the browser's storage, so that it goes on
 * after the page has been left. What is stored is the settings of the maze
 * and every action of the player with its time. The maze is made again from
 * its seed and the actions are applied to it, which brings back all that
 * followed from them, such as the map, the gems and the torch.
 */

const RUN_KEY = 'maze-game:run';
/** Goes up when a stored run of before can no longer be read. */
const RUN_VERSION = 1;
const MS_PER_SECOND = 1000;
/** Times are written in base 36: digits and small letters. */
const TIME_RADIX = 36;

const ACTION_CODES: Readonly<Record<Action, string>> = {
  forward: 'F',
  backward: 'B',
  turnLeft: 'L',
  turnRight: 'R',
};
const CODE_ACTIONS = new Map(
  Object.entries(ACTION_CODES).map(([action, code]) => [
    code,
    action as Action,
  ]),
);
const LOG_PATTERN = /^(?:[FBLR][0-9a-z]*)*$/;
const ENTRY_PATTERN = /([FBLR])([0-9a-z]*)/g;

/** The settings that a maze is made from. */
export interface RunConfig {
  readonly size: number;
  readonly seed: string;
  readonly floors: number;
  /** Longest passage before the maze branches; null for the default. */
  readonly maxPath: number | null;
}

/** The actions of a run in order, each with the time on the clock. */
export class RunLog {
  private text = '';
  private lastMs = 0;

  constructor(saved?: SavedRun) {
    if (saved !== undefined) {
      this.text = saved.log;
      this.lastMs = readLog(saved.log).at(-1)?.at ?? 0;
    }
  }

  get empty(): boolean {
    return this.text === '';
  }

  add(action: Action, elapsedMs: number): void {
    const at = Math.max(this.lastMs, Math.round(elapsedMs));
    const wait = at - this.lastMs;
    this.text +=
      ACTION_CODES[action] + (wait === 0 ? '' : wait.toString(TIME_RADIX));
    this.lastMs = at;
  }

  /** One letter for each action, and after it the milliseconds before it. */
  toString(): string {
    return this.text;
  }
}

function readLog(log: string): { action: Action; at: number }[] {
  let at = 0;
  return [...log.matchAll(ENTRY_PATTERN)].map(([, code, wait]) => {
    at += wait === '' ? 0 : parseInt(wait, TIME_RADIX);
    return { action: CODE_ACTIONS.get(code) ?? 'forward', at };
  });
}

/**
 * Where a run had got to. A maze that comes out differently, because the
 * game has changed since, is told by the actions leading somewhere else.
 */
function progressOf({ pose, steps, explored, floors }: GameState): string {
  const gems = floors.map((floor) => floor.gems.size);
  return [
    pose.x,
    pose.y,
    pose.dir,
    pose.floor ?? 0,
    steps,
    explored,
    ...gems,
  ].join();
}

export interface SavedRun {
  readonly config: RunConfig;
  readonly log: string;
  readonly elapsedMs: number;
  readonly progress: string;
  /** See `GameState.mapTurn`: opening the map is not in the log. */
  readonly mapTurn: number | null;
}

/** Stores a run in place of the one stored before. */
export function saveRun(
  store: KeyValueStore,
  config: RunConfig,
  state: GameState,
  log: RunLog,
  elapsedMs: number,
): void {
  const saved: SavedRun = {
    config,
    log: log.toString(),
    elapsedMs: Math.round(elapsedMs),
    progress: progressOf(state),
    mapTurn: state.mapTurn,
  };
  try {
    store.setItem(RUN_KEY, JSON.stringify({ version: RUN_VERSION, ...saved }));
  } catch {
    // Storage may be full or unavailable (private mode): play on without.
  }
}

function isWhole(value: unknown, min: number, max: number): value is number {
  return (
    Number.isInteger(value) && Number(value) >= min && Number(value) <= max
  );
}

function isRunConfig(value: unknown): value is RunConfig {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { size, seed, floors, maxPath } = value as Record<string, unknown>;
  return (
    isWhole(size, MIN_SIZE, MAX_SIZE) &&
    typeof seed === 'string' &&
    isWhole(floors, 1, DEFAULT_FLOORS) &&
    (maxPath === null || isWhole(maxPath, 1, MAX_PATH))
  );
}

/** The stored run, or null when there is none that can be read. */
export function loadRun(store: KeyValueStore): SavedRun | null {
  try {
    const value: unknown = JSON.parse(store.getItem(RUN_KEY) ?? 'null');
    if (typeof value !== 'object' || value === null) {
      return null;
    }
    const { version, config, log, elapsedMs, progress, mapTurn } =
      value as Record<string, unknown>;
    return version === RUN_VERSION &&
      isRunConfig(config) &&
      typeof log === 'string' &&
      LOG_PATTERN.test(log) &&
      isWhole(elapsedMs, 0, Number.MAX_SAFE_INTEGER) &&
      typeof progress === 'string'
      ? {
          config,
          log,
          elapsedMs,
          progress,
          // Runs stored by an earlier version of the game have none.
          mapTurn: isWhole(mapTurn, 0, DIRECTIONS.length - 1) ? mapTurn : null,
        }
      : null;
  } catch {
    return null;
  }
}

/**
 * Whether the address of the page asks for the maze of a stored run: what
 * it names has to match, and a plain address names nothing. A seed stands
 * for a whole maze, so with one the settings left out are the defaults.
 */
export function isRunFor(search: string, { config }: SavedRun): boolean {
  const params = new URLSearchParams(search);
  const query = readQuery(search);
  const matches = (name: string, wanted: unknown, actual: unknown): boolean =>
    (query.seed === null && !params.has(name)) || wanted === actual;
  return (
    (query.seed === null || query.seed === config.seed) &&
    matches('size', query.size, config.size) &&
    matches('floors', query.floors, config.floors) &&
    matches('path', query.maxPath, config.maxPath)
  );
}

/**
 * Brings a new game of the same maze to where a stored run had got to.
 * Returns false, with the game in some other state, if it does not get
 * there.
 */
export function replayRun(state: GameState, saved: SavedRun): boolean {
  let now = 0;
  const burnUntil = (at: number): void => {
    burnTorch(state, Math.max(0, at - now) / MS_PER_SECOND);
    now = at;
  };
  for (const { action, at } of readLog(saved.log)) {
    burnUntil(at);
    if (step(state, action) === null) {
      return false;
    }
  }
  burnUntil(saved.elapsedMs);
  state.mapTurn = saved.mapTurn;
  return progressOf(state) === saved.progress;
}
