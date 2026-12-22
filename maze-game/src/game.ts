import {
  cellIndex,
  deadEnds,
  DIRECTIONS,
  DX,
  DY,
  generateMaze,
  hasWall,
  inBounds,
  isExitMove,
  North,
  opposite,
  rotate,
  type Cell,
  type Direction,
  type Maze,
} from './maze';
import { emptyDecor, placeDecor, type Decor } from './decor';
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
}

export interface GameConfig {
  readonly width: number;
  readonly height: number;
  readonly seed: string;
}

export interface GameState {
  readonly config: GameConfig;
  readonly maze: Maze;
  pose: Pose;
  status: GameStatus;
  steps: number;
  /** Cell indices of gems that have not been collected yet. */
  readonly gems: Set<number>;
  readonly totalGems: number;
  /** 1 for every cell the player has stood on. */
  readonly visited: Uint8Array;
  /** Everything the player has seen so far; drives the map. */
  readonly seen: Knowledge;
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
  /** Fixed torches mounted on the maze walls. */
  readonly wallTorches: readonly WallTorch[];
  /** Moss, cracks, doorways and other details on the walls. */
  readonly decor: Decor;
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
}

const CELLS_PER_GEM = 12;
const MAX_GEMS = 40;

export function gemCountFor(width: number, height: number): number {
  const cells = width * height;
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
    if (index !== startIndex) {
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
): Sight {
  const lit = new Set(gems);
  lit.add(cellIndex(maze, maze.exit.x, maze.exit.y));
  for (const moss of decor.glowMoss) {
    lit.add(cellIndex(maze, moss.x, moss.y));
  }
  for (const torch of wallTorches) {
    lit.add(cellIndex(maze, torch.x, torch.y));
    // A torch lights the cells next to its own as well, where the way is
    // open or barred.
    for (const dir of DIRECTIONS) {
      const index = cellIndex(maze, torch.x, torch.y) * 4 + dir;
      if (!hasWall(maze, torch.x, torch.y, dir) || decor.grilles[index] !== 0) {
        const x = torch.x + DX[dir];
        const y = torch.y + DY[dir];
        if (inBounds(maze, x, y)) {
          lit.add(cellIndex(maze, x, y));
        }
      }
    }
  }
  return { grilles: decor.grilles, lit };
}

/** Builds the initial state for a given maze; used directly by tests. */
export function createGameFromMaze(
  config: GameConfig,
  maze: Maze,
  gems: Set<number>,
  wallTorches: readonly WallTorch[] = [],
  decor: Decor = emptyDecor(maze),
): GameState {
  const visited = new Uint8Array(maze.width * maze.height);
  visited[cellIndex(maze, maze.start.x, maze.start.y)] = 1;
  const pose: Pose = { x: maze.start.x, y: maze.start.y, dir: North };
  const seen = createKnowledge(maze);
  reveal(
    maze,
    seen,
    pose,
    torchCells(TORCH_START),
    sightFor(maze, gems, wallTorches, decor),
  );
  return {
    config,
    maze,
    pose,
    status: 'playing',
    steps: 0,
    gems,
    totalGems: gems.size,
    visited,
    seen,
    history: [pose],
    torch: TORCH_START,
    torchRates: torchRatesFor(maze.width, maze.height, gems.size),
    wallTorches,
    decor,
  };
}

export function createGame(config: GameConfig): GameState {
  const rng = createRng(`${config.seed}:${config.width}x${config.height}`);
  const maze = generateMaze(config.width, config.height, rng);
  const gems = placeGems(maze, rng, gemCountFor(config.width, config.height));
  // A separate generator, so torches do not change a seed's maze or gems.
  const torchRng = createRng(`${config.seed}:torches`);
  const wallTorches = placeWallTorches(maze, torchRng);
  const decorRng = createRng(`${config.seed}:decor`);
  const decor = placeDecor(maze, decorRng, wallTorches, gems);
  return createGameFromMaze(config, maze, gems, wallTorches, decor);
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
  };
}

function travel(state: GameState, moveDir: Direction): StepEvent {
  const from = state.pose;
  const base = { from, moveDir, turn: 0 };
  if (isExitMove(state.maze, from.x, from.y, moveDir)) {
    state.status = 'escaped';
    state.steps += 1;
    return { ...base, kind: 'escape', to: from, collectedGem: false };
  }
  if (hasWall(state.maze, from.x, from.y, moveDir)) {
    return { ...base, kind: 'bump', to: from, collectedGem: false };
  }
  const to: Pose = {
    x: from.x + DX[moveDir],
    y: from.y + DY[moveDir],
    dir: from.dir,
  };
  const index = cellIndex(state.maze, to.x, to.y);
  const { perNewCell, perVisitedCell } = state.torchRates;
  const cost = state.visited[index] === 0 ? perNewCell : perVisitedCell;
  const collectedGem = state.gems.delete(index);
  state.pose = to;
  state.steps += 1;
  state.visited[index] = 1;
  state.torch = clampTorch(
    clampTorch(state.torch - cost) + (collectedGem ? TORCH_GEM_BOOST : 0),
  );
  return { ...base, kind: 'move', to, collectedGem };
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
  reveal(
    state.maze,
    state.seen,
    state.pose,
    torchCells(state.torch),
    sightFor(state.maze, state.gems, state.wallTorches, state.decor),
  );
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
  return state.totalGems - state.gems.size;
}
