import {
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  LatheGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  Vector2,
} from 'three';
import { noise } from './noise';

/**
 * The shapes of the cake, plates and table, made in code to look like the
 * real ones: sugar cookies with browned edges, green buttercream spread
 * between them by hand, on a white plate.
 */

const COOKIE_PALE = new Color('#e9c38a');
const COOKIE_BROWN = new Color('#b5682a');
const FROSTING = new Color('#74c566');
const FROSTING_LIGHT = new Color('#a9dc88');
const FROSTING_DARK = new Color('#429a58');

/** How far up a layer its cookie reaches; frosting fills the rest. */
const COOKIE_PART = 0.46;

interface SurfacePoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly color: Color;
}

/**
 * A closed surface around the vertical axis. `point` gives its shape for a
 * part `v` of the way along the outline, from the axis at the bottom or
 * inside to the axis at the top, and an angle.
 */
function roundSurface(
  rings: number,
  segments: number,
  point: (v: number, angle: number) => SurfacePoint,
): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (let r = 0; r <= rings; r++) {
    for (let s = 0; s < segments; s++) {
      const p = point(r / rings, (s / segments) * Math.PI * 2);
      positions.push(p.x, p.y, p.z);
      colors.push(p.color.r, p.color.g, p.color.b);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segments; s++) {
      const next = (s + 1) % segments;
      const a = r * segments + s;
      const b = r * segments + next;
      const c = a + segments;
      const d = b + segments;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** A point on the outline of a flat disk with rounded edges. */
function diskOutline(
  v: number,
  radius: number,
  height: number,
  edge: number,
): { r: number; y: number } {
  const flat = radius - edge;
  if (v < 0.25) {
    return { r: (v / 0.25) * flat, y: 0 };
  }
  if (v > 0.6) {
    return { r: ((1 - v) / 0.4) * flat, y: height };
  }
  const turn = ((v - 0.25) / 0.35) * Math.PI - Math.PI / 2;
  // A flattened circle: nearly upright at the side, round at the corners.
  const out = Math.sign(Math.cos(turn)) * Math.abs(Math.cos(turn)) ** 0.5;
  const up = Math.sign(Math.sin(turn)) * Math.abs(Math.sin(turn)) ** 0.8;
  return { r: flat + out * edge, y: (height * (up + 1)) / 2 };
}

/** `seed` gives each layer a shape of its own. */
export function cookieGeometry(
  radius: number,
  layerHeight: number,
  seed: number,
): BufferGeometry {
  const height = layerHeight * COOKIE_PART;
  return roundSurface(28, 96, (v, angle) => {
    const outline = diskOutline(v, radius, height, height * 0.45);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const wave = 1 + 0.022 * noise(cos * 1.6 + seed * 7, sin * 1.6, seed);
    const r = outline.r * wave;
    const x = cos * r;
    const z = sin * r;
    const crumb = noise(x * 26, outline.y * 26 + seed, z * 26);
    // Baking browns the outer edge, most of all where it met the tray.
    const rim = Math.max(0, outline.r / radius - 0.86) / 0.14;
    const low = 1 - outline.y / height;
    const patch = 0.5 + 0.5 * noise(cos * 2.2, seed * 3, sin * 2.2);
    const brown = Math.min(1, rim * (0.2 + low * 0.9) * (0.55 + patch * 0.7));
    return {
      x: x + cos * crumb * 0.006,
      y: outline.y,
      z: z + sin * crumb * 0.006,
      color: COOKIE_PALE.clone()
        .lerp(COOKIE_BROWN, brown)
        .multiplyScalar(1 + crumb * 0.05),
    };
  });
}

function frostingColor(x: number, y: number, z: number, seed: number): Color {
  const tone = noise(x * 3.5 + seed, y * 5, z * 3.5);
  const fleck = noise(x * 17, y * 17 + seed * 5, z * 17);
  const color = FROSTING.clone().lerp(
    tone > 0 ? FROSTING_LIGHT : FROSTING_DARK,
    Math.abs(tone) * 0.4,
  );
  return fleck < -0.72 ? color.lerp(FROSTING_DARK, 0.5) : color;
}

export function frostingGeometry(
  radius: number,
  layerHeight: number,
  seed: number,
): BufferGeometry {
  const bottom = layerHeight * COOKIE_PART;
  const height = layerHeight - bottom;
  return roundSurface(64, 176, (v, angle) => {
    const outline = diskOutline(v, radius, height, height * 0.5);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const edge = Math.max(0, outline.r / radius - 0.7) / 0.3;
    const wave =
      0.05 * noise(cos * 2.3 + seed * 5, seed, sin * 2.3) +
      0.035 * noise(cos * 6 + seed, seed * 2, sin * 6);
    const r = outline.r * (1 + edge * (wave - 0.005));
    const x = cos * r;
    const z = sin * r;
    // Streaks left by the knife, and lumps.
    const streak = noise(r * 9 + seed, angle * 0.6 * cos, sin * 1.4);
    const lump = noise(x * 7 + seed * 3, outline.y * 9, z * 7);
    const rough = noise(x * 19, outline.y * 21 + seed * 7, z * 19);
    const bump =
      (streak * 0.022 + lump * 0.032 + rough * 0.014) * Math.min(1, v * 3);
    // In places the frosting runs down over the cookie.
    const run = Math.max(0, noise(cos * 3.4, seed * 4, sin * 3.4) - 0.1);
    const side = edge * (1 - outline.y / height);
    const y = bottom + outline.y - side * run * bottom * 0.9;
    return {
      x: x + cos * bump * edge,
      y: y + (outline.y / height) * bump * 0.8,
      z: z + sin * bump * edge,
      color: frostingColor(x, y, z, seed),
    };
  });
}

/** The swirl on the smallest layer, which nothing ever rests on. */
export function swirlGeometry(radius: number, height: number): BufferGeometry {
  return roundSurface(64, 64, (v, angle) => {
    const ridge = Math.abs(Math.sin(v * Math.PI * 3 + angle / 2));
    const width = radius * (1 - v) ** 0.72 * (0.8 + ridge * 0.24);
    const lump = noise(Math.cos(angle) * 2, v * 9, Math.sin(angle) * 2);
    const r = v === 1 ? 0 : Math.min(width, v * 30 * radius) * (1 + lump * 0.1);
    // The tip bends over a little.
    const x = Math.cos(angle) * r + v ** 3 * radius * 0.22;
    const z = Math.sin(angle) * r;
    const y = v * height;
    return { x, y, z, color: frostingColor(x, y, z, 9) };
  });
}

/** How far up from the table the middle of a plate is. */
export const PLATE_TOP = 0.07;

export function plateGeometry(radius: number): BufferGeometry {
  const at = (r: number, y: number): Vector2 => new Vector2(r * radius, y);
  return new LatheGeometry(
    [
      at(0.5, 0),
      at(0.62, 0.01),
      at(0.98, 0.15),
      at(1, 0.172),
      at(0.992, 0.188),
      at(0.975, 0.188),
      at(0.9, 0.158),
      at(0.78, 0.118),
      at(0.7, 0.095),
      // The shallow step around the middle.
      at(0.675, 0.084),
      at(0.66, 0.074),
      at(0.64, PLATE_TOP),
      at(0.3, PLATE_TOP),
      at(0, PLATE_TOP),
    ],
    128,
  );
}

/** Dark leather with a fine grain, used as both color and bumps. */
export function tableTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (context !== null) {
    const image = context.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Blending two copies hides the seam between tiles.
        const grain = (px: number): number =>
          noise(px * 0.09, y * 0.24, 1) * 0.6 +
          noise(px * 0.4, y * 0.5, 5) * 0.4;
        const t = x / size;
        const value = 205 + 50 * (grain(x) * (1 - t) + grain(x - size) * t);
        const i = (y * size + x) * 4;
        image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
        image.data[i + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(14, 14);
  texture.anisotropy = 8;
  return texture;
}
