// Web Dev Racer — build 0.3
//
// The WebAssembly half of the game. It owns everything that happens and everything you see:
//   • the sim: four karts on a fixed 60 Hz step — physics on a heightmap, drifting, jumps,
//     walls, boost pads, CPU drivers, laps and places, item boxes, power-ups and particles
//   • the renderer: "voxel space" terrain (a heightmap drawn column by column, front to back),
//     sky behind it, then depth-tested sprites and particles on top
//
// JS only ever passes numbers across the boundary, reads pixels straight out of the framebuffer
// (framebufferPtr) and drains a small event queue (evPtr) to drive the HUD.
//
// Pixels are u32 in little-endian RGBA order (0xAABBGGRR), which is what ImageData expects.

// =============================================================================================
// Sizes and constants
// =============================================================================================

const TEX: i32 = 2048; // the world is 2048×2048 texels; 1 texel = 1 world unit
const TEX_SHIFT: i32 = 11;
const MIPS: i32 = 6;
const MAX_W: i32 = 1280;
const MAX_H: i32 = 720;
const MAX_WP: i32 = 512;
const NK: i32 = 4;
const NPROJ: i32 = 24;
const NBOX: i32 = 32;
const NPART: i32 = 768;
const NSPR: i32 = 256;
const MAX_PROPS: i32 = 1024; // scenery: landmarks and trees
const MAX_PKINDS: i32 = 64;
const FRAME: i32 = 64; // sprite atlas: one 64×64 frame per model per heading
const FRAMES: i32 = 16;
const MODELS: i32 = 10; // cursor karts ×4, radio (off), items ×4, radio (on)
const ATLAS_W: i32 = FRAME * FRAMES;
const ATLAS_H: i32 = FRAME * MODELS;
const ANCHOR_X: f32 = 32; // where the model touches the ground, inside its frame
const ANCHOR_Y: f32 = 56;
const PPU: f32 = 3.6; // atlas pixels per world unit
const LAPS: i32 = 3;
const EV_CAP: i32 = 96;
const TAU: f32 = 6.2831853;
const PI: f32 = 3.1415927;
const GRAV: f32 = 0.09;
const OUT_H: f32 = 88; // height of the "transparent" checkerboard beyond the edge of the world

const T_GRASS: i32 = 0;
const T_ROAD: i32 = 1;
const T_SAND: i32 = 2;
const T_WALL: i32 = 3;
const T_BOOST: i32 = 4;
const T_WATER: i32 = 5;

const PH_DEMO: i32 = 0; // attract mode: everyone on autopilot, laps forever
const PH_COUNT: i32 = 1; // 3… 2… 1…
const PH_RACE: i32 = 2;
const PH_DONE: i32 = 3; // the player has finished; the others race on

const I_NONE: i32 = 0;
const I_HOT: i32 = 1; // Hot Reload: speed boost
const I_IMP: i32 = 2; // !important: invincible, faster, rams people
const I_EXC: i32 = 3; // Uncaught Exception: thrown forward, bounces off walls
const I_PROM: i32 = 4; // Promise: homes in on the kart one place ahead
const I_NODE: i32 = 5; // node_modules: dropped behind you; very, very heavy
const I_DRAG: i32 = 6; // Drag & Drop: the cursor picks up everyone ahead of you and holds them in the air
const I_PAGE: i32 = 7; // The 3 a.m. Page: falls on whoever is leading
// Each cursor has a signature power-up only it can roll (item 8 + its character number):
const I_CLICK: i32 = 8;  // Arrow:   a click ripple spins out everyone close by
const I_MENU: i32 = 9;   // Pointer: right-click the racer ahead, pick "Slow down"
const I_CUT: i32 = 10;   // I-beam:  select the racer ahead, cut, paste them behind you
const I_PAN: i32 = 11;   // Grab:    grab the page and pan forward along the track
const I_TRY: i32 = 12;   // try…catch: a shield that catches Uncaught Exceptions (and only those)
const GUARD: i32 = 480;  // how long the try block lasts (8 s)
const I_HIDE: i32 = 13;  // visibility: hidden: nobody else can see you, but you're still there
const HIDE_T: i32 = 480; // how long you stay hidden (8 s)
const I_Z: i32 = 14;     // z-index: 2147483647: on top of everything, so you ride right over node_modules
const Z_T: i32 = 600;    // how long it lasts (10 s)
const I_BLUR: i32 = 15;  // filter: blur(8px): drop a cloud; whoever drives through it can't see straight
const I_MERGE: i32 = 16; // git merge: autopilot up the track until you're just ahead of the racer in front
const I_FLOAT: i32 = 17; // float: left: out of the flow, a straight line over everything to a bit further up the track
const I_NOPTR: i32 = 18; // pointer-events: none: cursor attacks (drag, cut, right-click, click(), grab) go straight through you
const I_FORCE: i32 = 19; // git push --force: last place pushes itself up to where the leader is (the leader keeps going)
const I_LAST: i32 = I_FORCE; // the highest item number: the lab, giveItem and rollEnabled all stop here
const NOPTR_T: i32 = 480;    // 8 s, like try…catch
const MSET_T: i32 = 45;      // after a git merge, 0.75 s of steering help while you take the wheel back (your steering wins)
const FLOAT_T: i32 = 120;   // 2 s out of the flow
const FLOAT_D: f32 = 500;   // the furthest it carries you, as the crow flies
const FLOAT_SKIP: i32 = 20; // and never more than this many waypoints (640 units) of track
const MERGE_T: i32 = 300;   // the merge gives up after 5 s, so it can't close a huge gap
const MERGE_S: f32 = 5.2;   // autopilot speed (normal top speed is 3.4, Grab & pan is 6.4)
const MERGE_LEAD: f32 = 0.6; // how far past the target counts as merged: ~19 units, just under two kart lengths (waypoints are 32 units)
const BLUR_T: i32 = 150; // how long you stay blurry after the cloud (2.5 s)
const BLUR_LIFE: i32 = 900; // how long a cloud hangs over the track (15 s)
const CAUSE_RAM: i32 = 20;
const CAUSE_RIPPLE: i32 = 21;

const M_RADIO: i32 = 4;
const M_RADIO_ON: i32 = 9;
const M_EXC: i32 = 5;
const M_PROM: i32 = 6;
const M_NODE: i32 = 7;
const M_PAGE: i32 = 8;

const IN_UP: i32 = 1;
const IN_DOWN: i32 = 2;
const IN_LEFT: i32 = 4;
const IN_RIGHT: i32 = 8;
const IN_AUTO: i32 = 16;
const IN_DRIFT: i32 = 32;
const IN_ITEM: i32 = 64;
const IN_HOP: i32 = 128;

const E_COUNT: i32 = 1;
const E_GO: i32 = 2;
const E_ITEM: i32 = 3;
const E_USE: i32 = 4;
const E_HIT: i32 = 5;
const E_LAP: i32 = 6;
const E_FINISH: i32 = 7;
const E_BOOST: i32 = 8;
const E_DRAG: i32 = 9; // a = the kart that was picked up, b = who did it
const E_PAGED: i32 = 10;
const E_RESPAWN: i32 = 11;
const E_WALL: i32 = 12;
const E_PAD: i32 = 13;
const E_LAND: i32 = 14;
const E_ROULETTE: i32 = 15;
const E_BOX: i32 = 16; // the player drove through a quiz box: a = row, b = letter, c = 1 if right
const HOLD: i32 = 150; // how long Drag & Drop holds a kart, in steps
const CUT: i32 = 80; // cut & paste: 30 steps selected, then pasted and set down
const E_MENU: i32 = 17; // a = target, b = who right-clicked
const E_CUT: i32 = 18; // a = target, b = who cut them
const E_RIPPLE: i32 = 19; // a = who clicked, b = how many spun out
const E_PAN: i32 = 20; // a = who is panning
const E_HOP: i32 = 21; // a = who hopped
const E_CATCH: i32 = 22; // a = who caught it, b = what (item), c = who threw it
const E_FINALLY: i32 = 23; // a = whose try block just ended
const E_SHOWN: i32 = 24; // a = who is visible again
const E_OVER: i32 = 25; // a = who rode over node_modules thanks to z-index
const E_ZDONE: i32 = 26; // a = whose z-index just ran out
const E_MERGE: i32 = 29;  // a = who started a git merge, b = target (-1 if none), c = 1 if "Already up to date"
const E_MERGED: i32 = 30; // a = who, b = target, c = 0 merged ahead, 1 timed out, 2 merge conflict (hit, grabbed or right-clicked)
const E_NOPTR: i32 = 32;  // a = the protected racer, b = the attacker, c = the attack (an I_* cursor item)
const E_FORCE: i32 = 34;  // a = who pushed, b = the leader it pushed up to (-1 = nobody ahead), c = waypoints gained
const E_PTRON: i32 = 33;  // a = pointer-events: none ran out on this racer
const E_FLOAT: i32 = 31;  // a = who floated, b = how many waypoints of track it skips
const E_UNBLUR: i32 = 28; // a = who: a speed-up pad or a power-up boost cleared their blur
const E_BLUR: i32 = 27; // a = who drove into a blur cloud, b = whose cloud it was
const C_ZTOP: u32 = rgb(171, 157, 242);
const C_TRY: u32 = rgb(63, 220, 126);
const C_GIT: u32 = rgb(240, 80, 51); // git's orange
const C_FLOAT: u32 = rgb(120, 214, 232);
const C_NOPTR: u32 = rgb(255, 96, 96);
const C_FORCE: u32 = rgb(255, 150, 40);
const C_SELECT: u32 = 0xffff9033; // text-selection blue
const C_RIPPLE: u32 = 0xff3fd2ff; // Arrow yellow

@inline function rgb(r: u32, g: u32, b: u32): u32 {
  return 0xff000000 | (b << 16) | (g << 8) | r;
}

// Per-track palette, set from JS with setPalette().
let SKY_TOP: u32 = rgb(58, 120, 235);
let HAZE: u32 = rgb(206, 232, 255);
let HILL_FAR: u32 = rgb(141, 186, 222);
let CLOUD: u32 = rgb(255, 255, 255);
let CLOUD_SHADE: u32 = rgb(222, 236, 250);
let CHECK_A: u32 = rgb(236, 239, 245);
let CHECK_B: u32 = rgb(200, 206, 218);
let CHECK_AVG: u32 = rgb(218, 222, 231);
let STARS: bool = false;
const SHADOW: u32 = rgb(0, 0, 0);
const C_LOG: u32 = rgb(214, 222, 232);
const C_WARN: u32 = rgb(255, 205, 50);
const C_ERROR: u32 = rgb(255, 84, 84);
const C_FLAME: u32 = rgb(255, 150, 40);
const C_FLAME2: u32 = rgb(255, 230, 120);
const C_DUST: u32 = rgb(196, 178, 128);
const C_GRASS: u32 = rgb(92, 160, 70);
const C_WHITE: u32 = rgb(255, 255, 255);

// =============================================================================================
// Memory
// =============================================================================================

let fbPtr: usize = 0; // framebuffer, MAX_W × MAX_H × u32
let depthPtr: usize = 0; // depth per pixel, u16 = distance × 16
let ybufPtr: usize = 0; // per column: highest row drawn so far (voxel occlusion)
let skyPtr: usize = 0; // per row sky colour for this frame
let colPtr: usize = 0; // colour mip chain
let hgtPtr: usize = 0; // height mip chain (f32)
let typePtr: usize = 0; // terrain type per texel (u8)
let atlasPtr: usize = 0; // sprite atlas, ATLAS_W × ATLAS_H × u32
let mipTab: usize = 0;
let wpPtr: usize = 0; // racing line: (x, y) per waypoint; waypoint 0 is the start line
let boxPosPtr: usize = 0; // item boxes: (x, y)
let gridPtr: usize = 0; // starting grid: (x, y, heading) per kart
let evPtr: usize = 0; // events for the HUD: (type, a, b, c)
let parPtr: usize = 0; // view parameters, for the JS terrain renderer
let ovPtr: usize = 0; // per kart: screen x, screen y of its top, depth, visible
let propPtr: usize = 0; // per prop: x, y, ground z, facing (f32), kind (i32), half-length of a sign (f32)
let pkPtr: usize = 0; // per prop kind: pixel offset, frame w, frame h, frames (i32), anchor x, anchor y, px per unit (f32), spare
let propPix: usize = 0; // every prop frame, back to back (allocated once, when JS knows the size)
let propCount: i32 = 0;
// Moving water: texels of the colour map whose colour cycles through a ramp each frame, so falls fall
// and rapids flow. Per texel: index (u32), phase (u16), ramp (u16).
const MAX_FLOW: i32 = 160000;
let flowPtr: usize = 0;
let flowPalPtr: usize = 0; // 4 ramps × 16 colours
let flowN: i32 = 0;

let wpCount: i32 = 0;
let boxCount: i32 = 0;
let evN: i32 = 0;
let W: i32 = 320;
let H: i32 = 180;

export function init(): void {
  fbPtr = heap.alloc(<usize>(MAX_W * MAX_H * 4));
  depthPtr = heap.alloc(<usize>(MAX_W * MAX_H * 2));
  ybufPtr = heap.alloc(<usize>(MAX_W * 4));
  skyPtr = heap.alloc(<usize>(MAX_H * 4));
  mipTab = heap.alloc(<usize>(MIPS * 4));
  let total: usize = 0;
  for (let l = 0; l < MIPS; l++) {
    store<u32>(mipTab + (<usize>l << 2), <u32>total);
    let s = <usize>(TEX >> l);
    total += s * s * 4;
  }
  colPtr = heap.alloc(total);
  hgtPtr = heap.alloc(total);
  typePtr = heap.alloc(<usize>(TEX * TEX));
  atlasPtr = heap.alloc(<usize>(ATLAS_W * ATLAS_H * 4));
  wpPtr = heap.alloc(<usize>(MAX_WP * 8));
  boxPosPtr = heap.alloc(<usize>(NBOX * 8));
  gridPtr = heap.alloc(<usize>(NK * 12));
  evPtr = heap.alloc(<usize>(EV_CAP * 16));
  parPtr = heap.alloc(64);
  ovPtr = heap.alloc(<usize>(NK * 16));
  propPtr = heap.alloc(<usize>(MAX_PROPS * 24));
  pkPtr = heap.alloc(<usize>(MAX_PKINDS * 32));
  flowPtr = heap.alloc(<usize>(MAX_FLOW * 8));
  flowPalPtr = heap.alloc(<usize>(64 * 4));
}

export function framebufferPtr(): usize { return fbPtr; }
export function depthBufPtr(): usize { return depthPtr; }
export function ybufferPtr(): usize { return ybufPtr; }
export function colorPtr(): usize { return colPtr; }
export function heightPtr(): usize { return hgtPtr; }
export function typesPtr(): usize { return typePtr; }
export function atlasDataPtr(): usize { return atlasPtr; }
export function waypointsPtr(): usize { return wpPtr; }
export function boxesPtr(): usize { return boxPosPtr; }
export function gridDataPtr(): usize { return gridPtr; }
export function eventsPtr(): usize { return evPtr; }
export function paramsPtr(): usize { return parPtr; }
export function overlayPtr(): usize { return ovPtr; }
export function mipOffset(l: i32): u32 { return load<u32>(mipTab + (<usize>l << 2)); }
export function atlasWidth(): i32 { return ATLAS_W; }
export function atlasHeight(): i32 { return ATLAS_H; }
export function haze(): u32 { return HAZE; }
export function worldSize(): i32 { return TEX; }
export function propsPtr(): usize { return propPtr; }
export function propKindsPtr(): usize { return pkPtr; }
export function propPixels(n: i32): usize { if (propPix == 0) propPix = heap.alloc(<usize>n << 2); return propPix; }
export function flowsPtr(): usize { return flowPtr; }
export function maxFlows(): i32 { return MAX_FLOW; }
export function flowPalette(): usize { return flowPalPtr; }
export function setFlowCount(n: i32): void { flowN = n < 0 ? 0 : (n > MAX_FLOW ? MAX_FLOW : n); }
export function animateWater(): void {
  for (let i = 0; i < flowN; i++) {
    let p = flowPtr + (<usize>i << 3);
    let ramp = <i32>load<u16>(p, 6);
    let sp = ramp == 0 ? 3 : (ramp == 1 ? 2 : 1); // falls fastest, rapids next, foam slowest
    let k = (<i32>load<u16>(p, 4) - ((tick * sp) >> 1)) & 15;
    store<u32>(colPtr + (<usize>load<u32>(p) << 2), load<u32>(flowPalPtr + (<usize>((ramp << 4) | k) << 2)));
  }
}
// spray, splashes and mist, from JS
export function fx(x: f32, y: f32, z: f32, n: i32, col: u32): void { burst(x, y, z, n, col | 0xff000000); }
export function setPropCount(n: i32): void { propCount = n < 0 ? 0 : (n > MAX_PROPS ? MAX_PROPS : n); }

export function setPalette(skyTop: u32, haze: u32, hill: u32, cloud: u32, cloudShade: u32, checkA: u32, checkB: u32, stars: i32): void {
  SKY_TOP = skyTop | 0xff000000; HAZE = haze | 0xff000000; HILL_FAR = hill | 0xff000000;
  CLOUD = cloud | 0xff000000; CLOUD_SHADE = cloudShade | 0xff000000;
  CHECK_A = checkA | 0xff000000; CHECK_B = checkB | 0xff000000;
  CHECK_AVG = blend(CHECK_A, CHECK_B, 128);
  STARS = stars != 0;
}
// 0: checker A, 1: checker B, 2: their average (the JS terrain renderer needs these)
export function palette(i: i32): u32 { return i == 0 ? CHECK_A : (i == 1 ? CHECK_B : CHECK_AVG); }

export function setWaypointCount(n: i32): void { wpCount = n < 0 ? 0 : (n > MAX_WP ? MAX_WP : n); }
export function setBoxCount(n: i32): void { boxCount = n < 0 ? 0 : (n > NBOX ? NBOX : n); }
export function setResolution(w: i32, h: i32): void {
  W = w < 64 ? 64 : (w > MAX_W ? MAX_W : w);
  H = h < 36 ? 36 : (h > MAX_H ? MAX_H : h);
}

let camHSet: f32 = 14;
let fovDeg: f32 = 72;
let fogFar: f32 = 900;
export function setCamera(height: f32, fov: f32, fog: f32): void { camHSet = height; fovDeg = fov; fogFar = fog; }

function emit(t: i32, a: i32, b: i32, c: i32): void {
  if (evN >= EV_CAP) return;
  let p = evPtr + (<usize>evN << 4);
  store<i32>(p, t);
  store<i32>(p + 4, a);
  store<i32>(p + 8, b);
  store<i32>(p + 12, c);
  evN++;
}
export function evCount(): i32 { return evN; }
export function evClear(): void { evN = 0; }

// =============================================================================================
// Small helpers
// =============================================================================================

let seed: u32 = 0x9e3779b9;
function rnd(): f32 {
  seed ^= seed << 13;
  seed ^= seed >> 17;
  seed ^= seed << 5;
  return <f32>(seed & 0xffffff) / 16777216.0;
}

@inline function wrapAngle(a: f32): f32 {
  while (a > PI) a -= TAU;
  while (a < -PI) a += TAU;
  return a;
}
@inline function clampf(v: f32, lo: f32, hi: f32): f32 { return v < lo ? lo : (v > hi ? hi : v); }

@inline function blend(c: u32, f: u32, t: i32): u32 {
  // t in 0..256: 0 keeps c, 256 gives f
  let cr = <i32>(c & 0xff), cg = <i32>((c >> 8) & 0xff), cb = <i32>((c >> 16) & 0xff);
  let fr = <i32>(f & 0xff), fg = <i32>((f >> 8) & 0xff), fb = <i32>((f >> 16) & 0xff);
  cr += ((fr - cr) * t) >> 8;
  cg += ((fg - cg) * t) >> 8;
  cb += ((fb - cb) * t) >> 8;
  return rgb(<u32>cr, <u32>cg, <u32>cb);
}

@inline function wpX(i: i32): f32 { return load<f32>(wpPtr + (<usize>i << 3)); }
@inline function wpY(i: i32): f32 { return load<f32>(wpPtr + (<usize>i << 3) + 4); }

@inline function typeAt(x: f32, y: f32): i32 {
  let ix = <i32>Mathf.floor(x), iy = <i32>Mathf.floor(y);
  if (<u32>ix >= <u32>TEX || <u32>iy >= <u32>TEX) return T_WALL;
  return <i32>load<u8>(typePtr + <usize>((iy << TEX_SHIFT) | ix));
}

@inline function hget(x: i32, y: i32): f32 {
  return load<f32>(hgtPtr + (<usize>((y << TEX_SHIFT) | x) << 2));
}

// Bilinear height, for physics.
function heightAt(x: f32, y: f32): f32 {
  if (x < 0) x = 0;
  if (y < 0) y = 0;
  if (x > <f32>TEX - 1.01) x = <f32>TEX - 1.01;
  if (y > <f32>TEX - 1.01) y = <f32>TEX - 1.01;
  let ix = <i32>x, iy = <i32>y;
  let fx = x - <f32>ix, fy = y - <f32>iy;
  let a = hget(ix, iy), b = hget(ix + 1, iy), c = hget(ix, iy + 1), d = hget(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

// =============================================================================================
// Terrain preparation (called once after JS uploads the maps)
// =============================================================================================

// Shade the colour map by slope so hills read as hills, with light coming from the north-west.
// lo/hi clamp the shading: a pale track wants hi near 1 so lit slopes don't blow out to white.
export function bake(lo: f32, hi: f32): void {
  for (let y = 0; y < TEX; y++) {
    let y0 = y > 0 ? y - 1 : y, y1 = y < TEX - 1 ? y + 1 : y;
    for (let x = 0; x < TEX; x++) {
      let x0 = x > 0 ? x - 1 : x, x1 = x < TEX - 1 ? x + 1 : x;
      let s: f32 = 1.0 + ((hget(x1, y) - hget(x0, y)) * 0.8 + (hget(x, y1) - hget(x, y0)) * 0.55) * 0.075;
      s = clampf(s, lo, hi);
      let p = colPtr + (<usize>((y << TEX_SHIFT) | x) << 2);
      let c = load<u32>(p);
      let r = <i32>(<f32>(c & 0xff) * s), g = <i32>(<f32>((c >> 8) & 0xff) * s), b = <i32>(<f32>((c >> 16) & 0xff) * s);
      store<u32>(p, rgb(<u32>(r > 255 ? 255 : r), <u32>(g > 255 ? 255 : g), <u32>(b > 255 ? 255 : b)));
    }
  }
}

// Average 2×2 blocks into the next level down, for both colour and height.
export function buildMips(): void {
  for (let l = 1; l < MIPS; l++) {
    let so = <usize>mipOffset(l - 1), dO = <usize>mipOffset(l);
    let s = TEX >> l;
    let ss = s << 1;
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        let i0 = <usize>((y * 2) * ss + x * 2);
        let i1 = i0 + <usize>ss;
        let a = load<u32>(colPtr + so + (i0 << 2)), b = load<u32>(colPtr + so + ((i0 + 1) << 2));
        let c = load<u32>(colPtr + so + (i1 << 2)), d = load<u32>(colPtr + so + ((i1 + 1) << 2));
        let r = ((a & 0xff) + (b & 0xff) + (c & 0xff) + (d & 0xff)) >> 2;
        let g = (((a >> 8) & 0xff) + ((b >> 8) & 0xff) + ((c >> 8) & 0xff) + ((d >> 8) & 0xff)) >> 2;
        let bl = (((a >> 16) & 0xff) + ((b >> 16) & 0xff) + ((c >> 16) & 0xff) + ((d >> 16) & 0xff)) >> 2;
        let o = <usize>(y * s + x) << 2;
        store<u32>(colPtr + dO + o, rgb(r, g, bl));
        let ha = load<f32>(hgtPtr + so + (i0 << 2)), hb = load<f32>(hgtPtr + so + ((i0 + 1) << 2));
        let hc = load<f32>(hgtPtr + so + (i1 << 2)), hd = load<f32>(hgtPtr + so + ((i1 + 1) << 2));
        store<f32>(hgtPtr + dO + o, (ha + hb + hc + hd) * 0.25);
      }
    }
  }
}

// =============================================================================================
// State
// =============================================================================================

class Kart {
  x: f32 = 0; y: f32 = 0; z: f32 = 0; vz: f32 = 0; prevG: f32 = 0;
  vx: f32 = 0; vy: f32 = 0; ang: f32 = 0; fs: f32 = 0;
  air: bool = false; airT: i32 = 0; hopped: bool = false; hopCool: i32 = 0;
  model: i32 = 0; skill: f32 = 3.3; lane: f32 = 0; cornerT: i32 = 0;
  wp: i32 = 0; lap: i32 = 0; check: bool = true; progress: f32 = 0;
  done: bool = false; finishTick: i32 = 0; finishPlace: i32 = 0; place: i32 = 1;
  item: i32 = 0; roulette: i32 = 0; hold: i32 = 0;
  boost: i32 = 0; invinc: i32 = 0; spin: i32 = 0; spinYaw: f32 = 0; heavy: i32 = 0;
  guard: i32 = 0; hidden: i32 = 0; ztop: i32 = 0; zMsg: i32 = 0; blur: i32 = 0; sharp: i32 = 0; merge: i32 = 0; mergeT: i32 = -1; flt: i32 = 0; fdx: f32 = 0; fdy: f32 = 0; fw: i32 = 0; nptr: i32 = 0; npc: i32 = 0; mset: i32 = 0; dragBy: i32 = -1; rmode: i32 = 0; boxCool: i32 = 0; throttle: i32 = 0; pan: i32 = 0; aimRow: i32 = -1; aimOn: bool = false;
  drift: i32 = 0; charge: i32 = 0;
  respawn: i32 = 0; rx: f32 = 0; ry: f32 = 0; rang: f32 = 0;
  wallCool: i32 = 0; stuck: i32 = 0; lastType: i32 = 1;
}

const karts: StaticArray<Kart> = [new Kart(), new Kart(), new Kart(), new Kart()];

// projectiles (Uncaught Exception, Promise, node_modules, the 3 a.m. Page)
const jOn = new StaticArray<i32>(NPROJ);
const jKind = new StaticArray<i32>(NPROJ);
const jX = new StaticArray<f32>(NPROJ);
const jY = new StaticArray<f32>(NPROJ);
const jZ = new StaticArray<f32>(NPROJ);
const jVX = new StaticArray<f32>(NPROJ);
const jVY = new StaticArray<f32>(NPROJ);
const jOwner = new StaticArray<i32>(NPROJ);
const jTarget = new StaticArray<i32>(NPROJ);
const jAge = new StaticArray<i32>(NPROJ);
let jNext: i32 = 0;

// item boxes
const bOn = new StaticArray<i32>(NBOX);
const bT = new StaticArray<i32>(NBOX);

// particles
const pX = new StaticArray<f32>(NPART);
const pY = new StaticArray<f32>(NPART);
const pZ = new StaticArray<f32>(NPART);
const pVX = new StaticArray<f32>(NPART);
const pVY = new StaticArray<f32>(NPART);
const pVZ = new StaticArray<f32>(NPART);
const pSize = new StaticArray<f32>(NPART);
const pLife = new StaticArray<i32>(NPART);
const pCol = new StaticArray<u32>(NPART);
let pNext: i32 = 0;

// sprite sort scratch
const sKey = new StaticArray<f32>(NSPR);
const sId = new StaticArray<i32>(NSPR);

let phase: i32 = PH_DEMO;
let countdown: i32 = 0;
let raceTick: i32 = 0;
let tick: i32 = 0;
let finishCount: i32 = 0;
let prevIn: i32 = 0;

let stWalls: i32 = 0;
let stSpins: i32 = 0;
let stItems: i32 = 0;
let stBoosts: i32 = 0;
let stAir: i32 = 0;

// camera
let camX: f32 = 512;
let camY: f32 = 512;
let camZ: f32 = 40;
let camYaw: f32 = 0;
let shake: f32 = 0;

// controls for the kart being updated
let cGas: bool = false;
let cBrake: bool = false;
let cSteer: f32 = 0;
let cDrift: bool = false;
let cHop: bool = false;
let cUse: bool = false;

// =============================================================================================
// Getters for the HUD
// =============================================================================================

export function getPhase(): i32 { return phase; }
export function getCountdown(): i32 { return countdown; }
export function getRaceTick(): i32 { return raceTick; }
export function getTick(): i32 { return tick; }
export function laps(): i32 { return LAPS; }
export function stat(i: i32): i32 {
  return i == 0 ? stWalls : (i == 1 ? stSpins : (i == 2 ? stItems : (i == 3 ? stBoosts : stAir)));
}
export function kX(k: i32): f32 { return unchecked(karts[k]).x; }
export function kY(k: i32): f32 { return unchecked(karts[k]).y; }
export function kAng(k: i32): f32 { return unchecked(karts[k]).ang; }
export function kSpeed(k: i32): f32 { return unchecked(karts[k]).fs; }
export function kItem(k: i32): i32 { return unchecked(karts[k]).item; }
export function kRoulette(k: i32): i32 { return unchecked(karts[k]).roulette; }
export function kPlace(k: i32): i32 { return unchecked(karts[k]).place; }
export function kLap(k: i32): i32 { return unchecked(karts[k]).lap; }
export function kDone(k: i32): i32 { return unchecked(karts[k]).done ? 1 : 0; }
export function kFinishTick(k: i32): i32 { return unchecked(karts[k]).finishTick; }
export function kFinishPlace(k: i32): i32 { return unchecked(karts[k]).finishPlace; }
export function kDrift(k: i32): i32 { return unchecked(karts[k]).drift; }
export function kDriftLevel(k: i32): i32 { let kt = unchecked(karts[k]); return kt.drift != 0 ? driftLevel(kt.charge) : 0; }
export function kInvinc(k: i32): i32 { return unchecked(karts[k]).invinc; }
export function kRespawn(k: i32): i32 { return unchecked(karts[k]).respawn; }
export function kNoPtr(k: i32): i32 { return unchecked(karts[k]).nptr; }
export function kFloat(k: i32): i32 { return unchecked(karts[k]).flt; }
export function kMerge(k: i32): i32 { return unchecked(karts[k]).merge; }
export function kMergeT(k: i32): i32 { return unchecked(karts[k]).mergeT; }
export function kSharp(k: i32): i32 { return unchecked(karts[k]).sharp; }
export function kBoost(k: i32): i32 { return unchecked(karts[k]).boost; }
export function kHeavy(k: i32): i32 { return unchecked(karts[k]).heavy; }
export function kThrottle(k: i32): i32 { return unchecked(karts[k]).throttle; }
export function kPan(k: i32): i32 { return unchecked(karts[k]).pan; }
export function kGuard(k: i32): i32 { return unchecked(karts[k]).guard; }
export function kHidden(k: i32): i32 { return unchecked(karts[k]).hidden; }
export function kZTop(k: i32): i32 { return unchecked(karts[k]).ztop; }
export function kBlur(k: i32): i32 { return unchecked(karts[k]).blur; }
export function kAir(k: i32): i32 { return unchecked(karts[k]).air ? 1 : 0; }
export function kZ(k: i32): f32 { return unchecked(karts[k]).z; }
export function kChar(k: i32): i32 { return unchecked(karts[k]).model; }
export function kSelected(k: i32): i32 { let kt = unchecked(karts[k]); return kt.rmode == 2 && kt.respawn > CUT - 30 ? 1 : 0; }

// Which cursor each kart is (0 Arrow, 1 Pointer, 2 I-beam, 3 Grab). Kart 0 is the player.
const roster: StaticArray<i32> = [0, 1, 2, 3];
export function setChar(k: i32, c: i32): void { if (k >= 0 && k < NK) unchecked(roster[k] = c & 3); }

@inline function driftLevel(charge: i32): i32 {
  return charge < 45 ? 0 : (charge < 110 ? 1 : (charge < 180 ? 2 : 3));
}

// =============================================================================================
// Race setup
// =============================================================================================

function nearestWp(x: f32, y: f32): i32 {
  let best = 0;
  let bestD: f32 = 1e30;
  for (let i = 0; i < wpCount; i++) {
    let dx = wpX(i) - x, dy = wpY(i) - y;
    let d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// demo = 1: attract mode with everybody on autopilot. demo = 0: a real race with a countdown.
export function reset(demo: i32): void {
  seed = (<u32>tick * 2654435761) ^ 0x2545f491;
  if (seed == 0) seed = 1;
  phase = demo != 0 ? PH_DEMO : PH_COUNT;
  countdown = 180;
  raceTick = 0;
  finishCount = 0;
  evN = 0;
  prevIn = 0;
  stWalls = 0; stSpins = 0; stItems = 0; stBoosts = 0; stAir = 0;
  for (let k = 0; k < NK; k++) {
    let kt = unchecked(karts[k]);
    let g = gridPtr + <usize>(k * 12);
    kt.x = load<f32>(g); kt.y = load<f32>(g + 4); kt.ang = load<f32>(g + 8);
    kt.vx = 0; kt.vy = 0; kt.fs = 0; kt.vz = 0;
    kt.z = heightAt(kt.x, kt.y); kt.prevG = kt.z; kt.air = false; kt.airT = 0;
    kt.skill = k == 0 ? 3.3 : (k == 1 ? 3.17 : (k == 2 ? 3.25 : 3.34));
    kt.lane = k == 1 ? -13 : (k == 2 ? 13 : (k == 3 ? 3 : -5));
    kt.wp = nearestWp(kt.x, kt.y); kt.lap = 0; kt.check = true; kt.progress = 0;
    kt.done = false; kt.finishTick = 0; kt.finishPlace = 0; kt.place = k + 1;
    kt.item = 0; kt.roulette = 0; kt.hold = 0;
    kt.boost = 0; kt.invinc = 0; kt.spin = 0; kt.spinYaw = 0; kt.heavy = 0; kt.guard = 0; kt.hidden = 0; kt.ztop = 0; kt.zMsg = 0; kt.blur = 0; kt.sharp = 0; kt.merge = 0; kt.mergeT = -1; kt.flt = 0; kt.fdx = 0; kt.fdy = 0; kt.fw = 0; kt.nptr = 0; kt.npc = 0; kt.mset = 0; kt.cornerT = 0; kt.dragBy = -1; kt.rmode = 0; kt.boxCool = 0; kt.throttle = 0; kt.pan = 0; kt.aimRow = -1; kt.aimOn = false;
    kt.model = unchecked(roster[k]);
    kt.drift = 0; kt.charge = 0; kt.respawn = 0; kt.wallCool = 0; kt.stuck = 0; kt.lastType = T_ROAD;
  }
  for (let i = 0; i < NPROJ; i++) unchecked(jOn[i] = 0);
  for (let i = 0; i < NBOX; i++) { unchecked(bOn[i] = 1); unchecked(bT[i] = 0); }
  for (let i = 0; i < 64; i++) { unchecked(boxOff[i] = 0); unchecked(boxLock[i] = 0); } // every checkbox starts checked
  for (let i = 0; i < NPART; i++) unchecked(pLife[i] = 0);
  for (let k = 0; k < NK; k++) progressUpdate(k, unchecked(karts[k]));
  rank();
  updateCamera(true);
}

// =============================================================================================
// The step
// =============================================================================================

export function step(input: i32): void {
  tick++;
  let pressed = input & ~prevIn;
  prevIn = input;

  if (phase == PH_COUNT) {
    if (countdown > 0 && countdown % 60 == 0) emit(E_COUNT, countdown / 60, 0, 0);
    countdown--;
    if (countdown <= 0) { phase = PH_RACE; raceTick = 0; emit(E_GO, 0, 0, 0); }
  } else {
    raceTick++;
  }

  for (let k = 0; k < NK; k++) {
    quietParts = k != 0 && unchecked(karts[k]).hidden > 0;
    updateKart(k, input, pressed);
  }
  quietParts = false;
  collideKarts();
  updateBoxes();
  updateProj();
  updateParts();
  rank();
  updateCamera(false);
}

// A speed-up pad, Hot Reload or Grab & pan clears any blur and keeps your view sharp while the boost lasts.
// (A drift boost doesn't count: that's your own doing.)
function sharpen(k: i32, kt: Kart, t: i32): void {
  if (kt.sharp < t) kt.sharp = t;
  if (kt.blur > 0) { kt.blur = 0; emit(E_UNBLUR, k, 0, 0); }
}

function updateKart(k: i32, input: i32, pressed: i32): void {
  let kt = unchecked(karts[k]);
  if (kt.wallCool > 0) kt.wallCool--;
  if (kt.boxCool > 0) kt.boxCool--;
  if (kt.boost > 0) kt.boost--;
  if (kt.invinc > 0) kt.invinc--;
  if (kt.heavy > 0) kt.heavy--;
  if (kt.throttle > 0 && kt.respawn == 0 && kt.flt == 0) kt.throttle--; // "Slow down" only runs while they're actually driving
  if (kt.guard > 0) { kt.guard--; if (kt.guard == 0) emit(E_FINALLY, k, 0, 0); }
  if (kt.hidden > 0) { kt.hidden--; if (kt.hidden == 0) emit(E_SHOWN, k, 0, 0); }
  if (kt.ztop > 0) { kt.ztop--; if (kt.ztop == 0) emit(E_ZDONE, k, 0, 0); }
  if (kt.nptr > 0) { kt.nptr--; if (kt.nptr == 0) emit(E_PTRON, k, 0, 0); }
  if (kt.npc > 0) kt.npc--;
  if (kt.zMsg > 0) kt.zMsg--;
  if (kt.blur > 0) kt.blur--;
  if (kt.sharp > 0) kt.sharp--;
  if (kt.roulette > 0) {
    kt.roulette--;
    if (kt.roulette == 0) {
      kt.item = rollItem(kt.place, kt.model, k);
      let lvh = k == 0 ? 0 : lv();   // how long a CPU sits on an item: shorter on harder levels
      kt.hold = lvh == 0 ? 60 + <i32>(rnd() * 200.0) : (lvh == 1 ? 35 + <i32>(rnd() * 110.0) : (lvh == 2 ? 20 + <i32>(rnd() * 70.0) : 12 + <i32>(rnd() * 40.0)));
      emit(E_ITEM, k, kt.item, 0);
    }
  }
  if (kt.respawn > 0) { if (kt.merge > 0) endMerge(k, kt, 2); respawnStep(kt); progressUpdate(k, kt); return; }
  if (kt.flt > 0) { floatStep(k, kt); progressUpdate(k, kt); return; }

  cGas = false; cBrake = false; cSteer = 0; cDrift = false; cUse = false; cHop = false;
  if (kt.hopCool > 0) kt.hopCool--;
  let frozen = phase == PH_COUNT;
  let human = k == 0 && (input & IN_AUTO) == 0 && (phase == PH_COUNT || phase == PH_RACE);
  if (!frozen) {
    if (human) {
      cGas = (input & IN_UP) != 0;
      cBrake = (input & IN_DOWN) != 0;
      if (input & IN_LEFT) cSteer -= 1;
      if (input & IN_RIGHT) cSteer += 1;
      cDrift = (input & IN_DRIFT) != 0;
      cUse = (pressed & IN_ITEM) != 0;
      cHop = (pressed & IN_HOP) != 0;
    } else {
      ai(k, kt);
    }
  }
  if (kt.spin > 0) {
    kt.spin--;
    cGas = false; cBrake = false; cSteer = 0; cDrift = false; cUse = false;
    kt.spinYaw += 0.42;
    if (kt.spin == 0) kt.spinYaw = 0;
  }
  if (cUse && kt.item != I_NONE && kt.roulette == 0) useItem(k, kt);
  if (kt.pan > 0) panSteer(k, kt);
  if (kt.merge > 0) mergeSteer(k, kt);
  else if (kt.mset > 0) mergeSettle(kt, human);

  let ty = typeAt(kt.x, kt.y);
  let fx = Mathf.cos(kt.ang), fy = Mathf.sin(kt.ang);
  let fs = kt.vx * fx + kt.vy * fy;
  let ls = -kt.vx * fy + kt.vy * fx;

  // top speed for this surface
  let maxS: f32 = 3.4;
  if (!kt.air) {
    let terr: f32 = ty == T_SAND ? 0.62 : (ty == T_GRASS ? 0.46 : 1.0);
    if ((kt.invinc > 0 || kt.boost > 0) && terr < 0.88) terr = 0.88; // boosting cuts through the grass
    maxS *= terr;
  }
  if (kt.heavy > 0) maxS *= 0.62;
  if (kt.throttle > 0) maxS *= 0.5; // right-clicked: "Slow down"
  if (kt.invinc > 0) maxS += 0.6;
  if (kt.boost > 0) maxS += 1.3;
  if (kt.pan > 0) maxS = 6.4;
  if (kt.merge > 0) maxS = MERGE_S;
  if (k != 0 || (input & IN_AUTO) != 0 || phase == PH_DEMO || phase == PH_DONE) maxS *= rubber(k, kt) * cpuTop(k);

  if (!kt.air) {
    if (cGas) fs += (kt.boost > 0 || kt.merge > 0 ? 0.14 : 0.055) * (1.0 - 0.5 * fs / maxS);
    else if (cBrake) { fs -= fs > 0 ? 0.11 : 0.035; if (fs < -1.2) fs = -1.2; }
    else fs *= 0.985;
    if (fs > maxS) fs -= Mathf.min(fs - maxS, 0.07);
    // gravity along the slope: uphill slows you down, downhill speeds you up
    let gx = heightAt(kt.x + 2, kt.y) - heightAt(kt.x - 2, kt.y);
    let gy = heightAt(kt.x, kt.y + 2) - heightAt(kt.x, kt.y - 2);
    fs -= (gx * fx + gy * fy) * 0.25 * 0.07;
    if (ty == T_BOOST) {
      if (kt.lastType != T_BOOST) emit(E_PAD, k, 0, 0);
      if (kt.boost < 50) kt.boost = 50;
      sharpen(k, kt, 50);
    }
    if (ty == T_WATER) { startRespawn(k, kt, 1); return; }
    if (ty != T_ROAD && ty != T_BOOST && Mathf.abs(fs) > 1.0 && (tick & 1) == 0) {
      spawnPart(kt.x - fx * 4, kt.y - fy * 4, kt.z + 1, -fx * 0.3 + (rnd() - 0.5) * 0.4, -fy * 0.3 + (rnd() - 0.5) * 0.4, 0.3 + rnd() * 0.3, 22, ty == T_SAND ? C_DUST : C_GRASS, 0.9);
    }
  }
  kt.lastType = ty;

  // ---- a small hop: tap the hop button on the ground (not mid-drift, spin or pan)
  if (cHop && !kt.air && kt.drift == 0 && kt.spin == 0 && kt.pan == 0 && kt.hopCool == 0) {
    kt.air = true; kt.vz = 0.95; kt.airT = 0; kt.hopped = true; kt.hopCool = 24;
    burst(kt.x, kt.y, kt.z + 1, 4, C_DUST);
    emit(E_HOP, k, 0, 0);
  }

  // ---- drifting: hop with the drift button while steering, hold it, release for a boost
  let grip = clampf(Mathf.abs(fs) / 1.2, 0, 1);
  let dir: f32 = fs >= 0 ? 1 : -1;
  if (kt.drift == 0) {
    if (cDrift && !kt.air && fs > 1.6 && cSteer != 0 && kt.spin == 0) {
      kt.drift = cSteer > 0 ? 1 : -1;
      kt.charge = 0;
      kt.air = true; kt.vz = 0.6; kt.airT = 0; // the little hop
    }
  } else if (!cDrift || fs < 1.0 || kt.spin > 0) {
    if (!cDrift && fs >= 1.0 && kt.spin == 0) {
      let lvl = driftLevel(kt.charge);
      if (lvl > 0) {
        let b = lvl == 1 ? 28 : (lvl == 2 ? 52 : 80);
        if (kt.boost < b) kt.boost = b;
        emit(E_BOOST, k, lvl, 0);
        if (k == 0) stBoosts++;
      }
    }
    kt.drift = 0; kt.charge = 0;
  }

  let turn: f32;
  if (kt.drift != 0) {
    let s = cSteer * <f32>kt.drift; // +1 steering into the drift, -1 against it
    turn = <f32>kt.drift * (0.026 + 0.017 * s);
    kt.charge += s > 0 ? 2 : 1;
    let lvl = driftLevel(kt.charge);
    if (lvl > 0 || (tick & 3) == 0) {
      let col = lvl == 0 ? C_LOG : (lvl == 1 ? C_LOG : (lvl == 2 ? C_WARN : C_ERROR));
      for (let side = -1; side <= 1; side += 2) {
        let wx = kt.x - fx * 4.2 - fy * 4.6 * <f32>side;
        let wy = kt.y - fy * 4.2 + fx * 4.6 * <f32>side;
        spawnPart(wx, wy, kt.z + 1, (rnd() - 0.5) * 0.9 - fx * 0.4, (rnd() - 0.5) * 0.9 - fy * 0.4, 0.4 + rnd() * 0.5, lvl == 0 ? 10 : 16, col, lvl == 0 ? 0.6 : 0.8);
      }
    }
  } else {
    turn = cSteer * 0.034 * grip * dir;
  }
  if (kt.air && kt.drift == 0) turn *= 0.35;
  kt.ang = wrapAngle(kt.ang + turn);

  // rebuild the velocity along the new heading; the sideways part slides away (grip)
  fx = Mathf.cos(kt.ang); fy = Mathf.sin(kt.ang);
  ls *= kt.drift != 0 ? 0.9 : (kt.air ? 0.97 : 0.5);
  if (kt.drift != 0) ls -= <f32>kt.drift * fs * 0.012;
  kt.vx = fx * fs - fy * ls;
  kt.vy = fy * fs + fx * ls;
  kt.fs = fs;

  // ---- move, bouncing off walls
  let nx = kt.x + kt.vx, ny = kt.y + kt.vy;
  if (typeAt(nx, ny) == T_WALL) {
    if (typeAt(nx, kt.y) != T_WALL) { ny = kt.y; kt.vy *= -0.35; }
    else if (typeAt(kt.x, ny) != T_WALL) { nx = kt.x; kt.vx *= -0.35; }
    else { nx = kt.x; ny = kt.y; kt.vx *= -0.4; kt.vy *= -0.4; }
    kt.drift = 0; kt.charge = 0;
    if (kt.wallCool == 0) {
      emit(E_WALL, k, 0, 0);
      kt.wallCool = 20;
      if (k == 0) { stWalls++; shake = 0.5; }
      burst(nx, ny, kt.z + 3, 6, C_WHITE);
    }
  }
  kt.x = nx; kt.y = ny;
  if (kt.x < 4 || kt.y < 4 || kt.x > <f32>(TEX - 5) || kt.y > <f32>(TEX - 5)) { startRespawn(k, kt, 0); return; }

  // ---- vertical: stick to the ground unless it falls away faster than gravity can follow
  let g = heightAt(kt.x, kt.y);
  if (!kt.air) {
    let tv = g - kt.prevG;
    if (tv < kt.vz - GRAV - 0.12 && fs > 1.5) {
      kt.air = true; kt.airT = 0;
    } else {
      kt.z = g; kt.vz = tv;
    }
  }
  if (kt.air) {
    kt.vz -= GRAV;
    kt.z += kt.vz;
    kt.airT++;
    if (kt.z <= g) {
      if (kt.hopped && kt.airT <= 30) {
        burst(kt.x, kt.y, g + 1, 4, C_DUST); // a plain hop: just a puff
      } else if (kt.airT > 12) {
        emit(E_LAND, k, kt.airT, 0);
        burst(kt.x, kt.y, g + 1, 8, C_DUST);
        if (k == 0) { stAir += kt.airT; shake = 0.35; }
      }
      kt.z = g; kt.air = false; kt.vz = 0; kt.airT = 0; kt.hopped = false;
    }
  }
  kt.prevG = g;

  // ---- exhaust
  if (kt.boost > 0) {
    for (let i = 0; i < 2; i++) {
      spawnPart(kt.x - fx * 6.5, kt.y - fy * 6.5, kt.z + 3, -fx * 0.6 + (rnd() - 0.5) * 0.3, -fy * 0.6 + (rnd() - 0.5) * 0.3, 0.15 + rnd() * 0.2, 12, i == 0 ? C_FLAME : C_FLAME2, 1.0);
    }
  }

  progressUpdate(k, kt);
}

// ---- Difficulty: how good the CPU racers are (yours is never changed). 0 dev (the original tuning, until 0.9.24),
// 1 staging (the default; the old prod), 2 prod (the old Friday deploy), 3 Friday deploy (new, harder still).
// The attract-mode demo always runs at index 0.
let level: i32 = 1;
export function setDifficulty(d: i32): void { level = d < 0 ? 0 : (d > 3 ? 3 : d); }
export function getDifficulty(): i32 { return level; }
const LV_TOP: StaticArray<f32> = [1.0, 1.03, 1.065, 1.095];   // CPU top speed (and their target speed)
const LV_CORNER: StaticArray<f32> = [0.78, 0.84, 0.9, 0.95]; // how much speed they keep through a tight turn
const LV_AHEAD: StaticArray<f32> = [0.93, 0.97, 1.0, 1.0];    // easing off when far ahead of you
const LV_BEHIND: StaticArray<f32> = [1.06, 1.08, 1.1, 1.12];  // pushing when far behind you
const LV_GAP: StaticArray<f32> = [6, 7, 8, 9];                // how far ahead/behind (waypoints) before either kicks in
// corner-exit boosts (a CPU's stand-in for drifting): ticks of steering hard that earn one, and how big
const LV_CB_MIN: StaticArray<i32> = [9999, 40, 28, 20];
const LV_CB: StaticArray<i32> = [0, 28, 40, 52];
function lv(): i32 { return phase == PH_DEMO ? 0 : level; }   // the attract-mode race uses the gentlest tuning
// Test hook: makes the player's autopilot this much faster, to stand in for a human who drifts (tests/difficulty.py).
let apPace: f32 = 1.0;
export function debugPace(f: f32): void { apPace = f; }
function cpuTop(k: i32): f32 { return k == 0 ? apPace : unchecked(LV_TOP[lv()]); }

// "Exponential backoff": CPU karts ease off when far ahead of you and push when far behind.
function rubber(k: i32, kt: Kart): f32 {
  if (k == 0 || phase == PH_DEMO) return 1.0;
  let gap = kt.progress - unchecked(karts[0]).progress;
  let g = unchecked(LV_GAP[level]);
  if (gap > g) return unchecked(LV_AHEAD[level]);
  if (gap < -g) return unchecked(LV_BEHIND[level]);
  return 1.0;
}

function ai(k: i32, kt: Kart): void {
  let n = wpCount;
  if (n < 3) return;
  let la = kt.fs > 2.5 ? 3 : 2;
  let t = (kt.wp + la) % n;
  let t2 = (t + 1) % n;
  let tdx = wpX(t2) - wpX(t), tdy = wpY(t2) - wpY(t);
  let tl = Mathf.sqrt(tdx * tdx + tdy * tdy) + 0.001;
  let lane = aimLane(kt);
  let tx = wpX(t) - tdy / tl * lane;
  let ty = wpY(t) + tdx / tl * lane;
  let diff = wrapAngle(Mathf.atan2(ty - kt.y, tx - kt.x) - kt.ang);
  cSteer = clampf(diff * 2.4, -1, 1);
  let target = kt.skill * rubber(k, kt) * cpuTop(k);
  if (Mathf.abs(diff) > 0.5) target *= k == 0 ? 0.78 : unchecked(LV_CORNER[lv()]);
  // prod and up: a CPU that has been steering hard through a bend gets a little boost on the way out,
  // like a drift boost (they don't really drift)
  if (k != 0) {
    let cbMin = unchecked(LV_CB_MIN[lv()]);
    if (Mathf.abs(cSteer) > 0.45 && kt.fs > 2.2 && kt.spin == 0) kt.cornerT++;
    else if (Mathf.abs(cSteer) < 0.15) {
      if (kt.cornerT >= cbMin) {
        let b = unchecked(LV_CB[lv()]);
        if (kt.cornerT >= cbMin * 2) b += b >> 1;
        if (kt.boost < b) kt.boost = b;
      }
      kt.cornerT = 0;
    }
  }
  if (kt.blur > 0) { // can't see straight: wobble and ease off
    cSteer = clampf(cSteer + Mathf.sin(<f32>tick * 0.11 + <f32>k * 1.7) * 0.55, -1, 1);
    target *= 0.82;
  }
  cGas = kt.fs < target;
  cBrake = kt.fs > target + 0.7;

  if (kt.item != I_NONE && kt.roulette == 0) {
    kt.hold--;
    if (kt.hold <= 0) {
      // aim where it matters; give up waiting after ten seconds
      if (kt.item == I_EXC) cUse = someoneAhead(k, kt, 220, 0.25) || kt.hold < -600;
      else if (kt.item == I_NODE) cUse = someoneBehind(k, kt, 120) || kt.hold < -600;
      else if (kt.item == I_CLICK) cUse = someoneNear(k, kt, 60) || kt.hold < -400;
      else if (kt.item == I_PAN) cUse = Mathf.abs(diff) < 0.2 || kt.hold < -300;
      else if (kt.item == I_TRY) cUse = threatNear(k, kt) || kt.hold < -500; // wrap it in a try when an Exception is coming
      else if (kt.item == I_Z) cUse = nodeAhead(kt) || kt.hold < -600; // save it for a pile of node_modules
      else if (kt.item == I_BLUR) cUse = someoneBehind(k, kt, 150) || kt.hold < -600; // drop it in someone's path
      else if (kt.item == I_NOPTR) cUse = (kt.place < NK && someoneBehind(k, kt, 220)) || kt.hold < -500;
      else if (kt.item == I_FLOAT) {
        let n2 = wpCount;
        let w1 = (kt.wp + 2) % n2, w2 = (kt.wp + 14) % n2;
        let bend = Mathf.abs(wrapAngle(Mathf.atan2(wpY(w2) - wpY(w1), wpX(w2) - wpX(w1)) - kt.ang));
        cUse = bend > 0.7 || threatNear(k, kt) || kt.hold < -500;
      }
      else if (kt.item == I_FORCE) { // push as soon as the leader is a real way off
        let t = kt.place > 1 ? kartAtPlace(1) : -1;
        cUse = (t >= 0 && unchecked(karts[t]).progress - kt.progress > 5) || kt.hold < -900;
      }
      else if (kt.item == I_MERGE) { // merge when the racer ahead is within reach, but not already alongside
        let t = kt.place > 1 ? kartAtPlace(kt.place - 1) : -1;
        let gap: f32 = t >= 0 ? unchecked(karts[t]).progress - kt.progress : 0;
        cUse = (t >= 0 && gap > 1.5 && gap < 14) || kt.hold < -600;
      }
      else cUse = true;
    }
  }
  if (phase != PH_COUNT && Mathf.abs(kt.fs) < 0.25 && kt.spin == 0) {
    kt.stuck++;
    if (kt.stuck > 120) { kt.stuck = 0; startRespawn(k, kt, 0); }
  } else {
    kt.stuck = 0;
  }
}

function someoneAhead(k: i32, kt: Kart, range: f32, cone: f32): bool {
  for (let j = 0; j < NK; j++) {
    if (j == k) continue;
    let o = unchecked(karts[j]);
    if (o.hidden > 0) continue; // visibility: hidden
    let dx = o.x - kt.x, dy = o.y - kt.y;
    let d2 = dx * dx + dy * dy;
    if (d2 > range * range || d2 < 100) continue;
    if (Mathf.abs(wrapAngle(Mathf.atan2(dy, dx) - kt.ang)) < cone) return true;
  }
  return false;
}

// A pile of node_modules is lying on the track just ahead.
function nodeAhead(kt: Kart): bool {
  for (let i = 0; i < NPROJ; i++) {
    if (unchecked(jOn[i]) == 0 || unchecked(jKind[i]) != I_NODE) continue;
    let dx = unchecked(jX[i]) - kt.x, dy = unchecked(jY[i]) - kt.y;
    let d2 = dx * dx + dy * dy;
    if (d2 < 170 * 170 && Mathf.abs(wrapAngle(Mathf.atan2(dy, dx) - kt.ang)) < 0.5) return true;
  }
  return false;
}

// An Uncaught Exception is about to land on this kart (the only thing a try block catches).
function threatNear(k: i32, kt: Kart): bool {
  for (let i = 0; i < NPROJ; i++) {
    if (unchecked(jOn[i]) == 0 || unchecked(jKind[i]) != I_EXC) continue;
    if (unchecked(jOwner[i]) == k && unchecked(jAge[i]) < 45) continue;
    let dx = unchecked(jX[i]) - kt.x, dy = unchecked(jY[i]) - kt.y;
    if (dx * dx + dy * dy < 100 * 100) return true;
  }
  return false;
}

function someoneNear(k: i32, kt: Kart, range: f32): bool {
  for (let j = 0; j < NK; j++) {
    if (j == k) continue;
    let o = unchecked(karts[j]);
    if (o.hidden > 0) continue; // visibility: hidden
    let dx = o.x - kt.x, dy = o.y - kt.y;
    if (dx * dx + dy * dy < range * range && o.respawn == 0) return true;
  }
  return false;
}

// CPU drivers try to steer for a still-checked box when a row is coming up (about half
// the time, decided once per row), and otherwise keep to their own lane.
const LANES: StaticArray<f32> = [-27, -9, 9, 27];
function aimLane(kt: Kart): f32 {
  let rows = boxCount >> 2;
  let fx = Mathf.cos(kt.ang), fy = Mathf.sin(kt.ang);
  for (let r = 0; r < rows; r++) {
    let p = boxPosPtr + (<usize>(r * 4 + 1) << 3), q = boxPosPtr + (<usize>(r * 4 + 2) << 3);
    let cx = (load<f32>(p) + load<f32>(q)) * 0.5, cy = (load<f32>(p + 4) + load<f32>(q + 4)) * 0.5;
    let dx = cx - kt.x, dy = cy - kt.y;
    let ahead = dx * fx + dy * fy;
    if (ahead > 8 && ahead < 170 && dx * dx + dy * dy < 190 * 190) {
      if (kt.aimRow != r) { kt.aimRow = r; kt.aimOn = rnd() < 0.55; }
      if (!kt.aimOn) return kt.lane;
      let best: f32 = kt.lane, bd: f32 = 1e9;
      for (let o = 0; o < 4; o++) {
        if (unchecked(boxOff[r * 4 + o]) > 0) continue;
        let d = Mathf.abs(unchecked(LANES[o]) - kt.lane);
        if (d < bd) { bd = d; best = unchecked(LANES[o]); }
      }
      return best;
    }
  }
  kt.aimRow = -1;
  return kt.lane;
}

// Grab & pan: the cursor holds the page and drags you along the racing line.
function panSteer(k: i32, kt: Kart): void {
  kt.pan--;
  let n = wpCount;
  let t = (kt.wp + 3) % n;
  let diff = wrapAngle(Mathf.atan2(wpY(t) - kt.y, wpX(t) - kt.x) - kt.ang);
  cSteer = clampf(diff * 3.0, -1, 1);
  cGas = true; cBrake = false; cDrift = false;
  if (kt.invinc < 2) kt.invinc = 2;
  if (kt.boost < 2) kt.boost = 2;
  sharpen(k, kt, 2);
  if ((tick & 1) == 0) {
    let fx = Mathf.cos(kt.ang), fy = Mathf.sin(kt.ang);
    for (let i = 0; i < 2; i++) { // speed lines out to the sides, so none fly into the camera
      let side: f32 = (i == 0 ? -1.0 : 1.0) * (9.0 + rnd() * 6.0);
      spawnPart(kt.x + fx * 4 - fy * side, kt.y + fy * 4 + fx * side, kt.z + 1 + rnd() * 7, -fx * 1.2, -fy * 1.2, 0, 7, C_WHITE, 0.6);
    }
  }
}

// git merge: autopilot along the racing line, ghosting through other racers, until you're just past the
// racer who was one place ahead when you used it. Gives up after MERGE_T; a hit, a grab or a right-click
// on the way is a merge conflict and stops it (see hit, useItem's right-click and updateKart's respawn).
function mergeSteer(k: i32, kt: Kart): void {
  let t = kt.mergeT;
  if (kt.done || (t >= 0 && kt.progress > unchecked(karts[t]).progress + MERGE_LEAD)) { endMerge(k, kt, 0); return; }
  kt.merge--;
  if (kt.merge == 0) { endMerge(k, kt, 1); return; }
  // On rails: at 5.2 the normal steering can't turn tightly enough, so the merge drives the heading itself and
  // pulls you back onto the racing line, rather than running wide onto the grass.
  let n = wpCount, w = kt.wp;
  let pv = (w - 1 + n) % n, nx = (w + 1) % n;
  let sx = wpX(nx) - wpX(pv), sy = wpY(nx) - wpY(pv);
  let sl = Mathf.sqrt(sx * sx + sy * sy);
  if (sl > 0.01) {
    let ux = sx / sl, uy = sy / sl;
    let lat = (kt.x - wpX(w)) * -uy + (kt.y - wpY(w)) * ux; // how far left/right of the line you are
    kt.x -= -uy * lat * 0.2; kt.y -= ux * lat * 0.2;
  }
  let la = (w + 2) % n; // look about 64 units up the line
  kt.ang = wrapAngle(kt.ang + wrapAngle(Mathf.atan2(wpY(la) - kt.y, wpX(la) - kt.x) - kt.ang) * 0.35);
  cSteer = 0; cGas = true; cBrake = false; cDrift = false; cHop = false;
  kt.drift = 0; kt.charge = 0;
  sharpen(k, kt, 2); // it's a speed-up, so it clears a blur like Hot Reload does
  // a branch line on the track behind you, with a commit dot every few metres
  let fx = Mathf.cos(kt.ang), fy = Mathf.sin(kt.ang);
  let big = (kt.merge % 9) == 0;
  // short-lived: the camera is ~45 units back, so anything that lives longer than ~8 ticks flies past the lens
  spawnPart(kt.x - fx * 5, kt.y - fy * 5, kt.z + (big ? 2.5 : 1.5), 0, 0, 0, big ? 8 : 6, big ? C_WHITE : C_GIT, big ? 1.2 : 0.7);
  if (big) spawnPart(kt.x - fx * 5, kt.y - fy * 5, kt.z + 2.5, 0, 0, 0, 8, C_GIT, 0.8);
}

// The direction the road runs at waypoint w.
function roadAngle(w: i32): f32 {
  let n = wpCount;
  let pv = (w - 1 + n) % n, nx = (w + 1) % n;
  return Mathf.atan2(wpY(nx) - wpY(pv), wpX(nx) - wpX(pv));
}

// After a git merge: for MSET_T ticks the car steers itself along the road unless you steer (yours wins).
function mergeSettle(kt: Kart, human: bool): void {
  kt.mset--;
  let w = (kt.wp + 2) % wpCount;
  let auto = clampf(wrapAngle(Mathf.atan2(wpY(w) - kt.y, wpX(w) - kt.x) - kt.ang) * 3.0, -1, 1);
  if (!human || cSteer == 0) cSteer = auto;
}

// float: left: you leave the normal flow and glide in a straight line to a waypoint further up the track,
// lifted just enough to clear what's underneath. Nothing in the flow touches you on the way: no walls,
// pads, pits, item boxes, other racers or items. You come back down at the end, where the line rejoins the track.
function floatStep(k: i32, kt: Kart): void {
  kt.flt--;
  kt.x += kt.fdx; kt.y += kt.fdy;
  let g = heightAt(kt.x, kt.y);
  let floor = Mathf.max(g, Mathf.max(heightAt(kt.x + kt.fdx * 10, kt.y + kt.fdy * 10), heightAt(kt.x + kt.fdx * 22, kt.y + kt.fdy * 22)));
  let u: f32 = 1.0 - <f32>kt.flt / <f32>FLOAT_T;
  let want = floor + 4.0 + 6.0 * Mathf.sin(PI * u);
  kt.z += (want - kt.z) * 0.18;
  if (kt.z < g + 1.0) kt.z = g + 1.0;
  kt.vx = kt.fdx; kt.vy = kt.fdy;
  kt.fs = Mathf.sqrt(kt.fdx * kt.fdx + kt.fdy * kt.fdy);
  kt.drift = 0; kt.charge = 0; kt.spin = 0; kt.spinYaw = 0;
  let n = wpCount, w2 = (kt.fw + 1) % n;
  let road = Mathf.atan2(wpY(w2) - wpY(kt.fw), wpX(w2) - wpX(kt.fw));
  if (kt.flt < 36) kt.ang += wrapAngle(road - kt.ang) * 0.12; // turn to face the road as you come down
  if (kt.flt == 0) kt.ang = road;
  if ((tick & 3) == 0) { // a faint dotted outline of where you would have been
    spawnPart(kt.x - kt.fdx * 2, kt.y - kt.fdy * 2, kt.z + 2, 0, 0, -0.02, 8, (tick & 4) != 0 ? C_FLOAT : C_WHITE, 0.7);
  }
  if (kt.flt == 0) { // back in the flow: drop the last little bit and carry on
    let sp: f32 = kt.fs > 3.6 ? 3.6 : kt.fs;
    let fx = Mathf.cos(kt.ang), fy = Mathf.sin(kt.ang);
    kt.vx = fx * sp; kt.vy = fy * sp; kt.fs = sp;
    kt.air = kt.z > g + 0.5; kt.vz = 0; kt.airT = 0; kt.hopped = true;
    kt.prevG = g;
  }
}

function endMerge(k: i32, kt: Kart, why: i32): void {
  if (kt.merge == 0 && why != 1) return;
  emit(E_MERGED, k, kt.mergeT, why);
  kt.merge = 0; kt.mergeT = -1;
  if (why == 2) { burst(kt.x, kt.y, kt.z + 5, 10, C_GIT); return; }
  // merged (or gave up): hand back control pointing down the road, at a speed you can steer at
  kt.ang = roadAngle(kt.wp);
  let sp: f32 = kt.fs > 4.0 ? 4.0 : kt.fs;
  kt.vx = Mathf.cos(kt.ang) * sp; kt.vy = Mathf.sin(kt.ang) * sp; kt.fs = sp;
  kt.mset = MSET_T;
}

function someoneBehind(k: i32, kt: Kart, range: f32): bool {
  for (let j = 0; j < NK; j++) {
    if (j == k) continue;
    let o = unchecked(karts[j]);
    if (o.hidden > 0) continue; // visibility: hidden
    let dx = o.x - kt.x, dy = o.y - kt.y;
    if (dx * dx + dy * dy > range * range) continue;
    if (Mathf.abs(wrapAngle(Mathf.atan2(dy, dx) - kt.ang)) > 2.4) return true;
  }
  return false;
}

// For testing and for fun, from the console: hmr.wasm.giveItem(0, 2) hands you !important.
// testing: throw an item (3, 4 or 5) at kart k from a little way in front of it, from racer `by`
// Test hook: racer k uses `item` right now (skipping the roulette and the CPU's judgement).
export function debugUse(k: i32, item: i32): void {
  if (k < 0 || k >= NK || item < 1 || item > I_LAST) return;
  let kt = unchecked(karts[k]);
  kt.item = item; kt.roulette = 0;
  useItem(k, kt);
}

export function debugThrow(kind: i32, k: i32, by: i32): void {
  let kt = unchecked(karts[k]);
  let fx = Mathf.cos(kt.ang), fy = Mathf.sin(kt.ang);
  let still = kind == I_NODE || kind == I_BLUR;
  let dd: f32 = kind == I_NODE ? 14 : (kind == I_BLUR ? 30 : 40);
  spawnProj(kind, by, kt.x + fx * dd, kt.y + fy * dd, kind == I_BLUR ? heightAt(kt.x + fx * dd, kt.y + fy * dd) : kt.z + (kind == I_PROM ? 6 : 3), still ? 0 : -fx * 3, still ? 0 : -fy * 3, k);
}
// testing: how many blur clouds are out, and how far the nearest is from kart 0 (count * 10000 + distance, and z gap)
export function debugClouds(): f32 {
  let n = 0, best: f32 = 9999;
  let kt = unchecked(karts[0]);
  for (let i = 0; i < NPROJ; i++) {
    if (unchecked(jOn[i]) == 0 || unchecked(jKind[i]) != I_BLUR) continue;
    n++;
    let dx = unchecked(jX[i]) - kt.x, dy = unchecked(jY[i]) - kt.y;
    let d = Mathf.sqrt(dx * dx + dy * dy);
    if (d < best) { best = d; dbgZ = kt.z - unchecked(jZ[i]); }
  }
  return <f32>n * 10000 + best;
}
let dbgZ: f32 = 0;
export function debugCloudZ(): f32 { return dbgZ; }
export function giveItem(k: i32, item: i32): void {
  if (k < 0 || k >= NK || item < 0 || item > I_LAST) return;
  let kt = unchecked(karts[k]);
  kt.item = item; kt.roulette = 0; kt.hold = 30;
  emit(E_ITEM, k, item, 0);
}

// Power-up lab: which items the boxes may hand out (bit n = item n). All on = the normal place-based rolls.
const ALL_ITEMS: i32 = 0xFFFFE; // items 1..19
let itemMask: i32 = ALL_ITEMS;
export function setItemMask(m: i32): void { itemMask = m & ALL_ITEMS; }
export function getItemMask(): i32 { return itemMask; }

// With the lab narrowed down, a box hands out a random one of the enabled items, whatever your place is.
// (Cut & paste, Drag & Drop, git merge and git push --force do nothing from first place, so those are skipped there unless they're all that's left.)
function rollEnabled(place: i32): i32 {
  let n = 0;
  for (let i = 1; i <= I_LAST; i++) {
    if ((itemMask & (1 << i)) == 0) continue;
    if (place <= 1 && (i == I_CUT || i == I_DRAG || i == I_MERGE || i == I_FORCE)) continue;
    n++;
  }
  let skipDead = n > 0;
  if (!skipDead) for (let i = 1; i <= I_LAST; i++) if ((itemMask & (1 << i)) != 0) n++;
  if (n == 0) return I_NONE;
  let pick = <i32>(rnd() * <f32>n);
  if (pick >= n) pick = n - 1;
  for (let i = 1; i <= I_LAST; i++) {
    if ((itemMask & (1 << i)) == 0) continue;
    if (skipDead && place <= 1 && (i == I_CUT || i == I_DRAG || i == I_MERGE || i == I_FORCE)) continue;
    if (pick == 0) return i;
    pick--;
  }
  return I_NONE;
}

// git push --force is the comeback item: only the back of the pack rolls it. You get 10% of the boxes in 4th and
// 3% in 3rd; a CPU's chance depends on the level (none on dev, then rising through staging, prod and Friday deploy)
const LV_FORCE4: StaticArray<f32> = [0.06, 0.13, 0.24, 0.34];
const LV_FORCE3: StaticArray<f32> = [0.0, 0.04, 0.09, 0.14];
function forceChance(place: i32, k: i32): f32 {
  if (place < 3) return 0;
  if (k == 0) return place >= 4 ? 0.10 : 0.03;
  return place >= 4 ? unchecked(LV_FORCE4[lv()]) : unchecked(LV_FORCE3[lv()]);
}

function rollItem(place: i32, char: i32, k: i32): i32 {
  if (itemMask != ALL_ITEMS) return rollEnabled(place);
  if (rnd() < forceChance(place, k)) return I_FORCE;
  // about one roll in five is your cursor's own power-up (cut & paste needs someone ahead to cut)
  let special = I_CLICK + char;
  if (rnd() < 0.22 && (special != I_CUT || place > 1)) return special;
  let r = rnd();
  // Drag & Drop is the strongest item, so it only turns up when you're behind, and more often the further back
  // try…catch is a defensive item, so it turns up most for whoever is out in front (and getting shot at)
  // float: left is a small shortcut for everyone: 4% in 1st, 7% in 2nd, 6% in 3rd and 4th
  // pointer-events: none is for when you're ahead (cursor attacks come from behind): 7% in 1st and 2nd, 4% in 3rd
  if (place <= 1) return r < 0.19 ? I_HOT : (r < 0.39 ? I_EXC : (r < 0.56 ? I_NODE : (r < 0.68 ? I_BLUR : (r < 0.79 ? I_TRY : (r < 0.83 ? I_FLOAT : (r < 0.9 ? I_NOPTR : I_HIDE))))));
  if (place == 2) return r < 0.17 ? I_HOT : (r < 0.28 ? I_EXC : (r < 0.37 ? I_NODE : (r < 0.46 ? I_BLUR : (r < 0.6 ? I_PROM : (r < 0.66 ? I_TRY : (r < 0.72 ? I_HIDE : (r < 0.79 ? I_Z : (r < 0.86 ? I_FLOAT : (r < 0.93 ? I_NOPTR : I_DRAG)))))))));
  // git merge is a comeback item: only in 3rd (7%) and 4th (11%), before the cursor's own 22% special
  if (place == 3) return r < 0.14 ? I_HOT : (r < 0.29 ? I_PROM : (r < 0.41 ? I_IMP : (r < 0.47 ? I_BLUR : (r < 0.53 ? I_HIDE : (r < 0.6 ? I_Z : (r < 0.65 ? I_TRY : (r < 0.69 ? I_NOPTR : (r < 0.75 ? I_FLOAT : (r < 0.82 ? I_MERGE : (r < 0.91 ? I_DRAG : I_PAGE))))))))));
  return r < 0.15 ? I_HOT : (r < 0.34 ? I_IMP : (r < 0.49 ? I_PROM : (r < 0.57 ? I_Z : (r < 0.63 ? I_FLOAT : (r < 0.74 ? I_MERGE : (r < 0.87 ? I_PAGE : I_DRAG))))));
}

function kartAtPlace(p: i32): i32 {
  for (let k = 0; k < NK; k++) if (unchecked(karts[k]).place == p) return k;
  return -1;
}

function useItem(k: i32, kt: Kart): void {
  let it = kt.item;
  kt.item = I_NONE;
  emit(E_USE, k, it, 0);
  if (k == 0) stItems++;
  let fx = Mathf.cos(kt.ang), fy = Mathf.sin(kt.ang);
  if (it == I_HOT) {
    if (kt.boost < 90) kt.boost = 90;
    sharpen(k, kt, 90);
  } else if (it == I_IMP) {
    kt.invinc = 360;
  } else if (it == I_EXC) {
    spawnProj(I_EXC, k, kt.x + fx * 9, kt.y + fy * 9, kt.z + 3, fx * 6.2, fy * 6.2, -1);
  } else if (it == I_PROM) {
    spawnProj(I_PROM, k, kt.x + fx * 9, kt.y + fy * 9, kt.z + 6, fx * 5.5, fy * 5.5, kartAtPlace(kt.place - 1));
  } else if (it == I_NODE) {
    spawnProj(I_NODE, k, kt.x - fx * 12, kt.y - fy * 12, kt.z, 0, 0, -1);
  } else if (it == I_DRAG) {
    // The cursor picks up everyone ahead (unless they're !important or already finished), holds
    // them in the air where they were for a couple of seconds, then sets them back down.
    for (let j = 0; j < NK; j++) {
      if (j == k) continue;
      let o = unchecked(karts[j]);
      if (o.place < kt.place && o.invinc == 0 && !o.done && o.respawn == 0 && o.flt == 0 && o.nptr > 0) { emit(E_NOPTR, j, k, I_DRAG); continue; }
      if (o.place < kt.place && o.invinc == 0 && !o.done && o.respawn == 0 && o.flt == 0) {
        o.respawn = HOLD;
        o.rmode = 1;
        o.dragBy = k;
        o.vx = 0; o.vy = 0; o.fs = 0; o.drift = 0; o.charge = 0; o.spin = 0; o.spinYaw = 0; o.air = false; o.vz = 0;
        emit(E_DRAG, j, k, 0);
      }
    }
  } else if (it == I_CLICK) {
    // a Material-style ripple: a ring of light, and anyone inside it spins out
    let n = 0;
    for (let j = 0; j < NK; j++) {
      if (j == k) continue;
      let o = unchecked(karts[j]);
      let dx = o.x - kt.x, dy = o.y - kt.y;
      if (dx * dx + dy * dy < 78 * 78 && Mathf.abs(o.z - kt.z) < 14) {
        if (o.nptr > 0 && o.respawn == 0 && o.flt == 0) { emit(E_NOPTR, j, k, I_CLICK); continue; }
        if (hit(j, CAUSE_RIPPLE, k)) n++;
      }
    }
    for (let i = 0; i < 48; i++) { // two rings, like a click ripple
      let a = <f32>i / 24.0 * TAU, v: f32 = i < 24 ? 2.9 : 1.9;
      spawnPart(kt.x + Mathf.cos(a) * 5, kt.y + Mathf.sin(a) * 5, kt.z + 3, Mathf.cos(a) * v, Mathf.sin(a) * v, 0.05, 26, i < 24 ? C_RIPPLE : C_WHITE, 2.0);
    }
    emit(E_RIPPLE, k, n, 0);
  } else if (it == I_MENU) {
    // right-click the racer ahead (or, from first place, the one behind) and choose "Slow down"
    let t = kt.place > 1 ? kartAtPlace(kt.place - 1) : kartAtPlace(2);
    if (t >= 0) {
      let o = unchecked(karts[t]);
      if (o.nptr > 0 && !o.done) emit(E_NOPTR, t, k, I_MENU);
      else if (o.invinc == 0 && !o.done) { o.throttle = 240; emit(E_MENU, t, k, 0); if (o.merge > 0) endMerge(t, o, 2); }
    }
  } else if (it == I_CUT) {
    // select the racer directly ahead, then cut and paste them just behind you
    let t = kartAtPlace(kt.place - 1);
    if (t >= 0) {
      let o = unchecked(karts[t]);
      if (o.nptr > 0 && !o.done && o.respawn == 0 && o.flt == 0) emit(E_NOPTR, t, k, I_CUT);
      else if (o.invinc == 0 && !o.done && o.respawn == 0 && o.flt == 0) {
        o.respawn = CUT; o.rmode = 2; o.dragBy = k;
        o.vx = 0; o.vy = 0; o.fs = 0; o.drift = 0; o.charge = 0; o.spin = 0; o.spinYaw = 0; o.air = false; o.vz = 0;
        emit(E_CUT, t, k, 0);
      }
    }
  } else if (it == I_PAN) {
    kt.pan = 75;
    if (kt.fs < 5.0) { kt.fs = 5.0; kt.vx = Mathf.cos(kt.ang) * 5.0; kt.vy = Mathf.sin(kt.ang) * 5.0; } // the page jumps when grabbed
    emit(E_PAN, k, 0, 0);
  } else if (it == I_TRY) {
    kt.guard = GUARD;
    for (let i = 0; i < 20; i++) {
      let a = <f32>i / 20.0 * TAU;
      spawnPart(kt.x + Mathf.cos(a) * 9, kt.y + Mathf.sin(a) * 9, kt.z + 2 + <f32>(i & 3) * 3, Mathf.cos(a) * 0.4, Mathf.sin(a) * 0.4, 0.25, 22, (i & 1) != 0 ? C_TRY : C_WHITE, 1.1);
    }
  } else if (it == I_HIDE) {
    kt.hidden = HIDE_T;
    for (let i = 0; i < 18; i++) { // a puff where you were, then nothing
      let a = rnd() * TAU, v: f32 = 0.3 + rnd() * 0.5;
      spawnPart(kt.x + Mathf.cos(a) * 4, kt.y + Mathf.sin(a) * 4, kt.z + 2 + rnd() * 9, Mathf.cos(a) * v, Mathf.sin(a) * v, 0.15, 16 + <i32>(rnd() * 10.0), (i & 1) != 0 ? C_WHITE : C_DUST, 1.2);
    }
  } else if (it == I_Z) {
    kt.ztop = Z_T;
    for (let i = 0; i < 16; i++) { // layers stacking up on top of you
      let a = <f32>(i & 7) / 8.0 * TAU;
      spawnPart(kt.x + Mathf.cos(a) * 7, kt.y + Mathf.sin(a) * 7, kt.z + 2 + <f32>(i >> 3) * 5, 0, 0, 0.45 + <f32>(i >> 3) * 0.2, 26, (i & 1) != 0 ? C_ZTOP : C_WHITE, 1.2);
    }
  } else if (it == I_BLUR) {
    let bx = kt.x - fx * 18, by = kt.y - fy * 18;
    spawnProj(I_BLUR, k, bx, by, heightAt(bx, by), 0, 0, -1);
    for (let i = 0; i < 14; i++) {
      let a = rnd() * TAU, v: f32 = 0.2 + rnd() * 0.4;
      spawnPart(bx, by, heightAt(bx, by) + 4 + rnd() * 6, Mathf.cos(a) * v, Mathf.sin(a) * v, 0.1, 18 + <i32>(rnd() * 10.0), C_WHITE, 1.4);
    }
  } else if (it == I_MERGE) {
    let t = kt.place > 1 ? kartAtPlace(kt.place - 1) : -1;
    if (t < 0 || t == k) {
      // nobody ahead to merge into: "Already up to date", and a little nudge for your trouble
      if (kt.boost < 40) kt.boost = 40;
      emit(E_MERGE, k, -1, 1);
    } else {
      kt.merge = MERGE_T; kt.mergeT = t;
      kt.pan = 0;
      if (kt.fs < 3.6) { kt.fs = 3.6; kt.vx = Mathf.cos(kt.ang) * 3.6; kt.vy = Mathf.sin(kt.ang) * 3.6; }
      emit(E_MERGE, k, t, 0);
    }
  } else if (it == I_NOPTR) {
    kt.nptr = NOPTR_T;
    for (let i = 0; i < 16; i++) {
      let a = <f32>i / 16.0 * TAU;
      spawnPart(kt.x + Mathf.cos(a) * 8, kt.y + Mathf.sin(a) * 8, kt.z + 4, Mathf.cos(a) * 0.5, Mathf.sin(a) * 0.5, 0.2, 18, (i & 1) != 0 ? C_NOPTR : C_WHITE, 1.0);
    }
  } else if (it == I_FLOAT) {
    // The furthest waypoint ahead within FLOAT_D in a straight line (on a bend, that's a shortcut), preferring
    // one at least 240 away so the float never crawls. Always 2 s, and never more than FLOAT_SKIP waypoints, so
    // the most it can gain over just driving is ~7 waypoints (~230 units), even across a hairpin.
    let n = wpCount, best = -1, bd: f32 = 0, near = -1, nd: f32 = 0;
    for (let s2 = 2; s2 <= FLOAT_SKIP; s2++) {
      let w = (kt.wp + s2) % n;
      let dx = wpX(w) - kt.x, dy = wpY(w) - kt.y, d = Mathf.sqrt(dx * dx + dy * dy);
      if (d <= FLOAT_D && d >= 240) { best = s2; bd = d; }
      if (d <= FLOAT_D) { near = s2; nd = d; }
    }
    if (best < 0) { best = near >= 0 ? near : 2; bd = nd; }
    let w = (kt.wp + best) % n;
    kt.flt = FLOAT_T; kt.fw = w;
    kt.fdx = (wpX(w) - kt.x) / <f32>FLOAT_T; kt.fdy = (wpY(w) - kt.y) / <f32>FLOAT_T;
    kt.ang = Mathf.atan2(kt.fdy, kt.fdx);
    kt.air = false; kt.vz = 0; kt.pan = 0;
    if (kt.merge > 0) endMerge(k, kt, 1);
    for (let i = 0; i < 12; i++) {
      let a = <f32>i / 12.0 * TAU;
      spawnPart(kt.x + Mathf.cos(a) * 6, kt.y + Mathf.sin(a) * 6, kt.z + 1, Mathf.cos(a) * 0.3, Mathf.sin(a) * 0.3, 0.2, 20, (i & 1) != 0 ? C_FLOAT : C_WHITE, 1.1);
    }
    emit(E_FLOAT, k, best, 0);
  } else if (it == I_FORCE) {
    // Pushes you up to the leader: same lap and waypoint, side by side (toward the middle of the road from them)
    // and a hair behind, going their speed. (16 units over toward the middle of the road, 10 behind.) The leader doesn't move, so they stay in front until you pass them.
    let t = kt.place > 1 ? kartAtPlace(1) : -1;
    if (t < 0 || unchecked(karts[t]).done) {
      emit(E_FORCE, k, -1, 0);
    } else {
      let o = unchecked(karts[t]);
      if (kt.merge > 0) endMerge(k, kt, 1);
      kt.flt = 0; kt.pan = 0;
      let before = kt.progress;
      burst(kt.x, kt.y, kt.z + 5, 14, C_FORCE);
      let w = o.wp, a = roadAngle(w);
      let ca = Mathf.cos(a), sa = Mathf.sin(a);
      let nx = -sa, ny = ca;
      let lo = (o.x - wpX(w)) * nx + (o.y - wpY(w)) * ny;
      let shift: f32 = lo >= 0 ? -16 : 16; // 16 units over, toward the middle of the road
      kt.x = o.x + nx * shift - ca * 10; kt.y = o.y + ny * shift - sa * 10;
      // prevG must follow the kart: the vertical step reads `g - prevG` as the slope, so a stale value from the old spot
      // turned the height difference between the two spots into upward speed and fired the kart into the sky
      kt.z = heightAt(kt.x, kt.y); kt.prevG = kt.z; kt.vz = 0; kt.air = false; kt.airT = 0; kt.hopped = false;
      kt.wp = w; kt.lap = o.lap; kt.check = o.check;
      kt.ang = a;
      let sp: f32 = o.fs > 3.0 ? o.fs : 3.0;
      kt.fs = sp; kt.vx = ca * sp; kt.vy = sa * sp;
      kt.drift = 0; kt.charge = 0; kt.spin = 0; kt.spinYaw = 0;
      kt.hold = 0; kt.wallCool = 0; kt.stuck = 0; kt.mset = MSET_T;
      progressUpdate(k, kt);
      if (kt.progress >= o.progress) kt.progress = o.progress - 0.05; // the leader stays in front
      let gained = <i32>(kt.progress - before);
      burst(kt.x, kt.y, kt.z + 5, 14, C_FORCE);
      sharpen(k, kt, 30);
      emit(E_FORCE, k, t, gained < 0 ? 0 : gained);
    }
  } else if (it == I_PAGE) {
    let t = kartAtPlace(1);
    if (t == k) t = kartAtPlace(2);
    if (t >= 0) {
      let o = unchecked(karts[t]);
      spawnProj(I_PAGE, k, o.x, o.y, o.z + 90, 0, 0, t);
    }
  }
}

function hit(v: i32, cause: i32, by: i32): bool {
  let kt = unchecked(karts[v]);
  if (kt.invinc > 0 || kt.respawn > 0 || kt.spin > 0 || kt.flt > 0) return false;
  if (kt.merge > 0) endMerge(v, kt, 2); // merge conflict
  kt.spin = 55;
  kt.vx *= 0.35; kt.vy *= 0.35;
  kt.drift = 0; kt.charge = 0;
  if (cause == I_NODE) kt.heavy = 150;
  emit(E_HIT, v, cause, by);
  burst(kt.x, kt.y, kt.z + 5, 14, C_WARN);
  if (v == 0) { stSpins++; shake = 1.0; }
  return true;
}

function collideKarts(): void {
  for (let i = 0; i < NK; i++) {
    let a = unchecked(karts[i]);
    if (a.respawn > 0 || a.merge > 0 || a.flt > 0) continue; // a git merge ghosts through everyone
    for (let j = i + 1; j < NK; j++) {
      let b = unchecked(karts[j]);
      if (b.respawn > 0 || b.merge > 0 || b.flt > 0 || Mathf.abs(a.z - b.z) > 6) continue;
      let dx = b.x - a.x, dy = b.y - a.y;
      let d2 = dx * dx + dy * dy;
      if (d2 >= 100 || d2 < 0.0001) continue;
      let d = Mathf.sqrt(d2);
      let nx = dx / d, ny = dy / d;
      let push: f32 = (<f32>10 - d) * 0.5;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
      let va = a.vx * nx + a.vy * ny, vb = b.vx * nx + b.vy * ny;
      if (va - vb > 0) {
        let imp = (va - vb) * 0.8;
        a.vx -= nx * imp; a.vy -= ny * imp;
        b.vx += nx * imp; b.vy += ny * imp;
      }
      if (a.invinc > 0 && b.invinc == 0) {
        if (a.pan > 0 && b.nptr > 0) { if (b.npc == 0) { emit(E_NOPTR, j, i, I_PAN); b.npc = 40; } } // grabbing goes through it
        else hit(j, CAUSE_RAM, i);
      } else if (b.invinc > 0 && a.invinc == 0) {
        if (b.pan > 0 && a.nptr > 0) { if (a.npc == 0) { emit(E_NOPTR, i, j, I_PAN); a.npc = 40; } }
        else hit(i, CAUSE_RAM, j);
      }
    }
  }
}

// cause: 1 = fell into the pit, 0 = anything else
function startRespawn(k: i32, kt: Kart, cause: i32): void {
  if (kt.respawn > 0) return;
  kt.respawn = 100;
  kt.rmode = 0;
  kt.vx = 0; kt.vy = 0; kt.fs = 0; kt.drift = 0; kt.charge = 0; kt.spin = 0; kt.spinYaw = 0; kt.air = false; kt.vz = 0;
  let n = wpCount;
  let w = kt.wp;
  let w2 = (w + 1) % n;
  kt.rx = wpX(w); kt.ry = wpY(w);
  kt.rang = Mathf.atan2(wpY(w2) - wpY(w), wpX(w2) - wpX(w));
  emit(E_RESPAWN, k, cause, 0);
}

// The giant cursor. After a fall it lifts you out and drops you back on the racing line.
// After Drag & Drop it lifts you up, lets you dangle where you were, then puts you back down.
// Put a cut kart down two waypoints behind whoever cut it, and fix up its lap count so it really
// is behind them (it may have been ahead across the start line).
function pasteBehind(kt: Kart): void {
  let u = unchecked(karts[kt.dragBy]);
  let n = wpCount;
  let w = ((u.wp - 2) % n + n) % n;
  let w2 = (w + 1) % n;
  let dx = wpX(w2) - wpX(w), dy = wpY(w2) - wpY(w);
  let l = Mathf.sqrt(dx * dx + dy * dy) + 0.001;
  kt.x = wpX(w) + dy / l * 12;
  kt.y = wpY(w) - dx / l * 12;
  kt.ang = Mathf.atan2(dy, dx);
  kt.wp = w;
  kt.lap = w > u.wp ? u.lap - 1 : u.lap;
  kt.check = w >= n / 2;
}

function respawnStep(kt: Kart): void {
  kt.respawn--;
  if (kt.rmode == 2) { // cut & paste
    let g = heightAt(kt.x, kt.y);
    if (kt.respawn == CUT - 30) { pasteBehind(kt); kt.z = heightAt(kt.x, kt.y) + 22; burst(kt.x, kt.y, kt.z, 10, C_SELECT); }
    else if (kt.respawn < CUT - 30) kt.z += (g - kt.z) * 0.12;
    if (kt.respawn == 0) { let g2 = heightAt(kt.x, kt.y); kt.z = g2; kt.prevG = g2; kt.air = false; kt.vz = 0; kt.dragBy = -1; kt.rmode = 0; }
    return;
  }
  if (kt.rmode == 1) {
    let g = heightAt(kt.x, kt.y);
    let t = HOLD - kt.respawn;
    if (t < 36) kt.z += 1.2;
    else if (kt.respawn > 50) kt.z = g + 43 + Mathf.sin(<f32>t * 0.16) * 1.5;
    else kt.z += (g - kt.z) * 0.09;
    if (kt.respawn == 0) { kt.z = g; kt.prevG = g; kt.air = false; kt.vz = 0; kt.dragBy = -1; kt.rmode = 0; }
    return;
  }
  if (kt.respawn > 55) {
    kt.z += 1.4;
  } else if (kt.respawn == 55) {
    kt.x = kt.rx; kt.y = kt.ry; kt.ang = kt.rang;
    kt.z = heightAt(kt.x, kt.y) + 60;
  } else {
    let g = heightAt(kt.x, kt.y);
    kt.z += (g - kt.z) * 0.1;
    if (kt.respawn == 0) { kt.z = g; kt.prevG = g; kt.air = false; kt.vz = 0; }
  }
}

// =============================================================================================
// Laps and places
// =============================================================================================

@inline function wpD2(kt: Kart, i: i32): f32 {
  let dx = wpX(i) - kt.x, dy = wpY(i) - kt.y;
  return dx * dx + dy * dy;
}

function progressUpdate(k: i32, kt: Kart): void {
  let n = wpCount;
  if (n < 3) return;
  for (let i = 0; i < 8; i++) {
    let nx = (kt.wp + 1) % n;
    if (wpD2(kt, nx) < wpD2(kt, kt.wp)) {
      kt.wp = nx;
      if (nx == 0 && kt.check) { kt.lap++; kt.check = false; onLap(k, kt); }
      if (kt.wp == n / 2) kt.check = true;
    } else break;
  }
  for (let i = 0; i < 8; i++) {
    let pv = (kt.wp - 1 + n) % n;
    if (wpD2(kt, pv) < wpD2(kt, kt.wp)) {
      if (kt.wp == 0) { kt.lap--; kt.check = true; }
      kt.wp = pv;
    } else break;
  }
  let nx = (kt.wp + 1) % n;
  let sx = wpX(nx) - wpX(kt.wp), sy = wpY(nx) - wpY(kt.wp);
  let frac = ((kt.x - wpX(kt.wp)) * sx + (kt.y - wpY(kt.wp)) * sy) / (sx * sx + sy * sy + 0.001);
  kt.progress = <f32>(kt.lap * n + kt.wp) + clampf(frac, -0.5, 1);
}

function onLap(k: i32, kt: Kart): void {
  if (phase == PH_DEMO || phase == PH_COUNT) return;
  if (kt.lap > LAPS) {
    if (!kt.done) {
      kt.done = true;
      finishCount++;
      kt.finishPlace = finishCount;
      kt.finishTick = raceTick;
      emit(E_FINISH, k, finishCount, 0);
      if (k == 0) phase = PH_DONE;
    }
  } else {
    emit(E_LAP, k, kt.lap, 0);
  }
}

function rank(): void {
  for (let k = 0; k < NK; k++) {
    let a = unchecked(karts[k]);
    let ahead = 0;
    for (let j = 0; j < NK; j++) {
      if (j == k) continue;
      let b = unchecked(karts[j]);
      if (b.done) { if (!a.done || b.finishPlace < a.finishPlace) ahead++; }
      else if (!a.done && (b.progress > a.progress || (b.progress == a.progress && j < k))) ahead++;
    }
    a.place = ahead + 1;
  }
}

// =============================================================================================
// Items, boxes and particles
// =============================================================================================

function spawnProj(kind: i32, owner: i32, x: f32, y: f32, z: f32, vx: f32, vy: f32, target: i32): void {
  let slot = -1;
  for (let i = 0; i < NPROJ; i++) if (unchecked(jOn[i]) == 0) { slot = i; break; }
  if (slot < 0) { slot = jNext; jNext = (jNext + 1) % NPROJ; }
  unchecked(jOn[slot] = 1); unchecked(jKind[slot] = kind);
  unchecked(jX[slot] = x); unchecked(jY[slot] = y); unchecked(jZ[slot] = z);
  unchecked(jVX[slot] = vx); unchecked(jVY[slot] = vy);
  unchecked(jOwner[slot] = owner); unchecked(jTarget[slot] = target); unchecked(jAge[slot] = 0);
}

function updateProj(): void {
  for (let i = 0; i < NPROJ; i++) {
    if (unchecked(jOn[i]) == 0) continue;
    let kind = unchecked(jKind[i]);
    let age = unchecked(jAge[i]) + 1;
    unchecked(jAge[i] = age);
    let x = unchecked(jX[i]), y = unchecked(jY[i]), z = unchecked(jZ[i]);
    let vx = unchecked(jVX[i]), vy = unchecked(jVY[i]);

    if (kind == I_EXC) {
      let nx = x + vx, ny = y + vy;
      if (typeAt(nx, y) == T_WALL) { vx = -vx; nx = x; }
      if (typeAt(x, ny) == T_WALL) { vy = -vy; ny = y; }
      x = nx; y = ny;
      z = heightAt(x, y) + 3;
      if (age > 420) { unchecked(jOn[i] = 0); continue; }
      if ((age & 3) == 0) spawnPart(x, y, z, 0, 0, 0.2, 14, C_ERROR, 0.7);
    } else if (kind == I_PROM) {
      let t = unchecked(jTarget[i]);
      let sp: f32 = 6.0;
      if (age > 25 && t >= 0) {
        let o = unchecked(karts[t]);
        let cur = Mathf.atan2(vy, vx);
        let d = clampf(wrapAngle(Mathf.atan2(o.y - y, o.x - x) - cur), -0.12, 0.12);
        cur += d;
        vx = Mathf.cos(cur) * sp; vy = Mathf.sin(cur) * sp;
      }
      x += vx; y += vy;
      z = heightAt(x, y) + 6 + Mathf.sin(<f32>age * 0.3) * 1.2;
      if (age > 600 || x < 0 || y < 0 || x > <f32>(TEX - 1) || y > <f32>(TEX - 1)) { unchecked(jOn[i] = 0); continue; }
      if ((age & 1) == 0) spawnPart(x, y, z, 0, 0, 0.1, 16, C_WARN, 0.6);
    } else if (kind == I_NODE) {
      z = heightAt(x, y);
    } else if (kind == I_BLUR) {
      if (age > BLUR_LIFE) { unchecked(jOn[i] = 0); continue; }
    } else if (kind == I_PAGE) {
      let t = unchecked(jTarget[i]);
      let o = unchecked(karts[t]);
      x = o.x; y = o.y;
      z -= 2.6;
      if (z <= o.z + 4) {
        unchecked(jOn[i] = 0);
        if (hit(t, I_PAGE, unchecked(jOwner[i]))) emit(E_PAGED, t, unchecked(jOwner[i]), 0);
        continue;
      }
    }
    unchecked(jX[i] = x); unchecked(jY[i] = y); unchecked(jZ[i] = z);
    unchecked(jVX[i] = vx); unchecked(jVY[i] = vy);

    if (kind == I_PAGE) continue;
    let r2: f32 = kind == I_NODE ? 90 : (kind == I_BLUR ? 230 : 64);
    for (let k = 0; k < NK; k++) {
      if (k == unchecked(jOwner[i]) && age < 45) continue;
      let kt = unchecked(karts[k]);
      if (kt.respawn > 0 || kt.flt > 0) continue; // float: left is out of the flow
      let dx = kt.x - x, dy = kt.y - y;
      if (kind == I_BLUR) {
        if (dx * dx + dy * dy < r2 && Mathf.abs(kt.z - z) < 14 && kt.invinc == 0 && kt.sharp == 0) {
          if (kt.blur == 0) emit(E_BLUR, k, unchecked(jOwner[i]), 0);
          kt.blur = BLUR_T;
        }
        continue;
      }
      if (dx * dx + dy * dy < r2 && Mathf.abs(kt.z + 3 - z) < 9) {
        if (kind == I_NODE && kt.ztop > 0) { // z-index: 2147483647 is above node_modules: ride right over it, it stays put
          if (kt.zMsg == 0) emit(E_OVER, k, 0, 0);
          kt.zMsg = 30;
          continue;
        }
        if (kt.guard > 0 && kind == I_EXC) { // caught: the Exception disappears and nothing happens to you
          unchecked(jOn[i] = 0);
          emit(E_CATCH, k, kind, unchecked(jOwner[i]));
          for (let p = 0; p < 16; p++) {
            let a = rnd() * TAU, v: f32 = 0.5 + rnd() * 0.9;
            spawnPart(x, y, z, Mathf.cos(a) * v, Mathf.sin(a) * v, 0.3 + rnd() * 0.6, 18 + <i32>(rnd() * 12.0), (p & 1) != 0 ? C_TRY : C_WHITE, 1.0);
          }
          break;
        }
        hit(k, kind, unchecked(jOwner[i]));
        unchecked(jOn[i] = 0);
        burst(x, y, z, 10, kind == I_PROM ? C_WARN : C_ERROR);
        break;
      }
    }
  }
}

// Radio buttons. Item boxes come in rows of four, and in each row exactly one is checked; the
// check hops around at random. Only the checked one pays out, and only your first button in a
// row counts. Nothing breaks, so everyone always gets all four.
// Item boxes are checkboxes: all four in a row start checked. Claiming one unchecks it for a few seconds.
const BOX_OFF: i32 = 240;
const boxOff = new StaticArray<i32>(64);  // steps until the box is checked again (0 = checked)
const boxLock = new StaticArray<i32>(64); // so the player gets one buzz per touch of an unchecked box
export function getRowMask(row: i32): i32 {
  let m = 0;
  for (let o = 0; o < 4; o++) if (row >= 0 && row < 16 && unchecked(boxOff[row * 4 + o]) == 0) m |= 1 << o;
  return m;
}

function updateBoxes(): void {
  for (let i = 0; i < boxCount; i++) {
    if (unchecked(boxOff[i]) > 0) unchecked(boxOff[i] = boxOff[i] - 1);
    if (unchecked(boxLock[i]) > 0) unchecked(boxLock[i] = boxLock[i] - 1);
  }
  for (let i = 0; i < boxCount; i++) {
    let bx = load<f32>(boxPosPtr + (<usize>i << 3)), by = load<f32>(boxPosPtr + (<usize>i << 3) + 4);
    let row = i >> 2, opt = i & 3;
    for (let k = 0; k < NK; k++) {
      let kt = unchecked(karts[k]);
      if (kt.respawn > 0 || kt.flt > 0) continue; // float: left is out of the flow
      let dx = kt.x - bx, dy = kt.y - by;
      if (dx * dx + dy * dy >= 90) continue;
      let checked = unchecked(boxOff[i]) == 0;
      let free = kt.item == I_NONE && kt.roulette == 0 && phase != PH_COUNT && !kt.done;
      if (checked) {
        if (!free) continue; // hands full: drive through it and leave it checked
        unchecked(boxOff[i] = BOX_OFF);
        if (k == 0) unchecked(boxLock[i] = 60); // you're still inside it next tick: no "unchecked" buzz for your own claim
        burst(bx, by, heightAt(bx, by) + 4, k == 0 ? 12 : 6, rgb(80, 220, 120));
        if (itemMask != 0) {
          kt.roulette = 70;
          if (k == 0) emit(E_BOX, row, opt, 1);
          emit(E_ROULETTE, k, 0, 0);
        } else if (k == 0) emit(E_BOX, row, opt, 2); // lab: every power-up is off, so the box gives nothing
      } else if (k == 0 && unchecked(boxLock[i]) == 0) {
        unchecked(boxLock[i] = 60);
        burst(bx, by, heightAt(bx, by) + 4, 8, rgb(160, 170, 190));
        emit(E_BOX, row, opt, 0);
      }
    }
  }
}

let quietParts = false; // set while updating a hidden CPU kart
function spawnPart(x: f32, y: f32, z: f32, vx: f32, vy: f32, vz: f32, life: i32, col: u32, size: f32): void {
  if (quietParts) return;
  let i = pNext;
  pNext = (pNext + 1) % NPART;
  unchecked(pX[i] = x); unchecked(pY[i] = y); unchecked(pZ[i] = z);
  unchecked(pVX[i] = vx); unchecked(pVY[i] = vy); unchecked(pVZ[i] = vz);
  unchecked(pLife[i] = life); unchecked(pCol[i] = col); unchecked(pSize[i] = size);
}

function burst(x: f32, y: f32, z: f32, n: i32, col: u32): void {
  for (let i = 0; i < n; i++) {
    let a = rnd() * TAU;
    let s: f32 = 0.4 + rnd() * 0.8;
    spawnPart(x, y, z, Mathf.cos(a) * s, Mathf.sin(a) * s, 0.4 + rnd() * 0.9, 20 + <i32>(rnd() * 14.0), (i & 1) != 0 ? col : C_WHITE, 0.9);
  }
}

function updateParts(): void {
  for (let i = 0; i < NPART; i++) {
    let l = unchecked(pLife[i]);
    if (l <= 0) continue;
    unchecked(pLife[i] = l - 1);
    unchecked(pX[i] = pX[i] + pVX[i]);
    unchecked(pY[i] = pY[i] + pVY[i]);
    unchecked(pVZ[i] = pVZ[i] - 0.04);
    unchecked(pZ[i] = pZ[i] + pVZ[i]);
    unchecked(pVX[i] = pVX[i] * 0.95);
    unchecked(pVY[i] = pVY[i] * 0.95);
  }
}

// =============================================================================================
// Camera
// =============================================================================================

function updateCamera(snap: bool): void {
  let p = unchecked(karts[0]);
  let target = p.ang;
  if (p.drift != 0) target = wrapAngle(p.ang - <f32>p.drift * 0.32);
  if (p.spin > 0) target = camYaw;
  camYaw = snap ? target : wrapAngle(camYaw + wrapAngle(target - camYaw) * 0.14);
  let dist: f32 = 40 + camHSet * 0.4;
  let tx = p.x - Mathf.cos(camYaw) * dist, ty = p.y - Mathf.sin(camYaw) * dist;
  if (snap) { camX = tx; camY = ty; }
  else { camX += (tx - camX) * 0.5; camY += (ty - camY) * 0.5; }
  let tz = p.z + camHSet;
  let floor = heightAt(camX, camY) + 4;
  if (tz < floor) tz = floor;
  camZ = snap ? tz : camZ + (tz - camZ) * 0.2;
  if (camZ < floor) camZ = floor;
  // when the ground behind pushes the camera up (landing on a steep slope), tilt down to keep you in view
  let lookT = clampf((camZ - (p.z + camHSet)) / dist, 0, 0.7);
  look = snap ? lookT : look + (lookT - look) * 0.15;
  shake *= 0.88;
}

// =============================================================================================
// Rendering
// =============================================================================================

let focal: f32 = 1;
let look: f32 = 0; // extra downward tilt, as a slope: the horizon moves up by look × focal
let hz: f32 = 1;
let hv: f32 = 180; // the height a 16:9 frame of this view would have: other shapes are measured against it
let cs: f32 = 1;
let sn: f32 = 0;

// Derive the view for this frame and publish it for the JS terrain renderer.
export function prepare(): void {
  let half: f32 = fovDeg * 0.5 * 0.017453292;
  // Any shape from tall portrait to very wide. Taller frames zoom in a little (so the kart isn't tiny)
  // and share the extra height between sky and road; wider ones trim a little off the top and bottom.
  let wf = <f32>W, hf = <f32>H, ar = wf / hf;
  let wv: f32 = ar < 1.7777778 ? wf * (1.0 + (1.7777778 / ar - 1.0) * 0.5) : wf;
  hv = wv * 0.5625;
  focal = (wv * 0.5) / Mathf.tan(half);
  let sh = shake * Mathf.sin(<f32>tick * 1.9);
  hz = hv * 0.34 + (hf - hv) * (hf > hv ? 0.6 : 0.5) + sh * hv * 0.02 - look * focal;
  let yaw = camYaw + sh * 0.01;
  cs = Mathf.cos(yaw);
  sn = Mathf.sin(yaw);
  store<f32>(parPtr + 0, camX);
  store<f32>(parPtr + 4, camY);
  store<f32>(parPtr + 8, camZ);
  store<f32>(parPtr + 12, cs);
  store<f32>(parPtr + 16, sn);
  store<f32>(parPtr + 20, focal);
  store<f32>(parPtr + 24, hz);
  store<f32>(parPtr + 28, fogFar);
  store<f32>(parPtr + 32, <f32>W);
  store<f32>(parPtr + 36, <f32>H);
}

// Voxel space. Walk away from the camera in slices; in each slice step across all columns,
// look up the ground height, project it, and paint the column upward from where it was left.
// Each pixel is written once, nearest first, with its distance in the depth buffer.
export function renderTerrain(): void {
  prepare();
  for (let x = 0; x < W; x++) store<i32>(ybufPtr + (<usize>x << 2), H);
  let fogNear: f32 = fogFar * 0.4;
  let halfW: f32 = <f32>W * 0.5;
  let strideC = <usize>(W << 2);
  let strideD = <usize>(W << 1);
  let z: f32 = 1.0;
  while (z < fogFar) {
    let dz: f32 = 0.35 + z * 0.011;
    let sc: f32 = z / focal;
    let foot: f32 = sc > dz ? sc : dz;
    let lvl = 0;
    while (foot >= 2.0 && lvl < MIPS - 1) { foot *= 0.5; lvl++; }
    let mo = <usize>mipOffset(lvl);
    let cbase = colPtr + mo, hbase = hgtPtr + mo;
    let shift = TEX_SHIFT - lvl;
    let t: i32 = z > fogNear ? <i32>((z - fogNear) / (fogFar - fogNear) * 256.0) : 0;
    let inv: f32 = focal / z;
    let hzc: f32 = hz + camZ * inv;
    let d16 = <u16>(z * 16.0 < 65000.0 ? z * 16.0 : 65000.0);
    let off: f32 = (0.5 - halfW) * sc;
    let wx: f32 = camX + cs * z - sn * off;
    let wy: f32 = camY + sn * z + cs * off;
    let fx = <i32>((wx + 8192.0) * 65536.0);
    let fy = <i32>((wy + 8192.0) * 65536.0);
    let dfx = <i32>(-sn * sc * 65536.0);
    let dfy = <i32>(cs * sc * 65536.0);
    for (let x = 0; x < W; x++) {
      let ix = (fx >> 16) - 8192;
      let iy = (fy >> 16) - 8192;
      fx += dfx; fy += dfy;
      let h: f32;
      let c: u32;
      if (<u32>ix < <u32>TEX && <u32>iy < <u32>TEX) {
        let idx = <usize>(((iy >> lvl) << shift) | (ix >> lvl)) << 2;
        h = load<f32>(hbase + idx);
        c = load<u32>(cbase + idx);
      } else {
        h = OUT_H;
        c = lvl >= 4 ? CHECK_AVG : ((((ix >> 5) ^ (iy >> 5)) & 1) != 0 ? CHECK_A : CHECK_B);
      }
      let ys = <i32>(hzc - h * inv);
      let yp = ybufPtr + (<usize>x << 2);
      let yb = load<i32>(yp);
      if (ys < yb) {
        if (ys < 0) ys = 0;
        if (t > 0) c = blend(c, HAZE, t);
        let p = fbPtr + (<usize>(ys * W + x) << 2);
        let dp = depthPtr + (<usize>(ys * W + x) << 1);
        for (let y = ys; y < yb; y++) {
          store<u32>(p, c);
          store<u16>(dp, d16);
          p += strideC;
          dp += strideD;
        }
        store<i32>(yp, ys);
      }
    }
    z += dz;
  }
}

@inline function put(x: i32, y: i32, c: u32): void {
  store<u32>(fbPtr + (<usize>(y * W + x) << 2), c);
}

// Sky behind the terrain: gradient, distant mountains and drifting clouds, only where the
// terrain pass left the column empty.
export function renderSky(): void {
  let unit: f32 = hv / 180.0;
  for (let y = 0; y < H; y++) {
    let c = HAZE;
    if (<f32>y < hz) { let t: f32 = <f32>y / hz; c = blend(SKY_TOP, HAZE, <i32>(t * t * 256.0)); }
    store<u32>(skyPtr + (<usize>y << 2), c);
  }
  let drift: f32 = <f32>tick * 0.00025;
  let hzi = <i32>hz;
  for (let x = 0; x < W; x++) {
    let top = load<i32>(ybufPtr + (<usize>x << 2));
    if (top <= 0) continue;
    for (let y = 0; y < top; y++) {
      put(x, y, load<u32>(skyPtr + (<usize>y << 2)));
      store<u16>(depthPtr + (<usize>(y * W + x) << 1), 0xffff);
    }
    let a: f32 = camYaw + Mathf.atan(((<f32>x + 0.5) - <f32>W * 0.5) / focal);
    if (STARS) {
      // a fixed starfield: hash (heading bucket, row) so stars turn with the camera
      let ab = <u32>(<i32>Mathf.floor((a + 64.0) * 245.0));
      let ylim = hzi < top ? hzi : top;
      for (let y = 0; y < ylim; y++) {
        let yb = <u32>(<f32>y * 180.0 / hv);
        let hsh: u32 = ab * 73856093 ^ yb * 19349663;
        hsh ^= hsh >> 13; hsh *= 0x5bd1e995; hsh ^= hsh >> 15;
        if ((hsh & 255) < 2) {
          let lum = <u32>(150 + ((hsh >> 8) & 105));
          put(x, y, rgb(lum, lum, <u32>(lum + 20 > 255 ? 255 : lum + 20)));
        }
      }
    }
    for (let i = 0; i < 7; i++) {
      let fi = <f32>i;
      let ca: f32 = fi * 0.9 + 0.37 * Mathf.sin(fi * 2.1) + drift;
      let w: f32 = 0.16 + 0.06 * Mathf.sin(fi * 1.7 + 0.5);
      let d = wrapAngle(a - ca);
      if (Mathf.abs(d) < w) {
        let u = d / w;
        let puff: f32 = 0.72 + 0.28 * Mathf.abs(Mathf.sin(u * 7.0 + fi));
        let ch: f32 = (8.0 + 3.0 * Mathf.sin(fi * 3.3)) * unit * Mathf.sqrt(1.0 - u * u) * puff;
        let base: f32 = hz * (0.32 + 0.12 * Mathf.sin(fi * 5.1 + 1.0));
        let y0 = <i32>(base - ch), y1 = <i32>base;
        if (y0 < 0) y0 = 0;
        if (y1 > top) y1 = top;
        for (let y = y0; y < y1; y++) put(x, y, <f32>y > base - ch * 0.35 ? CLOUD_SHADE : CLOUD);
      }
    }
    let hf: f32 = (9.0 + 4.0 * Mathf.sin(3.0 * a + 1.3) + 2.5 * Mathf.sin(7.0 * a + 0.4) + 1.2 * Mathf.sin(13.0 * a + 2.0)) * unit;
    let y0 = <i32>(hz - hf);
    if (y0 < 0) y0 = 0;
    let y1 = hzi + 1 < top ? hzi + 1 : top;
    for (let y = y0; y < y1; y++) put(x, y, HILL_FAR);
  }
}

// ---- sprites

let psx: f32 = 0;
let psy: f32 = 0;
let pz: f32 = 0;

function project(x: f32, y: f32, z: f32): bool {
  let dx = x - camX, dy = y - camY;
  let zf = dx * cs + dy * sn;
  if (zf < 3) return false;
  let xr = -dx * sn + dy * cs;
  psx = <f32>W * 0.5 + xr * focal / zf;
  psy = hz + (camZ - z) * focal / zf;
  pz = zf;
  return true;
}

function frameFor(yaw: f32, x: f32, y: f32): i32 {
  let view = Mathf.atan2(y - camY, x - camX);
  let rel = wrapAngle(yaw - view);
  let f = <i32>Mathf.round(rel * (16.0 / TAU));
  return (f + 32) & 15;
}

@inline function fogT(z: f32): i32 {
  let fogNear: f32 = fogFar * 0.4;
  return z > fogNear ? <i32>(clampf((z - fogNear) / (fogFar - fogNear), 0, 1) * 256.0) : 0;
}

let blitA: i32 = 256; // opacity for the next blit, 0–256
let blitTop = false;   // z-index: 2147483647: ignore the depth buffer
function blit(model: i32, frame: i32, sx: f32, sy: f32, z: f32, tint: u32): void {
  let scale: f32 = focal / z / PPU; // screen pixels per atlas pixel
  if (scale < 0.03 || scale > 40) return;
  let x0: f32 = sx - ANCHOR_X * scale;
  let y0: f32 = sy - ANCHOR_Y * scale;
  let fsz: f32 = <f32>FRAME * scale;
  let ix0 = <i32>Mathf.ceil(x0 - 0.5), ix1 = <i32>Mathf.ceil(x0 + fsz - 0.5);
  let iy0 = <i32>Mathf.ceil(y0 - 0.5), iy1 = <i32>Mathf.ceil(y0 + fsz - 0.5);
  if (ix0 < 0) ix0 = 0;
  if (iy0 < 0) iy0 = 0;
  if (ix1 > W) ix1 = W;
  if (iy1 > H) iy1 = H;
  if (ix0 >= ix1 || iy0 >= iy1) return;
  let inv: f32 = 1.0 / scale;
  let d16: i32 = <i32>(z * 16.0) - 96; // a little slack so wheels aren't swallowed by the ground they sit on
  let t = fogT(z);
  let src = atlasPtr + (<usize>(model * FRAME * ATLAS_W + frame * FRAME) << 2);
  for (let y = iy0; y < iy1; y++) {
    let v = <i32>((<f32>y + 0.5 - y0) * inv);
    if (v < 0) v = 0;
    if (v >= FRAME) v = FRAME - 1;
    let srow = src + (<usize>(v * ATLAS_W) << 2);
    let drow = fbPtr + (<usize>(y * W) << 2);
    let zrow = depthPtr + (<usize>(y * W) << 1);
    let u: f32 = (<f32>ix0 + 0.5 - x0) * inv;
    for (let x = ix0; x < ix1; x++) {
      let ui = <i32>u;
      u += inv;
      if (ui >= FRAME) break;
      let c = load<u32>(srow + (<usize>ui << 2));
      if ((c >> 24) < 128) continue;
      if (!blitTop && <i32>load<u16>(zrow + (<usize>x << 1)) <= d16) continue;
      c |= 0xff000000;
      if (tint != 0) c = blend(c, tint, tint == C_SELECT ? 150 : 120);
      if (t > 0) c = blend(c, HAZE, t);
      if (blitA < 256) c = blend(load<u32>(drow + (<usize>x << 2)), c, blitA) | 0xff000000;
      store<u32>(drow + (<usize>x << 2), c);
    }
  }
}

function blitProp(src: usize, fw: i32, fh: i32, ax: f32, ay: f32, ppu: f32, sx: f32, sy: f32, z: f32, dzdx: f32, zlo: f32, zhi: f32): void {
  let scale: f32 = focal / z / ppu;
  if (scale < 0.02 || scale > 60) return;
  let x0: f32 = sx - ax * scale, y0: f32 = sy - ay * scale;
  let ix0 = <i32>Mathf.ceil(x0 - 0.5), ix1 = <i32>Mathf.ceil(x0 + <f32>fw * scale - 0.5);
  let iy0 = <i32>Mathf.ceil(y0 - 0.5), iy1 = <i32>Mathf.ceil(y0 + <f32>fh * scale - 0.5);
  if (ix0 < 0) ix0 = 0;
  if (iy0 < 0) iy0 = 0;
  if (ix1 > W) ix1 = W;
  if (iy1 > H) iy1 = H;
  if (ix0 >= ix1 || iy0 >= iy1) return;
  let inv: f32 = 1.0 / scale;
  let t = fogT(z);
  let flat: i32 = <i32>(z * 16.0) - 96;
  for (let y = iy0; y < iy1; y++) {
    let v = <i32>((<f32>y + 0.5 - y0) * inv);
    if (v < 0) v = 0;
    if (v >= fh) v = fh - 1;
    let srow = src + (<usize>(v * fw) << 2);
    let drow = fbPtr + (<usize>(y * W) << 2);
    let zrow = depthPtr + (<usize>(y * W) << 1);
    let u: f32 = (<f32>ix0 + 0.5 - x0) * inv;
    for (let x = ix0; x < ix1; x++) {
      let ui = <i32>u;
      u += inv;
      if (ui >= fw) break;
      let c = load<u32>(srow + (<usize>ui << 2));
      if ((c >> 24) < 128) continue;
      let d16 = flat;
      if (dzdx != 0) d16 = <i32>(clampf(z + (<f32>x + 0.5 - sx) * dzdx, zlo, zhi) * 16.0) - 96;
      if (<i32>load<u16>(zrow + (<usize>x << 1)) <= d16) continue;
      c |= 0xff000000;
      if (t > 0) c = blend(c, HAZE, t);
      store<u32>(drow + (<usize>x << 2), c);
    }
  }
}

function drawProp(i: i32): void {
  let p = propPtr + <usize>(i * 24);
  let x = load<f32>(p), y = load<f32>(p, 4), z = load<f32>(p, 8), ang = load<f32>(p, 12);
  let kind = load<i32>(p, 16), half = load<f32>(p, 20);
  let kp = pkPtr + <usize>(kind << 5);
  let off = load<i32>(kp), fw = load<i32>(kp, 4), fh = load<i32>(kp, 8), nfr = load<i32>(kp, 12);
  let ax = load<f32>(kp, 16), ay = load<f32>(kp, 20), ppu = load<f32>(kp, 24);
  let nanim = load<i32>(kp, 28);
  if (nanim < 1) nanim = 1;
  let views = nfr / nanim;
  let fr = views <= 1 ? 0 : frameFor(ang, x, y) % views; // signs: 8 views, the same from either side
  fr = fr * nanim + ((tick >> 3) + i) % nanim;            // and some are animated
  let dzdx: f32 = 0, zlo: f32 = 0, zhi: f32 = 99999;
  if (half > 0) {
    let ca = Mathf.cos(ang), sa = Mathf.sin(ang);
    if (project(x - sa * half, y + ca * half, z + 10)) {
      let ax0 = psx, az0 = pz;
      if (project(x + sa * half, y - ca * half, z + 10)) {
        let dx = psx - ax0;
        if (Mathf.abs(dx) > 1) dzdx = (pz - az0) / dx;
        zlo = Mathf.min(az0, pz); zhi = Mathf.max(az0, pz);
      }
    }
  }
  if (!project(x, y, z)) return;
  if (half <= 0) { zlo = pz; zhi = pz; }
  blitProp(propPix + (<usize>(off + fr * fw * fh) << 2), fw, fh, ax, ay, ppu, psx, psy, pz, dzdx, zlo, zhi);
}

// A soft dark ellipse on the ground under a kart, so you can see where it will land.
function shadow(x: f32, y: f32, z: f32): void {
  if (!project(x, y, z)) return;
  let rx: f32 = 6.0 * focal / pz, ry: f32 = 2.0 * focal / pz;
  let ix0 = <i32>(psx - rx), ix1 = <i32>(psx + rx) + 1, iy0 = <i32>(psy - ry), iy1 = <i32>(psy + ry) + 1;
  if (ix0 < 0) ix0 = 0;
  if (iy0 < 0) iy0 = 0;
  if (ix1 > W) ix1 = W;
  if (iy1 > H) iy1 = H;
  let d16: i32 = <i32>(pz * 16.0) - 160;
  for (let y = iy0; y < iy1; y++) {
    let dy = (<f32>y + 0.5 - psy) / ry;
    for (let x = ix0; x < ix1; x++) {
      let dx = (<f32>x + 0.5 - psx) / rx;
      if (dx * dx + dy * dy > 1) continue;
      if (<i32>load<u16>(depthPtr + (<usize>(y * W + x) << 1)) <= d16) continue;
      let p = fbPtr + (<usize>(y * W + x) << 2);
      store<u32>(p, blend(load<u32>(p), SHADOW, 90));
    }
  }
}

function addSprite(n: i32, key: f32, id: i32): i32 {
  if (n >= NSPR) { // full: drop the farthest, if this one is nearer
    if (key >= unchecked(sKey[0])) return n;
    for (let j = 1; j < n; j++) { unchecked(sKey[j - 1] = sKey[j]); unchecked(sId[j - 1] = sId[j]); }
    n--;
  }
  // insertion sort, farthest first
  let i = n;
  while (i > 0 && unchecked(sKey[i - 1]) < key) {
    unchecked(sKey[i] = sKey[i - 1]);
    unchecked(sId[i] = sId[i - 1]);
    i--;
  }
  unchecked(sKey[i] = key);
  unchecked(sId[i] = id);
  return n + 1;
}

export function renderSprites(): void {
  // ground shadows go down first, under everything
  for (let k = 0; k < NK; k++) {
    let kt = unchecked(karts[k]);
    if (k != 0 && kt.hidden > 0) continue; // visibility: hidden
    shadow(kt.x, kt.y, heightAt(kt.x, kt.y));
  }

  // anything right in front of the lens (closer than the player's kart) would fill the screen: skip it
  let n = 0, meZ: f32 = 0;
  for (let k = 0; k < NK; k++) {
    let kt = unchecked(karts[k]);
    if (k != 0 && kt.hidden > 0) continue; // visibility: hidden
    if (project(kt.x, kt.y, kt.z) && (k == 0 || pz > 16)) { n = addSprite(n, pz, k); if (k == 0) meZ = pz; }
  }
  // radio buttons you've already driven past would hang huge in front of the lens: drop them
  let boxMin: f32 = Mathf.max(18, meZ - 6);
  for (let i = 0; i < boxCount; i++) {
    let bx = load<f32>(boxPosPtr + (<usize>i << 3)), by = load<f32>(boxPosPtr + (<usize>i << 3) + 4);
    if (project(bx, by, heightAt(bx, by)) && pz > boxMin) n = addSprite(n, pz, 64 + i);
  }
  for (let i = 0; i < NPROJ; i++) {
    if (unchecked(jOn[i]) == 0) continue;
    if (project(unchecked(jX[i]), unchecked(jY[i]), unchecked(jZ[i])) && pz > 14) n = addSprite(n, pz, 128 + i);
  }
  if (propPix != 0) {
    let far2: f32 = fogFar * fogFar;
    for (let i = 0; i < propCount; i++) {
      let p = propPtr + <usize>(i * 24);
      let x = load<f32>(p), y = load<f32>(p, 4);
      let dx = x - camX, dy = y - camY;
      if (dx * dx + dy * dy > far2) continue;
      if (project(x, y, load<f32>(p, 8)) && pz > 7) n = addSprite(n, pz, 512 + i);
    }
  }

  for (let pass = 0; pass < 2; pass++) for (let s = 0; s < n; s++) {
    let id = unchecked(sId[s]);
    if (pass == 1 && (id >= 64 || unchecked(karts[id]).ztop == 0)) continue;
    if (id < 64) {
      let kt = unchecked(karts[id]);
      if (pass == 0 && kt.ztop > 0) continue; // drawn in the second pass, over everything
      blitTop = kt.ztop > 0;
      project(kt.x, kt.y, kt.z);
      let yaw = kt.ang + kt.spinYaw + <f32>kt.drift * 0.3;
      let tint: u32 = 0;
      if (kt.rmode == 2 && kt.respawn > CUT - 30) tint = C_SELECT; // selected, about to be cut
      // !important blinks between full and half opacity (a steps(2) animation on opacity).
      // Your own kart while hidden is a faint ghost, so you can still see where you are.
      let a: i32 = 256;
      if (kt.invinc > 2 && kt.pan == 0) a = ((kt.invinc / 12) & 1) != 0 ? 128 : 256;
      if (kt.hidden > 0) a = a * 80 >> 8;
      blitA = a;
      blit(kt.model, frameFor(yaw, kt.x, kt.y), psx, psy, pz, tint);
      blitA = 256; blitTop = false;
      if (kt.guard > 0 && kt.respawn == 0) drawBraces(psx, psy, pz, kt.guard);
      if (kt.nptr > 0 && kt.respawn == 0 && !(id != 0 && kt.hidden > 0)) drawNoPtr(psx, psy, pz, kt.nptr);
    } else if (id < 128) {
      let i = id - 64;
      let bx = load<f32>(boxPosPtr + (<usize>i << 3)), by = load<f32>(boxPosPtr + (<usize>i << 3) + 4);
      let bz = heightAt(bx, by) + 1.5 + Mathf.sin(<f32>tick * 0.08 + <f32>i) * 1.2;
      project(bx, by, bz);
      blit(unchecked(boxOff[i]) == 0 ? M_RADIO_ON : M_RADIO, 0, psx, psy, pz, 0); // checkboxes always face you
    } else if (id >= 512) {
      drawProp(id - 512);
    } else {
      let i = id - 128;
      let kind = unchecked(jKind[i]);
      project(unchecked(jX[i]), unchecked(jY[i]), unchecked(jZ[i]));
      if (kind == I_BLUR) { drawCloud(i); continue; }
      let model = kind == I_EXC ? M_EXC : (kind == I_PROM ? M_PROM : (kind == I_NODE ? M_NODE : M_PAGE));
      let fr = kind == I_NODE ? (i * 5) & 15 : ((tick >> 1) & 15);
      blit(model, fr, psx, psy, pz, 0);
    }
  }

  // particles: little depth-tested squares
  for (let i = 0; i < NPART; i++) {
    if (unchecked(pLife[i]) <= 0) continue;
    if (!project(unchecked(pX[i]), unchecked(pY[i]), unchecked(pZ[i]))) continue;
    let s: f32 = unchecked(pSize[i]) * focal / pz;
    if (s < 1) s = 1;
    let x0 = <i32>(psx - s * 0.5), y0 = <i32>(psy - s * 0.5);
    let x1 = x0 + <i32>s, y1 = y0 + <i32>s;
    if (x1 == x0) x1++;
    if (y1 == y0) y1++;
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > W) x1 = W;
    if (y1 > H) y1 = H;
    let d16: i32 = <i32>(pz * 16.0) - 48;
    let c = unchecked(pCol[i]);
    let t = fogT(pz);
    if (t > 0) c = blend(c, HAZE, t);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (<i32>load<u16>(depthPtr + (<usize>(y * W + x) << 1)) <= d16) continue;
        put(x, y, c);
      }
    }
  }
}

// filter: blur(): a low cloud of soft, see-through puffs that drift about. It fades in, then fades out at the end.
const C_CLOUD: u32 = rgb(232, 228, 248);
function drawCloud(i: i32): void {
  let x = unchecked(jX[i]), y = unchecked(jY[i]), gz = unchecked(jZ[i]);
  let age = unchecked(jAge[i]);
  let fade: f32 = Mathf.min(1, <f32>age / 12.0) * Mathf.min(1, <f32>(BLUR_LIFE - age) / 60.0);
  if (fade <= 0) return;
  for (let p = 0; p < 7; p++) {
    let a: f32 = <f32>p * 0.9 + <f32>age * 0.004 * (p & 1 ? 1.0 : -1.0);
    let rr: f32 = p == 0 ? 0 : 8.5;
    let px = x + Mathf.cos(a) * rr, py = y + Mathf.sin(a) * rr;
    let pzW = gz + 5 + Mathf.sin(<f32>age * 0.03 + <f32>p) * 1.2 + <f32>(p % 3);
    if (!project(px, py, pzW) || pz < 8) continue;
    let r: f32 = (p == 0 ? 12.0 : 9.0) * focal / pz;
    if (r > 180) r = 180;
    if (r < 1) continue;
    let d16: i32 = <i32>(pz * 16.0) - 60;
    let t = fogT(pz);
    let col = t > 0 ? blend(C_CLOUD, HAZE, t) : C_CLOUD;
    let peak: f32 = 200 * fade;
    let x0 = <i32>(psx - r), x1 = <i32>(psx + r) + 1, y0 = <i32>(psy - r * 0.75), y1 = <i32>(psy + r * 0.75) + 1;
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > W) x1 = W;
    if (y1 > H) y1 = H;
    let inv: f32 = 1.0 / r;
    for (let yy = y0; yy < y1; yy++) {
      let dy: f32 = (<f32>yy + 0.5 - psy) * inv / 0.75; // puffs are a little squashed
      let row = fbPtr + (<usize>(yy * W) << 2), zrow = depthPtr + (<usize>(yy * W) << 1);
      for (let xx = x0; xx < x1; xx++) {
        let dx: f32 = (<f32>xx + 0.5 - psx) * inv;
        let d2 = dx * dx + dy * dy;
        if (d2 >= 1) continue;
        if (<i32>load<u16>(zrow + (<usize>xx << 1)) <= d16) continue;
        let al = <i32>(peak * (1 - d2) * (1 - d2)); // soft edge, like a Gaussian
        if (al <= 0) continue;
        let q = row + (<usize>xx << 2);
        store<u32>(q, blend(load<u32>(q), col, al) | 0xff000000);
      }
    }
  }
}

// A try block: a curly brace on each side of the kart, in try…catch green. It flickers in its last second.
const BRACE: StaticArray<u8> = [ // 5 wide, 13 tall: "{"
  0,0,0,1,1, 0,0,1,0,0, 0,0,1,0,0, 0,0,1,0,0, 0,0,1,0,0, 0,1,0,0,0, 1,0,0,0,0,
  0,1,0,0,0, 0,0,1,0,0, 0,0,1,0,0, 0,0,1,0,0, 0,0,1,0,0, 0,0,0,1,1];
function drawBraces(sx: f32, sy: f32, z: f32, left: i32): void {
  if (left < 60 && ((left >> 3) & 1) != 0) return;
  let u: f32 = focal / z;           // screen pixels per world unit
  let cell: f32 = 1.0 * u;           // one brace pixel
  if (cell < 0.5 || cell > 24) return;
  let top: f32 = sy - 14.5 * u;      // about as tall as the kart
  let off: f32 = 6.0 * u;            // distance from the kart's centre to the inside of each brace
  let d16: i32 = <i32>(z * 16.0) - 140;
  let t = fogT(z);
  let glow: i32 = 215 + <i32>(Mathf.sin(<f32>tick * 0.15) * 40.0);
  let col = C_TRY, ink: u32 = rgb(14, 42, 25);
  if (t > 0) { col = blend(col, HAZE, t); ink = blend(ink, HAZE, t); }
  let rim: i32 = <i32>Mathf.max(1, cell * 0.35); // a dark outline so the braces read on green tracks too
  for (let pass = 0; pass < 2; pass++) {
    let grow = pass == 0 ? rim : 0;
    for (let side = 0; side < 2; side++) {
      let x0: f32 = side == 0 ? sx - off - 5 * cell : sx + off;
      for (let r = 0; r < 13; r++) {
        for (let c = 0; c < 5; c++) {
          if (unchecked(BRACE[r * 5 + (side == 0 ? c : 4 - c)]) == 0) continue;
          let px0 = <i32>(x0 + <f32>c * cell) - grow, py0 = <i32>(top + <f32>r * cell) - grow;
          let px1 = <i32>(x0 + <f32>(c + 1) * cell) + grow, py1 = <i32>(top + <f32>(r + 1) * cell) + grow;
          if (px1 <= px0) px1 = px0 + 1;
          if (py1 <= py0) py1 = py0 + 1;
          if (px0 < 0) px0 = 0;
          if (py0 < 0) py0 = 0;
          if (px1 > W) px1 = W;
          if (py1 > H) py1 = H;
          for (let y = py0; y < py1; y++) {
            for (let x = px0; x < px1; x++) {
              if (<i32>load<u16>(depthPtr + (<usize>(y * W + x) << 1)) <= d16) continue;
              let p = fbPtr + (<usize>(y * W + x) << 2);
              store<u32>(p, (pass == 0 ? ink : blend(load<u32>(p), col, glow)) | 0xff000000);
            }
          }
        }
      }
    }
  }
}

// pointer-events: none: a little "not-allowed" cursor sign floating over the racer.
const NOPTR_BMP: StaticArray<u8> = [ // 9 × 9: a circle with a slash, like cursor: not-allowed
  0,0,1,1,1,1,1,0,0,
  0,1,1,0,0,0,1,1,0,
  1,1,1,1,0,0,0,1,1,
  1,0,1,1,1,0,0,0,1,
  1,0,0,1,1,1,0,0,1,
  1,0,0,0,1,1,1,0,1,
  1,1,0,0,0,1,1,1,1,
  0,1,1,0,0,0,1,1,0,
  0,0,1,1,1,1,1,0,0];
function drawNoPtr(sx: f32, sy: f32, z: f32, left: i32): void {
  if (left < 60 && ((left >> 3) & 1) != 0) return; // blinks when it's about to run out
  let u: f32 = focal / z;
  let cell: f32 = 0.55 * u;            // the sign is ~5 units across, a third of the kart's height
  if (cell < 0.4 || cell > 14) return;
  let bob: f32 = Mathf.sin(<f32>tick * 0.12) * 0.4 * u;
  let top: f32 = sy - 18.0 * u + bob;  // sits on the cursor's tip (the kart is ~12 units tall)
  let x0: f32 = sx - 4.5 * cell;
  let d16: i32 = <i32>(z * 16.0) - 160;
  let t = fogT(z);
  let col = C_NOPTR, ink: u32 = rgb(40, 10, 12);
  if (t > 0) { col = blend(col, HAZE, t); ink = blend(ink, HAZE, t); }
  let rim: i32 = <i32>Mathf.max(1, cell * 0.35);
  for (let pass = 0; pass < 2; pass++) {
    let grow = pass == 0 ? rim : 0;
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (unchecked(NOPTR_BMP[r * 9 + c]) == 0) continue;
        let px0 = <i32>(x0 + <f32>c * cell) - grow, py0 = <i32>(top + <f32>r * cell) - grow;
        let px1 = <i32>(x0 + <f32>(c + 1) * cell) + grow, py1 = <i32>(top + <f32>(r + 1) * cell) + grow;
        if (px1 <= px0) px1 = px0 + 1;
        if (py1 <= py0) py1 = py0 + 1;
        if (px0 < 0) px0 = 0;
        if (py0 < 0) py0 = 0;
        if (px1 > W) px1 = W;
        if (py1 > H) py1 = H;
        for (let y = py0; y < py1; y++) {
          for (let x = px0; x < px1; x++) {
            if (<i32>load<u16>(depthPtr + (<usize>(y * W + x) << 1)) <= d16) continue;
            store<u32>(fbPtr + (<usize>(y * W + x) << 2), pass == 0 ? ink : col);
          }
        }
      }
    }
  }
}

// Where each kart ended up on screen, for the HUD's name tags and the respawn cursor.
export function writeOverlay(): void {
  for (let k = 0; k < NK; k++) {
    let kt = unchecked(karts[k]);
    let o = ovPtr + <usize>(k * 16);
    let vis: f32 = 0;
    let top: f32 = 0;
    if (project(kt.x, kt.y, kt.z) && !(k != 0 && kt.hidden > 0)) {
      top = psy - 13.5 * focal / pz;
      let cx = <i32>psx, cy = <i32>((psy + top) * 0.5);
      if (cx >= 0 && cx < W && cy >= 0 && cy < H && pz < fogFar) {
        let d = <i32>load<u16>(depthPtr + (<usize>(cy * W + cx) << 1));
        if (d > <i32>(pz * 16.0) - 120 || kt.ztop > 0) vis = 1;
      }
    }
    store<f32>(o, psx);
    store<f32>(o + 4, top);
    store<f32>(o + 8, pz);
    store<f32>(o + 12, vis);
  }
}
