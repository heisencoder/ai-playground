import type { BufferGeometry } from 'three';
import {
  Craft,
  CRAFT_BARS,
  CRAFT_ENAMEL,
  facing,
  movedTo,
  type Corner,
} from './craft';
import { DOOR_ARCH } from './doorframe';
import {
  BAR_HALF_WIDTH,
  barSpacing,
  CROSS_BAR_HALF_WIDTH,
  CROSS_BAR_HEIGHTS,
} from './mazegeometry';

/** Locks: the one on a locked door, and the keyhole it shares with chests. */

/** The lock fills the gap between the two bars in the middle of a door. */
const HALF_SIZE = barSpacing(DOOR_ARCH) / 2 - BAR_HALF_WIDTH + 0.001;
/**
 * Height of the middle of the lock: it rests on the lower bar across the
 * door, low enough not to hide a gem in the cell behind.
 */
export const DOOR_LOCK_HEIGHT =
  CROSS_BAR_HEIGHTS[0] + CROSS_BAR_HALF_WIDTH + HALF_SIZE - 0.001;
/** How far it stands out from the middle of the wall, with its cover. */
const CASE_FRONT = 0.016;
const COVER_FRONT = 0.0195;
const COVER_INSET = 0.009;
/** The beads of the weld along the bars: how many, how large, how far out. */
const BEADS = 9;
const BEAD = 0.0062;
const BEAD_FRONT = 0.007;
/** How much larger its keyhole is than that of a chest. */
const HOLE_SIZE = 1.7;

/**
 * Adds a keyhole on a surface that faces +z, with a ring around it of what
 * the craft uses just then.
 */
export function addKeyhole(
  craft: Craft,
  y: number,
  z: number,
  size: number,
): void {
  craft.ring(0.0115 * size, 0.0024 * size, facing([0, y, z], [0, 0, 1]));
  // A round hole with a slot under it.
  craft.use(CRAFT_ENAMEL, [14, 10, 8]);
  const front = z + 0.0008;
  craft.lathe(
    [
      [0.0052 * size, 0],
      [0, 0],
    ],
    14,
    movedTo(0, y, front),
  );
  const hole = (x: number, up: number): Corner => ({
    at: [x * size, y + up * size, front],
    normal: [0, 0, 1],
    grain: [x, up],
  });
  craft.polygon(
    [
      hole(-0.0022, 0),
      hole(0.0022, 0),
      hole(0.0034, -0.0095),
      hole(-0.0034, -0.0095),
    ],
    [0, 0, 1],
  );
}

/**
 * The square lock of a door as seen from one side of it, around the origin:
 * an iron case welded to the bars to its left and right.
 */
export function buildDoorLock(): BufferGeometry {
  const craft = new Craft().use(CRAFT_BARS);
  const half = HALF_SIZE;
  craft.block([-half, -half, 0], [half, half, CASE_FRONT], 0.003);
  const cover = half - COVER_INSET;
  craft.block([-cover, -cover, 0], [cover, cover, COVER_FRONT], 0.0025);
  for (const side of [-1, 1]) {
    for (let bead = 0; bead < BEADS; bead++) {
      const y = ((bead + 0.5) / BEADS) * 2 * half - half;
      craft.rivet([side * half, y, BEAD_FRONT], [0, 0, 1], BEAD);
    }
  }
  addKeyhole(craft, 0.003, COVER_FRONT, HOLE_SIZE);
  return craft.build();
}
