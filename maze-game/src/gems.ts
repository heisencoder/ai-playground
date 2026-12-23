import { floorAfterMove, type Stairway } from './floors';
import { deadEnds, isPlaced, isShaft, type Maze } from './maze';
import { randomInt, shuffle, type Rng } from './rng';
import { TORCH_GEM_BOOST, torchRatesFor } from './torch';
import { Walks } from './walks';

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
export const STEPS_PER_ROUTE_STEP = 2;

/**
 * How many of a board's gems lie along the way out: enough to make up for
 * what the torch loses on it.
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
 * Spreads gems evenly along the way out. The way is split into as many
 * equal stretches as there are gems, and one goes near the middle of each:
 * on the way itself, or in a cell right beside it, in view from it.
 */
function placeRouteGems(
  walks: Walks,
  route: readonly number[],
  isFree: (place: number) => boolean,
  rng: Rng,
  count: number,
): number[] {
  const onRoute = new Set(route);
  const gems: number[] = [];
  const stretch = route.length / count;
  /** The free places on and beside part of the way. */
  const placesNear = (from: number, to: number): number[] =>
    route
      .slice(Math.floor(from), Math.ceil(to))
      .flatMap((place) => [
        place,
        ...walks.nextTo(place).filter((next) => !onRoute.has(next)),
      ])
      .filter((place) => isFree(place) && !gems.includes(place));
  for (let i = 0; i < count; i++) {
    const from = i * stretch;
    const middle = placesNear(from + stretch / 4, from + (stretch * 3) / 4);
    const options =
      middle.length > 0 ? middle : placesNear(from, from + stretch);
    if (options.length > 0) {
      gems.push(options[randomInt(rng, options.length)]);
    }
  }
  return gems;
}

/**
 * Chooses the cells of a maze's gems, for each of its floors. Some are
 * spread evenly along the way from the start to the exit, so that a player
 * who keeps to it has light enough (see routeGemCount). The rest are shared
 * out so that each floor has about as many as another, and favor dead ends
 * so that they reward exploration.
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
  const isFree = (place: number): boolean => {
    const { x, y } = walks.cellAt(place);
    return place !== start && !isShaft(mazes[walks.floorAt(place)], x, y);
  };
  const route = walks.route(start, placeOf('exit'));
  const onRoute = routeGemCount(
    mazes[0],
    mazes.length,
    route.length - 1,
    count,
  );
  const gems = mazes.map(() => new Set<number>());
  for (const place of placeRouteGems(walks, route, isFree, rng, onRoute)) {
    gems[walks.floorAt(place)].add(place % walks.cells);
  }

  // The places left on each floor, those to use first at the end.
  const left = mazes.map((maze, floor) => {
    const ends = deadEnds(maze).map(({ x, y }) => walks.place(floor, x, y));
    const isEnd = new Set(ends);
    const others = Array.from(
      { length: walks.cells },
      (_, cell) => floor * walks.cells + cell,
    ).filter((place) => !isEnd.has(place));
    return [...shuffle(rng, others), ...shuffle(rng, ends)].filter(
      (place) => isFree(place) && !gems[floor].has(place % walks.cells),
    );
  });
  let placed = gems.reduce((sum, { size }) => sum + size, 0);
  for (; placed < count; placed++) {
    // The next goes to the floor with the fewest, of those with room.
    const [floor] = mazes
      .map((_, index) => index)
      .filter((index) => left[index].length > 0)
      .sort((one, other) => gems[one].size - gems[other].size);
    const place = left[floor]?.pop();
    if (place === undefined) {
      break;
    }
    gems[floor].add(place % walks.cells);
  }
  return gems;
}
