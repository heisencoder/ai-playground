import { describe, expect, it } from 'vitest';
import {
  cameraFocus,
  CAMERA_SETBACK,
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
    firstVisit: false,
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

  it('rests at the back of the cell, looking across it', () => {
    const camera = restingCamera(FROM);
    expect(camera.x).toBeCloseTo(cellCenter(2));
    // Facing north, "back" is toward larger y.
    expect(camera.y).toBeCloseTo(cellCenter(3) + CAMERA_SETBACK);
    expect(camera.angle).toBe(directionAngle(North));
    expect(restingCamera({ ...FROM, dir: East }).x).toBeCloseTo(
      cellCenter(2) - CAMERA_SETBACK,
    );
    expect(cameraFocus(camera).x).toBeCloseTo(cellCenter(2));
    expect(cameraFocus(camera).y).toBeCloseTo(cellCenter(3));
  });

  it('stays inside the cell with its side walls in view', () => {
    // The cell is 1 unit across, so the camera must be within 0.5 of center,
    // and far enough back that the walls 0.5 to each side are in the frame.
    expect(CAMERA_SETBACK).toBeLessThan(0.5);
    expect(CAMERA_SETBACK).toBeGreaterThan(0.25);
  });

  it('interpolates a move from one cell to the next', () => {
    const move = event('move', { to: { x: 2, y: 2, dir: North } });
    expect(sampleCamera(move, 0)).toEqual(restingCamera(FROM));
    expect(sampleCamera(move, 0.5).y).toBeCloseTo(
      (cellCenter(3) + cellCenter(2)) / 2 + CAMERA_SETBACK,
    );
    expect(sampleCamera(move, 0.5).bob).toBeGreaterThan(0);
    const end = sampleCamera(move, 1);
    expect(end.y).toBeCloseTo(restingCamera(move.to).y);
    expect(end.bob).toBeCloseTo(0);
    expect(sampleCamera(move, 5)).toEqual(end);
  });

  it('pivots around the cell center while turning', () => {
    const right = event('turn', { turn: 1, to: { ...FROM, dir: East } });
    const end = sampleCamera(right, 1);
    expect(end.angle).toBeCloseTo(directionAngle(East));
    expect(end.x).toBeCloseTo(restingCamera(right.to).x);
    expect(end.y).toBeCloseTo(restingCamera(right.to).y);
    for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
      const focus = cameraFocus(sampleCamera(right, progress));
      expect(focus.x).toBeCloseTo(cellCenter(2));
      expect(focus.y).toBeCloseTo(cellCenter(3));
    }
    const left = event('turn', { turn: -1, to: { ...FROM, dir: West } });
    expect(sampleCamera(left, 1).angle).toBeCloseTo(-Math.PI);
    expect(sampleCamera(left, 0.5).angle).toBeCloseTo((-Math.PI * 3) / 4);
  });

  it('nudges toward a wall and back on a bump, without leaving the cell', () => {
    const rest = restingCamera(FROM);
    const forward = event('bump', { moveDir: North });
    expect(sampleCamera(forward, 0.5).y).toBeLessThan(rest.y);
    expect(sampleCamera(forward, 1).y).toBeCloseTo(rest.y);
    const backward = event('bump', { moveDir: South });
    const peak = sampleCamera(backward, 0.5);
    expect(peak.y).toBeGreaterThan(rest.y);
    expect(peak.y - cellCenter(3)).toBeLessThan(0.5);
  });

  it('fades out while stepping through the exit', () => {
    const escape = event('escape');
    const end = sampleCamera(escape, 1);
    expect(end.fade).toBe(1);
    // Ends ahead of the cell center but short of the wall, so the view never
    // clips through it.
    expect(end.y).toBeLessThan(cellCenter(3));
    expect(cellCenter(3) - end.y).toBeLessThan(0.5);
  });
});
