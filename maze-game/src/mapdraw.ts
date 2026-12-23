import { STAIR_CELLS, stairCell, type Stairway } from './floors';
import { DX, DY, type Direction } from './maze';

/** Colors and primitives shared by the in-game minimap and the replay map. */
export const MAP_COLORS = {
  background: 'rgba(8, 10, 18, 0.72)',
  wall: '#e8e4dc',
  gem: '#5adcff',
  exit: '#46ffaa',
  player: '#ffc45a',
  start: '#ff6b8b',
  torch: '#ff9a3c',
  glowMoss: '#c9d24a',
  stairs: '#b9a48c',
} as const;

export const FULL_TURN = Math.PI * 2;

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

/** How much of each end of a barred wall is drawn solid, in cells. */
const BARRED_END = 0.2;
/** The bars across its opening. */
const BAR_COUNT = 3;
const BAR_RADIUS = 0.035;

/**
 * Draws the wall on the `dir` side of cell (x, y) as one with a barred
 * opening: a short piece of wall at each end and a row of dots between,
 * all in the current stroke style.
 */
export function strokeBarredWall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: Direction,
  scale: number,
): void {
  const [x0, y0, x1, y1] = WALL_SEGMENTS[dir];
  const at = (share: number): [number, number] => [
    (x + x0 + (x1 - x0) * share) * scale,
    (y + y0 + (y1 - y0) * share) * scale,
  ];
  ctx.beginPath();
  ctx.moveTo(...at(0));
  ctx.lineTo(...at(BARRED_END));
  ctx.moveTo(...at(1 - BARRED_END));
  ctx.lineTo(...at(1));
  ctx.stroke();
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle;
  const radius = Math.max(0.5, BAR_RADIUS * scale);
  for (let bar = 1; bar <= BAR_COUNT; bar++) {
    const share = BARRED_END + ((1 - 2 * BARRED_END) * bar) / (BAR_COUNT + 1);
    const [px, py] = at(share);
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
  const size = Math.max(3, scale * 0.38);
  ctx.save();
  ctx.translate(cellX * scale, cellY * scale);
  ctx.rotate(angle);
  ctx.fillStyle = MAP_COLORS.player;
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.7, size * 0.7);
  ctx.lineTo(-size * 0.7, -size * 0.7);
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
