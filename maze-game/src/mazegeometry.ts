import { BufferAttribute, BufferGeometry } from 'three';
import { COBWEB_ANCHORS, COBWEB_HUB } from './decals';
import {
  cobwebsOf,
  DECAL_FLIP,
  DECAL_KIND_MASK,
  decorIndex,
  type Decor,
} from './decor';
import {
  DOOR_JAMB,
  DOOR_TIMBER,
  doorOutline,
  EXIT_DOOR_STYLE,
} from './doorframe';
import {
  DX,
  DY,
  East,
  hasWall,
  inBounds,
  North,
  South,
  West,
  type Direction,
  type Maze,
} from './maze';
import type { Rgb } from './palette';
import { cornerStones, type CornerStone } from './textures';
import {
  wallTorchAnchor,
  wallTorchPosition,
  type WallTorch,
} from './walltorch';
import {
  CELL_SIZE,
  cellCenter,
  tileEnd,
  tileStart,
  TILE_OPEN,
  TILE_WALL,
  WALL_THICKNESS,
  type TileMap,
} from './world';

/**
 * Meshes for the maze. Scene coordinates: x is the map's x, z is the map's
 * y (south is +z) and y is the height above the floor, with the ceiling at
 * `WALL_HEIGHT`.
 */
export const WALL_HEIGHT = 1;

export type Vec3 = readonly [number, number, number];

const CHANNEL_MAX = 255;

/** Wall torch shape: heights above the floor and sizes, in world units. */
const STEM_WALL_HEIGHT = 0.46;
const HANDLE_BOTTOM = 0.5;
export const HANDLE_TOP = 0.63;
const HANDLE_HALF_WIDTH = 0.016;
const STEM_HALF_WIDTH = 0.011;
const HANDLE_COLOR: Rgb = [104, 70, 44];
const STEM_COLOR: Rgb = [58, 54, 58];

/** Stone door frames are the wall color pulled this far toward gray. */
const FRAME_STONE: Rgb = [168, 164, 158];
const FRAME_STONE_MIX = 0.45;
const FRAME_TIMBER: Rgb = [124, 86, 52];
/** Brightness of the surfaces inside a doorway relative to its face. */
const FRAME_SOFFIT_SHADE = 0.6;
const FRAME_JAMB_SHADE = 0.75;

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize(a: Vec3): Vec3 {
  const length = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / length, a[1] / length, a[2] / length];
}

type Corners = readonly [Vec3, Vec3, Vec3, Vec3];
type CornerValues = readonly [
  readonly number[],
  readonly number[],
  readonly number[],
  readonly number[],
];

/** Collects quads, with any per-corner attributes, into one geometry. */
class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly indices: number[] = [];
  private readonly extras = new Map<string, number[]>();
  private readonly sizes = new Map<string, number>();

  /**
   * Adds a quad whose corners are given in order around its edge. It is
   * lit as a surface with this `normal`, and is seen from the side that
   * `toward` points to: the same way, unless given.
   */
  quad(
    corners: Corners,
    normal: Vec3,
    attributes: Readonly<Record<string, CornerValues>> = {},
    toward: Vec3 = normal,
  ): void {
    const base = this.positions.length / 3;
    for (const corner of corners) {
      this.positions.push(...corner);
      this.normals.push(...normal);
    }
    for (const [name, values] of Object.entries(attributes)) {
      let target = this.extras.get(name);
      if (target === undefined) {
        target = [];
        this.extras.set(name, target);
        this.sizes.set(name, values[0].length);
      }
      for (const value of values) {
        target.push(...value);
      }
    }
    const facing = cross(
      sub(corners[1], corners[0]),
      sub(corners[2], corners[0]),
    );
    if (dot(facing, toward) >= 0) {
      this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      this.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }

  /** Adds a triangle that faces the way `normal` points. */
  triangle(
    corners: readonly [Vec3, Vec3, Vec3],
    normal: Vec3,
    attributes: Readonly<Record<string, readonly (readonly number[])[]>> = {},
  ): void {
    const base = this.positions.length / 3;
    for (const corner of corners) {
      this.positions.push(...corner);
      this.normals.push(...normal);
    }
    for (const [name, values] of Object.entries(attributes)) {
      let target = this.extras.get(name);
      if (target === undefined) {
        target = [];
        this.extras.set(name, target);
        this.sizes.set(name, values[0].length);
      }
      for (const value of values) {
        target.push(...value);
      }
    }
    const facing = cross(
      sub(corners[1], corners[0]),
      sub(corners[2], corners[0]),
    );
    if (dot(facing, normal) >= 0) {
      this.indices.push(base, base + 1, base + 2);
    } else {
      this.indices.push(base, base + 2, base + 1);
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    const set = (name: string, values: number[], size: number): void => {
      geometry.setAttribute(
        name,
        new BufferAttribute(new Float32Array(values), size),
      );
    };
    set('position', this.positions, 3);
    set('normal', this.normals, 3);
    for (const [name, values] of this.extras) {
      set(name, values, this.sizes.get(name) ?? 1);
    }
    geometry.setIndex(this.indices);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function same(value: readonly number[]): CornerValues {
  return [value, value, value, value];
}

function unit(color: Rgb, shade = 1): number[] {
  return color.map((channel) => (channel / CHANNEL_MAX) * shade);
}

/** The decal value on a face of a wall tile, with the face's own cell. */
function faceDecal(
  maze: Maze,
  decor: Decor,
  tileX: number,
  tileY: number,
  facing: Direction,
): number {
  let cellX: number;
  let cellY: number;
  if ((tileX & 1) === 0 && (tileY & 1) === 1 && DX[facing] !== 0) {
    // A wall between east-west neighbors, seen from the cell it faces.
    cellX = facing === East ? tileX / 2 : tileX / 2 - 1;
    cellY = (tileY - 1) / 2;
  } else if ((tileX & 1) === 1 && (tileY & 1) === 0 && DY[facing] !== 0) {
    cellX = (tileX - 1) / 2;
    cellY = facing === South ? tileY / 2 : tileY / 2 - 1;
  } else {
    // Corner posts and the ends of walls carry no decals.
    return 0;
  }
  if (!inBounds(maze, cellX, cellY)) {
    return 0;
  }
  // The face looks toward `facing`, so it is the opposite side of its cell.
  const side = ((facing + 2) % 4) as Direction;
  return decor.walls[decorIndex(maze, cellX, cellY, side)];
}

/** Whether the open tile at (tileX, tileY) is an opening with a doorway. */
function doorwayAt(
  maze: Maze,
  decor: Decor,
  tileX: number,
  tileY: number,
): boolean {
  if ((tileX & 1) === 0 && (tileY & 1) === 1) {
    const x = tileX / 2 - 1;
    const y = (tileY - 1) / 2;
    return (
      inBounds(maze, x, y) && decor.doors[decorIndex(maze, x, y, East)] !== 0
    );
  }
  if ((tileX & 1) === 1 && (tileY & 1) === 0) {
    const x = (tileX - 1) / 2;
    const y = tileY / 2 - 1;
    return (
      inBounds(maze, x, y) && decor.doors[decorIndex(maze, x, y, South)] !== 0
    );
  }
  return false;
}

/**
 * The parts of a post's corner stones that stand out past an outside corner
 * at (x, z): on the flat faces of the wall the bricks are only drawn, but
 * here they show against what is behind, so each is a small block. The
 * corner points toward (signX, signZ).
 */
function addCornerStones(
  builder: MeshBuilder,
  stones: readonly CornerStone[],
  x: number,
  z: number,
  signX: number,
  signZ: number,
): void {
  const flat = { decalUv: same([0, 0]), decal: same([0]) };
  for (const { bottom, top, depth } of stones) {
    const farX = x + signX * depth;
    const farZ = z + signZ * depth;
    // Each face of the post carries on past the corner as far as the stone
    // around the corner stands out, and again that far in front, where the
    // face of the stone itself is. Both carry on the brick texture of the
    // face; it is the same stone there.
    for (const atZ of [z, farZ]) {
      builder.quad(
        [
          [x, bottom, atZ],
          [farX, bottom, atZ],
          [farX, top, atZ],
          [x, top, atZ],
        ],
        [0, 0, signZ],
        {
          uv: [
            [x, 1 - bottom],
            [farX, 1 - bottom],
            [farX, 1 - top],
            [x, 1 - top],
          ],
          ...flat,
        },
      );
    }
    for (const atX of [x, farX]) {
      builder.quad(
        [
          [atX, bottom, z],
          [atX, bottom, farZ],
          [atX, top, farZ],
          [atX, top, z],
        ],
        [signX, 0, 0],
        {
          uv: [
            [z, 1 - bottom],
            [farZ, 1 - bottom],
            [farZ, 1 - top],
            [z, 1 - top],
          ],
          ...flat,
        },
      );
    }
    // Seen from in front of one face of the post, the far side of the
    // block is the stone of that face standing out, seen from its end; so
    // it is lit as that face is.
    builder.quad(
      [
        [farX, bottom, z],
        [farX, bottom, farZ],
        [farX, top, farZ],
        [farX, top, z],
      ],
      [0, 0, signZ],
      {
        uv: [
          [farX, 1 - bottom],
          [farX, 1 - bottom],
          [farX, 1 - top],
          [farX, 1 - top],
        ],
        ...flat,
      },
      [-signX, 0, 0],
    );
    builder.quad(
      [
        [x, bottom, farZ],
        [farX, bottom, farZ],
        [farX, top, farZ],
        [x, top, farZ],
      ],
      [signX, 0, 0],
      {
        uv: [
          [farZ, 1 - bottom],
          [farZ, 1 - bottom],
          [farZ, 1 - top],
          [farZ, 1 - top],
        ],
        ...flat,
      },
      [0, 0, -signZ],
    );
    // The top and bottom have the color of the middle of the stone.
    const middle = same([x, 1 - (bottom + top) / 2]);
    for (const [height, up] of [
      [bottom, -1],
      [top, 1],
    ] as const) {
      builder.quad(
        [
          [x, height, z],
          [farX, height, z],
          [farX, height, farZ],
          [x, height, farZ],
        ],
        [0, up, 0],
        { uv: middle, ...flat },
      );
    }
  }
}

/**
 * The faces of every wall tile that border open floor. Attributes: `uv` for
 * the brick texture, `decalUv` across the face, and `decal`, the decal kind
 * on the face (0 for none). At every outside corner of a post that has no
 * doorway beside it, the corner stones stand out as small blocks.
 */
export function buildWallGeometry(
  maze: Maze,
  map: TileMap,
  decor: Decor,
): BufferGeometry {
  const builder = new MeshBuilder();
  const stones = cornerStones();
  const isOpen = (x: number, y: number): boolean =>
    x >= 0 &&
    y >= 0 &&
    x < map.width &&
    y < map.height &&
    map.tiles[y * map.width + x] === TILE_OPEN;
  for (let tileY = 0; tileY < map.height; tileY++) {
    for (let tileX = 0; tileX < map.width; tileX++) {
      if (map.tiles[tileY * map.width + tileX] !== TILE_WALL) {
        continue;
      }
      const x0 = tileStart(tileX);
      const x1 = tileEnd(tileX);
      const z0 = tileStart(tileY);
      const z1 = tileEnd(tileY);
      for (const facing of [North, East, South, West] as const) {
        if (!isOpen(tileX + DX[facing], tileY + DY[facing])) {
          continue;
        }
        // The two ends of the face along the wall, as (x, z).
        let from: readonly [number, number];
        let to: readonly [number, number];
        if (facing === North) {
          from = [x0, z0];
          to = [x1, z0];
        } else if (facing === South) {
          from = [x0, z1];
          to = [x1, z1];
        } else if (facing === East) {
          from = [x1, z0];
          to = [x1, z1];
        } else {
          from = [x0, z0];
          to = [x0, z1];
        }
        const alongX = DY[facing] !== 0;
        const start = alongX ? from[0] : from[1];
        const end = alongX ? to[0] : to[1];
        const value = faceDecal(maze, decor, tileX, tileY, facing);
        const flip = (value & DECAL_FLIP) !== 0;
        const u0 = flip ? 1 : 0;
        const u1 = (end - start) / CELL_SIZE;
        builder.quad(
          [
            [from[0], 0, from[1]],
            [to[0], 0, to[1]],
            [to[0], WALL_HEIGHT, to[1]],
            [from[0], WALL_HEIGHT, from[1]],
          ],
          [DX[facing], 0, DY[facing]],
          {
            // Texture rows run down from the top of the wall.
            uv: [
              [start, 1],
              [end, 1],
              [end, 0],
              [start, 0],
            ],
            decalUv: [
              [u0, 1],
              [flip ? 1 - u1 : u1, 1],
              [flip ? 1 - u1 : u1, 0],
              [u0, 0],
            ],
            decal: same([value & DECAL_KIND_MASK]),
          },
        );
      }
      if ((tileX & 1) === 0 && (tileY & 1) === 0) {
        for (const signX of [-1, 1]) {
          for (const signZ of [-1, 1]) {
            const besideX = tileX + signX;
            const besideY = tileY + signZ;
            if (
              isOpen(besideX, tileY) &&
              isOpen(tileX, besideY) &&
              !doorwayAt(maze, decor, besideX, tileY) &&
              !doorwayAt(maze, decor, tileX, besideY)
            ) {
              addCornerStones(
                builder,
                stones,
                signX > 0 ? x1 : x0,
                signZ > 0 ? z1 : z0,
                signX,
                signZ,
              );
            }
          }
        }
      }
    }
  }
  return builder.build();
}

/** A horizontal sheet over the whole maze: the floor or the ceiling. */
export function buildSlabGeometry(
  map: TileMap,
  height: number,
  facingUp: boolean,
): BufferGeometry {
  const builder = new MeshBuilder();
  const width = tileStart(map.width);
  const depth = tileStart(map.height);
  builder.quad(
    [
      [0, height, 0],
      [width, height, 0],
      [width, height, depth],
      [0, height, depth],
    ],
    [0, facingUp ? 1 : -1, 0],
  );
  return builder.build();
}

/** How far the exit portal is set back into its door frame. */
export const PORTAL_RECESS = 0.14;
/**
 * Share of the portal's light that reaches the outer edge of the inside of
 * its door frame; at the portal itself it is 1.
 */
export const PORTAL_GLOW_NEAR = 0.45;
/** Height of the portal: just above the top of the opening of its frame. */
const PORTAL_HEIGHT = 0.9;

/**
 * The face of the exit portal, set back inside its door frame, with `uv`
 * running from its top left.
 */
export function buildPortalGeometry(maze: Maze): BufferGeometry {
  const builder = new MeshBuilder();
  const left = tileStart(maze.exit.x * 2 + 1);
  const x0 = left + DOOR_JAMB * CELL_SIZE;
  const x1 = left + (1 - DOOR_JAMB) * CELL_SIZE;
  const z = WALL_THICKNESS - PORTAL_RECESS;
  builder.quad(
    [
      [x0, 0, z],
      [x1, 0, z],
      [x1, PORTAL_HEIGHT, z],
      [x0, PORTAL_HEIGHT, z],
    ],
    [0, 0, 1],
    {
      uv: [
        [0, 1],
        [1, 1],
        [1, 0],
        [0, 0],
      ],
    },
  );
  return builder.build();
}

/** A point of a doorway: `across` the opening, `along` the passage. */
type DoorPoint = (across: number, height: number, along: number) => Vec3;

/** Attributes of a surface that is one flat color. */
function plain(color: Rgb, shade: number): Record<string, CornerValues> {
  return {
    color: same(unit(color, shade)),
    uv: same([0, 0]),
    frameUv: same([0, 0]),
    frame: same([0]),
    frameDepth: same([-1]),
    glow: same([0]),
  };
}

function addDoorFrame(
  builder: MeshBuilder,
  style: number,
  point: DoorPoint,
  passage: Vec3,
  wall: Rgb,
  glowing = false,
): void {
  const timber = style === DOOR_TIMBER;
  const base: Rgb = timber
    ? FRAME_TIMBER
    : [
        wall[0] + (FRAME_STONE[0] - wall[0]) * FRAME_STONE_MIX,
        wall[1] + (FRAME_STONE[1] - wall[1]) * FRAME_STONE_MIX,
        wall[2] + (FRAME_STONE[2] - wall[2]) * FRAME_STONE_MIX,
      ];
  const color = same(unit(base));
  const frame = same([style]);
  // The brick texture carries on from the walls on either side: it is
  // placed by world position, as it is on them.
  const start = point(0, 0, 0);
  const alongX = Math.abs(passage[0]) < 0.5;
  const origin = alongX ? start[0] : start[2];
  const brick = (u: number, height: number): number[] => [
    origin + u * CELL_SIZE,
    WALL_HEIGHT - height,
  ];
  // The wall above and beside the opening, on both ends of the passage.
  const face = (u0: number, u1: number, low0: number, low1: number): void => {
    for (const along of [0, 1]) {
      builder.quad(
        [
          point(u0, low0, along),
          point(u1, low1, along),
          point(u1, WALL_HEIGHT, along),
          point(u0, WALL_HEIGHT, along),
        ],
        along === 0 ? [-passage[0], 0, -passage[2]] : passage,
        {
          color,
          uv: [
            brick(u0, low0),
            brick(u1, low1),
            brick(u1, WALL_HEIGHT),
            brick(u0, WALL_HEIGHT),
          ],
          frameUv: [
            [u0, low0],
            [u1, low1],
            [u1, WALL_HEIGHT],
            [u0, WALL_HEIGHT],
          ],
          frame,
          frameDepth: same([-1]),
          glow: same([0]),
        },
      );
    }
  };
  // A surface inside the passage, running from one end of it to the other.
  const lining = (
    u0: number,
    low0: number,
    u1: number,
    low1: number,
    shade: number,
  ): void => {
    const corners: Corners = [
      point(u0, low0, 0),
      point(u1, low1, 0),
      point(u1, low1, 1),
      point(u0, low0, 1),
    ];
    // It faces into the opening: away from the middle of the wall above.
    const across = sub(point(1, 0, 0), start);
    const tilt = normalize(
      cross(sub(corners[1], corners[0]), sub(corners[3], corners[0])),
    );
    const outward: Vec3 = [
      across[0] * (0.5 - (u0 + u1) / 2),
      -1,
      across[2] * (0.5 - (u0 + u1) / 2),
    ];
    const normal: Vec3 =
      dot(tilt, outward) < 0 ? [-tilt[0], -tilt[1], -tilt[2]] : tilt;
    // The frame's material carries on around the edge of the opening:
    // each end of the surface is a point on the outline of the opening,
    // and `frameDepth` runs through the wall.
    builder.quad(corners, normal, {
      color: same(unit(base, shade)),
      uv: same([0, 0]),
      frameUv: [
        [u0, low0],
        [u1, low1],
        [u1, low1],
        [u0, low0],
      ],
      frame,
      frameDepth: [[0], [0], [1], [1]],
      // The portal stands at the far end and lights the surface from there.
      glow: glowing
        ? [[PORTAL_GLOW_NEAR], [PORTAL_GLOW_NEAR], [1], [1]]
        : same([0]),
    });
  };

  // The posts: solid from the floor to the ceiling.
  face(0, DOOR_JAMB, 0, 0);
  face(1 - DOOR_JAMB, 1, 0, 0);
  const { points } = doorOutline(style);
  const last = points.length - 1;
  lining(...points[0], ...points[1], FRAME_JAMB_SHADE);
  lining(...points[last - 1], ...points[last], FRAME_JAMB_SHADE);
  for (let i = 1; i + 2 <= last; i++) {
    const [u0, clear0] = points[i];
    const [u1, clear1] = points[i + 1];
    face(u0, u1, clear0, clear1);
    lining(u0, clear0, u1, clear1, FRAME_SOFFIT_SHADE);
  }
}

/**
 * The doorways, and the frame around the exit portal: the wall around the
 * open part of each one, as thick as the wall, with a post down each side
 * to the floor. Attributes: `uv` for the brick texture; `frame`, the
 * doorway style, and `frameUv`, the position on the wall face, which
 * together tell the shader where the frame is and where plain wall shows;
 * `color` of the frame; and `frameDepth`, which is -1 on the faces of the
 * wall and runs from 0 to 1 through the wall on the surfaces inside the
 * opening; and `glow`, how much of the exit portal's light falls on the
 * inside of its own frame (0 everywhere else).
 */
export function buildDoorGeometry(
  maze: Maze,
  decor: Decor,
  wall: Rgb,
): BufferGeometry {
  const builder = new MeshBuilder();
  // The exit: only the side facing the maze is ever seen, and the portal
  // stands a little way inside it.
  const exitX = tileStart(maze.exit.x * 2 + 1);
  addDoorFrame(
    builder,
    EXIT_DOOR_STYLE,
    (across, height, along) => [
      exitX + across * CELL_SIZE,
      height,
      WALL_THICKNESS - along * PORTAL_RECESS,
    ],
    [0, 0, -1],
    wall,
    true,
  );
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      for (const dir of [East, South] as const) {
        const style = decor.doors[decorIndex(maze, x, y, dir)];
        if (style === 0 || hasWall(maze, x, y, dir)) {
          continue;
        }
        if (dir === East) {
          const x0 = tileStart(x * 2 + 2);
          const z0 = tileStart(y * 2 + 1);
          addDoorFrame(
            builder,
            style,
            (across, height, along) => [
              x0 + along * WALL_THICKNESS,
              height,
              z0 + across * CELL_SIZE,
            ],
            [1, 0, 0],
            wall,
          );
        } else {
          const x0 = tileStart(x * 2 + 1);
          const z0 = tileStart(y * 2 + 2);
          addDoorFrame(
            builder,
            style,
            (across, height, along) => [
              x0 + across * CELL_SIZE,
              height,
              z0 + along * WALL_THICKNESS,
            ],
            [0, 0, 1],
            wall,
          );
        }
      }
    }
  }
  return builder.build();
}

/** Adds a bar of square section between two points. */
function addBar(
  builder: MeshBuilder,
  from: Vec3,
  to: Vec3,
  halfWidth: number,
  color: Rgb,
  pivot: Vec3,
): void {
  const axis = normalize(sub(to, from));
  const helper: Vec3 = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const side = normalize(cross(axis, helper));
  const other = cross(axis, side);
  const corner = (end: Vec3, a: number, b: number): Vec3 => [
    end[0] + (side[0] * a + other[0] * b) * halfWidth,
    end[1] + (side[1] * a + other[1] * b) * halfWidth,
    end[2] + (side[2] * a + other[2] * b) * halfWidth,
  ];
  const attributes = { ...plain(color, 1), pivot: same([...pivot]) };
  const ring: readonly (readonly [number, number])[] = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ];
  for (let i = 0; i < ring.length; i++) {
    const [a0, b0] = ring[i];
    const [a1, b1] = ring[(i + 1) % ring.length];
    const outward: Vec3 = [
      (side[0] * (a0 + a1) + other[0] * (b0 + b1)) / 2,
      (side[1] * (a0 + a1) + other[1] * (b0 + b1)) / 2,
      (side[2] * (a0 + a1) + other[2] * (b0 + b1)) / 2,
    ];
    builder.quad(
      [
        corner(from, a0, b0),
        corner(from, a1, b1),
        corner(to, a1, b1),
        corner(to, a0, b0),
      ],
      outward,
      attributes,
    );
  }
  for (const [end, normal] of [
    [from, [-axis[0], -axis[1], -axis[2]]],
    [to, axis],
  ] as const) {
    builder.quad(
      [
        corner(end, 1, 1),
        corner(end, -1, 1),
        corner(end, -1, -1),
        corner(end, 1, -1),
      ],
      normal,
      attributes,
    );
  }
}

/**
 * The fixed part of every wall torch: a stem out of the wall holding an
 * upright handle. Same attributes as the doorways, plus `pivot`, the top of
 * the handle, by which a whole torch is hidden when it is too close to the
 * camera.
 */
export function buildTorchBodyGeometry(
  torches: readonly WallTorch[],
): BufferGeometry {
  const builder = new MeshBuilder();
  for (const torch of torches) {
    const anchor = wallTorchAnchor(torch);
    const body = wallTorchPosition(torch);
    const pivot: Vec3 = [body.x, HANDLE_TOP, body.y];
    addBar(
      builder,
      [anchor.x, STEM_WALL_HEIGHT, anchor.y],
      [body.x, HANDLE_BOTTOM, body.y],
      STEM_HALF_WIDTH,
      STEM_COLOR,
      pivot,
    );
    addBar(
      builder,
      [body.x, HANDLE_BOTTOM, body.y],
      [body.x, HANDLE_TOP, body.y],
      HANDLE_HALF_WIDTH,
      HANDLE_COLOR,
      pivot,
    );
  }
  return builder.build();
}

/**
 * One camera-facing quad per wall torch for its flame. Every corner sits at
 * the top of the handle; `corner` says which corner of the quad it is
 * (x -1..1, y 0..1) and `phase` gives each flame its own rhythm.
 */
export function buildFlameGeometry(
  torches: readonly WallTorch[],
): BufferGeometry {
  const builder = new MeshBuilder();
  torches.forEach((torch, index) => {
    const body = wallTorchPosition(torch);
    const base: Vec3 = [body.x, HANDLE_TOP, body.y];
    builder.quad([base, base, base, base], [0, 1, 0], {
      corner: [
        [-1, 0],
        [1, 0],
        [1, 1],
        [-1, 1],
      ],
      phase: same([index * 1.7]),
    });
  });
  return builder.build();
}

/** How far along each wall, and down the corner, a cobweb reaches. */
const COBWEB_REACH = 0.34;
const COBWEB_DROP = 0.4;
/** How far the middle of a web hangs in toward its corner. */
const COBWEB_SAG = 0.3;
/** Gap between a web or its shadow and the walls, to keep them apart. */
const COBWEB_GAP = 0.004;
/** Values of `shadow` for a web's shadow in each kind of light. */
export const COBWEB_SHADOW_PLAYER = 1;
export const COBWEB_SHADOW_TORCH = 2;

/**
 * The cobwebs: each is strung across a top corner of its cell, from one
 * wall to the other and down the corner, with its middle hanging in toward
 * the corner. Attributes: `uv` into the web's image; `layer`, which image;
 * `shadow`, 0 for the web itself; `anchor`, the middle of the web; and
 * `plane`. Each web is followed by copies of itself that the shader
 * flattens into its shadows: one for each of the two walls behind it and
 * for each kind of light, the player's torch and the wall torches. On
 * those `shadow` names the light, `normal` is the wall's, pointing into
 * the cell, and `plane` is where the wall is along that normal.
 */
export function buildCobwebGeometry(maze: Maze, decor: Decor): BufferGeometry {
  const builder = new MeshBuilder();
  const [uvA, uvB, uvC] = COBWEB_ANCHORS.map((uv) => [...uv]);
  const hubUv = [...COBWEB_HUB];
  // Where the hub is between the anchors, to place it on the mesh.
  const weightC = (hubUv[1] - uvA[1]) / (uvC[1] - uvA[1]);
  const weightB =
    (hubUv[0] - uvA[0] - weightC * (uvC[0] - uvA[0])) / (uvB[0] - uvA[0]);
  const weightA = 1 - weightB - weightC;
  for (const { spot, corner, variant } of cobwebsOf(maze, decor)) {
    const { x, y, dir } = spot;
    const half = CELL_SIZE / 2 - COBWEB_GAP;
    const px = cellCenter(x) + (DX[dir] + DX[corner]) * half;
    const pz = cellCenter(y) + (DY[dir] + DY[corner]) * half;
    const top = WALL_HEIGHT - COBWEB_GAP;
    // Along the wall the web is recorded on, and along the other wall.
    const a: Vec3 = [-DX[corner], 0, -DY[corner]];
    const b: Vec3 = [-DX[dir], 0, -DY[dir]];
    const peak: Vec3 = [px, top, pz];
    const onA: Vec3 = [px + a[0] * COBWEB_REACH, top, pz + a[2] * COBWEB_REACH];
    const onB: Vec3 = [px + b[0] * COBWEB_REACH, top, pz + b[2] * COBWEB_REACH];
    const down: Vec3 = [px, top - COBWEB_DROP, pz];
    const flat: Vec3 = [
      weightA * onA[0] + weightB * onB[0] + weightC * down[0],
      weightA * onA[1] + weightB * onB[1] + weightC * down[1],
      weightA * onA[2] + weightB * onB[2] + weightC * down[2],
    ];
    const hub: Vec3 = [
      flat[0] + (peak[0] - flat[0]) * COBWEB_SAG,
      flat[1] + (peak[1] - flat[1]) * COBWEB_SAG,
      flat[2] + (peak[2] - flat[2]) * COBWEB_SAG,
    ];
    // Out of the corner, toward the middle of the cell.
    const outward = normalize([a[0] + b[0], -1, a[2] + b[2]]);
    const web = {
      layer: [[variant], [variant], [variant]],
      shadow: [[0], [0], [0]],
      anchor: [hub, hub, hub],
      plane: [[0], [0], [0]],
    };
    builder.triangle([onA, onB, hub], outward, {
      uv: [uvA, uvB, hubUv],
      ...web,
    });
    builder.triangle([onB, down, hub], outward, {
      uv: [uvB, uvC, hubUv],
      ...web,
    });
    builder.triangle([down, onA, hub], outward, {
      uv: [uvC, uvA, hubUv],
      ...web,
    });
    // The shadows: the web again, for each wall behind it and each kind
    // of light. The shader moves every point to where the light throws
    // its shadow on that wall.
    const triangles: [[Vec3, Vec3, Vec3], number[][]][] = [
      [
        [onA, onB, hub],
        [uvA, uvB, hubUv],
      ],
      [
        [onB, down, hub],
        [uvB, uvC, hubUv],
      ],
      [
        [down, onA, hub],
        [uvC, uvA, hubUv],
      ],
    ];
    for (const wall of [a, b]) {
      // The wall is the plane through the corner that `wall` points out of.
      const plane = wall[0] * px + wall[2] * pz;
      for (const source of [COBWEB_SHADOW_PLAYER, COBWEB_SHADOW_TORCH]) {
        for (const [corners, uv] of triangles) {
          builder.triangle(corners, wall, {
            uv,
            layer: web.layer,
            shadow: [[source], [source], [source]],
            anchor: [hub, hub, hub],
            plane: [[plane], [plane], [plane]],
          });
        }
      }
    }
  }
  return builder.build();
}
