import { describe, expect, it } from 'vitest';
import { directionAngle } from './camera';
import { step, type Pose } from './game';
import { East, North, South, West } from './maze';
import {
  advancePlayback,
  buildReplayPath,
  FAST_RATE,
  replayLength,
  replayStepsPerSecond,
  sampleReplay,
  seek,
  togglePlay,
  toggleRate,
  type Playback,
} from './replay';
import { buildMaze, createGameFromMaze } from './testing';

const HISTORY: Pose[] = [
  { x: 0, y: 1, dir: North },
  { x: 0, y: 1, dir: East },
  { x: 1, y: 1, dir: East },
  { x: 1, y: 1, dir: North },
  { x: 1, y: 0, dir: North },
];

describe('history recording', () => {
  // Two cells side by side; start on the left, exit above the right one.
  const maze = buildMaze(2, 1, [[0, 0, East]], { x: 0, y: 0 }, { x: 1, y: 0 });
  const config = { width: 2, height: 1, seed: 'unused' };

  it('starts with the starting pose', () => {
    const state = createGameFromMaze(config, maze, new Set());
    expect(state.history).toMatchObject([{ x: 0, y: 0, dir: North }]);
  });

  it('records moves and turns but not bumps or the escape itself', () => {
    const state = createGameFromMaze(config, maze, new Set());
    step(state, 'forward'); // bump
    step(state, 'turnRight');
    step(state, 'forward');
    step(state, 'backward');
    step(state, 'forward');
    step(state, 'turnLeft');
    expect(step(state, 'forward')?.kind).toBe('escape');
    expect(state.history).toMatchObject([
      { x: 0, y: 0, dir: North },
      { x: 0, y: 0, dir: East },
      { x: 1, y: 0, dir: East },
      { x: 0, y: 0, dir: East },
      { x: 1, y: 0, dir: East },
      { x: 1, y: 0, dir: North },
    ]);
  });
});

describe('buildReplayPath', () => {
  it('places each pose at its cell center', () => {
    const points = buildReplayPath(HISTORY, false);
    expect(points).toHaveLength(HISTORY.length);
    expect(points[0]).toMatchObject({
      x: 0.5,
      y: 1.5,
      angle: directionAngle(North),
    });
    expect(points[2]).toMatchObject({
      x: 1.5,
      y: 1.5,
      angle: directionAngle(East),
    });
    expect(replayLength(points)).toBe(4);
  });

  it('adds a final step north out of the maze after an escape', () => {
    const points = buildReplayPath(HISTORY, true);
    expect(points).toHaveLength(HISTORY.length + 1);
    const last = points[points.length - 1];
    expect(last.x).toBe(1.5);
    expect(last.y).toBeLessThan(0);
  });

  it('handles an empty history', () => {
    expect(buildReplayPath([], true)).toEqual([]);
    expect(replayLength([])).toBe(0);
    expect(sampleReplay([], 3)).toMatchObject({ x: 0, y: 0, angle: 0 });
  });
});

describe('sampleReplay', () => {
  const points = buildReplayPath(HISTORY, false);

  it('returns the recorded points at whole steps', () => {
    expect(sampleReplay(points, 0)).toEqual(points[0]);
    expect(sampleReplay(points, 2)).toEqual(points[2]);
    expect(sampleReplay(points, 4)).toEqual(points[4]);
  });

  it('interpolates position between steps', () => {
    const mid = sampleReplay(points, 1.5);
    expect(mid.x).toBeCloseTo(1);
    expect(mid.y).toBeCloseTo(1.5);
  });

  it('interpolates turns the short way round', () => {
    expect(sampleReplay(points, 0.5).angle).toBeCloseTo(-Math.PI / 4);
    const wrap = buildReplayPath(
      [
        { x: 0, y: 0, dir: South },
        { x: 0, y: 0, dir: West },
        { x: 0, y: 0, dir: North },
      ],
      false,
    );
    // South (90°) to west (180°), then west to north (-90°, i.e. 270°).
    expect(sampleReplay(wrap, 0.5).angle).toBeCloseTo((Math.PI * 3) / 4);
    expect(sampleReplay(wrap, 1.5).angle).toBeCloseTo((Math.PI * 5) / 4);
  });

  it('clamps out-of-range positions', () => {
    expect(sampleReplay(points, -3)).toEqual(points[0]);
    expect(sampleReplay(points, 99)).toEqual(points[4]);
  });
});

describe('playback', () => {
  const length = 100;
  const speed = replayStepsPerSecond(length);

  it('picks a duration between 4 and 20 seconds', () => {
    expect(10 / replayStepsPerSecond(10)).toBeCloseTo(4);
    expect(100 / replayStepsPerSecond(100)).toBeCloseTo(12);
    expect(1000 / replayStepsPerSecond(1000)).toBeCloseTo(20);
    expect(replayStepsPerSecond(0)).toBeGreaterThan(0);
  });

  it('advances while playing and stays put while paused', () => {
    const playback: Playback = { position: 10, rate: 1 };
    advancePlayback(playback, 1, length);
    expect(playback.position).toBeCloseTo(10 + speed);
    playback.rate = 0;
    advancePlayback(playback, 1, length);
    expect(playback.position).toBeCloseTo(10 + speed);
  });

  it('pauses at the end', () => {
    const playback: Playback = { position: 99, rate: 1 };
    advancePlayback(playback, 5, length);
    expect(playback).toEqual({ position: length, rate: 0 });
  });

  it('rewinds and pauses at the start', () => {
    const playback: Playback = { position: 50, rate: 0 };
    toggleRate(playback, -FAST_RATE);
    advancePlayback(playback, 1, length);
    expect(playback.position).toBeCloseTo(50 - FAST_RATE * speed);
    advancePlayback(playback, 60, length);
    expect(playback).toEqual({ position: 0, rate: 0 });
  });

  it('fast-forwards, and pressing the button again pauses', () => {
    const playback: Playback = { position: 0, rate: 1 };
    toggleRate(playback, FAST_RATE);
    advancePlayback(playback, 1, length);
    expect(playback.position).toBeCloseTo(FAST_RATE * speed);
    toggleRate(playback, FAST_RATE);
    expect(playback.rate).toBe(0);
  });

  it('toggles play and restarts from the beginning at the end', () => {
    const playback: Playback = { position: 40, rate: 0 };
    togglePlay(playback, length);
    expect(playback.rate).toBe(1);
    togglePlay(playback, length);
    expect(playback.rate).toBe(0);
    playback.position = length;
    togglePlay(playback, length);
    expect(playback).toEqual({ position: 0, rate: 1 });
  });

  it('seeks within range and pauses', () => {
    const playback: Playback = { position: 5, rate: 1 };
    seek(playback, 42, length);
    expect(playback).toEqual({ position: 42, rate: 0 });
    seek(playback, -9, length);
    expect(playback.position).toBe(0);
    seek(playback, 999, length);
    expect(playback.position).toBe(length);
  });
});

describe('starting from either end', () => {
  it('keeps playing after a frame in which no time has passed', () => {
    const forward: Playback = { position: 0, rate: 1 };
    advancePlayback(forward, 0, 10);
    expect(forward).toEqual({ position: 0, rate: 1 });

    const backward: Playback = { position: 10, rate: -FAST_RATE };
    advancePlayback(backward, 0, 10);
    expect(backward).toEqual({ position: 10, rate: -FAST_RATE });
  });
});
