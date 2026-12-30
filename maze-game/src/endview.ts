import type { WallSpot } from './decor';
import { EXIT_DOOR_STYLE, openingShape, PORTAL_RECESS } from './doorframe';
import {
  cellIndex,
  DIRECTIONS,
  DX,
  DY,
  East,
  hasWall,
  inBounds,
  isPlaced,
  isShaft,
  NOWHERE,
  opposite,
  sideIndex,
  SIDES,
  South,
  West,
  type Maze,
} from './maze';
import { walkRay } from './raycaster';
import { shuffle, type Rng } from './rng';
import { openRooms, type Room } from './rooms';
import { missingSteps, type StairHall } from './stairhalls';
import { WallMover, type Side } from './wallmoves';
import type { Distances, Walks } from './walks';
import type { WallTorch } from './walltorch';
import type { Ends } from './wayout';
import {
  buildTileMap,
  CELL_SIZE,
  cellCenter,
  TILE_EXIT,
  WALL_THICKNESS,
} from './world';

/**
 * Where the exit portal can be seen from, and the dead areas that follow
 * from it. Once players see the way out they have no reason to explore, so
 * whatever they can only reach from there is wasted: a dead area.
 */

/** How many lines of sight are tried from a cell, across the portal. */
const SIGHT_LINES = 9;

const PORTAL_SHAPE = openingShape(EXIT_DOOR_STYLE);
const PORTAL_LEFT = PORTAL_SHAPE.left * CELL_SIZE;
const PORTAL_RIGHT = PORTAL_SHAPE.right * CELL_SIZE;

/**
 * The cells that a line of sight to the exit cell could start in: those
 * from which it can be reached without ever turning back, by going north
 * and only east or only west, through openings and past bars.
 */
function cellsTowardExit(maze: Maze, grilles?: Uint8Array): Set<number> {
  const found = new Set<number>();
  const exit = cellIndex(maze, maze.exit.x, maze.exit.y);
  for (const side of [East, West] as const) {
    const branch = new Set([exit]);
    for (const cell of branch) {
      const x = cell % maze.width;
      const y = Math.floor(cell / maze.width);
      for (const dir of [South, side] as const) {
        const isOpen =
          !hasWall(maze, x, y, dir) ||
          (grilles !== undefined && grilles[sideIndex(maze, x, y, dir)] !== 0);
        if (isOpen) {
          branch.add(cellIndex(maze, x + DX[dir], y + DY[dir]));
        }
      }
    }
    branch.forEach((cell) => found.add(cell));
  }
  return found;
}

/**
 * The cells of a floor from the middle of which any of the exit portal is in
 * view: 1 for each. With `grilles` (see Decor.grilles), also those that see
 * it through barred openings. Doorways are taken to hide nothing.
 */
export function cellsSeeingPortal(
  maze: Maze,
  grilles?: Uint8Array,
): Uint8Array {
  const seeing = new Uint8Array(maze.width * maze.height);
  if (!isPlaced(maze.exit)) {
    return seeing;
  }
  const map = buildTileMap(maze, grilles);
  const cellLeft = cellCenter(maze.exit.x) - CELL_SIZE / 2;
  const left = cellLeft + PORTAL_LEFT;
  const right = cellLeft + PORTAL_RIGHT;
  const seesFrom = (eyeX: number, eyeY: number): boolean => {
    for (let line = 0; line < SIGHT_LINES; line++) {
      // Through a point of the opening of the arch, to the portal behind it.
      const atArch = left + ((line + 1 / 2) / SIGHT_LINES) * (right - left);
      const dirX = atArch - eyeX;
      const dirY = WALL_THICKNESS - eyeY;
      const atPortal = atArch - (dirX / dirY) * PORTAL_RECESS;
      if (atPortal < left || atPortal > right) {
        continue;
      }
      let last = -1;
      walkRay(map, eyeX, eyeY, dirX, dirY, (tile) => {
        last = tile;
      });
      if (last >= 0 && map.tiles[last] === TILE_EXIT) {
        return true;
      }
    }
    return false;
  };
  for (const cell of cellsTowardExit(maze, grilles)) {
    const x = cell % maze.width;
    const y = Math.floor(cell / maze.width);
    if (seesFrom(cellCenter(x), cellCenter(y))) {
      seeing[cell] = 1;
    }
  }
  return seeing;
}

/** What there is to see of the exit from all over a maze. */
export class EndView {
  /** The way out, from the start to the exit, as places. */
  readonly route: readonly number[];
  /**
   * 1 for each place in the hallway of the portal: all that see it with no
   * bars between, and the way out from the first of those on.
   */
  readonly hallway: Uint8Array;
  /** 1 for each place in a dead area. */
  readonly dead: Uint8Array;
  readonly deadCount: number;
  /** Steps from the start to each place: -1 where there is none. */
  private readonly steps: Distances;
  private readonly exitFloor: number;

  constructor(
    private readonly mazes: readonly Maze[],
    private readonly walks: Walks,
  ) {
    const placeOf = (end: 'start' | 'exit'): number => {
      const floor = mazes.findIndex((maze) => isPlaced(maze[end]));
      return walks.place(floor, mazes[floor][end].x, mazes[floor][end].y);
    };
    const start = placeOf('start');
    const exit = placeOf('exit');
    this.exitFloor = walks.floorAt(exit);
    const parents = new Int32Array(walks.count).fill(-1);
    this.steps = walks.from(start, parents);
    const route = [exit];
    while (route[route.length - 1] !== start) {
      route.push(parents[route[route.length - 1]]);
    }
    this.route = route.reverse();
    this.hallway = this.seeing();
    const first = this.route.findIndex((place) => this.hallway[place] !== 0);
    for (const place of this.route.slice(first)) {
      this.hallway[place] = 1;
    }
    this.dead = this.deadBehind(this.hallway);
    this.deadCount = this.dead.reduce((sum, dead) => sum + dead, 0);
  }

  /**
   * Whether the exit's floor can have these barred openings with no more
   * dead areas than without: an area counts if it is only reached by way of
   * places that see the portal, through bars or not, unless the way out
   * goes through it.
   */
  allowsGrilles(grilles: Uint8Array): boolean {
    const inView = this.seeing(grilles);
    if (inView.every((seen, place) => seen <= this.hallway[place])) {
      return true;
    }
    this.hallway.forEach((hallway, place) => {
      inView[place] |= hallway;
    });
    return this.deadBehind(inView).every(
      (dead, place) => dead <= this.dead[place],
    );
  }

  /** The places that see the portal. */
  private seeing(grilles?: Uint8Array): Uint8Array {
    const places = new Uint8Array(this.walks.count);
    places.set(
      cellsSeeingPortal(this.mazes[this.exitFloor], grilles),
      this.exitFloor * this.walks.cells,
    );
    return places;
  }

  /**
   * The places that can only be reached through those `inView`: not from the
   * start, nor from any part of the way out that is not in view itself.
   */
  private deadBehind(inView: Uint8Array): Uint8Array {
    const { walks } = this;
    const reached = new Uint8Array(walks.count);
    const queue = this.route.filter((place) => inView[place] === 0);
    for (const place of queue) {
      reached[place] = 1;
    }
    for (const place of queue) {
      for (const next of walks.nextTo(place)) {
        if (reached[next] === 0 && inView[next] === 0) {
          reached[next] = 1;
          queue.push(next);
        }
      }
    }
    // Not every number is a place: each cell of a stairway is on one floor.
    return reached.map((seen, place) =>
      seen === 0 && inView[place] === 0 && this.steps[place] >= 0 ? 1 : 0,
    );
  }
}

/** A maze whose walls are moved to get rid of its dead areas. */
class Rebuild extends WallMover {
  view: EndView;
  /** Steps that the hallways from stairways were short of at first. */
  private readonly missing: number;

  constructor(
    mazes: readonly Maze[],
    walks: Walks,
    private readonly halls: readonly StairHall[],
  ) {
    super(mazes, walks);
    this.view = new EndView(mazes, walks);
    this.missing = missingSteps(mazes, walks, halls);
  }

  /** Moves walls until there is no dead area; false if some are left. */
  run(rng: Rng): boolean {
    while (this.view.deadCount > 0) {
      if (!this.moveOne(rng)) {
        return false;
      }
    }
    return true;
  }

  /** Closes one dead area off from the hallway, and opens it elsewhere. */
  private moveOne(rng: Rng): boolean {
    const { hallway, dead, route } = this.view;
    const onRoute = new Set(route);
    const parents = this.walks.parentsFrom(route[0]);
    const roots: number[] = [];
    dead.forEach((isDead, place) => {
      if (isDead !== 0 && hallway[parents[place]] !== 0) {
        roots.push(place);
      }
    });
    for (const root of shuffle(rng, roots)) {
      // Where the area itself cannot be moved, as when it begins with a
      // stairway or only the hallway is next to it, the branch of the
      // hallway that it is on may be.
      for (let at = root; !onRoute.has(at); at = parents[at]) {
        if (this.moveBranch(at, parents[at], rng)) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Closes the way from `parent` to `root`, and opens a wall between what is
   * behind it and a part of the maze that is neither dead nor in the
   * hallway. Only done if it leaves less in dead areas, lets the portal be
   * seen from nowhere new and takes nothing from the hallways of stairways
   * that they need.
   */
  private moveBranch(root: number, parent: number, rng: Rng): boolean {
    const { walks, view: before } = this;
    if (this.isStairs(root) || this.isStairs(parent)) {
      return false;
    }
    const branch = new Set([root]);
    for (const place of branch) {
      for (const next of walks.nextTo(place)) {
        if (place !== root || next !== parent) {
          branch.add(next);
        }
      }
    }
    const entrances: Side[] = [];
    for (const place of branch) {
      if (this.isStairs(place)) {
        continue;
      }
      for (const dir of DIRECTIONS) {
        const next = this.beside(place, dir);
        if (
          next >= 0 &&
          !this.isStairs(next) &&
          !branch.has(next) &&
          before.hallway[next] === 0 &&
          before.dead[next] === 0
        ) {
          entrances.push({ place, dir });
        }
      }
    }
    const closed = DIRECTIONS.find((dir) => this.beside(root, dir) === parent);
    if (closed === undefined) {
      return false;
    }
    this.setWall({ place: root, dir: closed }, true);
    // Taking out a wall makes no hallway shorter, so those outside the
    // branch must be long enough without it. Those inside may gain by it.
    const isShort = (halls: readonly StairHall[]): boolean =>
      missingSteps(this.mazes, walks, halls) > this.missing;
    if (isShort(this.halls.filter(({ landing }) => !branch.has(landing)))) {
      this.setWall({ place: root, dir: closed }, false);
      return false;
    }
    const mayBeShort = isShort(this.halls);
    for (const entrance of shuffle(rng, entrances)) {
      this.setWall(entrance, false);
      const after = new EndView(this.mazes, walks);
      if (
        after.deadCount < before.deadCount &&
        after.hallway.every(
          (inView, place) => inView <= before.hallway[place],
        ) &&
        !(mayBeShort && isShort(this.halls))
      ) {
        this.view = after;
        return true;
      }
      this.setWall(entrance, true);
    }
    this.setWall({ place: root, dir: closed }, false);
    return false;
  }
}

/** Mazes with their start and exit in place, and whether none is wasted. */
export interface Settled {
  readonly mazes: readonly Maze[];
  /** Whether they are free of dead areas. */
  readonly settled: boolean;
}

/**
 * Puts the start and the exit into a maze that has been carved, on all its
 * floors, and rids it of dead areas: each is closed off from the hallway of
 * the portal and opened to a part of the maze that does not see the portal.
 * The way out stays as it is, and there is still one route between any two
 * places. Where that cannot be done, the next best start and exit are used;
 * if it can be for none of them, the first are, with the maze as it was.
 * The hallways in `halls` are kept as long as they are wanted.
 */
export function settleEnds(
  carved: readonly Maze[],
  walksOf: (mazes: readonly Maze[]) => Walks,
  ends: Ends,
  rng: Rng,
  halls: readonly StairHall[] = [],
): Settled {
  const walks = walksOf(carved);
  const place = ({ start, exit }: Pick<Ends, 'start' | 'exit'>): Maze[] =>
    carved.map((maze, floor) => ({
      ...maze,
      walls: Uint8Array.from(maze.walls),
      start: floor === walks.floorAt(start) ? walks.cellAt(start) : NOWHERE,
      exit: floor === walks.floorAt(exit) ? walks.cellAt(exit) : NOWHERE,
    }));
  for (const pair of [ends, ...ends.others]) {
    const mazes = place(pair);
    if (new Rebuild(mazes, walksOf(mazes), halls).run(rng)) {
      return { mazes, settled: true };
    }
  }
  return { mazes: place(ends), settled: false };
}

/**
 * The rooms, on each floor, that can be made without making a dead area: a
 * wall taken out for a room may let the portal be seen from farther off.
 */
export function roomsWithoutDeadAreas(
  mazes: readonly Maze[],
  rooms: readonly (readonly Room[])[],
  walksOf: (mazes: readonly Maze[]) => Walks,
): (readonly Room[])[] {
  const deadWith = (floors: readonly (readonly Room[])[]): number => {
    const opened = mazes.map((maze, floor) => openRooms(maze, floors[floor]));
    return new EndView(opened, walksOf(opened)).deadCount;
  };
  const without = deadWith(mazes.map(() => []));
  if (deadWith(rooms) <= without) {
    return [...rooms];
  }
  const kept: Room[][] = mazes.map(() => []);
  rooms.forEach((onFloor, floor) => {
    for (const room of onFloor) {
      kept[floor].push(room);
      if (deadWith(kept) > without) {
        kept[floor].pop();
      }
    }
  });
  return kept;
}

/**
 * The walls of the exit cell in which barred openings show the portal to
 * someone who cannot walk to it from there: those to its south, east and
 * west that stand between two cells, as many as lead to no new dead areas.
 * Not in the walls of a stairway, nor in one that has a wall torch.
 */
export function portalWindows(
  maze: Maze,
  view: EndView,
  wallTorches: readonly WallTorch[],
): WallSpot[] {
  if (!isPlaced(maze.exit)) {
    return [];
  }
  const { x, y } = maze.exit;
  const isTaken = (spot: WallSpot): boolean =>
    wallTorches.some(
      (torch) =>
        torch.x === spot.x && torch.y === spot.y && torch.dir === spot.dir,
    );
  const grilles = new Uint8Array(maze.width * maze.height * SIDES);
  const spots = ([South, East, West] as const).map((dir) => ({ x, y, dir }));
  return spots.filter((spot) => {
    const { dir } = spot;
    const toX = x + DX[dir];
    const toY = y + DY[dir];
    if (
      !inBounds(maze, toX, toY) ||
      !hasWall(maze, x, y, dir) ||
      isShaft(maze, toX, toY) ||
      isTaken(spot) ||
      isTaken({ x: toX, y: toY, dir: opposite(dir) })
    ) {
      return false;
    }
    const sides = [
      sideIndex(maze, x, y, dir),
      sideIndex(maze, toX, toY, opposite(dir)),
    ];
    // Any style will do: they are all taken to hide nothing.
    sides.forEach((side) => (grilles[side] = 1));
    const allowed = view.allowsGrilles(grilles);
    if (!allowed) {
      sides.forEach((side) => (grilles[side] = 0));
    }
    return allowed;
  });
}
