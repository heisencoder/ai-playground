import { expect, it } from 'vitest';
import { Game } from './game';
import { Store } from './storage';

function memory(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => {
      items.clear();
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

it('starts with 5 layers and remembers another number', () => {
  const store = new Store(memory());
  expect(store.loadLayers()).toBe(5);
  store.saveLayers(8);
  expect(store.loadLayers()).toBe(8);
});

it('brings back a game in progress', () => {
  const store = new Store(memory());
  expect(store.loadGame()).toBeNull();
  const game = new Game(3);
  game.touch(0);
  game.touch(2);
  store.saveGame(game);
  expect(store.loadGame()?.plates).toEqual([[3, 2], [], [1]]);
});

it('keeps the best result for each number of layers', () => {
  const store = new Store(memory());
  expect(store.saveResult(3, 9)).toBe(false);
  expect(store.saveResult(3, 11)).toBe(false);
  expect(store.best(3)).toBe(9);
  expect(store.saveResult(3, 7)).toBe(true);
  expect(store.best(3)).toBe(7);
  expect(store.best(4)).toBeNull();
});

it('does without storage, and with broken contents', () => {
  const none = new Store(null);
  none.saveLayers(8);
  expect(none.loadLayers()).toBe(5);
  const storage = memory();
  storage.setItem('hanoi.game', '{');
  storage.setItem('hanoi.best', '7');
  const store = new Store(storage);
  expect(store.loadGame()).toBeNull();
  expect(store.best(3)).toBeNull();
});
