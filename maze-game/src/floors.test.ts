import { describe, expect, it } from 'vitest';
import { openingTop, TALL_DOOR_STYLES } from './doorframe';
import {
  FLOOR_DROP,
  FLOOR_THICKNESS,
  floorAfterMove,
  footingAt,
  generateBuilding,
  LOWER,
  lowerLanding,
  regionsOf,
  STAIR_CELLS,
  stairAt,
  stairCell,
  stairCountFor,
  stairRun,
  stairsInView,
  UPPER,
  type Building,
} from './floors';
import { createGame, floorOf, step, type Action } from './game';
import {
  DIRECTIONS,
  DX,
  DY,
  hasWall,
  isExitMove,
  isPlaced,
  isShaft,
  opposite,
  rotate,
} from './maze';
import { createRng } from './rng';
import { cellCenter } from './world';

const SIZES = [4, 5, 6, 10, 16];

function build(size: number, seed: string): Building {
  return generateBuilding(size, size, createRng(seed));
}

/** Steps from the start to every place that can be reached. */
function distances(building: Building): Map<string, number> {
  const startFloor = building.floors.findIndex((maze) => isPlaced(maze.start));
  const { start } = building.floors[startFloor];
  const key = (floor: number, x: number, y: number): string =>
    `${floor}:${x},${y}`;
  const found = new Map([[key(startFloor, start.x, start.y), 0]]);
  const queue = [{ floor: startFloor, x: start.x, y: start.y }];
  for (const { floor, x, y } of queue) {
    const maze = building.floors[floor];
    for (const dir of DIRECTIONS) {
      if (hasWall(maze, x, y, dir)) {
        continue;
      }
      const nx = x + DX[dir];
      const ny = y + DY[dir];
      const next = floorAfterMove(building.stairs, nx, ny, floor);
      if (!found.has(key(next, nx, ny))) {
        found.set(key(next, nx, ny), (found.get(key(floor, x, y)) ?? 0) + 1);
        queue.push({ floor: next, x: nx, y: ny });
      }
    }
  }
  return found;
}

describe('generateBuilding', () => {
  it('rejects boards too small for a stairway', () => {
    expect(() => build(3, 'small')).toThrow(RangeError);
  });

  it('has at least one stairway, about a quarter of the size on average', () => {
    let total = 0;
    const runs = 40;
    for (let i = 0; i < runs; i++) {
      const { stairs } = build(10, `count${i}`);
      expect(stairs.length).toBeGreaterThanOrEqual(1);
      total += stairs.length;
    }
    expect(total / runs).toBeGreaterThan(2);
    expect(total / runs).toBeLessThan(3);
    expect(stairCountFor(4, 4, () => 0)).toBe(1);
  });

  it('gives each stairway two cells of its own and a landing at each end', () => {
    for (const size of SIZES) {
      const { floors, stairs } = build(size, `fit${size}`);
      const used = new Set<string>();
      for (const stair of stairs) {
        for (let cell = 0; cell <= STAIR_CELLS + 1; cell++) {
          const { x, y } = stairCell(stair, cell);
          expect(x >= 0 && y >= 0 && x < size && y < size).toBe(true);
          expect(used.has(`${x},${y}`)).toBe(false);
          used.add(`${x},${y}`);
          const inStairs = cell >= 1 && cell <= STAIR_CELLS;
          for (const maze of floors) {
            expect(isShaft(maze, x, y)).toBe(inStairs);
          }
        }
      }
    }
  });

  it('walls a stairway in, but for its way in on each floor', () => {
    for (const size of SIZES) {
      const { floors, stairs } = build(size, `walls${size}`);
      for (const stair of stairs) {
        const back = opposite(stair.dir);
        const first = stairCell(stair, 1);
        const last = stairCell(stair, STAIR_CELLS);
        for (const floor of [UPPER, LOWER]) {
          const maze = floors[floor];
          for (const cell of [first, last]) {
            for (const turn of [-1, 1]) {
              expect(
                hasWall(maze, cell.x, cell.y, rotate(stair.dir, turn)),
              ).toBe(true);
            }
          }
          expect(hasWall(maze, first.x, first.y, stair.dir)).toBe(false);
          expect(hasWall(maze, first.x, first.y, back)).toBe(floor !== UPPER);
          expect(hasWall(maze, last.x, last.y, stair.dir)).toBe(
            floor !== LOWER,
          );
        }
      }
    }
  });

  it.each([Infinity, 6, 1])(
    'is one maze, with passages of at most %d cells: every cell can be reached, by one route only',
    (maxPath) => {
      for (const size of SIZES) {
        const building = generateBuilding(
          size,
          size,
          createRng(`tree${size}`),
          maxPath,
        );
        const reached = distances(building);
        const cells = size * size - building.stairs.length * STAIR_CELLS;
        // Each stairway cell is stood on from one floor only.
        expect(reached.size).toBe(cells * 2 + building.stairs.length * 2);
        // A tree has one passage fewer than it has places.
        let passages = 0;
        building.floors.forEach((maze, floor) => {
          for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
              for (const dir of [1, 2] as const) {
                const open = !hasWall(maze, x, y, dir);
                // The cells of a stairway are counted on the lower floor.
                const both =
                  isShaft(maze, x, y) &&
                  isShaft(maze, x + DX[dir], y + DY[dir]);
                if (open && !(both && floor === UPPER)) {
                  passages++;
                }
              }
            }
          }
        });
        expect(passages).toBe(reached.size - 1);
      }
    },
  );

  it('puts the start and the exit where the way out needs a stairway', () => {
    const startFloors = new Set<number>();
    const exitFloors = new Set<number>();
    let sameFloor = 0;
    for (let i = 0; i < 60; i++) {
      const building = build(8, `ends${i}`);
      const regions = regionsOf(building);
      const startFloor = building.floors.findIndex((m) => isPlaced(m.start));
      const exitFloor = building.floors.findIndex((m) => isPlaced(m.exit));
      expect(building.floors.filter((m) => isPlaced(m.start))).toHaveLength(1);
      expect(building.floors.filter((m) => isPlaced(m.exit))).toHaveLength(1);
      const { start } = building.floors[startFloor];
      const { exit } = building.floors[exitFloor];
      expect(start.y).toBe(7);
      expect(exit.y).toBe(0);
      expect(regions[startFloor * 64 + start.y * 8 + start.x]).not.toBe(
        regions[exitFloor * 64 + exit.x],
      );
      startFloors.add(startFloor);
      exitFloors.add(exitFloor);
      sameFloor += startFloor === exitFloor ? 1 : 0;
    }
    expect(startFloors.size).toBe(2);
    expect(exitFloors.size).toBe(2);
    expect(sameFloor).toBeGreaterThan(0);
  });

  it('is reproducible', () => {
    expect(build(9, 'same')).toEqual(build(9, 'same'));
  });
});

describe('stairways in play', () => {
  it('finds the stairway a cell is part of', () => {
    const stair = { x: 2, y: 1, dir: 1 } as const;
    expect(stairAt([stair], 2, 1)).toBeNull();
    expect(stairAt([stair], 3, 1)?.step).toBe(1);
    expect(stairAt([stair], 4, 1)?.step).toBe(2);
    expect(lowerLanding(stair)).toEqual({ x: 5, y: 1 });
    expect(floorAfterMove([stair], 3, 1, LOWER)).toBe(UPPER);
    expect(floorAfterMove([stair], 4, 1, UPPER)).toBe(LOWER);
    expect(floorAfterMove([stair], 5, 1, LOWER)).toBe(LOWER);
  });

  it('lets the player walk out by way of a stairway', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const state = createGame({ width: 6, height: 6, seed, floors: 2 });
      expect(state.floors).toHaveLength(2);
      // Walk the one route to the exit, found by search.
      const building = {
        width: 6,
        height: 6,
        floors: state.floors.map((floor) => floor.maze),
        stairs: state.stairs,
      };
      const reached = distances(building);
      const floorsSeen = new Set([floorOf(state.pose)]);
      let guard = 0;
      while (state.status === 'playing' && guard++ < 500) {
        const { x, y } = state.pose;
        const floor = floorOf(state.pose);
        const maze = state.floors[floor].maze;
        const here = reached.get(`${floor}:${x},${y}`) ?? 0;
        // Toward the exit: the neighbor on the route that leads there.
        const goal = [...reached.keys()].find((key) => {
          const [f, rest] = key.split(':');
          const [cx, cy] = rest.split(',').map(Number);
          return isExitMove(state.floors[Number(f)].maze, cx, cy, 0);
        });
        expect(goal).toBeDefined();
        const dir = isExitMove(maze, x, y, 0)
          ? 0
          : DIRECTIONS.find((way) => {
              if (hasWall(maze, x, y, way)) {
                return false;
              }
              const nx = x + DX[way];
              const ny = y + DY[way];
              const next = floorAfterMove(state.stairs, nx, ny, floor);
              return onRoute(building, goal ?? '', `${next}:${nx},${ny}`, here);
            });
        expect(dir).toBeDefined();
        const turns = ((dir ?? 0) - state.pose.dir + 4) % 4;
        const actions: Action[] =
          turns === 0
            ? []
            : turns === 1
              ? ['turnRight']
              : turns === 3
                ? ['turnLeft']
                : ['turnRight', 'turnRight'];
        for (const action of [...actions, 'forward' as const]) {
          step(state, action);
        }
        floorsSeen.add(floorOf(state.pose));
      }
      expect(state.status).toBe('escaped');
      expect(floorsSeen.size).toBe(2);
    }
  });

  it('keeps gems, torches, bars and decals out of stairways', () => {
    const state = createGame({
      width: 12,
      height: 12,
      seed: 'bare',
      floors: 2,
    });
    expect(state.stairs.length).toBeGreaterThan(0);
    state.floors.forEach(({ maze, gems, wallTorches, decor }, floor) => {
      for (const stair of state.stairs) {
        for (let cell = 1; cell <= STAIR_CELLS; cell++) {
          const { x, y } = stairCell(stair, cell);
          const index = y * maze.width + x;
          expect(gems.has(index)).toBe(false);
          expect(wallTorches.some((t) => t.x === x && t.y === y)).toBe(false);
          for (const dir of DIRECTIONS) {
            expect(decor.grilles[index * 4 + dir]).toBe(0);
            expect(decor.walls[index * 4 + dir]).toBe(0);
          }
        }
        // A doorway at the way in, on the floor it is on.
        const inside = stairCell(stair, floor === UPPER ? 1 : STAIR_CELLS);
        const way = floor === UPPER ? opposite(stair.dir) : stair.dir;
        const style = decor.doors[(inside.y * maze.width + inside.x) * 4 + way];
        expect(style).not.toBe(0);
        // At the foot of the stairs it is one with headroom.
        expect(TALL_DOOR_STYLES.includes(style)).toBe(floor === LOWER);
      }
    });
  });

  it('marks a stairway as walked on both floors', () => {
    const state = createGame({ width: 6, height: 6, seed: 'a', floors: 2 });
    expect(state.stairs.length).toBeGreaterThan(0);
    const reached = state.stairs[0];
    const cell = stairCell(reached, 1);
    // Put the player on the landing, facing the stairs, and step on.
    state.pose = { x: reached.x, y: reached.y, dir: reached.dir, floor: UPPER };
    step(state, 'forward');
    for (const floor of state.floors) {
      expect(floor.visited[cell.y * 6 + cell.x]).toBe(1);
    }
  });

  it('has a floor one course thick, and tall doorways with headroom', () => {
    expect(FLOOR_THICKNESS).toBeCloseTo(1 / 8);
    expect(FLOOR_DROP).toBeCloseTo(9 / 8);
    for (const style of TALL_DOOR_STYLES) {
      expect(openingTop(style, 0.5)).toBeGreaterThan(0.85);
      expect(openingTop(style, 0.3)).toBeGreaterThan(0.75);
    }
  });

  it('grows about twice the moss on the lower floor', () => {
    const count = [0, 0];
    for (let i = 0; i < 8; i++) {
      const state = createGame({
        width: 16,
        height: 16,
        seed: `moss${i}`,
        floors: 2,
      });
      state.floors.forEach(({ decor }, floor) => {
        count[floor] += decor.glowMoss.length;
      });
    }
    expect(count[LOWER]).toBeGreaterThan(count[UPPER] * 1.3);
  });
});

/** Whether `from` is one step nearer the goal than a place `here` steps in. */
function onRoute(
  building: Building,
  goal: string,
  from: string,
  here: number,
): boolean {
  // In a tree the route to the goal is the chain of places leading back
  // from it, each one step nearer the start.
  const reached = distances(building);
  const parse = (key: string): [number, number, number] => {
    const [f, rest] = key.split(':');
    const [x, y] = rest.split(',').map(Number);
    return [Number(f), x, y];
  };
  let at = goal;
  const chain = new Set([goal]);
  while ((reached.get(at) ?? 0) > 0) {
    const [floor, x, y] = parse(at);
    const maze = building.floors[floor];
    const steps = reached.get(at) ?? 0;
    let previous = at;
    for (const [key, distance] of reached) {
      if (distance !== steps - 1) {
        continue;
      }
      const [f, px, py] = parse(key);
      const dir = DIRECTIONS.find(
        (way) => px + DX[way] === x && py + DY[way] === y,
      );
      if (
        dir !== undefined &&
        !hasWall(building.floors[f], px, py, dir) &&
        floorAfterMove(building.stairs, x, y, f) === floor &&
        maze === building.floors[floor]
      ) {
        previous = key;
        break;
      }
    }
    if (previous === at) {
      break;
    }
    at = previous;
    chain.add(at);
  }
  return chain.has(from) && (reached.get(from) ?? 0) === here + 1;
}

describe('footingAt', () => {
  const stair = { x: 1, y: 0, dir: 1 } as const;
  const run = stairRun(stair);
  const y = cellCenter(0);

  it('is level on the landings and slopes between them', () => {
    expect(footingAt([stair], UPPER, cellCenter(1), y, 0).height).toBe(0);
    expect(footingAt([stair], LOWER, cellCenter(4), y, 0).height).toBe(
      -FLOOR_DROP,
    );
    const middle = footingAt([stair], UPPER, run.x + run.length / 2, y, 0);
    expect(middle.height).toBeCloseTo(-FLOOR_DROP / 2);
    // Under the upper landing, and over the lower one.
    expect(footingAt([stair], LOWER, cellCenter(1), y, 0).height).toBe(
      -FLOOR_DROP,
    );
    expect(footingAt([stair], UPPER, cellCenter(4), y, 0).height).toBe(0);
  });

  it('tilts the view down facing down the stairs, and up facing up them', () => {
    const at = cellCenter(2);
    expect(footingAt([stair], UPPER, at, y, 0).pitch).toBeLessThan(-0.3);
    expect(footingAt([stair], UPPER, at, y, Math.PI).pitch).toBeGreaterThan(
      0.3,
    );
    expect(footingAt([stair], UPPER, at, y, Math.PI / 2).pitch).toBeCloseTo(0);
    expect(footingAt([stair], UPPER, cellCenter(0), y, 0).pitch).toBe(0);
    expect(
      footingAt([stair], UPPER, cellCenter(2), cellCenter(3), 0).pitch,
    ).toBe(0);
  });

  it('shows the other floor only from near a stairway or in line with it', () => {
    expect(stairsInView([stair], cellCenter(1), y)).toEqual([stair]);
    expect(stairsInView([stair], cellCenter(9), y)).toEqual([stair]);
    expect(stairsInView([stair], cellCenter(9), cellCenter(6))).toEqual([]);
    expect(stairsInView([], cellCenter(1), y)).toEqual([]);
  });
});
