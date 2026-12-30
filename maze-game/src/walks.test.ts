import { describe, expect, it } from 'vitest';
import { East } from './maze';
import { buildMaze } from './testing';
import { Walks } from './walks';

describe('Walks', () => {
  const maze = buildMaze(
    3,
    1,
    [
      [0, 0, East],
      [1, 0, East],
    ],
    { x: 0, y: 0 },
    { x: 2, y: 0 },
  );

  it('finds the route between two places, both included', () => {
    const walks = new Walks([maze]);
    expect(walks.route(0, 2)).toEqual([0, 1, 2]);
    expect(walks.route(1, 1)).toEqual([1]);
    expect(walks.nextTo(1).sort()).toEqual([0, 2]);
  });

  it('measures from the nearest of several places', () => {
    const walks = new Walks([maze]);
    expect([...walks.fromNearest([0, 2])]).toEqual([0, 1, 0]);
    expect([...walks.fromNearest([])]).toEqual([-1, -1, -1]);
  });

  it('finds no route where there is none', () => {
    const closed = buildMaze(2, 1, [], { x: 0, y: 0 }, { x: 1, y: 0 });
    expect(new Walks([closed]).route(0, 1)).toEqual([]);
  });

  it('finds dead ends', () => {
    expect(new Walks([maze]).deadEnds()).toEqual([0, 2]);
  });

  it('numbers the places of all floors', () => {
    const walks = new Walks([maze, maze]);
    const place = walks.place(1, 2, 0);
    expect(walks.floorAt(place)).toBe(1);
    expect(walks.cellAt(place)).toEqual({ x: 2, y: 0 });
  });
});
