/** Not every browser has this, and TypeScript's own types leave it out. */
interface LockableOrientation {
  lock?: (orientation: 'landscape') => Promise<void>;
}

/**
 * Fills the screen of a phone or tablet with the game and keeps it on its
 * side. A page may only do so in answer to a tap, so the game asks on the
 * taps that start or resume it.
 */
export class Fullscreen {
  /** Off once the player has left full screen with the button. */
  private wanted = true;

  /** Safari on iPhone has no full screen for pages: no buttons there. */
  private readonly available =
    document.fullscreenEnabled && matchMedia('(pointer: coarse)').matches;

  /** Every one of the buttons turns full screen off and on. */
  constructor(buttons: readonly HTMLButtonElement[]) {
    for (const button of buttons) {
      button.hidden = !this.available;
      button.addEventListener('click', () => {
        this.wanted = document.fullscreenElement === null;
        if (this.wanted) {
          this.enter();
        } else {
          void document.exitFullscreen();
        }
      });
    }
  }

  /** Call this from a tap. Does nothing on a computer. */
  enter(): void {
    if (
      !this.available ||
      !this.wanted ||
      document.fullscreenElement !== null
    ) {
      return;
    }
    document.documentElement
      .requestFullscreen({ navigationUI: 'hide' })
      .then(() => {
        // Browsers allow the lock only in full screen.
        const orientation = screen.orientation as LockableOrientation;
        return orientation.lock?.('landscape');
      })
      .catch((error: unknown) => {
        // The game works without full screen and with the phone upright.
        console.warn('Full screen or landscape was refused', error);
      });
  }
}
