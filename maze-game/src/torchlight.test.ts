import { describe, expect, it } from 'vitest';
import { CAMERA_SETBACK } from './camera';
import { TORCH_MAX, TORCH_MIN, TORCH_START } from './torch';
import {
  fireNoise,
  mossPulse,
  torchBrightness,
  torchFlicker,
  torchLightFor,
  wallTorchFlicker,
} from './torchlight';
import { CELL_SIZE, PERIOD } from './world';

/** From the camera to the wall straight ahead of a player in a closed cell. */
const FRONT_WALL = CAMERA_SETBACK + CELL_SIZE / 2;

describe('torchLightFor', () => {
  it('reaches farther and burns no dimmer as the range grows', () => {
    let previous = torchLightFor(TORCH_MIN);
    for (let range = TORCH_MIN + 0.5; range <= TORCH_MAX; range += 0.5) {
      const torch = torchLightFor(range);
      expect(torch.reach).toBeGreaterThan(previous.reach);
      expect(torch.fade).toBeGreaterThanOrEqual(previous.fade);
      expect(torch.power).toBeGreaterThanOrEqual(previous.power);
      previous = torch;
    }
    expect(torchLightFor(TORCH_START).power).toBe(1);
  });

  it('goes dark one cell past the range, measured from the player', () => {
    const torch = torchLightFor(3);
    const edge = 4 * PERIOD + CAMERA_SETBACK;
    expect(torchBrightness(torch, edge - 0.05)).toBeGreaterThan(0);
    expect(torchBrightness(torch, edge)).toBe(0);
  });
});

describe('torchBrightness', () => {
  it('fades with distance', () => {
    const torch = torchLightFor(TORCH_START);
    let previous = torchBrightness(torch, 0.2);
    for (let distance = 0.6; distance < torch.reach; distance += 0.4) {
      const light = torchBrightness(torch, distance);
      expect(light).toBeLessThanOrEqual(previous);
      previous = light;
    }
  });

  it('still shows the wall straight ahead when the torch is at its lowest', () => {
    const torch = torchLightFor(TORCH_MIN);
    const light = torchBrightness(torch, FRONT_WALL);
    expect(light).toBeGreaterThan(0.25);
    // Dim, not at full brightness.
    expect(light).toBeLessThan(0.6);
  });

  it('brings a wall into view gradually as the player steps toward it', () => {
    // At the lowest range, a wall two cells ahead is out of reach; it
    // brightens over the whole step toward it instead of popping in.
    const torch = torchLightFor(TORCH_MIN);
    const STEPS = 10;
    let previous = torchBrightness(torch, FRONT_WALL + PERIOD);
    expect(previous).toBe(0);
    let largestJump = 0;
    for (let i = 1; i <= STEPS; i++) {
      const distance = FRONT_WALL + PERIOD * (1 - i / STEPS);
      const light = torchBrightness(torch, distance);
      largestJump = Math.max(largestJump, light - previous);
      previous = light;
    }
    expect(previous).toBeGreaterThan(0.25);
    expect(largestJump).toBeLessThan(previous / 3);
  });

  it('follows the flicker', () => {
    const torch = torchLightFor(TORCH_START);
    expect(torchBrightness(torch, 2, 0.9)).toBeLessThan(
      torchBrightness(torch, 2, 1),
    );
  });
});

describe('flicker', () => {
  it('stays within a narrow band around full brightness', () => {
    for (let time = 0; time < 20; time += 0.013) {
      expect(Math.abs(fireNoise(time, 1.7))).toBeLessThanOrEqual(1);
      for (const level of [
        torchFlicker(time),
        wallTorchFlicker(time),
        mossPulse(time),
      ]) {
        expect(level).toBeGreaterThan(0.75);
        expect(level).toBeLessThanOrEqual(1);
      }
    }
  });

  it('changes over time', () => {
    expect(wallTorchFlicker(0.1)).not.toBe(wallTorchFlicker(0.2));
    expect(torchFlicker(0.1)).not.toBe(torchFlicker(0.2));
  });
});
