# Maze Escape

A first-person maze game that runs entirely in the browser. You start on the
south edge of a grid maze and have to find the glowing exit on the north wall.

The 3D view is a software ray caster written in TypeScript and drawn to a 2D
canvas. There are no runtime dependencies and no image or audio assets.

## Playing

| Key                   | Action                 |
| --------------------- | ---------------------- |
| `W` / `↑`             | Move forward one cell  |
| `S` / `↓`             | Move backward one cell |
| `A` / `←`             | Turn left 90°          |
| `D` / `→`             | Turn right 90°         |
| `M`                   | Toggle the map         |
| `Esc`                 | Open or close the menu |
| `Enter` (after win)   | Next level             |
| `Space` (after win)   | Play or pause replay   |
| `←` / `→` (after win) | Step the replay        |

Each move or turn is animated over 100 ms. One key press is one action:
holding a key does not repeat, so release and press again to keep going.
Presses made during an animation are buffered. On touch devices, on-screen
buttons replace the keyboard.

Features:

- Board size from 2×2 to 40×40 (default 10×10), set in the menu or with
  `?size=`.
- Seeded mazes: the URL is updated to `?size=N&seed=...`, so a maze can be
  shared or replayed. Leave the seed blank for a random one.
- Gems to collect, placed mostly in dead ends.
- An automap that draws what you have seen: the corridor ahead as far as the
  torch reaches (five cells), the sides of each of those cells, and one cell
  into each side passage. Only walls whose faces have been in view are drawn.
  Cells you have walked on are brighter, and leave a faint trail on the floor.
- The exit portal lights nearby floor and walls, but only where there is a
  clear line of sight to it.
- A replay after you escape: a map of the whole maze with the start and exit
  marked and your route animated along it. The replay bar has back-to-start,
  rewind, play/pause, and fast-forward buttons (rewind and fast-forward run
  at 4x) and a slider for scrubbing to any step.
- Up to three stars per run: escaping, collecting every gem, and beating the
  par time (1.2 s per cell).
- Best time per board size, kept in `localStorage`.
- "Next level" grows the board by one cell per side.
- Four color themes, chosen by the seed, and synthesized sound effects.

## Development

Requires Node 22.

```sh
npm install
npm run dev        # dev server
npm run check      # format check, lint, typecheck, tests, build
```

Individual scripts: `format`, `format:check`, `lint`, `typecheck`, `test`,
`test:watch`, `build`, `preview`.

## Layout

| File               | Purpose                                             |
| ------------------ | --------------------------------------------------- |
| `src/rng.ts`       | Seeded random number generator                      |
| `src/maze.ts`      | Maze model and generation (depth-first backtracker) |
| `src/game.ts`      | Game rules: movement, gems, escaping                |
| `src/world.ts`     | Maps the cell grid to world-space tiles             |
| `src/raycaster.ts` | Ray/tile intersection                               |
| `src/renderer.ts`  | Draws walls, floor, ceiling, exit and gems          |
| `src/camera.ts`    | Animation between grid poses                        |
| `src/input.ts`     | Key mapping and input buffering                     |
| `src/settings.ts`  | Size/seed parsing, best times, time formatting      |
| `src/score.ts`     | Par time and star rating                            |
| `src/minimap.ts`   | Map overlay                                         |
| `src/audio.ts`     | Sound effects (Web Audio)                           |
| `src/confetti.ts`  | Win celebration particles                           |
| `src/main.ts`      | DOM wiring and the frame loop                       |

The logic modules are covered by Vitest unit tests (`src/*.test.ts`). The DOM
wiring in `main.ts` and `replayview.ts`, the canvas map drawing, and audio are
not unit tested.

## Deployment

The app is built and published to GitHub Pages under `/maze-game/` by
`.github/workflows/pages.yml`. `vite.config.ts` sets `base: './'` so the build
works under any subpath.
