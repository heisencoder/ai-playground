import { byId, context2d } from './dom';
import type { Pose } from './game';
import type { Maze } from './maze';
import {
  advancePlayback,
  buildReplayPath,
  FAST_RATE,
  replayLength,
  seek,
  togglePlay,
  toggleRate,
  type Playback,
  type ReplayPoint,
} from './replay';
import { drawReplayMap } from './replaymap';

const SLIDER_STEP = 0.01;

/** The replay map and its transport controls on the "You escaped" screen. */
export class ReplayView {
  private readonly canvas = byId('replay-map', HTMLCanvasElement);
  private readonly ctx = context2d(this.canvas);
  private readonly slider = byId('replay-slider', HTMLInputElement);
  private readonly playButton = byId('replay-play', HTMLButtonElement);
  private readonly label = byId('replay-step', HTMLElement);
  private readonly playback: Playback = { position: 0, rate: 0 };
  private maze: Maze | null = null;
  private grilles: Uint8Array = new Uint8Array(0);
  private points: ReplayPoint[] = [];
  private sizePx = 0;

  constructor() {
    this.slider.step = String(SLIDER_STEP);
    this.slider.addEventListener('input', () => {
      seek(this.playback, Number(this.slider.value), this.length);
    });
    this.playButton.addEventListener('click', () => {
      togglePlay(this.playback, this.length);
    });
    byId('replay-restart', HTMLButtonElement).addEventListener('click', () => {
      seek(this.playback, 0, this.length);
    });
    byId('replay-rewind', HTMLButtonElement).addEventListener('click', () => {
      toggleRate(this.playback, -FAST_RATE);
    });
    byId('replay-forward', HTMLButtonElement).addEventListener('click', () => {
      toggleRate(this.playback, FAST_RATE);
    });
  }

  private get length(): number {
    return replayLength(this.points);
  }

  /**
   * Loads a finished run and starts playing it from the beginning.
   * `grilles` (see Decor.grilles) says which walls have barred openings.
   */
  show(maze: Maze, history: readonly Pose[], grilles: Uint8Array): void {
    this.maze = maze;
    this.grilles = grilles;
    this.points = buildReplayPath(history, true);
    this.playback.position = 0;
    this.playback.rate = 1;
    this.slider.max = String(this.length);
    this.resize();
  }

  /** Matches the canvas backing store to its displayed size. */
  resize(): void {
    this.sizePx = this.canvas.clientWidth;
    const ratio = devicePixelRatio;
    this.canvas.width = Math.round(this.sizePx * ratio);
    this.canvas.height = Math.round(this.sizePx * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  /**
   * Handles a key press while the replay is on screen. Returns true when
   * the key was used.
   */
  handleKey(code: string): boolean {
    switch (code) {
      case 'Space':
        togglePlay(this.playback, this.length);
        return true;
      case 'ArrowLeft':
        seek(this.playback, Math.ceil(this.playback.position) - 1, this.length);
        return true;
      case 'ArrowRight':
        seek(
          this.playback,
          Math.floor(this.playback.position) + 1,
          this.length,
        );
        return true;
      default:
        return false;
    }
  }

  /** Advances playback by `dt` seconds and redraws. */
  update(dt: number): void {
    if (this.maze === null || this.sizePx === 0) {
      return;
    }
    advancePlayback(this.playback, dt, this.length);
    const { position, rate } = this.playback;
    drawReplayMap(
      this.ctx,
      this.maze,
      this.points,
      position,
      this.sizePx,
      this.grilles,
    );
    this.slider.value = String(position);
    this.playButton.textContent = rate === 0 ? '▶' : '⏸';
    this.label.textContent = `${Math.round(position)} / ${this.length}`;
  }
}
