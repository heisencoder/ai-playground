import type { Chest } from './chests';
import type { SecretDoor } from './secretdoors';
import { buildMossLight, type Decor } from './decor';
import { buildExitLight } from './exitlight';
import { gemsOfKind, type GameState } from './game';
import { buildGemLight } from './gemlight';
import type { LightMap } from './lightmap';
import { isPlaced, type Maze } from './maze';
import type { Palette } from './palette';
import { chandelierRooms, type Room } from './rooms';
import type { GemKind } from './torch';
import {
  buildChandelierLight,
  buildTorchLight,
  type WallTorch,
} from './walltorch';
import { buildTileMap, type TileMap } from './world';

/** Everything about a maze that stays the same while it is played. */
export interface Level {
  readonly maze: Maze;
  readonly map: TileMap;
  readonly decor: Decor;
  readonly wallTorches: readonly WallTorch[];
  /** Walls that can be walked through. */
  readonly secrets: readonly SecretDoor[];
  readonly chests: readonly Chest[];
  /** The rooms with a chandelier. */
  readonly chandeliers: readonly Room[];
  readonly palette: Palette;
  /** Light from the exit portal, on the floor that has it. */
  readonly exitLight: LightMap | null;
  readonly torchLight: LightMap;
  readonly chandelierLight: LightMap;
  readonly mossLight: LightMap;
  /**
   * Light from the gems of each kind still there. When a gem is taken it is
   * changed in place (see removeGemLight), and the view is told where.
   */
  readonly gemLight: Readonly<Record<GemKind, LightMap>>;
}

/** The floors of a game as the view shows them, from the top down. */
export function buildLevels(state: GameState, palette: Palette): Level[] {
  return state.floors.map((floor) => {
    const { maze, decor, wallTorches, rooms, secrets, chests } = floor;
    const chandeliers = chandelierRooms(rooms);
    const map = buildTileMap(maze, decor.grilles, decor.doors);
    return {
      maze,
      map,
      decor,
      wallTorches,
      secrets,
      chests,
      chandeliers,
      palette,
      exitLight: isPlaced(maze.exit) ? buildExitLight(maze, map) : null,
      torchLight: buildTorchLight(map, wallTorches),
      chandelierLight: buildChandelierLight(map, chandeliers),
      mossLight: buildMossLight(map, decor.glowMoss),
      gemLight: {
        sapphire: buildGemLight(maze, map, gemsOfKind(floor, 'sapphire')),
        ruby: buildGemLight(maze, map, gemsOfKind(floor, 'ruby')),
      },
    };
  });
}
