import { floorAfterMove, type Stairway } from './floors';
import { isPlaced, type Maze } from './maze';
import { randomInt, shuffle, type Rng } from './rng';
import { Walks } from './walks';
import { endsInView, type NearbyEnd } from './wayout';

/** Gems for each cell of a passage, on all but the largest boards. */
const GEMS_PER_CELL = 0.175;
/** About the most gems on a board, however large. */
const MAX_GEMS = 84;

/**
 * How many gems belong along passages of a number of cells, on a board of
 * `boardCells`. The passages do not always have dead ends enough for them.
 */
export function gemsAlong(cells: number, boardCells: number): number {
  return Math.ceil(cells * Math.min(GEMS_PER_CELL, MAX_GEMS / boardCells));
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
 * the maze, about as many for each cell there: see gemsAlong. So a player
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
    gemsAlong(walks.count - route.length, walks.count),
  );
  const gems = mazes.map(() => new Set<number>());
  for (const place of [...nearRoute, ...others]) {
    gems[walks.floorAt(place)].add(place % walks.cells);
  }
  return gems;
}
