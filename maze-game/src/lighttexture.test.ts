import { describe, expect, it } from 'vitest';
import { buildExitLight } from './exitlight';
import {
  CHANNEL_EXIT,
  CHANNEL_GEM,
  CHANNEL_WALL_TORCH,
  createLightImage,
  exitLightMap,
  LIGHT_CHANNELS,
  writeLightChannel,
  type LightImage,
} from './lighttexture';
import { buildGemLight } from './gemlight';
import { LIGHT_MAP_RESOLUTION, sampleLight } from './lightmap';
import { cellIndex, East, North } from './maze';
import { buildMaze } from './testing';
import { buildTorchLight } from './walltorch';
import { buildTileMap, cellCenter, tileStart, WALL_THICKNESS } from './world';

/**
 * Two rooms side by side with a wall between them: cells (0, 1) and (1, 1),
 * with the exit above (0, 0), which opens onto (0, 1).
 */
const maze = buildMaze(2, 2, [[0, 1, North]], { x: 0, y: 1 }, { x: 0, y: 0 });
const map = buildTileMap(maze);

/** Value (0..255) of a channel at the sample containing a world position. */
function at(image: LightImage, channel: number, x: number, y: number): number {
  const column = Math.floor(x * LIGHT_MAP_RESOLUTION);
  const row = Math.floor(y * LIGHT_MAP_RESOLUTION);
  return image.data[(row * image.columns + column) * LIGHT_CHANNELS + channel];
}

describe('createLightImage', () => {
  it('covers the whole maze at the light-map resolution', () => {
    const image = createLightImage(map);
    const light = buildTorchLight(map, []);
    expect(image.columns).toBe(light.columns);
    expect(image.rows).toBe(light.rows);
    // Whole samples, so up to one sample more than the maze.
    for (const [size, tiles] of [
      [image.worldWidth, map.width],
      [image.worldHeight, map.height],
    ]) {
      expect(size).toBeGreaterThanOrEqual(tileStart(tiles) - 1e-9);
      expect(size).toBeLessThan(tileStart(tiles) + 1 / LIGHT_MAP_RESOLUTION);
    }
    expect(image.data).toHaveLength(
      image.columns * image.rows * LIGHT_CHANNELS,
    );
  });
});

describe('writeLightChannel', () => {
  const image = createLightImage(map);
  const torch = [{ x: 0, y: 1, dir: East }] as const;
  const light = buildTorchLight(map, torch);
  writeLightChannel(image, CHANNEL_WALL_TORCH, light, map);
  const wallX = tileStart(2);
  const y = cellCenter(1);

  it('copies the light of open floor into its own channel', () => {
    const x = cellCenter(0);
    expect(at(image, CHANNEL_WALL_TORCH, x, y)).toBeCloseTo(
      sampleLight(light, x, y) * 255,
      -1,
    );
    expect(at(image, CHANNEL_WALL_TORCH, x, y)).toBeGreaterThan(200);
    expect(at(image, CHANNEL_GEM, x, y)).toBe(0);
  });

  it('spreads light one sample into a wall, so its lit face is not dimmed', () => {
    const lit = at(image, CHANNEL_WALL_TORCH, wallX - 0.05, y);
    expect(lit).toBeGreaterThan(200);
    expect(at(image, CHANNEL_WALL_TORCH, wallX + 0.02, y)).toBe(lit);
  });

  it('keeps light from crossing a wall', () => {
    // The far half of the wall and the room beyond it stay dark.
    expect(at(image, CHANNEL_WALL_TORCH, wallX + 0.15, y)).toBe(0);
    expect(
      at(image, CHANNEL_WALL_TORCH, wallX + WALL_THICKNESS + 0.05, y),
    ).toBe(0);
    expect(at(image, CHANNEL_WALL_TORCH, cellCenter(1), y)).toBe(0);
  });

  it('replaces a channel when written again', () => {
    const gems = createLightImage(map);
    const cell = cellIndex(maze, 1, 1);
    writeLightChannel(gems, CHANNEL_GEM, buildGemLight(maze, map, [cell]), map);
    expect(at(gems, CHANNEL_GEM, cellCenter(1), y)).toBeGreaterThan(200);
    writeLightChannel(gems, CHANNEL_GEM, buildGemLight(maze, map, []), map);
    expect(at(gems, CHANNEL_GEM, cellCenter(1), y)).toBe(0);
  });
});

describe('exitLightMap', () => {
  it('puts the portal glow where the exit light has it', () => {
    const image = createLightImage(map);
    const exit = buildExitLight(maze, map);
    const light = exitLightMap(exit, image);
    writeLightChannel(image, CHANNEL_EXIT, light, map);
    // Brightest in front of the portal, at the top of cell (0, 0).
    const near = at(image, CHANNEL_EXIT, cellCenter(0), WALL_THICKNESS + 0.15);
    expect(near).toBeGreaterThan(60);
    expect(at(image, CHANNEL_EXIT, cellCenter(0), cellCenter(1))).toBeLessThan(
      near,
    );
    // The room next door has no line of sight to the portal.
    expect(at(image, CHANNEL_EXIT, cellCenter(1), cellCenter(1))).toBe(0);
    let total = 0;
    for (const value of exit.data) {
      total += value;
    }
    let copied = 0;
    for (const value of light.data) {
      copied += value;
    }
    expect(copied).toBeCloseTo(total, 3);
  });
});
