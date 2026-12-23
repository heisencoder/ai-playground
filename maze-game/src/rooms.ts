import {
  cellIndex,
  DX,
  DY,
  East,
  hasWall,
  isShaft,
  opposite,
  South,
  type Cell,
  type Direction,
  type Maze,
} from './maze';
import { shuffle, type Rng } from './rng';
import { PERIOD, tileOfCell, tileStart, WALL_THICKNESS } from './world';

/**
 * Rooms of two by two cells. They are made after the maze is carved, where
 * a passage curves around the free end of a wall: that one wall is taken
 * out, and the four cells around its end become a room.
 */
export interface Room {
  /** The north-west cell of the four. */
  readonly x: number;
  readonly y: number;
  /** Whether a chandelier hangs in the middle of it. */
  readonly chandelier: boolean;
}

/** Cells along each side of a room. */
const ROOM_CELLS = 2;
/** Chance of a room where one fits. */
const ROOM_CHANCE = 0.15;
/** Share of the rooms that get a chandelier, where they are far enough apart. */
const CHANDELIER_SHARE = 0.5;
/**
 * Closest two chandeliers may be, in cells along either axis: at this
 * spacing their light, which reaches as far as a wall torch's, cannot
 * overlap.
 */
export const CHANDELIER_SPACING = 5;

/** The four cells of a room, or of the block where one may be made. */
export function roomCells({ x, y }: Cell): Cell[] {
  const cells: Cell[] = [];
  for (let row = 0; row < ROOM_CELLS; row++) {
    for (let column = 0; column < ROOM_CELLS; column++) {
      cells.push({ x: x + column, y: y + row });
    }
  }
  return cells;
}

/** The four sides that the cells of a room share with each other. */
function innerSides({ x, y }: Cell): (Cell & { dir: Direction })[] {
  return [
    { x, y, dir: East },
    { x, y, dir: South },
    { x: x + 1, y, dir: South },
    { x, y: y + 1, dir: East },
  ];
}

/**
 * Whether a passage curves through all four cells of a block around the
 * end of a single wall, so that taking out that wall makes a room.
 */
export function roomFits(maze: Maze, block: Cell): boolean {
  if (
    block.x < 0 ||
    block.y < 0 ||
    block.x + ROOM_CELLS > maze.width ||
    block.y + ROOM_CELLS > maze.height
  ) {
    return false;
  }
  const walls = innerSides(block).filter(({ x, y, dir }) =>
    hasWall(maze, x, y, dir),
  );
  return walls.length === 1;
}

/**
 * Chooses where rooms are made: at some of the places where one fits, with
 * nothing in any of its cells. `occupied` holds the indices of the cells
 * with something in them; stairways and the exit count as well. No two
 * rooms share a cell. About half of them get a chandelier.
 */
export function placeRooms(
  maze: Maze,
  rng: Rng,
  occupied: ReadonlySet<number>,
): Room[] {
  const taken = new Set(occupied);
  const isFree = ({ x, y }: Cell): boolean =>
    !taken.has(cellIndex(maze, x, y)) &&
    !isShaft(maze, x, y) &&
    !(x === maze.exit.x && y === maze.exit.y);
  const places: Cell[] = [];
  for (let y = 0; y + ROOM_CELLS <= maze.height; y++) {
    for (let x = 0; x + ROOM_CELLS <= maze.width; x++) {
      const cells = roomCells({ x, y });
      if (
        !roomFits(maze, { x, y }) ||
        !cells.every(isFree) ||
        rng() >= ROOM_CHANCE
      ) {
        continue;
      }
      places.push({ x, y });
      for (const cell of cells) {
        taken.add(cellIndex(maze, cell.x, cell.y));
      }
    }
  }
  const count = Math.floor(places.length * CHANDELIER_SHARE + rng());
  const hung: Cell[] = [];
  for (const place of shuffle(rng, [...places])) {
    const clear = hung.every(
      ({ x, y }) =>
        Math.max(Math.abs(x - place.x), Math.abs(y - place.y)) >=
        CHANDELIER_SPACING,
    );
    if (clear && hung.length < count) {
      hung.push(place);
    }
  }
  return places.map((place) => ({
    ...place,
    chandelier: hung.includes(place),
  }));
}

/** The maze with the wall inside each room taken out. */
export function openRooms(maze: Maze, rooms: readonly Room[]): Maze {
  const walls = Uint8Array.from(maze.walls);
  for (const room of rooms) {
    for (const { x, y, dir } of innerSides(room)) {
      walls[cellIndex(maze, x, y)] &= ~(1 << dir);
      walls[cellIndex(maze, x + DX[dir], y + DY[dir])] &= ~(1 << opposite(dir));
    }
  }
  return { ...maze, walls };
}

/** For each cell of a maze, the number of the room it is in, or -1. */
export function roomNumbers(maze: Maze, rooms: readonly Room[]): Int32Array {
  const numbers = new Int32Array(maze.width * maze.height).fill(-1);
  rooms.forEach((room, number) => {
    for (const { x, y } of roomCells(room)) {
      numbers[cellIndex(maze, x, y)] = number;
    }
  });
  return numbers;
}

/** World position of the middle of a room. */
export function roomCenter(room: Cell): { x: number; y: number } {
  // The middle of the post that the wall taken out ended at.
  const middle = (cell: number): number =>
    tileStart(tileOfCell(cell)) + PERIOD - WALL_THICKNESS / 2;
  return { x: middle(room.x), y: middle(room.y) };
}

/** The rooms that have a chandelier. */
export function chandelierRooms(rooms: readonly Room[]): Room[] {
  return rooms.filter((room) => room.chandelier);
}
