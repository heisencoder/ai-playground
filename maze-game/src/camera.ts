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
  /** Height of the ground under the player, with the upper floor at 0. */
  height: number;
  /** Tilt of the view in radians, on stairs; negative looks down. */
  pitch: number;
}

const QUARTER_TURN = Math.PI / 2;
/**
 * The camera sits this far behind the center of the occupied cell, so the
 * cell's own side walls are inside the field of view.
 */
export const CAMERA_SETBACK = 0.42;
const BUMP_FORWARD = 0.14;
/** Kept short: the wall behind the camera is only a few centimetres away. */
const BUMP_BACKWARD = 0.04;
const ESCAPE_DISTANCE = 0.8;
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

/** Places the camera for a heading, set back from the center of a cell. */
function place(camera: CameraPose, centerX: number, centerY: number): void {
  camera.x = centerX - Math.cos(camera.angle) * CAMERA_SETBACK;
  camera.y = centerY - Math.sin(camera.angle) * CAMERA_SETBACK;
}

/** The point the camera pivots around: where the player stands. */
export function cameraFocus(camera: CameraPose): { x: number; y: number } {
  return {
    x: camera.x + Math.cos(camera.angle) * CAMERA_SETBACK,
    y: camera.y + Math.sin(camera.angle) * CAMERA_SETBACK,
  };
}

/** Camera for a player standing still. */
export function restingCamera(pose: Pose): CameraPose {
  const camera: CameraPose = {
    x: 0,
    y: 0,
    angle: directionAngle(pose.dir),
    bob: 0,
    fade: 0,
    height: 0,
    pitch: 0,
  };
  place(camera, cellCenter(pose.x), cellCenter(pose.y));
  return camera;
}

/** Camera part-way through the animation for a step; `progress` is 0..1. */
export function sampleCamera(event: StepEvent, progress: number): CameraPose {
  const t = clamp01(progress);
  const eased = easeInOut(t);
  const camera = restingCamera(event.from);
  const arc = Math.sin(Math.PI * t);
  const fromX = cellCenter(event.from.x);
  const fromY = cellCenter(event.from.y);
  switch (event.kind) {
    case 'turn':
      camera.angle += event.turn * QUARTER_TURN * eased;
      place(camera, fromX, fromY);
      break;
    case 'move':
      place(
        camera,
        fromX + (cellCenter(event.to.x) - fromX) * eased,
        fromY + (cellCenter(event.to.y) - fromY) * eased,
      );
      camera.bob = arc * BOB_AMOUNT;
      break;
    case 'bump': {
      const reach =
        event.moveDir === event.from.dir ? BUMP_FORWARD : BUMP_BACKWARD;
      camera.x += DX[event.moveDir] * reach * arc;
      camera.y += DY[event.moveDir] * reach * arc;
      break;
    }
    case 'escape':
      camera.x += DX[event.moveDir] * ESCAPE_DISTANCE * eased;
      camera.y += DY[event.moveDir] * ESCAPE_DISTANCE * eased;
      camera.fade = t;
      break;
  }
  return camera;
}
