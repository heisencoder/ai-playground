import type { SecretDoor } from './secretdoors';
import {
  cssColor,
  RUBY_COLOR,
  SAPPHIRE_COLOR,
  mixColors,
  PLAYER_COLOR,
  type Rgb,
} from './palette';
import { STAIR_CELLS, stairCell, type Stairway } from './floors';
import {
  DIRECTIONS,
  hasWall,
  isPlaced,
  North,
  sideIndex,
  type Direction,
  type Maze,
} from './maze';
import {
  drawArrow,
  drawDot,
  drawSecretDoor,
  GEM_RADIUS,
  MAP_COLORS,
  strokeBarredWall,
  strokeDoorway,
  strokeStairs,
  strokeWall,
  floorName,
  lineWidth,
  MAP_DETAIL_WIDTH,
} from './mapdraw';
import { replayLength, sampleReplay, type ReplayPoint } from './replay';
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

/** A floor of the replay: its maze and what is shown on it. */
export interface ReplayFloor {
  readonly maze: Maze;
  /** See Decor.doors. */
  readonly doors: Uint8Array;
  /** See Decor.grilles. */
  readonly grilles: Uint8Array;
  /**
   * What the player had seen of the floor by the end. Walls, doorways,
   * secret doors, stairways and gems they never saw are drawn in gray or
   * darker. Everything is bright if not given.
   */
  readonly seen?: Knowledge;
  /** The floor's secret doors: all are shown, found or not. */
  readonly secrets?: readonly SecretDoor[];
  /** The cells of all its gems, collected or not. */
  readonly gems?: readonly number[];
  /** Those of them that are rubies. */
  readonly rubies?: ReadonlySet<number>;
}

/** Walls, secret doors, gems and stairways the player never saw. */
const UNSEEN_GRAY: Rgb = [85, 83, 90];
export const UNSEEN_WALL = cssColor(UNSEEN_GRAY);
/** How far the color of an unseen gem is from its own toward gray. */
const UNSEEN_GEM_GRAYNESS = 0.7;
const unseenGem = (color: Rgb): string =>
  cssColor(mixColors(color, UNSEEN_GRAY, UNSEEN_GEM_GRAYNESS));
export const UNSEEN_SAPPHIRE = unseenGem(SAPPHIRE_COLOR);
export const UNSEEN_RUBY = unseenGem(RUBY_COLOR);
const UNSEEN_STAIRS = '#4a4440';
const LABEL_PX = 13;
const LABEL_COLOR = 'rgba(232, 228, 220, 0.6)';

/**
 * Draws the part of one floor that stays the same while the replay plays,
 * `scale` pixels to the cell: its walls, doorways and stairways and, faintly, the
 * whole route the player took on it.
 */
function drawFloorBackdrop(
  ctx: CanvasRenderingContext2D,
  { maze, doors, grilles, seen, secrets = [] }: ReplayFloor,
  points: readonly ReplayPoint[],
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
          const isWall = hasWall(maze, x, y, dir);
          const isDoorway = !isWall && doors[sideIndex(maze, x, y, dir)] !== 0;
          if (!(isWall || isDoorway) || known(x, y, dir) !== explored) {
            continue;
          }
          const isExit =
            x === maze.exit.x && y === maze.exit.y && dir === North;
          ctx.strokeStyle = isExit
            ? MAP_COLORS.exit
            : explored
              ? MAP_COLORS.wall
              : UNSEEN_WALL;
          if (isDoorway) {
            strokeDoorway(ctx, x, y, dir, scale);
          } else if (isBarred(maze, grilles, x, y, dir)) {
            strokeBarredWall(ctx, x, y, dir, scale);
          } else {
            strokeWall(ctx, x, y, dir, scale);
          }
        }
      }
    }
    for (const door of secrets) {
      if (known(door.x, door.y, door.dir) === explored) {
        const color = explored ? MAP_COLORS.secret : UNSEEN_WALL;
        drawSecretDoor(ctx, door, scale, color);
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

  ctx.lineWidth = lineWidth(scale, ROUTE_WIDTH, MIN_ROUTE_PX);
  ctx.strokeStyle = ROUTE_AHEAD;
  traceRoute(ctx, points, replayLength(points), scale, floor);
}

/**
 * Draws the part of one floor that changes as the replay plays: the route
 * up to `position`, and what must not be hidden by it: the gems, the start
 * and exit where the floor has them, and the player's marker if `position`
 * is on it.
 */
function drawFloorProgress(
  ctx: CanvasRenderingContext2D,
  { maze, seen, gems = [], rubies }: ReplayFloor,
  points: readonly ReplayPoint[],
  position: number,
  scale: number,
  floor: number,
): void {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = lineWidth(scale, ROUTE_WIDTH, MIN_ROUTE_PX);
  ctx.strokeStyle = MAP_COLORS.player;
  traceRoute(ctx, points, position, scale, floor);
  // Gems and markers go on top of the route so they are never hidden by it.
  for (const index of gems) {
    const found = seen?.features[index] !== 0;
    ctx.fillStyle =
      rubies?.has(index) === true
        ? found
          ? MAP_COLORS.ruby
          : UNSEEN_RUBY
        : found
          ? MAP_COLORS.sapphire
          : UNSEEN_SAPPHIRE;
    drawDot(
      ctx,
      (index % maze.width) + 0.5,
      Math.floor(index / maze.width) + 0.5,
      GEM_RADIUS,
      scale,
    );
  }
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
 * Calls `draw` for every floor with the origin at the floor's top left
 * corner: side by side on a wide canvas, one above the other on a tall one.
 */
function forEachFloor(
  ctx: CanvasRenderingContext2D,
  floors: readonly ReplayFloor[],
  widthPx: number,
  heightPx: number,
  draw: (floor: ReplayFloor, index: number, scale: number) => void,
): void {
  const wide = widthPx >= heightPx;
  const slotWidth = widthPx / (wide ? floors.length : 1);
  const slotHeight = heightPx / (wide ? 1 : floors.length);
  const labelPx = floors.length > 1 ? LABEL_PX : 0;
  floors.forEach((floor, index) => {
    const { width, height } = floor.maze;
    // Never negative, however small the window.
    const scale = Math.max(
      0,
      Math.min(
        slotWidth / (width + PADDING_CELLS * 2),
        (slotHeight - labelPx) / (height + PADDING_CELLS * 2),
      ),
    );
    ctx.save();
    ctx.translate(
      (wide ? index * slotWidth : 0) + (slotWidth - width * scale) / 2,
      (wide ? 0 : index * slotHeight) +
        (slotHeight - labelPx - height * scale) / 2,
    );
    draw(floor, index, scale);
    ctx.restore();
  });
}

/**
 * Draws what stays the same while the replay plays. It takes thousands of
 * strokes on a large maze, so it is meant to be drawn once and kept.
 */
export function drawReplayBackdrop(
  ctx: CanvasRenderingContext2D,
  floors: readonly ReplayFloor[],
  points: readonly ReplayPoint[],
  widthPx: number,
  heightPx: number,
  stairs: readonly Stairway[],
): void {
  forEachFloor(ctx, floors, widthPx, heightPx, (floor, index, scale) => {
    drawFloorBackdrop(ctx, floor, points, scale, stairs, index);
  });
}

/** Draws what changes as the replay plays, to go over the backdrop. */
export function drawReplayProgress(
  ctx: CanvasRenderingContext2D,
  floors: readonly ReplayFloor[],
  points: readonly ReplayPoint[],
  position: number,
  widthPx: number,
  heightPx: number,
): void {
  const here = sampleReplay(points, position).floor ?? 0;
  forEachFloor(ctx, floors, widthPx, heightPx, (floor, index, scale) => {
    drawFloorProgress(ctx, floor, points, position, scale, index);
    if (floors.length > 1) {
      ctx.fillStyle = index === here ? MAP_COLORS.player : LABEL_COLOR;
      ctx.font = `${LABEL_PX}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(
        floorName(index),
        (floor.maze.width * scale) / 2,
        (floor.maze.height + PADDING_CELLS * FLOOR_LABEL_DROP) * scale,
      );
    }
  });
}
