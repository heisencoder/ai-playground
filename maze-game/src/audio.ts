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
