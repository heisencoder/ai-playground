import { DECAL_COUNT, EDGE_FADE } from './decals';
import { DOOR_FRAME_WIDTH, DOOR_STYLES, DOOR_TIMBER } from './doorframe';
import { FOG_END, FOG_START } from './falloff';
import {
  BRICK_SPAN,
  RELIEF_DEPTH,
  SLOPE_SCALE,
  TEXELS_PER_UNIT,
} from './textures';
import { TORCH_DIRECTION_RANGE, WALL_TORCH_FLAME_HEIGHT } from './walltorch';
import { COBWEB_SHADOW_TORCH } from './mazegeometry';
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
const GEM_LIGHT_TINT = [0.2, 0.42, 0.78];
/** Color of glowing-moss light, as a multiplier on the surface color. */
const MOSS_LIGHT_TINT = [0.58, 0.55, 0.19];
const EXIT_GLOW = [70 / 255, 1, 170 / 255];
const GEM_COLOR = [90 / 255, 220 / 255, 1];
const FLAME_COLOR = [1, 160 / 255, 50 / 255];
const FLAME_CORE = [1, 244 / 255, 180 / 255];
const FLAME_TIP = [226 / 255, 78 / 255, 28 / 255];
/** Share of the torch light that reaches a surface seen edge-on. */
const GRAZING_LIGHT = 0.68;
/** How far off a surface the light image is sampled, toward its front. */
const SURFACE_NUDGE = 0.02;
const CHECKER_SHADE = 0.78;
/** Floor tiles per maze cell along each axis. */
const FLOOR_TILES = 2;
const TRAIL_MIX = 0.3;
/** Brightness of a doorway frame at its outer edge and at its joints. */
const FRAME_EDGE_SHADE = 0.62;
const FRAME_JOINT_SHADE = 0.4;
/** Brightness of the wall in the shadow right beside a doorway frame. */
const FRAME_SHADOW_SHADE = 0.7;
/** How strongly the tilt of the surface changes wall-torch light on it. */
const RELIEF_CONTRAST = 1.1;
/** Steps taken toward a wall torch when looking for a brick in the way. */
const SHADOW_STEPS = 8;
/** Longest shadow a brick casts, in world units. */
const SHADOW_REACH = 0.07;
/** Share of the wall-torch light a brick's shadow takes away. */
const SHADOW_STRENGTH = 0.8;
/** Share of the light a cobweb's shadow takes away. */
/** Brightness of the portal's light on the inside of its frame. */
const PORTAL_GLOW = 0.9;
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
/** Height of the lowest bricks, as stored in the brick texture. */
const MOSS_SPARSE_HEIGHT = 0.5;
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
  uniform vec2 uLightSize;
  uniform vec3 uEye;
  /** Where the player holds the torch, and how strong it is. */
  uniform vec3 uTorchPosition;
  uniform float uTorchIntensity;
  /** Flicker of the wall torches and pulse of the glowing moss. */
  uniform vec2 uPulse;
  varying vec3 vWorld;
  varying vec3 vNormal;

  const vec3 EXIT_GLOW = ${vec3(EXIT_GLOW)};

  /**
   * Light from the player's torch: inverse-square with distance, swallowed
   * by fog as it gets weak. Matches lightLevel in falloff.ts.
   */
  float torchLight(vec3 normal) {
    vec3 toTorch = uTorchPosition - vWorld;
    float raw = min(1.0, uTorchIntensity / max(dot(toTorch, toTorch), 0.0001));
    float clear = smoothstep(${f(FOG_END)}, ${f(FOG_START)}, raw);
    float facing = max(0.0, dot(normal, normalize(toTorch)));
    return raw * clear * mix(${f(GRAZING_LIGHT)}, 1.0, facing);
  }

  /** Fixed lights at this pixel: wall torches, gems, moss and the exit. */
  vec4 fixedLights(vec3 normal) {
    vec2 at = vWorld.xz + normal.xz * ${f(SURFACE_NUDGE)};
    return texture2D(uLight, at / uLightSize);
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
      ${vec3(GEM_LIGHT_TINT)} * fixedLight.g +
      ${vec3(MOSS_LIGHT_TINT)} * fixedLight.b * uPulse.y;
  }

  vec3 surfaceLight(vec4 fixedLight, float torch) {
    return surfaceLight(fixedLight, torch, 1.0);
  }

  /** Breaks up the bands that slow gradients show in dark scenes. */
  vec3 dithered(vec3 color) {
    float noise = fract(
      sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    return color + (noise - 0.5) / 255.0;
  }
`;

/**
 * The brick wall: its texture, and the relief of the bricks standing out
 * from the mortar. Needs LIGHTING_GLSL before it.
 */
const BRICK_GLSL = /* glsl */ `
  uniform sampler2D uBrick;
  /** Which way the wall-torch light comes from; see buildTorchDirections. */
  uniform sampler2D uTorchDirection;

  /** Texture coordinate for a wall position given in world units. */
  vec2 brickCoord(vec2 uv) {
    return vec2(uv.x / ${f(BRICK_SPAN)}, uv.y);
  }

  /** Direction along a wall in which its texture coordinate grows. */
  vec3 wallTangent(vec3 normal) {
    return abs(normal.z) > 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
  }

  /** The wall's normal, tilted by the slope of the bricks at a texel. */
  vec3 reliefNormal(vec4 texel, vec3 normal) {
    vec2 slope = (texel.ba - 0.5) *
      ${f(((2 * TEXELS_PER_UNIT) / SLOPE_SCALE) * RELIEF_DEPTH)};
    // The texture's rows run down the wall.
    return normalize(
      normal - wallTangent(normal) * slope.x + vec3(0.0, slope.y, 0.0));
  }

  /**
   * How much of the wall-torch light reaches this point of a wall: more
   * where the surface is turned toward the torch, less where it is turned
   * away, and little where a brick stands between the two.
   */
  float reliefLight(vec2 uv, vec4 texel, vec3 normal, vec3 bumped) {
    vec2 at = (vWorld.xz + normal.xz * ${f(SURFACE_NUDGE)}) / uLightSize;
    vec2 offset = (texture2D(uTorchDirection, at).rg * 2.0 - 1.0) *
      ${f(TORCH_DIRECTION_RANGE)};
    vec3 toLight = vec3(
      offset.x, ${f(WALL_TORCH_FLAME_HEIGHT)} - vWorld.y, offset.y);
    float range = length(toLight);
    if (range < 0.001) {
      return 1.0;
    }
    toLight /= range;
    float direct = dot(normal, toLight);
    if (direct < 0.02) {
      return 1.0;
    }
    float facing = clamp(
      1.0 + ${f(RELIEF_CONTRAST)} * (dot(bumped, toLight) - direct), 0.3, 1.7);
    // Walk along the wall toward the torch, rising off the surface, and
    // see whether a brick is higher than the ray.
    vec2 along = vec2(dot(toLight, wallTangent(normal)), -toLight.y);
    float run = length(along);
    if (run < 0.001) {
      return facing;
    }
    float rise = direct / run;
    float height = texel.g * ${f(RELIEF_DEPTH)};
    float reach = min(
      ${f(SHADOW_REACH)}, (${f(RELIEF_DEPTH)} - height) / rise);
    vec2 texels = vec2(${f(TEXELS_PER_UNIT)});
    vec2 dx = dFdx(uv) * texels;
    vec2 dy = dFdy(uv) * texels;
    float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
    float shadow = 0.0;
    for (int i = 1; i <= ${SHADOW_STEPS}; i++) {
      float part = float(i) / ${f(SHADOW_STEPS)};
      vec2 point = uv + along / run * reach * part;
      float surface =
        textureLod(uBrick, brickCoord(point), lod).g * ${f(RELIEF_DEPTH)};
      shadow = max(shadow, surface - height - rise * reach * part);
    }
    shadow = clamp(shadow / ${f(RELIEF_DEPTH * 0.2)}, 0.0, 1.0);
    return facing * (1.0 - ${f(SHADOW_STRENGTH)} * shadow);
  }
`;

const NOISE_GLSL = /* glsl */ `
  float hash(vec2 point) {
    return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453);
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
`;

export const WALL_VERTEX = /* glsl */ `
  attribute vec2 decalUv;
  attribute float decal;
  attribute vec2 fin;
  varying vec2 vUv;
  varying vec2 vDecalUv;
  varying float vDecal;
  varying vec2 vFin;
  ${WORLD_VERTEX}
  void main() {
    vUv = uv;
    vDecalUv = decalUv;
    vDecal = decal;
    vFin = fin;
    passWorld();
  }
`;

/**
 * Walls. Painted decals are placed across one wall face; cracks come from
 * images laid over the bricks the same way as the brick texture, so that
 * they follow the bricks and the mortar.
 */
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
  varying vec2 vFin;
  ${LIGHTING_GLSL}
  ${BRICK_GLSL}
  ${NOISE_GLSL}
  void main() {
    vec3 normal = normalize(vNormal);
    vec4 texel = texture2D(uBrick, brickCoord(vUv));
    // Past an outside corner the wall goes on only as far as the bricks
    // of the face around the corner stand out, which gives the edge of the
    // wall their outline.
    float around = texture2D(uBrick, brickCoord(vec2(vFin.x, vUv.y))).g;
    if (vFin.y >= 0.0 && around < vFin.y) {
      discard;
    }
    float level = texel.r;
    vec3 bumped = reliefNormal(texel, normal);
    vec3 color = uWallColor * level;
    int kind = int(vDecal + 0.5);
    float draw = uDecalDraw[kind];
    vec4 decal = uDecalColor[kind];
    float painted = texture(uDecals, vec3(vDecalUv, float(kind))).r;
    float cracked = texture(uCracks, vec3(brickCoord(vUv), max(draw, 0.0))).r;
    float emitted = 0.0;
    if (draw >= 0.0) {
      // Cracks stop short of the ends of the wall face.
      float ends = smoothstep(
        0.0, ${f(EDGE_FADE)}, min(vDecalUv.x, 1.0 - vDecalUv.x));
      color = mix(color, decal.rgb, cracked * ends);
    } else if (kind > 0) {
      float cover = painted;
      vec3 tint = decal.rgb * (0.6 + 0.4 * level);
      if (draw < ${f(DECAL_GROWN + 0.5)}) {
        // Moss takes to each brick differently: thick on some and thin on
        // others, by how far the brick stands out, so that a patch breaks
        // up along the joints. In the mortar it grows thick and darker.
        float mortar = 1.0 - smoothstep(0.12, 0.4, texel.g);
        float taken = smoothstep(${f(MOSS_SPARSE_HEIGHT)}, 1.0, texel.g);
        float density = mix(mix(${f(MOSS_SPARSE)}, 1.0, taken), 1.0, mortar);
        // Where it is thin it grows in tufts, not as an even film.
        float tufts = 0.6 * noise(vUv * 55.0) + 0.4 * noise(vUv * 160.0);
        cover *= smoothstep(-0.12, 0.12, tufts - (1.0 - density) * 0.85);
        tint = decal.rgb * mix(
          vec3(0.82 + 0.18 * level), ${vec3(MOSS_MORTAR_TINT)}, mortar);
      }
      color = mix(color, tint, cover);
      emitted = cover * decal.a * uPulse.y;
    }
    vec4 fixedLight = fixedLights(normal);
    float relief = fixedLight.r > 0.002
      ? reliefLight(vUv, texel, normal, bumped)
      : 1.0;
    vec3 lit =
      surfaceLight(fixedLight, torchLight(bumped), relief) + emitted;
    gl_FragColor = vec4(
      dithered(color * lit + EXIT_GLOW * level * fixedLight.a), 1.0);
  }
`;

export const SLAB_VERTEX = /* glsl */ `
  ${WORLD_VERTEX}
  void main() {
    passWorld();
  }
`;

/** Floor and ceiling. Define FLOOR for the checkered floor with its trail. */
export const SLAB_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uTrailColor;
  uniform sampler2D uVisited;
  uniform vec2 uMazeSize;
  ${LIGHTING_GLSL}
  void main() {
    vec3 normal = normalize(vNormal);
    vec3 color = uColor;
    #ifdef FLOOR
      vec2 cell = floor(vWorld.xz / ${f(PERIOD)});
      float visited = texture2D(uVisited, (cell + 0.5) / uMazeSize).r;
      color = mix(color, uTrailColor, ${f(TRAIL_MIX)} * visited);
      // A checkerboard whose edges are softened over one pixel, so that it
      // does not shimmer in the distance.
      // Measured from the middle of a cell, so that one tile sits exactly
      // in the middle of every cell and one under every wall.
      vec2 tile = (vWorld.xz - ${f(WALL_THICKNESS + CELL_SIZE / 2)}) *
        ${f(FLOOR_TILES / PERIOD)} + 0.5;
      vec2 wave = 2.0 * abs(fract(tile * 0.5 - 0.25) - 0.5);
      vec2 width = max(fwidth(tile), 0.0001);
      vec2 even = smoothstep(0.5 - width, 0.5 + width, wave);
      float light = even.x * even.y + (1.0 - even.x) * (1.0 - even.y);
      color *= mix(${f(CHECKER_SHADE)}, 1.0, light);
    #endif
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
 * Doorways and torch bodies. Define NEAR_CLIP for torches, which have a
 * `pivot` attribute.
 */
export const SOLID_VERTEX = /* glsl */ `
  attribute vec3 color;
  attribute vec2 frameUv;
  attribute float frame;
  attribute float frameDepth;
  attribute float glow;
  #ifdef NEAR_CLIP
    attribute vec3 pivot;
  #endif
  varying vec3 vColor;
  varying vec2 vUv;
  varying vec2 vFrameUv;
  varying float vFrame;
  varying float vFrameDepth;
  varying float vGlow;
  ${WORLD_VERTEX}
  void main() {
    vColor = color;
    vUv = uv;
    vFrameUv = frameUv;
    vFrame = frame;
    vFrameDepth = frameDepth;
    vGlow = glow;
    passWorld();
    #ifdef NEAR_CLIP
      ${nearClip('pivot')}
    #endif
  }
`;

/**
 * Where `frame` is set, the surface belongs to a doorway. On the faces of
 * the wall (`frameDepth` below 0) the frame image gives the distance to
 * the open part: the frame is drawn within one frame width of it and brick
 * wall beyond. Inside the opening the frame's material carries on through
 * the wall. Frames are solid stone blocks or timbers, drawn from the image
 * and from noise.
 */
export const SOLID_FRAGMENT = /* glsl */ `
  uniform sampler2DArray uFrames;
  /** Length of the outline of each doorway style, in wall heights. */
  uniform float uFrameLength[${DOOR_STYLES.length + 1}];
  uniform vec3 uWallColor;
  varying vec3 vColor;
  varying vec2 vUv;
  varying vec2 vFrameUv;
  varying float vFrame;
  varying float vFrameDepth;
  varying float vGlow;
  ${LIGHTING_GLSL}
  ${BRICK_GLSL}
  ${NOISE_GLSL}

  /**
   * Brightness of the frame's material at a point along its outline and
   * across it, both in world units, on a piece with its own shade.
   */
  float frameMaterial(float style, float along, float across, float shade) {
    // Each stone or timber has its own pattern.
    vec2 own = vec2(shade * 91.0, shade * 37.0);
    if (style > ${f(DOOR_TIMBER - 0.5)} && style < ${f(DOOR_TIMBER + 0.5)}) {
      // Wood: grain that runs along the timber and wanders a little.
      float wander = noise(vec2(along * 5.0, across * 30.0) + own);
      float rings = across * 150.0 + wander * 5.0 + shade * 20.0;
      float grain = 0.5 + 0.5 * sin(rings * 6.2831853);
      float fine = noise(vec2(along * 30.0, across * 700.0) + own);
      float streak = noise(vec2(along * 3.0, across * 90.0) - own);
      return shade * (0.66 + 0.2 * grain + 0.12 * fine + 0.16 * streak);
    }
    // Stone: mottled and finely speckled, with no direction to it.
    vec2 at = vec2(along, across);
    float blotch = noise(at * 18.0 + own);
    float mottle = noise(at * 70.0 - own);
    float speck = noise(at * 320.0 + own.yx);
    return shade * (0.78 + 0.14 * blotch + 0.1 * mottle + 0.1 * speck);
  }

  void main() {
    vec3 normal = normalize(vNormal);
    float level = 1.0;
    float relief = 1.0;
    vec3 shadingNormal = normal;
    vec3 color = vColor;
    float style = floor(vFrame + 0.5);
    vec4 info = texture(uFrames, vec3(vFrameUv, style));
    vec4 texel = texture2D(uBrick, brickCoord(vUv));
    vec4 fixedLight = fixedLights(normal);
    if (vFrame > 0.5) {
      float along = info.g * uFrameLength[int(style)];
      float joint = mix(${f(FRAME_JOINT_SHADE)}, 1.0, info.b);
      if (vFrameDepth < 0.0) {
        float away = info.r;
        // Darker toward its outer edge, so that it reads as raised.
        float shade = joint *
          mix(1.0, ${f(FRAME_EDGE_SHADE)}, smoothstep(0.82, 0.94, away));
        vec3 frameColor = vColor * shade * frameMaterial(
          style, along, away * ${f(DOOR_FRAME_WIDTH)}, info.a);
        // The wall beside the frame, in the frame's shadow at first.
        vec3 bumped = reliefNormal(texel, normal);
        vec3 wallColor = uWallColor * texel.r *
          mix(${f(FRAME_SHADOW_SHADE)}, 1.0, smoothstep(0.94, 1.0, away));
        float edge = fwidth(away) + 0.01;
        float beyond = smoothstep(0.94 - edge, 0.94, away);
        color = mix(frameColor, wallColor, beyond);
        level = mix(1.0, texel.r, beyond);
        shadingNormal = normalize(mix(normal, bumped, beyond));
        if (fixedLight.r > 0.002) {
          relief = mix(1.0, reliefLight(vUv, texel, normal, bumped), beyond);
        }
      } else {
        // Inside the opening: the same pieces, carried through the wall.
        float across =
          ${f(DOOR_FRAME_WIDTH)} + vFrameDepth * ${f(WALL_THICKNESS)};
        float corner = min(vFrameDepth, 1.0 - vFrameDepth);
        color = vColor * joint *
          mix(0.8, 1.0, smoothstep(0.0, 0.12, corner)) *
          frameMaterial(style, along, across, info.a);
      }
    }
    vec3 lit = surfaceLight(fixedLight, torchLight(shadingNormal), relief);
    // The inside of the exit's frame is lit by the portal standing in it,
    // which the light image, made for the open floor, does not cover.
    vec3 portal = EXIT_GLOW * max(fixedLight.a * level, vGlow * ${f(PORTAL_GLOW)});
    gl_FragColor = vec4(dithered(color * lit + portal * mix(1.0, 
      dot(color, vec3(0.8)), step(0.001, vGlow))), 1.0);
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
        vec2 offset = (textureLod(
          uTorchDirection, anchor.xz / uLightSize, 0.0).rg * 2.0 - 1.0) *
          ${f(TORCH_DIRECTION_RANGE)};
        light = vec3(
          anchor.x + offset.x, ${f(WALL_TORCH_FLAME_HEIGHT)},
          anchor.z + offset.y) + uFlameSway;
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
      float all = torch + warm + 0.5 * (fixedLight.g + fixedLight.b) +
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

export const GEM_VERTEX = SLAB_VERTEX;

export const GEM_FRAGMENT = /* glsl */ `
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
    gl_FragColor = vec4(${vec3(GEM_COLOR)} * level + sparkle, 1.0);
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
    return 0.5 * sin(time * 17.0 + phase) +
      0.3 * sin(time * 29.3 + phase * 2.1) +
      0.2 * sin(time * 43.7 + phase * 0.7);
  }
`;

/** Flames are quads that turn to face the camera around the upright axis. */
export const FLAME_VERTEX = /* glsl */ `
  attribute vec2 corner;
  attribute float phase;
  varying vec2 vOffset;
  varying float vPhase;
  void main() {
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vOffset = vec2(
      corner.x * ${f(FLAME_QUAD_HALF_WIDTH)},
      mix(${f(-FLAME_QUAD_BELOW)}, ${f(FLAME_QUAD_ABOVE)}, corner.y));
    vPhase = phase;
    vec3 world = position + right * vOffset.x + vec3(0.0, vOffset.y, 0.0);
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
