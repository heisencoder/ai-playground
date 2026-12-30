import { CHEST_SECONDS } from './chests';
import { UNLOCK_SECONDS } from './lockeddoors';
import { SECRET_DOOR_SECONDS } from './secretdoors';
import { clamp01, easeInOut } from './math';
import './style.css';
import { Sound } from './audio';
import {
  cameraFocus,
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
  defaultMaxPath,
  gemsOfKind,
  step,
  takeItem,
  type Action,
  type GameState,
  type StepEvent,
} from './game';
import { footingAt } from './floors';
import { Fullscreen } from './fullscreen';
import type { Arrival, ChestOpening } from './floorscene';
import { removeGemLight } from './gemlight';
import { Hud, showWinStats } from './hud';
import { actionForKey, InputQueue } from './input';
import { buildLevels, type Level } from './level';
import { drawFullMap, drawMinimap } from './minimap';
import { pickPalette, type Palette } from './palette';
import { ReplayView } from './replayview';
import { createRng, randomSeed } from './rng';
import {
  isRunFor,
  loadRun,
  replayRun,
  RunLog,
  saveRun,
  type RunConfig,
  type SavedRun,
} from './savedrun';
import {
  buildQuery,
  DEFAULT_FLOORS,
  formatTime,
  loadBest,
  MAX_PATH,
  MAX_SIZE,
  MIN_SIZE,
  parseMaxPath,
  parseSeed,
  parseSize,
  readQuery,
  saveBest,
} from './settings';
import { afterPaint, hideSplash, showSplashError } from './splash';
import { MazeView } from './view3d';

const STEP_DURATION_MS = 100;
const ESCAPE_DURATION_MS = 600;
const MAX_FRAME_MS = 100;

/** How long the camera takes over a step, in milliseconds. */
function stepDuration(event: StepEvent): number {
  if (event.kind === 'escape') {
    return ESCAPE_DURATION_MS;
  }
  if (event.openedChest !== undefined) {
    return CHEST_SECONDS * MS_PER_SECOND;
  }
  if (event.unlockedDoor === true) {
    return UNLOCK_SECONDS * MS_PER_SECOND;
  }
  // The step through a secret door lasts as long as its panel takes to go.
  return event.openedDoor === true
    ? SECRET_DOOR_SECONDS * MS_PER_SECOND
    : STEP_DURATION_MS;
}
const MS_PER_SECOND = 1000;
const CONFETTI_COUNT = 160;

/** Makes the maze of a run, as it is at the start. */
function createRun({ size, seed, floors, maxPath }: RunConfig): GameState {
  return createGame({
    width: size,
    height: size,
    seed,
    floors,
    maxPath: maxPath ?? undefined,
  });
}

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
  private readonly menuMain = byId('menu-main', HTMLDivElement);
  private readonly menuAdvanced = byId('menu-advanced', HTMLDivElement);
  private readonly win = byId('win', HTMLDivElement);
  private readonly sizeInput = byId('size-input', HTMLInputElement);
  private readonly seedInput = byId('seed-input', HTMLInputElement);
  private readonly floorsInput = byId('floors-input', HTMLInputElement);
  private readonly pathInput = byId('path-input', HTMLInputElement);
  private readonly resumeButton = byId('btn-resume', HTMLButtonElement);
  private readonly soundButton = byId('btn-sound', HTMLButtonElement);
  private readonly fullscreen = new Fullscreen([
    byId('btn-fullscreen', HTMLButtonElement),
    byId('btn-win-fullscreen', HTMLButtonElement),
  ]);
  private readonly hud = new Hud();
  private readonly info = byId('info', HTMLDivElement);

  private readonly replay = new ReplayView(() => {
    this.wake();
  });
  private readonly input = new InputQueue();
  private readonly sound = new Sound();
  private state: GameState;
  /** The floors of the maze as the view shows them. */
  private levels: Level[] = [];
  private palette: Palette;
  private transition: Transition | null = null;
  private particles: Particle[] = [];
  private elapsedMs = 0;
  private run: RunConfig;
  private log = new RunLog();
  /** The time on the clock when the run was last stored. */
  private savedMs = 0;
  /** Whether the clock runs: from the first action after the page loads. */
  private started = false;
  private sceneTime = 0;
  private lastFrame = performance.now();
  private minimapWidth = 0;
  private minimapHeight = 0;
  private fullMap = false;
  /** Whether the map on screen no longer shows the state of the game. */
  private mapStale = true;
  private confettiDrawn = false;
  /** Whether the frame loop has stopped because nothing is changing. */
  private asleep = false;

  constructor() {
    const query = readQuery(location.search);
    this.sizeInput.min = String(MIN_SIZE);
    this.sizeInput.max = String(MAX_SIZE);
    this.sizeInput.value = String(query.size);
    this.seedInput.value = query.seed ?? '';
    this.floorsInput.checked = query.floors === DEFAULT_FLOORS;
    this.pathInput.min = '1';
    this.pathInput.max = String(MAX_PATH);
    const fresh = { ...query, seed: query.seed ?? randomSeed() };
    const stored = loadRun(localStorage);
    const saved =
      stored !== null && isRunFor(location.search, stored) ? stored : null;
    this.run = saved?.config ?? fresh;
    this.state = createRun(this.run);
    this.palette = this.paletteFor(this.state);
    this.showLevel();
    if (saved !== null && !this.resume(saved)) {
      // The game no longer makes the maze that the run was in.
      console.warn('The stored run does not fit this version of the game');
      this.run = fresh;
      this.state = createRun(fresh);
      this.palette = this.paletteFor(this.state);
      this.showLevel();
    }
    this.showMaxPath();
    this.resize();
    this.bindEvents();
    this.updateInfo();
    if (this.state.status === 'escaped') {
      this.showWin();
    }
  }

  /**
   * Takes the maze on show, in which nothing has happened yet, to where a
   * stored run of it was left. Returns false if that cannot be done, and the
   * maze is of no use then. The view has to be built before this: it needs
   * the maze as it was before any door in it was opened.
   */
  private resume(saved: SavedRun): boolean {
    if (!replayRun(this.state, saved)) {
      return false;
    }
    // An item that was still coming out of its chest is taken at once.
    takeItem(this.state);
    this.takeGemLights();
    this.view.settle(this.state.floors);
    this.log = new RunLog(saved);
    this.elapsedMs = saved.elapsedMs;
    this.savedMs = saved.elapsedMs;
    this.menu.hidden = true;
    this.sizeInput.value = String(this.run.size);
    this.floorsInput.checked = this.run.floors === DEFAULT_FLOORS;
    // Left blank, so that "Start new maze" makes another one.
    this.seedInput.value = '';
    this.showAddress();
    // Only a tap may fill the screen, and there was none to resume with.
    byId('touch', HTMLDivElement).addEventListener(
      'click',
      () => {
        this.fullscreen.enter();
      },
      { once: true },
    );
    return true;
  }

  /** Puts out the lights of the gems that were taken in a resumed run. */
  private takeGemLights(): void {
    this.state.floors.forEach((floor, index) => {
      const { maze, map, gemLight } = this.levels[index];
      for (const kind of ['sapphire', 'ruby'] as const) {
        const left = gemsOfKind(floor, kind);
        const light = gemLight[kind];
        for (const cell of floor.allGems) {
          if (
            !floor.gems.has(cell) &&
            floor.rubies.has(cell) === (kind === 'ruby')
          ) {
            removeGemLight(light, maze, map, left, cell);
          }
        }
        // All of it at once: what is sent to the graphics card first has
        // to be the whole picture.
        this.view.refreshGemLight(index, kind, {
          column0: 0,
          row0: 0,
          column1: light.columns,
          row1: light.rows,
        });
      }
    });
  }

  /** Puts the maze in the address of the page, to share it or return. */
  private showAddress(): void {
    const { size, seed, floors, maxPath } = this.run;
    history.replaceState(null, '', buildQuery(size, seed, floors, maxPath));
  }

  /** Stores the run, to go on with if the page is left. */
  private save(): void {
    this.savedMs = this.elapsedMs;
    saveRun(localStorage, this.run, this.state, this.log, this.elapsedMs);
  }

  /**
   * Stores the time since the last action when the page goes out of view:
   * on a phone that may be the last the game hears. A page on which nothing
   * has happened stores nothing, so as not to replace a run of another tab.
   */
  private readonly onLeave = (): void => {
    if (this.elapsedMs !== this.savedMs) {
      this.save();
    }
  };

  start(): void {
    requestAnimationFrame((now) => {
      this.frame(now);
      hideSplash();
    });
  }

  /**
   * Whether every later frame would look like the last one: the run is over,
   * which covers the 3D view, and nothing in front of it is moving.
   */
  private get idle(): boolean {
    return (
      this.state.status === 'escaped' &&
      this.transition === null &&
      !this.confettiDrawn &&
      !(this.replay.active && !this.win.hidden)
    );
  }

  /** Starts the frame loop again after a change to an idle screen. */
  private wake(): void {
    if (this.asleep) {
      this.asleep = false;
      this.lastFrame = performance.now();
      requestAnimationFrame(this.frame);
    }
  }

  private get menuOpen(): boolean {
    return !this.menu.hidden;
  }

  private paletteFor(state: GameState): Palette {
    return pickPalette(createRng(`${state.config.seed}:palette`));
  }

  /** Hands the current maze and its fixed lights to the 3D view. */
  private showLevel(): void {
    this.levels = buildLevels(this.state, this.palette);
    this.view.setLevel(this.levels, this.state.stairs);
  }

  /** How many floors the board being played has. */
  private get floorCount(): number {
    return floorCountFor(this.state.config);
  }

  /** Shows the longest passage in the menu: blank when it is the default. */
  private showMaxPath(): void {
    const { maxPath, width } = this.state.config;
    this.pathInput.value = maxPath === undefined ? '' : String(maxPath);
    this.pathInput.placeholder = String(defaultMaxPath(width));
  }

  private newGame(run: RunConfig): void {
    this.run = run;
    this.state = createRun(run);
    this.palette = this.paletteFor(this.state);
    this.showLevel();
    this.transition = null;
    this.particles = [];
    this.elapsedMs = 0;
    this.log = new RunLog();
    this.started = false;
    this.input.clear();
    this.mapStale = true;
    this.menu.hidden = true;
    this.showAdvanced(false);
    this.win.hidden = true;
    this.sizeInput.value = String(run.size);
    this.floorsInput.checked = run.floors === DEFAULT_FLOORS;
    this.showMaxPath();
    this.showAddress();
    this.save();
    this.updateInfo();
    this.wake();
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
    addEventListener('pagehide', this.onLeave);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.onLeave();
      }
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
      this.fullscreen.enter();
      this.newGame({
        size: parseSize(this.sizeInput.value),
        seed: parseSeed(this.seedInput.value) ?? randomSeed(),
        floors: this.floorsInput.checked ? DEFAULT_FLOORS : 1,
        maxPath: parseMaxPath(this.pathInput.value),
      });
    });
    this.resumeButton.addEventListener('click', () => {
      this.fullscreen.enter();
      this.toggleMenu(false);
    });
    byId('btn-advanced', HTMLButtonElement).addEventListener('click', () => {
      this.showAdvanced(true);
    });
    byId('btn-advanced-back', HTMLButtonElement).addEventListener(
      'click',
      () => {
        this.showAdvanced(false);
      },
    );
    this.pathInput.addEventListener('invalid', () => {
      // The browser can only point out a bad value that is on screen.
      this.showAdvanced(true);
    });
    byId('btn-menu', HTMLButtonElement).addEventListener('click', () => {
      this.toggleMenu(!this.menuOpen);
    });
    byId('btn-win-menu', HTMLButtonElement).addEventListener('click', () => {
      this.win.hidden = true;
      this.toggleMenu(true);
    });
    byId('btn-next', HTMLButtonElement).addEventListener('click', () => {
      this.fullscreen.enter();
      this.nextLevel();
    });
    byId('btn-retry', HTMLButtonElement).addEventListener('click', () => {
      this.fullscreen.enter();
      this.newGame(this.run);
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
      if (this.menuOpen && !this.menuAdvanced.hidden) {
        this.showAdvanced(false);
      } else if (this.win.hidden) {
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
    this.showAdvanced(false);
    this.resumeButton.hidden =
      this.state.status !== 'playing' || this.log.empty;
    this.input.clear();
  }

  /** Switches the menu between its main page and the advanced options. */
  private showAdvanced(advanced: boolean): void {
    this.menuMain.hidden = advanced;
    this.menuAdvanced.hidden = !advanced;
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
    this.newGame({
      ...this.run,
      size: Math.min(MAX_SIZE, this.run.size + 1),
      seed: randomSeed(),
    });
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
    this.mapStale = true;
    this.wake();
  }

  private perform(action: Action, now: number): void {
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
    this.log.add(action, this.elapsedMs);
    this.save();
    this.mapStale = true;
    if (event.collectedGem !== null && entered !== null) {
      const { maze, map, gemLight } = this.levels[floor];
      const kind = event.collectedGem;
      const left = gemsOfKind(this.state.floors[floor], kind);
      this.view.refreshGemLight(
        floor,
        kind,
        removeGemLight(gemLight[kind], maze, map, left, entered),
      );
    }
    this.transition = {
      event,
      start: now,
      duration: stepDuration(event),
      newCell: event.firstVisit ? entered : null,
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
    if (event.collectedGem !== null) {
      this.sound.gem(event.collectedGem);
    }
    if (event.unlockedDoor === true) {
      this.sound.unlockDoor();
    }
    if (event.openedChest !== undefined) {
      this.sound.chest(event.openedChest.item);
    }
  }

  private showWin(): void {
    const isBest = saveBest(
      localStorage,
      this.state.config.width,
      this.elapsedMs,
      this.floorCount,
    );
    showWinStats(this.state, this.elapsedMs, this.floorCount, isBest);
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
      if (finished.openedChest !== undefined) {
        takeItem(this.state);
        this.mapStale = true;
      }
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

  /** The chest the player is walking up to for the first time. */
  private opening(now: number): ChestOpening | null {
    const chest = this.transition?.event.openedChest;
    if (this.transition === null || chest === undefined) {
      return null;
    }
    const { event, start, duration } = this.transition;
    return {
      floor: floorOf(event.to),
      chest,
      progress: clamp01((now - start) / duration),
    };
  }

  /**
   * Draws the map again if it has changed: while the player moves or
   * turns, and after anything else that it shows has changed. Standing
   * still costs nothing.
   */
  private drawMap(camera: CameraPose): void {
    if (this.minimap.hidden || !(this.mapStale || this.transition !== null)) {
      return;
    }
    // One more time once the player has come to rest.
    this.mapStale = this.transition !== null;
    if (this.fullMap) {
      const firstLook = this.state.mapTurn === null;
      drawFullMap(
        this.minimapCtx,
        this.state,
        camera,
        this.minimapWidth,
        this.minimapHeight,
        this.state.hasCompass,
      );
      // Which way up the map is has to outlast the page. Before the first
      // action it can be left out: only a compass could change it, and a
      // stored run of another maze is not to be replaced yet.
      if (firstLook && !this.log.empty) {
        this.save();
      }
    } else {
      drawMinimap(
        this.minimapCtx,
        this.state,
        camera,
        this.minimapWidth,
        this.state.hasCompass,
      );
    }
  }

  private drawConfetti(seconds: number): void {
    if (this.particles.length === 0 && !this.confettiDrawn) {
      return;
    }
    this.confettiCtx.clearRect(0, 0, innerWidth, innerHeight);
    this.particles = updateConfetti(this.particles, seconds, innerHeight);
    drawConfetti(this.confettiCtx, this.particles);
    this.confettiDrawn = this.particles.length > 0;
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
    // The 3D view is the costliest thing to draw: leave it out while the
    // fade covers it.
    if (camera.fade < 1) {
      this.view.render({
        camera,
        arrival: this.arrival(now),
        opening: this.opening(now),
        floor: floorOf(this.state.pose),
        floors: this.state.floors,
        torchRange: this.state.torch,
        time: this.sceneTime,
      });
    }
    const fade = String(camera.fade);
    if (this.fade.style.opacity !== fade) {
      this.fade.style.opacity = fade;
    }
    this.drawMap(camera);
    this.hud.update(this.state, this.elapsedMs);
    if (!this.win.hidden) {
      this.replay.update(dt / MS_PER_SECOND);
    }
    this.drawConfetti(dt / MS_PER_SECOND);
    if (this.idle) {
      this.asleep = true;
    } else {
      requestAnimationFrame(this.frame);
    }
  };
}

// Building the maze holds up the page, so the splash screen goes up first.
afterPaint(() => {
  try {
    new App().start();
  } catch (error) {
    // The 3D view could not be created: most likely WebGL 2 is unavailable.
    console.error(error);
    showSplashError(
      'Maze Escape needs WebGL 2, which this browser did not provide.',
    );
  }
});
