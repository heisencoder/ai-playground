import { describe, expect, it } from 'vitest';
import { buildExitLight } from './exitlight';
import { LIGHT_MAP_RESOLUTION, type LightMap } from './lightmap';
import { East, North, South, West } from './maze';
import { buildMaze, type Opening } from './testing';
import { buildTileMap, cellCenter, WALL_THICKNESS } from './world';

/** Portal glow (0..1) at a world position; 0 outside the maze. */
function sampleExitLight(light: LightMap, x: number, y: number): number {
  const column = Math.floor(x * LIGHT_MAP_RESOLUTION);
  const row = Math.floor(y * LIGHT_MAP_RESOLUTION);
  if (column < 0 || row < 0 || column >= light.columns || row >= light.rows) {
    return 0;
  }
  return light.data[row * light.columns + column];
}

/** Portal glow at the center of a cell in a 3x3 maze with the exit at (1,0). */
function glowAt(openings: Opening[], x: number, y: number): number {
  const maze = buildMaze(3, 3, openings, { x: 1, y: 2 }, { x: 1, y: 0 });
  const light = buildExitLight(maze, buildTileMap(maze));
  return sampleExitLight(light, cellCenter(x), cellCenter(y));
}

describe('exit light', () => {
  it('lights the cell in front of the portal', () => {
    expect(glowAt([], 1, 0)).toBeGreaterThan(0.1);
  });

  it('lights the floor of the doorway the portal stands in', () => {
    const maze = buildMaze(3, 3, [], { x: 1, y: 2 }, { x: 1, y: 0 });
    const light = buildExitLight(maze, buildTileMap(maze));
    const inFront = sampleExitLight(light, cellCenter(1), WALL_THICKNESS + 0.1);
    for (const z of [0.03, 0.1, 0.17]) {
      const inside = sampleExitLight(light, cellCenter(1), z);
      expect(inside).toBeGreaterThanOrEqual(inFront);
    }
    // The wall beside the doorway stays dark.
    expect(sampleExitLight(light, cellCenter(0), 0.1)).toBe(0);
  });

  it('does not pass through walls', () => {
    expect(glowAt([], 0, 0)).toBe(0);
    expect(glowAt([], 2, 0)).toBe(0);
    expect(glowAt([], 1, 1)).toBe(0);
  });

  it('shines through openings', () => {
    expect(glowAt([[1, 0, South]], 1, 1)).toBeGreaterThan(0);
    expect(glowAt([[1, 0, South]], 0, 0)).toBe(0);
  });

  it('does not bend around corners', () => {
    // (0,0) is reachable from the exit cell by walking around through
    // (1,1) and (0,1), but the wall between them blocks the light.
    const openings: Opening[] = [
      [1, 0, South],
      [1, 1, West],
      [0, 1, North],
    ];
    expect(glowAt(openings, 0, 0)).toBe(0);
    // Nor does it leak through the far wall of a lit neighbor.
    expect(glowAt([[1, 0, East]], 2, 1)).toBe(0);
  });

  it('fades with distance and is zero far away or off the map', () => {
    const maze = buildMaze(
      1,
      6,
      [1, 2, 3, 4, 5].map((y): Opening => [0, y - 1, South]),
      { x: 0, y: 5 },
      { x: 0, y: 0 },
    );
    const light = buildExitLight(maze, buildTileMap(maze));
    const x = cellCenter(0);
    const near = sampleExitLight(light, x, cellCenter(0));
    const further = sampleExitLight(light, x, cellCenter(1));
    expect(near).toBeGreaterThan(further);
    expect(further).toBeGreaterThan(0);
    expect(sampleExitLight(light, x, cellCenter(4))).toBe(0);
    expect(sampleExitLight(light, -5, WALL_THICKNESS)).toBe(0);
    expect(sampleExitLight(light, x, -5)).toBe(0);
  });
});
