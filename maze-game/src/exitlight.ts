import { intensityFor, lightLevel } from './falloff';
import type { Maze } from './maze';
import {
  createLightMap,
  LIGHT_MAP_RESOLUTION,
  lightBounds,
  traceLight,
  type LightBand,
  type LightMap,
} from './lightmap';
import {
  cellCenter,
  letsLightThrough,
  tileIndexAt,
  TILE_EXIT,
  WALL_THICKNESS,
  type TileMap,
} from './world';

/** Distance from the portal at which the fog has swallowed its glow. */
const RADIUS = 2.5;
const STRENGTH = 0.35;
/** Offsets along the portal face that are tested for visibility. */
const PORTAL_HALF_SPAN = 0.35;
const PORTAL_SAMPLES = [-1, -0.5, 0, 0.5, 1].map(
  (share) => share * PORTAL_HALF_SPAN,
);
const INSIDE_PORTAL = 0.05;
/** Height above the floor from which the portal is taken to shine. */
const PORTAL_HEIGHT = 0.4;

/**
 * The glow cast by the exit portal onto nearby surfaces, as a light map
 * over the whole maze. Each sample is lit only as far as it has a clear
 * line of sight to the portal, so the light never passes through walls.
 */
export function buildExitLight(maze: Maze, map: TileMap): LightMap {
  const light = createLightMap(map);
  const { columns, data, low, high } = light;
  const portalX = cellCenter(maze.exit.x);
  const portalY = WALL_THICKNESS;
  const band: LightBand = { low: 0, high: 1 };
  const intensity = intensityFor(RADIUS);
  // From the outer edge of the maze, to take in the floor of the doorway
  // the portal stands in.
  const bounds = lightBounds(light, {
    x: portalX,
    y: portalY,
    height: PORTAL_HEIGHT,
    centerX: portalX,
    centerY: portalY,
    radius: RADIUS,
  });

  for (let row = bounds.row0; row < bounds.row1; row++) {
    for (let column = bounds.column0; column < bounds.column1; column++) {
      const x = (column + 0.5) / LIGHT_MAP_RESOLUTION;
      const y = (row + 0.5) / LIGHT_MAP_RESOLUTION;
      const tile = map.tiles[tileIndexAt(y) * map.width + tileIndexAt(x)];
      if (!letsLightThrough(tile) && tile !== TILE_EXIT) {
        continue;
      }
      const dx = x - portalX;
      const dy = y - portalY;
      const falloff = lightLevel(intensity, dx * dx + dy * dy);
      if (falloff <= 0) {
        continue;
      }
      const index = row * columns + column;
      if (tile === TILE_EXIT) {
        // Inside the doorway of the portal nothing stands in the way.
        data[index] = falloff * STRENGTH;
        continue;
      }
      let visible = 0;
      // Lit at every height at which any part of the portal is in view.
      let bottom = 1;
      let top = 0;
      for (const offset of PORTAL_SAMPLES) {
        const targetX = portalX + offset;
        const targetY = portalY - INSIDE_PORTAL;
        if (
          traceLight(map, x, y, targetX, targetY, PORTAL_HEIGHT, band, true)
        ) {
          visible++;
          bottom = Math.min(bottom, band.low);
          top = Math.max(top, band.high);
        }
      }
      if (visible > 0) {
        data[index] = (visible / PORTAL_SAMPLES.length) * falloff * STRENGTH;
        low[index] = Math.max(0, bottom);
        high[index] = Math.min(1, top);
      }
    }
  }
  return light;
}
