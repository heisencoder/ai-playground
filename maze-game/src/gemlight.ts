import {
  addLight,
  buildLightMap,
  clearLight,
  lightBounds,
  regionsOverlap,
  type LightMap,
  type PointLight,
  type SampleRegion,
} from './lightmap';
import type { Maze } from './maze';
import { cellCenter, type TileMap } from './world';

/**
 * Distance from a gem at which the fog has swallowed its light: it reaches
 * across the cells next to the gem's own, where there is an opening.
 */
const GEM_LIGHT_RADIUS = 1.9;
/** Height above the floor at which a gem hangs. */
export const GEM_HEIGHT = 0.4;

/** The light of the gem in a cell. */
function gemLightIn(maze: Maze, cell: number): PointLight {
  const x = cellCenter(cell % maze.width);
  const y = cellCenter(Math.floor(cell / maze.width));
  return {
    x,
    y,
    height: GEM_HEIGHT,
    centerX: x,
    centerY: y,
    radius: GEM_LIGHT_RADIUS,
  };
}

/** Light cast by the gems in the maze. */
export function buildGemLight(
  maze: Maze,
  map: TileMap,
  gems: Iterable<number>,
): LightMap {
  return buildLightMap(
    map,
    [...gems].map((cell) => gemLightIn(maze, cell)),
  );
}

/**
 * Takes the light of a gem that was picked up in `cell` out of the light
 * of the gems, leaving that of the `gems` still there. Only the samples
 * its light reached are worked out again, so the cost does not grow with
 * the size of the maze. Returns the samples that may have changed.
 */
export function removeGemLight(
  light: LightMap,
  maze: Maze,
  map: TileMap,
  gems: Iterable<number>,
  cell: number,
): SampleRegion {
  const region = lightBounds(light, gemLightIn(maze, cell));
  clearLight(light, region);
  for (const other of gems) {
    const source = gemLightIn(maze, other);
    if (other !== cell && regionsOverlap(region, lightBounds(light, source))) {
      addLight(light, map, source);
    }
  }
  return region;
}
