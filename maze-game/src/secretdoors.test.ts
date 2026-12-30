import { describe, expect, it } from 'vitest';
import { createGame, type GameState } from './game';
import {
  cellIndex,
  DX,
  DY,
  East,
  hasWall,
  inBounds,
  isShaft,
  North,
  opposite,
  sideIndex,
  South,
  West,
  type Cell,
  type Maze,
} from './maze';
import { maxSecretDoors, secretDoorAt, type SecretDoor } from './secretdoors';
import { shortestPathLength } from './testing';

const SEEDS = Array.from({ length: 12 }, (_, index) => `secret${index}`);
const SIZE = 20;

function games(floors: number): GameState[] {
  return SEEDS.map((seed) =>
    createGame({ width: SIZE, height: SIZE, seed, floors }),
  );
}

/** The maze with its secret doors open. */
function opened(maze: Maze, doors: readonly SecretDoor[]): Maze {
  const walls = Uint8Array.from(maze.walls);
  for (const { x, y, dir } of doors) {
    walls[cellIndex(maze, x, y)] &= ~(1 << dir);
    walls[cellIndex(maze, x + DX[dir], y + DY[dir])] &= ~(1 << opposite(dir));
  }
  return { ...maze, walls };
}

describe('maxSecretDoors', () => {
  it('is the square root of the size, rounded down', () => {
    expect(maxSecretDoors(6)).toBe(2);
    expect(maxSecretDoors(16)).toBe(4);
    expect(maxSecretDoors(40)).toBe(6);
  });
});

describe('secretDoorAt', () => {
  const doors: SecretDoor[] = [
    { x: 1, y: 1, dir: East, fartherBeyond: false, found: false },
    { x: 3, y: 0, dir: South, fartherBeyond: false, found: false },
  ];

  it('finds a door from either side of its wall', () => {
    expect(secretDoorAt(doors, 1, 1, East)).toBe(0);
    expect(secretDoorAt(doors, 2, 1, West)).toBe(0);
    expect(secretDoorAt(doors, 3, 0, South)).toBe(1);
    expect(secretDoorAt(doors, 3, 1, North)).toBe(1);
  });

  it('finds none in any other wall', () => {
    expect(secretDoorAt(doors, 1, 1, South)).toBe(-1);
    expect(secretDoorAt(doors, 1, 1, West)).toBe(-1);
    expect(secretDoorAt(doors, 2, 1, East)).toBe(-1);
  });
});

describe('placeSecretDoors', () => {
  it('places some doors, and no more than the most on any floor', () => {
    for (const floors of [1, 2]) {
      const counts = games(floors).flatMap((state) =>
        state.floors.map((floor) => floor.secrets.length),
      );
      expect(Math.max(...counts)).toBeLessThanOrEqual(maxSecretDoors(SIZE));
      expect(counts.some((count) => count > 0)).toBe(true);
    }
  });

  it('gives the same doors for the same seed', () => {
    const [first] = games(2);
    const [again] = games(2);
    expect(again.floors.map((floor) => floor.secrets)).toEqual(
      first.floors.map((floor) => floor.secrets),
    );
  });

  it('puts doors only in plain walls between two cells', () => {
    for (const state of games(2)) {
      for (const { maze, decor, wallTorches, secrets } of state.floors) {
        for (const { x, y, dir } of secrets) {
          const toX = x + DX[dir];
          const toY = y + DY[dir];
          expect(inBounds(maze, toX, toY)).toBe(true);
          expect(hasWall(maze, x, y, dir)).toBe(true);
          expect(isShaft(maze, x, y) || isShaft(maze, toX, toY)).toBe(false);
          const faces = [
            { x, y, dir },
            { x: toX, y: toY, dir: opposite(dir) },
          ];
          for (const face of faces) {
            const side = sideIndex(maze, face.x, face.y, face.dir);
            expect(decor.walls[side]).toBe(0);
            expect(decor.grilles[side]).toBe(0);
            expect(
              wallTorches.some(
                (torch) =>
                  torch.x === face.x &&
                  torch.y === face.y &&
                  torch.dir === face.dir,
              ),
            ).toBe(false);
          }
        }
      }
    }
  });

  it('gives no cell two doors', () => {
    for (const state of games(1)) {
      const [{ maze, secrets }] = state.floors;
      const cells = secrets.flatMap(({ x, y, dir }) => [
        cellIndex(maze, x, y),
        cellIndex(maze, x + DX[dir], y + DY[dir]),
      ]);
      expect(new Set(cells).size).toBe(cells.length);
    }
  });

  it('leaves the way from the start to the exit as long as it was', () => {
    for (const state of games(1)) {
      const [{ maze, secrets }] = state.floors;
      expect(
        shortestPathLength(opened(maze, secrets), maze.start, maze.exit),
      ).toBe(shortestPathLength(maze, maze.start, maze.exit));
    }
  });

  it('notes which side of each door is further from the main path', () => {
    const sides = new Set<boolean>();
    for (const state of games(1)) {
      const [{ maze, secrets }] = state.floors;
      const stepsBetween = (from: Cell, to: Cell): number =>
        shortestPathLength(maze, from, to);
      const wayOut = stepsBetween(maze.start, maze.exit);
      const mainPath = Array.from({ length: SIZE * SIZE }, (_, index) => ({
        x: index % SIZE,
        y: Math.floor(index / SIZE),
      })).filter(
        (cell) =>
          stepsBetween(maze.start, cell) + stepsBetween(cell, maze.exit) ===
          wayOut,
      );
      const offPath = (cell: Cell): number =>
        Math.min(...mainPath.map((place) => stepsBetween(cell, place)));
      for (const { x, y, dir, fartherBeyond } of secrets) {
        const here = offPath({ x, y });
        const beyond = offPath({ x: x + DX[dir], y: y + DY[dir] });
        // A main path that goes through a room can go either way around
        // it, which changes a distance by a step or two.
        if (Math.abs(beyond - here) > 2) {
          expect(fartherBeyond).toBe(beyond > here);
          sides.add(fartherBeyond);
        }
      }
    }
    expect(sides.size).toBe(2);
  });

  it('saves a long walk with every door', () => {
    for (const state of games(1)) {
      const [{ maze, secrets }] = state.floors;
      for (const door of secrets) {
        // The walk around it, with all the other doors open.
        const others = opened(
          maze,
          secrets.filter((other) => other !== door),
        );
        const around = shortestPathLength(
          others,
          { x: door.x, y: door.y },
          { x: door.x + DX[door.dir], y: door.y + DY[door.dir] },
        );
        expect(around).toBeGreaterThanOrEqual(SIZE);
      }
    }
  });
});
