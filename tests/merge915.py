# git merge hand-back: with gas held and no steering (as a player would be), where does a merge leave you?
# Counts how much of the 1.5 s after each merge you spend off the road (grass/sand) or against a wall.
#   python3 tests/merge915.py [tracks…]
import asyncio, sys
from playwright.async_api import async_playwright
from _env import URL, CHROME, OUT
PROBE = """() => { const w = hmr.wasm, t = new Uint8Array(hmr.mem.buffer, w.typesPtr(), 2048 * 2048);
  const x = w.kX(0), y = w.kY(0), ty = t[(Math.round(y) & 2047) * 2048 + (Math.round(x) & 2047)];
  return [w.kMerge(0), ty, +w.kSpeed(0).toFixed(2)]; }"""
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, headless=True)
        errs = []; total = [0, 0, 0]
        for track in sys.argv[1:] or ['localhost', 'canyon', 'forest', 'falls']:
            page = await (await b.new_context(viewport={"width": 960, "height": 600})).new_page()
            await page.route("**/fonts.*/**", lambda r: r.abort()); page.on("pageerror", lambda e: errs.append(str(e)))
            await page.goto(URL + f"?intro=0&track={track}"); await page.wait_for_function("window.hmr", timeout=30000)
            await page.evaluate("hmr.st.ap = true; window.__ev = []"); await page.click('#go'); await page.wait_for_timeout(5000)
            rows = []
            for n in range(5):
                await page.evaluate("hmr.st.ap = false"); await page.keyboard.down('ArrowUp')
                await page.evaluate("window.__ev = []; hmr.wasm.debugUse(0, 16)")
                for _ in range(120):  # wait for the merge to end
                    if (await page.evaluate(PROBE))[0] == 0: break
                    await page.wait_for_timeout(50)
                off = walls = 0; speeds = []
                for _ in range(30):   # 1.5 s hands-off
                    m, ty, sp = await page.evaluate(PROBE)
                    if ty in (0, 2): off += 1
                    speeds.append(sp); await page.wait_for_timeout(50)
                ev = await page.evaluate("window.__ev")
                walls = sum(1 for e in ev if e[0] == 12 and e[1] == 0)
                end = [e[3] for e in ev if e[0] == 30 and e[1] == 0]
                rows.append((end[0] if end else None, off, walls, min(speeds)))
                if off > 8: print("   off-road case events:", [e for e in ev if e[1] == 0 and e[0] not in (13, 15, 3)][:12], "speeds", speeds[::3])
                await page.keyboard.up('ArrowUp'); await page.evaluate("hmr.st.ap = true"); await page.wait_for_timeout(2500)
            print(track, ' '.join(f"[end {r[0]} off-road {r[1]}/30 walls {r[2]} min-speed {r[3]}]" for r in rows))
            total[0] += sum(r[1] for r in rows); total[1] += sum(r[2] for r in rows); total[2] += len(rows) * 30
            await page.context.close()
        print(f'total off-road {total[0]}/{total[2]} samples, walls {total[1]} | errors', errs or 'none'); await b.close()
asyncio.run(run())
