/** A grayscale image, row-major, with values in 0..1. */
export interface Raster {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
  /** Whether drawing wraps around from the right edge to the left. */
  readonly wrap: boolean;
}

export function createRaster(
  width: number,
  height: number,
  wrap = false,
): Raster {
  return { width, height, data: new Float32Array(width * height), wrap };
}

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function smoothstep(low: number, high: number, value: number): number {
  const t = clamp01((value - low) / (high - low));
  return t * t * (3 - 2 * t);
}

/**
 * Draws a line of the given thickness with soft edges, keeping the larger
 * value where it crosses what is already drawn. Coordinates are in pixels.
 */
export function drawLine(
  raster: Raster,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
  strength: number,
): void {
  const { width, height, data, wrap } = raster;
  const reach = thickness / 2 + 1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lengthSquared = dx * dx + dy * dy;
  const yEnd = Math.min(height - 1, Math.ceil(Math.max(y0, y1) + reach));
  const xStart = Math.floor(Math.min(x0, x1) - reach);
  const xEnd = Math.ceil(Math.max(x0, x1) + reach);
  for (
    let y = Math.max(0, Math.floor(Math.min(y0, y1) - reach));
    y <= yEnd;
    y++
  ) {
    for (let x = xStart; x <= xEnd; x++) {
      let column = x;
      if (wrap) {
        column = ((x % width) + width) % width;
      } else if (x < 0 || x >= width) {
        continue;
      }
      const px = x + 0.5 - x0;
      const py = y + 0.5 - y0;
      const t =
        lengthSquared === 0 ? 0 : clamp01((px * dx + py * dy) / lengthSquared);
      const distance = Math.hypot(px - dx * t, py - dy * t);
      const value = strength * clamp01(thickness / 2 + 0.5 - distance);
      const index = y * width + column;
      if (value > data[index]) {
        data[index] = value;
      }
    }
  }
}
