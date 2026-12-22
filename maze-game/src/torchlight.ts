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

/** The brightest the torch makes a surface, as a multiple of full light. */
export const TORCH_PEAK = 1.2;
/**
 * How slowly the light above full approaches the peak: lower takes
 * longer. At 1 a wall two cells from a full torch is within a hundredth
 * of the peak.
 */
export const TORCH_SHOULDER = 1;
/**
 * Share of the flicker left on a surface lit at the peak. None: with a
 * strong torch the cells around the player are lit steadily, and the
 * flicker sets in where the light falls back toward full.
 */
export const PEAK_FLICKER = 0;

/**
 * Squeezes inverse-square light above 1 into 1..TORCH_PEAK, leaving
 * the light and its slope unchanged at 1. Light up to 1 stays as it is.
 */
export function overbright(light: number): number {
  if (light <= 1) {
    return light;
  }
  const room = TORCH_PEAK - 1;
  const eased = Math.pow(
    1 + (light - 1) / (room * TORCH_SHOULDER),
    -TORCH_SHOULDER,
  );
  return 1 + room * (1 - eased);
}

/**
 * What the flicker leaves of a steady brightness. The flicker scales
 * the brightness and not the strength of the torch, so the fog stays
 * where it is; surfaces lit above 1 flicker less, and not at all at
 * the peak.
 */
export function flickered(steady: number, flicker: number): number {
  const over = Math.min(1, Math.max(0, (steady - 1) / (TORCH_PEAK - 1)));
  const share = 1 - (1 - PEAK_FLICKER) * over;
  return steady * (1 - (1 - flicker) * share);
}

/**
 * Torch light (0..TORCH_PEAK) on a surface facing the torch at a
 * `distance` from the player. The shaders work out the same per pixel.
 */
export function torchBrightness(
  torch: TorchLight,
  distance: number,
  flicker = 1,
): number {
  const squared = Math.max(distance * distance, 1e-6);
  const steady =
    torch.intensity > squared
      ? overbright(torch.intensity / squared)
      : lightLevel(torch.intensity, squared);
  return flickered(steady, flicker);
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
