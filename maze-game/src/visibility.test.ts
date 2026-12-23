import { describe, expect, it } from 'vitest';
import { step, type GameState } from './game';
import {
  cellIndex,
  DIRECTIONS,
  East,
  North,
  South,
  West,
  type Direction,
} from './maze';
import { buildMaze, type Opening, createGameFromMaze } from './testing';
import { TORCH_START } from './torch';
import {
  createKnowledge,
  isBarred,
  isEdgeSeen,
  reveal,
  type Knowledge,
  type Sight,
} from './visibility';

const CONFIG = { width: 4, height: 4, seed: 'unused' };

/**
 * The player starts at S facing north. Dots are other cells.
 *
 *   .  .  .  .
 *   .__.  .  .      (0,1)-(1,1) open, (2,1)-(2,2) open
 *   .  .__.__.      (1,2)-(2,2)-(3,2) open
 *   .  S  .  .      corridor (1,3)-(1,2)-(1,1), wall north of (1,1)
 */
const OPENINGS: Opening[] = [
  [1, 3, North],
  [1, 2, North],
  [1, 2, East],
  [2, 2, East],
  [2, 2, North],
  [1, 1, West],
];

function game(): GameState {
  const maze = buildMaze(4, 4, OPENINGS, { x: 1, y: 3 }, { x: 3, y: 0 });
  return createGameFromMaze(CONFIG, maze, new Set());
}

function seenCells(state: GameState): string[] {
  const cells: string[] = [];
  for (let y = 0; y < state.floors[0].maze.height; y++) {
    for (let x = 0; x < state.floors[0].maze.width; x++) {
      if (
        state.floors[0].seen.cells[cellIndex(state.floors[0].maze, x, y)] !== 0
      ) {
        cells.push(`${x},${y}`);
      }
    }
  }
  return cells.sort();
}

function seenSides(state: GameState, x: number, y: number): Direction[] {
  return DIRECTIONS.filter((dir) =>
    isEdgeSeen(state.floors[0].maze, state.floors[0].seen, x, y, dir),
  );
}

/** No barred walls, and no light but the torch. */
const NOTHING_LIT: Sight = { grilles: new Uint8Array(0), lit: new Set() };

describe('reveal', () => {
  it('maps the corridor ahead up to the first wall', () => {
    const state = game();
    for (const cell of ['1,3', '1,2', '1,1']) {
      expect(seenCells(state)).toContain(cell);
    }
    // The wall that ends the corridor is in view; the cell behind it is not.
    expect(
      isEdgeSeen(state.floors[0].maze, state.floors[0].seen, 1, 1, North),
    ).toBe(true);
    expect(seenCells(state)).not.toContain('1,0');
  });

  it('maps both sides of every corridor cell', () => {
    const state = game();
    for (const y of [3, 2, 1]) {
      expect(seenSides(state, 1, y)).toEqual(
        expect.arrayContaining([East, West]),
      );
    }
  });

  it('maps exactly one cell into each side passage', () => {
    const state = game();
    expect(seenCells(state)).toEqual(['0,1', '1,1', '1,2', '1,3', '2,2']);
  });

  it('does not map walls of a side cell that are out of view', () => {
    const state = game();
    // Only the face pointing back at the player (plus the shared opening).
    expect(seenSides(state, 2, 2)).toEqual([North, West]);
    expect(seenSides(state, 0, 1)).toEqual([North, East]);
    // Cells never looked into have no mapped sides of their own.
    expect(seenSides(state, 3, 2)).toEqual([]);
    expect(seenSides(state, 3, 3)).toEqual([]);
    expect(seenSides(state, 0, 0)).toEqual([South]);
  });

  it('does not map the wall behind the player until they turn', () => {
    const state = game();
    expect(
      isEdgeSeen(state.floors[0].maze, state.floors[0].seen, 1, 3, South),
    ).toBe(false);
    // Facing west, the south wall is at the player's left side.
    step(state, 'turnLeft');
    expect(
      isEdgeSeen(state.floors[0].maze, state.floors[0].seen, 1, 3, South),
    ).toBe(true);
  });

  it('keeps what was seen and adds to it after moving', () => {
    const state = game();
    step(state, 'forward');
    step(state, 'turnRight');
    // Now at (1,2) facing east down the side passage.
    expect(seenCells(state)).toEqual(
      expect.arrayContaining(['0,1', '1,3', '2,2', '3,2', '2,1']),
    );
    expect(seenSides(state, 3, 2)).toEqual(
      expect.arrayContaining([North, East, South]),
    );
    // One cell up the side passage at (2,1): its east face is newly in view.
    // Its west side was already mapped from the first corridor; its north
    // side has never been in view.
    expect(seenSides(state, 2, 1)).toEqual([East, South, West]);
  });

  it('stops at the reach of the torch', () => {
    const length = TORCH_START + 4;
    const openings: Opening[] = [];
    for (let y = 1; y < length; y++) {
      openings.push([0, y, North]);
    }
    const maze = buildMaze(
      1,
      length,
      openings,
      { x: 0, y: length - 1 },
      { x: 0, y: 0 },
    );
    const state = createGameFromMaze(
      { width: 1, height: length, seed: 'unused' },
      maze,
      new Set(),
    );
    const seen = [...state.floors[0].seen.cells].filter((value) => value !== 0);
    // And the cell of the exit at the far end, lit by the portal.
    expect(seen).toHaveLength(TORCH_START + 2);
    expect(state.floors[0].seen.cells[0]).toBe(1);
    const farthest = length - 1 - TORCH_START;
    expect(state.floors[0].seen.cells[farthest]).toBe(1);
    expect(state.floors[0].seen.cells[farthest - 1]).toBe(0);
    expect(isEdgeSeen(maze, state.floors[0].seen, 0, farthest, North)).toBe(
      false,
    );
    expect(isEdgeSeen(maze, state.floors[0].seen, 0, farthest, East)).toBe(
      true,
    );
  });

  it('maps only as far as the range it is given', () => {
    const state = game();
    const seen = createKnowledge(state.floors[0].maze);
    reveal(state.floors[0].maze, seen, state.pose, 1, NOTHING_LIT);
    expect(seen.cells[cellIndex(state.floors[0].maze, 1, 2)]).toBe(1);
    expect(seen.cells[cellIndex(state.floors[0].maze, 1, 1)]).toBe(0);
    // The side passage off the last cell in range is still looked into.
    expect(seen.cells[cellIndex(state.floors[0].maze, 2, 2)]).toBe(1);
  });

  it('maps just the current cell with a range of 0', () => {
    const state = game();
    step(state, 'forward');
    const seen = createKnowledge(state.floors[0].maze);
    reveal(state.floors[0].maze, seen, state.pose, 0, NOTHING_LIT);
    expect([...seen.cells].filter((value) => value !== 0)).toHaveLength(1);
    expect(seen.cells[cellIndex(state.floors[0].maze, 1, 2)]).toBe(1);
    const sides = DIRECTIONS.filter((dir) =>
      isEdgeSeen(state.floors[0].maze, seen, 1, 2, dir),
    );
    expect(sides).toEqual([North, East, West]);
  });
});

describe('reveal with barred openings and lights', () => {
  /**
   * A corridor of five cells running north from the start S, with a wall
   * across it, and a room to the east of the start behind another wall:
   *
   *   E  .      (0,0), the exit above it
   *   .  .      (0,1)
   *   =         wall between (0,1) and (0,2)
   *   .  .      (0,2), open to (1,2)
   *   .  .      (0,3)
   *   S | .     (0,4), wall to (1,4), which is open to (1,3)
   */
  const maze = buildMaze(
    2,
    5,
    [
      [0, 4, North],
      [0, 3, North],
      [0, 2, East],
      [0, 1, North],
      [1, 4, North],
    ],
    { x: 0, y: 4 },
    { x: 0, y: 0 },
  );
  const pose = { x: 0, y: 4, dir: North } as const;
  const at = (x: number, y: number): number => cellIndex(maze, x, y);
  const sight = (
    bars: readonly (readonly [number, number, Direction])[],
    lit: readonly number[] = [],
  ): Sight => {
    const grilles = new Uint8Array(maze.width * maze.height * 4);
    for (const [x, y, dir] of bars) {
      grilles[at(x, y) * 4 + dir] = 1;
    }
    return { grilles, lit: new Set(lit) };
  };
  const look = (range: number, with_: Sight = sight([])): Knowledge => {
    const seen = createKnowledge(maze);
    reveal(maze, seen, pose, range, with_);
    return seen;
  };

  it('stops at a wall, and sees nothing through it', () => {
    const seen = look(8, sight([], [at(0, 1)]));
    expect(seen.cells[at(0, 2)]).toBe(1);
    expect(seen.cells[at(0, 1)]).toBe(0);
    expect(seen.features[at(0, 1)]).toBe(0);
    expect(isEdgeSeen(maze, seen, 0, 2, North)).toBe(true);
  });

  it('sees on along the corridor through a barred opening ahead', () => {
    const bars = sight([
      [0, 2, North],
      [0, 1, South],
    ]);
    expect(isBarred(maze, bars.grilles, 0, 2, North)).toBe(true);
    expect(isBarred(maze, bars.grilles, 0, 2, East)).toBe(false);
    const seen = look(8, bars);
    expect(seen.cells[at(0, 1)]).toBe(1);
    expect(seen.cells[at(0, 0)]).toBe(1);
    expect(isEdgeSeen(maze, seen, 0, 2, North)).toBe(true);
    // Not around the corner behind the bars.
    expect(seen.cells[at(1, 1)]).toBe(0);
    expect(seen.cells[at(1, 0)]).toBe(0);
  });

  it('sees the cell right behind a barred opening beside the corridor', () => {
    const seen = look(
      8,
      sight([
        [0, 4, East],
        [1, 4, West],
      ]),
    );
    expect(seen.cells[at(1, 4)]).toBe(1);
    expect(seen.features[at(1, 4)]).toBe(1);
    // Only that cell: not the one beyond it, off on a diagonal.
    expect(look(8).cells[at(1, 4)]).toBe(0);
    expect(seen.cells[at(1, 3)]).toBe(0);
  });

  it('maps a lit cell farther along than the torch reaches', () => {
    const seen = look(1, sight([], [at(0, 2)]));
    // The torch lights the floor for one cell ahead only.
    expect(seen.cells[at(0, 3)]).toBe(1);
    // The lit cell beyond is mapped: floor, sides and far end.
    expect(seen.cells[at(0, 2)]).toBe(1);
    expect(seen.features[at(0, 2)]).toBe(1);
    expect(isEdgeSeen(maze, seen, 0, 2, North)).toBe(true);
    expect(isEdgeSeen(maze, seen, 0, 2, West)).toBe(true);
    expect(isEdgeSeen(maze, seen, 0, 2, East)).toBe(true);
    // Not the dark cell beside it.
    expect(seen.cells[at(1, 2)]).toBe(0);
    expect(seen.features[at(1, 2)]).toBe(0);
    // And nothing where there is no light.
    expect(look(1, sight([])).cells[at(0, 2)]).toBe(0);
    expect(look(1).features[at(0, 2)]).toBe(0);
  });

  it('maps a lit cell beside a lit cell, but no farther', () => {
    const seen = look(1, sight([], [at(0, 2), at(1, 2), at(1, 1)]));
    expect(seen.cells[at(1, 2)]).toBe(1);
    expect(isEdgeSeen(maze, seen, 1, 2, North)).toBe(true);
    // Off on a diagonal, though it is lit.
    expect(seen.cells[at(1, 1)]).toBe(0);
  });

  it('leaves the dark cells before a lit one unmapped', () => {
    const seen = look(0, sight([], [at(0, 2)]));
    expect(seen.cells[at(0, 3)]).toBe(0);
    expect(seen.cells[at(0, 2)]).toBe(1);
    expect(isEdgeSeen(maze, seen, 0, 3, West)).toBe(false);
  });

  it('maps the lit end of a hallway with the walls beside it', () => {
    // The last cell the torch reaches is the end of the hallway, and a
    // wall torch there lights it and the cells next to it.
    const lit = sight([], [at(0, 2), at(0, 3), at(1, 2)]);
    const seen = look(2, lit);
    expect(isEdgeSeen(maze, seen, 0, 2, West)).toBe(true);
    expect(isEdgeSeen(maze, seen, 1, 2, North)).toBe(true);
    expect(isEdgeSeen(maze, seen, 0, 2, North)).toBe(true);
    // Without the wall torch the end stays in the dark.
    expect(isEdgeSeen(maze, look(2, sight([])), 0, 2, North)).toBe(false);
  });

  it('sees a light through bars beyond the reach of the torch', () => {
    const seen = look(
      1,
      sight(
        [
          [0, 2, North],
          [0, 1, South],
        ],
        [at(0, 1)],
      ),
    );
    expect(seen.features[at(0, 1)]).toBe(1);
    expect(seen.cells[at(0, 1)]).toBe(1);
    expect(seen.cells[at(0, 2)]).toBe(0);
  });

  it('sees the glow of the exit at the end of the corridor', () => {
    const bars = sight([
      [0, 2, North],
      [0, 1, South],
    ]);
    expect(isEdgeSeen(maze, look(1, bars), 0, 0, North)).toBe(true);
    expect(isEdgeSeen(maze, look(1, sight([])), 0, 0, North)).toBe(false);
  });

  it('counts the cells of gems and those around wall torches as lit', () => {
    const config = { width: 2, height: 5, seed: 'unused' };
    const withGem = createGameFromMaze(config, maze, new Set([at(0, 0)]));
    // Behind the wall across the corridor.
    expect(withGem.floors[0].seen.features[at(0, 0)]).toBe(0);
    const torches = [{ x: 0, y: 2, dir: West }] as const;
    const state = createGameFromMaze(config, maze, new Set(), torches);
    state.torch = 0;
    step(state, 'turnLeft');
    step(state, 'turnRight');
    // Dark right ahead, but the torch's cell and the one before it show.
    expect(state.floors[0].seen.cells[at(0, 3)]).toBe(1);
    expect(state.floors[0].seen.cells[at(0, 2)]).toBe(1);
    expect(isEdgeSeen(maze, state.floors[0].seen, 0, 2, North)).toBe(true);
    expect(state.floors[0].seen.cells[at(1, 2)]).toBe(1);
  });
});
