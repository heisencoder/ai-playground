import { describe, expect, it } from 'vitest';
import { generateMaze } from './carve';
import { DOOR_NONE, DOOR_STYLES, DOOR_TALL_ARCH } from './doorframe';
import { createGame, type FloorState } from './game';
import {
  cellIndex,
  DIRECTIONS,
  DX,
  DY,
  East,
  hasWall,
  isShaft,
  sideIndex,
  South,
  type Maze,
} from './maze';
import { createRng } from './rng';
import {
  CHANDELIER_SPACING,
  chandelierRooms,
  openRooms,
  placeRooms,
  roomCells,
  roomCenter,
  roomFits,
  roomNumbers,
  type Room,
} from './rooms';
import { buildMaze, sampleLight, type Opening } from './testing';
import {
  buildChandelierLight,
  buildTorchDirections,
  buildTorchLight,
  CHANDELIER_FLAME_HEIGHT,
  wallTorchPosition,
} from './walltorch';
import { LIGHT_MAP_RESOLUTION } from './lightmap';
import { buildTileMap, cellCenter, TILE_OPEN, TILE_WALL } from './world';

/** A passage around the end of the wall between the two southern cells. */
const BEND: Opening[] = [
  [1, 1, East],
  [1, 1, South],
  [2, 1, South],
];

function bendMaze(extra: readonly Opening[] = []): Maze {
  return buildMaze(5, 5, [...BEND, ...extra], { x: 0, y: 4 }, { x: 0, y: 0 });
}

function floors(count: number): FloorState[] {
  return Array.from({ length: count }, (_, i) =>
    createGame({ width: 12, height: 12, seed: `rooms${i}`, floors: 2 }),
  ).flatMap((game) => game.floors);
}

const FLOORS = floors(40);

describe('roomFits', () => {
  it('needs a passage around the end of exactly one wall', () => {
    expect(roomFits(bendMaze(), { x: 1, y: 1 })).toBe(true);
    // All four cells open to each other: already a room.
    expect(roomFits(bendMaze([[1, 2, East]]), { x: 1, y: 1 })).toBe(false);
    // Two walls meet in the middle here.
    expect(roomFits(bendMaze(), { x: 0, y: 1 })).toBe(false);
  });

  it('does not reach off the board', () => {
    expect(roomFits(bendMaze(), { x: 4, y: 1 })).toBe(false);
    expect(roomFits(bendMaze(), { x: 1, y: 4 })).toBe(false);
    expect(roomFits(bendMaze(), { x: -1, y: 1 })).toBe(false);
  });
});

describe('placeRooms', () => {
  it('makes a room only some of the time, about half with a chandelier', () => {
    let possible = 0;
    const rooms: Room[] = [];
    for (let seed = 0; seed < 100; seed++) {
      const maze = generateMaze(16, 16, createRng(`maze${seed}`), 8);
      for (let y = 0; y < maze.height; y++) {
        for (let x = 0; x < maze.width; x++) {
          possible += roomFits(maze, { x, y }) ? 1 : 0;
        }
      }
      rooms.push(...placeRooms(maze, createRng(`rooms${seed}`), new Set()));
    }
    expect(rooms.length).toBeGreaterThan(100);
    expect(rooms.length).toBeLessThan(possible / 2);
    const share = chandelierRooms(rooms).length / rooms.length;
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });

  it('leaves alone a place with something in any of its cells', () => {
    const maze = bendMaze();
    const rolls = (occupied: readonly number[]): number =>
      Array.from({ length: 50 }, (_, seed) =>
        placeRooms(maze, createRng(`s${seed}`), new Set(occupied)),
      ).filter((rooms) => rooms.length > 0).length;
    expect(rolls([])).toBeGreaterThan(0);
    for (const { x, y } of roomCells({ x: 1, y: 1 })) {
      expect(rolls([cellIndex(maze, x, y)])).toBe(0);
    }
  });

  it('keeps rooms of a game clear of gems, torches, stairs and the exit', () => {
    let count = 0;
    for (const { maze, rooms, gems, wallTorches } of FLOORS) {
      const used = new Set<number>();
      for (const cell of rooms.flatMap(roomCells)) {
        const index = cellIndex(maze, cell.x, cell.y);
        expect(used.has(index)).toBe(false);
        used.add(index);
        expect(gems.has(index)).toBe(false);
        expect(isShaft(maze, cell.x, cell.y)).toBe(false);
        expect(cell).not.toEqual(maze.exit);
        expect(
          wallTorches.some(({ x, y }) => x === cell.x && y === cell.y),
        ).toBe(false);
        count++;
      }
    }
    expect(count).toBeGreaterThan(40);
  });
});

describe('chandeliers', () => {
  it('hang far enough apart that their light cannot overlap', () => {
    let pairs = 0;
    for (const { rooms } of FLOORS) {
      const hung = chandelierRooms(rooms);
      hung.forEach((a, i) => {
        for (const b of hung.slice(i + 1)) {
          pairs++;
          expect(
            Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)),
          ).toBeGreaterThanOrEqual(CHANDELIER_SPACING);
        }
      });
    }
    expect(pairs).toBeGreaterThan(10);
  });
});

describe('openRooms', () => {
  it('takes out one wall, seen from both sides, and changes nothing else', () => {
    const maze = bendMaze();
    const open = openRooms(maze, [{ x: 1, y: 1, chandelier: false }]);
    const changed = [...open.walls].filter((w, i) => w !== maze.walls[i]);
    expect(changed).toHaveLength(2);
    expect(hasWall(maze, 1, 2, East)).toBe(true);
    expect(hasWall(open, 1, 2, East)).toBe(false);
  });

  it('leaves no post in the middle of a room, and every other post', () => {
    for (const { maze, rooms } of FLOORS) {
      const map = buildTileMap(maze);
      const middles = new Set(
        rooms.map(({ x, y }) => (y * 2 + 2) * map.width + x * 2 + 2),
      );
      for (let y = 0; y < map.height; y += 2) {
        for (let x = 0; x < map.width; x += 2) {
          const tile = y * map.width + x;
          expect(map.tiles[tile]).toBe(
            middles.has(tile) ? TILE_OPEN : TILE_WALL,
          );
        }
      }
    }
  });
});

describe('the doorways of a room', () => {
  it('stand in every way out of it and nowhere inside', () => {
    let exits = 0;
    for (const { maze, rooms, decor } of FLOORS) {
      const numbers = roomNumbers(maze, rooms);
      for (const { x, y } of rooms.flatMap(roomCells)) {
        for (const dir of DIRECTIONS) {
          if (hasWall(maze, x, y, dir)) {
            continue;
          }
          const style = decor.doors[sideIndex(maze, x, y, dir)];
          const inside =
            numbers[cellIndex(maze, x, y)] ===
            numbers[cellIndex(maze, x + DX[dir], y + DY[dir])];
          if (inside) {
            expect(style).toBe(DOOR_NONE);
          } else {
            expect([...DOOR_STYLES, DOOR_TALL_ARCH]).toContain(style);
            exits++;
          }
        }
      }
    }
    expect(exits).toBeGreaterThan(20);
  });
});

describe('the light of a chandelier', () => {
  const room: Room = { x: 1, y: 1, chandelier: true };
  const maze = openRooms(bendMaze(), [room]);
  const map = buildTileMap(maze);
  const center = roomCenter(room);
  const light = buildChandelierLight(map, [room]);

  it('comes from where the four cells meet', () => {
    expect(center.x).toBeCloseTo((cellCenter(1) + cellCenter(2)) / 2);
    expect(center.y).toBeCloseTo((cellCenter(1) + cellCenter(2)) / 2);
    const levels = roomCells(room).map(({ x, y }) =>
      sampleLight(light, cellCenter(x), cellCenter(y)),
    );
    for (const level of levels) {
      expect(level).toBeGreaterThan(0.5);
      expect(Math.abs(level - levels[0])).toBeLessThan(0.05);
    }
  });

  it('is as strong as that of a wall torch at any distance', () => {
    const torch = { x: 1, y: 1, dir: 0 } as const;
    const torchLight = buildTorchLight(map, [torch]);
    for (const [dx, dy] of [
      [0, 0],
      [0.4, 0.2],
      [0.45, 0.45],
    ]) {
      const byTorch = sampleLight(
        torchLight,
        cellCenter(1) + dx,
        cellCenter(1) + dy,
      );
      const byCandles = sampleLight(light, center.x + dx, center.y + dy);
      expect(Math.abs(byCandles - byTorch)).toBeLessThan(0.05);
    }
  });

  it('is told apart from that of a wall torch where both reach', () => {
    const torch = { x: 1, y: 1, dir: 0 } as const;
    const torchLight = buildTorchLight(map, [torch]);
    const directions = buildTorchDirections(torchLight, [torch], light, [room]);
    const heightAt = (x: number, y: number): number => {
      const column = Math.floor(x * LIGHT_MAP_RESOLUTION);
      const row = Math.floor(y * LIGHT_MAP_RESOLUTION);
      return directions[(row * light.columns + column) * 4 + 2] / 255;
    };
    const flame = wallTorchPosition(torch);
    expect(heightAt(flame.x, flame.y)).toBeCloseTo(0.7, 2);
    expect(heightAt(cellCenter(2), cellCenter(2))).toBeCloseTo(
      CHANDELIER_FLAME_HEIGHT,
      2,
    );
  });
});
