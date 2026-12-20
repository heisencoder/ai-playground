import { cameraFocus, type CameraPose } from './camera';
import type { GameState } from './game';
import { cellIndex, DIRECTIONS, hasWall, North } from './maze';
import { isEdgeSeen } from './visibility';
import { worldToCell } from './world';

const PADDING = 6;
const BACKGROUND = 'rgba(8, 10, 18, 0.72)';
const FLOOR_SEEN = 'rgba(255, 255, 255, 0.1)';
const FLOOR_VISITED = 'rgba(255, 255, 255, 0.22)';
const WALL = '#e8e4dc';
const GEM = '#5adcff';
const EXIT = '#46ffaa';
const PLAYER = '#ffc45a';
const FULL_TURN = Math.PI * 2;

/** Corner offsets (in cells) of the wall segment on each side of a cell. */
const WALL_SEGMENTS: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 1, 0],
  [1, 0, 1, 1],
  [0, 1, 1, 1],
  [0, 0, 0, 1],
];

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  camera: CameraPose,
  scale: number,
): void {
  const size = Math.max(3, scale * 0.38);
  ctx.save();
  const focus = cameraFocus(camera);
  ctx.translate(worldToCell(focus.x) * scale, worldToCell(focus.y) * scale);
  ctx.rotate(camera.angle);
  ctx.fillStyle = PLAYER;
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.7, size * 0.7);
  ctx.lineTo(-size * 0.7, -size * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draws what the player has seen: floors of seen cells (brighter where they
 * have walked), walls whose faces have been in view, and gems in seen cells.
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
  ctx.fillStyle = BACKGROUND;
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
        const [x0, y0, x1, y1] = WALL_SEGMENTS[dir];
        ctx.strokeStyle = isExit ? EXIT : WALL;
        ctx.beginPath();
        ctx.moveTo((x + x0) * scale, (y + y0) * scale);
        ctx.lineTo((x + x1) * scale, (y + y1) * scale);
        ctx.stroke();
      }
      if (floorSeen && state.gems.has(index)) {
        ctx.fillStyle = GEM;
        ctx.beginPath();
        ctx.arc(
          (x + 0.5) * scale,
          (y + 0.5) * scale,
          scale * 0.18,
          0,
          FULL_TURN,
        );
        ctx.fill();
      }
    }
  }
  drawPlayer(ctx, camera, scale);
  ctx.restore();
}
