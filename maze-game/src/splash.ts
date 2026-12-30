import { byId } from './dom';

/** How long the splash screen takes to fade; matches `index.html`. */
const FADE_MS = 300;

/** Runs `callback` once the browser has drawn the page as it is now. */
export function afterPaint(callback: () => void): void {
  requestAnimationFrame(() => {
    setTimeout(callback);
  });
}

/** Fades out the splash screen, then removes it. */
export function hideSplash(): void {
  const splash = byId('splash', HTMLDivElement);
  splash.classList.add('done');
  setTimeout(() => {
    splash.remove();
  }, FADE_MS);
}

/** Leaves the splash screen up, with the reason the game cannot start. */
export function showSplashError(message: string): void {
  byId('splash-status', HTMLParagraphElement).textContent = message;
}
