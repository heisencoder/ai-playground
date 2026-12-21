import { describe, expect, it } from 'vitest';
import { restingCamera, sampleCamera } from './camera';
import { createConfetti, updateConfetti } from './confetti';
import { buildMossLight, emptyDecor } from './decor';
import { buildExitLight } from './exitlight';
import { createGame } from './game';
import { buildGemLight } from './gemlight';
import { cellIndex, East, North, South, West, type Direction } from './maze';
import { PALETTES, pickPalette } from './palette';
import { createFrameBuffer, renderScene, type Scene } from './renderer';
import { createRng } from './rng';
import { buildMaze, type Opening } from './testing';
import { createBrickTexture, TEXTURE_SIZE } from './textures';
import { TORCH_START } from './torch';
import { buildTorchLight } from './walltorch';
import { buildTileMap } from './world';

const WIDTH = 96;
const HEIGHT = 54;

function sceneFor(seed: string, overrides: Partial<Scene> = {}): Scene {
  const state = createGame({ width: 6, height: 6, seed });
  const map = buildTileMap(state.maze, state.decor.doors);
  return {
    maze: state.maze,
    map,
    exitLight: buildExitLight(state.maze, map),
    camera: restingCamera(state.pose),
    gems: state.gems,
    visited: state.visited,
    torchRange: TORCH_START,
    wallTorches: state.wallTorches,
    torchLight: buildTorchLight(map, state.wallTorches),
    gemLight: buildGemLight(state.maze, map, state.gems),
    mossLight: buildMossLight(map, state.decor.glowMoss),
    decor: state.decor,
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

/**
 * A long corridor up column 0, seen from its south end. The exit is off to
 * the side in column 1 so its glow is not what the player is looking at.
 */
function corridorScene(): Scene {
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
  return {
    ...sceneFor('unused'),
    maze,
    map,
    exitLight: buildExitLight(maze, map),
    camera: restingCamera({ ...maze.start, dir: North }),
    gems: [],
    visited: new Uint8Array(maze.width * maze.height),
    wallTorches: [],
    torchLight: buildTorchLight(map, []),
    gemLight: buildGemLight(maze, map, []),
    mossLight: buildMossLight(map, []),
    decor: emptyDecor(maze),
  };
}

describe('renderScene', () => {
  it('fills every pixel with an opaque color', () => {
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
    const scene = corridorScene();
    const fb = createFrameBuffer(WIDTH, HEIGHT);
    renderScene(fb, scene);
    // Straight ahead is the far end of a long corridor: unlit wall.
    const center = fb.pixels[(HEIGHT / 2 - 1) * WIDTH + WIDTH / 2];
    expect(center & 0xffffff).toBe(0);
    // The floor at the player's feet is lit.
    expect(fb.pixels[(HEIGHT - 1) * WIDTH + WIDTH / 2] & 0xff).toBeGreaterThan(
      40,
    );
  });

  it('lights less of the corridor as the torch dims', () => {
    const scene = corridorScene();
    const lit = (torchRange: number): number => {
      const fb = createFrameBuffer(WIDTH, HEIGHT);
      renderScene(fb, { ...scene, torchRange });
      return fb.pixels.filter((pixel) => (pixel & 0xffffff) !== 0).length;
    };
    const full = lit(TORCH_START);
    const half = lit(2);
    const out = lit(0);
    expect(half).toBeLessThan(full);
    expect(out).toBeLessThan(half);
    // Even with no range, the floor at the player's feet is lit.
    expect(out).toBeGreaterThan(0);
  });

  it('still shows the wall straight ahead with the torch at its minimum', () => {
    const scene = corridorScene();
    const fb = createFrameBuffer(WIDTH, HEIGHT);
    const centerRed = (dir: Direction, torchRange: number): number => {
      const camera = restingCamera({ ...scene.maze.start, dir });
      renderScene(fb, { ...scene, camera, torchRange });
      return fb.pixels[(HEIGHT / 2 - 1) * WIDTH + WIDTH / 2] & 0xff;
    };
    // Facing the wall of the start cell: visible, but dimmer than with a
    // good torch.
    const dim = centerRed(East, 0);
    expect(dim).toBeGreaterThan(40);
    expect(dim).toBeLessThan(centerRed(East, TORCH_START) * 0.7);
    // Facing up the corridor: the far end is not lit.
    expect(centerRed(North, 0)).toBe(0);
  });

  it('brings a wall into view gradually while stepping toward it', () => {
    // Two cells: the player walks north from the start into a dead end.
    const maze = buildMaze(
      2,
      2,
      [[0, 1, North]],
      { x: 0, y: 1 },
      { x: 1, y: 0 },
    );
    const map = buildTileMap(maze);
    const scene: Scene = {
      ...corridorScene(),
      maze,
      map,
      exitLight: buildExitLight(maze, map),
      torchLight: buildTorchLight(map, []),
      gemLight: buildGemLight(maze, map, []),
      visited: new Uint8Array(4),
      torchRange: 0,
    };
    const from = { ...maze.start, dir: North } as const;
    const event = {
      kind: 'move',
      from,
      to: { ...from, y: 0 },
      moveDir: North,
      turn: 0,
      collectedGem: false,
    } as const;
    const fb = createFrameBuffer(WIDTH, HEIGHT);
    const levels: number[] = [];
    const frames = 12;
    for (let frame = 0; frame <= frames; frame++) {
      const camera = sampleCamera(event, frame / frames);
      renderScene(fb, { ...scene, camera: { ...camera, bob: 0 } });
      levels.push(fb.pixels[(HEIGHT / 2 - 1) * WIDTH + WIDTH / 2] & 0xff);
    }
    expect(levels[0]).toBe(0);
    const final = levels[frames];
    expect(final).toBeGreaterThan(40);
    // It never dims on the way, and no single frame brings more than a
    // third of the final brightness.
    for (let frame = 1; frame <= frames; frame++) {
      const rise = levels[frame] - levels[frame - 1];
      expect(rise).toBeGreaterThanOrEqual(0);
      expect(rise).toBeLessThan(final / 3);
    }
  });

  it('casts a dim blue light around a gem that fades with distance', () => {
    const scene = corridorScene();
    const { maze, map } = scene;
    const gemY = maze.height - 4;
    const fb = createFrameBuffer(WIDTH, HEIGHT);
    // A column just off center, clear of the gem itself.
    const column = WIDTH / 2 + 4;
    /** Floor pixels down that column as [row, red, blue]. */
    const litRows = (gems: number[]): [number, number, number][] => {
      const gemLight = buildGemLight(maze, map, gems);
      renderScene(fb, { ...scene, torchRange: 0, gems, gemLight });
      const rows: [number, number, number][] = [];
      for (let y = HEIGHT / 2 + 1; y < HEIGHT; y++) {
        const pixel = fb.pixels[y * WIDTH + column];
        if ((pixel & 0xffffff) !== 0) {
          rows.push([y, pixel & 0xff, (pixel >> 16) & 0xff]);
        }
      }
      return rows;
    };
    const without = litRows([]).map(([y]) => y);
    const extra = litRows([cellIndex(maze, 0, gemY)]).filter(
      ([y]) => !without.includes(y),
    );
    expect(extra.length).toBeGreaterThan(2);
    // One band of rows, separated from the player's own light by darkness.
    const first = extra[0][0];
    const last = extra[extra.length - 1][0];
    expect(last - first).toBe(extra.length - 1);
    expect(last).toBeLessThan(Math.min(...without) - 1);
    // Blue, and well below the brightness of torch-lit floor.
    const brightest = Math.max(...extra.map(([, , blue]) => blue));
    for (const [, red, blue] of extra) {
      expect(blue).toBeGreaterThan(red);
    }
    expect(brightest).toBeGreaterThan(15);
    expect(brightest).toBeLessThan(70);
    // It fades toward both ends of the band instead of stopping abruptly.
    expect(extra[0][2]).toBeLessThan(brightest);
    expect(extra[extra.length - 1][2]).toBeLessThan(brightest);
    // With the gem taken, the light is gone.
    expect(litRows([]).map(([y]) => y)).toEqual(without);
  });

  it('keeps the body of a wall torch still while its flame moves', () => {
    const scene = corridorScene();
    const wallTorches = [
      { x: 0, y: scene.maze.height - 2, dir: West },
    ] as const;
    const torchLight = buildTorchLight(scene.map, wallTorches);
    // An all-blue maze, so no lit surface can match the colors of the torch.
    const palette = {
      name: 'Blue',
      wall: [0, 0, 200],
      floor: [0, 0, 150],
      ceiling: [0, 0, 100],
      trail: [0, 0, 255],
    } as const;
    const bodyAt = (time: number): { body: number[]; all: Uint32Array } => {
      const fb = createFrameBuffer(WIDTH * 4, HEIGHT * 4);
      renderScene(fb, { ...scene, palette, wallTorches, torchLight, time });
      const body: number[] = [];
      fb.pixels.forEach((pixel, index) => {
        // The handle and stem are drawn in two fixed, unlit colors.
        if (pixel === 0xff2c4668 || pixel === 0xff3a363a) {
          body.push(index);
        }
      });
      return { body, all: fb.pixels };
    };
    const first = bodyAt(1.5);
    const second = bodyAt(1.83);
    expect(first.body.length).toBeGreaterThan(10);
    expect(second.body).toEqual(first.body);
    expect(second.all).not.toEqual(first.all);
  });

  it('shows a wall torch and its light beyond the reach of the torch', () => {
    const scene = corridorScene();
    const wallTorches = [{ x: 0, y: 1, dir: West }] as const;
    const fb = createFrameBuffer(WIDTH, HEIGHT);
    renderScene(fb, {
      ...scene,
      wallTorches,
      torchLight: buildTorchLight(scene.map, wallTorches),
    });
    // The far end of the corridor is now lit, in a warm color.
    const center = fb.pixels[(HEIGHT / 2 - 1) * WIDTH + WIDTH / 2];
    const red = center & 0xff;
    const blue = (center >> 16) & 0xff;
    expect(red).toBeGreaterThan(20);
    expect(red).toBeGreaterThan(blue);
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
