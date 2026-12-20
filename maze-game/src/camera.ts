import type { Pose, StepEvent } from './game';
import { DX, DY, type Direction } from './maze';
import { cellCenter } from './world';

/** Continuous camera placement in world space. */
export interface CameraPose {
  x: number;
  y: number;
  /** Heading in radians; 0 faces east, increasing clockwise on the map. */
  angle: number;
  /** Vertical view offset as a fraction of screen height (head bob). */
  bob: number;
  /** 0..1 white-out used when stepping through the exit. */
  fade: number;
}

const QUARTER_TURN = Math.PI / 2;
const BUMP_DISTANCE = 0.14;
const ESCAPE_DISTANCE = 0.38;
const BOB_AMOUNT = 0.012;

export function directionAngle(dir: Direction): number {
  return (dir - 1) * QUARTER_TURN;
}

export function easeInOut(t: number): number {
  return t * t * (3 - 2 * t);
}

export function clamp01(t: number): number {
  return Math.min(1, Math.max(0, t));
}

/** Camera for a player standing still. */
export function restingCamera(pose: Pose): CameraPose {
  return {
    x: cellCenter(pose.x),
    y: cellCenter(pose.y),
    angle: directionAngle(pose.dir),
    bob: 0,
    fade: 0,
  };
}

/** Camera part-way through the animation for a step; `progress` is 0..1. */
export function sampleCamera(event: StepEvent, progress: number): CameraPose {
  const t = clamp01(progress);
  const eased = easeInOut(t);
  const camera = restingCamera(event.from);
  const arc = Math.sin(Math.PI * t);
  switch (event.kind) {
    case 'turn':
      camera.angle += event.turn * QUARTER_TURN * eased;
      break;
    case 'move':
      camera.x += (cellCenter(event.to.x) - camera.x) * eased;
      camera.y += (cellCenter(event.to.y) - camera.y) * eased;
      camera.bob = arc * BOB_AMOUNT;
      break;
    case 'bump':
      camera.x += DX[event.moveDir] * BUMP_DISTANCE * arc;
      camera.y += DY[event.moveDir] * BUMP_DISTANCE * arc;
      break;
    case 'escape':
      camera.x += DX[event.moveDir] * ESCAPE_DISTANCE * eased;
      camera.y += DY[event.moveDir] * ESCAPE_DISTANCE * eased;
      camera.fade = t;
      break;
  }
  return camera;
}
