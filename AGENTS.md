# AGENTS.md — Web Dev Racer

Notes for whoever (human or AI agent) picks this project up next. Read this first, then `README.md`
for the player-facing description. Current build: **1.0.0**.

## What this is

A cute, web-dev-themed kart racer that runs in a browser. Four racers are **mouse cursors riding
computer mice** (Arrow, Pointer, I-beam, Grab) on **roads drawn as giant scrollbars**, through four
courses, with CSS/JS-flavoured power-ups (`!important`, `throw new Error()`, `node_modules/`,
`filter: blur(8px)` …). It's a personal side project, played mostly on an **iPad / iPhone (Safari)** and
on desktop, and hosted on **GitHub Pages**.

- **WebAssembly (AssemblyScript)** runs the whole race *and* draws every pixel into a framebuffer.
- **JavaScript** in one HTML page builds the tracks, paints the sprite atlas, blits the framebuffer
  to a `<canvas>`, and owns the HUD, sound/music, input, cutscene and settings.
- The build inlines the Wasm **and the fonts** as base64, so the output is **one self-contained
  `dist/index.html`** (~440 KB) that works from `file://`, any static host, or GitHub Pages and makes **no
  requests to other hosts**. No runtime dependencies, no bundler. The fonts (DM Sans, JetBrains Mono, Pixelify
  Sans; latin, variable, OFL) are in `assets/fonts/` with their licenses and are embedded by `build.mjs` at the
  `/*__FONTS__*/` marker in `src/index.html`.

## Quick start

```bash
# Bun 1.5.0 is the only toolchain (package.json pins it; CI uses `bun-version: 1.5.0`). No Node, no pnpm.
bun install --frozen-lockfile   # installs AssemblyScript 0.28 (the only dependency)
bun run build     # assembly/index.ts -> build/hmr.wasm -> inlined into dist/index.html
open dist/index.html            # or: bunx serve dist
```

Handy URLs while working (query params are read by the page):

| Param | Effect |
|---|---|
| `?intro=0` (also `off`, `skip`, `no`, `false`, `none`; or `?skipintro`, `?nointro`) | Skip the opening cutscene |
| `?track=forest` | Open on a course: name match (`localhost`, `canyon`, `forest`, `falls`) or tab number `1`–`4`. Unknown → random course |
| `?cpu=dev\|staging\|prod\|friday` (or `0`–`3`) | CPU difficulty, beating the saved choice |
| `?res=low\|med\|high` (or `0`–`2`) | Force render size 320×180 / 640×360 / 1280×720, beating the automatic pick and the saved choice |

e.g. `dist/index.html?intro=0&track=falls&res=high`.

## Repo layout

```
assembly/index.ts      ~2,100 lines. The Wasm half: sim + renderer. AssemblyScript.
src/index.html         ~3,650 lines. The page: CSS, markup, and all the JS (tracks, atlas, sound,
                       HUD, cutscene, input, boot). Contains the placeholders "__WASM_BASE64__" and "/*__FONTS__*/".
build.mjs              Runs asc, then replaces the placeholders with the base64 Wasm and fonts -> dist/index.html
assets/fonts/          The three bundled fonts (woff2) + their OFL licenses; see its README
tests/                 Playwright (Python) browser checks. See "Testing".
.github/workflows/deploy.yml   GitHub Pages: bun install, bun run build, smoke test, deploy dist/ on push to main
README.md              Player-facing: how to play, difficulty, query string, power-ups, build and tests (no per-build changelog)
build/, dist/          Generated (git-ignored)
```

asc flags (in `build.mjs`): `-O3 --runtime stub --noAssert --initialMemory 1500`. The **stub runtime
has no GC**: never allocate in the per-frame path (no `new`, no arrays or strings in `step`/render).
Everything is preallocated `StaticArray`s and fixed-size pools.

## Architecture

### The JS ↔ Wasm boundary

- **Only numbers cross.** JS writes inputs/settings via exported setters and reads state via exported
  getters (`kX(k)`, `kSpeed(k)`, `kItem(k)`, `kBlur(k)` …, one per kart field the HUD needs).
- **Shared memory.** Wasm exports pointers (`framebufferPtr`, `heightPtr`, `colorPtr`, `typesPtr`,
  `atlasDataPtr`, `waypointsPtr`, `boxesPtr`, `gridDataPtr`, `propsPtr`, `overlayPtr`, `eventsPtr` …).
  JS builds typed-array views on `wasm.memory.buffer` and fills/reads them directly.
- **Events.** Wasm calls `emit(type, a, b, c)` into a ring (`EV_CAP` = 96). Each frame JS drains it and
  calls `onEvent(type, a, b, c)` in `src/index.html`, which plays sounds, shows toasts, etc.
  Tests set `window.__ev = []` to record every event as `[type, a, b, c]`.
- **Pixels** are u32 `0xAABBGGRR` (little-endian RGBA), so the framebuffer drops straight into `ImageData`.
- **Per-kart screen overlay** (`overlayPtr`, written by `writeOverlay`): screen x, top y, depth, visible.
  JS uses it to position HTML name tags, status tags and the right-click menu over karts.

### Sim (assembly/index.ts)

- Fixed **60 Hz** step (`step(inputBits)`), up to 5 catch-up steps per frame. Durations are in ticks
  (60 = 1 s).
- World is **2048×2048** world units, one texel per unit (`TEX`), with 6 mip levels. Terrain types:
  `T_GRASS, T_ROAD, T_SAND, T_WALL, T_BOOST (speed-up pad), T_WATER (respawn)`.
- `NK = 4` karts (`karts[0]` is the player). `class Kart` holds everything: position/velocity,
  lap/place/progress, `item`/`roulette`/`hold`, and **timers for each status effect** (`boost`,
  `invinc`, `spin`, `heavy`, `guard`, `hidden`, `ztop`, `blur`, `sharp`, `throttle`, `pan`, `respawn` …).
  **Every timer must also be zeroed in `reset()`** (the long `kt.boost = 0; kt.invinc = 0; …` line).
- Phases: `PH_DEMO` (attract mode behind the title card), `PH_COUNT`, `PH_RACE`, `PH_DONE`.
- Input bits: `IN_UP 1, IN_DOWN 2, IN_LEFT 4, IN_RIGHT 8, IN_AUTO 16 (autopilot), IN_DRIFT 32,
  IN_ITEM 64, IN_HOP 128`.
- CPU drivers: `ai(k, kt)` steers along waypoints and decides when to use items (the
  `if (kt.item != I_NONE && kt.roulette == 0)` block). Helpers `someoneAhead/Near/Behind`,
  `threatNear`, `nodeAhead` (these skip `visibility: hidden` karts).
- Projectiles: one pool (`NPROJ = 24`) of parallel arrays `jOn, jKind, jX/jY/jZ, jVX/jVY, jOwner,
  jTarget, jAge`. `spawnProj(...)` and `updateProj()`; node_modules and blur clouds are stationary.
  `hit(victim, cause, by)` applies a spin-out (returns false if `!important`, respawning or spinning).
- Item boxes are **checkboxes**: rows of 4, all checked; claiming one unchecks it for a while and
  starts the roulette (`kt.roulette = 70`), which ends in `rollItem(place, char, k)`.

### Renderer (assembly/index.ts, "Rendering")

Voxel-space terrain (`renderTerrain`, column by column with a y-buffer), then sky (`renderSky`), then
depth-tested sprites and particles (`renderSprites`, u16 depth buffer). Sprites come from a 64×64-per-
frame, 16-heading atlas painted by JS (`buildAtlas`). `blitA` (alpha) and `blitTop` (ignore depth, used
by z-index) are module-level flags read by the blitter. There's also a slower JS terrain renderer
(`jsTerrain`) for comparison, selectable in the developer panel inside the game window, under the race view (frame budget, renderer, resolution, camera). The backquote key toggles inspector tags over the karts.

### Page (src/index.html) sections, in order

Small helpers · tracks (`TRACKS` array, `makeTrack`, `THEMES`) · heightmap · painting the maps ·
sprite atlas (cursor-on-mouse models) · scenery (landmarks: giant HTML tags / JS functions / CSS rules)
· minimap · JS terrain renderer · memory views · **sound** (`Sound`: Web Audio SFX + procedural drum &
bass, a style per track: jungle / dark / forest / liquid) · **HUD** (`hud()`, `placeTags()`, chips,
toasts, `onEvent`) · settings and tracks (`applyRes`, `loadTrack`, `syncUI`) · full-screen race view
(`setBig`, `layoutBig`) · input (`KEYMAP`, touch pads) · the loop (`frame`) · opening cutscene
(`Intro`) · boot (power-up lab, query params, `autoRes`, `boot()`).

`window.hmr` is the console/test handle: `{ intro, st, wasm, mem, T, startRace, showResults,
loadTrack, roster, CHARS, Sound, … }`. **Keep it**; the tests depend on it.

### Persistence

`localStorage`: `wdr.items` (power-up lab mask), `wdr.res` (resolution the player picked), `wdr.cpu`
(difficulty 0–3). Everything
else in `st` resets on a fresh load (the first course is random unless `?track=`).

## Reference tables

### Items (`I_*` in Wasm = index into `ITEMS` in the page)

| # | Item | Notes |
|---|---|---|
| 1 | `hotReload()` Hot Reload | boost 90 ticks; clears blur |
| 2 | `!important` | `invinc = 360`; faster, immune, rams; blinks 100%/50% opacity |
| 3 | `throw new Error()` Uncaught Exception | projectile, bounces off walls |
| 4 | `new Promise()` | homes on the kart one place ahead |
| 5 | `node_modules/` | dropped behind; hit = spin + `heavy` |
| 6 | `draggable="true"` Drag & Drop | lifts everyone ahead for `HOLD` = 150 |
| 7 | `page(oncall)` The 3 a.m. Page | falls on the leader |
| 8–11 | Cursor specials: Ripple (Arrow), Right-click "Slow down" (Pointer), Cut & paste (I-beam), Grab & pan (Grab) | ~22% of a racer's rolls are their own special |
| 12 | `try { } catch` | `guard = 480`; catches **only** Uncaught Exceptions |
| 13 | `visibility: hidden` | `hidden = 480`; invisible to others, still hittable |
| 14 | `z-index: 2147483647` | `ztop = 600`; drawn over everything, drives over node_modules |
| 15 | `filter: blur(8px)` | 15 s cloud; victim's canvas gets CSS `filter: blur()` for 2.5 s; a pad / Hot Reload / Grab & pan / git merge clears it and sets `sharp` |
| 16 | `git merge` | `merge = MERGE_T (300)`, target `mergeT` = racer one place ahead. `mergeSteer` autopilots at `MERGE_S` 5.2, ghosting (no kart collisions), until `progress > target + MERGE_LEAD (0.6 wp)`. Runs on rails: `mergeSteer` sets the heading itself toward wp+2 and pulls the kart 20%/tick onto the line (the normal turn rate can't follow the line at 5.2). Ends via `endMerge(why)`: 0 merged, 1 timed out, 2 conflict (`hit`, right-click, any respawn/grab); 0/1 hand back facing `roadAngle(wp)` at ≤ 4.0 and set `mset = MSET_T (45)`, during which `mergeSettle` steers unless the player does. In 1st: "Already up to date" + boost 40. Rolls: 3rd 7%, 4th 11% |
| 17 | `float: left` | `flt = FLOAT_T (120)`. Picks the furthest waypoint ≤ `FLOAT_D` (500) in a straight line, ≤ `FLOAT_SKIP` (20) waypoints ahead, preferring a chord ≥ 240. `floatStep` replaces the whole drive: straight line, height = max ground ahead + 4 + arc, turns to face the road at the end. Floating karts are skipped by `hit`, projectiles, boxes, kart collisions, Drag & Drop and Cut. Rolls: 4/7/6/6% |
| 18 | `pointer-events: none` | `nptr = NOPTR_T (480)`. Blocks the cursor attacks only: Drag & Drop, Cut & paste, right-click, Ripple (`click()`), Grab & pan's ram (in `collideKarts`, `a.pan > 0`); each emits `E_NOPTR` instead. `hit` itself is unchanged, so projectiles still land. Drawn as a not-allowed sign over the kart (`drawNoPtr`), no HTML tag. Rolls: 7/7/4/0% |
| 19 | `git push --force` | `I_FORCE`. Instant: teleports the user to the leader (`kartAtPlace(1)`): copies `wp/lap/check`, stands 16 units over toward the middle of the road and 10 behind the leader's real position, faces `roadAngle(wp)`, takes the leader's speed (min 3.0), zeroes drift/spin, ends a merge/float, `mset = MSET_T` for steering help, then `progressUpdate` and caps `progress` just under the leader's. From 1st (or leader finished): `E_FORCE` b=-1, no effect. Rolls only via `forceChance(place, k)`: player 10% (4th) / 3% (3rd); CPUs by level `LV_FORCE4 = [0, .06, .13, .24]`, `LV_FORCE3 = [0, 0, .04, .09]`; skipped in 1st by `rollEnabled`. CPU uses it when the leader is >5 waypoints ahead |

`I_LAST` is the highest item number; `giveItem`, `rollEnabled` and the lab stop there.
Who rolls what by place is in `rollItem` (Drag & Drop only when behind; defensive items for the
leader). The **Power-up lab** (section on the page, `setItemMask(mask)`, bit n = item n, `0xFFFE` = all)
bypasses the place tables when narrowed: `rollEnabled` picks uniformly from the enabled items
(skipping Cut, Drag & Drop and git merge in 1st, where they do nothing). All on = `0x7FFFE` as of 0.9.15;
the page treats an older saved "all on" (`0xFFFE`, `0x1FFFE`, `0x3FFFE`) as all on.

### Events (`E_*`, handled in `onEvent`)

1 COUNT · 2 GO · 3 ITEM (got one) · 4 USE · 5 HIT · 6 LAP · 7 FINISH · 8 BOOST · 9 DRAG · 10 PAGED ·
11 RESPAWN · 12 WALL · 13 PAD · 14 LAND · 15 ROULETTE · 16 BOX (c: 1 claimed, 0 already unchecked,
2 claimed but lab has everything off) · 17 MENU · 18 CUT · 19 RIPPLE · 20 PAN · 21 HOP · 22 CATCH ·
23 FINALLY · 24 SHOWN · 25 OVER · 26 ZDONE · 27 BLUR · 28 UNBLUR · 29 MERGE (b target or -1, c 1 = up to
date) · 30 MERGED (c 0 merged / 1 timed out / 2 conflict) · 31 FLOAT (b waypoints skipped) · 32 NOPTR (a protected, b attacker, c attack item) · 33 PTRON
(pointer-events: none ran out) · 34 FORCE (a pusher, b leader or -1 = nothing to push to, c waypoints gained). Next free: **35**.

### Tracks (`TRACKS` in the page; tab index = `st.track`)

0 Localhost Loop (day, jungle DnB) · 1 Callback Canyon (dark mode, `music: 'dark'`) · 2 Commit Forest
(git commits, mountain + big jump, `music: 'forest'`) · 3 Cascade Falls (water, two waterfalls,
`music: 'liquid'`). Each is a closed spline (`ctrl`) plus a road height profile (`prof`), land
function (`nat`), pads, box rows, kickers, pit, landmarks (`monuments`) and a theme.

### Difficulty (0.9.16, shifted up a level in 0.9.24)

`setDifficulty(0..3)`: 0 dev (the original tuning), 1 staging (default; it was `prod`), 2 prod (it was `Friday deploy`), 3 Friday deploy (new, harder than anything before 0.9.24). It only
changes CPUs (`k != 0`), and the attract demo always runs at index 0 (`lv()`). The knobs are the `LV_*`
tables next to `rubber()`: top/target speed (`LV_TOP`, via `cpuTop(k)` in both `maxS` and the AI's target),
speed kept in tight turns (`LV_CORNER`), rubber-banding (`LV_AHEAD`/`LV_BEHIND` beyond `LV_GAP` waypoints),
corner-exit boosts as a stand-in for drifting (`LV_CB_MIN`/`LV_CB`, counted in `kt.cornerT`), and how long
CPUs hold items (the `kt.hold` roll). Page side: `LEVELS`, `cpuLevel`, `levelApply()`, `#lvseg` on the title
card, `#lvup` on the results card.

Tune with `tests/difficulty.py`, which simulates whole races in about a second each by stepping the Wasm
directly. `debugPace(f)` speeds up the player's autopilot to stand in for a human who drifts (autopilot
doesn't drift): 1.0 is plain autopilot, ~1.1 is a good human who drifts well. Results at 0.9.24
(10 races per track, pace 1.1): wins 17/40 on staging, 9/40 on prod, 4/40 on Friday deploy (3.1 average place);
on dev a pace-1.1 driver wins 7/12 (3 races per track). Results are noisy; use 10+ races per track. Rubber-banding keeps it
close even for much faster drivers.

## Recipes

### Add a power-up (the checklist that kept getting missed)

Wasm (`assembly/index.ts`):
1. `const I_NEW: i32 = 20;` plus any duration constant, and point `I_LAST` at it.
2. A `Kart` field if it has a timer; **zero it in `reset()`**; tick it down in `updateKart`.
3. A branch in `useItem` (and in `updateProj` / `hit` if it's a projectile or changes hits).
4. Add it to `rollItem`'s place tables.
5. Widen **`ALL_ITEMS`** (`0xFFFFE` → `0x1FFFFE`). `giveItem` and `rollEnabled` follow `I_LAST`.
6. A CPU use rule in `ai()` (otherwise CPUs fire it immediately).
7. An exported getter (`kNew`) if the HUD shows it; a new `E_*` if the page should react.

Page (`src/index.html`):
8. An `ITEMS[20]` entry (`code`, `name`, `what`). Append to `ROLL` (drives the slot spin and the
   title-screen item list).
9. The lab: bump `LAB_ALL`, and add the previous all-on value to the migration in the `wdr.items`
   loader so saved "all on" stays all on. Everything else counts from `NITEMS` (`ITEMS.length - 1`).
10. `Sound.use(item)` sound, `onEvent` cases/toasts, and any chip/tag (`hud()`, `placeTags()`, CSS
    `.tag.*` / `.chip.*`).
11. README power-up table and "Console toys" numbers; this file's tables.
12. If it moves a kart outside normal physics, decide what it does to `hit`, projectiles, boxes,
    `collideKarts`, Drag & Drop and Cut (see how `merge` and `flt` do it).
13. Test it with `hmr.wasm.giveItem(0, 20)` or `hmr.wasm.debugUse(k, 20)` (uses it immediately) and the lab's **only** button, bump `LAST_ITEM` in `tests/smoke.py` (CI uses every item once), then run the regressions.

### Add a track

Add an entry to `TRACKS` (copy an existing one), a tab button in the `.tabs` markup (`data-track`),
a theme in `THEMES` if new, optionally a `music:` style in `Sound`. Map size is fixed (2048²). Check
the minimap, pads, box rows, pit/respawn and that CPUs can finish all 3 laps (autopilot soak test).

### Bump the version

`sed -i 's/Build 1\.0\.0/Build 1.0.1/g' src/index.html` (it's in the header blurb, the initial
`#ttlTrack` text and `trackTitle()`), then the README title. The README has no changelog; if a change alters how the game is played (controls, a power-up, difficulty, a track, a query param), update the matching README section instead.
`package.json`'s `version` is not kept in sync (it just happens to be 1.0.0 too).

## Testing

There are two layers, both Python Playwright against the real built `dist/index.html` in headless Chromium:

1. **`tests/smoke.py` is the gate.** (`tests/gamepad925.py` also asserts and runs in CI right after it.) It prints `ok`/`FAIL` lines and exits
   non-zero on failure. It starts a race through the UI, then steps the Wasm directly for 15 s on each of the
   four tracks and uses every power-up once, failing on any page error or Wasm trap (~10 s locally). **CI runs
   it** (the "Smoke test" step in `deploy.yml`, between the build check and the Pages upload), so a broken
   build never deploys. It does *not* check that anything behaves well, only that nothing crashes and a race runs.
   When you add a power-up, bump `LAST_ITEM` at the top of it.
2. **Everything else in `tests/` is for humans.** These scripts **print results** (most don't assert): read
   the output and compare with the "Healthy output" column below; each ends with page errors or "no errors".
   They are not in CI (they're slow, some take minutes, and tuning ones like `difficulty.py` give numbers, not
   verdicts). Run the relevant ones, plus `flow9.py` and `desk97.py` as a regression pair, whenever you change
   something. Screenshots go to `tests/out/` (git-ignored); look at them.

```bash
bun run build                          # the tests read dist/index.html
python3 -m venv .venv && .venv/bin/pip install -r tests/requirements.txt && .venv/bin/playwright install chromium
.venv/bin/python tests/smoke.py        # the CI gate
.venv/bin/python tests/flow9.py        # CHROME=/usr/bin/google-chrome to use a system Chrome; WDR_URL=… to test another build
```

Not covered by any script: a real iPad or phone (touch layout feel, iOS audio, the selection-popup fix, CSS blur
performance) and real human driving; the difficulty numbers come from a sped-up autopilot standing in for a player.

| Script | Checks | Healthy output |
|---|---|---|
| `rivals927.py` | rival engine sounds: silent in the countdown, audible near, far ones quieter, pan matches the side of the screen the rival is drawn on, Doppler both ways, sound off mutes | all `ok`, exit 0 |
| `box928.py` | claiming a box is not followed by the "unchecked" buzz for the same box | all `ok`, exit 0 |
| `slow929.py` | right-click "Slow down" is not used up while the target is held, respawning or floating | all `ok`, exit 0 |
| **`gamepad925.py`** | **CI (asserts):** a fake standard pad (stubbed `navigator.getGamepads`) starts a race with A, drives, steers in proportion, uses an item with X, swaps the hint and legend to pad glyphs, View toggles autopilot, results card ignores a press in its first 700 ms then A races again, a key press returns to keyboard mode | all `ok`, exit 0 |
| **`smoke.py`** | **CI gate (asserts):** bundled fonts load, no requests to other hosts, race starts, 4 tracks × 15 s, every power-up used once, no page errors | all `ok`, exit 0 |
| `keyhint920.py` | Desktop "press E" tag in the item slot (`#keyhint`): shows when holding an item, gone after 3 key uses, never on touch | `[True, True, True, False]`; phone/iPad never |
| `flow9.py` | Intro, skip, title, a race starts | `racing tick … speed 3.3`, `no errors` |
| `flow93.py` | Full-screen flow on phone sizes, pads | pads present, `no errors` |
| `desk97.py` | Desktop auto full screen, legend, Esc, F, E uses item | `item before/after E: 1 0` |
| `big93.py <tag> [phoneP,phoneL,ipadP,ipadL,desk]` | Screenshots of title + race per device | look at `tests/out/` |
| `hint99.py` | Touch-only "Tap ◀ or ▶ to start" sign | shows on touch, never on desktop |
| `try98.py`, `hide99d.py` | try…catch, `!important`, `visibility: hidden` vs hits | Exception caught/blocked; hidden still hit |
| `z99.py` | z-index rides over node_modules | `hit 0, E_OVER 1` |
| `blur99.py`, `unblur912.py`, `pad912.py` | Blur cloud, CSS filter, immunity, clearing by boost/pads | blur ~150 ticks; cleared by Hot Reload; pads clear some |
| `lab912.py` | Power-up lab: only/all/none, persistence, races | only-blur race uses item 15 only; all-off race 0 uses |
| `merge914.py` | git merge: merges you ahead, conflict on a hit, 1st = up to date, CPU use | `Fast-forward`, conflict ends with c 2 |
| `merge915.py [tracks…]` | Hands-off after a merge: off-road samples, walls, speed | ~4% off-road (0.9.14 was 42%) |
| `difficulty.py [races] [levels] [pace]` | Simulated races per level and track | see "Difficulty" above |
| `level916.py` | Difficulty picker, saving, `?cpu=`, "Too easy?" offer, card fits on phone/iPad | `fits: True`, `errors none` |
| `force920.py` | git push --force from last place (per track, 3 uses): lands beside the leader on the road | `~18.9` from leader, off-road 0/20, same lap |
| `models920.py [index]` | draws one `MODELS` entry at six headings on a canvas and saves `tests/out/model_<n>.png` (7 = node_modules) | look at the PNG: readable silhouette, nothing floating |
| `force921.py [tracks…]` | git push --force doesn't launch you: height above the ground over the next 2 s, 12 pushes per track (stepping the Wasm) | max height ~0–5; a later jump off a real ramp is fine (airborne tick > 10) |
| `force920_levels.py` | how often it's rolled/used per CPU level, and the player's results | each level's push-force roll rate should rise with the level (dev: 6% in 4th, none in 3rd; Friday deploy: 34% / 14%) |
| `noptr915.py` | pointer-events: none vs each cursor attack, with an unprotected control | `blocked 1 landed 0` when protected |
| `float914.py [tracks…\|cpu]` | float: left on each track: straight, 2 s, untouchable, safe landings; CPU use | `off_line 0.0`, `hit 0`, `respawn 0` while floating |
| `qs913.py` | `?track=`, `?intro=`, `?res=`, auto resolution per device | see table in the script output |
| `soak99.py` | 4 autopilot races, 75 s each, item usage per type | all item types used, `no errors` (~5 min) |

Testing tips learned the hard way:
- Call `hmr.intro.end()` (or load with `?intro=0`) before clicking anything: the intro overlay eats
  clicks.
- The page makes no outside requests, so nothing needs routing or blocking; `smoke.py` fails if anything does.
- `hmr.st.ap = true` turns on autopilot for the player; `hmr.wasm.giveItem(k, item)`,
  `hmr.wasm.debugUse(k, item)` and `hmr.wasm.debugThrow(kind, k, by)` (kind 3/4/5/15) set up exact
  situations. `WDR_URL=file:///…/index.html python3 tests/x.py` runs a test against another build
  (handy for before/after comparisons).
- **Nothing here runs on a real iPad.** Touch layout, iOS audio unlock, the selection-popup fix and
  CSS `filter: blur()` performance on a big canvas have only been checked in headless Chrome
  emulation. Have someone try those on a real device after touching them.

## Deploy

`.github/workflows/deploy.yml`: on push to `main` it runs `bun install --frozen-lockfile && bun run build`, checks the
placeholder was replaced, runs `tests/smoke.py` (a pip-installed, version-pinned Playwright in a venv; see `tests/requirements.txt`), and deploys `dist/` with `actions/deploy-pages`. PRs only build. **Every action is pinned to a full commit SHA** (tag in a trailing comment); to bump one, `git ls-remote --tags https://github.com/<owner>/<repo> 'v7*'` and use the `^{}` (peeled) line's SHA when the tag is annotated. Bun comes from `oven-sh/setup-bun` with an explicit `bun-version` (keep it equal to `packageManager` in `package.json`). Lockfile is `bun.lock` (commit it).

**Install security lives in `bunfig.toml`, not in CI flags or workflow YAML:** `minimumReleaseAge` (7 days; only matters when resolving a new or updated dependency) and `ignoreScripts = true` (no dependency lifecycle scripts, even for `trustedDependencies`). Bun doesn't read `pnpm-workspace.yaml` or `.npmrc` for these, so don't move them there. To add a brand-new package version younger than 7 days, add it to `minimumReleaseAgeExcludes` deliberately and say why. `build.mjs` runs AssemblyScript in-process (`import * as asc from 'assemblyscript/asc'`), so the build needs no `npx`/child process.

**Dependabot** (`.github/dependabot.yml`) opens weekly PRs for Bun (`package.json`/`bun.lock`), the SHA-pinned GitHub Actions and the pip pin in `tests/requirements.txt`. Each has a 7-day `cooldown` (14 for Bun majors) that matches `minimumReleaseAge`. It's needed separately because CI installs with `--frozen-lockfile` (Bun's age check never runs on a Dependabot PR) and Bun doesn't manage Actions or pip. Cooldown doesn't delay security updates. Every Dependabot PR runs the smoke test; review the PR before merging, since a merge to `main` deploys.
One-time repo setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

`dist/index.html` is the whole site, so it can also be hosted anywhere static or opened from disk. Hosts that
sit the page in a sandboxed frame may not pass query-string shortcuts (`?track=` etc.) through to it.

## Gotchas

- **Teleporting a kart? Set `kt.prevG` too.** The vertical step reads `g - kt.prevG` as the ground's slope and
  turns it into `kt.vz`; leave `prevG` at the old spot's height and the height difference becomes upward speed
  (`git push --force` launched karts thousands of units up in 0.9.21 and earlier). Set `kt.prevG = kt.z` with `kt.z`.

- **AssemblyScript ≠ TypeScript.** No closures, no union types; cast numbers explicitly
  (`<f32>i`, `<i32>(x)`); `unchecked(arr[i])` skips bounds checks (used everywhere in hot loops);
  float literals in `f32` math need care to avoid f64 promotion. A stray `)` in a long ternary
  (`rollItem`) gives a confusing parse error.
- **iOS Safari:** audio only starts from a user gesture (the "Tap for sound" pill, `Sound.init()` on
  any key/pad press). The Copy/Look Up popup is suppressed with `user-select:none`,
  `-webkit-touch-callout:none` and `selectstart`/`contextmenu` handlers on the game. Don't remove those.
- **Touch:** gas is automatic on touch (`inputBits`), but the kart waits for the first ◀/▶ press after
  GO (`gotInput`), which is why the touch-only start hint exists.
- **Full screen** is an in-page "big mode" (`setBig`), not the Fullscreen API. Desktop enters it on
  Start; Esc exits; F toggles. On landscape touch the pads float over the picture (`.win.big.ovl`).
- **Resolution:** `autoRes()` targets ~3 device px per game px, caps touch / ≤2-core / ≤4 GB devices
  at 640×360 and Save-Data / ≤2 GB at 320×180. 1280×720 costs ~5 ms/frame on a 2-core machine.
  Non-16:9 views keep the same pixel count in the view's shape (`applyRes`).
- The blur collision once never fired because of an age guard: the cloud was passed before the guard
  expired. Stationary hazards must collide from age 0.
- Stale comments: the header of `index.ts` still says "build 0.3", and `E_BOX`'s comment mentions the
  old quiz boxes.

### Gamepads (0.9.25)

All in `src/index.html` (no Wasm change): `pollPads()` runs at the top of every `frame()` (also during the intro), reads
`navigator.getGamepads()` with the standard-mapping button numbers in `PB`, and produces `padBits`, which `inputBits()`
ORs in with keys and touch pads. Fresh presses (edge-detected against `padHeld`) go through `latch` for item/hop, like a
key tap. The stick steers by duty cycle (`padSteer`): the input bits are digital, so half deflection steers on about half
the frames. Menus (intro, title, results) only take fresh presses, and the title/results ignore presses for 700 ms after
they appear (`padMenuAt`) so held gas can't restart a race. `setPadMode(on)` toggles `html.pad`, which swaps
`#legend` for `#padlegend`, shows `.padnote` lines, swaps the item hint's glyph, and hides the touch pads and tap hint;
any key or touch calls `setPadMode(false)`. `rumble()` uses `vibrationActuator.playEffect('dual-rumble')` on hits and
wall bonks. A pad press is not a user gesture, so it can't unlock audio or enter browser full screen; the big view and
the sound pill still work.

### Rival engines (0.9.27)

`Sound.rivalEngines(list)` in `src/index.html` drives three extra engine voices (the same oscillators as yours, plus a
`StereoPannerNode`). `rivalSound(racing)` builds the list each frame: distance from you, side (`lat / dist`, + = right,
narrowed when very close), speed, boost, cursor (`kChar`, which picks `RIVAL_PITCH`), and whether it should sound
(racing, not respawning, not under `visibility: hidden`, which also hides its engine). Volume falls off as
`1 / (1 + (d / 55)²)` and is silent past 420 units; the low-pass closes with distance. The "Doppler" is the change in
distance since the last frame (`v.dop`, clamped 0.82 to 1.2, smoothed). Rivals peak at about 0.036 gain against your
engine's 0.045 to 0.09. `Sound.rivalState()` exposes gain, freq, pan and dop for `tests/rivals927.py`.

### Link preview (0.9.26)

`src/index.html` has a `<!--__OG__-->` marker; `build.mjs` swaps in the Open Graph and Twitter tags. Crawlers (LinkedIn, Slack,
iMessage) need an **absolute** image URL, so `og:image`, `og:url` and the large-image card are only emitted when the `SITE_URL`
env var is set. CI sets it from `configure-pages`' `base_url` output (so a custom domain just works; that step is skipped on
pull requests, so PR builds have text-only tags). Local builds and the claude.ai artifact are text-only too. The image is
`assets/og.png`, copied to `dist/og.png` on every build. `tests/og_image.py` regenerates it from a real race frame plus a title
panel (the frame varies run to run: look at the PNG and re-run if it's a bad moment). To test the tags:
`SITE_URL=https://example.github.io/repo bun run build` and grep `dist/index.html` for `og:`. After the first deploy, paste the
URL into LinkedIn's Post Inspector to refresh its cache.

## Product decisions so far

The owner iterates fast and changes their mind; keep changes easy to revert and say plainly what changed.
Decisions that are settled, so don't re-propose the old versions:

- Name: **Web Dev Racer** (was "Cursor Kart Racing", then "Time to First Podium").
- No ghost/time-trial feature ("ignore ghost feature").
- Item boxes: quiz questions → radio buttons → **checkboxes** (all start checked, a claimed box
  unchecks for a while).
- Racers are **cursors riding mice**; roads are **scrollbars**.
- Drag & Drop **lifts racers in place** and sets them back down (it no longer moves them behind you).
- `!important` keeps its full power; its look is a **50%/100% opacity blink** (not rainbow, not spin).
- `try…catch` is its own item and catches **only Uncaught Exceptions** (briefly merged into
  `!important`, then split again).
- Touch controls: **steer ◀▶ on the left, action buttons on the right** (tried edges-with-actions-in-
  the-middle; the owner reverted it).
- Each track has its own drum & bass style; the intro and Localhost Loop music stay as they are.
- The first course on a fresh load is random (unless `?track=`).
- Difficulty levels (0.9.16) are named after deploy targets: dev / staging / prod / Friday deploy. Since 0.9.24 the default (staging) is the old prod tuning, so `dev` is where the original, gentler game lives.
  Staging is the original tuning and the default; an experienced player wins almost every race there.
- `pointer-events: none` (0.9.15) blocks every cursor attack (the request named Drag & Drop and Cut & paste; right-
  click, `click()` and Grab & pan were included as the same family), not thrown items.
- `git merge` must leave you pointed down the road (it was seen veering off; fixed in 0.9.15).
- `git merge` and `float: left` (0.9.14). The request was for "display float"; it's named `float: left`
  because `display: float` isn't valid CSS. Rename it if the literal joke is preferred.
- Blur clears on a speed-up pad, Hot Reload, Grab & pan or git merge, **not** on a drift boost (an open question,
  a one-line change to make drift boosts count).

Open questions offered but not decided: let 4th place roll `filter: blur()`; whether
`try…catch` (Exceptions only) feels too weak.
