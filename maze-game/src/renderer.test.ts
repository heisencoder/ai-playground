import { describe, expect, it } from 'vitest';
import { restingCamera } from './camera';
import { createConfetti, updateConfetti } from './confetti';
import { buildExitLight } from './exitlight';
import { createGame } from './game';
import { cellIndex, North, South } from './maze';
import { PALETTES, pickPalette } from './palette';
import { createFrameBuffer, renderScene, type Scene } from './renderer';
import { createRng } from './rng';
import { buildMaze, type Opening } from './testing';
import { createBrickTexture, TEXTURE_SIZE } from './textures';
import { buildTileMap } from './world';

const WIDTH = 96;
const HEIGHT = 54;

function sceneFor(seed: string, overrides: Partial<Scene> = {}): Scene {
  const state = createGame({ width: 6, height: 6, seed });
  const map = buildTileMap(state.maze);
  return {
    maze: state.maze,
    map,
    exitLight: buildExitLight(state.maze, map),
    camera: restingCamera(state.pose),
    gems: state.gems,
    visited: state.visited,
    palette: PALETTES[0],
    time: 1.5,
    ...overrides,
  };
}

/** Number of pixels dominated by a bright green, as the exit portal is. */
function countGlowing(pixels: Uint32Array): number {
  let count = 0;
  for (const pixel of pixels) {
    const r = pixel & 0xff;
    const g = (pixel >> 8) & 0xff;
    const b = (pixel >> 16) & 0xff;
    if (g > 200 && g >= r && g > b) {
      count++;
    }
  }
  return count;
}

describe('renderScene', () => {
  it('fills every pixel with an opaque colour', () => {
    const fb = createFrameBuffer(WIDTH, HEIGHT);
    renderScene(fb, sceneFor('render'));
    for (const pixel of fb.pixels) {
      expect(pixel >>> 24).toBe(0xff);
    }
    for (const distance of fb.depth) {
      expect(distance).toBeGreaterThan(0);
      expect(Number.isFinite(distance)).toBe(true);
    }
  });

  it('is deterministic for the same scene', () => {
    const a = createFrameBuffer(WIDTH, HEIGHT);
    const b = createFrameBuffer(WIDTH, HEIGHT);
    renderScene(a, sceneFor('same'));
    renderScene(b, sceneFor('same'));
    expect(a.pixels).toEqual(b.pixels);
  });

  it('shows the glowing exit when facing it and not when facing away', () => {
    const scene = sceneFor('exit');
    const { exit } = scene.maze;
    const fb = createFrameBuffer(WIDTH, HEIGHT);

    const facing = restingCamera({ x: exit.x, y: exit.y, dir: North });
    renderScene(fb, { ...scene, camera: facing, gems: [] });
    expect(countGlowing(fb.pixels)).toBeGreaterThan(fb.pixels.length / 4);

    const away = restingCamera({ x: exit.x, y: 5, dir: South });
    renderScene(fb, { ...scene, camera: away, gems: [] });
    expect(countGlowing(fb.pixels)).toBe(0);
  });

  it('goes dark beyond the reach of the torch', () => {
    // A long corridor up column 0; the exit is off to the side in column 1
    // so its glow is not what the player is looking at.
    const length = 12;
    const openings: Opening[] = [];
    for (let y = 1; y < length; y++) {
      openings.push([0, y, North]);
    }
    const maze = buildMaze(
      2,
      length,
      openings,
      { x: 0, y: length - 1 },
      { x: 1, y: 0 },
    );
    const map = buildTileMap(maze);
    const fb = createFrameBuffer(WIDTH, HEIGHT);
    renderScene(fb, {
      ...sceneFor('unused'),
      maze,
      map,
      exitLight: buildExitLight(maze, map),
      camera: restingCamera({ ...maze.start, dir: North }),
      gems: [],
      visited: new Uint8Array(maze.width * maze.height),
    });
    // Straight ahead is the far end of a long corridor: unlit wall.
    const centre = fb.pixels[(HEIGHT / 2 - 1) * WIDTH + WIDTH / 2];
    expect(centre & 0xffffff).toBe(0);
    // The floor at the player's feet is lit.
    expect(fb.pixels[(HEIGHT - 1) * WIDTH + WIDTH / 2] & 0xff).toBeGreaterThan(
      40,
    );
  });

  it('draws gems in front of the player', () => {
    const scene = sceneFor('gem');
    const { exit } = scene.maze;
    const camera = restingCamera({ x: exit.x, y: 1, dir: North });
    // Clear the wall between the two cells so the gem is in view.
    const map = buildTileMap(scene.maze);
    map.tiles[2 * map.width + exit.x * 2 + 1] = 0;
    const without = createFrameBuffer(WIDTH, HEIGHT);
    const withGem = createFrameBuffer(WIDTH, HEIGHT);
    renderScene(without, { ...scene, map, camera, gems: [] });
    renderScene(withGem, {
      ...scene,
      map,
      camera,
      gems: [cellIndex(scene.maze, exit.x, 0)],
    });
    expect(withGem.pixels).not.toEqual(without.pixels);
  });
});

describe('visual helpers', () => {
  it('builds a brick texture with brightness in range', () => {
    const texture = createBrickTexture();
    expect(texture).toHaveLength(TEXTURE_SIZE * TEXTURE_SIZE);
    for (const value of texture) {
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('picks a palette deterministically', () => {
    const palette = pickPalette(createRng('p'));
    expect(PALETTES).toContain(palette);
    expect(pickPalette(createRng('p'))).toBe(palette);
  });

  it('launches confetti that eventually falls off screen', () => {
    let particles = createConfetti(20, 800, 600, createRng('c'));
    expect(particles).toHaveLength(20);
    for (let i = 0; i < 600 && particles.length > 0; i++) {
      particles = updateConfetti(particles, 1 / 60, 600);
    }
    expect(particles).toHaveLength(0);
  });
});
