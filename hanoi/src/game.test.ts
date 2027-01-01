import { describe, expect, it } from 'vitest';
import { clampLayers, fewestMoves, Game, MAX_LAYERS } from './game';

/** Moves `count` layers the shortest way. */
function solve(game: Game, count: number, from: number, to: number): void {
  if (count === 0) {
    return;
  }
  const spare = 3 - from - to;
  solve(game, count - 1, from, spare);
  expect(game.touch(from).type).toBe('lift');
  expect(game.touch(to).type).toBe('move');
  solve(game, count - 1, spare, to);
}

describe('Game', () => {
  it('starts with the whole cake on the first plate', () => {
    expect(new Game(5).plates).toEqual([[5, 4, 3, 2, 1], [], []]);
  });

  it('lifts on the first touch and moves on the second', () => {
    const game = new Game(3);
    expect(game.touch(0)).toEqual({ type: 'lift', layer: 1 });
    expect(game.lifted).toBe(0);
    expect(game.moves).toBe(0);
    expect(game.touch(2)).toEqual({ type: 'move', layer: 1 });
    expect(game.lifted).toBeNull();
    expect(game.moves).toBe(1);
    expect(game.plates).toEqual([[3, 2], [], [1]]);
  });

  it('ignores an empty plate when nothing is lifted', () => {
    const game = new Game(3);
    expect(game.touch(1)).toEqual({ type: 'none' });
    expect(game.lifted).toBeNull();
  });

  it('puts a layer back without counting a move', () => {
    const game = new Game(3);
    game.touch(0);
    expect(game.touch(0)).toEqual({ type: 'putBack', layer: 1 });
    expect(game.moves).toBe(0);
    expect(game.plates[0]).toEqual([3, 2, 1]);
  });

  it('refuses a larger layer on a smaller one and keeps it lifted', () => {
    const game = new Game(3);
    game.touch(0);
    game.touch(1);
    game.touch(0);
    expect(game.touch(1)).toEqual({ type: 'tooBig', layer: 2 });
    expect(game.lifted).toBe(0);
    expect(game.moves).toBe(1);
    expect(game.touch(2)).toEqual({ type: 'move', layer: 2 });
  });

  it.each([1, 2])('is won with the whole cake on plate %i', (to) => {
    const game = new Game(MAX_LAYERS);
    solve(game, MAX_LAYERS, 0, to);
    expect(game.won).toBe(true);
    expect(game.moves).toBe(fewestMoves(MAX_LAYERS));
    expect(game.touch(to)).toEqual({ type: 'none' });
  });

  it('keeps the number of layers in range', () => {
    expect([0, 5, 99].map(clampLayers)).toEqual([3, 5, 10]);
  });
});

describe('saving', () => {
  it('restores a game, with a lifted layer back on its plate', () => {
    const game = new Game(4);
    game.touch(0);
    game.touch(1);
    game.touch(0);
    const copy = Game.restore(JSON.parse(JSON.stringify(game.save())));
    expect(copy?.plates).toEqual([[4, 3, 2], [1], []]);
    expect(copy?.layers).toBe(4);
    expect(copy?.moves).toBe(1);
    expect(copy?.lifted).toBeNull();
  });

  it.each([
    null,
    'x',
    {},
    { plates: [[3, 2, 1], []], moves: 0 },
    { plates: [[1, 2, 3], [], []], moves: 0 },
    { plates: [[3, 2, 2], [], []], moves: 0 },
    { plates: [[4, 2, 1], [], []], moves: 0 },
    { plates: [[2, 1], [], []], moves: 0 },
    { plates: [[3, 2, 1], [], []], moves: -1 },
    { plates: [[3, 2, 1], [], [null]], moves: 0 },
  ])('refuses %j', (value) => {
    expect(Game.restore(value)).toBeNull();
  });
});
