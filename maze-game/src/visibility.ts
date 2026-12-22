import type { Pose } from './game';
import {
  cellIndex,
  DX,
  DY,
  hasWall,
  inBounds,
  North,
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
  /**
   * 1 for every cell in which the player has seen what there is to see
   * (a gem, a wall torch, glowing moss), whether or not its floor was lit.
   */
  readonly features: Uint8Array;
}

/** What lets the player see farther than the torch lights the floor. */
export interface Sight {
  /** Which walls have barred openings: see Decor.grilles. */
  readonly grilles: Uint8Array;
  /** Cells that hold something that gives off light of its own. */
  readonly lit: ReadonlySet<number>;
}

/** Whether the wall on a side of a cell has a barred opening. */
export function isBarred(
  maze: Maze,
  grilles: Uint8Array,
  x: number,
  y: number,
  dir: Direction,
): boolean {
  return (grilles[cellIndex(maze, x, y) * 4 + dir] ?? 0) !== 0;
}

export function createKnowledge(maze: Maze): Knowledge {
  const size = maze.width * maze.height;
  return {
    cells: new Uint8Array(size),
    edges: new Uint8Array(size),
    features: new Uint8Array(size),
  };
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
 * Through a barred opening the neighboring cell's floor is in view too.
 */
function lookSideways(
  maze: Maze,
  seen: Knowledge,
  x: number,
  y: number,
  side: Direction,
  forward: Direction,
  peek: boolean,
  grilles: Uint8Array,
): void {
  markEdge(maze, seen, x, y, side);
  if (!peek) {
    return;
  }
  const sx = x + DX[side];
  const sy = y + DY[side];
  if (hasWall(maze, x, y, side)) {
    if (isBarred(maze, grilles, x, y, side)) {
      seen.cells[cellIndex(maze, sx, sy)] = 1;
      seen.features[cellIndex(maze, sx, sy)] = 1;
    }
    return;
  }
  seen.cells[cellIndex(maze, sx, sy)] = 1;
  seen.features[cellIndex(maze, sx, sy)] = 1;
  markEdge(maze, seen, sx, sy, forward);
}

/**
 * Updates what the player knows after standing at `pose`: the corridor
 * straight ahead for `range` cells (or to the first wall), the sides of each
 * corridor cell, and one cell into each visible side passage. With a range of
 * 0 only the player's own cell is seen, with its sides and the side ahead.
 *
 * With `sight`, a wall with a barred opening does not end the corridor or
 * hide the cell beside it, and whatever gives off light farther along the
 * corridor than the torch reaches is seen too, though the floor there is
 * not. Only the corridor straight ahead and the cells right beside it count:
 * nothing is seen around a corner or on a diagonal.
 */
export function reveal(
  maze: Maze,
  seen: Knowledge,
  pose: Pose,
  range: number,
  sight?: Sight,
): void {
  const forward = pose.dir;
  const left = rotate(forward, -1);
  const right = rotate(forward, 1);
  let { x, y } = pose;
  const peek = range > 0;
  const grilles = sight?.grilles ?? new Uint8Array(0);
  for (let distance = 0; ; distance++) {
    const cell = cellIndex(maze, x, y);
    const inLight = distance <= range;
    // The far end of the last lit cell is beyond the torch light.
    const endLit = inLight && !(distance === range && range > 0);
    if (inLight) {
      seen.cells[cell] = 1;
      seen.features[cell] = 1;
      lookSideways(maze, seen, x, y, left, forward, peek, grilles);
      lookSideways(maze, seen, x, y, right, forward, peek, grilles);
    } else if (sight?.lit.has(cell)) {
      seen.features[cell] = 1;
    }
    if (endLit) {
      markEdge(maze, seen, x, y, forward);
    }
    if (hasWall(maze, x, y, forward)) {
      const isExit =
        x === maze.exit.x && y === maze.exit.y && forward === North;
      if (isExit && sight) {
        // The portal glows, however far away it is.
        markEdge(maze, seen, x, y, forward);
      }
      if (!isBarred(maze, grilles, x, y, forward)) {
        break;
      }
    } else if (!sight && !endLit) {
      break;
    }
    x += DX[forward];
    y += DY[forward];
  }
}
