import { describe, expect, it } from 'vitest';
import {
  drawSecretDoor,
  strokeBarredWall,
  strokeDoorway,
  strokeWall,
} from './mapdraw';
import { East, North } from './maze';

/** Records the lines and dots drawn on it. */
function recorder(): {
  ctx: CanvasRenderingContext2D;
  lines: number[][];
  dots: number[][];
} {
  const lines: number[][] = [];
  const dots: number[][] = [];
  let from: number[] = [];
  const ctx = {
    strokeStyle: '#fff',
    fillStyle: '#000',
    beginPath: (): void => undefined,
    moveTo: (x: number, y: number): void => {
      from = [x, y];
    },
    lineTo: (x: number, y: number): void => {
      lines.push([...from, x, y]);
      from = [x, y];
    },
    arc: (x: number, y: number, radius: number): void => {
      dots.push([x, y, radius]);
    },
    stroke: (): void => undefined,
    fill: (): void => undefined,
    save: (): void => undefined,
    restore: (): void => undefined,
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, lines, dots };
}

describe('strokeWall', () => {
  it('draws one line along the side of the cell', () => {
    const { ctx, lines, dots } = recorder();
    strokeWall(ctx, 2, 3, East, 10);
    expect(lines).toEqual([[30, 30, 30, 40]]);
    expect(dots).toHaveLength(0);
  });
});

describe('strokeDoorway', () => {
  it('draws a short line at each side of the opening', () => {
    const { ctx, lines, dots } = recorder();
    strokeDoorway(ctx, 2, 3, East, 10);
    expect(lines).toEqual([
      [30, 30, 30, 32],
      [30, 38, 30, 40],
    ]);
    expect(dots).toHaveLength(0);
  });
});

describe('strokeBarredWall', () => {
  it('draws a short wall at each end and dots for the bars between', () => {
    const { ctx, lines, dots } = recorder();
    strokeBarredWall(ctx, 2, 3, North, 10);
    expect(lines).toHaveLength(2);
    const [first, second] = lines;
    // Along the north side of the cell, from each corner inward.
    expect(first[0]).toBe(20);
    expect(second[2]).toBe(30);
    expect(first[2]).toBeLessThan(second[0]);
    expect(first[2] - first[0]).toBeCloseTo(second[2] - second[0]);
    for (const line of lines) {
      expect(line[1]).toBe(30);
      expect(line[3]).toBe(30);
    }
    // The dots stand in the gap, evenly spaced and well apart.
    expect(dots.length).toBeGreaterThanOrEqual(2);
    dots.forEach(([x, y, radius], i) => {
      expect(y).toBe(30);
      expect(x).toBeGreaterThan(first[2] + radius);
      expect(x).toBeLessThan(second[0] - radius);
      if (i > 0) {
        expect(x - dots[i - 1][0]).toBeGreaterThan(2 * radius);
      }
    });
  });
});

describe('drawSecretDoor', () => {
  function draw(scale: number): { letters: string[]; lines: number[][] } {
    const { ctx, lines } = recorder();
    const letters: string[] = [];
    Object.assign(ctx, {
      translate: (): void => undefined,
      rotate: (): void => undefined,
      strokeText: (): void => undefined,
      fillText: (text: string): void => {
        letters.push(text);
      },
    });
    drawSecretDoor(
      ctx,
      { x: 1, y: 2, dir: East, fartherBeyond: false, found: true },
      scale,
    );
    return { letters, lines };
  }

  it('draws the wall, and an S on it where there is room', () => {
    const { letters, lines } = draw(40);
    expect(lines).toEqual([[80, 80, 80, 120]]);
    expect(letters).toEqual(['S']);
  });

  it('draws only the wall on a small map', () => {
    const { letters, lines } = draw(8);
    expect(lines).toEqual([[16, 16, 16, 24]]);
    expect(letters).toEqual([]);
  });
});
