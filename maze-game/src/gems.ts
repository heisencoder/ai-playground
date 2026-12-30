import { floorAfterMove, type Stairway } from './floors';
import { isPlaced, type Maze } from './maze';
import { randomInt, shuffle, type Rng } from './rng';
import { paceFor } from './torch';
import { Walks } from './walks';
import { endsInView, type NearbyEnd } from './wayout';

/** Gems for each cell of the way out, on all but the larger boards. */
const GEMS_PER_ROUTE_CELL = 0.175;
/** Past this many gems, those along the way out get sparser with the board. */
const FULL_GEMS = 80;
/**
 * Gems for each other cell, at a pace of a second or more for each step:
 * enough for nearly every dead end. At a quicker pace the torch loses less
 * on the way from one gem to the next, and there are fewer to match.
 */
const GEMS_PER_CELL = 0.125;
/** The most gems on a board. */
const MAX_GEMS = 200;
/** Share of the gems that are rubies. */
const RUBY_SHARE = 0.1;

/**
 * How many gems belong in view of a way out of a number of cells, on a board
 * of `boardCells`. It may not have dead ends enough for them.
 */
export function gemsAlong(cells: number, boardCells: number): number {
  return Math.ceil(
    cells * Math.min(GEMS_PER_ROUTE_CELL, FULL_GEMS / boardCells),
  );
}

/**
 * How many gems belong in the rest of the maze, which is a number of cells,
 * on a board meant for a `pace` (see paceFor), when there are `placed` along
 * the way out already. For each cell that is more than along the way out on
 * the larger boards, since the gems there are chosen to be in view and many
 * of these are too deep in side passages for that. With this many, about as
 * many are in view along a wrong way as along the right one.
 */
export function gemsElsewhere(
  cells: number,
  pace: number,
  placed: number,
): number {
  return Math.min(
    Math.ceil(cells * GEMS_PER_CELL * Math.min(1, pace)),
    MAX_GEMS - placed,
  );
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

/** The cells of the gems of one floor. */
export interface FloorGems {
  readonly all: Set<number>;
  /** Those of them with a ruby; the others have a sapphire. */
  readonly rubies: Set<number>;
}

/**
 * Picks which of the gems are rubies: at equal distances through the list,
 * so that gems listed together have their share of them.
 */
export function pickRubies(gems: readonly number[], rng: Rng): number[] {
  if (gems.length === 0) {
    return [];
  }
  const count = Math.max(1, Math.round(gems.length * RUBY_SHARE));
  const first = rng();
  return Array.from(
    { length: count },
    (_, index) => gems[Math.floor(((index + first) * gems.length) / count)],
  );
}

/**
 * Chooses the cells of a maze's gems, for each of its floors: always dead
 * ends, and never on the way from the start to the exit. Some are spread
 * evenly along that way, in view from it, and the others over the rest of
 * the maze, about as many in view there: see gemsElsewhere. So a player
 * finds as much light on a wrong way as on the right one. A share of those
 * in each of the two parts are rubies. None goes in the places `taken`.
 */
export function placeGems(
  mazes: readonly Maze[],
  stairs: readonly Stairway[],
  rng: Rng,
  taken: ReadonlySet<number> = new Set(),
): FloorGems[] {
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
  const ends = walks
    .deadEnds()
    .filter((place) => !onRoute.has(place) && !taken.has(place));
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
    gemsElsewhere(
      walks.count - route.length,
      paceFor(mazes[0].width, mazes[0].height),
      nearRoute.length,
    ),
  );
  const places = [...nearRoute, ...others];
  const gems = mazes.map(() => ({
    all: new Set<number>(),
    rubies: new Set<number>(),
  }));
  for (const place of places) {
    gems[walks.floorAt(place)].all.add(place % walks.cells);
  }
  for (const place of pickRubies(places, rng)) {
    gems[walks.floorAt(place)].rubies.add(place % walks.cells);
  }
  return gems;
}
