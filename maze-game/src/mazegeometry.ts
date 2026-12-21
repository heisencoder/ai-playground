import { BufferAttribute, BufferGeometry } from 'three';
import {
  DECAL_FLIP,
  DECAL_KIND_MASK,
  decorIndex,
  DOOR_JAMB,
  DOOR_TIMBER,
  doorClearance,
  type Decor,
} from './decor';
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
import {
  wallTorchAnchor,
  wallTorchPosition,
  type WallTorch,
} from './walltorch';
import {
  CELL_SIZE,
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
/** How much of the brick pattern shows in stone and in timber frames. */
const STONE_GRAIN = 0.25;
const TIMBER_GRAIN = 0.22;
/** Straight pieces the curve of a door frame is cut into. */
const FRAME_SEGMENTS = 48;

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
   * Adds a quad whose corners are given in order around its edge. It faces
   * the way `normal` points.
   */
  quad(
    corners: Corners,
    normal: Vec3,
    attributes: Readonly<Record<string, CornerValues>> = {},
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
      this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      this.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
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

/**
 * The faces of every wall tile that border open floor. Attributes: `uv` for
 * the brick texture, `decalUv` across the face, and `decal`, the decal kind
 * on the face (0 for none).
 */
export function buildWallGeometry(
  maze: Maze,
  map: TileMap,
  decor: Decor,
): BufferGeometry {
  const builder = new MeshBuilder();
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

/** The face of the exit portal, with `uv` running from its top left. */
export function buildPortalGeometry(maze: Maze): BufferGeometry {
  const builder = new MeshBuilder();
  const x0 = tileStart(maze.exit.x * 2 + 1);
  const x1 = x0 + CELL_SIZE;
  const z = WALL_THICKNESS;
  builder.quad(
    [
      [x0, 0, z],
      [x1, 0, z],
      [x1, WALL_HEIGHT, z],
      [x0, WALL_HEIGHT, z],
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
    grain: same([0]),
    frameUv: same([0, 0]),
    frame: same([0]),
  };
}

function addDoorFrame(
  builder: MeshBuilder,
  style: number,
  point: DoorPoint,
  passage: Vec3,
  wall: Rgb,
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
  const grain = same([timber ? TIMBER_GRAIN : STONE_GRAIN]);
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
          grain,
          frameUv: [
            [u0, low0],
            [u1, low1],
            [u1, WALL_HEIGHT],
            [u0, WALL_HEIGHT],
          ],
          frame,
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
    builder.quad(corners, normal, plain(base, shade));
  };

  const gap = 1 - 2 * DOOR_JAMB;
  // The posts: solid from the floor to the ceiling.
  face(0, DOOR_JAMB, 0, 0);
  face(1 - DOOR_JAMB, 1, 0, 0);
  lining(DOOR_JAMB, 0, DOOR_JAMB, doorClearance(style, 0), FRAME_JAMB_SHADE);
  lining(
    1 - DOOR_JAMB,
    0,
    1 - DOOR_JAMB,
    doorClearance(style, 1),
    FRAME_JAMB_SHADE,
  );
  for (let i = 0; i < FRAME_SEGMENTS; i++) {
    const across0 = i / FRAME_SEGMENTS;
    const across1 = (i + 1) / FRAME_SEGMENTS;
    const u0 = DOOR_JAMB + across0 * gap;
    const u1 = DOOR_JAMB + across1 * gap;
    const clear0 = doorClearance(style, across0);
    const clear1 = doorClearance(style, across1);
    face(u0, u1, clear0, clear1);
    lining(u0, clear0, u1, clear1, FRAME_SOFFIT_SHADE);
  }
}

/**
 * The doorways: the wall around the open part of each one, as thick as the
 * wall, with a post down each side to the floor. Attributes: `uv` for the
 * brick texture; `frame`, the doorway style, and `frameUv`, the position on
 * the wall face, which together tell the shader where the frame is and
 * where plain wall shows; `color` and `grain` of the frame. Surfaces inside
 * the passage have `frame` 0 and are drawn in their `color` alone.
 */
export function buildDoorGeometry(
  maze: Maze,
  decor: Decor,
  wall: Rgb,
): BufferGeometry {
  const builder = new MeshBuilder();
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
