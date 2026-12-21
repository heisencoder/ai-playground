import type { Pose } from './game';
import {
  cellIndex,
  DX,
  DY,
  hasWall,
  inBounds,
  opposite,
  rotate,
  type Direction,
  type Maze,
} from './maze';

/** What the player has seen so far; this is what the map draws. */
export interface Knowledge {
  /** 1 for every cell whose floor has been seen. */
  readonly cells: Uint8Array;
  /**
   * Per-cell bitmask; bit `1 << direction` is set once the player has seen
   * whether that side of the cell is a wall or an opening.
   */
  readonly edges: Uint8Array;
}

export function createKnowledge(maze: Maze): Knowledge {
  const size = maze.width * maze.height;
  return { cells: new Uint8Array(size), edges: new Uint8Array(size) };
}

export function isEdgeSeen(
  maze: Maze,
  seen: Knowledge,
  x: number,
  y: number,
  dir: Direction,
): boolean {
  return (seen.edges[cellIndex(maze, x, y)] & (1 << dir)) !== 0;
}

/** Records one side of a cell as seen, from both cells that share it. */
function markEdge(
  maze: Maze,
  seen: Knowledge,
  x: number,
  y: number,
  dir: Direction,
): void {
  seen.edges[cellIndex(maze, x, y)] |= 1 << dir;
  const nx = x + DX[dir];
  const ny = y + DY[dir];
  if (inBounds(maze, nx, ny)) {
    seen.edges[cellIndex(maze, nx, ny)] |= 1 << opposite(dir);
  }
}

/**
 * Looks sideways out of a corridor cell. The side of the cell is always in
 * view. Through an opening, the neighboring cell's floor and the face of
 * its wall that points back at the player are in view; its far wall and its
 * near wall are hidden by the corridor's own walls, so they are not recorded.
 */
function lookSideways(
  maze: Maze,
  seen: Knowledge,
  x: number,
  y: number,
  side: Direction,
  forward: Direction,
  peek: boolean,
): void {
  markEdge(maze, seen, x, y, side);
  if (!peek || hasWall(maze, x, y, side)) {
    return;
  }
  const sx = x + DX[side];
  const sy = y + DY[side];
  seen.cells[cellIndex(maze, sx, sy)] = 1;
  markEdge(maze, seen, sx, sy, forward);
}

/**
 * Updates what the player knows after standing at `pose`: the corridor
 * straight ahead for `range` cells (or to the first wall), the sides of each
 * corridor cell, and one cell into each visible side passage. With a range of
 * 0 only the player's own cell is seen, with its sides and the side ahead.
 */
export function reveal(
  maze: Maze,
  seen: Knowledge,
  pose: Pose,
  range: number,
): void {
  const forward = pose.dir;
  const left = rotate(forward, -1);
  const right = rotate(forward, 1);
  let { x, y } = pose;
  const peek = range > 0;
  for (let distance = 0; distance <= range; distance++) {
    seen.cells[cellIndex(maze, x, y)] = 1;
    lookSideways(maze, seen, x, y, left, forward, peek);
    lookSideways(maze, seen, x, y, right, forward, peek);
    if (distance === range && range > 0) {
      // The far end of this cell is beyond the torch light.
      break;
    }
    markEdge(maze, seen, x, y, forward);
    if (hasWall(maze, x, y, forward)) {
      break;
    }
    x += DX[forward];
    y += DY[forward];
  }
}
