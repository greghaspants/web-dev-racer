# git push --force (item 19): from last place, the player jumps up beside the leader and stays on the road.
#   python3 tests/force920.py [tracks…]
import asyncio, sys
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
SNAP = """() => { const w = hmr.wasm; const ks = [0,1,2,3].map(k => ({k, x: w.kX(k), y: w.kY(k), place: w.kPlace(k), lap: w.kLap(k), sp: +w.kSpeed(k).toFixed(2)}));
  const L = ks.find(o => o.place === 1), me = ks[0];
  const t = new Uint8Array(hmr.mem.buffer, w.typesPtr(), 2048 * 2048);
  return {place: me.place, lap: me.lap, leaderLap: L.lap, leader: L.k, dist: +Math.hypot(L.x - me.x, L.y - me.y).toFixed(1), ty: t[(Math.round(me.y) & 2047) * 2048 + (Math.round(me.x) & 2047)], sp: me.sp, respawn: w.kRespawn(0)}; }"""
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        errs = []
        for track in sys.argv[1:] or ['localhost', 'canyon', 'forest', 'falls']:
            page = await (await b.new_context(viewport={"width": 960, "height": 600})).new_page()
            await page.route("**/fonts.*/**", lambda r: r.abort()); page.on("pageerror", lambda e: errs.append(str(e)))
            await page.goto(URL + f"?intro=0&track={track}"); await page.wait_for_function("window.hmr", timeout=30000)
            await page.evaluate("hmr.st.ap = true; hmr.wasm.debugPace(0.6); window.__ev = []"); await page.click('#go')
            rows = []
            for n in range(3):
                for _ in range(80):
                    await page.wait_for_timeout(500)
                    s = await page.evaluate(SNAP)
                    if s['place'] >= 4 and s['dist'] > 150: break
                await page.evaluate("window.__ev = []; hmr.wasm.debugUse(0, 19)")
                a = await page.evaluate(SNAP)
                await page.wait_for_timeout(300); a2 = await page.evaluate(SNAP)
                off = 0
                for _ in range(20):
                    await page.wait_for_timeout(100); m = await page.evaluate(SNAP); off += m['ty'] in (0, 2)
                ev = await page.evaluate("window.__ev.filter(e => e[0] === 34 || e[0] === 12 || e[0] === 11)")
                rows.append((s['place'], s['dist'], a['dist'], a['place'], a2['place'], a['lap'] == a['leaderLap'], off, a['sp'], [e for e in ev if e[0]==34]))
                await page.evaluate("hmr.wasm.debugPace(0.6)"); await page.wait_for_timeout(3000)
            for r in rows: print(track, f"was {r[0]}th, {r[1]} from the leader -> {r[2]} after (place {r[3]} then {r[4]}), same lap {r[5]}, off-road {r[6]}/20, speed {r[7]}, events {r[8]}")
            await page.context.close()
        print('errors', errs or 'none'); await b.close()
asyncio.run(run())
