import { floorAfterMove, type Stairway } from './floors';
import { isPlaced, type Maze } from './maze';
import { randomInt, shuffle, type Rng } from './rng';
import { TORCH_GEM_BOOST, torchRatesFor } from './torch';
import { Walks } from './walks';
import { endsInView, type NearbyEnd } from './wayout';

const CELLS_PER_GEM = 12;
const MAX_GEMS = 40;

export function gemCountFor(width: number, height: number, floors = 1): number {
  const cells = width * height * floors;
  return Math.min(
    MAX_GEMS,
    Math.max(1, Math.round(cells / CELLS_PER_GEM)),
    cells - 1,
  );
}

/** The steady pace that the gems on the way out are meant for. */
export const SECONDS_PER_STEP = 1;
/**
 * How many steps a player takes on the way out for each step of the
 * shortest way, wrong turns included, with the torch as bright at the end
 * as at the start. With fewer wrong turns it gets brighter.
 */
export const STEPS_PER_ROUTE_STEP = 3;

/**
 * How many of a board's gems should be in view of the way out: enough to
 * make up for what the torch loses on it. Few mazes have dead ends in view
 * for more than that, and some have fewer.
 */
export function routeGemCount(
  maze: Maze,
  floors: number,
  routeSteps: number,
  totalGems: number,
): number {
  const { perSecond, perNewCell } = torchRatesFor(
    maze.width,
    maze.height * floors,
    totalGems,
  );
  const lossPerStep = perSecond * SECONDS_PER_STEP + perNewCell;
  const loss = routeSteps * STEPS_PER_ROUTE_STEP * lossPerStep;
  return Math.min(totalGems, Math.ceil(loss / TORCH_GEM_BOOST));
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
 * Chooses the cells of a maze's gems, for each of its floors: always dead
 * ends, and never on the way from the start to the exit. Some are spread
 * evenly along that way, in view from it, so that a player who keeps to it
 * has light enough (see routeGemCount). The rest are shared out so that each
 * floor has about as many as another. There are fewer than `count` where
 * the maze has not enough dead ends.
 */
export function placeGems(
  mazes: readonly Maze[],
  stairs: readonly Stairway[],
  rng: Rng,
  count: number,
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
  const total = Math.min(count, ends.length);
  const nearRoute = placeRouteGems(
    endsInView(parents, route, ends),
    route.length,
    rng,
    routeGemCount(mazes[0], mazes.length, route.length - 1, total),
  );

  const gems = mazes.map(() => new Set<number>());
  for (const place of nearRoute) {
    gems[walks.floorAt(place)].add(place % walks.cells);
  }
  const rest = shuffle(
    rng,
    ends.filter((place) => !nearRoute.includes(place)),
  );
  const left = mazes.map((_, floor) =>
    rest.filter((place) => walks.floorAt(place) === floor),
  );
  for (let placed = nearRoute.length; placed < total; placed++) {
    // The next goes to the floor with the fewest, of those with room.
    const [floor] = mazes
      .map((_, index) => index)
      .filter((index) => left[index].length > 0)
      .sort((one, other) => gems[one].size - gems[other].size);
    const place = left[floor].pop();
    if (place !== undefined) {
      gems[floor].add(place % walks.cells);
    }
  }
  return gems;
}
