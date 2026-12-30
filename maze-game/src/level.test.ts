import { describe, expect, it } from 'vitest';
import { createGame, gemsOfKind } from './game';
import { buildGemLight } from './gemlight';
import { buildLevels } from './level';
import { isPlaced } from './maze';
import { PALETTES } from './palette';
import { tileOfCell } from './world';

describe('buildLevels', () => {
  const state = createGame({ width: 8, height: 8, seed: 'levels', floors: 2 });
  const levels = buildLevels(state, PALETTES[0]);

  it('makes a level of every floor, with a tile map of its maze', () => {
    expect(levels).toHaveLength(2);
    levels.forEach((level, floor) => {
      expect(level.maze).toBe(state.floors[floor].maze);
      expect(level.map.width).toBe(tileOfCell(level.maze.width));
      expect(level.map.height).toBe(tileOfCell(level.maze.height));
    });
  });

  it('gives the glow of the exit to the floor that has the exit only', () => {
    const withExit = levels.filter((level) => level.exitLight !== null);
    expect(withExit).toHaveLength(1);
    expect(isPlaced(withExit[0].maze.exit)).toBe(true);
    expect(withExit[0].exitLight?.data.some((value) => value > 0)).toBe(true);
  });

  it.each(['sapphire', 'ruby'] as const)(
    'lights each floor with its own gems: %s',
    (kind) => {
      levels.forEach((level, floor) => {
        const gems = gemsOfKind(state.floors[floor], kind);
        expect(level.gemLight[kind].data.some((value) => value > 0)).toBe(
          gems.length > 0,
        );
        expect(level.gemLight[kind].data).toEqual(
          buildGemLight(level.maze, level.map, gems).data,
        );
      });
    },
  );
});
