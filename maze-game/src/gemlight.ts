import { buildLightMap, type LightMap } from './lightmap';
import type { Maze } from './maze';
import { cellCenter, type TileMap } from './world';

/**
 * Distance from a gem at which the fog has swallowed its light: it reaches
 * across the cells next to the gem's own, where there is an opening.
 */
const GEM_LIGHT_RADIUS = 1.9;
/** Height above the floor at which a gem hangs. */
export const GEM_HEIGHT = 0.4;

/** Light cast by the gems still in the maze; rebuilt when one is taken. */
export function buildGemLight(
  maze: Maze,
  map: TileMap,
  gems: Iterable<number>,
): LightMap {
  const lights = [];
  for (const cell of gems) {
    const x = cellCenter(cell % maze.width);
    const y = cellCenter(Math.floor(cell / maze.width));
    lights.push({
      x,
      y,
      height: GEM_HEIGHT,
      centerX: x,
      centerY: y,
      radius: GEM_LIGHT_RADIUS,
    });
  }
  return buildLightMap(map, lights);
}
