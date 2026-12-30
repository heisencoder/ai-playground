import { keyCount } from './chests';
import { maxSecretDoors } from './secretdoors';
import { MAX_SIZE } from './settings';
import { EXIT_COLOR, unitColor } from './palette';
import { DECAL_COUNT, EDGE_FADE } from './decals';
import {
  EXIT_DOOR_STYLE,
  MATERIAL_STONE,
  MATERIAL_TIMBER,
  openingShape,
} from './doorframe';
import { FOG_END, FOG_START } from './falloff';
import {
  FIRE_WAVES,
  PEAK_FLICKER,
  TORCH_PEAK,
  TORCH_SHOULDER,
} from './torchlight';
import { BRICK_CHAMFER, CORE_INSET, FACE_JITTER } from './bricks';
import { BRICK_SPAN, MORTAR_WIDTH } from './textures';
import { TORCH_DIRECTION_RANGE } from './walltorch';
import { COBWEB_SHADOW_TORCH, MORTAR_BRIGHTNESS } from './mazegeometry';
import { CELL_SIZE, PERIOD, WALL_THICKNESS } from './world';

/** GLSL float literal. */
function f(value: number): string {
  return Number.isInteger(value) ? `${value}.0` : String(value);
}

function vec3(values: readonly number[]): string {
  return `vec3(${values.map(f).join(', ')})`;
}

/** Color of wall-torch light, as a multiplier on the surface color. */
const WALL_TORCH_TINT = [1.15, 0.8, 0.45];
/** How much of the wall-torch light is lost where the player's is at full. */
const WALL_TORCH_OVERLAP = 0.6;
/** Color of gem light at the gem, as a multiplier on the surface color. */
const SAPPHIRE_LIGHT_TINT = [0.2, 0.42, 0.78];
const RUBY_LIGHT_TINT = [1.1, 0.14, 0.2];
/** Color of glowing-moss light, as a multiplier on the surface color. */
const MOSS_LIGHT_TINT = [0.58, 0.55, 0.19];
/**
 * The least light on glowing moss, as a multiplier on its color: what it
 * shows in the dark. Other light does not add to it; it takes over once
 * it is brighter.
 */
const MOSS_GLOW = [1.2, 1.2, 0.7];
const EXIT_GLOW = unitColor(EXIT_COLOR);
const FLAME_COLOR = unitColor([255, 160, 50]);
const FLAME_CORE = unitColor([255, 244, 180]);
const FLAME_TIP = unitColor([226, 78, 28]);
/** Share of the torch light that reaches a surface seen edge-on. */
const GRAZING_LIGHT = 0.68;
/** How far off a surface the light image is sampled, toward its front. */
const SURFACE_NUDGE = 0.02;
/** How soft the edge of the light thrown through an opening is. */
const LIGHT_EDGE = 0.04;
const CHECKER_SHADE = 0.78;
/** Floor tiles per maze cell along each axis. */
const FLOOR_TILES = 2;
const TRAIL_MIX = 0.3;
/** How much the tiles of the floor differ in shade. */
const TILE_SHADE_RANGE = 0.12;
/** The stones of openings are the wall color pulled this far to gray. */
const STONE_COLOR = unitColor([168, 164, 158]);
const STONE_MIX = 0.45;
const TIMBER_COLOR = unitColor([124, 86, 52]);
/** How strongly the tilt of a surface changes wall-torch light on it. */
const RELIEF_CONTRAST = 1.1;
/** Share of the wall-torch light lost in mortar wholly in shadow. */
const SHADOW_STRENGTH = 0.8;
/** Share of the light a cobweb's shadow takes away. */
const COBWEB_SHADOW = 0.6;
/** Farthest a cobweb's shadow falls from the web, in world units. */
const COBWEB_SHADOW_REACH = 0.22;
/** Gap between a cobweb's shadow and the wall it lies on. */
const COBWEB_SHADOW_GAP = 0.003;
/** Values of uDecalDraw for decals that are not cracks. */
export const DECAL_PAINTED = -1;
export const DECAL_GROWN = -2;
/** How thickly moss grows on the bricks it takes to least. */
const MOSS_SPARSE = 0.25;
/** Color of moss in the mortar, as a multiplier on its color on brick. */
const MOSS_MORTAR_TINT = [0.62, 0.74, 0.5];
const COBWEB_COLOR = [0.8, 0.8, 0.83];
const COBWEB_OPACITY = 0.8;
/** Flame size in world units; the quad around it leaves room for the glow. */
const FLAME_HEIGHT = 0.15;
const FLAME_HALF_WIDTH = 0.042;
const FLAME_QUAD_HALF_WIDTH = 0.2;
const FLAME_QUAD_BELOW = 0.12;
const FLAME_QUAD_ABOVE = 0.34;

/** Passes the world position and normal of each vertex to the fragments. */
const WORLD_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  void passWorld() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/**
 * Lighting shared by every lit surface. The player's torch is worked out
 * per pixel from the distance to the camera; the fixed lights come from the
 * light image, blended between its samples.
 */
const LIGHTING_GLSL = /* glsl */ `
  uniform sampler2D uLight;
  /** The heights between which each fixed light reaches: see LightMap. */
  uniform sampler2D uLightLow;
  uniform sampler2D uLightHigh;
  /** Light of the chandeliers, and the heights it reaches: packLight. */
  uniform sampler2D uChandelierLight;
  /** Light of the rubies, packed the same way. */
  uniform sampler2D uRubyLight;
  uniform vec2 uLightSize;
  uniform vec3 uEye;
  /** Where the player holds the torch, and how strong it is. */
  uniform vec3 uTorchPosition;
  uniform float uTorchIntensity;
  uniform float uTorchFlicker;
  /** Flicker of the wall torches and pulse of the glowing moss. */
  uniform vec2 uPulse;
  /** Where along x the middle of the exit portal is. */
  uniform float uPortalX;
  varying vec3 vWorld;
  varying vec3 vNormal;

  const vec3 EXIT_GLOW = ${vec3(EXIT_GLOW)};

  /**
   * Light from the player's torch: inverse-square with distance, eased
   * toward a peak where that passes 1, and swallowed by fog as it gets
   * weak. Matches torchBrightness in torchlight.ts.
   */
  float torchLight(vec3 normal) {
    vec3 toTorch = uTorchPosition - vWorld;
    float full = uTorchIntensity / max(dot(toTorch, toTorch), 0.0001);
    float raw = min(1.0, full);
    float clear = smoothstep(${f(FOG_END)}, ${f(FOG_START)}, raw);
    float over = 1.0 - pow(
      1.0 + (max(full, 1.0) - 1.0) / ${f((TORCH_PEAK - 1) * TORCH_SHOULDER)},
      ${f(-TORCH_SHOULDER)});
    // The flicker scales the light and leaves the fog where it is.
    float share = 1.0 - ${f(1 - PEAK_FLICKER)} * over;
    float steady = (raw + ${f(TORCH_PEAK - 1)} * over) * clear;
    float facing = max(0.0, dot(normal, normalize(toTorch)));
    return steady * (1.0 - (1.0 - uTorchFlicker) * share) *
      mix(${f(GRAZING_LIGHT)}, 1.0, facing);
  }

  /** Light at this pixel from an image that packLight made. */
  float packedLight(vec3 texel) {
    return texel.r *
      max(smoothstep(texel.g, texel.g + ${f(LIGHT_EDGE)}, vWorld.y),
        step(texel.g, 0.004)) *
      max(1.0 - smoothstep(texel.b - ${f(LIGHT_EDGE)}, texel.b, vWorld.y),
        step(0.996, texel.b));
  }

  /** Light of the rubies at this pixel, once fixedLights has run. */
  float rubyLight = 0.0;

  /**
   * Fixed lights at this pixel: wall torches or chandeliers (whichever is
   * brighter here), sapphires, moss and the exit. Sets rubyLight as well,
   * for which there is no room in the vector.
   */
  vec4 fixedLights(vec3 normal) {
    vec2 at = (vWorld.xz + normal.xz * ${f(SURFACE_NUDGE)}) / uLightSize;
    // Behind a doorway or a window a light reaches some heights only.
    vec4 low = texture2D(uLightLow, at);
    vec4 high = texture2D(uLightHigh, at);
    vec4 height = vec4(vWorld.y);
    // The edges are soft, except where the light reaches the floor or
    // the ceiling.
    vec4 reached =
      max(smoothstep(low, low + ${f(LIGHT_EDGE)}, height),
        step(low, vec4(0.004))) *
      max(1.0 - smoothstep(high - ${f(LIGHT_EDGE)}, high, height),
        step(vec4(0.996), high));
    vec4 light = texture2D(uLight, at) * reached;
    light.r = max(light.r, packedLight(texture2D(uChandelierLight, at).rgb));
    rubyLight = packedLight(texture2D(uRubyLight, at).rgb);
    return light;
  }

  /**
   * Light on the surface as a multiplier on its color. relief scales
   * the light of the wall torches, for surfaces that are not flat.
   */
  vec3 surfaceLight(vec4 fixedLight, float torch, float relief) {
    float warm = fixedLight.r * uPulse.x * relief *
      (1.0 - ${f(WALL_TORCH_OVERLAP)} * torch);
    return vec3(torch) +
      ${vec3(WALL_TORCH_TINT)} * warm +
      ${vec3(SAPPHIRE_LIGHT_TINT)} * fixedLight.g +
      ${vec3(RUBY_LIGHT_TINT)} * rubyLight +
      ${vec3(MOSS_LIGHT_TINT)} * fixedLight.b * uPulse.y;
  }

  vec3 surfaceLight(vec4 fixedLight, float torch) {
    return surfaceLight(fixedLight, torch, 1.0);
  }

  /**
   * The color as shown: kept within range without a shift of hue, and
   * with the bands broken up that slow gradients show in dark scenes.
   */
  vec3 dithered(vec3 color) {
    float noise = fract(
      sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    // Light past what a color can show fades the color toward white,
    // which keeps its hue; clipping each part would shift it.
    float peak = max(color.r, max(color.g, color.b));
    if (peak > 1.0) {
      float gray = min(1.0, dot(color, vec3(0.2126, 0.7152, 0.0722)));
      color = gray + (color - gray) * (1.0 - gray) / max(peak - gray, 0.0001);
    }
    return color + (noise - 0.5) / 255.0;
  }
`;

/** Finding the wall torch that lights a point. Needs LIGHTING_GLSL. */
const WALL_TORCH_GLSL = /* glsl */ `
  /** Which way the wall-torch light comes from; see buildTorchDirections. */
  uniform sampler2D uTorchDirection;

  /**
   * The direction from this point of a surface to the wall torch that
   * lights it, or nothing if none does.
   */
  vec3 wallTorchDirection(vec3 normal) {
    vec2 at = (vWorld.xz + normal.xz * ${f(SURFACE_NUDGE)}) / uLightSize;
    vec3 flame = texture2D(uTorchDirection, at).rgb;
    vec2 offset = (flame.rg * 2.0 - 1.0) * ${f(TORCH_DIRECTION_RANGE)};
    vec3 toLight = vec3(offset.x, flame.b - vWorld.y, offset.y);
    float range = length(toLight);
    return range < 0.001 ? vec3(0.0) : toLight / range;
  }
`;

const NOISE_GLSL = /* glsl */ `
  /**
   * A value in 0..1 that differs from point to point with no pattern.
   * It is built without sin(), whose rounding at large values shows up
   * as faint slanted stripes.
   */
  float hash(vec2 point) {
    vec3 mixed = fract(point.xyx * vec3(0.1031, 0.1030, 0.0973));
    mixed += dot(mixed, mixed.yzx + 33.33);
    return fract((mixed.x + mixed.y) * mixed.z);
  }

  /** Smooth noise in 0..1. */
  float noise(vec2 point) {
    vec2 cell = floor(point);
    vec2 part = fract(point);
    part = part * part * (3.0 - 2.0 * part);
    return mix(
      mix(hash(cell), hash(cell + vec2(1.0, 0.0)), part.x),
      mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), part.x),
      part.y);
  }

  /**
   * Fine grain in 0..1: two layers of noise of different sizes, one of
   * them turned, so that the grid of neither shows.
   */
  float grain(vec2 point) {
    vec2 askew =
      vec2(0.8 * point.x - 0.6 * point.y, 0.6 * point.x + 0.8 * point.y);
    return 0.5 * (noise(askew) + noise(point * 0.73 + 31.7));
  }
`;

/** The grain of wood. Needs NOISE_GLSL. */
const TIMBER_GLSL = /* glsl */ `
  /**
   * Brightness of timber at a place along and across its grain, which
   * runs along it and wanders a little. own and shade tell one piece from
   * the next, and clear is how much of the finest grain shows.
   */
  float timberLevel(vec2 at, vec2 own, float shade, float clear) {
    float wander = noise(vec2(at.x * 5.0, at.y * 30.0) + own);
    float rings = at.y * 150.0 + wander * 5.0 + shade * 20.0;
    float grain = 0.5 + 0.5 * sin(rings * 6.2831853) * clear;
    float fine = noise(vec2(at.x * 30.0, at.y * 700.0) + own);
    float streak = noise(vec2(at.x * 3.0, at.y * 90.0) - own);
    return (0.8 + 0.2 * shade) *
      (0.66 + 0.2 * grain + 0.12 * mix(0.5, fine, clear) + 0.16 * streak);
  }
`;

/** Drops the fragments of what has faded away by a share, 0..1. */
const fadeAway = (by: string): string => /* glsl */ `
  float grainOfIt = fract(52.9829189 *
    fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (grainOfIt < ${by}) {
    discard;
  }
`;

/** The mortar between the bricks: see buildWallGeometry. */
export const WALL_VERTEX = /* glsl */ `
  attribute vec2 decalUv;
  attribute float decal;
  varying vec2 vUv;
  varying vec2 vDecalUv;
  varying float vDecal;
  varying vec3 vTone;
  varying vec3 vMain;
  ${WORLD_VERTEX}
  void main() {
    vUv = uv;
    vDecalUv = decalUv;
    vDecal = decal;
    vTone = vec3(0.0);
    vMain = normal;
    passWorld();
  }
`;

/**
 * The length of `uSecretOpen`: one for no door, and one for each secret
 * door a floor may have on the largest board.
 */
export const SECRET_SLOTS = maxSecretDoors(MAX_SIZE) + 1;
/** Share of its brightness a brick loses by being set back in its wall. */
const SECRET_DOOR_SHADE = 0.08;

/**
 * The bricks: every one is a copy of the same unit brick, placed and
 * sized by its own attributes. See buildBrickGeometries. Define WHOLE for
 * the bricks and stones around openings, which may be turned in the
 * plane of their wall and tapered.
 */
export const BRICK_VERTEX = /* glsl */ `
  attribute vec3 bevel;
  attribute vec3 box;
  attribute vec3 size;
  attribute vec4 wall;
  attribute vec3 tone;
  varying vec2 vUv;
  varying vec2 vDecalUv;
  varying float vDecal;
  varying vec3 vTone;
  /** 1 for a brick set back in its wall as part of a secret door. */
  varying float vSunk;
  /** How far open its secret door is, and 1 for the mortar behind one. */
  varying float vOpen;
  varying float vPlug;
  varying vec3 vMain;
  varying vec3 vWorld;
  varying vec3 vNormal;
  #ifdef WHOLE
    /** Cosine and sine of its turn, its material and its taper. */
    attribute vec4 stone;
    /** How far the top of each end is along from its bottom. */
    attribute vec2 lean;
    /** Place on the stone, along and across it, and its material. */
    varying vec3 vStone;

    /**
     * A direction of the stone (x along it, y up it, z through the wall)
     * as one of the world.
     */
    vec3 turned(vec3 own, bool alongX) {
      vec2 inWall = vec2(
        stone.x * own.x - stone.y * own.y, stone.y * own.x + stone.x * own.y);
      return alongX
        ? vec3(inWall.x, inWall.y, own.z)
        : vec3(-own.z, inWall.y, inWall.x);
    }
  #else
    /**
     * The number of the secret door that takes it away, or 0; how far it
     * is set back in its wall; and 1 for mortar behind a door's panel.
     */
    attribute vec3 secret;
    /** How far open each secret door is, 0..1; number 0 is no door. */
    uniform float uSecretOpen[${SECRET_SLOTS}];
  #endif
  void main() {
    bool alongX = wall.x < 0.5;
    #ifdef WHOLE
      vSunk = 0.0;
      vOpen = 0.0;
      vPlug = 0.0;
      vec3 lengths = alongX ? size : size.zyx;
      vec3 own = position * (lengths - bevel * ${f(BRICK_CHAMFER)});
      own.x *= 1.0 + stone.w * position.y;
      own.x +=
        mix(lean.x, lean.y, position.x * 0.5 + 0.5) * position.y * 0.5;
      vec3 local = turned(own, alongX);
      vNormal = turned(normal, alongX);
      // The face this surface is, or is the slanted edge of: a face in
      // the face of the wall first.
      vec3 face = turned(
        abs(normal.z) > 0.1 ? vec3(0.0, 0.0, sign(normal.z)) :
        abs(normal.y) > 0.1 ? vec3(0.0, sign(normal.y), 0.0) :
        vec3(sign(normal.x), 0.0, 0.0), alongX);
      // The depth is mixed in, so that the faces inside an opening are
      // not streaked.
      vStone = vec3(own.xy + own.z * vec2(0.6, 0.8), stone.z);
    #else
      // A brick of the panel of a secret door is set back in the wall on
      // both of its faces.
      vOpen = uSecretOpen[int(secret.x + 0.5)];
      vPlug = secret.z;
      vSunk = step(1e-6, secret.y);
      vec3 sunk = size;
      if (alongX) {
        sunk.z -= secret.y;
      } else {
        sunk.x -= secret.y;
      }
      vec3 local = position * (sunk - bevel * ${f(BRICK_CHAMFER)}) *
        step(vOpen, 0.999);
      vNormal = normal;
      // The face of the brick this surface is, or is the slanted edge
      // of. An upright slanted edge goes with the face that is in the
      // face of the wall.
      vec3 face = vec3(normal.x, 0.0, normal.z);
      if (abs(face.x) > 0.1 && abs(face.z) > 0.1) {
        if (alongX) {
          face.x = 0.0;
        } else {
          face.z = 0.0;
        }
      }
      face = normalize(face);
    #endif
    vec4 world = modelMatrix * vec4(box + local, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
    vMain = face;
    float along = alongX ? world.x : world.z;
    float outward = alongX ? face.z : face.x;
    // Only the faces in the faces of the wall carry its decals.
    bool faced = abs(outward) > 0.5 && wall.x < 1.5;
    float value = faced ? (outward > 0.0 ? wall.z : wall.w) : 0.0;
    float flip = step(127.5, value);
    float u = (along - wall.y) / ${f(CELL_SIZE)};
    vDecalUv = vec2(mix(u, 1.0 - u, flip), 1.0 - world.y);
    vDecal = value - 128.0 * flip;
    vUv = vec2(
      abs(face.z) > 0.5 ? world.x : world.z, 1.0 - world.y) -
      vec2(faced ? tone.z : 0.0, 0.0);
    #ifdef WHOLE
      vUv = vec2(along, 1.0 - world.y) + vStone.xy - own.xy;
    #endif
    vTone = tone;
  }
`;

/**
 * Bricks, and with MORTAR defined the mortar between them. Painted decals
 * are placed across one face of a cell's wall; cracks come from images
 * drawn over a plain bond, laid along the wall so that they follow its
 * bricks and mortar.
 */
/** How far past its doorway the portal reaches on each side. */
const PORTAL_GROWTH = 0.012;
/** The outline of the doorway of the exit, a little enlarged. */
const PORTAL_SHAPE = openingShape(EXIT_DOOR_STYLE);
const PORTAL_OFFSET = (PORTAL_SHAPE.offset ?? 0) * CELL_SIZE;
const PORTAL_HALF_WIDTH =
  ((PORTAL_SHAPE.right - PORTAL_SHAPE.left) / 2) * CELL_SIZE + PORTAL_GROWTH;

export const WALL_FRAGMENT = /* glsl */ `
  uniform sampler2DArray uDecals;
  uniform sampler2DArray uCracks;
  /** Color of each decal, and in alpha the light it gives off. */
  uniform vec4 uDecalColor[${DECAL_COUNT}];
  /**
   * How each decal is drawn: the number of its crack image, DECAL_PAINTED
   * for one painted flat on the wall, or DECAL_GROWN for moss.
   */
  uniform float uDecalDraw[${DECAL_COUNT}];
  uniform vec3 uWallColor;
  varying vec2 vUv;
  varying vec2 vDecalUv;
  varying float vDecal;
  varying vec3 vTone;
  #ifndef MORTAR
    varying float vSunk;
    varying float vOpen;
    varying float vPlug;
  #endif
  varying vec3 vMain;
  #ifdef WHOLE
    varying vec3 vStone;
  #endif
  ${LIGHTING_GLSL}
  ${WALL_TORCH_GLSL}
  ${NOISE_GLSL}
  ${TIMBER_GLSL}
  /** Whether this point is on the inside of the doorway of the exit. */
  float insidePortal() {
    // Its arch, as in archHeight: two arcs for a pointed one.
    float across = abs(vWorld.x - uPortalX) + ${f(PORTAL_OFFSET)};
    float up = max(0.0, vWorld.y - ${f(PORTAL_SHAPE.spring)});
    return 1.0 - step(${f(PORTAL_HALF_WIDTH + PORTAL_OFFSET)}, length(vec2(across, up)));
  }

  void main() {
    vec3 normal = normalize(vNormal);
    vec3 face = normalize(vMain);
    #ifdef MORTAR
      float mortar = 1.0;
      float taken = 1.0;
      float level = ${f(MORTAR_BRIGHTNESS)} *
        (0.8 + 0.25 * noise(vUv * 90.0) + 0.15 * grain(vUv * 400.0));
    #else
      float mortar = 0.0;
      float taken = vTone.y;
      // Every brick has its own shade and its own mottling.
      vec2 own = vec2(vTone.x * 53.0, vTone.y * 29.0);
      float level = (0.7 + 0.3 * vTone.x) * (0.84 +
        0.12 * noise(vUv * 36.0 + own) +
        0.12 * grain(vUv * 260.0 + own));
      // A brick set back in its wall catches less light.
      level *= 1.0 - ${f(SECRET_DOOR_SHADE)} * vSunk;
      // The mortar behind the panel of a secret door.
      mortar = vPlug;
      level = mix(level, ${f(MORTAR_BRIGHTNESS)}, vPlug);
      // The panel of a door that is opening fades away grain by grain.
      if (vOpen > 0.0) {
        ${fadeAway('vOpen')}
      }
    #endif
    vec3 color = uWallColor * level;
    #ifdef WHOLE
      if (vStone.z > ${f(MATERIAL_TIMBER - 0.5)}) {
        level = timberLevel(vStone.xy, own, vTone.x, 1.0);
        color = ${vec3(TIMBER_COLOR)} * level;
      } else if (vStone.z > ${f(MATERIAL_STONE - 0.5)}) {
        // Dressed stone: grayer than the bricks, and finely speckled.
        level = (0.82 + 0.18 * vTone.x) * (0.8 +
          0.12 * noise(vStone.xy * 18.0 + own) +
          0.1 * noise(vStone.xy * 70.0 - own) +
          0.1 * grain(vStone.xy * 320.0 + own.yx));
        color = mix(
          uWallColor, ${vec3(STONE_COLOR)}, ${f(STONE_MIX)}) * level;
      }
    #endif
    // A brick that runs on into a corner post is bare there.
    bool bare = vDecalUv.x < 0.0 || vDecalUv.x > 1.0;
    int kind = bare ? 0 : int(vDecal + 0.5);
    float draw = uDecalDraw[kind];
    vec4 decal = uDecalColor[kind];
    float painted = texture(uDecals, vec3(vDecalUv, float(kind))).r;
    float cracked = texture(
      uCracks, vec3(vUv.x / ${f(BRICK_SPAN)}, vUv.y, max(draw, 0.0))).r;
    vec3 emitted = vec3(0.0);
    float glowing = 0.0;
    if (draw >= 0.0) {
      // Cracks stop short of the ends of the wall face.
      float ends = smoothstep(
        0.0, ${f(EDGE_FADE)}, min(vDecalUv.x, 1.0 - vDecalUv.x));
      color = mix(color, decal.rgb, cracked * ends);
    } else if (kind > 0) {
      float cover = painted;
      vec3 tint = decal.rgb * (0.6 + 0.4 * level);
      if (draw < ${f(DECAL_GROWN + 0.5)}) {
        // Moss takes to each brick differently, thick on some and thin on
        // others, so that a patch breaks up along the joints. In the
        // mortar it grows thick and darker.
        float density = mix(mix(${f(MOSS_SPARSE)}, 1.0, taken), 1.0, mortar);
        // Where it is thin it grows in tufts, not as an even film.
        float tufts = 0.6 * noise(vUv * 55.0) + 0.4 * noise(vUv * 160.0);
        cover *= smoothstep(-0.12, 0.12, tufts - (1.0 - density) * 0.85);
        tint = decal.rgb * mix(
          vec3(0.82 + 0.18 * level), ${vec3(MOSS_MORTAR_TINT)}, mortar);
      }
      color = mix(color, tint, cover);
      glowing = cover * decal.a;
      emitted = ${vec3(MOSS_GLOW)} * (glowing * uPulse.y);
    }
    vec4 fixedLight = fixedLights(face);
    // Glowing moss is not lit by its own light; its glow stands for that.
    fixedLight.b *= 1.0 - glowing;
    float relief = 1.0;
    if (fixedLight.r > 0.002) {
      vec3 toLight = wallTorchDirection(face);
      float direct = dot(face, toLight);
      if (direct > 0.02) {
        #ifdef MORTAR
          // The bricks stand out from the mortar and shade it: all of it
          // when the light comes low along the wall.
          float run = sqrt(max(1.0 - direct * direct, 0.0001));
          relief = 1.0 - ${f(SHADOW_STRENGTH)} * clamp(
            ${f(CORE_INSET - FACE_JITTER / 2)} * run /
              (direct * ${f(MORTAR_WIDTH)}), 0.0, 1.0);
        #else
          // Brighter where the surface is turned toward the torch, and
          // darker where it is turned away.
          relief = clamp(1.0 + ${f(RELIEF_CONTRAST)} *
            (dot(normal, toLight) - direct), 0.3, 1.7);
        #endif
      }
    }
    vec3 lit = max(
      surfaceLight(fixedLight, torchLight(normal), relief), emitted);
    // The portal stands in the outer wall and shines out of it, so it
    // does not light the face of that wall or of the stones around it.
    // It does light the inside of its own doorway.
    float glow = fixedLight.a * max(
      step(${f(WALL_THICKNESS + FACE_JITTER * 2)}, vWorld.z),
      (1.0 - step(0.5, vMain.z)) * insidePortal());
    gl_FragColor = vec4(
      dithered(color * lit + EXIT_GLOW * level * glow), 1.0);
  }
`;

/** Define STEPS for the bricks of the stairs, which have `brick`. */
export const SLAB_VERTEX = /* glsl */ `
  ${WORLD_VERTEX}
  #ifdef STEPS
    attribute vec2 brick;
    varying vec2 vBrick;
  #endif
  void main() {
    #ifdef STEPS
      vBrick = brick;
    #endif
    passWorld();
  }
`;

/** Same as SLAB_VERTEX: the gems have no attributes of their own. */
const PLAIN_VERTEX = /* glsl */ `
  ${WORLD_VERTEX}
  void main() {
    passWorld();
  }
`;

/**
 * Floor and ceiling, mottled and grainy as the bricks of the walls are.
 * Define FLOOR for the checkered floor with its trail, STEPS for the
 * bricks of the stairs.
 */
export const SLAB_FRAGMENT = /* glsl */ `
  #ifdef STEPS
    varying vec2 vBrick;
  #endif
  uniform vec3 uColor;
  uniform vec3 uTrailColor;
  uniform sampler2D uVisited;
  uniform vec2 uMazeSize;
  ${LIGHTING_GLSL}
  ${NOISE_GLSL}
  void main() {
    vec3 normal = normalize(vNormal);
    vec3 color = uColor;
    // Where the mottling of this tile or brick starts, so that no two
    // look the same.
    vec2 own = vec2(0.0);
    #if defined(FLOOR) || defined(STEPS)
      // A cell's floor runs to the middle of the walls around it.
      vec2 cell = floor(
        (vWorld.xz - ${f(WALL_THICKNESS / 2)}) / ${f(PERIOD)});
      float visited = texture2D(uVisited, (cell + 0.5) / uMazeSize).r;
      #ifdef STEPS
        // Each brick has its own shade; only those walked on change color.
        visited *= vBrick.y;
        color *= vBrick.x;
        own = vec2(vBrick.x * 530.0, vBrick.x * 290.0);
      #endif
      color = mix(color, uTrailColor, ${f(TRAIL_MIX)} * visited);
    #endif
    #ifdef FLOOR
      // A checkerboard whose edges are softened over one pixel, so that it
      // does not shimmer in the distance.
      // Measured from the middle of a cell, so that tiles meet there and
      // under the middle of every wall.
      vec2 tile = (vWorld.xz - ${f(WALL_THICKNESS + CELL_SIZE / 2)}) *
        ${f(FLOOR_TILES / PERIOD)};
      vec2 wave = 2.0 * abs(fract(tile * 0.5 - 0.25) - 0.5);
      vec2 width = max(fwidth(tile), 0.0001);
      vec2 even = smoothstep(0.5 - width, 0.5 + width, wave);
      float light = even.x * even.y + (1.0 - even.x) * (1.0 - even.y);
      color *= mix(${f(CHECKER_SHADE)}, 1.0, light);
      // Every tile has its own shade as well.
      vec2 which = floor(tile);
      own = which * vec2(5.3, 2.9);
      color *= ${f(1 - TILE_SHADE_RANGE)} +
        ${f(TILE_SHADE_RANGE)} * hash(which + 0.5);
    #endif
    // Mottled and grainy, as the bricks of the walls are: measured across
    // the surface, whichever way it faces.
    vec3 facing = abs(normal);
    vec2 across = facing.y > 0.5
      ? vWorld.xz
      : (facing.x > facing.z ? vWorld.zy : vWorld.xy);
    color *= 0.84 +
      0.12 * noise(across * 36.0 + own) +
      0.12 * grain(across * 260.0 + own);
    vec4 fixedLight = fixedLights(normal);
    vec3 lit = surfaceLight(fixedLight, torchLight(normal));
    gl_FragColor = vec4(
      dithered(color * lit + EXIT_GLOW * fixedLight.a), 1.0);
  }
`;

/**
 * Hides a whole wall torch that is nearer the camera than this. The camera
 * sits behind the player, almost against the wall at the player's back, so
 * a torch on that wall would otherwise be drawn in front of the view.
 */
const TORCH_NEAR_CLIP = 0.15;

/** GLSL that moves the vertex off screen when `at` is too near the camera. */
function nearClip(at: string): string {
  return /* glsl */ `
    if (-(viewMatrix * vec4(${at}, 1.0)).z < ${f(TORCH_NEAR_CLIP)}) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }
  `;
}

/**
 * Torch bodies and chandeliers: surfaces of one flat
 * color. Define NEAR_CLIP for torches, which have a `pivot` attribute.
 */
export const SOLID_VERTEX = /* glsl */ `
  attribute vec3 color;
  #ifdef NEAR_CLIP
    attribute vec3 pivot;
  #endif
  varying vec3 vColor;
  ${WORLD_VERTEX}
  void main() {
    vColor = color;
    passWorld();
    #ifdef NEAR_CLIP
      ${nearClip('pivot')}
    #endif
  }
`;

/** The most locked doors of a floor that can be opened: one for each key. */
export const UNLOCKED_SLOTS = keyCount(MAX_SIZE);
/** The bars this close to the middle of a door are those of that door. */
const DOOR_BARS_REACH = 0.45;

/**
 * Fading what closes a door away as it is unlocked. Define BARS for it.
 * Needs LIGHTING_GLSL.
 */
const UNLOCKED_GLSL = /* glsl */ `
  #ifdef BARS
    /** Where the middle of each unlocked door is, and how far open it is. */
    uniform vec3 uUnlocked[${UNLOCKED_SLOTS}];
  #endif
  void fadeUnlocked() {
    #ifdef BARS
      for (int slot = 0; slot < ${UNLOCKED_SLOTS}; slot++) {
        vec3 door = uUnlocked[slot];
        if (door.z > 0.0 &&
            distance(vWorld.xz, door.xy) < ${f(DOOR_BARS_REACH)}) {
          ${fadeAway('door.z')}
        }
      }
    #endif
  }
`;

export const SOLID_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  ${LIGHTING_GLSL}
  void main() {
    vec3 normal = normalize(vNormal);
    vec4 fixedLight = fixedLights(normal);
    vec3 lit = surfaceLight(fixedLight, torchLight(normal));
    // They take the portal's glow by how light they are.
    float level = dot(vColor, vec3(0.5));
    gl_FragColor = vec4(
      dithered(vColor * lit + EXIT_GLOW * fixedLight.a * level), 1.0);
  }
`;

/** The chests and the items in them: see craft.ts for the attributes. */
export const CRAFTED_VERTEX = /* glsl */ `
  attribute vec3 color;
  attribute vec4 grain;
  attribute vec3 paint;
  varying vec3 vColor;
  varying vec4 vGrain;
  varying vec3 vPaint;
  ${WORLD_VERTEX}
  void main() {
    vColor = color;
    vGrain = grain;
    vPaint = paint;
    passWorld();
  }
`;

/**
 * Timber like that of the doorways, forged iron, brass, parchment, the dial
 * of a compass and enamel. Define GLOWING for the items, which can be seen
 * without any light, and BARS for the bars of doors and windows and the
 * locks of doors, which fade away from doors that are unlocked.
 */
export const CRAFTED_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  /** Place along and across the grain, what tells pieces apart, material. */
  varying vec4 vGrain;
  /** Place on a picture, and its number, or less than 0 for none. */
  varying vec3 vPaint;
  /** Dark and red ink of each picture: see itemart.ts. */
  uniform sampler2DArray uItemArt;
  ${LIGHTING_GLSL}
  ${UNLOCKED_GLSL}
  ${WALL_TORCH_GLSL}
  ${NOISE_GLSL}
  ${TIMBER_GLSL}

  /** The normal of a surface with bumps of this height, in world units. */
  vec3 bumped(vec3 normal, float height) {
    vec3 alongX = dFdx(vWorld);
    vec3 alongY = dFdy(vWorld);
    vec3 acrossX = cross(alongY, normal);
    vec3 acrossY = cross(normal, alongX);
    float area = dot(alongX, acrossX);
    vec3 slope =
      sign(area) * (dFdx(height) * acrossX + dFdy(height) * acrossY);
    return normalize(abs(area) * normal - slope);
  }

  /** What polished metal mirrors: a bright side, a dark floor, a glint. */
  float mirrored(vec3 way) {
    float sky = smoothstep(-0.5, 0.9, way.y);
    float band = exp(-pow((way.y - 0.25) * 5.0, 2.0));
    return 0.22 + 0.5 * sky + 0.45 * band;
  }

  void main() {
    fadeUnlocked();
    vec3 normal = normalize(vNormal);
    vec3 toEye = normalize(uEye - vWorld);
    int material = int(vGrain.w + 0.5);
    vec2 at = vGrain.xy;
    vec2 own = vec2(vGrain.z * 53.0, fract(vGrain.z * 7.3) * 29.0);
    // The finest detail fades out where a pixel covers too much of it.
    float pixel = max(length(dFdx(at)), length(dFdy(at)));
    float clear = 1.0 - smoothstep(0.0022, 0.0055, pixel);
    vec3 color = vColor;
    float height = 0.0;
    /** How much it shines, how sharply, and how much of a mirror it is. */
    float shine = 0.0;
    float gloss = 20.0;
    float mirror = 0.0;
    if (material == 0) {
      float level = timberLevel(at, own, fract(vGrain.z * 3.7), clear);
      // Worn and stained in places.
      float stain = noise(at * vec2(9.0, 26.0) + own.yx);
      color *= ${vec3(TIMBER_COLOR)} * level * (0.82 + 0.3 * stain);
      height = level * 0.0016 * clear;
      shine = 0.1;
      gloss = 14.0;
    } else if (material == 1) {
      // Beaten by a hammer, and rusty in places.
      vec2 spot = at * 95.0 + own;
      float beaten = noise(spot);
      float rust = smoothstep(0.52, 0.8,
        0.65 * noise(at * 38.0 - own) + 0.35 * noise(at * 210.0 + own));
      color *= mix(vec3(0.27, 0.265, 0.28), vec3(0.4, 0.2, 0.1), rust * 0.75) *
        (0.8 + 0.3 * beaten);
      height = beaten * 0.0022 * clear;
      shine = 0.55 * (1.0 - 0.8 * rust);
      gloss = 18.0;
      mirror = 0.45 * (1.0 - rust);
    } else if (material == 2) {
      // Darker where hands do not polish it, with fine scratches.
      float tarnish = smoothstep(0.35, 0.8,
        0.6 * noise(at * 55.0 + own) + 0.4 * noise(at * 190.0 - own));
      float scratch = noise(vec2(at.x * 90.0, at.y * 900.0) + own);
      color *= mix(vec3(0.86, 0.63, 0.27), vec3(0.43, 0.29, 0.12),
        tarnish * 0.7) * (0.92 + 0.12 * mix(0.5, scratch, clear));
      height = noise(at * 120.0 + own) * 0.0006 * clear;
      shine = 0.9 * (1.0 - 0.5 * tarnish);
      gloss = 42.0;
      mirror = 0.72;
    } else if (material == 3) {
      // Old and blotched, with fibers, and brown toward its frayed edges.
      float blotch = 0.6 * noise(at * 42.0 + own) + 0.4 * noise(at * 110.0);
      float fiber = noise(vec2(at.x * 160.0, at.y * 900.0));
      float speck = grain(at * 1100.0);
      float worn = 0.35 * blotch;
      if (vPaint.z > -0.9) {
        float edge = min(vPaint.x, 1.0 - vPaint.x);
        float frayed = 0.012 + 0.03 * noise(vec2(
          vPaint.y * 13.0 + step(0.5, vPaint.x) * 40.0, 3.5)) +
          0.012 * noise(vec2(vPaint.y * 60.0, vPaint.x > 0.5 ? 9.5 : 1.5));
        if (edge < frayed) {
          discard;
        }
        worn += 0.75 * (1.0 - smoothstep(0.0, 0.07, edge - frayed));
      }
      color *= mix(vec3(0.88, 0.77, 0.55), vec3(0.52, 0.34, 0.17), worn) *
        (0.88 + mix(0.1, 0.12 * fiber + 0.08 * speck, clear));
      height = (blotch * 0.0012 + fiber * 0.0001) * clear;
    } else if (material == 4) {
      float aged = noise(at * 45.0 + own);
      float rim = smoothstep(0.36, 0.5, length(vPaint.xy - 0.5));
      color *= mix(vec3(0.93, 0.88, 0.74), vec3(0.62, 0.48, 0.28),
        0.3 * aged + 0.5 * rim);
      // Under glass.
      shine = 0.5;
      gloss = 60.0;
    } else if (material == 6) {
      // Dull iron, mottled as finely as the bricks are. It goes by the
      // place in the maze, so that a lock and its bars are of a piece.
      vec2 spot = vec2(vWorld.x + vWorld.z, vWorld.y + 0.3 * vWorld.z);
      color *= vec3(0.25, 0.243, 0.262) * (0.72 +
        0.34 * noise(spot * 36.0) + 0.3 * grain(spot * 260.0));
      // Its sides fall off into the dark, which shows that it is round.
      color *= 0.55 + 0.55 * max(dot(normal, toEye), 0.0);
      shine = 0.16;
      gloss = 9.0;
    } else {
      shine = 0.8;
      gloss = 36.0;
      mirror = 0.2;
    }
    if (vPaint.z > -0.1) {
      float picture = floor(vPaint.z + 0.5) * 2.0;
      float ink = texture(uItemArt, vec3(vPaint.xy, picture)).r;
      float red = texture(uItemArt, vec3(vPaint.xy, picture + 1.0)).r;
      // The ink has soaked in unevenly.
      float soaked = 0.72 + 0.28 * noise(vPaint.xy * 60.0);
      color = mix(color, color * vec3(0.2, 0.13, 0.1), ink * soaked);
      color = mix(color, vec3(0.62, 0.08, 0.05), red * soaked);
    }

    vec3 face = normal;
    normal = bumped(normal, height);
    vec4 fixedLight = fixedLights(face);
    vec3 toTorch = normalize(uTorchPosition - vWorld);
    vec3 toLight = vec3(0.0);
    float relief = 1.0;
    if (fixedLight.r > 0.002) {
      toLight = wallTorchDirection(face);
      relief = clamp(1.0 + ${f(RELIEF_CONTRAST)} *
        (dot(normal, toLight) - 0.45), 0.35, 1.6);
    }
    vec3 lit = surfaceLight(fixedLight, torchLight(normal), relief);
    // The torch is close to the eye and would light every side alike, so
    // the shape is brought out by how far each side is turned away.
    lit *= 0.62 + 0.38 * dot(normal, toEye) + 0.14 * normal.y;
    #ifdef GLOWING
      float facing = max(dot(normal, toEye), 0.0);
      // Never past its own colors, or they would fade to white.
      lit = clamp(lit, vec3(0.42 + 0.4 * facing + 0.16 * normal.y), vec3(1.0));
      toTorch = normalize(toEye + vec3(0.0, 0.55, 0.0) +
        0.45 * normalize(cross(vec3(0.0, 1.0, 0.0), toEye)));
    #endif
    vec3 shown = color * lit;
    if (shine > 0.0) {
      vec3 mirrorWay = reflect(-toEye, normal);
      shown = mix(
        shown, color * lit * 1.7 * mirrored(mirrorWay), mirror);
      float glint = pow(
        max(dot(normal, normalize(toTorch + toEye)), 0.0), gloss);
      float flame = fixedLight.r * uPulse.x * pow(
        max(dot(normal, normalize(toLight + toEye)), 0.0), gloss);
      vec3 sheen = mix(vec3(1.0, 0.9, 0.75), color * 1.6, mirror);
      shown += sheen * shine *
        (glint * min(max(lit.r, lit.g), 1.0) * 0.6 + flame * 0.7);
    }
    float level = dot(color, vec3(0.5));
    gl_FragColor = vec4(
      dithered(shown + EXIT_GLOW * fixedLight.a * level), 1.0);
  }
`;

/**
 * Cobwebs and their shadows. A shadow is the web itself with every point
 * moved to where the line from the light through it meets the wall behind:
 * the light is the player's torch or the wall torch that lights the web.
 * Both lights sway a little as they flicker, and the shadows with them.
 */
export const COBWEB_VERTEX = /* glsl */ `
  attribute float layer;
  attribute float shadow;
  attribute vec3 anchor;
  attribute float plane;
  uniform sampler2D uTorchDirection;
  uniform vec2 uLightSize;
  uniform vec3 uTorchPosition;
  /** How far each light is from its resting place just now. */
  uniform vec3 uTorchSway;
  uniform vec3 uFlameSway;
  varying vec2 vUv;
  varying float vLayer;
  varying float vShadow;
  varying vec3 vWorld;
  varying vec3 vNormal;
  void main() {
    vUv = uv;
    vLayer = layer;
    vShadow = shadow;
    vNormal = normal;
    vec3 at = position;
    bool hidden = false;
    if (shadow > 0.5) {
      vec3 light = uTorchPosition + uTorchSway;
      if (shadow > ${f(COBWEB_SHADOW_TORCH - 0.5)}) {
        vec3 flame = textureLod(
          uTorchDirection, anchor.xz / uLightSize, 0.0).rgb;
        vec2 offset = (flame.rg * 2.0 - 1.0) * ${f(TORCH_DIRECTION_RANGE)};
        light = vec3(
          anchor.x + offset.x, flame.b, anchor.z + offset.y) + uFlameSway;
      }
      // Distances in front of the wall.
      float lightOut = dot(normal, light) - plane;
      float pointOut = dot(normal, position) - plane;
      if (lightOut > pointOut + 0.02) {
        vec3 thrown =
          light + (position - light) * (lightOut / (lightOut - pointOut));
        vec3 foot = position - normal * pointOut;
        vec3 shift = thrown - foot;
        // A light almost level with the web would throw it a long way.
        shift *= min(1.0, ${f(COBWEB_SHADOW_REACH)} / max(length(shift), 0.0001));
        at = foot + shift + normal * ${f(COBWEB_SHADOW_GAP)};
      } else {
        // The light is behind the web: no shadow on this wall.
        hidden = true;
      }
    }
    vWorld = at;
    gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
    if (hidden) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }
  }
`;

export const COBWEB_FRAGMENT = /* glsl */ `
  uniform sampler2DArray uCobwebs;
  varying vec2 vUv;
  varying float vLayer;
  varying float vShadow;
  ${LIGHTING_GLSL}
  void main() {
    vec3 at = vec3(vUv, floor(vLayer + 0.5));
    if (vShadow > 0.5) {
      // A blurred copy of the web that takes away its own light's share
      // of the light on the wall: no light, no shadow.
      float cover = texture(uCobwebs, at, 1.6).r;
      vec3 normal = normalize(vNormal);
      vec4 fixedLight = fixedLights(normal);
      float torch = torchLight(normal);
      float warm = fixedLight.r * uPulse.x *
        (1.0 - ${f(WALL_TORCH_OVERLAP)} * torch);
      float own = vShadow > ${f(COBWEB_SHADOW_TORCH - 0.5)} ? warm : torch;
      float all = torch + warm + 0.5 * (fixedLight.g + rubyLight + fixedLight.b) +
        fixedLight.a + 0.02;
      gl_FragColor = vec4(
        vec3(0.0),
        min(1.0, cover * 1.5) * ${f(COBWEB_SHADOW)} * own / all);
      return;
    }
    float cover = texture(uCobwebs, at).r;
    // Threads catch the light whichever way they are turned.
    vec3 toEye = normalize(uEye - vWorld);
    vec3 lit = surfaceLight(fixedLights(vec3(0.0)), torchLight(toEye));
    gl_FragColor = vec4(
      ${vec3(COBWEB_COLOR)} * lit, cover * ${f(COBWEB_OPACITY)});
  }
`;

export const GEM_VERTEX = PLAIN_VERTEX;

export const GEM_FRAGMENT = /* glsl */ `
  uniform vec3 uGemColor;
  ${LIGHTING_GLSL}
  void main() {
    // The gem is faceted: each triangle has its own normal.
    vec3 normal = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    vec3 toEye = normalize(uEye - vWorld);
    float facing = abs(dot(normal, toEye));
    float light = min(1.0, torchLight(toEye) * 2.0 + 0.25);
    // Facets turned up or toward the camera catch more light.
    float level =
      (0.3 + 0.45 * facing + 0.25 * (0.5 + 0.5 * normal.y)) * light;
    float sparkle = pow(facing, 24.0) * 0.5;
    gl_FragColor = vec4(uGemColor * level + sparkle, 1.0);
  }
`;

export const PORTAL_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const PORTAL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vec2 offset = vUv - 0.5;
    float radius = length(offset);
    float swirl = sin(
      radius * 26.0 - uTime * 5.0 + atan(offset.y, offset.x) * 3.0);
    float core = max(0.0, 1.0 - radius * 1.6);
    float level = 0.55 + 0.25 * swirl + 0.5 * core;
    vec3 glow = ${vec3(EXIT_GLOW)};
    gl_FragColor = vec4(
      glow * level + vec3(core, 0.0, core * 60.0 / 255.0), 1.0);
  }
`;

const FIRE_NOISE_GLSL = /* glsl */ `
  /** Irregular flicker in -1..1, matching fireNoise in torchlight.ts. */
  float fireNoise(float time, float phase) {
    return ${FIRE_WAVES.map(
      (wave) =>
        `${f(wave.weight)} * sin(time * ${f(wave.rate)} + phase * ${f(wave.phase)})`,
    ).join(' + ')};
  }
`;

/** Flames are quads that turn to face the camera around the upright axis. */
export const FLAME_VERTEX = /* glsl */ `
  attribute vec2 corner;
  attribute float phase;
  attribute float size;
  varying vec2 vOffset;
  varying float vPhase;
  void main() {
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vOffset = vec2(
      corner.x * ${f(FLAME_QUAD_HALF_WIDTH)},
      mix(${f(-FLAME_QUAD_BELOW)}, ${f(FLAME_QUAD_ABOVE)}, corner.y));
    vPhase = phase;
    vec3 world =
      position + (right * vOffset.x + vec3(0.0, vOffset.y, 0.0)) * size;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
    ${nearClip('position')}
  }
`;

/**
 * The base of the flame stays put; its height, width and lean change with
 * time. Around it is a soft glow. The output is premultiplied by alpha.
 */
export const FLAME_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec2 vOffset;
  varying float vPhase;
  ${FIRE_NOISE_GLSL}
  void main() {
    float tall = ${f(FLAME_HEIGHT)} * (1.0 + 0.22 * fireNoise(uTime, vPhase));
    float wide = ${f(FLAME_HALF_WIDTH)} *
      (1.0 + 0.12 * fireNoise(uTime * 0.8, vPhase + 2.0));
    float lean = 1.1 * fireNoise(uTime * 0.6, vPhase + 4.0);
    // 0 at the base of the flame, 1 at its tip.
    float v = vOffset.y / tall;
    float inside = 0.0;
    vec3 flame = vec3(0.0);
    if (v > 0.0 && v < 1.0) {
      // A teardrop: widest low down, tapering to a point.
      float halfWidth = wide * sin(3.14159265 * pow(v, 0.6));
      float u = abs(vOffset.x - lean * v * v * wide) / max(halfWidth, 0.0001);
      float edge = fwidth(u) + 0.02;
      inside = 1.0 - smoothstep(1.0 - edge, 1.0, u);
      float core = clamp((1.0 - u) * (1.0 - v) * 1.8, 0.0, 1.0);
      flame = mix(${vec3(FLAME_COLOR)}, ${vec3(FLAME_TIP)}, v * v);
      flame = mix(flame, ${vec3(FLAME_CORE)}, core);
    }
    vec2 fromHeart = vOffset - vec2(0.0, tall * 0.4);
    float glow = exp(-dot(fromHeart, fromHeart) / 0.006) *
      (0.3 + 0.04 * fireNoise(uTime, vPhase));
    gl_FragColor = vec4(
      flame * inside + ${vec3(FLAME_COLOR)} * glow * (1.0 - inside), inside);
  }
`;
