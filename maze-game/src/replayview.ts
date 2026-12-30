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
  type ReplayPoint,
} from './replay';
import {
  drawReplayBackdrop,
  drawReplayProgress,
  type ReplayFloor,
} from './replaymap';

const SLIDER_STEP = 0.01;

/** The replay map and its transport controls on the "You escaped" screen. */
export class ReplayView {
  private readonly canvas = byId('replay-map', HTMLCanvasElement);
  private readonly ctx = context2d(this.canvas);
  private readonly slider = byId('replay-slider', HTMLInputElement);
  private readonly playButton = byId('replay-play', HTMLButtonElement);
  private readonly label = byId('replay-step', HTMLElement);
  private readonly playback: Playback = { position: 0, rate: 0 };
  /** The part of the map that stays the same while the replay plays. */
  private readonly backdrop = document.createElement('canvas');
  private readonly backdropCtx = context2d(this.backdrop);
  private floors: readonly ReplayFloor[] = [];
  private stairs: readonly Stairway[] = [];
  private points: ReplayPoint[] = [];
  private widthPx = 0;
  private heightPx = 0;
  /** Whether the screen no longer shows the state of the playback. */
  private stale = false;

  /** `onChange` is called when there is something new to draw. */
  constructor(private readonly onChange: () => void) {
    this.slider.step = String(SLIDER_STEP);
    this.slider.addEventListener('input', () => {
      seek(this.playback, Number(this.slider.value), this.length);
      this.changed();
    });
    this.playButton.addEventListener('click', () => {
      togglePlay(this.playback, this.length);
      this.changed();
    });
    byId('replay-restart', HTMLButtonElement).addEventListener('click', () => {
      seek(this.playback, 0, this.length);
      this.changed();
    });
    byId('replay-rewind', HTMLButtonElement).addEventListener('click', () => {
      toggleRate(this.playback, -FAST_RATE);
      this.changed();
    });
    byId('replay-forward', HTMLButtonElement).addEventListener('click', () => {
      toggleRate(this.playback, FAST_RATE);
      this.changed();
    });
  }

  /** Whether the replay is moving or has something left to draw. */
  get active(): boolean {
    return this.stale || this.playback.rate !== 0;
  }

  private changed(): void {
    this.stale = true;
    this.onChange();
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
    this.floors = floors.map(
      ({ maze, decor, seen, secrets, allGems, rubies, chests }) => ({
        maze,
        doors: decor.doors,
        grilles: decor.grilles,
        seen,
        secrets,
        gems: allGems,
        rubies,
        chests,
      }),
    );
    this.stairs = stairs;
    // Two floors are shown side by side, or one above the other.
    this.canvas.classList.toggle('two', floors.length > 1);
    this.points = buildReplayPath(history, true);
    this.playback.position = 0;
    this.playback.rate = 1;
    this.slider.max = String(this.length);
    this.resize();
  }

  /** Matches the map to its displayed size. */
  resize(): void {
    this.widthPx = this.canvas.clientWidth;
    this.heightPx = this.canvas.clientHeight;
    const ratio = devicePixelRatio;
    this.canvas.width = Math.round(this.widthPx * ratio);
    this.canvas.height = Math.round(this.heightPx * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.backdrop.width = this.canvas.width;
    this.backdrop.height = this.canvas.height;
    this.backdropCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawReplayBackdrop(
      this.backdropCtx,
      this.floors,
      this.points,
      this.widthPx,
      this.heightPx,
      this.stairs,
    );
    this.changed();
  }

  /**
   * Handles a key press while the replay is on screen. Returns true when
   * the key was used.
   */
  handleKey(code: string): boolean {
    switch (code) {
      case 'Space':
        togglePlay(this.playback, this.length);
        this.changed();
        return true;
      case 'ArrowLeft':
        seek(this.playback, Math.ceil(this.playback.position) - 1, this.length);
        this.changed();
        return true;
      case 'ArrowRight':
        seek(
          this.playback,
          Math.floor(this.playback.position) + 1,
          this.length,
        );
        this.changed();
        return true;
      default:
        return false;
    }
  }

  /** Advances playback by `dt` seconds and redraws if anything changed. */
  update(dt: number): void {
    if (!this.active) {
      return;
    }
    this.stale = false;
    advancePlayback(this.playback, dt, this.length);
    const { position, rate } = this.playback;
    this.ctx.clearRect(0, 0, this.widthPx, this.heightPx);
    if (this.backdrop.width > 0 && this.backdrop.height > 0) {
      this.ctx.drawImage(
        this.backdrop,
        0,
        0,
        this.backdrop.width / devicePixelRatio,
        this.backdrop.height / devicePixelRatio,
      );
    }
    drawReplayProgress(
      this.ctx,
      this.floors,
      this.points,
      position,
      this.widthPx,
      this.heightPx,
    );
    this.slider.value = String(position);
    this.playButton.textContent = rate === 0 ? '▶' : '⏸';
    this.label.textContent = `${Math.round(position)} / ${this.length}`;
  }
}
