import { describe, expect, it } from 'vitest';
import { castRay, createRayHit } from './raycaster';
import {
  cellCenter,
  PERIOD,
  TILE_EXIT,
  TILE_OPEN,
  TILE_WALL,
  WALL_THICKNESS,
  type TileMap,
} from './world';

/**
 * A 2x2-cell room with no interior walls and an exit above the left column:
 *   # E # # #
 *   # . . . #
 *   # . . . #
 *   # . . . #
 *   # # # # #
 */
function room(): TileMap {
  const W = TILE_WALL;
  const O = TILE_OPEN;
  // prettier-ignore
  const tiles = [
    W, TILE_EXIT, W, W, W,
    W, O, O, O, W,
    W, O, O, O, W,
    W, O, O, O, W,
    W, W, W, W, W,
  ];
  return {
    width: 5,
    height: 5,
    tiles: Uint8Array.from(tiles),
    doors: new Uint8Array(tiles.length),
  };
}

describe('castRay', () => {
  const map = room();
  const far = 2 * PERIOD;
  const x = cellCenter(0);
  const y = cellCenter(0);

  it('measures the distance to walls on each axis', () => {
    const hit = createRayHit();
    castRay(map, x, y, 1, 0, hit);
    expect(hit.kind).toBe(TILE_WALL);
    expect(hit.side).toBe(0);
    expect(hit.distance).toBeCloseTo(far - x);
    expect(hit.wallPos).toBeCloseTo(y);
    expect(hit.tileX).toBe(4);

    castRay(map, x, y, -1, 0, hit);
    expect(hit.distance).toBeCloseTo(x - WALL_THICKNESS);
    expect(hit.tileX).toBe(0);

    castRay(map, x, y, 0, 1, hit);
    expect(hit.side).toBe(1);
    expect(hit.distance).toBeCloseTo(far - y);
    expect(hit.wallPos).toBeCloseTo(x);
  });

  it('reports the exit tile', () => {
    const hit = createRayHit();
    castRay(map, x, y, 0, -1, hit);
    expect(hit.kind).toBe(TILE_EXIT);
    expect(hit.distance).toBeCloseTo(y - WALL_THICKNESS);
    expect([hit.tileX, hit.tileY]).toEqual([1, 0]);
  });

  it('scales distance by the direction length', () => {
    const hit = createRayHit();
    castRay(map, x, y, 2, 0, hit);
    expect(hit.distance).toBeCloseTo((far - x) / 2);
  });

  it('handles diagonal rays', () => {
    const hit = createRayHit();
    castRay(map, x, y, 1, 1, hit);
    expect(hit.kind).toBe(TILE_WALL);
    expect(hit.distance).toBeCloseTo(far - x);
  });

  it('reports a miss when the ray leaves the map', () => {
    const open: TileMap = {
      width: 3,
      height: 3,
      tiles: new Uint8Array(9),
      doors: new Uint8Array(9),
    };
    const hit = createRayHit();
    castRay(open, cellCenter(0), cellCenter(0), 1, 0.3, hit);
    expect(hit.kind).toBe(TILE_OPEN);
    expect(hit.distance).toBe(Infinity);
  });
});
