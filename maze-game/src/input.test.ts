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

  it('does not repeat while a key is held down', () => {
    const queue = new InputQueue();
    queue.press('forward');
    expect(queue.next()).toBe('forward');
    expect(queue.next()).toBeNull();
    expect(queue.next()).toBeNull();
  });

  it('triggers again only after the key is released and pressed', () => {
    const queue = new InputQueue();
    queue.press('turnLeft');
    expect(queue.next()).toBe('turnLeft');
    queue.press('turnLeft');
    expect(queue.next()).toBeNull();
    queue.release('turnLeft');
    expect(queue.next()).toBeNull();
    queue.press('turnLeft');
    expect(queue.next()).toBe('turnLeft');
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

  it('handles two different keys held at once', () => {
    const queue = new InputQueue();
    queue.press('forward');
    queue.press('turnRight');
    expect(queue.next()).toBe('forward');
    expect(queue.next()).toBe('turnRight');
    expect(queue.next()).toBeNull();
  });

  it('clears everything', () => {
    const queue = new InputQueue();
    queue.press('forward');
    queue.clear();
    expect(queue.next()).toBeNull();
    queue.press('forward');
    expect(queue.next()).toBe('forward');
  });
});
