import type { SecretDoor } from './secretdoors';
import { type Decor } from './decor';
import {
  EXIT_DOOR_STYLE,
  MATERIAL_BRICK,
  openingBlocked,
  openingStones,
} from './doorframe';
import {
  DX,
  DY,
  East,
  inBounds,
  North,
  opposite,
  South,
  West,
  type Direction,
  type Maze,
  sideIndex,
} from './maze';
import { centered, EPSILON, hash2 } from './math';
import { COURSES, courseEdges, MORTAR_WIDTH } from './textures';
import {
  CELL_SIZE,
  TILE_EXIT,
  TILE_GRILLE,
  TILE_OPEN,
  TILE_WALL,
  tileEnd,
  tileOfCell,
  tileStart,
  WALL_THICKNESS,
  type TileMap,
} from './world';

/**
 * The walls are built of single bricks, laid the way a real wall half a
 * brick thick is: in every course the bricks of a wall sit half a brick
 * along from those of the course below, and where walls meet, a brick of
 * one of them runs through the corner in each course, taking turns.
 *
 * Every wall of the maze is one cell long plus a corner post at each end,
 * and a post is as wide as a wall is thick: half a brick. So a wall holds
 * four whole bricks between its posts in one course, and in the next, five
 * bricks that start and end in the middle of the posts' width: they take
 * up both posts. Which course is which is the wall's `phase`.
 *
 * A wall with an opening in it (a doorway, the exit or a barred opening)
 * is laid the same way, and then its bricks are cut back to make room for
 * the opening and its stones: see doorframe.ts.
 */

/** How far the mortar is set back from the face of the wall. */
export const CORE_INSET = 0.016;
/** How far the face of a brick may be set back from the face of the wall. */
export const FACE_JITTER = 0.007;
/** Width of the slanted edge around each face of a brick. */
export const BRICK_CHAMFER = 0.005;
/** How far an upright joint may be from where it would be in a plain bond. */
const JOINT_JITTER = 0.018;
/** How much the width of the mortar varies from brick to brick. */
const MORTAR_JITTER = 0.004;
/** A piece of brick cut to fit around an opening is at least this long. */
const MIN_CUT = 0.035;
/** The narrower of the top and the bottom of such a piece is this long. */
const MIN_CUT_END = 0.016;
/** How finely the outline of an opening is followed when cutting. */
const CUT_STEP = 0.004;
/**
 * How far the top of a slanted cut may be along from its bottom, as a
 * share of the height of the piece: a cut is at most this far from
 * upright.
 */
const MAX_LEAN = 1.3;
/** A cut that would lean less than this is made upright. */
const MIN_LEAN = 0.003;
/** A cut brick keeps this many equal parts of its height, or fewer. */
const CUT_HEIGHTS = 3;
/** How far into a brick's course something may reach and not cut it. */
const CUT_SLACK = 0.009;

/** How many times the search for the edge of an opening halves its range. */
const EDGE_ROUNDS = 12;
/** Areas of cut pieces closer than this count as the same. */
const AREA_EPSILON = 1e-9;
/**
 * Numbers that keep the random choices made for one brick apart from each
 * other, and from those of the bricks next to it.
 */
const SALT = {
  shade: 91,
  moss: 57,
  postFace: 1,
  postJoint: 2,
  bed: 3,
  below: 4,
  above: 5,
  nearFace: 4,
  farFace: 5,
  endFace: 6,
  endJoint: 7,
  joint: 5,
  jointStep: 17,
  brickStep: 31,
  pieceStep: 7,
  stoneStep: 53,
};
/** How the three numbers of a joint, and of a face, are mixed into two. */
const GAP_MIX = { a: 7, b: 13, c: 3 };
const FACE_MIX = { a: 5, b: 3, c: 11 };

/** A secret door has a panel of bricks set back, this many courses high. */
export const SECRET_DOOR_COURSES = 6;
/** Half the width of that panel, in half bricks: it is two bricks wide. */
const SECRET_DOOR_HALF_WIDTH = 2;
/** How far the bricks of the panel are set back: the width of the mortar. */
export const SECRET_DOOR_DEPTH = MORTAR_WIDTH;
/**
 * How much farther the panel, and the mortar behind it, is set back on the
 * side of the door that is further from the main path.
 */
export const SECRET_DOOR_EXTRA_DEPTH = MORTAR_WIDTH;
/** The mortar behind the panel stops this far short of the bricks beside it. */
const PLUG_GAP = 0.0005;
/** A sunken brick still stands this far out of the mortar around it. */
const SECRET_DOOR_PROUD = 0.001;

/** A brick's wall runs along x, or along z, or it is the filling of a post. */
export const ALONG_X = 0;
export const ALONG_Z = 1;
export const POST = 2;

/**
 * One brick: a box with its edges along the axes of the world, unless it
 * is turned.
 */
export interface Brick {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  readonly axis: number;
  /** The course it lies in, counted from the top of the wall. */
  readonly course: number;
  /**
   * Where along its wall the cell beside it starts, in world units, for
   * placing decals on its faces.
   */
  readonly spanStart: number;
  /** Where the crack images start along its wall: see patternOrigin. */
  readonly pattern: number;
  /**
   * The decal values (see Decor.walls) of the faces of its wall that look
   * toward greater and toward lesser coordinates.
   */
  readonly decalPlus: number;
  readonly decalMinus: number;
  /** Its own brightness, and how well moss takes to it, both 0..1. */
  readonly shade: number;
  readonly moss: number;
  /**
   * Whether its top and bottom may show, as those of a brick or a stone
   * around an opening do. Only such a brick can be turned or tapered.
   */
  readonly whole: boolean;
  /**
   * The angle it is turned by about its middle, in the plane of its wall
   * (from along the wall toward up), and how much wider its top is than
   * its middle, as a share: see Stone in doorframe.ts.
   */
  readonly turn: number;
  readonly taper: number;
  /**
   * How much farther along its wall the top of each of its two ends is
   * than the bottom of that end, for a brick cut on a slant; `min` and
   * `max` are its ends halfway up.
   */
  readonly lean: readonly [number, number];
  /** What it is made of: one of the MATERIAL values. */
  readonly material: number;
  /**
   * How far each face of the brick is set back from its `min` and `max`,
   * for a brick of the panel of a secret door. 0 for any other brick. The
   * extra depth on one side of the door is in `min` or `max` already.
   */
  readonly sink: number;
  /**
   * The number of the secret door, counted from 1, that takes the brick
   * away when it opens. 0 for most bricks.
   */
  readonly secret: number;
  /**
   * Whether it is not a brick but the mortar behind the panel of a
   * secret door, which goes with the panel.
   */
  readonly plug: boolean;
}

/** One course of the hole that an open secret door leaves in its wall. */
export interface HoleRow {
  /** Along the wall, in world units: the ends of the bricks beside it. */
  readonly from: number;
  readonly to: number;
  readonly bottom: number;
  readonly top: number;
}

export interface BrickWork {
  readonly bricks: readonly Brick[];
  /**
   * For each wall tile with a secret door, by its index in the tile map,
   * the courses of the hole the door leaves, from the top down.
   */
  readonly holes: ReadonlyMap<number, readonly HoleRow[]>;
  /**
   * For every wall tile, 0 or 1: in courses of that parity (counted from
   * the top) the wall's bricks start and end inside its posts. -1 for
   * tiles that are not walls.
   */
  readonly phases: Int8Array;
}

/** The decal value on a face of a wall tile, with the face's own cell. */
export function faceDecal(
  maze: Maze,
  decor: Decor,
  tileX: number,
  tileY: number,
  facing: Direction,
): number {
  let cellX: number;
  let cellY: number;
  if ((tileX & 1) === 0 && (tileY & 1) === 1 && DX[facing] !== 0) {
    // A wall between east-west neighbors, seen from the cell it faces.
    cellX = facing === East ? tileX / 2 : tileX / 2 - 1;
    cellY = (tileY - 1) / 2;
  } else if ((tileX & 1) === 1 && (tileY & 1) === 0 && DY[facing] !== 0) {
    cellX = (tileX - 1) / 2;
    cellY = facing === South ? tileY / 2 : tileY / 2 - 1;
  } else {
    // Corner posts and the ends of walls carry no decals.
    return 0;
  }
  if (!inBounds(maze, cellX, cellY)) {
    return 0;
  }
  // The face looks toward `facing`, so it is the opposite side of its cell.
  const side = opposite(facing);
  return decor.walls[sideIndex(maze, cellX, cellY, side)];
}

/**
 * The style of the opening at a tile (see doorframe.ts): that of a
 * doorway, of the exit, or of a wall's barred opening. 0 if the tile has
 * none.
 */
export function openingStyle(
  maze: Maze,
  map: TileMap,
  decor: Decor,
  tileX: number,
  tileY: number,
): number {
  if (tileX < 0 || tileY < 0 || tileX >= map.width || tileY >= map.height) {
    return 0;
  }
  const tile = map.tiles[tileY * map.width + tileX];
  if (tile === TILE_EXIT) {
    return EXIT_DOOR_STYLE;
  }
  if (tile !== TILE_OPEN && tile !== TILE_GRILLE) {
    return 0;
  }
  const styles = tile === TILE_OPEN ? decor.doors : decor.grilles;
  if ((tileX & 1) === 0 && (tileY & 1) === 1) {
    const x = tileX / 2 - 1;
    const y = (tileY - 1) / 2;
    return inBounds(maze, x, y) ? styles[sideIndex(maze, x, y, East)] : 0;
  }
  if ((tileX & 1) === 1 && (tileY & 1) === 0) {
    const x = (tileX - 1) / 2;
    const y = tileY / 2 - 1;
    return inBounds(maze, x, y) ? styles[sideIndex(maze, x, y, South)] : 0;
  }
  return 0;
}

/** A piece of a brick that is left when it is cut around an opening. */
export interface BrickPiece {
  /** Where its ends are across the wall, halfway up it. */
  readonly from: number;
  readonly to: number;
  readonly bottom: number;
  readonly top: number;
  /**
   * How much farther across the wall the top of each end is than its
   * bottom: 0 for an upright end, as all ends that are not cut are.
   */
  readonly leanFrom: number;
  readonly leanTo: number;
}

/** Whether an opening or its stones are in the way at a point. */
function isBlocked(style: number, u: number, height: number): boolean {
  const reach = MORTAR_WIDTH / 2 - CUT_SLACK;
  // The joints vary a little, so what only just reaches a height is not
  // in the way there.
  return openingBlocked(style, u).some(
    ([low, high]) => low < height + reach && high > height - reach,
  );
}

/** The stretches between `from` and `to` that are clear at a height. */
function clearRuns(
  style: number,
  from: number,
  to: number,
  height: number,
): [number, number][] {
  const runs: [number, number][] = [];
  if (to - from < EPSILON) {
    return runs;
  }
  const steps = Math.max(1, Math.ceil((to - from) / CUT_STEP));
  const at = (step: number): number =>
    step === 0
      ? from + EPSILON
      : step === steps
        ? to - EPSILON
        : from + ((to - from) * step) / steps;
  /** Where between a clear place and a blocked one the edge is. */
  const edge = (clear: number, blocked: number): number => {
    let [inside, outside] = [clear, blocked];
    for (let round = 0; round < EDGE_ROUNDS; round++) {
      const middle = (inside + outside) / 2;
      if (isBlocked(style, middle, height)) {
        outside = middle;
      } else {
        inside = middle;
      }
    }
    return inside;
  };
  let start: number | null = null;
  for (let step = 0; step <= steps; step++) {
    const clear = !isBlocked(style, at(step), height);
    if (clear && start === null) {
      start = step === 0 ? from : edge(at(step), at(step - 1));
    } else if (!clear && start !== null) {
      runs.push([start, edge(at(step - 1), at(step))]);
      start = null;
    }
  }
  if (start !== null) {
    runs.push([start, to]);
  }
  return runs;
}

/** The run that shares the most with a stretch, or nothing. */
function widestWithin(
  runs: readonly [number, number][],
  from: number,
  to: number,
): [number, number] | null {
  let best: [number, number] | null = null;
  let most = 0;
  for (const run of runs) {
    const shared = Math.min(run[1], to) - Math.max(run[0], from);
    if (shared > most) {
      most = shared;
      best = run;
    }
  }
  return best;
}

/**
 * Cuts a brick that lies from `from` to `to` across a wall with an
 * opening (both as positions across the wall, 0..1) and from `bottom` to
 * `top`: the pieces of it that are clear of the opening and its stones
 * by half a joint. A piece is as high as the brick, or the upper one or
 * two thirds of it. Where the outline of the opening slants, as that of
 * an arch does, the end of the piece is cut on a slant to follow it.
 */
export function cutBrick(
  style: number,
  from: number,
  to: number,
  bottom: number,
  top: number,
): BrickPiece[] {
  const half = MORTAR_WIDTH / 2;
  const third = (top - bottom) / CUT_HEIGHTS;
  const pieces: BrickPiece[] = [];
  /** Cuts the best piece out of a stretch that is clear along the top. */
  const cut = (a: number, b: number): void => {
    if (b - a < MIN_CUT_END) {
      return;
    }
    let best: { piece: BrickPiece; area: number; ends: number[] } | null = null;
    for (let kept = CUT_HEIGHTS; kept >= 1; kept--) {
      const low = top - kept * third;
      const height = top - low;
      const base = widestWithin(clearRuns(style, a, b, low), a, b);
      if (base === null) {
        continue;
      }
      const middle = widestWithin(
        clearRuns(style, a, b, (low + top) / 2),
        base[0],
        base[1],
      );
      if (middle === null) {
        continue;
      }
      // Each end: where it is at the bottom and at the top. The top is
      // as far out as the stretch goes, unless that leans too far.
      const limit = MAX_LEAN * height;
      let [startLow, startHigh] = [base[0], Math.max(a, base[0] - limit)];
      let [endLow, endHigh] = [base[1], Math.min(b, base[1] + limit)];
      // The outline bulges toward the brick between the bottom and the
      // top, so the cut is moved clear of it halfway up as well.
      const startOver = middle[0] - (startLow + startHigh) / 2;
      if (startOver > 0) {
        startLow += startOver;
        startHigh += startOver;
      }
      const endOver = (endLow + endHigh) / 2 - middle[1];
      if (endOver > 0) {
        endLow -= endOver;
        endHigh -= endOver;
      }
      // An end made by a cut leaves half a joint to whatever is beside it.
      if (startLow > from + EPSILON || startHigh > from + EPSILON) {
        startLow += half;
        startHigh += half;
      }
      if (endLow < to - EPSILON || endHigh < to - EPSILON) {
        endLow -= half;
        endHigh -= half;
      }
      if (Math.abs(startHigh - startLow) < MIN_LEAN) {
        startLow = startHigh = Math.max(startLow, startHigh);
      }
      if (Math.abs(endHigh - endLow) < MIN_LEAN) {
        endLow = endHigh = Math.min(endLow, endHigh);
      }
      const lengths = [endLow - startLow, endHigh - startHigh];
      if (
        Math.min(...lengths) < MIN_CUT_END ||
        Math.max(...lengths) < MIN_CUT
      ) {
        continue;
      }
      const area = ((lengths[0] + lengths[1]) / 2) * height;
      if (best === null || area > best.area + AREA_EPSILON) {
        best = {
          piece: {
            from: (startLow + startHigh) / 2,
            to: (endLow + endHigh) / 2,
            bottom: low,
            top,
            leanFrom: startHigh - startLow,
            leanTo: endHigh - endLow,
          },
          area,
          ends: [startHigh, endHigh],
        };
      }
    }
    if (best === null) {
      return;
    }
    // What is left of the stretch on either side may hold smaller pieces.
    cut(a, best.ends[0] - 2 * half);
    pieces.push(best.piece);
    cut(best.ends[1] + 2 * half, b);
  };
  for (const [a, b] of clearRuns(style, from, to, top)) {
    cut(a, b);
  }
  return pieces;
}

const ARMS: readonly Direction[] = [West, East, North, South];
/** The sides of a post, in the order their joints are numbered. */
const POST_SIDES: readonly Direction[] = [West, North, East, South];

/**
 * Where the crack images, which are drawn over a plain bond, start along a
 * wall whose cell starts at `spanStart`, so that their joints fall on the
 * wall's joints.
 */
export function patternOrigin(spanStart: number, phase: number): number {
  return spanStart - (1 - phase) * WALL_THICKNESS;
}

/** Lays every brick of the maze's walls. */
export function layBricks(
  maze: Maze,
  map: TileMap,
  decor: Decor,
  secrets: readonly SecretDoor[] = [],
): BrickWork {
  const { width, height, tiles } = map;
  /** The number of the secret door in each wall tile, counted from 1. */
  const secretTiles = new Map<number, number>();
  secrets.forEach((door, index) => {
    const tileX = tileOfCell(door.x) + DX[door.dir];
    const tileY = tileOfCell(door.y) + DY[door.dir];
    secretTiles.set(tileY * width + tileX, index + 1);
  });
  const holes = new Map<number, HoleRow[]>();
  const styles = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      styles[y * width + x] = openingStyle(maze, map, decor, x, y);
    }
  }
  /** Whether bricks are laid at a tile: a wall, or one with an opening. */
  const isSolid = (x: number, y: number): boolean =>
    x >= 0 &&
    y >= 0 &&
    x < width &&
    y < height &&
    (tiles[y * width + x] === TILE_WALL || styles[y * width + x] !== 0);
  const isSegment = (x: number, y: number): boolean =>
    ((x + y) & 1) === 1 && isSolid(x, y);
  /** The walls that run into the post at a tile, as directions from it. */
  const armsOf = (x: number, y: number): Direction[] =>
    ARMS.filter((arm) => isSegment(x + DX[arm], y + DY[arm]));

  // Give each wall a phase. Two walls in a line through a post, and the
  // two walls of a plain corner, get different phases, so that in every
  // course exactly one of them has a brick through the post. Walls joined
  // this way form chains and closed loops with an even number of walls,
  // so this always works out.
  const phases = new Int8Array(width * height).fill(-1);
  const partners = (x: number, y: number): [number, number][] => {
    const found: [number, number][] = [];
    const alongX = (x & 1) === 1;
    for (const sign of [-1, 1]) {
      const postX = x + (alongX ? sign : 0);
      const postY = y + (alongX ? 0 : sign);
      const onward: [number, number] = [
        postX + (alongX ? sign : 0),
        postY + (alongX ? 0 : sign),
      ];
      if (isSegment(...onward)) {
        found.push(onward);
        continue;
      }
      const arms = armsOf(postX, postY);
      if (arms.length === 2) {
        for (const arm of arms) {
          const other: [number, number] = [postX + DX[arm], postY + DY[arm]];
          if (other[0] !== x || other[1] !== y) {
            found.push(other);
          }
        }
      }
    }
    return found;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isSegment(x, y) || phases[y * width + x] >= 0) {
        continue;
      }
      phases[y * width + x] = 0;
      const queue: [number, number][] = [[x, y]];
      for (let next = queue.pop(); next; next = queue.pop()) {
        const phase = phases[next[1] * width + next[0]];
        for (const [otherX, otherY] of partners(...next)) {
          if (phases[otherY * width + otherX] < 0) {
            phases[otherY * width + otherX] = 1 - phase;
            queue.push([otherX, otherY]);
          }
        }
      }
    }
  }

  /**
   * The wall whose brick runs through the post at a tile in a course, as
   * a direction from the post, or -1 if none does.
   */
  const through = (x: number, y: number, course: number): number => {
    const claiming = armsOf(x, y).filter(
      (arm) =>
        ((phases[(y + DY[arm]) * width + x + DX[arm]] + course) & 1) === 0,
    );
    // A wall that carries straight on through the post goes first: a
    // wall that ends there butts against it.
    const straight = claiming.find((arm) =>
      isSegment(x - DX[arm], y - DY[arm]),
    );
    return straight ?? (claiming.length > 0 ? claiming[0] : -1);
  };

  const edges = courseEdges();
  const bricks: Brick[] = [];
  const half = MORTAR_WIDTH / 2;
  /** The gap a brick leaves to the next: half the mortar, more or less. */
  const gap = (a: number, b: number, c: number): number =>
    half +
    centered(hash2(a * GAP_MIX.a + c, b * GAP_MIX.b + c * GAP_MIX.c)) *
      MORTAR_JITTER;
  /** How far a face that shows is set back from the face of the wall. */
  const setBack = (a: number, b: number, c: number): number =>
    hash2(a * FACE_MIX.a + c * FACE_MIX.c, b * FACE_MIX.b + c) * FACE_JITTER;
  const isOpen = (x: number, y: number): boolean => !isSolid(x, y);
  const whole = {
    whole: false,
    turn: 0,
    taper: 0,
    lean: [0, 0] as const,
    material: MATERIAL_BRICK,
  };

  for (let tileY = 0; tileY < height; tileY++) {
    for (let tileX = 0; tileX < width; tileX++) {
      const key = tileY * width + tileX;
      const post = (tileX & 1) === 0 && (tileY & 1) === 0;
      if (post) {
        if (!isSolid(tileX, tileY)) {
          continue;
        }
        // Courses that no wall's brick runs through get half a brick.
        for (let course = 0; course < COURSES; course++) {
          if (through(tileX, tileY, course) >= 0) {
            continue;
          }
          const seed = key * COURSES + course;
          const [west, north, east, south] = POST_SIDES.map((dir, n) =>
            isOpen(tileX + DX[dir], tileY + DY[dir])
              ? setBack(seed, n, SALT.postFace)
              : gap(seed, n, SALT.postJoint),
          );
          bricks.push({
            min: [
              tileStart(tileX) + west,
              edges[course + 1] + gap(seed, SALT.below, SALT.bed),
              tileStart(tileY) + north,
            ],
            max: [
              tileEnd(tileX) - east,
              edges[course] - gap(seed, SALT.above, SALT.bed),
              tileEnd(tileY) - south,
            ],
            axis: POST,
            course,
            spanStart: 0,
            pattern: 0,
            decalPlus: 0,
            decalMinus: 0,
            shade: hash2(seed, SALT.shade),
            moss: hash2(seed, SALT.moss),
            ...whole,
            sink: 0,
            secret: 0,
            plug: false,
          });
        }
        continue;
      }
      if (((tileX + tileY) & 1) === 0) {
        continue;
      }
      if (!isSolid(tileX, tileY)) {
        continue;
      }
      const style = styles[key];
      const alongX = (tileX & 1) === 1;
      const stepX = alongX ? 1 : 0;
      const stepY = alongX ? 0 : 1;
      const spanStart = tileStart(alongX ? tileX : tileY);
      const acrossTile = alongX ? tileY : tileX;
      const phase = phases[key];
      const plus = alongX ? South : East;
      const minus = alongX ? North : West;
      const bare = style !== 0;
      const decalPlus = bare ? 0 : faceDecal(maze, decor, tileX, tileY, plus);
      const decalMinus = bare ? 0 : faceDecal(maze, decor, tileX, tileY, minus);
      const units = Math.round(CELL_SIZE / WALL_THICKNESS);
      // How much farther a secret door is set back on each of its sides:
      // the one toward lesser coordinates, and the one toward greater.
      const doorNumber = secretTiles.get(key);
      const secretDoor =
        doorNumber === undefined ? null : secrets[doorNumber - 1];
      const extraNear =
        secretDoor && !secretDoor.fartherBeyond ? SECRET_DOOR_EXTRA_DEPTH : 0;
      const extraFar = secretDoor?.fartherBeyond ? SECRET_DOOR_EXTRA_DEPTH : 0;
      /** Adds a brick or a stone of this wall. */
      const place = (
        from: readonly [number, number],
        to: readonly [number, number],
        seed: number,
        course: number,
        depth: number,
        shape: Pick<Brick, 'whole' | 'turn' | 'taper' | 'lean' | 'material'>,
        secret = 0,
      ): void => {
        const inset = (WALL_THICKNESS * (1 - depth)) / 2;
        const near = setBack(seed, 1, SALT.nearFace);
        const far = setBack(seed, 1, SALT.farFace);
        const a0 =
          tileStart(acrossTile) + inset + near + (secret ? extraNear : 0);
        const a1 = tileEnd(acrossTile) - inset - far - (secret ? extraFar : 0);
        // Not so far that the mortar would close over a face.
        const sink = !secret
          ? 0
          : Math.min(
              SECRET_DOOR_DEPTH,
              CORE_INSET - SECRET_DOOR_PROUD - Math.max(near, far),
            );
        bricks.push({
          min: alongX ? [from[0], from[1], a0] : [a0, from[1], from[0]],
          max: alongX ? [to[0], to[1], a1] : [a1, to[1], to[0]],
          axis: alongX ? ALONG_X : ALONG_Z,
          course,
          spanStart,
          pattern: patternOrigin(spanStart, phase),
          decalPlus,
          decalMinus,
          shade: hash2(seed, SALT.shade),
          moss: hash2(seed, SALT.moss),
          ...shape,
          sink,
          secret,
          plug: false,
        });
      };
      for (let course = 0; course < COURSES; course++) {
        const seed = key * COURSES + course;
        // Which wall's brick runs through the post at each end.
        const before = through(tileX - stepX, tileY - stepY, course);
        const after = through(tileX + stepX, tileY + stepY, course);
        // Where the bricks of this course start and end, in half bricks
        // from the start of the cell; -1 and one past the end are the far
        // sides of the posts.
        const marks: number[] = [];
        if (((phase + course) & 1) === 0) {
          marks.push(before === (alongX ? East : South) ? -1 : 0);
          for (let at = 1; at < units; at += 2) {
            marks.push(at);
          }
          marks.push(after === (alongX ? West : North) ? units + 1 : units);
        } else {
          for (let at = 0; at <= units; at += 2) {
            marks.push(at);
          }
        }
        const bottom = edges[course + 1] + gap(seed, SALT.below, SALT.bed);
        const top = edges[course] - gap(seed, SALT.above, SALT.bed);
        const door =
          style === 0 && course >= COURSES - SECRET_DOOR_COURSES
            ? (secretTiles.get(key) ?? 0)
            : 0;
        /** The ends of the bricks on either side of the door's panel. */
        let holeFrom = -Infinity;
        let holeTo = Infinity;
        for (let index = 0; index + 1 < marks.length; index++) {
          const [fromMark, toMark] = [marks[index], marks[index + 1]];
          // Joints in the middle of the wall are not quite evenly spaced.
          const jitter = (mark: number, n: number): number =>
            mark <= 0 || mark >= units
              ? 0
              : centered(hash2(seed, n * SALT.jointStep + SALT.joint)) *
                JOINT_JITTER;
          const nominalFrom =
            spanStart + fromMark * WALL_THICKNESS + jitter(fromMark, index);
          const nominalTo =
            spanStart + toMark * WALL_THICKNESS + jitter(toMark, index + 1);
          const endGap = (mark: number, sign: number, n: number): number => {
            if (mark < 0 || mark > units) {
              // An end that runs through a post shows if nothing stands
              // past the post.
              return isOpen(tileX + sign * 2 * stepX, tileY + sign * 2 * stepY)
                ? setBack(seed, n, SALT.endFace)
                : gap(seed, n, SALT.endJoint);
            }
            // An end at a post through which a brick of a wall across
            // this one runs butts against the face of that brick: the
            // whole joint is on this side.
            const crossing = sign < 0 ? before : after;
            const butts =
              (mark === 0 || mark === units) &&
              crossing >= 0 &&
              (alongX ? DX[crossing] === 0 : DY[crossing] === 0);
            return gap(seed, n, SALT.endJoint) * (butts ? 2 : 1);
          };
          const from = nominalFrom + endGap(fromMark, -1, index);
          const to = nominalTo - endGap(toMark, 1, index + 1);
          const own = seed + index * SALT.brickStep;
          if (style === 0) {
            // The panel of a secret door: the bricks in the middle of the
            // wall, from the floor up.
            const middle = (fromMark + toMark) / 2 - units / 2;
            const inPanel = Math.abs(middle) <= SECRET_DOOR_HALF_WIDTH;
            place(
              [from, bottom],
              [to, top],
              own,
              course,
              1,
              // The tops and bottoms of the bricks around the hole that
              // the door leaves show once it is open.
              secretTiles.has(key) && !(inPanel && door !== 0)
                ? { ...whole, whole: true }
                : whole,
              inPanel ? door : 0,
            );
            if (door !== 0 && !inPanel) {
              if (middle < 0) {
                holeFrom = Math.max(holeFrom, to);
              } else {
                holeTo = Math.min(holeTo, from);
              }
            }
            continue;
          }
          const pieces = cutBrick(
            style,
            (from - spanStart) / CELL_SIZE,
            (to - spanStart) / CELL_SIZE,
            bottom,
            top,
          );
          pieces.forEach((piece, n) => {
            place(
              [spanStart + piece.from * CELL_SIZE, piece.bottom],
              [spanStart + piece.to * CELL_SIZE, piece.top],
              own + n * SALT.pieceStep,
              course,
              1,
              {
                ...whole,
                whole: true,
                lean: [piece.leanFrom * CELL_SIZE, piece.leanTo * CELL_SIZE],
              },
            );
          });
        }
        if (door !== 0) {
          // The hole runs up to the brick above it, and down to the floor.
          const row: HoleRow = {
            from: holeFrom,
            to: holeTo,
            bottom: course === COURSES - 1 ? 0 : edges[course + 1],
            top:
              course === COURSES - SECRET_DOOR_COURSES
                ? edges[course] + MORTAR_WIDTH / 2
                : edges[course],
          };
          holes.set(key, [...(holes.get(key) ?? []), row]);
          // The mortar behind the panel, which goes when the panel does.
          // It runs on behind the joints with the courses above and
          // below, where the hole is narrower there.
          const plugBottom = Math.max(0, row.bottom - MORTAR_WIDTH);
          const plugTop =
            course === COURSES - SECRET_DOOR_COURSES
              ? row.top
              : row.top + MORTAR_WIDTH;
          const along = [row.from + PLUG_GAP, row.to - PLUG_GAP];
          const across = [
            tileStart(acrossTile) + CORE_INSET + extraNear,
            tileEnd(acrossTile) - CORE_INSET - extraFar,
          ];
          bricks.push({
            min: alongX
              ? [along[0], plugBottom, across[0]]
              : [across[0], plugBottom, along[0]],
            max: alongX
              ? [along[1], plugTop, across[1]]
              : [across[1], plugTop, along[1]],
            axis: alongX ? ALONG_X : ALONG_Z,
            course,
            spanStart,
            pattern: patternOrigin(spanStart, phase),
            decalPlus: 0,
            decalMinus: 0,
            shade: 0,
            moss: 0,
            ...whole,
            sink: 0,
            secret: door,
            plug: true,
          });
        }
      }
      if (style === 0) {
        continue;
      }
      openingStones(style).forEach((stone, n) => {
        const at = spanStart + stone.u * CELL_SIZE;
        place(
          [at - stone.halfWidth, stone.h - stone.halfHeight],
          [at + stone.halfWidth, stone.h + stone.halfHeight],
          key * SALT.stoneStep + n,
          Math.min(COURSES - 1, Math.floor((1 - stone.h) * COURSES)),
          stone.depth,
          {
            whole: true,
            turn: stone.angle,
            taper: stone.taper,
            lean: [0, 0],
            material: stone.material,
          },
        );
      });
    }
  }
  return { bricks, phases, holes };
}
