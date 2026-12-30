import {
  chestAt,
  chestIn,
  compassReach,
  keyCount,
  placeChests,
  type Chest,
  type Item,
} from './chests';
import {
  isLockedDoor,
  placeLockedDoors,
  removeBars,
  type UnlockedDoor,
} from './lockeddoors';
import { placeSecretDoors, secretDoorAt, type SecretDoor } from './secretdoors';
import {
  cellIndex,
  DIRECTIONS,
  DX,
  DY,
  East,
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
  type Direction,
  type Maze,
  sideIndex,
} from './maze';
import { generateMaze } from './carve';
import {
  emptyDecor,
  placeDecor,
  type Decor,
  type DecorOptions,
  type WallSpot,
} from './decor';
import { EndView, portalWindows, roomsWithoutDeadAreas } from './endview';
import {
  floorAfterMove,
  FLOOR_COUNT,
  generateBuilding,
  landingsOf,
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
import { placeGems } from './gems';
import { createRng } from './rng';
import { roomsBesideHalls } from './stairhalls';
import {
  boostOf,
  clampTorch,
  GEM_BOOST,
  type GemKind,
  lowestTorch,
  paceFor,
  torchCells,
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
import { Walks } from './walks';
import { placeWallTorches, type WallTorch } from './walltorch';
import { medianWayOut } from './wayout';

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
  /** Cell indices of all the gems there were at the start. */
  readonly allGems: readonly number[];
  /** Those of all the gems that are rubies; the others are sapphires. */
  readonly rubies: ReadonlySet<number>;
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
  /** The treasure chests, all in dead ends. */
  readonly chests: readonly Chest[];
  /** The locked doors that the player has opened with a key, in order. */
  readonly unlocked: UnlockedDoor[];
  /** Whether the player has found the map of the floor. */
  hasMap: boolean;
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
  /** How many rubies there were at the start: only they count at the end. */
  readonly totalRubies: number;
  /** Cells the player has walked into for the first time. */
  explored: number;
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
  /** Whether the player has found the compass. */
  hasCompass: boolean;
  /** Keys the player has and has not used yet. */
  keys: number;
  /**
   * What is coming out of the chest the player has just walked up to. It is
   * theirs once takeItem is called, at the latest by the next step.
   */
  emerging: Item | null;
  /**
   * Quarter turns of the full-screen map, clockwise, which stay the same for
   * the whole run. Null until the player first opens that map.
   */
  mapTurn: number | null;
}

/** The floor a pose is on. */
export function floorOf(pose: Pose): number {
  return pose.floor ?? 0;
}

/** The floor the player is on. */
export function currentFloor(state: GameState): FloorState {
  return state.floors[floorOf(state.pose)];
}

/** The gems of one kind on a floor that have not been collected yet. */
export function gemsOfKind(
  { gems, rubies }: Pick<FloorState, 'gems' | 'rubies'>,
  kind: GemKind,
): number[] {
  return [...gems].filter((cell) => rubies.has(cell) === (kind === 'ruby'));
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
  /** The kind of gem that was picked up, if any. */
  readonly collectedGem: GemKind | null;
  /** Whether a move took the player into a cell for the first time. */
  readonly firstVisit: boolean;
  /** Whether a move took the player through a secret door not yet open. */
  readonly openedDoor?: boolean;
  /** Whether a move took the player through a locked door, with a key. */
  readonly unlockedDoor?: boolean;
  /** The chest that a move opened, if any. */
  readonly openedChest?: Chest;
}

/** How much more moss grows on the lower floor than on the upper. */
const LOWER_FLOOR_MOSS = 2;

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
  rubies: ReadonlySet<number> = new Set(),
  chests: readonly Chest[] = [],
): FloorState {
  return {
    maze,
    gems,
    allGems: [...gems],
    rubies,
    visited: new Uint8Array(maze.width * maze.height),
    seen: createKnowledge(maze),
    wallTorches,
    decor,
    rooms,
    secrets,
    chests,
    unlocked: [],
    hasMap: false,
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
  const count = (of: (floor: FloorState) => number): number =>
    floors.reduce((sum, floor) => sum + of(floor), 0);
  const totalRubies = count(({ rubies }) => rubies.size);
  const state: GameState = {
    config,
    floors,
    stairs,
    pose,
    status: 'playing',
    steps: 0,
    totalRubies,
    explored: 0,
    mapTurn: null,
    history: [pose],
    torch: TORCH_START,
    torchRates: torchRatesFor(
      maze.width * maze.height * floors.length,
      boostOf(
        count(({ gems }) => gems.size),
        totalRubies,
      ),
      paceFor(maze.width, maze.height),
    ),
    hasCompass: false,
    keys: 0,
    emerging: null,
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

/** The shortest way from the start to the exit, as places. */
function mainPath(mazes: readonly Maze[], walks: Walks): number[] {
  const placeOf = (end: 'start' | 'exit'): number => {
    const floor = mazes.findIndex((maze) => isPlaced(maze[end]));
    return walks.place(floor, mazes[floor][end].x, mazes[floor][end].y);
  };
  return walks.route(placeOf('start'), placeOf('exit'));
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
  const walksOf = (floors: readonly Maze[]): Walks =>
    new Walks(floors, (x, y, floor) => floorAfterMove(stairs, x, y, floor));
  const carvedWalks = walksOf(mazes);
  const boardSize = Math.max(config.width, config.height);
  const chestPlaces = placeChests(
    carvedWalks,
    mainPath(mazes, carvedWalks),
    count,
    keyCount(boardSize),
    compassReach(
      boardSize,
      medianWayOut(config.width, config.height, count, maxPathFor(config)),
    ),
    createRng(`${config.seed}:chests`),
  );
  const chestsByFloor = mazes.map((carved, floor) =>
    chestPlaces
      .filter(({ place }) => carvedWalks.floorAt(place) === floor)
      .map(({ place, item }) =>
        chestIn(carved, place % carvedWalks.cells, item),
      ),
  );
  const chestCells = mazes.map(
    (carved, floor) =>
      new Set(chestsByFloor[floor].map(({ x, y }) => cellIndex(carved, x, y))),
  );
  const gemsByFloor = placeGems(
    mazes,
    stairs,
    createRng(`${config.seed}:gems`),
    new Set(chestPlaces.map(({ place }) => place)),
  );
  const lights = mazes.map((carved, index) => {
    // Separate generators, so that one floor does not change another, and
    // torches do not change a seed's maze or gems.
    const tag = index === 0 ? '' : `:${index}`;
    const { all: gems } = gemsByFloor[index];
    const wallTorches = placeWallTorches(
      carved,
      createRng(`${config.seed}:torches${tag}`),
    );
    // Rooms go only where there is no gem, torch or chest.
    const rooms = placeRooms(
      carved,
      createRng(`${config.seed}:rooms${tag}`),
      new Set([
        ...gems,
        ...chestCells[index],
        ...wallTorches.map(({ x, y }) => cellIndex(carved, x, y)),
      ]),
    );
    return { gems, wallTorches, rooms };
  });
  const roomsByFloor = roomsWithoutDeadAreas(
    mazes,
    roomsBesideHalls(
      mazes,
      lights.map(({ rooms }) => rooms),
      landingsOf(stairs, walksOf(mazes)),
      walksOf,
    ),
    walksOf,
  );
  const opened = mazes.map((carved, index) =>
    openRooms(carved, roomsByFloor[index]),
  );
  const view = new EndView(opened, walksOf(opened));
  const furnished = opened.map((maze, index) => {
    const tag = index === 0 ? '' : `:${index}`;
    const { gems, wallTorches } = lights[index];
    const rooms = roomsByFloor[index];
    const options: DecorOptions = {
      rooms,
      ...(isPlaced(maze.exit) && {
        windows: portalWindows(maze, view, wallTorches),
        allowsGrilles: (grilles) => view.allowsGrilles(grilles),
      }),
      ...(index === LOWER && {
        mossFactor: LOWER_FLOOR_MOSS,
        tallDoors: stairFeet(stairs),
      }),
    };
    const decor = placeDecor(
      maze,
      createRng(`${config.seed}:decor${tag}`),
      wallTorches,
      gems,
      options,
    );
    const closed = chestCells[index];
    return { maze, gems, wallTorches, decor, rooms, closed };
  });
  const secrets = placeSecretDoors(
    furnished,
    stairs,
    createRng(`${config.seed}:secrets`),
  );
  const keys = chestPlaces.filter(({ item }) => item === 'key').length;
  const lockedDoors = placeLockedDoors(
    furnished.map((floor, index) => ({
      ...floor,
      secrets: secrets[index],
      ...(isPlaced(floor.maze.exit) && {
        allowsGrilles: (grilles: Uint8Array) => view.allowsGrilles(grilles),
      }),
    })),
    stairs,
    keys,
    createRng(`${config.seed}:locks`),
  );
  // On the smallest boards there may be no wall for a locked door. A key
  // that would open nothing is left out, with its chest.
  let spareKeys = keys - lockedDoors;
  const keptChests = chestsByFloor.map((chests) =>
    chests.filter(({ item }) => item !== 'key' || spareKeys-- <= 0),
  );
  const floors = furnished.map(
    ({ maze, gems, wallTorches, decor, rooms }, index) =>
      createFloor(
        maze,
        gems,
        wallTorches,
        decor,
        rooms,
        secrets[index],
        gemsByFloor[index].rubies,
        keptChests[index],
      ),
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
    collectedGem: null,
    firstVisit: false,
  };
}

function travel(state: GameState, moveDir: Direction): StepEvent {
  const from = state.pose;
  const base = {
    from,
    moveDir,
    turn: 0,
    collectedGem: null,
    firstVisit: false,
  };
  const { maze, secrets, decor, unlocked } = currentFloor(state);
  let openedDoor = false;
  let unlockedDoor = false;
  if (isExitMove(maze, from.x, from.y, moveDir)) {
    state.status = 'escaped';
    state.steps += 1;
    return { ...base, kind: 'escape', to: from };
  }
  if (hasWall(maze, from.x, from.y, moveDir)) {
    const index = secretDoorAt(secrets, from.x, from.y, moveDir);
    if (index >= 0) {
      // Walking through a secret door opens it for good: its panel goes,
      // and it is a wall no longer.
      secrets[index].found = true;
      openedDoor = true;
    } else if (
      state.keys > 0 &&
      isLockedDoor(maze, decor, from.x, from.y, moveDir)
    ) {
      // So does a key with a locked door, and is used up by it.
      state.keys -= 1;
      unlocked.push({ x: from.x, y: from.y, dir: moveDir });
      removeBars(maze, decor, from.x, from.y, moveDir);
      unlockedDoor = true;
    } else {
      return { ...base, kind: 'bump', to: from };
    }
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
  const firstVisit = arrived.visited[index] === 0;
  const cost = firstVisit ? state.torchRates.perNewCell : 0;
  const collectedGem: GemKind | null = !arrived.gems.delete(index)
    ? null
    : arrived.rubies.has(index)
      ? 'ruby'
      : 'sapphire';
  const chest = chestAt(arrived.chests, to.x, to.y);
  const openedChest = chest?.opened === false ? chest : undefined;
  if (openedChest !== undefined) {
    openedChest.opened = true;
    state.emerging = openedChest.item;
  }
  state.pose = to;
  state.steps += 1;
  // A stairway is the same place on both floors.
  for (const floor of isShaft(maze, to.x, to.y) ? state.floors : [arrived]) {
    floor.visited[index] = 1;
  }
  state.explored += firstVisit ? 1 : 0;
  state.torch = clampTorch(
    clampTorch(state.torch - cost, lowestTorch(state.explored)) +
      (collectedGem === null ? 0 : GEM_BOOST[collectedGem]),
  );
  return {
    ...base,
    kind: 'move',
    to,
    collectedGem,
    firstVisit,
    openedDoor,
    unlockedDoor,
    openedChest,
  };
}

/** Gives the player what has come out of a chest, if anything has. */
export function takeItem(state: GameState): void {
  switch (state.emerging) {
    case 'map':
      currentFloor(state).hasMap = true;
      break;
    case 'compass':
      state.hasCompass = true;
      break;
    case 'key':
      state.keys += 1;
      break;
    case null:
      break;
  }
  state.emerging = null;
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
  takeItem(state);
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
      lowestTorch(state.explored),
    );
  }
}

export function rubiesCollected(state: GameState): number {
  return state.floors.reduce(
    (sum, floor) => sum - gemsOfKind(floor, 'ruby').length,
    state.totalRubies,
  );
}
