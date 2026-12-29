/**
 * Fills the screen with the game on phones and tablets, where the address
 * bar of the browser would take up part of it. A page may only do so in
 * answer to a tap, so the game asks on the taps that start or resume it.
 */
export class Fullscreen {
  /** Off once the player has left full screen with the button. */
  private wanted = true;

  constructor(private readonly button: HTMLButtonElement) {
    // Safari on iPhone has no full screen for pages: no button there.
    button.hidden = !(
      document.fullscreenEnabled && matchMedia('(pointer: coarse)').matches
    );
    button.addEventListener('click', () => {
      this.wanted = document.fullscreenElement === null;
      if (this.wanted) {
        this.enter();
      } else {
        void document.exitFullscreen();
      }
    });
  }

  /** Call this from a tap. Does nothing on a computer. */
  enter(): void {
    if (
      this.button.hidden ||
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
