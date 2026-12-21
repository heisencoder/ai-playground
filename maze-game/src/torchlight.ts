import { CAMERA_SETBACK } from './camera';
import { PERIOD } from './world';

/**
 * Brightness of the player's torch. The same formula runs per pixel in the
 * shaders (see `LIGHTING_GLSL`), which take these constants from here.
 */
export const AMBIENT = 0.05;
export const LIGHT_POWER = 1.5;
export const LIGHT_FALLOFF = 0.4;
/**
 * Cells added to the torch range to get the distance from the player at
 * which its light has faded to nothing.
 */
const TORCH_REACH_MARGIN = 1;
/** Longest distance over which the torch light fades out before its reach. */
const TORCH_FADE = 2 * PERIOD;
/**
 * Cells added to the torch range to get the fade distance of a dim torch.
 * With a range of 0 the fade starts inside the player's own cell and ends
 * part-way into the next, so a wall ahead brightens gradually over most of
 * the step toward it instead of appearing all at once.
 */
const TORCH_FADE_MARGIN = 0.75;
/** Brightness of the torch at a range of 0, as a share of its full power. */
const TORCH_MIN_POWER = 0.55;
/** Range, in cells, at and above which the torch burns at full power. */
const TORCH_FULL_POWER_RANGE = 2;

export interface TorchLight {
  /** Distance from the camera at which the light has faded to nothing. */
  readonly reach: number;
  /** Distance over which it fades out before that. */
  readonly fade: number;
  /** Overall brightness, lower when the torch is nearly out. */
  readonly power: number;
}

/** Shape of the player's torch light for a range in cells. */
export function torchLightFor(range: number): TorchLight {
  return {
    // The camera sits behind the player; the range is measured from the
    // player, so the reach from the camera is that much longer.
    reach: (range + TORCH_REACH_MARGIN) * PERIOD + CAMERA_SETBACK,
    fade: Math.min(TORCH_FADE, (range + TORCH_FADE_MARGIN) * PERIOD),
    power:
      TORCH_MIN_POWER +
      (1 - TORCH_MIN_POWER) *
        Math.min(1, Math.max(0, range) / TORCH_FULL_POWER_RANGE),
  };
}

/**
 * Torch light (0..1) on a surface facing the camera at a horizontal
 * `distance` from it.
 */
export function torchBrightness(
  torch: TorchLight,
  distance: number,
  flicker = 1,
): number {
  const fade = (torch.reach - distance) / torch.fade;
  if (fade <= 0) {
    return 0;
  }
  const light =
    (LIGHT_POWER * flicker) / (1 + distance * distance * LIGHT_FALLOFF);
  return (
    Math.min(1, Math.max(AMBIENT, light)) * Math.min(1, fade) * torch.power
  );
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
