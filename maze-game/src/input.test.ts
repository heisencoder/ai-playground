import { describe, expect, it } from 'vitest';
import { actionForKey, InputQueue } from './input';

describe('actionForKey', () => {
  it.each([
    ['KeyW', 'forward'],
    ['ArrowUp', 'forward'],
    ['KeyS', 'backward'],
    ['ArrowDown', 'backward'],
    ['KeyA', 'turnLeft'],
    ['ArrowLeft', 'turnLeft'],
    ['KeyD', 'turnRight'],
    ['ArrowRight', 'turnRight'],
  ])('maps %s to %s', (code, action) => {
    expect(actionForKey(code)).toBe(action);
  });

  it('ignores other keys', () => {
    expect(actionForKey('Space')).toBeNull();
    expect(actionForKey('toString')).toBeNull();
  });
});

describe('InputQueue', () => {
  it('is idle by default', () => {
    expect(new InputQueue().next()).toBeNull();
  });

  it('keeps a quick tap that was released before being read', () => {
    const queue = new InputQueue();
    queue.press('forward');
    queue.release('forward');
    expect(queue.next()).toBe('forward');
    expect(queue.next()).toBeNull();
  });

  it('repeats a held key until it is released', () => {
    const queue = new InputQueue();
    queue.press('forward');
    expect(queue.next()).toBe('forward');
    expect(queue.next()).toBe('forward');
    queue.release('forward');
    expect(queue.next()).toBeNull();
  });

  it('ignores key auto-repeat while held', () => {
    const queue = new InputQueue();
    queue.press('turnLeft');
    queue.press('turnLeft');
    queue.release('turnLeft');
    expect(queue.next()).toBe('turnLeft');
    expect(queue.next()).toBeNull();
  });

  it('plays buffered taps in order and limits the buffer', () => {
    const queue = new InputQueue();
    for (const action of ['forward', 'turnLeft', 'turnRight'] as const) {
      queue.press(action);
      queue.release(action);
    }
    expect(queue.next()).toBe('forward');
    expect(queue.next()).toBe('turnLeft');
    expect(queue.next()).toBeNull();
  });

  it('prefers the most recently held key', () => {
    const queue = new InputQueue();
    queue.press('forward');
    queue.press('turnRight');
    queue.next();
    queue.next();
    expect(queue.next()).toBe('turnRight');
    queue.release('turnRight');
    expect(queue.next()).toBe('forward');
  });

  it('clears everything', () => {
    const queue = new InputQueue();
    queue.press('forward');
    queue.clear();
    expect(queue.next()).toBeNull();
  });
});
