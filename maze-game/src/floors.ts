import { carveFrom, chooseWay } from './carve';
import {
  DIRECTIONS,
  DX,
  DY,
  NOWHERE,
  opposite,
  type Cell,
  type Direction,
  type Maze,
  ALL_WALLS,
} from './maze';
import { settleEnds } from './endview';
import { randomInt, shuffle, type Rng } from './rng';
import { hallsFit, lengthenHalls, wantedHalls } from './stairhalls';
import { COURSES } from './textures';
import { Walks } from './walks';
import { carveFitting, chooseEnds, medianWayOut, type Carved } from './wayout';
import { CELL_SIZE, cellCenter, PERIOD } from './world';

/**
 * A maze on two floors, one under the other, joined by stairways. Each
 * floor is a Maze of the same size. Together they are one perfect maze:
 * there is exactly one route between any two cells, so each floor is in
 * separate parts that only the stairways join.
 */
export const UPPER = 0;
export const LOWER = 1;
export const FLOOR_COUNT = 2;
/** Thickness of the floor between the two: one course of bricks. */
export const FLOOR_THICKNESS = 1 / COURSES;
/** How far the lower floor is below the upper, in world units. */
export const FLOOR_DROP = 1 + FLOOR_THICKNESS;
/** Cells a stairway takes up between its two landings. */
export const STAIR_CELLS = 2;
/** Stairways per cell of board width, on average. */
const CELLS_PER_STAIRWAY = 4;
export const STAIRS_PER_SIZE = 1 / CELLS_PER_STAIRWAY;
/** Smallest board a stairway and its landings fit on. */
export const MIN_STAIR_SIZE = STAIR_CELLS + 2;

/**
 * A stairway. It leaves the upper floor from the landing cell (x, y) and
 * goes down in direction `dir` through the next two cells, which it takes
 * up on both floors, to the landing on the lower floor: the cell after
 * those.
 */
export interface Stairway {
  readonly x: number;
  readonly y: number;
  readonly dir: Direction;
}

/** A cell on one of the floors. */
export interface Place extends Cell {
  readonly floor: number;
}

export interface Building {
  readonly width: number;
  readonly height: number;
  readonly floors: readonly Maze[];
  readonly stairs: readonly Stairway[];
}

/** The cell `steps` cells down a stairway from its upper landing. */
export function stairCell(stair: Stairway, steps: number): Cell {
  return {
    x: stair.x + DX[stair.dir] * steps,
    y: stair.y + DY[stair.dir] * steps,
  };
}

/** The landing of a stairway on the lower floor. */
export function lowerLanding(stair: Stairway): Cell {
  return stairCell(stair, STAIR_CELLS + 1);
}

/** The landings of all stairways on both floors, as places. */
export function landingsOf(
  stairs: readonly Stairway[],
  walks: Walks,
): number[] {
  return stairs.flatMap((stair) => {
    const low = lowerLanding(stair);
    return [
      walks.place(UPPER, stair.x, stair.y),
      walks.place(LOWER, low.x, low.y),
    ];
  });
}

/**
 * The stairway a cell is part of, and which of its cells it is, counted
 * down from 1; null for a cell that is not on a stairway.
 */
export function stairAt(
  stairs: readonly Stairway[],
  x: number,
  y: number,
): { stair: Stairway; step: number } | null {
  for (const stair of stairs) {
    for (let step = 1; step <= STAIR_CELLS; step++) {
      const cell = stairCell(stair, step);
      if (cell.x === x && cell.y === y) {
        return { stair, step };
      }
    }
  }
  return null;
}

/**
 * The floor a player standing in a cell is on: someone on the upper cell
 * of a stairway counts as upstairs, on the lower cell as downstairs.
 * Anywhere else it is the floor they were on already.
 */
export function floorAfterMove(
  stairs: readonly Stairway[],
  x: number,
  y: number,
  floor: number,
): number {
  const on = stairAt(stairs, x, y);
  if (on === null) {
    return floor;
  }
  return on.step === 1 ? UPPER : LOWER;
}

/** How many stairways a board gets: its width over four, on average. */
export function stairCountFor(width: number, height: number, rng: Rng): number {
  const size = Math.min(width, height);
  return Math.max(1, Math.floor(size * STAIRS_PER_SIZE + rng()));
}

/** Working state while a building is generated. */
interface Plan {
  readonly width: number;
  readonly height: number;
  /** 1 for every cell a stairway takes up, the same on both floors. */
  readonly shaft: Uint8Array;
  /** 1 for every cell that is a landing or part of a stairway. */
  readonly claimed: Uint8Array;
  readonly stairs: Stairway[];
}

function inside(plan: Plan, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < plan.width && y < plan.height;
}

/** The node number of a cell of a floor. */
function node(plan: Plan, floor: number, x: number, y: number): number {
  return floor * plan.width * plan.height + y * plan.width + x;
}

/** A node that can be reached from another, and the direction to it. */
interface Way {
  readonly next: number;
  readonly dir: Direction;
}

/** For each landing node, the way to the other end of its stairway. */
function landingLinks(plan: Plan): Map<number, Way> {
  const links = new Map<number, Way>();
  for (const stair of plan.stairs) {
    const low = lowerLanding(stair);
    const top = node(plan, UPPER, stair.x, stair.y);
    const bottom = node(plan, LOWER, low.x, low.y);
    links.set(top, { next: bottom, dir: stair.dir });
    links.set(bottom, { next: top, dir: opposite(stair.dir) });
  }
  return links;
}

/** The nodes one step from a node on its own floor. */
function flatNeighbors(plan: Plan, current: number): Way[] {
  const cells = plan.width * plan.height;
  const floor = Math.floor(current / cells);
  const cell = current % cells;
  const x = cell % plan.width;
  const y = Math.floor(cell / plan.width);
  const result: Way[] = [];
  for (const dir of DIRECTIONS) {
    const nx = x + DX[dir];
    const ny = y + DY[dir];
    if (inside(plan, nx, ny) && plan.shaft[ny * plan.width + nx] === 0) {
      result.push({ next: node(plan, floor, nx, ny), dir });
    }
  }
  return result;
}

/** Whether every cell that is not part of a stairway can be reached. */
function connected(plan: Plan): boolean {
  const cells = plan.width * plan.height;
  const links = landingLinks(plan);
  const seen = new Uint8Array(cells * FLOOR_COUNT);
  const first = plan.shaft.indexOf(0);
  if (first < 0) {
    return false;
  }
  const queue = [first];
  seen[first] = 1;
  let reached = 0;
  for (const current of queue) {
    reached++;
    const nexts = flatNeighbors(plan, current).map(({ next }) => next);
    const link = links.get(current);
    if (link !== undefined) {
      nexts.push(link.next);
    }
    for (const next of nexts) {
      if (seen[next] === 0) {
        seen[next] = 1;
        queue.push(next);
      }
    }
  }
  let open = 0;
  for (const taken of plan.shaft) {
    open += taken === 0 ? 1 : 0;
  }
  return reached === open * FLOOR_COUNT;
}

/** The four cells in a row that a stairway and its landings stand on. */
function footprint(plan: Plan, stair: Stairway): number[] | null {
  const cells: number[] = [];
  for (let step = 0; step <= STAIR_CELLS + 1; step++) {
    const { x, y } = stairCell(stair, step);
    if (!inside(plan, x, y)) {
      return null;
    }
    cells.push(y * plan.width + x);
  }
  return cells;
}

/**
 * Puts up to `count` stairways where they fit: on cells no other stairway
 * or landing uses, and without cutting any part of a floor off.
 */
function placeStairs(plan: Plan, count: number, rng: Rng): void {
  const candidates: Stairway[] = [];
  for (let y = 0; y < plan.height; y++) {
    for (let x = 0; x < plan.width; x++) {
      for (const dir of DIRECTIONS) {
        candidates.push({ x, y, dir });
      }
    }
  }
  for (const stair of shuffle(rng, candidates)) {
    if (plan.stairs.length >= count) {
      break;
    }
    const cells = footprint(plan, stair);
    if (cells === null || cells.some((cell) => plan.claimed[cell] !== 0)) {
      continue;
    }
    const middle = cells.slice(1, STAIR_CELLS + 1);
    for (const cell of middle) {
      plan.shaft[cell] = 1;
    }
    plan.stairs.push(stair);
    if (connected(plan)) {
      for (const cell of cells) {
        plan.claimed[cell] = 1;
      }
    } else {
      plan.stairs.pop();
      for (const cell of middle) {
        plan.shaft[cell] = 0;
      }
    }
  }
}

/**
 * Carves the passages with a depth-first backtracker over both floors,
 * branching off wherever a passage reaches `maxPath` (see generateMaze).
 * A landing and the landing at the other end of its stairway are always
 * reached one right after the other, so every stairway is on the one
 * route to some part of the maze. Off a stairway, straight on is the
 * direction in which it was walked: see chooseWay.
 */
function carve(
  plan: Plan,
  walls: readonly Uint8Array[],
  rng: Rng,
  maxPath: number,
): void {
  const cells = plan.width * plan.height;
  const links = landingLinks(plan);
  const visited = new Uint8Array(cells * FLOOR_COUNT);
  const open: number[] = [];
  for (let i = 0; i < cells * FLOOR_COUNT; i++) {
    if (plan.shaft[i % cells] === 0) {
      open.push(i);
    }
  }
  const active: number[] = [];
  /** The direction in which each cell was entered. */
  const headings = new Map<number, Direction>();
  /** Reaches a cell, and with a landing the one at the stairway's other end. */
  const reach = (cell: number, heading?: Direction): void => {
    visited[cell] = 1;
    if (heading !== undefined) {
      headings.set(cell, heading);
    }
    active.push(cell);
    const link = links.get(cell);
    if (link !== undefined && visited[link.next] === 0) {
      reach(link.next, link.dir);
    }
  };
  reach(open[randomInt(rng, open.length)]);
  let run = 0;
  while (active.length > 0) {
    const at = carveFrom(active.length, run, maxPath, rng);
    if (at !== active.length - 1) {
      run = 0;
    }
    const current = active[at];
    const ways = flatNeighbors(plan, current).filter(
      ({ next }) => visited[next] === 0,
    );
    const way = chooseWay(ways, headings.get(current), rng);
    if (way === undefined) {
      active.splice(at, 1);
      run = 0;
      continue;
    }
    const { next, dir } = way;
    const floor = Math.floor(current / cells);
    walls[floor][current % cells] &= ~(1 << dir);
    walls[floor][next % cells] &= ~(1 << opposite(dir));
    reach(next, dir);
    run++;
  }
}

/** Opens the way through each stairway, and from it to its landings. */
function openStairs(plan: Plan, walls: readonly Uint8Array[]): void {
  const join = (floor: number, from: Cell, dir: Direction): void => {
    const to = { x: from.x + DX[dir], y: from.y + DY[dir] };
    walls[floor][from.y * plan.width + from.x] &= ~(1 << dir);
    walls[floor][to.y * plan.width + to.x] &= ~(1 << opposite(dir));
  };
  for (const stair of plan.stairs) {
    join(UPPER, stairCell(stair, 0), stair.dir);
    for (let step = 1; step < STAIR_CELLS; step++) {
      join(UPPER, stairCell(stair, step), stair.dir);
      join(LOWER, stairCell(stair, step), stair.dir);
    }
    join(LOWER, stairCell(stair, STAIR_CELLS), stair.dir);
  }
}

/**
 * Numbers the parts of the maze that can be walked without a stairway:
 * the part each cell of each floor is in, -1 for the cells of stairways.
 */
export function regionsOf(building: Building): Int32Array {
  const { width, height } = building;
  const cells = width * height;
  const regions = new Int32Array(cells * building.floors.length).fill(-1);
  let count = 0;
  building.floors.forEach((maze, floor) => {
    for (let start = 0; start < cells; start++) {
      const at = floor * cells + start;
      if (regions[at] !== -1 || maze.shaft?.[start] === 1) {
        continue;
      }
      const queue = [start];
      regions[at] = count;
      for (const cell of queue) {
        for (const dir of DIRECTIONS) {
          const next = cell + DX[dir] + DY[dir] * width;
          if (
            (maze.walls[cell] & (1 << dir)) === 0 &&
            maze.shaft?.[next] !== 1 &&
            regions[floor * cells + next] === -1
          ) {
            regions[floor * cells + next] = count;
            queue.push(next);
          }
        }
      }
      count++;
    }
  });
  return regions;
}

/** The places in the given row of both floors that are not on a stairway. */
function placesInRow(plan: Plan, y: number): number[] {
  const places: number[] = [];
  for (const floor of [UPPER, LOWER]) {
    for (let x = 0; x < plan.width; x++) {
      if (plan.shaft[y * plan.width + x] === 0) {
        places.push(node(plan, floor, x, y));
      }
    }
  }
  return places;
}

/** A building that has been carved, with its start and exit in place. */
interface CarvedBuilding extends Carved {
  readonly building: Building;
}

/**
 * Places the stairways, carves both floors, lengthens the hallways at the
 * stairways and chooses the start and the exit, always so that the way out
 * uses at least one stairway.
 */
function carveBuilding(
  width: number,
  height: number,
  rng: Rng,
  maxPath: number,
): CarvedBuilding {
  const cells = width * height;
  const plan: Plan = {
    width,
    height,
    shaft: new Uint8Array(cells),
    claimed: new Uint8Array(cells),
    stairs: [],
  };
  placeStairs(plan, stairCountFor(width, height, rng), rng);
  const walls = [UPPER, LOWER].map(() => new Uint8Array(cells).fill(ALL_WALLS));
  carve(plan, walls, rng, maxPath);
  openStairs(plan, walls);

  const floors = [UPPER, LOWER].map((floor) => ({
    width,
    height,
    walls: walls[floor],
    start: NOWHERE,
    exit: NOWHERE,
    shaft: plan.shaft,
  }));
  const building = { width, height, floors, stairs: plan.stairs };
  const walksOf = (mazes: readonly Maze[]): Walks =>
    new Walks(mazes, (x, y, floor) => floorAfterMove(plan.stairs, x, y, floor));
  const walks = walksOf(floors);
  const landings = landingsOf(plan.stairs, walks);
  const halls = wantedHalls(landings, Math.min(width, height), rng);
  lengthenHalls(floors, walks, halls, rng);
  const regions = regionsOf(building);
  // The other floor is never part of the start's region, so there is
  // always a place for the exit.
  const ends = chooseEnds(
    walks,
    placesInRow(plan, height - 1),
    placesInRow(plan, 0),
    medianWayOut(width, height, FLOOR_COUNT, maxPath),
    rng,
    (from, to) => regions[from] !== regions[to],
  );
  const { mazes, settled } = settleEnds(floors, walksOf, ends, rng, halls);
  // Now and then a landing is boxed in by others, and no move helps.
  return {
    building: { ...building, floors: mazes },
    ends,
    settled: settled && hallsFit(mazes, walksOf(mazes), landings),
  };
}

/**
 * Generates a maze on two floors. The start is on the bottom row of one
 * floor and the exit on the top row of one. The way out uses at least one
 * stairway, and is about as long as the median for the size and `maxPath`:
 * see chooseEnds and carveFitting. It has no dead areas (see settleEnds) and
 * a hallway at both ends of every stairway (see lengthenHalls).
 */
export function generateBuilding(
  width: number,
  height: number,
  rng: Rng,
  maxPath = Infinity,
): Building {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    Math.min(width, height) < MIN_STAIR_SIZE
  ) {
    throw new RangeError(`Invalid size for two floors: ${width}x${height}`);
  }
  return carveFitting(() => carveBuilding(width, height, rng, maxPath))
    .building;
}

/** Where a stairway runs in the world: see stairProfile. */
export interface StairRun {
  /** World position of the middle of its top edge. */
  readonly x: number;
  readonly y: number;
  /** Unit vector along the way down. */
  readonly dx: number;
  readonly dy: number;
  /** Length of the run, from the top edge to the bottom edge. */
  readonly length: number;
}

/** The sloping part of a stairway: both its cells and the wall between. */
export function stairRun(stair: Stairway): StairRun {
  const first = stairCell(stair, 1);
  const dx = DX[stair.dir];
  const dy = DY[stair.dir];
  return {
    x: cellCenter(first.x) - (dx * CELL_SIZE) / 2,
    y: cellCenter(first.y) - (dy * CELL_SIZE) / 2,
    dx,
    dy,
    length: (STAIR_CELLS - 1) * PERIOD + CELL_SIZE,
  };
}

/** Slope of the stairs, as an angle below level. */
export const STAIR_SLOPE = Math.atan(
  FLOOR_DROP / ((STAIR_CELLS - 1) * PERIOD + CELL_SIZE),
);
/** Share of the slope the view tilts by on a landing, facing the stairs. */
const LANDING_TILT = 0.4;
/** How far from a stairway, in runs, the view on its landing levels out. */
const TILT_REACH = 0.6;

export interface Footing {
  /** Height of the ground under a point, with the upper floor at 0. */
  readonly height: number;
  /** How far the view tilts there, in radians; negative looks down. */
  readonly pitch: number;
}

/** A value that changes evenly between the given points. */
function along(
  points: readonly (readonly [number, number])[],
  at: number,
): number {
  if (at <= points[0][0]) {
    return points[0][1];
  }
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (at <= x1) {
      const [x0, y0] = points[i - 1];
      return y0 + ((y1 - y0) * (at - x0)) / (x1 - x0);
    }
  }
  return points[points.length - 1][1];
}

/**
 * The ground under a player standing at a world position on (or between)
 * the given floor, facing `angle`: on a stairway its height follows the
 * slope and the view tilts along it; on a landing the view tilts a little
 * when facing the stairs.
 */
export function footingAt(
  stairs: readonly Stairway[],
  floor: number,
  x: number,
  y: number,
  angle: number,
): Footing {
  const flat = 0 - floor * FLOOR_DROP;
  for (const stair of stairs) {
    const run = stairRun(stair);
    const offsetX = x - run.x;
    const offsetY = y - run.y;
    const across = Math.abs(offsetX * run.dy - offsetY * run.dx);
    const t = (offsetX * run.dx + offsetY * run.dy) / run.length;
    if (across > CELL_SIZE / 2 || t < -TILT_REACH || t > 1 + TILT_REACH) {
      continue;
    }
    // Off the ends of the stairs are the landings: each on its own floor.
    if ((t < 0 && floor !== UPPER) || (t > 1 && floor !== LOWER)) {
      continue;
    }
    const height = 0 - FLOOR_DROP * Math.min(1, Math.max(0, t));
    const middle = CELL_SIZE / 2 / run.length;
    const landing = (CELL_SIZE / 2 + PERIOD - CELL_SIZE) / run.length;
    // Facing down the stairs, and facing up them.
    const down = along(
      [
        [-TILT_REACH, 0],
        [-landing, LANDING_TILT],
        [middle, 1],
        [1 - middle, 1],
        [1, 0],
      ],
      t,
    );
    const up = along(
      [
        [0, 0],
        [middle, 1],
        [1 - middle, 1],
        [1 + landing, LANDING_TILT],
        [1 + TILT_REACH, 0],
      ],
      t,
    );
    const facing = Math.cos(angle) * run.dx + Math.sin(angle) * run.dy;
    return {
      height,
      pitch: -STAIR_SLOPE * facing * (facing > 0 ? down : up),
    };
  }
  return { height: flat, pitch: 0 };
}

/** How far from a stairway its other floor may still be in view. */
const STAIR_VIEW_NEAR_CELLS = 2.5;
const STAIR_VIEW_NEAR = STAIR_VIEW_NEAR_CELLS * PERIOD;
/** The same, looking straight along the stairway. */
const STAIR_VIEW_ALONG_CELLS = 12;
const STAIR_VIEW_ALONG = STAIR_VIEW_ALONG_CELLS * PERIOD;

/**
 * The stairways through which the other floor may be in view from a world
 * position: those close by, and those it is in line with. Everywhere else
 * the floors and walls hide the other floor.
 */
export function stairsInView(
  stairs: readonly Stairway[],
  x: number,
  y: number,
): Stairway[] {
  return stairs.filter((stair) => {
    const run = stairRun(stair);
    const offsetX = x - run.x;
    const offsetY = y - run.y;
    const across = Math.abs(offsetX * run.dy - offsetY * run.dx);
    const along = offsetX * run.dx + offsetY * run.dy;
    const past = Math.max(0, -along, along - run.length);
    return (
      Math.hypot(across, past) < STAIR_VIEW_NEAR ||
      (across < CELL_SIZE && past < STAIR_VIEW_ALONG)
    );
  });
}
