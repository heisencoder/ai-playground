import { expect, it } from 'vitest';
import { LIFT_MS, Motion } from './motion';

it('lifts a layer in a tenth of a second', () => {
  const motion = new Motion({ x: 1, y: 0 });
  motion.follow([{ to: { x: 1, y: 4 }, ms: LIFT_MS }], 1000);
  expect(motion.at(1000)).toEqual({ x: 1, y: 0 });
  expect(motion.at(1050).y).toBeCloseTo(2);
  expect(motion.busy(1099)).toBe(true);
  expect(motion.at(1100)).toEqual({ x: 1, y: 4 });
  expect(motion.busy(1100)).toBe(false);
});

it('changes course from where the layer is, without a jump', () => {
  const motion = new Motion({ x: 0, y: 0 });
  motion.follow([{ to: { x: 0, y: 4 }, ms: 100 }], 0);
  const turn = motion.at(40);
  motion.follow(
    [
      { to: { x: 3, y: 4 }, ms: 100 },
      { to: { x: 3, y: 0 }, ms: 100 },
    ],
    40,
  );
  expect(motion.at(40)).toEqual(turn);
  expect(motion.at(140)).toEqual({ x: 3, y: 4 });
  expect(motion.at(240)).toEqual({ x: 3, y: 0 });
});

it('wobbles for a moment and comes to rest', () => {
  const motion = new Motion({ x: 0, y: 0 });
  expect(motion.swing(0)).toBe(0);
  motion.wobble(0);
  expect(motion.swing(20)).not.toBe(0);
  expect(motion.swing(300)).toBe(0);
  expect(motion.busy(300)).toBe(false);
});
