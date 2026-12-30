import { describe, expect, it } from 'vitest';
import { directionAngle, restingCamera } from './camera';
import { emptyDecor } from './decor';
import {
  createFloor,
  createGame,
  createGameFromFloors,
  type GameState,
} from './game';
import { MAP_COLORS, UNSEEN_COLORS } from './mapdraw';
import { East, North, South, West, type Direction } from './maze';
import {
  drawFloorMap,
  fullMapLayout,
  headingUpTurn,
  northMark,
  settleMapTurn,
} from './minimap';
import { buildMaze } from './testing';

describe('drawFloorMap', () => {
  /** The colors of everything drawn of a floor. */
  function colorsOn(state: GameState): Set<string> {
    const colors = new Set<string>();
    const nothing = (): void => undefined;
    const ctx = {
      strokeStyle: '',
      fillStyle: '',
      stroke: (): void => {
        colors.add(ctx.strokeStyle);
      },
      fill: (): void => {
        colors.add(ctx.fillStyle);
      },
      fillRect: (): void => {
        colors.add(ctx.fillStyle);
      },
      strokeRect: nothing,
      save: nothing,
      restore: nothing,
      translate: nothing,
      rotate: nothing,
      beginPath: nothing,
      closePath: nothing,
      moveTo: nothing,
      lineTo: nothing,
      rect: nothing,
      arc: nothing,
    };
    drawFloorMap(
      ctx as unknown as CanvasRenderingContext2D,
      state,
      0,
      10,
      restingCamera(state.pose),
    );
    return colors;
  }

  it('shows what was not seen in darker colors, once the map is found', () => {
    // The player starts at the west end, and a wall hides the rest.
    const maze = buildMaze(
      5,
      1,
      [
        [1, 0, East],
        [2, 0, East],
        [3, 0, East],
      ],
      { x: 0, y: 0 },
      { x: 3, y: 0 },
    );
    const chest = {
      x: 4,
      y: 0,
      dir: East,
      item: 'key',
      opened: false,
    } as const;
    const state = createGameFromFloors({ width: 5, height: 1, seed: 'x' }, [
      createFloor(
        maze,
        new Set([1]),
        [],
        emptyDecor(maze),
        [],
        [{ x: 0, y: 0, dir: East, fartherBeyond: true, found: false }],
        new Set(),
        [{ ...chest }],
      ),
    ]);
    expect(state.pose.dir).toBe(North);
    const { wall, exit, sapphire, chest: chestColor } = UNSEEN_COLORS;
    const before = colorsOn(state);
    expect(before.has(MAP_COLORS.wall)).toBe(true);
    for (const color of [wall, exit, sapphire, chestColor]) {
      expect(before.has(color)).toBe(false);
    }
    state.floors[0].hasMap = true;
    const after = colorsOn(state);
    for (const color of [wall, exit, sapphire, chestColor]) {
      expect(after.has(color)).toBe(true);
    }
    // The secret door stays a secret.
    expect(after.has(MAP_COLORS.secret)).toBe(false);
  });
});

describe('fullMapLayout', () => {
  const COLUMNS = 10;
  const ROWS = 8;

  it('centers one floor on the screen', () => {
    const { scale, origins } = fullMapLayout(1000, 600, 1, COLUMNS, ROWS);
    expect(origins).toHaveLength(1);
    expect(origins[0].x + (COLUMNS * scale) / 2).toBeCloseTo(500);
    expect(origins[0].y + (ROWS * scale) / 2).toBeCloseTo(300);
  });

  it('puts two floors side by side on a wide screen', () => {
    const { scale, origins } = fullMapLayout(1000, 600, 2, COLUMNS, ROWS);
    expect(origins[1].y).toBe(origins[0].y);
    expect(origins[1].x).toBeGreaterThanOrEqual(origins[0].x + COLUMNS * scale);
    expect(origins[1].x + COLUMNS * scale).toBeLessThanOrEqual(1000);
  });

  it('puts one above the other on a tall screen', () => {
    const { scale, origins } = fullMapLayout(600, 1000, 2, COLUMNS, ROWS);
    expect(origins[1].x).toBe(origins[0].x);
    expect(origins[1].y).toBeGreaterThanOrEqual(origins[0].y + ROWS * scale);
    expect(origins[1].y + ROWS * scale).toBeLessThanOrEqual(1000);
  });

  it('keeps the largest board inside the screen', () => {
    const { scale, origins } = fullMapLayout(1000, 600, 2, 40, 40);
    for (const origin of origins) {
      expect(origin.x).toBeGreaterThanOrEqual(0);
      expect(origin.y).toBeGreaterThanOrEqual(0);
      expect(origin.x + 40 * scale).toBeLessThanOrEqual(1000);
      expect(origin.y + 40 * scale).toBeLessThanOrEqual(600);
    }
  });
});

describe('northMark', () => {
  const REACH = 50;

  it.each<[string, Direction, number, number]>([
    ['north', North, 0, -REACH],
    ['east', East, -REACH, 0],
    ['south', South, 0, REACH],
    ['west', West, REACH, 0],
  ])('is on the right side for a player facing %s', (_name, dir, x, y) => {
    const mark = northMark(headingUpTurn(directionAngle(dir)), REACH);
    expect(mark.x).toBeCloseTo(x);
    expect(mark.y).toBeCloseTo(y);
  });

  it('follows the edge of the map part-way through a turn', () => {
    const halfway = (directionAngle(North) + directionAngle(East)) / 2;
    const mark = northMark(headingUpTurn(halfway), REACH);
    expect(mark.x).toBeCloseTo(-REACH);
    expect(mark.y).toBeCloseTo(-REACH);
  });
});

describe('settleMapTurn', () => {
  const game = (seed: string): GameState =>
    createGame({ width: 5, height: 5, seed });

  it('puts north at the top if the compass was found first', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      expect(settleMapTurn(game(seed), true)).toBe(0);
    }
  });

  it('is different from run to run without a compass', () => {
    const turns = new Set<number>();
    for (let run = 0; run < 40; run++) {
      turns.add(settleMapTurn(game(`run${run}`), false));
    }
    expect([...turns].sort()).toEqual([0, 1, 2, 3]);
  });

  it('stays the same once the compass is found', () => {
    for (let run = 0; run < 10; run++) {
      const state = game(`run${run}`);
      const turn = settleMapTurn(state, false);
      expect(settleMapTurn(state, true)).toBe(turn);
    }
  });
});
