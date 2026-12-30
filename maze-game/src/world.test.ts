import { describe, expect, it } from 'vitest';
import { generateMaze } from './carve';
import { DOOR_SQUARE, WINDOW_SQUARE } from './doorframe';
import { East, hasWall, sideIndex, South, type Maze } from './maze';
import { buildMaze } from './testing';
import { createRng } from './rng';
import {
  buildTileMap,
  cellCenter,
  PERIOD,
  tileEnd,
  tileIndexAt,
  tileStart,
  TILE_EXIT,
  TILE_GRILLE,
  TILE_OPEN,
  TILE_WALL,
  WALL_THICKNESS,
  worldToCell,
} from './world';

describe('tile geometry', () => {
  it('alternates thin wall tiles and cell tiles', () => {
    expect(tileStart(0)).toBe(0);
    expect(tileEnd(0)).toBeCloseTo(WALL_THICKNESS);
    expect(tileStart(1)).toBeCloseTo(WALL_THICKNESS);
    expect(tileEnd(1)).toBeCloseTo(PERIOD);
    expect(tileStart(4)).toBeCloseTo(2 * PERIOD);
  });

  it('maps world coordinates back to tiles and cells', () => {
    for (let tile = 0; tile < 9; tile++) {
      const middle = (tileStart(tile) + tileEnd(tile)) / 2;
      expect(tileIndexAt(middle)).toBe(tile);
    }
    expect(tileIndexAt(cellCenter(3))).toBe(7);
    expect(worldToCell(cellCenter(3))).toBeCloseTo(3.5);
  });
});

describe('buildTileMap', () => {
  const maze = generateMaze(6, 5, createRng('tiles'));
  const map = buildTileMap(maze);
  const at = (x: number, y: number): number => map.tiles[y * map.width + x];

  it('has the expected dimensions', () => {
    expect(map.width).toBe(13);
    expect(map.height).toBe(11);
  });

  it('mirrors the maze walls', () => {
    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        expect(at(x * 2 + 1, y * 2 + 1)).toBe(TILE_OPEN);
        if (x < maze.width - 1) {
          expect(at(x * 2 + 2, y * 2 + 1) !== TILE_OPEN).toBe(
            hasWall(maze, x, y, East),
          );
        }
        if (y < maze.height - 1) {
          expect(at(x * 2 + 1, y * 2 + 2) !== TILE_OPEN).toBe(
            hasWall(maze, x, y, South),
          );
        }
      }
    }
  });

  it('places exactly one exit tile, in the top border', () => {
    const exits = [...map.tiles].filter((tile) => tile === TILE_EXIT);
    expect(exits).toHaveLength(1);
    expect(at(maze.exit.x * 2 + 1, 0)).toBe(TILE_EXIT);
  });

  it('keeps the rest of the border and all pillars solid', () => {
    for (let x = 0; x < map.width; x++) {
      expect(at(x, map.height - 1)).toBe(TILE_WALL);
      if (x !== maze.exit.x * 2 + 1) {
        expect(at(x, 0)).toBe(TILE_WALL);
      }
    }
    for (let y = 0; y < map.height; y += 2) {
      for (let x = 0; x < map.width; x += 2) {
        expect(at(x, y)).toBe(TILE_WALL);
      }
    }
  });
});

describe('openings in walls', () => {
  // Two cells, one above the other: (0, 0) and (0, 1).
  const tile = 2 * 3 + 1;
  const sides = (maze: Maze, style: number): Uint8Array => {
    const styles = new Uint8Array(maze.width * maze.height * 4);
    styles[sideIndex(maze, 0, 0, South)] = style;
    return styles;
  };

  it('makes a barred wall a tile of its own kind, with its style', () => {
    const maze = buildMaze(1, 2, [], { x: 0, y: 1 }, { x: 0, y: 0 });
    expect(buildTileMap(maze).tiles[tile]).toBe(TILE_WALL);
    const barred = buildTileMap(maze, sides(maze, WINDOW_SQUARE));
    expect(barred.tiles[tile]).toBe(TILE_GRILLE);
    expect(barred.openings?.[tile]).toBe(WINDOW_SQUARE);
  });

  it('records the style of a doorway, and none for a plain opening', () => {
    const maze = buildMaze(
      1,
      2,
      [[0, 0, South]],
      { x: 0, y: 1 },
      { x: 0, y: 0 },
    );
    const plain = buildTileMap(maze);
    expect(plain.tiles[tile]).toBe(TILE_OPEN);
    expect(plain.openings?.every((style) => style === 0)).toBe(true);
    const door = buildTileMap(maze, undefined, sides(maze, DOOR_SQUARE));
    expect(door.tiles[tile]).toBe(TILE_OPEN);
    expect(door.openings?.[tile]).toBe(DOOR_SQUARE);
  });
});
