import { describe, expect, it } from 'vitest';
import { createGameFromMaze, step, type GameState } from './game';
import {
  cellIndex,
  DIRECTIONS,
  East,
  North,
  South,
  West,
  type Direction,
} from './maze';
import { buildMaze, type Opening } from './testing';
import { TORCH_START } from './torch';
import { createKnowledge, isEdgeSeen, reveal } from './visibility';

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
  for (let y = 0; y < state.maze.height; y++) {
    for (let x = 0; x < state.maze.width; x++) {
      if (state.seen.cells[cellIndex(state.maze, x, y)] !== 0) {
        cells.push(`${x},${y}`);
      }
    }
  }
  return cells.sort();
}

function seenSides(state: GameState, x: number, y: number): Direction[] {
  return DIRECTIONS.filter((dir) =>
    isEdgeSeen(state.maze, state.seen, x, y, dir),
  );
}

describe('reveal', () => {
  it('maps the corridor ahead up to the first wall', () => {
    const state = game();
    for (const cell of ['1,3', '1,2', '1,1']) {
      expect(seenCells(state)).toContain(cell);
    }
    // The wall that ends the corridor is in view; the cell behind it is not.
    expect(isEdgeSeen(state.maze, state.seen, 1, 1, North)).toBe(true);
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
    expect(isEdgeSeen(state.maze, state.seen, 1, 3, South)).toBe(false);
    // Facing west, the south wall is at the player's left side.
    step(state, 'turnLeft');
    expect(isEdgeSeen(state.maze, state.seen, 1, 3, South)).toBe(true);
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
    const seen = [...state.seen.cells].filter((value) => value !== 0);
    expect(seen).toHaveLength(TORCH_START + 1);
    const farthest = length - 1 - TORCH_START;
    expect(state.seen.cells[farthest]).toBe(1);
    expect(state.seen.cells[farthest - 1]).toBe(0);
    expect(isEdgeSeen(maze, state.seen, 0, farthest, North)).toBe(false);
    expect(isEdgeSeen(maze, state.seen, 0, farthest, East)).toBe(true);
  });

  it('maps only as far as the range it is given', () => {
    const state = game();
    const seen = createKnowledge(state.maze);
    reveal(state.maze, seen, state.pose, 1);
    expect(seen.cells[cellIndex(state.maze, 1, 2)]).toBe(1);
    expect(seen.cells[cellIndex(state.maze, 1, 1)]).toBe(0);
    // The side passage off the last cell in range is still looked into.
    expect(seen.cells[cellIndex(state.maze, 2, 2)]).toBe(1);
  });

  it('maps just the current cell with a range of 0', () => {
    const state = game();
    step(state, 'forward');
    const seen = createKnowledge(state.maze);
    reveal(state.maze, seen, state.pose, 0);
    expect([...seen.cells].filter((value) => value !== 0)).toHaveLength(1);
    expect(seen.cells[cellIndex(state.maze, 1, 2)]).toBe(1);
    const sides = DIRECTIONS.filter((dir) =>
      isEdgeSeen(state.maze, seen, 1, 2, dir),
    );
    expect(sides).toEqual([North, East, West]);
  });
});
