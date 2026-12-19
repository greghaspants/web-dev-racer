# Fast pass/fail check for CI (about a minute). Unlike the other scripts in this folder it ASSERTS and exits non-zero.
# Loads the built page, clicks Start, and checks that a race actually runs; then, stepping the Wasm directly, drives each of
# the four tracks for 15 s of game time and uses every power-up once, failing on any page error or Wasm trap.
#   python3 tests/smoke.py        (needs `bun run build` first; CHROME=… / WDR_URL=… as in _env.py)
import asyncio, sys
from playwright.async_api import async_playwright
from _env import URL, CHROME

LAST_ITEM = 19            # keep in step with I_LAST in assembly/index.ts (AGENTS.md: "add a power-up")
fails, errs = [], []
def check(ok, what):
    print(('ok   ' if ok else 'FAIL ') + what)
    if not ok: fails.append(what)

TRACK = """async ([t, items]) => {
  hmr.loadTrack(t); await new Promise(r => setTimeout(r, 50));
  hmr.wasm.setDifficulty(2); hmr.startRace();
  const w = hmr.wasm; let fastest = 0, used = 0;
  for (let i = 0; i < 900; i++) {                 // 15 s at 60 Hz, player on autopilot (IN_AUTO = 16)
    w.step(16); w.evClear(); if (w.kSpeed(0) > fastest) fastest = w.kSpeed(0);
  }
  const tick = w.getRaceTick(), lap = w.kLap(0);
  if (items) for (let it = 1; it <= items; it++) { w.debugUse(0, it); used++; for (let i = 0; i < 40; i++) { w.step(16); w.evClear(); } }
  return {fastest, tick, lap, used, finite: [0,1,2,3].every(k => Number.isFinite(w.kX(k)) && Number.isFinite(w.kY(k)) && Number.isFinite(w.kSpeed(k)))};
}"""

async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        page = await (await b.new_context(viewport={"width": 1100, "height": 800})).new_page()
        outside = []
        page.on("request", lambda r: r.url.startswith(("http://", "https://")) and not r.url.startswith(URL.split("?")[0]) and outside.append(r.url))
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.on("console", lambda m: m.type == "error" and errs.append("console: " + m.text))
        await page.goto(URL + ("&" if "?" in URL else "?") + "intro=0")
        await page.wait_for_function("window.hmr", timeout=60000)
        check(await page.evaluate("!!hmr.wasm"), "Wasm module instantiated")
        fonts = await page.evaluate("document.fonts.ready.then(() => [...document.fonts].map(f => f.family.replace(/\"/g, '') + ':' + f.status))")
        check(sorted(fonts) == ['DM Sans:loaded', 'JetBrains Mono:loaded', 'Pixelify Sans:loaded'], f"bundled fonts loaded {fonts}")
        check(await page.evaluate("document.getElementById('title') && !document.getElementById('title').hidden"), "title card is showing")
        await page.click('#go'); await page.evaluate("hmr.st.ap = true"); await page.wait_for_timeout(6000)
        tick, sp = await page.evaluate("[hmr.wasm.getRaceTick(), hmr.wasm.kSpeed(0)]")
        check(tick > 100 and sp > 1.5, f"Start runs a race (tick {tick}, speed {sp:.2f})")
        for t in range(4):
            r = await page.evaluate(TRACK, [t, LAST_ITEM if t == 0 else 0])
            check(r['fastest'] > 2.5 and r['tick'] > 600 and r['finite'], f"track {t}: 15 s on autopilot (top speed {r['fastest']:.2f}, tick {r['tick']}, lap {r['lap']}, positions finite {r['finite']})")
            if r['used']: check(r['used'] == LAST_ITEM, f"all {LAST_ITEM} power-ups used once without a trap")
        check(not outside, "no requests to other hosts" + (": " + ", ".join(outside[:3]) if outside else ""))
        check(not errs, "no page errors" + (": " + "; ".join(errs[:3]) if errs else ""))
        await b.close()
    sys.exit(1 if fails else 0)
asyncio.run(run())
