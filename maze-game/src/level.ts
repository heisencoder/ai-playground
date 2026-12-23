import { buildMossLight, type Decor } from './decor';
import { buildExitLight } from './exitlight';
import type { GameState } from './game';
import { buildGemLight } from './gemlight';
import type { LightMap } from './lightmap';
import { isPlaced, type Maze } from './maze';
import type { Palette } from './palette';
import { buildTorchLight, type WallTorch } from './walltorch';
import { buildTileMap, type TileMap } from './world';

/** Everything about a maze that stays the same while it is played. */
export interface Level {
  readonly maze: Maze;
  readonly map: TileMap;
  readonly decor: Decor;
  readonly wallTorches: readonly WallTorch[];
  readonly palette: Palette;
  /** Light from the exit portal, on the floor that has it. */
  readonly exitLight: LightMap | null;
  readonly torchLight: LightMap;
  readonly mossLight: LightMap;
  /**
   * Light from the gems still there. When a gem is taken it is changed in
   * place (see removeGemLight), and the view is told where.
   */
  readonly gemLight: LightMap;
}

/** The floors of a game as the view shows them, from the top down. */
export function buildLevels(state: GameState, palette: Palette): Level[] {
  return state.floors.map(({ maze, decor, wallTorches, gems }) => {
    const map = buildTileMap(maze, decor.grilles, decor.doors);
    return {
      maze,
      map,
      decor,
      wallTorches,
      palette,
      exitLight: isPlaced(maze.exit) ? buildExitLight(maze, map) : null,
      torchLight: buildTorchLight(map, wallTorches),
      mossLight: buildMossLight(map, decor.glowMoss),
      gemLight: buildGemLight(maze, map, gems),
    };
  });
}
