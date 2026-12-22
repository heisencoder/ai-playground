export const DEFAULT_SIZE = 10;
/** A stairway and its two landings need four cells in a row. */
export const MIN_SIZE = 4;
export const DEFAULT_FLOORS = 2;
export const MAX_SIZE = 40;

const MAX_SEED_LENGTH = 32;
const BEST_KEY_PREFIX = 'maze-game:best:';
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MS_PER_TENTH = 100;

/** Subset of the Web Storage API used here, so tests can pass a fake. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Parses a board size, falling back to the default and clamping to limits. */
export function parseSize(raw: string | null | undefined): number {
  if (raw === null || raw === undefined || raw.trim() === '') {
    return DEFAULT_SIZE;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    return DEFAULT_SIZE;
  }
  return Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(value)));
}

/** Normalizes a user-entered seed; returns null when it is effectively empty. */
export function parseSeed(raw: string | null | undefined): string | null {
  const seed = (raw ?? '').trim().slice(0, MAX_SEED_LENGTH);
  return seed === '' ? null : seed;
}

/** Parses a number of floors: 1 or 2, two unless one is asked for. */
export function parseFloors(raw: string | null | undefined): number {
  return (raw ?? '').trim() === '1' ? 1 : DEFAULT_FLOORS;
}

export interface QueryConfig {
  readonly size: number;
  readonly seed: string | null;
  readonly floors: number;
}

/** Reads `?size=..&seed=..&floors=..` from a URL query string. */
export function readQuery(search: string): QueryConfig {
  const params = new URLSearchParams(search);
  return {
    size: parseSize(params.get('size')),
    seed: parseSeed(params.get('seed')),
    floors: parseFloors(params.get('floors')),
  };
}

export function buildQuery(
  size: number,
  seed: string,
  floors = DEFAULT_FLOORS,
): string {
  const params = new URLSearchParams({ size: String(size), seed });
  if (floors !== DEFAULT_FLOORS) {
    params.set('floors', String(floors));
  }
  return `?${params.toString()}`;
}

/** Best times are kept apart for boards with one floor and with two. */
function bestKey(size: number, floors: number): string {
  return `${BEST_KEY_PREFIX}${size}${floors === 1 ? '' : `:${floors}`}`;
}

/** Best escape time in milliseconds for a board size, if one is recorded. */
export function loadBest(
  store: KeyValueStore,
  size: number,
  floors = 1,
): number | null {
  try {
    const value = Number(store.getItem(bestKey(size, floors)));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

/** Records a time if it beats the stored best. Returns true on a new best. */
export function saveBest(
  store: KeyValueStore,
  size: number,
  elapsedMs: number,
  floors = 1,
): boolean {
  const best = loadBest(store, size, floors);
  if (best !== null && best <= elapsedMs) {
    return false;
  }
  try {
    store.setItem(bestKey(size, floors), String(Math.round(elapsedMs)));
  } catch {
    // Storage may be unavailable (private mode); the result still counts.
  }
  return true;
}

/** Formats milliseconds as `m:ss.t`. */
export function formatTime(elapsedMs: number): string {
  const tenths = Math.floor(Math.max(0, elapsedMs) / MS_PER_TENTH);
  const tenthsPerSecond = MS_PER_SECOND / MS_PER_TENTH;
  const totalSeconds = Math.floor(tenths / tenthsPerSecond);
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${tenths % tenthsPerSecond}`;
}
