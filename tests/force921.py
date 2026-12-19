# git push --force must not launch the user into the air: after the jump, how high above the ground (the leader's height is
# the stand-in) does the player get over the next 2 s, and does it ever go airborne? Steps the Wasm directly, 12 pushes per track.
#   python3 tests/force921.py [tracks…]
import asyncio, sys
from playwright.async_api import async_playwright
from _env import URL, CHROME
SIM = """async ([track, n]) => {
  hmr.loadTrack(track); await new Promise(r => setTimeout(r, 50));
  hmr.wasm.setDifficulty(1); hmr.wasm.debugPace(0.55); hmr.startRace();
  const w = hmr.wasm, rows = [];
  const lead = () => [0,1,2,3].find(k => w.kPlace(k) === 1);
  for (let i = 0; i < 40000 && rows.length < n; i++) {
    w.step(16); w.evClear();
    if (i % 400 !== 399 || w.kPlace(0) < 3 || w.kDone(0) || w.kRespawn(0) > 0) continue;
    const L = lead(); if (L === 0 || w.kDone(L)) continue;
    const zBefore = w.kZ(0), zLead = w.kZ(L);
    w.debugUse(0, 19);
    let maxUp = -999, air = 0, ticks = 0, firstAir = -1;
    for (let t = 0; t < 120; t++) {
      w.step(16); w.evClear();
      const Lz = w.kZ(lead() === 0 ? L : lead());
      maxUp = Math.max(maxUp, w.kZ(0) - Lz); air += w.kAir(0); if (firstAir < 0 && w.kAir(0)) firstAir = t; ticks++;
    }
    rows.push({dz: +(zLead - zBefore).toFixed(1), maxUp: +maxUp.toFixed(1), airTicks: air, firstAir});
  }
  return rows;
}"""
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        page = await (await b.new_context(viewport={"width": 640, "height": 400})).new_page(); errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        await page.goto(URL + "?intro=0&res=low"); await page.wait_for_function("window.hmr", timeout=30000)
        worst = 0
        for t in [int(x) for x in sys.argv[1:]] or [0, 1, 2, 3]:
            rows = await page.evaluate(SIM, [t, 12])
            hi = [r for r in rows if r['maxUp'] > 12]
            worst = max([worst] + [r['maxUp'] for r in rows])
            print(f"track {t}: {len(rows)} pushes | ground difference leader-vs-player (first 6): {[r['dz'] for r in rows[:6]]} | max height above the leader's ground afterwards: {max(r['maxUp'] for r in rows) if rows else None} | airborne ticks (sum): {sum(r['airTicks'] for r in rows)} | first airborne tick after the push (when it launched): {[r['firstAir'] for r in rows if r['maxUp'] > 12]} | pushes that launched (>12 up): {len(hi)}")
        print('worst', worst, 'errors', errs or 'none'); await b.close()
asyncio.run(run())
