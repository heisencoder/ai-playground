import { categoryOf, patternsOf, type DecalCategory } from './decals';
import { DOOR_STYLES, TALL_DOOR_STYLES, WINDOW_STYLES } from './doorframe';
import { buildLightMap, type LightMap } from './lightmap';
import {
  cellIndex,
  DIRECTIONS,
  DX,
  DY,
  East,
  hasWall,
  inBounds,
  isShaft,
  North,
  opposite,
  rotate,
  South,
  West,
  type Cell,
  type Direction,
  type Maze,
  sideIndex,
  SIDES,
} from './maze';
import type { Rng } from './rng';
import { chandelierRooms, roomCells, roomNumbers, type Room } from './rooms';
import {
  hallwayLength,
  WALL_TORCH_RANGE_CELLS,
  type WallTorch,
} from './walltorch';
import { CELL_SIZE, cellCenter, type TileMap } from './world';

/** Set on a wall's decal value when the decal is mirrored left to right. */
export const DECAL_FLIP = 0x80;
export const DECAL_KIND_MASK = 0x7f;

/** One side of one cell. */
export interface WallSpot {
  readonly x: number;
  readonly y: number;
  readonly dir: Direction;
}

/** Fixed details that give a maze its character; they do not affect play. */
export interface Decor {
  /**
   * Decal on each wall face, indexed by `cell * 4 + direction`: the number
   * of a decal pattern, optionally combined with DECAL_FLIP. 0 for a bare
   * wall.
   */
  readonly walls: Uint8Array;
  /**
   * Doorway style of each opening, indexed the same way and recorded from
   * both cells that share the opening. 0 for a plain opening.
   */
  readonly doors: Uint8Array;
  /**
   * Style of the barred opening in each wall that has one, indexed the
   * same way and recorded from both cells the wall stands between. Such a
   * wall cannot be walked through, but it can be seen through, and light
   * passes it. 0 for a plain wall.
   */
  readonly grilles: Uint8Array;
  /** Wall faces with glowing moss, which lights the cells around it. */
  readonly glowMoss: readonly WallSpot[];
  /**
   * Details that were left out because every pattern of their kind was
   * already in use in the same or a neighboring cell.
   */
  readonly unplaced: number;
}

/** Decor for a maze with nothing on its walls and no doorways. */
export function emptyDecor(maze: Maze): Decor {
  const size = maze.width * maze.height * SIDES;
  return {
    walls: new Uint8Array(size),
    doors: new Uint8Array(size),
    grilles: new Uint8Array(size),
    glowMoss: [],
    unplaced: 0,
  };
}

/**
 * Chance of ordinary moss on a wall face at the north and south edges of the
 * board, averaged over the ways a face can point.
 */
const MOSS_CHANCE_NORTH = 0.03;
const MOSS_CHANCE_SOUTH = 0.24;
/** The same for glowing moss. */
const GLOW_CHANCE_NORTH = 0.03;
const GLOW_CHANCE_SOUTH = 0.003;
/**
 * How the chance of moss depends on which side of a wall it is on, indexed
 * by the direction the player looks in to see it: the south side of a wall
 * is seen looking north. Each set averages 1, so that it moves moss around
 * without changing how much there is.
 */
const MOSS_BY_VIEW: readonly number[] = [2, 0.75, 0.5, 0.75];
const GLOW_BY_VIEW: readonly number[] = [4, 0, 0, 0];
const CRACK_CHANCE = 0.07;
const STAIN_CHANCE = 0.05;
const COBWEB_CHANCE = 0.04;
const TALLY_CHANCE = 0.008;
/** Chance of a doorway in an opening where one may stand. */
const DOOR_CHANCE = 0.6;
/** Chance of a barred opening in a wall with something to see through it. */
const GRILLE_CHANCE_VIEW = 0.35;
/** Chance of one in any other wall between two cells. */
const GRILLE_CHANCE = 0.02;
/** How many cells away something may be and still count as in view. */
const GRILLE_VIEW_CELLS = 3;
/** Cells in a straight run for it to count as a long hallway. */
export const LONG_HALLWAY = 4;
/** Closest two patches of glowing moss may be, in cells along either axis. */
const GLOW_SPACING = 3;
/**
 * Distance from the middle of its cell at which the light of glowing moss
 * is gone: it spills well into the cells next to it.
 */
const GLOW_LIGHT_RADIUS = 1.8;
/** How far in front of its wall the glow is taken to come from. */
const GLOW_OFFSET = 0.06;
/** Height above the floor from which glowing moss is taken to shine. */
const GLOW_HEIGHT = 0.5;

function apart(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

/**
 * A cobweb is spun across a top corner of its cell: where its wall face
 * meets the wall at its low end (the west end of a north or south wall,
 * the north end of an east or west wall), or at the other end when
 * flipped. Returns the flip that puts it in a corner between two walls of
 * the cell, preferring the one asked for, or null if the wall has no such
 * corner.
 */
export function cobwebFlip(
  maze: Maze,
  x: number,
  y: number,
  dir: Direction,
  preferred: number,
): number | null {
  const alongX = dir === North || dir === South;
  const lowEnd = hasWall(maze, x, y, alongX ? West : North);
  const highEnd = hasWall(maze, x, y, alongX ? East : South);
  if (preferred !== 0 ? highEnd : lowEnd) {
    return preferred;
  }
  if (lowEnd) {
    return 0;
  }
  return highEnd ? DECAL_FLIP : null;
}

/** The other wall of the corner a cobweb on `dir` is spun across. */
export function cobwebCorner(dir: Direction, flipped: boolean): Direction {
  const alongX = dir === North || dir === South;
  if (alongX) {
    return flipped ? East : West;
  }
  return flipped ? South : North;
}

function openings(maze: Maze, x: number, y: number): number {
  return DIRECTIONS.filter((dir) => !hasWall(maze, x, y, dir)).length;
}

/**
 * Whether the opening on the `dir` side of (x, y) leads sideways off a long
 * hallway that runs straight through (x, y).
 */
function leavesHallway(
  maze: Maze,
  x: number,
  y: number,
  dir: Direction,
): boolean {
  const along = rotate(dir, 1);
  return (
    !hasWall(maze, x, y, along) &&
    !hasWall(maze, x, y, opposite(along)) &&
    hallwayLength(maze, x, y, along) >= LONG_HALLWAY
  );
}

/**
 * Whether a doorway may stand in the opening on the `dir` side of (x, y):
 * at the mouth of a corridor that leads off a long hallway, or at the
 * entrance of a dead end.
 */
export function doorwayFits(
  maze: Maze,
  x: number,
  y: number,
  dir: Direction,
): boolean {
  if (hasWall(maze, x, y, dir)) {
    return false;
  }
  const nx = x + DX[dir];
  const ny = y + DY[dir];
  return (
    openings(maze, x, y) === 1 ||
    openings(maze, nx, ny) === 1 ||
    leavesHallway(maze, x, y, dir) ||
    leavesHallway(maze, nx, ny, opposite(dir))
  );
}

/** Calls `visit` for a cell and the eight around it that are on the board. */
export function forNeighborhood(
  maze: Maze,
  x: number,
  y: number,
  visit: (cell: number) => void,
): void {
  for (let ny = y - 1; ny <= y + 1; ny++) {
    for (let nx = x - 1; nx <= x + 1; nx++) {
      if (inBounds(maze, nx, ny)) {
        visit(cellIndex(maze, nx, ny));
      }
    }
  }
}

/**
 * Picks at random one of `options` that is not among the values that
 * `taken` holds for the sides of the given cells; null if all are in use.
 */
export function pickUnused(
  rng: Rng,
  options: readonly number[],
  taken: Uint8Array,
  cells: readonly number[],
): number | null {
  const used = new Set<number>();
  for (const cell of cells) {
    for (let side = 0; side < SIDES; side++) {
      used.add(taken[cell * SIDES + side] & DECAL_KIND_MASK);
    }
  }
  const free = options.filter((option) => !used.has(option));
  // The draw is made either way, so that one failure does not change
  // everything placed after it.
  const roll = rng();
  return free.length === 0 ? null : free[Math.floor(roll * free.length)];
}

function placeDoors(
  maze: Maze,
  rng: Rng,
  doors: Uint8Array,
  tallDoors: readonly WallSpot[],
  rooms: readonly Room[],
): number {
  const roomOf = roomNumbers(maze, rooms);
  let unplaced = 0;
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      for (const dir of [East, South] as const) {
        const nx = x + DX[dir];
        const ny = y + DY[dir];
        // The way into a stairway always has a doorway, and there is none
        // between the two cells of one.
        const stairs =
          inBounds(maze, nx, ny) &&
          !hasWall(maze, x, y, dir) &&
          (isShaft(maze, x, y) ? 1 : 0) + (isShaft(maze, nx, ny) ? 1 : 0);
        if (stairs === 2) {
          continue;
        }
        if (stairs === 1) {
          const cells: number[] = [];
          forNeighborhood(maze, x, y, (cell) => cells.push(cell));
          forNeighborhood(maze, nx, ny, (cell) => cells.push(cell));
          const tall = tallDoors.some(
            (spot) => spot.x === x && spot.y === y && spot.dir === dir,
          );
          const styles = tall ? TALL_DOOR_STYLES : DOOR_STYLES;
          const style = pickUnused(rng, styles, doors, cells) ?? styles[0];
          doors[sideIndex(maze, x, y, dir)] = style;
          doors[sideIndex(maze, nx, ny, opposite(dir))] = style;
          continue;
        }
        // Every way out of a room has a doorway, and there is none inside.
        const isOpen = inBounds(maze, nx, ny) && !hasWall(maze, x, y, dir);
        const here = isOpen ? roomOf[cellIndex(maze, x, y)] : -1;
        const there = isOpen ? roomOf[cellIndex(maze, nx, ny)] : -1;
        const leavesRoom = here !== there;
        if (!leavesRoom && here >= 0) {
          continue;
        }
        if (
          !leavesRoom &&
          (!doorwayFits(maze, x, y, dir) || rng() >= DOOR_CHANCE)
        ) {
          continue;
        }
        // No two doorways of one style in the same or neighboring cells,
        // counted from both cells the doorway joins.
        const cells: number[] = [];
        forNeighborhood(maze, x, y, (cell) => cells.push(cell));
        forNeighborhood(maze, nx, ny, (cell) => cells.push(cell));
        let style = pickUnused(rng, DOOR_STYLES, doors, cells);
        if (style === null && leavesRoom) {
          // A room may have more ways out than there are styles: then no
          // two alike in the cells the doorway joins, if that can be.
          const joined = [cellIndex(maze, x, y), cellIndex(maze, nx, ny)];
          style = pickUnused(rng, DOOR_STYLES, doors, joined) ?? DOOR_STYLES[0];
        }
        if (style === null) {
          unplaced++;
          continue;
        }
        doors[sideIndex(maze, x, y, dir)] = style;
        doors[sideIndex(maze, nx, ny, opposite(dir))] = style;
      }
    }
  }
  return unplaced;
}

/**
 * Whether one of the `lit` cells is in view through the wall on the `dir`
 * side of (x, y): straight ahead, as far as the way beyond the wall is
 * open.
 */
export function inViewThrough(
  maze: Maze,
  lit: ReadonlySet<number>,
  x: number,
  y: number,
  dir: Direction,
): boolean {
  for (let step = 1; step <= GRILLE_VIEW_CELLS; step++) {
    const cellX = x + DX[dir] * step;
    const cellY = y + DY[dir] * step;
    if (!inBounds(maze, cellX, cellY)) {
      return false;
    }
    if (step > 1 && hasWall(maze, cellX, cellY, opposite(dir))) {
      return false;
    }
    if (lit.has(cellIndex(maze, cellX, cellY))) {
      return true;
    }
  }
  return false;
}

/**
 * Puts barred windows in walls between two cells: mostly where a gem, a
 * wall torch or glowing moss is in view through one, from either side.
 * Walls that carry a torch, a decal or a cobweb are left whole. The
 * windows asked for come first. Locked doors are placed later: see
 * lockeddoors.ts.
 */
function placeGrilles(
  maze: Maze,
  rng: Rng,
  decor: Decor,
  wallTorches: readonly WallTorch[],
  glowMoss: readonly WallSpot[],
  gems: ReadonlySet<number>,
  chandelierCells: readonly Cell[],
  { windows = [], allowsGrilles = () => true }: DecorOptions,
): number {
  const lit = new Set(gems);
  const taken = new Set<number>();
  for (const spot of [...wallTorches, ...glowMoss, ...chandelierCells]) {
    lit.add(cellIndex(maze, spot.x, spot.y));
  }
  for (const torch of wallTorches) {
    taken.add(sideIndex(maze, torch.x, torch.y, torch.dir));
  }
  for (const { spot, corner } of cobwebsOf(maze, decor)) {
    taken.add(sideIndex(maze, spot.x, spot.y, corner));
  }
  const free = (x: number, y: number, dir: Direction): boolean => {
    const index = sideIndex(maze, x, y, dir);
    return decor.walls[index] === 0 && !taken.has(index);
  };
  let unplaced = 0;
  const place = ({ x, y, dir }: WallSpot): void => {
    const nx = x + DX[dir];
    const ny = y + DY[dir];
    const cells: number[] = [];
    forNeighborhood(maze, x, y, (cell) => cells.push(cell));
    forNeighborhood(maze, nx, ny, (cell) => cells.push(cell));
    const style = pickUnused(rng, WINDOW_STYLES, decor.grilles, cells);
    if (style === null) {
      unplaced++;
      return;
    }
    const sides = [
      sideIndex(maze, x, y, dir),
      sideIndex(maze, nx, ny, opposite(dir)),
    ];
    for (const side of sides) {
      decor.grilles[side] = style;
    }
    if (!allowsGrilles(decor.grilles)) {
      for (const side of sides) {
        decor.grilles[side] = 0;
      }
    }
  };
  windows.forEach(place);
  const withView: WallSpot[] = [];
  const withoutView: WallSpot[] = [];
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      for (const dir of [East, South] as const) {
        const nx = x + DX[dir];
        const ny = y + DY[dir];
        if (!hasWall(maze, x, y, dir) || !inBounds(maze, nx, ny)) {
          continue;
        }
        const back = opposite(dir);
        const roll = rng();
        // The walls of a stairway are solid.
        if (isShaft(maze, x, y) || isShaft(maze, nx, ny)) {
          continue;
        }
        if (!free(x, y, dir) || !free(nx, ny, back)) {
          continue;
        }
        const view =
          inViewThrough(maze, lit, x, y, dir) ||
          inViewThrough(maze, lit, nx, ny, back);
        if (
          roll >= (view ? GRILLE_CHANCE_VIEW : GRILLE_CHANCE) ||
          decor.grilles[sideIndex(maze, x, y, dir)] !== 0
        ) {
          continue;
        }
        (view ? withView : withoutView).push({ x, y, dir });
      }
    }
  }
  // With so few styles, those with something to show get theirs first.
  withView.forEach(place);
  withoutView.forEach(place);
  return unplaced;
}

/** Ways a floor's decor differs from the usual. */
export interface DecorOptions {
  /** Scales how much moss of both kinds grows: 1 unless given. */
  readonly mossFactor?: number;
  /**
   * Openings into stairways that get a tall doorway, each named by its
   * east or south side of a cell: those at the foot of the stairs, where
   * the player comes up under them.
   */
  readonly tallDoors?: readonly WallSpot[];
  /** The rooms of the floor: every way out of one gets a doorway. */
  readonly rooms?: readonly Room[];
  /**
   * Walls between two cells that always get a barred opening, each named
   * from one side. Nothing grows or hangs on them.
   */
  readonly windows?: readonly WallSpot[];
  /**
   * Whether the maze may have these barred openings (see Decor.grilles).
   * One that would lead to some it may not have is left out.
   */
  readonly allowsGrilles?: (grilles: Uint8Array) => boolean;
}

const PATTERNS: Readonly<Record<DecalCategory, readonly number[]>> = {
  moss: patternsOf('moss'),
  glowMoss: patternsOf('glowMoss'),
  crack: patternsOf('crack'),
  stain: patternsOf('stain'),
  cobweb: patternsOf('cobweb'),
  tally: patternsOf('tally'),
};

/**
 * Decorates a maze. Ordinary moss grows more often toward the south (the
 * damp end, where the player starts) and on the south sides of walls. Glowing
 * moss grows more often toward the north, only on the south sides of walls,
 * and never within reach of the light of a wall torch or a chandelier.
 * Doorways stand where a corridor leaves a long hallway, at the entrances
 * of dead ends and in every way out of a room. No pattern or doorway style
 * is used twice in the same cell or in cells next to each other, diagonally
 * included, except around a room when every style is already in use there.
 * Barred openings go in walls through which one of
 * the `gems` (cell indices), a wall torch, a chandelier or glowing moss can
 * be seen, and in the `windows` asked for. In a stairway (see Maze.shaft) the walls are left bare and
 * whole, and the way in always has a doorway.
 */
export function placeDecor(
  maze: Maze,
  rng: Rng,
  wallTorches: readonly WallTorch[] = [],
  gems: ReadonlySet<number> = new Set(),
  options: DecorOptions = {},
): Decor {
  const { mossFactor = 1, tallDoors = [], rooms = [], windows = [] } = options;
  const windowSides = new Set<number>();
  for (const { x, y, dir } of windows) {
    windowSides.add(sideIndex(maze, x, y, dir));
    windowSides.add(sideIndex(maze, x + DX[dir], y + DY[dir], opposite(dir)));
  }
  const chandelierCells = chandelierRooms(rooms).flatMap(roomCells);
  const decor = emptyDecor(maze);
  const glowMoss: WallSpot[] = [];
  let unplaced = placeDoors(maze, rng, decor.doors, tallDoors, rooms);
  const glowAllowed = (x: number, y: number): boolean =>
    [...wallTorches, ...chandelierCells].every(
      (light) => apart(light.x, light.y, x, y) > WALL_TORCH_RANGE_CELLS,
    ) && glowMoss.every((spot) => apart(spot.x, spot.y, x, y) >= GLOW_SPACING);
  for (let y = 0; y < maze.height; y++) {
    // 0 at the north edge of the board, 1 at the south edge.
    const south = maze.height > 1 ? y / (maze.height - 1) : 0;
    const glowChance =
      (GLOW_CHANCE_NORTH + (GLOW_CHANCE_SOUTH - GLOW_CHANCE_NORTH) * south) *
      mossFactor;
    const mossChance =
      (MOSS_CHANCE_NORTH + (MOSS_CHANCE_SOUTH - MOSS_CHANCE_NORTH) * south) *
      mossFactor;
    for (let x = 0; x < maze.width; x++) {
      const cells: number[] = [];
      forNeighborhood(maze, x, y, (cell) => cells.push(cell));
      for (const dir of DIRECTIONS) {
        if (!hasWall(maze, x, y, dir)) {
          continue;
        }
        const isExit = dir === North && x === maze.exit.x && y === maze.exit.y;
        const hasTorch = wallTorches.some(
          (torch) => torch.x === x && torch.y === y && torch.dir === dir,
        );
        // Nothing grows or hangs on the walls of a stairway.
        if (isExit || hasTorch || isShaft(maze, x, y)) {
          continue;
        }
        let flip = rng() < 0.5 ? DECAL_FLIP : 0;
        let roll = rng();
        const chosen = (chance: number): boolean => {
          roll -= chance;
          return roll < 0;
        };
        let category: DecalCategory | null = null;
        if (chosen(glowChance * GLOW_BY_VIEW[dir])) {
          category = glowAllowed(x, y) ? 'glowMoss' : null;
        } else if (chosen(mossChance * MOSS_BY_VIEW[dir])) {
          category = 'moss';
        } else if (chosen(CRACK_CHANCE)) {
          category = 'crack';
        } else if (chosen(STAIN_CHANCE)) {
          category = 'stain';
        } else if (chosen(COBWEB_CHANCE)) {
          const corner = cobwebFlip(maze, x, y, dir, flip);
          if (corner !== null) {
            category = 'cobweb';
            flip = corner;
          }
        } else if (chosen(TALLY_CHANCE)) {
          category = 'tally';
        }
        if (category === null) {
          continue;
        }
        const kind = pickUnused(rng, PATTERNS[category], decor.walls, cells);
        if (kind === null) {
          unplaced++;
          continue;
        }
        // The draws are made either way, so that a window does not change
        // the walls after it.
        const isTied =
          category === 'cobweb' &&
          windowSides.has(sideIndex(maze, x, y, cobwebCorner(dir, flip !== 0)));
        if (isTied || windowSides.has(sideIndex(maze, x, y, dir))) {
          continue;
        }
        decor.walls[sideIndex(maze, x, y, dir)] = kind | flip;
        if (category === 'glowMoss') {
          glowMoss.push({ x, y, dir });
        }
      }
    }
  }
  // Last, so that they do not change anything else a seed places.
  unplaced += placeGrilles(
    maze,
    rng,
    decor,
    wallTorches,
    glowMoss,
    gems,
    chandelierCells,
    options,
  );
  return { ...decor, glowMoss, unplaced };
}

/** The cobwebs of a maze: the wall each is recorded on and its corner. */
export function cobwebsOf(
  maze: Maze,
  decor: Decor,
): { spot: WallSpot; corner: Direction; variant: number }[] {
  const webs: { spot: WallSpot; corner: Direction; variant: number }[] = [];
  const kinds = PATTERNS.cobweb;
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      for (const dir of DIRECTIONS) {
        const value = decor.walls[sideIndex(maze, x, y, dir)];
        const kind = value & DECAL_KIND_MASK;
        if (categoryOf(kind) === 'cobweb') {
          webs.push({
            spot: { x, y, dir },
            corner: cobwebCorner(dir, (value & DECAL_FLIP) !== 0),
            variant: kinds.indexOf(kind),
          });
        }
      }
    }
  }
  return webs;
}

/** Light cast by the glowing moss; blocked by walls, not by doorways. */
export function buildMossLight(
  map: TileMap,
  glowMoss: readonly WallSpot[],
): LightMap {
  const reach = CELL_SIZE / 2 - GLOW_OFFSET;
  return buildLightMap(
    map,
    glowMoss.map((spot) => ({
      x: cellCenter(spot.x) + DX[spot.dir] * reach,
      y: cellCenter(spot.y) + DY[spot.dir] * reach,
      height: GLOW_HEIGHT,
      centerX: cellCenter(spot.x),
      centerY: cellCenter(spot.y),
      radius: GLOW_LIGHT_RADIUS,
    })),
  );
}
