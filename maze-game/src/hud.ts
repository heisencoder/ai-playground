import { byId } from './dom';
import { gemsCollected, type GameState } from './game';
import { MAX_STARS, parTimeMs, starsFor } from './score';
import { formatTime } from './settings';

const COMPASS = ['N', 'E', 'S', 'W'];

/** Sets the text of an element, leaving it alone if it shows that already. */
function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) {
    element.textContent = text;
  }
}

/** The readouts over the view: time, steps, gems, torch and heading. */
export class Hud {
  private readonly time = byId('hud-time', HTMLElement);
  private readonly steps = byId('hud-steps', HTMLElement);
  private readonly gems = byId('hud-gems', HTMLElement);
  private readonly torch = byId('hud-torch', HTMLElement);
  private readonly compass = byId('hud-compass', HTMLElement);

  update(state: GameState, elapsedMs: number): void {
    setText(this.time, formatTime(elapsedMs));
    setText(this.steps, String(state.steps));
    setText(this.gems, `${gemsCollected(state)}/${state.totalGems}`);
    setText(this.torch, state.torch.toFixed(1));
    setText(this.compass, COMPASS[state.pose.dir]);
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
  const collected = gemsCollected(state);
  const stars = starsFor({
    elapsedMs,
    gemsCollected: collected,
    totalGems: state.totalGems,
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
    ['Gems', `${collected}/${state.totalGems}`],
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
