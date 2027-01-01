import './style.css';
import { Fullscreen } from './fullscreen';
import {
  clampLayers,
  fewestMoves,
  Game,
  MAX_LAYERS,
  MIN_LAYERS,
  type TouchResult,
} from './game';
import { ACROSS_MS, DROP_MS, LIFT_MS, Motion } from './motion';
import {
  CakeScene,
  hoverHeight,
  layerHeight,
  plateX,
  restHeight,
} from './scene';
import { browserStorage, Store } from './storage';

const PLATE_NAMES = ['Left plate', 'Middle plate', 'Right plate'];
const MESSAGE_MS = 1800;
/** How long the finished cake takes to turn around once. */
const SPIN_MS = 1600;

function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) {
    throw new Error(`No ${type.name} with the id ${id}`);
  }
  return element;
}

function plural(count: number, word: string): string {
  return `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`;
}

class App {
  private readonly store = new Store(browserStorage());
  private readonly canvas = byId('view', HTMLCanvasElement);
  private readonly scene = new CakeScene(this.canvas);
  private readonly fullscreen = new Fullscreen([
    byId('btn-fullscreen', HTMLButtonElement),
    byId('btn-win-fullscreen', HTMLButtonElement),
  ]);

  private readonly plates = byId('plates', HTMLElement);
  private readonly plateButtons = [
    ...this.plates.querySelectorAll<HTMLButtonElement>('button'),
  ];
  private readonly toolbar = byId('toolbar', HTMLElement);
  private readonly menu = byId('menu', HTMLElement);
  private readonly win = byId('win', HTMLElement);
  private readonly message = byId('message', HTMLElement);
  private readonly playButton = byId('btn-play', HTMLButtonElement);
  private readonly resumeButton = byId('btn-resume', HTMLButtonElement);

  private game: Game;
  /** The number of layers chosen in the menu. */
  private layers: number;
  /** One for each layer, the smallest first. */
  private motions: Motion[] = [];
  private spinAt = -Infinity;
  private frame = 0;
  private messageTimer = 0;

  constructor() {
    this.game = this.store.loadGame() ?? new Game(this.store.loadLayers());
    this.layers = this.game.layers;
    this.setGame(this.game);
    this.listen();
    this.resize();
    this.openMenu();
    this.playButton.disabled = false;
  }

  private listen(): void {
    this.plateButtons.forEach((button, plate) => {
      // Acting on the press rather than the release saves a moment.
      button.addEventListener('pointerdown', (event) => {
        if (event.button === 0) {
          this.touchPlate(plate);
        }
      });
      // Clicks from a keyboard or a screen reader have no press before them.
      button.addEventListener('click', (event) => {
        if (event.detail === 0) {
          this.touchPlate(plate);
        }
      });
    });
    byId('btn-fewer', HTMLButtonElement).addEventListener('click', () => {
      this.chooseLayers(this.layers - 1);
    });
    byId('btn-more', HTMLButtonElement).addEventListener('click', () => {
      this.chooseLayers(this.layers + 1);
    });
    this.playButton.addEventListener('click', () => {
      this.start(this.layers);
    });
    this.resumeButton.addEventListener('click', () => {
      this.play();
    });
    byId('btn-menu', HTMLButtonElement).addEventListener('click', () => {
      this.openMenu();
    });
    byId('btn-again', HTMLButtonElement).addEventListener('click', () => {
      this.start(this.game.layers);
    });
    byId('btn-next', HTMLButtonElement).addEventListener('click', () => {
      if (this.game.layers < MAX_LAYERS) {
        this.start(this.game.layers + 1);
      } else {
        this.setGame(new Game(this.game.layers));
        this.openMenu();
      }
    });
    addEventListener('keydown', (event) => {
      const plate = ['1', '2', '3'].indexOf(event.key);
      if (plate >= 0 && !event.repeat && !this.plates.inert) {
        this.touchPlate(plate);
      }
    });
    addEventListener('resize', () => {
      this.resize();
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.draw();
    });
    // Long presses would otherwise open a menu over the game.
    addEventListener('contextmenu', (event) => {
      event.preventDefault();
    });
  }

  /** Shows `game`, each layer at rest on its plate. */
  private setGame(game: Game): void {
    this.game = game;
    this.spinAt = -Infinity;
    this.scene.setLayerCount(game.layers);
    this.motions = [];
    game.plates.forEach((plate, i) => {
      plate.forEach((layer, below) => {
        this.motions[layer - 1] = new Motion({
          x: plateX(i),
          y: restHeight(below, game.layers),
        });
      });
    });
    this.showState();
    this.draw();
  }

  private start(layers: number): void {
    this.layers = layers;
    this.store.saveLayers(layers);
    this.setGame(new Game(layers));
    this.store.saveGame(this.game);
    this.play();
  }

  private play(): void {
    this.fullscreen.enter();
    this.menu.hidden = true;
    this.win.hidden = true;
    this.toolbar.hidden = false;
    this.plates.inert = false;
  }

  private openMenu(): void {
    this.layers = this.game.layers;
    this.menu.hidden = false;
    this.win.hidden = true;
    this.toolbar.hidden = true;
    this.plates.inert = true;
    this.showMenu();
  }

  private chooseLayers(layers: number): void {
    this.layers = clampLayers(layers);
    // A game that has not begun shows the chosen cake right away.
    if (this.game.moves === 0) {
      this.setGame(new Game(this.layers));
      this.store.saveLayers(this.layers);
      this.store.saveGame(this.game);
    }
    this.showMenu();
  }

  private showMenu(): void {
    const begun = this.game.moves > 0;
    const best = this.store.best(this.layers);
    byId('layers', HTMLOutputElement).value = plural(this.layers, 'layer');
    byId('btn-fewer', HTMLButtonElement).disabled = this.layers <= MIN_LAYERS;
    byId('btn-more', HTMLButtonElement).disabled = this.layers >= MAX_LAYERS;
    byId('goal', HTMLElement).textContent =
      `Fewest possible: ${plural(fewestMoves(this.layers), 'move')}` +
      (best === null ? '' : ` · Your best: ${best.toLocaleString('en-US')}`);
    this.resumeButton.hidden = !begun;
    this.playButton.textContent = begun ? 'New game' : 'Play';
    this.playButton.classList.toggle('primary', !begun);
  }

  private touchPlate(plate: number): void {
    const from = this.game.lifted ?? plate;
    const result = this.game.touch(plate);
    if (result.type === 'none') {
      return;
    }
    const now = performance.now();
    this.animate(result, from, plate, now);
    if (result.type === 'tooBig') {
      this.say('That layer is too big to go there.');
    } else {
      this.say('');
    }
    if (result.type === 'move') {
      this.store.saveGame(this.game);
      if (this.game.won) {
        this.finish(now);
      }
    }
    this.showState();
    this.draw();
  }

  private animate(
    result: Exclude<TouchResult, { type: 'none' }>,
    from: number,
    to: number,
    now: number,
  ): void {
    const motion = this.motions[result.layer - 1];
    const count = this.game.layers;
    const hover = hoverHeight(count);
    if (result.type === 'tooBig') {
      motion.wobble(now);
      return;
    }
    if (result.type === 'lift') {
      motion.follow([{ to: { x: plateX(from), y: hover }, ms: LIFT_MS }], now);
      return;
    }
    const below = this.game.plates[to].length - 1;
    const drop = {
      to: { x: plateX(to), y: restHeight(below, count) },
      ms: DROP_MS,
    };
    if (result.type === 'putBack') {
      motion.follow([drop], now);
      return;
    }
    // A quick second touch can come before the layer is all the way up.
    const { y } = motion.at(now);
    const rest = restHeight(this.game.plates[from].length, count);
    const left = Math.max(0, (hover - y) / (hover - rest));
    motion.follow(
      [
        { to: { x: plateX(from), y: hover }, ms: LIFT_MS * left },
        { to: { x: plateX(to), y: hover }, ms: ACROSS_MS },
        drop,
      ],
      now,
    );
  }

  private finish(now: number): void {
    const { layers, moves } = this.game;
    const fewest = fewestMoves(layers);
    const record = this.store.saveResult(layers, moves);
    const result =
      moves === fewest
        ? 'the fewest possible!'
        : `and the fewest possible is ${fewest.toLocaleString('en-US')}.`;
    byId('win-text', HTMLElement).textContent =
      `You moved ${plural(layers, 'layer')} in ${plural(moves, 'move')}, ${result}` +
      (record ? ' That is a new best.' : '');
    byId('btn-next', HTMLButtonElement).textContent =
      layers < MAX_LAYERS ? `Try ${plural(layers + 1, 'layer')}` : 'Menu';
    this.plates.inert = true;
    const landed = ACROSS_MS + DROP_MS + LIFT_MS;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.spinAt = now + landed;
    }
    this.toolbar.hidden = true;
    setTimeout(() => {
      this.win.hidden = false;
    }, landed + 250);
  }

  private say(text: string): void {
    clearTimeout(this.messageTimer);
    this.message.classList.toggle('shown', text !== '');
    if (text !== '') {
      this.message.textContent = text;
      this.messageTimer = setTimeout(() => {
        this.message.classList.remove('shown');
        this.message.textContent = '';
      }, MESSAGE_MS);
    }
  }

  private showState(): void {
    const { moves, plates, lifted } = this.game;
    byId('moves', HTMLElement).textContent = moves.toLocaleString('en-US');
    byId('moves-unit', HTMLElement).textContent =
      moves === 1 ? 'move' : 'moves';
    this.plateButtons.forEach((button, i) => {
      button.ariaLabel =
        `${PLATE_NAMES[i]}, ${plural(plates[i].length, 'layer')}` +
        (lifted === i ? ', top layer lifted' : '');
    });
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.canvas;
    if (clientWidth === 0 || clientHeight === 0) {
      return;
    }
    this.scene.resize(clientWidth, clientHeight);
    const first = this.scene.plateBorder(0) * 100;
    const second = this.scene.plateBorder(1) * 100;
    this.plates.style.gridTemplateColumns = `${first}% ${second - first}% ${100 - second}%`;
    this.draw();
  }

  /** Draws the next frame, and goes on for as long as something moves. */
  private draw(): void {
    if (this.frame !== 0) {
      return;
    }
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const now = performance.now();
      const spin = Math.min(1, Math.max(0, (now - this.spinAt) / SPIN_MS));
      const turn = spin * spin * (3 - 2 * spin) * Math.PI * 2;
      const swing = layerHeight(this.game.layers) * 0.4;
      this.motions.forEach((motion, i) => {
        const { x, y } = motion.at(now);
        const at = { x: x + motion.swing(now) * swing, y };
        this.scene.placeLayer(i + 1, at, turn);
      });
      this.scene.render();
      if (
        now < this.spinAt + SPIN_MS ||
        this.motions.some((motion) => motion.busy(now))
      ) {
        this.draw();
      }
    });
  }
}

try {
  new App();
} catch (error) {
  console.error(error);
  byId('intro', HTMLElement).textContent =
    'Cake Hanoi could not start. It needs a browser with WebGL 2.';
}
