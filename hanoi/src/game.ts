/** The rules of the puzzle, with no drawing or input in them. */

export const MIN_LAYERS = 3;
export const MAX_LAYERS = 10;
export const DEFAULT_LAYERS = 5;
export const PLATE_COUNT = 3;

/** The plate that the cake starts on. */
export const START_PLATE = 0;

/** What a touch on a plate did. */
export type TouchResult =
  | { readonly type: 'none' }
  | { readonly type: 'lift'; readonly layer: number }
  | { readonly type: 'putBack'; readonly layer: number }
  | { readonly type: 'move'; readonly layer: number }
  | { readonly type: 'tooBig'; readonly layer: number };

/** A game as it is kept between visits. */
export interface SavedGame {
  /** The layers on each plate from the bottom up; layer 1 is the smallest. */
  readonly plates: readonly (readonly number[])[];
  readonly moves: number;
}

export function clampLayers(count: number): number {
  return Math.min(MAX_LAYERS, Math.max(MIN_LAYERS, Math.round(count)));
}

/** The fewest moves that bring a cake of this many layers to another plate. */
export function fewestMoves(layers: number): number {
  return 2 ** layers - 1;
}

export class Game {
  readonly layers: number;
  private readonly stacks: number[][];
  private moveCount = 0;
  private liftedFrom: number | null = null;

  constructor(layers: number) {
    this.layers = clampLayers(layers);
    this.stacks = Array.from({ length: PLATE_COUNT }, () => []);
    for (let layer = this.layers; layer >= 1; layer--) {
      this.stacks[START_PLATE].push(layer);
    }
  }

  /** Brings back a saved game, or returns null if `value` is not one. */
  static restore(value: unknown): Game | null {
    if (typeof value !== 'object' || value === null) {
      return null;
    }
    const { plates, moves } = value as Partial<
      Record<keyof SavedGame, unknown>
    >;
    if (
      !Array.isArray(plates) ||
      plates.length !== PLATE_COUNT ||
      !plates.every((plate): plate is unknown[] => Array.isArray(plate)) ||
      typeof moves !== 'number' ||
      !Number.isSafeInteger(moves) ||
      moves < 0
    ) {
      return null;
    }
    const all = plates.flat();
    const inOrder = plates.every((plate) =>
      plate.every(
        (layer, i) => i === 0 || Number(layer) < Number(plate[i - 1]),
      ),
    );
    const complete = all.every(
      (layer) =>
        Number.isInteger(layer) &&
        Number(layer) >= 1 &&
        Number(layer) <= all.length,
    );
    if (
      all.length < MIN_LAYERS ||
      all.length > MAX_LAYERS ||
      new Set(all).size !== all.length ||
      !inOrder ||
      !complete
    ) {
      return null;
    }
    const game = new Game(all.length);
    plates.forEach((plate, i) => {
      game.stacks[i] = plate.map(Number);
    });
    game.moveCount = moves;
    return game;
  }

  /** The state to save. A lifted layer counts as still on its plate. */
  save(): SavedGame {
    return { plates: this.stacks.map((s) => [...s]), moves: this.moveCount };
  }

  get moves(): number {
    return this.moveCount;
  }

  /** The layers on each plate from the bottom up, a lifted one included. */
  get plates(): readonly (readonly number[])[] {
    return this.stacks;
  }

  /** The plate whose top layer is in the air, if any. */
  get lifted(): number | null {
    return this.liftedFrom;
  }

  /** Won once the whole cake stands on a plate other than the first. */
  get won(): boolean {
    return this.stacks.some(
      (stack, i) => i !== START_PLATE && stack.length === this.layers,
    );
  }

  /**
   * The first touch lifts the top layer of a plate, and the second one puts
   * it down. A layer that does not fit there stays in the air.
   */
  touch(plate: number): TouchResult {
    if (this.won) {
      return { type: 'none' };
    }
    const target = this.stacks[plate];
    if (this.liftedFrom === null) {
      const layer = target.at(-1);
      if (layer === undefined) {
        return { type: 'none' };
      }
      this.liftedFrom = plate;
      return { type: 'lift', layer };
    }
    const source = this.stacks[this.liftedFrom];
    const layer = source[source.length - 1];
    if (plate === this.liftedFrom) {
      this.liftedFrom = null;
      return { type: 'putBack', layer };
    }
    const top = target.at(-1);
    if (top !== undefined && top < layer) {
      return { type: 'tooBig', layer };
    }
    source.pop();
    target.push(layer);
    this.liftedFrom = null;
    this.moveCount++;
    return { type: 'move', layer };
  }
}
