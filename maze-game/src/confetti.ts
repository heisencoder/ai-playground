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

const COLORS = ['#ffc45a', '#5adcff', '#46ffaa', '#ff6b8b', '#c79bff'];
const GRAVITY = 900;
const DRAG = 0.6;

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
      x: width / 2 + (rng() - 0.5) * width * 0.3,
      y: height,
      vx: (rng() - 0.5) * width * 1.2,
      vy: -height * (0.9 + rng() * 0.9),
      rotation: rng() * Math.PI,
      spin: (rng() - 0.5) * 12,
      size: 6 + rng() * 8,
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
    ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    ctx.restore();
  }
}
