# Web Dev Racer — build 0.9.27

> Picking this project up to work on it? Start with **[AGENTS.md](AGENTS.md)**: architecture, recipes (adding a power-up or track), tests in `tests/`, and the design decisions so far.

A kart racer for front-end developers. WebAssembly (AssemblyScript) runs the whole race and draws every
pixel into its own linear memory; JS wraps that memory as `ImageData`, puts it on a canvas, and runs the HUD.

## Serving it on GitHub Pages

`.github/workflows/deploy.yml` builds the game and deploys it to GitHub Pages.

1. Push this project to a GitHub repo, on the `main` branch.
2. In the repo go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Push (or run the workflow from the **Actions** tab). The game appears at `https://<you>.github.io/<repo>/`.

The workflow runs `bun install --frozen-lockfile` and `bun run build`, runs a smoke test in a headless browser
(`tests/smoke.py`: starts a race, drives all four tracks, uses every power-up, fails on any error), then publishes `dist/` (the whole game is the one file,
`dist/index.html`, with the Wasm inlined, so there are no paths to configure). Pull requests build and smoke-test but don't deploy, so you see
a broken build before you merge. `dist/`, `build/` and `node_modules/` are git-ignored; CI makes them fresh.

## Playing

**Racers.** You pick one of four cursors, each riding a computer mouse and each with a power-up of its own:

| Cursor | Power-up | Effect |
| --- | --- | --- |
| Arrow (`default`) | `click()` Ripple | A double-click ripple spins out anyone within reach |
| Pointer (`pointer`) | `contextmenu` Right-click | A context menu opens on the racer ahead and "Slow down" is picked: half speed for 4 s |
| I-beam (`text`) | `Ctrl+X, Ctrl+V` Cut & paste | Selects the racer directly ahead, cuts them and pastes them just behind you |
| Grab (`grab`) | `scrollBy()` Grab & pan | Pans you along the racing line at high speed for 1.25 s, ramming anyone in the way |

**Courses.** Four, each about 5,000 to 6,000 units a lap (3 laps), each with its own drum and bass style:

| Course | Look | Music |
|---|---|---|
| Localhost Loop | A design-tool canvas | Early-3D-era jungle |
| Callback Canyon | A code editor at night, a pyramid of doom | Neurofunk |
| Commit Forest | A commit-history graph at sunset, ending in a long jump off a mountain | Rainforest jungle |
| Cascade Falls | Two waterfalls and a lake | Liquid |

Roads are giant scrollbars, item boxes are rows of checkboxes (claim one, it unchecks for 4 s), and every lap is lined with
HTML, JS, CSS and git landmark signs you can bump into. The first course of each page load is random.

**Controls.** <kbd>↑</kbd> <kbd>W</kbd> gas · <kbd>↓</kbd> <kbd>S</kbd> brake · <kbd>←</kbd> <kbd>→</kbd> <kbd>A</kbd> <kbd>D</kbd> steer ·
hold <kbd>Space</kbd> to drift and let go to boost · <kbd>C</kbd> hop · <kbd>E</kbd> / <kbd>X</kbd> / <kbd>Enter</kbd> use item ·
<kbd>M</kbd> sound · <kbd>P</kbd> autopilot · <kbd>F</kbd> full screen · <kbd>Esc</kbd> leave full screen · <kbd>`</kbd> inspector-style tags.
On touch screens there are steer buttons on the left and four action buttons on the right; gas is automatic once you've touched a button.
Starting a race opens the full-screen race view (on desktop too). There's a skippable opening cutscene, and "Watch intro" on the title card replays it.

**Difficulty.** On the title card, pick where the CPUs deploy to. Only the CPUs change; your own kart never does.

| Level | CPUs |
|---|---|
| `dev` | The original tuning: fair, a little forgiving. Slower in corners, ease off when ahead, dither with items |
| `staging` (default) | ~3% faster, keep more speed through corners, boost out of bends, fire items promptly |
| `prod` | ~6.5% faster, corner hard, boost out of bends, push hard when you pull away, roll comeback items often |
| `Friday deploy` | ~9.5% faster, near-perfect in corners, relentless when you pull away, lots of comeback items |

After a win, the results screen offers to race the next level up.

**Power-up lab.** Under the game, every power-up has a checkbox, plus an **only** button and **All on** / **All off**. Untick one and the item
boxes stop handing it out, to you and the CPUs. With the list narrowed, a box gives a random one of what's left, whatever place you're in.
It applies mid-race. From the console: `hmr.wasm.setItemMask(mask)` (bit n = item n, `0xFFFFE` = all).

**Query string.** Handy for linking straight to a course or for testing, and they combine: `index.html?track=falls&intro=0&res=high&cpu=prod`.

| Param | Does |
|---|---|
| `?track=forest` | Opens on that course: `localhost`, `canyon`, `forest`, `falls`, or its place 1 to 4. Unknown values are ignored. |
| `?intro=0` | Skips the opening cutscene (also `off`, `?skipintro`, `?nointro`). |
| `?res=low` | Forces the render size: `low` / `med` / `high` (or 0 to 2). |
| `?cpu=dev` | Sets the difficulty: `dev`, `staging`, `prod`, `friday` (or 0 to 3). |

**Sound.** Your engine, the three rivals' engines (each cursor has its own pitch, they're panned to where the rival is,
fade with distance and drop in pitch as they zoom past), item sounds, the waterfalls, and a new drum and bass track every race.

**Saved in the browser** (`localStorage`, no cookies, no expiry): difficulty, the Power-up lab's item list, resolution, and how many times the
"Press E to use item" hint has shown. Resolution defaults to what suits the screen (320×180 up to 1280×720).


## Build

```sh
# Bun 1.5.0 (package.json pins it): https://bun.sh
bun install          # security settings are in bunfig.toml (minimum release age, no install scripts)
bun run build        # → dist/index.html (one self-contained file, wasm inlined as base64)
```

## Tests

`tests/` has Python scripts (using Playwright) that drive the built page in a headless browser.

```sh
bun run build
python3 -m venv .venv && .venv/bin/pip install -r tests/requirements.txt && .venv/bin/playwright install chromium
.venv/bin/python tests/smoke.py     # pass/fail, ~10 s; this is what CI runs
.venv/bin/python tests/flow9.py     # the others print results to read; see AGENTS.md → Testing for what each checks
```

`smoke.py` only proves nothing crashes and a race runs. The other ~20 scripts check behaviour (each power-up, the
difficulty levels, touch layouts, query-string shortcuts, the Power-up lab) and are run by hand; AGENTS.md has the
table of what each should print. Nothing here has been run on a real tablet.

## Layout

| File | What it is |
| --- | --- |
| `assembly/index.ts` | The Wasm module: sim (karts, items, race), voxel terrain renderer, sky, depth-tested sprites and particles |
| `src/index.html` | The page and the JS host: the track definitions and their painters (heightmap, colour, terrain types), the 3D box-model sprite atlas, the Web Audio synth and music generator, HUD, input, a JS port of the terrain renderer |
| `build.mjs` | Compiles the Wasm with `asc`, inlines it and the fonts into the page, adds the link-preview (Open Graph) tags and copies `assets/og.png` to `dist/` |
| `assets/og.png` | The 1200×630 link-preview image (regenerate with `python3 tests/og_image.py`) |
| `assets/fonts/` | DM Sans, JetBrains Mono and Pixelify Sans (latin, variable weight, SIL OFL) with their license texts |

## How a frame works

1. `step(inputBits)` — fixed 60 Hz sim. Input is a bitmask: up 1, down 2, left 4, right 8, autopilot 16, drift 32, item 64, hop 128.
2. `renderTerrain()` — voxel space: march away from the camera in slices; per column, project the ground height and paint
   upward only where it pokes above what's already drawn (a per-column y-buffer). Writes a 16-bit depth buffer as it goes.
3. `renderSky()` + `renderSprites()` — sky fills whatever the terrain didn't; sprites are scaled from a 16-heading atlas and
   depth-tested, so hills hide karts properly.
4. JS: `putImageData()`, then drain the event queue (`evCount()` / `eventsPtr()`) to drive toasts, the context menu, results.

## Power-ups

| Code | Effect |
| --- | --- |
| `hotReload()` | Speed boost |
| `!important` | 6 s invincible, faster, rams people |
| `throw new Error()` | Thrown forward, bounces off walls |
| `new Promise()` | Homes in on the kart one place ahead |
| `node_modules/` | Dropped behind; spins you out and makes you heavy |
| `draggable="true"` | Drag & Drop: the cursor holds everyone ahead of you in the air for 2.5 s (only rolled when you're behind; `!important` racers are immune) |
| `page(oncall)` | Falls on whoever is leading |
| `click()` | Arrow only: ripple (see above) |
| `contextmenu` | Pointer only: right-click, Slow down |
| `Ctrl+X, Ctrl+V` | I-beam only: cut & paste |
| `scrollBy()` | Grab only: grab & pan |
| `try { } catch` | 8 s: catches Uncaught Exceptions (only those) |
| `visibility: hidden` | 8 s: invisible to everyone else, CPUs can't aim at you; you can still be hit |
| `z-index: 2147483647` | 10 s: drawn on top of everything, drive straight over node_modules |
| `filter: blur(8px)` | Drops a 15 s cloud; driving through it blurs your screen for 2.5 s. A speed-up pad, Hot Reload, Grab & pan or git merge clears it (and keeps you sharp while the boost lasts) |
| `git merge` | Autopilots you to just ahead of the racer in front, ghosting through traffic. Gives up after 5 s; a hit, grab or right-click is a merge conflict. 3rd and 4th only |
| `float: left` | 2 s out of the flow: a straight line over everything to a bit further up the track. Untouchable while floating |
| `pointer-events: none` | 8 s immune to cursor attacks: Drag & Drop, Cut & paste, right-click, `click()` ripple, Grab & pan. Thrown things still hit |
| `git push --force` | Comeback item, 3rd/4th only: you jump up beside the leader (same lap, a little behind, their speed). They aren't moved. Does nothing from 1st |

## Console toys

`hmr.wasm.giveItem(0, 2)` hands you `!important` (items are numbered as in the table, from 1).
`hmr.wasm.giveItem(0, 9)` hands you the Pointer's right-click, whoever you are (8–11 are the cursor power-ups; 12 is try…catch, 13 `visibility: hidden`, 14 `z-index: 2147483647`, 15 `filter: blur(8px)`, 16 `git merge`, 17 `float: left`, 18 `pointer-events: none`, 19 `git push --force`). `hmr.wasm.debugUse(k, item)` makes racer k use an item right now.
`hmr.wasm.debugThrow(3, 0, 2)` throws an Uncaught Exception (3), a Promise (4), node_modules (5) or a blur cloud (15) at kart 0 from kart 2.
`hmr.st.insp = true` shows the inspector-style tags (or press <kbd>`</kbd>).

## Notes from building it

- Both renderers step across rows in 16.16 fixed point; that mattered more than the language choice.
- With the same algorithm on both sides, the Wasm terrain renderer beats the JS port by roughly 1.5× at 1280×720 in a desktop browser.
- The road's height on Commit Forest follows how far round the mountain you are, not the S-bends: following the
  mountain itself made every bend a crest you'd catch air off. Round the summit and down the drop it does follow the
  mountain, so the edge stays an edge.
- Terrain types are painted with pure colours on a canvas and classified per pixel. Antialiased edges blend
  between neighbours, so classify strictly (a white boost pad on a red road has pink edges, not water).

## Adding a track

Add an entry to `TRACKS` in `src/index.html`: control points for the spline (`ctrl`), a road height profile (`prof`,
or `makeProf` to build one from the lap), the land around it (`nat`), kicker ramps, boost pads, item-box rows, a pit
(`pit`, `pitAt: [u, lateral]`, or `null`), landmarks (`monuments`, keys of `MONUMENTS`), optional `trees`, water
(`level`, `dry`, `flows`, `ducks`, `curtain`), zones to keep clear (`clear`), a `music` style, and a theme.
The builder does the rest. The world is `WORLD` × `WORLD` and must match `TEX` in `assembly/index.ts`.
