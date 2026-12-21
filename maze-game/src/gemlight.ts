import { buildLightMap, type LightMap } from './lightmap';
import type { Maze } from './maze';
import { cellCenter, type TileMap } from './world';

/**
 * Distance from a gem at which its light has faded to nothing: it covers the
 * gem's own cell and spills a little way through any openings.
 */
const GEM_LIGHT_RADIUS = 0.9;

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
    lights.push({ x, y, centerX: x, centerY: y, radius: GEM_LIGHT_RADIUS });
  }
  return buildLightMap(map, lights);
}
