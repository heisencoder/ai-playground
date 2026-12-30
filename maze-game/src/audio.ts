import { CHEST_LID_SHARE, CHEST_SECONDS, type Item } from './chests';
import type { GemKind } from './torch';

type Wave = OscillatorType;

interface Tone {
  readonly frequency: number;
  readonly endFrequency?: number;
  readonly duration: number;
  readonly wave: Wave;
  readonly volume: number;
  readonly delay?: number;
}

const WIN_NOTES = [523.25, 659.25, 783.99, 1046.5];
const WIN_NOTE_SPACING = 0.11;
/** The notes that sound as an item comes out of a chest. */
const ITEM_NOTES: Readonly<
  Record<
    Item,
    {
      readonly notes: readonly number[];
      readonly spacing: number;
      readonly duration: number;
      readonly wave: Wave;
      readonly volume: number;
    }
  >
> = {
  // A soft run upward, as of paper being unrolled.
  map: {
    notes: [392, 440, 493.88, 587.33, 659.25, 783.99],
    spacing: 0.07,
    duration: 0.22,
    wave: 'triangle',
    volume: 0.13,
  },
  // Two pairs of long notes that swing to and fro like its needle.
  compass: {
    notes: [659.25, 987.77, 659.25, 987.77],
    spacing: 0.2,
    duration: 0.42,
    wave: 'sine',
    volume: 0.13,
  },
  // Quick, bright and metallic: a jingle.
  key: {
    notes: [2093, 2637, 2349.3, 3136, 2637, 3520],
    spacing: 0.055,
    duration: 0.14,
    wave: 'square',
    volume: 0.035,
  },
};
const SILENCE = 0.0001;

/** Small synthesized sound effects; no audio assets required. */
export class Sound {
  muted = false;
  private context: AudioContext | null = null;

  /** Must be called from a user gesture before sounds can play. */
  unlock(): void {
    try {
      this.context ??= new AudioContext();
      void this.context.resume();
    } catch {
      this.context = null;
    }
  }

  step(): void {
    this.play({
      frequency: 150,
      endFrequency: 90,
      duration: 0.07,
      wave: 'triangle',
      volume: 0.12,
    });
  }

  turn(): void {
    this.play({
      frequency: 320,
      endFrequency: 380,
      duration: 0.05,
      wave: 'sine',
      volume: 0.05,
    });
  }

  bump(): void {
    this.play({
      frequency: 90,
      endFrequency: 45,
      duration: 0.12,
      wave: 'square',
      volume: 0.1,
    });
  }

  gem(kind: GemKind): void {
    this.play({ frequency: 880, duration: 0.09, wave: 'sine', volume: 0.14 });
    this.play({
      frequency: 1318.5,
      duration: 0.16,
      wave: 'sine',
      volume: 0.14,
      delay: 0.07,
    });
    if (kind === 'ruby') {
      this.play({
        frequency: 1760,
        duration: 0.3,
        wave: 'sine',
        volume: 0.14,
        delay: 0.14,
      });
    }
  }

  /** A lid creaks open, and then what was under it comes out. */
  chest(item: Item): void {
    const lidSeconds = CHEST_SECONDS * CHEST_LID_SHARE;
    this.play({
      frequency: 70,
      endFrequency: 130,
      duration: lidSeconds * 0.8,
      wave: 'sawtooth',
      volume: 0.05,
    });
    const { notes, spacing, ...tone } = ITEM_NOTES[item];
    notes.forEach((frequency, i) => {
      this.play({ ...tone, frequency, delay: lidSeconds + i * spacing });
    });
  }

  /** A key turns in a lock. */
  unlockDoor(): void {
    [1400, 900].forEach((frequency, i) => {
      this.play({
        frequency,
        endFrequency: frequency / 2,
        duration: 0.06,
        wave: 'square',
        volume: 0.06,
        delay: i * 0.12,
      });
    });
  }

  win(): void {
    WIN_NOTES.forEach((frequency, i) => {
      this.play({
        frequency,
        duration: 0.3,
        wave: 'triangle',
        volume: 0.14,
        delay: i * WIN_NOTE_SPACING,
      });
    });
  }

  private play(tone: Tone): void {
    const context = this.context;
    if (this.muted || context === null) {
      return;
    }
    const start = context.currentTime + (tone.delay ?? 0);
    const end = start + tone.duration;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = tone.wave;
    oscillator.frequency.setValueAtTime(tone.frequency, start);
    if (tone.endFrequency !== undefined) {
      oscillator.frequency.exponentialRampToValueAtTime(tone.endFrequency, end);
    }
    gain.gain.setValueAtTime(tone.volume, start);
    gain.gain.exponentialRampToValueAtTime(SILENCE, end);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(end);
  }
}
