import { DIRECTIONS, hasWall, North, type Maze } from './maze';
import {
  drawArrow,
  drawDot,
  MAP_COLORS,
  strokeBarredWall,
  strokeWall,
} from './mapdraw';
import { sampleReplay, type ReplayPoint } from './replay';
import { isBarred } from './visibility';

const PADDING_CELLS = 0.9;
const FLOOR = 'rgba(255, 255, 255, 0.07)';
const ROUTE_AHEAD = 'rgba(255, 196, 90, 0.18)';
const MARKER_RADIUS = 0.3;
const LABEL_SCALE = 0.42;
const MIN_LABEL_PX = 7;

function traceRoute(
  ctx: CanvasRenderingContext2D,
  points: readonly ReplayPoint[],
  upTo: number,
  scale: number,
): void {
  ctx.beginPath();
  ctx.moveTo(points[0].x * scale, points[0].y * scale);
  const whole = Math.min(points.length - 1, Math.floor(upTo));
  for (let i = 1; i <= whole; i++) {
    ctx.lineTo(points[i].x * scale, points[i].y * scale);
  }
  const head = sampleReplay(points, upTo);
  ctx.lineTo(head.x * scale, head.y * scale);
  ctx.stroke();
}

function drawMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  label: string,
  scale: number,
): void {
  ctx.fillStyle = color;
  drawDot(ctx, x, y, MARKER_RADIUS, scale);
  const fontPx = scale * LABEL_SCALE;
  if (fontPx >= MIN_LABEL_PX) {
    ctx.fillStyle = '#10131c';
    ctx.font = `bold ${fontPx}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x * scale, y * scale + fontPx * 0.05);
  }
}

/**
 * Draws the whole maze with the start and exit marked, the route the player
 * took (bright up to `position`, faint beyond it), and the player's marker.
 * `grilles` (see Decor.grilles) says which walls have barred openings.
 */
export function drawReplayMap(
  ctx: CanvasRenderingContext2D,
  maze: Maze,
  points: readonly ReplayPoint[],
  position: number,
  sizePx: number,
  grilles: Uint8Array = new Uint8Array(0),
): void {
  const span = Math.max(maze.width, maze.height) + PADDING_CELLS * 2;
  const scale = sizePx / span;
  ctx.clearRect(0, 0, sizePx, sizePx);
  ctx.save();
  ctx.translate(
    (sizePx - maze.width * scale) / 2,
    (sizePx - maze.height * scale) / 2,
  );
  ctx.fillStyle = FLOOR;
  ctx.fillRect(0, 0, maze.width * scale, maze.height * scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.lineWidth = Math.max(1, scale * 0.1);
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      for (const dir of DIRECTIONS) {
        if (!hasWall(maze, x, y, dir)) {
          continue;
        }
        const isExit = x === maze.exit.x && y === maze.exit.y && dir === North;
        ctx.strokeStyle = isExit ? MAP_COLORS.exit : MAP_COLORS.wall;
        if (isBarred(maze, grilles, x, y, dir)) {
          strokeBarredWall(ctx, x, y, dir, scale);
        } else {
          strokeWall(ctx, x, y, dir, scale);
        }
      }
    }
  }

  if (points.length > 0) {
    ctx.lineWidth = Math.max(1.5, scale * 0.16);
    ctx.strokeStyle = ROUTE_AHEAD;
    traceRoute(ctx, points, points.length - 1, scale);
    ctx.strokeStyle = MAP_COLORS.player;
    traceRoute(ctx, points, position, scale);
  }
  // Markers go on top of the route so they are never hidden by it.
  drawMarker(
    ctx,
    maze.start.x + 0.5,
    maze.start.y + 0.5,
    MAP_COLORS.start,
    'S',
    scale,
  );
  drawMarker(ctx, maze.exit.x + 0.5, -0.45, MAP_COLORS.exit, 'E', scale);
  if (points.length > 0) {
    const head = sampleReplay(points, position);
    drawArrow(ctx, head.x, head.y, head.angle, scale);
  }
  ctx.restore();
}
