import type { Stairway } from './floors';
import { DIRECTIONS, hasWall, isPlaced, North, type Maze } from './maze';
import {
  drawArrow,
  drawDot,
  MAP_COLORS,
  strokeBarredWall,
  strokeStairs,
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

/** Strokes the part of the route up to a step that is on one floor. */
function traceRoute(
  ctx: CanvasRenderingContext2D,
  points: readonly ReplayPoint[],
  upTo: number,
  scale: number,
  floor: number,
): void {
  const whole = Math.min(points.length - 1, Math.floor(upTo));
  const route = [...points.slice(0, whole + 1), sampleReplay(points, upTo)];
  ctx.beginPath();
  for (let i = 1; i < route.length; i++) {
    const from = route[i - 1];
    const to = route[i];
    // A step between the floors, on a stairway, is drawn on both.
    if ((from.floor ?? 0) === floor || (to.floor ?? 0) === floor) {
      ctx.moveTo(from.x * scale, from.y * scale);
      ctx.lineTo(to.x * scale, to.y * scale);
    }
  }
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
 * Draws one whole floor with the start and exit marked where it has them,
 * its stairways, the route the player took on it (bright up to `position`,
 * faint beyond it), and the player's marker if `position` is on it.
 * `grilles` (see Decor.grilles) says which walls have barred openings.
 */
export function drawReplayMap(
  ctx: CanvasRenderingContext2D,
  maze: Maze,
  points: readonly ReplayPoint[],
  position: number,
  sizePx: number,
  grilles: Uint8Array = new Uint8Array(0),
  stairs: readonly Stairway[] = [],
  floor = 0,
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

  ctx.strokeStyle = MAP_COLORS.stairs;
  ctx.lineWidth = Math.max(1, scale * 0.07);
  for (const stair of stairs) {
    strokeStairs(ctx, stair, scale);
  }

  if (points.length > 0) {
    ctx.lineWidth = Math.max(1.5, scale * 0.16);
    ctx.strokeStyle = ROUTE_AHEAD;
    traceRoute(ctx, points, points.length - 1, scale, floor);
    ctx.strokeStyle = MAP_COLORS.player;
    traceRoute(ctx, points, position, scale, floor);
  }
  // Markers go on top of the route so they are never hidden by it.
  if (isPlaced(maze.start)) {
    drawMarker(
      ctx,
      maze.start.x + 0.5,
      maze.start.y + 0.5,
      MAP_COLORS.start,
      'S',
      scale,
    );
  }
  if (isPlaced(maze.exit)) {
    drawMarker(ctx, maze.exit.x + 0.5, -0.45, MAP_COLORS.exit, 'E', scale);
  }
  if (points.length > 0) {
    const head = sampleReplay(points, position);
    if ((head.floor ?? 0) === floor) {
      drawArrow(ctx, head.x, head.y, head.angle, scale);
    }
  }
  ctx.restore();
}
