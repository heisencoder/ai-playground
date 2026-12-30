import { describe, expect, it } from 'vitest';
import { generateMaze } from './carve';
import type { WallSpot } from './decor';
import {
  cellsSeeingPortal,
  EndView,
  portalWindows,
  roomsWithoutDeadAreas,
  settleEnds,
} from './endview';
import { floorAfterMove } from './floors';
import { createGame, type FloorState, type GameState } from './game';
import {
  DX,
  DY,
  East,
  hasWall,
  isPlaced,
  North,
  NOWHERE,
  opposite,
  sideIndex,
  SIDES,
  South,
  West,
  type Direction,
  type Maze,
} from './maze';
import { createRng } from './rng';
import { openRooms, placeRooms } from './rooms';
import { buildMaze, type Opening } from './testing';
import { Walks } from './walks';

const walksOf = (mazes: readonly Maze[]): Walks => new Walks(mazes);

function viewOf({ floors, stairs }: GameState): EndView {
  const mazes = floors.map(({ maze }) => maze);
  return new EndView(
    mazes,
    new Walks(mazes, (x, y, floor) => floorAfterMove(stairs, x, y, floor)),
  );
}

/** The floor that has the exit. */
function exitFloor({ floors }: GameState): FloorState {
  return floors[floors.findIndex(({ maze }) => isPlaced(maze.exit))];
}

/** The cells marked in an array with one entry per cell, as "x,y". */
function marked(maze: Maze, cells: ArrayLike<number>): string[] {
  return Array.from(cells)
    .map((mark, cell) => ({ mark, cell }))
    .filter(({ mark }) => mark !== 0)
    .map(({ cell }) => `${cell % maze.width},${Math.floor(cell / maze.width)}`);
}

/** Bars in one wall, recorded from both sides. */
function bars(maze: Maze, x: number, y: number, dir: Direction): Uint8Array {
  const grilles = new Uint8Array(maze.width * maze.height * SIDES);
  grilles[sideIndex(maze, x, y, dir)] = 1;
  grilles[sideIndex(maze, x + DX[dir], y + DY[dir], opposite(dir))] = 1;
  return grilles;
}

/**
 * The exit is at the top of a hallway of three cells. The way out enters it
 * from the side, at the bottom. The two cells at the top right can only be
 * reached from the middle of the hallway.
 */
function hallway(): Maze {
  return buildMaze(
    2,
    4,
    [
      [0, 0, South],
      [0, 1, South],
      [0, 1, East],
      [1, 0, South],
      [0, 2, East],
      [1, 2, South],
      [0, 3, East],
    ],
    { x: 1, y: 3 },
    { x: 0, y: 0 },
  );
}

/** The exit is at the end of a passage that turns once. */
function corner(): Maze {
  return buildMaze(
    2,
    2,
    [
      [0, 0, East],
      [0, 0, South],
    ],
    { x: 0, y: 1 },
    { x: 1, y: 0 },
  );
}

describe('cellsSeeingPortal', () => {
  it('finds the cells in line with the portal, as far as the way is open', () => {
    const maze = hallway();
    expect(marked(maze, cellsSeeingPortal(maze))).toEqual([
      '0,0',
      '0,1',
      '0,2',
    ]);
  });

  it('sees through barred openings', () => {
    const maze = hallway();
    const seeing = cellsSeeingPortal(maze, bars(maze, 0, 2, South));
    expect(marked(maze, seeing)).toEqual(['0,0', '0,1', '0,2', '0,3']);
  });

  it('sees the portal at a slant, beside the exit and past a corner', () => {
    const maze = corner();
    expect(marked(maze, cellsSeeingPortal(maze))).toEqual([
      '0,0',
      '1,0',
      '0,1',
    ]);
  });

  it('finds none on a floor without the exit', () => {
    const maze = { ...hallway(), exit: NOWHERE };
    expect(marked(maze, cellsSeeingPortal(maze))).toEqual([]);
  });
});

describe('EndView', () => {
  it('finds what can only be reached from the hallway of the portal', () => {
    const maze = hallway();
    const view = new EndView([maze], walksOf([maze]));
    expect(marked(maze, view.dead)).toEqual(['1,0', '1,1']);
    expect(view.deadCount).toBe(2);
  });

  it('allows bars unless they put a side branch behind the view', () => {
    // The way out runs along the bottom and up the west side to the exit.
    const way: Opening[] = [
      [1, 2, West],
      [0, 1, South],
      [0, 0, South],
      [0, 0, East],
    ];
    const plain = buildMaze(
      3,
      3,
      [...way, [1, 1, South]],
      { x: 1, y: 2 },
      { x: 1, y: 0 },
    );
    const branch: Opening[] = [
      [1, 1, South],
      [1, 1, East],
    ];
    const branched = buildMaze(
      3,
      3,
      [...way, ...branch],
      { x: 1, y: 2 },
      { x: 1, y: 0 },
    );
    const allows = (maze: Maze): boolean =>
      new EndView([maze], walksOf([maze])).allowsGrilles(
        bars(maze, 1, 0, South),
      );
    expect(allows(plain)).toBe(true);
    expect(allows(branched)).toBe(false);
  });
});

describe('settleEnds', () => {
  it('closes a dead area off and opens it to the rest of the maze', () => {
    const carved = hallway();
    const { mazes, settled } = settleEnds(
      [carved],
      walksOf,
      { start: 7, exit: 0, others: [], off: 0, fits: true },
      createRng('settle'),
    );
    const [maze] = mazes;
    expect(settled).toBe(true);
    expect(hasWall(maze, 0, 1, East)).toBe(true);
    expect(hasWall(maze, 1, 1, South)).toBe(false);
    const walks = walksOf(mazes);
    expect(new EndView(mazes, walks).deadCount).toBe(0);
    expect([...walks.from(7)].every((steps) => steps >= 0)).toBe(true);
    // The way out has not changed, nor has the maze that was passed in.
    expect(walks.route(7, 0)).toEqual(walksOf([carved]).route(7, 0));
    expect(hasWall(carved, 0, 1, East)).toBe(false);
  });

  it('uses the next best start and exit where the first cannot be kept', () => {
    // From the cell below the exit, all the rest of the maze is dead.
    const carved = hallway();
    const { mazes, settled } = settleEnds(
      [carved],
      walksOf,
      {
        start: 2,
        exit: 0,
        others: [{ start: 7, exit: 0 }],
        off: 0,
        fits: true,
      },
      createRng('next'),
    );
    expect(settled).toBe(true);
    expect(mazes[0].start).toEqual({ x: 1, y: 3 });
  });

  it('leaves the maze as it was where nothing can be done', () => {
    const carved = hallway();
    const { mazes, settled } = settleEnds(
      [carved],
      walksOf,
      { start: 2, exit: 0, others: [], off: 0, fits: true },
      createRng('stuck'),
    );
    expect(settled).toBe(false);
    expect(mazes[0].walls).toEqual(carved.walls);
    expect(mazes[0].start).toEqual({ x: 0, y: 1 });
  });
});

describe('the end of a game', () => {
  const games = [
    [4, 1, 60],
    [5, 2, 60],
    [10, 1, 40],
    [10, 2, 40],
    [20, 2, 6],
  ].flatMap(([size, floors, count]) =>
    Array.from({ length: count }, (_, i) =>
      createGame({ width: size, height: size, floors, seed: `end${i}` }),
    ),
  );

  it('has no dead area, on any board', () => {
    for (const game of games) {
      expect(viewOf(game).deadCount).toBe(0);
    }
  });

  it('has none for the bars in its walls either', () => {
    for (const game of games) {
      const { decor } = exitFloor(game);
      expect(viewOf(game).allowsGrilles(decor.grilles)).toBe(true);
    }
  });

  it('has bars in every wall of the exit cell where they are allowed', () => {
    let windows = 0;
    for (const game of games) {
      const floor = exitFloor(game);
      const { maze, decor, wallTorches } = floor;
      for (const spot of portalWindows(maze, viewOf(game), wallTorches)) {
        const { x, y, dir } = spot;
        expect([South, East, West]).toContain(dir);
        expect(hasWall(maze, x, y, dir)).toBe(true);
        expect(decor.grilles[sideIndex(maze, x, y, dir)]).not.toBe(0);
        windows++;
      }
    }
    expect(windows / games.length).toBeGreaterThan(0.15);
  });
});

describe('portalWindows', () => {
  it('leaves a wall with a torch on either side of it whole', () => {
    const maze = corner();
    const view = new EndView([maze], walksOf([maze]));
    const south: WallSpot = { x: 1, y: 0, dir: South };
    expect(portalWindows(maze, view, [])).toEqual([south]);
    expect(portalWindows(maze, view, [south])).toEqual([]);
    expect(portalWindows(maze, view, [{ x: 1, y: 1, dir: North }])).toEqual([]);
  });
});

describe('roomsWithoutDeadAreas', () => {
  it('leaves out only the rooms that make a dead area', () => {
    let left = 0;
    let total = 0;
    for (let i = 0; i < 240; i++) {
      const maze = generateMaze(8, 8, createRng(`rooms${i}`));
      const rooms = placeRooms(maze, createRng(`rooms${i}`), new Set());
      const [kept] = roomsWithoutDeadAreas([maze], [rooms], walksOf);
      const opened = openRooms(maze, kept);
      expect(new EndView([opened], walksOf([opened])).deadCount).toBe(0);
      expect(rooms).toEqual(expect.arrayContaining([...kept]));
      total += rooms.length;
      left += rooms.length - kept.length;
    }
    expect(left).toBeGreaterThan(0);
    expect(left / total).toBeLessThan(0.2);
  });
});
