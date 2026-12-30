import {
  buildChestBody,
  buildChestLid,
  CHEST_DEPTH,
  CHEST_HEIGHT,
} from './chestmeshes';
import { createItemArt, ITEM_ART_SIZE } from './itemart';
import { buildItems } from './itemmeshes';
import { itemRise, lidOpening, type Chest } from './chests';
import { buildDoorLock, DOOR_LOCK_HEIGHT } from './doorlock';
import { isLockedDoor, UNLOCK_SECONDS, type UnlockedDoor } from './lockeddoors';
import { FULL_TURN, HALF_TURN } from './math';
import { SECRET_DOOR_SECONDS } from './secretdoors';
import {
  DoubleSide,
  Group,
  Mesh,
  NearestFilter,
  OctahedronGeometry,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
  type BufferGeometry,
  type DataArrayTexture,
  type DataTexture,
  type IUniform,
  type Texture,
} from 'three';
import { layBricks } from './bricks';
import {
  chunkCenter,
  chunkGridFor,
  chunkOfCell,
  chunkRegion,
  SightMap,
  type ChunkGrid,
} from './chunks';
import {
  categoryOf,
  COBWEB_SIZE,
  createCobwebs,
  createDecals,
  DECAL_SIZE,
} from './decals';
import type { Stairway } from './floors';
import { GEM_HEIGHT } from './gemlight';
import {
  colorVector,
  dataTexture,
  layeredTexture,
  ResourcePool,
  toBytes,
} from './gpu';
import type { Level } from './level';
import type { SampleRegion } from './lightmap';
import {
  CHANNEL_EXIT,
  CHANNEL_GEM,
  CHANNEL_MOSS,
  CHANNEL_PACKED,
  CHANNEL_WALL_TORCH,
  createLightImage,
  grown,
  LIGHT_CHANNELS,
  packLight,
  writeLightChannel,
  type LightImage,
} from './lighttexture';
import { DX, DY, East, inBounds, isPlaced, isShaft, South } from './maze';
import {
  buildBarGeometry,
  buildBrickGeometries,
  buildChandelierGeometry,
  buildCobwebGeometry,
  buildFlameGeometry,
  buildPortalGeometry,
  buildSlabGeometry,
  buildStairGeometries,
  buildTorchBodyGeometry,
  buildWallGeometry,
  WALL_HEIGHT,
} from './mazegeometry';
import { isEmptyGeometry } from './meshbuilder';
import { BYTE_MAX, RUBY_COLOR, SAPPHIRE_COLOR, type Rgb } from './palette';
import {
  BRICK_VERTEX,
  COBWEB_FRAGMENT,
  COBWEB_VERTEX,
  CRAFTED_FRAGMENT,
  CRAFTED_VERTEX,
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
  WALL_FRAGMENT,
  WALL_VERTEX,
  SECRET_SLOTS,
  UNLOCKED_SLOTS,
} from './shaders';
import {
  BRICK_TEXTURE_HEIGHT,
  BRICK_TEXTURE_WIDTH,
  createCrackLayers,
} from './textures';
import type { GemKind } from './torch';
import { buildTorchDirections } from './walltorch';
import { cellCenter, PERIOD } from './world';

/**
 * The scenes the view draws: one for each floor of a maze and one for its
 * stairways, with the images and uniforms their materials share.
 */

/** Height of the eye above the floor the player stands on. */
export const EYE_HEIGHT = 0.5;
/**
 * Bricks nearer than this, in world units, are drawn with their slanted
 * edges; the rest as plain boxes, which look the same from that far.
 */
const BRICK_DETAIL_RANGE = 4;
const GEM_RADIUS = 0.13;
const GEM_STRETCH = 1.4;
const GEM_BOB = 0.04;
/** How fast a gem bobs and turns, in radians per second. */
const GEM_BOB_RATE = 3;
const GEM_SPIN_RATE = 2;
/**
 * Floors and ceilings are drawn after the walls, which hide most of them:
 * what is hidden then costs next to nothing.
 */
const SLAB_RENDER_ORDER = 1e6;
/** How dark the mortar between the bricks of the steps is. */
const STEP_MORTAR_SHADE = 0.45;

/** How far behind the middle of its cell a chest stands. */
const CHEST_SETBACK = 0.225;
/** How far the lid turns to open: a little past upright. */
const LID_TURN = 1.8;
/** Height of the middle of an item before it comes out of its chest. */
const ITEM_BOTTOM = CHEST_HEIGHT / 2;

/** A chest that the player is walking up to for the first time. */
export interface ChestOpening {
  readonly floor: number;
  readonly chest: Chest;
  /** How much of the step has passed, 0..1. */
  readonly progress: number;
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

/**
 * What every maze is drawn with: the images of decals, cracks and cobwebs,
 * the shape of a gem, and the uniforms that follow the clock.
 */
export class SharedArt {
  readonly decals: DataArrayTexture;
  readonly cracks: DataArrayTexture;
  readonly cobwebs: DataArrayTexture;
  /** The pictures on the items: see itemart.ts. */
  readonly itemArt: DataArrayTexture;
  /** Color of each decal, and in the fourth part the light it gives off. */
  readonly decalColors: Vector4[];
  /** How each decal is drawn: see uDecalDraw in the shaders. */
  readonly decalDraw: number[];
  readonly gemGeometry = new OctahedronGeometry(GEM_RADIUS);
  readonly chestBody = buildChestBody();
  readonly chestLid = buildChestLid();
  readonly items = buildItems();
  readonly doorLock = buildDoorLock();
  /** Seconds since the view started. */
  readonly time = { value: 0 };
  /** Where the flickering has moved the player's torch and the flames. */
  readonly torchSway = { value: new Vector3() };
  readonly flameSway = { value: new Vector3() };

  constructor() {
    const decals = createDecals();
    this.decals = layeredTexture(
      decals.map((decal) => toBytes(decal.alpha)),
      DECAL_SIZE,
      DECAL_SIZE,
    );
    this.cracks = layeredTexture(
      createCrackLayers().map(toBytes),
      BRICK_TEXTURE_WIDTH,
      BRICK_TEXTURE_HEIGHT,
    );
    this.cracks.wrapS = RepeatWrapping;
    this.cobwebs = layeredTexture(
      createCobwebs().map(toBytes),
      COBWEB_SIZE,
      COBWEB_SIZE,
    );
    this.itemArt = layeredTexture(
      createItemArt().map(toBytes),
      ITEM_ART_SIZE,
      ITEM_ART_SIZE,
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
}

/** The fixed lights of a floor, packed for the shaders. */
function lightImageOf(level: Level): LightImage {
  const { map } = level;
  const image = createLightImage(map);
  writeLightChannel(image, CHANNEL_WALL_TORCH, level.torchLight, map);
  writeLightChannel(image, CHANNEL_GEM, level.gemLight.sapphire, map);
  writeLightChannel(image, CHANNEL_MOSS, level.mossLight, map);
  if (level.exitLight !== null) {
    writeLightChannel(image, CHANNEL_EXIT, level.exitLight, map);
  }
  return image;
}

/** Uniforms shared by every lit material of one floor. */
// A type and not an interface, so that it can be passed as uniforms.
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type Lighting = {
  uLight: IUniform<Texture | null>;
  uLightLow: IUniform<Texture | null>;
  uLightHigh: IUniform<Texture | null>;
  uChandelierLight: IUniform<Texture | null>;
  uRubyLight: IUniform<Texture | null>;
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
    uChandelierLight: { value: null },
    uRubyLight: { value: null },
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
export class FloorScene {
  readonly scene = new Scene();
  readonly lighting = createLighting();
  /** Which chunks can be seen from where. */
  readonly sight: SightMap;
  /** For each chunk, whether any of it may be in view in this frame. */
  readonly seen: Uint8Array;
  /** 1 for each cell walked on, for the color of the floor. */
  readonly visitedTexture: DataTexture;
  /** How far open each secret door is: see `uSecretOpen` in the shaders. */
  private readonly secretOpen = new Array<number>(SECRET_SLOTS).fill(0);
  /** Where each unlocked door is, and how far its bars have faded. */
  private readonly unlocked = Array.from(
    { length: UNLOCKED_SLOTS },
    () => new Vector3(),
  );
  /** Which way the wall-torch light comes from. */
  private readonly torchDirection: IUniform<Texture>;
  private readonly chests: { chest: Chest; group: Group; lid: Mesh }[];
  /** The locks of the locked doors, and the chunks each door is between. */
  private readonly locks: { group: Group; chunks: number[] }[];
  /** What is coming out of a chest. */
  private readonly item: Mesh;
  private readonly gemMaterials: Record<GemKind, ShaderMaterial>;
  private readonly gems = new Map<number, Mesh>();
  /** The walls, in the chunks that have any. */
  private readonly chunks: ChunkMeshes[];
  private readonly lightImage: LightImage;
  private readonly lightTextures: DataTexture[];
  /** The light of the rubies: see packLight. */
  private readonly rubyImage: LightImage;
  private readonly rubyTexture: DataTexture;
  private readonly pool = new ResourcePool();

  /**
   * Builds floor number `index` of `count`, from the top down. The
   * `stairs` pass through the floor of every floor but the lowest, and
   * through the ceiling of every one but the highest.
   */
  constructor(
    readonly level: Level,
    index: number,
    count: number,
    stairs: readonly Stairway[],
    private readonly art: SharedArt,
  ) {
    const { maze, map } = level;
    const grid = chunkGridFor(map);
    this.sight = new SightMap(map, grid);
    this.seen = new Uint8Array(grid.columns * grid.rows);
    this.lightImage = lightImageOf(level);
    const image = this.lightImage;
    this.lightTextures = [image.data, image.low, image.high].map((bytes) =>
      this.pool.own(dataTexture(bytes, image.columns, image.rows, RGBAFormat)),
    );
    const [light, low, high] = this.lightTextures;
    const { lighting } = this;
    lighting.uLight.value = light;
    lighting.uLightLow.value = low;
    lighting.uLightHigh.value = high;
    const packedTexture = ({ data, columns, rows }: LightImage): DataTexture =>
      this.pool.own(dataTexture(data, columns, rows, RGBAFormat));
    lighting.uChandelierLight.value = packedTexture(
      packLight(level.chandelierLight, map),
    );
    this.rubyImage = packLight(level.gemLight.ruby, map);
    this.rubyTexture = packedTexture(this.rubyImage);
    lighting.uRubyLight.value = this.rubyTexture;
    lighting.uLightSize.value.set(image.worldWidth, image.worldHeight);
    lighting.uPortalX.value = cellCenter(maze.exit.x);
    this.visitedTexture = this.pool.own(
      dataTexture(
        new Uint8Array(maze.width * maze.height),
        maze.width,
        maze.height,
        RedFormat,
        NearestFilter,
      ),
    );
    const gemMaterial = (color: Rgb): ShaderMaterial =>
      this.lit(GEM_VERTEX, GEM_FRAGMENT, {
        uGemColor: { value: colorVector(color) },
      });
    this.gemMaterials = {
      sapphire: gemMaterial(SAPPHIRE_COLOR),
      ruby: gemMaterial(RUBY_COLOR),
    };

    this.torchDirection = {
      value: this.pool.own(
        dataTexture(
          buildTorchDirections(
            level.torchLight,
            level.wallTorches,
            level.chandelierLight,
            level.chandeliers,
          ),
          level.torchLight.columns,
          level.torchLight.rows,
          RGBAFormat,
        ),
      ),
    };
    this.chunks = this.buildWalls(grid);
    this.locks = this.buildLocks(grid);
    this.chests = this.buildChests();
    this.item = new Mesh(art.items.map, this.crafted({ GLOWING: '' }));
    this.item.visible = false;
    this.scene.add(this.item);
    // The stairways pass through the floor of every floor but the lowest,
    // and through the ceiling of every one but the highest.
    this.buildSlabs(index < count - 1 ? stairs : [], index > 0 ? stairs : []);
    this.buildPortal();
    this.buildChandeliers();
    this.buildFlames();
  }

  /** A material lit by the lights of this floor. */
  private lit(
    vertexShader: string,
    fragmentShader: string,
    uniforms: Record<string, IUniform>,
    defines: Record<string, string> = {},
  ): ShaderMaterial {
    return this.pool.own(
      new ShaderMaterial({
        uniforms: { ...this.lighting, ...uniforms },
        vertexShader,
        fragmentShader,
        defines,
      }),
    );
  }

  /** The material of the chests, the items in them and the locks. */
  private crafted(
    defines: Record<string, string> = {},
    uniforms: Record<string, IUniform> = {},
  ): ShaderMaterial {
    return this.lit(
      CRAFTED_VERTEX,
      CRAFTED_FRAGMENT,
      {
        uItemArt: { value: this.art.itemArt },
        uTorchDirection: this.torchDirection,
        ...uniforms,
      },
      defines,
    );
  }

  private add(geometry: BufferGeometry, material: ShaderMaterial): Mesh {
    const mesh = new Mesh(this.pool.own(geometry), material);
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    return mesh;
  }

  /** Adds what there is of a geometry to the meshes of a chunk. */
  private addTo(
    meshes: Mesh[],
    geometry: BufferGeometry,
    material: ShaderMaterial,
  ): void {
    if (isEmptyGeometry(geometry)) {
      geometry.dispose();
    } else {
      meshes.push(this.add(geometry, material));
    }
  }

  /**
   * The walls and what is fixed to them, chunk by chunk: bricks, mortar,
   * bars, the bodies of the wall torches and cobwebs.
   */
  private buildWalls(grid: ChunkGrid): ChunkMeshes[] {
    const { art, level } = this;
    const { maze, map, decor, palette, wallTorches, secrets } = level;
    const wallUniforms = {
      uTorchDirection: this.torchDirection,
      uWallColor: { value: colorVector(palette.wall) },
      uDecals: { value: art.decals },
      uCracks: { value: art.cracks },
      uDecalColor: { value: art.decalColors },
      uDecalDraw: { value: art.decalDraw },
    };
    const mortarMaterial = this.lit(WALL_VERTEX, WALL_FRAGMENT, wallUniforms, {
      MORTAR: '',
    });
    const brickMaterial = this.lit(BRICK_VERTEX, WALL_FRAGMENT, {
      ...wallUniforms,
      uSecretOpen: { value: this.secretOpen },
    });
    // The bricks and stones around openings.
    const stoneMaterial = this.lit(BRICK_VERTEX, WALL_FRAGMENT, wallUniforms, {
      WHOLE: '',
    });
    const barMaterial = this.lit(
      SOLID_VERTEX,
      SOLID_FRAGMENT,
      { uUnlocked: { value: this.unlocked } },
      { BARS: '' },
    );
    const torchMaterial = this.lit(
      SOLID_VERTEX,
      SOLID_FRAGMENT,
      {},
      { NEAR_CLIP: '' },
    );
    // Drawn after the walls they hang in front of, and blended over them.
    const cobwebMaterial = this.lit(COBWEB_VERTEX, COBWEB_FRAGMENT, {
      uCobwebs: { value: art.cobwebs },
      uTorchDirection: this.torchDirection,
      uTorchSway: art.torchSway,
      uFlameSway: art.flameSway,
    });
    cobwebMaterial.transparent = true;
    cobwebMaterial.depthWrite = false;
    cobwebMaterial.side = DoubleSide;

    const work = layBricks(maze, map, decor, secrets);
    const chunks: ChunkMeshes[] = [];
    for (let chunk = 0; chunk < grid.columns * grid.rows; chunk++) {
      const { x, z } = chunkCenter(grid, chunk);
      const region = chunkRegion(grid, map, chunk);
      const meshes: ChunkMeshes = {
        chunk,
        center: new Vector3(x, EYE_HEIGHT, z),
        distance: 0,
        bricks: [],
        solids: [],
        cobwebs: [],
      };
      chunks.push(meshes);
      this.addTo(
        meshes.solids,
        buildWallGeometry(maze, map, decor, work, region),
        mortarMaterial,
      );
      this.addTo(
        meshes.solids,
        buildBarGeometry(maze, map, decor, region),
        barMaterial,
      );
      this.addTo(
        meshes.solids,
        buildTorchBodyGeometry(
          wallTorches.filter(
            (torch) => chunkOfCell(grid, torch.x, torch.y) === chunk,
          ),
        ),
        torchMaterial,
      );
      this.addTo(
        meshes.cobwebs,
        buildCobwebGeometry(maze, decor, region),
        cobwebMaterial,
      );
    }
    for (const block of buildBrickGeometries(map, work)) {
      const material = block.whole ? stoneMaterial : brickMaterial;
      chunks[block.chunk].bricks.push({
        detailed: this.add(block.detailed, material),
        plain: this.add(block.plain, material),
        sphere: block.detailed.boundingSphere ?? new Sphere(),
      });
    }
    return chunks;
  }

  /** The floor and the ceiling, with gaps for the stairways through each. */
  private buildSlabs(
    throughFloor: readonly Stairway[],
    throughCeiling: readonly Stairway[],
  ): void {
    const { maze, map, palette } = this.level;
    const slabUniforms = (color: Rgb): Record<string, IUniform> => ({
      uColor: { value: colorVector(color) },
      uTrailColor: { value: colorVector(palette.trail) },
      uVisited: { value: this.visitedTexture },
      uMazeSize: { value: new Vector2(maze.width, maze.height) },
    });
    this.add(
      buildSlabGeometry(map, 0, true, throughFloor),
      this.lit(SLAB_VERTEX, SLAB_FRAGMENT, slabUniforms(palette.floor), {
        FLOOR: '',
      }),
    ).renderOrder = SLAB_RENDER_ORDER;
    this.add(
      buildSlabGeometry(map, WALL_HEIGHT, false, throughCeiling),
      this.lit(SLAB_VERTEX, SLAB_FRAGMENT, slabUniforms(palette.ceiling)),
    ).renderOrder = SLAB_RENDER_ORDER;
  }

  private buildPortal(): void {
    const { maze } = this.level;
    if (!isPlaced(maze.exit)) {
      return;
    }
    this.add(
      buildPortalGeometry(maze),
      this.pool.own(
        new ShaderMaterial({
          uniforms: { uTime: this.art.time },
          vertexShader: PORTAL_VERTEX,
          fragmentShader: PORTAL_FRAGMENT,
        }),
      ),
    );
  }

  /**
   * The chandeliers of the whole floor are one mesh: there are few of
   * them, and each hangs over four cells, which may be in several chunks.
   */
  private buildChandeliers(): void {
    this.addTo(
      [],
      buildChandelierGeometry(this.level.chandeliers),
      this.lit(SOLID_VERTEX, SOLID_FRAGMENT, {}),
    );
  }

  /** A lock in the middle of each locked door, on both of its sides. */
  private buildLocks(grid: ChunkGrid): { group: Group; chunks: number[] }[] {
    const { maze, decor } = this.level;
    const material = this.crafted(
      { BARS: '' },
      { uUnlocked: { value: this.unlocked } },
    );
    const locks: { group: Group; chunks: number[] }[] = [];
    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        for (const dir of [East, South] as const) {
          if (
            !inBounds(maze, x + DX[dir], y + DY[dir]) ||
            !isLockedDoor(maze, decor, x, y, dir)
          ) {
            continue;
          }
          const group = new Group();
          const back = new Mesh(this.art.doorLock, material);
          back.rotation.y = HALF_TURN;
          group.add(new Mesh(this.art.doorLock, material), back);
          group.position.set(
            cellCenter(x) + (DX[dir] * PERIOD) / 2,
            DOOR_LOCK_HEIGHT,
            cellCenter(y) + (DY[dir] * PERIOD) / 2,
          );
          group.rotation.y = Math.atan2(DX[dir], DY[dir]);
          this.scene.add(group);
          locks.push({
            group,
            chunks: [
              chunkOfCell(grid, x, y),
              chunkOfCell(grid, x + DX[dir], y + DY[dir]),
            ],
          });
        }
      }
    }
    return locks;
  }

  /** The chests, each against the wall that faces the way in. */
  private buildChests(): { chest: Chest; group: Group; lid: Mesh }[] {
    const { art } = this;
    const material = this.crafted();
    return this.level.chests.map((chest) => {
      const group = new Group();
      const lid = new Mesh(art.chestLid, material);
      lid.position.set(0, CHEST_HEIGHT, -CHEST_DEPTH / 2);
      group.add(new Mesh(art.chestBody, material), lid);
      group.position.set(
        cellCenter(chest.x) - DX[chest.dir] * CHEST_SETBACK,
        0,
        cellCenter(chest.y) - DY[chest.dir] * CHEST_SETBACK,
      );
      group.rotation.y = Math.atan2(DX[chest.dir], DY[chest.dir]);
      this.scene.add(group);
      return { chest, group, lid };
    });
  }

  private buildFlames(): void {
    const flames = this.add(
      buildFlameGeometry(this.level.wallTorches, this.level.chandeliers),
      this.pool.own(
        new ShaderMaterial({
          uniforms: { uTime: this.art.time },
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

  /**
   * Shows the light from one kind of gem again, after it has changed
   * within `region`.
   */
  refreshGemLight(kind: GemKind, region: SampleRegion): void {
    const { level } = this;
    const [image, channel, textures] =
      kind === 'ruby'
        ? [this.rubyImage, CHANNEL_PACKED, [this.rubyTexture]]
        : [this.lightImage, CHANNEL_GEM, this.lightTextures];
    const changed = grown(region, image);
    writeLightChannel(image, channel, level.gemLight[kind], level.map, changed);
    const start = changed.column0 * LIGHT_CHANNELS;
    const count = (changed.column1 - changed.column0) * LIGHT_CHANNELS;
    const rowLength = image.columns * LIGHT_CHANNELS;
    for (const texture of textures) {
      // Only the rows that changed are sent to the graphics card again.
      for (let row = changed.row0; row < changed.row1; row++) {
        texture.addUpdateRange(row * rowLength + start, count);
      }
      texture.needsUpdate = true;
    }
  }

  /**
   * Shows the chunks that may be in view from `eye` and hides the rest,
   * and has them drawn from the nearest to the farthest, so that what is
   * hidden behind nearer walls is not worked out in full.
   */
  showChunks(eye: Vector3): void {
    for (const chunk of this.chunks) {
      chunk.distance = chunk.center.distanceTo(eye);
    }
    this.chunks.sort((a, b) => a.distance - b.distance);
    this.chunks.forEach((chunk, rank) => {
      const shown = this.seen[chunk.chunk] !== 0;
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
    for (const { group, chunks } of this.locks) {
      group.visible = chunks.some((chunk) => this.seen[chunk] !== 0);
    }
  }

  /**
   * Brings the picture of the cells walked on up to date: `visited` has 1
   * for each, and the cell of `arrival` is part-way there.
   */
  syncVisited(visited: Uint8Array, arrival: Arrival | null): void {
    const texels = this.visitedTexture.image.data as Uint8Array;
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
      this.visitedTexture.needsUpdate = true;
    }
  }

  /** Whether a cell is part of a stairway, and so is on both floors. */
  isShaft(cell: number): boolean {
    const { maze } = this.level;
    return isShaft(maze, cell % maze.width, Math.floor(cell / maze.width));
  }

  /**
   * Fades away the panel of each secret door the player has been through;
   * `seconds` is the time since the frame before.
   */
  syncSecrets(doors: readonly { found: boolean }[], seconds: number): void {
    doors.forEach((door, index) => {
      // Slot 0 is for the bricks of no door, and stays closed.
      const slot = index + 1;
      if (door.found && slot < SECRET_SLOTS && this.secretOpen[slot] < 1) {
        this.secretOpen[slot] = Math.min(
          1,
          this.secretOpen[slot] + seconds / SECRET_DOOR_SECONDS,
        );
      }
    });
  }

  /** Fades away the bars of each door that has been unlocked. */
  syncUnlocked(doors: readonly UnlockedDoor[], seconds: number): void {
    doors.slice(0, UNLOCKED_SLOTS).forEach(({ x, y, dir }, slot) => {
      const door = this.unlocked[slot];
      door.set(
        cellCenter(x) + (DX[dir] * PERIOD) / 2,
        cellCenter(y) + (DY[dir] * PERIOD) / 2,
        Math.min(1, door.z + seconds / UNLOCK_SECONDS),
      );
    });
  }

  /** Opens the chests, and shows what comes out of the one being opened. */
  syncChests(opening: ChestOpening | null): void {
    const { grid } = this.sight;
    this.item.visible = false;
    for (const { chest, group, lid } of this.chests) {
      group.visible = this.seen[chunkOfCell(grid, chest.x, chest.y)] !== 0;
      const isOpening = opening?.chest === chest;
      const progress = isOpening ? opening.progress : chest.opened ? 1 : 0;
      lid.rotation.x = -LID_TURN * lidOpening(progress);
      if (isOpening) {
        const { rise, size } = itemRise(progress);
        this.item.visible = size > 0;
        this.item.geometry = this.art.items[chest.item];
        this.item.scale.setScalar(size);
        this.item.position.set(
          group.position.x,
          ITEM_BOTTOM + (EYE_HEIGHT - ITEM_BOTTOM) * rise,
          group.position.z,
        );
        // It turns once on its way, and ends with its face to the player.
        this.item.rotation.y = group.rotation.y + (1 - rise) * FULL_TURN;
      }
    }
  }

  /** Adds and removes gem meshes to match the frame, and animates them. */
  syncGems(
    { gems, rubies }: Record<'gems' | 'rubies', ReadonlySet<number>>,
    time: number,
  ): void {
    const { width } = this.level.maze;
    const { grid } = this.sight;
    for (const [cell, mesh] of this.gems) {
      if (!gems.has(cell)) {
        this.scene.remove(mesh);
        this.gems.delete(cell);
      }
    }
    for (const cell of gems) {
      let mesh = this.gems.get(cell);
      if (mesh === undefined) {
        mesh = new Mesh(
          this.art.gemGeometry,
          this.gemMaterials[rubies.has(cell) ? 'ruby' : 'sapphire'],
        );
        mesh.scale.set(1, GEM_STRETCH, 1);
        mesh.position.x = cellCenter(cell % width);
        mesh.position.z = cellCenter(Math.floor(cell / width));
        this.gems.set(cell, mesh);
        this.scene.add(mesh);
      }
      mesh.visible =
        this.seen[chunkOfCell(grid, cell % width, Math.floor(cell / width))] !==
        0;
      // The cell index gives each gem its own phase.
      mesh.position.y =
        GEM_HEIGHT - GEM_BOB * Math.sin(time * GEM_BOB_RATE + cell);
      mesh.rotation.y = time * GEM_SPIN_RATE + cell;
    }
  }

  dispose(): void {
    this.scene.clear();
    this.gems.clear();
    this.pool.dispose();
  }
}

function shaded(color: Rgb, by: number): Rgb {
  return [color[0] * by, color[1] * by, color[2] * by];
}

/**
 * The stairways, drawn in the coordinates of the lowest floor and lit as
 * that floor is. What it is built of goes into `pool`.
 */
export function buildStairScene(
  stairs: readonly Stairway[],
  lowest: FloorScene,
  pool: ResourcePool,
): Scene {
  const scene = new Scene();
  if (stairs.length === 0) {
    return scene;
  }
  const { palette, maze } = lowest.level;
  const { bricks, mortar, ceilings } = buildStairGeometries(stairs);
  const plain = (color: Rgb): ShaderMaterial =>
    new ShaderMaterial({
      uniforms: {
        ...lowest.lighting,
        uColor: { value: colorVector(color) },
      },
      vertexShader: SLAB_VERTEX,
      fragmentShader: SLAB_FRAGMENT,
    });
  // The steps are of the color of the floor, and take the color of the
  // trail as the floor does: a stairway is walked on both floors.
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
    [mortar, plain(shaded(palette.floor, STEP_MORTAR_SHADE))],
    [bricks, stepMaterial],
    [ceilings, plain(palette.ceiling)],
  ] as const) {
    const mesh = new Mesh(pool.own(geometry), pool.own(material));
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
  return scene;
}
