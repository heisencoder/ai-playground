import { byId, context2d } from './dom';
import type { Stairway } from './floors';
import type { FloorState, Pose } from './game';
import {
  advancePlayback,
  buildReplayPath,
  FAST_RATE,
  replayLength,
  seek,
  togglePlay,
  toggleRate,
  type Playback,
  sampleReplay,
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
  private floors: readonly FloorState[] = [];
  private stairs: readonly Stairway[] = [];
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

  /** Loads a finished run and starts playing it from the beginning. */
  show(
    floors: readonly FloorState[],
    stairs: readonly Stairway[],
    history: readonly Pose[],
  ): void {
    this.floors = floors;
    this.stairs = stairs;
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
    if (this.floors.length === 0 || this.sizePx === 0) {
      return;
    }
    advancePlayback(this.playback, dt, this.length);
    const { position, rate } = this.playback;
    // The map shows the floor the player was on at this point of the run.
    const floor = sampleReplay(this.points, position).floor ?? 0;
    const { maze, decor } = this.floors[floor] ?? this.floors[0];
    drawReplayMap(
      this.ctx,
      maze,
      this.points,
      position,
      this.sizePx,
      decor.grilles,
      this.stairs,
      floor,
    );
    this.slider.value = String(position);
    this.playButton.textContent = rate === 0 ? '▶' : '⏸';
    const where =
      this.floors.length > 1
        ? ` · ${floor === 0 ? 'upper' : 'lower'} floor`
        : '';
    this.label.textContent = `${Math.round(position)} / ${this.length}${where}`;
  }
}
