import type { Action } from './game';

const KEY_ACTIONS: Readonly<Record<string, Action>> = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'backward',
  ArrowDown: 'backward',
  KeyA: 'turnLeft',
  ArrowLeft: 'turnLeft',
  KeyD: 'turnRight',
  ArrowRight: 'turnRight',
};

/** Maps a KeyboardEvent.code to a game action, if it is a movement key. */
export function actionForKey(code: string): Action | null {
  return Object.hasOwn(KEY_ACTIONS, code) ? KEY_ACTIONS[code] : null;
}

const MAX_QUEUED = 2;

/**
 * Buffers inputs so quick taps during an animation are not lost, and repeats
 * the most recently held input once the buffer is empty.
 */
export class InputQueue {
  private readonly queue: Action[] = [];
  private readonly held: Action[] = [];

  press(action: Action): void {
    if (this.held.includes(action)) {
      return;
    }
    this.held.push(action);
    if (this.queue.length < MAX_QUEUED) {
      this.queue.push(action);
    }
  }

  release(action: Action): void {
    const index = this.held.indexOf(action);
    if (index >= 0) {
      this.held.splice(index, 1);
    }
  }

  /** Next action to perform, or null when idle. */
  next(): Action | null {
    return this.queue.shift() ?? this.held.at(-1) ?? null;
  }

  clear(): void {
    this.queue.length = 0;
    this.held.length = 0;
  }
}
