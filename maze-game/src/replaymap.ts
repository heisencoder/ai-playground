import { cssColor, PLAYER_COLOR } from './palette';
import { STAIR_CELLS, stairCell, type Stairway } from './floors';
import {
  DIRECTIONS,
  hasWall,
  isPlaced,
  North,
  type Direction,
  type Maze,
} from './maze';
import {
  drawArrow,
  drawDot,
  MAP_COLORS,
  strokeBarredWall,
  strokeStairs,
  strokeWall,
  floorName,
  lineWidth,
  MAP_DETAIL_WIDTH,
} from './mapdraw';
import { sampleReplay, type ReplayPoint } from './replay';
import { isBarred, isEdgeSeen, type Knowledge } from './visibility';

const PADDING_CELLS = 0.9;
const FLOOR = 'rgba(255, 255, 255, 0.07)';
/** How strongly the part of the route still to come is drawn. */
const ROUTE_AHEAD_ALPHA = 0.18;
const ROUTE_AHEAD = cssColor(PLAYER_COLOR, ROUTE_AHEAD_ALPHA);
/** Widths of the walls and of the route, in cells; the route's in pixels at least. */
const WALL_WIDTH = 0.1;
const ROUTE_WIDTH = 0.16;
const MIN_ROUTE_PX = 1.5;
/** How far below its middle a marker's letter is set, of its height. */
const LABEL_DROP = 0.05;
/** Where the exit's marker is drawn: just above the top row, in cells. */
const EXIT_MARKER_Y = -0.45;
/** How far into the padding under a floor its name is written. */
const FLOOR_LABEL_DROP = 0.45;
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
    ctx.fillText(label, x * scale, y * scale + fontPx * LABEL_DROP);
  }
}

/** A floor of the replay: its maze and its walls with barred openings. */
export interface ReplayFloor {
  readonly maze: Maze;
  /** See Decor.grilles. */
  readonly grilles: Uint8Array;
  /**
   * What the player had seen of the floor by the end. Walls and stairways
   * they never saw are drawn darker. Everything is bright if not given.
   */
  readonly seen?: Knowledge;
}

/** Walls and stairways the player never saw. */
const UNSEEN_WALL = '#55535a';
const UNSEEN_STAIRS = '#4a4440';
const LABEL_PX = 13;
const LABEL_COLOR = 'rgba(232, 228, 220, 0.6)';

/**
 * Draws one whole floor, `scale` pixels to the cell, with the start and
 * exit marked where it has them, its stairways, the route the player took
 * on it (bright up to `position`, faint beyond it), and the player's
 * marker if `position` is on it.
 */
function drawReplayFloor(
  ctx: CanvasRenderingContext2D,
  { maze, grilles, seen }: ReplayFloor,
  points: readonly ReplayPoint[],
  position: number,
  scale: number,
  stairs: readonly Stairway[],
  floor: number,
): void {
  ctx.fillStyle = FLOOR;
  ctx.fillRect(0, 0, maze.width * scale, maze.height * scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.lineWidth = lineWidth(scale, WALL_WIDTH);
  const known = (x: number, y: number, dir: Direction): boolean =>
    seen === undefined || isEdgeSeen(maze, seen, x, y, dir);
  // What the player never saw first, so that what they did lies on top.
  for (const explored of [false, true]) {
    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        for (const dir of DIRECTIONS) {
          if (!hasWall(maze, x, y, dir) || known(x, y, dir) !== explored) {
            continue;
          }
          const isExit =
            x === maze.exit.x && y === maze.exit.y && dir === North;
          ctx.strokeStyle = isExit
            ? MAP_COLORS.exit
            : explored
              ? MAP_COLORS.wall
              : UNSEEN_WALL;
          if (isBarred(maze, grilles, x, y, dir)) {
            strokeBarredWall(ctx, x, y, dir, scale);
          } else {
            strokeWall(ctx, x, y, dir, scale);
          }
        }
      }
    }
  }

  ctx.lineWidth = lineWidth(scale, MAP_DETAIL_WIDTH);
  for (const stair of stairs) {
    const found =
      seen === undefined ||
      [1, STAIR_CELLS].some((step) => {
        const cell = stairCell(stair, step);
        return seen.cells[cell.y * maze.width + cell.x] !== 0;
      });
    ctx.strokeStyle = found ? MAP_COLORS.stairs : UNSEEN_STAIRS;
    strokeStairs(ctx, stair, scale);
  }

  if (points.length > 0) {
    ctx.lineWidth = lineWidth(scale, ROUTE_WIDTH, MIN_ROUTE_PX);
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
    drawMarker(
      ctx,
      maze.exit.x + 0.5,
      EXIT_MARKER_Y,
      MAP_COLORS.exit,
      'E',
      scale,
    );
  }
  if (points.length > 0) {
    const head = sampleReplay(points, position);
    if ((head.floor ?? 0) === floor) {
      drawArrow(ctx, head.x, head.y, head.angle, scale);
    }
  }
}

/**
 * Draws every floor of the maze with the route the player took: side by
 * side on a wide canvas, one above the other on a tall one.
 */
export function drawReplayMap(
  ctx: CanvasRenderingContext2D,
  floors: readonly ReplayFloor[],
  points: readonly ReplayPoint[],
  position: number,
  widthPx: number,
  heightPx: number,
  stairs: readonly Stairway[] = [],
): void {
  ctx.clearRect(0, 0, widthPx, heightPx);
  if (floors.length === 0) {
    return;
  }
  const { maze } = floors[0];
  const wide = widthPx >= heightPx;
  const across = wide ? floors.length : 1;
  const down = wide ? 1 : floors.length;
  const slotWidth = widthPx / across;
  const slotHeight = heightPx / down;
  const labeled = floors.length > 1;
  const scale = Math.min(
    slotWidth / (maze.width + PADDING_CELLS * 2),
    (slotHeight - (labeled ? LABEL_PX : 0)) / (maze.height + PADDING_CELLS * 2),
  );
  const here = sampleReplay(points, position).floor ?? 0;
  floors.forEach((floor, index) => {
    ctx.save();
    ctx.translate(
      (wide ? index * slotWidth : 0) + (slotWidth - maze.width * scale) / 2,
      (wide ? 0 : index * slotHeight) +
        (slotHeight - (labeled ? LABEL_PX : 0) - maze.height * scale) / 2,
    );
    drawReplayFloor(ctx, floor, points, position, scale, stairs, index);
    if (labeled) {
      ctx.fillStyle = index === here ? MAP_COLORS.player : LABEL_COLOR;
      ctx.font = `${LABEL_PX}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(
        floorName(index),
        (maze.width * scale) / 2,
        (maze.height + PADDING_CELLS * FLOOR_LABEL_DROP) * scale,
      );
    }
    ctx.restore();
  });
}
