import {
  DataArrayTexture,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  Mesh,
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
  WebGLRenderer,
  type BufferGeometry,
  type IUniform,
  type Texture,
} from 'three';
import { cameraFocus, type CameraPose } from './camera';
import { createDecals, DECAL_SIZE } from './decals';
import { createDoorFrames, type Decor } from './decor';
import type { ExitLight } from './exitlight';
import {
  CHANNEL_EXIT,
  CHANNEL_GEM,
  CHANNEL_MOSS,
  CHANNEL_WALL_TORCH,
  createLightImage,
  exitLightMap,
  writeLightChannel,
  type LightImage,
} from './lighttexture';
import type { LightMap } from './lightmap';
import type { Maze } from './maze';
import {
  buildDoorGeometry,
  buildFlameGeometry,
  buildPortalGeometry,
  buildSlabGeometry,
  buildTorchBodyGeometry,
  buildWallGeometry,
  WALL_HEIGHT,
} from './mazegeometry';
import type { Palette, Rgb } from './palette';
import {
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
  WALL_FRAGMENT,
  WALL_VERTEX,
} from './shaders';
import { createBrickTexture, TEXTURE_SIZE } from './textures';
import {
  mossPulse,
  torchFlicker,
  torchLightFor,
  wallTorchFlicker,
} from './torchlight';
import type { WallTorch } from './walltorch';
import { cellCenter, type TileMap } from './world';

/** Everything about a maze that stays the same while it is played. */
export interface Level {
  readonly maze: Maze;
  readonly map: TileMap;
  readonly decor: Decor;
  readonly wallTorches: readonly WallTorch[];
  readonly palette: Palette;
  readonly exitLight: ExitLight;
  readonly torchLight: LightMap;
  readonly mossLight: LightMap;
  /** Light from the gems; replaced with `setGemLight` when one is taken. */
  readonly gemLight: LightMap;
}

/** What changes from one frame to the next. */
export interface Frame {
  readonly camera: CameraPose;
  /** Cell indices of gems still in the maze. */
  readonly gems: ReadonlySet<number>;
  readonly visited: Uint8Array;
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
const MAX_ANISOTROPY = 8;
/** World height the camera rises per unit of head bob. */
const BOB_HEIGHT = 2;
/** Texels along each side of a doorway frame image. */
const FRAME_SIZE = 128;
const GEM_RADIUS = 0.13;
const GEM_STRETCH = 1.4;
const GEM_HEIGHT = 0.4;
const GEM_BOB = 0.04;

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

/** Draws the first-person view of a maze with WebGL. */
export class MazeView {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(60, 1, NEAR, FAR);
  private readonly brick: DataTexture;
  private readonly decals: DataArrayTexture;
  private readonly frames: DataArrayTexture;
  private readonly decalColors: Vector3[];
  private readonly decalGlow: number[];
  private readonly gemGeometry = new OctahedronGeometry(GEM_RADIUS);
  private readonly gemMaterial: ShaderMaterial;
  /** Uniforms shared by every lit material. */
  private readonly lighting = {
    uLight: { value: null as Texture | null },
    uLightSize: { value: new Vector2(1, 1) },
    uEye: { value: new Vector3() },
    uTorchPosition: { value: new Vector3() },
    uTorchIntensity: { value: 0 },
    uPulse: { value: new Vector2(1, 1) },
  };
  private readonly time = { value: 0 };
  private readonly gems = new Map<number, Mesh>();
  /** Geometries, materials and textures that belong to the current level. */
  private levelResources: { dispose: () => void }[] = [];
  private level: Level | null = null;
  private lightImage: LightImage | null = null;
  private lightTexture: DataTexture | null = null;
  private visitedTexture: DataTexture | null = null;

  /** Throws if the browser cannot provide a WebGL 2 context. */
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    // The shaders work directly in display colors, as the palettes do.
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.setClearColor(0x000000);

    this.brick = new DataTexture(
      toBytes(createBrickTexture()),
      TEXTURE_SIZE,
      TEXTURE_SIZE,
      RedFormat,
      UnsignedByteType,
    );
    this.brick.wrapS = RepeatWrapping;
    this.brick.wrapT = RepeatWrapping;
    this.brick.magFilter = LinearFilter;
    this.brick.minFilter = LinearMipmapLinearFilter;
    this.brick.generateMipmaps = true;
    this.brick.anisotropy = Math.min(
      MAX_ANISOTROPY,
      this.renderer.capabilities.getMaxAnisotropy(),
    );
    this.brick.needsUpdate = true;

    const decals = createDecals();
    const layer = DECAL_SIZE * DECAL_SIZE;
    const texels = new Uint8Array(layer * decals.length);
    decals.forEach((decal, kind) => {
      texels.set(toBytes(decal.alpha), kind * layer);
    });
    this.decals = new DataArrayTexture(
      texels,
      DECAL_SIZE,
      DECAL_SIZE,
      decals.length,
    );
    this.decals.format = RedFormat;
    this.decals.type = UnsignedByteType;
    this.decals.magFilter = LinearFilter;
    this.decals.minFilter = LinearMipmapLinearFilter;
    this.decals.generateMipmaps = true;
    this.decals.needsUpdate = true;
    const frames = createDoorFrames(FRAME_SIZE);
    const frameTexels = new Uint8Array(FRAME_SIZE * FRAME_SIZE * frames.length);
    frames.forEach((frame, style) => {
      frameTexels.set(toBytes(frame), style * FRAME_SIZE * FRAME_SIZE);
    });
    this.frames = new DataArrayTexture(
      frameTexels,
      FRAME_SIZE,
      FRAME_SIZE,
      frames.length,
    );
    this.frames.format = RedFormat;
    this.frames.type = UnsignedByteType;
    this.frames.magFilter = LinearFilter;
    this.frames.minFilter = LinearFilter;
    this.frames.needsUpdate = true;

    this.decalColors = decals.map((decal) => colorVector(decal.color));
    this.decalGlow = decals.map((decal) => decal.emissive);

    this.gemMaterial = new ShaderMaterial({
      uniforms: this.lighting,
      vertexShader: GEM_VERTEX,
      fragmentShader: GEM_FRAGMENT,
    });
  }

  /** Replaces the maze on show. */
  setLevel(level: Level): void {
    this.clearLevel();
    this.level = level;
    const { maze, map, decor, palette, wallTorches } = level;

    const image = createLightImage(map);
    writeLightChannel(image, CHANNEL_WALL_TORCH, level.torchLight, map);
    writeLightChannel(image, CHANNEL_GEM, level.gemLight, map);
    writeLightChannel(image, CHANNEL_MOSS, level.mossLight, map);
    writeLightChannel(
      image,
      CHANNEL_EXIT,
      exitLightMap(level.exitLight, image),
      map,
    );
    this.lightImage = image;
    const light = new DataTexture(
      image.data,
      image.columns,
      image.rows,
      RGBAFormat,
      UnsignedByteType,
    );
    light.magFilter = LinearFilter;
    light.minFilter = LinearFilter;
    light.needsUpdate = true;
    this.lightTexture = this.own(light);
    this.lighting.uLight.value = light;
    this.lighting.uLightSize.value.set(image.worldWidth, image.worldHeight);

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
    this.visitedTexture = this.own(visited);

    const lit = (
      vertexShader: string,
      fragmentShader: string,
      uniforms: Record<string, IUniform>,
      defines: Record<string, string> = {},
    ): ShaderMaterial =>
      this.own(
        new ShaderMaterial({
          uniforms: { ...this.lighting, ...uniforms },
          vertexShader,
          fragmentShader,
          defines,
        }),
      );
    const add = (geometry: BufferGeometry, material: ShaderMaterial): Mesh => {
      const mesh = new Mesh(this.own(geometry), material);
      mesh.matrixAutoUpdate = false;
      this.scene.add(mesh);
      return mesh;
    };

    add(
      buildWallGeometry(maze, map, decor),
      lit(WALL_VERTEX, WALL_FRAGMENT, {
        uBrick: { value: this.brick },
        uDecals: { value: this.decals },
        uDecalColor: { value: this.decalColors },
        uDecalGlow: { value: this.decalGlow },
        uWallColor: { value: colorVector(palette.wall) },
      }),
    );
    const slabUniforms = (color: Rgb): Record<string, IUniform> => ({
      uColor: { value: colorVector(color) },
      uTrailColor: { value: colorVector(palette.trail) },
      uVisited: { value: visited },
      uMazeSize: { value: new Vector2(maze.width, maze.height) },
    });
    add(
      buildSlabGeometry(map, 0, true),
      lit(SLAB_VERTEX, SLAB_FRAGMENT, slabUniforms(palette.floor), {
        FLOOR: '',
      }),
    );
    add(
      buildSlabGeometry(map, WALL_HEIGHT, false),
      lit(SLAB_VERTEX, SLAB_FRAGMENT, slabUniforms(palette.ceiling)),
    );
    const solidUniforms = {
      uBrick: { value: this.brick },
      uFrames: { value: this.frames },
      uWallColor: { value: colorVector(palette.wall) },
    };
    add(
      buildDoorGeometry(maze, decor, palette.wall),
      lit(SOLID_VERTEX, SOLID_FRAGMENT, solidUniforms),
    );
    add(
      buildTorchBodyGeometry(wallTorches),
      lit(SOLID_VERTEX, SOLID_FRAGMENT, solidUniforms, { NEAR_CLIP: '' }),
    );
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
  }

  /** Replaces the light from the gems, after one has been taken. */
  setGemLight(light: LightMap): void {
    if (
      this.level === null ||
      this.lightImage === null ||
      this.lightTexture === null
    ) {
      return;
    }
    writeLightChannel(this.lightImage, CHANNEL_GEM, light, this.level.map);
    this.lightTexture.needsUpdate = true;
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
    const height = EYE_HEIGHT + pose.bob * BOB_HEIGHT;
    this.camera.position.set(pose.x, height, pose.y);
    this.camera.lookAt(
      pose.x + Math.cos(pose.angle),
      height,
      pose.y + Math.sin(pose.angle),
    );

    const torch = torchLightFor(frame.torchRange);
    const player = cameraFocus(pose);
    this.lighting.uEye.value.copy(this.camera.position);
    this.lighting.uTorchPosition.value.set(player.x, height, player.y);
    this.lighting.uTorchIntensity.value = torch.intensity * torchFlicker(time);
    this.lighting.uPulse.value.set(wallTorchFlicker(time), mossPulse(time));
    this.time.value = time;

    if (this.visitedTexture !== null) {
      const texels = this.visitedTexture.image.data as Uint8Array;
      let changed = false;
      for (let i = 0; i < texels.length; i++) {
        const value = frame.visited[i] === 0 ? 0 : BYTE_MAX;
        if (texels[i] !== value) {
          texels[i] = value;
          changed = true;
        }
      }
      if (changed) {
        this.visitedTexture.needsUpdate = true;
      }
    }
    this.syncGems(frame);
    this.renderer.render(this.scene, this.camera);
  }

  /** Adds and removes gem meshes to match the frame, and animates them. */
  private syncGems(frame: Frame): void {
    const width = this.level?.maze.width ?? 1;
    for (const [cell, mesh] of this.gems) {
      if (!frame.gems.has(cell)) {
        this.scene.remove(mesh);
        this.gems.delete(cell);
      }
    }
    for (const cell of frame.gems) {
      let mesh = this.gems.get(cell);
      if (mesh === undefined) {
        mesh = new Mesh(this.gemGeometry, this.gemMaterial);
        mesh.scale.set(1, GEM_STRETCH, 1);
        mesh.position.x = cellCenter(cell % width);
        mesh.position.z = cellCenter(Math.floor(cell / width));
        this.gems.set(cell, mesh);
        this.scene.add(mesh);
      }
      // The cell index gives each gem its own phase.
      mesh.position.y = GEM_HEIGHT - GEM_BOB * Math.sin(frame.time * 3 + cell);
      mesh.rotation.y = frame.time * 2 + cell;
    }
  }

  private own<T extends { dispose: () => void }>(resource: T): T {
    this.levelResources.push(resource);
    return resource;
  }

  private clearLevel(): void {
    this.scene.clear();
    this.gems.clear();
    for (const resource of this.levelResources) {
      resource.dispose();
    }
    this.levelResources = [];
  }
}
