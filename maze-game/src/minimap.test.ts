import { describe, expect, it } from 'vitest';
import { directionAngle } from './camera';
import { DIRECTIONS, East, North, South, West, type Direction } from './maze';
import { fullMapLayout, headingUpTurn, northMark, turnedFit } from './minimap';

describe('fullMapLayout', () => {
  const COLUMNS = 10;
  const ROWS = 8;

  it('centers one floor on the screen', () => {
    const { scale, origins } = fullMapLayout(1000, 600, 1, COLUMNS, ROWS);
    expect(origins).toHaveLength(1);
    expect(origins[0].x + (COLUMNS * scale) / 2).toBeCloseTo(500);
    expect(origins[0].y + (ROWS * scale) / 2).toBeCloseTo(300);
  });

  it('puts two floors side by side on a wide screen', () => {
    const { scale, origins } = fullMapLayout(1000, 600, 2, COLUMNS, ROWS);
    expect(origins[1].y).toBe(origins[0].y);
    expect(origins[1].x).toBeGreaterThanOrEqual(origins[0].x + COLUMNS * scale);
    expect(origins[1].x + COLUMNS * scale).toBeLessThanOrEqual(1000);
  });

  it('puts one above the other on a tall screen', () => {
    const { scale, origins } = fullMapLayout(600, 1000, 2, COLUMNS, ROWS);
    expect(origins[1].x).toBe(origins[0].x);
    expect(origins[1].y).toBeGreaterThanOrEqual(origins[0].y + ROWS * scale);
    expect(origins[1].y + ROWS * scale).toBeLessThanOrEqual(1000);
  });

  it('keeps the largest board inside the screen', () => {
    const { scale, origins } = fullMapLayout(1000, 600, 2, 40, 40);
    for (const origin of origins) {
      expect(origin.x).toBeGreaterThanOrEqual(0);
      expect(origin.y).toBeGreaterThanOrEqual(0);
      expect(origin.x + 40 * scale).toBeLessThanOrEqual(1000);
      expect(origin.y + 40 * scale).toBeLessThanOrEqual(600);
    }
  });
});

describe('northMark', () => {
  const REACH = 50;

  it.each<[string, Direction, number, number]>([
    ['north', North, 0, -REACH],
    ['east', East, -REACH, 0],
    ['south', South, 0, REACH],
    ['west', West, REACH, 0],
  ])('is on the right side for a player facing %s', (_name, dir, x, y) => {
    const mark = northMark(headingUpTurn(directionAngle(dir)), REACH);
    expect(mark.x).toBeCloseTo(x);
    expect(mark.y).toBeCloseTo(y);
  });

  it('follows the edge of the map part-way through a turn', () => {
    const halfway = (directionAngle(North) + directionAngle(East)) / 2;
    const mark = northMark(headingUpTurn(halfway), REACH);
    expect(mark.x).toBeCloseTo(-REACH);
    expect(mark.y).toBeCloseTo(-REACH);
  });
});

describe('turnedFit', () => {
  it('leaves a map alone at a quarter turn', () => {
    for (const dir of DIRECTIONS) {
      expect(turnedFit(headingUpTurn(directionAngle(dir)))).toBeCloseTo(1);
    }
  });

  it('fits the diagonal of a map in its width halfway through a turn', () => {
    expect(turnedFit(Math.PI / 4)).toBeCloseTo(Math.SQRT1_2);
  });
});
