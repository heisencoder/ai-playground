import { describe, expect, it } from 'vitest';
import { emptyDecor } from './decor';
import { createFloor } from './game';
import { MAP_COLORS, UNSEEN_COLORS } from './mapdraw';
import { cellIndex, East, sideIndex, West } from './maze';
import {
  drawReplayBackdrop,
  drawReplayProgress,
  type ReplayFloor,
} from './replaymap';
import { buildMaze } from './testing';
import { createKnowledge } from './visibility';

const WIDTH = 4;
const SIZE_PX = 400;

/** Records the colors of what is drawn on it. */
function recorder(): {
  ctx: CanvasRenderingContext2D;
  /** The color of each letter written. */
  letters: string[];
  /** The colors of the dots, from left to right as they were drawn. */
  dots: string[];
  /** The color and the length of each line. */
  lines: { color: string; length: number }[];
} {
  const letters: string[] = [];
  const dots: string[] = [];
  const lines: { color: string; length: number }[] = [];
  let from = [0, 0];
  const nothing = (): void => undefined;
  const ctx = {
    strokeStyle: '',
    fillStyle: '',
    save: nothing,
    restore: nothing,
    translate: nothing,
    rotate: nothing,
    fillRect: nothing,
    beginPath: nothing,
    closePath: nothing,
    stroke: nothing,
    fill: nothing,
    strokeText: nothing,
    fillText: (): void => {
      letters.push(ctx.fillStyle);
    },
    arc: (): void => {
      dots.push(ctx.fillStyle);
    },
    moveTo: (x: number, y: number): void => {
      from = [x, y];
    },
    lineTo: (x: number, y: number): void => {
      const length = Math.hypot(x - from[0], y - from[1]);
      lines.push({ color: ctx.strokeStyle, length });
    },
  };
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    letters,
    dots,
    lines,
  };
}

/** A row of cells of which the player has seen only the first. */
function halfSeen(): ReplayFloor {
  const nowhere = { x: -1, y: -1 };
  const maze = buildMaze(WIDTH, 1, [[1, 0, East]], nowhere, nowhere);
  const seen = createKnowledge(maze);
  seen.cells[0] = 1;
  seen.features[0] = 1;
  seen.edges[0] = 0b1111;
  const { doors, grilles } = emptyDecor(maze);
  return { maze, seen, doors, grilles };
}

describe('the map of a finished run', () => {
  it('shows a secret door in purple if it was seen, else like the walls', () => {
    const { ctx, letters } = recorder();
    const floor: ReplayFloor = {
      ...halfSeen(),
      secrets: [
        { x: 0, y: 0, dir: East, fartherBeyond: false, found: false },
        { x: 2, y: 0, dir: East, fartherBeyond: false, found: false },
      ],
    };
    drawReplayBackdrop(ctx, [floor], [], SIZE_PX, SIZE_PX, []);
    expect(letters).toHaveLength(2);
    expect(letters).toContain(MAP_COLORS.secret);
    expect(letters).toContain(UNSEEN_COLORS.wall);
  });

  it('shows every gem, grayer if it was never seen', () => {
    const { ctx, dots } = recorder();
    const gems = [0, WIDTH - 1];
    const floor: ReplayFloor = { ...halfSeen(), gems };
    drawReplayProgress(ctx, [floor], [], 0, SIZE_PX, SIZE_PX);
    expect(dots).toEqual([MAP_COLORS.sapphire, UNSEEN_COLORS.sapphire]);
    dots.length = 0;
    const withRubies = { ...floor, rubies: new Set(gems) };
    drawReplayProgress(ctx, [withRubies], [], 0, SIZE_PX, SIZE_PX);
    expect(dots).toEqual([MAP_COLORS.ruby, UNSEEN_COLORS.ruby]);
  });

  it('shows a doorway as two short lines', () => {
    const floor = halfSeen();
    const { maze, doors } = floor;
    const shortLines = (): string[] => {
      const { ctx, lines } = recorder();
      drawReplayBackdrop(ctx, [floor], [], SIZE_PX, SIZE_PX, []);
      const cell = Math.max(...lines.map(({ length }) => length));
      return lines
        .filter(({ length }) => length < cell / 2)
        .map(({ color }) => color);
    };
    expect(shortLines()).toEqual([]);
    doors[sideIndex(maze, 1, 0, East)] = 1;
    expect(shortLines()).toEqual([UNSEEN_COLORS.wall, UNSEEN_COLORS.wall]);
    doors[sideIndex(maze, 2, 0, West)] = 1;
    expect(shortLines()).toHaveLength(4);
  });
});

describe('the gems a floor starts with', () => {
  it('are kept when they are collected', () => {
    const { maze } = halfSeen();
    const gem = cellIndex(maze, 1, 0);
    const floor = createFloor(maze, new Set([gem]));
    floor.gems.delete(gem);
    expect(floor.allGems).toEqual([gem]);
  });
});
