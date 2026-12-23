import { BYTE_MAX } from './palette';
import {
  DIRECTIONS,
  DX,
  DY,
  hasWall,
  isExitMove,
  isPlaced,
  isShaft,
  North,
  opposite,
  rotate,
  type Direction,
  type Maze,
} from './maze';
import {
  buildLightMap,
  LIGHT_MAP_RESOLUTION,
  type LightMap,
  type PointLight,
} from './lightmap';
import { type Rng } from './rng';
import { roomCenter, type Room } from './rooms';
import { intensityFor, lightLevel } from './falloff';
import { CELL_SIZE, cellCenter, PERIOD, type TileMap } from './world';

/** A torch mounted on the wall on the `dir` side of cell (x, y). */
export interface WallTorch {
  readonly x: number;
  readonly y: number;
  readonly dir: Direction;
}

/** How many cells away from its own cell a wall torch lights. */
export const WALL_TORCH_RANGE_CELLS = 2;
/**
 * Closest two torches may be, in cells along either axis. At this spacing
 * the lit areas of two torches cannot overlap. Torches stand this close
 * together near the start.
 */
export const WALL_TORCH_SPACING = WALL_TORCH_RANGE_CELLS * 2 + 1;
/** How much farther apart torches stand by the time the exit is reached. */
export const WALL_TORCH_SPACING_GROWTH = 5;
/** Random amount added to a hallway's length when ranking candidates. */
const RANK_JITTER = 1.5;
/** How far the torch stands off the wall it is mounted on. */
const MOUNT_OFFSET = 0.12;
/** Height of a torch's flame above the floor. */
export const WALL_TORCH_FLAME_HEIGHT = 0.7;
/** Height of the flames of a chandelier's candles above the floor. */
export const CHANDELIER_FLAME_HEIGHT = 0.87;

/**
 * How far a cell is along the way from the start (0) to the exit (1), by
 * straight-line distance to each.
 */
export function progressToExit(maze: Maze, x: number, y: number): number {
  if (!isPlaced(maze.start) || !isPlaced(maze.exit)) {
    // A floor without one of them: neither near the start nor the exit.
    return 1 / 2;
  }
  const fromStart = Math.hypot(x - maze.start.x, y - maze.start.y);
  const toExit = Math.hypot(x - maze.exit.x, y - maze.exit.y);
  return fromStart + toExit === 0 ? 0 : fromStart / (fromStart + toExit);
}

/**
 * Closest another torch may be to one in the given cell, in cells along
 * either axis: torches are dense near the start and thin out toward the
 * exit.
 */
export function wallTorchSpacingAt(maze: Maze, x: number, y: number): number {
  return (
    WALL_TORCH_SPACING +
    Math.round(WALL_TORCH_SPACING_GROWTH * progressToExit(maze, x, y))
  );
}

/** Number of cells in the straight run through (x, y) along `dir`'s axis. */
export function hallwayLength(
  maze: Maze,
  x: number,
  y: number,
  dir: Direction,
): number {
  let length = 1;
  for (const way of [dir, opposite(dir)]) {
    let cx = x;
    let cy = y;
    while (!hasWall(maze, cx, cy, way)) {
      cx += DX[way];
      cy += DY[way];
      length++;
    }
  }
  return length;
}

interface Candidate extends WallTorch {
  readonly rank: number;
}

/**
 * The torch in the cell where the player starts: on the wall ahead if
 * there is one, otherwise beside the player, and only as a last resort on
 * the wall behind, where its light is seen but the torch is not.
 */
function startTorch(maze: Maze): WallTorch | null {
  if (!isPlaced(maze.start)) {
    return null;
  }
  const { x, y } = maze.start;
  const sides: Direction[] = [
    North,
    rotate(North, -1),
    rotate(North, 1),
    rotate(North, 2),
  ];
  for (const dir of sides) {
    if (hasWall(maze, x, y, dir) && !isExitMove(maze, x, y, dir)) {
      return { x, y, dir };
    }
  }
  return null;
}

/**
 * Chooses where the wall torches go. The start cell gets one. Every other
 * wall is a candidate, ranked by the length of the hallway it runs along
 * (plus a little randomness), and candidates are taken in order as long as
 * they keep their distance from the torches already placed. That distance
 * grows from the start toward the exit, so the torches thin out.
 */
export function placeWallTorches(maze: Maze, rng: Rng): WallTorch[] {
  const candidates: Candidate[] = [];
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      for (const dir of DIRECTIONS) {
        if (
          isExitMove(maze, x, y, dir) ||
          !hasWall(maze, x, y, dir) ||
          isShaft(maze, x, y)
        ) {
          continue;
        }
        const along = rotate(dir, 1);
        const rank = hallwayLength(maze, x, y, along) + rng() * RANK_JITTER;
        candidates.push({ x, y, dir, rank });
      }
    }
  }
  candidates.sort((a, b) => b.rank - a.rank);
  const torches: WallTorch[] = [];
  const first = startTorch(maze);
  if (first !== null) {
    torches.push(first);
  }
  for (const { x, y, dir } of candidates) {
    // A torch near the exit keeps a wide berth of every torch before it;
    // one near the start may stand as close as their light allows.
    const spacing = wallTorchSpacingAt(maze, x, y);
    const clear = torches.every(
      (torch) =>
        Math.max(Math.abs(torch.x - x), Math.abs(torch.y - y)) >= spacing,
    );
    if (clear) {
      torches.push({ x, y, dir });
    }
  }
  return torches;
}

/** World position of a point `offset` in front of the torch's wall. */
function offWall(torch: WallTorch, offset: number): { x: number; y: number } {
  const reach = CELL_SIZE / 2 - offset;
  return {
    x: cellCenter(torch.x) + DX[torch.dir] * reach,
    y: cellCenter(torch.y) + DY[torch.dir] * reach,
  };
}

/** World position of a torch's flame, just off the wall it hangs on. */
export function wallTorchPosition(torch: WallTorch): { x: number; y: number } {
  return offWall(torch, MOUNT_OFFSET);
}

/** World position where a torch's stem meets the wall. */
export function wallTorchAnchor(torch: WallTorch): { x: number; y: number } {
  return offWall(torch, 0);
}

/** Largest offset to a flame that the direction image can hold. */
export const TORCH_DIRECTION_RANGE = 4;

/** Light fades to nothing at the far edge of the last cell in range. */
const LIGHT_RADIUS = (WALL_TORCH_RANGE_CELLS + 1 / 2) * PERIOD;

function torchSource(torch: WallTorch): PointLight {
  return {
    ...wallTorchPosition(torch),
    height: WALL_TORCH_FLAME_HEIGHT,
    centerX: cellCenter(torch.x),
    centerY: cellCenter(torch.y),
    radius: LIGHT_RADIUS,
  };
}

/** All candles of a chandelier are one light, as strong as a wall torch. */
function chandelierSource(room: Room): PointLight {
  const { x, y } = roomCenter(room);
  return {
    x,
    y,
    height: CHANDELIER_FLAME_HEIGHT,
    centerX: x,
    centerY: y,
    radius: LIGHT_RADIUS,
  };
}

/** Light cast by the wall torches over the whole maze. */
export function buildTorchLight(
  map: TileMap,
  torches: readonly WallTorch[],
): LightMap {
  return buildLightMap(map, torches.map(torchSource));
}

/**
 * Light cast by the chandeliers of the given rooms. It is kept apart from
 * that of the wall torches, since both may reach the same place, and a
 * light map has room for the heights of one light only.
 */
export function buildChandelierLight(
  map: TileMap,
  rooms: readonly Room[],
): LightMap {
  return buildLightMap(map, rooms.map(chandelierSource));
}

/** The bytes of one sample of an RGBA image. */
const RGBA_CHANNELS = 4;
/** The byte of an offset of nothing: the middle of its range. */
const DIRECTION_NOWHERE = 128;

/**
 * For the shaders: which way the light of the wall torches and chandeliers
 * comes from. An RGBA image the size of a light map; at each sample red and
 * green hold the offset to the flame that lights it, along x and y, as a
 * share of `TORCH_DIRECTION_RANGE` mapped from -1..1 to 0..255, and blue
 * holds the height of the flame, 0..255 for floor..ceiling. Samples that no
 * flame reaches point nowhere in particular. Where both a torch and a
 * chandelier reach, it is the brighter of the two.
 */
export function buildTorchDirections(
  light: LightMap,
  torches: readonly WallTorch[],
  chandelierLight: LightMap | null = null,
  chandeliers: readonly Room[] = [],
): Uint8Array {
  const { columns, rows } = light;
  const data = new Uint8Array(columns * rows * RGBA_CHANNELS).fill(
    DIRECTION_NOWHERE,
  );
  const encode = (offset: number): number =>
    Math.round(
      (Math.min(1, Math.max(-1, offset / TORCH_DIRECTION_RANGE)) * 0.5 + 0.5) *
        BYTE_MAX,
    );
  const intensity = intensityFor(LIGHT_RADIUS);
  // How far the light of the flame chosen so far is from that in the maps.
  const mismatch = new Float32Array(columns * rows).fill(Infinity);
  for (const flame of [
    ...torches.map(torchSource),
    ...chandeliers.map(chandelierSource),
  ]) {
    const { centerX, centerY } = flame;
    const toSample = (coord: number): number =>
      Math.floor(coord * LIGHT_MAP_RESOLUTION);
    const rowEnd = Math.min(rows - 1, toSample(centerY + LIGHT_RADIUS) + 1);
    const columnEnd = Math.min(
      columns - 1,
      toSample(centerX + LIGHT_RADIUS) + 1,
    );
    for (
      let row = Math.max(0, toSample(centerY - LIGHT_RADIUS) - 1);
      row <= rowEnd;
      row++
    ) {
      for (
        let column = Math.max(0, toSample(centerX - LIGHT_RADIUS) - 1);
        column <= columnEnd;
        column++
      ) {
        const sample = row * columns + column;
        const x = (column + 0.5) / LIGHT_MAP_RESOLUTION;
        const y = (row + 0.5) / LIGHT_MAP_RESOLUTION;
        const level = lightLevel(
          intensity,
          (x - centerX) ** 2 + (y - centerY) ** 2,
        );
        const off = Math.abs(
          level -
            Math.max(light.data[sample], chandelierLight?.data[sample] ?? 0),
        );
        if (off >= mismatch[sample]) {
          continue;
        }
        mismatch[sample] = off;
        const index = sample * RGBA_CHANNELS;
        data[index] = encode(flame.x - x);
        data[index + 1] = encode(flame.y - y);
        data[index + 2] = Math.round(flame.height * BYTE_MAX);
      }
    }
  }
  return data;
}
