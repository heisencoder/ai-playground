import { describe, expect, it } from 'vitest';
import { FOG_START } from './falloff';
import { TORCH_MAX, TORCH_MIN, TORCH_START } from './torch';
import {
  fireNoise,
  mossPulse,
  torchBrightness,
  TORCH_PEAK,
  torchFlicker,
  torchLightFor,
  TORCH_SWAY,
  torchSway,
  wallTorchFlicker,
} from './torchlight';
import { CELL_SIZE, PERIOD } from './world';

/** From the player to the walls of the cell the player stands in. */
const OWN_WALL = CELL_SIZE / 2;

describe('torchLightFor', () => {
  it('reaches farther and burns brighter as the range grows', () => {
    let previous = torchLightFor(TORCH_MIN);
    for (let range = TORCH_MIN + 0.5; range <= TORCH_MAX; range += 0.5) {
      const torch = torchLightFor(range);
      expect(torch.reach).toBeGreaterThan(previous.reach);
      expect(torch.intensity).toBeGreaterThan(previous.intensity);
      previous = torch;
    }
  });

  it('goes dark a little over one cell past the range', () => {
    const torch = torchLightFor(3);
    expect(torch.reach).toBeGreaterThan(4 * PERIOD);
    expect(torch.reach).toBeLessThan(4.5 * PERIOD);
    expect(torchBrightness(torch, torch.reach - 0.05)).toBeGreaterThan(0);
    expect(torchBrightness(torch, torch.reach)).toBe(0);
  });
});

describe('torchBrightness', () => {
  it('falls off with the square of the distance until the fog sets in', () => {
    const torch = torchLightFor(TORCH_START);
    const near = Math.sqrt(torch.intensity) * 1.1;
    const far = Math.sqrt(torch.intensity / FOG_START) * 0.99;
    expect(far).toBeGreaterThan(near);
    for (const distance of [near, (near + far) / 2, far]) {
      expect(torchBrightness(torch, distance)).toBeCloseTo(
        torch.intensity / (distance * distance),
        10,
      );
    }
  });

  it('still shows the walls of the own cell when the torch is at its lowest', () => {
    const torch = torchLightFor(TORCH_MIN);
    const light = torchBrightness(torch, OWN_WALL);
    expect(light).toBeGreaterThan(0.5);
    // Dim, not at full brightness.
    expect(light).toBeLessThan(0.85);
    // The far wall of the next cell is in the dark.
    expect(torchBrightness(torch, OWN_WALL + PERIOD)).toBe(0);
  });

  it('brings a wall into view gradually as the player steps toward it', () => {
    const torch = torchLightFor(TORCH_MIN);
    const STEPS = 10;
    let previous = torchBrightness(torch, OWN_WALL + PERIOD);
    expect(previous).toBe(0);
    let largestJump = 0;
    for (let i = 1; i <= STEPS; i++) {
      const distance = OWN_WALL + PERIOD * (1 - i / STEPS);
      const light = torchBrightness(torch, distance);
      largestJump = Math.max(largestJump, light - previous);
      previous = light;
    }
    expect(previous).toBeGreaterThan(0.5);
    expect(largestJump).toBeLessThan(previous / 2);
  });

  it('follows the flicker', () => {
    const torch = torchLightFor(TORCH_START);
    const distance = torch.reach * 0.6;
    expect(torchBrightness(torch, distance, 0.9)).toBeLessThan(
      torchBrightness(torch, distance, 1),
    );
  });

  it('goes past full brightness close to a strong torch, up to the peak', () => {
    const torch = torchLightFor(TORCH_MAX);
    expect(torchBrightness(torch, PERIOD * 2)).toBeGreaterThan(1.18);
    expect(torchBrightness(torch, PERIOD * 2)).toBeLessThan(TORCH_PEAK);
    expect(TORCH_PEAK).toBeCloseTo(1.2, 10);
    expect(torchBrightness(torch, 0.01)).toBeLessThanOrEqual(TORCH_PEAK);
  });

  it('passes full brightness without a kink', () => {
    const torch = torchLightFor(TORCH_MAX);
    const full = Math.sqrt(torch.intensity);
    const STEP = 0.001;
    const before =
      torchBrightness(torch, full + STEP) - torchBrightness(torch, full);
    const after =
      torchBrightness(torch, full) - torchBrightness(torch, full - STEP);
    expect(torchBrightness(torch, full)).toBeCloseTo(1, 10);
    expect(after / before).toBeCloseTo(1, 1);
  });

  it('gets brighter all the way to the torch', () => {
    const torch = torchLightFor(TORCH_MAX);
    let previous = 0;
    for (let distance = torch.reach; distance > 0.05; distance -= 0.05) {
      const light = torchBrightness(torch, distance);
      expect(light).toBeGreaterThanOrEqual(previous);
      previous = light;
    }
  });

  it('flickers in step with its brightness, so the fog stays in place', () => {
    const torch = torchLightFor(TORCH_MAX);
    // Where the fog sets in the light is steep; the flicker must not
    // move that edge, which would make the far end flicker the most.
    for (const share of [0.5, 0.75, 0.9, 0.99]) {
      const distance = torch.reach * share;
      expect(torchBrightness(torch, distance, 0.9)).toBeCloseTo(
        0.9 * torchBrightness(torch, distance),
        10,
      );
    }
  });

  it('hardly flickers on the brightest surfaces', () => {
    const torch = torchLightFor(TORCH_MAX);
    const swing = (distance: number): number =>
      1 -
      torchBrightness(torch, distance, 0.9) / torchBrightness(torch, distance);
    expect(swing(OWN_WALL)).toBeLessThan(swing(PERIOD * 2));
    expect(swing(PERIOD * 2)).toBeLessThan(swing(PERIOD * 5));
    expect(swing(OWN_WALL)).toBeLessThan(0.002);
    expect(swing(PERIOD * 5)).toBeCloseTo(0.1, 10);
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

describe('torchSway', () => {
  it('moves the light a little, and never far', () => {
    let widest = 0;
    for (let time = 0; time < 20; time += 0.05) {
      for (const offset of torchSway(time, 0)) {
        expect(Math.abs(offset)).toBeLessThanOrEqual(TORCH_SWAY);
        widest = Math.max(widest, Math.abs(offset));
      }
    }
    expect(widest).toBeGreaterThan(TORCH_SWAY / 3);
  });

  it('changes smoothly from frame to frame', () => {
    const frame = 1 / 60;
    for (let time = 0; time < 5; time += frame) {
      const before = torchSway(time, 0);
      const after = torchSway(time + frame, 0);
      for (let axis = 0; axis < 3; axis++) {
        expect(Math.abs(after[axis] - before[axis])).toBeLessThan(
          TORCH_SWAY / 2,
        );
      }
    }
  });

  it('moves lights with different phases differently', () => {
    expect(torchSway(1, 0)).not.toEqual(torchSway(1, 1.7));
  });
});
