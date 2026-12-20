import { describe, expect, it } from 'vitest';
import {
  clamp01,
  directionAngle,
  easeInOut,
  restingCamera,
  sampleCamera,
} from './camera';
import type { StepEvent, StepKind } from './game';
import { East, North, South, West } from './maze';
import { cellCenter } from './world';

const FROM = { x: 2, y: 3, dir: North } as const;

function event(kind: StepKind, overrides: Partial<StepEvent> = {}): StepEvent {
  return {
    kind,
    from: FROM,
    to: FROM,
    moveDir: North,
    turn: 0,
    collectedGem: false,
    ...overrides,
  };
}

describe('camera', () => {
  it('maps directions to headings', () => {
    expect(directionAngle(East)).toBe(0);
    expect(directionAngle(North)).toBeCloseTo(-Math.PI / 2);
    expect(directionAngle(South)).toBeCloseTo(Math.PI / 2);
    expect(directionAngle(West)).toBeCloseTo(Math.PI);
  });

  it('eases smoothly between 0 and 1', () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(0.5)).toBe(0.5);
    expect(easeInOut(1)).toBe(1);
    expect(clamp01(-2)).toBe(0);
    expect(clamp01(2)).toBe(1);
  });

  it('rests at the centre of the cell', () => {
    expect(restingCamera(FROM)).toEqual({
      x: cellCenter(2),
      y: cellCenter(3),
      angle: directionAngle(North),
      bob: 0,
      fade: 0,
    });
  });

  it('interpolates a move from one cell to the next', () => {
    const move = event('move', { to: { x: 2, y: 2, dir: North } });
    expect(sampleCamera(move, 0)).toEqual(restingCamera(FROM));
    expect(sampleCamera(move, 0.5).y).toBeCloseTo(
      (cellCenter(3) + cellCenter(2)) / 2,
    );
    expect(sampleCamera(move, 0.5).bob).toBeGreaterThan(0);
    const end = sampleCamera(move, 1);
    expect(end.y).toBeCloseTo(cellCenter(2));
    expect(end.bob).toBeCloseTo(0);
    expect(sampleCamera(move, 5)).toEqual(end);
  });

  it('rotates a quarter turn in the requested direction', () => {
    const right = event('turn', { turn: 1, to: { ...FROM, dir: East } });
    expect(sampleCamera(right, 1).angle).toBeCloseTo(directionAngle(East));
    const left = event('turn', { turn: -1, to: { ...FROM, dir: West } });
    expect(sampleCamera(left, 1).angle).toBeCloseTo(-Math.PI);
    expect(sampleCamera(left, 0.5).angle).toBeCloseTo((-Math.PI * 3) / 4);
  });

  it('nudges toward a wall and back on a bump', () => {
    const bump = event('bump', { moveDir: South });
    expect(sampleCamera(bump, 0.5).y).toBeGreaterThan(cellCenter(3));
    expect(sampleCamera(bump, 1).y).toBeCloseTo(cellCenter(3));
  });

  it('fades out while stepping through the exit', () => {
    const escape = event('escape');
    const end = sampleCamera(escape, 1);
    expect(end.fade).toBe(1);
    expect(end.y).toBeLessThan(cellCenter(3));
    // Stays inside the cell so the view never clips through the wall.
    expect(cellCenter(3) - end.y).toBeLessThan(0.5);
  });
});
