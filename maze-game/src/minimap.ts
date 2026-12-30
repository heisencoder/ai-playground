import { cameraFocus, type CameraPose } from './camera';
import { STAIR_CELLS, stairCell } from './floors';
import { currentFloor, floorOf, type GameState } from './game';
import {
  cellIndex,
  DIRECTIONS,
  DX,
  DY,
  hasWall,
  isPlaced,
  North,
  sideIndex,
  type Direction,
} from './maze';
import { QUARTER_TURN } from './math';
import { createRng, randomInt } from './rng';
import { chandelierRooms, roomCells } from './rooms';
import {
  drawArrow,
  drawChest,
  drawDot,
  drawSecretDoor,
  GEM_RADIUS,
  MAP_COLORS,
  strokeBarredWall,
  strokeStairs,
  strokeWall,
  traceDoorway,
  traceWall,
  floorName,
  lineWidth,
  MAP_DETAIL_WIDTH,
  MAP_WALL_WIDTH,
  UNSEEN_COLORS,
} from './mapdraw';
import { isBarred, isEdgeSeen } from './visibility';
import { worldToCell } from './world';

type MapColors = Readonly<Record<keyof typeof UNSEEN_COLORS, string>>;

/** Cells of a floor whose map was found that have not been seen. */
const FLOOR_UNSEEN = 'rgba(255, 255, 255, 0.05)';
/** Cells across the small map, whatever the size of the board. */
const MINIMAP_CELLS = 10.7;
/** The letter at the north edge of a map, for a player with a compass. */
const NORTH_LETTER = 'N';
const NORTH_COLOR = '#ff3b3b';
const NORTH_EDGE_COLOR = '#10131c';
const NORTH_PX = 16;
/** Width of the dark edge around the letter. */
const NORTH_EDGE_PX = 4;
/** From the middle of the letter to the edge of the small map. */
const NORTH_INSET_PX = 12;
/**
 * The N of the full-screen map and the arrow beside it, in the top right
 * corner. They fit in the margin, which no floor reaches.
 */
const NORTH_SIGN = {
  /** From the right edge of the map to the middle of the arrow. */
  arrowInset: 20,
  /** From the middle of the arrow to the middle of the letter. */
  letterGap: 20,
  /** Half the length of the arrow, and half the width of its head. */
  arrowReach: 10,
  headWidth: 5,
  headLength: 8,
  lineWidth: 2.5,
} as const;
const FLOOR_SEEN = 'rgba(255, 255, 255, 0.1)';
const FLOOR_VISITED = 'rgba(255, 255, 255, 0.22)';
const TORCH_RADIUS = 0.14;
const MOSS_RADIUS = 0.1;
/** How far from the cell center a wall torch is drawn, in cells. */
const TORCH_OFFSET = 0.32;
const MOSS_OFFSET = 0.38;

const LABEL_PX = 14;
/** Gap between a floor of the full map and its name. */
const LABEL_GAP_PX = 6;
const LABEL_COLOR = 'rgba(232, 228, 220, 0.75)';
/** Gap around and between the floors of the full-screen map. */
const FULL_MARGIN = 28;

/**
 * Draws what the player has seen of one floor, `scale` pixels to the
 * cell: floors of seen cells (brighter where they have walked), walls
 * whose faces have been in view (those with barred openings as a gap with
 * dots across it), doorways as a gap, stairways, and the gems, wall torches, chandeliers and
 * glowing moss that have been in view, whether or not the floor of their
 * cell has.
 * Once the player has the map of the floor, the rest of it is drawn too, in
 * darker colors, as on the map of a finished run; but its secret doors look
 * like any other wall.
 * With a camera, the player's marker as well. `turn` is how far the canvas
 * has been rotated, so that letters can be drawn upright.
 */
export function drawFloorMap(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  floor: number,
  scale: number,
  camera: CameraPose | null,
  turn = 0,
): void {
  const {
    maze,
    seen,
    visited,
    gems,
    rubies,
    decor,
    wallTorches,
    rooms,
    secrets,
    chests,
    hasMap,
  } = state.floors[floor];
  ctx.lineWidth = lineWidth(scale, MAP_WALL_WIDTH);
  ctx.lineCap = 'round';

  // Each kind of thing is drawn in one go: a large map has thousands of
  // walls, and drawing them one at a time is slow.
  if (hasMap) {
    ctx.fillStyle = FLOOR_UNSEEN;
    ctx.beginPath();
    seen.cells.forEach((isSeen, index) => {
      if (isSeen === 0) {
        const x = index % maze.width;
        const y = Math.floor(index / maze.width);
        ctx.rect(x * scale, y * scale, scale, scale);
      }
    });
    ctx.fill();
  }
  for (const walked of [false, true]) {
    ctx.fillStyle = walked ? FLOOR_VISITED : FLOOR_SEEN;
    ctx.beginPath();
    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        const index = cellIndex(maze, x, y);
        if (seen.cells[index] !== 0 && (visited[index] !== 0) === walked) {
          ctx.rect(x * scale, y * scale, scale, scale);
        }
      }
    }
    ctx.fill();
  }
  const isExit = (x: number, y: number, dir: Direction): boolean =>
    x === maze.exit.x && y === maze.exit.y && dir === North;
  // What has not been seen first, so that what has lies on top.
  for (const known of hasMap ? [false, true] : [true]) {
    ctx.strokeStyle = known ? MAP_COLORS.wall : UNSEEN_COLORS.wall;
    ctx.beginPath();
    const barred: [number, number, Direction][] = [];
    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        for (const dir of DIRECTIONS) {
          if (
            isEdgeSeen(maze, seen, x, y, dir) !== known ||
            isExit(x, y, dir)
          ) {
            continue;
          }
          if (!hasWall(maze, x, y, dir)) {
            if (decor.doors[sideIndex(maze, x, y, dir)] !== 0) {
              traceDoorway(ctx, x, y, dir, scale);
            }
            continue;
          }
          if (isBarred(maze, decor.grilles, x, y, dir)) {
            barred.push([x, y, dir]);
          } else {
            traceWall(ctx, x, y, dir, scale);
          }
        }
      }
    }
    ctx.stroke();
    for (const [x, y, dir] of barred) {
      strokeBarredWall(ctx, x, y, dir, scale);
    }
  }
  // A secret door is on the map once the player has been through it.
  for (const door of secrets) {
    if (door.found) {
      drawSecretDoor(ctx, door, scale, MAP_COLORS.secret, turn);
    }
  }
  /** The colors for a thing: null for one that is not on the map. */
  const colorsFor = (isSeen: boolean): MapColors | null =>
    isSeen ? MAP_COLORS : hasMap ? UNSEEN_COLORS : null;
  const exitColors = isPlaced(maze.exit)
    ? colorsFor(isEdgeSeen(maze, seen, maze.exit.x, maze.exit.y, North))
    : null;
  if (exitColors !== null) {
    ctx.strokeStyle = exitColors.exit;
    strokeWall(ctx, maze.exit.x, maze.exit.y, North, scale);
  }
  for (const chest of chests) {
    const index = cellIndex(maze, chest.x, chest.y);
    const colors = colorsFor(seen.features[index] !== 0);
    if (colors !== null) {
      ctx.fillStyle = colors.chest;
      drawChest(ctx, chest, scale);
    }
  }
  for (const index of gems) {
    const colors = colorsFor(seen.features[index] !== 0);
    if (colors !== null) {
      ctx.fillStyle = rubies.has(index) ? colors.ruby : colors.sapphire;
      drawDot(
        ctx,
        (index % maze.width) + 0.5,
        Math.floor(index / maze.width) + 0.5,
        GEM_RADIUS,
        scale,
      );
    }
  }
  ctx.lineWidth = lineWidth(scale, MAP_DETAIL_WIDTH);
  for (const stair of state.stairs) {
    // Shown once any of it has been seen from this floor.
    const known = [1, STAIR_CELLS].some((step) => {
      const cell = stairCell(stair, step);
      return seen.cells[cellIndex(maze, cell.x, cell.y)] !== 0;
    });
    const colors = colorsFor(known);
    if (colors !== null) {
      ctx.strokeStyle = colors.stairs;
      strokeStairs(ctx, stair, scale);
    }
  }
  ctx.fillStyle = MAP_COLORS.glowMoss;
  for (const moss of decor.glowMoss) {
    if (seen.features[cellIndex(maze, moss.x, moss.y)] !== 0) {
      drawDot(
        ctx,
        moss.x + 0.5 + DX[moss.dir] * MOSS_OFFSET,
        moss.y + 0.5 + DY[moss.dir] * MOSS_OFFSET,
        MOSS_RADIUS,
        scale,
      );
    }
  }
  ctx.fillStyle = MAP_COLORS.torch;
  for (const torch of wallTorches) {
    if (seen.features[cellIndex(maze, torch.x, torch.y)] !== 0) {
      drawDot(
        ctx,
        torch.x + 0.5 + DX[torch.dir] * TORCH_OFFSET,
        torch.y + 0.5 + DY[torch.dir] * TORCH_OFFSET,
        TORCH_RADIUS,
        scale,
      );
    }
  }
  for (const room of chandelierRooms(rooms)) {
    const known = roomCells(room).some(
      ({ x, y }) => seen.features[cellIndex(maze, x, y)] !== 0,
    );
    if (known) {
      // Where its four cells meet.
      drawDot(ctx, room.x + 1, room.y + 1, TORCH_RADIUS, scale);
    }
  }
  if (camera !== null) {
    const focus = cameraFocus(camera);
    drawArrow(
      ctx,
      worldToCell(focus.x),
      worldToCell(focus.y),
      camera.angle,
      scale,
    );
  }
}

/** How far to rotate a map so that a player with this heading faces up. */
export function headingUpTurn(angle: number): number {
  return -QUARTER_TURN - angle;
}

/**
 * Where north is on a square map turned by `turn`: a point relative to the
 * center, on the square whose sides are `reach` from it.
 */
export function northMark(
  turn: number,
  reach: number,
): { x: number; y: number } {
  const x = Math.sin(turn);
  const y = -Math.cos(turn);
  const stretch = reach / Math.max(Math.abs(x), Math.abs(y));
  return { x: x * stretch, y: y * stretch };
}

/** Draws an N with its middle at a point. */
function drawNorthLetter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
): void {
  ctx.font = `bold ${NORTH_PX}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = NORTH_EDGE_PX;
  ctx.strokeStyle = NORTH_EDGE_COLOR;
  ctx.strokeText(NORTH_LETTER, x, y);
  ctx.fillStyle = NORTH_COLOR;
  ctx.fillText(NORTH_LETTER, x, y);
}

/** Draws the N of the full-screen map, and an arrow that points north. */
function drawNorthSign(
  ctx: CanvasRenderingContext2D,
  turn: number,
  widthPx: number,
): void {
  const { arrowInset, letterGap, arrowReach, headWidth, headLength } =
    NORTH_SIGN;
  const x = widthPx - arrowInset;
  const y = FULL_MARGIN / 2;
  drawNorthLetter(ctx, x - letterGap, y);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.strokeStyle = NORTH_COLOR;
  ctx.fillStyle = NORTH_COLOR;
  ctx.lineWidth = NORTH_SIGN.lineWidth;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(0, arrowReach);
  ctx.lineTo(0, headLength - arrowReach);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -arrowReach);
  ctx.lineTo(headWidth, headLength - arrowReach);
  ctx.lineTo(-headWidth, headLength - arrowReach);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draws the part of the floor around the player, who stays in the middle
 * facing up while the map moves and turns. Only a player with a compass is
 * shown where north is.
 */
export function drawMinimap(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  camera: CameraPose,
  sizePx: number,
  hasCompass: boolean,
): void {
  const scale = sizePx / MINIMAP_CELLS;
  const turn = headingUpTurn(camera.angle);
  const focus = cameraFocus(camera);
  ctx.clearRect(0, 0, sizePx, sizePx);
  ctx.fillStyle = MAP_COLORS.background;
  ctx.fillRect(0, 0, sizePx, sizePx);
  ctx.save();
  ctx.translate(sizePx / 2, sizePx / 2);
  ctx.save();
  ctx.rotate(turn);
  ctx.translate(-worldToCell(focus.x) * scale, -worldToCell(focus.y) * scale);
  drawFloorMap(ctx, state, floorOf(state.pose), scale, camera, turn);
  ctx.restore();
  if (hasCompass) {
    const { x, y } = northMark(turn, sizePx / 2 - NORTH_INSET_PX);
    drawNorthLetter(ctx, x, y);
  }
  ctx.restore();
}

/**
 * Settles which way up the full-screen map is when it is first opened, and
 * returns its quarter turns. A player with a compass by then has north at
 * the top. For any other it is up to the seed, so as not to tell them where
 * north is.
 */
export function settleMapTurn(state: GameState, hasCompass: boolean): number {
  state.mapTurn ??= hasCompass
    ? 0
    : randomInt(createRng(`${state.config.seed}:map`), DIRECTIONS.length);
  return state.mapTurn;
}

/** Where each floor goes on a full-screen map of the given size. */
export function fullMapLayout(
  widthPx: number,
  heightPx: number,
  floors: number,
  columns: number,
  rows: number,
): { scale: number; origins: { x: number; y: number }[] } {
  // Side by side on a wide screen, one above the other on a tall one.
  const wide = widthPx >= heightPx;
  const across = wide ? floors : 1;
  const down = wide ? 1 : floors;
  const slotWidth = (widthPx - FULL_MARGIN * (across + 1)) / across;
  const slotHeight = (heightPx - FULL_MARGIN * (down + 1)) / down;
  const scale = Math.max(1, Math.min(slotWidth / columns, slotHeight / rows));
  const origins = [];
  for (let floor = 0; floor < floors; floor++) {
    const column = wide ? floor : 0;
    const row = wide ? 0 : floor;
    origins.push({
      x:
        FULL_MARGIN +
        column * (slotWidth + FULL_MARGIN) +
        (slotWidth - columns * scale) / 2,
      y:
        FULL_MARGIN +
        row * (slotHeight + FULL_MARGIN) +
        (slotHeight - rows * scale) / 2,
    });
  }
  return { scale, origins };
}

/**
 * Draws every floor, over the whole screen, each turned about its center by
 * the quarter turns of the run's map. Only a player with a compass is shown
 * where north is.
 */
export function drawFullMap(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  camera: CameraPose,
  widthPx: number,
  heightPx: number,
  hasCompass: boolean,
): void {
  const { maze } = currentFloor(state);
  const here = floorOf(state.pose);
  const turn = settleMapTurn(state, hasCompass) * QUARTER_TURN;
  const { scale, origins } = fullMapLayout(
    widthPx,
    heightPx,
    state.floors.length,
    maze.width,
    maze.height,
  );
  ctx.clearRect(0, 0, widthPx, heightPx);
  ctx.fillStyle = MAP_COLORS.background;
  ctx.fillRect(0, 0, widthPx, heightPx);
  origins.forEach((origin, floor) => {
    ctx.save();
    ctx.translate(origin.x, origin.y);
    if (state.floors.length > 1) {
      ctx.fillStyle = floor === here ? MAP_COLORS.player : LABEL_COLOR;
      ctx.font = `${LABEL_PX}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(
        floorName(floor),
        (maze.width * scale) / 2,
        maze.height * scale + LABEL_GAP_PX,
      );
    }
    const centerX = (maze.width * scale) / 2;
    const centerY = (maze.height * scale) / 2;
    ctx.translate(centerX, centerY);
    ctx.rotate(turn);
    ctx.translate(-centerX, -centerY);
    drawFloorMap(
      ctx,
      state,
      floor,
      scale,
      floor === here ? camera : null,
      turn,
    );
    ctx.restore();
  });
  if (hasCompass) {
    drawNorthSign(ctx, turn, widthPx);
  }
}
