import { describe, expect, it } from 'vitest';
import { walkRay } from './raycaster';
import {
  cellCenter,
  TILE_EXIT,
  TILE_GRILLE,
  TILE_OPEN,
  TILE_WALL,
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
  return { width: 5, height: 5, tiles: Uint8Array.from(tiles) };
}

/** The tiles a ray enters, as [x, y] pairs. */
function walk(
  map: TileMap,
  x: number,
  y: number,
  dirX: number,
  dirY: number,
): number[][] {
  const tiles: number[][] = [];
  walkRay(map, x, y, dirX, dirY, (tile) => {
    tiles.push([tile % map.width, Math.floor(tile / map.width)]);
  });
  return tiles;
}

describe('walkRay', () => {
  const map = room();
  const x = cellCenter(0);
  const y = cellCenter(0);

  it('visits every tile up to and including the wall it ends at', () => {
    expect(walk(map, x, y, 1, 0)).toEqual([
      [2, 1],
      [3, 1],
      [4, 1],
    ]);
    expect(walk(map, x, y, -1, 0)).toEqual([[0, 1]]);
    expect(walk(map, x, y, 0, 1)).toEqual([
      [1, 2],
      [1, 3],
      [1, 4],
    ]);
  });

  it('ends at the exit', () => {
    expect(walk(map, x, y, 0, -1)).toEqual([[1, 0]]);
  });

  it('follows a diagonal through the tiles it crosses', () => {
    const tiles = walk(map, x, y, 1, 1);
    expect(tiles).toContainEqual([2, 2]);
    expect(tiles).toContainEqual([3, 3]);
    const [lastX, lastY] = tiles[tiles.length - 1];
    expect(map.tiles[lastY * map.width + lastX]).toBe(TILE_WALL);
  });

  it('passes a barred opening', () => {
    const barred = room();
    barred.tiles[1 * barred.width + 2] = TILE_GRILLE;
    expect(walk(barred, x, y, 1, 0)).toHaveLength(3);
  });

  it('ends at the edge of the map when nothing stops it', () => {
    const open: TileMap = { width: 3, height: 3, tiles: new Uint8Array(9) };
    expect(walk(open, cellCenter(0), cellCenter(0), 1, 0)).toEqual([[2, 1]]);
  });

  it('goes nowhere without a direction', () => {
    expect(walk(map, x, y, 0, 0)).toEqual([]);
  });
});
