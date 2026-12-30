import { byId } from './dom';
import { rubiesCollected, type GameState } from './game';
import { MAX_STARS, parTimeMs, starsFor } from './score';
import { formatTime } from './settings';

const COMPASS = ['N', 'E', 'S', 'W'];

/** Sets the text of an element, leaving it alone if it shows that already. */
function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) {
    element.textContent = text;
  }
}

/** The readouts over the view: time, steps, rubies, torch, heading and keys. */
export class Hud {
  private readonly time = byId('hud-time', HTMLElement);
  private readonly steps = byId('hud-steps', HTMLElement);
  private readonly rubies = byId('hud-rubies', HTMLElement);
  private readonly torch = byId('hud-torch', HTMLElement);
  private readonly compass = byId('hud-compass', HTMLElement);
  private readonly compassItem = byId('hud-compass-item', HTMLElement);
  private readonly keys = byId('hud-keys', HTMLElement);
  private readonly keysItem = byId('hud-keys-item', HTMLElement);

  update(state: GameState, elapsedMs: number): void {
    setText(this.time, formatTime(elapsedMs));
    setText(this.steps, String(state.steps));
    setText(this.rubies, `${rubiesCollected(state)}/${state.totalRubies}`);
    setText(this.torch, state.torch.toFixed(1));
    // The heading is shown once the compass is found, and the keys while
    // there are any.
    this.compassItem.hidden = !state.hasCompass;
    setText(this.compass, COMPASS[state.pose.dir]);
    this.keysItem.hidden = state.keys === 0;
    setText(this.keys, String(state.keys));
  }
}

/**
 * Fills in the "You escaped" screen: the stars earned and the figures of
 * the run. `isBest` says whether the time is a new best for the board.
 */
export function showWinStats(
  state: GameState,
  elapsedMs: number,
  floors: number,
  isBest: boolean,
): void {
  const { width, height } = state.config;
  const collected = rubiesCollected(state);
  const stars = starsFor({
    elapsedMs,
    rubiesCollected: collected,
    totalRubies: state.totalRubies,
    width,
    height,
    floors,
  });
  byId('win-stars', HTMLElement).textContent =
    '★'.repeat(stars) + '☆'.repeat(MAX_STARS - stars);
  const rows: [string, string][] = [
    ['Time', formatTime(elapsedMs) + (isBest ? ' — new best!' : '')],
    ['Par time', formatTime(parTimeMs(width, height, floors))],
    ['Steps', String(state.steps)],
    ['Rubies', `${collected}/${state.totalRubies}`],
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
}
