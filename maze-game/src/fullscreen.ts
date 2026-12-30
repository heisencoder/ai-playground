/**
 * Fills the screen with the game on phones and tablets, where the address
 * bar of the browser would take up part of it. A page may only do so in
 * answer to a tap, so the game asks on the taps that start or resume it.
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
        this.toggle();
      });
    }
  }

  private toggle(): void {
    this.wanted = document.fullscreenElement === null;
    if (this.wanted) {
      this.enter();
    } else {
      void document.exitFullscreen();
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
      .catch((error: unknown) => {
        // The game plays just as well with the address bar in view.
        console.warn('Full screen was refused', error);
      });
  }
}
