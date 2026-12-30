import type { BufferGeometry } from 'three';
import {
  Craft,
  CRAFT_BRASS,
  CRAFT_ENAMEL,
  CRAFT_IRON,
  facing,
  movedTo,
  type Corner,
} from './craft';

/** Locks: the one on a locked door, and the keyhole it shares with chests. */

/** Height of the middle of the lock on a door. */
export const DOOR_LOCK_HEIGHT = 0.4;
/** Half the side of the square iron plate of a lock, and of its brass one. */
const PLATE = 0.095;
const FACE = 0.068;
/** How far each stands out from the middle of the wall. */
const PLATE_FRONT = 0.021;
const FACE_FRONT = 0.031;
const RIVET = 0.0085;
/** How much larger its keyhole is than that of a chest. */
const HOLE_SIZE = 3;

/** Adds a keyhole with a ring around it, on a surface that faces +z. */
export function addKeyhole(
  craft: Craft,
  y: number,
  z: number,
  size: number,
): void {
  craft.use(CRAFT_BRASS);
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
 * a riveted iron plate over the bars, and a brass one with the keyhole.
 */
export function buildDoorLock(): BufferGeometry {
  const craft = new Craft();
  craft.use(CRAFT_IRON);
  craft.block([-PLATE, -PLATE, 0], [PLATE, PLATE, PLATE_FRONT], 0.004);
  const corner = (PLATE + FACE) / 2;
  for (const x of [-corner, corner]) {
    for (const y of [-corner, corner]) {
      craft.rivet([x, y, PLATE_FRONT], [0, 0, 1], RIVET);
    }
  }
  craft.use(CRAFT_BRASS);
  craft.block([-FACE, -FACE, 0], [FACE, FACE, FACE_FRONT], 0.005);
  addKeyhole(craft, 0.008, FACE_FRONT, HOLE_SIZE);
  return craft.build();
}
