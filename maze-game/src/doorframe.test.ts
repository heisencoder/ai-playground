import { describe, expect, it } from 'vitest';
import {
  createDoorFrames,
  DOOR_ARCH,
  DOOR_FRAME_WIDTH,
  DOOR_JAMB,
  DOOR_SQUARE,
  DOOR_STYLES,
  DOOR_TIMBER,
  doorClearance,
  doorOpening,
  doorOutline,
  EXIT_DOOR_STYLE,
  FRAME_CHANNELS,
} from './doorframe';

describe('doorClearance', () => {
  it('stays above eye level and below the ceiling for every style', () => {
    for (const style of DOOR_STYLES) {
      for (let u = 0; u <= 1; u += 0.05) {
        expect(doorClearance(style, u)).toBeGreaterThan(0.5);
        expect(doorClearance(style, u)).toBeLessThan(1);
      }
    }
  });

  it('gives an arch a curved top and a square doorway a flat one', () => {
    expect(doorClearance(DOOR_ARCH, 0.5)).toBeGreaterThan(
      doorClearance(DOOR_ARCH, 0.25),
    );
    expect(doorClearance(DOOR_ARCH, 0.25)).toBeGreaterThan(
      doorClearance(DOOR_ARCH, 0.05),
    );
    expect(doorClearance(DOOR_SQUARE, 0.3)).toBe(
      doorClearance(DOOR_SQUARE, 0.5),
    );
  });
});

describe('doorways', () => {
  it('are open between their posts and closed where a post stands', () => {
    for (const style of DOOR_STYLES) {
      expect(doorOpening(style, DOOR_JAMB / 2)).toBe(0);
      expect(doorOpening(style, 1 - DOOR_JAMB / 2)).toBe(0);
      expect(doorOpening(style, 0.5)).toBe(doorClearance(style, 0.5));
    }
  });

  it('give the exit a style of its own choosing from the list', () => {
    expect(DOOR_STYLES).toContain(EXIT_DOOR_STYLE);
  });
});

describe('doorOutline', () => {
  it('runs from the foot of one post, over the top, to the foot of the other', () => {
    for (const style of DOOR_STYLES) {
      const { points, along, length } = doorOutline(style);
      expect(points[0]).toEqual([DOOR_JAMB, 0]);
      expect(points[points.length - 1]).toEqual([1 - DOOR_JAMB, 0]);
      expect(along).toHaveLength(points.length);
      expect(along[0]).toBe(0);
      expect(along[along.length - 1]).toBeCloseTo(1);
      for (let i = 1; i < along.length; i++) {
        expect(along[i]).toBeGreaterThanOrEqual(along[i - 1]);
      }
      // Up one side, across and down the other.
      expect(length).toBeGreaterThan(2 * 0.5 + (1 - 2 * DOOR_JAMB));
      for (const [u, h] of points.slice(1, -1)) {
        expect(h).toBeCloseTo(doorOpening(style, u), 5);
      }
    }
  });
});

describe('createDoorFrames', () => {
  const SIZE = 64;
  const frames = createDoorFrames(SIZE);
  const at = (style: number, u: number, h: number, channel: number): number =>
    frames[style][
      (Math.floor(h * SIZE) * SIZE + Math.floor(u * SIZE)) * FRAME_CHANNELS +
        channel
    ];

  it('marks the opening and the band of the frame around it', () => {
    for (const style of DOOR_STYLES) {
      expect(frames[style]).toHaveLength(SIZE * SIZE * FRAME_CHANNELS);
      // Inside the opening.
      expect(at(style, 0.5, 0.2, 0)).toBe(0);
      // On a post, and just above the top of the opening.
      expect(at(style, DOOR_JAMB / 2, 0.3, 0)).toBeLessThan(255);
      expect(at(style, DOOR_JAMB / 2, 0.3, 0)).toBeGreaterThan(0);
      expect(
        at(style, 0.5, doorClearance(style, 0.5) + DOOR_FRAME_WIDTH / 2, 0),
      ).toBeLessThan(255);
    }
    // Plain wall shows above the square doorway's lintel.
    expect(at(DOOR_SQUARE, 0.5, 0.95, 0)).toBe(255);
  });

  it('records how far along the outline each part of the frame is', () => {
    for (const style of DOOR_STYLES) {
      const left = at(style, DOOR_JAMB / 2, 0.3, 1);
      const top = at(style, 0.5, doorClearance(style, 0.5) + 0.03, 1);
      const right = at(style, 1 - DOOR_JAMB / 2, 0.3, 1);
      expect(left).toBeLessThan(top);
      expect(top).toBeLessThan(right);
      expect(Math.abs(top - 128)).toBeLessThan(12);
    }
  });

  it('builds stone frames of many blocks and timber frames of a few beams', () => {
    // Fine enough to show the joints, which are thin.
    const FINE = 256;
    const fine = createDoorFrames(FINE);
    /** Dark joints met going around a frame, and the shades between them. */
    const pieces = (style: number): { joints: number; shades: Set<number> } => {
      const { points } = doorOutline(style);
      const shades = new Set<number>();
      let joints = 0;
      let inJoint = false;
      for (let i = 0; i + 1 < points.length; i++) {
        const [u0, h0] = points[i];
        const [u1, h1] = points[i + 1];
        const steps = Math.ceil(Math.hypot(u1 - u0, h1 - h0) * FINE * 2);
        for (let step = 0; step < steps; step++) {
          const u = u0 + ((u1 - u0) * step) / steps;
          const h = h0 + ((h1 - h0) * step) / steps;
          const index =
            (Math.floor(h * FINE) * FINE + Math.floor(u * FINE)) *
            FRAME_CHANNELS;
          const dark = fine[style][index + 2] < 128;
          joints += dark && !inJoint ? 1 : 0;
          inJoint = dark;
          if (!dark) {
            shades.add(fine[style][index + 3]);
          }
        }
      }
      return { joints, shades };
    };
    const timber = pieces(DOOR_TIMBER);
    expect(timber.joints).toBeGreaterThanOrEqual(2);
    expect(timber.joints).toBeLessThanOrEqual(6);
    for (const style of DOOR_STYLES) {
      const { joints, shades } = pieces(style);
      expect(shades.size).toBeGreaterThan(1);
      for (const shade of shades) {
        expect(shade).toBeGreaterThan(190);
      }
      if (style !== DOOR_TIMBER) {
        expect(joints).toBeGreaterThan(8);
      }
    }
  });
});
