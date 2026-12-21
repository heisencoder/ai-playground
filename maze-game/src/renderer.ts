import { CAMERA_SETBACK, type CameraPose } from './camera';
import { createDecals } from './decals';
import {
  DECAL_FLIP,
  DECAL_KIND_MASK,
  decorIndex,
  DOOR_TIMBER,
  doorClearance,
  type Decor,
} from './decor';
import { sampleExitLight, type ExitLight } from './exitlight';
import { sampleLight, type LightMap } from './lightmap';
import { East, inBounds, North, South, West, type Maze } from './maze';
import type { Palette, Rgb } from './palette';
import { castRay, createRayHit, MAX_DOORS_PER_RAY } from './raycaster';
import { createBrickTexture, TEXTURE_SIZE } from './textures';
import {
  wallTorchAnchor,
  wallTorchPosition,
  type WallTorch,
} from './walltorch';
import {
  CELL_SIZE,
  cellAtWorld,
  cellCenter,
  PERIOD,
  tileStart,
  TILE_EXIT,
  TILE_OPEN,
  WALL_THICKNESS,
  type TileMap,
} from './world';

export interface FrameBuffer {
  readonly width: number;
  readonly height: number;
  /** Little-endian RGBA pixels (0xAABBGGRR), row-major. */
  readonly pixels: Uint32Array;
  /** Wall distance per screen column, used to clip sprites. */
  readonly depth: Float32Array;
}

export interface Scene {
  readonly maze: Maze;
  readonly map: TileMap;
  readonly camera: CameraPose;
  /** Cell indices of gems still in the maze. */
  readonly gems: Iterable<number>;
  readonly visited: Uint8Array;
  /** Occlusion-aware glow from the exit portal. */
  readonly exitLight: ExitLight;
  /** How far the player's torch reaches, in cells (may be fractional). */
  readonly torchRange: number;
  readonly wallTorches: readonly WallTorch[];
  /** Occlusion-aware light from the wall torches. */
  readonly torchLight: LightMap;
  /** Occlusion-aware light from the gems still in the maze. */
  readonly gemLight: LightMap;
  /** Occlusion-aware light from glowing moss. */
  readonly mossLight: LightMap;
  /** Decals on the walls; doorway styles are in the tile map. */
  readonly decor: Decor;
  readonly palette: Palette;
  /** Seconds since the scene started; drives flicker and animation. */
  readonly time: number;
}

/** Half-width of the view plane; ~80 degrees of horizontal view. */
const FOV = 0.85;
const EYE_HEIGHT = 0.5;
const MIN_DISTANCE = 0.02;
const OPAQUE = 0xff000000;
const CHANNEL_MAX = 255;
const AMBIENT = 0.05;
const LIGHT_POWER = 1.5;
const LIGHT_FALLOFF = 0.4;
const SIDE_SHADE = 0.72;
const CHECKER_SHADE = 0.78;
/** Floor tiles per maze cell along each axis. */
const FLOOR_TILES = 2;
const TRAIL_MIX = 0.3;
const EXIT_GLOW: Rgb = [70, 255, 170];
/**
 * Cells added to the torch range to get the distance from the player at
 * which its light has faded to nothing.
 */
const TORCH_REACH_MARGIN = 1;
/** Longest distance over which the torch light fades out before its reach. */
const TORCH_FADE = 2 * PERIOD;
/**
 * Cells added to the torch range to get the fade distance of a dim torch.
 * With a range of 0 the fade starts inside the player's own cell and ends
 * part-way into the next, so a wall ahead brightens gradually over most of
 * the step toward it instead of appearing all at once.
 */
const TORCH_FADE_MARGIN = 0.75;
/** Brightness of the torch at a range of 0, as a share of its full power. */
const TORCH_MIN_POWER = 0.55;
/** Range, in cells, at and above which the torch burns at full power. */
const TORCH_FULL_POWER_RANGE = 2;
/** Color of wall-torch light, as a multiplier on the surface color. */
const WALL_TORCH_TINT: Rgb = [1.15, 0.8, 0.45];
/** How much of the wall-torch light is lost where the player's is at full. */
const WALL_TORCH_OVERLAP = 0.6;
/** Color of gem light at the gem, as a multiplier on the surface color. */
const GEM_LIGHT_TINT: Rgb = [0.14, 0.3, 0.55];
const FLAME_COLOR: Rgb = [255, 160, 50];
const FLAME_CORE: Rgb = [255, 244, 180];
const FLAME_TIP: Rgb = [226, 78, 28];
const HANDLE_COLOR: Rgb = [104, 70, 44];
const STEM_COLOR: Rgb = [58, 54, 58];
/** Wall torch geometry: heights above the floor and sizes, in world units. */
const STEM_WALL_HEIGHT = 0.46;
const HANDLE_BOTTOM = 0.5;
const HANDLE_TOP = 0.63;
const HANDLE_HALF_WIDTH = 0.016;
const STEM_HALF_WIDTH = 0.011;
const FLAME_HEIGHT = 0.15;
const FLAME_HALF_WIDTH = 0.042;
/** How far the wall is pushed back when clipping a torch against it. */
const TORCH_DEPTH_SLACK = 0.03;
/** How far wall hit points are pulled off the wall to sample the glow. */
const SURFACE_NUDGE = 0.06;
const GEM_COLOR: Rgb = [90, 220, 255];
const GEM_RADIUS = 0.13;
const GEM_DROP = 0.1;
const GEM_NEAR = 0.15;

/** Color of glowing-moss light, as a multiplier on the surface color. */
const MOSS_LIGHT_TINT: Rgb = [0.42, 0.4, 0.14];
/** Stone door frames are the wall color pulled this far toward gray. */
const FRAME_STONE: Rgb = [168, 164, 158];
const FRAME_STONE_MIX = 0.45;
const FRAME_TIMBER: Rgb = [124, 86, 52];
/** Height of the darker trim along the lower edge of a door frame. */
const FRAME_TRIM = 0.035;
const FRAME_TRIM_SHADE = 0.6;
/** Brightness of the underside of a door frame relative to its face. */
const FRAME_SOFFIT_SHADE = 0.5;

const brickTexture = createBrickTexture();
const decals = createDecals();

/** Light on the surface most recently passed to `shadeSurface`. */
let litR = 0;
let litG = 0;
let litB = 0;

/**
 * Doorway crossings found while casting the wall rays of one frame, drawn
 * afterward in depth order with the sprites.
 */
interface DoorColumns {
  count: number;
  column: Int16Array;
  tile: Int32Array;
  entry: Float32Array;
  exit: Float32Array;
  /** Position across the opening (0..1) where the ray enters and leaves. */
  entryU: Float32Array;
  exitU: Float32Array;
}

function createDoorColumns(capacity: number): DoorColumns {
  return {
    count: 0,
    column: new Int16Array(capacity),
    tile: new Int32Array(capacity),
    entry: new Float32Array(capacity),
    exit: new Float32Array(capacity),
    entryU: new Float32Array(capacity),
    exitU: new Float32Array(capacity),
  };
}

let doorColumns = createDoorColumns(0);
const rayHit = createRayHit();

export function createFrameBuffer(width: number, height: number): FrameBuffer {
  return {
    width,
    height,
    pixels: new Uint32Array(width * height),
    depth: new Float32Array(width),
  };
}

function pack(r: number, g: number, b: number): number {
  const rr = r > CHANNEL_MAX ? CHANNEL_MAX : r | 0;
  const gg = g > CHANNEL_MAX ? CHANNEL_MAX : g | 0;
  const bb = b > CHANNEL_MAX ? CHANNEL_MAX : b | 0;
  return OPAQUE | (bb << 16) | (gg << 8) | rr;
}

function torchFlicker(time: number): number {
  return 0.94 + 0.06 * Math.sin(time * 13) * Math.sin(time * 7.3);
}

/** Irregular flicker in -1..1; `phase` gives each flame its own rhythm. */
function fireNoise(time: number, phase: number): number {
  return (
    0.5 * Math.sin(time * 17 + phase) +
    0.3 * Math.sin(time * 29.3 + phase * 2.1) +
    0.2 * Math.sin(time * 43.7 + phase * 0.7)
  );
}

function wallTorchFlicker(time: number): number {
  return 0.93 + 0.07 * fireNoise(time, 0);
}

function mossPulse(time: number): number {
  return 0.88 + 0.12 * Math.sin(time * 1.3);
}

/**
 * Works out the light on a surface at a world position, given the player's
 * torch light there, and leaves it in litR, litG and litB as multipliers on
 * the surface color.
 */
function shadeSurface(
  scene: Scene,
  view: View,
  wx: number,
  wy: number,
  torch: number,
): void {
  const warm =
    sampleLight(scene.torchLight, wx, wy) *
    view.wallFlicker *
    (1 - WALL_TORCH_OVERLAP * torch);
  const cool = sampleLight(scene.gemLight, wx, wy);
  const moss = sampleLight(scene.mossLight, wx, wy) * view.mossPulse;
  litR =
    torch +
    WALL_TORCH_TINT[0] * warm +
    GEM_LIGHT_TINT[0] * cool +
    MOSS_LIGHT_TINT[0] * moss;
  litG =
    torch +
    WALL_TORCH_TINT[1] * warm +
    GEM_LIGHT_TINT[1] * cool +
    MOSS_LIGHT_TINT[1] * moss;
  litB =
    torch +
    WALL_TORCH_TINT[2] * warm +
    GEM_LIGHT_TINT[2] * cool +
    MOSS_LIGHT_TINT[2] * moss;
}

function lightAt(distance: number, view: View): number {
  const fade = (view.torchReach - distance) / view.torchFade;
  if (fade <= 0) {
    return 0;
  }
  const light =
    (LIGHT_POWER * view.flicker) / (1 + distance * distance * LIGHT_FALLOFF);
  return (
    Math.min(1, Math.max(AMBIENT, light)) * Math.min(1, fade) * view.torchPower
  );
}

/** Derived per-frame values shared by the drawing passes. */
interface View {
  readonly dirX: number;
  readonly dirY: number;
  readonly planeX: number;
  readonly planeY: number;
  readonly focal: number;
  readonly horizon: number;
  readonly flicker: number;
  /** Distance at which the player's torch light has faded to nothing. */
  readonly torchReach: number;
  /** Distance over which it fades out before that. */
  readonly torchFade: number;
  /** Overall brightness of the player's torch, lower when it is nearly out. */
  readonly torchPower: number;
  readonly wallFlicker: number;
  readonly mossPulse: number;
}

function createView(fb: FrameBuffer, scene: Scene): View {
  const { camera } = scene;
  const dirX = Math.cos(camera.angle);
  const dirY = Math.sin(camera.angle);
  // The camera sits behind the player; the torch range is measured from the
  // player, so the reach from the camera is that much longer.
  const torchReach =
    (scene.torchRange + TORCH_REACH_MARGIN) * PERIOD + CAMERA_SETBACK;
  return {
    dirX,
    dirY,
    planeX: -dirY * FOV,
    planeY: dirX * FOV,
    focal: fb.width / (2 * FOV),
    horizon: Math.round(fb.height / 2 + camera.bob * fb.height),
    flicker: torchFlicker(scene.time),
    torchReach,
    torchFade: Math.min(
      TORCH_FADE,
      (scene.torchRange + TORCH_FADE_MARGIN) * PERIOD,
    ),
    torchPower:
      TORCH_MIN_POWER +
      (1 - TORCH_MIN_POWER) *
        Math.min(1, Math.max(0, scene.torchRange) / TORCH_FULL_POWER_RANGE),
    wallFlicker: wallTorchFlicker(scene.time),
    mossPulse: mossPulse(scene.time),
  };
}

function drawFloorAndCeiling(fb: FrameBuffer, scene: Scene, view: View): void {
  const { width, height, pixels } = fb;
  const { camera, exitLight, maze, palette, visited } = scene;
  for (let y = 0; y < height; y++) {
    const offset = y + 0.5 - view.horizon;
    const isFloor = offset > 0;
    const rowDistance = (EYE_HEIGHT * view.focal) / Math.abs(offset);
    const light = lightAt(rowDistance, view);
    const stepX = (rowDistance * 2 * view.planeX) / width;
    const stepY = (rowDistance * 2 * view.planeY) / width;
    let wx = camera.x + rowDistance * (view.dirX - view.planeX) + stepX / 2;
    let wy = camera.y + rowDistance * (view.dirY - view.planeY) + stepY / 2;
    const base = isFloor ? palette.floor : palette.ceiling;
    let index = y * width;
    for (let x = 0; x < width; x++, index++, wx += stepX, wy += stepY) {
      let r = base[0];
      let g = base[1];
      let b = base[2];
      if (isFloor) {
        const checker =
          ((Math.floor((wx / PERIOD) * FLOOR_TILES) +
            Math.floor((wy / PERIOD) * FLOOR_TILES)) &
            1) ===
          0
            ? 1
            : CHECKER_SHADE;
        const cell = cellAtWorld(maze, wx, wy);
        if (cell >= 0 && visited[cell] !== 0) {
          r += (palette.trail[0] - r) * TRAIL_MIX;
          g += (palette.trail[1] - g) * TRAIL_MIX;
          b += (palette.trail[2] - b) * TRAIL_MIX;
        }
        r *= checker;
        g *= checker;
        b *= checker;
      }
      const glow = sampleExitLight(exitLight, wx, wy);
      shadeSurface(scene, view, wx, wy, light);
      pixels[index] = pack(
        r * litR + EXIT_GLOW[0] * glow,
        g * litG + EXIT_GLOW[1] * glow,
        b * litB + EXIT_GLOW[2] * glow,
      );
    }
  }
}

/** Animated color of the exit portal at a point on its face (u, v in 0..1). */
function portalColor(u: number, v: number, time: number): number {
  const du = u - 0.5;
  const dv = v - 0.5;
  const radius = Math.sqrt(du * du + dv * dv);
  const swirl = Math.sin(radius * 26 - time * 5 + Math.atan2(dv, du) * 3);
  const core = Math.max(0, 1 - radius * 1.6);
  const level = 0.55 + 0.25 * swirl + 0.5 * core;
  return pack(
    EXIT_GLOW[0] * level + CHANNEL_MAX * core,
    EXIT_GLOW[1] * level,
    EXIT_GLOW[2] * level + 60 * core,
  );
}

function drawWallColumn(
  fb: FrameBuffer,
  scene: Scene,
  view: View,
  x: number,
  rayX: number,
  rayY: number,
): void {
  const { height, pixels, width } = fb;
  const distance = Math.max(rayHit.distance, MIN_DISTANCE);
  const lineHeight = view.focal / distance;
  const top = view.horizon - lineHeight / 2;
  const yStart = Math.max(0, Math.ceil(top - 0.5));
  const yEnd = Math.min(height, Math.ceil(top + lineHeight - 0.5));

  if (rayHit.kind === TILE_EXIT) {
    const u =
      (rayHit.wallPos - tileStart(rayHit.tileX)) / (PERIOD - WALL_THICKNESS);
    for (let y = yStart; y < yEnd; y++) {
      const v = (y + 0.5 - top) / lineHeight;
      pixels[y * width + x] = portalColor(u, v, scene.time);
    }
    return;
  }

  // Sample the glow just in front of the wall, on the side the camera is on.
  const reach = distance - SURFACE_NUDGE / Math.hypot(rayX, rayY);
  const nearX = scene.camera.x + rayX * reach;
  const nearY = scene.camera.y + rayY * reach;
  const glow = sampleExitLight(scene.exitLight, nearX, nearY);
  const side = rayHit.side === 1 ? SIDE_SHADE : 1;
  shadeSurface(scene, view, nearX, nearY, lightAt(distance, view));
  const lightR = litR * side;
  const lightG = litG * side;
  const lightB = litB * side;
  const [wallR, wallG, wallB] = scene.palette.wall;
  const fraction = rayHit.wallPos - Math.floor(rayHit.wallPos);
  const texX = Math.min(TEXTURE_SIZE - 1, Math.floor(fraction * TEXTURE_SIZE));
  const decalValue = wallDecal(scene, rayX, rayY);
  const decal = decals[decalValue & DECAL_KIND_MASK];
  const decalX = decalValue === 0 ? 0 : decalColumn(decalValue);
  for (let y = yStart; y < yEnd; y++) {
    const v = (y + 0.5 - top) / lineHeight;
    const texY = Math.min(TEXTURE_SIZE - 1, Math.floor(v * TEXTURE_SIZE));
    const level = brickTexture[texY * TEXTURE_SIZE + texX];
    const lit = level * glow;
    let r = wallR * level;
    let g = wallG * level;
    let b = wallB * level;
    let emitted = 0;
    if (decalValue !== 0) {
      const cover = decal.alpha[texY * TEXTURE_SIZE + decalX];
      if (cover > 0) {
        // Keep a little of the brick pattern showing through the decal.
        const grain = 0.6 + 0.4 * level;
        r += (decal.color[0] * grain - r) * cover;
        g += (decal.color[1] * grain - g) * cover;
        b += (decal.color[2] * grain - b) * cover;
        emitted = cover * decal.emissive * view.mossPulse;
      }
    }
    pixels[y * width + x] = pack(
      r * (lightR + emitted) + EXIT_GLOW[0] * lit,
      g * (lightG + emitted) + EXIT_GLOW[1] * lit,
      b * (lightB + emitted) + EXIT_GLOW[2] * lit,
    );
  }
}

/**
 * Decal value of the wall face the current ray hit, or 0. Only the faces of
 * the walls between cells carry decals, not the corner posts.
 */
function wallDecal(scene: Scene, rayX: number, rayY: number): number {
  const { maze } = scene;
  const { tileX, tileY } = rayHit;
  let cellX: number;
  let cellY: number;
  let dir: number;
  if (rayHit.side === 0) {
    if ((tileX & 1) !== 0 || (tileY & 1) === 0) {
      return 0;
    }
    cellX = rayX > 0 ? tileX / 2 - 1 : tileX / 2;
    cellY = (tileY - 1) / 2;
    dir = rayX > 0 ? East : West;
  } else {
    if ((tileY & 1) !== 0 || (tileX & 1) === 0) {
      return 0;
    }
    cellX = (tileX - 1) / 2;
    cellY = rayY > 0 ? tileY / 2 - 1 : tileY / 2;
    dir = rayY > 0 ? South : North;
  }
  if (!inBounds(maze, cellX, cellY)) {
    return 0;
  }
  return scene.decor.walls[decorIndex(maze, cellX, cellY, dir)];
}

/** Texture column of a decal for the current ray hit. */
function decalColumn(decalValue: number): number {
  const along = rayHit.side === 0 ? rayHit.tileY : rayHit.tileX;
  const u = (rayHit.wallPos - tileStart(along)) / CELL_SIZE;
  const column = Math.min(
    TEXTURE_SIZE - 1,
    Math.max(0, Math.floor(u * TEXTURE_SIZE)),
  );
  return (decalValue & DECAL_FLIP) !== 0 ? TEXTURE_SIZE - 1 - column : column;
}

function drawWalls(fb: FrameBuffer, scene: Scene, view: View): void {
  const { camera, map } = scene;
  if (doorColumns.column.length < fb.width * MAX_DOORS_PER_RAY) {
    doorColumns = createDoorColumns(fb.width * MAX_DOORS_PER_RAY);
  }
  doorColumns.count = 0;
  for (let x = 0; x < fb.width; x++) {
    const cameraX = (2 * (x + 0.5)) / fb.width - 1;
    const rayX = view.dirX + view.planeX * cameraX;
    const rayY = view.dirY + view.planeY * cameraX;
    castRay(map, camera.x, camera.y, rayX, rayY, rayHit);
    fb.depth[x] = rayHit.distance;
    for (let i = 0; i < rayHit.doorCount; i++) {
      recordDoorColumn(scene, x, rayX, rayY, i);
    }
    if (rayHit.kind !== TILE_OPEN) {
      drawWallColumn(fb, scene, view, x, rayX, rayY);
    }
  }
}

/** Position (0..1) across a doorway tile of a point along a ray. */
function acrossDoor(
  scene: Scene,
  tile: number,
  rayX: number,
  rayY: number,
  distance: number,
): number {
  const { camera, map } = scene;
  const tileX = tile % map.width;
  const tileY = Math.floor(tile / map.width);
  // A doorway between east-west neighbors has an even column and runs
  // north-south; otherwise it runs east-west.
  const u =
    (tileX & 1) === 0
      ? (camera.y + rayY * distance - tileStart(tileY)) / CELL_SIZE
      : (camera.x + rayX * distance - tileStart(tileX)) / CELL_SIZE;
  return Math.min(1, Math.max(0, u));
}

function recordDoorColumn(
  scene: Scene,
  x: number,
  rayX: number,
  rayY: number,
  crossing: number,
): void {
  const index = doorColumns.count++;
  const tile = rayHit.doorTile[crossing];
  const entry = Math.max(rayHit.doorEntry[crossing], MIN_DISTANCE);
  const exit = Math.max(rayHit.doorExit[crossing], entry);
  doorColumns.column[index] = x;
  doorColumns.tile[index] = tile;
  doorColumns.entry[index] = entry;
  doorColumns.exit[index] = exit;
  doorColumns.entryU[index] = acrossDoor(scene, tile, rayX, rayY, entry);
  doorColumns.exitU[index] = acrossDoor(scene, tile, rayX, rayY, exit);
}

/**
 * Draws one screen column of a doorway frame: the face of the frame above
 * the opening, and below it the underside of the frame receding from the
 * near edge to the far edge.
 */
function drawDoorColumn(
  fb: FrameBuffer,
  scene: Scene,
  view: View,
  index: number,
): void {
  const { height, pixels, width } = fb;
  const { camera, map, palette } = scene;
  const x = doorColumns.column[index];
  const entry = doorColumns.entry[index];
  const exit = doorColumns.exit[index];
  const entryU = doorColumns.entryU[index];
  const style = map.doors[doorColumns.tile[index]];
  const cameraX = (2 * (x + 0.5)) / width - 1;
  const rayX = view.dirX + view.planeX * cameraX;
  const rayY = view.dirY + view.planeY * cameraX;
  const scale = view.focal / entry;
  const rowOf = (h: number, distance: number): number =>
    view.horizon - ((h - EYE_HEIGHT) * view.focal) / distance;
  const clearance = doorClearance(style, entryU);
  const top = rowOf(1, entry);
  const faceEnd = rowOf(clearance, entry);
  const trimStart = rowOf(clearance + FRAME_TRIM, entry);
  const soffitEnd = rowOf(doorClearance(style, doorColumns.exitU[index]), exit);

  shadeSurface(
    scene,
    view,
    camera.x + rayX * entry,
    camera.y + rayY * entry,
    lightAt(entry, view),
  );
  const timber = style === DOOR_TIMBER;
  const baseR = timber
    ? FRAME_TIMBER[0]
    : palette.wall[0] + (FRAME_STONE[0] - palette.wall[0]) * FRAME_STONE_MIX;
  const baseG = timber
    ? FRAME_TIMBER[1]
    : palette.wall[1] + (FRAME_STONE[1] - palette.wall[1]) * FRAME_STONE_MIX;
  const baseB = timber
    ? FRAME_TIMBER[2]
    : palette.wall[2] + (FRAME_STONE[2] - palette.wall[2]) * FRAME_STONE_MIX;
  const texX = Math.min(TEXTURE_SIZE - 1, Math.floor(entryU * TEXTURE_SIZE));

  const yStart = Math.max(0, Math.ceil(top - 0.5));
  const yFace = Math.min(height, Math.max(yStart, Math.ceil(faceEnd - 0.5)));
  for (let y = yStart; y < yFace; y++) {
    const v = (y + 0.5 - top) / scale;
    const texY = Math.min(TEXTURE_SIZE - 1, Math.floor(v * TEXTURE_SIZE));
    // Timber has grain running along the beam; stone is cut in blocks.
    const grain = timber
      ? 0.78 + 0.22 * brickTexture[texX * TEXTURE_SIZE + (texY & 7)]
      : 0.55 + 0.45 * brickTexture[texY * TEXTURE_SIZE + texX];
    const level = grain * (y + 0.5 >= trimStart ? FRAME_TRIM_SHADE : 1);
    pixels[y * width + x] = pack(
      baseR * level * litR,
      baseG * level * litG,
      baseB * level * litB,
    );
  }
  const ySoffit = Math.min(height, Math.ceil(soffitEnd - 0.5));
  const soffit = pack(
    baseR * FRAME_SOFFIT_SHADE * litR,
    baseG * FRAME_SOFFIT_SHADE * litG,
    baseB * FRAME_SOFFIT_SHADE * litB,
  );
  for (let y = Math.max(0, yFace); y < ySoffit; y++) {
    pixels[y * width + x] = soffit;
  }
}

/** A sprite or doorway waiting to be drawn, farthest first. */
interface Drawable {
  readonly depth: number;
  readonly draw: () => void;
}

/** One drawable per doorway in view, at the depth of its nearest column. */
function doorDrawables(
  fb: FrameBuffer,
  scene: Scene,
  view: View,
  out: Drawable[],
): void {
  const nearest = new Map<number, number>();
  for (let i = 0; i < doorColumns.count; i++) {
    const tile = doorColumns.tile[i];
    const known = nearest.get(tile);
    if (known === undefined || doorColumns.entry[i] < known) {
      nearest.set(tile, doorColumns.entry[i]);
    }
  }
  for (const [tile, depth] of nearest) {
    out.push({
      depth,
      draw: () => {
        for (let i = 0; i < doorColumns.count; i++) {
          if (doorColumns.tile[i] === tile) {
            drawDoorColumn(fb, scene, view, i);
          }
        }
      },
    });
  }
}

function drawGem(
  fb: FrameBuffer,
  view: View,
  time: number,
  depth: number,
  across: number,
  phase: number,
): void {
  const { width, height, pixels } = fb;
  const scale = view.focal / depth;
  const centerX = (width / 2) * (1 + across / (depth * FOV));
  const bobbing = GEM_DROP + 0.04 * Math.sin(time * 3 + phase);
  const centerY = view.horizon + scale * bobbing;
  const radius = scale * GEM_RADIUS;
  const spin = 0.35 + 0.65 * Math.abs(Math.cos(time * 2 + phase));
  const light = Math.min(1, lightAt(depth, view) * 2 + 0.25);
  const xStart = Math.max(0, Math.floor(centerX - radius));
  const xEnd = Math.min(width - 1, Math.ceil(centerX + radius));
  const yStart = Math.max(0, Math.floor(centerY - radius * 1.4));
  const yEnd = Math.min(height - 1, Math.ceil(centerY + radius * 1.4));
  for (let x = xStart; x <= xEnd; x++) {
    if (fb.depth[x] < depth) {
      continue;
    }
    const u = (x + 0.5 - centerX) / (radius * spin);
    for (let y = yStart; y <= yEnd; y++) {
      const v = (y + 0.5 - centerY) / (radius * 1.4);
      const edge = Math.abs(u) + Math.abs(v);
      if (edge > 1) {
        continue;
      }
      const facet = (u < 0 ? 1 : 0.7) * (v < 0 ? 1 : 0.75);
      const sparkle = edge < 0.3 ? 120 : 0;
      const level = (0.45 + 0.55 * facet) * light;
      pixels[y * width + x] = pack(
        GEM_COLOR[0] * level + sparkle,
        GEM_COLOR[1] * level + sparkle,
        GEM_COLOR[2] * level + sparkle,
      );
    }
  }
}

function gemDrawables(
  fb: FrameBuffer,
  scene: Scene,
  view: View,
  out: Drawable[],
): void {
  const { camera, maze } = scene;
  for (const cell of scene.gems) {
    const relX = cellCenter(cell % maze.width) - camera.x;
    const relY = cellCenter(Math.floor(cell / maze.width)) - camera.y;
    const depth = relX * view.dirX + relY * view.dirY;
    if (depth > GEM_NEAR) {
      const across = relX * -view.dirY + relY * view.dirX;
      out.push({
        depth,
        draw: () => {
          drawGem(fb, view, scene.time, depth, across, cell);
        },
      });
    }
  }
}

interface ScreenPoint {
  x: number;
  y: number;
  depth: number;
}

/** Projects a world position at a height above the floor onto the screen. */
function project(
  fb: FrameBuffer,
  scene: Scene,
  view: View,
  wx: number,
  wy: number,
  height: number,
): ScreenPoint {
  const relX = wx - scene.camera.x;
  const relY = wy - scene.camera.y;
  const depth = relX * view.dirX + relY * view.dirY;
  const across = relX * -view.dirY + relY * view.dirX;
  return {
    x: (fb.width / 2) * (1 + across / (depth * FOV)),
    y: view.horizon - ((height - EYE_HEIGHT) * view.focal) / depth,
    depth,
  };
}

/** Draws a solid bar between two projected points, clipped against walls. */
function drawBar(
  fb: FrameBuffer,
  view: View,
  from: ScreenPoint,
  to: ScreenPoint,
  halfWidth: number,
  color: number,
): void {
  const { width, height, pixels } = fb;
  const steps = Math.ceil(
    Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)),
  );
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    const depth = from.depth + (to.depth - from.depth) * t;
    const radius = Math.max(0.5, (halfWidth * view.focal) / depth);
    const centerX = from.x + (to.x - from.x) * t;
    const centerY = from.y + (to.y - from.y) * t;
    const xEnd = Math.min(width - 1, Math.round(centerX + radius) - 1);
    const yEnd = Math.min(height - 1, Math.round(centerY + radius) - 1);
    for (let x = Math.max(0, Math.round(centerX - radius)); x <= xEnd; x++) {
      if (fb.depth[x] + TORCH_DEPTH_SLACK < depth) {
        continue;
      }
      for (let y = Math.max(0, Math.round(centerY - radius)); y <= yEnd; y++) {
        pixels[y * width + x] = color;
      }
    }
  }
}

/**
 * Draws a flame rising from `base`. The base stays put; the height, width
 * and lean of the flame change with time.
 */
function drawFlame(
  fb: FrameBuffer,
  view: View,
  base: ScreenPoint,
  time: number,
  phase: number,
): void {
  const { width, height, pixels } = fb;
  const scale = view.focal / base.depth;
  const tall = Math.max(
    3,
    scale * FLAME_HEIGHT * (1 + 0.22 * fireNoise(time, phase)),
  );
  const wide = Math.max(
    1,
    scale * FLAME_HALF_WIDTH * (1 + 0.12 * fireNoise(time * 0.8, phase + 2)),
  );
  const lean = 1.1 * fireNoise(time * 0.6, phase + 4);
  const yStart = Math.max(0, Math.ceil(base.y - tall - 0.5));
  const yEnd = Math.min(height - 1, Math.floor(base.y - 0.5));
  for (let y = yStart; y <= yEnd; y++) {
    // 0 at the base of the flame, 1 at its tip.
    const v = (base.y - (y + 0.5)) / tall;
    // A teardrop: widest low down, tapering to a point.
    const halfWidth = Math.max(0.5, wide * Math.sin(Math.PI * v ** 0.6));
    const centerX = base.x + lean * v * v * wide;
    const xEnd = Math.min(width - 1, Math.round(centerX + halfWidth) - 1);
    for (let x = Math.max(0, Math.round(centerX - halfWidth)); x <= xEnd; x++) {
      if (fb.depth[x] + TORCH_DEPTH_SLACK < base.depth) {
        continue;
      }
      const u = Math.abs(x + 0.5 - centerX) / halfWidth;
      const tip = v * v;
      const core = Math.min(1, Math.max(0, (1 - u) * (1 - v) * 1.8));
      const r = FLAME_COLOR[0] + (FLAME_TIP[0] - FLAME_COLOR[0]) * tip;
      const g = FLAME_COLOR[1] + (FLAME_TIP[1] - FLAME_COLOR[1]) * tip;
      const b = FLAME_COLOR[2] + (FLAME_TIP[2] - FLAME_COLOR[2]) * tip;
      pixels[y * width + x] = pack(
        r + (FLAME_CORE[0] - r) * core,
        g + (FLAME_CORE[1] - g) * core,
        b + (FLAME_CORE[2] - b) * core,
      );
    }
  }
}

/**
 * Draws one wall torch: a stem out of the wall holding an upright handle,
 * both fixed, with a flickering flame on top.
 */
function drawWallTorch(
  fb: FrameBuffer,
  scene: Scene,
  view: View,
  torch: WallTorch,
  phase: number,
): void {
  const anchor = wallTorchAnchor(torch);
  const body = wallTorchPosition(torch);
  const wall = project(fb, scene, view, anchor.x, anchor.y, STEM_WALL_HEIGHT);
  const bottom = project(fb, scene, view, body.x, body.y, HANDLE_BOTTOM);
  const top = project(fb, scene, view, body.x, body.y, HANDLE_TOP);
  if (wall.depth > GEM_NEAR) {
    const stem = pack(STEM_COLOR[0], STEM_COLOR[1], STEM_COLOR[2]);
    drawBar(fb, view, wall, bottom, STEM_HALF_WIDTH, stem);
  }
  const handle = pack(HANDLE_COLOR[0], HANDLE_COLOR[1], HANDLE_COLOR[2]);
  drawBar(fb, view, bottom, top, HANDLE_HALF_WIDTH, handle);
  drawFlame(fb, view, top, scene.time, phase);
}

function wallTorchDrawables(
  fb: FrameBuffer,
  scene: Scene,
  view: View,
  out: Drawable[],
): void {
  const { camera } = scene;
  scene.wallTorches.forEach((torch, index) => {
    const body = wallTorchPosition(torch);
    const depth =
      (body.x - camera.x) * view.dirX + (body.y - camera.y) * view.dirY;
    if (depth > GEM_NEAR) {
      out.push({
        depth,
        draw: () => {
          drawWallTorch(fb, scene, view, torch, index * 1.7);
        },
      });
    }
  });
}

/** Renders the first-person view of the scene into the frame buffer. */
export function renderScene(fb: FrameBuffer, scene: Scene): void {
  const view = createView(fb, scene);
  drawFloorAndCeiling(fb, scene, view);
  drawWalls(fb, scene, view);
  // Doorway frames, torches and gems overlap each other, so they are drawn
  // together from the farthest to the nearest.
  const drawables: Drawable[] = [];
  doorDrawables(fb, scene, view, drawables);
  wallTorchDrawables(fb, scene, view, drawables);
  gemDrawables(fb, scene, view, drawables);
  drawables.sort((a, b) => b.depth - a.depth);
  for (const drawable of drawables) {
    drawable.draw();
  }
}
