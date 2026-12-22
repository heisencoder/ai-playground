import { describe, expect, it } from 'vitest';
import { buildGemLight } from './gemlight';
import { LIGHT_MAP_RESOLUTION, sampleLight } from './lightmap';
import { cellIndex, East } from './maze';
import { castRay, createRayHit } from './raycaster';
import { buildMaze, type Opening } from './testing';
import {
  buildTileMap,
  cellCenter,
  PERIOD,
  TILE_GRILLE,
  TILE_WALL,
} from './world';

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

  it('fills the cell of the gem', () => {
    expect(at(centerX, centerY)).toBeGreaterThan(0.95);
    expect(at(centerX, centerY - 0.42)).toBeGreaterThan(0.5);
  });

  it('bleeds into the cells next to it, growing dimmer with distance', () => {
    const doorway = at(centerX + PERIOD / 2, centerY);
    const next = at(cellCenter(2), centerY);
    const far = at(cellCenter(2) + 0.4, centerY);
    expect(doorway).toBeLessThanOrEqual(at(centerX, centerY));
    expect(next).toBeGreaterThan(0.1);
    expect(next).toBeLessThan(doorway);
    expect(far).toBeLessThan(next);
    expect(at(cellCenter(0), centerY)).toBeCloseTo(next, 5);
  });

  it('does not pass through walls', () => {
    expect(at(centerX, cellCenter(1) - 0.4)).toBe(0);
  });

  it('is dark everywhere once there are no gems', () => {
    const none = buildGemLight(maze, map, []);
    expect(none.data.every((value) => value === 0)).toBe(true);
  });
});

describe('a wall with a barred opening', () => {
  // The wall south of the gem's cell is barred.
  const grilles = new Uint8Array(maze.width * maze.height * 4);
  grilles[cellIndex(maze, 1, 0) * 4 + 2] = 1;
  grilles[cellIndex(maze, 1, 1) * 4 + 0] = 1;
  const barred = buildTileMap(maze, grilles);
  const light = buildGemLight(maze, barred, [cellIndex(maze, 1, 0)]);

  it('is a tile of its own kind', () => {
    expect(barred.tiles[2 * barred.width + 3]).toBe(TILE_GRILLE);
    expect(map.tiles[2 * map.width + 3]).toBe(TILE_WALL);
  });

  it('lets light through, into the cell behind it and no further', () => {
    const x = cellCenter(1);
    expect(sampleLight(light, x, cellCenter(1) - 0.4)).toBeGreaterThan(0.2);
    // The wall itself is lit, for the inside of its opening.
    expect(sampleLight(light, x, cellCenter(0) + PERIOD / 2)).toBeGreaterThan(
      0.2,
    );
    // The cells beside that one are still behind whole walls.
    expect(sampleLight(light, cellCenter(0), cellCenter(1))).toBe(0);
  });

  it('does not stop a ray, which stops at the wall behind', () => {
    const hit = createRayHit();
    castRay(barred, cellCenter(1), cellCenter(0), 0, 1, hit);
    expect(hit.kind).toBe(TILE_WALL);
    expect(hit.distance).toBeGreaterThan(PERIOD);
    castRay(map, cellCenter(1), cellCenter(0), 0, 1, hit);
    expect(hit.distance).toBeLessThan(PERIOD / 2);
  });
});
