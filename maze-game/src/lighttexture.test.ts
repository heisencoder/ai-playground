import { describe, expect, it } from 'vitest';
import { buildExitLight } from './exitlight';
import {
  CHANNEL_EXIT,
  CHANNEL_GEM,
  CHANNEL_WALL_TORCH,
  createLightImage,
  grown,
  LIGHT_CHANNELS,
  packLight,
  writeLightChannel,
  type LightImage,
} from './lighttexture';
import { buildGemLight, removeGemLight } from './gemlight';
import { LIGHT_MAP_RESOLUTION } from './lightmap';
import { DOOR_SQUARE, openingShape, WINDOW_SQUARE } from './doorframe';
import { cellIndex, East, North, West } from './maze';
import { buildMaze, sampleLight } from './testing';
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

describe('writing only the part of a channel that changed', () => {
  it('gives the same image as writing all of it', () => {
    const big = buildMaze(
      6,
      6,
      [
        [0, 0, East],
        [1, 0, East],
        [4, 4, East],
      ],
      { x: 0, y: 5 },
      { x: 0, y: 0 },
    );
    const tiles = buildTileMap(big);
    const taken = cellIndex(big, 1, 0);
    const left = [cellIndex(big, 0, 0), cellIndex(big, 4, 4)];
    const light = buildGemLight(big, tiles, [taken, ...left]);
    const partial = createLightImage(tiles);
    writeLightChannel(partial, CHANNEL_GEM, light, tiles);
    const region = removeGemLight(light, big, tiles, left, taken);
    writeLightChannel(
      partial,
      CHANNEL_GEM,
      light,
      tiles,
      grown(region, partial),
    );
    // The region is a small part of the image, not all of it.
    expect(
      (region.column1 - region.column0) * (region.row1 - region.row0),
    ).toBeLessThan((partial.columns * partial.rows) / 2);

    const whole = createLightImage(tiles);
    writeLightChannel(whole, CHANNEL_GEM, light, tiles);
    expect(partial.data).toEqual(whole.data);
    expect(partial.low).toEqual(whole.low);
    expect(partial.high).toEqual(whole.high);
  });
});

describe('the heights a light reaches', () => {
  // A window in the wall between the two rooms, and a gem in the second.
  const grilles = new Uint8Array(maze.width * maze.height * 4);
  grilles[cellIndex(maze, 0, 1) * 4 + East] = WINDOW_SQUARE;
  grilles[cellIndex(maze, 1, 1) * 4 + West] = WINDOW_SQUARE;
  const barred = buildTileMap(maze, grilles);
  const image = createLightImage(barred);
  const gem = buildGemLight(maze, barred, [cellIndex(maze, 1, 1)]);
  writeLightChannel(image, CHANNEL_GEM, gem, barred);
  const texel = (x: number, y: number): number =>
    (Math.floor(y * LIGHT_MAP_RESOLUTION) * image.columns +
      Math.floor(x * LIGHT_MAP_RESOLUTION)) *
      LIGHT_CHANNELS +
    CHANNEL_GEM;
  const y = cellCenter(1);

  it('are the whole wall where nothing is written', () => {
    const blank = createLightImage(barred);
    expect(blank.low.every((value) => value === 0)).toBe(true);
    expect(blank.high.every((value) => value === 255)).toBe(true);
  });

  it('are the whole wall in the room of the light', () => {
    const at = texel(cellCenter(1), y);
    expect(image.low[at]).toBe(0);
    expect(image.high[at]).toBe(255);
  });

  it('are those of the window behind it', () => {
    const shape = openingShape(WINDOW_SQUARE);
    const at = texel(tileStart(2) - 0.1, y);
    expect(image.data[at]).toBeGreaterThan(0);
    expect(image.low[at] / 255).toBeGreaterThan(shape.sill - 0.15);
    expect(image.low[at] / 255).toBeLessThan(shape.sill + 0.05);
    expect(image.high[at] / 255).toBeLessThan(shape.spring + 0.15);
  });

  it('are taken by a dark sample from the lit one next to it', () => {
    // Beside the patch of light, behind the solid part of the wall.
    const shape = openingShape(WINDOW_SQUARE);
    const edge = tileStart(3) + shape.left;
    const x = tileStart(2) - 0.03;
    let found = false;
    for (let offset = 0; offset < 0.2; offset += 0.01) {
      const dark = texel(x, edge - offset);
      const lit = texel(x, edge - offset + 0.05);
      if (image.data[dark] === 0 && image.data[lit] > 0) {
        expect(image.low[dark]).toBeGreaterThan(0);
        expect(image.high[dark]).toBeLessThan(255);
        found = true;
      }
    }
    expect(found).toBe(true);
  });
});

describe('the glow of the exit', () => {
  it('is written where the portal shines, and nowhere behind a wall', () => {
    const image = createLightImage(map);
    writeLightChannel(image, CHANNEL_EXIT, buildExitLight(maze, map), map);
    // Brightest in front of the portal, at the top of cell (0, 0).
    const near = at(image, CHANNEL_EXIT, cellCenter(0), WALL_THICKNESS + 0.15);
    expect(near).toBeGreaterThan(60);
    expect(at(image, CHANNEL_EXIT, cellCenter(0), cellCenter(1))).toBeLessThan(
      near,
    );
    // The room next door has no line of sight to the portal.
    expect(at(image, CHANNEL_EXIT, cellCenter(1), cellCenter(1))).toBe(0);
  });
});

describe('next to a light', () => {
  it('lights the face of a wall with a window over its whole height', () => {
    // A window in the wall between the two rooms, and a torch in the room
    // on its west side, on the wall across from the window: its light is
    // at full strength on both sides of the face of the window's wall.
    const grilles = new Uint8Array(2 * 2 * 4);
    grilles[cellIndex(maze, 0, 1) * 4 + East] = WINDOW_SQUARE;
    grilles[cellIndex(maze, 1, 1) * 4 + West] = WINDOW_SQUARE;
    const windowed = buildTileMap(maze, grilles);
    const light = buildTorchLight(windowed, [{ x: 0, y: 1, dir: West }]);
    const image = createLightImage(windowed);
    writeLightChannel(image, CHANNEL_WALL_TORCH, light, windowed);
    // The first sample inside the wall, level with the window.
    const column = Math.floor(tileStart(2) * LIGHT_MAP_RESOLUTION);
    const row = Math.floor(cellCenter(1) * LIGHT_MAP_RESOLUTION);
    const texel = (row * image.columns + column) * LIGHT_CHANNELS;
    expect(image.data[texel + CHANNEL_WALL_TORCH]).toBeGreaterThan(0);
    expect(image.low[texel + CHANNEL_WALL_TORCH]).toBe(0);
    expect(image.high[texel + CHANNEL_WALL_TORCH]).toBe(255);
  });

  it('does the same for a wall with a doorway', () => {
    const joined = buildMaze(
      2,
      2,
      [[0, 1, East]],
      { x: 0, y: 1 },
      { x: 0, y: 0 },
    );
    const doors = new Uint8Array(2 * 2 * 4);
    doors[cellIndex(joined, 0, 1) * 4 + East] = DOOR_SQUARE;
    doors[cellIndex(joined, 1, 1) * 4 + West] = DOOR_SQUARE;
    const framed = buildTileMap(joined, undefined, doors);
    const image = createLightImage(framed);
    const light = buildTorchLight(framed, [{ x: 0, y: 1, dir: West }]);
    writeLightChannel(image, CHANNEL_WALL_TORCH, light, framed);
    // The first sample inside the doorway, on the side of the torch.
    const column = Math.floor(tileStart(2) * LIGHT_MAP_RESOLUTION);
    const row = Math.floor(cellCenter(1) * LIGHT_MAP_RESOLUTION);
    const index = row * image.columns + column;
    expect(light.high[index]).toBeLessThan(1);
    expect(image.high[index * LIGHT_CHANNELS]).toBe(255);
    // Beside the open part, where no light passes, the stones are lit too.
    const side = Math.floor((cellCenter(1) - 0.45) * LIGHT_MAP_RESOLUTION);
    const beside = side * image.columns + column;
    expect(light.data[beside]).toBe(0);
    expect(image.data[beside * LIGHT_CHANNELS]).toBeGreaterThan(0);
  });
});

describe('packLight', () => {
  it('holds the light and its heights, as a channel of the image does', () => {
    const light = buildTorchLight(map, [{ x: 0, y: 1, dir: East }]);
    const image = createLightImage(map);
    writeLightChannel(image, CHANNEL_WALL_TORCH, light, map);
    const packed = packLight(light, map).data;
    expect(packed).toHaveLength(image.data.length);
    for (let i = 0; i < packed.length; i += LIGHT_CHANNELS) {
      if (
        packed[i] !== image.data[i] ||
        packed[i + 1] !== image.low[i] ||
        packed[i + 2] !== image.high[i]
      ) {
        expect.fail(`sample ${i / LIGHT_CHANNELS} differs`);
      }
    }
  });
});
