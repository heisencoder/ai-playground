import type { Chest } from './chests';
import type { SecretDoor } from './secretdoors';
import {
  cssColor,
  EXIT_COLOR,
  RUBY_COLOR,
  SAPPHIRE_COLOR,
  PLAYER_COLOR,
  START_COLOR,
  mixColors,
  type Rgb,
} from './palette';
import { FULL_TURN } from './math';
import { STAIR_CELLS, stairCell, type Stairway } from './floors';
import { DX, DY, type Direction } from './maze';

/** Colors and primitives shared by the in-game minimap and the replay map. */
export const MAP_COLORS = {
  background: 'rgba(8, 10, 18, 0.72)',
  wall: '#e8e4dc',
  sapphire: cssColor(SAPPHIRE_COLOR),
  ruby: cssColor(RUBY_COLOR),
  exit: cssColor(EXIT_COLOR),
  player: cssColor(PLAYER_COLOR),
  start: cssColor(START_COLOR),
  torch: '#ff9a3c',
  glowMoss: '#c9d24a',
  stairs: '#b9a48c',
  secret: '#c79bff',
  chest: '#d8984a',
} as const;

const UNSEEN_GRAY: Rgb = [85, 83, 90];
/** How far the color of an unseen gem is from its own toward gray. */
const UNSEEN_GEM_GRAYNESS = 0.7;
/** The exit keeps more of its color, since it is what a map is for. */
const UNSEEN_EXIT_GRAYNESS = 0.45;
const unseen = (color: Rgb, grayness = UNSEEN_GEM_GRAYNESS): string =>
  cssColor(mixColors(color, UNSEEN_GRAY, grayness));

/**
 * Colors of what the player never saw, on the map of a finished run and on
 * that of a floor whose map was found.
 */
export const UNSEEN_COLORS = {
  wall: cssColor(UNSEEN_GRAY),
  sapphire: unseen(SAPPHIRE_COLOR),
  ruby: unseen(RUBY_COLOR),
  exit: unseen(EXIT_COLOR, UNSEEN_EXIT_GRAYNESS),
  stairs: '#4a4440',
  chest: '#6d5a45',
} as const;

/** The player's arrow: its length in cells, and in pixels at least. */
const ARROW_SIZE = 0.38;
const MIN_ARROW_PX = 3;
/** How far back and to each side the tail of the arrow is, of its length. */
const ARROW_TAIL = 0.7;
/** Width of the walls on a map, in cells. */
export const MAP_WALL_WIDTH = 0.12;
/** Width of the bars and stairs drawn on a map, in cells. */
export const MAP_DETAIL_WIDTH = 0.07;

/** Width in pixels of a line that is `cells` wide, and at least `least`. */
export function lineWidth(scale: number, cells: number, least = 1): number {
  return Math.max(least, scale * cells);
}

/** The letter that marks a secret door, as on a dungeon map. */
const SECRET_LETTER = 'S';
/** Its height in cells, and the least in pixels at which it can be read. */
const SECRET_LETTER_SIZE = 0.62;
const MIN_SECRET_LETTER_PX = 9;
/** Width of the dark edge around the letter, as a share of its height. */
const SECRET_LETTER_EDGE = 0.3;
const SECRET_LETTER_EDGE_COLOR = '#10131c';
/** Width of the wall of a secret door, in cells: wider than other walls. */
const SECRET_WALL_WIDTH = 0.16;

/**
 * Marks a secret door on a map: its wall in `color`, and where there is
 * room for it an S across the wall, upright on a canvas that has been
 * rotated by `turn`.
 */
export function drawSecretDoor(
  ctx: CanvasRenderingContext2D,
  door: SecretDoor,
  scale: number,
  color: string = MAP_COLORS.secret,
  turn = 0,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth(scale, SECRET_WALL_WIDTH);
  ctx.lineCap = 'butt';
  strokeWall(ctx, door.x, door.y, door.dir, scale);
  const fontPx = scale * SECRET_LETTER_SIZE;
  if (fontPx >= MIN_SECRET_LETTER_PX) {
    const [x0, y0, x1, y1] = WALL_SEGMENTS[door.dir];
    const x = (door.x + (x0 + x1) / 2) * scale;
    const y = (door.y + (y0 + y1) / 2) * scale;
    ctx.translate(x, y);
    ctx.rotate(-turn);
    ctx.font = `bold ${fontPx}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = fontPx * SECRET_LETTER_EDGE;
    ctx.strokeStyle = SECRET_LETTER_EDGE_COLOR;
    ctx.strokeText(SECRET_LETTER, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(SECRET_LETTER, 0, 0);
  }
  ctx.restore();
}

const FLOOR_NAMES = ['Upper floor', 'Lower floor'];

/** What a floor is called on the maps. */
export function floorName(floor: number): string {
  return FLOOR_NAMES[floor] ?? `Floor ${floor + 1}`;
}

/** Corner offsets (in cells) of the wall segment on each side of a cell. */
const WALL_SEGMENTS: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 1, 0],
  [1, 0, 1, 1],
  [0, 1, 1, 1],
  [0, 0, 0, 1],
];

/**
 * Adds the wall on the `dir` side of cell (x, y) to the current path, so
 * that many walls can be stroked at once.
 */
export function traceWall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: Direction,
  scale: number,
): void {
  const [x0, y0, x1, y1] = WALL_SEGMENTS[dir];
  ctx.moveTo((x + x0) * scale, (y + y0) * scale);
  ctx.lineTo((x + x1) * scale, (y + y1) * scale);
}

/** Strokes the wall on the `dir` side of cell (x, y) in the current style. */
export function strokeWall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: Direction,
  scale: number,
): void {
  ctx.beginPath();
  traceWall(ctx, x, y, dir, scale);
  ctx.stroke();
}

/** Radius of a gem on a map, in cells. */
export const GEM_RADIUS = 0.18;

/** How much of a wall is left at each side of an opening in it, in cells. */
const WALL_END = 0.2;

/** A point on the `dir` side of a cell, a `share` of the way along it. */
function alongWall(
  x: number,
  y: number,
  dir: Direction,
  share: number,
  scale: number,
): [number, number] {
  const [x0, y0, x1, y1] = WALL_SEGMENTS[dir];
  return [
    (x + x0 + (x1 - x0) * share) * scale,
    (y + y0 + (y1 - y0) * share) * scale,
  ];
}

/**
 * Adds a doorway on the `dir` side of cell (x, y) to the current path: a
 * short piece of wall at each side of the opening.
 */
export function traceDoorway(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: Direction,
  scale: number,
): void {
  ctx.moveTo(...alongWall(x, y, dir, 0, scale));
  ctx.lineTo(...alongWall(x, y, dir, WALL_END, scale));
  ctx.moveTo(...alongWall(x, y, dir, 1 - WALL_END, scale));
  ctx.lineTo(...alongWall(x, y, dir, 1, scale));
}

/** Strokes a doorway (see traceDoorway) in the current style. */
export function strokeDoorway(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: Direction,
  scale: number,
): void {
  ctx.beginPath();
  traceDoorway(ctx, x, y, dir, scale);
  ctx.stroke();
}

/** The bars across its opening. */
const BAR_COUNT = 3;
const BAR_RADIUS = 0.035;

/**
 * Draws the wall on the `dir` side of cell (x, y) as one with a barred
 * opening: like a doorway, with a row of dots across it, all in the
 * current stroke style.
 */
export function strokeBarredWall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: Direction,
  scale: number,
): void {
  strokeDoorway(ctx, x, y, dir, scale);
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle;
  const radius = Math.max(0.5, BAR_RADIUS * scale);
  for (let bar = 1; bar <= BAR_COUNT; bar++) {
    const share = WALL_END + ((1 - 2 * WALL_END) * bar) / (BAR_COUNT + 1);
    const [px, py] = alongWall(x, y, dir, share, scale);
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, FULL_TURN);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws the player marker: an arrowhead centered on a point given in cell
 * coordinates, pointing along `angle`.
 */
export function drawArrow(
  ctx: CanvasRenderingContext2D,
  cellX: number,
  cellY: number,
  angle: number,
  scale: number,
): void {
  const size = Math.max(MIN_ARROW_PX, scale * ARROW_SIZE);
  ctx.save();
  ctx.translate(cellX * scale, cellY * scale);
  ctx.rotate(angle);
  ctx.fillStyle = MAP_COLORS.player;
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * ARROW_TAIL, size * ARROW_TAIL);
  ctx.lineTo(-size * ARROW_TAIL, -size * ARROW_TAIL);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Fills a dot centered on a point given in cell coordinates. */
export function drawDot(
  ctx: CanvasRenderingContext2D,
  cellX: number,
  cellY: number,
  radiusCells: number,
  scale: number,
): void {
  ctx.beginPath();
  ctx.arc(cellX * scale, cellY * scale, radiusCells * scale, 0, FULL_TURN);
  ctx.fill();
}

/** Lines drawn across a stairway, one for every few steps. */
const STAIR_LINES = 7;
/** Width of the longest and the shortest of them, in cells. */
const STAIR_WIDE = 0.8;
const STAIR_NARROW = 0.2;

/**
 * Draws a stairway in the current stroke style: lines across its two
 * cells for the steps, shorter toward the end where it goes down.
 */
export function strokeStairs(
  ctx: CanvasRenderingContext2D,
  stair: Stairway,
  scale: number,
): void {
  const top = stairCell(stair, 1);
  const dx = DX[stair.dir];
  const dy = DY[stair.dir];
  ctx.beginPath();
  for (let line = 0; line < STAIR_LINES; line++) {
    const share = (line + 0.5) / STAIR_LINES;
    // From the upper edge of the first cell to the lower edge of the last.
    const along = share * STAIR_CELLS - 0.5;
    const half = (STAIR_WIDE + (STAIR_NARROW - STAIR_WIDE) * share) / 2;
    const x = top.x + 0.5 + dx * along;
    const y = top.y + 0.5 + dy * along;
    ctx.moveTo((x - dy * half) * scale, (y + dx * half) * scale);
    ctx.lineTo((x + dy * half) * scale, (y - dx * half) * scale);
  }
  ctx.stroke();
}

/** Size of a chest on a map, in cells. */
const CHEST_WIDTH = 0.52;
const CHEST_HEIGHT = 0.36;

/** Width of the outline of a chest that has been opened, in cells. */
const CHEST_OUTLINE = 0.07;

/**
 * Draws the marker of a chest in the current fill color, a small box in the
 * middle of its cell: only its outline once it has been opened.
 */
export function drawChest(
  ctx: CanvasRenderingContext2D,
  { x, y, opened }: Pick<Chest, 'x' | 'y' | 'opened'>,
  scale: number,
): void {
  const box = [
    (x + (1 - CHEST_WIDTH) / 2) * scale,
    (y + (1 - CHEST_HEIGHT) / 2) * scale,
    CHEST_WIDTH * scale,
    CHEST_HEIGHT * scale,
  ] as const;
  if (!opened) {
    ctx.fillRect(...box);
    return;
  }
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = lineWidth(scale, CHEST_OUTLINE);
  ctx.strokeRect(...box);
  ctx.restore();
}
