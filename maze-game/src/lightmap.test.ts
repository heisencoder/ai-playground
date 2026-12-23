import { describe, expect, it } from 'vitest';
import { buildGemLight, removeGemLight } from './gemlight';
import {
  DOOR_ARCH,
  DOOR_SQUARE,
  WINDOW_SQUARE,
  openingShape,
} from './doorframe';
import {
  LIGHT_MAP_RESOLUTION,
  sampleLight,
  traceLight,
  type LightBand,
} from './lightmap';
import { cellIndex, East } from './maze';
import { walkRay } from './raycaster';
import { buildMaze, type Opening } from './testing';
import {
  buildTileMap,
  cellCenter,
  PERIOD,
  TILE_GRILLE,
  TILE_WALL,
  tileStart,
  WALL_THICKNESS,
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

describe('removeGemLight', () => {
  const first = cellIndex(maze, 0, 0);
  const second = cellIndex(maze, 1, 0);

  it('leaves exactly the light of the gems that are still there', () => {
    const light = buildGemLight(maze, map, [first, second]);
    removeGemLight(light, maze, map, [second], first);
    const rest = buildGemLight(maze, map, [second]);
    expect(light.data).toEqual(rest.data);
    expect(light.low).toEqual(rest.low);
    expect(light.high).toEqual(rest.high);
  });

  it('returns a region that holds every sample that changed', () => {
    const before = buildGemLight(maze, map, [first, second]);
    const light = buildGemLight(maze, map, [first, second]);
    const region = removeGemLight(light, maze, map, [second], first);
    let changed = 0;
    light.data.forEach((value, index) => {
      if (value !== before.data[index]) {
        changed++;
        const column = index % light.columns;
        const row = Math.floor(index / light.columns);
        expect(column).toBeGreaterThanOrEqual(region.column0);
        expect(column).toBeLessThan(region.column1);
        expect(row).toBeGreaterThanOrEqual(region.row0);
        expect(row).toBeLessThan(region.row1);
      }
    });
    expect(changed).toBeGreaterThan(0);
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
    const tilesAlong = (tiles: typeof map): number => {
      let count = 0;
      walkRay(tiles, cellCenter(1), cellCenter(0), 0, 1, () => count++);
      return count;
    };
    expect(tilesAlong(map)).toBe(1);
    expect(tilesAlong(barred)).toBe(3);
  });
});

describe('light through an opening', () => {
  // The gem hangs in cell (1, 0); the wall south of it has an opening.
  const mapWith = (
    style: number,
    door = false,
  ): ReturnType<typeof buildTileMap> => {
    const styles = new Uint8Array(maze.width * maze.height * 4);
    styles[cellIndex(maze, 1, 0) * 4 + 2] = style;
    styles[cellIndex(maze, 1, 1) * 4 + 0] = style;
    if (!door) {
      return buildTileMap(maze, styles);
    }
    const open = buildMaze(
      3,
      2,
      [...OPENINGS, [1, 1, 0]],
      { x: 0, y: 1 },
      { x: 0, y: 0 },
    );
    return buildTileMap(open, undefined, styles);
  };
  const x = cellCenter(1);
  const gemY = cellCenter(0);
  /** The face of the wall that looks away from the gem. */
  const back = tileStart(3);
  const band: LightBand = { low: 0, high: 1 };
  const GEM = 0.4;

  it('records the style of each opening in the tile map', () => {
    const barred = mapWith(WINDOW_SQUARE);
    expect(barred.openings?.[2 * barred.width + 3]).toBe(WINDOW_SQUARE);
    expect(barred.openings?.[2 * barred.width + 1]).toBe(0);
    const door = mapWith(DOOR_SQUARE, true);
    expect(door.openings?.[2 * door.width + 3]).toBe(DOOR_SQUARE);
    expect(map.openings?.every((style) => style === 0)).toBe(true);
  });

  it('reaches every height where the source is in plain view', () => {
    expect(traceLight(map, x, gemY + 0.3, x, gemY, GEM, band)).toBe(true);
    expect(band).toEqual({ low: 0, high: 1 });
    expect(traceLight(map, x, cellCenter(1), x, gemY, GEM, band)).toBe(false);
  });

  it('passes a window only between its sill and its top', () => {
    const barred = mapWith(WINDOW_SQUARE);
    const shape = openingShape(WINDOW_SQUARE);
    // Right behind the window, only at the heights of the window itself.
    expect(traceLight(barred, x, back + 0.01, x, gemY, GEM, band)).toBe(true);
    expect(band.low).toBeGreaterThan(shape.sill - 0.02);
    expect(band.low).toBeLessThanOrEqual(shape.sill + 1e-9);
    expect(band.high).toBeLessThan(shape.spring + 0.02);
    expect(band.high).toBeGreaterThanOrEqual(shape.spring - 1e-9);
    // Farther back the patch of light is taller, and has moved: the gem
    // hangs near the height of the sill, so its light climbs.
    const near = { ...band };
    expect(traceLight(barred, x, back + 0.6, x, gemY, GEM, band)).toBe(true);
    expect(band.high - band.low).toBeGreaterThan(near.high - near.low);
    expect(band.high).toBeGreaterThan(near.high);
    // The floor under the window stays dark, the wall across from it is lit.
    const light = buildGemLight(maze, barred, [cellIndex(maze, 1, 0)]);
    const far = cellCenter(1) + 0.45;
    expect(sampleLight(light, x, far, 0)).toBe(0);
    expect(sampleLight(light, x, far, 0.5)).toBeGreaterThan(0.03);
    expect(sampleLight(light, x, far)).toBeGreaterThan(0.03);
  });

  it('passes only between the sides of the opening', () => {
    const barred = mapWith(WINDOW_SQUARE);
    const shape = openingShape(WINDOW_SQUARE);
    const left = tileStart(3) + shape.left;
    // Straight behind the solid part of the wall, beside the window.
    expect(
      traceLight(barred, left - 0.1, back + 0.01, x, gemY, GEM, band),
    ).toBe(false);
    // A point off to the side is lit only if the line to the gem clears
    // both faces of the wall.
    expect(traceLight(barred, left + 0.1, back + 0.3, x, gemY, GEM, band)).toBe(
      true,
    );
    expect(traceLight(barred, left - 0.3, back + 0.3, x, gemY, GEM, band)).toBe(
      false,
    );
  });

  it('leaves the back of the wall with the opening dark', () => {
    for (const style of [WINDOW_SQUARE, DOOR_ARCH]) {
      const barred = mapWith(style);
      const light = buildGemLight(maze, barred, [cellIndex(maze, 1, 0)]);
      const shape = openingShape(style);
      // Just off the face that looks away from the gem, where the shaders
      // look the light up, beside the opening and above it.
      for (const u of [shape.left - 0.08, shape.right + 0.08]) {
        for (const height of [0.1, 0.5, 0.9]) {
          const at = sampleLight(light, tileStart(3) + u, back + 0.02, height);
          expect(at).toBe(0);
        }
      }
      expect(sampleLight(light, x, back + 0.02, 0.95)).toBe(0);
    }
  });

  it('lights the floor behind a barred doorway', () => {
    const barred = mapWith(DOOR_ARCH);
    const light = buildGemLight(maze, barred, [cellIndex(maze, 1, 0)]);
    expect(sampleLight(light, x, back + 0.2, 0)).toBeGreaterThan(0.2);
  });

  it('treats an open doorway like a barred one', () => {
    const door = mapWith(DOOR_SQUARE, true);
    const shape = openingShape(DOOR_SQUARE);
    expect(traceLight(door, x, back + 0.01, x, gemY, GEM, band)).toBe(true);
    expect(band.low).toBe(0);
    expect(band.high).toBeLessThan(shape.spring + 0.02);
    expect(
      traceLight(door, tileStart(3) + 0.05, back + 0.01, x, gemY, GEM, band),
    ).toBe(false);
    expect(WALL_THICKNESS).toBeLessThan(shape.left + 0.1);
  });
});
