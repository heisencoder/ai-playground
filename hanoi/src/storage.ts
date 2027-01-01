import { clampLayers, DEFAULT_LAYERS, Game } from './game';

const GAME_KEY = 'hanoi.game';
const LAYERS_KEY = 'hanoi.layers';
const BEST_KEY = 'hanoi.best';

/**
 * Keeps the game in progress, the number of layers and the best results.
 * The browser can refuse storage, and then the game just forgets them.
 */
export class Store {
  constructor(private readonly storage: Storage | null) {}

  private read(key: string): unknown {
    try {
      return JSON.parse(this.storage?.getItem(key) ?? 'null');
    } catch {
      return null;
    }
  }

  private write(key: string, value: unknown): void {
    try {
      this.storage?.setItem(key, JSON.stringify(value));
    } catch {
      // Full or blocked storage is no reason to stop the game.
    }
  }

  loadGame(): Game | null {
    const game = Game.restore(this.read(GAME_KEY));
    return game === null || game.won ? null : game;
  }

  saveGame(game: Game): void {
    this.write(GAME_KEY, game.save());
  }

  loadLayers(): number {
    const value = this.read(LAYERS_KEY);
    return typeof value === 'number' ? clampLayers(value) : DEFAULT_LAYERS;
  }

  saveLayers(layers: number): void {
    this.write(LAYERS_KEY, layers);
  }

  /** The fewest moves this player has needed for a cake of this size. */
  best(layers: number): number | null {
    const value = this.bests()[layers];
    return typeof value === 'number' ? value : null;
  }

  /** Records a finished game and says whether it beat an earlier one. */
  saveResult(layers: number, moves: number): boolean {
    const before = this.best(layers);
    if (before !== null && before <= moves) {
      return false;
    }
    this.write(BEST_KEY, { ...this.bests(), [layers]: moves });
    return before !== null;
  }

  private bests(): Record<number, unknown> {
    const value = this.read(BEST_KEY);
    return typeof value === 'object' && value !== null
      ? (value as Record<number, unknown>)
      : {};
  }
}

/** Even looking at `localStorage` throws where a browser blocks it. */
export function browserStorage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}
