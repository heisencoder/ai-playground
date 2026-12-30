# Maze Escape

A first-person maze game that runs entirely in the browser. You start on the
south edge of a grid maze and have to find the glowing exit on the north wall.

The 3D view is drawn with WebGL through [three.js](https://threejs.org/), the
game's only runtime dependency: the maze is built as meshes and lit per pixel
by custom shaders. There are no image or audio assets; every texture is
generated in code.

## Playing

| Key                   | Action                 |
| --------------------- | ---------------------- |
| `W` / `↑`             | Move forward one cell  |
| `S` / `↓`             | Move backward one cell |
| `A` / `←`             | Turn left 90°          |
| `D` / `→`             | Turn right 90°         |
| `M`                   | Toggle the map         |
| `F`, or tap the map   | Full-screen map        |
| `Esc`                 | Open or close the menu |
| `Enter` (after win)   | Next level             |
| `Space` (after win)   | Play or pause replay   |
| `←` / `→` (after win) | Step the replay        |

Each move or turn is animated over 100 ms. One key press is one action:
holding a key does not repeat, so release and press again to keep going.
Presses made during an animation are buffered. On touch devices, on-screen
buttons replace the keyboard: in a row near the bottom when the screen is
upright (above the notice Chrome shows there about leaving full screen), and
when it is on its side, forward and backward at the left and the two turns at
the right. Starting or resuming a maze there also hides the browser's address
bar by going to full screen, where the browser allows it (Safari on iPhone
does not); the ⛶ button turns that off and on, during play and on the "You
escaped" screen.

While the game loads, a splash screen covers the page. It stays up with a
message if the game cannot run: when JavaScript is turned off, when the game's
script does not load, or when the browser has no WebGL 2.

Features:

- A menu with the board size and the number of floors, and a second page,
  "Advanced options", with the seed and the max path length.
- Board size from 4×4 to 40×40 (default 10×10), set in the menu or with
  `?size=`.
- Hallways that tend to run straight: half of the time a passage goes straight
  on where it can, and the other half it takes any open direction at random,
  straight on included.
- A way out of about the same length for every maze with the same settings.
  The median number of steps from the south edge to the north edge was
  measured for a range of sizes, one floor and two, and max path lengths, and
  is kept as a table in `src/wayout.ts`. Once a maze is carved, the start and
  exit are chosen so that the way between them is from the median to 10%
  longer, or as close to that as the maze allows. Of 20 such pairs, taken at
  random, the one with the most dead ends in view of the way out is used. If
  the longest way out is under 90% of the median, or the shortest over 120%,
  the maze is carved again, up to two more times; that happens to fewer than
  3% of mazes. Rooms are made after that, and each one on the way can shorten
  it by two steps.
- No dead areas: a part of the maze that can only be reached from the
  hallway in which the exit portal is in view is closed off from it, and
  opened to a part that does not see the portal. So whatever there is to
  explore comes before you see the way out. A wall is not taken out for a
  room where that would make a dead area.
- Two floors, one under the other, joined by stairways (on by default; turn it
  off in the menu or with `?floors=1`). The floors are one maze: apart from
  the ways across a room, there is one route between any two cells, so each
  floor is in separate parts that only the stairways join. The start and the
  exit are placed so that the way out takes at least one stairway. A board gets about a quarter of its size in stairways
  (two or three on 10×10).
- No stairway that ends at once: from the landing at each end there are at
  least 5 to 10 steps to walk, picked at random for each, without another
  stairway (3 on boards under 10×10). Where the maze is carved with less, one
  wall next to that end is taken out and another put up, so that a part of
  the passage behind it now belongs to the stairway, and there is still one
  route between any two cells. Where no such move gives the full number, 5
  steps are enough; a maze without that is carved again. A room is left out
  where it would cut a hallway shorter than 5 (or 3).
- A stairway takes up two cells on both floors, between a landing on each.
  The floor between is one course of bricks thick, so there are nine steps,
  each of long bricks of the color of the floor that take the color of the
  trail once walked. The floor tiles, the steps and the ceiling are mottled
  and grainy like the wall bricks, and each tile has its own shade. Its walls are solid, and the way in has a doorway on
  both floors: at the foot of the stairs always a tall arch, for headroom. More
  moss grows on the lower floor, about twice as much.
- Secret doors: walls that can be walked through. Each looks like any
  other wall but for a panel in the middle of it, two or three bricks wide
  and six high, set back by the width of the mortar and a shade darker.
  On the side that is further from the main path (the shortest way from the
  start to the exit) it is set back twice as far, so that a door is easier
  to see from where it helps the most.
  Walking through one opens it for good: the bricks of the panel fade away
  in about a second and leave a hole with toothed sides, which is an
  opening like any other from then on. A floor has at most the square root
  of the board size of them, and often fewer: one goes only where the walk
  around the wall is at least three times the board size, each is chosen
  with the earlier ones in place so that no two save the same walk, and
  none makes the way from the start to the exit shorter. They may join
  parts of a floor that are otherwise linked only by the stairs. Only
  plain walls become one: no decal, grille, doorway, torch or stairway. A
  door is on the map once the player has walked through it, in purple with
  an S where there is room for the letter; the map of the finished run
  shows all of them, in purple if you saw the wall and in gray if not.
- Rooms of two by two cells, here and there: where a passage curves around
  the free end of a wall, that wall is sometimes taken out. That is only
  done where none of the four cells has a gem, a wall torch, a stairway or
  the exit in it. Every way out of a room has a doorway. In about half of
  the rooms an iron chandelier hangs over the middle, down to the height of
  a doorway, with six small candles that each flicker on their own. All of
  them together give as much light as one wall torch. The light of no two
  chandeliers overlaps.
- Treasure chests, each in a dead end off the main path, which is the shortest
  way from the start to the exit, and with its front to the way in. The first
  step up to one takes two seconds: its lid opens in the first, and in the
  second an item comes out, rises to eye level and is yours. Each kind has its
  own sound. The chest stays open and holds nothing more. Chests are made of
  the same timber as the wooden doorways, with straps of beaten iron and a
  brass lock. There are three kinds of items:
  - A map, one for each floor, in the dead end of that floor that is the
    longest walk from the main path. It adds everything on that floor that
    you have not seen to your maps, in darker colors, but for the secret
    doors.
  - A compass, one for each maze, close to the start: in a dead end within
    about half of the median way out up to 10×10, a quarter from 30×30 and in
    between on the sizes between, or else in the nearest one. Once you have
    it, your heading is shown and the maps mark north.
  - Keys: a tenth of the board size, rounded (1 on 10×10, 4 on 40×40). A key
    opens one locked door, which is a doorway closed with bars and a square
    iron lock, for good: walk into the door and both fade away in a second.
    Barred windows stay shut.

  The keys go where the walk to the main path or to the
  nearest other chest, whichever is shorter, is longest. The smallest boards
  may not have dead ends enough for every chest, since one is always left for
  a gem. No secret or locked door leads into a dead end with a chest.

- Max path length, set in the advanced options or with `?path=`: how many cells a
  passage grows before the maze branches off from somewhere else. It is
  twice the square root of the board size unless set (13 on 40×40); smaller values give shorter passages with more
  junctions and dead ends, and a shorter way out.
- Seeded mazes: the URL is updated to `?size=N&seed=...`, so a maze can be
  shared or replayed. Leave the seed blank for a random one.
- Gems to collect, always in dead ends and never on the shortest way out.
  Some are spread along that way, where the gem or its glow can be seen from
  it, as evenly as the dead ends allow. The others are spread over the rest
  of the maze, so that about as many are in view along a wrong way as along
  the way out. Up to 20×20 nearly every dead end off that way has a gem.
  Larger boards have relatively fewer, since the players there are expected
  to be quicker: about 150 on 30×30 with two floors, and at most 200. Nine in
  ten are blue sapphires and the others red rubies. A gem casts a light of
  its color that fills its own cell and spills into the cells next to it,
  until it is picked up.
- A torch that dims. It starts by lighting five cells ahead and loses range
  with time and with every step into a cell you have not visited. Turns, and
  steps into cells you have visited, cost only the time they take. A
  sapphire adds one cell of range and a ruby five, up to ten. The torch does
  not go below five cells until you have explored 30 new cells. That minimum
  comes down by one for every 30 more, to one cell after 120. The rates
  follow from the gems and the size of the board, and from the pace that a
  board of that size is meant for: 2 seconds a step on 10×10, 1 on 20×20, and
  0.7 on 30×30 and larger. A player who explores at that pace has a little
  over five cells of range on average, and on the larger boards is within a
  cell of the minimum for 11% to 16% of the time. Fewer wrong turns or a
  quicker pace make it brighter. The HUD shows the current range.
- Torches mounted on the walls by a stem, with a flickering flame, mostly
  in long hallways, each lighting two cells around it where there is a
  clear line of sight. One hangs in the cell where you start; they stand
  close together near the start and thin out toward the exit, and the lit
  areas of no two of them overlap. Where one overlaps that of a chandelier,
  the brighter light counts.
- Walls built of single bricks, each one its own small 3D shape with
  slanted edges and a slightly different size, set in mortar that lies a
  little behind their faces. A wall is half a brick thick, so each brick
  runs right through it and shows on both sides. Courses are laid half a
  brick along from one another. At a corner a brick of each wall runs
  through in turn; a wall that ends finishes with a whole brick and half
  a brick in turn; and a wall that meets another butts against it, with
  a full joint of mortar between. A wall with an opening is bonded into the
  walls around it in the same way.
- Details on the walls that vary from maze to maze: moss in several small and
  large shapes, more common toward the south, thicker on some bricks than
  others and darker in the mortar, and twice as common as average on the south
  side of a wall (seen looking north) but half as common on the north side;
  rare glowing moss that lights its cell and the ones next to it a dim yellow,
  more common toward the north, only on the south sides of walls and never
  near a wall torch or a chandelier; cracks that break across bricks and
  follow the mortar between them; water stains; the odd set of tally marks;
  and cobwebs strung across top corners, fixed unevenly to both walls. A web
  casts a shadow only in real light, your torch's or a wall torch's, thrown
  away from that light, and the shadow shifts as the light flickers. No
  pattern appears twice in the same cell or in cells that touch.
- Doorways where a corridor leaves a long hallway, at the entrances of dead
  ends and in every way out of a room, in four styles: a round arch and a
  pointed arch of wedge-shaped stones, a stone lintel on two corner stones,
  and a braced beam of grained timber. Each is built of single stones, like
  the walls, and fits their courses: its sides are half a brick in from the
  ends of the wall, a round arch reaches just under the top course, and a
  lintel takes the place of one course. The bricks around it are cut to fit,
  on a slant where they meet an arch, and mortar fills what is left. Doorways
  do not block movement or light. The exit portal stands inside a stone arch
  of its own.
- Walls you can see through but not walk through: a window or a doorway closed
  with iron bars. A key opens a doorway but not a window. Light passes
  through them into the cell on the other side.
- Locked doors, the barred doorways, link corridors that are otherwise far
  apart: the walk around each is at least the board size, even with every
  secret door and every other locked door open, so no two save the same walk.
  All of them together, secret doors included, make the way from the start to
  the exit no shorter, and none is in a wall of the cell in front of the exit
  portal. There is at least one for each key: where too few walls save a walk
  that long, some save a shorter one, and on the smallest boards a key that
  would open nothing is left out.
- Barred windows are placed mostly where a gem, a wall torch, a chandelier or
  glowing moss is in view through them. The walls to the south, east and west
  of the cell in front of the exit portal always get one, so that the portal
  can be seen from outside, unless that wall belongs to a stairway or has a
  torch, or the hallway that would then see the portal has side passages that
  lead nowhere else: that would be a new dead area.
- Light passes a doorway or a barred opening only through the opening
  itself: between its sides, above its sill and under its top. A window
  throws a patch of light on the wall across from it and leaves the floor
  under it dark, and the wall around an opening stays dark on the side
  away from the light.
- The floor of a cell you enter for the first time changes to the color of
  your trail gradually, as you walk in. The floor of a cell runs to the
  middle of the walls around it, and the floor tiles meet under the middle
  of each wall.
- Every light fades with the square of the distance, and a black fog
  swallows it once it is down to about a tenth of full brightness.
- Close to a strong torch the light goes a little past full brightness,
  up to 1.2 times. Colors lit past what the screen can show fade toward
  white without changing hue. The flicker of your torch does not move the
  edge of the fog, and fades out on the brightest surfaces, so with a
  strong torch the cells around you are lit steadily.
- Glowing moss has a brightness of its own that other light does not add
  to: it looks the same until your torch is brighter than its glow.
- An automap that draws what you have seen: the corridor ahead as far as the
  torch reaches, the sides of each of those cells, and one cell into each side
  passage. Only walls whose faces have been in view are drawn. Cells you have
  walked on are brighter, and leave a faint trail on the floor. Wall torches,
  chandeliers and glowing moss you have seen are marked. A wall with a barred
  opening is drawn as a gap with dots across it, and you see through it:
  straight on along the corridor, or into the one cell behind it when it is
  beside you. A cell farther along the corridor than your torch reaches is
  added too if something else lights it: the cell of a gem, of glowing moss or
  of the exit, and the cell of a wall torch with the cells next to it, and the
  four cells of a room with a chandelier. Its floor, its walls and the lit
  cells right beside it are drawn; the dark cells before it are not. Nothing
  is added around a corner or on a diagonal.
- The exit portal lights nearby floor and walls, but only where there is a
  clear line of sight to it. It lights the inside of the stone arch it
  stands in, but not the face of that arch or of the outer wall around it.
- A replay after you escape: a map of the whole maze with the start and exit
  marked and your route animated along it; with two floors, both are shown
  side by side (one above the other on a tall screen). Walls, doorways and
  stairways you never saw are drawn darker than those on your map. All the
  gems and chests are shown, collected or not, and grayer if you never saw them. The replay bar has back-to-start,
  rewind, play/pause, and fast-forward buttons (rewind and fast-forward run
  at 4x) and a slider for scrubbing to any step.
- The "You escaped" screen fits its window without scrolling: the map takes
  the room that the results leave. It draws only when something on it
  changes, and the 3D view behind it is not drawn at all.
- Up to three stars per run: escaping, collecting every ruby, and beating the
  par time (1.2 s per cell).
- A full-screen map of every floor, side by side (one above the other on a
  tall screen). Stairways are drawn as lines for the steps, shorter toward
  the end that goes down. On every map a doorway is two short lines, one at
  each side of the opening. The full-screen map has a random orientation, which
  stays the same for the whole run: any of its sides may be north. If you
  first open it with a compass, north is at the top. With a compass, a red N
  with an arrow in the corner shows which way north is.
- The small map shows the part of the floor around you, about 10 cells
  across on every board. You stay in the middle, facing up, and the map
  moves and turns with you. Once you have the compass, a red N marks
  north on it.
- Best time per board size and number of floors, kept in `localStorage`.
- A run that goes on after the page is left, by the back button, by closing
  the tab or by a reload: it is kept in `localStorage` with every step, and
  the page goes straight back into it, with the clock and the torch stopped
  until the first key or button. A finished run comes back with its results
  and replay. One run is kept, the last one played. An address that names
  another maze opens that one instead, and the stored run is replaced only
  once that maze is started or walked in. What is stored is the settings of
  the maze and the player's actions with their times, so a run is lost if an
  update of the game makes a different maze from the same seed.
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

| File                  | Purpose                                               |
| --------------------- | ----------------------------------------------------- |
| `src/rng.ts`          | Seeded random number generator                        |
| `src/math.ts`         | Angles, easing and hashes shared by the other files   |
| `src/maze.ts`         | Maze model: cells, walls and directions               |
| `src/carve.ts`        | Maze generation (depth-first backtracker)             |
| `src/walks.ts`        | Distances and routes through a maze, on all floors    |
| `src/wayout.ts`       | Median way out; picks the start and the exit          |
| `src/stairhalls.ts`   | Lengthens the hallways at the ends of stairways       |
| `src/wallmoves.ts`    | Moves walls of a maze that has been carved            |
| `src/endview.ts`      | Where the portal is in view from; removes dead areas  |
| `src/gems.ts`         | How many gems there are, and where                    |
| `src/game.ts`         | Game rules: movement, gems, torch, escaping           |
| `src/torch.ts`        | Torch range limits and dimming rates                  |
| `src/rooms.ts`        | Rooms of two by two cells: where, and their middles   |
| `src/secretdoors.ts`  | Secret doors: which walls, to shorten long walks back |
| `src/lockeddoors.ts`  | Locked doors: which barred doorways stay, and keys    |
| `src/chests.ts`       | Treasure chests: where, with what, and how they open  |
| `src/chestmeshes.ts`  | Meshes for the chests                                 |
| `src/doorlock.ts`     | The mesh of the lock on a locked door, and keyholes   |
| `src/itemmeshes.ts`   | Meshes for the map, the compass and the key           |
| `src/itemart.ts`      | The drawing on the map and the dial of the compass    |
| `src/craft.ts`        | Builds chests and items from blocks, turned parts     |
| `src/shortcuts.ts`    | Finds the walls that would save the longest walks     |
| `src/walltorch.ts`    | Wall torch placement; light of torches, chandeliers   |
| `src/falloff.ts`      | Inverse-square light falloff and the fog that ends it |
| `src/lightmap.ts`     | Occluded light maps for fixed lights, with blending   |
| `src/gemlight.ts`     | Light cast by the remaining gems                      |
| `src/decor.ts`        | Placement of decals, moss, doorways and barred walls  |
| `src/doorframe.ts`    | Shapes and stones of doorways and barred openings     |
| `src/decals.ts`       | Procedural images for moss, stains, marks and cobwebs |
| `src/raster.ts`       | Line drawing shared by the procedural images          |
| `src/world.ts`        | Maps the cell grid to world-space tiles               |
| `src/raycaster.ts`    | Walks a ray through the tiles, for lines of sight     |
| `src/chunks.ts`       | Splits the maze into chunks, and finds those in view  |
| `src/torchlight.ts`   | Brightness and flicker of the player's torch          |
| `src/lighttexture.ts` | Packs the fixed lights into one image for the shaders |
| `src/bricks.ts`       | Lays every brick of the walls                         |
| `src/meshbuilder.ts`  | Collects quads and triangles into one mesh            |
| `src/mazegeometry.ts` | Meshes for walls, floor, bars, lights and cobwebs     |
| `src/textures.ts`     | The plain bond of the bricks, and the cracks over it  |
| `src/shaders.ts`      | GLSL for lighting, walls, chests, gems, flames, etc.  |
| `src/level.ts`        | The tile map and fixed lights of each floor           |
| `src/gpu.ts`          | Texture helpers, and disposal of GPU resources        |
| `src/floorscene.ts`   | The three.js scene of one floor, and the stairs       |
| `src/view3d.ts`       | Renderer, camera and per-frame updates                |
| `src/camera.ts`       | Animation between grid poses                          |
| `src/fullscreen.ts`   | Full screen on phones and tablets                     |
| `src/input.ts`        | Key mapping and input buffering                       |
| `src/settings.ts`     | Size/seed parsing, best times, time formatting        |
| `src/savedrun.ts`     | Stores the run being played, and brings it back       |
| `src/score.ts`        | Par time and star rating                              |
| `src/minimap.ts`      | Map overlay and full-screen map                       |
| `src/floors.ts`       | Two-floor maze generation, stairways, footing         |
| `src/audio.ts`        | Sound effects (Web Audio)                             |
| `src/confetti.ts`     | Win celebration particles                             |
| `src/hud.ts`          | The readouts over the view, and the win statistics    |
| `src/main.ts`         | DOM wiring and the frame loop                         |

The logic modules, including the mesh builders and the light image, are
covered by Vitest unit tests (`src/*.test.ts`). The shaders and the WebGL
drawing in `view3d.ts` and `floorscene.ts`, the DOM wiring in `main.ts`,
`hud.ts`, `fullscreen.ts` and `replayview.ts`, the
canvas map drawing, and audio are not unit tested.

## Deployment

The app is built and published to GitHub Pages under `/maze-game/` by
`.github/workflows/pages.yml`. `vite.config.ts` sets `base: './'` so the build
works under any subpath.
