import { clamp01, FULL_TURN, HALF_TURN } from './math';
import { DX, DY, DIRECTIONS } from './maze';
import { createRaster, drawLine, type Raster } from './raster';
import { createRng, shuffle } from './rng';

/**
 * Pictures on the items in chests, in ink: the drawing on a map and the
 * dial of a compass. Each has a layer of dark ink and one of red ink, with
 * the first row of pixels at its bottom.
 */

export const ITEM_ART_SIZE = 384;
/** Pictures by number: see `paint` in craft.ts. */
export const ART_MAP = 0;
export const ART_DIAL = 1;

const COLUMNS = 9;
const ROWS = 8;
/** Edges of the maze on the map, as shares of the picture. */
const MAZE_LEFT = 0.15;
const MAZE_BOTTOM = 0.15;
const MAZE_WIDTH = 0.7;
const MAZE_HEIGHT = 0.7;

type Point = readonly [number, number];

/** Draws a line between points given as shares of the picture. */
function stroke(
  raster: Raster,
  [x0, y0]: Point,
  [x1, y1]: Point,
  thickness: number,
  strength = 1,
): void {
  const size = ITEM_ART_SIZE;
  drawLine(
    raster,
    x0 * size,
    y0 * size,
    x1 * size,
    y1 * size,
    thickness * size,
    strength,
  );
}

function polyline(
  raster: Raster,
  points: readonly Point[],
  thickness: number,
  strength = 1,
): void {
  for (let i = 1; i < points.length; i++) {
    stroke(raster, points[i - 1], points[i], thickness, strength);
  }
}

function circle(
  raster: Raster,
  [x, y]: Point,
  radius: number,
  thickness: number,
  strength = 1,
): void {
  const PIECES = 72;
  polyline(
    raster,
    Array.from({ length: PIECES + 1 }, (_, i) => {
      const angle = (i / PIECES) * FULL_TURN;
      return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
    }),
    thickness,
    strength,
  );
}

/** Fills a triangle with soft edges. */
function fill(raster: Raster, corners: readonly [Point, Point, Point]): void {
  const size = ITEM_ART_SIZE;
  const [a, b, c] = corners.map(([x, y]) => [x * size, y * size] as const);
  const turn = Math.sign(
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
  );
  const xs = [a[0], b[0], c[0]];
  const ys = [a[1], b[1], c[1]];
  for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
      let inside = 1;
      for (const [from, to] of [
        [a, b],
        [b, c],
        [c, a],
      ] as const) {
        const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
        const across =
          (dx * (y + 0.5 - from[1]) - dy * (x + 0.5 - from[0])) /
          Math.hypot(dx, dy);
        inside = Math.min(inside, clamp01(across * turn + 0.5));
      }
      const index = y * raster.width + x;
      raster.data[index] = Math.max(raster.data[index], inside);
    }
  }
}

/** Adds the star of a compass rose, each point half dark and half open. */
function addRose(raster: Raster, middle: Point, radius: number): void {
  const at = (angle: number, reach: number): Point => [
    middle[0] + Math.sin(angle) * reach,
    middle[1] + Math.cos(angle) * reach,
  ];
  const POINTS = 8;
  for (const long of [false, true]) {
    for (let point = long ? 0 : 1; point < POINTS; point += 2) {
      const angle = (point / POINTS) * FULL_TURN;
      const tip = at(angle, radius * (long ? 1 : 0.62));
      const waist = radius * 0.2;
      const left = at(angle - HALF_TURN / POINTS, waist);
      const right = at(angle + HALF_TURN / POINTS, waist);
      fill(raster, [middle, tip, left]);
      polyline(raster, [middle, tip, right, middle], radius * 0.025);
    }
  }
}

/** The strokes of each letter, in a box 1 high and 0.8 wide. */
const LETTERS: Readonly<Record<string, readonly (readonly Point[])[]>> = {
  N: [
    [
      [0, 0],
      [0, 1],
      [0.8, 0],
      [0.8, 1],
    ],
  ],
  E: [
    [
      [0.7, 0],
      [0, 0],
      [0, 1],
      [0.7, 1],
    ],
    [
      [0, 0.52],
      [0.55, 0.52],
    ],
  ],
  S: [
    [
      [0, 0.12],
      [0.2, 0],
      [0.55, 0],
      [0.75, 0.15],
      [0.75, 0.35],
      [0.55, 0.5],
      [0.2, 0.52],
      [0.03, 0.66],
      [0.03, 0.86],
      [0.22, 1],
      [0.55, 1],
      [0.75, 0.88],
    ],
  ],
  W: [
    [
      [-0.1, 1],
      [0.15, 0],
      [0.4, 0.8],
      [0.65, 0],
      [0.9, 1],
    ],
  ],
};

function addLetter(
  raster: Raster,
  letter: string,
  [x, y]: Point,
  height: number,
): void {
  for (const points of LETTERS[letter]) {
    polyline(
      raster,
      points.map(([px, py]) => [
        x + (px - 0.4) * height,
        y + (py - 0.5) * height,
      ]),
      height * 0.2,
    );
  }
}

/** A small maze: which ways are open from each cell, and how it was dug. */
function digMaze(): { open: Set<string>; cameFrom: number[] } {
  const rng = createRng('treasure map');
  const open = new Set<string>();
  const cameFrom = new Array<number>(COLUMNS * ROWS).fill(-1);
  const visit = (x: number, y: number): void => {
    for (const dir of shuffle(rng, [...DIRECTIONS])) {
      const nx = x + DX[dir];
      const ny = y + DY[dir];
      const next = ny * COLUMNS + nx;
      if (
        nx < 0 ||
        ny < 0 ||
        nx >= COLUMNS ||
        ny >= ROWS ||
        next === 0 ||
        cameFrom[next] >= 0
      ) {
        continue;
      }
      cameFrom[next] = y * COLUMNS + x;
      open.add(`${x + nx},${y + ny}`);
      visit(nx, ny);
    }
  };
  visit(0, 0);
  return { open, cameFrom };
}

/** The map: a maze with the way through it, a cross and a compass rose. */
function drawMapArt(ink: Raster, red: Raster): void {
  const at = (x: number, y: number): Point => [
    MAZE_LEFT + (x / COLUMNS) * MAZE_WIDTH,
    MAZE_BOTTOM + (y / ROWS) * MAZE_HEIGHT,
  ];
  const { open, cameFrom } = digMaze();
  const WALL = 0.0115;
  // The rose has the top right corner of the maze.
  const isRose = (x: number, y: number): boolean =>
    x >= COLUMNS - 3 && y >= ROWS - 3;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLUMNS; x++) {
      const inRose = isRose(x, y);
      if (x + 1 < COLUMNS && !(inRose && isRose(x + 1, y))) {
        if (!open.has(`${2 * x + 1},${2 * y}`)) {
          stroke(ink, at(x + 1, y), at(x + 1, y + 1), WALL);
        }
      }
      if (y + 1 < ROWS && !(inRose && isRose(x, y + 1))) {
        if (!open.has(`${2 * x},${2 * y + 1}`)) {
          stroke(ink, at(x, y + 1), at(x + 1, y + 1), WALL);
        }
      }
    }
  }
  const frame = (margin: number, thickness: number): void => {
    const [low, high] = [margin, 1 - margin];
    polyline(
      ink,
      [
        [low, low],
        [high, low],
        [high, high],
        [low, high],
        [low, low],
      ],
      thickness,
    );
  };
  frame(MAZE_LEFT, WALL);
  frame(0.085, 0.006);
  frame(0.105, 0.012);
  const corner = at(COLUMNS - 1.5, ROWS - 1.5);
  circle(ink, corner, 0.088, 0.006);
  addRose(ink, corner, 0.105);

  // The way from the start to the cell farthest along that is in view.
  const pathTo = (cell: number): number[] => {
    const path = [cell];
    while (path[0] !== 0) {
      path.unshift(cameFrom[path[0]]);
    }
    return path;
  };
  let path: number[] = [];
  for (let cell = 1; cell < COLUMNS * ROWS; cell++) {
    const way = pathTo(cell);
    const hidden = way.some((place) =>
      isRose(place % COLUMNS, Math.floor(place / COLUMNS)),
    );
    if (!hidden && way.length > path.length) {
      path = way;
    }
  }
  const middles = path.map((cell) =>
    at((cell % COLUMNS) + 0.5, Math.floor(cell / COLUMNS) + 0.5),
  );
  const DASH = 0.6;
  for (let i = 1; i < middles.length; i++) {
    const [from, to] = [middles[i - 1], middles[i]];
    const between = (share: number): Point => [
      from[0] + (to[0] - from[0]) * share,
      from[1] + (to[1] - from[1]) * share,
    ];
    stroke(red, between((1 - DASH) / 2), between((1 + DASH) / 2), 0.014);
  }
  circle(red, middles[0], 0.014, 0.012);
  const [x, y] = middles[middles.length - 1];
  const CROSS = 0.032;
  stroke(red, [x - CROSS, y - CROSS], [x + CROSS, y + CROSS], 0.022);
  stroke(red, [x - CROSS, y + CROSS], [x + CROSS, y - CROSS], 0.022);
}

/** The dial of a compass: marks, letters and a rose. */
function drawDial(ink: Raster, red: Raster): void {
  const middle: Point = [0.5, 0.5];
  circle(ink, middle, 0.462, 0.008);
  circle(ink, middle, 0.41, 0.005);
  circle(ink, middle, 0.215, 0.005);
  const MARKS = 72;
  for (let mark = 0; mark < MARKS; mark++) {
    const angle = (mark / MARKS) * FULL_TURN;
    const isLong = mark % 6 === 0;
    const at = (reach: number): Point => [
      0.5 + Math.sin(angle) * reach,
      0.5 + Math.cos(angle) * reach,
    ];
    stroke(ink, at(isLong ? 0.41 : 0.435), at(0.462), isLong ? 0.012 : 0.005);
  }
  const REACH = 0.325;
  const HEIGHT = 0.12;
  addLetter(red, 'N', [0.5, 0.5 + REACH], HEIGHT);
  addLetter(ink, 'S', [0.5, 0.5 - REACH], HEIGHT);
  addLetter(ink, 'E', [0.5 + REACH, 0.5], HEIGHT);
  addLetter(ink, 'W', [0.5 - REACH, 0.5], HEIGHT);
  addRose(ink, middle, 0.25);
}

/** The layers of all pictures: dark and red ink for each in turn. */
export function createItemArt(): Float32Array[] {
  return [drawMapArt, drawDial].flatMap((draw) => {
    const ink = createRaster(ITEM_ART_SIZE, ITEM_ART_SIZE);
    const red = createRaster(ITEM_ART_SIZE, ITEM_ART_SIZE);
    draw(ink, red);
    return [ink.data, red.data];
  });
}
