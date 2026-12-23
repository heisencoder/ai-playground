import { describe, expect, it } from 'vitest';
import {
  CHUNK_CELLS,
  chunkAtWorld,
  chunkCenter,
  chunkGridFor,
  chunkOfCell,
  chunkOfTile,
  chunkRegion,
  markSeenFrom,
  markSeenThroughStairs,
  SightMap,
} from './chunks';
import { createGame } from './game';
import { East, South } from './maze';
import { buildMaze, type Opening } from './testing';
import { buildTileMap, cellCenter, tileStart } from './world';

describe('chunks', () => {
  const size = CHUNK_CELLS * 2;
  const map = buildTileMap(
    buildMaze(size, size, [], { x: 0, y: 0 }, { x: 0, y: 0 }),
  );
  const grid = chunkGridFor(map);

  it('cover every tile once, the outer wall included', () => {
    const count = new Uint8Array(map.width * map.height);
    for (let chunk = 0; chunk < grid.columns * grid.rows; chunk++) {
      const region = chunkRegion(grid, map, chunk);
      for (let y = region.y0; y < region.y1; y++) {
        for (let x = region.x0; x < region.x1; x++) {
          count[y * map.width + x]++;
          expect(chunkOfTile(grid, x, y)).toBe(chunk);
        }
      }
    }
    expect(count.every((times) => times === 1)).toBe(true);
  });

  it('agree on the chunk of a cell, of its tile and of its place', () => {
    const cell = CHUNK_CELLS + 1;
    const chunk = chunkOfCell(grid, cell, 0);
    expect(chunk).toBe(1);
    expect(chunkOfTile(grid, cell * 2 + 1, 1)).toBe(chunk);
    expect(chunkAtWorld(grid, cellCenter(cell), cellCenter(0))).toBe(chunk);
  });

  it('take the nearest chunk for a place outside the maze', () => {
    expect(chunkAtWorld(grid, -5, -5)).toBe(0);
    expect(chunkAtWorld(grid, 1e3, 1e3)).toBe(grid.columns * grid.rows - 1);
  });

  it('have their middle among their own tiles', () => {
    const { x, z } = chunkCenter(grid, 1);
    expect(chunkAtWorld(grid, x, z)).toBe(1);
    expect(x).toBeGreaterThan(tileStart(CHUNK_CELLS * 2));
  });
});

describe('SightMap', () => {
  // A corridor along the top row, with a branch down from its far end, in
  // a maze four chunks wide and three down.
  const width = CHUNK_CELLS * 4;
  const height = CHUNK_CELLS * 3;
  const openings: Opening[] = [];
  for (let x = 0; x + 1 < width; x++) {
    openings.push([x, 0, East]);
  }
  for (let y = 0; y + 1 < height; y++) {
    openings.push([width - 1, y, South]);
  }
  const maze = buildMaze(
    width,
    height,
    openings,
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  );
  const map = buildTileMap(maze);
  const grid = chunkGridFor(map);
  const sight = new SightMap(map, grid);
  const seenFrom = (x: number, y: number): Uint8Array => {
    const seen = new Uint8Array(grid.columns * grid.rows);
    markSeenFrom(seen, sight, x, y);
    return seen;
  };

  it('sees along a corridor to its end', () => {
    const seen = seenFrom(0, 0);
    for (let x = 0; x < width; x++) {
      expect(seen[chunkOfCell(grid, x, 0)]).toBe(1);
    }
  });

  it('does not see around a corner or through walls', () => {
    const seen = seenFrom(0, 0);
    expect(seen[chunkOfCell(grid, width - 1, height - 1)]).toBe(0);
    expect(seen[chunkOfCell(grid, 0, height - 1)]).toBe(0);
  });

  it('sees down the branch from the corner', () => {
    const seen = seenFrom(width - 1, 0);
    expect(seen[chunkOfCell(grid, width - 1, height - 1)]).toBe(1);
    expect(seen[chunkOfCell(grid, 0, height - 1)]).toBe(0);
  });

  it('always sees the chunks around its own', () => {
    const seen = seenFrom(0, height - 1);
    expect(seen[chunkOfCell(grid, 0, height - 1)]).toBe(1);
    expect(seen[chunkOfCell(grid, CHUNK_CELLS, height - 1 - CHUNK_CELLS)]).toBe(
      1,
    );
    expect(seen[chunkOfCell(grid, CHUNK_CELLS * 2, height - 1)]).toBe(0);
  });

  it('sees less than the whole of a large maze from any one cell', () => {
    const state = createGame({ width: 40, height: 40, seed: 'sight' });
    const { maze: large, decor } = state.floors[0];
    const largeMap = buildTileMap(large, decor.grilles, decor.doors);
    const largeGrid = chunkGridFor(largeMap);
    const largeSight = new SightMap(largeMap, largeGrid);
    const seen = largeSight.from(large.start.x, large.start.y);
    const count = seen.reduce((sum, flag) => sum + flag, 0);
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan((largeGrid.columns * largeGrid.rows) / 2);
  });

  it('sees the other floor through the cells of a stairway only', () => {
    const seen = new Uint8Array(grid.columns * grid.rows);
    markSeenThroughStairs(seen, sight, []);
    expect(seen.every((flag) => flag === 0)).toBe(true);
    // A stairway down the branch: its cells see up and down the branch.
    markSeenThroughStairs(seen, sight, [
      { x: width - 1, y: CHUNK_CELLS, dir: South },
    ]);
    expect(seen[chunkOfCell(grid, width - 1, height - 1)]).toBe(1);
    expect(seen[chunkOfCell(grid, 0, height - 1)]).toBe(0);
  });
});
