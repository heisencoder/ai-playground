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
 * Turns key presses into actions, one action per press. Holding a key does
 * not repeat: the key must be released before it can trigger again. Presses
 * made during an animation are buffered so quick taps are not lost.
 */
export class InputQueue {
  private readonly queue: Action[] = [];
  private readonly held = new Set<Action>();

  press(action: Action): void {
    if (this.held.has(action)) {
      // Still down from an earlier press (or keyboard auto-repeat).
      return;
    }
    this.held.add(action);
    if (this.queue.length < MAX_QUEUED) {
      this.queue.push(action);
    }
  }

  release(action: Action): void {
    this.held.delete(action);
  }

  /** Next action to perform, or null when idle. */
  next(): Action | null {
    return this.queue.shift() ?? null;
  }

  clear(): void {
    this.queue.length = 0;
    this.held.clear();
  }
}
