import {
  DECAL_COBWEB,
  DECAL_CRACK_LONG,
  DECAL_CRACK_SHORT,
  DECAL_GLOW_MOSS,
  DECAL_STAIN,
  DECAL_TALLY,
  MOSS_DECALS,
} from './decals';
import { buildLightMap, type LightMap } from './lightmap';
import {
  cellIndex,
  DIRECTIONS,
  DX,
  DY,
  East,
  hasWall,
  North,
  opposite,
  South,
  West,
  type Direction,
  type Maze,
} from './maze';
import { randomInt, type Rng } from './rng';
import { WALL_TORCH_RANGE_CELLS, type WallTorch } from './walltorch';
import { CELL_SIZE, cellCenter, type TileMap } from './world';

/** Doorway styles. 0 means a plain opening. */
export const DOOR_NONE = 0;
/** A round stone arch. */
export const DOOR_ARCH = 1;
/** A flat stone lintel resting on square corner blocks. */
export const DOOR_SQUARE = 2;
/** A pointed stone arch. */
export const DOOR_POINTED = 3;
/** A wooden beam with diagonal braces. */
export const DOOR_TIMBER = 4;
export const DOOR_STYLES: readonly number[] = [
  DOOR_ARCH,
  DOOR_SQUARE,
  DOOR_POINTED,
  DOOR_TIMBER,
];

/** Set on a wall's decal value when the decal is mirrored left to right. */
export const DECAL_FLIP = 0x80;
export const DECAL_KIND_MASK = 0x7f;

const SIDES = 4;

/** One side of one cell. */
export interface WallSpot {
  readonly x: number;
  readonly y: number;
  readonly dir: Direction;
}

/** Fixed details that give a maze its character; they do not affect play. */
export interface Decor {
  /**
   * Decal on each wall face, indexed by `cell * 4 + direction`: a decal kind,
   * optionally combined with DECAL_FLIP. 0 for a bare wall.
   */
  readonly walls: Uint8Array;
  /**
   * Doorway style of each opening, indexed the same way and recorded from
   * both cells that share the opening. 0 for a plain opening.
   */
  readonly doors: Uint8Array;
  /** Wall faces with glowing moss, which lights the cell it is in. */
  readonly glowMoss: readonly WallSpot[];
}

export function decorIndex(
  maze: Maze,
  x: number,
  y: number,
  dir: number,
): number {
  return cellIndex(maze, x, y) * SIDES + dir;
}

/** Decor for a maze with nothing on its walls and no doorways. */
export function emptyDecor(maze: Maze): Decor {
  const size = maze.width * maze.height * SIDES;
  return {
    walls: new Uint8Array(size),
    doors: new Uint8Array(size),
    glowMoss: [],
  };
}

/** Chance of ordinary moss on a wall face at the north and south edges. */
const MOSS_CHANCE_NORTH = 0.03;
const MOSS_CHANCE_SOUTH = 0.24;
/** Chance of glowing moss on a wall face at the north and south edges. */
const GLOW_CHANCE_NORTH = 0.03;
const GLOW_CHANCE_SOUTH = 0.003;
const CRACK_CHANCE = 0.07;
const STAIN_CHANCE = 0.05;
const COBWEB_CHANCE = 0.04;
const TALLY_CHANCE = 0.008;
const DOOR_CHANCE = 0.14;
/** Closest two patches of glowing moss may be, in cells along either axis. */
const GLOW_SPACING = 3;
/** Radius of the light from glowing moss: its own cell and a little more. */
const GLOW_LIGHT_RADIUS = 0.9;
/** How far in front of its wall the glow is taken to come from. */
const GLOW_OFFSET = 0.06;

function apart(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

/**
 * A cobweb is spun across the top corner at the low end of its wall face
 * (the west end of a north or south wall, the north end of an east or west
 * wall), or at the other end when flipped. Returns the flip that puts it
 * where the wall meets another wall of the same cell, preferring the one
 * asked for, or null if the wall has no such corner.
 */
export function cobwebFlip(
  maze: Maze,
  x: number,
  y: number,
  dir: Direction,
  preferred: number,
): number | null {
  const alongX = dir === North || dir === South;
  const lowEnd = hasWall(maze, x, y, alongX ? West : North);
  const highEnd = hasWall(maze, x, y, alongX ? East : South);
  if (preferred !== 0 ? highEnd : lowEnd) {
    return preferred;
  }
  if (lowEnd) {
    return 0;
  }
  return highEnd ? DECAL_FLIP : null;
}

/**
 * Decorates a maze. Ordinary moss grows more often toward the south (the
 * damp end, where the player starts), glowing moss more often toward the
 * north and never within reach of a wall torch's light.
 */
export function placeDecor(
  maze: Maze,
  rng: Rng,
  wallTorches: readonly WallTorch[] = [],
): Decor {
  const decor = emptyDecor(maze);
  const glowMoss: WallSpot[] = [];
  const glowAllowed = (x: number, y: number): boolean =>
    wallTorches.every(
      (torch) => apart(torch.x, torch.y, x, y) > WALL_TORCH_RANGE_CELLS,
    ) && glowMoss.every((spot) => apart(spot.x, spot.y, x, y) >= GLOW_SPACING);

  for (let y = 0; y < maze.height; y++) {
    // 0 at the north edge of the board, 1 at the south edge.
    const south = maze.height > 1 ? y / (maze.height - 1) : 0;
    const glowChance =
      GLOW_CHANCE_NORTH + (GLOW_CHANCE_SOUTH - GLOW_CHANCE_NORTH) * south;
    const mossChance =
      MOSS_CHANCE_NORTH + (MOSS_CHANCE_SOUTH - MOSS_CHANCE_NORTH) * south;
    for (let x = 0; x < maze.width; x++) {
      for (const dir of DIRECTIONS) {
        const index = decorIndex(maze, x, y, dir);
        if (!hasWall(maze, x, y, dir)) {
          if ((dir === East || dir === South) && rng() < DOOR_CHANCE) {
            const style = DOOR_STYLES[randomInt(rng, DOOR_STYLES.length)];
            decor.doors[index] = style;
            const other = decorIndex(
              maze,
              x + DX[dir],
              y + DY[dir],
              opposite(dir),
            );
            decor.doors[other] = style;
          }
          continue;
        }
        const isExit = dir === North && x === maze.exit.x && y === maze.exit.y;
        const hasTorch = wallTorches.some(
          (torch) => torch.x === x && torch.y === y && torch.dir === dir,
        );
        if (isExit || hasTorch) {
          continue;
        }
        const flip = rng() < 0.5 ? DECAL_FLIP : 0;
        let roll = rng();
        const chosen = (chance: number): boolean => {
          roll -= chance;
          return roll < 0;
        };
        if (chosen(glowChance)) {
          if (glowAllowed(x, y)) {
            decor.walls[index] = DECAL_GLOW_MOSS | flip;
            glowMoss.push({ x, y, dir });
          }
        } else if (chosen(mossChance)) {
          decor.walls[index] =
            MOSS_DECALS[randomInt(rng, MOSS_DECALS.length)] | flip;
        } else if (chosen(CRACK_CHANCE)) {
          decor.walls[index] =
            (rng() < 0.5 ? DECAL_CRACK_LONG : DECAL_CRACK_SHORT) | flip;
        } else if (chosen(STAIN_CHANCE)) {
          decor.walls[index] = DECAL_STAIN | flip;
        } else if (chosen(COBWEB_CHANCE)) {
          const corner = cobwebFlip(maze, x, y, dir, flip);
          if (corner !== null) {
            decor.walls[index] = DECAL_COBWEB | corner;
          }
        } else if (chosen(TALLY_CHANCE)) {
          decor.walls[index] = DECAL_TALLY;
        }
      }
    }
  }
  return { ...decor, glowMoss };
}

/** Light cast by the glowing moss; blocked by walls, not by doorways. */
export function buildMossLight(
  map: TileMap,
  glowMoss: readonly WallSpot[],
): LightMap {
  const reach = CELL_SIZE / 2 - GLOW_OFFSET;
  return buildLightMap(
    map,
    glowMoss.map((spot) => ({
      x: cellCenter(spot.x) + DX[spot.dir] * reach,
      y: cellCenter(spot.y) + DY[spot.dir] * reach,
      centerX: cellCenter(spot.x),
      centerY: cellCenter(spot.y),
      radius: GLOW_LIGHT_RADIUS,
    })),
  );
}

/**
 * Width of the post on each side of a doorway, as a share of the opening.
 * The posts stand on the floor and carry the top of the frame.
 */
export const DOOR_JAMB = 0.08;
/** Width of the frame around the opening, in the same units. */
export const DOOR_FRAME_WIDTH = DOOR_JAMB;

const DOOR_BEAM = 0.76;

/**
 * Height above the floor (0..1) of the underside of a doorway's frame at
 * position `u` (0..1) across the gap between its posts. Everything above it
 * is solid. It is always above eye level.
 */
export function doorClearance(style: number, u: number): number {
  const off = Math.min(1, Math.abs(u * 2 - 1));
  switch (style) {
    case DOOR_ARCH:
      return 0.56 + 0.32 * Math.sqrt(1 - off * off);
    case DOOR_SQUARE:
      return off > 0.78 ? 0.62 : DOOR_BEAM;
    case DOOR_POINTED:
      return 0.54 + 0.4 * (1 - off) ** 0.6;
    case DOOR_TIMBER:
      return off > 0.55 ? DOOR_BEAM - ((off - 0.55) / 0.45) * 0.2 : DOOR_BEAM;
    default:
      return 1;
  }
}

/**
 * Height of the open part of a doorway at position `u` (0..1) across the
 * whole opening in the wall: 0 where a post stands.
 */
export function doorOpening(style: number, u: number): number {
  if (u < DOOR_JAMB || u > 1 - DOOR_JAMB) {
    return 0;
  }
  return doorClearance(style, (u - DOOR_JAMB) / (1 - 2 * DOOR_JAMB));
}

/** Points along the top of the gap that the outline of a doorway follows. */
const OUTLINE_STEPS = 64;

/** The edge of the open part of a doorway, as (u, height) points. */
function doorOutline(style: number): [number, number][] {
  const points: [number, number][] = [[DOOR_JAMB, 0]];
  for (let i = 0; i <= OUTLINE_STEPS; i++) {
    const across = i / OUTLINE_STEPS;
    points.push([
      DOOR_JAMB + across * (1 - 2 * DOOR_JAMB),
      doorClearance(style, across),
    ]);
  }
  points.push([1 - DOOR_JAMB, 0]);
  return points;
}

/**
 * For each doorway style, a square image of the wall around the doorway
 * (row 0 at the floor): at each point, the distance to the open part as a
 * share of `DOOR_FRAME_WIDTH`, capped at 1. The frame is drawn where it is
 * below 1. Index 0 is an unused placeholder.
 */
export function createDoorFrames(size: number): Float32Array[] {
  const frames = [new Float32Array(size * size).fill(1)];
  for (const style of DOOR_STYLES) {
    const outline = doorOutline(style);
    const frame = new Float32Array(size * size);
    for (let row = 0; row < size; row++) {
      const h = (row + 0.5) / size;
      for (let column = 0; column < size; column++) {
        const u = (column + 0.5) / size;
        let nearest = Infinity;
        if (h < doorOpening(style, u)) {
          nearest = 0;
        }
        for (let i = 0; i + 1 < outline.length && nearest > 0; i++) {
          const [ax, ay] = outline[i];
          const [bx, by] = outline[i + 1];
          const dx = bx - ax;
          const dy = by - ay;
          const length = dx * dx + dy * dy;
          const t =
            length === 0
              ? 0
              : Math.min(
                  1,
                  Math.max(0, ((u - ax) * dx + (h - ay) * dy) / length),
                );
          nearest = Math.min(
            nearest,
            Math.hypot(u - ax - dx * t, h - ay - dy * t),
          );
        }
        frame[row * size + column] = Math.min(1, nearest / DOOR_FRAME_WIDTH);
      }
    }
    frames[style] = frame;
  }
  return frames;
}
