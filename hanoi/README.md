# Cake Hanoi

Towers of Hanoi with a layer cake: sugar cookies with green frosting, on three
white plates. It is made for a phone in landscape orientation and runs entirely
in the browser.

The picture is drawn with WebGL through [three.js](https://threejs.org/), the
game's only runtime dependency. The cake, plates and table are generated in
code; the only image files are the app icons.

## Playing

- Touch a plate to lift its top layer, then touch the plate it should go to.
  The whole column above and below a plate counts as that plate.
- Touching the same plate again puts the layer back, which is not a move.
- A layer cannot go on top of a smaller one. It stays in the air until it is
  put somewhere it fits.
- The game is won when the whole cake stands on either of the other two
  plates.

The cake has 5 layers at first, and 3 to 10 can be chosen in the menu. The menu
also shows the fewest possible moves and your best result for that size. On a
keyboard, `1`, `2` and `3` touch the plates.

The game in progress, the number of layers and the best results are kept in the
browser's local storage.

On phones and tablets, starting or resuming goes to full screen and locks the
orientation to landscape where the browser allows it. Where it does not, as in
Safari on some iPhones, adding the page to the Home Screen opens it without the
browser's bars.

## Development

Requires Node.js 22 or later.

```sh
npm install
npm run dev      # development server
npm run check    # formatting, lint, types, tests and build
```

| File                | Contents                                            |
| ------------------- | --------------------------------------------------- |
| `src/game.ts`       | The rules, with no drawing or input                 |
| `src/motion.ts`     | How layers move over time; a lift takes 0.1 seconds |
| `src/models.ts`     | Shapes and colors of the cake, plates and table     |
| `src/scene.ts`      | The three.js scene, and fitting it to the screen    |
| `src/storage.ts`    | What is kept between visits                         |
| `src/fullscreen.ts` | Full screen and the landscape lock                  |
| `src/main.ts`       | Input, menus and the drawing loop                   |

## Deployment

`.github/workflows/pages.yml` builds the game and publishes it under `/hanoi/`
on the repository's GitHub Pages site on each push to `main` that touches it.
