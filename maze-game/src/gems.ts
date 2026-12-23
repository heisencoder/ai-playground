import { floorAfterMove, type Stairway } from './floors';
import { isPlaced, type Maze } from './maze';
import { randomInt, shuffle, type Rng } from './rng';
import { Walks } from './walks';
import { endsInView, type NearbyEnd } from './wayout';

/** Gems for each cell of a passage, on all but the largest boards. */
const GEMS_PER_CELL = 0.175;
/** From this many gems on, they are spread thinner the larger the board. */
const FULL_GEMS = 84;
/**
 * Boards with more cells than this get more gems off the way out, up to
 * `LARGE_BOARD_FACTOR` times as many. Spread thin, most gems there are too
 * deep in side passages to be seen in passing, unlike those along the way
 * out, which are chosen to be in view.
 */
const LARGE_BOARD_CELLS = 800;
const LARGE_BOARD_FACTOR = 2;

/**
 * How many gems belong along passages of a number of cells, on a board of
 * `boardCells`. The passages do not always have dead ends enough for them.
 */
export function gemsAlong(cells: number, boardCells: number): number {
  return Math.ceil(cells * Math.min(GEMS_PER_CELL, FULL_GEMS / boardCells));
}

/**
 * How many gems belong in the rest of a maze, off the way out, so that about
 * as many are in view along a wrong way as along the right one.
 */
export function gemsElsewhere(cells: number, boardCells: number): number {
  const factor = Math.min(
    LARGE_BOARD_FACTOR,
    Math.max(1, boardCells / LARGE_BOARD_CELLS),
  );
  return Math.ceil(gemsAlong(cells, boardCells) * factor);
}

/**
 * Spreads gems evenly along the way out, in dead ends that can be seen from
 * it. The way is split into as many equal stretches as there are gems, and
 * each gets one near its middle, or the nearest there is to that.
 */
function placeRouteGems(
  ends: readonly NearbyEnd[],
  routeLength: number,
  rng: Rng,
  count: number,
): number[] {
  const left = [...ends];
  const gems: number[] = [];
  const stretch = routeLength / count;
  for (let i = 0; i < count && left.length > 0; i++) {
    const middle = (i + 1 / 2) * stretch;
    const away = ({ at }: NearbyEnd): number => Math.abs(at - middle);
    const near = left.filter((end) => away(end) <= stretch / 4);
    const nearest = Math.min(...left.map(away));
    const options =
      near.length > 0 ? near : left.filter((end) => away(end) === nearest);
    const chosen = options[randomInt(rng, options.length)];
    left.splice(left.indexOf(chosen), 1);
    gems.push(chosen.place);
  }
  return gems;
}

/**
 * Spreads gems evenly over the dead ends in `ends`: each goes where the
 * walk to the nearest gem, counting those already `placed`, is longest.
 */
function placeOtherGems(
  walks: Walks,
  ends: readonly number[],
  placed: readonly number[],
  count: number,
): number[] {
  const toGem = new Map(ends.map((place) => [place, Infinity]));
  const countIn = (gem: number): void => {
    toGem.delete(gem);
    const steps = walks.from(gem);
    for (const [place, nearest] of toGem) {
      toGem.set(place, Math.min(nearest, steps[place]));
    }
  };
  placed.forEach(countIn);
  const gems: number[] = [];
  while (gems.length < count && toGem.size > 0) {
    const [[farthest]] = [...toGem].sort(([, one], [, other]) => other - one);
    countIn(farthest);
    gems.push(farthest);
  }
  return gems;
}

/**
 * Chooses the cells of a maze's gems, for each of its floors: always dead
 * ends, and never on the way from the start to the exit. Some are spread
 * evenly along that way, in view from it, and the others over the rest of
 * the maze, about as many in view there: see gemsElsewhere. So a player
 * finds as much light on a wrong way as on the right one.
 */
export function placeGems(
  mazes: readonly Maze[],
  stairs: readonly Stairway[],
  rng: Rng,
): Set<number>[] {
  const walks = new Walks(mazes, (x, y, floor) =>
    floorAfterMove(stairs, x, y, floor),
  );
  const placeOf = (end: 'start' | 'exit'): number => {
    const floor = mazes.findIndex((maze) => isPlaced(maze[end]));
    return walks.place(floor, mazes[floor][end].x, mazes[floor][end].y);
  };
  const start = placeOf('start');
  const parents = walks.parentsFrom(start);
  const route = walks.route(start, placeOf('exit'));
  const onRoute = new Set(route);
  const ends = walks.deadEnds().filter((place) => !onRoute.has(place));
  const nearRoute = placeRouteGems(
    endsInView(parents, route, ends),
    route.length,
    rng,
    gemsAlong(route.length - 1, walks.count),
  );
  const others = placeOtherGems(
    walks,
    shuffle(rng, ends),
    nearRoute,
    gemsElsewhere(walks.count - route.length, walks.count),
  );
  const gems = mazes.map(() => new Set<number>());
  for (const place of [...nearRoute, ...others]) {
    gems[walks.floorAt(place)].add(place % walks.cells);
  }
  return gems;
}
