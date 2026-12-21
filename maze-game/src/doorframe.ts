import { clamp01, smoothstep } from './raster';
import { hash2 } from './textures';

/** Doorway styles. 0 means a plain opening. */
export const DOOR_NONE = 0;
/** A round stone arch. */
export const DOOR_ARCH = 1;
/** A flat stone lintel resting on square corner blocks. */
export const DOOR_SQUARE = 2;
/** A pointed stone arch. */
export const DOOR_POINTED = 3;
/** A wooden beam with diagonal braces. */
export const DOOR_TIMBER = 4;
export const DOOR_STYLES: readonly number[] = [
  DOOR_ARCH,
  DOOR_SQUARE,
  DOOR_POINTED,
  DOOR_TIMBER,
];
/** The style of the frame around the exit portal. */
export const EXIT_DOOR_STYLE = DOOR_ARCH;

/**
 * Width of the post on each side of a doorway, as a share of the opening.
 * The posts stand on the floor and carry the top of the frame.
 */
export const DOOR_JAMB = 0.08;
/** Width of the frame around the opening, in the same units. */
export const DOOR_FRAME_WIDTH = DOOR_JAMB;

const DOOR_BEAM = 0.76;

/**
 * Height above the floor (0..1) of the underside of a doorway's frame at
 * position `u` (0..1) across the gap between its posts. Everything above it
 * is solid. It is always above eye level.
 */
export function doorClearance(style: number, u: number): number {
  const off = Math.min(1, Math.abs(u * 2 - 1));
  switch (style) {
    case DOOR_ARCH:
      return 0.56 + 0.32 * Math.sqrt(1 - off * off);
    case DOOR_SQUARE:
      return off > 0.78 ? 0.62 : DOOR_BEAM;
    case DOOR_POINTED:
      return 0.54 + 0.4 * (1 - off) ** 0.6;
    case DOOR_TIMBER:
      return off > 0.55 ? DOOR_BEAM - ((off - 0.55) / 0.45) * 0.2 : DOOR_BEAM;
    default:
      return 1;
  }
}

/**
 * Height of the open part of a doorway at position `u` (0..1) across the
 * whole opening in the wall: 0 where a post stands.
 */
export function doorOpening(style: number, u: number): number {
  if (u < DOOR_JAMB || u > 1 - DOOR_JAMB) {
    return 0;
  }
  return doorClearance(style, (u - DOOR_JAMB) / (1 - 2 * DOOR_JAMB));
}

/** Points along the top of the gap that the outline of a doorway follows. */
const OUTLINE_STEPS = 64;

/** The edge of the open part of a doorway, from one foot to the other. */
export interface DoorOutline {
  /** Points along the edge as (u across the opening, height). */
  readonly points: readonly (readonly [number, number])[];
  /** Distance along the edge to each point, as a share of its length. */
  readonly along: readonly number[];
  /** Length of the edge, in wall heights. */
  readonly length: number;
}

export function doorOutline(style: number): DoorOutline {
  const points: [number, number][] = [[DOOR_JAMB, 0]];
  for (let i = 0; i <= OUTLINE_STEPS; i++) {
    const across = i / OUTLINE_STEPS;
    points.push([
      DOOR_JAMB + across * (1 - 2 * DOOR_JAMB),
      doorClearance(style, across),
    ]);
  }
  points.push([1 - DOOR_JAMB, 0]);
  const along = [0];
  for (let i = 1; i < points.length; i++) {
    along.push(
      along[i - 1] +
        Math.hypot(
          points[i][0] - points[i - 1][0],
          points[i][1] - points[i - 1][1],
        ),
    );
  }
  const length = along[along.length - 1];
  return { points, along: along.map((value) => value / length), length };
}

/** Length of one stone of a stone frame, in wall heights. */
const STONE_LENGTH = 0.15;
/** Half-width of the dark line where two pieces of a frame meet. */
const JOINT_WIDTH = 0.007;
/** A turn sharper than this, in radians, starts a new timber. */
const TIMBER_TURN = 0.3;
const BYTE_MAX = 255;
/** Side, in texels, of the blocks a frame image is worked out in. */
const FRAME_BLOCK = 8;
/** Channels of a frame image. */
export const FRAME_CHANNELS = 4;

/** Places along the outline (as shares of its length) where pieces meet. */
function frameJoints(style: number, outline: DoorOutline): number[] {
  const joints: number[] = [];
  if (style === DOOR_TIMBER) {
    // Timbers meet where the frame turns a corner.
    const { points, along } = outline;
    for (let i = 1; i + 1 < points.length; i++) {
      const before = Math.atan2(
        points[i][1] - points[i - 1][1],
        points[i][0] - points[i - 1][0],
      );
      const after = Math.atan2(
        points[i + 1][1] - points[i][1],
        points[i + 1][0] - points[i][0],
      );
      let turn = Math.abs(after - before);
      turn = Math.min(turn, 2 * Math.PI - turn);
      if (turn > TIMBER_TURN) {
        joints.push(along[i]);
      }
    }
    return joints;
  }
  // Stones of equal length all the way around.
  const stones = Math.max(1, Math.round(outline.length / STONE_LENGTH));
  for (let i = 1; i < stones; i++) {
    joints.push(i / stones);
  }
  return joints;
}

/**
 * For each doorway style, a square RGBA image of the wall around the
 * doorway (row 0 at the floor). At each point:
 *
 * - red: distance to the open part as a share of `DOOR_FRAME_WIDTH`, capped
 *   at 1; the frame is drawn where it is below 1;
 * - green: how far along the outline of the opening the nearest point is;
 * - blue: brightness of the joints between the stones or timbers of the
 *   frame (1 away from a joint);
 * - alpha: brightness of the piece of the frame the point is on.
 *
 * Index 0 is an unused placeholder.
 */
export function createDoorFrames(size: number): Uint8Array[] {
  const blank = new Uint8Array(size * size * FRAME_CHANNELS).fill(BYTE_MAX);
  const frames = [blank];
  for (const style of DOOR_STYLES) {
    const outline = doorOutline(style);
    const { points, along } = outline;
    const joints = frameJoints(style, outline);
    const frame = new Uint8Array(size * size * FRAME_CHANNELS);
    // Nearest point of the outline to a point of the wall: how far away it
    // is, and how far along the outline.
    const nearestOn = (u: number, h: number): [number, number] => {
      let nearest = Infinity;
      let position = 0;
      for (let i = 0; i + 1 < points.length; i++) {
        const [ax, ay] = points[i];
        const dx = points[i + 1][0] - ax;
        const dy = points[i + 1][1] - ay;
        const lengthSquared = dx * dx + dy * dy;
        const t =
          lengthSquared === 0
            ? 0
            : clamp01(((u - ax) * dx + (h - ay) * dy) / lengthSquared);
        const offU = u - ax - dx * t;
        const offH = h - ay - dy * t;
        const squared = offU * offU + offH * offH;
        if (squared < nearest) {
          nearest = squared;
          position = along[i] + (along[i + 1] - along[i]) * t;
        }
      }
      return [Math.sqrt(nearest), position];
    };
    const write = (row: number, column: number, values: number[]): void => {
      frame.set(values, (row * size + column) * FRAME_CHANNELS);
    };
    // Most of the image is far from the outline, where every point is the
    // same; whole blocks of it are filled from one measurement.
    const farFrom = DOOR_FRAME_WIDTH + (FRAME_BLOCK * Math.SQRT2) / size;
    for (let blockRow = 0; blockRow < size; blockRow += FRAME_BLOCK) {
      for (
        let blockColumn = 0;
        blockColumn < size;
        blockColumn += FRAME_BLOCK
      ) {
        const middleU = (blockColumn + FRAME_BLOCK / 2) / size;
        const middleH = (blockRow + FRAME_BLOCK / 2) / size;
        const far = nearestOn(middleU, middleH)[0] > farFrom;
        const open = middleH < doorOpening(style, middleU);
        for (let row = blockRow; row < blockRow + FRAME_BLOCK; row++) {
          for (
            let column = blockColumn;
            column < blockColumn + FRAME_BLOCK;
            column++
          ) {
            if (far) {
              write(row, column, [open ? 0 : BYTE_MAX, 0, BYTE_MAX, BYTE_MAX]);
              continue;
            }
            const u = (column + 0.5) / size;
            const h = (row + 0.5) / size;
            const [distance, position] = nearestOn(u, h);
            const nearest = h < doorOpening(style, u) ? 0 : distance;
            let piece = 0;
            let toJoint = Infinity;
            for (const joint of joints) {
              if (position >= joint) {
                piece++;
              }
              toJoint = Math.min(toJoint, Math.abs(position - joint));
            }
            write(row, column, [
              Math.round(Math.min(1, nearest / DOOR_FRAME_WIDTH) * BYTE_MAX),
              Math.round(position * BYTE_MAX),
              Math.round(
                smoothstep(
                  JOINT_WIDTH * 0.3,
                  JOINT_WIDTH,
                  toJoint * outline.length,
                ) * BYTE_MAX,
              ),
              Math.round((0.8 + 0.2 * hash2(piece + 3, style * 11)) * BYTE_MAX),
            ]);
          }
        }
      }
    }
    frames[style] = frame;
  }
  return frames;
}
