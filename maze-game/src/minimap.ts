import { cameraFocus, type CameraPose } from './camera';
import type { GameState } from './game';
import { cellIndex, DIRECTIONS, DX, DY, hasWall, North } from './maze';
import {
  drawArrow,
  drawDot,
  MAP_COLORS,
  strokeBarredWall,
  strokeWall,
} from './mapdraw';
import { isBarred, isEdgeSeen } from './visibility';
import { worldToCell } from './world';

const PADDING = 6;
const FLOOR_SEEN = 'rgba(255, 255, 255, 0.1)';
const FLOOR_VISITED = 'rgba(255, 255, 255, 0.22)';
const GEM_RADIUS = 0.18;
const TORCH_RADIUS = 0.14;
const MOSS_RADIUS = 0.1;
/** How far from the cell center a wall torch is drawn, in cells. */
const TORCH_OFFSET = 0.32;
const MOSS_OFFSET = 0.38;

/**
 * Draws what the player has seen: floors of seen cells (brighter where they
 * have walked), walls whose faces have been in view (those with barred
 * openings as a gap with dots across it), and the gems, wall torches and
 * glowing moss that have been in view, whether or not the floor of their
 * cell has.
 */
export function drawMinimap(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  camera: CameraPose,
  sizePx: number,
): void {
  const { maze } = state;
  const scale = (sizePx - PADDING * 2) / Math.max(maze.width, maze.height);
  ctx.clearRect(0, 0, sizePx, sizePx);
  ctx.fillStyle = MAP_COLORS.background;
  ctx.fillRect(0, 0, sizePx, sizePx);
  ctx.save();
  ctx.translate(
    (sizePx - maze.width * scale) / 2,
    (sizePx - maze.height * scale) / 2,
  );
  ctx.lineWidth = Math.max(1, scale * 0.12);
  ctx.lineCap = 'round';

  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      const index = cellIndex(maze, x, y);
      const floorSeen = state.seen.cells[index] !== 0;
      if (floorSeen) {
        ctx.fillStyle = state.visited[index] !== 0 ? FLOOR_VISITED : FLOOR_SEEN;
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
      for (const dir of DIRECTIONS) {
        if (
          !hasWall(maze, x, y, dir) ||
          !isEdgeSeen(maze, state.seen, x, y, dir)
        ) {
          continue;
        }
        const isExit = x === maze.exit.x && y === maze.exit.y && dir === North;
        ctx.strokeStyle = isExit ? MAP_COLORS.exit : MAP_COLORS.wall;
        if (isBarred(maze, state.decor.grilles, x, y, dir)) {
          strokeBarredWall(ctx, x, y, dir, scale);
        } else {
          strokeWall(ctx, x, y, dir, scale);
        }
      }
      if (state.seen.features[index] !== 0 && state.gems.has(index)) {
        ctx.fillStyle = MAP_COLORS.gem;
        drawDot(ctx, x + 0.5, y + 0.5, GEM_RADIUS, scale);
      }
    }
  }
  ctx.fillStyle = MAP_COLORS.glowMoss;
  for (const moss of state.decor.glowMoss) {
    if (state.seen.features[cellIndex(maze, moss.x, moss.y)] !== 0) {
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
  for (const torch of state.wallTorches) {
    if (state.seen.features[cellIndex(maze, torch.x, torch.y)] !== 0) {
      drawDot(
        ctx,
        torch.x + 0.5 + DX[torch.dir] * TORCH_OFFSET,
        torch.y + 0.5 + DY[torch.dir] * TORCH_OFFSET,
        TORCH_RADIUS,
        scale,
      );
    }
  }
  const focus = cameraFocus(camera);
  drawArrow(
    ctx,
    worldToCell(focus.x),
    worldToCell(focus.y),
    camera.angle,
    scale,
  );
  ctx.restore();
}
