import { describe, expect, it } from 'vitest';
import { createConfetti, updateConfetti } from './confetti';
import { createRng } from './rng';

const WIDTH = 800;
const HEIGHT = 600;

describe('confetti', () => {
  it('starts at the bottom of the screen, thrown upward', () => {
    const particles = createConfetti(40, WIDTH, HEIGHT, createRng('party'));
    expect(particles).toHaveLength(40);
    for (const particle of particles) {
      expect(particle.y).toBe(HEIGHT);
      expect(particle.vy).toBeLessThan(0);
      expect(particle.x).toBeGreaterThan(0);
      expect(particle.x).toBeLessThan(WIDTH);
    }
  });

  it('rises, falls back and is gone once it is off the screen', () => {
    let particles = createConfetti(40, WIDTH, HEIGHT, createRng('party'));
    particles = updateConfetti(particles, 0.1, HEIGHT);
    expect(particles).toHaveLength(40);
    expect(Math.max(...particles.map((p) => p.y))).toBeLessThan(HEIGHT);
    let frames = 0;
    while (particles.length > 0 && frames < 2000) {
      particles = updateConfetti(particles, 1 / 60, HEIGHT);
      frames++;
    }
    expect(particles).toHaveLength(0);
  });
});
