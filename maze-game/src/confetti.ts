import { centered, HALF_TURN } from './math';
import {
  cssColor,
  EXIT_COLOR,
  SAPPHIRE_COLOR,
  PLAYER_COLOR,
  RUBY_COLOR,
  START_COLOR,
} from './palette';
import type { Rng } from './rng';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  spin: number;
  size: number;
  color: string;
}

const COLORS = [
  cssColor(PLAYER_COLOR),
  cssColor(SAPPHIRE_COLOR),
  cssColor(RUBY_COLOR),
  cssColor(EXIT_COLOR),
  cssColor(START_COLOR),
  '#c79bff',
];
const GRAVITY = 900;
const DRAG = 0.6;
/** How wide the burst starts and how fast it spreads, in screen widths. */
const SPREAD = 0.3;
const SIDEWAYS_SPEED = 1.2;
/** How fast a piece is thrown up, in screen heights a second, at least. */
const LAUNCH_SPEED = 0.9;
/** How much faster than that a piece may be thrown. */
const LAUNCH_SPEED_RANGE = 0.9;
/** The fastest a piece spins, in radians a second, either way. */
const SPIN_RANGE = 12;
/** The size of a piece in pixels: the least, and how much larger it may be. */
const MIN_SIZE_PX = 6;
const SIZE_RANGE_PX = 8;
/** A piece is this many times as long as it is wide. */
const ASPECT = 2;

/** Creates a burst of confetti launched upward from the bottom center. */
export function createConfetti(
  count: number,
  width: number,
  height: number,
  rng: Rng,
): Particle[] {
  const particles: Particle[] = [];
  for (let i = 0; i < count; i++) {
    particles.push({
      x: width / 2 + centered(rng()) * width * SPREAD,
      y: height,
      vx: centered(rng()) * width * SIDEWAYS_SPEED,
      vy: -height * (LAUNCH_SPEED + rng() * LAUNCH_SPEED_RANGE),
      rotation: rng() * HALF_TURN,
      spin: centered(rng()) * SPIN_RANGE,
      size: MIN_SIZE_PX + rng() * SIZE_RANGE_PX,
      color: COLORS[Math.floor(rng() * COLORS.length)],
    });
  }
  return particles;
}

/** Advances the simulation; returns the particles still on screen. */
export function updateConfetti(
  particles: Particle[],
  dt: number,
  height: number,
): Particle[] {
  for (const p of particles) {
    p.vy += GRAVITY * dt;
    p.vx *= 1 - DRAG * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rotation += p.spin * dt;
  }
  return particles.filter((p) => p.y < height + p.size || p.vy < 0);
}

export function drawConfetti(
  ctx: CanvasRenderingContext2D,
  particles: readonly Particle[],
): void {
  for (const p of particles) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rotation);
    ctx.fillStyle = p.color;
    const across = p.size / ASPECT;
    ctx.fillRect(-p.size / 2, -across / 2, p.size, across);
    ctx.restore();
  }
}
