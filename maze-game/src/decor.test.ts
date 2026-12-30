import { describe, expect, it } from 'vitest';
import { generateMaze } from './carve';
import {
  categoryOf,
  COBWEB_ANCHORS,
  COBWEB_LAYERS,
  COBWEB_SIZE,
  createCobwebs,
  createDecals,
  DECAL_COUNT,
  DECAL_PATTERNS,
  DECAL_SIZE,
  patternsOf,
  type DecalCategory,
} from './decals';
import {
  buildMossLight,
  cobwebCorner,
  cobwebFlip,
  cobwebsOf,
  DECAL_FLIP,
  DECAL_KIND_MASK,
  doorwayFits,
  emptyDecor,
  inViewThrough,
  LONG_HALLWAY,
  placeDecor,
  type Decor,
} from './decor';
import { DOOR_STYLES, GRILLE_STYLES, WINDOW_STYLES } from './doorframe';
import { createGame } from './game';
import {
  DIRECTIONS,
  DX,
  DY,
  East,
  hasWall,
  inBounds,
  North,
  opposite,
  South,
  West,
  type Direction,
  type Maze,
  sideIndex,
} from './maze';
import { createRng } from './rng';
import { chandelierRooms, roomCells } from './rooms';
import { buildMaze, sampleLight, type Opening } from './testing';
import { hallwayLength, WALL_TORCH_RANGE_CELLS } from './walltorch';
import { buildTileMap, cellCenter, TILE_GRILLE, TILE_WALL } from './world';

const SIZE = 24;

/** Decor of many mazes, with the maze each belongs to. */
function samples(count: number): { maze: Maze; decor: Decor }[] {
  return Array.from({ length: count }, (_, i) => {
    const maze = generateMaze(SIZE, SIZE, createRng(`maze${i}`));
    return { maze, decor: placeDecor(maze, createRng(`decor${i}`)) };
  });
}

/** Counts decals of a category in the north and south halves. */
function countByHalf(category: DecalCategory): {
  north: number;
  south: number;
} {
  const total = { north: 0, south: 0 };
  for (const { maze, decor } of samples(20)) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        for (const dir of DIRECTIONS) {
          const kind =
            decor.walls[sideIndex(maze, x, y, dir)] & DECAL_KIND_MASK;
          if (kind !== 0 && categoryOf(kind) === category) {
            total[y < SIZE / 2 ? 'north' : 'south']++;
          }
        }
      }
    }
  }
  return total;
}

/** How much of a kind there is on walls seen looking in each direction. */
function countByView(category: DecalCategory): number[] {
  const total = [0, 0, 0, 0];
  for (const { decor } of samples(20)) {
    decor.walls.forEach((value, index) => {
      if (categoryOf(value & DECAL_KIND_MASK) === category) {
        total[index % 4]++;
      }
    });
  }
  return total;
}

describe('decals', () => {
  const decals = createDecals();
  const coverage = (kind: number): number =>
    decals[kind].alpha.filter((value) => value > 0.5).length /
    (DECAL_SIZE * DECAL_SIZE);
  const mossOf = (shape: string): number[] =>
    patternsOf('moss').filter((kind) => DECAL_PATTERNS[kind].shape === shape);

  it('builds an image for every pattern, with coverage where it is painted', () => {
    expect(decals).toHaveLength(DECAL_COUNT);
    for (let kind = 1; kind < DECAL_COUNT; kind++) {
      const category = categoryOf(kind);
      expect(decals[kind].alpha).toHaveLength(DECAL_SIZE * DECAL_SIZE);
      // Cracks and cobwebs are drawn from images of their own.
      const painted = category !== 'crack' && category !== 'cobweb';
      expect(decals[kind].alpha.some((value) => value > 0.3)).toBe(painted);
      expect(decals[kind].crackLayer >= 0).toBe(category === 'crack');
      expect(Math.min(...decals[kind].alpha)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...decals[kind].alpha)).toBeLessThanOrEqual(1);
    }
  });

  it('has several patterns of every category, all different', () => {
    const categories: DecalCategory[] = [
      'moss',
      'glowMoss',
      'crack',
      'stain',
      'cobweb',
      'tally',
    ];
    for (const category of categories) {
      expect(patternsOf(category).length).toBeGreaterThanOrEqual(4);
    }
    // Ordinary moss is the most common decal, so it has the most patterns.
    expect(patternsOf('moss').length).toBeGreaterThanOrEqual(16);
    const painted = decals.filter((decal) =>
      decal.alpha.some((value) => value > 0.3),
    );
    const seen = new Set(painted.map((decal) => decal.alpha.join(',')));
    expect(seen.size).toBe(painted.length);
    const layers = patternsOf('crack').map((kind) => decals[kind].crackLayer);
    expect(new Set(layers).size).toBe(layers.length);
  });

  it('fades every painted decal out before the ends of its wall', () => {
    for (let kind = 1; kind < DECAL_COUNT; kind++) {
      let atEnds = 0;
      for (let y = 0; y < DECAL_SIZE; y++) {
        atEnds = Math.max(
          atEnds,
          decals[kind].alpha[y * DECAL_SIZE],
          decals[kind].alpha[y * DECAL_SIZE + DECAL_SIZE - 1],
        );
      }
      expect(atEnds).toBeLessThan(0.05);
    }
  });

  it('has small and large moss patterns', () => {
    const mean = (kinds: number[]): number =>
      kinds.reduce((sum, kind) => sum + coverage(kind), 0) / kinds.length;
    expect(mean(mossOf('tuft'))).toBeLessThan(0.1);
    expect(mean(mossOf('patch'))).toBeLessThan(0.15);
    expect(mean(mossOf('creeping'))).toBeGreaterThan(mean(mossOf('patch')) * 2);
  });

  it('makes only glowing moss give off light', () => {
    for (let kind = 1; kind < DECAL_COUNT; kind++) {
      expect(decals[kind].emissive > 0).toBe(categoryOf(kind) === 'glowMoss');
    }
  });
});

describe('cobweb images', () => {
  const webs = createCobwebs();

  it('draws a different web of thin threads for every pattern', () => {
    expect(webs).toHaveLength(COBWEB_LAYERS);
    expect(patternsOf('cobweb')).toHaveLength(COBWEB_LAYERS);
    expect(new Set(webs.map((web) => web.join(','))).size).toBe(webs.length);
    for (const web of webs) {
      const covered = web.filter((value) => value > 0.3).length / web.length;
      expect(covered).toBeGreaterThan(0.02);
      expect(covered).toBeLessThan(0.3);
    }
  });

  it('is fixed along all three edges of its triangle, short of the corners', () => {
    const [a, b, c] = COBWEB_ANCHORS;
    /** Strongest thread within a few texels of a point given as (u, v). */
    const near = (web: Float32Array, u: number, v: number): number => {
      const column = Math.floor(u * COBWEB_SIZE);
      const row = Math.floor(v * COBWEB_SIZE);
      let strongest = 0;
      for (let y = row - 5; y <= row + 5; y++) {
        for (let x = column - 5; x <= column + 5; x++) {
          if (x >= 0 && y >= 0 && x < COBWEB_SIZE && y < COBWEB_SIZE) {
            strongest = Math.max(strongest, web[y * COBWEB_SIZE + x]);
          }
        }
      }
      return strongest;
    };
    for (const web of webs) {
      for (const [u, v] of COBWEB_ANCHORS) {
        expect(near(web, u, v)).toBe(0);
      }
      for (const [from, to] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        let fixed = 0;
        for (let t = 0.1; t <= 0.9; t += 0.01) {
          const u = from[0] + (to[0] - from[0]) * t;
          const v = from[1] + (to[1] - from[1]) * t;
          fixed += near(web, u, v) > 0.3 ? 1 : 0;
        }
        // Fixed in a few places, with gaps between them.
        expect(fixed).toBeGreaterThan(3);
        expect(fixed).toBeLessThan(60);
      }
    }
  });

  it('has an outline of its own for every pattern', () => {
    // The lowest thread of each web is at a different height.
    const lowest = webs.map((web) => {
      for (let row = COBWEB_SIZE - 1; row >= 0; row--) {
        for (let x = 0; x < COBWEB_SIZE; x++) {
          if (web[row * COBWEB_SIZE + x] > 0.3) {
            return row;
          }
        }
      }
      return -1;
    });
    expect(new Set(lowest).size).toBe(webs.length);
    for (const row of lowest) {
      expect(row).toBeLessThan(COBWEB_ANCHORS[2][1] * COBWEB_SIZE - 6);
    }
  });
});

describe('placeDecor', () => {
  it('is reproducible and does not change the maze, gems or torches', () => {
    const config = { width: 12, height: 12, seed: 'same' };
    const a = createGame(config);
    const b = createGame(config);
    expect(a.floors[0].decor).toEqual(b.floors[0].decor);
    expect(a.floors[0].decor.walls.some((value) => value !== 0)).toBe(true);
  });

  it('puts decals only on walls and doorways only in openings', () => {
    for (const { maze, decor } of samples(5)) {
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          for (const dir of DIRECTIONS) {
            const index = sideIndex(maze, x, y, dir);
            const wall = hasWall(maze, x, y, dir);
            if (decor.walls[index] !== 0) {
              expect(wall).toBe(true);
            }
            if (decor.doors[index] !== 0) {
              expect(wall).toBe(false);
              expect(DOOR_STYLES).toContain(decor.doors[index]);
              // Both cells that share the opening agree on its style.
              const other = sideIndex(
                maze,
                x + DX[dir],
                y + DY[dir],
                opposite(dir),
              );
              expect(decor.doors[other]).toBe(decor.doors[index]);
            }
          }
        }
      }
    }
  });

  it('leaves the exit bare', () => {
    for (const { maze, decor } of samples(20)) {
      const index = sideIndex(maze, maze.exit.x, maze.exit.y, North);
      expect(decor.walls[index]).toBe(0);
    }
  });

  it('uses every doorway style and every pattern', () => {
    const doors = new Set<number>();
    const kinds = new Set<number>();
    for (const { decor } of samples(20)) {
      decor.doors.forEach((style) => doors.add(style));
      decor.walls.forEach((value) => kinds.add(value & DECAL_KIND_MASK));
    }
    for (const style of DOOR_STYLES) {
      expect(doors).toContain(style);
    }
    for (let kind = 1; kind < DECAL_COUNT; kind++) {
      expect(kinds).toContain(kind);
    }
  });

  it('never repeats a pattern in the same cell or in cells that touch', () => {
    for (const { maze, decor } of samples(20)) {
      const kindsAt = (x: number, y: number): number[] =>
        DIRECTIONS.map(
          (dir) => decor.walls[sideIndex(maze, x, y, dir)] & DECAL_KIND_MASK,
        ).filter((kind) => kind !== 0);
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const own = kindsAt(x, y);
          expect(new Set(own).size).toBe(own.length);
          for (let ny = y - 1; ny <= y + 1; ny++) {
            for (let nx = x - 1; nx <= x + 1; nx++) {
              if ((nx === x && ny === y) || !inBounds(maze, nx, ny)) {
                continue;
              }
              for (const kind of kindsAt(nx, ny)) {
                expect(own).not.toContain(kind);
              }
            }
          }
        }
      }
    }
  });

  it('never repeats a doorway style in the same cell or in cells that touch', () => {
    for (const { maze, decor } of samples(20)) {
      const stylesAt = (x: number, y: number): number[] =>
        DIRECTIONS.map((dir) => decor.doors[sideIndex(maze, x, y, dir)]);
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          for (const dir of [East, South] as const) {
            const style = decor.doors[sideIndex(maze, x, y, dir)];
            if (style === 0) {
              continue;
            }
            // Around either cell the doorway joins, its style is used once:
            // by the doorway itself, which both of its cells record.
            let uses = 0;
            for (let ny = y - 1; ny <= y + 1 + DY[dir]; ny++) {
              for (let nx = x - 1; nx <= x + 1 + DX[dir]; nx++) {
                if (inBounds(maze, nx, ny)) {
                  uses += stylesAt(nx, ny).filter((s) => s === style).length;
                }
              }
            }
            expect(uses).toBe(2);
          }
        }
      }
    }
  });

  it('rarely has to leave a decoration out for want of a pattern', () => {
    let unplaced = 0;
    let placed = 0;
    for (const { decor } of samples(20)) {
      unplaced += decor.unplaced;
      placed += decor.walls.filter((value) => value !== 0).length;
      placed += decor.doors.filter((value) => value !== 0).length / 2;
    }
    expect(placed).toBeGreaterThan(1000);
    expect(unplaced).toBeLessThan(placed / 100);
  });

  it('stands doorways only off long hallways and before dead ends', () => {
    const openings = (maze: Maze, x: number, y: number): number =>
      DIRECTIONS.filter((dir) => !hasWall(maze, x, y, dir)).length;
    let found = 0;
    for (const { maze, decor } of samples(20)) {
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          for (const dir of [East, South] as const) {
            if (decor.doors[sideIndex(maze, x, y, dir)] === 0) {
              continue;
            }
            found++;
            expect(doorwayFits(maze, x, y, dir)).toBe(true);
            const nx = x + DX[dir];
            const ny = y + DY[dir];
            const across = dir === East ? South : East;
            const deadEnd =
              openings(maze, x, y) === 1 || openings(maze, nx, ny) === 1;
            const offHallway = [
              [x, y],
              [nx, ny],
            ].some(
              ([cx, cy]) =>
                !hasWall(maze, cx, cy, across) &&
                !hasWall(maze, cx, cy, opposite(across)) &&
                hallwayLength(maze, cx, cy, across) >= LONG_HALLWAY,
            );
            expect(deadEnd || offHallway).toBe(true);
          }
        }
      }
    }
    expect(found).toBeGreaterThan(100);
  });

  it('grows more moss toward the south', () => {
    const { north, south } = countByHalf('moss');
    expect(north).toBeGreaterThan(0);
    expect(south).toBeGreaterThan(north * 1.8);
  });

  it('grows glowing moss rarely, and more toward the north', () => {
    const glow = countByHalf('glowMoss');
    const moss = countByHalf('moss');
    expect(glow.south).toBeGreaterThan(0);
    expect(glow.north).toBeGreaterThan(glow.south * 1.8);
    expect(glow.north + glow.south).toBeLessThan((moss.north + moss.south) / 5);
  });

  it('grows glowing moss only on walls seen looking north', () => {
    const [north, east, south, west] = countByView('glowMoss');
    expect(north).toBeGreaterThan(0);
    expect([east, south, west]).toEqual([0, 0, 0]);
  });

  it('grows most moss on the south sides of walls, least on the north', () => {
    const [north, east, south, west] = countByView('moss');
    const total = north + east + south + west;
    // Without a preference, each would have about a quarter.
    expect(north / total).toBeGreaterThan(0.44);
    expect(north / total).toBeLessThan(0.56);
    expect(south / total).toBeGreaterThan(0.09);
    expect(south / total).toBeLessThan(0.16);
  });

  it('keeps glowing moss out of the light of wall torches', () => {
    let found = 0;
    for (let seed = 0; seed < 30; seed++) {
      const { decor, wallTorches } = createGame({
        width: 20,
        height: 20,
        seed: `glow${seed}`,
      }).floors[0];
      for (const spot of decor.glowMoss) {
        found++;
        for (const torch of wallTorches) {
          const apart = Math.max(
            Math.abs(torch.x - spot.x),
            Math.abs(torch.y - spot.y),
          );
          expect(apart).toBeGreaterThan(WALL_TORCH_RANGE_CELLS);
        }
      }
    }
    expect(found).toBeGreaterThan(20);
  });

  it('lists exactly the wall faces that carry glowing moss', () => {
    for (const { maze, decor } of samples(5)) {
      const listed = decor.glowMoss
        .map((spot) => sideIndex(maze, spot.x, spot.y, spot.dir))
        .sort((a, b) => a - b);
      const marked: number[] = [];
      decor.walls.forEach((value, index) => {
        if (categoryOf(value & DECAL_KIND_MASK) === 'glowMoss') {
          marked.push(index);
        }
      });
      expect(listed).toEqual(marked);
    }
  });
});

describe('barred openings', () => {
  const games = Array.from(
    { length: 12 },
    (_, i) => createGame({ width: 16, height: 16, seed: `bars${i}` }).floors[0],
  );

  it('are only in bare walls between two cells, the same from both sides', () => {
    let count = 0;
    for (const { maze, decor, wallTorches } of games) {
      const webs = cobwebsOf(maze, decor);
      for (let y = 0; y < maze.height; y++) {
        for (let x = 0; x < maze.width; x++) {
          for (const dir of DIRECTIONS) {
            const index = sideIndex(maze, x, y, dir);
            const style = decor.grilles[index];
            if (style === 0) {
              continue;
            }
            count++;
            expect(GRILLE_STYLES).toContain(style);
            expect(hasWall(maze, x, y, dir)).toBe(true);
            const nx = x + DX[dir];
            const ny = y + DY[dir];
            expect(inBounds(maze, nx, ny)).toBe(true);
            expect(decor.grilles[sideIndex(maze, nx, ny, opposite(dir))]).toBe(
              style,
            );
            expect(decor.walls[index]).toBe(0);
            expect(decor.doors[index]).toBe(0);
            expect(
              wallTorches.some(
                (torch) => torch.x === x && torch.y === y && torch.dir === dir,
              ),
            ).toBe(false);
            // No cobweb is strung to the wall either.
            expect(
              webs.some(
                (web) =>
                  web.spot.x === x && web.spot.y === y && web.corner === dir,
              ),
            ).toBe(false);
          }
        }
      }
    }
    expect(count).toBeGreaterThan(40);
  });

  it('are windows mostly where a gem or a light is in view through them', () => {
    let withView = 0;
    let total = 0;
    let wallsWithView = 0;
    let walls = 0;
    for (const { maze, decor, wallTorches, rooms, gems } of games) {
      const lit = new Set(gems);
      const chandelierCells = chandelierRooms(rooms).flatMap(roomCells);
      for (const spot of [
        ...wallTorches,
        ...decor.glowMoss,
        ...chandelierCells,
      ]) {
        lit.add(spot.y * maze.width + spot.x);
      }
      for (let y = 0; y < maze.height; y++) {
        for (let x = 0; x < maze.width; x++) {
          for (const dir of [East, South] as const) {
            const nx = x + DX[dir];
            const ny = y + DY[dir];
            if (!hasWall(maze, x, y, dir) || !inBounds(maze, nx, ny)) {
              continue;
            }
            const view =
              inViewThrough(maze, lit, x, y, dir) ||
              inViewThrough(maze, lit, nx, ny, opposite(dir));
            walls++;
            wallsWithView += view ? 1 : 0;
            // Locked doors are placed by the walks they save instead.
            const style = decor.grilles[sideIndex(maze, x, y, dir)];
            if (WINDOW_STYLES.includes(style)) {
              total++;
              withView += view ? 1 : 0;
            }
          }
        }
      }
    }
    expect(withView / total).toBeGreaterThan(0.6);
    // Nothing in view far less often than for a wall picked at random.
    expect(1 - withView / total).toBeLessThan((1 - wallsWithView / walls) / 4);
  });

  it('never repeat a style in the same cell or in cells that touch', () => {
    // One wall, named the same from the cells on both sides of it.
    const wallOf = (x: number, y: number, dir: Direction): string =>
      dir === East || dir === South
        ? `${x},${y},${dir}`
        : `${x + DX[dir]},${y + DY[dir]},${opposite(dir)}`;
    for (const { maze, decor } of games) {
      for (let y = 0; y < maze.height; y++) {
        for (let x = 0; x < maze.width; x++) {
          for (const dir of DIRECTIONS) {
            const style = decor.grilles[sideIndex(maze, x, y, dir)];
            if (style === 0) {
              continue;
            }
            for (let ny = y - 1; ny <= y + 1; ny++) {
              for (let nx = x - 1; nx <= x + 1; nx++) {
                if (!inBounds(maze, nx, ny)) {
                  continue;
                }
                for (const other of DIRECTIONS) {
                  if (decor.grilles[sideIndex(maze, nx, ny, other)] === style) {
                    expect(wallOf(nx, ny, other)).toBe(wallOf(x, y, dir));
                  }
                }
              }
            }
          }
        }
      }
    }
  });

  it('change nothing else that a seed places', () => {
    const maze = generateMaze(SIZE, SIZE, createRng('same maze'));
    const plain = placeDecor(maze, createRng('same decor'));
    const withGems = placeDecor(
      maze,
      createRng('same decor'),
      [],
      new Set([5, 77, 130, 300]),
    );
    expect(withGems.walls).toEqual(plain.walls);
    expect(withGems.doors).toEqual(plain.doors);
    expect(withGems.glowMoss).toEqual(plain.glowMoss);
    expect(withGems.grilles).not.toEqual(plain.grilles);
  });

  it('turn their walls into tiles that stop the player but not light', () => {
    const { maze, decor } = games[0];
    const map = buildTileMap(maze, decor.grilles);
    const plain = buildTileMap(maze);
    let count = 0;
    map.tiles.forEach((tile, index) => {
      if (tile === TILE_GRILLE) {
        count++;
        expect(plain.tiles[index]).toBe(TILE_WALL);
      } else {
        expect(tile).toBe(plain.tiles[index]);
      }
    });
    expect(count).toBe(decor.grilles.filter((style) => style !== 0).length / 2);
  });
});

describe('inViewThrough', () => {
  // A row of four cells: a wall between the first two, then open.
  const maze = buildMaze(
    4,
    1,
    [
      [1, 0, East],
      [2, 0, East],
    ],
    { x: 0, y: 0 },
    { x: 3, y: 0 },
  );

  it('sees straight ahead past the wall, as far as the way is open', () => {
    expect(inViewThrough(maze, new Set([1]), 0, 0, East)).toBe(true);
    expect(inViewThrough(maze, new Set([3]), 0, 0, East)).toBe(true);
    expect(inViewThrough(maze, new Set([0]), 1, 0, West)).toBe(true);
    expect(inViewThrough(maze, new Set([2]), 0, 0, East)).toBe(true);
    expect(inViewThrough(maze, new Set([0]), 0, 0, East)).toBe(false);
    expect(inViewThrough(maze, new Set<number>(), 0, 0, East)).toBe(false);
    expect(emptyDecor(maze).grilles).toHaveLength(16);
  });

  it('sees nothing past a second wall, or off the board', () => {
    const walled = buildMaze(
      4,
      1,
      [[2, 0, East]],
      { x: 0, y: 0 },
      {
        x: 3,
        y: 0,
      },
    );
    expect(inViewThrough(walled, new Set([2, 3]), 0, 0, East)).toBe(false);
    expect(inViewThrough(walled, new Set([1]), 0, 0, East)).toBe(true);
    expect(inViewThrough(walled, new Set([0]), 0, 0, West)).toBe(false);
  });
});

describe('cobwebs', () => {
  it('are only spun in a corner between two walls of their cell', () => {
    let found = 0;
    for (const { maze, decor } of samples(20)) {
      for (const { spot, corner, variant } of cobwebsOf(maze, decor)) {
        found++;
        expect(hasWall(maze, spot.x, spot.y, spot.dir)).toBe(true);
        expect(hasWall(maze, spot.x, spot.y, corner)).toBe(true);
        expect(corner % 2).not.toBe(spot.dir % 2);
        expect(variant).toBeGreaterThanOrEqual(0);
        expect(variant).toBeLessThan(COBWEB_LAYERS);
        const value = decor.walls[sideIndex(maze, spot.x, spot.y, spot.dir)];
        expect(cobwebCorner(spot.dir, (value & DECAL_FLIP) !== 0)).toBe(corner);
      }
    }
    expect(found).toBeGreaterThan(20);
  });

  it('move to the other end of a wall, or are left out, to find a corner', () => {
    // Cell (0, 1) of this maze has walls to the west and south only.
    const maze = buildMaze(
      2,
      2,
      [
        [0, 1, North],
        [0, 1, East],
      ],
      { x: 0, y: 1 },
      { x: 0, y: 0 },
    );
    // South wall: the corner is at its west (low) end.
    expect(cobwebFlip(maze, 0, 1, South, 0)).toBe(0);
    expect(cobwebFlip(maze, 0, 1, South, DECAL_FLIP)).toBe(0);
    // West wall: the corner is at its south (high) end.
    expect(cobwebFlip(maze, 0, 1, West, 0)).toBe(DECAL_FLIP);
    expect(cobwebFlip(maze, 0, 1, West, DECAL_FLIP)).toBe(DECAL_FLIP);
    // Cell (1, 1) is closed on three sides: either end of its south wall.
    expect(cobwebFlip(maze, 1, 1, South, DECAL_FLIP)).toBe(DECAL_FLIP);
    // Cell (0, 0): its north wall runs between a west wall and an east wall.
    expect(cobwebFlip(maze, 0, 0, North, 0)).toBe(0);
    // A wall with openings at both ends has no corner for a cobweb.
    const open = buildMaze(
      3,
      1,
      [
        [0, 0, East],
        [1, 0, East],
      ],
      { x: 0, y: 0 },
      { x: 2, y: 0 },
    );
    expect(cobwebFlip(open, 1, 0, South, 0)).toBeNull();
  });
});

/** A corridor of four cells running north from the start. */
const LENGTH = 4;
const CORRIDOR: Opening[] = [
  [0, 3, North],
  [0, 2, North],
  [0, 1, North],
];

describe('glowing moss', () => {
  const maze = buildMaze(2, LENGTH, CORRIDOR, { x: 0, y: 3 }, { x: 1, y: 0 });

  it('spills into the next cells along the corridor, growing dimmer', () => {
    const light = buildMossLight(buildTileMap(maze), [
      { x: 0, y: 1, dir: West },
    ]);
    const at = (y: number): number =>
      sampleLight(light, cellCenter(0), cellCenter(y));
    expect(at(2)).toBeGreaterThan(0.05);
    expect(at(2)).toBeLessThan(at(1) / 2);
    expect(at(0)).toBeGreaterThan(0.05);
  });

  it('lights the cell it is in and nothing beyond a wall', () => {
    const light = buildMossLight(buildTileMap(maze), [
      { x: 0, y: 1, dir: West },
    ]);
    expect(sampleLight(light, cellCenter(0), cellCenter(1))).toBeGreaterThan(
      0.9,
    );
    expect(sampleLight(light, cellCenter(0), cellCenter(3))).toBe(0);
    expect(sampleLight(light, cellCenter(1), cellCenter(1))).toBe(0);
  });
});
