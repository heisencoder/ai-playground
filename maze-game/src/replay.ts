import { FULL_TURN, HALF_TURN } from './math';
import { directionAngle } from './camera';
import type { Pose } from './game';

/** A point on the replayed route, in cell coordinates (cell center = n + 0.5). */
export interface ReplayPoint {
  readonly x: number;
  readonly y: number;
  /** Heading in radians, as used by the camera. */
  readonly angle: number;
  /** The floor the point is on: 0 (the upper one) unless given. */
  readonly floor?: number;
}

/** How far past the exit cell's center the route is drawn when escaping. */
const EXIT_OVERSHOOT = 0.75;
const MIN_DURATION_S = 4;
const MAX_DURATION_S = 20;
const SECONDS_PER_STEP = 0.12;
/** Playback speed multiplier used by the rewind and fast-forward buttons. */
export const FAST_RATE = 4;

/**
 * Converts the recorded poses into a route. Each pose (a move or a turn) is
 * one step of the replay; an escape adds a final step out through the exit.
 */
export function buildReplayPath(
  history: readonly Pose[],
  escaped: boolean,
): ReplayPoint[] {
  const points = history.map((pose) => ({
    x: pose.x + 0.5,
    y: pose.y + 0.5,
    angle: directionAngle(pose.dir),
    floor: pose.floor ?? 0,
  }));
  const last = points.at(-1);
  if (escaped && last !== undefined) {
    // The exit is always through the north side of the last cell.
    points.push({ ...last, y: last.y - EXIT_OVERSHOOT });
  }
  return points;
}

/** Number of steps in a route; the replay position runs from 0 to this. */
export function replayLength(points: readonly ReplayPoint[]): number {
  return Math.max(0, points.length - 1);
}

/** Smallest signed rotation that takes heading `from` to heading `to`. */
function turnBetween(from: number, to: number): number {
  return (
    ((((to - from + HALF_TURN) % FULL_TURN) + FULL_TURN) % FULL_TURN) -
    HALF_TURN
  );
}

/** Where the player was at a (possibly fractional) step of the replay. */
export function sampleReplay(
  points: readonly ReplayPoint[],
  position: number,
): ReplayPoint {
  if (points.length === 0) {
    return { x: 0, y: 0, angle: 0, floor: 0 };
  }
  const clamped = Math.min(replayLength(points), Math.max(0, position));
  const index = Math.min(points.length - 1, Math.floor(clamped));
  const from = points[index];
  const to = points[Math.min(points.length - 1, index + 1)];
  const t = clamped - index;
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    angle: from.angle + turnBetween(from.angle, to.angle) * t,
    floor: (t < 1 / 2 ? from : to).floor ?? 0,
  };
}

/**
 * Steps per second at normal speed, chosen so short runs are not over in a
 * blink and long runs do not drag.
 */
export function replayStepsPerSecond(length: number): number {
  if (length <= 0) {
    return 1;
  }
  const duration = Math.min(
    MAX_DURATION_S,
    Math.max(MIN_DURATION_S, length * SECONDS_PER_STEP),
  );
  return length / duration;
}

/** Playback state for the replay bar. */
export interface Playback {
  /** Current step, 0..length (fractional while animating). */
  position: number;
  /** Speed multiplier: 0 paused, 1 playing, negative rewinding. */
  rate: number;
}

/** Advances playback by `dt` seconds, pausing when it reaches either end. */
export function advancePlayback(
  playback: Playback,
  dt: number,
  length: number,
): void {
  if (playback.rate === 0) {
    return;
  }
  const next =
    playback.position + playback.rate * replayStepsPerSecond(length) * dt;
  // Only the end being played toward stops it: a frame in which no time has
  // passed must not pause a replay that is just starting.
  if (playback.rate > 0 ? next >= length : next <= 0) {
    playback.position = Math.min(length, Math.max(0, next));
    playback.rate = 0;
  } else {
    playback.position = next;
  }
}

/** Play/pause; pressing play at the end starts again from the beginning. */
export function togglePlay(playback: Playback, length: number): void {
  if (playback.rate !== 0) {
    playback.rate = 0;
    return;
  }
  if (playback.position >= length) {
    playback.position = 0;
  }
  playback.rate = 1;
}

/** Toggles a fast rate (rewind or fast-forward); pressing it again pauses. */
export function toggleRate(playback: Playback, rate: number): void {
  playback.rate = playback.rate === rate ? 0 : rate;
}

/** Jumps to a step (for the slider and step keys) and pauses there. */
export function seek(
  playback: Playback,
  position: number,
  length: number,
): void {
  playback.position = Math.min(length, Math.max(0, position));
  playback.rate = 0;
}
