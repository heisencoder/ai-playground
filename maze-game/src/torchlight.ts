import { intensityFor, lightLevel, MIN_DISTANCE_SQUARED } from './falloff';
import { clamp01 } from './math';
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
  const over = clamp01((steady - 1) / (TORCH_PEAK - 1));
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
  const squared = Math.max(distance * distance, MIN_DISTANCE_SQUARED);
  const steady =
    torch.intensity > squared
      ? overbright(torch.intensity / squared)
      : lightLevel(torch.intensity, squared);
  return flickered(steady, flicker);
}

/** How far each light dims as it flickers or pulses, as a share of itself. */
const TORCH_FLICKER_DEPTH = 0.06;
const WALL_TORCH_FLICKER_DEPTH = 0.07;
const MOSS_PULSE_DEPTH = 0.12;
/** The two rhythms of the player's torch, and that of the moss, in rad/s. */
const TORCH_FLICKER_RATES = [13, 7.3] as const;
const MOSS_PULSE_RATE = 1.3;

/** A light that is `1 - depth` at rest and wavers by `depth` either way. */
function wavering(depth: number, wave: number): number {
  return 1 - depth + depth * wave;
}

export function torchFlicker(time: number): number {
  const [fast, slow] = TORCH_FLICKER_RATES;
  return wavering(
    TORCH_FLICKER_DEPTH,
    Math.sin(time * fast) * Math.sin(time * slow),
  );
}

/**
 * The sine waves that add up to the flicker of a flame: the share of each,
 * its rate in radians a second, and how much of a flame's phase it takes.
 * The shaders build the same sum from this table.
 */
export const FIRE_WAVES = [
  { weight: 0.5, rate: 17, phase: 1 },
  { weight: 0.3, rate: 29.3, phase: 2.1 },
  { weight: 0.2, rate: 43.7, phase: 0.7 },
] as const;

/** Irregular flicker in -1..1; `phase` gives each flame its own rhythm. */
export function fireNoise(time: number, phase: number): number {
  return FIRE_WAVES.reduce(
    (sum, wave) =>
      sum + wave.weight * Math.sin(time * wave.rate + phase * wave.phase),
    0,
  );
}

export function wallTorchFlicker(time: number): number {
  return wavering(WALL_TORCH_FLICKER_DEPTH, fireNoise(time, 0));
}

export function mossPulse(time: number): number {
  return wavering(MOSS_PULSE_DEPTH, Math.sin(time * MOSS_PULSE_RATE));
}

/** How far the flickering moves the middle of a torch's light, at most. */
export const TORCH_SWAY = 0.035;

/**
 * The sway along each axis: how fast it runs next to the flicker, where in
 * its rhythm it starts, and for up and down, its share of the full sway.
 */
const SWAY_X = { rate: 0.7, phase: 0 };
const SWAY_Y = { rate: 0.9, phase: 2.3, share: 0.6 };
const SWAY_Z = { rate: 0.8, phase: 4.1 };

/**
 * Where the middle of a flickering light is just now, as an offset from
 * its resting place along x, y (up) and z. `phase` tells lights apart.
 */
export function torchSway(
  time: number,
  phase: number,
): [number, number, number] {
  return [
    TORCH_SWAY * fireNoise(time * SWAY_X.rate, phase + SWAY_X.phase),
    TORCH_SWAY *
      SWAY_Y.share *
      fireNoise(time * SWAY_Y.rate, phase + SWAY_Y.phase),
    TORCH_SWAY * fireNoise(time * SWAY_Z.rate, phase + SWAY_Z.phase),
  ];
}
