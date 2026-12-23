import {
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RedFormat,
  RGBAFormat,
  UnsignedByteType,
  Vector3,
  type MagnificationTextureFilter,
} from 'three';
import { BYTE_MAX, type Rgb } from './palette';

/** Small helpers for handing colors and images to the graphics card. */

/** A color with each part in 0..1. */
export function colorVector(color: Rgb): Vector3 {
  return new Vector3(
    color[0] / BYTE_MAX,
    color[1] / BYTE_MAX,
    color[2] / BYTE_MAX,
  );
}

/** Levels in 0..1 as bytes. */
export function toBytes(levels: Float32Array): Uint8Array {
  const bytes = new Uint8Array(levels.length);
  for (let i = 0; i < levels.length; i++) {
    bytes[i] = Math.round(Math.min(1, Math.max(0, levels[i])) * BYTE_MAX);
  }
  return bytes;
}

/** A stack of one-channel images of the same size, one per layer. */
export function layeredTexture(
  layers: readonly Uint8Array[],
  width: number,
  height: number,
): DataArrayTexture {
  const size = layers[0].length;
  const texels = new Uint8Array(size * layers.length);
  layers.forEach((layer, index) => {
    texels.set(layer, index * size);
  });
  const texture = new DataArrayTexture(texels, width, height, layers.length);
  texture.format = RedFormat;
  texture.type = UnsignedByteType;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** An image of bytes, read without mipmaps. */
export function dataTexture(
  bytes: Uint8Array,
  width: number,
  height: number,
  format: typeof RedFormat | typeof RGBAFormat,
  filter: MagnificationTextureFilter = LinearFilter,
): DataTexture {
  const texture = new DataTexture(
    bytes,
    width,
    height,
    format,
    UnsignedByteType,
  );
  texture.magFilter = filter;
  texture.minFilter = filter;
  texture.needsUpdate = true;
  return texture;
}

interface Disposable {
  dispose: () => void;
}

/** Geometries, materials and textures that are given up together. */
export class ResourcePool {
  private resources: Disposable[] = [];

  /** Takes charge of a resource, and returns it. */
  own<T extends Disposable>(resource: T): T {
    this.resources.push(resource);
    return resource;
  }

  dispose(): void {
    for (const resource of this.resources) {
      resource.dispose();
    }
    this.resources = [];
  }
}
