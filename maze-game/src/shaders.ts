import { DECAL_COUNT } from './decals';
import { FOG_END, FOG_START } from './falloff';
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
const GEM_LIGHT_TINT = [0.14, 0.3, 0.55];
/** Color of glowing-moss light, as a multiplier on the surface color. */
const MOSS_LIGHT_TINT = [0.42, 0.4, 0.14];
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
/** Brightness of a doorway frame at its inner lip and at its outer edge. */
const FRAME_LIP_SHADE = 0.6;
const FRAME_EDGE_SHADE = 0.7;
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

  /** Light on the surface as a multiplier on its color. */
  vec3 surfaceLight(vec4 fixedLight, float torch) {
    float warm = fixedLight.r * uPulse.x *
      (1.0 - ${f(WALL_TORCH_OVERLAP)} * torch);
    return vec3(torch) +
      ${vec3(WALL_TORCH_TINT)} * warm +
      ${vec3(GEM_LIGHT_TINT)} * fixedLight.g +
      ${vec3(MOSS_LIGHT_TINT)} * fixedLight.b * uPulse.y;
  }

  /** Breaks up the bands that slow gradients show in dark scenes. */
  vec3 dithered(vec3 color) {
    float noise = fract(
      sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    return color + (noise - 0.5) / 255.0;
  }
`;

export const WALL_VERTEX = /* glsl */ `
  attribute vec2 decalUv;
  attribute float decal;
  varying vec2 vUv;
  varying vec2 vDecalUv;
  varying float vDecal;
  ${WORLD_VERTEX}
  void main() {
    vUv = uv;
    vDecalUv = decalUv;
    vDecal = decal;
    passWorld();
  }
`;

export const WALL_FRAGMENT = /* glsl */ `
  uniform sampler2D uBrick;
  uniform sampler2DArray uDecals;
  uniform vec3 uDecalColor[${DECAL_COUNT}];
  uniform float uDecalGlow[${DECAL_COUNT}];
  uniform vec3 uWallColor;
  varying vec2 vUv;
  varying vec2 vDecalUv;
  varying float vDecal;
  ${LIGHTING_GLSL}
  void main() {
    vec3 normal = normalize(vNormal);
    float level = texture2D(uBrick, vUv).r;
    vec3 color = uWallColor * level;
    float emitted = 0.0;
    if (vDecal > 0.5) {
      int kind = int(vDecal + 0.5);
      float cover = texture(uDecals, vec3(vDecalUv, float(kind))).r;
      // Keep a little of the brick pattern showing through the decal.
      float grain = 0.6 + 0.4 * level;
      color = mix(color, uDecalColor[kind] * grain, cover);
      emitted = cover * uDecalGlow[kind] * uPulse.y;
    }
    vec4 fixedLight = fixedLights(normal);
    vec3 lit = surfaceLight(fixedLight, torchLight(normal)) + emitted;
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
  attribute float grain;
  attribute vec2 frameUv;
  attribute float frame;
  #ifdef NEAR_CLIP
    attribute vec3 pivot;
  #endif
  varying vec3 vColor;
  varying vec2 vUv;
  varying float vGrain;
  varying vec2 vFrameUv;
  varying float vFrame;
  ${WORLD_VERTEX}
  void main() {
    vColor = color;
    vUv = uv;
    vGrain = grain;
    vFrameUv = frameUv;
    vFrame = frame;
    passWorld();
    #ifdef NEAR_CLIP
      ${nearClip('pivot')}
    #endif
  }
`;

/**
 * Where `frame` is set, the surface is wall with a doorway frame on it: the
 * frame image gives the distance to the open part, the frame is drawn
 * within one frame width of it and the brick wall shows beyond.
 */
export const SOLID_FRAGMENT = /* glsl */ `
  uniform sampler2D uBrick;
  uniform sampler2DArray uFrames;
  uniform vec3 uWallColor;
  varying vec3 vColor;
  varying vec2 vUv;
  varying float vGrain;
  varying vec2 vFrameUv;
  varying float vFrame;
  ${LIGHTING_GLSL}
  void main() {
    vec3 normal = normalize(vNormal);
    float level = 1.0;
    vec3 color = vColor;
    if (vFrame > 0.5) {
      level = texture2D(uBrick, vUv).r;
      float away = texture(uFrames, vec3(vFrameUv, floor(vFrame + 0.5))).r;
      // Darker along the lip of the opening and where the frame meets
      // the wall, so that it reads as raised.
      float shade = mix(${f(FRAME_LIP_SHADE)}, 1.0, smoothstep(0.0, 0.2, away)) *
        mix(1.0, ${f(FRAME_EDGE_SHADE)}, smoothstep(0.8, 0.9, away));
      vec3 frameColor = vColor * (1.0 - vGrain + vGrain * level) * shade;
      float edge = fwidth(away) + 0.01;
      color = mix(
        frameColor, uWallColor * level, smoothstep(0.94 - edge, 0.94, away));
    }
    vec4 fixedLight = fixedLights(normal);
    vec3 lit = surfaceLight(fixedLight, torchLight(normal));
    gl_FragColor = vec4(
      dithered(color * lit + EXIT_GLOW * level * fixedLight.a), 1.0);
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
