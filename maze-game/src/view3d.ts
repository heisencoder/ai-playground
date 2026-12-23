import {
  DataArrayTexture,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  Sphere,
  NearestFilter,
  OctahedronGeometry,
  PerspectiveCamera,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  type BufferGeometry,
  type IUniform,
  type Texture,
} from 'three';
import { cameraFocus, type CameraPose } from './camera';
import {
  chunkCenter,
  chunkGridFor,
  chunkOfCell,
  chunkRegion,
  markSeenFrom,
  markSeenThroughStairs,
  SightMap,
} from './chunks';
import {
  categoryOf,
  COBWEB_SIZE,
  createCobwebs,
  createDecals,
  DECAL_SIZE,
} from './decals';
import type { Decor } from './decor';
import type { ExitLight } from './exitlight';
import { FLOOR_DROP, stairsInView, type Stairway } from './floors';
import { GEM_HEIGHT } from './gemlight';
import {
  CHANNEL_EXIT,
  CHANNEL_GEM,
  CHANNEL_MOSS,
  CHANNEL_WALL_TORCH,
  createLightImage,
  LIGHT_CHANNELS,
  exitLightMap,
  writeLightChannel,
  grown,
  type LightImage,
} from './lighttexture';
import type { LightMap, SampleRegion } from './lightmap';
import { isPlaced, type Maze } from './maze';
import { layBricks } from './bricks';
import {
  buildCobwebGeometry,
  buildBrickGeometries,
  buildBarGeometry,
  buildFlameGeometry,
  buildPortalGeometry,
  buildSlabGeometry,
  buildStairGeometries,
  buildTorchBodyGeometry,
  buildWallGeometry,
  isEmptyGeometry,
  WALL_HEIGHT,
} from './mazegeometry';
import type { Palette, Rgb } from './palette';
import {
  COBWEB_FRAGMENT,
  COBWEB_VERTEX,
  DECAL_GROWN,
  DECAL_PAINTED,
  FLAME_FRAGMENT,
  FLAME_VERTEX,
  GEM_FRAGMENT,
  GEM_VERTEX,
  PORTAL_FRAGMENT,
  PORTAL_VERTEX,
  SLAB_FRAGMENT,
  SLAB_VERTEX,
  SOLID_FRAGMENT,
  SOLID_VERTEX,
  BRICK_VERTEX,
  WALL_FRAGMENT,
  WALL_VERTEX,
} from './shaders';
import {
  BRICK_TEXTURE_HEIGHT,
  BRICK_TEXTURE_WIDTH,
  createCrackLayers,
} from './textures';
import {
  mossPulse,
  torchFlicker,
  torchLightFor,
  torchSway,
  wallTorchFlicker,
} from './torchlight';
import { buildTorchDirections, type WallTorch } from './walltorch';
import { cellCenter, type TileMap, worldToCell } from './world';

/** Everything about a maze that stays the same while it is played. */
export interface Level {
  readonly maze: Maze;
  readonly map: TileMap;
  readonly decor: Decor;
  readonly wallTorches: readonly WallTorch[];
  readonly palette: Palette;
  /** Light from the exit portal, on the floor that has it. */
  readonly exitLight: ExitLight | null;
  readonly torchLight: LightMap;
  readonly mossLight: LightMap;
  /**
   * Light from the gems. When a gem is taken it is changed in place, and
   * `refreshGemLight` says where.
   */
  readonly gemLight: LightMap;
}

/** A cell the player is walking into for the first time. */
export interface Arrival {
  /** The floor the cell is on. */
  readonly floor: number;
  /** Index of the cell. */
  readonly cell: number;
  /** How far its floor has changed to the color of the trail, 0..1. */
  readonly progress: number;
}

/** What changes from one frame to the next. */
export interface Frame {
  readonly camera: CameraPose;
  /** The cell being entered for the first time, if any. */
  readonly arrival?: Arrival | null;
  /** The floor the player is on. */
  readonly floor: number;
  /** For each floor: cell indices of the gems still there, cells walked. */
  readonly floors: readonly {
    readonly gems: ReadonlySet<number>;
    readonly visited: Uint8Array;
  }[];
  /** How far the player's torch reaches, in cells (may be fractional). */
  readonly torchRange: number;
  /** Seconds since the view started; drives flicker and animation. */
  readonly time: number;
}

/** Tangent of half the horizontal field of view; about 80 degrees across. */
export const VIEW_HALF_WIDTH = 0.85;
/** The widest and narrowest screen shapes the horizontal view is kept for. */
const MIN_ASPECT = 0.74;
const MAX_ASPECT = 2.67;
const EYE_HEIGHT = 0.5;
const NEAR = 0.02;
const FAR = 200;
const MAX_PIXEL_RATIO = 2;
const DEGREES_PER_RADIAN = 180 / Math.PI;
const BYTE_MAX = 255;
/**
 * Bricks nearer than this, in world units, are drawn with their slanted
 * edges; the rest as plain boxes, which look the same from that far.
 */
const BRICK_DETAIL_RANGE = 4;
/** World height the camera rises per unit of head bob. */
const BOB_HEIGHT = 2;
/** The player's torch and the wall torches sway out of step. */
const PLAYER_SWAY_PHASE = 0;
const FLAME_SWAY_PHASE = 1.7;
const GEM_RADIUS = 0.13;
const GEM_STRETCH = 1.4;
const GEM_BOB = 0.04;
/**
 * Floors and ceilings are drawn after the walls, which hide most of them:
 * what is hidden then costs next to nothing.
 */
const SLAB_RENDER_ORDER = 1e6;
/** How dark the mortar between the bricks of the steps is. */
const STEP_MORTAR_SHADE = 0.45;

/**
 * Vertical field of view, in degrees, for a screen shape. The horizontal
 * view is fixed, except on screens too narrow or too wide for that.
 */
export function verticalFov(aspect: number): number {
  const shape = Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, aspect));
  return 2 * Math.atan(VIEW_HALF_WIDTH / shape) * DEGREES_PER_RADIAN;
}

function colorVector(color: Rgb): Vector3 {
  return new Vector3(
    color[0] / BYTE_MAX,
    color[1] / BYTE_MAX,
    color[2] / BYTE_MAX,
  );
}

function toBytes(levels: Float32Array): Uint8Array {
  const bytes = new Uint8Array(levels.length);
  for (let i = 0; i < levels.length; i++) {
    bytes[i] = Math.round(Math.min(1, Math.max(0, levels[i])) * BYTE_MAX);
  }
  return bytes;
}

/** A stack of images of the same size, one per layer. */
function layeredTexture(
  layers: readonly Uint8Array[],
  width: number,
  height: number,
  format: typeof RedFormat | typeof RGBAFormat,
  mipmaps = true,
): DataArrayTexture {
  const size = layers[0].length;
  const texels = new Uint8Array(size * layers.length);
  layers.forEach((layer, index) => {
    texels.set(layer, index * size);
  });
  const texture = new DataArrayTexture(texels, width, height, layers.length);
  texture.format = format;
  texture.type = UnsignedByteType;
  texture.magFilter = LinearFilter;
  texture.minFilter = mipmaps ? LinearMipmapLinearFilter : LinearFilter;
  texture.generateMipmaps = mipmaps;
  texture.needsUpdate = true;
  return texture;
}

/** Uniforms shared by every lit material of one floor. */
// A type and not an interface, so that it can be passed as uniforms.
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type Lighting = {
  uLight: IUniform<Texture | null>;
  uLightLow: IUniform<Texture | null>;
  uLightHigh: IUniform<Texture | null>;
  uLightSize: IUniform<Vector2>;
  uEye: IUniform<Vector3>;
  uTorchPosition: IUniform<Vector3>;
  uTorchIntensity: IUniform<number>;
  uTorchFlicker: IUniform<number>;
  uPulse: IUniform<Vector2>;
  uPortalX: IUniform<number>;
};

function createLighting(): Lighting {
  return {
    uLight: { value: null },
    uLightLow: { value: null },
    uLightHigh: { value: null },
    uLightSize: { value: new Vector2(1, 1) },
    uEye: { value: new Vector3() },
    uTorchPosition: { value: new Vector3() },
    uTorchIntensity: { value: 0 },
    uTorchFlicker: { value: 1 },
    uPulse: { value: new Vector2(1, 1) },
    uPortalX: { value: 0 },
  };
}

/** The part of a floor in one chunk of its map: see chunks.ts. */
interface ChunkMeshes {
  readonly chunk: number;
  /** The middle of the chunk, at the height of the eye above its floor. */
  readonly center: Vector3;
  /** Distance from the camera, in the frame being drawn. */
  distance: number;
  /** The bricks: each block in full and as plain boxes. */
  readonly bricks: { detailed: Mesh; plain: Mesh; sphere: Sphere }[];
  /** The mortar, the bars and the bodies of the wall torches. */
  readonly solids: Mesh[];
  readonly cobwebs: Mesh[];
}

/**
 * One floor on show. Each floor is a scene of its own, in which its floor
 * is at height 0: the camera is moved up or down to draw it in place.
 */
interface FloorScene {
  readonly level: Level;
  readonly scene: Scene;
  readonly lighting: Lighting;
  readonly gemMaterial: ShaderMaterial;
  readonly gems: Map<number, Mesh>;
  /** The walls, in the chunks that have any. */
  readonly chunks: ChunkMeshes[];
  /** Which chunks can be seen from where. */
  readonly sight: SightMap;
  /** For each chunk, whether any of it may be in view in this frame. */
  readonly seen: Uint8Array;
  readonly lightImage: LightImage;
  readonly lightTextures: DataTexture[];
  readonly visitedTexture: DataTexture;
}

/** Draws the first-person view of a maze with WebGL. */
export class MazeView {
  private readonly renderer: WebGLRenderer;
  private readonly camera = new PerspectiveCamera(60, 1, NEAR, FAR);
  private readonly decals: DataArrayTexture;
  private readonly cracks: DataArrayTexture;
  private readonly cobwebs: DataArrayTexture;
  private readonly decalColors: Vector4[];
  private readonly decalDraw: number[];
  private readonly gemGeometry = new OctahedronGeometry(GEM_RADIUS);
  private readonly time = { value: 0 };
  /** Where the flickering has moved the player's torch and the flames. */
  private readonly torchSway = { value: new Vector3() };
  private readonly flameSway = { value: new Vector3() };
  /** The floors of the current maze, from the top down. */
  private floors: FloorScene[] = [];
  /** The stairways, drawn in the coordinates of the lower floor. */
  private readonly stairScene = new Scene();
  private stairs: readonly Stairway[] = [];
  /** Geometries, materials and textures that belong to the current maze. */
  private levelResources: { dispose: () => void }[] = [];

  /** Throws if the browser cannot provide a WebGL 2 context. */
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    // The shaders work directly in display colors, as the palettes do.
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.setClearColor(0x000000);
    // Every floor is drawn into the same picture.
    this.renderer.autoClear = false;

    const decals = createDecals();
    this.decals = layeredTexture(
      decals.map((decal) => toBytes(decal.alpha)),
      DECAL_SIZE,
      DECAL_SIZE,
      RedFormat,
    );
    this.cracks = layeredTexture(
      createCrackLayers().map(toBytes),
      BRICK_TEXTURE_WIDTH,
      BRICK_TEXTURE_HEIGHT,
      RedFormat,
    );
    this.cracks.wrapS = RepeatWrapping;
    this.cobwebs = layeredTexture(
      createCobwebs().map(toBytes),
      COBWEB_SIZE,
      COBWEB_SIZE,
      RedFormat,
    );

    this.decalColors = decals.map((decal) => {
      const { x, y, z } = colorVector(decal.color);
      return new Vector4(x, y, z, decal.emissive);
    });
    this.decalDraw = decals.map((decal, kind) => {
      if (decal.crackLayer >= 0) {
        return decal.crackLayer;
      }
      const category = categoryOf(kind);
      return category === 'moss' || category === 'glowMoss'
        ? DECAL_GROWN
        : DECAL_PAINTED;
    });
  }

  /** Replaces the maze on show: its floors from the top down. */
  setLevel(levels: readonly Level[], stairs: readonly Stairway[] = []): void {
    this.clearLevel();
    this.stairs = stairs;
    this.floors = levels.map((level, index) =>
      this.buildFloor(level, index, levels.length),
    );
    const lowest = this.floors.at(-1);
    if (stairs.length > 0 && lowest !== undefined) {
      const { palette } = lowest.level;
      const { maze } = lowest.level;
      const { bricks, mortar, ceilings } = buildStairGeometries(stairs);
      const shade = (color: Rgb, by: number): Rgb => [
        color[0] * by,
        color[1] * by,
        color[2] * by,
      ];
      const plain = (color: Rgb): ShaderMaterial =>
        new ShaderMaterial({
          uniforms: {
            ...lowest.lighting,
            uColor: { value: colorVector(color) },
          },
          vertexShader: SLAB_VERTEX,
          fragmentShader: SLAB_FRAGMENT,
        });
      // The steps are of the color of the floor, and take the color of
      // the trail as the floor does: a stairway is walked on both floors.
      const stepMaterial = new ShaderMaterial({
        uniforms: {
          ...lowest.lighting,
          uColor: { value: colorVector(palette.floor) },
          uTrailColor: { value: colorVector(palette.trail) },
          uVisited: { value: lowest.visitedTexture },
          uMazeSize: { value: new Vector2(maze.width, maze.height) },
        },
        vertexShader: SLAB_VERTEX,
        fragmentShader: SLAB_FRAGMENT,
        defines: { STEPS: '' },
      });
      for (const [geometry, material] of [
        [mortar, plain(shade(palette.floor, STEP_MORTAR_SHADE))],
        [bricks, stepMaterial],
        [ceilings, plain(palette.ceiling)],
      ] as const) {
        const mesh = new Mesh(this.own(geometry), this.own(material));
        mesh.matrixAutoUpdate = false;
        this.stairScene.add(mesh);
      }
    }
  }

  private buildFloor(level: Level, index: number, count: number): FloorScene {
    const { maze, map, decor, palette, wallTorches } = level;
    const scene = new Scene();
    const lighting = createLighting();
    const grid = chunkGridFor(map);
    const chunks = new Map<number, ChunkMeshes>();
    const chunkMeshes = (chunk: number): ChunkMeshes => {
      let meshes = chunks.get(chunk);
      if (meshes === undefined) {
        const { x, z } = chunkCenter(grid, chunk);
        meshes = {
          chunk,
          center: new Vector3(x, EYE_HEIGHT, z),
          distance: 0,
          bricks: [],
          solids: [],
          cobwebs: [],
        };
        chunks.set(chunk, meshes);
      }
      return meshes;
    };
    lighting.uPortalX.value = cellCenter(maze.exit.x);

    const image = createLightImage(map);
    writeLightChannel(image, CHANNEL_WALL_TORCH, level.torchLight, map);
    writeLightChannel(image, CHANNEL_GEM, level.gemLight, map);
    writeLightChannel(image, CHANNEL_MOSS, level.mossLight, map);
    if (level.exitLight !== null) {
      writeLightChannel(
        image,
        CHANNEL_EXIT,
        exitLightMap(level.exitLight, image),
        map,
      );
    }
    const lightTextures = [image.data, image.low, image.high].map((bytes) => {
      const texture = new DataTexture(
        bytes,
        image.columns,
        image.rows,
        RGBAFormat,
        UnsignedByteType,
      );
      texture.magFilter = LinearFilter;
      texture.minFilter = LinearFilter;
      texture.needsUpdate = true;
      return this.own(texture);
    });
    const [light, low, high] = lightTextures;
    lighting.uLight.value = light;
    lighting.uLightLow.value = low;
    lighting.uLightHigh.value = high;
    lighting.uLightSize.value.set(image.worldWidth, image.worldHeight);

    const directions = new DataTexture(
      buildTorchDirections(level.torchLight, wallTorches),
      level.torchLight.columns,
      level.torchLight.rows,
      RGBAFormat,
      UnsignedByteType,
    );
    directions.magFilter = LinearFilter;
    directions.minFilter = LinearFilter;
    directions.needsUpdate = true;
    this.own(directions);
    const brickUniforms = {
      uTorchDirection: { value: directions },
      uWallColor: { value: colorVector(palette.wall) },
    };

    const visited = new DataTexture(
      new Uint8Array(maze.width * maze.height),
      maze.width,
      maze.height,
      RedFormat,
      UnsignedByteType,
    );
    visited.magFilter = NearestFilter;
    visited.minFilter = NearestFilter;
    visited.needsUpdate = true;
    this.own(visited);

    const lit = (
      vertexShader: string,
      fragmentShader: string,
      uniforms: Record<string, IUniform>,
      defines: Record<string, string> = {},
    ): ShaderMaterial =>
      this.own(
        new ShaderMaterial({
          uniforms: { ...lighting, ...uniforms },
          vertexShader,
          fragmentShader,
          defines,
        }),
      );
    const add = (geometry: BufferGeometry, material: ShaderMaterial): Mesh => {
      const mesh = new Mesh(this.own(geometry), material);
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
      return mesh;
    };

    /** Adds what there is of a geometry to the meshes of a chunk. */
    const addTo = (
      meshes: Mesh[],
      geometry: BufferGeometry,
      material: ShaderMaterial,
    ): void => {
      if (isEmptyGeometry(geometry)) {
        geometry.dispose();
      } else {
        meshes.push(add(geometry, material));
      }
    };

    const work = layBricks(maze, map, decor);
    const wallUniforms = {
      ...brickUniforms,
      uDecals: { value: this.decals },
      uCracks: { value: this.cracks },
      uDecalColor: { value: this.decalColors },
      uDecalDraw: { value: this.decalDraw },
    };
    const mortarMaterial = lit(WALL_VERTEX, WALL_FRAGMENT, wallUniforms, {
      MORTAR: '',
    });
    const brickMaterial = lit(BRICK_VERTEX, WALL_FRAGMENT, wallUniforms);
    // The bricks and stones around openings.
    const stoneMaterial = lit(BRICK_VERTEX, WALL_FRAGMENT, wallUniforms, {
      WHOLE: '',
    });
    for (const block of buildBrickGeometries(map, work)) {
      const material = block.whole ? stoneMaterial : brickMaterial;
      chunkMeshes(block.chunk).bricks.push({
        detailed: add(block.detailed, material),
        plain: add(block.plain, material),
        sphere: block.detailed.boundingSphere ?? new Sphere(),
      });
    }
    const slabUniforms = (color: Rgb): Record<string, IUniform> => ({
      uColor: { value: colorVector(color) },
      uTrailColor: { value: colorVector(palette.trail) },
      uVisited: { value: visited },
      uMazeSize: { value: new Vector2(maze.width, maze.height) },
    });
    // The stairways pass through the floor of every floor but the lowest,
    // and through the ceiling of every one but the highest.
    add(
      buildSlabGeometry(map, 0, true, index < count - 1 ? this.stairs : []),
      lit(SLAB_VERTEX, SLAB_FRAGMENT, slabUniforms(palette.floor), {
        FLOOR: '',
      }),
    ).renderOrder = SLAB_RENDER_ORDER;
    add(
      buildSlabGeometry(map, WALL_HEIGHT, false, index > 0 ? this.stairs : []),
      lit(SLAB_VERTEX, SLAB_FRAGMENT, slabUniforms(palette.ceiling)),
    ).renderOrder = SLAB_RENDER_ORDER;
    const barMaterial = lit(SOLID_VERTEX, SOLID_FRAGMENT, {});
    const torchMaterial = lit(
      SOLID_VERTEX,
      SOLID_FRAGMENT,
      {},
      { NEAR_CLIP: '' },
    );
    if (isPlaced(maze.exit)) {
      add(
        buildPortalGeometry(maze),
        this.own(
          new ShaderMaterial({
            uniforms: { uTime: this.time },
            vertexShader: PORTAL_VERTEX,
            fragmentShader: PORTAL_FRAGMENT,
          }),
        ),
      );
    }
    // Drawn after the walls they hang in front of, and blended over them.
    const cobwebs = lit(COBWEB_VERTEX, COBWEB_FRAGMENT, {
      uCobwebs: { value: this.cobwebs },
      uTorchDirection: { value: directions },
      uTorchSway: this.torchSway,
      uFlameSway: this.flameSway,
    });
    cobwebs.transparent = true;
    cobwebs.depthWrite = false;
    cobwebs.side = DoubleSide;
    for (let chunk = 0; chunk < grid.columns * grid.rows; chunk++) {
      const region = chunkRegion(grid, map, chunk);
      const meshes = chunkMeshes(chunk);
      addTo(
        meshes.solids,
        buildWallGeometry(maze, map, decor, work, region),
        mortarMaterial,
      );
      addTo(
        meshes.solids,
        buildBarGeometry(maze, map, decor, region),
        barMaterial,
      );
      addTo(
        meshes.solids,
        buildTorchBodyGeometry(
          wallTorches.filter(
            (torch) => chunkOfCell(grid, torch.x, torch.y) === chunk,
          ),
        ),
        torchMaterial,
      );
      addTo(meshes.cobwebs, buildCobwebGeometry(maze, decor, region), cobwebs);
    }
    const flames = add(
      buildFlameGeometry(wallTorches),
      this.own(
        new ShaderMaterial({
          uniforms: { uTime: this.time },
          vertexShader: FLAME_VERTEX,
          fragmentShader: FLAME_FRAGMENT,
          transparent: true,
          premultipliedAlpha: true,
          depthWrite: false,
          side: DoubleSide,
        }),
      ),
    );
    // Every corner of a flame is at one point until the shader spreads
    // them out, so the mesh cannot be culled by its bounds.
    flames.frustumCulled = false;
    const gemMaterial = this.own(
      new ShaderMaterial({
        uniforms: lighting,
        vertexShader: GEM_VERTEX,
        fragmentShader: GEM_FRAGMENT,
      }),
    );
    return {
      level,
      scene,
      lighting,
      gemMaterial,
      gems: new Map(),
      chunks: [...chunks.values()],
      sight: new SightMap(map, grid),
      seen: new Uint8Array(grid.columns * grid.rows),
      lightImage: image,
      lightTextures,
      visitedTexture: visited,
    };
  }

  /**
   * Shows the light from the gems of a floor again, after it has changed
   * within `region`.
   */
  refreshGemLight(floor: number, region: SampleRegion): void {
    const target = this.floors.at(floor);
    if (target === undefined) {
      return;
    }
    const { level, lightImage } = target;
    const changed = grown(region, lightImage);
    writeLightChannel(
      lightImage,
      CHANNEL_GEM,
      level.gemLight,
      level.map,
      changed,
    );
    const start = changed.column0 * LIGHT_CHANNELS;
    const count = (changed.column1 - changed.column0) * LIGHT_CHANNELS;
    const rowLength = lightImage.columns * LIGHT_CHANNELS;
    for (const texture of target.lightTextures) {
      // Only the rows that changed are sent to the graphics card again.
      for (let row = changed.row0; row < changed.row1; row++) {
        texture.addUpdateRange(row * rowLength + start, count);
      }
      texture.needsUpdate = true;
    }
  }

  /** Sets the size of the drawing in CSS pixels. */
  resize(width: number, height: number, pixelRatio: number): void {
    this.renderer.setPixelRatio(Math.min(MAX_PIXEL_RATIO, pixelRatio));
    this.renderer.setSize(width, height, false);
    const aspect = width / Math.max(1, height);
    this.camera.aspect = aspect;
    this.camera.fov = verticalFov(aspect);
    this.camera.updateProjectionMatrix();
  }

  render(frame: Frame): void {
    const { camera: pose, time } = frame;
    const player = cameraFocus(pose);
    const torch = torchLightFor(frame.torchRange);
    this.time.value = time;
    this.torchSway.value.set(...torchSway(time, PLAYER_SWAY_PHASE));
    this.flameSway.value.set(...torchSway(time, FLAME_SWAY_PHASE));
    this.renderer.clear();

    // The floor the player is on goes last, over what shows of the others
    // through a stairway; those are skipped where none can be in view.
    const stairs = stairsInView(this.stairs, player.x, player.y);
    const order = this.floors
      .map((_, index) => index)
      .filter((index) => index !== frame.floor && stairs.length > 0);
    order.push(frame.floor);
    for (const index of order) {
      const floor = this.floors.at(index);
      if (floor === undefined) {
        continue;
      }
      // The height of the eye above this floor.
      const height =
        EYE_HEIGHT + pose.bob * BOB_HEIGHT + pose.height + index * FLOOR_DROP;
      const level = Math.cos(pose.pitch);
      this.camera.position.set(pose.x, height, pose.y);
      this.camera.lookAt(
        pose.x + Math.cos(pose.angle) * level,
        height + Math.sin(pose.pitch),
        pose.y + Math.sin(pose.angle) * level,
      );
      const { lighting } = floor;
      lighting.uEye.value.copy(this.camera.position);
      lighting.uTorchPosition.value.set(player.x, height, player.y);
      lighting.uTorchIntensity.value = torch.intensity;
      lighting.uTorchFlicker.value = torchFlicker(time);
      lighting.uPulse.value.set(wallTorchFlicker(time), mossPulse(time));
      floor.seen.fill(0);
      if (index === frame.floor) {
        // The camera is in the player's cell or just behind it.
        for (const at of [pose, player]) {
          markSeenFrom(
            floor.seen,
            floor.sight,
            Math.floor(worldToCell(at.x)),
            Math.floor(worldToCell(at.y)),
          );
        }
      } else {
        markSeenThroughStairs(floor.seen, floor.sight, stairs);
      }
      this.showChunks(floor);
      this.syncVisited(floor, index, frame);
      this.syncGems(floor, frame.floors[index].gems, time);
      this.renderer.render(floor.scene, this.camera);
      if (index === this.floors.length - 1 && this.stairs.length > 0) {
        this.renderer.render(this.stairScene, this.camera);
      }
    }
  }

  /**
   * Shows the chunks of a floor that may be in view and hides the rest,
   * and has them drawn from the nearest to the farthest, so that what is
   * hidden behind nearer walls is not worked out in full.
   */
  private showChunks(floor: FloorScene): void {
    const eye = this.camera.position;
    for (const chunk of floor.chunks) {
      chunk.distance = chunk.center.distanceTo(eye);
    }
    floor.chunks.sort((a, b) => a.distance - b.distance);
    floor.chunks.forEach((chunk, rank) => {
      const shown = floor.seen[chunk.chunk] !== 0;
      for (const { detailed, plain, sphere } of chunk.bricks) {
        const near =
          sphere.center.distanceTo(eye) - sphere.radius < BRICK_DETAIL_RANGE;
        detailed.visible = shown && near;
        plain.visible = shown && !near;
        // The bricks of a chunk stand in front of its mortar.
        detailed.renderOrder = plain.renderOrder = rank * 2;
      }
      for (const mesh of chunk.solids) {
        mesh.visible = shown;
        mesh.renderOrder = rank * 2 + 1;
      }
      for (const mesh of chunk.cobwebs) {
        mesh.visible = shown;
      }
    });
  }

  /** Brings the picture of the cells walked on a floor up to date. */
  private syncVisited(floor: FloorScene, index: number, frame: Frame): void {
    const texels = floor.visitedTexture.image.data as Uint8Array;
    const { visited } = frame.floors[index];
    // A stairway is walked on both floors at once.
    const arriving = frame.arrival ?? null;
    const shared =
      arriving !== null && floor.level.maze.shaft?.[arriving.cell] === 1;
    const arrival =
      arriving !== null && (arriving.floor === index || shared)
        ? arriving
        : null;
    let changed = false;
    for (let i = 0; i < texels.length; i++) {
      const value =
        i === arrival?.cell
          ? Math.round(arrival.progress * BYTE_MAX)
          : visited[i] === 0
            ? 0
            : BYTE_MAX;
      if (texels[i] !== value) {
        texels[i] = value;
        changed = true;
      }
    }
    if (changed) {
      floor.visitedTexture.needsUpdate = true;
    }
  }

  /** Adds and removes gem meshes to match the frame, and animates them. */
  private syncGems(
    floor: FloorScene,
    gems: ReadonlySet<number>,
    time: number,
  ): void {
    const { width } = floor.level.maze;
    const { grid } = floor.sight;
    for (const [cell, mesh] of floor.gems) {
      if (!gems.has(cell)) {
        floor.scene.remove(mesh);
        floor.gems.delete(cell);
      }
    }
    for (const cell of gems) {
      let mesh = floor.gems.get(cell);
      if (mesh === undefined) {
        mesh = new Mesh(this.gemGeometry, floor.gemMaterial);
        mesh.scale.set(1, GEM_STRETCH, 1);
        mesh.position.x = cellCenter(cell % width);
        mesh.position.z = cellCenter(Math.floor(cell / width));
        floor.gems.set(cell, mesh);
        floor.scene.add(mesh);
      }
      mesh.visible =
        floor.seen[
          chunkOfCell(grid, cell % width, Math.floor(cell / width))
        ] !== 0;
      // The cell index gives each gem its own phase.
      mesh.position.y = GEM_HEIGHT - GEM_BOB * Math.sin(time * 3 + cell);
      mesh.rotation.y = time * 2 + cell;
    }
  }

  private own<T extends { dispose: () => void }>(resource: T): T {
    this.levelResources.push(resource);
    return resource;
  }

  private clearLevel(): void {
    for (const floor of this.floors) {
      floor.scene.clear();
    }
    this.floors = [];
    this.stairScene.clear();
    for (const resource of this.levelResources) {
      resource.dispose();
    }
    this.levelResources = [];
  }
}
