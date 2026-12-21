import type { Direction } from './maze';

/** Colors and primitives shared by the in-game minimap and the replay map. */
export const MAP_COLORS = {
  background: 'rgba(8, 10, 18, 0.72)',
  wall: '#e8e4dc',
  gem: '#5adcff',
  exit: '#46ffaa',
  player: '#ffc45a',
  start: '#ff6b8b',
  torch: '#ff9a3c',
} as const;

export const FULL_TURN = Math.PI * 2;

/** Corner offsets (in cells) of the wall segment on each side of a cell. */
const WALL_SEGMENTS: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 1, 0],
  [1, 0, 1, 1],
  [0, 1, 1, 1],
  [0, 0, 0, 1],
];

/** Strokes the wall on the `dir` side of cell (x, y) in the current style. */
export function strokeWall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: Direction,
  scale: number,
): void {
  const [x0, y0, x1, y1] = WALL_SEGMENTS[dir];
  ctx.beginPath();
  ctx.moveTo((x + x0) * scale, (y + y0) * scale);
  ctx.lineTo((x + x1) * scale, (y + y1) * scale);
  ctx.stroke();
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
