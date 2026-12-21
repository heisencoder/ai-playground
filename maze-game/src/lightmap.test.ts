import { describe, expect, it } from 'vitest';
import { buildGemLight } from './gemlight';
import { LIGHT_MAP_RESOLUTION, sampleLight } from './lightmap';
import { cellIndex, East } from './maze';
import { buildMaze, type Opening } from './testing';
import { buildTileMap, cellCenter, PERIOD } from './world';

/** Three cells in a row, open to each other, above a sealed row. */
const OPENINGS: Opening[] = [
  [0, 0, East],
  [1, 0, East],
];
const maze = buildMaze(3, 2, OPENINGS, { x: 0, y: 1 }, { x: 0, y: 0 });
const map = buildTileMap(maze);

describe('sampleLight', () => {
  const light = buildGemLight(maze, map, [cellIndex(maze, 1, 0)]);

  it('changes gradually between neighboring light-map samples', () => {
    // Along the middle of the corridor, in steps much finer than the map.
    const step = 1 / (LIGHT_MAP_RESOLUTION * 8);
    const y = cellCenter(0);
    let previous = sampleLight(light, cellCenter(0), y);
    for (let x = cellCenter(0) + step; x < cellCenter(2); x += step) {
      const value = sampleLight(light, x, y);
      expect(Math.abs(value - previous)).toBeLessThan(0.06);
      previous = value;
    }
  });

  it('is 0 outside the maze', () => {
    expect(sampleLight(light, -1, -1)).toBe(0);
    expect(sampleLight(light, 1e3, 1e3)).toBe(0);
  });
});

describe('buildGemLight', () => {
  const light = buildGemLight(maze, map, [cellIndex(maze, 1, 0)]);
  const at = (x: number, y: number): number => sampleLight(light, x, y);
  const centerX = cellCenter(1);
  const centerY = cellCenter(0);

  it('is brightest at the gem and dimmer at the walls of its cell', () => {
    expect(at(centerX, centerY)).toBeGreaterThan(0.95);
    const nearWall = at(centerX, centerY - 0.42);
    expect(nearWall).toBeGreaterThan(0.3);
    expect(nearWall).toBeLessThan(at(centerX, centerY));
  });

  it('spills a little through an opening and is gone a cell away', () => {
    expect(at(centerX + PERIOD / 2, centerY)).toBeGreaterThan(0);
    expect(at(cellCenter(2), centerY)).toBe(0);
    expect(at(cellCenter(0), centerY)).toBe(0);
  });

  it('does not pass through walls', () => {
    expect(at(centerX, cellCenter(1) - 0.4)).toBe(0);
  });

  it('is dark everywhere once there are no gems', () => {
    const none = buildGemLight(maze, map, []);
    expect(none.data.every((value) => value === 0)).toBe(true);
  });
});
