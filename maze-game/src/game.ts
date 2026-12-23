import { placeSecretDoors, secretDoorAt, type SecretDoor } from './secretdoors';
import {
  cellIndex,
  deadEnds,
  DIRECTIONS,
  DX,
  DY,
  East,
  generateMaze,
  openWall,
  hasWall,
  inBounds,
  isExitMove,
  isPlaced,
  isShaft,
  North,
  opposite,
  rotate,
  South,
  type Cell,
  type Direction,
  type Maze,
  sideIndex,
} from './maze';
import { emptyDecor, placeDecor, type Decor, type WallSpot } from './decor';
import {
  floorAfterMove,
  FLOOR_COUNT,
  generateBuilding,
  LOWER,
  MIN_STAIR_SIZE,
  STAIR_CELLS,
  stairCell,
  type Stairway,
} from './floors';
import {
  chandelierRooms,
  openRooms,
  placeRooms,
  roomCells,
  type Room,
} from './rooms';
import { createRng, shuffle, type Rng } from './rng';
import {
  clampTorch,
  torchCells,
  TORCH_GEM_BOOST,
  torchRatesFor,
  TORCH_START,
  type TorchRates,
} from './torch';
import {
  createKnowledge,
  reveal,
  type Knowledge,
  type Sight,
} from './visibility';
import { placeWallTorches, type WallTorch } from './walltorch';

export type Action = 'forward' | 'backward' | 'turnLeft' | 'turnRight';
export type StepKind = 'move' | 'turn' | 'bump' | 'escape';
export type GameStatus = 'playing' | 'escaped';

export interface Pose {
  readonly x: number;
  readonly y: number;
  readonly dir: Direction;
  /** Which floor the player is on: 0 (the upper one) unless given. */
  readonly floor?: number;
}

export interface GameConfig {
  readonly width: number;
  readonly height: number;
  readonly seed: string;
  /** How many floors the maze has: 1 unless given. */
  readonly floors?: number;
  /**
   * How many cells a passage may grow before the maze branches off
   * somewhere else (see generateMaze): `defaultMaxPath` unless given.
   */
  readonly maxPath?: number;
}

/** How many times the square root of a board's size its passages grow. */
const PATH_PER_ROOT_SIZE = 2;

/**
 * The longest a passage grows on a board of a size, unless another length
 * is asked for. It grows more slowly than the board, so that a large maze
 * branches more often for its size than a small one.
 */
export function defaultMaxPath(size: number): number {
  return Math.max(1, Math.round(PATH_PER_ROOT_SIZE * Math.sqrt(size)));
}

/** The longest a passage of a game's maze grows before it branches. */
export function maxPathFor(config: GameConfig): number {
  return config.maxPath ?? defaultMaxPath(config.width);
}

/** One floor of the maze, and what the player has done and seen on it. */
export interface FloorState {
  readonly maze: Maze;
  /** Cell indices of gems that have not been collected yet. */
  readonly gems: Set<number>;
  /** 1 for every cell the player has stood on. */
  readonly visited: Uint8Array;
  /** Everything the player has seen so far; drives the map. */
  readonly seen: Knowledge;
  /** Fixed torches mounted on the maze walls. */
  readonly wallTorches: readonly WallTorch[];
  /** The rooms of two by two cells. */
  readonly rooms: readonly Room[];
  /** Moss, cracks, doorways and other details on the walls. */
  readonly decor: Decor;
  /** Walls that can be walked through: see secretdoors.ts. */
  readonly secrets: SecretDoor[];
}

export interface GameState {
  readonly config: GameConfig;
  /** The floors, from the top down. */
  readonly floors: readonly FloorState[];
  /** The stairways between them. */
  readonly stairs: readonly Stairway[];
  pose: Pose;
  status: GameStatus;
  steps: number;
  readonly totalGems: number;
  /**
   * The starting pose followed by the pose after every move and turn, in
   * order; drives the replay shown after escaping.
   */
  readonly history: Pose[];
  /**
   * How far the player's torch reaches, in cells. It dims with time and with
   * every step, and brightens when a gem is picked up.
   */
  torch: number;
  readonly torchRates: TorchRates;
}

/** The floor a pose is on. */
export function floorOf(pose: Pose): number {
  return pose.floor ?? 0;
}

/** The floor the player is on. */
export function currentFloor(state: GameState): FloorState {
  return state.floors[floorOf(state.pose)];
}

/** Gems that have not been collected yet, on all floors. */
export function gemsLeft(state: GameState): number {
  return state.floors.reduce((sum, floor) => sum + floor.gems.size, 0);
}

/** What happened as a result of one input; drives animation and sound. */
export interface StepEvent {
  readonly kind: StepKind;
  readonly from: Pose;
  readonly to: Pose;
  /** Direction of travel for move/bump/escape events. */
  readonly moveDir: Direction;
  /** Clockwise quarter turns for turn events (-1 or 1), otherwise 0. */
  readonly turn: number;
  readonly collectedGem: boolean;
  /** Whether a move took the player into a cell for the first time. */
  readonly firstVisit: boolean;
  /** Whether a move took the player through a secret door not yet open. */
  readonly openedDoor?: boolean;
}

const CELLS_PER_GEM = 12;
/** How much more moss grows on the lower floor than on the upper. */
const LOWER_FLOOR_MOSS = 2;
const MAX_GEMS = 40;

export function gemCountFor(width: number, height: number, floors = 1): number {
  const cells = width * height * floors;
  return Math.min(
    MAX_GEMS,
    Math.max(1, Math.round(cells / CELLS_PER_GEM)),
    cells - 1,
  );
}

/** Chooses gem cells, favoring dead ends so gems reward exploration. */
export function placeGems(maze: Maze, rng: Rng, count: number): Set<number> {
  const startIndex = cellIndex(maze, maze.start.x, maze.start.y);
  const toIndex = (cell: Cell): number => cellIndex(maze, cell.x, cell.y);
  const preferred = shuffle(rng, deadEnds(maze).map(toIndex));
  const preferredSet = new Set(preferred);
  const others: number[] = [];
  for (let i = 0; i < maze.width * maze.height; i++) {
    if (!preferredSet.has(i)) {
      others.push(i);
    }
  }
  shuffle(rng, others);
  const gems = new Set<number>();
  for (const index of [...preferred, ...others]) {
    if (gems.size >= count) {
      break;
    }
    if (
      index !== startIndex &&
      !isShaft(maze, index % maze.width, Math.floor(index / maze.width))
    ) {
      gems.add(index);
    }
  }
  return gems;
}

/** What the player can see by, apart from the torch: see reveal. */
function sightFor(
  maze: Maze,
  gems: ReadonlySet<number>,
  wallTorches: readonly WallTorch[],
  decor: Decor,
  rooms: readonly Room[],
): Sight {
  const lit = new Set(gems);
  if (isPlaced(maze.exit)) {
    lit.add(cellIndex(maze, maze.exit.x, maze.exit.y));
  }
  for (const moss of decor.glowMoss) {
    lit.add(cellIndex(maze, moss.x, moss.y));
  }
  for (const torch of wallTorches) {
    lit.add(cellIndex(maze, torch.x, torch.y));
    // A torch lights the cells next to its own as well, where the way is
    // open or barred.
    for (const dir of DIRECTIONS) {
      const index = sideIndex(maze, torch.x, torch.y, dir);
      if (!hasWall(maze, torch.x, torch.y, dir) || decor.grilles[index] !== 0) {
        const x = torch.x + DX[dir];
        const y = torch.y + DY[dir];
        if (inBounds(maze, x, y)) {
          lit.add(cellIndex(maze, x, y));
        }
      }
    }
  }
  for (const { x, y } of chandelierRooms(rooms).flatMap(roomCells)) {
    lit.add(cellIndex(maze, x, y));
  }
  return { grilles: decor.grilles, lit };
}

/** One floor as it is before the player has done anything. */
export function createFloor(
  maze: Maze,
  gems: Set<number>,
  wallTorches: readonly WallTorch[] = [],
  decor: Decor = emptyDecor(maze),
  rooms: readonly Room[] = [],
  secrets: SecretDoor[] = [],
): FloorState {
  return {
    maze,
    gems,
    visited: new Uint8Array(maze.width * maze.height),
    seen: createKnowledge(maze),
    wallTorches,
    decor,
    rooms,
    secrets,
  };
}

/** Records what the player sees from where they stand. */
function look(state: GameState): void {
  const { pose } = state;
  const here = floorOf(pose);
  state.floors.forEach((floor, index) => {
    // On a stairway both floors are in view: one each way.
    if (index === here || isShaft(floor.maze, pose.x, pose.y)) {
      reveal(
        floor.maze,
        floor.seen,
        pose,
        torchCells(state.torch),
        sightFor(
          floor.maze,
          floor.gems,
          floor.wallTorches,
          floor.decor,
          floor.rooms,
        ),
      );
    }
  });
}

/** Builds the initial state for the given floors. */
export function createGameFromFloors(
  config: GameConfig,
  floors: readonly FloorState[],
  stairs: readonly Stairway[] = [],
): GameState {
  const startFloor = Math.max(
    0,
    floors.findIndex((floor) => isPlaced(floor.maze.start)),
  );
  const { maze, visited } = floors[startFloor];
  visited[cellIndex(maze, maze.start.x, maze.start.y)] = 1;
  const pose: Pose = {
    x: maze.start.x,
    y: maze.start.y,
    dir: North,
    floor: startFloor,
  };
  const totalGems = floors.reduce((sum, floor) => sum + floor.gems.size, 0);
  const state: GameState = {
    config,
    floors,
    stairs,
    pose,
    status: 'playing',
    steps: 0,
    totalGems,
    history: [pose],
    torch: TORCH_START,
    torchRates: torchRatesFor(
      maze.width,
      maze.height * floors.length,
      totalGems,
    ),
  };
  look(state);
  return state;
}

/** Whether a board is big enough for the number of floors asked for. */
export function floorCountFor(config: GameConfig): number {
  const fits = Math.min(config.width, config.height) >= MIN_STAIR_SIZE;
  return config.floors === FLOOR_COUNT && fits ? FLOOR_COUNT : 1;
}

/** The openings at the foot of each stairway, on the lower floor. */
function stairFeet(stairs: readonly Stairway[]): WallSpot[] {
  return stairs.map((stair) => {
    const last = stairCell(stair, STAIR_CELLS);
    const landing = stairCell(stair, STAIR_CELLS + 1);
    // Doorways are recorded from the cell to their north or west.
    return stair.dir === East || stair.dir === South
      ? { ...last, dir: stair.dir }
      : { ...landing, dir: opposite(stair.dir) };
  });
}

export function createGame(config: GameConfig): GameState {
  const count = floorCountFor(config);
  const size = `${config.width}x${config.height}`;
  let mazes: readonly Maze[];
  let stairs: readonly Stairway[] = [];
  if (count === 1) {
    mazes = [
      generateMaze(
        config.width,
        config.height,
        createRng(`${config.seed}:${size}`),
        maxPathFor(config),
      ),
    ];
  } else {
    const building = generateBuilding(
      config.width,
      config.height,
      createRng(`${config.seed}:${size}:floors`),
      maxPathFor(config),
    );
    mazes = building.floors;
    stairs = building.stairs;
  }
  const totalGems = gemCountFor(config.width, config.height, count);
  const furnished = mazes.map((carved, index) => {
    // Separate generators, so that one floor does not change another, and
    // torches do not change a seed's maze or gems.
    const tag = index === 0 ? '' : `:${index}`;
    const share =
      Math.floor((totalGems * (index + 1)) / count) -
      Math.floor((totalGems * index) / count);
    const gems = placeGems(
      carved,
      createRng(`${config.seed}:gems${tag}`),
      share,
    );
    const wallTorches = placeWallTorches(
      carved,
      createRng(`${config.seed}:torches${tag}`),
    );
    // Rooms go only where neither a gem nor a torch is.
    const rooms = placeRooms(
      carved,
      createRng(`${config.seed}:rooms${tag}`),
      new Set([
        ...gems,
        ...wallTorches.map(({ x, y }) => cellIndex(carved, x, y)),
      ]),
    );
    const maze = openRooms(carved, rooms);
    const decor = placeDecor(
      maze,
      createRng(`${config.seed}:decor${tag}`),
      wallTorches,
      gems,
      index === LOWER
        ? { rooms, mossFactor: LOWER_FLOOR_MOSS, tallDoors: stairFeet(stairs) }
        : { rooms },
    );
    return { maze, gems, wallTorches, decor, rooms };
  });
  const secrets = placeSecretDoors(
    furnished,
    stairs,
    createRng(`${config.seed}:secrets`),
  );
  const floors = furnished.map(
    ({ maze, gems, wallTorches, decor, rooms }, index) =>
      createFloor(maze, gems, wallTorches, decor, rooms, secrets[index]),
  );
  return createGameFromFloors(config, floors, stairs);
}

function turn(state: GameState, quarterTurns: number): StepEvent {
  const from = state.pose;
  const to: Pose = { ...from, dir: rotate(from.dir, quarterTurns) };
  state.pose = to;
  return {
    kind: 'turn',
    from,
    to,
    moveDir: from.dir,
    turn: quarterTurns,
    collectedGem: false,
    firstVisit: false,
  };
}

function travel(state: GameState, moveDir: Direction): StepEvent {
  const from = state.pose;
  const base = {
    from,
    moveDir,
    turn: 0,
    collectedGem: false,
    firstVisit: false,
  };
  const { maze, secrets } = currentFloor(state);
  let openedDoor = false;
  if (isExitMove(maze, from.x, from.y, moveDir)) {
    state.status = 'escaped';
    state.steps += 1;
    return { ...base, kind: 'escape', to: from };
  }
  if (hasWall(maze, from.x, from.y, moveDir)) {
    const index = secretDoorAt(secrets, from.x, from.y, moveDir);
    if (index < 0) {
      return { ...base, kind: 'bump', to: from };
    }
    // Walking through a secret door opens it for good: its panel goes,
    // and it is a wall no longer.
    secrets[index].found = true;
    openedDoor = true;
    openWall(maze, from.x, from.y, moveDir);
  }
  const x = from.x + DX[moveDir];
  const y = from.y + DY[moveDir];
  const to: Pose = {
    x,
    y,
    dir: from.dir,
    floor: floorAfterMove(state.stairs, x, y, floorOf(from)),
  };
  const index = cellIndex(maze, to.x, to.y);
  const arrived = state.floors[floorOf(to)];
  const { perNewCell, perVisitedCell } = state.torchRates;
  const firstVisit = arrived.visited[index] === 0;
  const cost = firstVisit ? perNewCell : perVisitedCell;
  const collectedGem = arrived.gems.delete(index);
  state.pose = to;
  state.steps += 1;
  // A stairway is the same place on both floors.
  for (const floor of isShaft(maze, to.x, to.y) ? state.floors : [arrived]) {
    floor.visited[index] = 1;
  }
  state.torch = clampTorch(
    clampTorch(state.torch - cost) + (collectedGem ? TORCH_GEM_BOOST : 0),
  );
  return { ...base, kind: 'move', to, collectedGem, firstVisit, openedDoor };
}

function apply(state: GameState, action: Action): StepEvent {
  switch (action) {
    case 'forward':
      return travel(state, state.pose.dir);
    case 'backward':
      return travel(state, opposite(state.pose.dir));
    case 'turnLeft':
      return turn(state, -1);
    case 'turnRight':
      return turn(state, 1);
  }
}

/**
 * Applies one player action, mutating the state. Returns null when the game
 * is already over.
 */
export function step(state: GameState, action: Action): StepEvent | null {
  if (state.status !== 'playing') {
    return null;
  }
  const event = apply(state, action);
  if (event.kind === 'move' || event.kind === 'turn') {
    state.history.push(state.pose);
  }
  look(state);
  return event;
}

/** Dims the torch for time spent playing. */
export function burnTorch(state: GameState, seconds: number): void {
  if (state.status === 'playing') {
    state.torch = clampTorch(
      state.torch - state.torchRates.perSecond * seconds,
    );
  }
}

export function gemsCollected(state: GameState): number {
  return state.totalGems - gemsLeft(state);
}
