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

const PADDING = 6;
/** Cells of a floor whose map was found that have not been seen. */
const FLOOR_UNSEEN = 'rgba(255, 255, 255, 0.05)';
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
 * With a camera, the player's marker as well.
 */
export function drawFloorMap(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  floor: number,
  scale: number,
  camera: CameraPose | null,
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
      drawSecretDoor(ctx, door, scale);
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

/** Draws the floor the player is on. */
export function drawMinimap(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  camera: CameraPose,
  sizePx: number,
): void {
  const { maze } = currentFloor(state);
  const scale = (sizePx - PADDING * 2) / Math.max(maze.width, maze.height);
  ctx.clearRect(0, 0, sizePx, sizePx);
  ctx.fillStyle = MAP_COLORS.background;
  ctx.fillRect(0, 0, sizePx, sizePx);
  ctx.save();
  ctx.translate(
    (sizePx - maze.width * scale) / 2,
    (sizePx - maze.height * scale) / 2,
  );
  drawFloorMap(ctx, state, floorOf(state.pose), scale, camera);
  ctx.restore();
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

/** Draws every floor, over the whole screen. */
export function drawFullMap(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  camera: CameraPose,
  widthPx: number,
  heightPx: number,
): void {
  const { maze } = currentFloor(state);
  const here = floorOf(state.pose);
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
    drawFloorMap(ctx, state, floor, scale, floor === here ? camera : null);
    ctx.restore();
  });
}
