import { decorIndex, type Decor } from './decor';
import { DOOR_FRAME_WIDTH, doorOpening, EXIT_DOOR_STYLE } from './doorframe';
import {
  DX,
  DY,
  East,
  inBounds,
  North,
  South,
  West,
  type Direction,
  type Maze,
} from './maze';
import { COURSES, courseEdges, hash2, MORTAR_WIDTH } from './textures';
import {
  CELL_SIZE,
  TILE_EXIT,
  TILE_OPEN,
  TILE_WALL,
  tileEnd,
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
/** A piece of brick cut to fit beside a doorway is at least this long. */
const MIN_CUT = 0.04;
/** Places along a brick where a doorway's frame is looked for. */
const CUT_SAMPLES = 16;

/** A brick's wall runs along x, or along z, or it is the filling of a post. */
export const ALONG_X = 0;
export const ALONG_Z = 1;
export const POST = 2;

/** One brick: a box with its edges along the axes of the world. */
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
}

export interface BrickWork {
  readonly bricks: readonly Brick[];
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
  const side = ((facing + 2) % 4) as Direction;
  return decor.walls[decorIndex(maze, cellX, cellY, side)];
}

/**
 * The style of the doorway in the opening at a tile, or 0 if the tile is
 * not an opening with a doorway. The exit has one.
 */
export function doorwayStyle(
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
  if (tile !== TILE_OPEN) {
    return 0;
  }
  if ((tileX & 1) === 0 && (tileY & 1) === 1) {
    const x = tileX / 2 - 1;
    const y = (tileY - 1) / 2;
    return inBounds(maze, x, y) ? decor.doors[decorIndex(maze, x, y, East)] : 0;
  }
  if ((tileX & 1) === 1 && (tileY & 1) === 0) {
    const x = (tileX - 1) / 2;
    const y = tileY / 2 - 1;
    return inBounds(maze, x, y)
      ? decor.doors[decorIndex(maze, x, y, South)]
      : 0;
  }
  return 0;
}

/**
 * Height of the top of a doorway's frame at position `u` (0..1) across
 * its opening: the frame reaches one frame width from the open part.
 */
export function doorFrameTop(style: number, u: number): number {
  const STEP = 0.01;
  let top = 0;
  for (
    let at = Math.max(0, u - DOOR_FRAME_WIDTH);
    at <= Math.min(1, u + DOOR_FRAME_WIDTH) + 1e-9;
    at += STEP
  ) {
    const open = doorOpening(style, at);
    if (open <= 0) {
      continue;
    }
    const reach = Math.sqrt(
      Math.max(0, DOOR_FRAME_WIDTH * DOOR_FRAME_WIDTH - (at - u) * (at - u)),
    );
    top = Math.max(top, open + reach);
  }
  return top;
}

const ARMS: readonly Direction[] = [West, East, North, South];

/**
 * Where the crack images, which are drawn over a plain bond, start along a
 * wall whose cell starts at `spanStart`, so that their joints fall on the
 * wall's joints.
 */
export function patternOrigin(spanStart: number, phase: number): number {
  return spanStart - (1 - phase) * WALL_THICKNESS;
}

/** Lays every brick of the maze's walls. */
export function layBricks(maze: Maze, map: TileMap, decor: Decor): BrickWork {
  const { width, height, tiles } = map;
  const isWall = (x: number, y: number): boolean =>
    x >= 0 &&
    y >= 0 &&
    x < width &&
    y < height &&
    tiles[y * width + x] === TILE_WALL;
  const isSegment = (x: number, y: number): boolean =>
    ((x + y) & 1) === 1 && isWall(x, y);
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
    half + (hash2(a * 7 + c, b * 13 + c * 3) - 0.5) * MORTAR_JITTER;
  /** How far a face that shows is set back from the face of the wall. */
  const setBack = (a: number, b: number, c: number): number =>
    hash2(a * 5 + c * 11, b * 3 + c) * FACE_JITTER;
  const isOpen = (x: number, y: number): boolean => !isWall(x, y);

  for (let tileY = 0; tileY < height; tileY++) {
    for (let tileX = 0; tileX < width; tileX++) {
      const key = tileY * width + tileX;
      const post = (tileX & 1) === 0 && (tileY & 1) === 0;
      if (post) {
        // Courses that no wall's brick runs through get half a brick.
        for (let course = 0; course < COURSES; course++) {
          if (through(tileX, tileY, course) >= 0) {
            continue;
          }
          const seed = key * COURSES + course;
          const side = (dx: number, dy: number, n: number): number =>
            isOpen(tileX + dx, tileY + dy)
              ? setBack(seed, n, 1)
              : gap(seed, n, 2);
          bricks.push({
            min: [
              tileStart(tileX) + side(-1, 0, 0),
              edges[course + 1] + gap(seed, 4, 3),
              tileStart(tileY) + side(0, -1, 1),
            ],
            max: [
              tileEnd(tileX) - side(1, 0, 2),
              edges[course] - gap(seed, 5, 3),
              tileEnd(tileY) - side(0, 1, 3),
            ],
            axis: POST,
            course,
            spanStart: 0,
            pattern: 0,
            decalPlus: 0,
            decalMinus: 0,
            shade: hash2(seed, 91),
            moss: hash2(seed, 57),
          });
        }
        continue;
      }
      if (((tileX + tileY) & 1) === 0) {
        continue;
      }
      const wall = tiles[key] === TILE_WALL;
      const style = wall ? 0 : doorwayStyle(maze, map, decor, tileX, tileY);
      if (!wall && style === 0) {
        continue;
      }
      const alongX = (tileX & 1) === 1;
      const stepX = alongX ? 1 : 0;
      const stepY = alongX ? 0 : 1;
      const spanStart = tileStart(alongX ? tileX : tileY);
      const acrossTile = alongX ? tileY : tileX;
      const phase = wall ? phases[key] : 1;
      const plus = alongX ? South : East;
      const minus = alongX ? North : West;
      const decalPlus = wall ? faceDecal(maze, decor, tileX, tileY, plus) : 0;
      const decalMinus = wall ? faceDecal(maze, decor, tileX, tileY, minus) : 0;
      const units = Math.round(CELL_SIZE / WALL_THICKNESS);
      for (let course = 0; course < COURSES; course++) {
        const seed = key * COURSES + course;
        // Where the bricks of this course start and end, in half bricks
        // from the start of the cell; -1 and one past the end are the far
        // sides of the posts.
        const marks: number[] = [];
        if (wall && ((phase + course) & 1) === 0) {
          const first =
            through(tileX - stepX, tileY - stepY, course) ===
            (alongX ? East : South);
          const last =
            through(tileX + stepX, tileY + stepY, course) ===
            (alongX ? West : North);
          marks.push(first ? -1 : 0);
          for (let at = 1; at < units; at += 2) {
            marks.push(at);
          }
          marks.push(last ? units + 1 : units);
        } else {
          for (let at = 0; at <= units; at += 2) {
            marks.push(at);
          }
        }
        const bottom = edges[course + 1] + gap(seed, 4, 3);
        const top = edges[course] - gap(seed, 5, 3);
        const add = (from: number, to: number, index: number): void => {
          const low = setBack(seed, index, 4);
          const high = setBack(seed, index, 5);
          const a0 = tileStart(acrossTile) + low;
          const a1 = tileEnd(acrossTile) - high;
          bricks.push({
            min: alongX ? [from, bottom, a0] : [a0, bottom, from],
            max: alongX ? [to, top, a1] : [a1, top, to],
            axis: alongX ? ALONG_X : ALONG_Z,
            course,
            spanStart,
            pattern: patternOrigin(spanStart, phase),
            decalPlus,
            decalMinus,
            shade: hash2(seed + index * 31, 91),
            moss: hash2(seed + index * 31, 57),
          });
        };
        for (let index = 0; index + 1 < marks.length; index++) {
          const [fromMark, toMark] = [marks[index], marks[index + 1]];
          // Joints in the middle of the wall are not quite evenly spaced.
          const jitter = (mark: number, n: number): number =>
            mark <= 0 || mark >= units
              ? 0
              : (hash2(seed, n * 17 + 5) - 0.5) * JOINT_JITTER;
          const nominalFrom =
            spanStart + fromMark * WALL_THICKNESS + jitter(fromMark, index);
          const nominalTo =
            spanStart + toMark * WALL_THICKNESS + jitter(toMark, index + 1);
          // An end that runs through a post shows if nothing stands past
          // the post; any other end has mortar against it.
          const endGap = (mark: number, sign: number, n: number): number =>
            (mark < 0 || mark > units) &&
            isOpen(tileX + sign * 2 * stepX, tileY + sign * 2 * stepY)
              ? setBack(seed, n, 6)
              : gap(seed, n, 7);
          const from = nominalFrom + endGap(fromMark, -1, index);
          const to = nominalTo - endGap(toMark, 1, index + 1);
          if (style === 0) {
            add(from, to, index);
            continue;
          }
          // Beside and above a doorway: keep the lengths of the brick that
          // are clear of the frame for the brick's whole height.
          let runStart = -1;
          for (let sample = 0; sample <= CUT_SAMPLES + 1; sample++) {
            const at = from + ((to - from) * sample) / CUT_SAMPLES;
            const clear =
              sample <= CUT_SAMPLES &&
              doorFrameTop(style, (at - spanStart) / CELL_SIZE) <=
                bottom - half;
            if (clear && runStart < 0) {
              runStart = sample;
            } else if (!clear && runStart >= 0) {
              const cutFrom = from + ((to - from) * runStart) / CUT_SAMPLES;
              const cutTo = from + ((to - from) * (sample - 1)) / CUT_SAMPLES;
              if (cutTo - cutFrom >= MIN_CUT) {
                add(cutFrom, cutTo, index * 4 + runStart);
              }
              runStart = -1;
            }
          }
        }
      }
    }
  }
  return { bricks, phases };
}
