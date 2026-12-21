import { intensityFor, lightLevel } from './falloff';
import { PERIOD } from './world';

/**
 * Cells added to the torch range to get the distance from the player at
 * which the fog has swallowed its light. At a range of 0 that leaves the
 * walls of the player's own cell lit, and the far side of the next cell
 * dark.
 */
const TORCH_REACH_MARGIN = 1.1;

export interface TorchLight {
  /** Distance from the player at which the light is gone. */
  readonly reach: number;
  /** Strength of the light; its brightness is this over distance squared. */
  readonly intensity: number;
}

/** The player's torch for a range in cells. */
export function torchLightFor(range: number): TorchLight {
  const reach = (Math.max(0, range) + TORCH_REACH_MARGIN) * PERIOD;
  return { reach, intensity: intensityFor(reach) };
}

/**
 * Torch light (0..1) on a surface facing the torch at a `distance` from
 * the player. The shaders work out the same per pixel.
 */
export function torchBrightness(
  torch: TorchLight,
  distance: number,
  flicker = 1,
): number {
  return lightLevel(torch.intensity * flicker, distance * distance);
}

export function torchFlicker(time: number): number {
  return 0.94 + 0.06 * Math.sin(time * 13) * Math.sin(time * 7.3);
}

/** Irregular flicker in -1..1; `phase` gives each flame its own rhythm. */
export function fireNoise(time: number, phase: number): number {
  return (
    0.5 * Math.sin(time * 17 + phase) +
    0.3 * Math.sin(time * 29.3 + phase * 2.1) +
    0.2 * Math.sin(time * 43.7 + phase * 0.7)
  );
}

export function wallTorchFlicker(time: number): number {
  return 0.93 + 0.07 * fireNoise(time, 0);
}

export function mossPulse(time: number): number {
  return 0.88 + 0.12 * Math.sin(time * 1.3);
}

/** How far the flickering moves the middle of a torch's light, at most. */
export const TORCH_SWAY = 0.035;

/**
 * Where the middle of a flickering light is just now, as an offset from
 * its resting place along x, y (up) and z. `phase` tells lights apart.
 */
export function torchSway(
  time: number,
  phase: number,
): [number, number, number] {
  return [
    TORCH_SWAY * fireNoise(time * 0.7, phase),
    TORCH_SWAY * 0.6 * fireNoise(time * 0.9, phase + 2.3),
    TORCH_SWAY * fireNoise(time * 0.8, phase + 4.1),
  ];
}
