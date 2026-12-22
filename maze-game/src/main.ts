import './style.css';
import { Sound } from './audio';
import {
  cameraFocus,
  clamp01,
  easeInOut,
  restingCamera,
  sampleCamera,
  type CameraPose,
} from './camera';
import {
  createConfetti,
  drawConfetti,
  updateConfetti,
  type Particle,
} from './confetti';
import { byId, context2d } from './dom';
import {
  burnTorch,
  createGame,
  floorCountFor,
  floorOf,
  gemsCollected,
  step,
  type Action,
  type GameState,
  type StepEvent,
} from './game';
import { buildExitLight } from './exitlight';
import { footingAt } from './floors';
import { buildGemLight } from './gemlight';
import { actionForKey, InputQueue } from './input';
import type { LightMap } from './lightmap';
import { isPlaced } from './maze';
import { drawFullMap, drawMinimap } from './minimap';
import { pickPalette, type Palette } from './palette';
import { ReplayView } from './replayview';
import { createRng, randomSeed } from './rng';
import { MAX_STARS, parTimeMs, starsFor } from './score';
import {
  buildQuery,
  DEFAULT_FLOORS,
  formatTime,
  loadBest,
  MAX_SIZE,
  MIN_SIZE,
  parseSeed,
  parseSize,
  readQuery,
  saveBest,
} from './settings';
import { MazeView, type Arrival } from './view3d';
import { buildTorchLight } from './walltorch';
import { buildMossLight } from './decor';
import { buildTileMap, type TileMap } from './world';

const STEP_DURATION_MS = 100;
const ESCAPE_DURATION_MS = 600;
const MAX_FRAME_MS = 100;
const MS_PER_SECOND = 1000;
const CONFETTI_COUNT = 160;
const COMPASS = ['N', 'E', 'S', 'W'];

interface Transition {
  readonly event: StepEvent;
  readonly start: number;
  readonly duration: number;
  /** The cell being walked into, if it had not been visited before. */
  readonly newCell: number | null;
}

class App {
  private readonly view = new MazeView(byId('view', HTMLCanvasElement));
  private readonly minimap = byId('minimap', HTMLCanvasElement);
  private readonly minimapCtx = context2d(this.minimap);
  private readonly confetti = byId('confetti', HTMLCanvasElement);
  private readonly confettiCtx = context2d(this.confetti);
  private readonly fade = byId('fade', HTMLDivElement);
  private readonly menu = byId('menu', HTMLDivElement);
  private readonly win = byId('win', HTMLDivElement);
  private readonly sizeInput = byId('size-input', HTMLInputElement);
  private readonly seedInput = byId('seed-input', HTMLInputElement);
  private readonly floorsInput = byId('floors-input', HTMLInputElement);
  private readonly resumeButton = byId('btn-resume', HTMLButtonElement);
  private readonly soundButton = byId('btn-sound', HTMLButtonElement);
  private readonly hudTime = byId('hud-time', HTMLElement);
  private readonly hudSteps = byId('hud-steps', HTMLElement);
  private readonly hudGems = byId('hud-gems', HTMLElement);
  private readonly hudTorch = byId('hud-torch', HTMLElement);
  private readonly hudCompass = byId('hud-compass', HTMLElement);
  private readonly info = byId('info', HTMLDivElement);

  private readonly replay = new ReplayView();
  private readonly input = new InputQueue();
  private readonly sound = new Sound();
  private state: GameState;
  /** The tile map of each floor. */
  private maps: TileMap[];
  private palette: Palette;
  private transition: Transition | null = null;
  private particles: Particle[] = [];
  private elapsedMs = 0;
  private started = false;
  private sceneTime = 0;
  private lastFrame = performance.now();
  private minimapWidth = 0;
  private minimapHeight = 0;
  private fullMap = false;

  constructor() {
    const query = readQuery(location.search);
    this.sizeInput.min = String(MIN_SIZE);
    this.sizeInput.max = String(MAX_SIZE);
    this.sizeInput.value = String(query.size);
    this.seedInput.value = query.seed ?? '';
    this.floorsInput.checked = query.floors === DEFAULT_FLOORS;
    this.state = createGame({
      width: query.size,
      height: query.size,
      seed: query.seed ?? randomSeed(),
      floors: query.floors,
    });
    this.maps = this.buildMaps();
    this.palette = this.paletteFor(this.state);
    this.showLevel();
    this.resize();
    this.bindEvents();
    this.updateInfo();
  }

  start(): void {
    requestAnimationFrame(this.frame);
  }

  private get menuOpen(): boolean {
    return !this.menu.hidden;
  }

  private paletteFor(state: GameState): Palette {
    return pickPalette(createRng(`${state.config.seed}:palette`));
  }

  private buildMaps(): TileMap[] {
    return this.state.floors.map(({ maze, decor }) =>
      buildTileMap(maze, decor.grilles, decor.doors),
    );
  }

  private buildGemLight(floor: number): LightMap {
    const { maze, gems } = this.state.floors[floor];
    return buildGemLight(maze, this.maps[floor], gems);
  }

  /** Hands the current maze and its fixed lights to the 3D view. */
  private showLevel(): void {
    this.view.setLevel(
      this.state.floors.map(({ maze, decor, wallTorches }, floor) => {
        const map = this.maps[floor];
        return {
          maze,
          map,
          decor,
          wallTorches,
          palette: this.palette,
          exitLight: isPlaced(maze.exit) ? buildExitLight(maze, map) : null,
          torchLight: buildTorchLight(map, wallTorches),
          mossLight: buildMossLight(map, decor.glowMoss),
          gemLight: this.buildGemLight(floor),
        };
      }),
      this.state.stairs,
    );
  }

  /** How many floors the board being played has. */
  private get floorCount(): number {
    return floorCountFor(this.state.config);
  }

  private newGame(size: number, seed: string, floors: number): void {
    this.state = createGame({ width: size, height: size, seed, floors });
    this.maps = this.buildMaps();
    this.palette = this.paletteFor(this.state);
    this.showLevel();
    this.transition = null;
    this.particles = [];
    this.elapsedMs = 0;
    this.started = false;
    this.input.clear();
    this.menu.hidden = true;
    this.win.hidden = true;
    this.sizeInput.value = String(size);
    this.floorsInput.checked = floors === DEFAULT_FLOORS;
    history.replaceState(null, '', buildQuery(size, seed, floors));
    this.updateInfo();
  }

  private updateInfo(): void {
    const { width, height, seed } = this.state.config;
    const best = loadBest(localStorage, width, this.floorCount);
    const bestText = best === null ? '' : ` · best ${formatTime(best)}`;
    const floors = this.floorCount > 1 ? ` · ${this.floorCount} floors` : '';
    this.info.textContent = `${width}×${height}${floors} · ${this.palette.name} · seed ${seed}${bestText}`;
  }

  private bindEvents(): void {
    addEventListener('resize', () => {
      this.resize();
    });
    addEventListener('blur', () => {
      this.input.clear();
    });
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', (event) => {
      const action = actionForKey(event.code);
      if (action !== null) {
        this.input.release(action);
      }
    });
    byId('menu-form', HTMLFormElement).addEventListener('submit', (event) => {
      event.preventDefault();
      this.sound.unlock();
      this.newGame(
        parseSize(this.sizeInput.value),
        parseSeed(this.seedInput.value) ?? randomSeed(),
        this.floorsInput.checked ? DEFAULT_FLOORS : 1,
      );
    });
    this.resumeButton.addEventListener('click', () => {
      this.toggleMenu(false);
    });
    byId('btn-menu', HTMLButtonElement).addEventListener('click', () => {
      this.toggleMenu(!this.menuOpen);
    });
    byId('btn-win-menu', HTMLButtonElement).addEventListener('click', () => {
      this.win.hidden = true;
      this.toggleMenu(true);
    });
    byId('btn-next', HTMLButtonElement).addEventListener('click', () => {
      this.nextLevel();
    });
    byId('btn-retry', HTMLButtonElement).addEventListener('click', () => {
      this.newGame(
        this.state.config.width,
        this.state.config.seed,
        this.state.config.floors ?? 1,
      );
    });
    this.minimap.addEventListener('click', () => {
      this.toggleFullMap();
    });
    byId('btn-map', HTMLButtonElement).addEventListener('click', () => {
      this.toggleMap();
    });
    this.soundButton.addEventListener('click', () => {
      this.sound.muted = !this.sound.muted;
      this.soundButton.textContent = this.sound.muted ? '🔇' : '🔊';
    });
    this.bindTouchControls();
  }

  private bindTouchControls(): void {
    const buttons = document.querySelectorAll<HTMLButtonElement>(
      '#touch button[data-action]',
    );
    for (const button of buttons) {
      const action = button.dataset.action as Action;
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        this.sound.unlock();
        this.input.press(action);
      });
      for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
        button.addEventListener(type, () => {
          this.input.release(action);
        });
      }
    }
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Escape') {
      if (this.win.hidden) {
        this.toggleMenu(!this.menuOpen);
      }
      return;
    }
    if (event.target instanceof HTMLInputElement) {
      return;
    }
    if (!this.win.hidden) {
      this.onWinKey(event);
      return;
    }
    if (this.menuOpen) {
      return;
    }
    if (event.code === 'KeyM') {
      this.toggleMap();
      return;
    }
    if (event.code === 'KeyF') {
      this.toggleFullMap();
      return;
    }
    const action = actionForKey(event.code);
    if (action !== null) {
      event.preventDefault();
      this.sound.unlock();
      this.input.press(action);
    }
  };

  /** Keys on the "You escaped" screen: Enter for next level, replay keys. */
  private onWinKey(event: KeyboardEvent): void {
    if (event.target instanceof HTMLButtonElement) {
      // Let Enter and Space activate the focused button.
      return;
    }
    if (event.code === 'Enter') {
      this.nextLevel();
    } else if (this.replay.handleKey(event.code)) {
      event.preventDefault();
    }
  }

  private toggleMenu(open: boolean): void {
    this.menu.hidden = !open;
    this.resumeButton.hidden = this.state.status !== 'playing' || !this.started;
    this.input.clear();
  }

  private toggleMap(): void {
    this.minimap.hidden = !this.minimap.hidden;
    this.fullMap = false;
    this.minimap.classList.remove('full');
    this.resize();
  }

  /** Switches between the small map and the map over the whole screen. */
  private toggleFullMap(): void {
    this.fullMap = !this.fullMap;
    this.minimap.hidden = false;
    this.minimap.classList.toggle('full', this.fullMap);
    this.resize();
  }

  private nextLevel(): void {
    const size = Math.min(MAX_SIZE, this.state.config.width + 1);
    this.newGame(size, randomSeed(), this.state.config.floors ?? 1);
  }

  private resize(): void {
    const ratio = devicePixelRatio;
    this.view.resize(innerWidth, innerHeight, ratio);
    this.confetti.width = Math.round(innerWidth * ratio);
    this.confetti.height = Math.round(innerHeight * ratio);
    this.confettiCtx.setTransform(ratio, 0, 0, ratio, 0, 0);

    if (!this.win.hidden) {
      this.replay.resize();
    }

    this.minimapWidth = this.minimap.clientWidth;
    this.minimapHeight = this.minimap.clientHeight;
    this.minimap.width = Math.round(this.minimapWidth * ratio);
    this.minimap.height = Math.round(this.minimapHeight * ratio);
    this.minimapCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  private perform(action: Action, now: number): void {
    const before = this.state.floors.map((floor) => floor.visited.slice());
    const event = step(this.state, action);
    if (event === null) {
      return;
    }
    const floor = floorOf(event.to);
    const entered =
      event.kind === 'move'
        ? event.to.y * this.state.config.width + event.to.x
        : null;
    this.started = true;
    if (event.collectedGem) {
      this.view.setGemLight(floor, this.buildGemLight(floor));
    }
    this.transition = {
      event,
      start: now,
      duration: event.kind === 'escape' ? ESCAPE_DURATION_MS : STEP_DURATION_MS,
      newCell:
        entered !== null && before[floor][entered] === 0 ? entered : null,
    };
    this.playSound(event);
  }

  private playSound(event: StepEvent): void {
    switch (event.kind) {
      case 'move':
        this.sound.step();
        break;
      case 'turn':
        this.sound.turn();
        break;
      case 'bump':
        this.sound.bump();
        break;
      case 'escape':
        this.sound.win();
        break;
    }
    if (event.collectedGem) {
      this.sound.gem();
    }
  }

  private showWin(): void {
    const { width, height } = this.state.config;
    const collected = gemsCollected(this.state);
    const stars = starsFor({
      elapsedMs: this.elapsedMs,
      gemsCollected: collected,
      totalGems: this.state.totalGems,
      width,
      height,
      floors: this.floorCount,
    });
    const isBest = saveBest(
      localStorage,
      width,
      this.elapsedMs,
      this.floorCount,
    );
    byId('win-stars', HTMLElement).textContent =
      '★'.repeat(stars) + '☆'.repeat(MAX_STARS - stars);
    const rows: [string, string][] = [
      ['Time', formatTime(this.elapsedMs) + (isBest ? ' — new best!' : '')],
      ['Par time', formatTime(parTimeMs(width, height, this.floorCount))],
      ['Steps', String(this.state.steps)],
      ['Gems', `${collected}/${this.state.totalGems}`],
    ];
    const stats = byId('win-stats', HTMLElement);
    stats.replaceChildren();
    for (const [label, value] of rows) {
      const term = document.createElement('dt');
      term.textContent = label;
      const detail = document.createElement('dd');
      detail.textContent = value;
      stats.append(term, detail);
    }
    this.win.hidden = false;
    this.replay.show(this.state.floors, this.state.stairs, this.state.history);
    this.particles = createConfetti(
      CONFETTI_COUNT,
      innerWidth,
      innerHeight,
      Math.random,
    );
    this.updateInfo();
  }

  /** The camera, at the height and tilt of the ground under the player. */
  private advance(now: number): CameraPose {
    const camera = this.advanceFlat(now);
    const focus = cameraFocus(camera);
    const footing = footingAt(
      this.state.stairs,
      floorOf(this.state.pose),
      focus.x,
      focus.y,
      camera.angle,
    );
    camera.height = footing.height;
    camera.pitch = footing.pitch;
    return camera;
  }

  private advanceFlat(now: number): CameraPose {
    const playing = this.state.status === 'playing' && !this.menuOpen;
    if (
      this.transition !== null &&
      now - this.transition.start >= this.transition.duration
    ) {
      const finished = this.transition.event;
      this.transition = null;
      if (finished.kind === 'escape') {
        this.showWin();
      }
    }
    if (this.transition === null && playing) {
      const action = this.input.next();
      if (action !== null) {
        this.perform(action, now);
      }
    }
    if (this.transition === null) {
      const camera = restingCamera(this.state.pose);
      camera.fade = this.state.status === 'escaped' ? 1 : 0;
      return camera;
    }
    const { event, start, duration } = this.transition;
    return sampleCamera(event, (now - start) / duration);
  }

  /** How far the floor of a newly entered cell has changed color. */
  private arrival(now: number): Arrival | null {
    if (this.transition === null || this.transition.newCell === null) {
      return null;
    }
    const { newCell, start, duration } = this.transition;
    return {
      floor: floorOf(this.transition.event.to),
      cell: newCell,
      progress: easeInOut(clamp01((now - start) / duration)),
    };
  }

  private updateHud(): void {
    this.hudTime.textContent = formatTime(this.elapsedMs);
    this.hudSteps.textContent = String(this.state.steps);
    this.hudGems.textContent = `${gemsCollected(this.state)}/${this.state.totalGems}`;
    this.hudTorch.textContent = this.state.torch.toFixed(1);
    this.hudCompass.textContent = COMPASS[this.state.pose.dir];
  }

  private readonly frame = (now: number): void => {
    const dt = Math.min(MAX_FRAME_MS, Math.max(0, now - this.lastFrame));
    this.lastFrame = now;
    this.sceneTime += dt / MS_PER_SECOND;
    if (this.started && this.state.status === 'playing' && !this.menuOpen) {
      this.elapsedMs += dt;
      burnTorch(this.state, dt / MS_PER_SECOND);
    }

    const camera = this.advance(now);
    this.view.render({
      camera,
      arrival: this.arrival(now),
      floor: floorOf(this.state.pose),
      floors: this.state.floors,
      torchRange: this.state.torch,
      time: this.sceneTime,
    });
    this.fade.style.opacity = String(camera.fade);

    if (!this.minimap.hidden && this.fullMap) {
      drawFullMap(
        this.minimapCtx,
        this.state,
        camera,
        this.minimapWidth,
        this.minimapHeight,
      );
    } else if (!this.minimap.hidden) {
      drawMinimap(this.minimapCtx, this.state, camera, this.minimapWidth);
    }
    this.updateHud();
    if (!this.win.hidden) {
      this.replay.update(dt / MS_PER_SECOND);
    }

    this.confettiCtx.clearRect(0, 0, innerWidth, innerHeight);
    if (this.particles.length > 0) {
      this.particles = updateConfetti(
        this.particles,
        dt / MS_PER_SECOND,
        innerHeight,
      );
      drawConfetti(this.confettiCtx, this.particles);
    }
    requestAnimationFrame(this.frame);
  };
}

try {
  new App().start();
} catch (error) {
  // The 3D view could not be created: most likely WebGL 2 is unavailable.
  console.error(error);
  byId('info', HTMLDivElement).textContent =
    'Maze Escape needs WebGL 2, which this browser did not provide.';
}
